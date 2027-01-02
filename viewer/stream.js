// Included inside the pinned OpenSKP module by reader.py. Only materialize
// one TLV record at a time. Geometry goes straight to its owning builder.
async function* axisRecords(source,root,options){
 const {size,chunks}=source
 const iter=chunks[Symbol.asyncIterator]()
 let bytes=new Uint8Array(),offset=0,pos=0,index=0
 function take(n,skip=false){
  if(offset+n>bytes.length)return across(n,skip)
  const begin=offset
  offset+=n;pos+=n
  return skip?null:bytes.subarray(begin,offset)
 }
 async function across(n,skip){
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
 // Top-level leaf payloads consumed by the pinned reader. Always keep
 // nested records, typed containers, styles, cameras and page catalogs.
 const leaves=new Set(['0602','0702','0802','FA01','FB01','C832','993A'])
 const groups=new Set(['8813','8913','8A13','8B13','8C13','8D13','9113','9213','9313','9713','9013','401F'])
 const geometry=new Set(['C409','B80B','AC0D','6419','2C4C','6942','6C42','5C44'])
 let count=0,weight=0,ordinal=0,skipped=0
 const scan=options.axisScan,omit=options.axisOmit
 const weights={'C409':.45,'B80B':.4,'AC0D':2.5,'6419':3}
 const noEdgeData={set(){},get(){},size:0}
 function prepare(b){
  // Rendering needs endpoints and smoothing flags, not analytic curve exports.
  if(options.includeCurveSets===false){b.edgeLayers=noEdgeData;b.edgeCurves=noEdgeData}
  return b
 }
 prepare(root)
 async function* walk(end,builder,keep,depth){
  if(depth>48)throw Error('nesting')
  while(pos<end){
   if(end-pos<6)throw Error('archive')
   const header=take(6),h=header instanceof Uint8Array?header:await header
   const tag=tagHexAt(h,0),n=readU32(h,2),stop=pos+n
   if(stop>end)throw Error('archive')
   if(tag==='7C15'){
    const seq=ordinal++
    const children=[],axisBuilder=prepare(new GeometryBuilder())
    axisBuilder.axisSkip=omit?.has(seq)
    if(axisBuilder.axisSkip)skipped++
    yield* walk(stop,axisBuilder,children,depth+1)
    if(scan){
     const id=extractEntityId({children})
     if(id==null||scan.has(id))throw Error('ambiguous')
     scan.set(id,{seq,refs:axisBuilder.instances.map(i=>i.refIdx)})
    }else yield {index:index++,node:{tag,children,axisBuilder,payload:new Uint8Array()}}
   }else if(tag==='F601'||wrappers.has(tag)||(builder&&groups.has(tag))){
    yield* walk(stop,tag==='F601'?root:builder,keep,depth+1)
   }else{
    if(builder&&geometry.has(tag)&&(builder.axisSkip||scan&&tag!=='6419')){
     const skippedBytes=take(n,true)
     if(skippedBytes)await skippedBytes
     continue
    }
    if(!builder&&!keep&&!CONTAINER_TAGS.has(tag)&&!leaves.has(tag)){
     const skippedBytes=take(n,true)
     if(skippedBytes)await skippedBytes
     continue
    }
    if(n>16*1048576){
     // Unrecognized opaque records have no children for OpenSKP to visit.
     if(CONTAINER_TAGS.has(tag)||keep||['0602','FA01'].includes(tag))throw Error('record')
     await take(n,true)
     continue
    }
    const piece=take(n)
    let data=piece instanceof Uint8Array?piece:await piece
    // Copy retained metadata so small records cannot pin whole stream chunks.
    if(keep&&!geometry.has(tag)&&data.buffer.byteLength>n*4)data=data.slice()
    const children=CONTAINER_TAGS.has(tag)?parseTlvRecursive(data,0,n):[]
    const node={tag,children,payload:children.length?new Uint8Array():data}
    if(tag==='FB01'){
     node.axisStyle=new Uint8Array(n+6)
     node.axisStyle.set(h);node.axisStyle.set(data,6)
    }
    if(builder&&geometry.has(tag)){
     count++
     weight+=Math.max(weights[tag]??1,n/2048)
     if(count%250000===0)options.axisStage('형상 '+count.toLocaleString()+'개 · 예산 '+Math.ceil(weight*100/options.axisBudget)+'%')
     if(weight>options.axisBudget||count>Math.min(12000000,options.axisBudget*2.5)){
      options.axisStage('보호 중단 · 형상 '+count+' · 가중치 '+Math.ceil(weight)+' / '+options.axisBudget)
      throw Error('complex')
     }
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
  if(skipped)options.axisStage('미사용 정의 '+skipped+'개 생략')
  options.axisStage('형상 레코드 '+count.toLocaleString()+'개 확인')
 }finally{await iter.return?.()}
}

export async function axisUnused(source,axisStage,axisBudget){
 const root=new GeometryBuilder(),defs=new Map()
 const options={axisStage,axisBudget,axisScan:defs,includeCurveSets:false}
 for await(const node of axisRecords(source,root,options)){
  // An opaque top-level instance/definition could contain other references.
  if(findChildTag([node.node],'6419')||findChildTag([node.node],'7C15'))return null
 }
 const pending=root.instances.map(i=>i.refIdx),used=new Set()
 while(pending.length){
  const id=pending.pop()
  if(used.has(id))continue
  const def=defs.get(id)
  if(!def)return null
  used.add(id)
  for(const ref of def.refs)pending.push(ref)
 }
 const omit=new Set()
 for(const [id,d] of defs)if(!used.has(id))omit.add(d.seq)
 axisStage('사용 정의 '+used.size+' / '+defs.size)
 return omit
}
