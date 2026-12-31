let project=null,paper=null,modelView=null,currentScene=null,frozen=null,useColors=true,showFills=true
async function loadStage(value,text){
 if(!busy.open)return
 percent.value=value;stepName.textContent=text+' · '+value+'%'
 const now=performance.now(),stage=text.split(' · ')[0]
 if(telemetry.opening&&telemetry.opening.at(-1)?.[0]!==stage)telemetry.opening.push([stage,Math.round(now-telemetry.started)])
 // One yield per batch. A double animation frame for every 65 ms
 // geometry slice used to delay reads on busy displays.
 if(value>=64&&value<90){
  if(globalThis.scheduler?.yield)await scheduler.yield()
  else await new Promise(resolve=>setTimeout(resolve,0))
 }else await new Promise(resolve=>requestAnimationFrame(resolve))
}
function classProtection(doc){
 if(!doc?.unknown?.length&&!(doc?.warning&4))return ''
 const kinds=new Set()
 for(const line of doc.unknown||[]){
 const key=line.split(' · ')[0]
 kinds.add(/ASSOCALIGNEDDIM/.test(key)?'연관 치수 제약':/PERSSUBENT/.test(key)?'객체 연결 정보':/ACSH_/.test(key)?'3D 작업 이력':/TABLECONTENT|DATATABLE/.test(key)?'표 데이터':/HATCH/.test(key)?'해치 축척':'기타 확장 정보')
 }
 return ([...kinds].join(', ')||'미확인 확장 정보')+' 보호 중 · 원본과 편집 기록은 FCAD로 보관하세요.'
}
function diagnostic(){
 if(!project)return 'DWG 또는 DXF를 먼저 열어 주세요.'
 let lines=[label,'AXIS CAD 0.56.0',auxiliaryReport(project),...deviceDetails(),'','디코더 반환 코드 '+project.warning+' (0 이외는 원본과 대조 필요)','원본 블록 정의 '+project.definitions.length+'개 (공간 포함)','블록 안의 객체는 참조된 횟수만큼 집계합니다.','제외 수는 디코더가 반환한 객체 기준입니다.']
 lines.push('기본 화면 재사용 '+(telemetry.baseReuse||0)+'회 · 캐시 한도 '+Math.round(rasterBudget()*4/1048576)+' MiB')
 if(project.warning)lines.push('경고 해석 · '+warningText(project.warning),'코드만으로는 원인 객체를 특정할 수 없습니다.')
 lines.push('대체 표시 대상 글꼴 (도면 스타일 기준) · '+(project.fonts.join(', ')||'지정 없음'))
 lines.push('해치 · '+['기본','옅게','윤곽만','해치를 뒤로'][hatchMode],'표시 모드 · '+(faithful?'원본 중심':'읽기 쉽게'),'글꼴 연결 · '+([...fontsLocal].map(([k,v])=>k+' → '+v.name).join(', ')||'없음'),'외부 참조 · '+(project.xrefs?.join(', ')||'없음'))
 lines.push('외부 참조 위치 '+project.model.references.length+'개 · 비교 파일 '+([reference,...otherRefs].filter(Boolean).map(r=>r.name).join(', ')||'없음'))
 for(const r of project.model.references.slice(0,30))lines.push(r.kind+' · '+r.name+' · '+r.layer)
 lines.push(...fontSummary(project.metadata))
 if(classProtection(project))lines.push(classProtection(project),...(project.unknown||[]))
 if(project.model.counts.REGION||project.model.counts['3DSOLID'])lines.push('영역·솔리드는 직선 및 지원되는 원·타원 모서리의 평면 근사 투영으로 표시합니다. 높이와 숨은 선은 반영하지 않습니다.')
 if(project.model.counts.TOLERANCE||project.model.counts.MULTILEADER||project.model.counts.MLINE)lines.push('공차·다중 지시선·다중선은 근사 표시입니다. 기호와 세부 치수는 원본을 확인하세요.')
 for(let j=-1;j<project.sheets.length;j++){
 if(j>=0&&Object.getOwnPropertyDescriptor(project.sheets,j)?.get){lines.push('배치 미판독 · '+project.sheetNames[j]);continue}
 const s=j<0?project.model:project.sheets[j]
 if(s.linearAudit){
 const a=s.linearAudit
 lines.push('선형 치수 대조 '+a.tested+'건 · 계산값 차이 '+a.errors+'건 · 숫자 표기 차이 '+a.overrides+'건','원본 정의 좌표 기준입니다. 표기 차이는 축척이나 사용자 지정값일 수 있습니다.',...a.details)
 }
 if(s.dimensionFallback)lines.push('누락된 치수 블록 대체 '+s.dimensionFallback+'개')
 if(s.unresolved)lines.push('미해결 블록 '+s.unresolved+'개')
 if(s.islandChanges)lines.push('해치 섬 규칙으로 제외한 내부 경계 '+s.islandChanges+'개')
 if(s.largeHatches)lines.push('복잡한 해치 기본 규칙 적용 '+s.largeHatches+'개')
 if(s.dynamic)lines.push('익명 동적 블록 표시 '+s.dynamic+'개')
 if(s.projected||s.omittedEdges)lines.push(s.name+' · 투영 곡선 '+(s.projected||0)+'개 · 부분 누락 모서리 '+(s.omittedEdges||0)+'개')
 let total=Object.values(s.counts).reduce((n,c)=>n+c.total,0)
 lines.push('','■ '+s.name+' · '+total.toLocaleString()+'건 · 제외 '+s.skip,'블록·치수 참조 '+s.instances.length+' · 배치 뷰 '+s.views.length,'유형   전체 / 근사·부분 / 제외 / 비표시 속성')
 if(s.prepareMs!=null)lines.push('배치 변환 '+Math.round(s.prepareMs)+' ms')
 for(const vp of s.views)if(viewportScales(vp))lines.push('뷰 '+vp.viewportId+viewportScales(vp))
 lines.push('닫힘 보정 '+s.closed+' · 폭 적용 '+s.widths+' · 문자 방향 '+s.turned+' · 정렬표 적용 '+s.sorts)
 lines.push('가림막 '+s.masks.length+' · 문서 미리보기 '+s.inserts.filter(o=>o.image).length+'/'+s.inserts.length)
 if(s.excluded.length)lines.push('제외 상세 · 유형 / 핸들 / 레이어 (최대 40건)',...s.excluded)
 for(let [type,c] of Object.entries(s.counts))lines.push(type+'   '+[c.total,c.approx,c.skip,c.hidden].join(' / '))
 }
 lines.push('','곡선·해치·서식·선 굵기는 근사 표시입니다. 없는 글꼴은 대체합니다. 객체 정렬표를 적용하며 삽입 문서는 EMF 문자·선 위주로 표시합니다. 배치는 평면 직사각형 뷰 위주로 표시합니다. 블록과 배치 보존은 구조 유지 DWG를 사용하세요.')
 lines.push('','도면별 최근 경고·오류 (UTC)',...(recent.length?recent:['없음']))
 return lines.join('\n')
}
function showReport(){
 menu('호환성 진단',['TXT 저장',...(project.model.issues?.length?['누락 위치']:[]),'참조 비교','블록 구조','해치 표시','선 굵기','글꼴 연결',faithful?'읽기 쉽게':'원본 중심',showFills?'채움 숨기기':'채움 표시',useColors?'가독성 색상':'원본 색상',maskOn?'가림막 끄기':'가림막 켜기',showHud?'성능 표시 끄기':'성능 표시 켜기',...((paper||currentScene).inserts.length?['삽입 문서']:[])],t=>{
 if(t==='누락 위치')return issueMenu()
 if(t==='TXT 저장')return saveBytes('txt',new TextEncoder().encode(diagnostic()))
 if(t==='글꼴 연결')return fontFile.click()
 if(t==='읽기 쉽게'||t==='원본 중심'){faithful=!faithful;dropSheet();draw();return say(faithful?'원본 중심':'읽기 쉽게 · 작은 글자 확대')}
 if(t==='선 굵기')return menu('선 굵기 표시',['원본 비율','균일하게','1.5배','2배'],v=>{
 penFactor=({'원본 비율':1,'균일하게':0,'1.5배':1.5,'2배':2})[v]
 dropSheet();draw();say('선 굵기 · '+v)
 },'화면 표시용 설정입니다. 폴리선의 실제 폭과 원본 치수는 유지합니다.')
 if(t==='해치 표시')return hatchChoice()
 if(t==='참조 비교')return referenceMenu()
 if(t==='블록 구조')return blockMenu()
 if(t==='삽입 문서')return previewMenu()
 if(t.startsWith('성능')){showHud=!showHud;return updateHud()}
 if(t.startsWith('가림막'))maskOn=!maskOn
 else if(t.startsWith('채움'))showFills=!showFills
 else useColors=!useColors
 draw()
 },diagnostic())
 panel.classList.add('diagnosis')
}
function blockMenu(parent=-1){
 let scene=paper||project.model,nodes=scene.instances
 let children=nodes.map((n,i)=>[n,i]).filter(([n])=>n.parent===parent)
 let n=nodes[parent]
 menu('원본 블록 구조',parent<0?[]:['상위로',...(!paper?['범위 보기']:[])],t=>{
 if(t==='상위로')blockMenu(n.parent)
 else{
 let box=bounds()
 for(let j=n.first;j<n.end;j++)for(let [u,v] of anchors(scene.rows[j]))grow(box,u,v,u,v)
 if(Number.isFinite(box[0])){
 select('이동');autoFit=false;autoFit=false;frameBox(box,.75);draw();say('원본 참조 범위 · '+n.name)
 }else say('표시할 선이 없는 블록입니다')
 }
 },n?['정의 '+n.name+' · #'+n.reference,'삽입점 '+n.origin.map(fmt).join(', '),'배율 '+n.scale.map(fmt).join(' × ')+' · '+fmt(n.rotation*180/Math.PI)+'°','하위 참조 '+children.length+'개'].join('\n'):'원본 기준 · 이름을 누르면 하위 참조와 배율을 볼 수 있습니다.')
 for(let [node,i] of children){
 let b=document.createElement('button');b.className='entry';b.textContent=node.name+'  ·  #'+node.handle;b.onclick=()=>blockMenu(i);items.append(b)
 }
}
function frameBox(box,factor=.91){
 let [l,b,r,t]=box
 if(!Number.isFinite(l)){l=b=0;r=100;t=50}
 k=factor*Math.min(W/(r-l||1),H/(t-b||1));x=(W-(r+l)*k)/2;y=(H+(b+t)*k)/2
}
function changeSpace(s){
 resetAutoArea()
 if(paper===s){if(paper)fit();return}
 if(!paper)modelView={x:x-W/2,y:y-H/2,k,autoFit,overview}
 dropSheet()
 if(paper)paper.index=null
 paper=s;for(let el of document.querySelectorAll('#bar button:nth-child(n+2):nth-child(-n+5):not(:nth-child(4)),#undo,aside>button'))el.disabled=!!s;document.body.classList.toggle('paper',!!paper)
 spaceBtn.textContent=s?s.name:'모델'
 updateTabs()
 paperFuture=[];paperStart=null
 readPaperMarks()
 select('이동',false)
 if(paper){fit();say('배치 · 측정에서 뷰 안의 거리를 잴 수 있습니다')}
 else{
 autoFit=modelView.autoFit;overview=modelView.overview
 if(autoFit)fit(overview)
 else{x=W/2+modelView.x;y=H/2+modelView.y;k=modelView.k;draw()}
 }
}
async function selectSheet(i){
 const waiting=!!Object.getOwnPropertyDescriptor(project.sheets,i)?.get
 const ownBusy=waiting&&!busy.open
 try{
 if(ownBusy){busy.showModal();await loadStage(20,'배치 준비')}
 const target=project.sheets[i]||null
 if(ownBusy)await loadStage(80,'배치 화면 생성')
 changeSpace(target)
 }catch(e){logIssue('배치',e);say('배치 열기 실패 · '+e.message)}
 finally{if(ownBusy)busy.close()}
}
function spaceMenu(){
 if(!project)return say('DWG 또는 DXF에서 공간을 선택할 수 있습니다')
 let items=['모델',...(project.sheetNames||project.sheets.map(s=>s.name))]
 menu('공간 선택',items,t=>selectSheet(items.indexOf(t)-1),'배치에서 직접 거리를 잴 수 있습니다. 뷰 번호를 누르면 해당 영역으로 확대합니다.')
 if(items.length>1){
 const preview=document.createElement('button')
 preview.textContent='배치 미리보기';preview.onclick=()=>previewSheets(0)
 document.getElementById('items').append(preview)
 }
 if(paper)for(let v of paper.views){
 let b=document.createElement('button')
 b.textContent='뷰 '+v.viewportId+viewportScales(v)
 b.onclick=()=>{
 panel.close();autoFit=false
 const {x:a,y:d}=v.viewportCenter
 frameBox([a-v.width/2,d-v.height/2,a+v.width/2,d+v.height/2]);draw()
 say(paper.name+' · 뷰 '+v.viewportId+' · 1 : '+fmt(v.viewHeight/v.height))
 };document.getElementById('items').append(b)
 }

}
function attach(doc){
 clearTimeout(viewSaveTimer);viewKey="";paperStart=null;paperMarks=[];paperFuture=[]
 dropNavigationMap();freeFrame();detachReference()
 dropSheet()
 // Missing annotative hatch contexts may otherwise cover entire rooms.
 hatchMode=hatchCount(doc)&&!hasHatchData(doc)?3:0
 showFills=true
 for(let el of document.querySelectorAll('#bar button,#undo,aside button'))el.disabled=false
 project=doc||null;paper=null;modelView=null;currentScene=project?.model||null
 document.body.classList.remove('paper')
 spaceBtn.textContent='모델';spaceBtn.hidden=reportBtn.hidden=!doc
 updateTabs()
}
spaceBtn.onclick=spaceMenu;reportBtn.onclick=()=>{try{showReport()}catch(e){logIssue("진단",e);say("배치 진단 실패 · "+e.message)}}
busy.oncancel=e=>e.preventDefault()
// Maintain distinct display indexes while reusing the model in clipped viewports.
function snapshotIndex(){return {rows,display,tiles,extent,mainExtent,texts,arcCenters,cacheLayers,cacheRows,currentScene}}
function applyIndex(s){
 ;({rows,display,tiles,extent,mainExtent,texts,arcCenters,cacheLayers,cacheRows,currentScene}=s)
}
function paperIndex(){
 if(paper.index)return paper.index
 let old=snapshotIndex()
 try{
 rows=paper.rows;currentScene=paper;indexRows()
 paper.index=snapshotIndex()
 return paper.index
 }finally{applyIndex(old)}
}
let drawingViewport=null
function viewportScales(v){
 const scales=new Set()
 for(const c of project?.metadata?.hatches?.values()||[]){
 const name=c.views.get(v.handle)
 if(name)scales.add(name)
 }
 return scales.size?' · 주석 '+[...scales].join(', '):''
}
function hatchRatio(context,vp){
 if(!context||!vp)return 1
 const a=context.ratios?.get(context.scale),b=context.ratios?.get(context.views.get(vp.handle))
 return a>0&&b>0&&Number.isFinite(b/a)?b/a:1
}
// The viewport center is in display coordinates, target in model coordinates.
// Invert the view twist for the center and use the same framing for measurement.
function viewportModel(v){
 const twist=Number.isFinite(v.viewTwistAngle)?v.viewTwistAngle:0
 const [cx,cy]=add(rot(pt(v.displayCenter),-twist),[v.targetPoint?.x||0,v.targetPoint?.y||0])
 const w=v.width*v.viewHeight/v.height,h=v.viewHeight
 const a=Math.abs(Math.cos(twist)),b=Math.abs(Math.sin(twist))
 return {cx,cy,twist,width:w*a+h*b,height:w*b+h*a}
}
function paintLayout(){
 indexRows()
 let old=snapshotIndex(),ox=x,oy=y,ok=k
 g.clearRect(0,0,W,H)
 for(let vp of paper.views.slice().sort((a,b)=>a.z-b.z)){
 if(!visibleViewport(vp))continue
 let [cx,cy]=screen(pt(vp.viewportCenter)),w=vp.width*k,h=vp.height*k
 if(!(w>0&&h>0)||cx+w/2<0||cy+h/2<0||cx-w/2>W||cy-h/2>H)continue
 g.save()
 try{
 g.beginPath();g.rect(cx-w/2,cy-h/2,w,h);g.clip()
 drawingViewport=vp;frozen=viewportFrozen(vp);maskedBlocks=frozen.size?viewportBlocks(currentScene):null
 k=h/vp.viewHeight
 const box=viewportModel(vp)
 x=cx-box.cx*k;y=cy+box.cy*k
 if(box.twist){
 g.translate(cx,cy);g.rotate(-box.twist);g.translate(-cx,-cy)
 paint(true,cx-box.width*k/2,cy-box.height*k/2,cx+box.width*k/2,cy+box.height*k/2)
 }else paint(true,Math.max(0,cx-w/2),Math.max(0,cy-h/2),Math.min(W,cx+w/2),Math.min(H,cy+h/2))
 }finally{g.restore();x=ox;y=oy;k=ok;drawingViewport=null;frozen=null;maskedBlocks=null}
 }
 try{applyIndex(paperIndex());paint(true)}finally{applyIndex(old)}
}
function layerVisible(o){return !hidden.has(o.l)&&!frozen?.has(currentScene?.styles[o.s]?.handle)}
// DWG uses signed lengths, including zero for a dot. Make explicit
// alternating ink/gap pairs without moving the pattern's origin.
function hatchDashes(values,ratio){
 const parts=[]
 let period=0
 for(const raw of values||[]){
 const length=Math.abs(raw)*ratio
 if(!Number.isFinite(length))return {parts:[],period:0}
 if((parts.length%2===0)!==(raw>=0))parts.push(0)
 parts.push(length);period+=length
 }
 if(parts.length%2)parts.push(0)
 return {parts,period}
}
// Restrict the row count to the visible clip rather than the whole drawing.
// Decimate by whole rows on overview so the retained rows stay registered.
function hatchWindow(f,ratio,box,view,k,faithful){
 const [left,bottom,right,top]=view
 const x1=Math.max(box[0],left)-box[0],x2=Math.min(box[2],right)-box[0]
 const y1=Math.max(box[1],bottom)-box[1],y2=Math.min(box[3],top)-box[1]
 const c=Math.cos(f.a),s=Math.sin(f.a)
 const x=(x1+x2)/2,y=(y1+y2)/2
 const dx=(Math.abs(c)*(x2-x1)+Math.abs(s)*(y2-y1))/2+2/k
 const dy=(Math.abs(s)*(x2-x1)+Math.abs(c)*(y2-y1))/2+2/k
 const u=c*x+s*y,v=c*y-s*x
 const ox=f.origin[0]-box[0],oy=f.origin[1]-box[1]
 const base=c*oy-s*ox,spacing=Math.abs(f.spacing)*ratio
 if(!(spacing>0&&Number.isFinite(spacing)))return null
 const step=Math.max(1,Math.ceil(Math.max((faithful?(drawingViewport?.85:1.2):4)/k,dy/480)/spacing))
 const gap=spacing*step,first=Math.ceil((v-dy-base)/gap)
 const count=Math.min(964,Math.floor((v+dy-base)/gap)-first+1)
 if(!Number.isSafeInteger(first)||!Number.isFinite(count))return null
 return {left:u-dx,right:u+dx,start:c*ox+s*oy,base,gap,first,count,step,shift:step*(f.shift||0)*ratio*Math.sign(f.spacing)}
}
function extras(l,d,r,t,object){
 if(!currentScene)return
 g.save()
 if(showFills)for(let o of [object]){
 if(!intersects(o.box,l,d,r,t)||!layerVisible(o))continue
 let color=useColors?currentScene.styles[o.s].color:'#6189ae'
 if(!o.path){
 o.path=new Path2D()
 for(let vs of o.loops){
 vs.forEach(([a,b],i)=>{if(!i)o.path.moveTo(a-o.box[0],b-o.box[1]);else o.path.lineTo(a-o.box[0],b-o.box[1])})
 o.path.closePath()
 }
 // Keep precise corners after the nested path arrays are released.
 const count=o.loops.reduce((n,ring)=>n+ring.length,0)
 if(count<=4096){
  const coords=new Float64Array(count*2)
  let i=0
  for(const ring of o.loops)for(const [u,v] of ring){coords[i++]=u;coords[i++]=v}
  Object.defineProperty(o,'snapVertices',{value:coords,configurable:true})
 }
 o.loops=null
 }
 g.save();g.translate(x+o.box[0]*k,y-o.box[1]*k);g.scale(k,-k)
 g.fillStyle=color
 if(hatchMode===2&&o.hatch){g.strokeStyle=color;g.lineWidth=.8/k;g.stroke(o.path)}
 else if(o.solid){g.globalAlpha*=hatchMode===1&&o.hatch ? .14 : faithful ? 1 : .42;g.fill(o.path,'evenodd')}
 else{
 g.clip(o.path,'evenodd');g.globalAlpha*=hatchMode===1 ? .22 : faithful?1:.63;g.strokeStyle=color;g.lineWidth=.7/k
 const ratio=hatchRatio(o.context,drawingViewport)
 for(let f of o.defs.length?o.defs:[{a:Math.PI/4,spacing:8/k,origin:[o.box[0],o.box[1]]}]){
 const win=hatchWindow(f,ratio,o.box,[l,d,r,t],k,faithful)
 if(!win)continue
 const {parts,period}=hatchDashes(f.dash,ratio)
 g.save();g.rotate(f.a)
 if(period>0&&period*k>.5){
 g.setLineDash(parts)
 g.lineCap=f.dash.includes(0)?'round':'butt'
 }
 // Maintain the average coverage when dense parallel lines are decimated.
 if(win.step>1)g.globalAlpha*=Math.min(win.step,Math.max(1,win.gap*k/.7))
 g.beginPath()
 for(let j=0;j<win.count;j++){
 const row=win.first+j,at=win.base+row*win.gap
 let start=win.left
 if(period>0&&period*k>.5){
 const phase=win.start+row*win.shift
 start-=((start-phase)%period+period)%period
 }
 g.moveTo(start,at);g.lineTo(win.right,at)
 }
 g.stroke();g.restore()
 }}
 g.restore()
 }
 g.restore()
}

