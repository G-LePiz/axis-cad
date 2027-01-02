import {surfaceCache} from './surfaces.js'
import {alignControls} from './registration.mjs'
import {meshIndex} from './spatial.mjs'
import {sectionCap} from './caps.js'
import * as T from 'three'
const el=id=>document.getElementById('s3'+id)
const mm=n=>(n*1000).toLocaleString('ko-KR',{maximumFractionDigits:1})
const normalTag=t=>typeof t==='string'&&t!=='Layer0'&&t!=='Untagged'?t:''
export function modelTools({file,materialStore,preparation,info,fine,available,skipped,dropped,model,scene,center,storage,pages,getCamera,navigate,renderer,canvas,size,draw,hidden,diag}){
 const abort=new AbortController()
 const listen=(node,type,fn)=>node.addEventListener(type,fn,{signal:abort.signal})
 const hint=el('Hint'),defaultHint='한 손가락 회전 · 두 손가락 이동 및 확대'
 const pane=el('Pane'),output=el('Distance').querySelector('output'),modes=['Distance','Cut','Tags','Inspect','Walk']
 const meshes=[],tags=new Set(),initial=new Set(hidden),disabled=new Set(hidden)
 const range=el('Range'),list=el('List'),actions=el('Actions')
 const points=[],ray=new T.Raycaster(),touches=new Set()
 let mode='',press=null,plane=null,axis='Z',sign=1
 const overlay=document.createElementNS('http://www.w3.org/2000/svg','svg')
 overlay.setAttribute('class','s3Overlay')
 overlay.innerHTML='<line stroke="#073a45" stroke-width="5"/><line stroke="#63ffda" stroke-width="2.5"/><circle r="5.5" fill="#19e8bc" stroke="#fff" stroke-width="2"/><circle r="5.5" fill="#19e8bc" stroke="#fff" stroke-width="2"/>'
 canvas.after(overlay)
 const circles=overlay.querySelectorAll('circle')
 const lines=overlay.querySelectorAll('line')
 const inspection=el('Inspect').querySelector('output')
 const suppressed=new Set(),originals=new Map(),fixed=[],ledger=[]
 const normal='면을 탭해 메시 선택'
 // Keep dimension labels in screen pixels, independent of zoom and device scale.
 const dimensions=document.createElementNS(overlay.namespaceURI,'g')
 overlay.append(dimensions)
 let envelope=null
 function dimensionOverlay(){
 dimensions.replaceChildren()
 if(!envelope)return
 const {min,max}=envelope
 const start=new T.Vector3(min.x,min.y,max.z)
 const labels=[]
 const mark=(tag,attrs)=>{
 const e=document.createElementNS(overlay.namespaceURI,tag)
 for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v)
 dimensions.append(e);return e
 }
 for(const [axis,end] of [['X',max.x],['Y',min.z],['Z',max.y]]){
 const b=start.clone();b[axis==='X'?'x':axis==='Y'?'z':'y']=end
 const a2=project(start),b2=project(b),span=a2.distanceTo(b2)
 if(span<42||[start,b].some(p=>Math.abs(p.clone().project(getCamera()).z)>1))continue
 const mid=a2.clone().lerp(b2,.5)
 if(labels.some(v=>Math.abs(v.x-mid.x)<90&&Math.abs(v.y-mid.y)<21))continue
 labels.push(mid)
 mark('line',{x1:a2.x,y1:a2.y,x2:b2.x,y2:b2.y,stroke:'#ffc479','stroke-width':2})
 for(const p of [a2,b2])mark('circle',{cx:p.x,cy:p.y,r:3,fill:'#ffe0a4'})
 const text=mark('text',{x:mid.x,y:mid.y-6,'text-anchor':'middle',fill:'#fff4dc','paint-order':'stroke',stroke:'#17263d','stroke-width':4,'font-size':13,'font-weight':700})
 text.textContent=axis+' '+mm(start.distanceTo(b))+' mm'
 }
 }
 let chosen=null,only=null,xray=false,eye=false,areaMode=false
 const bookmarks=[],savedMaps=new Map(),views=el('Views')
 const history=el('HistoryList'),privateMats=new Map()
 const pageList=el('Pages'),opacity=el('Opacity')
 let cutMesh=null,capTimer,fill=false,hitPoint=null
 try{
 const saved=storage&&JSON.parse(localStorage.getItem(storage))
 if(saved?.rows)ledger.push(...saved.rows.slice(-500))
 if(saved?.views)bookmarks.push(...saved.views.slice(0,12))
 }catch{}
 const saveHistory=()=>{
 if(!storage)return false
 try{localStorage.setItem(storage,JSON.stringify({views:bookmarks,rows:ledger}));return true}catch{return false}
 }
 function showHistory(){
 history.textContent=ledger.slice().reverse().map(([type,d,h,z,area],i)=>(ledger.length-i)+' · '+type+' '+(area?Number(area)+' ㎡':d+' mm · 수평 '+h+' · 높이 '+z)).join('\n')||'아직 측정한 값이 없습니다'
 el('History').textContent='기록 '+ledger.length
 el('Erase').hidden=history.hidden||!ledger.length
 }
 function record(row){
 ledger.push(row);if(ledger.length>500)ledger.shift()
 if(!saveHistory())hint.textContent='기기에 저장할 수 없습니다 · CSV로 보관하세요'
 showHistory()
 }
 history.hidden=true;showHistory()
 listen(el('History'),'click',()=>{history.hidden=!history.hidden;showHistory()})
 listen(el('Erase'),'click',async()=>{
 if(await ask('3D 측정 기록을 삭제할까요?','이 모델의 3D 측정 기록을 모두 지워요.','삭제',true)){
 ledger.length=0;if(!saveHistory())hint.textContent='기기의 기록을 변경하지 못했습니다'
 showHistory();clear()
 }
 })
 views.replaceChildren();el('Recall').disabled=!bookmarks.length
 bookmarks.forEach((v,i)=>views.add(new Option('시점 '+(i+1),String(i))))
 pageList.replaceChildren()
 pages.forEach((page,i)=>pageList.add(new Option(page.name||'장면 '+(i+1),String(i))))
 el('Page').hidden=pageList.hidden=!pages.length
 const applyPage=()=>{
 const page=pages[Number(pageList.value)]
 if(!page)return
 eye=false
 if(page.useHiddenLayers!==false&&Array.isArray(page.hiddenLayers)){
 disabled.clear();for(const l of page.hiddenLayers)disabled.add(l)
 applyTags()
 }
 if(page.useCamera!==false&&page.eye&&page.target)navigate('page',page)
 hint.textContent='장면 · '+page.name
 }
 listen(el('Page'),'click',applyPage)
 function initialPage(){
  const i=pages.findIndex(p=>p.selected)
  if(i<0)return
  pageList.value=String(i)
  applyPage()
  diag.push('저장된 장면 적용 · '+(i+1))
 }
 const collision=el('Collision')
 collision.setAttribute('aria-pressed','true')
 listen(collision,'click',()=>{
 const on=collision.getAttribute('aria-pressed')!=='true'
 collision.setAttribute('aria-pressed',String(on));navigate('collision',on)
 })
 listen(el('Orbit'),'click',()=>{eye=false;navigate('orbit');hint.textContent=defaultHint})
 const collisionRay=new T.Raycaster()
 function blocked(origin,step){
 const dir=step.clone().normalize()
 collisionRay.far=step.length()+.16
 for(const h of [.12,.72,1.28]){
 collisionRay.set(origin.clone().add(new T.Vector3(0,-h,0)),dir)
 if(spatial().nearest(collisionRay,p=>renderer.clippingPlanes.every(pl=>pl.distanceToPoint(p)>=0))){
 hint.textContent='장애물 감지 · 이동을 멈췄습니다';return true
 }
 }
 hint.textContent='눈높이 이동 · 드래그로 시선 변경'
 return false
 }
 function removeCap(){
 clearTimeout(capTimer)
 if(cutMesh){scene.remove(cutMesh);cutMesh.traverse(o=>{o.geometry?.dispose();o.material?.dispose()});cutMesh=null}
 }
 function scheduleCap(){
 removeCap()
 if(!fill||!plane)return
 capTimer=setTimeout(()=>{
 model.updateMatrixWorld(true)
 try{
 cutMesh=sectionCap(meshes,plane)
 if(cutMesh)scene.add(cutMesh)
 hint.textContent=cutMesh?'닫힌 단면 · 경계와 채움':'닫힌 단면을 찾지 못했습니다'
 }catch(e){hint.textContent=e.message}
 draw()
 },140)
 }
 el('Cap').setAttribute('aria-pressed','false')
 listen(el('Cap'),'click',()=>{
 fill=!fill;el('Cap').setAttribute('aria-pressed',String(fill));scheduleCap();draw()
 })
 const marker=document.createElementNS(overlay.namespaceURI,'circle')
 for(const [k,v] of Object.entries({r:5,fill:'#ffbd53',stroke:'#172130','stroke-width':2}))marker.setAttribute(k,v)
 overlay.append(marker)
 const align=alignControls({el,listen,hint,center,storage,selected:()=>chosen&&hitPoint})
 listen(opacity,'input',()=>{
 const o=chosen
 if(!o||xray)return
 const value=Number(opacity.value)/100
 choose(null)
 if(!privateMats.has(o)){
 privateMats.set(o,o.material)
 const detach=m=>{
 const a=m.clone()
 if(savedMaps.has(m))savedMaps.set(a,savedMaps.get(m))
 return a
 }
 o.material=Array.isArray(o.material)?o.material.map(detach):detach(o.material)
 }
 for(const m of [].concat(o.material)){m.opacity=value;m.transparent=value<1;m.depthWrite=value===1;m.needsUpdate=true}
 choose(o)
 })
 listen(el('Remember'),'click',()=>{
 if(bookmarks.length===12){
 if(!confirm('시점 12개가 저장되어 있습니다. 가장 오래된 시점을 교체할까요?'))return
 bookmarks.shift();views.remove(views.length-1)
 }
 const id=bookmarks.length
 bookmarks.push(navigate('remember'))
 views.add(new Option('시점 '+(id+1),String(id)));views.value=String(id)
 el('Recall').disabled=false;hint.textContent=saveHistory()?'시점을 기기에 저장했습니다':'이번에 연 모델에서만 사용할 수 있습니다'
 })
 listen(el('Recall'),'click',()=>{eye=false;navigate('recall',bookmarks[Number(views.value)])})
 const corners=[]
 const outline=document.createElementNS('http://www.w3.org/2000/svg','polyline')
 outline.setAttribute('fill','#47dfca33');outline.setAttribute('stroke','#70ffe8');outline.setAttribute('stroke-width','2')
 overlay.append(outline)
 function choose(o){
 if(chosen){
 const saved=originals.get(chosen)
 for(const m of [].concat(chosen.material)){savedMaps.delete(m);m.dispose()}
 chosen.material=saved;originals.clear()
 }
 chosen=o;envelope=null
 if(o){
 originals.set(o,o.material)
 const mat=[].concat(o.material)[0]
 const highlight=m=>{const a=m.clone();a.emissive?.setHex(0x12695a);a.color?.setHex(0x57ffe1);return a}
 o.material=Array.isArray(o.material)?o.material.map(highlight):highlight(o.material)
 envelope=new T.Box3().setFromObject(o,true)
 const bb=envelope.getSize(new T.Vector3())
 inspection.textContent=(o.name||o.parent?.name||'메시')+' · '+[bb.x,bb.z,bb.y].map(mm).join(' × ')+' mm · '+(mat.name||'#'+mat.color?.getHexString())
 }else inspection.textContent=normal
 opacity.disabled=!o||xray
 opacity.value=o?Math.round([].concat(o.material)[0].opacity*100):100
 align.cancel();align.refresh()
 el('Hide').disabled=el('Solo').disabled=!o
 draw()
 }
 function resetArea(){
 areaMode=false;corners.length=0;outline.setAttribute('points','');el('Area').textContent='면적 측정'
 }
 function areaPoint(p){
 if(corners.length&&p.distanceTo(corners.at(-1))<1e-7)return
 corners.push(p.clone())
 inspection.textContent=corners.length+'점 · 한 평면의 꼭짓점을 순서대로 선택'
 update()
 }
 function finishArea(){
 if(corners.length<3){inspection.textContent='세 점 이상을 선택하세요';return}
 const normal=new T.Vector3(),a=corners[0]
 for(let i=1;i+1<corners.length;i++)normal.add(new T.Vector3().crossVectors(corners[i].clone().sub(a),corners[i+1].clone().sub(a)))
 const area=normal.length()/2
 normal.normalize()
 if(area<1e-10||corners.some(p=>Math.abs(p.clone().sub(a).dot(normal))>.001)){
 resetArea();inspection.textContent='같은 평면에서 다시 측정하세요';return
 }
 record(['면적','','','',area.toFixed(6)])
 inspection.textContent=Number(area.toFixed(4))+' ㎡ · '+Number((area*.3025).toFixed(3))+' 평'
 resetArea()
 }
 function restoreMaterials(){
 for(const [o,base] of privateMats){
 for(const m of [].concat(o.material)){savedMaps.delete(m);m.dispose()}
 o.material=base
 }
 privateMats.clear()
 }
 function transparency(){
 const mats=new Set()
 for(const {o} of meshes)for(const m of [].concat(o.material))mats.add(m)
 for(const m of mats){
 if(xray){
 m.userData.axisRestore=[m.opacity,m.transparent,m.depthWrite]
 m.opacity*=.24;m.transparent=true;m.depthWrite=false
 }else if(m.userData.axisRestore){
 ;[m.opacity,m.transparent,m.depthWrite]=m.userData.axisRestore
 delete m.userData.axisRestore
 }
 m.needsUpdate=true
 }
 el('Xray').setAttribute('aria-pressed',String(xray));refresh();draw()
 }
 listen(el('Area'),'click',()=>{
 if(areaMode)return finishArea()
 clear();choose(null);areaMode=true;el('Area').textContent='완료'
 inspection.textContent='평면의 꼭짓점을 순서대로 선택하세요'
 })
 listen(el('Hide'),'click',()=>{if(chosen)suppressed.add(chosen);choose(null);applyTags()})
 listen(el('Solo'),'click',()=>{only=chosen;choose(null);applyTags()})
 listen(el('Restore'),'click',()=>{
 only=null;suppressed.clear();choose(null);resetArea()
 if(xray){xray=false;transparency()}
 restoreMaterials();applyTags()
 })
 listen(el('Xray'),'click',()=>{choose(null);resetArea();xray=!xray;transparency()})
 listen(el('Perspective'),'click',()=>{eye=false;navigate('perspective')})
 listen(el('Home'),'click',()=>{eye=false;navigate('home');hint.textContent=defaultHint})
 listen(el('Enter'),'click',()=>{eye=true;hint.textContent='시작할 바닥을 탭하세요'})
 for(const b of el('Walk').querySelectorAll('[data-step]'))listen(b,'click',()=>{eye=false;navigate(b.dataset.step)})
 listen(el('Pin'),'click',()=>{
 if(!plane){el('Level').textContent='새 축을 선택하세요';return}
 if(plane&&fixed.length<2){fixed.push(plane);plane=null;removeCap();draw();el('Level').textContent='고정 '+fixed.length+'개 · 새 축 선택'}
 else el('Level').textContent='단면은 최대 3개'
 })
 listen(el('Export'),'click',()=>{
 if(!ledger.length){output.textContent='거리 또는 면적을 먼저 측정하세요';return}
 window.saveBytes('csv',new TextEncoder().encode('\uFEFF유형,거리(mm),수평(mm),높이(mm),면적(㎡)\r\n'+ledger.map(r=>r.join(',')).join('\r\n')))
 })
 choose(null);el('Xray').setAttribute('aria-pressed','false');resetArea()
 function project(p){
 const q=p.clone().project(getCamera())
 return new T.Vector2((q.x+1)*canvas.clientWidth/2,(1-q.y)*canvas.clientHeight/2)
 }
 function update(){
 dimensionOverlay()
 marker.style.display=chosen&&hitPoint?'':'none'
 if(chosen&&hitPoint){const a=project(hitPoint);marker.setAttribute('cx',a.x);marker.setAttribute('cy',a.y)}
 outline.setAttribute('points',corners.map(p=>{const q=project(p);return q.x+','+q.y}).join(' '))
 for(let i=0;i<2;i++){
 const q=points[i]&&project(points[i])
 circles[i].style.display=q?'':'none'
 if(q){circles[i].setAttribute('cx',q.x);circles[i].setAttribute('cy',q.y)}
 for(const line of lines){
 line.style.display=points.length===2?'':'none'
 if(q){line.setAttribute('x'+(i+1),q.x);line.setAttribute('y'+(i+1),q.y)}
 }
 }
 }
 function clear(){
 points.length=0
 output.textContent='첫 번째 점을 선택하세요'
 update()
 }
 function refresh(){
 for(const b of actions.children){
 b.setAttribute('aria-pressed',String(mode===b.dataset.tool))
 b.classList.toggle('active',b.dataset.tool==='Cut'?!!plane||!!fixed.length:b.dataset.tool==='Tags'?disabled.size>0:b.dataset.tool==='Inspect'?xray||only||suppressed.size:b.dataset.tool==='Distance'&&points.length>0)
 }
 }
 function show(next){
 if(mode==='Walk'&&next!=='Walk')navigate('orbit')
 if(mode!==next){choose(null);resetArea();eye=false}
 mode=next
 pane.hidden=!mode
 for(const name of modes)el(name).hidden=mode!==name
 hint.textContent=mode==='Distance'?'면을 탭하면 가까운 꼭짓점에 맞춤 · 드래그 회전':defaultHint
 refresh()
 }
 model.traverse(o=>{
 if(!o.isMesh)return
 const chain=new Set()
 for(let a=o;a;a=a.parent){
 const name=normalTag(a.userData.axisGroup)
 if(name)chain.add(name)
 }
 const faceTag=normalTag(o.geometry.userData.axisTag)
 if(faceTag)chain.add(faceTag)
 if(!chain.size)chain.add('Layer0')
 for(const t of chain)tags.add(t)
 meshes.push({o,chain,visible:o.visible})
 })
 for(const {o} of meshes)for(const m of [].concat(o.material))if(m.map){
 savedMaps.set(m,m.map)
 m.map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy())
 m.map.colorSpace=T.SRGBColorSpace;m.map.needsUpdate=true
 }
 model.updateMatrixWorld(true)
 // Avoid building a collision and distance tree before the first frame.
 let index
 const spatial=()=>index??=meshIndex(meshes)
 const maps=el('Maps')
 maps.hidden=!savedMaps.size;maps.setAttribute('aria-pressed','true')
 const surfaces=surfaceCache({file,materialStore,preparation,fine,available,meshes,savedMaps,maps,renderer,draw,info,diag,skipped,dropped})
 listen(maps,'click',()=>{
 choose(null)
 const on=maps.getAttribute('aria-pressed')!=='true'
 for(const [m,map] of savedMaps){m.map=on?map:null
 if(m.userData.baseRGB){
  if(on&&!m.userData.axisImage?.colorized)m.color.setRGB(1,1,1)
  else m.color.fromArray(m.userData.baseRGB)
 }
 m.needsUpdate=true}
 maps.setAttribute('aria-pressed',String(on));draw()
 })
 const inputs=new Map()
 for(const t of [...tags].sort((a,b)=>a.localeCompare(b,'ko'))){
 const label=document.createElement('label'),box=document.createElement('input')
 box.type='checkbox';inputs.set(t,box)
 label.append(box,document.createTextNode(t==='Layer0'?'태그 없음':t))
 list.append(label)
 listen(box,'change',()=>{if(box.checked)disabled.delete(t);else disabled.add(t);applyTags()})
 }
 function applyTags(){
 let count=0
 for(const [name,box] of inputs){box.checked=!disabled.has(name);if(box.checked)count++}
 for(const {o,chain,visible} of meshes)o.visible=visible&&!suppressed.has(o)&&(!only||o===only)&&![...chain].some(t=>disabled.has(t))
 el('Count').textContent=count+' / '+tags.size
 clear();refresh();scheduleCap();draw()
 }
 listen(el('All'),'click',()=>{disabled.clear();applyTags()})
 listen(el('Original'),'click',()=>{disabled.clear();for(const t of initial)disabled.add(t);applyTags()})
 // SketchUp Z-up -> Three.js Y-up. The clipping level is relative to the minimum.
 const axes={X:new T.Vector3(1,0,0),Y:new T.Vector3(0,0,-1),Z:new T.Vector3(0,1,0)}
 function section(){
 const dir=axes[axis],length=Math.abs(size.dot(dir)),value=length*Number(range.value)/1000
 plane=new T.Plane(dir.clone().multiplyScalar(-sign),sign*(value-length/2))
 renderer.clippingPlanes=[...fixed,plane]
 el('Level').textContent=axis+' '+mm(value)+' mm '+(sign===1?'↓':'↑')
 for(const b of pane.querySelectorAll('[data-axis]'))b.setAttribute('aria-pressed',String(axis===b.dataset.axis))
 clear();refresh();scheduleCap();draw()
 }
 range.value=500
 listen(range,'input',section)
 listen(el('Flip'),'click',()=>{sign*=-1;section()})
 listen(el('Off'),'click',()=>{plane=null;fixed.length=0;renderer.clippingPlanes=[];removeCap();clear();show('');draw()})
 for(const b of pane.querySelectorAll('[data-axis]'))listen(b,'click',()=>{axis=b.dataset.axis;section()})
 listen(actions,'click',e=>{
 const next=e.target.dataset.tool
 if(!next)return
 show(mode===next?'':next)
 if(mode==='Cut'&&!plane)section()
 })
 listen(el('Clear'),'click',()=>{clear();refresh()})
 const pick=(x,y)=>{
 const rect=canvas.getBoundingClientRect()
 const pixel=new T.Vector2(x-rect.left,y-rect.top)
 const camera=getCamera()
 camera.updateMatrixWorld()
 ray.setFromCamera({x:2*pixel.x/rect.width-1,y:1-2*pixel.y/rect.height},camera)
 const allowed=p=>renderer.clippingPlanes.every(q=>q.distanceToPoint(p)>=-1e-7)
 const hit=spatial().nearest(ray,allowed)
 if(!hit){(mode==='Inspect'?inspection:mode==='Walk'?hint:output).textContent='보이는 면을 다시 선택하세요';return}
 if(mode==='Walk'){navigate('eye',hit.point);eye=false;hint.textContent='눈높이 1.6 m · 드래그로 시선 변경 · 한 걸음 0.5 m';return}
 let target=hit.point,threshold=13,snapped=false
 const a=hit.object
 const matrix=a.matrixWorld.clone()
 if(a.isInstancedMesh){const local=new T.Matrix4();a.getMatrixAt(hit.instanceId,local);matrix.multiply(local)}
 if(hit.face)for(const index of [hit.face.a,hit.face.b,hit.face.c]){
 const p=new T.Vector3()
 a.getVertexPosition(index,p);p.applyMatrix4(matrix)
 const delta=project(p).distanceTo(pixel)
 if(allowed(p)&&delta<threshold){threshold=delta;target=p;snapped=true}
 }
 if(mode==='Inspect'&&!areaMode){
 hitPoint=target.clone();choose(hit.object);hint.textContent=snapped?'꼭짓점에 맞춤':'면 위의 점 선택'
 return
 }
 if(areaMode)return areaPoint(target)
 if(points.length===2)points.length=0
 points.push(target)
 if(points.length===1)output.textContent=(snapped?'꼭짓점':'면')+' 선택 · 두 번째 점을 선택하세요'
 else{
 const d=points[1].clone().sub(points[0])
 record(['거리',...[d.length(),Math.hypot(d.x,d.z),Math.abs(d.y)].map(v=>(v*1000).toFixed(2)),''])
 output.textContent='거리 '+mm(d.length())+' mm\n수평 '+mm(Math.hypot(d.x,d.z))+' · 높이 '+mm(Math.abs(d.y))+' mm'
 }
 update();refresh()
 }
 listen(canvas,'pointerdown',e=>{
 touches.add(e.pointerId)
 press=(mode==='Distance'||mode==='Inspect'||eye)&&touches.size===1&&e.button===0?{x:e.clientX,y:e.clientY}:null
 })
 listen(canvas,'pointermove',e=>{if(press&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>6)press=null})
 listen(canvas,'pointercancel',e=>{touches.delete(e.pointerId);press=null})
 listen(canvas,'pointerup',e=>{
 touches.delete(e.pointerId)
 if(press&&!touches.size)pick(e.clientX,e.clientY)
 press=null
 })
 el('Tools').hidden=false;show('');applyTags()
 diag.push('표시 태그 그룹 '+tags.size+'개 · 메시 '+meshes.length+'개')
 return {initialPage,surfaces,update,blocked,report:()=>(index?.report()||'공간 색인 · 첫 탐색 시 준비')+'\n'+(surfaces?.report()||''),dispose(){
 surfaces?.dispose()
 align.cancel()
 removeCap()
 choose(null);for(const [m,map] of savedMaps)m.map=map
 restoreMaterials()
 abort.abort();overlay.remove();list.replaceChildren();el('Tools').hidden=true
 hint.textContent=defaultHint
 }}
}
