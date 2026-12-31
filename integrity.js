// Compare the CAD objects that actually went to the writer. One curve may
// correspond to hundreds of display/snap rows, and order can change on reload.
function geometryRecord(b,e){
 const p=v=>[v.x,v.y,v.z??0],a=r=>[Math.cos(r),Math.sin(r)]
 let data
 switch(e.objectName){
 case 'LINE':data=[...p(e.startPoint),...p(e.endPoint)];break
 case 'CIRCLE':data=[...p(e.center),e.radius];break
 case 'ARC':data=[...p(e.center),e.radius,...a(e.startAngle),...a(e.endAngle)];break
 case 'LWPOLYLINE':
 data=[Number(e.isClosed),e.elevation,e.constantWidth]
 for(const v of e.vertices)data.push(v.location.x,v.location.y,v.bulge,v.startWidth,v.endWidth)
 break
 case 'TEXT':data=[...p(e.insertPoint),e.height,...a(e.rotation)];break
 case 'INSERT':data=[...p(e.insertPoint),e.xScale,e.yScale,e.zScale,...a(e.rotation)];break
 default:return null
 }
 return {block:b.name,type:e.objectName,layer:e.layer?.name,ref:e.block?.name,data}
}
function verifyGeometry(expected,actual){
 if(expected.size!==actual.size)throw Error('재개방 후 도형 수가 다릅니다. FCAD로 저장하세요.')
 for(const [id,u] of expected){
 const v=actual.get(id)
 if(!v||u.block!==v.block||u.type!==v.type||u.layer!==v.layer||u.ref!==v.ref||
 u.data.length!==v.data.length||u.data.some((n,i)=>!Number.isFinite(n)||!Number.isFinite(v.data[i])||Math.abs(n-v.data[i])>1e-7+1e-12*Math.abs(n)))
 throw Error('재개방 후 '+u.type+' #'+id.toString(16)+'의 위치·형상 또는 레이어가 달라졌습니다. FCAD로 저장하세요.')
 }
}
