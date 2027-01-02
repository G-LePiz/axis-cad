// Local acceleration only. Never store project edits, measurements or source files.
// Version the database entries whenever geometry, pens or reader semantics change.
const openCache=(()=>{
 const schema='0450/',MiB=1048576
 let db,epoch=0,enabled=true
 try{enabled=localStorage.getItem('axis.cache')!=='off'}catch{}
 function connect(){
  return db??=new Promise(resolve=>{
   let req
   try{req=indexedDB.open('axis-open',1)}catch{return resolve(null)}
   req.onupgradeneeded=()=>{req.result.createObjectStore('entries');req.result.createObjectStore('dates')}
   req.onsuccess=()=>resolve(req.result)
   req.onerror=req.onblocked=()=>resolve(null)
  })
 }
 async function run(write,start){
  try{
   const base=await connect()
   if(!base)return null
   return await new Promise(resolve=>{
    const tx=base.transaction(['entries','dates'],write?'readwrite':'readonly')
    let result
    tx.oncomplete=()=>resolve(result?.result??true)
    tx.onabort=tx.onerror=()=>resolve(null)
    try{result=start(tx.objectStore('entries'),tx.objectStore('dates'))}
    catch{tx.abort();resolve(null)}
   })
  }catch{return null}
 }
 async function get(key,meta=false){
  if(!key||!enabled)return null
  const token=epoch
  const value=await run(false,(entries,dates)=>(meta?dates:entries).get(schema+key))
  return token===epoch&&value!==true?value:null
 }
 function put(key,value,token,details={}){
  if(!enabled||token!==epoch||!key)return Promise.resolve(false)
  return run(true,(entries,dates)=>{
   if(token!==epoch||!enabled)return
   const id=schema+key
   const group=key.split('/')[0],limit=group==='image'?24:group==='skp'?3:2
   entries.put(value,id)
   dates.put({...details,time:Date.now()},id)
   const all=dates.openCursor(),list=[]
   all.onsuccess=()=>{
    const cursor=all.result
    if(cursor){
     if(!cursor.key.startsWith(schema)){entries.delete(cursor.key);cursor.delete()}
     else if(cursor.key!==id&&cursor.key.startsWith(schema+group+'/'))list.push([cursor.key,cursor.value])
     cursor.continue()
    }else{
     let kept=1,bytes=details.size||0
     for(const [k,entry] of list.sort((a,b)=>b[1].time-a[1].time)){
      const next=bytes+(entry.size||0)
      if(kept<limit&&(group!=='skp'||next<=256*MiB)){kept++;bytes=next}
      else{entries.delete(k);dates.delete(k)}
     }
    }
   }
  })
 }
 async function clear(){
  epoch++
  return run(true,(entries,dates)=>{entries.clear();dates.clear()})
 }
 async function settings(){
  const action=enabled?'끄고 캐시 삭제':'캐시 켜기'
  menu('열기 캐시',[action,'캐시 삭제','닫기'],async choice=>{
   if(choice==='닫기')return
   if(choice===action){
    enabled=!enabled
    try{localStorage.setItem('axis.cache',enabled?'on':'off')}catch{}
    if(enabled)return say('열기 캐시를 켰습니다')
   }
   say(await clear()?'캐시 삭제 완료 · 원본과 기록 유지':'캐시 저장소를 확인할 수 없습니다')
  },'이 기기에 DWG 변환 결과를 최대 2개, SKP 변환 결과를 최대 3개(합계 256 MiB), 재질 이미지를 최대 24개 보관합니다. 원본이 달라지면 다시 해석합니다.')
 }
 // A sample hash can locate a candidate, never validate it. Read every
 // byte in bounded chunks before trusting a matched SKP record.
 async function digest(file,active,progress=()=>{}){
  try{
   const hashes=[]
   const chunk=8*MiB,lanes=(navigator.hardwareConcurrency||1)>=4&&(memoryHint??2048)>=1024?2:1
   for(let i=0;i<file.size;i+=chunk*lanes){
    if(!active())return ''
    const tasks=[]
    for(let at=i;at<Math.min(file.size,i+chunk*lanes);at+=chunk)
     tasks.push(file.slice(at,at+chunk).arrayBuffer().then(fileKey))
    const group=await Promise.all(tasks)
    if(!group.every(Boolean)||!active())return ''
    hashes.push(...group)
    progress(Math.min(100,Math.floor(hashes.length*chunk*100/file.size)))
   }
   return await fileKey(new TextEncoder().encode(file.size+'/'+hashes.join('/')))
  }catch{return ''}
 }
 return {get,put,clear,settings,digest,get enabled(){return enabled},get epoch(){return epoch}}
})()
window.axisOpenCache=openCache

