// Source XY in metres, destination XY in drawing units. No reflection or shear.
export function registration(pairs,unit){
 if(!Array.isArray(pairs)||pairs.length<1||pairs.length>2||!(unit>0)||!Number.isFinite(unit))throw Error('기준점 또는 도면 단위를 확인하세요')
 const valid=p=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<1e15)
 if(!pairs.every(t=>valid(t?.model)&&valid(t?.plan)))throw Error('좌표 두 개를 입력하세요')
 const [first,second]=pairs
 const [x,y]=first.model,[u,v]=first.plan
 let a=1000/unit,b=0
 if(second){
 const dx=second.model[0]-x,dy=second.model[1]-y,du=second.plan[0]-u,dv=second.plan[1]-v
 const den=dx*dx+dy*dy
 if(den<1e-6||Math.hypot(du,dv)*unit<1)throw Error('서로 다른 두 지점을 1mm 이상 떨어뜨려 선택하세요')
 a=(du*dx+dv*dy)/den
 b=(dv*dx-du*dy)/den
 }
 const map=([i,j])=>[u+a*(i-x)-b*(j-y),v+b*(i-x)+a*(j-y)]
 const check=({model,plan})=>{
 const [i,j]=map(model)
 return Math.hypot(i-plan[0],j-plan[1])*unit
 }
 return {map,check,angle:Math.atan2(b,a)*180/Math.PI,scale:Math.hypot(a,b)*unit/1000}
}
export function alignControls({el,listen,hint,center,storage,selected}){
 const status=el('Mapping'),align=el('Align'),pick=el('PlanTap'),locate=el('Locate'),reset=el('Unlink')
 let key='',pairs=[],transform=null,pending=false,restored=false,volatile=false
 function render(){
 const n=pairs.length
 align.disabled=pick.disabled=!selected()
 locate.disabled=!selected()||!transform
 reset.hidden=!n
 align.textContent=['1점 입력','2점 입력','검산 입력'][n]
 pick.textContent=pending?'선택 취소':n===2?'도면에서 검산':'도면에서 '+(n+1)+'점'
 status.textContent=(!n?'3D 면을 탭한 뒤 대응하는 도면 좌표를 지정하세요':
 n===1?'1점 연결 · 방향과 단위가 같을 때만 사용':
 '2점 연결 · 회전 '+transform.angle.toFixed(2)+'° · 배율 ×'+Number(transform.scale.toPrecision(6)))+(restored?' · 복원됨':volatile?' · 임시':'')
 }
 function refresh(){
 const {id,unit}=window.axisPlanInfo()
 const next=[storage,id,unit].join('/')
 if(next!==key){
 cancel();key=next;pairs=[];transform=null;restored=false
 volatile=!(storage&&window.axisPlanInfo().persistent)
 if(!volatile)try{
 const saved=JSON.parse(localStorage.getItem('axis.link/'+key))
 if(saved){transform=registration(saved,unit);pairs=saved;restored=true}
 }catch{}
 }
 render()
 }
 function cancel(){
 if(pending){pending=false;window.axisPlanPick(null);render()}
 }
 function bind(model,plan){
 const data={model,plan},candidate=[...pairs,data]
 try{
 const {unit,known}=window.axisPlanInfo()
 if(!plan.every(Number.isFinite))throw Error('숫자 두 개를 입력하세요')
 if(pairs.length===2){
 const delta=transform.check(data)
 const msg='검산 차이 '+(known?delta.toLocaleString('ko-KR',{maximumFractionDigits:3})+' mm':(delta/unit).toFixed(4)+' 도면 단위')
 status.textContent=msg+' · 기준점 유지';hint.textContent=msg
 return
 }
 const result=registration(candidate,unit)
 if(!volatile)try{localStorage.setItem('axis.link/'+key,JSON.stringify(candidate))}catch{volatile=true}
 pairs=candidate;transform=result;restored=false
 render()
 hint.textContent=pairs.length===2?'다른 지점으로 위치 오차를 검산하세요':known?'다음 점을 지정하면 회전과 축척도 맞춥니다':'단위 미지정 · 1단위 = 1mm 가정'
 }catch(e){hint.textContent=e.message}
 }
 function modelXY(){
 const point=selected()
 return [point.x+center.x,-point.z-center.z]
 }
 listen(align,'click',()=>{
 cancel();refresh()
 if(!selected())return
 const raw=prompt('선택한 3D 점과 대응하는 도면 X,Y · 도면 좌표 단위','')
 if(raw==null)return
 const values=raw.split(',')
 if(values.length!==2||values.some(v=>!v.trim())){hint.textContent='좌표 두 개를 입력하세요';return}
 bind(modelXY(),values.map(Number))
 })
 listen(pick,'click',()=>{
 if(pending)return cancel()
 refresh()
 if(!selected())return
 const model=modelXY(),old=key
 pending=window.axisPlanPick(plan=>{
 pending=false;refresh()
 if(plan&&key===old)bind(model,plan)
 })
 render()
 hint.textContent=pending?'왼쪽 도면에서 대응점을 탭하세요':'왼쪽 도면에서 모델 공간과 이동 도구를 선택하세요'
 })
 listen(reset,'click',()=>{
 if(!confirm('이 도면과 모델의 연결을 지울까요?'))return
 cancel()
 if(!volatile)try{localStorage.removeItem('axis.link/'+key)}catch{hint.textContent='기기에서 연결을 지우지 못했습니다';return}
 pairs=[];transform=null;restored=false;render()
 window.axisClearMark()
 })
 listen(locate,'click',()=>{
 cancel();refresh()
 if(!transform||!selected())return
 const xy=transform.map(modelXY())
 if(!window.axisLocate(xy)){hint.textContent='2D 도면의 모델 공간에서 연결하세요';return}
 hint.textContent='2D 좌표 · '+xy.map(v=>v.toFixed(2)).join(', ')+(document.body.classList.contains('paired')?'':' · 닫으면 위치 확인')
 })
 listen(window,'axis-plan-change',refresh)
 listen(el('Split'),'click',cancel)
 listen(window,'resize',()=>{if(!matchMedia('(min-width:780px) and (min-height:460px)').matches)cancel()})
 refresh()
 return {cancel,refresh}
}
