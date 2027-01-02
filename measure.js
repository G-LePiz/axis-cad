const kinds=['거리','연속 길이','일괄 선','면적','벽체','좌표','호 길이','객체','각도','수평','수직','폐합 면적','직사각형 면적','자동 면적']
const snapKinds=['끝점','중점','중심','사분점','교차점','수직점','최근접','가상 교차','접점']
let enabled=new Set(['끝점','교차점','수직점']),snapName='',digits=3,records=[],active=null,batch=[],bookKey='',ratio=1,sourceUnit=0,storeError=false
const multiModes=['연속 길이','일괄 선','면적','벽체']
const hints={'직사각형 면적':'대각선 두 모서리를 선택하세요','자동 면적':'닫힌 직선 영역 안을 누르세요','거리':'두 점을 선택하세요','연속 길이':'점을 이어 찍고 완료','일괄 선':'선을 눌러 추가하거나 제외한 뒤 완료','면적':'꼭짓점을 찍고 완료 또는 첫 점 선택','벽체':'벽을 따라 찍고 완료 후 높이 입력','좌표':'위치를 선택하세요','호 길이':'시작점 → 호 위의 점 → 끝점','객체':'선·원·가져온 호 또는 폴리선을 선택하세요','각도':'꼭짓점 → 첫 방향 → 둘째 방향','수평':'두 점의 X 차이','수직':'두 점의 Y 차이','폐합 면적':'원 또는 닫힌 폴리선의 테두리를 누르세요'}
let showDecimals=false
try{showDecimals=localStorage.getItem('axisDecimals')==='1'}catch{}
function saveDecimalMode(){try{localStorage.setItem('axisDecimals',showDecimals?'1':'0')}catch{}}
const number=n=>Number(n.toFixed(showDecimals?digits:0))
function len(n){return !units?number(n)+' 도면 단위':meters?number(n*units/1000)+' m':number(n*units)+' mm'}
function areaText(a){return units?(a*units**2/1e6).toFixed(2)+' ㎡ · '+(a*units**2/1e6*.3025).toFixed(2)+' 평':number(a)+' 제곱 도면 단위'}
function describe(r){
 let parts=[]
 if(r.length!=null)parts.push(len(r.length))
 if(r.rect)parts.push(len(dist(r.points[0],r.points[1]))+' × '+len(dist(r.points[1],r.points[2])))
 if(r.area!=null)parts.push((r.minus?'− ':'')+areaText(r.area))
 if(r.perimeter!=null)parts.push('둘레 '+len(r.perimeter))
 if(r.angle!=null)parts.push(number(r.angle)+'°')
 if(r.radius!=null)parts.push('반지름 '+len(r.radius),'지름 '+len(2*r.radius))
 if(r.type==='좌표')parts.push('X '+number(r.points[0][0])+'  Y '+number(r.points[0][1]))
 if(r.height!=null)parts.push('순면적 '+netWall(r).toFixed(2)+' ㎡')
 if(units&&Number.isFinite(r.actualMM)&&r.length!=null)parts.push(deltaMM(r))
 if(r.similar)parts.push('같은 층·규격 '+r.similar+'개')
 if(r.layer)parts.push('레이어 '+r.layer)
 return parts.join(' · ')
}
const netWall=r=>r.length*units/1000*r.height-r.opening
function book(){return {records,dimensionStyle,lensSize,lensZoom,ratio,sourceUnit,digits,meters,snaps:[...enabled]}}
function keep(){
 if(dirty||!bookKey)scheduleDraft()
 storeError=false
 if(!bookKey){dirty=true;return}
 try{
 let data=JSON.stringify(book())
 if(window.Device){if(!Device.putBook(bookKey,data))throw Error()}
 else localStorage.setItem(bookKey,data)
 }catch{storeError=true;dirty=true;say('기록 저장 실패 · JSON 사본을 저장하세요')}
}
function resetBook(unit,key='',saved=null){
 resetAutoArea()
 measuredNow.length=measureFuture.length=0
 lensSize=162;lensZoom=3;bookKey=key;sourceUnit=unit;ratio=1;records=[];digits=3;meters=false;enabled=new Set(['끝점','교차점','수직점']);storeError=false
 let d=saved
 try{if(key){let v=window.Device?Device.getBook(key):localStorage.getItem(key);if(v)d=JSON.parse(v)}}catch{storeError=true}
 if(d&&Array.isArray(d.records)){
 records=d.records.filter(r=>r&&typeof r.name==='string'&&kinds.includes(r.type)&&Array.isArray(r.points)&&r.points.length&&r.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite))&&['length','area','radius','angle','perimeter','height','opening'].every(f=>r[f]==null||Number.isFinite(r[f]))&&(!r.segments||Array.isArray(r.segments)&&r.segments.every(Number.isFinite)))
 if(Number.isFinite(d.ratio)&&d.ratio>0)ratio=d.ratio
 if(Number.isFinite(d.sourceUnit)&&d.sourceUnit>=0)sourceUnit=d.sourceUnit
 if(Number.isInteger(d.digits)&&d.digits>=0&&d.digits<=6)digits=d.digits
 if([144,162,180].includes(d.lensSize))lensSize=d.lensSize
 if([3,4,5].includes(d.lensZoom))lensZoom=d.lensZoom
 meters=!!d.meters
 if(Array.isArray(d.snaps))enabled=new Set(d.snaps.filter(s=>snapKinds.includes(s)))
 }
 dimensionStyle=readDimStyle(d?.dimensionStyle)
 units=sourceUnit*ratio
}
async function fileKey(data){
 if(!globalThis.crypto?.subtle)return ''
 let hash=await crypto.subtle.digest('SHA-256',data)
 return 'cad'+Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
}
function snapPoint(p,origin,view=null){
 const scale=view?k*view.height/view.viewHeight:k,radius=magnet.radius/scale
 const frozen=view&&viewportFrozen(view)
 const reach=radius*(enabled.has('가상 교차')?3:1)
 let layerBias=0
 let best=Infinity,out=p,circles=[],lines=[],closest=null,closeD=radius
 snapName=''
 if(!radius)return p
 function offer(q,name){
 if(!enabled.has(name))return
 let d=dist(p,q)
 if(!(d<=radius))return
 if(view){
  const sheet=modelToSheet(view,q)
  if(!pointInView(view,sheet)||paper.views.some(v=>v!==view&&pointInView(v,sheet)))return
 }
 const aligned=origin&&magnet.axis==='자동'&&['거리','배치 거리'].includes(mode)&&Math.min(Math.abs(q[0]-origin[0]),Math.abs(q[1]-origin[1]))*scale<.25
 const score=d*scale+(d*scale<.01?-12:layerBias-(aligned?2:0))+({끝점:0,교차점:1,수직점:6,중점:8,중심:9,최근접:15}[name]??10)
 if(snapCollect){
  const prev=snapCollect.find(o=>Math.abs(o.q[0]-q[0])*scale<.25&&dist(o.q,q)*scale<.25)
  if(prev){if(score<prev.score)Object.assign(prev,{q,name,d,score})}
  else if(snapCollect.length<64)snapCollect.push({q,name,d,score})
  else if(score<snapCollect.at(-1).score){
   snapCollect[snapCollect.length-1]={q,name,d,score}
   snapCollect.sort((a,b)=>a.score-b.score)
  }
 }
 if(score<best){best=score;out=q;snapName=name}
 }
 const base=origin|| (correction?correction.r.points[correction.i?correction.i-1:1]:pts.at(-1)),seen=new Set()
 nearby(p,reach,(o,i)=>{
 if(o.text||o.invisible||hidden.has(o.l))return
 // Tiles can contain long, distant segments. Cull before testing block ancestry.
 if(o.q&&!o[arcPart]&&(p[0]<Math.min(o.p[0],o.q[0])-reach||p[0]>Math.max(o.p[0],o.q[0])+reach||
   p[1]<Math.min(o.p[1],o.q[1])-reach||p[1]>Math.max(o.p[1],o.q[1])+reach))return
 layerBias=/벽|wall|partition/i.test(o.l)?-3:/가구|치수|해치|furn|dim|hatch/i.test(o.l)?5:0
 if(view){
  if(frozen.has(currentScene.styles[o.s]?.handle))return
  for(let n=o.block;n!=null&&n>=0&&currentScene.instances[n];n=currentScene.instances[n].parent)
   if(frozen.has(currentScene.instances[n].layerHandle))return
 }
 const part=o[arcPart]
 if(part&&seen.has(part))return
 const curve=part&&wholeArc(rows,i)
 if(curve){
 seen.add(curve)
 offer(curve.parts[0].p,'끝점');offer(curve.parts.at(-1).q,'끝점')
 offer(add(curve.p,polar(curve.r,curve.start+curve.sweep/2)),'중점')
 o=curve
 }
 if(o.q){
 let v=sub(o.q,o.p),size=v[0]**2+v[1]**2
 if(!size)return
 let proj=a=>((a[0]-o.p[0])*v[0]+(a[1]-o.p[1])*v[1])/size
 let q=add(o.p,mul(v,Math.max(0,Math.min(1,proj(p))))),d=dist(q,p)
 if(d>3*radius)return
 if(d<radius){
 offer(o.p,'끝점');offer(o.q,'끝점');offer(mul(add(o.p,o.q),.5),'중점')
 if(base&&enabled.has('수직점')){let t=proj(base);if(t>=0&&t<=1)offer(add(o.p,mul(v,t)),'수직점')}
 if(d<closeD){closest=q;closeD=d}
 }
 if((enabled.has('교차점')&&d<radius)||enabled.has('가상 교차'))lines.push({a:o.p,v,d})
 }else if(o.r){
 offer(o.p,'중심')
 for(let q of anchors(o).slice(1))if(withinArc(curve,q))offer(q,'사분점')
 let q=add(o.p,polar(o.r,angle(sub(p,o.p)))),d=dist(q,p)
 if(enabled.has('교차점')&&d<=radius)circles.push({p:o.p,r:o.r,d,curve})
 if(base&&enabled.has('접점')){
 const distance=dist(base,o.p)
 if(distance>o.r){
 const dir=angle(sub(base,o.p)),diff=Math.acos(o.r/distance)
 for(const a of [dir-diff,dir+diff]){
 const hit=add(o.p,polar(o.r,a))
 if(withinArc(curve,hit))offer(hit,'접점')
 }
 }
 }
 if(base&&enabled.has('수직점')&&dist(base,o.p)>0){
 const radial=polar(o.r,angle(sub(base,o.p)))
 for(let z of [add(o.p,radial),sub(o.p,radial)])if(withinArc(curve,z))offer(z,'수직점')
 }
 if(d<closeD&&withinArc(curve,q)){closest=q;closeD=d}
 }
 })
 if(view&&enabled.has('끝점')){
  // Paper overlays are indexed separately. Accept only vertices in this viewport.
  layerBias=0
  const center=modelToSheet(view,p),r=magnet.radius/k
  const index=paperIndex()
  for(const tile of index.tiles){
   if(!intersects(tile.bb,center[0]-r,center[1]-r,center[0]+r,center[1]+r))continue
   for(const i of tile.indices){
    const o=index.rows[i]
    if(!o.q||o.text)continue
    const arc=o[arcPart]
    if((!arc||arc.parts[0]===o)&&dist(center,o.p)<=r)offer(sheetToModel(view,o.p),'끝점')
    if((!arc||arc.parts.at(-1)===o)&&dist(center,o.q)<=r)offer(sheetToModel(view,o.q),'끝점')
   }
  }
  if(showFills){
   layerBias=2
   for(const scene of [currentScene,paper]){
    const local=scene===paper?center:p,range=scene===paper?r:radius
    for(const f of scene.fills){
     if(!f.box||!intersects(f.box,local[0]-range,local[1]-range,local[0]+range,local[1]+range)||hidden.has(f.l)||f.invisible)continue
     if(scene!==paper&&frozen.has(scene.styles[f.s]?.handle))continue
     let blocked=false
     for(let n=f.block;n!=null&&n>=0&&scene.instances[n];n=scene.instances[n].parent){
      const parent=scene.instances[n]
      if(parent.invisible||hidden.has(parent.layer)||scene!==paper&&frozen.has(parent.layerHandle)){blocked=true;break}
     }
     if(blocked)continue
     const offerVertex=q=>{if(dist(local,q)<=range)offer(scene===paper?sheetToModel(view,q):q,'끝점')}
     if(f.loops)for(const ring of f.loops)for(const q of ring)offerVertex(q)
     const coords=f.snapVertices
     if(coords)for(let i=0;i<coords.length;i+=2)
      if(Math.abs(coords[i]-local[0])<=range)offerVertex([coords[i],coords[i+1]])
    }
   }
  }
 }
 layerBias=0
 if(!view&&enabled.has('중심'))for(let center of arcCenters)if(!hidden.has(center.l))offer(center.p,'중심')
 if(lines.length>32)lines=lines.sort((a,b)=>a.d-b.d).slice(0,32)
 for(let i=0;i<lines.length;i++)for(let j=0;j<i;j++){
 let {a,v}=lines[i],{a:b,v:w}=lines[j],den=cross(v,w)
 if(!den)continue
 let u=cross(sub(b,a),w)/den,t=cross(sub(b,a),v)/den
 offer(add(a,mul(v,u)),u>=0&&u<=1&&t>=0&&t<=1?'교차점':'가상 교차')
 }
 if(enabled.has('교차점')){
 circles.sort((a,b)=>a.d-b.d);circles.length=Math.min(circles.length,24)
 for(let i=0;i<circles.length;i++){
 let {p:c,r}=circles[i]
 for(let {a,v} of lines){
 const length=Math.hypot(...v),unit=mul(v,1/length),delta=sub(c,a)
 const along=delta[0]*unit[0]+delta[1]*unit[1],offset=cross(delta,unit)
 const h2=r*r-offset*offset
 if(h2<-1e-12*r*r)continue
 const h=Math.sqrt(Math.max(0,h2))
 for(let u of [along-h,along+h])if(u>=0&&u<=length){let hit=add(a,mul(unit,u));if(withinArc(circles[i].curve,hit))offer(hit,'교차점')}
 }
 for(let j=0;j<i;j++){
 const {p:b,r:s}=circles[j],d=dist(c,b)
 if(!d||d>r+s||d<Math.abs(r-s))continue
 const axis=mul(sub(b,c),1/d),along=(d*d+(r-s)*(r+s))/(2*d)
 const mid=add(c,mul(axis,along)),h=Math.sqrt(Math.max(0,r*r-along*along))
 const n=mul([-axis[1],axis[0]],h)
 for(let hit of [add(mid,n),sub(mid,n)])if(withinArc(circles[i].curve,hit)&&withinArc(circles[j].curve,hit))offer(hit,'교차점')
 }
 }
 }
 if((snapCollect||!snapName)&&closest)offer(closest,'최근접')
 return out
}
const segments=vs=>vs.slice(1).map((p,i)=>dist(p,vs[i]))
const sum=vs=>vs.reduce((a,b)=>a+b,0)
function polygon(vs){
 let a=vs[0],v=[...vs,a],area=0
 for(let i=0;i<vs.length;i++){
 let u=sub(v[i+1],v[i]);area+=cross(sub(v[i],a),sub(v[i+1],a))
 for(let j=0;j<i-1;j++){
 if(i===vs.length-1&&!j)continue
 let w=sub(v[j+1],v[j]),den=cross(u,w)
 if(!den){
 const z=sub(v[j],v[i])
 if(!cross(z,u)){
 const axis=Math.abs(u[0])>Math.abs(u[1])?0:1
 const lo=Math.max(Math.min(v[i][axis],v[i+1][axis]),Math.min(v[j][axis],v[j+1][axis]))
 const hi=Math.min(Math.max(v[i][axis],v[i+1][axis]),Math.max(v[j][axis],v[j+1][axis]))
 if(lo<=hi)return null
 }
 continue
 }
 let z=sub(v[j],v[i]),t=cross(z,w)/den,b=cross(z,u)/den
 if(t>=0&&t<=1&&b>=0&&b<=1)return null
 }}
 return area?{area:Math.abs(area)/2,perimeter:sum(segments(v)),closed:true}:null
}
function arcThrough(a,b,c){
 let u=sub(b,a),v=sub(c,a),d=2*cross(u,v)
 if(Math.abs(d)<1e-10)return null
 let m=dist(a,b)**2,n=dist(a,c)**2
 let center=add(a,[(m*v[1]-n*u[1])/d,(n*u[0]-m*v[0])/d]),radius=dist(center,a)
 let start=angle(sub(a,center)),tau=2*Math.PI,sweep=(angle(sub(c,center))-start+tau)%tau
 if(d<0)sweep-=tau
 return {length:Math.abs(sweep)*radius,radius,points:Array.from({length:65},(_,i)=>add(center,polar(radius,start+sweep*i/64)))}
}
const measuredNow=[],measureFuture=[]
function stepMeasure(redo){
 resetAutoArea()
 if(!kinds.includes(mode))return
 const entry=measureFuture.at(-1)
 if(redo){
  if(!entry)return
  measureFuture.pop()
  if(entry.record){
   records.push(entry.record)
   measuredNow.push(entry.record)
   active=entry.record
  }else (entry.line?batch:pts).push(entry.value)
 }else if(pts.length||batch.length){
  measureFuture.push({line:!!batch.length,value:batch.length?batch.pop():pts.pop()})
 }else{
  const r=measuredNow.pop()
  if(!r)return
  traceMeasure(r,true)
  records.splice(records.indexOf(r),1)
  measureFuture.push({record:r})
  active=null
 }
 dimAdjust=false;snapChoices=[];hover=null
 if(mode==='연속 길이')updateChainLayout()
 draw();keep()
 if(redo&&entry.record)traceMeasure(entry.record)
 measureNotice(redo?'다시 실행':'되돌리기')
 say((redo?'다시 실행':'되돌리기')+' · 측정 기록 '+records.length+'개')
}
function record(data){
 let r={type:mode,name:mode+' '+(records.length+1),note:'',pin:false,points:pts.slice(),...data}
 if(r.area!=null||r.height)r.areaUnit??=1/k
 if(r.type==='연속 길이'&&chainLayout)r.dimLayout={...chainLayout,segments:chainLayout.segments.slice(0,r.points.length-1)}
 else if(linearModes.includes(r.type))captureDimensionLayout(r)
 r.pin=true;measureFuture.length=0;measuredNow.push(r)
 records.push(r);select(mode,false);active=r
 offerAutoArea(r,null)
 draw();say(mode+' '+describe(r));keep();traceMeasure(r);measureNotice(describe(r))
}
function pickObject(raw){
 let i=near(raw,false),o=rows[i]
 if(!o||o.text)return say('도형의 선 위를 누르세요')
 if(mode==='일괄 선'){
 if(!o.q)return say('선분만 선택할 수 있습니다')
 measureFuture.length=0
 batch=batch.includes(i)?batch.filter(n=>n!==i):[...batch,i]
 return progress()
 }
 let data={layer:o.l}
 if(o.r){
 Object.assign(data,{points:[o.p],radius:o.r,circle:true,area:Math.PI*o.r**2,perimeter:2*Math.PI*o.r})
 }else{
 let group=[o]
 if(o.group!=null){
 let all=rows.filter(z=>z.group===o.group)
 if(all.length===o.count&&all.every((z,j)=>z.q&&(!j||dist(z.p,all[j-1].q)<1e-6)))group=all
 }
 let v=[group[0].p,...group.map(z=>z.q)]
 let closed=v.length>3&&dist(v[0],v.at(-1))<1e-7
 if(mode==='폐합 면적'&&!closed)return say('닫힌 폴리선 또는 원을 선택하세요')
 data.points=v
 data.length=sum(group.map(z=>z.arcLen||dist(z.p,z.q)))
 if(closed){
 let props=polygon(v.slice(0,-1))
 if(!props)return say('경계가 교차하거나 면적이 없습니다')
 const poly=group[0].sourcePoly
 if(poly?.closed&&poly.parts.length===group.length&&poly.parts.every((z,i)=>z===group[i])&&poly.vertices.some(v=>v.bulge))props.area=exactBulgeArea(poly)
 Object.assign(data,props,{perimeter:data.length});delete data.length
 data.points=v.slice(0,-1)
 }
 if(o.arcRadius&&group.every(z=>z.arcRadius===o.arcRadius))data.radius=o.arcRadius
 }
 if(o.r||o.group==null)data.similar=rows.filter(z=>z.l===o.l&&(o.r?Math.abs(z.r-o.r)<1e-7:z.q&&z.group==null&&Math.abs(dist(z.p,z.q)-data.length)<1e-7)).length
 record(data)
}
function progress(){
 let count=mode==='일괄 선'?batch.length:pts.length
 let total=mode==='일괄 선'?sum(batch.map(i=>dist(rows[i].p,rows[i].q))):sum(segments(pts))
 draw();say(mode+' · '+count+(mode==='일괄 선'?'개':'점')+(total?' · '+len(total):'')+' · 완료로 기록')
}
function finishMeasure(){
 if(mode==='일괄 선'){
 if(!batch.length)return say('선분을 선택하세요')
 let list=batch.map(i=>rows[i])
 return record({points:list.flatMap(z=>[z.p,z.q]),segments:list.map(z=>dist(z.p,z.q)),length:sum(list.map(z=>dist(z.p,z.q))),pairs:true})
 }
 if(mode==='면적'){
 let data=pts.length>=3&&polygon(pts)
 if(!data)return say('교차하지 않는 꼭짓점을 3개 이상 지정하세요')
 return record(data)
 }
 if(pts.length<2)return say('점을 2개 이상 선택하세요')
 let parts=segments(pts),r={length:sum(parts),segments:parts}
 if(mode==='벽체'){
 if(!units)return say('측정 → 축척에서 먼저 단위를 설정하세요')
 let h=prompt('벽 높이 (m)','2.7');if(h===null)return
 let opening=prompt('제외할 문·창 면적 합계 (㎡) · 규격별 차감은 0 입력 후 벽체 내역','0');if(opening===null)return
 r.height=Number(h);r.opening=Number(opening)
 if(!Number.isFinite(r.height)||r.height<=0||!Number.isFinite(r.opening)||r.opening<0||netWall(r)<0)return say('높이와 개구부 면적을 확인하세요')
 }
 record(r)
}
function measureTap(raw,p,exact,choices){
 if(areaDraft)resetAutoArea()
 active=null;dimAdjust=false
 snapChoices=linearModes.includes(mode)&&!exact?(choices||collectSnaps(raw)):[]
 if(mode==='자동 면적')return findRoom(raw)
 if(mode==='직사각형 면적'&&pts.length){
 const a=pts[0]
 if(a[0]===p[0]||a[1]===p[1])return say('가로와 세로가 모두 필요합니다')
 return saveRoom([a,[p[0],a[1]],p,[a[0],p[1]]],true)
 }
 if(['일괄 선','객체','폐합 면적'].includes(mode))return pickObject(raw)
 if(mode==='면적'&&pts.length>=3&&(exact?dist(p,pts[0])===0:dist(raw,pts[0])*k<16))return finishMeasure()
 if(pts.length&&!dist(pts.at(-1),p))return say('서로 다른 점을 선택하세요')
 measureFuture.length=0
 pts.push(p)
 if(mode==='연속 길이')updateChainLayout()
 if(mode==='좌표')return record({})
 if(multiModes.includes(mode))return progress()
 if(pts.length<2||(['각도','호 길이'].includes(mode)&&pts.length<3)){draw();return say(mode+' · '+pts.length+'점 선택 · '+hints[mode])}
 let [a,b,c]=pts
 if(mode==='각도')return record({angle:Math.acos(Math.cos(angle(sub(b,a))-angle(sub(c,a))))*180/Math.PI})
 if(mode==='호 길이'){
 let arc=arcThrough(a,b,c)
 if(!arc){pts.pop();return say('일직선이 아닌 세 점을 지정하세요')}
 return record(arc)
 }
 if(mode==='수평')pts[1]=[b[0],a[1]]
 if(mode==='수직')pts[1]=[a[0],b[1]]
 record({length:dist(...pts)})
}
function measureMenu(){
 const options=[...kinds.slice(0,4),'직사각형 면적','자동 면적','거리점 조정','치수선 정렬','공간 관리','치수로 면적',autoAreaLabel(),'물량 산출',...kinds.slice(4,-2),'축척','정밀도','스냅','결과 목록','통계','CSV 저장','블록 수량','돋보기','벽체 내역','치수 표시','치수 DXF']
 menu('측정 도구',options,t=>{
 if(t==='거리점 조정')return distancePicker()
 if(t==='치수선 정렬')return alignMenu()
 if(t==='공간 관리')return roomManager()
 if(paper&&dispatchSheetTool(t))return
 if(t===autoAreaLabel())return toggleAutoArea()
 if(t==='치수로 면적')return pairRoom()
 if(t==='물량 산출')return takeoff()
 if(kinds.includes(t)){select(t);return}
 if(t==='치수 표시')return dimSettings()
 if(t==='치수 DXF')return menu('치수만 DXF 저장',['전체 거리 기록','고정 기록만'],v=>dimExport(v==='고정 기록만'?records.filter(r=>r.pin):records),'거리·수평·수직·연속 길이를 원래 도면 좌표에 정렬 치수로 저장합니다. 배경 도형은 포함하지 않습니다.')
 if(t==='블록 수량')return inventoryMenu()
 if(t==='돋보기')return menu('돋보기',['기본 162','작게 144','크게 180','3배','4배','5배'],choice=>{
  if(choice.endsWith('배'))lensZoom=parseInt(choice)
  else lensSize=Number(choice.split(' ')[1])
  keep();say('돋보기 '+lensSize+' · '+lensZoom+'배')
 },'크기 '+lensSize+' · 확대 '+lensZoom+'배 · 좁은 화면에서는 크기가 자동 조절됩니다.')
 if(t==='벽체 내역'){
 const walls=records.filter(r=>r.height)
 if(!walls.length)return say('벽체 측정 후 개구부 규격을 입력하세요')
 const names=walls.map((r,i)=>(i+1)+'. '+r.name+' · '+netWall(r).toFixed(2)+' ㎡')
 return menu('문·창 자동 차감',names,t=>enterOpenings(walls[names.indexOf(t)]),'벽체를 선택하고 문·창 규격을 입력하세요. 기존 차감값을 대체합니다.')
 }
 if(t==='스냅')return snapMenu()
 if(t==='축척')return scaleMenu()
 if(t==='정밀도')return menu('소수 자릿수',Array.from({length:7},(_,i)=>i+'자리'),v=>{digits=+v[0];showDecimals=digits>0;saveDecimalMode();refresh()})
 if(t==='CSV 저장')return exportLog()
 if(t==='통계')return stats()
 listResults()
 },(paper?paper.name+' · 같은 뷰에서 측정 · 기록 '+paperMarks.length+'개':(units?'1 도면 단위 = '+fmt(units)+' mm':'단위 미지정 · 축척에서 보정')+'  ·  기록 '+records.length+'개'))
 panel.classList.add('measure');Array.from(items.children).forEach((el,i)=>addGlyph(el,i<4?i:i<12?glyphs.length-12+i:i-8))
 groupMeasureMenu()
}
// Six everyday tools first. Everything else stays one tap away, grouped by job.
const basicMeasures=['거리','연속 길이','면적','자동 면적','각도','결과 목록']
function groupMeasureMenu(){
 const buttons=new Map(Array.from(items.children,b=>[b.textContent,b]))
 const grid=(names,minor)=>{
  const box=document.createElement('div');box.className='measureGroup'
  for(const name of names){
   const b=buttons.get(name);if(!b)continue
   if(minor)b.classList.add('minor')
   box.append(b);buttons.delete(name)
  }
  return box
 }
 const basic=grid(basicMeasures)
 basic.firstChild.classList.add('primary')
 const rest=document.createElement('div');rest.id='measureRest'
 for(const [title,names] of [
  ['길이 · 위치',['일괄 선','수평','수직','호 길이','벽체','객체','좌표']],
  ['면적 · 물량',['직사각형 면적','폐합 면적','치수로 면적',autoAreaLabel(),'공간 관리','물량 산출']],
  ['수정 · 관리',['거리점 조정','치수선 정렬','치수 표시','벽체 내역','블록 수량','통계']],
  ['내보내기',['CSV 저장','치수 DXF']],
  ['설정',['축척','정밀도','스냅','돋보기']]]){
  const head=document.createElement('h4');head.textContent=title
  rest.append(head,grid(names,true))
 }
 // A tool added later without a group must not disappear from the menu.
 if(buttons.size)rest.append(grid([...buttons.keys()],true))
 const more=document.createElement('button');more.id='measureMore'
 const show=()=>{
  rest.hidden=!deskState.allTools
  more.textContent=deskState.allTools?'간단히 보기':'더보기 · 도구 '+rest.querySelectorAll('button').length+'개'
  more.setAttribute('aria-expanded',!rest.hidden)
 }
 more.onclick=()=>{deskState.allTools=!deskState.allTools;applyDesk();show()}
 show()
 items.replaceChildren(basic,more,rest)
}
function refresh(){draw();if(active)say(active.type+' '+describe(active));else say(units?'1 도면 단위 = '+fmt(units)+' mm':'도면 단위 사용');keep()}
function scaleMenu(){
 menu('축척 및 단위',['mm','cm','m','두 점 거리 보정','표시 단위 전환','배율 입력'],t=>{
 let u=sourceUnit,f=ratio
 if(t==='표시 단위 전환'){if(!units)return say('먼저 단위를 지정하세요');meters=!meters;return refresh()}
 if(t==='두 점 거리 보정'){
 let r=records.slice().reverse().find(r=>r.type==='거리'&&r.length>0)
 if(!r)return say('거리로 기준 구간을 측정한 뒤 다시 선택하세요')
 let n=Number(prompt('최근 거리 «'+r.name+'» 의 실제 길이 (mm)'))
 if(!Number.isFinite(n)||n<=0)return
 u=u||1;f=n/(u*r.length)
 }else if(t==='배율 입력'){
 if(!u)return say('먼저 단위를 지정하세요')
 f=Number(prompt('실제 길이 배율 (1:1 도면은 1)',String(f)))
 }else{u={mm:1,cm:10,m:1000}[t];f=1}
 if(!(u*f>0)||!Number.isFinite(u*f))return say('유효한 배율을 입력하세요')
 if(records.some(r=>r.height&&r.length*u*f*r.height/1000<r.opening))return say('벽체 개구부가 전체 면적보다 커집니다')
 if(records.length&&!confirm('기존 측정 기록도 새 축척으로 다시 계산합니다. 적용할까요?'))return
 sourceUnit=u;ratio=f;units=u*f;refresh();window.dispatchEvent(new Event('axis-plan-change'))
 },'현재 배율 '+fmt(ratio)+' · '+(units?'1 단위 = '+fmt(units)+' mm':'단위 미지정')+' · 좌표는 원본 좌표계로 표시합니다.')
}
function snapMenu(){
 let names=snapKinds.map(s=>(enabled.has(s)?'✓ ':'○ ')+s)
 const opts=['자석 강도 · '+(magnet.radius?magnet.radius+' dp':'OFF'),'직교 보정 · '+magnet.axis,'밀집 후보 선택 · '+(magnet.ask?'ON':'OFF'),'건축 기본값',...names]
 menu('스냅 설정',opts,t=>{
 const i=opts.indexOf(t)
 if(i===0)return menu('자석 강도',['OFF','약하게 12','보통 24','강하게 36','매우 강하게 48'],v=>setMagnet({radius:Number(v.split(' ').at(-1))||0}))
 if(i===1)return menu('거리 직교 보정',['자유','자동','수평','수직'],axis=>setMagnet({axis}),'자동은 스냅되지 않은 점을 5° 이내에서 축에 맞춥니다. 꼭짓점은 원래 좌표를 유지합니다.')
 if(i===2)return setMagnet({ask:!magnet.ask})
 if(i===3){enabled=new Set(['끝점','교차점','수직점']);keep();return setMagnet({radius:24,axis:'자동',ask:false})}
 const n=snapKinds[i-4]
 if(enabled.has(n))enabled.delete(n);else enabled.add(n)
 keep();snapMenu()
 },'끝점과 교차점을 우선합니다. 밀집 후보 선택을 켜면 가까운 점을 목록에서 고를 수 있습니다.')
}
function listResults(){
 menu('측정 기록 · '+records.length,['통계','CSV 저장'],t=>t==='통계'?stats():exportLog(),!records.length?'아직 측정한 값이 없습니다.':bookKey&&!storeError?'같은 파일을 열면 기록이 복원됩니다.':'기록 보관은 JSON 사본 저장을 이용하세요.')
 for(let r of [...records].reverse()){
 let el=document.createElement('button');el.className='entry';el.textContent=(r.pin?'◆ ':'')+r.name+'\n'+describe(r);el.onclick=()=>recordMenu(r);items.append(el)
 }
}
function recordMenu(r){
 let options=['위치 보기',...(editableKinds.includes(r.type)?['측정점 수정']:[]),...(r.height?['문·창 차감']:[]),r.pin?'고정 해제':'도면에 고정','이름 변경','메모',...(linearModes.includes(r.type)?['스냅 후보','실측 비교','치수선 자동 배치','치수 DXF']:[]),...(r.area!=null?['물량 산출','영역 색상',r.minus?'면적 더하기':'면적 빼기']:[]),'목록','삭제']
 menu(r.name,options,t=>{
 if(t==='물량 산출')return takeoff()
 if(t==='영역 색상')return menu('영역 색상',Object.keys(roomColors),v=>{r.tint=v;refresh();keep()})
 if(t==='목록')return listResults()
 if(t==='스냅 후보')return resultSnaps(r)
 if(t==='실측 비교')return compareActual(r)
 if(t==='치수 DXF')return dimExport([r])
 if(t==='치수선 자동 배치'){select('이동',false);delete r.axisLane;delete r.offsets;captureDimensionLayout(r);active=r;return refresh()}
 if(t==='측정점 수정')return pointMenu(r)
 if(t==='문·창 차감')return enterOpenings(r)
 if(t==='위치 보기'){
 select('이동');active=r;autoFit=false
 let b=bounds(),rad=r.circle?r.radius:0
 for(let [a,y] of r.points)grow(b,a-rad,y-rad,a+rad,y+rad)
 if(b[0]!==b[2]||b[1]!==b[3])k=.7*Math.min(W/(b[2]-b[0]||1),H/(b[3]-b[1]||1))
 x=W/2-(b[0]+b[2])*k/2;y=H/2+(b[1]+b[3])*k/2
 draw();return say(describe(r))}
 if(t==='삭제')return ask('측정 기록을 삭제할까요?',r.name+' 기록을 지워요.','삭제',true).then(ok=>{
  if(ok){if(measuredNow.includes(r))measuredNow.splice(measuredNow.indexOf(r),1);records=records.filter(o=>o!==r);if(active===r){active=null};refresh();keep()}
  listResults()
 })
 if(t==='이름 변경')r.name=prompt('측정 이름',r.name)?.trim()||r.name
 else if(t==='메모')r.note=prompt('메모',r.note)??r.note
 else if(t.startsWith('면적')){r.omit=false;r.minus=!r.minus}
 else r.pin=!r.pin
 refresh();keep();listResults()
 },[describe(r),r.height?'높이 '+r.height+' m · 개구부 '+r.opening+' ㎡':'',r.segments?.map((n,i)=>(i+1)+'구간 '+len(n)).join(' / '),openingLabel(r),r.note].filter(Boolean).join('\n'))
}
function stats(){
 let lengths=records.filter(r=>r.length!=null&&!r.height).map(r=>r.length)
 let lines=['총 '+records.length+'개','길이 합계 '+len(sum(lengths))]
 if(lengths.length)lines.push('평균 '+len(sum(lengths)/lengths.length)+' · 최소 '+len(Math.min(...lengths))+' · 최대 '+len(Math.max(...lengths)))
 lines.push('순면적 '+areaText(sum(records.map(r=>r.omit?0:(r.area||0)*(r.minus?-1:1)))),'둘레 합계 '+len(sum(records.map(r=>r.omit?0:r.perimeter||0))),'벽체 길이 '+len(sum(records.filter(r=>r.height).map(r=>r.length))),'벽체 순면적 '+number(sum(records.filter(r=>r.height).map(netWall)))+' ㎡')
 for(let kind of kinds){let n=records.filter(r=>r.type===kind).length;if(n)lines.push(kind+'   '+n+'개')}
 menu('측정 통계',['목록','CSV 저장'],t=>t==='목록'?listResults():exportLog(),lines.join('\n'))
}
 function csvCell(v){
 let s=String(v??'');if(typeof v==='string'&&/^\s*[=+@-]/.test(s))s="'"+s
 return '"'+s.replace(/"/g,'""')+'"'
 }
function openingLabel(r){
 return Array.isArray(r.openings)?r.openings.filter(Array.isArray).map(a=>a.join('×')).join(' / '):''
}
function csvText(list=records){
 const number=n=>Number(n.toFixed(digits))
 let header=['번호','도구','명칭','길이','둘레','면적(부호 포함)','길이 단위','면적 단위','평','각도','반지름','높이(m)','개구부(㎡)','벽체 순면적(㎡)','X(원본)','Y(원본)','레이어','구간별 길이','메모','mm/도면단위','같은 레이어·규격 수','개구부 규격(mm × mm × 개)','벽체 총면적(㎡)','실측(mm)','실측 − 설계(mm)']
 let L=n=>n==null?'':number(n*(units||1)/(units&&meters?1000:1))
 let data=list.map((r,i)=>{
 let a=r.area==null?null:r.area*(r.minus?-1:1)*(units?units**2/1e6:1)
 return [i+1,r.type,r.name,L(r.length),L(r.perimeter),a==null?'':number(a),units?(meters?'m':'mm'):'도면 단위',units?'㎡':'제곱 도면 단위',units&&a!=null?number(a*.3025):'',r.angle==null?'':number(r.angle),L(r.radius),r.height,r.opening,r.height?number(netWall(r)):'',...r.points[0],r.layer,r.segments?.map(L).join(' / '),r.note,units||'',r.similar,openingLabel(r),r.height?number(r.length*units*r.height/1000):'',r.actualMM,units&&Number.isFinite(r.actualMM)?fmt(r.actualMM-r.length*units):'']
 })
 return '\uFEFF'+[header,...data].map(row=>row.map(csvCell).join(',')).join('\r\n')
}
function exportLog(){
 if(!records.length)return say('먼저 측정값을 기록하세요')
 saveBytes('csv',new TextEncoder().encode(csvText()))
}
function guidePath(vs,closed,pairs){
 g.beginPath()
 vs.forEach((q,i)=>{let [a,b]=screen(q);if(!i||pairs&&i%2===0)g.moveTo(a,b);else g.lineTo(a,b)})
 if(closed)g.closePath()
}
function badge(str,q){
 let [a,b]=screen(q)
 if(a<0||b<0||a>W||b>H)return
 g.font='bold 12px system-ui'
 const lines=g.measureText(str).width+16>W?str.split(' · '):[str]
 const w=Math.min(W-2,Math.max(...lines.map(t=>g.measureText(t).width))+14),h=18*lines.length+6
 const left=Math.max(1,Math.min(W-w-1,a-w/2)),top=Math.max(2,Math.min(H-h-2,b-h-8))
 g.fillStyle='#0b413f';g.fillRect(left,top,w,h);g.fillStyle='#a3ffec'
 lines.forEach((t,i)=>g.fillText(t,left+7,top+16+i*18,Math.max(1,w-14)))
}
function measureOverlay(){
 measureSteps.hidden=!kinds.includes(mode)||!!paper
 measureUndo.disabled=!(pts.length||batch.length||measuredNow.length)
 measureRedo.disabled=!measureFuture.length
 let occupied
 const pairs=rectanglePairs(records,false)
 dimGrips=[];dimButtons();quantityMarks()
 g.save();g.lineWidth=2;g.strokeStyle='#57f4d2'
 for(let r of records){
 if(!(r.pin||r===active))continue
 if(pairs.has(r)&&!r.rect&&!Number.isFinite(r.offsets?.[0])&&!(dimAdjust&&r===active)){dimensionLocations.set(r,outsideSide(r.points[0],r.points[1],pairs.get(r)));continue}
 if(linearModes.includes(r.type)&&r.points.length>=2){renderDimensions(r,dimensionStyle.screen?(occupied??=dimensionObstacles()):null);continue}
 let v=r.points
 if(r.circle){g.beginPath();g.arc(...screen(v[0]),r.radius*k,0,2*Math.PI)}
 else if(r.angle!=null)guidePath([v[1],v[0],v[2]])
 else guidePath(v,r.closed,r.pairs)
 if(r.area!=null){g.save();const color=roomColor(r);g.fillStyle=color+'33';g.fill();g.strokeStyle=color;g.stroke();g.restore();roomLabels(r,pairs.has(r));continue}
 g.stroke()
 let center=mul(v.reduce((a,b)=>add(a,b),[0,0]),1/v.length)
 if(r.type==='좌표'){g.fillStyle='#56f4d3';g.fillRect(...sub(screen(center),[3,3]),6,6)}
 if(r.height)areaBadge(netWall(r).toFixed(2)+' ㎡',center,areaLabelUnit(r.areaUnit,v))
 else badge(describe(r).split(' · ')[0],center)
 }
 if(mode==='일괄 선')for(let i of batch){let o=rows[i];guidePath([o.p,o.q]);g.stroke();badge(len(dist(o.p,o.q)),mul(add(o.p,o.q),.5))}
 if(mode==='면적'&&pts.length>=3){guidePath(pts,true);g.fillStyle='#47e4c632';g.fill();const live=pts.length<=300&&polygon(pts);if(live)badge(areaText(live.area),pts.at(-1))}
 if(mode==='연속 길이'&&pts.length>1)renderDimensions({points:pts,dimLayout:chainLayout},dimensionStyle.screen?(occupied??=dimensionObstacles()):null)
 if(mode==='벽체')segments(pts).forEach((v,i)=>badge(len(v),mul(add(pts[i],pts[i+1]),.5)))
 if(correction){
 const v=correction.r.points
 badge('수정 '+(correction.i+1),v[correction.i])
 }
 g.restore()
}
const glyphs=[
'M3 12h18M3 7v10M21 7v10M7 9l-3 3 3 3M17 9l3 3-3 3',
'M3 17L9 6l6 10 6-9M2 16h2v2H2zM8 5h2v2H8zM14 15h2v2h-2zM20 6h2v2h-2z',
'M3 5h18M3 11h11M3 17h7M16 17h6m-3-3v6',
'M3 8l12-5 6 6v11H3zM4 14l9-9M6 20L19 7M13 20l8-8',
'M3 7l14-4v14L3 21zM7 6v14M21 4v13m-2-11 2-2 2 2m-4 9 2 2 2-2',
'M12 2v6m0 8v6M2 12h6m8 0h6M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M11 12h2',
'M3 19A16 16 0 0 1 19 3M3 19h16V3M2 18h2v2H2zM18 2h2v2h-2z',
'M3 3h12v12H3zM21 15a6 6 0 1 1-12 0 6 6 0 1 1 12 0',
'M21 19H3L15 4M11 9a13 13 0 0 1 5 10',
'M2 12h20M6 8l-4 4 4 4M18 8l4 4-4 4',
'M12 2v20M8 6l4-4 4 4M8 18l4 4 4-4',
'M4 4h16v16H4zM8 12l3 3 5-6',
'M3 16L16 3l5 5L8 21zM8 11l3 3M12 7l2 2M15 4l3 3',
'M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4M9 16v4',
'M4 4v9a8 8 0 0 0 16 0V4h-5v9a3 3 0 0 1-6 0V4zM4 8h5m6 0h5',
'M3 5h2M9 5h12M3 12h2M9 12h12M3 19h2M9 19h12',
'M4 20V9h3v11zM11 20V4h3v16zM18 20v-7h3v7z',
'M12 2v13m-5-5 5 5 5-5M4 16v5h16v-5']
glyphs.push('M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 17h7m-3-3v7','M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6M7 10h6M10 7v6','M3 21V4h18v17M8 21V9h8v12M3 21h18')
glyphs.push('M3 4v16M21 4v16M2 16h20M1 18l4-4m14 4 4-4M9 9h6','M4 3h11l5 5v13H4zM14 3v6h6M12 11v7m-3-3 3 3 3-3')
// 직사각형 · 자동 면적 · 거리점 · 치수선 정렬 · 공간 · 치수로 면적 · 가로×세로 · 물량
glyphs.push('M4 6h16v12H4zM2 4h4v4H2zM18 16h4v4h-4z','M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5M12 7l1.5 3.5L17 12l-3.5 1.5L12 17l-1.5-3.5L7 12l3.5-1.5z','M3 18h18M3 15v6M21 15v6M12 3v11M9 6l3-3 3 3M9 11l3 3 3-3','M4 2v20M8 7h13M8 5v4m13-4v4M8 17h8m-8-2v4m8-4v4','M3 3h18v18H3zM12 3v18M3 12h9m0 3h9','M9 3h12v12H9zM9 20h12M9 18v4m12-4v4M4 3v12M2 3h4m-4 12h4','M4 4l6 6m0-6-6 6M15 3v8M3 18h18M6 15l-3 3 3 3m12-6 3 3-3 3','M5 2h14v20H5zM8 6h8M8 11h1m3 0h1m3 0h.5M8 15h1m3 0h1m3 0h.5M8 18h5m3 0h.5')
function addGlyph(el,i){
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path')
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');path.setAttribute('d',glyphs[i]);svg.append(path);el.prepend(svg)
}

// Animate one lightweight stroke, never a second copy of the model canvas.
const dimensionLocations=new WeakMap()
function traceMeasure(r,undoing=false){
 if(!r||!deskState.motion||matchMedia('(prefers-reduced-motion: reduce)').matches)return
 const mid=dimensionLocations.get(r)
 if(!mid||!r.pin)return
 const i=r.points.length-1
 const f=dimensionFrame(r.points[i-1],r.points[i])
 if(!f||f.span>3*Math.max(W,H))return
 const line=document.createElement('div')
 line.className='measureTrace'
 line.style.cssText='position:absolute;pointer-events:none;height:2px;left:'+(mid[0]-f.span/2)+'px;top:'+(mid[1]-1)+'px;width:'+f.span+'px;background:'+dimensionStyle.color
 stage.append(line)
 const rot='rotate('+angle(f.u)+'rad)'
 const animation=line.animate([{opacity:0,transform:rot+' scaleX(.04)'},{opacity:1,transform:rot}],{duration:undoing?140:190,direction:undoing?'reverse':'normal',easing:'ease-out'})
 animation.onfinish=animation.oncancel=()=>line.remove()
}

const roomColors={'민트':'#47e4c6','하늘':'#60bcff','노랑':'#ffcb51','보라':'#cb97ff'}
function roomColor(r){return r.minus?'#ff7765':roomColors[r.tint]||roomColors.민트}
// Stored in the drawing space used by screen(). Legacy records derive a
// deterministic size from their footprint, independent of the opening zoom.
function areaLabelUnit(saved,points,radius=0){
 if(Number.isFinite(saved)&&saved>0)return saved
 const box=bounds()
 for(const [x,y] of points)grow(box,x,y,x,y)
 return Math.max(box[2]-box[0],box[3]-box[1],2*radius)/320||1
}
function areaBadge(text,point,unit){
 const scale=dimensionStyle.screen?1:k*unit
 if(!(scale>0&&Number.isFinite(scale)))return
 const [x,y]=screen(point)
 g.save()
 g.font='bold 12px system-ui'
 const w=g.measureText(text).width+14
 if(x+w*scale/2>=0&&x-w*scale/2<=W&&y-8*scale>=0&&y-32*scale<=H){
  g.translate(x,y);g.scale(scale,scale)
  g.textAlign='center';g.textBaseline='middle'
  g.fillStyle='#0b413f';g.fillRect(-w/2,-32,w,24)
  g.fillStyle='#a3ffec';g.fillText(text,0,-20)
 }
 g.restore()
}
function roomLabels(r,paired){
 const v=r.points
 let c=mul(v.reduce((a,b)=>add(a,b),[0,0]),1/v.length)
 if(!r.circle&&!roomContains(v,c)){
  const xs=[]
  for(let i=0;i<v.length;i++){
   const [a,b]=v[i],[d,e]=v[(i+1)%v.length]
   if((b>c[1])!==(e>c[1]))xs.push(a+(d-a)*(c[1]-b)/(e-b))
  }
  xs.sort((a,b)=>a-b)
  for(let i=0,w=0;i+1<xs.length;i+=2)if(xs[i+1]-xs[i]>w){w=xs[i+1]-xs[i];c[0]=xs[i]+w/2}
 }
 const unit=areaLabelUnit(r.areaUnit,v,r.radius)
 areaBadge((r.minus?'− ':'')+areaText(r.area),c,unit)
 if(r.rect&&v.length===4)rectangleSides(v,v,unit,paired)
}
// Match the two source distances by projected endpoints, including old saved rooms.
// Keep their actual lengths and manual adjustments, without duplicating the lines.
function rectanglePairs(list,sheet){
 const pairs=new Map()
 function link(room,a,b,first,second){
  if(!first||!second||!a||!b)return
  const found=[]
  for(const item of [first,second]){
   if(sheet?(item.id!==room.id||item.rect||item.path):(!['거리','수평','수직'].includes(item.type)||!(item.pin||item===active)))return
   const [p,q]=sheet?[item.a,item.b]:item.points
   if(!p||!q)return
   const axis=Math.abs(p[0]-q[0])>Math.abs(p[1]-q[1])?0:1,t=1-axis
   if(Math.abs(p[t]-q[t])>Math.abs(p[axis]-q[axis])*.09)return
   if(Math.min(p[axis],q[axis])!==Math.min(a[axis],b[axis])||Math.max(p[axis],q[axis])!==Math.max(a[axis],b[axis]))return
   const m=(p[t]+q[t])/2,gap=.15*Math.min(Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1]))
   if(m<Math.min(a[t],b[t])-gap||m>Math.max(a[t],b[t])+gap)return
   found.push({item,axis})
  }
  if(found[0].axis===found[1].axis)return
  const view=sheet&&paper.views.find(v=>v.viewportId===room.id)
  if(sheet&&!view)return
  const corners=[a,[b[0],a[1]],b,[a[0],b[1]]].map(q=>view?modelToSheet(view,q):q)
  const unit=areaLabelUnit(room.areaUnit,corners)
  pairs.set(room,true)
  for(const {item} of found)pairs.set(item,{corners,unit})
 }
 list.forEach((r,i)=>{
  if(r.rect&&(sheet||r.pin||r===active))link(r,sheet?r.a:r.points[0],sheet?r.b:r.points[2],list[i-2],list[i-1])
 })
 if(areaDraft&&!!areaDraft.view===sheet&&validAutoArea())link({id:areaDraft.view?.viewportId,areaUnit:areaDraft.areaUnit},areaDraft.points[0],areaDraft.points[2],areaDraft.prior,areaDraft.entry)
 return pairs
}
function outsideSide(a,b,{corners,unit},actual){
 const n=dist(a,b)
 if(!n)return
 const proj=corners.map(p=>cross(sub(b,a),sub(p,a))/n)
 const lo=Math.min(...proj),hi=Math.max(...proj)
 const u=dimensionStyle.screen?1/k:unit
 const gap=Math.max(56,dimensionStyle.size*2+14)*u
 const offset=Math.abs(lo)<Math.abs(hi)?lo-gap:hi+gap
 return distanceDimension(a,b,null,offset,{unit:u},0,actual)
}
function rectangleSides(corners,model,unit,paired){
 for(let i=0;i<2;i++){
  const a=corners[i],b=corners[i+1],length=dist(model[i],model[i+1])
  if(!paired)outsideSide(a,b,{corners,unit},length)
  areaBadge(len(length),mul(add(a,b),.5),unit)
 }
}
function roomContains(v,[x,y]){
 let inside=false
 for(let i=0,j=v.length-1;i<v.length;j=i++){
  const [a,b]=v[i],[c,d]=v[j]
  if((b>y)!==(d>y)&&x<a+(c-a)*(y-b)/(d-b))inside=!inside
 }
 return inside
}
function saveRoom(points,rect=false,areaUnit=1/k){
 const data=polygon(points)
 if(!data)return say('경계를 확인하세요')
 record({...data,type:'면적',name:'공간 '+(records.length+1),points,rect,areaUnit})
}
function pairRoom(first){
 const lines=records.filter(r=>['거리','수평','수직'].includes(r.type)&&r.length>0&&r!==first)
 if(!lines.length)return say('가로와 세로 거리 기록이 필요합니다')
 const labels=lines.map((r,i)=>(i+1)+'. '+r.name+' · '+len(r.length))
 menu(first?'세로 치수 선택':'가로 치수 선택',labels,t=>{
  const r=lines[labels.indexOf(t)]
  if(!first)return pairRoom(r)
  const [a,b]=first.points,[c,d]=r.points
  if(Math.abs(a[1]-b[1])>first.length*.001||Math.abs(c[0]-d[0])>r.length*.001)return say('수평 기록과 수직 기록을 차례로 선택하세요')
  const v=[[a[0],c[1]],[b[0],c[1]],[b[0],d[1]],[a[0],d[1]]]
  select('직사각형 면적');confirmRoom(v,true)
 },'가로 X 범위와 세로 Y 범위를 사용합니다')
}
function confirmRoom(v,rect=false,view=null){
 const shape=polygon(v)
 if(!shape)return
 guidePath(view?v.map(q=>modelToSheet(view,q)):v,true);g.save();g.fillStyle='#47e4c657';g.fill();g.strokeStyle='#47e4c6';g.stroke();g.restore()
 menu('영역 확인',['면적 저장','다시 선택'],t=>{if(t!=='면적 저장')return draw()
 if(view)return saveSheetResult({...shape,id:view.viewportId,type:'면적',path:v,a:v[0],b:v.at(-1)})
 saveRoom(v,rect)},areaText(shape.area)+' · 둘레 '+len(shape.perimeter)+' · 가구와 도곽이 포함됐는지 확인하세요')
 panel.addEventListener('close',()=>draw(),{once:true})
}
function findRoom(p,view=null){
 // Walk bounded faces at shared vertices. Never bridge a missing wall.
 const frozenLayers=view&&viewportFrozen(view)
 const reach=2*Math.max(W,H)/(view?k*view.height/view.viewHeight:k)
 const graph=new Map(),suppressed=hiddenParents(currentScene)
 const key=q=>q.join(',')
 for(const o of rows){
  if(!o.q||!o.p||o[arcPart]||Math.abs(o.p[0]-p[0])>reach||Math.abs(o.p[1]-p[1])>reach||Math.abs(o.q[0]-p[0])>reach||Math.abs(o.q[1]-p[1])>reach||o.arcLen||o.invisible||hidden.has(o.l)||suppressed.has(o.block)||o.sourcePoly?.vertices.some(v=>v.bulge))continue
  if(view){
   if(frozenLayers.has(currentScene.styles[o.s]?.handle))continue
   let blocked=false
   for(let n=o.block;n!=null&&n>=0&&currentScene.instances[n];n=currentScene.instances[n].parent)if(frozenLayers.has(currentScene.instances[n].layerHandle)){blocked=true;break}
   if(blocked||!insideSheetView(view,o.p)||!insideSheetView(view,o.q))continue
  }
  if(graph.size>160000)return say('경계가 너무 많습니다. 공간을 확대하고 다시 선택하세요')
  const a=key(o.p),b=key(o.q)
  if(a===b)continue
  const prefix=JSON.stringify([o.l,o.group??null])+':'
  for(const [u,v,q] of [[a,b,o.p],[b,a,o.q]]){
   const id=prefix+u
   if(!graph.has(id))graph.set(id,{id,q,edges:new Set()})
   graph.get(id).edges.add(prefix+v)
  }
 }
 let best=null,min=Infinity,wall=false
 const leaves=[]
 for(const node of graph.values())if(node.edges.size===1)leaves.push(node)
 for(const node of leaves){
  if(!node.edges.size)continue
  const next=graph.get([...node.edges][0])
  next.edges.delete(node.id);node.edges.clear()
  if(next.edges.size===1)leaves.push(next)
 }
 for(const n of graph.values()){
  n.neighbors=[...n.edges].map(id=>graph.get(id))
  if(n.neighbors.length>2)n.neighbors.sort((a,b)=>angle(sub(a.q,n.q))-angle(sub(b.q,n.q)))
 }
 for(const start of graph.values())for(const next of start.neighbors){
  if(!start.edges.has(next.id))continue
  let a=start,b=next
  const ring=[]
  do{
   if(!a.edges.delete(b.id))break
   ring.push(a.q)
   const list=b.neighbors
   ;[a,b]=[b,list[(list.indexOf(a)+list.length-1)%list.length]]
  }while(a!==start&&ring.length<512)
  if(a!==start||ring.length<3||!roomContains(ring,p))continue
  const signed=ring.reduce((s,q,i)=>s+cross(sub(q,p),sub(ring[(i+1)%ring.length],p)),0)
  if(signed<=0)continue
  const preferred=/벽|wall|partition/i.test(start.id)
  if(wall&&!preferred||wall===preferred&&signed>=min)continue
  if(polygon(ring)){best=ring;min=signed;wall=preferred}
 }
 if(best)return confirmRoom(best,false,view)
 menu('닫힌 직선 경계 없음',['다각형으로 측정','다시 선택'],t=>{if(t==='다각형으로 측정')select(view?'배치 다각형':'면적')},'열린 문이나 틈은 자동으로 잇지 않습니다. 모서리를 직접 선택하세요.')
}

