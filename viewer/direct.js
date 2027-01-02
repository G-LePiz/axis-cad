// Send transferable buffers once per mesh definition, independent of placement count.
export function packScene(scene,materials,uvBudget=0){
 let dropped=0
 if(uvBudget)materials.forEach((mat,i)=>{
  const src=scene.gltfMaterials[i],index=src?.pbrMetallicRoughness?.baseColorTexture?.index
  const image=scene.textures[index]?.axisImage
  if(image)mat.axisImage={...image,colorized:!!src.extras?.sketchup?.colorized}
 })
 const transfer=new Set(),pool=new Map()
 // Equal definitions with different finishes can share immutable vertex data.
 // A sampled signature is only a lookup hint. Verify every byte before reuse.
 let saved=0
 function share(a){
  if(!a||a.byteLength<96)return a
  const bytes=new Uint8Array(a.buffer,a.byteOffset,a.byteLength)
  let h=0
  for(let j=0;j<24;j++)h=(Math.imul(h,31)+bytes[Math.floor(j*bytes.length/24)])|0
  const key=a.constructor.name+':'+bytes.length+':'+h,prior=pool.get(key)
  if(!prior){if(pool.size<50000)pool.set(key,a);return a}
  const b=new Uint8Array(prior.buffer,prior.byteOffset,prior.byteLength)
  for(let i=0;i<b.length;i++)if(bytes[i]!==b[i])return a
  if(a.buffer!==prior.buffer)saved+=bytes.length
  return prior
 }
 let bytes=0,instances=0
 function node(n){
  instances++
  return {matrix:n.matrix,name:n.name||n.definitionName,tag:n.ownLayer,id:n.meshResourceId,children:n.children.map(node)}
 }
 const resources=scene.meshResources.map(r=>[r.id,r.primitives.map(p=>{
  const {materialIndex,axisTag}=p,positions=share(p.positions),normals=share(p.normals)
  const indices=share(positions.length/3<65536?new Uint16Array(p.indices):p.indices)
  let uv
  if(materials[materialIndex]?.axisImage&&p.uvs){
   if(p.uvs.byteLength<=uvBudget){uv=share(p.uvs);uvBudget-=uv.byteLength}
   else dropped++
  }
  for(const {buffer} of [positions,normals,indices,uv].filter(Boolean)){
   if(!transfer.has(buffer))bytes+=buffer.byteLength
   transfer.add(buffer)
  }
  return {uv,positions,normals,indices,materialIndex,axisTag}
 })])
 const root=node(scene.sceneHierarchy)
 return {direct:{resources,root,materials,dropped,saved},transfer:Array.from(transfer),bytes,instances}
}

export function unpackScene(T,data){
 const it=buildScene(T,data)
 for(;;){const r=it.next();if(r.done)return r.value}
}
export async function stagedScene(T,data,update){
 const it=buildScene(T,data)
 let time=performance.now()
 for(;;){
 const r=it.next()
 if(r.done)return r.value
 if(performance.now()-time>14){
 if(!update(r.value))throw Error('closed')
 await new Promise(resolve=>setTimeout(resolve,0));time=performance.now()
 }
 }
}
function* buildScene(T,{resources,root,materials}){
 const palette=materials.map(m=>{
  const p=m.pbrMetallicRoughness,[r,g,b,a=1]=p.baseColorFactor,blend=m.alphaMode==='BLEND'
  const material=new T.MeshStandardMaterial({name:m.name||"",color:new T.Color(r,g,b),metalness:p.metallicFactor,roughness:p.roughnessFactor,
   side:m.doubleSided?T.DoubleSide:T.FrontSide,opacity:a,transparent:blend,depthWrite:!blend,alphaTest:m.alphaMode==='MASK'?0.5:0})
  if(m.axisImage)material.userData.axisImage=m.axisImage
  return material
 })
 const defs=new Map(),flat=new Map(),buffers=new WeakMap(),shared=new WeakMap()
 function attribute(array,n){
  if(!buffers.has(array))buffers.set(array,new T.BufferAttribute(array,n))
  return buffers.get(array)
 }
 let count=0
 for(const [id,parts] of resources){
 defs.set(id,parts.map(p=>{
  // Reuse GPU geometry for byte-identical primitives, retaining per-object tags.
  const matches=shared.get(p.positions)||[]
  const match=matches.find(q=>q.normals===p.normals&&q.indices===p.indices&&q.uv===p.uv&&q.axisTag===p.axisTag)
  const geo=match?.geo||new T.BufferGeometry()
  if(!match){
  if(matches.length<8){matches.push({...p,geo});shared.set(p.positions,matches)}
  geo.setAttribute('position',attribute(p.positions,3))
  geo.setAttribute('normal',attribute(p.normals,3))
  geo.setIndex(attribute(p.indices,1))
  geo.userData.axisTag=p.axisTag
  if(p.uv)geo.setAttribute('uv',attribute(p.uv,2))
  }
  let mat=palette[p.materialIndex]
  if(!p.uv&&mat.userData.axisImage){
   if(!flat.has(mat)){const fallback=mat.clone();delete fallback.userData.axisImage;flat.set(mat,fallback)}
   mat=flat.get(mat)
  }
  return [geo,mat]
 }))
 if(++count%128===0)yield '형상 정의 '+count+' / '+resources.length
 }
 count=0
 function* build(n){
  const group=new T.Group()
  group.name=n.name||''
  group.userData.axisGroup=n.tag||''
  group.matrix.fromArray(n.matrix)
  group.matrixAutoUpdate=false
  for(const [geo,mat] of defs.get(n.id)||[])group.add(new T.Mesh(geo,mat))
  if(++count%128===0)yield '모델 조립 · '+count.toLocaleString()+'개'
  for(const child of n.children)group.add(yield* build(child))
  return group
 }
 const model=new T.Group()
 model.add(yield* build(root))
 return model
}
