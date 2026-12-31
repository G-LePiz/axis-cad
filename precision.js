// Keep the saved record intact until the replacement point has been validated.
let correction=null,lensSize=162,lensZoom=3
const editableKinds=['거리','수평','수직','연속 길이','면적','벽체','각도','좌표']
function beginCorrection(r,i){
 select(r.type)
 correction={r,i};finish.hidden=true
 active=r
 draw()
 say((i+1)+'번 점의 새 위치를 탭하세요 · 취소로 돌아가기')
}
function revised(r,i,p){
 const v=r.points.map(q=>q.slice())
 v[i]=p.slice()
 const a=v[0],b=v[1]
 if(r.type==='수평')v[1-i][1]=p[1]
 if(r.type==='수직')v[1-i][0]=p[0]
 const patch={points:v,rect:false}
 if(r.type==='좌표')return patch
 if(r.type==='각도'){
 if(!dist(a,b)||!dist(a,v[2]))return null
 patch.angle=Math.acos(Math.cos(angle(sub(b,a))-angle(sub(v[2],a))))*180/Math.PI
 return patch
 }
 const lengths=segments(v)
 if(lengths.some(n=>!(n>0)))return null
 if(r.type==='면적'){
 const props=polygon(v)
 return props?{...patch,...props}:null
 }
 patch.length=sum(lengths)
 if(r.segments)patch.segments=lengths
 if(r.height&&netWall({...r,...patch})<0)return null
 return patch
}
function correctPoint(p){
 const {r,i}=correction
 const patch=revised(r,i,p)
 if(!patch)return say('겹침·교차 또는 개구부 면적을 확인하고 다시 선택하세요')
 Object.assign(r,patch)
 select('이동');active=r;keep();draw();say(r.name+' · '+describe(r))
}
function pointMenu(r){
 const labels=r.points.map(([u,v],i)=>(i+1)+'번 점 · '+number(u)+', '+number(v))
 menu('수정할 점',labels,t=>beginCorrection(r,labels.indexOf(t)),'기존 기록의 좌표와 결과가 함께 갱신됩니다.')
}
function openingSum(parts){
 return sum(parts.map(([w,h,n])=>w*h*n/1e6))
}
function enterOpenings(r){
 const raw=prompt('문·창 너비 × 높이 × 수량 (mm)\n여러 규격은 쉼표로 구분하세요. 예) 900x2100x2, 1200x1200\n0을 입력하면 차감을 해제합니다.',r.openings?.map(p=>p.join('x')).join(', ')||'')
 if(raw===null)return
 const parts=raw.trim()==='0'?[]:raw.split(',').map(s=>s.split(/[xX×*]/).map(Number))
 for(const a of parts){
 if(a.length===2)a.push(1)
 if(a.length!==3||!a.every(n=>Number.isFinite(n)&&n>0)||!Number.isSafeInteger(a[2]))return say('규격과 수량을 확인하세요')
 }
 const opening=openingSum(parts)
 if(!Number.isFinite(opening)||opening>r.length*units*r.height/1000)return say('개구부가 전체 벽면보다 큽니다')
 r.openings=parts;r.opening=opening
 active=r;refresh()
}
function liveValue(q){
 if(correction){
 const c=revised(correction.r,correction.i,q)
 return c?describe({...correction.r,...c}):'점 위치 확인'
 }
 if(!pts.length)return ''
 const p=pts.at(-1),delta=sub(q,p)
 if(mode==='거리')return dimDirection(p,q)+' · '+len(dist(p,q))
 if(mode==='수평')return len(Math.abs(delta[0]))
 if(mode==='수직')return len(Math.abs(delta[1]))
 if(['연속 길이','벽체'].includes(mode))return '누적 '+len(sum(segments(pts))+dist(p,q))
 if(mode==='면적'&&pts.length>=2&&pts.length<300){
 const poly=polygon(dist(q,pts[0])===0?pts:[...pts,q])
 return poly?areaText(poly.area):''
 }
 return ''
}
function blockInventory(scene){
 const groups=new Map()
 const excluded=new Set()
 for(const [i,n] of scene.instances.entries()){
 if(n.kind!=='INSERT'||n.invisible||hidden.has(n.layer)||excluded.has(n.parent)){
 excluded.add(i);continue
 }
 if(n.external)continue
 const key=n.reference||n.name
 let group=groups.get(key)
 if(!group){group={name:n.name,reference:n.reference,nodes:[]};groups.set(key,group)}
 group.nodes.push(n)
 }
 return [...groups.values()].sort((a,b)=>b.nodes.length-a.nodes.length||a.name.localeCompare(b.name))
}
// Block origins can be far outside the visible component (nested office furniture).
function componentCenter(n,base){
 const bb=bounds()
 for(let j=n.first;j<n.end;j++){
 const row=base[j]
 if(row.invisible||hidden.has(row.l)||row.text)continue
 const {p,q=p,r=0}=row
 grow(bb,Math.min(p[0],q[0])-r,Math.min(p[1],q[1])-r,Math.max(p[0],q[0])+r,Math.max(p[1],q[1])+r)
 }
 if(!Number.isFinite(bb[0]))return n.origin
 return [(bb[0]+bb[2])/2,(bb[1]+bb[3])/2]
}
function inventoryMenu(){
 if(!project||paper)return say('DWG 또는 DXF의 모델 공간에서 사용하세요')
 const groups=blockInventory(project.model)
 const labels=groups.map((a,i)=>(i+1)+'. '+a.name+' · '+a.nodes.length+'개')
 menu('블록 수량 · '+groups.length+'종',['수량 CSV',...labels],t=>{
 if(t==='수량 CSV'){
 const lines=[['블록명','정의 핸들','삽입 수','최상위 수','중첩 수'],...groups.map(a=>{
 const top=a.nodes.filter(n=>n.parent<0).length
 return [a.name,a.reference,a.nodes.length,top,a.nodes.length-top]
 })]
 const csv=lines.map(row=>row.map(csvCell).join(',')).join('\r\n')
 return saveBytes('csv',new TextEncoder().encode('\uFEFF'+csv))
 }
 const a=groups[labels.indexOf(t)]
 const bb=bounds()
 const positions=a.nodes.map(n=>componentCenter(n,project.model.rows))
 for(const q of positions)grow(bb,...q,...q)
 select('이동');autoFit=false
 if(a.nodes.length===1||bb[0]===bb[2]&&bb[1]===bb[3]){x=W/2-positions[0][0]*k;y=H/2+positions[0][1]*k}
 else frameBox(bb,.74)
 marks=positions;draw()
 say(a.name+' · 위치 '+marks.length+'개 · 이동 도구로 표시 해제')
 },'원본 삽입 기준입니다. 숨긴 삽입층과 치수는 제외합니다. 중첩 블록은 별도 집계하므로 가구 수량은 해당 블록명으로 확인하세요.')
}
let marks=null
function quantityMarks(){
 if(!marks)return
 g.save();g.fillStyle='#62f4ce';g.strokeStyle='#082534'
 for(const n of marks){
 const [u,v]=screen(n)
 if(u<0||v<0||u>W||v>H)continue
 g.beginPath();g.arc(u,v,5,0,Math.PI*2);g.fill();g.stroke()
 }
 g.restore()
}
function exactBulgeArea(poly){
 const vs=poly.vertices,origin=vs[0].p
 let area=0
 for(let i=0;i<vs.length;i++){
 const {p,bulge}=vs[i],q=vs[(i+1)%vs.length].p
 area+=cross(sub(p,origin),sub(q,origin))/2
 if(bulge){
 const theta=4*Math.atan(bulge),chord=dist(p,q)
 if(Math.abs(theta)<1e-4)area+=chord*chord*theta/12
 else{
 const radius=chord*(1+bulge*bulge)/(4*bulge)
 area+=radius*radius*(theta-Math.sin(theta))/2
 }
 }
 }
 return Math.abs(area)
}
