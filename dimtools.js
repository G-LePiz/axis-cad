// Preserve model coordinates. A manual offset is a signed model distance
// along the normal of the ordered endpoints, independent of pan or zoom.
const linearModes=['거리','수평','수직','연속 길이']
const dimColors={'빨강':'#ff2538','민트':'#30efc1','노랑':'#ffd95b','하늘':'#55bfff'}
let dimensionStyle,dimAdjust=false,dimGrips=[],snapChoices=[],snapCollect=null
let chainLayout=null
function updateChainLayout(){
 if(pts.length<2){chainLayout=null;return}
 const draft={points:pts}
 captureDimensionLayout(draft,chainLayout)
 chainLayout=draft.dimLayout
}
function readDimStyle(s){
 return {screen:s?.screen===true,color:Object.values(dimColors).includes(s?.color)?s.color:dimColors.빨강,
 size:[15,18,22,26].includes(s?.size)?s.size:18,
 width:[1,1.4,2,3].includes(s?.width)?s.width:1.4}
}
function dimSettings(){
 menu('치수 표시',['표시 기준','선 색상','선 굵기','문자 크기',...(active&&linearModes.includes(active.type)&&!dimensionStyle.screen?['현재 배율로 다시 맞춤']:[]),'기본값 복원'],t=>{
 const set=(key,value)=>{dimensionStyle[key]=value;refresh();dimSettings()}
 if(t==='표시 기준')return menu('표시 기준',['도면 기준','화면 기준'],name=>set('screen',name==='화면 기준'),'도면 기준은 문자와 치수선이 도면과 함께 확대·축소됩니다. 화면 기준은 읽기 쉽도록 문자 크기를 유지하고 위치를 자동 조정합니다.')
 if(t==='현재 배율로 다시 맞춤'){captureDimensionLayout(active);refresh();return}
 if(t==='선 색상')menu(t,Object.keys(dimColors),name=>set('color',dimColors[name]))
 else if(t==='선 굵기')menu(t,['1','1.4','2','3'],n=>set('width',+n))
 else if(t==='문자 크기')menu(t,['15','18','22','26'],n=>set('size',+n))
 else{dimensionStyle=readDimStyle();refresh()}
 },(dimensionStyle.screen?'화면 기준':'도면 기준')+' · '+Object.keys(dimColors).find(k=>dimColors[k]===dimensionStyle.color)+' · '+dimensionStyle.width+' px · 문자 '+dimensionStyle.size+' px')
}
function dimDirection(a,b){
 const [dx,dy]=sub(b,a),length=dist(a,b)
 if(!length)return ''
 if(Math.abs(dy)<1e-9*length)return '수평'
 if(Math.abs(dx)<1e-9*length)return '수직'
 return '경사 '+number(Math.atan2(Math.abs(dy),Math.abs(dx))*180/Math.PI)+'°'
}
function renderDimensions(r,occupied){
 const adjust=r===active&&dimAdjust
 const record=adjust&&gesture?.kind==='dimension'&&gesture.preview||r
 const points=record.points
 for(let i=1;i<points.length;i++){
 const a=points[i-1],b=points[i]
 const pos=distanceDimension(a,b,occupied,record.offsets?.[i-1],record.dimLayout,i-1)
 if(i===points.length-1&&pos)dimensionLocations.set(r,pos)
 if(adjust&&pos)dimGrips.push({pos,segment:i-1,angle:angle(sub(screen(b),screen(a)))})
 }
 if(adjust){
 points.forEach((q,i)=>dimGrips.push({pos:screen(q),point:i}))
 g.save()
 for(const {pos,point,angle} of dimGrips){
 g.save();g.translate(...pos);g.rotate(angle||0);g.beginPath()
 if(point!=null)g.arc(0,0,7,0,Math.PI*2)
 else g.roundRect(-14,-4,28,8,4)
 g.fillStyle=point!=null?'#2a68ee':'#13ae96';g.fill()
 g.lineWidth=1.6;g.strokeStyle='#ffffff';g.stroke();g.restore()
 }
 g.restore()
 }
}
function dimButtons(){
 const can=!!active&&linearModes.includes(active.type)&&!correction&&!paper
 if(mode==='연속 길이')finish.hidden=!!active||!!correction
 dimBtn.hidden=!can
 if(!can)dimAdjust=false
 dimBtn.textContent=dimAdjust?'조정 완료':'치수 조정'
 candidatesBtn.hidden=!(snapChoices.length>1&&pts.length&&linearModes.includes(mode)&&!correction)
}
dimBtn.onclick=()=>{
 dimAdjust=!dimAdjust;draw()
 say(dimAdjust?'초록 손잡이로 치수선 이동 · 파란 점으로 측정점 수정':describe(active))
}
function startDimDrag(id,p){
 if(!dimAdjust||!active)return false
 const grip=dimGrips.filter(h=>dist(p,h.pos)<20).sort((m,n)=>dist(p,m.pos)-dist(p,n.pos))[0]
 if(!grip)return false
 gesture={id,kind:'dimension',grip,start:p,original:active}
 return true
}
function moveDimDrag(p){
 const {grip,start,original:r}=gesture
 if(dist(p,start)<3&&!gesture.preview)return
 const q=world(add(grip.pos,sub(p,start)))
 let patch
 if(grip.segment!=null){
 const i=grip.segment,a=r.points[i],b=r.points[i+1]
 const offsets=Array.isArray(r.offsets)?r.offsets.slice():[]
 offsets[i]=cross(sub(b,a),sub(q,a))/dist(a,b)
 patch={offsets}
 }else{
 const target=snapPoint(q,r.points[grip.point?grip.point-1:1])
 patch=revised(r,grip.point,target)
 }
 gesture.preview=patch?{...r,...patch}:null
 say(patch?'미리보기 · '+describe(gesture.preview):'점이 겹칩니다 · 원래 위치 유지')
 requestDraw()
}
function finishDimDrag(t){
 if(t.preview&&t.original===active){
 Object.assign(active,t.preview);keep()
 }
 draw();say(describe(active))
}
function collectSnaps(raw,base){
 const out=[]
 snapCollect=out
 try{snapPoint(raw,base)}finally{snapCollect=null}
 return out.sort((a,b)=>a.d-b.d).slice(0,8)
}
candidatesBtn.onclick=()=>{
 const opts=snapChoices.map(({q,name},i)=>(i+1)+' · '+name+' '+q.map(fmt).join(', '))
 menu('최근 점 스냅 후보',opts,t=>{
 const q=snapChoices[opts.indexOf(t)].q
 if(pts.length>1&&!dist(q,pts.at(-2)))return say('이전 점과 겹칩니다')
 pts[pts.length-1]=q;if(mode==='연속 길이')updateChainLayout();draw();say('스냅 변경 · '+t)
 },'선택한 최근 점을 바꿉니다. 좌표는 도면 단위입니다.')
}
function resultSnaps(r){
 const names=r.points.map((p,i)=>(i+1)+'번 점 · '+p.map(fmt).join(', '))
 menu('후보를 볼 점',names,t=>{
 const i=names.indexOf(t),opts=collectSnaps(r.points[i],r.points[i?i-1:1])
 if(!opts.length)return say('가까운 스냅 후보가 없습니다')
 const list=opts.map(({name,q},j)=>(j+1)+' · '+name+' '+q.map(fmt).join(', '))
 menu('스냅 후보',list,v=>{beginCorrection(r,i);correctPoint(opts[list.indexOf(v)].q)})
 })
}
function compareActual(r){
 if(!units)return say('측정 → 축척에서 단위를 먼저 지정하세요')
 const plan=r.length*units
 const value=prompt('설계 '+fmt(plan)+' mm · 실측값 입력 (mm)',String(r.actualMM??fmt(plan)))
 if(value===null)return
 if(!value.trim()||!isFinite(+value)||+value<0)return say('0 이상의 mm 값을 입력하세요')
 select('이동',false);r.actualMM=+value;active=r;refresh()
}
function deltaMM(r){
 const delta=fmt(r.actualMM-r.length*units)
 return '실측 '+r.actualMM+' mm · 차이 '+(delta>0?'+':'')+delta+' mm'
}
function dimExport(list){
 const dims=list.filter(r=>linearModes.includes(r.type))
 if(!dims.length)return say('거리 또는 연속 길이를 먼저 측정하세요')
 if(ratio!==1)return say('보정 배율이 적용된 도면은 치수 DXF 대신 CSV로 저장하세요')
 try{saveBytes('dxf',dimensionDXF(dims))}catch(e){say('치수 저장 실패 · '+e.message)}
}
function dimensionDXF(list){
 const point=p=>new CAD.XYZ(...p,0)
 return encode([],'dxf',null,doc=>{
 for(const r of list)for(let i=1;i<r.points.length;i++){
 const a=r.points[i-1],b=r.points[i],n=dist(a,b)
 if(!(n>0))continue
 const u=mul(sub(b,a),1/n),v=[-u[1],u[0]]
 const auto=r.dimLayout?.segments?.[i-1]?.offset
 const offset=Number.isFinite(r.offsets?.[i-1])?r.offsets[i-1]:Number.isFinite(auto)?auto:n*.13
 const p=add(a,mul(v,offset)),q=add(b,mul(v,offset))
 const dim=new CAD.DimensionAligned(point(a),point(b))
 const h=n*.025
 const mid=add(mul(add(p,q),.5),mul(v,h))
 dim.definitionPoint=point(q);dim.textMiddlePoint=point(mid)
 dim.textRotation=angle(u);dim.text='<>'
 doc.modelSpace.entities.add(dim);dim.createBlock()
 const line=(l,m)=>{
 const edge=new CAD.Line();edge.startPoint=point(l);edge.endPoint=point(m)
 edge.color=new CAD.Color(255,37,56);dim.block.entities.add(edge)
 }
 line(a,p);line(b,q);line(p,q)
 for(const end of [p,q]){const step=mul(add(u,v),h*.4);line(sub(end,step),add(end,step))}
 const label=String(Number(n.toFixed(digits))),text=new CAD.TextEntity(label)
 text.insertPoint=point(sub(mid,mul(u,h*label.length*.33)))
 text.height=h;text.rotation=angle(u);dim.block.entities.add(text)
 }
 })
}
function showSegment(q){
 const sheet=paperStart&&sheetTool(mode)
 const first=sheet?modelToSheet(paperStart.v,paperStart.point):pts.at(-1)
 if(!first||(!sheet&&!linearModes.includes(mode))||correction){liveSegment.hidden=true;return}
 const a=screen(first),b=screen(q)
 if(mode==='수평')b[1]=a[1]
 if(mode==='수직')b[0]=a[0]
 const size=dist(a,b)
 liveSegment.hidden=size<1
 if(size>=1){
 const s=liveSegment.style
 s.width=size+'px';s.borderColor=dimensionStyle.color
 s.transform='translate('+a[0]+'px,'+a[1]+'px) rotate('+angle(sub(b,a))+'rad)'
 }
}