function takeoffRows(loss,list=records){
 const data=[['공간','구분','면적 ㎡','평','둘레·길이 m','로스율 %','필요량 ㎡']]
 for(const wall of [false,true]){
  let net=0,count=0
  for(const r of list){
   if(r.omit||(wall?!r.height:r.area==null))continue
   const a=wall?netWall(r):r.area*(r.minus?-1:1)*units**2/1e6
   net+=a;count++
   data.push([r.name,wall?'벽체':r.minus?'공제':'면적',a,a*.3025,(wall?r.length:r.perimeter||0)*units/1000,loss,a*(1+loss/100)])
  }
  if(count)data.push([wall?'벽체 합계':'순면적','합계',net,net*.3025,'',loss,net*(1+loss/100)])
 }
 return data
}
function takeoff(loss=10){
 if(!units)return menu('도면 단위 확인',['축척 설정'],()=>paper?modelToolFromView('축척',scaleMenu):scaleMenu(),'실제 길이를 먼저 설정하세요.')
 const data=takeoffRows(loss,paper?sheetRecords():records),totals=data.filter(r=>r[1]==='합계')
 if(!totals.length)return say('면적 또는 벽체를 먼저 측정하세요')
 const labels=totals.map(([name,,a,p])=>name+' '+a.toFixed(2)+' ㎡ · '+p.toFixed(2)+'평 → 필요량 '+(a*(1+loss/100)).toFixed(2)+' ㎡')
 const rates=[0,5,10,15].map(n=>(n===loss?'✓ ':'')+n+'%')
 menu('물량 산출 · 로스율 '+loss+'%',[...rates,'기록 수정·공제','엑셀 저장'],t=>{
  if(t==='기록 수정·공제')return paper?sheetResults():listResults()
  if(t==='엑셀 저장'){
   if(totals.some(r=>r[2]<0))return say('공제 면적이 합계보다 큽니다')
   return saveBytes('xlsx',roomWorkbook(data))
  }
  takeoff([0,5,10,15][rates.indexOf(t)])
 },labels.join('\n')+'\n전체 기록 기준 · 겹친 영역도 합산됩니다.')
 help.style.whiteSpace='pre-line'
}
function roomWorkbook(data){
 const ns='http://schemas.openxmlformats.org/',ss=ns+'spreadsheetml/2006/main',rel=ns+'officeDocument/2006/relationships'
 const files={},put=(name,xml)=>files[name]=fflate.strToU8('<?xml version="1.0" encoding="UTF-8"?>'+xml)
 const link=(type,path)=>'<Relationships xmlns="'+ns+'package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+type+'" Target="'+path+'"/></Relationships>'
 put('_rels/.rels',link('officeDocument','xl/workbook.xml'))
 put('xl/_rels/workbook.xml.rels',link('worksheet','worksheets/sheet1.xml'))
 put('[Content_Types].xml','<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>')
 put('xl/workbook.xml','<workbook xmlns="'+ss+'" xmlns:r="'+rel+'"><sheets><sheet name="물량 산출" sheetId="1" r:id="rId1"/></sheets></workbook>')
 const cell=v=>typeof v==='number'?'<c><v>'+Number(v.toFixed(6))+'</v></c>':'<c t="inlineStr"><is><t>'+v.replace(/[\x00-\x1f]/g,' ').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'</t></is></c>'
 put('xl/worksheets/sheet1.xml','<worksheet xmlns="'+ss+'"><cols><col min="1" max="7" width="22" customWidth="1"/></cols><sheetData>'+data.map(row=>'<row>'+row.map(cell).join('')+'</row>').join('')+'</sheetData></worksheet>')
 return fflate.zipSync(files)
}

