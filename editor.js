const add=([a,b],[x,y])=>[a+x,b+y],sub=(a,b)=>add(a,mul(b,-1)),mul=([a,b],s)=>[a*s,b*s],dist=(a,b)=>Math.hypot(...sub(a,b)),angle=([x,y])=>Math.atan2(y,x),polar=(r,a)=>[r*Math.cos(a),r*Math.sin(a)],rot=(v,a)=>polar(Math.hypot(...v),angle(v)+a),cross=([a,b],[x,y])=>a*y-b*x,fmt=n=>Number(n.toFixed(5))
let rows=[],hidden=new Set(),layer='0',past=[],future=[],mode='이동',pts=[],sel=-1,k=1,x=0,y=0,W=0,H=0,dirty=false,label='',g=c.getContext('2d'),touches=new Map()
const screen=([a,b])=>[x+a*k,y-b*k],world=([a,b])=>[(a-x)/k,(y-b)/k]
const say=s=>msg.textContent=s
function anchors(o){
 if(o.q)return [o.p,o.q,mul(add(o.p,o.q),.5)]
 if(o.r)return [o.p,...[0,1,2,3].map(i=>add(o.p,polar(o.r,i*Math.PI/2)))]
 return [o.p]
}
function draw(){
 scheduleViewSave()
 let start=performance.now();telemetry.submitted=0
 const moving=touches.size&&['pan','multi'].includes(gesture?.kind)
 const settled=!!(motionPad||c.style.transform)
 if(moving)telemetry.motionFull=(telemetry.motionFull||0)+1
 try{drawScene();paintAutoArea()}finally{telemetry.vectorAt=performance.now();telemetry.drawMs=performance.now()-start;telemetry.maxDraw=Math.max(telemetry.maxDraw||0,telemetry.drawMs)
 if(moving)telemetry.moveMax=Math.max(telemetry.moveMax||0,telemetry.drawMs)
 else if(settled)telemetry.settleMax=Math.max(telemetry.settleMax||0,telemetry.drawMs)
 updateHud()}
}
function setLabel(el,value){if(el.textContent!==value)el.textContent=value}
function drawScene(){
 setLabel(sideLog,'측정 기록  '+records.length+'개')
 setLabel(sideValue,active?describe(active):'')
 clearTimeout(settle);dropMotionPad();c.style.transform='';lastView=[x,y,k]
 const obj=rows[sel]
 setLabel(details,['도구   '+mode,'현재층   '+layer,'도형   '+rows.length,'숨긴 층   '+hidden.size,'',...pts.map(([u,v],i)=>'점 '+(i+1)+'   '+fmt(u)+', '+fmt(v)),obj?'선택 층   '+obj.l:'',obj?.q?'길이   '+fmt(dist(obj.p,obj.q)):obj?.r?'반지름   '+fmt(obj.r):obj?.text||''].join('\n'))

 if(paper){freeFrame();setLabel(details,[paper.name,'배치 뷰   '+paper.views.length,'가림막   '+paper.masks.length,'삽입 문서   '+paper.inserts.length].join('\n'));indexRows();paintSheet();paintPaperMarks();paintDistanceEdit();return}
 modelBase();rememberNavigationMap();modelOverlays()
}
function modelOverlays(){
 reviewOverlay()
 g.strokeStyle=g.fillStyle='#68ffd5';g.lineWidth=2;g.beginPath()
 for(let p of pts){let [a,b]=screen(p);g.lineTo(a,b);g.fillRect(a-4,b-4,8,8)}g.stroke();measureOverlay();overlays();siteDraw();studioDraw();paintDistanceEdit()
}
let autoFit=true
// Search long, visible edges only. Match both corners even when two sheets share a side.
function drawingFrames(){
 const span=Math.max(mainExtent[2]-mainExtent[0],mainExtent[3]-mainExtent[1])
 if(!Number.isFinite(span)||span<=0)return []
 const h=[],v=[],eps=span*1e-6,minimum=span/100
 const suppressed=hiddenParents(currentScene)
 for(const o of rows){
  if(!o.q||o.invisible||hidden.has(o.l)||suppressed.has(o.block))continue
  const dx=Math.abs(o.q[0]-o.p[0]),dy=Math.abs(o.q[1]-o.p[1])
  if(dx>=minimum&&dy<=eps)h.push([Math.min(o.p[0],o.q[0]),o.p[1],dx])
  if(dy>=minimum&&dx<=eps)v.push([o.p[0],Math.min(o.p[1],o.q[1]),dy])
 }
 const longest=edges=>edges.sort((a,b)=>b[2]-a[2]).slice(0,1024)
 const sides=longest(v),tops=longest(h),found=[]
 const close=(a,b)=>Math.abs(a-b)<=eps
 const corner=(x,y,len)=>sides.some(([u,w,d])=>close(x,u)&&close(y,w)&&close(len,d))
 const tested=new Set()
 for(const [left,bottom,width] of tops){
  for(const [u,top,w] of tops){
   const height=top-bottom
   if(!close(left,u)||!close(width,w)||height<=0)continue
   const ratio=Math.max(width/height,height/width)
   if(ratio<1.16||ratio>1.85)continue
   const key=[left,bottom,width,height].map(n=>Math.round(n/eps)).join('/')
   if(tested.has(key))continue
   tested.add(key)
   if(corner(left,bottom,height)&&corner(left+width,bottom,height))
    found.push({box:[left,bottom,left+width,top],area:width*height})
  }
 }
 found.sort((a,b)=>b.area-a.area)
 const list=[]
 for(const {box,area} of found){
  if(area<found[0].area*.18||list.length>=100)break
  const [l,b,r,t]=box
  if(list.some(([x,y,u,v])=>Math.max(0,Math.min(r,u)-Math.max(l,x))*Math.max(0,Math.min(t,v)-Math.max(b,y))>.8*area))continue
  list.push(box)
 }
 return list.sort((a,b)=>Math.abs(a[3]-b[3])<eps?a[0]-b[0]:b[3]-a[3])
}
function sheetFrameMenu(){
 indexRows()
 const boxes=drawingFrames()
 if(!boxes.length){fit(true);return say('직사각형 도곽을 찾지 못해 주요 영역을 표시합니다')}
 const titles=boxes.map((box,i)=>'도곽 '+(i+1))
 menu('도곽 맞춤 · '+boxes.length+'개',['전체 도면',...titles],t=>{
  const box=boxes[titles.indexOf(t)]
  if(!box)return fit()
  settleMeasurementInput();autoFit=false;frameBox(box,.94);draw();say(t+' · 화면 맞춤')
 },'위에서 아래로, 같은 줄은 왼쪽부터 표시합니다.')
 const all=bounds()
 for(const box of boxes)grow(all,...box)
 const scale=Math.min(96/(all[2]-all[0]),46/(all[3]-all[1]))
 for(let i=0;i<boxes.length;i++){
  const button=items.children[i+1],map=document.createElement('canvas')
  map.width=208;map.height=104;map.style.cssText='width:100%;max-width:104px;height:52px'
  button.style.cssText='height:auto;display:flex;flex-direction:column;align-items:center;padding:10px'
  const ctx=map.getContext('2d')
  ctx.scale(2,2)
  boxes.forEach(([l,b,r,t],j)=>{
   ctx.fillStyle=i===j?'#36e1c6':'#52688a'
   ctx.fillRect(52+(l-(all[0]+all[2])/2)*scale,26+((all[1]+all[3])/2-t)*scale,Math.max(1,(r-l)*scale-1),Math.max(1,(t-b)*scale-1))
  })
  button.prepend(map)
 }
}
function fit(main=false){
 settleMeasurementInput()
 autoFit=true;overview=main;indexRows()
 if(paper){frameBox(paperIndex().extent);draw();return}
 let [left,bottom,right,top]=main?mainExtent:extent
 if(!isFinite(left)){left=bottom=0;right=100;top=50}
 // Floating controls cover the edges of the stage on large screens; fit the drawing between them.
 const css=getComputedStyle(stage),inset=name=>parseFloat(css.getPropertyValue(name))||0
 const l=inset('--fit-l'),t=inset('--fit-t'),w=W-l,h=H-t-inset('--fit-b')
 k=.91*Math.min(w/(right-left||1),h/(top-bottom||1));x=l+(w-(right+left)*k)/2;y=t+(h+(top+bottom)*k)/2;draw()
}
function releaseViewCaches(){
 dropNavigationMap();freeFrame();dropSheet();dropMotionPad()
}
function resizeDrawing(){
 const w=stage.clientWidth,h=stage.clientHeight
 if(!w||!h)return
 const limit=memoryHint!=null&&memoryHint<768?3200000:7500000
 const d=Math.min(4,devicePixelRatio,Math.sqrt(limit/(w*h)))
 const cw=Math.round(w*d),ch=Math.round(h*d)
 if(W===w&&H===h&&c.width===cw&&c.height===ch)return
 const first=!W
 loupe.hidden=true
 if(!first)releaseViewCaches()
 x+=(w-W)/2;y+=(h-H)/2;W=w;H=h
 if(c.width!==cw)c.width=cw
 if(c.height!==ch)c.height=ch
 g.setTransform(cw/w,0,0,ch/h,0,0)
 resetGesture()
 if(first||autoFit)fit(overview);else draw()
}
let resizeTick=0
function scheduleDrawingResize(){
 if(!resizeTick)resizeTick=requestAnimationFrame(()=>{resizeTick=0;resizeDrawing()})
}
window.axisTrim=()=>{
 memoryHint=0
 releaseViewCaches()
 if(!document.hidden){scheduleDrawingResize();requestDraw()}
}
window.axisResume=()=>{measureMemory();scheduleDrawingResize();requestDraw()}
new ResizeObserver(scheduleDrawingResize).observe(stage)
window.addEventListener('resize',scheduleDrawingResize)
function zoom(f,p=[W/2,H/2],q=p){
 settleMeasurementInput()
 if(f!==1||dist(p,q)>.01)autoFit=false;let z=Math.max(1e-10,Math.min(1e10,k*f));[x,y]=add(q,mul(sub([x,y],p),z/k));k=z;if(touches.size)movingView();else requestDraw()}
