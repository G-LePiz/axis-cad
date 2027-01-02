const siteModes=['점검 메모','실측 비교','치수선','화살표','구름 표시','손그림','형광펜']
let siteNotes=[],siteVisible=true
function siteState(){return {notes:siteNotes,locks:[...lockedLayers]}}
function resetSite(state){
 const notes=state?.notes||[],locks=state?.locks||[]
 const valid=n=>siteModes.includes(n?.kind)&&typeof n.text==='string'&&Array.isArray(n.path)&&n.path.length>0&&n.path.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite))&&
 (n.kind!=='실측 비교'||[n.plan,n.actual].every(Number.isFinite))&&
 (!n.media||typeof n.media==='string'&&/^data:(image\/(jpeg|png|webp)|audio\/(mpeg|mp4|ogg|wav|x-wav|x-m4a|webm|aac));base64,[a-zA-Z0-9+/]+=*$/.test(n.media))
 if(!Array.isArray(notes)||!notes.every(valid)||!Array.isArray(locks)||!locks.every(t=>typeof t==='string'))throw Error('현장 기록 형식 오류')
 siteNotes=notes;lockedLayers=new Set(locks);siteVisible=true
}
function changeNote(index,fresh){
 const old=siteNotes[index]
 const change={note:index,old,fresh}
 past.push(change);if(past.length>40)past.shift()
 future=[];applyNote(change,false);siteChanged()
}
function applyNote(change,undo){
 const from=undo?change.fresh:change.old,to=undo?change.old:change.fresh
 siteNotes.splice(change.note,from?1:0,...(to?[to]:[]))
 siteVisible=true
}
function siteChanged(){
 dirty=true;scheduleDraft();draw()
}
function siteAdd(path,text='',data={}){
 pts=[];changeNote(siteNotes.length,{kind:mode,path,text,done:false,...data})
 say('현장 '+siteNotes.length+'번 추가 · '+(text||mode)+' · 이동 버튼으로 종료')
}
function siteTap(p){
 if(mode==='점검 메모'){
 const text=prompt('위치에 남길 점검 내용')?.trim()
 if(text)siteAdd([p],text)
 return
 }
 if(mode==='손그림'||mode==='형광펜')return
 if(!pts.length){pts=[p];draw();return say(mode+' · 끝점을 선택하세요')}
 const a=pts[0],length=dist(a,p)
 if(length<1e-9)return
 if(mode==='실측 비교'){
 if(!units)return select('이동'),say('측정 → 축척에서 실제 단위를 지정하세요')
 const plan=fmt(length*units),actual=editNumbers('실측값 (mm)',String(plan),false)?.[0]
 if(!(actual>=0))return select(mode)
 const diff=fmt(actual-plan)
 return siteAdd([a,p],(diff>0?'+':'')+diff+' mm',{plan,actual})
 }
 siteAdd([a,p],mode==='치수선'?len(length):'')
}
function siteDraw(){
 g.save();g.lineJoin=g.lineCap='round';g.font='bold 13px AxisPretendard, sans-serif'
 g.strokeStyle='#4fffe0';g.lineWidth=4
 for(const idx of multiSet){
 const o=rows[idx];if(!o)continue
 const a=screen(o.p)
 g.beginPath()
 if(o.q){g.moveTo(...a);g.lineTo(...screen(o.q))}
 else g.arc(...a,o.r?o.r*k:10,0,2*Math.PI)
 g.stroke()
 }
 function mark(n,i){
 const {path,kind,text}=n,a=screen(path[0]),b=screen(path.at(-1)),v=sub(b,a),phi=angle(v),high=kind==='형광펜'
 const color=n.done?'#51dfb0':kind==='치수선'?'#66d9ff':high?'#ffe257':'#ff8469'
 g.strokeStyle=color;g.lineWidth=high?17:2.5;g.globalAlpha=high?.45:1
 g.beginPath();g.moveTo(...a)
 if(kind==='구름 표시'){
 const c=[b[0],a[1]],d=[a[0],b[1]],corners=[a,c,b,d,a],sign=Math.sign(v[0]*v[1])
 for(let j=1;j<5;j++){
 const base=corners[j-1],end=corners[j],steps=Math.min(200,Math.ceil(dist(base,end)/18))
 for(let s=1;s<=steps;s++){
 const step=mul(sub(end,base),1/steps),q=add(base,mul(step,s))
 g.quadraticCurveTo(...add(sub(q,mul(step,.5)),mul([step[1],-step[0]],.65*sign)),...q)
 }
 }
 }else for(const p of path)g.lineTo(...screen(p))
 if(kind==='화살표'||kind==='치수선'||kind==='실측 비교'){
 for(const sign of [-1,1]){
 g.moveTo(...b);g.lineTo(...add(b,polar(-13,phi+sign*.42)))
 if(kind!=='화살표'){g.moveTo(...a);g.lineTo(...add(a,polar(13,phi+sign*.42)))}
 }
 }
 g.stroke();g.globalAlpha=1
 if(text){
 const tag=(n.done?'✓ ':'')+(kind==='점검 메모'?i+1+' · ':'')+text.slice(0,25)
 const [u,w]=mul(add(a,b),.5),width=g.measureText(tag).width+16
 g.fillStyle='#09182fed';g.fillRect(u-width/2,w-13,width,26)
 g.fillStyle=color;g.fillText(tag,u-width/2+8,w+5)
 }
 }
 if(siteVisible)siteNotes.forEach(mark)
 if(gesture?.kind==='ink')mark({path:gesture.stroke,kind:mode})
 g.restore()
}
function siteCsv(){
 const lines=[['번호','종류','내용','완료','설계 mm','실측 mm','차이 mm','시작 X','시작 Y','끝 X','끝 Y','첨부'],...siteNotes.map((n,i)=>[i+1,n.kind,n.text,n.done?'예':'아니오',n.plan,n.actual,n.plan!=null?fmt(n.actual-n.plan):'',...n.path[0],...n.path.at(-1),n.media?.split(';')[0].slice(5)])]
 return '\uFEFF'+lines.map(row=>row.map(csvCell).join(',')).join('\r\n')
}
async function siteAttach(n,f){
 if(!f||!siteNotes.includes(n))return
 try{
 let media
 if(/^image\/(jpeg|png|webp)$/.test(f.type)&&f.size<=16*1024**2){
 const img=await createImageBitmap(f),scale=Math.min(1,1280/Math.max(img.width,img.height))
 const buffer=document.createElement('canvas')
 buffer.width=Math.max(1,Math.round(img.width*scale));buffer.height=Math.max(1,Math.round(img.height*scale))
 buffer.getContext('2d').drawImage(img,0,0,buffer.width,buffer.height);img.close()
 media=buffer.toDataURL('image/jpeg',.8)
 }else if(/^audio\/(mpeg|mp4|ogg|wav|x-wav|x-m4a|webm|aac)$/.test(f.type)&&f.size<=2*1024**2){
 media=await new Promise((ok,fail)=>{const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=fail;reader.readAsDataURL(f)})
 }else throw Error('사진 16 MiB 또는 음성 2 MiB 이하를 선택하세요')
 if(!siteNotes.includes(n))return
 if(media.length+siteNotes.reduce((a,b)=>a+(n===b?0:b.media?.length||0),0)>12*1024**2)throw Error('도면당 첨부 한도 초과')
 const fresh={...n,media};changeNote(siteNotes.indexOf(n),fresh);siteDetail(fresh)
 }catch(e){say('첨부 실패 · '+e.message)}
}
function siteDetail(n){
 const idx=siteNotes.indexOf(n)
 const extra=n.plan!=null?'설계 '+n.plan+' mm · 실측 '+n.actual+' mm · 차이 ':''
 menu((idx+1)+' · '+n.kind,['위치 보기',n.done?'다시 열기':'점검 완료',...(n.kind==='점검 메모'?['메모 수정']:[]),'사진·음성 첨부',...(n.media?['첨부 해제']:[]),'삭제','목록'],t=>{
 if(t==='목록')return siteList()
 if(t==='위치 보기'){
 select('이동');siteVisible=true;autoFit=false
 const a=n.path[0],b=n.path.at(-1),center=mul(add(a,b),.5)
 if(dist(a,b))k=Math.min(W,H)*.7/dist(a,b)
 x=W/2-center[0]*k;y=H/2+center[1]*k;draw();return
 }
 if(t==='사진·음성 첨부'){
 mediaFile.value='';mediaFile.onchange=()=>siteAttach(n,mediaFile.files[0]);mediaFile.click();return
 }
 const fresh={...n}
 if(t==='첨부 해제')delete fresh.media
 else if(t==='메모 수정')fresh.text=prompt('점검 내용',n.text)?.trim()||n.text
 else if(t==='삭제'){ask('기록을 삭제할까요?','이 현장 기록을 지워요.','삭제',true).then(ok=>{if(ok)changeNote(idx);siteList()});return}
 else fresh.done=!n.done
 changeNote(idx,fresh);siteList()
 },extra+n.text)
 if(n.media){
 const preview=document.createElement(n.media.startsWith('data:image')?'img':'audio')
 preview.controls=true;preview.src=n.media;preview.style.cssText='width:100%;max-height:260px;object-fit:contain;grid-column:1/-1'
 items.append(preview)
 }
}
function siteList(){
 const names=siteNotes.map((n,i)=>(n.done?'✓ ':'○ ')+(i+1)+' · '+n.kind+' '+n.text)
 menu('현장 기록 '+names.length+'개',names,t=>siteDetail(siteNotes[names.indexOf(t)]),names.length?'기록을 눌러 위치, 완료 여부, 첨부를 관리하세요.':'현장 메뉴에서 기록을 남기세요.')
 for(const btn of items.children)btn.style.gridColumn='1/-1'
}
siteBtn.onclick=()=>{
 if(paper)return say('모델 화면에서 현장 도구를 사용하세요')
 menu('현장 · 미완료 '+siteNotes.filter(n=>!n.done).length+'개',[...siteModes,'기록 목록','보고서 CSV',siteVisible?'표시 숨김':'표시 켜기'],t=>{
 if(t==='기록 목록')return siteList()
 if(t==='보고서 CSV')return saveBytes('csv',new TextEncoder().encode(siteCsv()))
 if(t.startsWith('표시')){siteVisible=!siteVisible;draw();return}
 siteVisible=true;select(t)
 },'기록과 첨부는 FCAD·JSON 사본에 포함됩니다. 실측 비교는 도면 축척을 먼저 확인하세요.')
}