const magnet={radius:24,axis:'자동',ask:false}
try{
 const m=JSON.parse(localStorage.getItem('axisMagnet'))
 if(m&&[0,12,24,36,48].includes(m.radius)&&['자유','자동','수평','수직'].includes(m.axis))
  Object.assign(magnet,{radius:m.radius,axis:m.axis,ask:m.ask===true})
}catch{}
function setMagnet(change){
 Object.assign(magnet,change)
 try{localStorage.setItem('axisMagnet',JSON.stringify(magnet))}catch{}
 snapMenu()
}
function projectMagnet(q,base){
 const tool=paper?mode.slice(3):mode
 if(!base||correction||!['거리','수평','수직'].includes(tool))return q
 const axis=['수평','수직'].includes(tool)?tool:magnet.axis
 const [dx,dy]=sub(q,base).map(Math.abs)
 if(axis==='수평'||axis==='자동'&&dy<=dx*Math.tan(Math.PI/36))return [q[0],base[1]]
 if(axis==='수직'||axis==='자동'&&dx<=dy*Math.tan(Math.PI/36))return [base[0],q[1]]
 return q
}
// Model coordinates throughout, including the sticky target. Only convert at the canvas boundary.
function magneticHit(raw,hold=null){
 let v=null
 if(paper){
  const hits=paper.views.filter(w=>pointInView(w,raw))
  if(hits.length!==1||!flatView(hits[0])||paperStart&&paperStart.v!==hits[0])return null
  v=hits[0]
 }
 const p=v?sheetToModel(v,raw):raw,scale=v?k*v.height/v.viewHeight:k
 const base=v?paperStart?.point:pts.at(-1)
 const options=[]
 snapCollect=options
 let q
 try{q=snapPoint(p,base,v)}finally{snapCollect=null}
 let name=snapName
 const lock=hold?.lock
 if(magnet.radius&&lock&&lock.v===v&&dist(lock.q,p)*scale<=magnet.radius+6&&
    (!name||dist(lock.q,p)*scale<=dist(q,p)*scale+6)){q=lock.q;name=lock.name}
 if(hold){
  if(name&&(!lock||lock.name!==name||dist(lock.q,q)*scale>.5)&&(!hold.feedback||performance.now()-hold.feedback>100)){
   pulse(true);hold.feedback=performance.now()
  }
  hold.lock=name?{q,name,v}:null
 }
 function result(point,label){
  const target=label&&magnet.axis==='자동'&&['거리','배치 거리'].includes(mode)?point:projectMagnet(point,base)
  const sheet=v?modelToSheet(v,target):target
  if(v&&(!pointInView(v,sheet)||paper.views.some(w=>w!==v&&pointInView(w,sheet))))return null
  return {v,q:target,screenPoint:sheet,name:dist(point,target)>1e-8?'직교 보정':label}
 }
 const hit=result(q,name)
 if(!hit)return null
 hit.options=options.sort((a,b)=>a.score-b.score).slice(0,8)
 hit.alternatives=[hit]
 if(magnet.ask&&name)for(const o of hit.options){
  if(o.d*scale>dist(q,p)*scale+8)continue
  const other=result(o.q,o.name)
  if(other&&!hit.alternatives.some(h=>dist(h.q,other.q)*scale<.25))hit.alternatives.push(other)
 }
 return hit
}
function commitMagnet(raw,hit,held=false){
 if(!hit)return say('측정 가능한 같은 평면 뷰 안에서 선택하세요')
 function apply(h){
  snapName=h.name
  if(h.name&&!held)pulse(true)
  if(paper)return paperTap(raw,false,h)
  if(correction)return correctPoint(h.q)
  return measureTap(raw,h.q,false,hit.options)
 }
 if(hit.alternatives.length<2)return apply(hit)
 const labels=hit.alternatives.map((h,i)=>(i+1)+' · '+(h.name||'자유')+' '+h.q.map(fmt).join(', '))
 menu('스냅 후보',labels,t=>apply(hit.alternatives[labels.indexOf(t)]),'모델 좌표 기준 · 첫 번째가 추천점입니다.')
}

