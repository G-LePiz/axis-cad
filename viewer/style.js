import * as T from 'three'

// Compare opposite depth samples to suppress diagonals on flat surfaces.
// A large colour change also marks boundaries between adjacent finishes.
function profiles(renderer){
 const target=new T.WebGLRenderTarget(1,1,{depthTexture:new T.DepthTexture(1,1),colorSpace:T.SRGBColorSpace})
 const uniforms={image:{value:target.texture},zmap:{value:target.depthTexture},stepUV:{value:new T.Vector2()},lens:{value:new T.Vector3()}}
 const material=new T.ShaderMaterial({
  uniforms,depthWrite:false,depthTest:false,
  vertexShader:`varying vec2 q;
   void main(){q=uv;gl_Position=vec4(position.xy,0.,1.);}`,
  fragmentShader:`
  varying vec2 q;
  uniform sampler2D image,zmap;
  uniform vec2 stepUV;
  uniform vec3 lens;
  float depth(vec2 p){
   float z=texture2D(zmap,p).x;
   return lens.z==0. ? mix(lens.x,lens.y,z) : lens.x*lens.y/(lens.y-z*(lens.y-lens.x));
  }
  float edge(vec2 axis,float d,vec3 color){
   float a=depth(q+axis)-d,b=depth(q-axis)-d;
   float change=abs(a+b)-0.32*(abs(a)+abs(b));
   float span=max(0.0001,lens.z==0.?lens.y*0.000045:d*0.0015);
   vec3 delta=abs(texture2D(image,q+axis).rgb+texture2D(image,q-axis).rgb-2.*color);
   return max(smoothstep(span,span*3.,change),smoothstep(.22,.6,max(delta.r,max(delta.g,delta.b)))*.55);
  }
  void main(){
   vec4 c=texture2D(image,q);
   float d=depth(q);
   float strength=max(edge(vec2(stepUV.x,0.),d,c.rgb),edge(vec2(0.,stepUV.y),d,c.rgb));
   gl_FragColor=vec4(mix(c.rgb,vec3(.002),.92*strength),c.a);
   #include <colorspace_fragment>
  }`
 })
 const quad=new T.Mesh(new T.PlaneGeometry(2,2),material),screen=new T.Scene(),eye=new T.OrthographicCamera(-1,1,1,-1,0,2)
 quad.frustumCulled=false;screen.add(quad)
 return {
  render(scene,camera){
   const {width:w,height:h}=renderer.domElement
   target.setSize(w,h)
   const width=Math.max(.75,renderer.getPixelRatio()*.62)
   uniforms.stepUV.value.set(width/w,width/h)
   uniforms.lens.value.set(camera.near,camera.far,camera.isPerspectiveCamera?1:0)
   renderer.setRenderTarget(target)
   try{renderer.render(scene,camera)}finally{renderer.setRenderTarget(null)}
   const calls=renderer.info.render.calls
   renderer.render(screen,eye)
   return calls+renderer.info.render.calls
  },
  dispose(){target.dispose();material.dispose();quad.geometry.dispose()}
 }
}
// Render repeated opaque geometry together. Keep the original meshes in
// the scene for ray casting, individual selection and section calculations.
export function instanceBatches(scene,model,radius){
 const groups=new Map()
 const origin=new T.Vector3()
 model.updateWorldMatrix(true,true)
 model.traverse(o=>{
  const material=o.material
  if(o.type!=='Mesh'||!material?.isMeshStandardMaterial||material.transparent||
   material.opacity<1||material.alphaTest>0||o.morphTargetInfluences||o.matrixWorld.determinant()<=0)return
  origin.setFromMatrixPosition(o.matrixWorld)
  const cell=[origin.x,origin.y,origin.z].map(x=>Math.floor(x*6/radius)).join('/')
  const key=o.geometry.id+'/'+material.id+'/'+o.renderOrder+'/'+cell
  if(!groups.has(key))groups.set(key,[])
  groups.get(key).push(o)
 })
 const batches=[]
 const hidden=[]
 let saved=0,peak=0
 for(const sources of groups.values()){
  if(sources.length<4)continue
  const first=sources[0]
  const mesh=new T.InstancedMesh(first.geometry,first.material,sources.length)
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.renderOrder=first.renderOrder
  sources.forEach((o,i)=>mesh.setMatrixAt(i,o.matrixWorld))
  mesh.computeBoundingSphere()
  mesh.visible=false
  mesh.onBeforeRender=(...args)=>first.onBeforeRender(...args)
  scene.add(mesh)
  batches.push({mesh,sources,previous:sources,selected:[]})
  saved+=sources.length-1
 }
 return {
  batches:batches.length,saved,
  begin(){
   let reduction=0
   for(const batch of batches){
    const {mesh,sources,selected}=batch
    if(mesh.material.transparent||mesh.material.opacity<1||mesh.material.wireframe)continue
    selected.length=0
    for(const source of sources){
     if(source.material!==mesh.material||!source.visible)continue
     let parent=source.parent
     while(parent?.visible)parent=parent.parent
     if(!parent)selected.push(source)
    }
    if(selected.length<4)continue
    if(selected.length!==batch.previous.length||selected.some((o,i)=>o!==batch.previous[i])){
     selected.forEach((o,i)=>mesh.setMatrixAt(i,o.matrixWorld))
     mesh.instanceMatrix.needsUpdate=true
     batch.previous=selected.slice()
    }
    for(const o of selected){o.visible=false;hidden.push(o)}
    mesh.count=selected.length
    mesh.visible=true
    reduction+=selected.length-1
   }
   peak=Math.max(peak,reduction)
  },
  end(){
   for(const o of hidden)o.visible=true
   hidden.length=0
   for(const {mesh} of batches)mesh.visible=false
  },
  report:()=>peak,
  dispose(){for(const {mesh} of batches){scene.remove(mesh);mesh.dispose()}}
 }
}