const tools=[['이동'],['선','원','사각형','문자','폴리선','블록 삽입'],['옮기기','복사','회전','자르기','삭제','영역 선택','그립 편집','객체 속성','붙여넣기',...Object.keys(editHints),'다시 실행'],kinds]
function select(m,repaint=true){
 distanceEdit=null
 if(!['거리','수평','수직','배치 거리','배치 수평','배치 수직'].includes(m)||correction)resetAutoArea()
 if(planPick)finishPlanPick(null)
 reviewMark=null;dimAdjust=false;snapChoices=[];dimBtn.hidden=candidatesBtn.hidden=true;multiSet.clear();resetGesture();correction=null;marks=null
 if(placing){placing.bitmap.close();placing=null}
 if(paper&&m!=='이동'&&!sheetTool(m))return say('모델에서 편집 도구를 이용하세요')
 paperStart=null
 while(measureFuture.length&&!measureFuture.at(-1).record)measureFuture.pop()
 active=null;batch=[];finish.hidden=!['다중 선택','폴리선','영역 선택'].includes(m)&&!multiModes.includes(m);logBtn.hidden=!kinds.includes(m);hover=null;mode=m;pts=[];sel=-1;if(repaint)draw()
 Array.from(bar.children).filter(b=>!b.id).forEach((b,i)=>b.classList.toggle('on',!!tools[i]?.includes(m)||(i===3&&sheetTool(m))))
 siteBtn.classList.toggle('on',siteModes.includes(m))
 navSite.classList.toggle('on',siteModes.includes(m))
 if(matchMedia('(max-width:599px) and (min-height:600px)').matches&&(!!tools[2]?.includes(m)||siteModes.includes(m)))bar.lastElementChild.classList.add('on')
 if(!sheetTool(m))rememberTool(m)
 if(siteModes.includes(m))return say(m+' · '+(m==='점검 메모'?'위치 선택':m==='손그림'||m==='형광펜'?(deskState.pen?'펜으로 그리기 · 손가락으로 이동':'드래그로 그리기 · 두 손가락으로 이동'):'두 점을 선택하세요'))
 if(studioHints[m])return say(m+' · '+studioHints[m])
 if(editHints[m])return say(m+' · '+editHints[m])
 if(hints[m])return say(m+' · '+(m==='거리'?'탭으로 두 점 선택 · 길게 눌러 정밀 조정':hints[m]))
 say(m+' · '+(m==='이동'?'밀어 이동 · 두 번 탭 확대':m==='면적'?'꼭짓점을 찍고 첫 점을 다시 누르세요':m==='각도'?'꼭짓점 → 첫 방향 → 둘째 방향':m==='자르기'?'교차선까지 없앨 선 끝을 누르세요':tools[2].includes(m)?'대상 선택'+(m==='회전'?' · 중심점 기준':''):'점을 찍으세요 · 자동 스냅'))
}
function menu(title,options,action,hint=''){
 // A popup that redraws itself (a layer switch) stays where it was opened.
 const kept=panel.dataset.menu===title&&panel.classList.contains('anchored')?[panel.style.left,panel.style.top]:null
 panel.classList.remove('measure','diagnosis','startMenu','settingsMenu','dressed','anchored');titleBox.textContent=title;items.replaceChildren();help.textContent=hint
 panel.style.left=panel.style.top='';panel.dataset.menu=title
 queueMicrotask(()=>{dressMenu(title);if(kept){panel.classList.add('anchored');[panel.style.left,panel.style.top]=kept}})
 for(let t of options){let b=document.createElement('button');b.textContent=t;b.onclick=()=>{panel.close();pulse();action(t)};items.append(b)}
 if(!panel.open)panel.showModal()
}
closeBtn.onclick=()=>panel.close()
// Resolves false on 취소, the back button, or when another question is already open.
function ask(title,text,yes='확인',danger=false){
 if(askDialog.open)return Promise.resolve(false)
 askTitle.textContent=title;askText.textContent=text;askYes.textContent=yes
 askYes.className=danger?'danger':''
 return new Promise(resolve=>{
  let answer=false
  askYes.onclick=()=>{answer=true;askDialog.close()}
  askNo.onclick=()=>askDialog.close()
  askDialog.addEventListener('close',()=>resolve(answer),{once:true})
  askDialog.showModal()
 })
}
// On a folded phone a popup is a bottom sheet: pull its grip or title down to close it.
let sheetDrag=null
for(const handle of [sheetGrip,titleBox]){
 handle.onpointerdown=e=>{
  if(!matchMedia('(max-width:599px)').matches)return
  sheetDrag={id:e.pointerId,y:e.clientY,dy:0};handle.setPointerCapture(e.pointerId);panel.style.transition='none'
 }
 handle.onpointermove=e=>{
  if(sheetDrag?.id!==e.pointerId)return
  sheetDrag.dy=Math.max(0,e.clientY-sheetDrag.y);panel.style.translate='0 '+sheetDrag.dy+'px'
 }
 handle.onpointerup=handle.onpointercancel=e=>{
  if(sheetDrag?.id!==e.pointerId)return
  const close=e.type==='pointerup'&&sheetDrag.dy>90
  sheetDrag=null;panel.style.transition=panel.style.translate=''
  if(close)panel.close()
 }
}
function handleAndroidBack(){
 if(closeAppUpdate())return
 if(busy.open)return cancelOpen()
 const dialog=document.querySelector('dialog[open]')
 if(dialog){dialog.close();return}
 if(!library.hidden)return closeLibrary()
 DeviceExit.confirmExit(dirty)
}
function update(){info.textContent=label+'   ·   '+rows.length.toLocaleString()+'개   ·   '+'레이어 '+layer}
function commit(next){let first=0,a=rows.length,b=next.length
 while(first<a&&first<b&&rows[first]===next[first])first++
 while(a>first&&b>first&&rows[a-1]===next[b-1]){a--;b--}
 past.push({first,old:rows.slice(first,a),fresh:next.slice(first,b)})
 if(past.length>40)past.shift();future=[];rows=next;dirty=true;scheduleDraft();update();select(mode)}
