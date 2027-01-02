import {presentation} from './style.js'
import {prepareSkp} from './preparation.js'
import {stagedScene} from './direct.js'
import {modelTools} from './tools.js'
import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
const el=id=>document.getElementById(id)
const dialog=el('space3d'),host=el('scene3'),status=el('s3Status'),bar=el('s3Bar')
const retry=status.querySelector('button')
let cleanup=()=>{}
function release(model){
 const geometries=new Set(),materials=new Set(),textures=new Set()
 model?.traverse(o=>{
 if(o.geometry)geometries.add(o.geometry)
 for(const m of [].concat(o.material||[]))materials.add(m)
 })
 for(const m of materials){
 for(const v of Object.values(m))if(v?.isTexture)textures.add(v)
 m.dispose()
 }
 for(const t of textures){t.source?.data?.close?.();t.dispose()}
 for(const g of geometries)g.dispose()
}
async function historyKey(file){
 try{
 const part=65536
 const bytes=file.size<=4194304?await file.arrayBuffer():await new Blob([0,.25,.5,.75,1].map(v=>{
 const start=Math.floor((file.size-part)*v)
 return file.slice(start,start+part)
 })).arrayBuffer()
 const id=await window.fileKey(bytes)
 return id?'axis.3d.'+file.size+'.'+id:''
 }catch{return ''}
}
function open(file,textures=true,bypass=false){
 cleanup()
 const key=historyKey(file)
 const started=performance.now()
 const diag=['AXIS CAD 1.9.7 · 3D',file.name.toLowerCase().endsWith('.skp')?'SKP':'GLB',file.size+' bytes',navigator.userAgent]
 let version='확인 중',outcome='처리 중'
 file.slice(0,128).arrayBuffer().then(b=>{
 const h=new TextDecoder('utf-16le').decode(b)
 version=h.match(/\{[0-9.]+\}/)?.[0]||'버전 정보 없음'
 }).catch(()=>{version='헤더 확인 실패'})
 const elapsed=()=>Math.round(performance.now()-started)+' ms'
 el('s3Report').onclick=()=>window.saveBytes('txt',new TextEncoder().encode([...diag,version,outcome,tools?.report()||'',style?.report()||''].join('\n')))
 el('s3Info').textContent=''
 let tools,style,live=true,worker,model,renderer,controls,resize,url,frame=0,timer
 const cache=window.axisOpenCache,token=cache.epoch
 let endPreview=()=>{},fromDisk=false,cacheID='',materialStore=null
 let preparation,unpause,jobPoll,redraw,reportedAt=0,parsing=true
 const foreground=()=>!document.hidden&&(window.Device?.skpForeground?.()??true)
 const resume=()=>{
  if(!live||!foreground())return
  if(unpause){const resolve=unpause;unpause=null;resolve()}
  else redraw?.()

 }
 const notify=el('s3Notify')
 const stopWorker=()=>{clearTimeout(timer);worker?.terminate();worker=null;if(url)URL.revokeObjectURL(url);url=null}
 cleanup=()=>{
 live=false;clearInterval(jobPoll);preparation?.dispose()
 if(unpause){unpause();unpause=null}
 document.removeEventListener('visibilitychange',resume)
 if(window.axisSkpVisibility===resume)delete window.axisSkpVisibility
 notify.hidden=true;notify.onclick=null
 endPreview();stopWorker();cancelAnimationFrame(frame);resize?.disconnect();style?.dispose();tools?.dispose();controls?.dispose()
 release(model)
 if(renderer){renderer.domElement.remove();renderer.dispose();renderer.forceContextLoss()}
 retry.onclick=null;bar.onclick=null;cleanup=()=>{}
 }
 const meter=status.querySelector('progress')
 meter.max=100;meter.removeAttribute('value')
 let phase='',since=0,firstPaint=true
 const stage=text=>{
  const pct=/^(모델 판독|원본 검증) (\d+)%/.exec(text)
  let label=text
  if(pct){
   const value=Number(pct[2])
   meter.value=value
   if(phase!==pct[1]){phase=pct[1];since=performance.now()}
   const ms=performance.now()-since
   if(ms>1000&&value>=5&&value<100)label+=' · 이 단계 약 '+Math.ceil(ms*(100-value)/value/1000)+'초 남음'
  }else{phase='';meter.removeAttribute('value')}
  if(preparation&&performance.now()-reportedAt>500){
   reportedAt=performance.now()
   preparation.phase(pct?pct[1]:text,pct?Number(pct[2]):-1,parsing)
  }
  status.querySelector('span').textContent=label
  if(diag.length<600)diag.push(elapsed()+' · '+text)
 }
 const fail=msg=>{
 if(!live)return
 outcome=msg
 cleanup()
 bar.hidden=true;status.hidden=false;stage(msg);el('s3Cancel').textContent='닫기'
 status.querySelector('progress').hidden=true
 retry.hidden=!textures||!file.name.toLowerCase().endsWith('.skp')
 retry.onclick=()=>open(file,false)
 }
 if(!dialog.open)dialog.show()
 document.body.classList.remove('paired');el('s3Split').textContent='분할'
 el('s3Split').onclick=()=>{const on=document.body.classList.toggle('paired');el('s3Split').textContent=on?'단독':'분할'}
 dialog.querySelector('.modelName').textContent=file.name
 bar.hidden=true;status.hidden=false;retry.hidden=true
 status.querySelector('progress').hidden=false
 el('s3Cancel').textContent='열기 취소'
 el('s3Name').textContent=file.name;el('s3Name').dataset.size=(file.size/1e6).toFixed(1)+' MB'
 el('s3Loading').hidden=true
 stage('기기에서 모델 읽는 중')
 const wire=bar.querySelector('[data-mode=wire]')
 wire.setAttribute('aria-pressed','false')
 const available=window.Device?.drawingHeadroom?.()??null
 let tight=available!==null&&available<1024,recovery=false
 const large=file.size>64*1024*1024
 if(large&&!bypass&&!confirm('약 '+Math.ceil(file.size/1048576)+' MiB 모델입니다. 메모리가 부족하면 앱이 종료될 수 있습니다. 2D 작업을 저장한 뒤 진행하세요. 계속할까요?')){dialog.close();return}
 const skp=/\.skp$/i.test(file.name)
 let mode='균형 보기'
 try{if(skp)mode=localStorage.getItem('axis.skpMode')||mode}catch{}
 if(mode==='빠른 보기')textures=false
 const fine=mode==='고화질 보기'&&!tight
 if(skp)diag.push('열기 모드 · '+mode)
 if(skp)endPreview=window.axisPreview(file,true,el('s3Thumbnail'))
 if(skp&&available!==null&&available<192)textures=false
 diag.push(!textures?'재질 이미지 생략':skp&&(large||tight)?'선택 재질 보기':'기본 보기')
 if(skp){
  preparation=prepareSkp(file)
  if(preparation){
   diag.push('Android 백그라운드 준비 작업 시작')
   notify.hidden=preparation.notifications()
   notify.onclick=()=>{preparation.askNotifications();notify.hidden=true}
   document.addEventListener('visibilitychange',resume)
   window.axisSkpVisibility=resume
   jobPoll=setInterval(()=>{
    if(!preparation.active())fail('백그라운드 준비 작업을 취소했습니다.')
   },650)
  }
 }
 const canCache=skp&&!bypass&&cache.enabled&&(available??2048)>=512
 const maxBytes=(tight?12:Math.min(192,Math.floor((available??2048)/16)))*1048576
 const active=()=>live&&token===cache.epoch&&cache.enabled
 let fingerprint
 const verify=()=>fingerprint??=cache.digest(file,active,p=>{if(live&&!status.hidden)stage("원본 검증 "+p+"%")})
 // Verify each texture against its own compressed bytes. This avoids
 // reading hundreds of megabytes of unrelated data for one visible tile.
 function imageStore(){
  return {
   get:id=>active()?cache.get('image/'+id):null,
   put:(id,bytes)=>active()?cache.put('image/'+id,bytes,token):null
  }
 }
 async function saveModel(data){
  if(!cacheID||!active()||data.missing||data.direct?.dropped)return
  const size=data.result?.byteLength??data.cost
  if(!size||size>maxBytes){diag.push('캐시 용량 제한 · '+Math.round(size/1048576)+' MiB');return}
  if(size>32*1048576&&navigator.storage?.estimate){
   const room=await navigator.storage.estimate()
   if(room.quota-room.usage<size*2){diag.push('기기 저장 공간 부족 · 캐시 생략');return}
  }
  // A sparse archive can be much cheaper to parse selectively than to
  // validate in full. Its materials still use the independent image store.
  if(large&&size*32<file.size&&performance.now()-started<6000){diag.push('희소 모델 · 원본 선택 판독');return}
  const verifyStart=performance.now()
  const hash=await verify()
  if(live)diag.push('캐시 저장용 원본 검증 '+Math.round(performance.now()-verifyStart)+' ms')
  if(!hash||!active())return
  const ok=await cache.put(cacheID,{hash,data},token,{hash,size})
  if(live)diag.push(ok?'기기 캐시 저장 완료':'기기 캐시 저장 생략')
 }
 const watch=()=>{
  clearTimeout(timer)
  timer=setTimeout(()=>{
   if(preparation?.active()&&!foreground())watch()
   else fail('모델 처리 시간이 초과됐습니다. 더 작은 사본으로 시도하세요.')
  },large?360000:180000)
 }
 const receive=async({data})=>{
 if(!live)return
 if(data.stage){watch();stage(data.stage);return}
 stopWorker()
 if(data.error){
  if(skp&&data.recoverable&&!recovery){
   recovery=true;textures=false;tight=true;cacheID='';materialStore=null
   stage('자동 경량 복구 · 재질 이미지 제외 · 한 번만 재시도')
   try{launch()}catch{fail('경량 판독기를 시작할 수 없습니다.')}
   return
  }
  fail(data.error);return
 }
 parsing=false
 let savingInBackground=false
 if(preparation&&!foreground()){
  stage('형상 준비 완료 · 앱으로 돌아오면 표시')
  if(textures&&data.direct){
   const unique=new Map()
   for(const mat of data.direct.materials){
    const ref=mat.axisImage
    if(ref)unique.set(ref.local,ref)
    if(unique.size>=4)break
   }
   preparation.prefetch(unique.values())
  }
  if(!fromDisk&&cacheID){savingInBackground=true;saveModel(data).catch(()=>{})}
  preparation.phase('형상 준비 완료',100,false)
  await new Promise(resolve=>{unpause=resolve;resume()})
  if(!live)return
  diag.push(elapsed()+' · 앱 복귀 후 준비된 형상 표시')
 }
 stage('3D 화면 구성 중')
 try{
 const manager=new T.LoadingManager()
 manager.setURLModifier(s=>{if(!s.startsWith('blob:'))throw Error('external URI');return s})
 let missingImage=false
 manager.onError=()=>{missingImage=true}
 const result=data.direct?{scene:await stagedScene(T,data.direct,t=>{if(live)stage(t);return live})}:await new GLTFLoader(manager).parseAsync(data.result,'')
 if(!live){release(result.scene);return}
 const storage=await key
 if(!live){release(result.scene);return}
 model=result.scene
 // Keep translucent finishes from occluding the surfaces behind them.
 if(skp)model.traverse(o=>{
  if(o.isMesh)for(const m of [].concat(o.material)){
   if(m.opacity<1){m.transparent=true;m.depthWrite=false;m.alphaTest=0}
  }
 })
 const bounds=new T.Box3().setFromObject(model),center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3())
 if(bounds.isEmpty()||!Number.isFinite(size.length())||!size.length())return fail('표시할 수 있는 면이 없습니다.')
 const scene=new T.Scene()
 model.position.sub(center);scene.add(model)
 const sky=new T.HemisphereLight(0xffffff,0xb1c2d8,1.95);scene.add(sky)
 const sun=new T.DirectionalLight(0xfff6df,2.05)
 sun.position.set(-3,7,4);scene.add(sun)
 let triangles=0
 model.traverse(m=>{if(m.isMesh)triangles+=((m.geometry.index||m.geometry.attributes.position).count/3)*(m.isInstancedMesh?m.count:1)})
 const radius=size.length()/2
 let camera=new T.OrthographicCamera(-1,1,1,-1,radius/10000,30*radius)
 if(triangles>1500000||document.body.classList.contains("paired"))tight=true
 const canvas=document.createElement('canvas'),context=canvas.getContext('webgl2',{alpha:true,antialias:!tight})
 if(!context)return fail('이 기기에서는 WebGL 2를 사용할 수 없습니다. Android WebView를 확인하세요.')
 renderer=new T.WebGLRenderer({canvas,context,alpha:true,antialias:!tight})
 canvas.addEventListener('webglcontextlost',()=>fail('그래픽 메모리가 부족합니다. 모델을 다시 열어 주세요.'))
 host.append(canvas)
 controls=new OrbitControls(camera,canvas)
 controls.minZoom=.08;controls.maxZoom=500;controls.screenSpacePanning=true
 const draw=()=>{if(live&&!frame&&foreground())frame=requestAnimationFrame(()=>{frame=0;if(live&&foreground()){const calls=style.render(camera,tools);if(firstPaint){firstPaint=false;diag.push(elapsed()+' · 첫 GPU 프레임 제출 · '+calls+'회')}}})}
 redraw=draw
 style=presentation({renderer,scene,controls,host,sun,sky,draw,skp,large,tight,triangles,diag,model,radius,fine,available})
 const ortho=camera
 const perspective=new T.PerspectiveCamera(60,1,Math.min(.025,radius/1000),radius*40+10)
 const switchTo=cam=>{
 camera=cam;controls.object=cam;controls.minDistance=.02;controls.maxDistance=radius*20+10
 controls.update();draw()
 }
 let walking=false,look=null,collision=true
 const leave=()=>{walking=false;look=null;controls.enabled=true}
 canvas.addEventListener('pointerdown',e=>{
 if(!walking||!e.isPrimary)return
 look={id:e.pointerId,x:e.clientX,y:e.clientY}
 canvas.setPointerCapture(e.pointerId)
 })
 canvas.addEventListener('lostpointercapture',()=>look=null)
 canvas.addEventListener('pointermove',e=>{
 if(!walking||look?.id!==e.pointerId)return
 const dir=controls.target.clone().sub(camera.position),s=new T.Spherical().setFromVector3(dir)
 s.theta-=(e.clientX-look.x)*.006;s.phi=T.MathUtils.clamp(s.phi+(e.clientY-look.y)*.006,.08,Math.PI-.08)
 look.x=e.clientX;look.y=e.clientY
 controls.target.copy(camera.position).add(dir.setFromSpherical(s))
 camera.lookAt(controls.target);style.moving()
 })
 const navigate=(action,point)=>{
 if(action==='collision'){collision=point;return}
 if(action==='orbit'){leave();return}
 if(['page','recall','home','perspective'].includes(action))leave()
 if(action==='page'){
 const vector=([x,y,z])=>new T.Vector3(x,z,-y)
 if(![point.eye,point.target].every(a=>a?.length===3&&a.every(Number.isFinite)))return
 const pos=vector(point.eye).multiplyScalar(.0254).sub(center),target=vector(point.target).multiplyScalar(.0254).sub(center)
 if(!(pos.distanceTo(target)>1e-6))return
 const cam=point.parallel?ortho:perspective
 cam.position.copy(pos);cam.far=Math.max(cam.far,pos.length()+radius*3)
 if(!point.parallel)cam.near=Math.max(.001,Math.min(.025,pos.distanceTo(target)*.002))
 cam.up.set(0,1,0)
 if(point.up?.length===3&&point.up.every(Number.isFinite)&&vector(point.up).lengthSq()>0)cam.up.copy(vector(point.up).normalize())
 if(Math.abs(cam.up.dot(target.clone().sub(pos).normalize()))>.99999)cam.up.set(0,0,-1)
 cam.zoom=point.parallel&&point.orthoHeight>0?2*ortho.top/(point.orthoHeight*.0254):1
 if(!point.parallel)cam.fov=Number.isFinite(point.fov)&&point.fov>0?T.MathUtils.clamp(point.fov,1,170):35
 cam.updateProjectionMatrix();controls.target.copy(target);switchTo(cam);return
 }
 if(action==='remember')return {perspective:camera===perspective,pos:camera.position.clone(),target:controls.target.clone(),zoom:camera.zoom,up:camera.up.clone(),fov:camera.fov}
 if(action==='recall'){
 const cam=point.perspective?perspective:ortho
 cam.up.copy(point.up||new T.Vector3(0,1,0));if(point.fov)cam.fov=point.fov
 cam.position.copy(point.pos);cam.far=Math.max(cam.far,cam.position.length()+radius*3);cam.zoom=point.zoom;cam.updateProjectionMatrix()
 controls.target.copy(point.target);switchTo(cam);return
 }
 if(action==='home'){fit(iso.clone());return}
 if(action==='eye'){
 walking=true;controls.enabled=false
 perspective.up.set(0,1,0);perspective.fov=65;perspective.zoom=1;perspective.updateProjectionMatrix()
 perspective.position.copy(point).add(new T.Vector3(0,1.6,0))
 controls.target.copy(perspective.position).add(new T.Vector3(0,0,-1))
 switchTo(perspective)
 }else if(action==='perspective'){
 if(camera===perspective){fit(iso.clone());return}
 perspective.up.set(0,1,0);perspective.fov=60;perspective.zoom=1;perspective.updateProjectionMatrix()
 const dir=camera.position.clone().sub(controls.target).normalize()
 const dist=ortho.top/ortho.zoom/Math.tan(Math.PI/6)
 perspective.position.copy(controls.target).addScaledVector(dir,dist)
 switchTo(perspective)
 }else{
 if(camera!==perspective)navigate('perspective')
 const dir=controls.target.clone().sub(camera.position)
 if(action==='left'||action==='right'){
 dir.applyAxisAngle(new T.Vector3(0,1,0),action==='left'?Math.PI/8:-Math.PI/8)
 controls.target.copy(camera.position).add(dir)
 }else{
 dir.y=0;dir.normalize().multiplyScalar(action==='forward'?.5:-.5)
 if(collision&&walking&&tools?.blocked(camera.position,dir))return
 camera.position.add(dir);controls.target.add(dir);style.moving()
 }
 controls.update();draw()
 }
 }
 const fit=dir=>{
 leave();ortho.up.set(0,1,0)
 const previous=camera.position.clone().sub(controls.target)
 camera=ortho;controls.object=ortho
 const target=dir||previous
 camera.position.copy(target.normalize().multiplyScalar(radius*6))
 controls.target.set(0,0,0);camera.zoom=1;controls.update()
 camera.updateMatrixWorld()
 const b=bounds.clone().translate(center.clone().negate()).applyMatrix4(camera.matrixWorldInverse)
 const w=b.max.x-b.min.x,h=b.max.y-b.min.y
 camera.zoom=.91*Math.min(2*camera.right/(w||1e-9),2*camera.top/(h||1e-9))
 camera.updateProjectionMatrix();controls.update();draw()
 }
 const iso=new T.Vector3(1,1,1)
 let first=true,lastWidth=0,lastHeight=0,lastRatio=0
 function layout(){
 const w=host.clientWidth,h=host.clientHeight
 if(!w||!h||w===lastWidth&&h===lastHeight&&lastRatio===devicePixelRatio)return
 lastWidth=w;lastHeight=h;lastRatio=devicePixelRatio
 if(!first)style.moving()
 style.layout(w,h)
 const half=radius*Math.max(1,h/w)
 ortho.top=half;ortho.bottom=-half;ortho.right=half*w/h;ortho.left=-ortho.right
 ortho.updateProjectionMatrix();perspective.aspect=w/h;perspective.updateProjectionMatrix()
 if(first){first=false;fit(iso.clone());tools?.initialPage()}
 // half already normalizes the shorter edge. Keep the zoom factor
 // and target unchanged when switching between folded and tablet views.
 else draw()
 }
 resize=new ResizeObserver(layout);resize.observe(host)
 const dirs={top:[0,1,0.000001],front:[0,0,1],side:[1,0,0],iso:[1,1,1]}
 bar.onclick=e=>{
 const mode=e.target.dataset.mode
 if(!mode)return
 if(mode==='wire'){
 const enabled=wire.getAttribute('aria-pressed')!=='true'
 wire.setAttribute('aria-pressed',String(enabled))
 model.traverse(m=>{if(m.isMesh)for(const a of [].concat(m.material))a.wireframe=enabled});draw()
 }else fit(dirs[mode]?new T.Vector3(...dirs[mode]):null)
 }
 el('s3Info').textContent=(skp?(textures?mode:'빠른 보기')+' · ':'')+'삼각형 '+Math.round(triangles).toLocaleString()+'개 · '+[size.x,size.z,size.y].map(v=>v.toFixed(2)).join(' × ')+' m'+(data.missing?' · 일부 객체 누락':'')+(missingImage?' · 이미지 일부 누락':'')+(!textures?' · 경량 보기':'')
 outcome=elapsed()+' · 모델 구성 완료 · '+el('s3Info').textContent
 const info=document.createElement('span')
 info.id='s3Quality';el('s3Info').append(info)
 tools=modelTools({file,materialStore,preparation,info,fine,available,skipped:data.direct?.skipped||0,dropped:data.direct?.dropped||0,model,scene,center,storage,pages:data.pages||[],getCamera:()=>camera,navigate,renderer,canvas,size,draw,hidden:data.hidden,diag})
 endPreview();status.hidden=true;bar.hidden=false;layout()
 window.rememberOpened?.(file)
 preparation?.phase('재질 준비 중',-1,false)
 diag.push(elapsed()+' · 조작 준비 · '+(fromDisk?'기기 캐시':'원본'))
 if(!savingInBackground&&!fromDisk&&cacheID)setTimeout(()=>saveModel(data).catch(()=>{}),0)
 }catch(e){
  if(fromDisk&&live){open(file,textures,true);return}
  console.error(e);fail('3D 화면을 만들지 못했습니다. 모델 형식 또는 메모리를 확인하세요.')
 }
 }
 if(available!==null)diag.push('시스템 여유 '+available+' MiB')
 async function start(){
  if(canCache){
   const sample=await key
   if(sample&&active()){
    const tier='099/'+(!textures?'fast':tight?'small':fine?'fine':large?'direct':'normal')
    cacheID='skp/'+tier+'/'+sample
    materialStore=imageStore()
    const info=await cache.get(cacheID,true)
    if(info?.hash&&info.size<=maxBytes&&active()){
     stage('SKP 원본 확인 중')
     const cacheStart=performance.now()
     let entry
     const read=async()=>{
      const start=performance.now()
      const data=await cache.get(cacheID)
      if(live)diag.push('3D 캐시 읽기 '+Math.round(performance.now()-start)+' ms · '+(info.size/1048576).toFixed(1)+' MiB')
      return data
     }
     // Overlap a small cache read with full original verification. Keep large
     // cached buffers out of memory until the original has been verified.
     const early=info.size<=48*1048576&&available>=1024?read():null
     const verified=await verify()
     if(live)diag.push('캐시 복원용 원본 검증 '+Math.round(performance.now()-cacheStart)+' ms')
     if(verified&&verified===info.hash&&active()){
      entry=await (early??read())
      const saved=entry?.hash===verified?entry.data:null
      if(active()&&saved&&(saved.direct?.resources||saved.result instanceof ArrayBuffer)){
       fromDisk=true;stage('3D 기기 캐시 복원')
       return receive({data:saved})
      }
     }
    }
   }
  }
  if(!live)return
  launch()
 }
 function launch(){
  url=URL.createObjectURL(new Blob([el('reader3').textContent],{type:'text/javascript'}))
  worker=new Worker(url)
  worker.onerror=e=>{e.preventDefault();fail('3D 판독기를 실행하지 못했습니다.')}
  watch()
  worker.onmessage=receive
  worker.postMessage({file,textures,available,recovery,fine})
 }
 start().catch(()=>fail('기기에서 3D 판독기를 시작할 수 없습니다.'))
}
el('s3Close').onclick=()=>dialog.close()
el('s3Cancel').onclick=()=>dialog.close()
dialog.addEventListener('close',()=>{document.body.classList.remove('paired');el('s3Split').textContent='분할';cleanup();el('s3Report').onclick=null;retry.onclick=null})
window.axisOpen3D=open