const gestures={
 slow:{zoom:.4,pan:.45,rotate:.45},
 normal:{zoom:.55,pan:.65,rotate:.65},
 fast:{zoom:1,pan:1,rotate:1}
}

export function presentation({renderer,scene,controls,host,sun,sky,draw,skp,large,tight,triangles,diag,model,radius,fine,available}){
 // Static SKP placements only. Restore visibility before selection and ray tests.
 const cells=new Map(),frustum=new T.Frustum(),vp=new T.Matrix4(),hidden=[]
 let peak=0
 let batching,frames=0,previousFrame=0,slowFrames=0,fastFrames=0
 const startScale=available!=null&&available<768?.52:.66
 let motionScale=startScale
 if(skp&&(large||triangles>150000)){
  model.updateWorldMatrix(true,true)
  model.traverse(o=>{
   if(!o.isMesh||o.isInstancedMesh||o.isSkinnedMesh||cells.size>8192)return
   const g=o.geometry
   if(!g.boundingSphere)g.computeBoundingSphere()
   const s=g.boundingSphere.clone().applyMatrix4(o.matrixWorld)
   if(!(s.radius<radius/10))return
   const k=[s.center.x,s.center.y,s.center.z].map(v=>Math.floor(v*10/radius)).join('/')
   if(!cells.has(k))cells.set(k,{bounds:new T.Box3(),parts:[]})
   const cell=cells.get(k)
   cell.bounds.expandByPoint(s.center)
   cell.max=Math.max(cell.max||0,s.radius)
   cell.parts.push({o,s})
  })
  for(const cell of cells.values())cell.bounds.expandByScalar(cell.max)
  diag.push('이동용 공간 분할 · '+cells.size+'구역')
 }
 function reduce(camera){
  if(!cells.size)return
  camera.updateMatrixWorld()
  frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
  const scale=Math.abs(camera.projectionMatrix.elements[5])*renderer.domElement.height
  for(const {bounds,parts} of cells.values()){
   const outside=!frustum.intersectsBox(bounds)
   for(const {o,s} of parts){
    if(!o.visible)continue
    const depth=camera.isPerspectiveCamera?Math.max(0,-s.center.dot(axis)-camera.matrixWorldInverse.elements[14]-s.radius):1
    if(outside||s.radius*scale<depth*(fine?.45:1.25)){o.visible=false;hidden.push(o)}
   }
  }
  peak=Math.max(peak,hidden.length)
 }
 const axis=new T.Vector3()
 const el=id=>document.getElementById('s3'+id),white=new T.Color(0xffffff)
 let paper=skp,edges=skp,preview=skp&&(large||triangles>500000),pass,settle,quality=1,closed=false
 const panel=el('StylePanel'),trigger=el('Style')
 const stop=new AbortController(),on=(target,fn)=>target.addEventListener('click',fn,{signal:stop.signal})
 function menu(open){trigger.setAttribute('aria-expanded',String(open));panel.hidden=!open}
 menu(false);trigger.hidden=false
 on(trigger,()=>menu(panel.hidden))
 on(el('Paper'),()=>{paper=!paper;apply()})
 on(el('Edges'),()=>{edges=!edges;apply()})
 on(el('StyleClose'),()=>menu(false))
 const sensitivity=el('Sensitivity')
 sensitivity.hidden=!skp
 const panInput=el('PanSpeed'),zoomInput=el('ZoomSpeed')
 if(skp){
  let previous=gestures.normal,saved
  try{
   const preset=localStorage.getItem('axis.skpSensitivity')
   if(Object.hasOwn(gestures,preset))previous=gestures[preset]
   saved=JSON.parse(localStorage.getItem('axis.skpNavigation'))
  }catch{}
  controls.rotateSpeed=previous.rotate
  panInput.value=Number.isFinite(saved?.pan)?saved.pan:Math.round(previous.pan/gestures.normal.pan*100)
  zoomInput.value=Number.isFinite(saved?.zoom)?saved.zoom:Math.round(previous.zoom/gestures.normal.zoom*100)
  const applySensitivity=()=>{
   const pan=panInput.valueAsNumber,zoom=zoomInput.valueAsNumber
   controls.panSpeed=gestures.normal.pan*pan/100
   controls.zoomSpeed=gestures.normal.zoom*zoom/100
   el('PanValue').value=pan+'%'
   el('ZoomValue').value=zoom+'%'
   panInput.setAttribute('aria-valuetext',pan+'%')
   zoomInput.setAttribute('aria-valuetext',zoom+'%')
  }
  const saveSensitivity=()=>{
   applySensitivity()
   try{localStorage.setItem('axis.skpNavigation',JSON.stringify({pan:panInput.valueAsNumber,zoom:zoomInput.valueAsNumber}))}catch{}
  }
  applySensitivity()
  for(const input of [panInput,zoomInput])input.addEventListener('input',saveSensitivity,{signal:stop.signal})
  on(el('SensitivityReset'),()=>{
   panInput.value=zoomInput.value='100'
   saveSensitivity()
  })
 }
 function apply(){
  el('Paper').setAttribute('aria-pressed',String(paper))
  el('Edges').setAttribute('aria-pressed',String(edges))
  scene.background=paper?white:null
  sky.groundColor.set(paper?0xe7e5e1:0xb1c2d8);sky.intensity=paper?2.16:1.95
  sun.color.set(paper?0xfffcf6:0xfff6df);sun.intensity=paper?1.54:2.05
  if(!edges&&pass){pass.dispose();pass=null}
  draw()
 }
 apply()
 function resolution(){
  const ratio=preview?quality*motionScale:quality
  if(renderer.getPixelRatio()!==ratio)renderer.setPixelRatio(ratio)
 }
 function moving(){
  if(closed)return
  preview=true
  clearTimeout(settle)
  settle=setTimeout(()=>{preview=false;draw()},170)
  draw()
 }
 controls.addEventListener('change',moving)
 diag.push('정지 시 고화질 · 이동 시작 배율 '+Math.round(startScale*100)+'% · 화면 깊이 윤곽선')
 if(preview)settle=setTimeout(()=>{preview=false;draw()},170)
 return {
  moving,
  layout(w,h){
   const split=document.body.classList.contains('paired')
   const cap=Math.min(split?1550000:5200000,triangles>3000000?960000:tight?1350000:large||triangles>500000?(fine?4400000:3000000):5200000)
   if(pass){pass.dispose();pass=null}
   quality=Math.min(2.5,devicePixelRatio,Math.sqrt(cap/(w*h)),renderer.capabilities.maxTextureSize/Math.max(w,h))
   resolution();renderer.setSize(w,h,false)
  },
  render(camera,tools){
   const now=performance.now(),span=now-previousFrame
   if(preview&&span<180){
    if(span>30){slowFrames++;fastFrames=0}
    else if(span<20){fastFrames++;slowFrames=0}
    if(slowFrames>=5){motionScale=Math.max(.38,motionScale-.08);slowFrames=0}
    if(fastFrames>=10){motionScale=Math.min(startScale,motionScale+.05);fastFrames=0}
   }else{slowFrames=0;fastFrames=0}
   previousFrame=now
   if(++frames===2&&skp&&(large||triangles>150000)){
    batching=instanceBatches(scene,model,radius)
    diag.push('GPU 인스턴싱 · '+batching.batches+'개 묶음 · 최대 '+batching.saved+'회 호출 절감')
   }
   resolution()
   tools?.surfaces?.begin(preview)
   const outline=edges&&!preview&&!(tight&&triangles>1500000&&document.body.classList.contains("paired"))&&el('Bar').querySelector('[data-mode=wire]').getAttribute('aria-pressed')!=='true'&&el('Xray').getAttribute('aria-pressed')!=='true'
   if(preview&&cells.size){
    camera.updateMatrixWorld()
    const e=camera.matrixWorldInverse.elements
    axis.set(e[2],e[6],e[10])
    reduce(camera)
   }
   let calls
   try{
   batching?.begin()
   if(outline){
    pass??=profiles(renderer)
    calls=pass.render(scene,camera)
   }else{renderer.render(scene,camera);calls=renderer.info.render.calls}
   }finally{batching?.end();for(const o of hidden)o.visible=true;hidden.length=0}
   tools?.surfaces?.finish()
   tools?.update()
   return calls
  },
  report:()=>['이동 중 최대 생략 '+peak+'개',paper?'흰 배경':'어두운 배경',edges?'윤곽선 켬':'윤곽선 끔','정지 배율 '+quality.toFixed(2),'이동 배율 '+motionScale.toFixed(2),'GPU 호출 최대 절감 '+(batching?.report()||0)+'회',...(skp?['SKP 조작 감도 이동 '+panInput.value+'% · 확대·축소 '+zoomInput.value+'%']:[])].join(' · '),
  dispose(){closed=true;clearTimeout(settle);stop.abort();controls.removeEventListener('change',moving);pass?.dispose();batching?.dispose();menu(false);trigger.hidden=true}
 }
}