function back(redo){
 let src=redo?future:past,dst=redo?past:future
 if(src.length){let change=src.pop(),{first,old,fresh}=change
 dst.push(change)
 if(change.note!=null)applyNote(change,!redo)
 else rows=rows.slice(0,first).concat(redo?fresh:old,rows.slice(first+(redo?old:fresh).length))
 dirty=true;scheduleDraft();update()}select(mode)
}
undo.onclick=()=>{
 if(multiSet.size)return select(mode)
 if(correction||placing)return select('이동')
 if(kinds.includes(mode)){
 stepMeasure(false)
 }else if(mode==='폴리선'&&pts.length){pts.pop();draw()}else if(pts.length||sel>=0)select(mode);else back(false)
}
finish.onclick=()=>paper?finishSheetPath():mode==='폴리선'?finishPoly():['영역 선택','다중 선택'].includes(mode)?editFinish():finishMeasure()
logBtn.onclick=()=>paper?sheetResults():listResults()
function layers(){
 let names=[...new Set(['0',layer,...studioLayers,...rows.map(o=>o.l)])]
 let opts=names.map(l=>(hidden.has(l)?'○ ':'● ')+l)
 menu('레이어',[...opts,'편집 잠금','＋ 현재층 지정','현재층 관리'],t=>{
 if(t==='현재층 관리')return layerStudio()
 if(t==='편집 잠금')return lockMenu()
 if(t==='＋ 현재층 지정'){
 let name=prompt('새 레이어 또는 기존 이름',layer)?.trim()
 if(name&&name.length<=100&&!/[<>/\\":;?*|=,\x00-\x1f]/.test(name)){if(!names.includes(name))studioLayers.add(name);layer=name;hidden.delete(name);update();siteChanged()}return}
 let l=names[opts.indexOf(t)];if(hidden.has(l))hidden.delete(l);else hidden.add(l);if(project)scheduleDraft();select(mode);layers()
 },'이름을 눌러 표시를 전환합니다. 숨긴 도형도 사본에 포함됩니다.')
}
info.onclick=()=>paper?spaceMenu():layers()
Array.from(bar.children).filter(b=>!b.id).forEach((b,i)=>b.onclick=()=>{
 if(i===0)select('이동')
 else if(i===3)measureFromSheet()
 else if(i<4)menu(b.textContent,tools[i],runTool)
 else if(i===4)layers()
 else if(i===5)fit()
 else menu('보기와 정밀 입력',[...(!paper?['도곽 맞춤']:[]),'화면 설정','측정 소수점 · '+(showDecimals?'ON':'OFF'),'집중 모드','주요 영역','확대','축소','참조 비교','좌표로 점 입력',...(units?[meters?'mm로 표시':'m로 표시']:[])],t=>{
 if(t==='도곽 맞춤')return sheetFrameMenu()
 if(t.startsWith('측정 소수점')){
  showDecimals=!showDecimals
  if(showDecimals&&!digits)digits=3
  saveDecimalMode()
  return refresh()
 }
 if(t==='화면 설정')return workspaceMenu()
 if(t==='집중 모드')return setFocus(true)
 if(t==='참조 비교')return referenceMenu()
 if(t==='주요 영역')fit(true)
 else if(t==='좌표로 점 입력')enterPoint()
 else if(t.endsWith('표시')){meters=!meters;refresh()}
 else zoom(t==='확대'?1.5:1/1.5)
 },'한 손가락으로 밀어 이동하고 두 번 탭해 확대하세요. 0.3초간 길게 누르면 돋보기로 위치를 조정할 수 있습니다. 전체 버튼은 멀리 떨어진 도형도 포함합니다.')
})
function near(p,snap){
 if(snap&&kinds.includes(mode))return snapPoint(p)
 let best=16/k,target=-1,point=p
 function test(d,i,q){if(d<best){best=d;target=i;point=q}}
 nearby(p,best,(o,i)=>{
 if(hidden.has(o.l))return
 if(snap){for(let q of anchors(o))test(dist(p,q),i,q);return}
 if(o.q){let [u,v]=sub(o.q,o.p),[a,b]=sub(p,o.p),t=Math.min(1,Math.max(0,(a*u+b*v)/(u*u+v*v||1)));test(dist(p,add(o.p,[u*t,v*t])),i,p)}
 else if(o.text){let [a,b]=rot(sub(p,o.p),-o.a);test(Math.hypot(Math.max(-a,a-o.h*o.text.length,0),Math.max(-b,b-o.h,0)),i,p)}
 else test(Math.abs(dist(o.p,p)-o.r),i,p)
 })
 return snap?point:target
}
function tap(raw,exact=false){
 if(distanceEdit)return say('표시된 점을 끌거나 측정 도구에서 거리점 조정을 선택하세요')
 if(mode==='배치 자동 면적')return paperTap(raw,true)
 if(paper)return sheetTool(mode)?(exact?paperTap(raw,true):commitMagnet(raw,magneticHit(raw))):undefined
 if(dimAdjust)return say('치수 조정 완료를 누른 후 다음 점을 선택하세요')
 if(placing)return placeTap(raw)
 if(!exact&&usesMagnet())return commitMagnet(raw,magneticHit(raw))
 let p=exact?raw:near(raw,true),a=pts[0],b=pts[1]
 if(correction)return correctPoint(p)
 if(kinds.includes(mode))return measureTap(raw,p,exact)
 if(siteModes.includes(mode))return siteTap(p)
 if(studioHints[mode])return studioTap(raw,p)
 if(editHints[mode])return editTap(raw,p)
 if(tools[2].includes(mode)){
 if(sel<0){
 sel=near(raw,false);if(sel<0)return say('도형을 더 가까이 누르세요')
 let o=rows[sel]
 if(lockedLayers.has(o.l)){sel=-1;return say('잠긴 레이어입니다')}
 if(studioCompound(o)){sel=-1;return say('복합 객체는 다중 선택 또는 분해 후 편집하세요')}
 if(mode==='삭제')return commit(rows.filter((_,i)=>i!==sel))
 if(mode==='자르기'){
 if(!o.q){select(mode);return say('직선만 자를 수 있습니다')}
 let v=sub(o.q,o.p),s=[]
 for(let z of rows)if(z.q&&!hidden.has(z.l)){
 let w=sub(z.q,z.p),d=cross(v,w);if(!d)continue
 let r=sub(z.p,o.p),t=cross(r,w)/d,u=cross(r,v)/d
 if(t>1e-8&&t<1-1e-8&&u>=0&&u<=1)s.push(t)}
 if(!s.length){select(mode);return say('교차하는 직선이 없습니다')}
 let left=dist(raw,o.p)<dist(raw,o.q),q=add(o.p,mul(v,left?Math.min(...s):Math.max(...s)))
 return commit(rows.map(z=>z===o?{...editable(z),group:undefined,arcLen:undefined,arcCenter:undefined,arcRadius:undefined,[left?'p':'q']:q}:z))
 }
 if(mode==='회전'){
 let deg=prompt('중심 기준 반시계 방향 각도','90')
 if(!deg||!isFinite(+deg))return select(mode)
 let rad=+deg*Math.PI/180,mid=o.q?mul(add(o.p,o.q),.5):o.p,R=v=>add(mid,rot(sub(v,mid),rad))
 return commit(rows.map(z=>z!==o?z:{...editable(z),group:undefined,arcLen:undefined,arcCenter:undefined,arcRadius:undefined,p:R(z.p),q:z.q?R(z.q):undefined,a:(z.a||0)+rad}))
 }
 pts=[p];draw();return say('기준점 선택됨 · 목적지를 누르세요')
 }
 let o=rows[sel],v=sub(p,a),copy={...editable(o),group:undefined,arcLen:undefined,arcCenter:undefined,arcRadius:undefined,p:add(o.p,v),q:o.q?add(o.q,v):undefined}
 return commit(mode==='복사'?[...rows,copy]:rows.map(z=>z===o?copy:z))
 }
 if(tools[1].includes(mode)&&lockedLayers.has(layer))return say('현재 레이어가 잠겨 있습니다')
 if(tools[1].includes(mode)&&hidden.has(layer))return say('현재 레이어를 먼저 켜세요')
 if(mode==='문자'){let text=prompt('문자 입력');if(text)return commit([...rows,{p,text,l:layer,h:18/k,a:0}]);return}
 if(!a){pts.push(p);draw();return say(mode+' · 끝점 선택')}
 if(!dist(a,p))return
 if(mode==='원')return commit([...rows,{p:a,r:dist(a,p),l:layer}])
 let vs=mode==='선'?[a,p]:[a,[a[0],p[1]],p,[p[0],a[1]],a]
 let group=mode==='사각형'?{group:'rect'+Date.now(),count:4}:{}
 commit([...rows,...vs.slice(1).map((q,i)=>({p:vs[i],q,l:layer,...group}))])
}
// CSS pixels, independent of screen density. A pan stays a pan on return
// to the starting point. Defer taps so a double tap cannot edit the drawing.
const panSlop=8,holdMs=300,doubleMs=250,doubleRadius=20
let gesture=null,pendingTap=null,holdTimer,lensFrame=0
function finishTap(commit=true){
 const t=pendingTap
 if(!t)return
 clearTimeout(t.timer);pendingTap=null
 if(commit&&mode===t.mode){if(planPick)finishPlanPick(t.raw);else if(mode!=='이동'||placing)tap(t.raw)}
}
function hideLens(){
 clearTimeout(holdTimer)
 cancelAnimationFrame(lensFrame);lensFrame=0
 hover=null;lensLink.hidden=true;loupe.hidden=true;liveMeasure.hidden=true;liveSegment.hidden=true
}
// Losing the pointer or starting a pinch cancels a provisional endpoint.
function discardPreview(){
 if(gesture?.kind==='dimension'&&gesture.original===active){
 gesture.preview=null
 say(active.type+' '+describe(active))
 }
 if(['endpoint','dimension','box','grip'].includes(gesture?.kind))requestDraw()
}
function settleMeasurementInput(){
 // Resolve a released tap with its current snapping radius before
 // a wheel event or keyboard fit changes the model-to-screen transform.
 if(pendingTap&&(kinds.includes(mode)||sheetTool(mode)))finishTap()
 if(gesture?.kind==='dimension')resetGesture()
}
function resetGesture(){
 document.body.classList.remove("quietPan")
 discardPreview()
 hideLens();gesture=null;touches.clear();finishTap(false)
 if(motionPad||c.style.transform||mode==='손그림'||mode==='형광펜')requestDraw()
}
function sheetTool(m){return m.startsWith('배치 ')&&sheetKinds.includes(m.slice(3))}
function usesMagnet(){
 return !planPick&&mode!=='배치 자동 면적'&&(paper?sheetTool(mode):kinds.includes(mode)&&!['객체','폐합 면적','자동 면적','일괄 선'].includes(mode))
}
function showLens(){
 lensFrame=0
 if(gesture?.kind!=='precision')return
 const p=touches.get(gesture.id)
 if(!p)return
 const raw=world(p)
 const magnetic=usesMagnet()
 const hit=gesture.hit=magnetic?magneticHit(raw,gesture):null
 hover=magnetic?hit?.screenPoint||raw:paper?raw:near(raw,true)
 if(magnetic)snapName=hit?.name||''
 else if(!kinds.includes(mode))snapName=hover===raw?'':'스냅'
 let live=paper?'':liveValue(hover)
 if(paperStart&&hit?.v)live=sheetLive(hit.q)
 if(mode==='직사각형 면적'&&pts.length)live=rectText(pts[0],hover)
  showSegment(hover)
 liveMeasure.hidden=!live;liveMeasure.textContent=live
 lens(p)
}
function startHold(){
 if(gesture?.kind!=='waiting')return
 finishTap()
 if(!gesture)return
 if(dimAdjust){gesture.kind='pan';return}
 gesture.kind='precision'
 showLens()
}
document.addEventListener('pointerdown',e=>{
 if(e.target!==c){finishTap();if(touches.size)resetGesture()}
},true)
window.addEventListener('blur',resetGesture)
c.oncontextmenu=e=>e.preventDefault()
c.onpointerdown=e=>{
 stage.querySelectorAll(".measureTrace").forEach(el=>el.remove())
 if(e.button!==0)return
 const id=e.pointerId,p=local(e)
 c.setPointerCapture(id)
 if(touches.size){
 discardPreview()
 hideLens();finishTap(false)
 touches.set(id,p);gesture={kind:'multi'}
 return
 }
 telemetry.lastFrame=telemetry.lastMove=0
 if(pendingTap){
 if(e.timeStamp-pendingTap.time<=doubleMs&&dist(p,pendingTap.p)<=doubleRadius)
 clearTimeout(pendingTap.timer)
 else finishTap()
 }
 touches.set(id,p)
 if(studioDown(id,p))return
 if(startDistanceEdit(id,p)||startDimDrag(id,p))return
 if(mode==='손그림'||mode==='형광펜'){
 if(deskState.pen&&e.pointerType==='touch'){gesture={id,start:p,kind:'pan'};return}
 gesture={id,kind:'ink',stroke:[world(p)]};return
 }
 gesture={id,start:p,kind:'waiting'}
 holdTimer=setTimeout(startHold,holdMs)
}
function movePointer(e){
 const id=e.pointerId,old=touches.get(id)
 if(!old||!gesture)return
 const p=local(e)
 if(!dist(p,old))return
 touches.set(id,p)
 if(touches.size>2)return
 if(touches.size===2){
 sampleMotion(e.timeStamp)
 const other=[...touches.values()].find(v=>v!==p)
 if(dist(other,old)>2&&dist(other,p)>2)zoom(dist(other,p)/dist(other,old),mul(add(other,old),.5),mul(add(other,p),.5))
 return
 }
 if(['box','grip'].includes(gesture.kind)){gesture.end=p;requestDraw();return}
 if(gesture.kind==='endpoint')return moveDistanceEdit(p)
 if(gesture.kind==='dimension')return moveDimDrag(p)
 if(gesture.kind==='ink'){
 const w=world(p)
 if(dist(w,gesture.stroke.at(-1))*k>=1.5){gesture.stroke.push(w);requestDraw()}
 return
 }
 if(gesture.kind==='precision'){
 if(!lensFrame)lensFrame=requestAnimationFrame(showLens)
 return
 }
 let from=old
 if(gesture.kind==='waiting'){
 if(dist(gesture.start,p)<panSlop)return
 clearTimeout(holdTimer)
 from=gesture.start;gesture.kind='pan'
 finishTap()
 if(!gesture)return
 }
 sampleMotion(e.timeStamp)
 zoom(1,from,p)
}
c.onpointermove=movePointer
c.onpointerup=e=>{
 if(!touches.has(e.pointerId))return
 movePointer(e)
 if(!gesture)return
 const p=touches.get(e.pointerId),kind=gesture.kind
 if(kind==='precision'&&lensFrame){cancelAnimationFrame(lensFrame);showLens()}
 touches.delete(e.pointerId);hideLens()
 if(touches.size)return
 const stroke=gesture.stroke,finished=gesture
 gesture=null
 if(kind==='box'||kind==='grip')return studioUp(finished)
 if(kind==='endpoint')return finishDistanceEdit(finished)
 if(kind==='dimension')return finishDimDrag(finished)
 if(kind==='ink'){if(stroke.length>1)siteAdd(stroke);return}
 if(motionPad||c.style.transform||mode==='손그림'||mode==='형광펜')requestDraw()
 if(kind==='precision'){
 if(usesMagnet())return commitMagnet(world(p),finished.hit,true)
 if(planPick)finishPlanPick(world(p));else if(mode!=='이동'||placing)tap(world(p))
 }else if(kind==='waiting'){
 if(pendingTap){
 finishTap(false);zoom(2,p)
 }else{
 pendingTap={p,raw:world(p),mode,time:e.timeStamp,timer:setTimeout(finishTap,doubleMs)}
 }
 }
}
c.onpointercancel=resetGesture
c.onlostpointercapture=e=>{if(touches.has(e.pointerId))resetGesture()}
c.onwheel=e=>zoom(e.deltaY<0?1.2:1/1.2,local(e))
function loadRows(data,name,unit=0,key='',saved=null,doc=null,state=null,parallel=false){
 let valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)
 if(!Array.isArray(data)||!data.every(o=>valid(o.p)&&typeof o.l==='string'&&o.l.length&&(valid(o.q)||Number.isFinite(o.r)&&o.r>0||typeof o.text==='string'&&Number.isFinite(o.h)&&o.h>0&&Number.isFinite(o.a))))throw Error('도형 정보 오류')
 if(state?.hidden&&(!Array.isArray(state.hidden)||!state.hidden.every(l=>typeof l==='string'))||state?.layer&&typeof state.layer!=='string')throw Error('레이어 정보 오류')
 if(!data.every(o=>!o.axisBlock||typeof o.axisBlock==='string'&&typeof o.instance==='string'&&o.instance&&valid(o.origin)))throw Error('블록 정보 오류')
 restoreStudio(data,state?.studio);resetSite(state?.site);backupState.textContent='기기 내 처리';attach(doc);resetBook(unit,key,saved);planSession=studioId();rows=data;label=name;hidden=new Set(state?.hidden||doc?.model.off||[]);past=[];future=[];dirty=false;layer=state?.layer||'0';select('이동',false);update()
 const dwg=/[.]dwg$/i.test(name)||doc?.source?.ext==='dwg'
 stage.classList.toggle('dwgModel',dwg)
 if(dwg){faithful=true;useColors=true;penFactor=1}
 const finish=()=>{
  indexRows()
  if(dwg){
   const boxes=drawingFrames()
   if(boxes.length){
    const group=bounds()
    for(const box of boxes)grow(group,...box)
    // Keep nearby titles, but avoid fitting distant debris.
    const pad=.35*Math.max(boxes[0][2]-boxes[0][0],boxes[0][3]-boxes[0][1])
    const outside=mainExtent.some((v,i)=>i<2?v<group[i]-pad:v>group[i]+pad)
    if(outside&&boxes.length>1)mainExtent=group
   }
  }
  fit(true);window.dispatchEvent(new Event('axis-plan-change'))
 }
 if(parallel){
  const ready=indexRows(true)
  if(ready)return ready.then(finish)
 }
 finish()
}
function sample(){
 let data=[[0,0,100,0],[100,0,100,50],[100,50,0,50],[0,50,0,0],[40,0,40,32],[40,40,40,50]].map(([x,y,u,v])=>({p:[x,y],q:[u,v],l:'벽체'}))
 loadRows([...data,{p:[70,25],r:10,l:'설비'},{p:[9,24],text:'연습 도면',h:4,a:0,l:'문자'}],'연습 · 100 × 50')
}
sample()
sideLog.onclick=listResults
sideStats.onclick=stats
sideTools.onclick=measureFromSheet
function updateActions(){
 if(!window.Device?.openUpdates)return []
 return ['앱 업데이트',...(Device.requestVersion?['업데이트 알림']:[])]
}
function menuIcon(path){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
 svg.setAttribute('viewBox','0 0 24 24')
 svg.setAttribute('aria-hidden','true')
 const shape=document.createElementNS(svg.namespaceURI,'path')
 shape.setAttribute('d',path)
 svg.append(shape)
 return svg
}
const appIcons={
 '화면 테마':'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18M12 3v18a9 9 0 0 0 0-18',
 'SKP 열기 모드':'M12 2 2 7v10l10 5 10-5V7zM2 7l10 5 10-5M12 12v10',
 '보안 센터':'M12 2 3 6v6q0 6 9 10 9-4 9-10V6zM8 12l3 3 5-6',
 '기기 파일':'M3 18V5h7l2 3h9v3M3 19l3-8h16l-3 8z',
 '3D 모델 열기':'M12 2 2.8 7.2v9.6L12 22l9.2-5.2V7.2ZM3 7.2l9 5.1 9-5.1M12 12.3V22',
 '새 도면':'M5 2h9l5 5v15H5zM14 2v6h5M9 14h6m-3-3v6',
 '연습 도면':'M3 4h18v16H3zM3 12h8v8M11 4v5m5 2h5M16 15v5',
 '자동 저장 복구':'M3 4v6h6M3.4 10a9 9 0 1 1 2 8M12 7v5l3 2',
 '복구본 삭제':'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15m-9 4v7m4-7v7',
 '열기 캐시':'M3 6a9 3.5 0 1 0 18 0 9 3.5 0 1 0-18 0M3 6v12a9 3.5 0 0 0 18 0V6M3 12a9 3.5 0 0 0 18 0',
 '앱 업데이트':'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
 '업데이트 알림':'M4 17h16l-2-4V9a6 6 0 1 0-12 0v4zM10 20a2.4 2.4 0 0 0 4 0'
}
function securityCenter(){
 const api=window.Device, manual=api?.manualMode?.()
 const state=v=>v==null?'확인 불가':v?'허용':'미허용'
 const trusted=api?.trustedBuild?.()
 const mode=manual?'자동 검색 사용':'직접 선택만 사용'
 const choices=['개인정보 처리방침','오픈소스 라이선스']
 if(api?.manualModeSet)choices.unshift(mode,'파일 권한 관리','최근 목록 지우기')
 if(api?.requestVersion)choices.push('업데이트 알림')
 menu('보안 센터',choices,t=>{
  if(t===mode){
   api.manualModeSet(!manual)
   if(!fileHome.hidden)showFileHome()
   return securityCenter()
  }
  if(t==='파일 권한 관리')return api.allowStorage()
  if(t==='최근 목록 지우기'){
   return ask('최근 목록을 지울까요?','최근 파일 목록과 저장된 읽기 권한을 지워요. 원본과 측정 기록, 열기 캐시는 유지됩니다.','지우기',true).then(ok=>{
    if(ok){api.clearRecentFiles();if(!fileHome.hidden)showFileHome()}
    securityCenter()
   })
  }
  if(t==='업데이트 알림')return updateNoticeSettings()
  if(t==='개인정보 처리방침')return securityText(t,[
   'AXIS CAD 1.8.1 · 개인용 오프라인 도면 도구',
   '도면과 3D 모델은 기기에서 처리합니다. 앱은 도면이나 측정 기록을 개발자 서버에 전송하지 않습니다.',
   '전체 검색을 허용하면 공유 저장소에서 DWG·SKP 이름, 경로, 크기, 수정일과 미리보기를 읽습니다. 직접 선택 모드는 자동 검색을 중단합니다. Android 권한은 파일 권한 관리에서 별도로 해제하세요.',
   'SKP 백그라운드 준비는 선택한 파일을 기기에서만 읽습니다. 알림 권한은 로딩 진행률과 취소 버튼을 표시하는 데 사용합니다.',
   '최근 파일 정보와 읽기 권한은 최대 12개까지 유지하며 보안 센터에서 지울 수 있습니다. 열기 캐시와 복구본은 설정에서 따로 삭제합니다. 측정 기록과 설정 등은 앱 데이터 삭제 시 지워집니다. 삭제 전 작업을 저장하세요.',
   '시작 시 자동 확인 또는 수동 업데이트 시 GitHub에 접속합니다. GitHub와 파일 전송 서비스는 IP 주소, 요청 시간, 요청한 경로 등 연결 정보를 처리할 수 있습니다. 자동 확인은 설정 → 업데이트 알림에서 끌 수 있습니다.',
   '진단 파일에는 기기 및 도면 정보가 포함될 수 있습니다. 공유 전 내용을 확인하세요. 직접 내보낸 파일은 앱 삭제 후에도 남을 수 있습니다.',
   '문의 · github.com/G-LePiz/axis-cad/issues (공개 게시판에 개인 정보나 도면을 올리지 마세요.)'
  ].join('\n\n'))
  licenseMenu()
 },[
  '배포 인증서  ·  '+(trusted==null?'확인 불가':trusted?'일치':'불일치'),
  '모든 파일 접근  ·  '+state(api?.storageGrant?.()),
  '알 수 없는 앱 설치  ·  '+state(api?.installGrant?.()),
  '파일 열기  ·  '+(manual?'직접 선택만':api?.hasStorage?.()?'자동 검색 및 직접 선택':'직접 선택 가능'),
  '업데이트 자동 확인  ·  '+(autoUpdateEnabled()?'켜짐':'꺼짐'),
  '\n직접 선택 모드에서도 기존 Android 권한은 유지됩니다. 파일 권한 관리에서 해제할 수 있습니다.',
  '인터넷은 업데이트 확인과 다운로드에, 네트워크 상태는 데이터 요금 안내에 사용합니다. 설치는 Android에서 직접 승인합니다.'
 ].join('\n'))
 panel.classList.add('settingsMenu')
 panel.scrollTop=0
}
function securityText(title,body,go=securityCenter){
 menu(title,['돌아가기'],go,body)
 panel.classList.add('diagnosis')
 panel.classList.add('settingsMenu')
 panel.scrollTop=0
}
function licenseMenu(){
 const docs=['AXIS CAD · LibreDWG','3D 뷰어','acad-ts','shx-parser','Pretendard']
 menu('오픈소스 라이선스',[...docs,'보안 센터'],name=>{
  if(name==='보안 센터')return securityCenter()
  securityText(name,window.Device?.licenseText?.(docs.indexOf(name))||'원문을 열 수 없습니다. GitHub 릴리스의 소스 파일에서 확인하세요.',licenseMenu)
 },'AXIS CAD 및 LibreDWG · GPL-3.0\n소스와 빌드 절차 · github.com/G-LePiz/axis-cad')
 panel.classList.add('settingsMenu')
 panel.scrollTop=0
}
async function settingAction(t){
 if(t==='보안 센터')return securityCenter()
 if(t==='화면 테마')return themeMenu()
 if(t==='SKP 열기 모드'){
  const names=['빠른 보기','균형 보기','고화질 보기']
  const current=names.indexOf(localStorage.getItem('axis.skpMode'))
  return menu(t,names.map((n,i)=>n+(i===(current<0?1:current)?' ✓':'')),choice=>{
   const name=choice.replace(' ✓','')
   localStorage.setItem('axis.skpMode',name);say('다음 SKP부터 '+name)
  },'빠른 보기 · 재질 이미지 생략\n균형 보기 · 기본값, 보이는 재질 우선\n고화질 보기 · 재질 해상도와 표시 품질 우선, 메모리 상황에 따라 제한됩니다.')
 }
 if(t==='앱 업데이트')return checkAppUpdate()
 if(t==='업데이트 알림')return updateNoticeSettings()
 if(t==='열기 캐시')return openCache.settings()
 if(t==='자동 저장 복구')return restoreDraft()
 if(t==='복구본 삭제'&&await ask('복구본을 삭제할까요?','기기 안의 마지막 자동 저장본을 지워요. 되돌릴 수 없어요.','삭제',true)){
  clearTimeout(backupTimer);backupQueued=false
  if(writing)await writing
  try{
   await draft(null)
   backupState.textContent='기기 내 처리';say('복구본 삭제됨')
  }catch{say('복구본을 삭제하지 못했습니다')}
 }
}
settingsBtn.onclick=()=>{
 const updates=updateActions()
 menu('설정',['자동 저장 복구','열기 캐시','복구본 삭제','화면 테마','SKP 열기 모드',...updates,'보안 센터'],settingAction,'AXIS CAD '+installedSummary.split(' ')[0])
 panel.classList.add('settingsMenu')
 for(const btn of [...items.children]){
  const name=btn.textContent
  const title=name==='자동 저장 복구'?'저장 및 복구':name==='앱 업데이트'?'업데이트':''
  if(title){
   const section=document.createElement('h4')
   section.textContent=title;btn.before(section)
  }
  btn.prepend(menuIcon(appIcons[name]))
  if(name==='복구본 삭제')btn.classList.add('danger')
 }
}
openBtn.onclick=()=>{
 menu('작업 시작',['기기 파일','3D 모델 열기','새 도면','연습 도면'],startDrawing,'3D 모델은 읽기 전용입니다.')
 panel.classList.add('startMenu')
 for(const btn of items.children){
  const name=btn.textContent
  btn.prepend(menuIcon(appIcons[name]))
  if(name==='기기 파일'||name==='3D 모델 열기'){
   const formats=document.createElement('small')
   formats.textContent=name==='기기 파일'?'DWG · DXF · FCAD · JSON':'SKP · GLB'
   btn.setAttribute('aria-label',name);btn.append(formats)
  }
 }
}
async function startDrawing(t){
 if(t==='3D 모델 열기')return file.click()
 if(dirty&&!await ask('저장하지 않은 변경이 있어요','계속하면 저장하지 않은 변경 사항이 사라져요.','계속',true))return
 await flushDraft()
 if(t==='기기 파일')file.click()
 else if(t==='새 도면')loadRows([],'새 도면')
 else if(t==='연습 도면')sample()
}
file.onchange=async()=>{
 const f=file.files[0]
 file.value=''
 if(!f)return
 const format=homeFormat
 homeFormat=''
 if(format&&!f.name.toLowerCase().endsWith('.'+format)){
  const hint=library.hidden?homeHint:libraryStatus
  hint.textContent=format.toUpperCase()+' 파일을 선택하세요.'
  return
 }
 if(window.Device?.claimFile)fileTokens.set(f,Device.claimFile())
 if(!library.hidden)closeLibrary()
 if(format==='skp'){
  fileHome.hidden=true
  space3d.addEventListener('close',showFileHome,{once:true})
 }
 await openFile(f)
}
async function openFile(f,recover=false){
 if(/\.(skp|glb)$/i.test(f.name)){
 await flushDraft()
 if(!window.axisOpen3D){
 const script=document.createElement('script')
 script.textContent=document.getElementById('viewer3').textContent
 document.body.append(script);script.remove()
 }
 if(!window.axisOpen3D)return say('3D 뷰어를 시작하지 못했습니다')
 return window.axisOpen3D(f)
 }
 saveSpaceView()
 await flushDraft()
 const previous={telemetry,logKey,recent}
 beginOpen()
 const stopPreview=/\.dwg$/i.test(f.name)?openingPreview(f,false,document.getElementById('dwgThumbnail')):()=>{}
 busyName.textContent=f.name;busyName.dataset.size=(f.size/1e6).toFixed(1)+' MB'
 openCancelled=false;busyCancel.hidden=false;busyCancel.disabled=false;busyCancel.textContent='열기 취소'
 openBtn.disabled=true;busy.showModal();say('읽는 중…')
 try{
 measureMemory();dropNavigationMap();freeFrame();dropSheet()
 await loadStage(6,"파일 읽기")
 let ext=f.name.split('.').pop().toLowerCase()
 let bytes=await f.arrayBuffer(),key=await fileKey(bytes);logsFor(key)
 if(ext==='json'){
 let d=JSON.parse(new TextDecoder().decode(bytes))
 if(d.fieldCAD===1)d.rows=d.rows.map(([x,y,r,h])=>({p:[x,y],l:'0',...h==null?{r}:{q:[r,h]}}))
 else if(d.fieldCAD!==2)throw Error('지원하지 않는 JSON')
 await loadStage(90,"화면 색인 생성")
 loadRows(d.rows,f.name,[1,10,1000,25.4,304.8].includes(d.unit)?d.unit:0,key,d.book,null,{site:d.site,studio:d.studio,hidden:d.hidden,layer:d.layer})
 if(recover)resumeView(d.view)
 }else{
 let stored=ext==='fcad'?await unpackProject(bytes):null
 if(stored){bytes=stored.original;ext=stored.m.ext}
 if(!['dwg','dxf'].includes(ext))throw Error('DWG, DXF, FCAD 또는 JSON을 선택하세요')
 // Reopen the active immutable base only for identical source bytes.
 // No second model is retained when switching to another drawing.
 const baseKey=stored?stored.key:key
 const hit=baseKey&&project?.source?.key===baseKey&&project.source.ext===ext
 let d
 if(hit){
 await loadStage(65,'원본 확인 완료 · 도형 재사용')
 d={...project.model,document:project}
 telemetry.cacheHit=true
 telemetry.conversion=project.model.conversion
 telemetry.fileBytes=bytes.byteLength
 }else{
 if(ext==='dwg')d=await cachedDrawing(baseKey)
 if(d){
  telemetry.disk=true;telemetry.fileBytes=bytes.byteLength
  telemetry.conversion=d.document.model.conversion
  await loadStage(80,'기기 캐시 복원')
 }else d=await decode(bytes,ext,baseKey)
 d.document.model.conversion=telemetry.conversion
 d.document.source={bytes,ext,key:baseKey}
 }
 const state=stored?.m
 if(state)d.rows=restoreRows(state,d.document.model.rows)
 if(d.document.warning)logIssue("디코더",d.document.warning+" · "+warningText(d.document.warning))
 if(!stored&&!d.rows.length&&!d.inserts.length&&!d.fills.length&&!d.points.length&&!d.document.sheets.length&&!d.references?.length)throw Error('읽을 수 있는 도형이 없습니다')
 await loadStage(90,"화면 색인 생성")
 const cacheFills=ext==='dwg'&&!stored&&!hit&&!telemetry.disk&&openCache.enabled?d.fills.map(o=>({...o})):null
 await loadRows(d.rows,f.name,[1,10,1000,25.4,304.8].includes(d.unit)?d.unit:0,key,state?.book,d.document,state,ext==='dwg')
 if(cacheFills)storeDrawing(baseKey,d.document,telemetry,cacheFills)
 if(recover)resumeView(state?.view)
 else if(ext==='dwg')await openSavedSpace()
 const status=d.document.warning?'경고 '+d.document.warning+' · 진단 확인':hatchMode===3?'해치를 뒤로 적용':paper?.name||'모델'
 say((records.length?'기록 '+records.length+'개 복원 · ':'')+status+' · 변환 제외 '+d.skip+'건'+(d.omittedEdges?' · 모서리 누락 '+d.omittedEdges+'개':''))
 }
 await loadStage(100,'열기 완료')
 telemetry.ms=performance.now()-telemetry.started
 fileHome.hidden=true
 rememberOpened(f)
 }catch(e){
 if(e.cancelled){
  ;({telemetry,logKey,recent}=previous)
  say('열기를 취소했어요');busy.close();draw();return
 }
 logIssue('열기',e);telemetry.ms=performance.now()-telemetry.started
 const report=f.name+'\n'+errorReport()
 ;({telemetry,logKey,recent}=previous)
 say('열기 실패 · '+e.message);busy.close()
 menu('열기 실패',['오류 TXT 저장'],()=>saveBytes('txt',new TextEncoder().encode(report)),e.message)
 }finally{stopPreview();busy.close();openBtn.disabled=false}
}
save.onclick=()=>{menu('사본 저장',[...(project?.source?['프로젝트 (.fcad)','원본 그대로 추출',...(project.source.ext==='dwg'?['구조 유지 DWG']:[])]:[]),'JSON','DXF','DWG (실험)'],choice=>{
 try{
 if(choice==='구조 유지 DWG'&&classProtection(project)){
 const base=project.model.rows
 if(rows.length!==base.length||rows.some((o,i)=>o!==base[i]))return menu('원본 보호',['원본 포함 FCAD 저장','취소'],t=>{
 if(t==='취소')return
 try{saveBytes('fcad',packProject())}catch(e){logIssue('저장',e);say('저장 실패 · '+e.message)}
 },classProtection(project))
 }
 if(choice==='구조 유지 DWG')return menu('구조 유지 DWG',['검사 후 저장','취소'],t=>{if(t==='검사 후 저장')saveLinked()},'원본은 그대로 두고 별도 사본을 만듭니다. 추가 도형과 모델의 일반 객체 편집을 지원합니다. 블록 내부 수정은 FCAD를 사용하세요. 미지원 객체·주석 축척·특수 서식은 손실될 수 있습니다.')
 if(choice==='프로젝트 (.fcad)')return saveBytes('fcad',packProject())
 if(choice==='원본 그대로 추출')return saveBytes(project.source.ext,new Uint8Array(project.source.bytes))
 let ext=choice.slice(0,3).toLowerCase()
 let bytes=ext==='json'?new TextEncoder().encode(JSON.stringify({fieldCAD:2,unit:sourceUnit,book:book(),site:siteState(),studio:studioState(),hidden:[...hidden],layer,rows:portableRows(rows)})):encode(rows,ext)
 saveBytes(ext,bytes)
 }catch(e){logIssue('저장',e);say('저장 실패 · '+e.message);console.error(e)}
},'원본은 그대로 두어요.')
 const scope=(project?.source?'FCAD는 원본과 편집·측정 기록을 함께 저장합니다. 원본 추출에는 편집이 반영되지 않습니다. ':'')+'현장 기록과 첨부는 FCAD·JSON에만 포함됩니다. 측정 기록은 JSON에도 포함됩니다. 일반 DWG(실험)·DXF는 2D 도형만 저장합니다. 직접 만든 블록은 삽입 객체로 저장하고 원본 블록·치수는 분해합니다. 온전한 폴리선과 원호는 유지하고 나머지 곡선은 선분으로 저장합니다. 해치·배치·원본 스타일은 제외됩니다. DWG는 호환성 경고가 발생할 수 있습니다. 원본과 별도로 보관하세요.'
 const more=document.createElement('button');more.textContent='저장 범위 자세히 보기'
 more.onclick=()=>{panel.close();menu('저장 범위',['돌아가기'],()=>save.click(),scope);panel.classList.add('diagnosis')}
 items.append(more)
}

function enterPoint(){
 if(mode==='이동')return say('그리기 또는 측정 도구를 먼저 선택하세요')
 let v=prompt('도면 좌표 X,Y 입력','0,0')
 if(v===null)return
 let values=v.split(',')
 if(values.length!==2||values.some(n=>!n.trim()||!Number.isFinite(+n)))return say('두 좌표를 쉼표로 구분하세요')
 tap(values.map(Number),true)
}
precision.onclick=enterPoint
layerSide.onclick=layers
measureUndo.onclick=()=>paper?stepPaper(false):stepMeasure(false)
measureRedo.onclick=()=>paper?stepPaper(true):stepMeasure(true)
redoSide.onclick=()=>kinds.includes(mode)?stepMeasure(true):back(true)

function saveBytes(ext,bytes){
 if(window.Device){
 let raw='';for(let i=0;i<bytes.length;i+=16384)raw+=String.fromCharCode(...bytes.subarray(i,i+16384))
 Device.save(ext,btoa(raw))
 }else{
 let link=document.createElement('a');link.href=URL.createObjectURL(new Blob([bytes]));link.download='AXIS-CAD-'+Date.now()+'.'+ext;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),60000)
 }
 say('사본 저장 요청 · 저장 위치를 확인하세요')
}

