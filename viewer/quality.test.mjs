import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {compact,readImage} from './compact.js'
import {packScene} from './direct.js'
import {instanceBatches} from './style.js'
import * as T from 'three'

// Minimal archive with a PNG header. Stub only the browser's decode operation.
const file=new Blob([execFileSync('python3',['-c',String.raw`
import io, struct, sys, zipfile
buf=io.BytesIO()
with zipfile.ZipFile(buf,'w',zipfile.ZIP_DEFLATED) as z:
 z.writestr('model.dat',b'geometry')
 z.writestr('materials/test/a.png',b'\x89PNG\r\n\x1a\n\0\0\0\rIHDR'+struct.pack('>II',800,400))
sys.stdout.buffer.write(buf.getvalue())
`])])
const name='materials/test/a.png'
assert.equal((await compact(file)).entries[name],undefined)
const {entries}=await compact(file,undefined,undefined,true)
const ref=entries[name].axisImage
assert.equal(entries[name].length,4)
let decodes=0
globalThis.createImageBitmap=(blob,options)=>{decodes++;return options}
const read=(image=ref,max=320000,active=true)=>readImage(file,image,512,max,()=>active)
const opts=await read()
assert.deepEqual([opts.resizeWidth,opts.resizeHeight],[512,256])
await assert.rejects(read({...ref,crc:ref.crc^1}),/crc/)
await assert.rejects(read(ref,319999),/pixels/)
await assert.rejects(read(ref,320000,false))
await assert.rejects(read({...ref,size:16777217}),/archive/)
assert.equal(decodes,1)

const prim={positions:new Float32Array(9),normals:new Float32Array(9),indices:new Uint32Array([0,1,2]),uvs:new Float32Array(6),materialIndex:0}
const scene={textures:[{axisImage:ref}],gltfMaterials:[{pbrMetallicRoughness:{baseColorTexture:{index:0}}}],
 meshResources:[{id:1,primitives:[prim]}],sceneHierarchy:{meshResourceId:1,children:[]}}
const full=packScene(scene,[{}],24),low=packScene(scene,[{}],23)
assert.equal(full.direct.materials[0].axisImage.local,ref.local)
assert(full.transfer.includes(prim.uvs.buffer))
assert(!low.transfer.includes(prim.uvs.buffer))
assert.equal(low.direct.dropped,1)
console.log('SKP texture index, decode limits and UV budget passed')

// Different placements retain distinct tags, but immutable buffers can be shared.
const largePrim=()=>({...prim,positions:new Float32Array(96),normals:new Float32Array(96).fill(1),uvs:new Float32Array(64),indices:new Uint32Array(96)})
const a=largePrim(),b=largePrim(),c=largePrim()
c.positions[7]=1
const packed=packScene({...scene,meshResources:[{id:1,primitives:[a,b,c]}]},[{}],1024)
const [first,copy,changed]=packed.direct.resources[0][1]
assert.equal(first.uv,copy.uv)
assert.equal(first.positions,copy.positions)
assert.notEqual(first.positions,changed.positions)
assert(packed.direct.saved>0)
console.log('SKP shared buffers and distinct vertex data passed')

// Render batching must preserve independent selection and visibility.
{
 const scene=new T.Scene(),model=new T.Group(),group=new T.Group()
 scene.add(model);model.add(group)
 model.position.set(-2,3,5)

 const geo=new T.BoxGeometry(),mat=new T.MeshStandardMaterial()
 const meshes=Array.from({length:9},(_,i)=>{
  const source=new T.Mesh(geo,mat)
  source.position.x=i/10
  group.add(source)
  return source
 })
 meshes[7].scale.x=-1
 meshes[8].material=mat.clone()
 meshes[8].material.transparent=true
 const batches=instanceBatches(scene,model,30)
 const [batch]=scene.children.filter(o=>o.isInstancedMesh)
 assert.equal(batches.batches,1)
 assert.equal(batches.saved,6)

 const matrix=new T.Matrix4()
 batches.begin()
 assert.equal(batch.count,7)
 assert.equal(meshes[0].visible,false)
 assert.equal(meshes[7].visible,true)
 assert.equal(meshes[8].visible,true)
 batch.getMatrixAt(0,matrix)
 assert.deepEqual(matrix.elements,meshes[0].matrixWorld.elements)
 batches.end()
 assert(meshes.every(o=>o.visible))

 meshes[0].visible=false
 meshes[1].material=mat.clone()
 batches.begin()
 assert.equal(batch.count,5)
 assert.equal(meshes[1].visible,true)
 batches.end()
 assert.equal(meshes[0].visible,false)
 assert.equal(meshes[2].visible,true)

 group.visible=false
 batches.begin()
 assert.equal(batch.visible,false)
 batches.end()
 batches.dispose()
 assert.deepEqual(scene.children,[model])
 console.log('GPU batches preserve transforms, individual visibility and material overrides')
}
