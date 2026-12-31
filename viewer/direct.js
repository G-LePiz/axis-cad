// Send transferable buffers once per mesh definition, independent of placement count.
export function packScene(scene,materials,uvBudget=0){
 let dropped=0
 if(uvBudget)materials.forEach((mat,i)=>{
  const src=scene.gltfMaterials[i],index=src?.pbrMetallicRoughness?.baseColorTexture?.index
  const image=scene.textures[index]?.axisImage
  if(image)mat.axisImage={...image,colorized:!!src.extras?.sketchup?.colorized}
 })
 const transfer=new Set()
 let bytes=0,instances=0
 function node(n){
  instances++
  return {matrix:n.matrix,name:n.name||n.definitionName,tag:n.ownLayer,id:n.meshResourceId,children:n.children.map(node)}
 }
 const resources=scene.meshResources.map(r=>[r.id,r.primitives.map(p=>{
  const {positions,normals,materialIndex,axisTag}=p
  const indices=positions.length/3<65536?new Uint16Array(p.indices):p.indices
  let uv
  if(materials[materialIndex]?.axisImage&&p.uvs){
   if(p.uvs.byteLength<=uvBudget){uv=p.uvs;uvBudget-=uv.byteLength}
   else dropped++
  }
  for(const {buffer} of [positions,normals,indices,uv].filter(Boolean)){
   if(!transfer.has(buffer))bytes+=buffer.byteLength
   transfer.add(buffer)
  }
  return {uv,positions,normals,indices,materialIndex,axisTag}
 })])
 const root=node(scene.sceneHierarchy)
 return {direct:{resources,root,materials,dropped},transfer:Array.from(transfer),bytes,instances}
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
 const defs=new Map(),flat=new Map()
 let count=0
 for(const [id,parts] of resources){
 defs.set(id,parts.map(p=>{
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.BufferAttribute(p.positions,3))
  geo.setAttribute('normal',new T.BufferAttribute(p.normals,3))
  geo.setIndex(new T.BufferAttribute(p.indices,1))
  geo.userData.axisTag=p.axisTag
  let mat=palette[p.materialIndex]
  if(p.uv)geo.setAttribute('uv',new T.BufferAttribute(p.uv,2))
  else if(mat.userData.axisImage){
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