const fileTokens=new WeakMap()
window.axisFileToken=f=>fileTokens.get(f)||''
let homeFormat=''
function rememberOpened(f){
 const token=fileTokens.get(f)
 if(!token)return
 fileTokens.delete(f)
 Device.rememberFile(token,f.name,f.size)
}
function pickHomeFile(format,uri=''){
 homeFormat=format
 homeHint.textContent=''
 Device.chooseRecent(uri)
 file.click()
}
let thumbId=0
const thumbObserver=new IntersectionObserver(entries=>{
 for(const entry of entries){
  if(!entry.isIntersecting)continue
  const el=entry.target
  thumbObserver.unobserve(el)
  window.Device?.previewFile?.(el.dataset.uri,+el.dataset.thumb)
 }
})
function watchThumb(el,uri){
 el.dataset.uri=uri
 el.dataset.thumb=++thumbId
 thumbObserver.observe(el)
}
function showThumb(id,data){
 const el=document.querySelector('[data-thumb="'+id+'"]')
 if(!el)return
 const img=new Image()
 img.alt=el.textContent
 img.onload=()=>{el.classList.add('hasThumb');el.replaceChildren(img)}
 img.src='data:image/png;base64,'+data
}
function clearThumbRows(root){
 root.querySelectorAll('[data-thumb]').forEach(el=>thumbObserver.unobserve(el))
 root.replaceChildren()
}
function rememberPreview(badge){
 const image=badge.querySelector('img')
 if(!image||!deskState.motion||matchMedia('(prefers-reduced-motion: reduce)').matches)return
 const rect=image.getBoundingClientRect(),copy=image.cloneNode()
 copy.className='openingTile'
 copy.style.cssText='position:fixed;pointer-events:none;z-index:19;object-fit:contain;left:'+rect.left+'px;top:'+rect.top+'px;width:'+rect.width+'px;height:'+rect.height+'px'
 document.body.append(copy)
 const a=copy.animate([{opacity:1},{opacity:0,transform:'translate('+(innerWidth/2-rect.left-rect.width/2)+'px,'+(innerHeight/2-rect.top-rect.height/2)+'px) scale(1.8)'}],{duration:220,easing:'ease-out'})
 a.onfinish=a.oncancel=()=>copy.remove()
}
function showFileHome(){
 homeFormat=''
 fileHome.hidden=false
 clearThumbRows(homeList)
 const files=JSON.parse(Device.recentFiles()).filter(item=>!Device.manualMode?.()||!item.uri.startsWith('content://local.fieldcad.editor.drawings/')).filter(item=>/\.(dwg|skp)$/i.test(item.name))
 recentCount.textContent=files.length
 for(const item of files){
  const format=item.name.slice(-3).toLowerCase()
  const row=document.createElement('button')
  const badge=document.createElement('b')
  badge.textContent=format.toUpperCase()
  badge.className=format
  const name=document.createElement('span')
  name.textContent=item.name
  const meta=document.createElement('small')
  meta.textContent=new Date(item.time).toLocaleDateString('ko-KR')+'  ·  '+(item.size/1e6).toFixed(1)+' MB'
  name.append(meta)
  row.append(badge,name)
  row.onclick=()=>{rememberPreview(badge);pickHomeFile(format,item.uri)}
  row.dataset.format=format;row.dataset.name=item.name.toLocaleLowerCase('ko')
  homeList.append(row)
  watchThumb(badge,item.uri)
 }
 if(!files.length)homeList.textContent='열어 본 DWG와 SKP 파일이 여기에 표시돼요.'
 homeFilter.hidden=!files.length
 filterHome()
}
if(window.Device?.recentFiles){
 homeBrand.append(document.querySelector('header strong').cloneNode(true))
 homeSettings.append(settingsBtn.querySelector('svg').cloneNode(true))
 homeSettings.onclick=()=>settingsBtn.click()
 homeDwg.onclick=()=>openLibrary('dwg')
 homeSkp.onclick=()=>openLibrary('skp')
 homeEditor.onclick=()=>{homeFormat='';fileHome.hidden=true}
 homeDevice.onclick=()=>{homeFormat='';startDrawing('기기 파일')}
 homeNew.onclick=async()=>{const before=rows;homeFormat='';await startDrawing('새 도면');if(rows!==before)fileHome.hidden=true}
 showFileHome()
}

