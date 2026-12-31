// AXIS object metadata stays in FCAD/JSON. CAD output uses native curves.
const studioHints={'폴리선':'점을 차례로 찍고 완료 · 첫 점을 탭하면 닫기','영역 선택':'왼쪽에서 오른쪽은 포함 · 반대는 교차 선택','그립 편집':'도형 선택 후 파란 손잡이 끌기','객체 속성':'수정할 선, 원 또는 문자 선택','붙여넣기':'기준점을 놓을 위치 선택','블록 삽입':'삽입 위치 선택'}
const studioCommands=['폴리선 결합','분해','클립보드 복사','블록 만들기','블록 재정의','현재층으로']
let studioColors=new Map(),studioLayers=new Set(),clipShapes=[],insertName='',locator=null
const studioId=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)
function studioState(){return {layers:[...studioLayers],colors:[...studioColors]}}
function restoreStudio(data,s){
 locator=null;insertName=''
 studioLayers=new Set(Array.isArray(s?.layers)?s.layers.filter(l=>typeof l==='string'):[])
 studioColors=new Map(Array.isArray(s?.colors)?s.colors.filter(v=>Array.isArray(v)&&typeof v[0]==='string'&&/^#[a-f0-9]{6}$/i.test(v[1])):[])
 hydrateStudio(data)
}
function hydrateStudio(data){
 for(let i=0;i<data.length;i++){
 const o=data[i]
 if(!(o.axisPoly||o.studioArc)||o.sourcePoly||o[arcPart]||!Number.isInteger(o.count)||o.count<1||i+o.count>data.length||o.part!==0)continue
 const parts=data.slice(i,i+o.count)
 if(!parts.every((v,j)=>v.group===o.group&&v.part===j&&v.q&&v.l===o.l&&(!j||dist(parts[j-1].q,v.p)<1e-7)))continue
 const a=o.studioArc
 if(o.axisPath)attachPath(o,parts)
 else if(a){
 if(!(Array.isArray(a.p)&&a.p.length===2&&[...a.p,a.r,a.start,a.sweep].every(Number.isFinite)&&a.r>0&&Math.abs(a.sweep)<=Math.PI*2))continue
 const curve={...a,parts}
 for(const v of parts)Object.defineProperty(v,arcPart,{value:curve})
 }else{
 const closed=o.axisClosed??(dist(o.p,parts.at(-1).q)<1e-8),vs=parts.map(v=>v.p)
 if(!closed)vs.push(parts.at(-1).q)
 Object.defineProperty(o,'sourcePoly',{value:{parts,closed,vertices:vs.map(p=>({p,start:0,end:0,bulge:0}))}})
 }
 i+=parts.length-1
 }
}
function studioGroup(parts,arc=null){
 const group=studioId(),count=parts.length
 parts.forEach((o,part)=>{
 Object.assign(o,{group,count,part})
 if(arc){
 o.arcRadius=arc.r;o.arcLen=arc.r*Math.abs(arc.sweep)/count
 if(!part){o.studioArc=arc;o.arcCenter=arc.p}
 }else o.axisPoly=true
 })
 hydrateStudio(parts)
 return parts
}
function finishPoly(closed=false){
 if(pts.length<(closed?3:2))return say('꼭짓점을 더 선택하세요')
 const v=closed?[...pts,pts[0]]:pts
 if(v.slice(1).some((q,i)=>dist(v[i],q)<1e-8))return say('같은 점을 연속으로 사용할 수 없습니다')
 commit(rows.concat(studioGroup(v.slice(1).map((q,i)=>({p:v[i],q,l:layer})))))
}
function joinSelection(list){
 if(list.length<2||list.some(o=>!o.q||o.l!==list[0].l||o[arcPart]))return say('같은 층의 연결된 직선을 선택하세요')
 const graph=new Map(),key=p=>p.map(v=>Math.round(v*1e7)).join(',')
 for(const o of list)for(const p of [o.p,o.q]){
 if(!graph.has(key(p)))graph.set(key(p),[])
 graph.get(key(p)).push(o)
 }
 const ends=[...graph].filter(([,v])=>v.length===1)
 if([...graph.values()].some(v=>v.length>2)||![0,2].includes(ends.length))return say('분기점이나 떨어진 선이 있습니다')
 let tip=ends[0]?.[0]??key(list[0].p)
 const used=new Set(),parts=[]
 while(parts.length<list.length){
 const o=graph.get(tip).find(v=>!used.has(v))
 if(!o||key(o.p)===key(o.q))return say('한 줄로 이어진 선만 결합할 수 있습니다')
 used.add(o)
 const [p,q]=key(o.p)===tip?[o.p,o.q]:[o.q,o.p]
 parts.push({...editable(o),p:parts.at(-1)?.q||p,q});tip=key(q)
 }
 commit(rows.filter((_,i)=>!multiSet.has(i)).concat(studioGroup(parts)))
}
function blockDefs(){
 const defs=new Map(),first=new Map()
 for(const o of rows)if(o.axisBlock){
 if(!first.has(o.axisBlock)){first.set(o.axisBlock,o.instance);defs.set(o.axisBlock,[])}
 if(first.get(o.axisBlock)===o.instance)defs.get(o.axisBlock).push(o)
 }
 return defs
}
function studioCommand(t){
 const list=[...multiSet].sort((a,b)=>a-b).map(i=>rows[i])
 if(!list.length||list.some(o=>lockedLayers.has(o.l)))return say('잠기지 않은 객체를 선택하세요')
 if(t==='폴리선 결합')return joinSelection(list)
 if(t==='클립보드 복사'){
 clipboardUnit=sourceUnit;clipShapes=localShapes(list);select('이동');return say(list.length+'개 복사 · 편집 → 붙여넣기')
 }
 if(t==='블록 만들기'){
 const name=prompt('새 블록 이름 · 첫 객체 시작점 기준')?.trim()
 if(!name||name.length>80||/[<>/\\":;?*|=,\x00-\x1f]/.test(name)||blockDefs().has(name))return say('다른 블록 이름을 입력하세요')
 if(list.some(o=>o.l!==list[0].l))return say('같은 층에서 선택하세요')
 return commit(rows.filter((_,i)=>!multiSet.has(i)).concat(placeShapes(localShapes(list),list[0].p,list[0].l,name)))
 }
 if(t==='블록 재정의'){
 const names=[...blockDefs().keys()]
 if(!names.length)return say('이 도면에 만든 블록이 없습니다')
 return menu('모든 삽입본 교체',names,name=>{
 const shapes=localShapes(list),seen=new Set(),next=[]
 for(const o of rows){
 if(o.axisBlock!==name){next.push(o);continue}
 if(lockedLayers.has(o.l))return say('잠긴 삽입본이 있습니다')
 if(!seen.has(o.instance)){seen.add(o.instance);next.push(...placeShapes(shapes,o.origin,o.l,name))}
 }
 commit(next)
 },'선택한 형상으로 해당 블록의 모든 삽입본을 교체합니다.')
 }
 if(t==='현재층으로'&&(lockedLayers.has(layer)||hidden.has(layer)))return say('현재층의 표시와 잠금을 확인하세요')
 const groups=new Set(list.map(o=>o.group).filter(v=>v!=null)),instances=new Set(list.map(o=>o.instance).filter(Boolean))
 const next=rows.map((o,i)=>multiSet.has(i)||groups.has(o.group)||instances.has(o.instance)?t==='분해'?editable(o):{...o,l:layer}:o)
 if(next.some((o,i)=>o!==rows[i]&&lockedLayers.has(rows[i].l)))return say('잠긴 항목이 있습니다')
 if(t!=='분해'){
 const selected=[]
 for(let i=0;i<rows.length;i++)if(next[i]!==rows[i])selected.push(i)
 const changed=transformedRows(selected.map(i=>rows[i]),[0,0],[0,0],1,true)
 changed.forEach((v,i)=>{v.l=layer;next[selected[i]]=v})
 hydrateStudio(changed)
 }
 commit(next)
}
function studioTap(raw,p){
 if(mode==='영역 선택')return
 if(mode==='폴리선'||mode==='붙여넣기'||mode==='블록 삽입'){
 if(lockedLayers.has(layer)||hidden.has(layer))return say('현재층의 표시와 잠금을 확인하세요')
 if(mode==='폴리선'){
 if(pts.length>=3&&dist(p,pts[0])*k<=8)return finishPoly(true)
 if(!pts.length||dist(pts.at(-1),p)>1e-8)pts.push(p)
 draw();return say('폴리선 · '+pts.length+'점 · 처음을 탭하면 닫기')
 }
 if(mode==='블록 삽입'&&!insertName)return say('블록을 먼저 선택하세요')
 const name=mode==='블록 삽입'?insertName:'',defs=name&&blockDefs().get(name)
 const shapes=name?defs&&localShapes(defs):clipShapes
 if(!shapes?.length)return say('복사하거나 블록을 먼저 만드세요')
 return pasteShapes(shapes,p,name)
 }
 const i=near(raw,false),o=rows[i]
 if(!o||lockedLayers.has(o.l))return say('잠기지 않은 객체를 선택하세요')
 if(o.axisBlock||o.complexPath||o.inPoly||o.sourcePoly&&!o.axisPoly||o.studioArc||o[arcPart])return say('다중 선택 → 완료 → 분해 후 수정하세요')
 if(mode==='그립 편집'){sel=i;draw();pulse();return}
 if(o.axisPoly)return say('폴리선은 그립으로 편집하거나 분해하세요')
 const key=o.q?'길이':o.r?'반지름':'문자'
 menu('객체 속성 · '+o.l,[key,...o.text?['문자 높이']:[],'현재층으로'],t=>{
 const z=editable(o)
 if(t==='현재층으로'){
 if(lockedLayers.has(layer)||hidden.has(layer))return say('현재층을 확인하세요')
 z.l=layer
 }else if(t==='문자'){z.text=prompt('문자',o.text);if(!z.text)return}
 else{
 const old=o.q?dist(o.p,o.q):o.r||o.h,value=editNumbers(t,String(old))?.[0]
 if(!(old>0&&value>0))return say('양수를 입력하세요')
 if(o.q)z.q=add(o.p,mul(sub(o.q,o.p),value/old))
 else if(o.r)z.r=value
 else z.h=value
 }
 const next=rows.slice();next[i]=z;commit(next)
 })
}
function studioHandles(){
 const o=rows[sel]
 return mode!=='그립 편집'||!o?[]:o.q?[o.p,o.q]:anchors(o)
}
function studioDown(id,p){
 if(paper)return false
 if(mode==='영역 선택'){gesture={kind:'box',id,start:p,end:p};return true}
 const handle=studioHandles().findIndex(v=>dist(screen(v),p)<=16)
 if(handle<0)return false
 gesture={kind:'grip',handle,id,start:p,end:p};pulse();return true
}
function studioUp({kind,start,end,handle}){
 if(kind==='box'){
 const [a,b]=world(start),[u,v]=world(end),left=Math.min(a,u),right=Math.max(a,u),low=Math.min(b,v),high=Math.max(b,v)
 const inside=([x,y])=>x>=left&&x<=right&&y>=low&&y<=high
 const crosses=o=>{
 if(o.r){
 const [x,y]=o.p
 return Math.hypot(Math.max(0,left-x,x-right),Math.max(0,low-y,y-high))<=o.r&&Math.hypot(Math.max(Math.abs(left-x),Math.abs(right-x)),Math.max(Math.abs(low-y),Math.abs(high-y)))>=o.r
 }
 if(inside(o.p))return true
 if(!o.q)return false
 let near=0,far=1
 for(const [pos,d,min,max] of [[o.p[0],o.q[0]-o.p[0],left,right],[o.p[1],o.q[1]-o.p[1],low,high]]){
 if(!d){if(pos<min||pos>max)return false;continue}
 const t=(min-pos)/d,s=(max-pos)/d
 near=Math.max(near,Math.min(t,s));far=Math.min(far,Math.max(t,s))
 }
 return near<=far
 }
 const suppressed=hiddenParents(currentScene)
 rows.forEach((o,i)=>{
 if(!o.invisible&&!suppressed.has(o.block)&&!hidden.has(o.l)&&!lockedLayers.has(o.l)&&(a>u?crosses(o):anchors(o).every(inside)))multiSet.add(i)
 })
 expandBlocks();draw();pulse();return say(multiSet.size+'개 선택 · 완료를 누르세요')
 }
 if(dist(start,end)<3)return draw()
 const o=rows[sel],p=near(world(end),true),base=studioHandles()[handle],next=rows.slice()
 if(o.axisPoly){
 const first=sel-o.part,parts=rows.slice(first,first+o.count)
 if(parts.length!==o.count||parts.some(z=>z.group!==o.group||z.l!==o.l))return say('분해 후 수정하세요')
 const move=v=>dist(v,base)<1e-8?p:v
 const changed=parts.map(z=>({...editable(z),p:move(z.p),q:move(z.q)}))
 if(changed.some(v=>dist(v.p,v.q)<1e-8))return draw()
 studioGroup(changed).forEach((v,i)=>next[first+i]=v)
 }else{
 const key=handle?o.r?'r':'q':'p'
 const z={...editable(o),[key]:key==='r'?dist(o.p,p):p}
 if(z.r===0||z.q&&dist(z.p,z.q)<1e-8)return draw()
 next[sel]=z
 }
 commit(next);pulse()
}
function studioCompound(o){return !!(o.instance||o.axisPoly||o[arcPart]&&o.part!=null)}
function expandBlocks(){
 const groups=new Set([...multiSet].map(i=>rows[i]).filter(o=>studioCompound(o)||isCurve(o)).map(o=>o.group).filter(g=>g!=null))
 if(groups.size)rows.forEach((o,i)=>{if(groups.has(o.group)&&!lockedLayers.has(o.l)&&!hidden.has(o.l))multiSet.add(i)})
 const ids=new Set([...multiSet].map(i=>rows[i].instance).filter(Boolean))
 if(ids.size)rows.forEach((o,i)=>{if(ids.has(o.instance))multiSet.add(i)})
}
function studioDraw(){
 g.save();g.strokeStyle='#7bc1ff';g.lineWidth=2;g.fillStyle='#2874ed'
 for(const v of studioHandles()){
 const [u,w]=screen(v);g.fillRect(u-6,w-6,12,12);g.strokeRect(u-6,w-6,12,12)
 }
 if(gesture?.kind==='box'){
 const {start:[a,b],end:[u,v]}=gesture
 g.fillStyle=a>u?'#37f9bb25':'#478aff33';if(a>u)g.setLineDash([6,4])
 g.fillRect(a,b,u-a,v-b);g.strokeRect(a,b,u-a,v-b)
 }else if(gesture?.kind==='grip'){
 g.beginPath();g.moveTo(...gesture.start);g.lineTo(...gesture.end);g.stroke()
 }
 if(locator&&!paper){
 const [u,v]=screen(locator);g.strokeStyle='#ffb454';g.beginPath();g.arc(u,v,10,0,Math.PI*2);g.moveTo(u-18,v);g.lineTo(u+18,v);g.moveTo(u,v-18);g.lineTo(u,v+18);g.stroke()
 }
 g.restore()
}
window.axisLocate=(p)=>{
 if(paper||!p.every(Number.isFinite))return false
 autoFit=false;locator=p;x=W/2-p[0]*k;y=H/2+p[1]*k;draw();say('3D 위치 · '+p.map(fmt).join(', '));return true
}
window.axisUnit=()=>units||1
function layerStudio(){
 menu('현재층 · '+layer,['표시 색상','빈 레이어 삭제'],t=>{
 if(lockedLayers.has(layer))return say('잠긴 레이어입니다')
 if(t==='빈 레이어 삭제'){
 if(layer==='0'||!studioLayers.has(layer)||rows.some(o=>o.l===layer))return say('직접 만든 빈 레이어만 삭제할 수 있습니다')
 studioLayers.delete(layer);studioColors.delete(layer);hidden.delete(layer);layer='0';update();siteChanged();return
 }
 const palette={'원래 색상':'','민트':'#28dfbb','파랑':'#65a5ff','주황':'#ff9545','분홍':'#fa7ad8','흰색':'#ffffff'}
 menu('선과 문자 색상',Object.keys(palette),m=>{
 if(palette[m])studioColors.set(layer,palette[m]);else studioColors.delete(layer)
 cacheRows=null;dropSheet();siteChanged()
 },'프로젝트와 일반 형상 사본에 적용합니다. 구조 유지 DWG는 원본 색상을 사용합니다.')
 })
}
let planPick=null,planSession=studioId()
window.axisPlanInfo=()=>({id:project?.source?.key||bookKey||planSession,persistent:!!(project?.source?.key||bookKey),unit:units||1,known:units>0})
window.axisClearMark=()=>{locator=null;requestDraw()}
window.axisPlanPick=fn=>{
 if(!fn){if(planPick)say('기준점 선택 취소');planPick=null;document.body.classList.remove('plan-pick');return false}
 if(paper||placing||mode!=='이동'||!document.body.classList.contains('paired'))return false
 document.body.classList.add('plan-pick');planPick=fn;say('3D 연결 · 대응점을 탭하세요 · 가까운 끝점과 중점에 맞춤')
 return true
}
function finishPlanPick(p){
 const fn=planPick
 document.body.classList.remove('plan-pick');planPick=null
 if(!fn)return
 if(p){
 locator=near(p,true);pulse();draw()
 say('도면 기준점 · '+locator.map(fmt).join(', '))
 }
 fn(p?locator:null)
}
