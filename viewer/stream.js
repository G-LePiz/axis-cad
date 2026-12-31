// Included inside the pinned OpenSKP module by reader.py. Only materialize
// one TLV record at a time. Geometry goes straight to its owning builder.
async function* axisRecords(source,root,options){
 const {size,chunks}=source
 const iter=chunks[Symbol.asyncIterator]()
 let bytes=new Uint8Array(),offset=0,pos=0,index=0
 async function take(n,skip=false){
  let out=skip?null:new Uint8Array(n),i=0
  while(i<n){
   if(offset===bytes.length){
    const next=await iter.next()
    if(next.done)throw Error('archive')
    bytes=next.value;offset=0
   }
   const m=Math.min(n-i,bytes.length-offset)
   if(!skip)out.set(bytes.subarray(offset,offset+m),i)
   i+=m;offset+=m;pos+=m
  }
  return out
 }
 const wrappers=new Set(['F401','F901','7017','7117','F701','F801','D430','D530'])
 const groups=new Set(['8813','8913','8A13','8B13','8C13','8D13','9113','9213','9313','9713','9013','401F'])
 const geometry=new Set(['C409','B80B','AC0D','6419','2C4C','6942','6C42','5C44'])
 let count=0
 async function* walk(end,builder,keep,depth){
  if(depth>48)throw Error('nesting')
  while(pos<end){
   if(end-pos<6)throw Error('archive')
   const h=await take(6),tag=tagHexAt(h,0),n=readU32(h,2),stop=pos+n
   if(stop>end)throw Error('archive')
   if(tag==='7C15'){
    const children=[],axisBuilder=new GeometryBuilder()
    yield* walk(stop,axisBuilder,children,depth+1)
    yield {index:index++,node:{tag,children,axisBuilder,payload:new Uint8Array()}}
   }else if(tag==='F601'||wrappers.has(tag)||(builder&&groups.has(tag))){
    yield* walk(stop,tag==='F601'?root:builder,keep,depth+1)
   }else{
    if(n>16*1048576){
     // Unrecognized opaque records have no children for OpenSKP to visit.
     if(CONTAINER_TAGS.has(tag)||keep||['0602','FA01'].includes(tag))throw Error('record')
     await take(n,true)
     continue
    }
    const data=await take(n)
    const children=CONTAINER_TAGS.has(tag)?parseTlvRecursive(data,0,n):[]
    const node={tag,children,payload:children.length?new Uint8Array():data}
    if(tag==='FB01'){
     node.axisStyle=new Uint8Array(n+6)
     node.axisStyle.set(h);node.axisStyle.set(data,6)
    }
    if(builder&&geometry.has(tag)){
     if(++count>options.axisBudget)throw Error('complex')
     extractGeometryFromNodes([node],builder,options)
    }else if(keep)keep.push(node)
    else if(builder)extractGeometryFromNodes([node],builder,options)
    else yield {index:index++,node}
   }
  }
 }
 try{
  yield* walk(size,null,null,0)
  // Consume the trailer so length and CRC checks always run.
  if(offset!==bytes.length||!(await iter.next()).done)throw Error('archive')
  options.axisStage('형상 레코드 '+count.toLocaleString()+'개 확인')
 }finally{await iter.return?.()}
}