let libraryFormat='',libraryRequest=0,libraryFiles=[],libraryMatches=[],libraryShown=0
function closeLibrary(){
 libraryFormat=''
 Device.scanFiles('',++libraryRequest)
 library.hidden=true
 libraryFiles=libraryMatches=[]
 clearThumbRows(libraryRows)
}
function openLibrary(format){
 if(Device.manualMode?.())return pickHomeFile(format)
 libraryFormat=format
 library.hidden=false;library.scrollTop=0
 libraryTitle.textContent=format.toUpperCase()+' 파일'
 librarySearch.value=''
 refreshLibrary()
}
function refreshLibrary(){
 if(!libraryFormat)return
 libraryFiles=libraryMatches=[]
 clearThumbRows(libraryRows)
 libraryMore.hidden=true
 const allowed=Device.hasStorage()
 fileOptions.hidden=!allowed
 libraryPermission.hidden=allowed
 librarySearch.hidden=!allowed
 librarySearch.disabled=true
 libraryStatus.textContent=allowed?'기기에서 찾는 중…':'기기 전체 검색 권한이 필요해요.'
 Device.scanFiles(libraryFormat,++libraryRequest)
}
function libraryBatch(request,files,done){
 if(request!==libraryRequest||!libraryFormat)return
 libraryFiles.push(...files)
 if(!done){libraryStatus.textContent=libraryFiles.length+'개 찾음 · 검색 중…';return}
 sortFiles()
 librarySearch.disabled=false
 filterLibrary()
}
function filterLibrary(){
 const query=librarySearch.value.trim().toLowerCase()
 libraryMatches=libraryFiles.filter(([name,path])=>!query||name.toLowerCase().includes(query)||path.toLowerCase().includes(query))
 clearThumbRows(libraryRows)
 libraryShown=0
 libraryStatus.textContent=libraryMatches.length?libraryMatches.length+'개':'일치하는 파일이 없어요.'
 appendLibrary()
}
function appendLibrary(){
 for(const [name,path,size,time,uri] of libraryMatches.slice(libraryShown,libraryShown+80)){
  const row=document.createElement('button')
  const badge=document.createElement('b')
  badge.textContent=libraryFormat.toUpperCase()
  badge.className=libraryFormat
  const label=document.createElement('span')
  label.textContent=name
  row.append(badge,label)
  watchThumb(badge,uri)
  const meta=document.createElement('small')
  meta.textContent=path+' · '+(size/1e6).toFixed(1)+' MB · '+new Date(time).toLocaleDateString('ko-KR')
  label.append(meta)
  row.onclick=()=>{rememberPreview(badge);pickHomeFile(libraryFormat,uri)}
  libraryRows.append(row)
  libraryShown++
 }
 libraryMore.hidden=libraryShown>=libraryMatches.length
}
libraryBack.onclick=closeLibrary
libraryRefresh.onclick=refreshLibrary
libraryGrant.onclick=()=>Device.allowStorage()
libraryManual.onclick=()=>pickHomeFile(libraryFormat)
librarySearch.oninput=filterLibrary
libraryMore.onclick=appendLibrary

