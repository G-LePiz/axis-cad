// Local, read-only references. Only the active slot is used for comparison.
let reference=null,refChoice=null,placing=null
const otherRefs=[]
function detachReference(){
 for(const ref of otherRefs.splice(0))ref.bitmap?.close()
 reviewMark=null
 reference?.bitmap?.close()
 placing?.bitmap?.close();reference=null;placing=null;refChoice=null
}
function referenceMenu(){
 if(paper)return say('모델 공간에서 참조를 연결하세요')
 const slots=project?.model.references||[]
 const options=slots.map((v,i)=>(i+1)+'. '+v.name+' · '+v.kind)
 menu('외부 참조 및 도면 비교',[...options,'DWG·DXF 원점 맞춤','이미지 두 점 배치',...(window.Device?.choosePdf?['PDF 두 점 배치']:[]),...(reference?[...(otherRefs.length?['연결 목록','모두 해제']:[]),'화면 차이 분석','참조 범위','표시 전환','투명도','참조 해제']:[])],t=>{
 if(t==='화면 차이 분석')return compareView()
 if(t==='참조 범위')return frameReference()
 if(t==='표시 전환'){reference.visible=!reference.visible;draw();return}
 if(t==='연결 목록'){
 const list=[reference,...otherRefs],names=list.map((ref,i)=>(i+1)+' · '+(ref.visible?'● ':'○ ')+ref.name)
 return menu('활성 참조 선택',names,s=>{
 const idx=names.indexOf(s)
 if(idx){otherRefs.splice(idx-1,1);otherRefs.push(reference);reference=list[idx]}
 reviewMark=null;draw();referenceMenu()
 },'선택한 파일의 표시, 투명도와 차이 분석을 조절할 수 있습니다.')
 }
 if(t==='모두 해제'){detachReference();draw();return}
 if(t==='참조 해제'){reference.bitmap?.close();reference=otherRefs.pop()||null;reviewMark=null;draw();return}
 if(t==='투명도'){
 const a=prompt('불투명도 10~100 (%)',String(Math.round(reference.alpha*100)))
 if(+a>=10&&+a<=100){reference.alpha=+a/100;draw()}
 return
 }
 refChoice=slots[options.indexOf(t)]||{kind:t.startsWith('DWG')?'XREF':'IMAGE'}
 if(t==='PDF 두 점 배치'){
 const n=Number(prompt('불러올 PDF 페이지 번호','1'))
 if(Number.isSafeInteger(n)&&n>=1)Device.choosePdf(n)
 return
 }
 refFile.click()
 },'좌표를 맞춘 후 화면 차이 분석으로 AutoCAD 출력 이미지·PDF 또는 도면과 현재 화면을 대조할 수 있습니다. 최대 3개 파일을 겹쳐 봅니다. 원본 좌표와 단위를 확인하세요. 참조는 측정 스냅과 저장에서 제외됩니다. 다른 도면을 열면 해제됩니다.'+(reference?'\n연결됨 · '+reference.name:''))
}
function setReference(value){
 reviewMark=null
 const same=otherRefs.findIndex(r=>r.slot===value.slot)
 if(same>=0)otherRefs.splice(same,1)[0].bitmap?.close()
 if(reference?.slot===value.slot)reference.bitmap?.close()
 else if(reference){
 if(otherRefs.length>=2){
 value.bitmap?.close();refChoice=null;placing=null;return say('참조 한도 3개 · 한 파일을 해제한 뒤 연결하세요')
 }
 otherRefs.push(reference)
 }
 reference={alpha:.65,visible:true,...value}
 refChoice=null;placing=null
 draw();say('참조 연결 · '+reference.name+' · 비교용')
}
async function bitmapReference(blob,name,slot){
 if(!slot)return
 if(blob.size>32*1048576)throw Error('참조 이미지가 32 MiB를 넘습니다')
 const bitmap=await createImageBitmap(blob)
 if(slot!==refChoice){bitmap.close();return}
 if(slot.matrix)return setReference({bitmap,name,slot})
 select('이동')
 placing={bitmap,name}
 say('이미지 왼쪽 아래 모서리를 탭하세요')
}
function placeTap(raw){
 const p=near(raw,true)
 if(!placing.start){placing.start=p;return say('오른쪽 아래 모서리를 탭하세요')}
 const {bitmap,name,start}=placing,u=sub(p,start)
 if(dist(p,start)*k<5)return say('조금 더 먼 위치를 선택하세요')
 const v=mul([-u[1],u[0]],bitmap.height/bitmap.width)
 setReference({bitmap,name,slot:{matrix:[...u,...v,...start]}})
}
window.axisPdfReady=async(page,error)=>{
 const slot=refChoice
 if(error||!slot){Device.clearPdf();return say('PDF를 열 수 없습니다. 페이지 번호와 암호 설정을 확인하세요')}
 try{
 const chunks=[]
 for(let i=0;;i++){
 const s=Device.pdfPart(i)
 if(!s)break
 chunks.push(Uint8Array.from(atob(s),c=>c.charCodeAt(0)))
 }
 await bitmapReference(new Blob(chunks,{type:'image/png'}),'PDF '+page+'쪽',slot)
 }catch(e){say('PDF 표시 실패 · '+e.message)}finally{Device.clearPdf()}
}
refFile.onchange=async()=>{
 const file=refFile.files[0],slot=refChoice
 refFile.value=''
 if(!file||!slot)return
 const saved=telemetry,recentBefore=recent,keyBefore=logKey
 let prepared
 try{
 if(slot.kind==='IMAGE')return await bitmapReference(file,file.name,slot)
 if(!/\.(dwg|dxf)$/i.test(file.name))throw Error('DWG 또는 DXF를 선택하세요')
 busy.showModal();beginOpen()
 const ref=await decode(await file.arrayBuffer(),file.name.split('.').pop().toLowerCase())
 if(!ref.rows.length)throw Error('표시할 선이 없습니다')
 if(refChoice!==slot)return
 const before=snapshotIndex(),off=hidden
 try{
 rows=ref.rows;currentScene=ref.document.model;hidden=new Set(currentScene.off);cacheRows=null
 indexRows()
 prepared={index:snapshotIndex(),off:hidden,name:file.name,slot}
 }finally{applyIndex(before);hidden=off}
 setReference(prepared)
 if(ref.skip||ref.document.warning)say('참조 도면 경고 · 제외 '+ref.skip+'건 · 코드 '+ref.document.warning)
 }catch(e){say('참조 연결 실패 · '+e.message)}
 finally{if(slot.kind==='XREF'){telemetry=saved;recent=recentBefore;logKey=keyBefore;busy.close()}}
}
function paintReference(){
 for(const ref of otherRefs)paintLinked(ref)
 paintLinked(reference)
}
function paintLinked(ref){
 if(!ref?.visible||paper||ref.slot.layer&&hidden.has(ref.slot.layer))return
 const [a,b,c0,d,u,v]=ref.slot.matrix||[1,0,0,1,0,0]
 g.save()
 try{
 if(ref.bitmap){
 g.globalAlpha=ref.alpha
 g.transform(k*a,-k*b,-k*c0,k*d,x+k*(u+c0),y-k*(v+d))
 g.drawImage(ref.bitmap,0,0,1,1)
 return
 }
 const before=snapshotIndex(),off=hidden,ox=x,oy=y,selected=sel,scale=k
 const det=a*d-b*c0
 if(!det)return
 const clip=bounds()
 for(const q of [[0,0],[W,0],[0,H],[W,H]]){
 const [m,n]=sub(world(q),[u,v])
 const px=(d*m-c0*n)/det,py=(a*n-b*m)/det
 grow(clip,px,py,px,py)
 }
 try{
 applyIndex(ref.index);hidden=ref.off;sel=-1
 g.translate(x+k*u,y-k*v)
 const s=Math.sqrt(Math.abs(det))
 g.transform(a/s,-b/s,-c0/s,d/s,0,0)
 x=0;y=0;k*=s
 referenceOpacity=ref.alpha
 drawDisplay(...clip)
 }finally{
 referenceOpacity=1;applyIndex(before);hidden=off;x=ox;y=oy;k=scale;sel=selected
 }
 }finally{g.restore()}
}
let referenceOpacity=1
function frameReference(){
 const {index,slot}=reference
 const [a,b,c,d,u,v]=slot.matrix||[1,0,0,1,0,0]
 const [l,y0,r,y1]=index?.mainExtent||[0,0,1,1]
 const box=bounds()
 for(const x of [l,r])for(const y of [y0,y1]){
 const px=a*x+c*y+u,py=b*x+d*y+v
 grow(box,px,py,px,py)
 }
 if(!box.every(Number.isFinite))return say('참조 범위를 확인할 수 없습니다')
 reference.visible=true;autoFit=false;frameBox(box,.85);draw()
}
