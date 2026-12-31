// Preserve native curve parameters separately from the display segments.
// Coordinates here are always in the target drawing's model units.
let clipboardUnit=0
const isCurve=o=>o.axisPoly||o[arcPart]||o.sourcePoly||o.inPoly
function transformedRows(list,from,to,factor=1,keep=false){
 const point=v=>add(to,mul(sub(v,from),factor))
 const blocks=new Map()
 const out=list.map(o=>{
 const z=keep?mapped(o,point,factor):o.q?{p:point(o.p),q:point(o.q)}:o.r?{p:point(o.p),r:o.r*factor}:{p:point(o.p),text:o.text,h:o.h*factor,a:o.a||0}
 if(o.width)z.width=o.width*factor
 if(keep&&o.instance){
 if(!blocks.has(o.instance))blocks.set(o.instance,studioId())
 Object.assign(z,{axisBlock:o.axisBlock,origin:point(o.origin),instance:blocks.get(o.instance)})
 }
 return z
 })
 const arcData=a=>({p:point(a.p),r:a.r*factor,start:a.start,sweep:a.sweep})
 for(let i=0;i<list.length;i++){
 const o=list[i],poly=o.sourcePoly,arc=o[arcPart]
 const curve=poly||arc
 if(!curve||curve.parts[0]!==o||!curve.parts.every((p,j)=>list[i+j]===p))continue
 const count=curve.parts.length,group=studioId(),first=out[i],arcs=[]
 for(let j=0;j<count;j++){
 const z=out[i+j],v=list[i+j]
 Object.assign(z,{group,count,part:j})
 if(poly)z.axisPoly=true
 if(v.arcLen)z.arcLen=v.arcLen*factor
 if(v.arcRadius)z.arcRadius=v.arcRadius*factor
 if(v.arcCenter)z.arcCenter=point(v.arcCenter)
 const subarc=v[arcPart]
 if(poly&&subarc?.parts[0]===v)arcs.push({at:j,n:subarc.parts.length,...arcData(subarc)})
 }
 if(poly)first.axisClosed=!!poly.closed
 if(!poly)first.studioArc=arcData(arc)
 else if(arcs.length||poly.vertices.some(v=>v.start||v.end||v.bulge)){
 first.axisPath={closed:poly.closed,arcs,vertices:poly.vertices.map(v=>({p:point(v.p),start:v.start*factor,end:v.end*factor,bulge:v.bulge}))}
 for(let j=0;j<count;j++)out[i+j].complexPath=true
 }
 i+=count-1
 }
 return out
}
function localShapes(list){return transformedRows(list,list[0].p,[0,0])}
function placeShapes(shapes,p,l,name,factor=1){
 const instance=studioId()
 const pending=shapes.map(o=>({...o,l}))
 hydrateStudio(pending)
 const placed=transformedRows(pending,[0,0],p,factor)
 for(const v of placed){
 v.l=l
 if(name)Object.assign(v,{axisBlock:name,instance,origin:p})
 }
 hydrateStudio(placed)
 return placed
}
function attachPath(o,parts){
 const {closed,vertices,arcs}=o.axisPath
 const validPoint=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)
 const invalid=()=>{throw Error('저장된 폴리선의 폭 또는 원호 정보가 올바르지 않습니다')}
 if(typeof closed!=='boolean'||!Array.isArray(vertices)||vertices.length<2||vertices.length>parts.length+1||
 !vertices.every(v=>validPoint(v.p)&&[v.start,v.end,v.bulge].every(Number.isFinite))||!Array.isArray(arcs))invalid()
 let end=0
 for(const {at,n,p,r,start,sweep} of arcs){
 if(![at,n].every(Number.isInteger)||at<end||n<1||at+n>parts.length||!validPoint(p)||![r,start,sweep].every(Number.isFinite)||r<=0||Math.abs(sweep)>2*Math.PI)invalid()
 end=at+n
 const curve={p,r,start,sweep,parts:parts.slice(at,end)}
 for(const v of curve.parts)Object.defineProperty(v,arcPart,{value:curve})
 }
 Object.defineProperty(o,'sourcePoly',{value:{closed,vertices,parts}})
}
function pasteShapes(shapes,p,name){
 const place=factor=>{
 const paste=placeShapes(shapes,p,layer,name,factor)
 commit(rows.concat(paste))
 if(!name)say('붙여넣기 완료 · '+(factor===1?'도면 좌표 유지':'단위 변환 × '+Number(factor.toPrecision(8))))
 }
 if(!name&&clipboardUnit>0&&sourceUnit>0&&clipboardUnit!==sourceUnit){
 const factor=clipboardUnit/sourceUnit
 return menu('도면 단위가 다릅니다',['실제 크기 유지','좌표값 유지'],t=>place(t==='실제 크기 유지'?factor:1),
 '원본 1단위 = '+clipboardUnit+' mm · 대상 1단위 = '+sourceUnit+' mm. 실제 크기는 좌표에 '+Number(factor.toPrecision(8))+'배를 적용합니다. 측정 보정 배율은 제외합니다.')
 }
 place(1)
}
function batchTransform(d,copy){
 const order=[...multiSet].sort((a,b)=>a-b)
 const moved=transformedRows(order.map(i=>rows[i]),[0,0],d,1,true)
 hydrateStudio(moved)
 if(copy)return commit(rows.concat(moved))
 const next=rows.slice()
 order.forEach((i,j)=>next[i]=moved[j])
 commit(next)
}
// A plain JSON copy has no original DWG to reparse. Materialize the curve
// descriptors only for complete native entities, never for isolated fragments.
function portableRows(list){
 let out=list
 for(let i=0;i<list.length;i++){
 const o=list[i]
 if(o.axisPoly||o.studioArc||o.part!=null)continue
 const group=o.sourcePoly||o[arcPart]
 if(!group||group.parts[0]!==o||!group.parts.every((v,j)=>v===list[i+j]))continue
 if(out===list)out=list.slice()
 const parts=transformedRows(group.parts,[0,0],[0,0],1,true)
 parts.forEach((v,j)=>out[i+j]=v)
 i+=parts.length-1
 }
 return out
}
