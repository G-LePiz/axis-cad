// Read just geometry, meta and XML in standard single-volume SketchUp VFF.
// Keep the original file untouched. Bound the actual decompressed stream.
const MiB=1048576,invalid=()=>{throw Error('archive')}
const table=Uint32Array.from({length:256},(_,i)=>{
 for(let b=0;b<8;b++)i=i&1?(i>>>1)^0xedb88320:i>>>1
 return i
})
// Eight interleaved CRC tables keep the ZIP integrity check on every byte.
const advance=v=>table[v&255]^(v>>>8)
const t1=table.map(advance),t2=t1.map(advance),t3=t2.map(advance)
const t4=t3.map(advance),t5=t4.map(advance),t6=t5.map(advance),t7=t6.map(advance)
function crcBlock(hash,value){
 const view=new DataView(value.buffer,value.byteOffset,value.byteLength)
 let j=0
 for(;j+8<=value.length;j+=8){
  const x=hash^view.getUint32(j,true)
  const y=view.getUint32(j+4,true)
  hash=t7[x&255]^t6[(x>>>8)&255]^t5[(x>>>16)&255]^t4[x>>>24]^
   t3[y&255]^t2[(y>>>8)&255]^t1[(y>>>16)&255]^table[y>>>24]
 }
 for(;j<value.length;j++)hash=table[(hash^value[j])&255]^(hash>>>8)
 return hash
}
export async function compact(file,stage=()=>{},threshold=32*MiB,images=false,parallel=false){
 const read=async(at,n)=>{
 if(at<0||at+n>file.size)invalid()
 return new DataView(await file.slice(at,at+n).arrayBuffer())
 }
 const head=await read(0,Math.min(file.size,512))
 let start=0
 while(start+4<=head.byteLength&&head.getUint32(start,true)!==0x04034b50)start++
 if(start+4>head.byteLength){
 if(file.size<=64*MiB)return null
 throw Error('legacy')
 }
 const n=Math.min(file.size,65557),end=await read(file.size-n,n)
 let p=n-22
 while(p>=0&&(end.getUint32(p,true)!==0x06054b50||p+22+end.getUint16(p+20,true)!==n))p--
 if(p<0||end.getUint32(p+4,true)!==0)invalid()
 const count=end.getUint16(p+10,true),len=end.getUint32(p+12,true)
 const at=file.size-n+p-len,base=at-end.getUint32(p+16,true)
 if(count===65535||len>24*MiB||!(base===start||base===0))invalid()
 const dir=await read(at,len),decoder=new TextDecoder(),entries=Object.create(null)
 const selected=[]
 let skipped=0
 let mainEntry,meta=0
 let total=0,bytes=0,found=false
 for(let i=0,q=0;i<count;i++){
 if(dir.getUint32(q,true)!==0x02014b50)invalid()
 const namelen=dir.getUint16(q+28,true)
 const name=decoder.decode(new Uint8Array(dir.buffer,q+46,namelen))
 const local=base+dir.getUint32(q+42,true),size=dir.getUint32(q+24,true),packed=dir.getUint32(q+20,true)
 const method=dir.getUint16(q+10,true),flags=dir.getUint16(q+8,true),crc=dir.getUint32(q+16,true)
 q+=46+namelen+dir.getUint16(q+30,true)+dir.getUint16(q+32,true)
 if(q>len)invalid()
 // Preserve the archive offsets only. Image bytes never enter the geometry worker.
 if(images&&/^materials\/.*\.(png|jpe?g)$/i.test(name)){
  if(local>=start&&local+30+packed<=at&&!(flags&1)&&[0,8].includes(method)&&
   size>0&&size<=16*MiB&&packed<=16*MiB&&size<=1100*packed&&(method!==0||size===packed)){
   const token=new Uint8Array(4)
   new DataView(token.buffer).setUint32(0,i)
   token.axisImage={local,packed,size,crc,method,at}
   entries[name]=token
  }else skipped++
  continue
 }
 const main=/(^|\/)model\.dat$/i.test(name)
 if(!main&&!/^(meta\/meta\.dat|materials\/.*\/material\.xml|styles\/.*\/style\.xml)$/i.test(name))continue
 if(main&&found||name in entries||local<start||local+30>at||flags&1||![0,8].includes(method))invalid()
 if(main){
 found=true
 stage('model.dat · 압축 '+packed+' bytes · 해제 '+size+' bytes')
 }else meta+=size
 if(size===0xffffffff||packed===0xffffffff)throw Error('zip64')
 if(meta>64*MiB)throw Error('meta')
 if(size>MiB&&size>1100*packed)throw Error('ratio')
 if(method===0&&size!==packed)invalid()
 total+=size;bytes+=packed
 entries[name]=new Uint8Array()
 const entry={local,name,main,packed,size,crc,method}
 if(main)mainEntry=entry
 else selected.push(entry)
 }
 if(!found)invalid()
 stage('경량 판독 · 선택 항목 '+(bytes/MiB).toFixed(2)+' MiB · 압축 해제 '+(total/MiB).toFixed(2)+' MiB')
 const headerAt=(entry,header,index=0)=>{
  const {local,method,packed}=entry
  if(header.getUint32(index,true)!==0x04034b50||header.getUint16(index+8,true)!==method)invalid()
  const offset=local+30+header.getUint16(index+26,true)+header.getUint16(index+28,true)
  if(offset+packed>at)invalid()
  return offset
 }
 async function fill(entry,input){
  const buf=new Uint8Array(entry.size)
  let pos=0
  for await(const chunk of inflate(input,entry)){
   buf.set(chunk,pos);pos+=chunk.length
  }
  entries[entry.name]=buf
 }
 const mainOffset=headerAt(mainEntry,await read(mainEntry.local,30))
 const mainInput=file.slice(mainOffset,mainOffset+mainEntry.packed)
 const model=mainEntry.size>threshold
  ?{size:mainEntry.size,open:()=>({size:mainEntry.size,chunks:inflate(mainInput,mainEntry)})}
  :null
 // Start reading material entries without blocking the model stream. Keep
 // decompression batches bounded and reuse the directory's physical order.
 async function prepare(){
  async function fillFromBatch(entry,batch,begin,end){
   const off=headerAt(entry,batch,entry.local-begin)
   const input=off+entry.packed<=end
    ?new Blob([new Uint8Array(batch.buffer,off-begin,entry.packed)])
    :file.slice(off,off+entry.packed)
   await fill(entry,input)
  }
  const start=performance.now()
  const batchLimit=512*1024,gapLimit=16*1024
  selected.sort((a,b)=>a.local-b.local)
  let reads=0
  for(let i=0;i<selected.length;){
   const first=selected[i]
   let end=first.local+30,stop=i+1
   if(first.packed<batchLimit/2){
    end=Math.min(at,first.local+30+131070+first.packed)
    while(stop<selected.length){
     const next=selected[stop]
     const nextEnd=Math.min(at,next.local+30+131070+next.packed)
     if(next.local>end+gapLimit||nextEnd-first.local>batchLimit)break
     end=Math.max(end,nextEnd);stop++
    }
   }
   const batch=await read(first.local,end-first.local)
   reads++
   while(i<stop){
    const tasks=[]
    for(let n=0;n<4&&i<stop;n++,i++)tasks.push(fillFromBatch(selected[i],batch,first.local,end))
    await Promise.all(tasks)
   }
  }
  stage('재질·메타데이터 준비 '+Math.round(performance.now()-start)+' ms · '+selected.length+'개 항목 · 헤더 읽기 '+reads+'회')
 }
 if(!model)await fill(mainEntry,mainInput)
 const pending=prepare().then(()=>null,error=>error)
 async function ready(){
  const error=await pending
  if(error)throw error
 }
 if(!model||!parallel)await ready()
 return {head:head.buffer,entries,model,skipped,ready}

 async function* inflate(blob,{main,packed,size,crc,method}){
 // Highly compressed entries can inflate hundreds of MiB in one browser
 // callback. Feed small input windows under downstream backpressure.
 let input=blob.stream()
 if(main&&method===8&&size>32*MiB&&size>packed*12){
  const source=input.getReader()
  let data,at=0
  input=new ReadableStream({
   async pull(controller){
    if(!data||at>=data.length){
     const part=await source.read()
     if(part.done){controller.close();return}
     data=part.value;at=0
    }
    controller.enqueue(data.subarray(at,at+16384))
    at+=16384
   },
   cancel(){return source.cancel()}
  })
 }
 const stream=method===0?input:input.pipeThrough(new DecompressionStream('deflate-raw'))
 const reader=stream.getReader()
 let pos=0,hash=-1,next=4*MiB
 try{
 while(true){
 const {done,value}=await reader.read()
 if(done)break
 if(pos+value.length>size){await reader.cancel();invalid()}
 pos+=value.length
 hash=crcBlock(hash,value)
 if(main&&pos>=next){
 stage('모델 판독 '+Math.floor(pos*100/size)+'% · '+Math.floor(pos/MiB)+' MiB')
 next=pos+Math.max(4*MiB,size/60)
 }
 yield value
 }
 if(pos!==size)invalid()
 if((~hash>>>0)!==crc)throw Error('crc')
 }finally{await reader.cancel().catch(()=>{})}
 }
}