// Layout getters must not be invoked by the structured clone algorithm.
const sheetSources=new WeakMap(),restoredGrids=new WeakMap()
function drawingCacheLimit(){
 const m=drawingCapacity().available??1024
 return m<512?0:m<1024?90000:m<2048?250000:1100000
}
function packDrawing(doc,grid){
 const {model,sheets,source,...meta}=doc
 const {rows:list,...scene}=model
 const layouts=sheetSources.get(sheets)
 if((!layouts&&sheets.length)||list.length>drawingCacheLimit()||doc.metadata?.partial||doc.metadata?.unread)return
 // IDB omits non-enumerable and Symbol properties. Record original ownership
 // once per entity, plus the exact spans needed for analytic curves and snaps.
 const owners=[],links=[],rich=[],layers=[],layerIds=new Map()
 const values=new Float64Array(list.length*4),fields=new Int32Array(list.length*4)
 const keys=new Set(['p','q','l','s','block','z'])
 for(let i=0;i<list.length;i++){
  const o=list[i],j=i*4,e=o.rootEntity
  if(e?.start===i)owners.push(e)
  const arc=o[arcPart],ellipse=o[ellipsePart],poly=o.sourcePoly
  if(arc?.parts[0]===o||ellipse||poly){
   for(const [kind,v] of [['a',arc],['e',ellipse],['p',poly]])if(v?.parts[0]===o){
    const {parts,...data}=v
    links.push([i,parts.length,kind,data])
   }
  }
  if(!o.q||!Number.isInteger(o.z)||!Number.isInteger(o.s)||!Object.keys(o).every(k=>keys.has(k))){
   fields[j]=-1;rich.push(o)
   if(rich.length>130000)return
   continue
  }
  if(!layerIds.has(o.l)){layerIds.set(o.l,layers.length);layers.push(o.l)}
  fields[j]=layerIds.get(o.l);fields[j+1]=o.s;fields[j+2]=o.block??-1;fields[j+3]=o.z
  values[j]=o.p[0];values[j+1]=o.p[1];values[j+2]=o.q[0];values[j+3]=o.q[1]
 }
 return {meta,scene,layouts,grid,owners,links,values,fields,layers,rich}
}
function unpackDrawing(pack,count){
 const {meta,scene,layouts,grid,owners,links,values,fields,layers,rich}=pack
 if(values.length!==count*4||fields.length!==values.length||count>drawingCacheLimit())throw Error('cache size')
 const list=new Array(count)
 let n=0
 for(let i=0,j=0;i<count;i++,j+=4){
  if(fields[j]<0){list[i]=rich[n++];continue}
  const o={p:[values[j],values[j+1]],q:[values[j+2],values[j+3]],l:layers[fields[j]],s:fields[j+1],z:fields[j+3]}
  if(fields[j+2]>=0)o.block=fields[j+2]
  list[i]=o
 }
 for(const e of owners){
  const desc={value:e}
  for(let i=e.start;i<e.end;i++)Object.defineProperty(list[i],'rootEntity',desc)
 }
 for(const [i,len,kind,data] of links){
  const parts=list.slice(i,i+len),desc={value:{...data,parts}}
  if(kind==='a')for(const o of parts)Object.defineProperty(o,arcPart,desc)
  else if(kind==='e')Object.defineProperty(parts[0],ellipsePart,desc)
  else{
   Object.defineProperty(parts[0],'sourcePoly',desc)
   for(let j=1;j<len;j++)Object.defineProperty(parts[j],'inPoly',{value:true})
  }
 }
 if(grid)restoredGrids.set(list,grid)
 const model={...scene,rows:list}
 const doc={...meta,model,...lazySheets(layouts?.db,layouts?.blocks||[],meta.sheetNames)}
 sheetSources.delete(doc.sheets)
 return {...model,document:doc}
}
async function cachedDrawing(key){
 const id='dwg/'+key
 if(!key||!openCache.enabled||!drawingCacheLimit())return
 try{
  const info=await openCache.get(id,true)
  if(!info||info.count>drawingCacheLimit())return
  const result=unpackDrawing(await openCache.get(id),info.count)
  if(result.document.metadata?.fontReady)await document.fonts.load('400 100px AxisPretendard')
  return result
 }catch{return null}
}
function storeDrawing(key,doc,stats,fills){
 const token=openCache.epoch
 if(!key||!openCache.enabled||!drawingCacheLimit()||rows!==doc.model.rows||!rows.length)return
 const grid={tiles,extent,mainExtent,layerKey:cacheLayers}
 const save=async()=>{
  if(stats!==telemetry||dirty||token!==openCache.epoch)return
  try{
   const payload=packDrawing({...doc,model:{...doc.model,fills}},grid)
   stats.saved=!!payload&&!!await openCache.put('dwg/'+key,payload,token,{count:doc.model.rows.length})
  }catch{stats.saved=false}finally{sheetSources.delete(doc.sheets)}
 }
 if(window.requestIdleCallback)requestIdleCallback(save,{timeout:1500})
 else setTimeout(save,60)
}