// Only two consecutive measurements in the same drawing and viewport may form a draft.
let areaEnabled=true,areaEdge=null,areaDraft=null
try{areaEnabled=localStorage.getItem('axisAutoArea')!=='0'}catch{}
const areaPanel=document.getElementById('areaPreview')
function autoAreaLabel(){return '가로×세로 '+(areaEnabled?'ON':'OFF')}
function resetAutoArea(){
 areaEdge=areaDraft=null
 areaPanel.hidden=true
}
function toggleAutoArea(){
 areaEnabled=!areaEnabled
 try{localStorage.setItem('axisAutoArea',areaEnabled?'1':'0')}catch{}
 resetAutoArea();draw();say(autoAreaLabel())
}
function offerAutoArea(entry,view){
 const prior=areaEdge
 resetAutoArea()
 if(!areaEnabled||!(units>0)||(view?entry.rect:!['거리','수평','수직'].includes(entry.type)))return
 const [a,b]=view?[entry.a,entry.b]:entry.points
 const dx=Math.abs(a[0]-b[0]),dy=Math.abs(a[1]-b[1])
 if(!Math.max(dx,dy)||Math.min(dx,dy)>Math.max(dx,dy)*Math.tan(Math.PI/36))return
 const edge=areaEdge={view,entry,a,b,h:dx>dy,units}
 const list=view?paperMarks:records
 if(!prior||prior.view!==view||prior.h===edge.h||prior.units!==units||list.at(-2)!==prior.entry)return
 const [u,v]=edge.h?[edge,prior]:[prior,edge]
 const x0=Math.min(u.a[0],u.b[0]),x1=Math.max(u.a[0],u.b[0])
 const y0=Math.min(v.a[1],v.b[1]),y1=Math.max(v.a[1],v.b[1])
 const w=x1-x0,h=y1-y0
 // Allow a small gap at a wall corner, but reject distant and unrelated dimensions.
 const margin=.15*Math.min(w,h)
 const cx=(v.a[0]+v.b[0])/2,cy=(u.a[1]+u.b[1])/2
 if(cx<x0-margin||cx>x1+margin||cy<y0-margin||cy>y1+margin)return
 const points=[[x0,y0],[x1,y0],[x1,y1],[x0,y1]]
 const outline=view?points.map(q=>modelToSheet(view,q)):points
 if(view&&outline.some(q=>!pointInView(view,q)||paper.views.some(other=>other!==view&&pointInView(other,q))))return
 areaDraft={view,points,outline,w,h,units,areaUnit:1/k,entry,prior:prior.entry}
 const values=areaText(w*h).split(' · ')
 const main=document.createElement('strong'),subValue=document.createElement('small')
 main.textContent=values[0];subValue.textContent=values[1]
 areaPanel.querySelector('b').replaceChildren(main,' · ',subValue)
 areaPanel.querySelector('span').textContent='가로 '+len(w)+' × 세로 '+len(h)+'\n둘레 '+((w+h)*2*units/1000).toFixed(2)+' m'
 areaPanel.querySelector('small').textContent=(view?'배치 면적':'자동 면적')+' · '+(dx*dy||prior.a[0]!==prior.b[0]&&prior.a[1]!==prior.b[1]?'축 투영 미리보기':'미리보기')
 areaPanel.hidden=false
 positionAreaPanel(true)
}
function positionAreaPanel(reveal){
 const rail=document.querySelector('aside')
 const wide=rail.offsetWidth>0&&rail.offsetHeight>0
 const host=wide?rail:stage
 if(areaPanel.parentElement!==host)host.prepend(areaPanel)
 if(wide&&reveal)rail.scrollTop=0
}
function validAutoArea(){
 const d=areaDraft
 if(!d)return false
 const list=d.view?paperMarks:records
 return d.units===units&&list.at(-1)===d.entry&&list.at(-2)===d.prior&&(!paper?!d.view:paper.views.includes(d.view))
}
function paintAutoArea(){
 if(!areaDraft)return
 if(!validAutoArea())return resetAutoArea()
 positionAreaPanel(false)
 const {outline,w,h}=areaDraft
 g.save()
 guidePath(outline,true)
 g.fillStyle='#4ae8c836';g.fill()
 g.strokeStyle='#58f1d2';g.lineWidth=2;g.setLineDash([7,4]);g.stroke()
 areaBadge(areaText(w*h),mul(add(outline[0],outline[2]),.5),areaDraft.areaUnit)
 g.restore()
}
document.getElementById('areaDismiss').onclick=()=>{resetAutoArea();draw();say('거리 기록 유지 · 미리보기 닫힘')}
document.getElementById('areaConfirm').onclick=()=>{
 if(!validAutoArea()){resetAutoArea();return draw()}
 const {points,view,w,h,areaUnit}=areaDraft
 resetAutoArea()
 if(view){
  paperMarks.push({id:view.viewportId,a:points[0],b:points[2],rect:true,areaUnit})
  paperFuture=[];draw();say('배치 면적 '+areaText(w*h));storePaperMarks()
 }else{
  saveRoom(points,true,areaUnit)
  say('면적 저장 · '+areaText(w*h))
 }
}