// Validate dimensions before asking Android to decode a single bounded texture.
function dimensions(bytes){
 const d=new DataView(bytes.buffer)
 if(d.getUint32(0)===0x89504e47&&d.getUint32(4)===0x0d0a1a0a&&d.getUint32(12)===0x49484452)
  return [d.getUint32(16),d.getUint32(20),'image/png']
 if(d.getUint16(0)===0xffd8){
  let p=2
  while(p+9<bytes.length&&bytes[p]===255){
   while(bytes[p]===255)p++
   const id=bytes[p++],n=d.getUint16(p)
   if(n<2||p+n>bytes.length||id===218)break
   if([192,193,194].includes(id))return [d.getUint16(p+5),d.getUint16(p+3),'image/jpeg']
   p+=n
  }
 }
 throw Error('image')
}
export async function readImage(file,ref,limit,maxPixels,active,store,hit){
 const {local,method,packed,size,crc,at}=ref
 const h=new DataView(await file.slice(local,local+30).arrayBuffer())
 if(h.getUint32(0,true)!==0x04034b50||h.getUint16(8,true)!==method)invalid()
 const off=local+30+h.getUint16(26,true)+h.getUint16(28,true)
 if(off+packed>at||size>16*MiB||packed>16*MiB)invalid()
 const blob=file.slice(off,off+packed)
 let id=''
 if(store&&method===8&&active()){
  try{
   id=await window.fileKey(await blob.arrayBuffer())
   const cached=id&&await store.get(id)
   if(cached?.length===size&&active()){
    const image=await decodeImage(cached,limit,maxPixels,active)
    hit();return image
   }
  }catch{ /* Discard unreadable cached bytes and decode the archive. */ }
 }
 const stream=method===0?blob.stream():blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))
 const reader=stream.getReader(),bytes=new Uint8Array(size)
 let pos=0,hash=-1
 try{
  while(true){
   const {done,value}=await reader.read()
   if(done)break
   if(!active()||pos+value.length>size)invalid()
   bytes.set(value,pos)
   hash=crcBlock(hash,value)
   pos+=value.length
   if(value.length&&(pos>>20)!==((pos-value.length)>>20))await new Promise(r=>setTimeout(r,0))
  }
 }finally{await reader.cancel().catch(()=>{})}
 if(pos!==size||(~hash>>>0)!==crc)throw Error('crc')
 const image=await decodeImage(bytes,limit,maxPixels,active)
 if(id&&active())store.put(id,bytes)?.catch(()=>{})
 return image
}
async function decodeImage(bytes,limit,maxPixels,active){
 const [w,hgt,type]=dimensions(bytes)
 if(!w||!hgt)throw Error('image')
 if(w>16384||hgt>16384||w*hgt>maxPixels)throw Error('pixels')
 if(!active())throw Error('closed')
 const scale=Math.min(1,limit/Math.max(w,hgt))
 const opts={imageOrientation:'none',premultiplyAlpha:'none',colorSpaceConversion:'none'}
 if(scale<1)Object.assign(opts,{resizeQuality:'high',resizeWidth:Math.max(1,Math.round(w*scale)),resizeHeight:Math.max(1,Math.round(hgt*scale))})
 return createImageBitmap(new Blob([bytes],{type}),opts)
}