// Read only embedded preview images. They have no drawing coordinates.
function openingPreview(file,skp,img){
 let url,closed=false
 const stop=()=>{closed=true;img.hidden=true;img.removeAttribute('src');if(url)URL.revokeObjectURL(url)}
 const limit=2*1048576
 async function decode(){
  const head=await file.slice(0,2048).arrayBuffer(),v=new DataView(head)
  let bytes
  if(skp){
   for(let i=0;i<512;i++){
    if(v.getUint32(i,true)!==0x04034b50)continue
    const n=v.getUint16(i+26,true),start=i+30+n+v.getUint16(i+28,true)
    if(!/^meta\/(model|preview)_thumbnail\.png$/i.test(new TextDecoder().decode(new Uint8Array(head,i+30,n))))return
    const size=v.getUint32(i+22,true),packed=v.getUint32(i+18,true),method=v.getUint16(i+8,true)
    if(!size||size>limit||packed>limit||![0,8].includes(method))return
    const part=file.slice(start,start+packed)
    const reader=(method?part.stream().pipeThrough(new DecompressionStream('deflate-raw')):part.stream()).getReader()
    bytes=new Uint8Array(size)
    let pos=0
    try{
     while(!closed){
      const {done,value}=await reader.read()
      if(done)break
      bytes.set(value,pos);pos+=value.length
     }
    }finally{await reader.cancel().catch(()=>{})}
    if(pos!==size)return
    break
   }
  }else{
   const offset=v.getUint32(13,true)+16
   const info=new DataView(await file.slice(offset,offset+256).arrayBuffer())
   for(let p=5;p<5+9*info.getUint8(4);p+=9){
    if(info.getUint8(p)!==6)continue
    const start=info.getUint32(p+1,true),size=info.getUint32(p+5,true)
    if(size>limit||start+size>file.size)return
    bytes=new Uint8Array(await file.slice(start,start+size).arrayBuffer())
    break
   }
  }
  if(!bytes||closed)return
  const header=new DataView(bytes.buffer)
  if(header.getUint32(0)!==0x89504e47||header.getUint32(4)!==0x0d0a1a0a||header.getUint32(12)!==0x49484452)return
  for(const p of [16,20])if(header.getUint32(p)<16||header.getUint32(p)>2048)return
  img.src=url=URL.createObjectURL(new Blob([bytes],{type:'image/png'}))
  await img.decode()
  if(!closed)img.hidden=false
 }
 decode().catch(()=>{})
 return stop
}
window.axisPreview=openingPreview
