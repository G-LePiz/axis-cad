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
   renderer.render(screen,eye)
  },
  dispose(){target.dispose();material.dispose();quad.geometry.dispose()}
 }
}
export function presentation({renderer,scene,controls,host,sun,sky,draw,skp,large,tight,triangles,diag}){
 const el=id=>document.getElementById('s3'+id),white=new T.Color(0xffffff)
 let paper=skp,edges=skp,preview=false,pass,settle,quality=1,closed=false
 const panel=el('StylePanel'),trigger=el('Style')
 const stop=new AbortController(),on=(target,fn)=>target.addEventListener('click',fn,{signal:stop.signal})
 function menu(open){trigger.setAttribute('aria-expanded',String(open));panel.hidden=!open}
 menu(false);trigger.hidden=false
 on(trigger,()=>menu(panel.hidden))
 on(el('Paper'),()=>{paper=!paper;apply()})
 on(el('Edges'),()=>{edges=!edges;apply()})
 on(el('StyleClose'),()=>menu(false))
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
  const ratio=preview?quality*.66:quality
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
 diag.push('정지 시 고화질 · 이동 중 66% · 화면 깊이 윤곽선')
 return {
  moving,
  layout(w,h){
   const split=document.body.classList.contains('paired')
   const cap=Math.min(split?1550000:5200000,triangles>3000000?960000:tight?1350000:large||triangles>500000?3000000:5200000)
   if(pass){pass.dispose();pass=null}
   quality=Math.min(2.5,devicePixelRatio,Math.sqrt(cap/(w*h)),renderer.capabilities.maxTextureSize/Math.max(w,h))
   resolution();renderer.setSize(w,h,false)
  },
  render(camera,tools){
   resolution()
   tools?.surfaces?.begin(preview)
   const outline=edges&&!preview&&!(tight&&triangles>1500000&&document.body.classList.contains("paired"))&&el('Bar').querySelector('[data-mode=wire]').getAttribute('aria-pressed')!=='true'&&el('Xray').getAttribute('aria-pressed')!=='true'
   if(outline){
    pass??=profiles(renderer)
    pass.render(scene,camera)
   }else renderer.render(scene,camera)
   tools?.surfaces?.finish()
   tools?.update()
  },
  report:()=>[paper?'흰 배경':'어두운 배경',edges?'윤곽선 켬':'윤곽선 끔','정지 배율 '+quality.toFixed(2)].join(' · '),
  dispose(){closed=true;clearTimeout(settle);stop.abort();controls.removeEventListener('change',moving);pass?.dispose();menu(false);trigger.hidden=true}
 }
}
