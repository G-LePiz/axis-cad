// All transform inputs use model coordinates. Keep original objects for FCAD runs.
const editHints={'다중 선택':'도형을 눌러 선택 또는 해제한 뒤 완료','평행 복사':'선 또는 원 선택 → 복사할 쪽 선택','연장':'늘릴 선 끝 선택 → 경계선 선택','모깎기':'두 직선에서 남길 부분을 차례로 선택','모따기':'두 직선에서 남길 부분을 차례로 선택','대칭 복사':'대상 선택 → 대칭축 두 점','축척 변경':'대상 선택 → 기준점 선택','직사각 배열':'대상 선택 후 열, 행, X 간격, Y 간격 입력','끝점 늘이기':'직선 끝 선택 → 새 끝점 선택'}
const multiSet=new Set()
let lockedLayers=new Set(),editPick
function editNumbers(message,initial,unit=true){
 const value=prompt(message+(unit?' · 도면 단위':''),initial)
 if(value==null)return
 const list=value.split(',')
 if(list.length!==initial.split(',').length||list.some(v=>!v.trim()||!isFinite(+v)||Math.abs(+v)>1e12)){say('숫자와 입력 개수를 확인하세요');return}
 return list.map(Number)
}
function editable(o){
 const t={...o}
 for(const key of ['group','count','arcLen','arcCenter','arcRadius','axisPoly','axisClosed','axisPath','complexPath','part','studioArc','axisBlock','instance','origin'])delete t[key]
 return t
}
function mapped(o,f,factor=1){
 const t=editable(o)
 t.p=f(o.p)
 if(o.q)t.q=f(o.q)
 else if(o.r)t.r*=factor
 else{t.h*=factor;if(t.fitWidth)t.fitWidth*=factor;t.a=angle(sub(f(add(o.p,polar(1,o.a))),t.p))}
 return t
}
function editFinish(){
 if(!multiSet.size)return say('도형을 먼저 선택하세요')
 menu(multiSet.size+'개 선택',['일괄 이동','일괄 복사','일괄 삭제','선택 해제',...studioCommands],t=>{
 if(studioCommands.includes(t))return studioCommand(t)
 if(t==='선택 해제')return select(mode)
 if(t==='일괄 삭제')return commit(rows.filter((_,i)=>!multiSet.has(i)))
 const d=editNumbers('X, Y 변화량','10,0')
 if(!d)return
 batchTransform(d,t==='일괄 복사')
 })
}
function editTap(raw,p){
 const stop=msg=>{select(mode);say(msg)}
 const idx=near(raw,false),target=rows[idx]
 if(sel<0||['연장','모깎기','모따기'].includes(mode)){
 if(!target)return say('도형을 더 가까이 누르세요')
 if(lockedLayers.has(target.l)&&!(sel>=0&&mode==='연장'))return say('잠긴 레이어입니다')
 if(mode==='다중 선택'){
 if(studioCompound(target)||isCurve(target)&&target.group!=null){
 const remove=multiSet.has(idx)
 rows.forEach((o,i)=>{if(target.instance?o.instance===target.instance:o.group===target.group)remove?multiSet.delete(i):multiSet.add(i)})
 }else if(!multiSet.delete(idx))multiSet.add(idx)
 draw();return say(multiSet.size+'개 선택 · 완료를 누르세요')
 }
 if(studioCompound(target))return say('다중 선택 또는 분해 후 편집하세요')
 if(mode==='직사각 배열'){
 const values=editNumbers('열, 행, X 간격, Y 간격','3,2,10,10')
 if(!values)return
 const [cols,n,dx,dy]=values
 if(![cols,n].every(a=>Number.isInteger(a)&&a>=1)||cols*n>1000||cols*n===1||cols>1&&!dx||n>1&&!dy)return say('간격을 확인하세요 · 배열은 2~1000개')
 const next=rows.slice()
 for(let i=1;i<cols*n;i++)next.push(mapped(target,a=>add(a,[dx*(i%cols),dy*Math.floor(i/cols)])))
 return commit(next)
 }
 if(!target.q&&!(mode==='평행 복사'&&target.r)&&!['대칭 복사','축척 변경'].includes(mode))return say('직선을 선택하세요')
 if(sel<0){sel=idx;editPick=raw;draw();return say(mode+' · '+editHints[mode].split('→').at(-1))}
 if(idx===sel)return say('다른 선을 선택하세요')
 }
 const o=rows[sel],next=rows.slice(),end=o.q&&dist(editPick,o.p)<dist(editPick,o.q)?'p':'q',other=end==='p'?'q':'p'
 if(mode==='끝점 늘이기'){
 if(dist(o[other],p)<1e-9)return say('길이가 0입니다')
 next[sel]={...editable(o),[end]:p}
 }else if(mode==='대칭 복사'){
 if(!pts.length){pts=[p];draw();return say('대칭축의 둘째 점을 선택하세요')}
 const a=pts[0],axis=sub(p,a),l=dist(p,a)
 if(!l)return
 const u=mul(axis,1/l)
 next.push(mapped(o,v=>{const [x,y]=sub(v,a);return add(a,sub(mul(u,2*(x*u[0]+y*u[1])),[x,y]))}))
 }else if(mode==='축척 변경'){
 const s=editNumbers('배율','2',false)?.[0]
 if(!(s>0))return stop('양수 배율로 다시 시도하세요')
 next[sel]=mapped(o,v=>add(p,mul(sub(v,p),s)),s)
 }else if(mode==='평행 복사'){
 const d=editNumbers('간격','10')?.[0]
 if(!(d>0))return stop('양수 간격을 입력하세요')
 if(o.r){
 const r=o.r+(dist(raw,o.p)>o.r?d:-d)
 if(r<=0)return stop('반지름보다 작은 간격을 사용하세요')
 next.push({...editable(o),r})
 }else{
 const v=sub(o.q,o.p),sign=Math.sign(cross(v,sub(raw,o.p)))
 if(!sign)return say('복사할 방향을 선택하세요')
 const step=mul([-v[1],v[0]],sign*d/dist(o.p,o.q))
 next.push(mapped(o,a=>add(a,step)))
 }
 }else{
 const v=sub(o.q,o.p),w=sub(target.q,target.p),den=cross(v,w),gap=sub(target.p,o.p)
 if(Math.abs(den)<=1e-10*Math.hypot(...v)*Math.hypot(...w))return stop('평행하거나 짧은 선입니다')
 const t=cross(gap,w)/den,u=cross(gap,v)/den,center=add(o.p,mul(v,t))
 if(mode==='연장'){
 if(u< -1e-8||u>1+1e-8||(end==='p'?t>=0:t<=1))return stop('선택한 방향에 경계선이 없습니다')
 next[sel]={...editable(o),[end]:center}
 }else{
 const side=(line,click,at)=>{
 const left=at>=1||at>0&&cross(sub(click,center),line===o?w:v)/(line===o?den:-den)<0
 const far=left?line.p:line.q,len=dist(far,center)
 return {end:left?'q':'p',len,dir:mul(sub(far,center),1/len)}
 }
 const a=side(o,editPick,t),b=side(target,raw,u),round=mode==='모깎기'
 const radius=editNumbers(round?'원호 반지름':'양쪽 모따기 길이','1')?.[0]
 if(!(radius>0))return stop('양수를 입력하세요')
 const turn=Math.atan2(cross(a.dir,b.dir),a.dir[0]*b.dir[0]+a.dir[1]*b.dir[1]),half=Math.abs(turn)/2
 const trim=round?radius/Math.tan(half):radius
 if(trim>=Math.min(a.len,b.len)-1e-9)return stop('선이 짧습니다 · 더 작은 값을 사용하세요')
 const P=add(center,mul(a.dir,trim)),Q=add(center,mul(b.dir,trim))
 next[sel]={...editable(o),[a.end]:P};next[idx]={...editable(target),[b.end]:Q}
 const mid=add(center,mul(add(a.dir,b.dir),radius/Math.sin(2*half)))
 const sweep=turn-Math.sign(turn)*Math.PI,n=round?Math.max(2,Math.ceil(Math.abs(sweep)*36/Math.PI)):1
 let prev=P
 for(let i=1;i<=n;i++){
 const q=i===n?Q:add(mid,rot(sub(P,mid),i*sweep/n))
 next.push({p:prev,q,l:o.l});prev=q
 }
 if(round)studioGroup(next.slice(-n),{p:mid,r:radius,start:angle(sub(P,mid)),sweep})
 }
 }
 commit(next)
}
function lockMenu(){
 const names=[...new Set(['0',layer,...studioLayers,...rows.map(o=>o.l)])]
 const opts=names.map(l=>(lockedLayers.has(l)?'잠김 · ':'열림 · ')+l)
 menu('레이어 편집 잠금',opts,t=>{
 const name=names[opts.indexOf(t)]
 if(!lockedLayers.delete(name))lockedLayers.add(name)
 select('이동');siteChanged();lockMenu()
 },'잠겨 있어도 스냅과 측정은 가능합니다.')
}
