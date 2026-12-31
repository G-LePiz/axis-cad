// Read just geometry, meta and XML in standard single-volume SketchUp VFF.
// Keep the original file untouched. Bound the actual decompressed stream.
const MiB=1048576,invalid=()=>{throw Error('archive')}
const table=Uint32Array.from({length:256},(_,i)=>{
 for(let b=0;b<8;b++)i=i&1?(i>>>1)^0xedb88320:i>>>1
 return i
})
export async function compact(file,stage=()=>{},threshold=32*MiB){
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
 let axisStream,meta=0
 let total=0,bytes=0,found=false
 for(let i=0,q=0;i<count;i++){
 if(dir.getUint32(q,true)!==0x02014b50)invalid()
 const namelen=dir.getUint16(q+28,true)
 const name=decoder.decode(new Uint8Array(dir.buffer,q+46,namelen))
 const local=base+dir.getUint32(q+42,true),size=dir.getUint32(q+24,true),packed=dir.getUint32(q+20,true)
 const method=dir.getUint16(q+10,true),flags=dir.getUint16(q+8,true),crc=dir.getUint32(q+16,true)
 q+=46+namelen+dir.getUint16(q+30,true)+dir.getUint16(q+32,true)
 if(q>len)invalid()
 const main=/(^|\/)model\.dat$/i.test(name)
 if(!main&&!/^(meta\/meta\.dat|materials\/.*\/material\.xml|styles\/.*\/style\.xml)$/i.test(name))continue
 if(main&&found||name in entries||local<start||local>=at||flags&1||![0,8].includes(method))invalid()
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
 selected.push({local,name,main,packed,size,crc,method})
 }
 if(!found)invalid()
 stage('경량 판독 · 선택 항목 '+(bytes/MiB).toFixed(2)+' MiB · 압축 해제 '+(total/MiB).toFixed(2)+' MiB')
 for(const {local,name,main,packed,size,crc,method} of selected){
 const h=await read(local,30)
 if(h.getUint32(0,true)!==0x04034b50||h.getUint16(8,true)!==method)invalid()
 const off=local+30+h.getUint16(26,true)+h.getUint16(28,true)
 if(off+packed>at)invalid()
 const blob=file.slice(off,off+packed)
 async function* inflate(){
 const stream=method===0?blob.stream():blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))
 const reader=stream.getReader()
 let pos=0,hash=-1,next=32*MiB
 try{
 while(true){
 const {done,value}=await reader.read()
 if(done)break
 if(pos+value.length>size){await reader.cancel();invalid()}
 pos+=value.length
 for(let j=0;j<value.length;j++)hash=table[(hash^value[j])&255]^(hash>>>8)
 if(main&&pos>=next){
 stage('모델 판독 '+Math.floor(pos*100/size)+'% · '+Math.floor(pos/MiB)+' MiB')
 next=pos+Math.max(32*MiB,size/30)
 }
 yield value
 }
 if(pos!==size)invalid()
 if((~hash>>>0)!==crc)throw Error('crc')
 }finally{await reader.cancel().catch(()=>{})}
 }
 if(main&&size>threshold){
 axisStream={size,chunks:inflate()}
 }else{
 const buf=new Uint8Array(size)
 let pos=0
 for await(const chunk of inflate()){buf.set(chunk,pos);pos+=chunk.length}
 entries[name]=buf
 }
 }
 return {head:head.buffer,entries,bytes,total,axisStream}
}