// One highlight follows the selected tool. It is a pseudo element, so the toolbar's children stay as they are.
function moveToolMark(){
 const on=Array.from(bar.children).find(b=>b.classList.contains('on')&&b.offsetWidth)
 bar.style.setProperty('--mark-o',on?1:0)
 if(!on)return
 for(const [k,v] of [['x',on.offsetLeft],['y',on.offsetTop],['w',on.offsetWidth],['h',on.offsetHeight]])bar.style.setProperty('--mark-'+k,v+'px')
}
new MutationObserver(moveToolMark).observe(bar,{subtree:true,attributes:true,attributeFilter:['class']})
new ResizeObserver(moveToolMark).observe(bar)

// The large-screen panel keeps the everyday measure tools and the latest results in view.
let sideSignature=''
function renderSideMeasure(){
 const recent=records.slice(-3).reverse()
 const signature=[mode,...recent.map(r=>r.name+describe(r))].join('|')
 if(signature===sideSignature)return
 sideSignature=signature
 const el=(tag,props)=>Object.assign(document.createElement(tag),props)
 const tools=el('div',{className:'sideTiles'})
 for(const [i,name] of basicMeasures.entries()){
  const b=el('button',{textContent:name,onclick:()=>name==='결과 목록'?listResults():select(name)})
  b.classList.toggle('on',mode===name)
  addGlyph(b,[0,1,3,glyphs.length-7,8,15][i]);tools.append(b)
 }
 const list=recent.map(r=>{
  const b=el('button',{className:'sideResult',onclick:()=>recordMenu(r)})
  b.append(el('span',{textContent:r.name}),el('b',{textContent:describe(r)}))
  b.dataset.tone=r.area!=null?'area':r.angle!=null?'angle':'length'
  return b
 })
 sideMeasure.replaceChildren(el('h3',{textContent:'측정'}),tools,
  el('button',{id:'sideAllTools',textContent:'더보기 · 도구 25개',onclick:measureMenu}),
  el('h3',{textContent:'최근 결과'}),...(list.length?list:[el('p',{textContent:'아직 측정한 값이 없어요.'})]))
}
new MutationObserver(renderSideMeasure).observe(msg,{childList:true,characterData:true,subtree:true})
renderSideMeasure()