// UI state is keyed by the complete drawing digest, independent of the editing history.
let viewKey='',viewSaveTimer,paperStart=null,paperMarks=[],paperFuture=[]
function updateTabs(){
 const names=project?.sheetNames||[]
 spaceTabs.hidden=!names.length
 spaceTabs.replaceChildren()
 if(!names.length)return
 ;['모델',...names].forEach((name,i)=>{
  const b=document.createElement('button')
  b.textContent=name
  b.setAttribute('aria-pressed',String(i===0?!paper:paper?.name===name))
  b.onclick=()=>selectSheet(i-1)
  spaceTabs.append(b)
 })
 spaceBtn.setAttribute("aria-label","공간 선택 및 배치 미리보기")
 const selected=spaceTabs.querySelector('[aria-pressed=true]')
 if(selected)spaceTabs.scrollLeft=selected.offsetLeft-spaceTabs.offsetLeft-(spaceTabs.clientWidth-selected.offsetWidth)/2
}
function saveSpaceView(){
 if(!viewKey||!W||!H)return
 try{localStorage.setItem(viewKey,JSON.stringify({sheet:paper?.name||null,center:world([W/2,H/2]),scale:k,autoFit,overview}))}catch{}
}
function scheduleViewSave(){
 if(!viewKey||touches.size)return
 clearTimeout(viewSaveTimer);viewSaveTimer=setTimeout(saveSpaceView,350)
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)saveSpaceView()})
window.addEventListener('pagehide',saveSpaceView)
async function openSavedSpace(){
 let saved
 viewKey=bookKey?'axis.view45.'+bookKey:''
 try{if(viewKey)saved=JSON.parse(localStorage.getItem(viewKey))}catch{}
 const name=saved?saved.sheet:project.startSheet
 const index=project.sheetNames.indexOf(name)
 if(index>=0){
  await loadStage(94,'배치 준비 · '+name)
  await selectSheet(index)
 }
 if(saved&&(paper?.name||null)===name){
  if(!saved.autoFit)resumeView(saved)
  else if(!paper&&!saved.overview)fit()
 }
 scheduleViewSave()
}
function previewSheets(i){
 const names=project.sheetNames
 menu('배치 미리보기 · '+(i+1)+' / '+names.length,[...(i?['이전']:[]),'이 배치 열기',...(i+1<names.length?['다음']:[])],
  t=>t==='이 배치 열기'?selectSheet(i):previewSheets(i+(t==='이전'?-1:1)),names[i])
 const image=document.createElement('canvas')
 image.width=560;image.height=360;image.className='layoutPreview'
 items.prepend(image)
 // Use the same clipped viewport renderer without changing the live camera.
 const old=[g,W,H,x,y,k,paper,sel],index=snapshotIndex()
 try{
  paper=project.sheets[i];sel=-1
  W=image.width;H=image.height;g=image.getContext('2d')
  frameBox(paperIndex().extent,.94);paintLayout()
 }catch(e){image.remove();help.textContent='미리보기 실패 · '+e.message}
 finally{
  if(paper&&paper!==old[6])paper.index=null
  ;[g,W,H,x,y,k,paper,sel]=old;applyIndex(index)
 }
}
function viewportFrozen(v){
 const ids=new Set()
 for(const handle of v.frozenLayerIds||[]){
  ids.add(handle)
  if(typeof handle==='string'){ids.add(handle.toUpperCase());ids.add(handle.toLowerCase())}
 }
 return ids
}
function visibleViewport(v){
 return !v.invisible&&v.status!==-1&&v.width>0&&v.height>0&&v.viewHeight>0&&
  [v.width,v.height,v.viewHeight,v.viewportCenter?.x,v.viewportCenter?.y].every(Number.isFinite)
}
function pointInView(v,p){
 return visibleViewport(v)&&Math.abs(p[0]-v.viewportCenter.x)<=v.width/2&&Math.abs(p[1]-v.viewportCenter.y)<=v.height/2
}
function sheetToModel(v,p){
 const {cx,cy,twist}=viewportModel(v)
 return add([cx,cy],rot(mul(sub(p,pt(v.viewportCenter)),v.viewHeight/v.height),-twist))
}
function modelToSheet(v,p){
 const {cx,cy,twist}=viewportModel(v)
 return add(pt(v.viewportCenter),rot(mul(sub(p,[cx,cy]),v.height/v.viewHeight),twist))
}
function flatView(v){
 const d=v.viewDirection
 return !(v.clippingBoundaryId&&v.clippingBoundaryId!=='0'||v.statusBitFlags&1||d&&(Math.abs(d.x)>1e-8||Math.abs(d.y)>1e-8||d.z<=0))
}
function rectText(a,b){return areaText(Math.abs((a[0]-b[0])*(a[1]-b[1])))}
function paperTap(raw,exact,hit){
 if(!exact&&!hit)return commitMagnet(raw,magneticHit(raw))
 const hits=paper.views.filter(v=>pointInView(v,raw))
 if(hits.length!==1)return say(hits.length?'뷰가 겹치는 곳은 측정할 수 없어요':'도면 뷰 안에서 점을 선택하세요')
 const v=hits[0]
 if(!flatView(v))
  return say('원근·경사·비정형 뷰는 모델에서 측정하세요')
 if(paperStart&&paperStart.v!==v)return say('첫 점과 같은 뷰에서 선택하세요 · 되돌리기로 시작점 취소')
 let point=sheetToModel(v,raw)
 if(!point.every(Number.isFinite))return say('뷰 좌표를 확인할 수 없습니다')
 const snapped=!!hit?.name
 if(hit){
  if(hit.v!==v)return say('같은 뷰에서 다시 선택하세요')
  point=hit.q
 }
 if(!paperStart){
  if(areaDraft)resetAutoArea()
  paperStart={v,point,tool:mode};paperFuture=[];draw()
  return say('뷰 '+v.viewportId+' · 1 : '+fmt(v.viewHeight/v.height)+(snapped?' · 스냅':'')+' · 끝점 선택')
 }
 const length=dist(paperStart.point,point)
 if(!(length>0&&Number.isFinite(length)))return say('서로 다른 두 점을 선택하세요')
 const rect=mode==='배치 면적'
 if(rect){
  const a=paperStart.point
  if(point[0]===a[0]||point[1]===a[1])return say('대각선 모서리를 선택하세요')
  for(const corner of [[point[0],a[1]],[a[0],point[1]]]){
   const pos=modelToSheet(v,corner)
   if(!pointInView(v,pos)||paper.views.some(w=>w!==v&&pointInView(w,pos)))return say('영역 전체가 같은 뷰 안에 있어야 합니다')
  }
 }
 const value=rect?rectText(paperStart.point,point):len(length)
 const mark={id:v.viewportId,a:paperStart.point,b:point,rect}
 if(!rect){
  const frame=dimensionFrame(modelToSheet(v,mark.a),modelToSheet(v,point))
  g.save()
  try{
   const box=frame&&screenDimensionLayout(frame,dimensionText(length),[],null,{sheetView:v})
   mark.unit=1/k
   if(box)mark.offset=box.d*frame.sign/k
  }finally{g.restore()}
 }
 paperMarks.push(mark)
 offerAutoArea(mark,v)
 paperStart=null;paperFuture=[]
 draw();measureNotice(value);say('뷰 '+v.viewportId+' · '+value+(snapped?' · 스냅':''))
 storePaperMarks()
}
function paperMarkKey(){return viewKey&&paper?viewKey+'.marks.'+paper.name:''}
function readPaperMarks(){
 paperMarks=[]
 if(!paperMarkKey())return
 try{
  const data=JSON.parse(localStorage.getItem(paperMarkKey()))
  if(Array.isArray(data))paperMarks=data.filter(o=>[o?.a,o?.b].every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)))
 }catch{}
}
function storePaperMarks(){
 if(!paperMarkKey())return
 try{localStorage.setItem(paperMarkKey(),JSON.stringify(paperMarks))}catch{say('배치 측정 저장 공간이 부족합니다')}
}
function stepPaper(redo){
 resetAutoArea()
 if(redo&&paperFuture.length){
  const item=paperFuture.pop()
  if(item.v){if(item.tool!==mode)return say('측정 도구가 변경되었습니다');paperStart=item}
  else paperMarks.push(item)
 }else if(!redo&&paperStart){paperFuture.push(paperStart);paperStart=null}
 else if(!redo&&paperMarks.length)paperFuture.push(paperMarks.pop())
 draw();storePaperMarks();say('배치 측정 '+paperMarks.length+'개')
}
function paintPaperMarks(){
 measureSteps.hidden=!sheetTool(mode)
 measureUndo.disabled=!paperStart&&!paperMarks.length;measureRedo.disabled=!paperFuture.length
 g.save()
 g.lineWidth=1.6;g.strokeStyle=dimensionStyle.color;g.fillStyle='#54f6db'
 const occupied=[]
 for(const mark of paperMarks){
  const v=paper.views.find(v=>v.viewportId===mark.id)
  if(!v||!visibleViewport(v))continue
  const a=modelToSheet(v,mark.a),b=modelToSheet(v,mark.b)
  if(mark.rect){
   const [u,w]=mark.a,[r,t]=mark.b
   guidePath([mark.a,[r,w],mark.b,[u,t]].map(q=>modelToSheet(v,q)),true)
   g.save();g.fillStyle='#47e4c633';g.fill();g.strokeStyle='#47e4c6';g.stroke();g.restore()
  }else{
   const layout={segments:[{unit:mark.unit,offset:mark.offset}]}
   distanceDimension(a,b,dimensionStyle.screen||!mark.unit?occupied:null,null,layout,0,dist(mark.a,mark.b))
   continue
  }
  for(const p of [a,b]){g.beginPath();g.arc(...screen(p),3,0,2*Math.PI);g.fill()}
  g.save();badge(rectText(mark.a,mark.b),mul(add(a,b),.5));g.restore()
 }
 if(paperStart){g.beginPath();g.arc(...screen(modelToSheet(paperStart.v,paperStart.point)),5,0,2*Math.PI);g.fill()}
 g.restore()
}
