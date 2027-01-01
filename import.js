function unknownClasses(m,ptr,expected){
 const items=new Map()
 try{
 const total=m.dwg_get_num_objects(ptr),count=m.dwg_get_num_classes(ptr)
 for(let i=0;i<Math.min(total,250000);i++){
 const o=m.dwg_get_object(ptr,i)
 if(!o||m.dwg_object_get_fixedtype(o)<65534)continue
 const id=m.dwg_object_get_type(o)
 if(!items.has(id)){
 let cls=id>=500&&id-500<count?m.dwg_get_class(ptr,id-500):null
 items.set(id,{name:cls?.dxfname||('유형 '+id),count:0,handles:[]})
 }
 let item=items.get(id);item.count++
 const idHex=m.dwg_object_get_handle_object(o).value.toString(16).toUpperCase()
 if(/^ACDB_HATCH(?:VIEW|SCALE)CONTEXTDATA_CLASS$/.test(item.name))expected.push(item.name+'#'+idHex)
 if(item.handles.length<4)item.handles.push(idHex)
 }
 return [...items.values()].map(o=>o.name+' · '+o.count+'건 · 핸들 예시 '+o.handles.join(', ')).concat(total>250000?['25만 건까지만 검사']:[])
 }catch{return ['클래스 상세 검사 불가']}
}
// Each extension request must match a preserved, decoded object of the
// same class and handle. Neither counts alone nor a valid AcDs table suffice.
function matchContexts(pending,expected,m){
 return pending>0&&expected.length===pending&&m?.decoded?.size===pending&&
 !m.partial&&!m.missing&&m.views+m.scales===pending&&m.preserved===pending&&
 new Set(expected).size===pending&&expected.every(key=>m.decoded.has(key))
}
function binaryModule(){
 const text='WASMDATA'
 if(Uint8Array.fromBase64)return Uint8Array.fromBase64(text)
 const bin=atob(text),bytes=new Uint8Array(bin.length)
 for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i)
 return bytes
}
// Reuse compiled code, never the previous file's heap or decoder state.
let compiling
function warmDecoder(){
 return compiling??=WebAssembly.compile(binaryModule()).catch(()=>null)
}
if(globalThis.requestIdleCallback)requestIdleCallback(()=>{if(!compiling)warmDecoder()})
async function newDecoder(){
 const decoderModule=await warmDecoder()
 if(!decoderModule)return createModule({wasmBinary:binaryModule()})
 return createModule({instantiateWasm(imports,done){
 const instance=new WebAssembly.Instance(decoderModule,imports)
 done(instance,decoderModule)
 return instance.exports
 }})
}
// Index only compact metadata, keyed by the hash of the complete base bytes.
// Never cache partial reads or references to parsed drawing graphs.
const metadataCache=new Map()
async function decode(data,ext,key=''){
 telemetry.fileBytes=data.byteLength
 const saved=ext==='dwg'&&key&&metadataCache.get(key)
 const scan=ext==='dwg'&&!saved?backgroundScan(data):null
 if(saved)telemetry.metadataHit=true
 try{return await loadDrawing(data,ext,scan,key,saved)}finally{scan?.stop()}
}
async function loadDrawing(data,ext,scan,key,saved){
 const {LibreDwg,Dwg_File_Type}=window['libredwg-web']
 let engine=LibreDwg.createByWasmInstance(await newDecoder())
 await loadStage(25,"DWG·DXF 해석")
 let wasm=engine.wasmInstance
 wasm.axisHandler.value=ext==='dwg'?1:0
 let ptr=engine.dwg_read_data(data,Dwg_File_Type[ext.toUpperCase()])
 if(!ptr)throw Error('형식을 확인하세요')
 const pending=wasm.axisPending.value,expected=[]
 let db,unknown=[],warning=engine.lastReadCode??'미확인'
 try{
 await loadStage(48,'블록과 레이어 읽기')
 if(pending||(warning&4))unknown=unknownClasses(wasm,ptr,expected)
 db=engine.convert(ptr)
 if(ext==='dxf'&&!db.header?.INSUNITS){
 const h=new TextDecoder().decode(new Uint8Array(data,0,Math.min(data.byteLength,131072))).split('ENDSEC')[0]
 const m=h.match(/\$INSUNITS\s+70\s+(\d+)/)
 if(m){db.header??={};db.header.INSUNITS=+m[1]}
 }
 }finally{engine.dwg_free(ptr);engine=null;wasm=null}

 await loadStage(64,'모델 공간 변환')
 // Build geometry while the independent worker resolves fonts and hatch scales.
 const unresolved={labels:[],fills:[]}
 const steps=convertSpace(db,null,unresolved,true)
 let step=steps.next()
 while(!step.done){
 const {visits,rows}=step.value
 await loadStage(64+Math.min(20,Math.floor(visits/40000)),'모델 변환 · 객체 '+visits.toLocaleString()+' · 도형 '+rows.toLocaleString())
 step=steps.next()
 }
 const model=step.value
 const prepared=saved?JSON.parse(saved):await scan?.result
 telemetry.parallel=!!scan&&!!prepared
 let memo
 if(key&&prepared&&!saved&&!prepared.partial&&!prepared.missing&&!prepared.unread&&prepared.contexts?.length<3000){
 const data=JSON.stringify(prepared)
 if(data.length<262144)memo=data
 }
 let metadata=ext==='dwg'&&((warning&64)||unknown.length||(db.tables.STYLE?.entries||[]).some(s=>!s.font))?sourceMetadata(data,db,prepared):null
 // An incomplete index must not bypass any preservation checks.
 if(metadata?.indexed&&pending&&!matchContexts(pending,expected,metadata))metadata=sourceMetadata(data,db,scanMetadata(data,false))
 const contextVerified=matchContexts(pending,expected,metadata)
 if(pending&&!contextVerified)warning|=4
 if(metadata?.unread)warning|=64
 if(contextVerified)unknown=unknown.filter(line=>!/^ACDB_HATCH(?:VIEW|SCALE)CONTEXTDATA_CLASS · /.test(line))
 if(metadata){
 if(memo&&!metadata.missing&&!metadata.partial&&(!pending||contextVerified)){
 if(metadataCache.size>=4)metadataCache.delete(metadataCache.keys().next().value)
 metadataCache.set(key,memo)
 }
 db.hatchContexts=metadata.hatches
 for(let s of db.tables.STYLE?.entries||[])if(!s.font&&typeof metadata.families[s.name]==='string')s.font=metadata.families[s.name]
 if(Object.values(metadata.families).some(n=>/^Pretendard( Variable)?$/i.test(n))){
 try{metadata.fontReady=(await document.fonts.load('400 100px AxisPretendard')).length>0}catch{}
 }
 const faces=new Map((db.tables.STYLE?.entries||[]).map(t=>[t.name,t.font]))
 for(const o of unresolved.labels)o.face=faces.get(o.styleName)||o.face
 for(const [o,id] of unresolved.fills)o.context=metadata.hatches.get(id)
 }
 const {sheets,sheetNames}=deferredLayouts(db)
 // The current paper-space block has the unsuffixed name, regardless of tab order.
 const currentBlock=db.tables.BLOCK_RECORD.entries.find(b=>/^\*paper_space$/i.test(b.name))
 const currentName=db.objects?.LAYOUT?.find(o=>o.handle===currentBlock?.layout)?.layoutName
 const startSheet=Number(db.header?.TILEMODE)===0?(db.header?.CTAB||currentName||sheetNames[0]):null
 const fonts=[...new Set((db.tables.STYLE?.entries||[]).flatMap(s=>[s.font,s.bigFont]).filter(Boolean))]
 // Retain the block graph, not the duplicated OLE byte strings and unused tables.
 const definitions=db.tables.BLOCK_RECORD.entries.map(b=>({handle:b.handle,name:b.name,basePoint:b.basePoint,refs:b.entities.filter(o=>o.type==='INSERT'||o.type==='DIMENSION').map(o=>[o.handle,o.name])}))
 return {...model,document:{metadata,contextVerified,contextCount:Math.max(pending,expected.length),model,sheets,sheetNames,startSheet,definitions,fonts,warning,unknown,xrefs:db.tables.BLOCK_RECORD.entries.filter(b=>b.xrefPath).map(b=>b.name)}}

}
// Keep only the blocks reachable from layouts until their first use.
// The getters replace themselves, so the last completed layout releases the graph.
function deferredLayouts(db){
 const all=db.tables.BLOCK_RECORD.entries
 const layouts=all.filter(b=>/^\*Paper_Space/i.test(b.name))
 const names=layouts.map((b,i)=>db.objects?.LAYOUT?.find(t=>t.handle===b.layout)?.layoutName||'배치 '+(i+1))
 const byName=new Map(all.map(b=>[b.name,b])),byId=new Map(all.map(b=>[b.handle,b]))
 const used=new Set(layouts)
 for(const b of used)for(const e of b.entities||[]){
 const child=['INSERT','DIMENSION','ACAD_TABLE'].includes(e.type)?byId.get(e.blockRecordHandle)||byName.get(e.name):null
 if(child)used.add(child)
 }
 const {LAYER,LTYPE,STYLE,DIMSTYLE}=db.tables
 const mini={header:db.header,hatchContexts:db.hatchContexts,
 tables:{LAYER,LTYPE,STYLE,DIMSTYLE,BLOCK_RECORD:{entries:all.filter(b=>used.has(b))}},
 objects:{IMAGEDEF:db.objects?.IMAGEDEF,SORTENTSTABLE:db.objects?.SORTENTSTABLE,DICTIONARY:db.objects?.DICTIONARY}}
 return lazySheets(mini,layouts,names)
}
function lazySheets(db,blocks,names){
 const sheets=[]
 let completed=0
 if(openCache.enabled&&blocks.length)sheetSources.set(sheets,{db,blocks})
 blocks.forEach((b,i)=>Object.defineProperty(sheets,i,{enumerable:true,configurable:true,get(){
 const started=performance.now()
 let sheet
 try{sheet=flatten(db,b)}
 catch(e){
  if(!e.retrySpline)throw e
  sheet=convertSpace(db,b,null,false,4).next().value
  sheet.lightSpline=true
 }
 sheet.name=names[i]
 sheet.prepareMs=performance.now()-started
 Object.defineProperty(sheets,i,{enumerable:true,value:sheet})
 if(++completed===blocks.length)sheetSources.delete(sheets)
 return sheet
 }}))
 return {sheets,sheetNames:names}
}
// Compose once per block, including reflections and nonuniform scales.
function affine(a,b,c,d,x,y){
 const fn=p=>[a*p[0]+c*p[1]+x,b*p[0]+d*p[1]+y]
 fn.matrix=[a,b,c,d,x,y]
 return fn
}
function placed(T,at,base,sx,sy,rotation){
 const [a,b,c,d]=T.matrix,[x,y]=T(at),co=Math.cos(rotation),si=Math.sin(rotation)
 const A=(a*co+c*si)*sx,B=(b*co+d*si)*sx,C=(c*co-a*si)*sy,D=(d*co-b*si)*sy
 return affine(A,B,C,D,x-A*base[0]-C*base[1],y-B*base[0]-D*base[1])
}
// Layout getters are synchronous. Only the model import yields to the UI.
function flatten(db,sheet,unresolved){
 return convertSpace(db,sheet,unresolved,false).next().value
}
function drawingCapacity(){
 let available=null
 try{available=window.Device?.drawingHeadroom?.()??null}catch{}
 // Device-wide headroom above Android's low-memory threshold, not a heap guarantee.
 const limit=available===null?800000:available<512?450000:available<1024?600000:available<2048?800000:1100000
 return {available,limit,visitLimit:limit+Math.floor(limit/3)}
}
function* convertSpace(db,sheet,unresolved,interactive,curveFactor=1){
 const scene={issues:[],references:[],guides:[],masks:[],inserts:[],excluded:[],styles:[],off:[],fills:[],points:[],views:[],counts:Object.create(null),instances:[],name:'모델'}
 scene.sorts=0;scene.closed=0;scene.turned=0;scene.widths=0
 const orderList=db.objects?.SORTENTSTABLE||[],sortTables=new Map()
 const attached=new Map((db.objects?.DICTIONARY||[]).map(d=>[d.handle,d.entries?.ACAD_SORTENTS]))
 const live=new Set(db.tables.BLOCK_RECORD.entries.map(b=>attached.get(b.extensionDictionary)).filter(Boolean))
 // Prefer a block's active extension dictionary over stale duplicate tables.
 for(const t of orderList)if(!sortTables.has(t.blockOwnerHandle)||live.has(t.handle)){
 sortTables.set(t.blockOwnerHandle,new Map(t.ents.map(q=>[q.entityHandle,q.sortHandle])))
 }
 const textStyles=new Map((db.tables.STYLE?.entries||[]).map(t=>[t.name,t]))
 textStyles.pending=unresolved?.labels
 const styleFor=styleFactory(db,scene)
 const tolerance=.05/(({1:25.4,2:304.8,4:1,5:10,6:1000})[db.header?.INSUNITS]||1)
 let result=[],skip=0,visits=0
 const blocks=new Map(db.tables.BLOCK_RECORD.entries.map(b=>[b.name,b]))
 const byHandle=new Map([...blocks.values()].map(b=>[b.handle,b]))
 const dims=new Map((db.tables.DIMSTYLE?.entries||[]).map(d=>[d.name,d]))
 const budget={...drawingCapacity(),space:sheet?.name||'모델',visits:0,rows:0,reused:0}
 if(typeof telemetry!=='undefined'&&(!sheet||interactive))telemetry.conversion=budget
 let tick=performance.now()
 const templates=new WeakMap()
 function check(type,n=result.length){
 budget.visits=visits;budget.rows=n
 const reason=visits>budget.visitLimit?'객체 처리':n>budget.limit?'도형 변환':''
 if(reason){
 budget.stop=type
 const error=Error(budget.space+' · '+reason+' 한도 초과 ('+type+') · 객체 '+visits+'/'+budget.visitLimit+' · 도형 '+n+'/'+budget.limit)
 error.retrySpline=!!sheet&&curveFactor===1&&n>budget.limit&&visits<=budget.visitLimit&&(scene.splineLines||0)>budget.limit*.05
 throw error
 }
 }
 // Reuse the local endpoints and resolved pens of plain LINE blocks.
 // Placements keep independent coordinates, row indices and block ownership.
 const plans=new WeakMap()
 function linePlan(list,inherit,parentStyle){
 if(list.length<4||list.length>4096||sortTables.has(list[0].ownerBlockRecordSoftId))return null
 let plan=plans.get(list)
 if(plan===null)return null
 const match=plan?.find(v=>v.inherit===inherit&&v.parentStyle===parentStyle)
 if(match){budget.shared=(budget.shared||0)+list.length;return match.lines}
 if(!plan&&!list.every(e=>e.type==='LINE'&&e.isVisible!==false)){
 plans.set(list,null);return null
 }
 const lines=list.map(e=>{
 const l=e.layer==='0'?inherit:e.layer||'0'
 return {a:[e.startPoint.x,e.startPoint.y],b:[e.endPoint.x,e.endPoint.y],l,s:styleFor(e,l,parentStyle)}
 })
 const variants=plan||[]
 if(variants.length>=4)variants.shift()
 variants.push({inherit,parentStyle,lines})
 plans.set(list,variants)
 return lines
 }
 const splines=new WeakMap()
 const special=new Set(['REGION','3DSOLID','MLINE','TOLERANCE','MULTILEADER','ACAD_TABLE'])
 function* walk(list,T,inherit,depth,parentStyle,parent=-1){
 const order=[],sort=sortTables.get(list[0]?.ownerBlockRecordSoftId)
 if(sort)scene.sorts++
 for(let e of list){
 const record={id:sort?parseInt(sort.get(e.handle)||e.handle,16):0,from:result.length}

 const T0=T
 const mirror=e.extrusionDirection?.z<-.9999&&['ARC','CIRCLE','INSERT','TEXT','LWPOLYLINE','SOLID'].includes(e.type)
 if(mirror)T=placed(T0,[0,0],[0,0],-1,1,0)

 visits++
 check(e.type)
 if(interactive&&!(visits%4096)&&performance.now()-tick>65){
 yield budget
 tick=performance.now()
 }
 let l=e.layer==='0'?inherit:e.layer||'0'
 let stat=scene.counts[e.type]??={total:0,skip:0,approx:0,hidden:0}
 stat.total++
 let style=styleFor(e,l,parentStyle)
 if(e.isVisible===false)stat.hidden++
 let xy=v=>[v.x,v.y],line=(a,b)=>{if(result.length>=budget.limit)check(e.type,result.length+1);result.push({p:T(a),q:T(b),l})}
 function arc(center,r,a,sweep){

 const [aa,ab,ac,ad]=T.matrix,c=T(center),u=[r*aa,r*ab],v=[r*ac,r*ad]
 let radius=Math.hypot(...u),uniform=radius>0&&Math.abs(Math.hypot(...v)-radius)<radius*1e-7&&Math.abs(u[0]*v[0]+u[1]*v[1])<radius*radius*1e-7
 let R=Math.max(radius,Math.hypot(...v))
 let count=Math.min(512,Math.max(3,Math.ceil(Math.abs(sweep)/Math.max(.0001,2*Math.acos(Math.max(.98,1-tolerance/(R||1)))))))
 check(e.type,result.length+count)
 let at=i=>{const t=a+i*sweep/count;return [center[0]+r*Math.cos(t),center[1]+r*Math.sin(t)]}
 let prev=T(at(0)),start=Math.atan2(prev[1]-c[1],prev[0]-c[0])
 for(let i=0;i<count;i++){
 let next=T(at(i+1))
 result.push(uniform?{p:prev,q:next,l,arcLen:radius*Math.abs(sweep)/count,arcRadius:radius,arcCenter:i===0?c:undefined}:{p:prev,q:next,l})
 prev=next
 }
 if(!uniform&&sweep)markEllipse(result,result.length-count,T,center,{u:[r,0],v:[0,r],a,s:sweep})
 if(uniform&&sweep&&Math.abs(sweep)<2*Math.PI){
 const curve={p:c,r:radius,start,sweep:sweep*Math.sign(cross(u,v)),parts:result.slice(-count)}
 const desc={value:curve}
 for(const o of curve.parts)Object.defineProperty(o,arcPart,desc)
 }
 }
 function issue(label){
 if(scene.issues.length>=200)return
 const location=[e.insertionPoint,e.startPoint,e.position,e.definitionPoint,e.leftUpPoint,e.center,e.vertices?.[0]].find(v=>v&&Number.isFinite(v.x)&&Number.isFinite(v.y))
 const point=location?T([location.x,location.y]):parent>=0?scene.instances[parent].origin:null
 scene.issues.push({point,title:label+' · '+e.type+' #'+e.handle+' · '+l})
 }
 let first=result.length,extra=false,flagged=false
 switch(e.type){
 case 'XLINE':case 'RAY':{
 const p=T(pt(e.firstPoint)),v=sub(T(add(pt(e.firstPoint),pt(e.unitDirection))),p)
 if(Math.hypot(...v)>0){
 record.item={p,v,l,s:style,ray:e.type==='RAY'};scene.guides.push(record.item);extra=true}
 break}
 case '3DFACE':{
 const vs=[e.corner1,e.corner2,e.corner3,e.corner4||e.corner3].map(pt)
 for(let j=0;j<4;j++)if(!(e.flag&(1<<j))&&dist(vs[j],vs[(j+1)%4])>0)line(vs[j],vs[(j+1)%4])
 break}
 case 'POLYLINE3D':{
 const vs=e.vertices.map(pt)
 for(let j=1;j<vs.length+Number(!!(e.flag&1));j++)line(vs[j-1],vs[j%vs.length])
 break}
 case 'LINE':{
 if(!depth){line(xy(e.startPoint),xy(e.endPoint));break}
 let pair=templates.get(e)
 if(!pair){pair=[xy(e.startPoint),xy(e.endPoint)];templates.set(e,pair)}
 else budget.reused++
 line(pair[0],pair[1]);break}
 case 'CIRCLE':{
 let p=xy(e.center),r=e.radius,s=dist(T(p),T(add(p,[r,0])))
 if(Math.abs(s-dist(T(p),T(add(p,[0,r]))))>1e-6)arc(p,r,0,2*Math.PI)
 else result.push({p:T(p),r:s,l});break}
 case 'ARC':arc(xy(e.center),e.radius,e.startAngle,(e.endAngle-e.startAngle+2*Math.PI)%(2*Math.PI));break
 case 'POLYLINE2D':
 case 'LWPOLYLINE':{
 let vs=e.vertices
 const extraSide=e.type==='LWPOLYLINE'&&(e.flag&512)&&!(e.flag&1)&&vs.length>1
 if(extraSide)scene.closed++
 const vertices=[]
 const [aa,ab,ac,ad]=T.matrix,ax=[aa,ab],ay=[ac,ad]
 const scale=Math.hypot(...ax),handed=Math.sign(cross(ax,ay))
 for(let i=1;i<vs.length+Number(!!(e.flag&1)||!!extraSide);i++){
 check(e.type,result.length+1)
 const begin=result.length
 let v=vs[i-1],a=xy(v),b=xy(vs[i%vs.length]),f=v.bulge
 vertices.push({p:T(a),bulge:(f||0)*handed,start:(v.startWidth??e.constantWidth??0)*scale,end:(v.endWidth??e.constantWidth??0)*scale})
 if(!f)result.push({p:vertices.at(-1).p,q:T(b),l})
 else{let d=sub(b,a),o=add(add(a,mul(d,.5)),mul([-d[1],d[0]],(1-f*f)/(4*f)))
 arc(o,dist(a,o),angle(sub(a,o)),4*Math.atan(f))}
 const width=Math.abs(((v.startWidth??e.constantWidth??0)+(v.endWidth??e.constantWidth??0))/2)
 if(width)scene.widths++
 for(let j=begin;j<result.length;j++){
 if(i===vs.length&&extraSide)result[j].closing=true
 if(width)result[j].width=width*scale
 }
 }
 const closed=!!(extraSide||e.flag&1)
 if(!closed&&vs.length)vertices.push({p:T(xy(vs.at(-1))),bulge:0,start:0,end:0})
 if(result.length>first&&vertices.length>1&&(!vertices.some(v=>v.bulge)||(Math.abs(Math.hypot(...ax)-Math.hypot(...ay))<1e-7&&Math.abs(ax[0]*ay[0]+ax[1]*ay[1])<1e-7))){
 for(let j=first+1;j<result.length;j++)Object.defineProperty(result[j],'inPoly',{value:true})
 Object.defineProperty(result[first],'sourcePoly',{value:{closed,vertices,parts:result.slice(first)}})
 }
 break}
 case 'IMAGE':{
 if(!e.position||!e.uPixel||!e.vPixel||!e.imageSize)break
 const start=T(pt(e.position)),u=vectorThrough(T,mul(pt(e.uPixel),e.imageSize.x)),v=vectorThrough(T,mul(pt(e.vPixel),e.imageSize.y))
 const def=db.objects?.IMAGEDEF?.find(d=>d.handle===e.imageDefHandle)
 scene.references.push({kind:'IMAGE',layer:l,name:def?.fileName?.split(/[\\/]/).pop()||'#'+e.handle,matrix:[...u,...v,...start]})
 break}
 case 'WIPEOUT':case 'OLE2FRAME':{
 try{extra=addMedia(e,T,l,style,scene)
 if(extra)record.item=(e.type==='WIPEOUT'?scene.masks:scene.inserts).at(-1)}catch{extra=false}
 break}
 case 'POINT':scene.points.push({p:T(pt(e.position)),s:style,l});record.item=scene.points.at(-1);extra=true;break
 case 'ELLIPSE':
 case 'SPLINE':
 case 'LEADER':{
 let scale=Math.max(dist(T([0,0]),T([1,0])),dist(T([0,0]),T([0,1])),1e-9)
 const basis=e.type==='ELLIPSE'?ellipseBasis(e):null
 let vs
 if(e.type==='SPLINE'){
 const cached=splines.get(e)
 if(cached?.scale===scale)vs=cached.points
 else{
  vs=splinePts(e,tolerance*curveFactor/scale)
  if(curveFactor>1&&vs.length>2){
   // Bounded iterative chord simplification for dense knot/fit points.
   const flags=new Uint8Array(vs.length),stack=[0,vs.length-1]
   flags[0]=flags[vs.length-1]=1
   let steps=vs.length*24
   while(stack.length&&steps>0){
    const end=stack.pop(),start=stack.pop(),a=vs[start],b=vs[end],dx=b[0]-a[0],dy=b[1]-a[1],den=dx*dx+dy*dy
    let worst=(tolerance*curveFactor/scale)**2,split=-1
    for(let j=start+1;j<end;j++){
     const u=vs[j][0]-a[0],w=vs[j][1]-a[1]
     const t=den?Math.min(1,Math.max(0,(u*dx+w*dy)/den)):0
     const error=(u-t*dx)**2+(w-t*dy)**2
     if(error>worst){worst=error;split=j}
     steps--
    }
    if(split>0){flags[split]=1;stack.push(start,split,split,end)}
   }
   if(!stack.length)vs=vs.filter((_,j)=>flags[j])
  }
  splines.set(e,{scale,points:vs})
 }
 scene.splineLines=(scene.splineLines||0)+Math.max(0,vs.length-1)
 }else vs=basis?ellipsePts(e,basis):e.vertices.map(pt)
 if(vs.every(q=>q.every(Number.isFinite)))for(let i=1;i<vs.length;i++)line(vs[i-1],vs[i])
 if(basis)markEllipse(result,first,T,pt(e.center),basis)
 break}
 case 'SOLID':
 case 'HATCH':{
 let loops=e.type==='SOLID'?[[e.corner1,e.corner2,e.corner4||e.corner3,e.corner3].map(pt)]:(e.boundaryPaths||[]).map(boundary)
 loops=loops.filter(v=>v.length>=3&&v.every(q=>q.every(Number.isFinite))).map(v=>v.map(T))
 if(loops.length){
 if(e.type==='HATCH'&&loops.length>1&&e.hatchStyle){
 const before=loops.length
 if(before<=512)loops=hatchLoops(loops,e.hatchStyle)
 else scene.largeHatches=(scene.largeHatches||0)+1
 scene.islandChanges=(scene.islandChanges||0)+before-loops.length
 }
 let defs=(e.definitionLines||[]).slice(0,64).map(f=>patternRow(f,T))
 scene.fills.push({loops,context:db.hatchContexts?.get(e.handle),hatch:e.type==='HATCH',s:style,l,solid:e.type==='SOLID'||!!e.solidFill,defs});record.item=scene.fills.at(-1);extra=true
 if(unresolved&&e.type==="HATCH")unresolved.fills.push([record.item,e.handle])
 }
 break}
 case 'VIEWPORT':
 if(e.viewportId>1&&e.viewHeight>0&&e.width>0&&e.height>0&&e.status!==-1&&!(e.statusBitFlags&131072)){
 record.item={...e,l,s:style};scene.views.push(record.item)
 }
 extra=true;break
 case 'REGION':case '3DSOLID':{
 let mesh=depth&&templates.get(e)
 if(!mesh){
 const stats={}
 mesh={edges:brepEdges(e,stats),detail:stats}
 if(depth)templates.set(e,mesh)
 }else budget.reused++
 const {detail,edges}=mesh
 check(e.type,edges.length+result.length)
 for(const [p,q] of edges){line(p,q);if(detail.extended)result.at(-1).curve122=true}
 if(edges.length){
 scene.projected=(scene.projected||0)+(detail.curves||0)
 scene.omittedEdges=(scene.omittedEdges||0)+(detail.omitted||0)
 }
 break}
 case 'TOLERANCE':case 'MULTILEADER':case 'MLINE':
 annotationGeometry(e,line,text=>addText(text,T,style,result,l,textStyles),dims.get(e.styleName))
 break
 case 'ACAD_TABLE':
 case 'DIMENSION':
 case 'INSERT':{
 if(e.type==='DIMENSION')auditLinear(e,scene)
 const table=e.type==='ACAD_TABLE'
 let b=(e.blockRecordHandle&&byHandle.get(e.blockRecordHandle))||blocks.get(e.name)
 if(!b||!b.entities?.length){
 if(e.type==='DIMENSION'&&fallbackDimension(e,dims.get(e.styleName),line,text=>addText(text,T,style,result,l,textStyles))){
 scene.dimensionFallback=(scene.dimensionFallback||0)+1;break
 }
 scene.unresolved=(scene.unresolved||0)+1;issue(b?.xrefPath?'외부 참조':'블록 누락');flagged=true
 }
 if(!b)break
 if(depth>=32){issue('중첩 한도');flagged=true;break}
 let cyclic=false
 for(let i=parent;i>=0;i=scene.instances[i].parent)if(b.handle&&scene.instances[i].reference===b.handle){cyclic=true;break}
 if(cyclic){issue('순환 참조');flagged=true;break}
 if(/^\*U[0-9]+$/i.test(b.name))scene.dynamic=(scene.dynamic||0)+1
 let ins=e.type==='INSERT'||table,origin=ins?xy(table?e.startPoint:e.insertionPoint):[0,0],base=ins&&b.basePoint?xy(b.basePoint):[0,0]
 const node={layerHandle:scene.styles[style]?.handle,layer:l,invisible:e.isVisible===false,external:!!b.xrefPath,name:b.name,handle:e.handle,reference:b.handle,parent,first,kind:e.type,origin:T(origin),rotation:e.rotation||0,scale:[e.xScale??1,e.yScale??1]}
 const id=scene.instances.push(node)-1
 const transform=placed(T,origin,base,e.xScale??1,e.yScale??1,e.rotation||0)
 if(b.xrefPath)scene.references.push({kind:'XREF',layer:l,name:b.name,matrix:transform.matrix})
 const plan=b.entities&&linePlan(b.entities,l,style)
 if(plan&&result.length+plan.length<=budget.limit&&visits+plan.length<=budget.visitLimit){
 const count=scene.counts.LINE??={total:0,skip:0,approx:0,hidden:0}
 count.total+=plan.length
 const [a,b,c,d,x,y]=transform.matrix
 for(const part of plan){
 const p=part.a,q=part.b
 result.push({p:[a*p[0]+c*p[1]+x,b*p[0]+d*p[1]+y],q:[a*q[0]+c*q[1]+x,b*q[0]+d*q[1]+y],l:part.l,s:part.s,block:id})
 }
 visits+=plan.length
 budget.fastLines=(budget.fastLines||0)+plan.length
 record.children=[{from:first,to:result.length}]
 if(interactive&&performance.now()-tick>65){check('LINE');yield budget;tick=performance.now()}
 }else record.children=yield* walk(b.entities||[],transform,l,depth+1,style,id)
 record.from=result.length
 for(let att of e.attribs||[]){
 if((att.flags&1)||att.isVisible===false)continue
 const old=result.length
 addText(att,T,styleFor(att,att.layer||l,style),result,att.layer==='0'?l:att.layer||l,textStyles)
 if(!att.startPoint&&!att.insertionPoint)for(let j=old;j<result.length;j++)result[j].added=true
 }
 node.end=result.length
 extra=true;break}
 case 'ATTDEF':
 if((e.flags&1)||(!(e.flags&2)&&depth)){extra=true;break}
 addText(e,T,style,result,l,textStyles);break
 case 'ATTRIB':case 'MTEXT':case 'TEXT':addText(e,T,style,result,l,textStyles);if(Math.abs(e.direction?.y)>.01)scene.turned++;break
 }
 if(special.has(e.type)){
 if(result.length>first)stat.approx++
 for(let i=first;i<result.length;i++)result[i].supplement=true
 }
 if(['3DFACE','POLYLINE3D','ATTDEF'].includes(e.type))for(let j=first;j<result.length;j++)result[j].added=true
 T=T0
 check(e.type)
 if(record.item&&parent>=0)record.item.block=parent
 record.to=result.length
 // Adjacent plain rows share one paint-order range unless SORTENTSTABLE reorders them.
 const last=order.at(-1)
 if(!sort&&!record.item&&!record.children&&last&&!last.item&&!last.children&&last.to===record.from)last.to=record.to
 else order.push(record)
 if(e.isVisible===false){
 if(record.item)record.item.invisible=true
 for(let j=first;j<result.length;j++)result[j].invisible=true
 if(record.children){
 const suppress=children=>{for(let child of children){
 if(child.item)child.item.invisible=true
 if(child.children)suppress(child.children)
 }}
 suppress(record.children)
 }
 }
 if(!extra&&result.length===first){if(!flagged)issue(e.type==='IMAGE'?'이미지 연결 확인':'변환 제외');stat.skip++;skip++;if(scene.excluded.length<40)scene.excluded.push([e.type,e.handle,l].join(' · '))}
 else if(['3DFACE','POLYLINE3D','ARC','ELLIPSE','SPLINE','POLYLINE2D','LWPOLYLINE','LEADER','MTEXT','TEXT','DIMENSION','HATCH','VIEWPORT','WIPEOUT','OLE2FRAME'].includes(e.type))stat.approx++
 if(depth===0&&result.length>first){
 const entity={handle:e.handle,type:e.type,start:first,end:result.length}
 const desc={value:entity}
 for(let j=first;j<result.length;j++)Object.defineProperty(result[j],'rootEntity',desc)
 }
 if(!extra)for(let i=first;i<result.length;i++){result[i].s=style;if(parent>=0)result[i].block=parent;if(e.isVisible===false)result[i].invisible=true}
 if(['ARC','LWPOLYLINE','ELLIPSE','POLYLINE2D','SPLINE'].includes(e.type)){
 const count=result.length-first
 for(let i=first;i<result.length;i++){result[i].group=first;result[i].count=count}
 }
 }
 return sort?order.sort((a,b)=>a.id-b.id):order
 }
 let z=0
 function assign(order){
 for(let rec of order){
 if(rec.children)assign(rec.children)
 if(rec.item)rec.item.z=z++
 for(let j=rec.from;j<rec.to;j++)result[j].z=z++
 }
 }
 assign(yield* walk(sheet?sheet.entities:blocks.get('*Model_Space')?.entities?.length?blocks.get('*Model_Space').entities:db.entities,affine(1,0,0,1,0,0),'0',0))
 return {...scene,rows:result,skip,unit:({1:25.4,2:304.8,4:1,5:10,6:1000})[db.header?.INSUNITS]||0}
}