// Icons, groups and short descriptions for the popups. Labels and actions stay as menu() built them.
const menuGlyphs={"선":"M5 19L19 5M4 20h2M18 4h2","원":"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z","사각형":"M4 6h16v12H4z","문자":"M5 6V4h14v2M12 4v16M9 20h6","폴리선":"M3 18l5-11 7 7 6-9","블록 삽입":"M4 4h7v7H4zM13 13h7v7h-7zM13 8h7M16.5 4.5v7","옮기기":"M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3","복사":"M8 8h12v12H8zM16 8V4H4v12h4","회전":"M20 12a8 8 0 1 1-3-6.2M17 2v4h-4","자르기":"M6 6a3 3 0 1 0 0 .1M6 18a3 3 0 1 0 0 .1M9 8l11 9M9 16l11-9","삭제":"M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15","영역 선택":"M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4","다중 선택":"M3 3h8v8H3zM13 13h8v8h-8zM14 6l2 2 4-4","그립 편집":"M5 5h3v3H5zM16 5h3v3h-3zM5 16h3v3H5zM16 16h3v3h-3zM8 6.5h8M8 17.5h8M6.5 8v8M17.5 8v8","객체 속성":"M4 7h16M4 12h16M4 17h10","붙여넣기":"M9 4h6v3H9zM7 5H5v16h14V5h-2","평행 복사":"M4 18C8 8 16 8 20 18M7 20c3-6 7-6 10 0","연장":"M3 12h12M19 4v16M12 9l3 3-3 3","모깎기":"M4 4v8a8 8 0 0 0 8 8h8","모따기":"M4 4v10l6 6h10","대칭 복사":"M12 2v20M9 7L3 17h6zM15 7l6 10h-6z","축척 변경":"M4 20V10h10v10zM10 4h10v10M14 10l6-6","직사각 배열":"M4 4h5v5H4zM15 4h5v5h-5zM4 15h5v5H4zM15 15h5v5h-5z","끝점 늘이기":"M3 12h18M3 8v8M17 8l4 4-4 4","다시 실행":"M15 7l5 5-5 5M20 12H10a6 6 0 0 0-6 6","편집 잠금":"M6 11h12v10H6zM8 11V8a4 4 0 0 1 8 0v3","＋ 현재층 지정 unused":"M12 5v14M5 12h14","현재층 관리":"M4 7h16M4 12h16M4 17h10","점검 메모":"M5 3h14v18H5zM8 8h8M8 12h8M8 16h5","실측 비교":"M2 16L16 2l6 6-14 14zM6 12l3 3M10 8l2 2M14 4l3 3","치수선":"M3 12h18M3 7v10M21 7v10M7 9l-3 3 3 3M17 9l3 3-3 3","화살표":"M5 19L19 5M10 5h9v9","구름 표시":"M7 18a4 4 0 0 1 0-8 5 5 0 0 1 9.5-2A4.5 4.5 0 0 1 17 18z","손그림":"M3 17c3-8 5 4 8-2s4-8 6-5 2 5 4 3","형광펜":"M4 20h16M7 16l9-12 4 3-9 12H7z","기록 목록":"M3 5h2M9 5h12M3 12h2M9 12h12M3 19h2M9 19h12","보고서 CSV":"M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5","표시 숨김":"M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z","표시 켜기":"M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z","전체 보기":"M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5","편집":"M5 3h5v5H5zM14 16h5v5h-5zM10 5h7v7","보기와 정밀 입력":"M11 4a7 7 0 1 0 0 14 7 7 0 1 0 0-14M21 21l-5-5","현장":"M12 21s7-6 7-11a7 7 0 1 0-14 0c0 5 7 11 7 11z","열기":"M3 6h7l2 2h9v10H3z","설정":"M4 7h16M4 12h16M4 17h10","저장 범위 자세히 보기":"M6 3h12v18H6zM9 8h6M9 12h6M9 16h4","확대":"M12 5v14M5 12h14","축소":"M5 12h14","도곽 맞춤":"M3 5h18v14H3zM7 9h10v6H7z","주요 영역":"M12 2v5M12 17v5M2 12h5M17 12h5M12 12h.01","좌표로 점 입력":"M12 2v5M12 17v5M2 12h5M17 12h5M12 12h.01","측정 소수점":"M2 16L16 2l6 6-14 14zM6 12l3 3M10 8l2 2M14 4l3 3","집중 모드":"M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4","참조 비교":"M2 8l10-5 10 5-10 5zM2 13l10 5 10-5","화면 설정":"M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2","즐겨찾기 편집":"M12 3l2.7 5.8 6.3.7-4.7 4.3 1.3 6.2-5.6-3.2L6.4 20l1.3-6.2L3 9.5l6.3-.7z","거리":"M3 12h18M3 7v10M21 7v10M7 9l-3 3 3 3M17 9l3 3-3 3","JSON":"M6 2h9l5 5v15H6zM14 2v6h6","DXF":"M6 2h9l5 5v15H6zM14 2v6h6","DWG (실험)":"M6 2h9l5 5v15H6zM14 2v6h6","프로젝트 (.fcad)":"M6 2h9l5 5v15H6zM14 2v6h6","원본 그대로 추출":"M6 2h9l5 5v15H6zM14 2v6h6","구조 유지 DWG":"M6 2h9l5 5v15H6zM14 2v6h6"}
const menuNotes={'프로젝트 (.fcad)':'원본과 편집·측정 기록을 함께 저장','원본 그대로 추출':'편집 내용은 반영되지 않아요','구조 유지 DWG':'원본 구조를 유지한 별도 사본','JSON':'현장 기록과 첨부까지 저장','DXF':'2D 도면 · 현장 기록 제외','DWG (실험)':'2D 도면 · 실험 기능'}
const editGroups=[['자주 쓰기',['옮기기','복사','회전','자르기','삭제']],['선택',['영역 선택','다중 선택','그립 편집','객체 속성','붙여넣기']],['모양 바꾸기',null]]
let menuAnchor=null
bar.addEventListener('click',e=>{menuAnchor=e.target.closest('button');queueMicrotask(()=>setTimeout(()=>menuAnchor=null))},true)
function dressMenu(title){
 if(!panel.open||panel.dataset.menu!==title||panel.classList.contains('measure'))return
 const kind=title.startsWith('현장 ·')?'site':{'그리기':'draw','편집':'edit','레이어':'layers','사본 저장':'save','보기와 정밀 입력':'view','빠른 도구':'quick','더보기':'more','작업 시작':'start','설정':'settings','화면 설정':'screen'}[title]
 if(kind){panel.dataset.kind=kind;panel.classList.add('dressed')}else delete panel.dataset.kind
 const buttons=[...items.querySelectorAll('button')]
 for(const b of buttons){
  const name=b.textContent.replace(/ · (ON|OFF)$/,'').replace(/^(★|최근 ·) /,'')
  if(kind&&menuGlyphs[name]&&!b.querySelector('svg'))b.prepend(menuIcon(menuGlyphs[name]))
  if(kind==='save'&&menuNotes[name])b.dataset.note=menuNotes[name]
  if(kind==='layers'&&/^[●○] /.test(b.textContent)){
   const on=b.textContent[0]==='●',label=b.textContent.slice(2)
   b.textContent=label;b.prepend(menuIcon('M12 3 3 8l9 5 9-5zM4 12.5l8 4.5 8-4.5'))
   b.className='layerRow';b.setAttribute('aria-pressed',on)
   const color=studioColors.get(label)||currentScene?.styles[rows.find(o=>o.l===label)?.s]?.color
   const dot=document.createElement('i');dot.setAttribute('aria-hidden','true')
   if(typeof color==='string')dot.style.background=color
   b.append(dot);if(label===layer)b.dataset.note='현재층'
  }
 }
 if(kind==='edit'){
  const rest=new Set(buttons)
  for(const [label,names] of editGroups){
   const group=names?names.map(n=>buttons.find(b=>b.textContent===n)).filter(Boolean):[...rest]
   items.append(Object.assign(document.createElement('h4'),{textContent:label}),...group)
   for(const b of group){rest.delete(b);b.dataset.row=names?'five':'four'}
  }
 }
 // On tablets the popup opens beside the toolbar button that asked for it.
 if(menuAnchor&&matchMedia('(min-width:1000px) and (min-height:600px)').matches&&!document.body.matches('.paired,.focusMode')){
  const r=menuAnchor.getBoundingClientRect()
  panel.classList.add('anchored')
  panel.style.left=Math.round(r.right+16)+'px'
  panel.style.top=Math.round(Math.max(12,Math.min(r.top-48,innerHeight-panel.offsetHeight-12)))+'px'
 }
}

