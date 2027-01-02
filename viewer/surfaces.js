import * as T from 'three'
import {readImage} from './compact.js'

// Track materials actually submitted to WebGL. Off-screen textures can be
// dropped without changing the model or indexing every triangle again.
export function surfaceCache({file,materialStore,preparation,fine,available,meshes,savedMaps,maps,renderer,draw,info,diag,skipped,dropped}){
 const MiB=1048576,free=available??2048
 const budget=(free<192?0:free<512?8:free<1024?16:free<2048?36:fine?108:72)*MiB
 const maxPixels=(free<1024?8:24)*MiB
 const refs=new Map(),targets=new Map(),failed=new Map(),cache=new Map()
 let hits=0,visible=new Set(),used=0,timer,busy=false,closed=false,moving=false,limited=false
 let firstTexture=0,totalDecode=0,lastMotion=performance.now(),nativeHits=0,scaled=0
 const previewFirst=(fine&&free>=2048&&file.size>128*MiB)||!!preparation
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
  let shown=0,errors=0
  for(const key of visible){if(cache.has(key))shown++;else if(failed.has(key))errors++}
  const pending=visible.size-shown-errors
  const detail=pending?' · 적용 중 '+pending+'개':''
  const outside=refs.size-visible.size
  const text=(!enabled()?'재질 숨김':visible.size?'화면 재질 '+shown+'/'+visible.size+detail:'현재 화면에 재질 없음')
   +(enabled()&&errors?' · 일부 기본색 '+errors+'개':'')
   +(enabled()&&outside?' · 화면 밖 '+outside+'개':'')
   +(enabled()&&visible.size&&(limited||!budget)?' · 메모리 제한':'')
  if(info.textContent!==text)info.textContent=text
  const chip=document.getElementById('s3Loading')
  chip.hidden=!(enabled()&&budget&&pending>0&&!closed)
  if(!chip.hidden)chip.textContent='재질 불러오는 중 '+shown+' / '+visible.size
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
  update()
  if(!enabled()||!budget||closed)return
  if(preparation&&free>=768&&!moving){
   const next=[]
   for(const key of visible){
    if(!cache.has(key)&&!failed.has(key))next.push(refs.get(key))
    if(next.length===4)break
   }
   preparation.prefetch(next)
  }
  if(!busy&&!moving&&!timer&&!document.hidden)timer=setTimeout(pump,free<1024?30:8)
 }
 async function pump(){
  timer=0
  if(closed||moving||document.hidden||!enabled())return
  let id
  for(const key of visible)if(!cache.has(key)&&!failed.has(key)){id=key;break}
  const limit=Math.min(free<1024?768:fine?3072:2048,renderer.capabilities.maxTextureSize,
   Math.max(128,2**Math.floor(Math.log2(Math.sqrt(budget/(6*Math.max(1,visible.size)))))))
  let prior
  if(id===undefined&&previewFirst){
   for(const key of visible){
    const entry=cache.get(key)
    if(entry?.preview&&limit>entry.edge*1.35){id=key;prior=entry;break}
   }
   if(prior&&performance.now()-lastMotion<650){timer=setTimeout(pump,650);return}
  }
  if(id===undefined)return
  const target=previewFirst&&!prior?Math.min(768,limit):limit
  for(const key of cache.keys()){
   if(used+(prior?0:6*target*target)<=budget&&(prior||cache.size<256))break
   if(!visible.has(key))evict(key)
  }
  const allowed=Math.min(target,Math.floor(Math.sqrt((budget-used+(prior?.bytes||0))/6)))
  if(allowed<128||!prior&&cache.size>=256){limited=true;update();return}
  if(prior)prior.preview=false
  const start=performance.now()
  busy=true
  let bitmap
  try{
   const ref=refs.get(id)
   const store=materialStore&&ref.size<=2*MiB&&ref.packed<=2*MiB?materialStore:null
   if(preparation&&!prior&&free>=768){
    bitmap=await preparation.take(ref,allowed,()=>!closed,600)
    if(bitmap)nativeHits++
   }
   let fallbackScale=false
   if(!bitmap){
    try{bitmap=await readImage(file,ref,allowed,maxPixels,()=>!closed,store,()=>hits++)}
    catch(error){
     if(error.message!=='pixels')throw error
     bitmap=await preparation?.take(ref,allowed,()=>!closed,3500)
     if(!bitmap)throw error
     nativeHits++;scaled++;fallbackScale=true
    }
   }
   const bytes=bitmap.width*bitmap.height*6
   if(closed||used+bytes-(prior?.bytes||0)>budget){bitmap.close();return}
   const tex=new T.Texture(bitmap)
   tex.colorSpace=T.SRGBColorSpace;tex.flipY=false
   tex.wrapS=tex.wrapT=T.RepeatWrapping
   tex.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy())
   tex.needsUpdate=true
   const edge=Math.max(bitmap.width,bitmap.height)
   cache.set(id,{tex,bytes,edge,preview:previewFirst&&!prior&&!fallbackScale&&target<limit&&edge>=allowed-1})
   used+=bytes-(prior?.bytes||0)
   apply(id,tex)
   if(prior){prior.tex.dispose();prior.tex.image.close()}
   if(!firstTexture){firstTexture=1;diag.push('첫 재질 표시 · 판독·디코딩 '+Math.round(performance.now()-start)+' ms')}
  }catch(error){
   if(!closed){
    const reason={pixels:'원본 픽셀 한도',image:'이미지 형식',crc:'CRC 불일치',archive:'ZIP 구조'}[error.message]||'이미지 디코딩'
    failed.set(id,reason)
   }
  }
  finally{
   totalDecode+=performance.now()-start
   busy=false
   if(!closed){update();draw();if(!document.hidden)schedule()}
  }
 }
 diag.push('보이는 재질 우선 · '+refs.size+'개 · 이미지 예산 '+budget/MiB+' MiB · 판독 제한 '+skipped+'개 · UV 생략 '+dropped+'개')
 update()
 return {
  begin(move){moving=move;if(move)lastMotion=performance.now();visible.clear()},
  finish:schedule,
  report:()=>info.textContent+' · 적용 합계 '+cache.size+'/'+refs.size+' · 이미지 '+(used/MiB).toFixed(1)+' MiB · 실패 '+failed.size+'개'+(failed.size?' ('+[...new Set(failed.values())].join(', ')+')':'')+' · 재질 캐시 '+hits+'개 · Android 준비 '+nativeHits+'개 · 픽셀 한도 축소 '+scaled+'개 · 디코딩 누계 '+Math.round(totalDecode)+' ms',
  dispose(){closed=true;document.getElementById('s3Loading').hidden=true;clearTimeout(timer);for(const group of targets.values())for(const {o} of group)o.onBeforeRender=()=>{}}
 }
}
