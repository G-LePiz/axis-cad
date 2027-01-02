import * as T from 'three'
import {readImage} from './compact.js'

// Track materials actually submitted to WebGL. Off-screen textures can be
// dropped without changing the model or indexing every triangle again.
export function surfaceCache({file,materialStore,fine,available,meshes,savedMaps,maps,renderer,draw,info,diag,skipped,dropped}){
 const MiB=1048576,free=available??2048
 const budget=(free<192?0:free<512?8:free<1024?16:free<2048?36:fine?108:72)*MiB
 const maxPixels=(free<1024?8:24)*MiB
 const refs=new Map(),targets=new Map(),failed=new Set(),cache=new Map()
 let hits=0,visible=new Set(),used=0,timer,busy=false,closed=false,moving=false,limited=false
 const enabled=()=>maps.getAttribute('aria-pressed')==='true'
 function seen(r,s,c,g,m){
  const ref=m.userData.axisImage
  if(ref)visible.add(ref.local)
 }
 for(const {o} of meshes){
  const m=o.material,ref=m?.userData?.axisImage
  if(!ref)continue
  if(!refs.has(ref.local))refs.set(ref.local,ref)
  if(!targets.has(ref.local))targets.set(ref.local,[])
  targets.get(ref.local).push({o,m})
  o.onBeforeRender=seen
 }
 if(!refs.size)return null
 maps.hidden=false
 function update(){
  info.textContent='재질 '+cache.size+'/'+refs.size+(limited||!budget?' · 메모리 제한':'')+(skipped||dropped||failed.size?' · 일부 기본색':'')
 }
 function attach(m,tex){
  const ref=m.userData.axisImage
  if(!ref)return
  if(!m.userData.baseRGB)m.userData.baseRGB=m.color.toArray()
  if(tex)savedMaps.set(m,tex)
  else savedMaps.delete(m)
  m.map=enabled()?tex:null
  if(m.map&&!ref.colorized)m.color.setRGB(1,1,1)
  else m.color.fromArray(m.userData.baseRGB)
  m.needsUpdate=true
 }
 function apply(key,tex){
  const changed=new Set()
  for(const {o,m} of targets.get(key)||[]){
   if(m.userData.axisImage.local!==key)continue
   for(const mat of [m,o.material])if(!changed.has(mat)){changed.add(mat);attach(mat,tex)}
  }
  for(const m of savedMaps.keys())if(m.userData.axisImage?.local===key&&!changed.has(m))attach(m,tex)
 }
 function evict(key){
  const entry=cache.get(key)
  apply(key,null);cache.delete(key);used-=entry.bytes
  entry.tex.dispose();entry.tex.image.close()
 }
 function schedule(){
  if(!busy&&!closed&&!moving&&enabled()&&!timer&&budget)timer=setTimeout(pump,free<1024?35:12)
 }
 async function pump(){
  timer=0
  if(closed||moving||!enabled())return
  let id
  for(const key of visible)if(!cache.has(key)&&!failed.has(key)){id=key;break}
  if(id===undefined)return
  const limit=Math.min(free<1024?768:fine?3072:2048,renderer.capabilities.maxTextureSize,
   Math.max(128,2**Math.floor(Math.log2(Math.sqrt(budget/(6*Math.max(1,visible.size)))))))
  for(const key of cache.keys()){
   if(used+6*limit*limit<=budget&&cache.size<256)break
   if(!visible.has(key))evict(key)
  }
  const allowed=Math.min(limit,Math.floor(Math.sqrt((budget-used)/6)))
  if(allowed<128||cache.size>=256){limited=true;update();return}
  busy=true
  let bitmap
  try{
   const ref=refs.get(id)
   const store=materialStore&&ref.size<=2*MiB&&ref.packed<=2*MiB?materialStore:null
   bitmap=await readImage(file,ref,allowed,maxPixels,()=>!closed,store,()=>hits++)
   const bytes=bitmap.width*bitmap.height*6
   if(closed||used+bytes>budget){bitmap.close();return}
   const tex=new T.Texture(bitmap)
   tex.colorSpace=T.SRGBColorSpace;tex.flipY=false
   tex.wrapS=tex.wrapT=T.RepeatWrapping
   tex.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy())
   tex.needsUpdate=true
   cache.set(id,{tex,bytes});used+=bytes
   apply(id,tex)
  }catch{if(!closed)failed.add(id)}
  finally{
   busy=false
   if(!closed){update();draw()}
  }
 }
 diag.push('보이는 재질 우선 · '+refs.size+'개 · 이미지 예산 '+budget/MiB+' MiB · 판독 제한 '+skipped+'개 · UV 생략 '+dropped+'개')
 update()
 return {
  begin(move){moving=move;visible.clear()},
  finish:schedule,
  report:()=>info.textContent+' · 이미지 '+(used/MiB).toFixed(1)+' MiB · 실패 '+failed.size+'개 · 재질 캐시 '+hits+'개',
  dispose(){closed=true;clearTimeout(timer);for(const group of targets.values())for(const {o} of group)o.onBeforeRender=()=>{}}
 }
}