// The save button confirms only after the app has read the copy back and it matched.
let savedTimer
window.onCopySaved=()=>{
 clearTimeout(savedTimer);save.classList.add('saved')
 savedTimer=setTimeout(()=>save.classList.remove('saved'),1800)
}

// Search and format filter for the recent list on the file home.
var homeKind // read by showFileHome() before this line runs
function filterHome(){
 const q=homeSearch.value.trim().toLocaleLowerCase('ko')
 let shown=0,total=0
 for(const row of homeList.querySelectorAll('button')){
  total++
  row.hidden=!((!homeKind||row.dataset.format===homeKind)&&row.dataset.name.includes(q))
  if(!row.hidden)shown++
 }
 homeNone.hidden=!total||shown>0
}
homeSearch.oninput=filterHome
for(const b of homeFilter.querySelectorAll('button'))b.onclick=()=>{
 homeKind=b.dataset.format
 for(const other of homeFilter.querySelectorAll('button'))other.setAttribute('aria-pressed',other===b)
 filterHome()
}

// Large screens add a file name chip, zoom and drawing aids around the drawing.
function renderChip(){
 const name=label||'AXIS CAD',dot=name.lastIndexOf('.')
 const title=dot>0?name.slice(0,dot):name
 const detail=[dot>0?name.slice(dot+1).toUpperCase():'2D 도면',backupState.textContent==='기기 내 처리'?'기기 내 처리':backupState.textContent].join(' · ')
 setLabel(fileChip.querySelector('b'),title);setLabel(fileChip.querySelector('small'),detail)
}
new MutationObserver(renderChip).observe(backupState,{childList:true,characterData:true,subtree:true})
new MutationObserver(renderChip).observe(info,{childList:true,characterData:true,subtree:true})
renderChip()
headRedo.onclick=()=>redoSide.click()
zoomIn.onclick=()=>zoom(1.5);zoomOut.onclick=()=>zoom(1/1.5);zoomAll.onclick=()=>fit()
sideCsv.onclick=()=>records.length?exportLog():say('아직 측정한 값이 없습니다')
navSite.onclick=()=>siteBtn.click()
// 더보기 keeps what the five-button phone toolbar leaves out, and the view menu everywhere.
// Where the tool list is shortened, 보기 reads 더보기; on a phone it also holds the tools left out.
const viewButton=bar.lastElementChild,openView=viewButton.onclick
const phone=matchMedia('(max-width:599px) and (min-height:600px)')
viewButton.onclick=()=>{
 if(!phone.matches||document.body.matches('.paired,.focusMode'))return openView()
 menu('더보기',['편집','전체 보기','보기와 정밀 입력','현장','열기'],t=>{
  if(t==='편집')return bar.children[2].click()
  if(t==='전체 보기')return fit()
  if(t==='보기와 정밀 입력')return openView()
  if(t==='현장')return siteBtn.click()
  openBtn.click()
 })
}
// The drawing aids appear only while a length is being measured.
function renderDrawBar(){
 drawBar.hidden=!['거리','수평','수직','연속 길이'].includes(mode)
 drawH.setAttribute('aria-pressed',mode==='수평');drawV.setAttribute('aria-pressed',mode==='수직')
 drawSnap.textContent=magnet.radius?'스냅 켜짐':'스냅 꺼짐';drawSnap.setAttribute('aria-pressed',magnet.radius>0)
}
let snapRadius=magnet.radius||24
drawH.onclick=()=>select(mode==='수평'?'거리':'수평')
drawV.onclick=()=>select(mode==='수직'?'거리':'수직')
drawSnap.onclick=()=>{
 if(magnet.radius)snapRadius=magnet.radius
 magnet.radius=magnet.radius?0:snapRadius
 try{localStorage.setItem('axisMagnet',JSON.stringify(magnet))}catch{}
 renderDrawBar();draw()
}
drawDone.onclick=()=>{if(mode==='연속 길이'&&pts.length>1)finishMeasure();select('이동')}
new MutationObserver(renderDrawBar).observe(msg,{childList:true,characterData:true,subtree:true})
renderDrawBar()

// Compact and expanded layouts share one set of controls and one drawing surface.
function updateFileView(){
 for(const [list,button] of [[homeList,recentView],[libraryRows,fileView]]){
  const tiles=list===homeList&&wideHome.matches?!deskState.wideList:deskState.grid
  list.classList.toggle('tilesView',tiles)
  button.replaceChildren(menuIcon(tiles?'M4 6h2m4 0h10M4 12h2m4 0h10M4 18h2m4 0h10':'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'))
  button.append(tiles?'목록':'격자')
 }
}
function sortFiles(){
 const collate=new Intl.Collator('ko',{numeric:true,sensitivity:'base'})
 libraryFiles.sort((a,b)=>(deskState.order===2?b[2]-a[2]:deskState.order===0?b[3]-a[3]:0)||collate.compare(a[0],b[0]))
}
fileOrder.selectedIndex=deskState.order
fileOrder.onchange=()=>{deskState.order=fileOrder.selectedIndex;sortFiles();filterLibrary();applyDesk()}
const wideHome=matchMedia('(min-width:840px) and (min-height:600px)')
recentView.onclick=()=>{const key=wideHome.matches?'wideList':'grid';deskState[key]=!deskState[key];updateFileView();applyDesk()}
fileView.onclick=()=>{deskState.grid=!deskState.grid;updateFileView();applyDesk()}
wideHome.addEventListener('change',updateFileView)
// Wide home: search sits with the other ways to open, and the filter joins the list heading.
function placeHomeSearch(){
 if(wideHome.matches){homeFind.append(homeSearch);recentView.before(homeFilter)}
 else{homeFilter.prepend(homeSearch);homeList.before(homeFilter)}
}
wideHome.addEventListener('change',placeHomeSearch)
placeHomeSearch()
homeDevice.prepend(menuIcon('M3 6h7l2 2h9v10H3z'));homeNew.prepend(menuIcon('M12 5v14M5 12h14'))
updateFileView()
railSize.oninput=()=>document.body.style.setProperty('--rail',railSize.value+'px')
railSize.onchange=()=>{deskState.width=+railSize.value;applyDesk()}
let noticeTimer,chromeTimer
function measureNotice(text){
 clearTimeout(noticeTimer)
 measureToast.textContent=text
 measureToast.hidden=false
 if(deskState.motion&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
  measureToast.getAnimations().forEach(a=>a.cancel())
  measureToast.animate([{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'none',offset:.14},{opacity:1,offset:.82},{opacity:0}],{duration:1300})
 }
 noticeTimer=setTimeout(()=>measureToast.hidden=true,1290)
 pulse()
}
function restoreChrome(){
 clearTimeout(chromeTimer)
 document.body.classList.remove('quietPan')
}
c.addEventListener('pointermove',()=>{
 if(!deskState.autoHide||!touches.size||!['pan','multi'].includes(gesture?.kind))return
 clearTimeout(chromeTimer)
 if(!document.body.classList.contains('quietPan'))document.body.classList.add('quietPan')
})
for(const ev of ['pointerup','pointercancel','lostpointercapture'])c.addEventListener(ev,()=>{
 if(document.body.classList.contains('quietPan')&&!touches.size)chromeTimer=setTimeout(restoreChrome,260)
})
window.addEventListener('blur',restoreChrome)
document.addEventListener('click',e=>{
 if(e.target.closest('#bar button,#actions button,#homeDwg,#homeSkp,#fileView,#recentView'))pulse()
})
