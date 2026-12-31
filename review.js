// Compare registered references at the current model viewport only.
// Work at up to 1024 px, tolerate a one-pixel stroke width difference.
let reviewMark=null
function edgeMask(data,w,h){
 const edge=new Uint8Array(w*h)
 const different=(a,b)=>{
 const i=a*4,j=b*4
 if(Math.abs(data[i+3]-data[j+3])>34)return true
 if(!data[i+3]&&!data[j+3])return false
 return Math.max(Math.abs(data[i]-data[j]),Math.abs(data[i+1]-data[j+1]),Math.abs(data[i+2]-data[j+2]))>42
 }
 for(let y=1;y<h;y++)for(let x=1;x<w;x++){
 const i=y*w+x
 if(different(i,i-1)||different(i,i-w))edge[i]=1
 }
 return edge
}
function compareEdges(a,b,w,h){
 const cells=new Map()
 let total=0,miss=0
 function check(src,other,side){
 for(let j=2;j<h-2;j++)for(let i=2;i<w-2;i++){
 const at=j*w+i
 if(!src[at])continue
 total++
 let hit=false
 for(let y=at-w;y<=at+w;y+=w)if(other[y-1]||other[y]||other[y+1]){hit=true;break}
 if(hit)continue
 miss++
 const col=Math.floor(i*6/w),row=Math.floor(j*6/h),id=row*6+col
 let cell=cells.get(id)
 if(!cell){cell={col,row,model:0,ref:0};cells.set(id,cell)}
 cell[side]++
 }
 }
 check(a,b,'model');check(b,a,'ref')
 return {total,miss,regions:[...cells.values()].sort((a,b)=>(b.model+b.ref)-(a.model+a.ref))}
}
function compareView(){
 const ref=reference
 if(!ref||paper||ref.slot.layer&&hidden.has(ref.slot.layer))return say('모델에서 참조 파일과 레이어를 먼저 켜세요')
 const scale=Math.min(1,1024/Math.max(W,H)),w=Math.max(1,Math.round(W*scale)),h=Math.max(1,Math.round(H*scale))
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h
 const ctx=canvas.getContext('2d',{willReadFrequently:true})
 const saved=[g,sel,ref.visible,ref.alpha,telemetry.submitted]
 let result
 try{
 indexRows();g=ctx;sel=-1;ref.visible=true;ref.alpha=1
 ctx.setTransform(w/W,0,0,h/H,0,0)
 const mask=()=>edgeMask(ctx.getImageData(0,0,w,h).data,w,h)
 paintLinked(ref);const comparison=mask()
 ctx.clearRect(0,0,W,H)
 drawDisplay((0-x)/k,(y-H)/k,(W-x)/k,y/k)
 const model=mask()
 if(!comparison.some(Boolean)||!model.some(Boolean))throw Error('두 파일의 선이 모두 보이도록 조정하세요')
 result=compareEdges(model,comparison,w,h)
 }catch(e){say('비교 실패 · '+e.message);return}
 finally{[g,sel,ref.visible,ref.alpha,telemetry.submitted]=saved;canvas.width=0}
 const {regions,total,miss}=result
 const locations=regions.map(({col,row,model,ref})=>{
 const a=world([W*col/6,H*(row+1)/6]),b=world([W*(col+1)/6,H*row/6])
 return {name:String.fromCharCode(65+col)+(row+1),model,ref,box:[...a,...b]}
 })
 const opts=locations.map(q=>q.name+' · '+(q.model+q.ref)+' px')
 const summary='현재 화면 · 불일치 경계 '+miss.toLocaleString()+' / '+total.toLocaleString()+' px'
 menu('참조 차이 '+regions.length+'구간',['CSV 저장',...opts],t=>{
 if(t==='CSV 저장'){
 const lines=[['구역','모델에만(px)','참조에만(px)','최소 X','최소 Y','최대 X','최대 Y'],...locations.map(q=>[q.name,q.model,q.ref,...q.box])]
 saveBytes('csv',new TextEncoder().encode('\uFEFF'+lines.map(row=>row.map(csvCell).join(',')).join('\r\n')))
 }else{
 const region=locations[opts.indexOf(t)]
 select('이동');reviewMark=region.box;autoFit=false;frameBox(region.box,.8);draw()
 say(region.name+' · 모델에만 '+region.model+' px · 참조에만 '+region.ref+' px · 이동 버튼으로 표시 해제')
 }
 },summary+'\n구역을 누르면 확대합니다. 정렬, 글꼴, 색상, 굵기 차이도 검출될 수 있습니다. 형상 오류율이나 실제 치수의 판정값이 아닙니다.')
 return result
}
function issueMenu(){
 const list=project.model.issues||[]
 const opts=list.map((q,i)=>(i+1)+' · '+q.title)
 menu('원본 확인 위치 '+list.length+'곳',opts,t=>{
 const {point,title}=list[opts.indexOf(t)]
 if(!point)return say(title+' · 원본에 위치 정보 없음')
 if(paper)changeSpace(null)
 select('이동');reviewMark=[...point,...point];autoFit=false
 k=Math.max(k,Math.min(W,H)*6/Math.max(1,extent[2]-extent[0],extent[3]-extent[1]))
 x=W/2-point[0]*k;y=H/2+point[1]*k;draw();say(title+' · 추정 위치 · 이동을 누르면 해제')
 },'모델의 변환 제외 객체, 누락 블록과 미연결 참조를 최대 200건까지 표시합니다. 해석기가 반환한 기준점 또는 삽입점입니다.')
}
function reviewOverlay(){
 if(!reviewMark)return
 const [u,v]=screen(reviewMark),[a,b]=screen(reviewMark.slice(2))
 g.save();g.lineWidth=2;g.strokeStyle='#ffaf49';g.setLineDash([6,4])
 if(u===a&&v===b){g.beginPath();g.arc(u,v,24,0,Math.PI*2);g.stroke()}
 else g.strokeRect(u,v,a-u,b-v)
 g.restore()
}
