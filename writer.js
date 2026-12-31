function encode(rows,ext,original=null,beforeWrite=null){
 const {CadDocument,ACadVersion,Line,Circle,TextEntity,XYZ,Layer,DwgWriter,DxfWriter}=CAD
 const doc=original||new CadDocument(),point=([x,y])=>new XYZ(x,y,0),layers=new Map()
 if(!original){
 doc.header.version=ACadVersion.AC1032
 doc.header.insUnits=({1:4,10:5,1000:6,25.4:1,304.8:2})[sourceUnit]||0
 }
 // Only AXIS-created instances have explicit insertion coordinates.
 // Keep original definitions untouched even if a name already exists.
 const defs=new Map(),instances=new Map(),written=new Set()
 for(const o of rows)if(o.axisBlock&&o.instance){
 if(!instances.has(o.instance))instances.set(o.instance,[])
 instances.get(o.instance).push(o)
 }
 function insertEntity(o){
 if(!defs.has(o.axisBlock)){
 const raw=o.axisBlock.replace(/[<>/\\":;?*|=,\x00-\x1f]/g,'_').slice(0,80)||'AXIS'
 let name=raw,index=1
 while(doc.blockRecords.tryGetValue(name))name=raw+'_'+index++
 const def=new CAD.BlockRecord(name)
 doc.blockRecords.add(def)
 const parts=instances.get(o.instance)
 const local=transformedRows(parts,o.origin,[0,0])
 for(const v of local)v.l='0'
 hydrateStudio(local)
 for(let j=0;j<local.length;){
 const entry=primitive(local,j)
 def.entities.add(entry.entity);j=entry.next
 }
 defs.set(o.axisBlock,def)
 }
 const ref=new CAD.Insert(defs.get(o.axisBlock))
 ref.insertPoint=point(o.origin);return ref
 }
 function primitive(list,i){
 let o=list[i],a=o[arcPart]?.parts[0]===o&&wholeArc(list,i)
 let e
 const poly=o.sourcePoly
 if(poly&&poly.parts.every((part,j)=>part===list[i+j])){
 const verts=poly.vertices.map(v=>{
 const vertex=new CAD.LwPolylineVertex(new CAD.XY(...v.p))
 vertex.startWidth=v.start;vertex.endWidth=v.end;vertex.bulge=v.bulge
 return vertex
 })
 e=new CAD.LwPolyline(verts);e.isClosed=poly.closed;i+=poly.parts.length-1
 }
 else if(a&&o===a.parts[0]&&CAD.Arc){
 const start=a.start+Math.min(a.sweep,0),end=a.start+Math.max(a.sweep,0)
 const norm=v=>(v%(2*Math.PI)+2*Math.PI)%(2*Math.PI)
 e=new CAD.Arc(point(a.p),a.r,norm(start),norm(end))
 i+=a.parts.length-1
 }
 else if(o.q){e=new Line();e.startPoint=point(o.p);e.endPoint=point(o.q)}
 else if(o.r){e=new Circle();e.center=point(o.p);e.radius=o.r}
 else{e=new TextEntity(o.text);e.height=o.h;e.insertPoint=point(o.p);e.rotation=o.a||0}
 return {entity:e,next:i+1}
 }
 let emitted=0
 for(let i=0;i<rows.length;i++){
 const o=rows[i]
 let e
 if(o.axisBlock&&o.instance){
 if(written.has(o.instance))continue
 written.add(o.instance);e=insertEntity(o)
 }else{
 const built=primitive(rows,i)
 e=built.entity;i=built.next-1
 }
 if(o.l!=='0'){
 if(!layers.has(o.l)){let layer=doc.layers.tryGetValue(o.l);if(!layer){layer=new Layer(o.l);doc.layers.add(layer)}layers.set(o.l,layer)}
 e.layer=layers.get(o.l)}
 const style=!original&&studioColors.has(o.l)?{color:studioColors.get(o.l)}:project?.model?.styles[o.s]
 if(style?.color&&/^#[A-F0-9]{6}$/i.test(style.color)){
 const rgb=parseInt(style.color.slice(1),16)
 e.color=new CAD.Color(rgb>>16,(rgb>>8)&255,rgb&255)
 }
 doc.modelSpace.entities.add(e);emitted++
 }
 // Empty DWG class tables would serialize a maximum ID of 499.
 if(ext==='dwg'&&!doc.classes.count)doc.classes.constructor.updateDxfClasses(doc)
 beforeWrite?.(doc,emitted)
 if(ext==='dwg')return new Uint8Array(DwgWriter.writeToBuffer(doc))
 let data=''
 DxfWriter.writeToStream({write(s){data+=s}},doc)
 if(!data.includes('$INSUNITS')){
 data=data.replace(/(\nHEADER\r?\n)/,s=>s+'  9\n$ACADVER\n  1\nAC1032\n  9\n$INSUNITS\n 70\n'+doc.header.insUnits+'\n')
 }
 return new TextEncoder().encode(data.replace(/[^\x00-\x7f]/g,c=>'\\U+'+c.charCodeAt(0).toString(16).toUpperCase().padStart(4,'0')))
}