// Model points stay in drawing units even when editing a scaled layout view.
let distanceEdit=null
function measurementList(){return paper?paperMarks:records}
function asMeasurement(m){return paper?sheetRecord(m):m}
function syncMeasures(){
 resetAutoArea()
 if(paper){paperFuture=[];storePaperMarks()}
 else{measureFuture.length=0;keep()}
 draw()
}
function straightMeasures(){
 return measurementList().filter(m=>{
  const r=asMeasurement(m)
  return ['거리','수평','수직'].includes(r.type)&&r.points.length===2
 })
}
function distancePicker(){
 const list=straightMeasures().reverse()
 if(!list.length)return say('거리·수평·수직 기록이 필요합니다')
 const labels=list.map((m,i)=>(list.length-i)+'. '+asMeasurement(m).name+' · '+len(asMeasurement(m).length))
 menu('거리점 조정',labels,t=>distanceControl(list[labels.indexOf(t)]),'수정한 거리는 이미 저장한 면적에 반영되지 않습니다.')
}
function distanceControl(m,i=0,step=1){
 const r=asMeasurement(m),v=paper?.views.find(v=>v.viewportId===m.id)
 if(paper&&(!v||!flatView(v)))return say('측정한 뷰를 확인하세요')
 const directions={'←':[-1,0],'→':[1,0],'↑':[0,1],'↓':[0,-1]}
 menu((i?'끝점':'시작점')+' · '+step+' mm · '+len(r.length),['드래그 수정',i?'시작점 선택':'끝점 선택','1 mm','5 mm','10 mm',...Object.keys(directions),'완료'],t=>{
  if(t==='완료')return
  if(t==='드래그 수정'){
   select('이동',false)
   distanceEdit={m,v}
   if(!paper)active=m
   const box=bounds()
   for(const q of r.points){const [u,w]=v?modelToSheet(v,q):q;grow(box,u,w,u,w)}
   autoFit=false;frameBox(box,.65);draw()
   return say('파란 점을 끌어 수정 · 다른 도구를 누르면 종료')
  }
  if(t.endsWith('선택'))return distanceControl(m,1-i,step)
  if(t.endsWith('mm'))return distanceControl(m,i,parseInt(t))
  if(!units)return say('도면 축척을 먼저 설정하세요')
  const q=add(r.points[i],mul(directions[t],step/units))
  if(!applyDistance(m,v,i,q))return say('같은 뷰 안에서 서로 다른 점을 선택하세요')
  distanceControl(m,i,step)
 },'모델 축 기준 · 수평·수직은 반대쪽 점도 같은 축에 맞춥니다. 저장된 면적은 별도 기록입니다.')
}
function applyDistance(m,v,i,q){
 if(!measurementList().includes(m)||!q.every(Number.isFinite))return false
 const patch=revised(asMeasurement(m),i,q)
 if(!patch||v&&!patch.points.every(p=>insideSheetView(v,p)))return false
 if(v){[m.a,m.b]=patch.points;delete m.aligned;delete m.axisLane}
 else{Object.assign(m,patch);delete m.axisLane;delete m.offsets;captureDimensionLayout(m)}
 syncMeasures();return true
}
function editPositions(){
 if(!distanceEdit||!measurementList().includes(distanceEdit.m))return
 const {m,v}=distanceEdit
 return asMeasurement(m).points.map(q=>screen(v?modelToSheet(v,q):q))
}
function paintDistanceEdit(){
 const points=editPositions()
 if(!points)return
 if(gesture?.kind==='endpoint'&&gesture.target)points[gesture.i]=screen(gesture.target)
 g.save();g.strokeStyle='#fff';g.fillStyle='#2866ec';g.lineWidth=2
 g.beginPath();g.moveTo(...points[0]);g.lineTo(...points[1]);g.stroke()
 for(const q of points){g.beginPath();g.arc(...q,9,0,Math.PI*2);g.fill();g.stroke()}
 g.restore()
}
function startDistanceEdit(id,p){
 const points=editPositions()
 if(!points)return false
 const i=dist(p,points[0])<=dist(p,points[1])?0:1
 if(dist(p,points[i])>23)return false
 gesture={kind:'endpoint',id,i,start:p,anchor:points[i],...distanceEdit}
 return true
}
function moveDistanceEdit(p){
 const {anchor,start,i,m,v}=gesture
 if(dist(start,p)<3&&!gesture.target)return
 const raw=world(add(anchor,sub(p,start)))
 const q=snapPoint(v?sheetToModel(v,raw):raw,asMeasurement(m).points[1-i],v)
 gesture.q=q;gesture.target=v?modelToSheet(v,q):q
 requestDraw()
}
function finishDistanceEdit(t){
 if(!t.q)return distanceControl(t.m,t.i)
 const ok=applyDistance(t.m,t.v,t.i,t.q)
 draw();say(ok?describe(asMeasurement(t.m)):'수정 불가 · 기존 점 유지')
}
function alignMenu(){
 const list=straightMeasures().filter(m=>paper||m.pin)
 if(!list.length)return say('고정된 거리 기록이 없습니다')
 menu('치수선 정렬',['자동 정렬','정렬 해제'],t=>{
  if(t==='정렬 해제'){
   for(const m of list)if(m.axisLane){
    if(paper){delete m.aligned;m.unit=m.axisLane.unit}
    else{delete m.offsets;m.dimLayout=m.axisLane.layout}
    delete m.axisLane
   }
   syncMeasures();return
  }
  const groups=new Map()
  for(const m of list){
   const v=paper?.views.find(w=>w.viewportId===m.id)
   if(paper&&!v||!paper&&m.offsets&&!m.axisLane)continue
   const [a,b]=asMeasurement(m).points.map(q=>v?modelToSheet(v,q):q)
   const [dx,dy]=sub(b,a),axis=Math.abs(dx)>Math.abs(dy)?0:1
   if(Math.min(Math.abs(dx),Math.abs(dy))>dist(a,b)*1e-7)continue
   const key=JSON.stringify([v?.viewportId,axis])
   if(!groups.has(key))groups.set(key,[])
   const mid=(a[axis]+b[axis])/2,pad=(dimensionText(asMeasurement(m).length).length*dimensionStyle.size*.35+10)/k
   groups.get(key).push({m,a,b,axis,lo:Math.min(a[axis],b[axis],mid-pad),hi:Math.max(a[axis],b[axis],mid+pad)})
  }
  let count=0
  for(const group of groups.values()){
   const edge=group.reduce((max,r)=>Math.max(max,r.a[1-r.axis]),-Infinity),ends=[]
   for(const {m,a,b,axis,lo,hi} of group.sort((a,b)=>a.lo-b.lo)){
    let lane=ends.findIndex(end=>end<=lo)
    if(lane<0)lane=ends.length
    ends[lane]=hi
    const d=edge-a[1-axis]+(60+lane*(dimensionStyle.size+22))/k
    const offset=d*Math.sign(b[axis]-a[axis])*(axis?-1:1)
    m.axisLane??=paper?{unit:m.unit}:{layout:m.dimLayout}
    if(paper){m.aligned=offset;m.unit=1/k}
    else{m.offsets=[offset];m.dimLayout={unit:1/k}}
    count++
   }
  }
  syncMeasures();say('치수선 '+count+'개 정렬')
 },'현재 배율에서 뷰별 수평선은 위로, 수직선은 오른쪽으로 정렬합니다. 겹치는 구간은 한 줄씩 띄웁니다.')
}
function roomManager(){
 const list=measurementList().filter(m=>asMeasurement(m).area!=null)
 if(!list.length)return say('먼저 면적을 측정하세요')
 let net=0
 const names=list.map((m,i)=>{
  const r=asMeasurement(m)
  if(!m.omit)net+=r.area*(m.minus?-1:1)
  return (i+1)+'. '+(m.omit?'제외':m.minus?'−':'+')+' '+r.name+' · '+areaText(r.area)
 })
 menu('순면적 · '+areaText(net),names,t=>{
  const m=list[names.indexOf(t)],r=asMeasurement(m)
  menu(r.name,['이름 변경','합산','차감','합계 제외','목록'],action=>{
   if(action==='이름 변경'){
    const name=prompt('공간 이름',r.name)?.trim()
    if(name)m.name=name.slice(0,60)
   }else if(action!=='목록'){
    m.omit=action==='합계 제외';m.minus=action==='차감'
   }
   syncMeasures();roomManager()
  },areaText(r.area))
 },'현재 탭의 기록을 합산합니다. 겹치는 영역은 중복 계산되므로 제외하거나 차감하세요.')
}
