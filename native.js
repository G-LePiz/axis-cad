// The AcDs segment table uses 12-byte disk entries (64-bit offset + 32-bit size).
// Read it independently of native struct alignment and verify all live ranges.
function readContextDocument(bytes){
 const payloads=[]
 let storage=null,summary=null,seen=false
 globalThis.axisPayloadRead=o=>payloads.push([o.handle,o.objectName,...o.axisPayload])
 globalThis.axisStorageStart=()=>{seen=true}
 globalThis.axisStorageRead=(segments,stream,data)=>{
 const active=segments.filter(s=>s.offset)
 if(active.some(s=>s.offset>stream.length||s.size>stream.length-s.offset))throw Error('AcDs 위치 오류')
 storage=stream.slice()
 summary={total:segments.length,live:active.length,records:data.records.length,schemas:data.schemes.length}
 }
 try{
 const doc=CAD.DwgReader.readFromStream(bytes)
 if(storage)doc.axisStorage=storage
 return {doc,summary,unread:seen&&!storage,payloads:JSON.stringify(payloads.sort()),count:payloads.length}
 }finally{delete globalThis.axisStorageStart;delete globalThis.axisPayloadRead;delete globalThis.axisStorageRead}
}
// Read optional DWG metadata omitted by LibreDWG. Restore both cursors so the
// auxiliary read cannot change the enclosing decoder's object traversal.
function scanMetadata(bytes,fast=true){
 const info={families:{},contexts:[],missing:0}
 const hex=h=>h.toString(16).toUpperCase()
 globalThis.axisContextReader=(reader,cls,obj)=>{
 const kind=cls?.dxfName,view=kind==='ACDB_HATCHVIEWCONTEXTDATA_CLASS'
 if(!view&&kind!=='ACDB_HATCHSCALECONTEXTDATA_CLASS')return
 const r=reader._objectReader,h=reader._handlesReader,p=r.positionInBits(),q=h.positionInBits()
 try{
 if(r.readBitShort()!==4){info.missing++;return}
 r.readBit();r.readBit()
 const id=hex(reader._handleReference()),vp=view?hex(reader._handleReference()):null
 info.contexts.push({kind,handle:hex(obj.handle),id,vp,view,raw:!!obj.axisPayload})
 }catch{info.missing++}finally{r.setPositionInBits(p);h.setPositionInBits(q)}
 }
 try{
 if(fast)globalThis.axisStyleIndex={}
 const input=readContextDocument(bytes),doc=input.doc
 info.indexed=!!doc.complete
 info.unread=input.unread;info.storage=input.summary;info.preserved=input.count
 for(const s of doc.textStyles){
 for(const [app,v] of s.extendedData||[]){
 if(app.name!=='ACAD')continue
 const family=v.records.find(r=>(r.code??r._code)===1000)
 const name=family?.value??family?._value
 if(typeof name==='string'&&name.length<128)info.families[s.name]=name
 }
 }
 }catch{info.partial=true}finally{delete globalThis.axisContextReader;delete globalThis.axisStyleIndex}
 if(fast&&(info.partial||info.missing))return scanMetadata(bytes,false)
 return info
}

// Start the independent metadata scan while the main decoder builds geometry.
// Only small context records cross the worker boundary. Keep a serial fallback.
function backgroundScan(bytes){
 if((typeof memoryHint==='number'&&memoryHint<768)||bytes.byteLength<524288||bytes.byteLength>16777216||navigator.hardwareConcurrency<2||navigator.deviceMemory<=2||!globalThis.Worker)return null
 let worker,url,timer,resolve
 const result=new Promise(done=>{resolve=done})
 function stop(value=null){
 clearTimeout(timer);worker?.terminate()
 if(url)URL.revokeObjectURL(url)
 worker=url=null;resolve(value)
 }
 try{
 const code=[document.getElementById('cadEngine').textContent,'\n',readContextDocument.toString(),'\n',scanMetadata.toString(),'\nself.onmessage=e=>self.postMessage(scanMetadata(e.data))']
 url=URL.createObjectURL(new Blob(code,{type:'text/javascript'}))
 worker=new Worker(url)
 worker.onmessage=e=>stop(e.data)
 worker.onerror=e=>{e.preventDefault();stop()}
 timer=setTimeout(()=>stop(),60000)
 worker.postMessage(bytes)
 return {result,stop}
 }catch{stop();return null}
}
function sourceMetadata(bytes,db,prepared){
 const info=prepared||scanMetadata(bytes)
 Object.assign(info,{decoded:new Set(),hatches:new Map(),views:0,scales:0,linked:0})
 const dictionaries=new Map((db.objects?.DICTIONARY||[]).map(o=>[o.handle,o]))
 const owners=new Map(),scales=new Map((db.objects?.SCALE||[]).map(s=>[s.handle,s]))
 const refs=new Set(db.tables.BLOCK_RECORD.entries.flatMap(b=>b.entities.filter(e=>e.type==='VIEWPORT').map(e=>e.handle)))
 for(let d of dictionaries.values()){
 const owner=dictionaries.get(d.ownerHandle)?.ownerHandle
 if(!owner)continue
 for(let kind of ['ACDB_ANNOTATIONSCALE_VIEW_COLLECTION','ACDB_ANNOTATIONSCALES']){
 const list=dictionaries.get(d.entries?.[kind])
 if(list)for(const id of Object.values(list.entries||{}))owners.set(id,owner)
 }
 }
 for(const {kind,handle,id,vp,view,raw} of info.contexts){
 const owner=owners.get(handle),scale=scales.get(id)
 if(!owner||!scale||!(scale.drawingUnits>0&&scale.paperUnits>0)){info.missing++;continue}
 info.ratios??=new Map();if(scale.paperUnits>0&&scale.drawingUnits>0)info.ratios.set(scale.name,scale.drawingUnits/scale.paperUnits)
 let entry=info.hatches.get(owner)
 if(!entry)info.hatches.set(owner,entry={views:new Map(),scale:null,ratios:info.ratios})
 if(view){info.views++;if(refs.has(vp)){entry.views.set(vp,scale.name);info.linked++}}
 else{entry.scale=scale.name;info.scales++}
 if(raw&&(!view||vp==='0'||refs.has(vp)))info.decoded.add(kind+'#'+handle)
 }
 delete info.contexts
 return info
}
function fontSummary(info){
 const names=Object.entries(info?.families||{}).map(([s,f])=>s+' → '+f)
 const a=info?.storage
 return [...(a?['AcDs 별도 판독 · 인덱스 '+a.total+'개 중 사용 '+a.live+'개 범위 확인 · 스키마 '+a.schemas+'개 · 레코드 '+a.records+'개']:[]),
 '해치 주석 원시 데이터 · '+(info?.preserved||0)+'건 · '+[...(info?.ratios?.keys()||[])].join(', '),
 '확장 글꼴 정보 · '+(names.join(', ')||'없음'),
 'Pretendard Variable · '+(info?.fontReady?'내장 글꼴 적용':'해당 없음 또는 대체 표시'),
 '해치 연결 · '+(info?.hatches.size||0)+'개 · 뷰 정보 '+(info?.views||0)+'건 · 축척 '+(info?.scales||0)+'건 · 유효한 뷰 연결 '+(info?.linked||0)+'건',
 ...(info?.partial?['보조 판독 불완전']:[])]
}
// Keep unchanged block definitions, insertions, layouts and paper-space objects.
// Compare identities while the original row graph still exists, including FCAD restores.
function editPlan(){
 const source=project.model.rows,base=new Set(source),now=new Set(rows)
 const remove=new Set(),added=[]
 for(const o of source)if(!now.has(o)){
 const root=o.rootEntity
 if(!root||!root.handle||!['LINE','CIRCLE','ARC','TEXT','MTEXT','LWPOLYLINE','POLYLINE2D','SPLINE','ELLIPSE'].includes(root.type))
 throw Error('블록 내부·치수 등 복합 객체 수정은 FCAD로 저장하세요.')
 remove.add(root)
 }
 for(const o of rows){
 if(remove.has(o.rootEntity))throw Error('원호·폴리선·여러 줄 문자의 일부를 변경했습니다. 원본 객체가 분해되지 않도록 FCAD로 저장하세요.')
 if(!base.has(o))added.push(o)
 }
 return {remove,added}
}
// Retain snapshots before the writer mutates document metadata.
function contentSnapshot(doc){
 const strings=[],files=[],geometry=new Map()
 for(const b of doc.blockRecords)for(const e of b.entities){
 const shape=geometryRecord(b,e)
 if(shape){
 if(geometry.has(e.handle))throw Error('도형 식별자가 중복되어 저장을 중단했습니다.')
 geometry.set(e.handle,shape)
 }
 if(['TEXT','MTEXT','ATTDEF','ATTRIB'].includes(e.objectName))
 strings.push(JSON.stringify([b.name,e.objectName,e.value]))
 if(e.objectName==='OLE2FRAME')files.push([b.name,e.binaryData.slice()])
 }
 return {geometry,strings:JSON.stringify(strings.sort()),files}
}
function verifyContent(before,after){
 if(before.geometry||after.geometry)verifyGeometry(before.geometry,after.geometry)
 if(before.strings!==after.strings)throw Error('재개방 시 도면 문자가 달라져 저장을 중단했습니다. FCAD를 사용하세요.')
 if(before.files.length!==after.files.length||before.files.some(([name,a],i)=>{
 const [other,b]=after.files[i]
 return name!==other||a.length!==b.length||a.some((v,j)=>v!==b[j])
 }))throw Error('삽입 문서 데이터가 달라져 저장을 중단했습니다. FCAD를 사용하세요.')
}
function structure(doc){
 const blocks=Array.from(doc.blockRecords,b=>{
 const types={}
 for(let ent of b.entities){
 const key=ent.objectName+(ent.objectName==='INSERT'?'/'+ent.block?.name:'')
 types[key]=(types[key]||0)+1
 }
 return [b.name,Object.entries(types).sort(),Array.from(b.entities).filter(o=>o.objectName==='VIEWPORT').map(o=>o.id).sort()]
 }).sort()
 return JSON.stringify([blocks,Array.from(doc.layouts,l=>[l.name,l.associatedBlock?.name]).sort()])
}
async function linkedDwg(){
 const {remove,added}=editPlan(),bytes=project.source.bytes
 if(!remove.size&&!added.length)return {data:new Uint8Array(bytes),message:'도형 변경 없음 · 원본 그대로 저장'}
 if(project.unknown?.length||project.warning&4)throw Error('지원하지 않는 객체의 연결 정보가 있어 DWG로 다시 쓰면 손실될 수 있습니다. 원본이 포함된 FCAD로 저장하세요.')
 await loadStage(16,'원본 구조 읽기')
 let {doc,payloads,count,unread}=readContextDocument(bytes)
 if(unread||count!==hatchCount(project)||(count&&!hasHatchData(project)))throw Error('AcDs 또는 해치 주석 정보를 모두 확인하지 못해 저장을 중단했습니다. FCAD로 저장하세요.')
 const storage=doc.axisStorage
 if(project.metadata?.preserved!==undefined&&project.metadata.preserved!==count)throw Error('해치 주석 정보가 달라 저장을 중단했습니다.')
 const objects=new Map(Array.from(doc.modelSpace.entities,e=>[e.handle.toString(16).toUpperCase(),e]))
 if(doc.blockRecords.count<project.definitions.length||[...doc.layouts].length<project.sheets.length+1)throw Error('원본 블록 또는 배치를 모두 읽지 못했습니다. FCAD로 저장하세요.')
 for(let root of remove){
 const entity=objects.get(root.handle.toUpperCase())
 if(!entity||entity.objectName!==(root.type==='POLYLINE2D'?'POLYLINE':root.type))throw Error('객체 참조를 대조하지 못했습니다. FCAD로 저장하세요.')
 doc.modelSpace.entities.remove(entity)
 }
 await loadStage(40,'모델 변경 적용')
 const expectedCount=objects.size-remove.size
 let snapshot,expected
 const data=encode(added,'dwg',doc,(d,emitted)=>{
 if(d.modelSpace.entities.count!==expectedCount+emitted)throw Error('모델 변경 개수가 일치하지 않습니다.')
 expected=structure(d)
 snapshot=contentSnapshot(d)
 })
 doc=null;objects.clear()
 await loadStage(70,'블록 및 배치 재검사')
 const verified=readContextDocument(data.buffer),check=verified.doc
 if(payloads!==verified.payloads)throw Error('해치 주석 정보가 바뀌어 저장을 중단했습니다. FCAD를 사용하세요.')
 if(storage&&(storage.length!==check.axisStorage?.length||storage.some((v,i)=>check.axisStorage[i]!==v)))throw Error('AcDs 데이터가 바뀌어 저장을 중단했습니다. FCAD를 사용하세요.')
 verifyContent(snapshot,contentSnapshot(check))
 if(structure(check)!==expected)throw Error('다시 연 파일의 블록 또는 배치가 달라 저장을 중단했습니다.')
 return {data,message:check.blockRecords.count+'개 블록 · '+([...check.layouts].length-1)+'개 배치 · 도형 '+snapshot.geometry.size+'개 및 문자·삽입 문서 확인'}
}
async function saveLinked(){
 if(studioColors.size&&!confirm('화면에서 지정한 층 색상은 구조 유지 사본에 반영되지 않습니다. 계속할까요?'))return
 busy.showModal()
 try{
 const output=await linkedDwg()
 busy.close()
 saveBytes('dwg',output.data)
 say(output.message+' · 저장 위치 확인')
 }catch(e){busy.close();logIssue('구조 유지 저장',e);menu('DWG 저장 중단',['FCAD로 저장'],()=>saveBytes('fcad',packProject()),e.message)}
}

function hatchCount(doc){
 return doc?.contextCount??(doc?.unknown?.reduce((n,line)=>n+Number(line.match(/HATCH(?:VIEW|SCALE)CONTEXTDATA_CLASS · (\d+)건/)?.[1]||0),0)||0)
}
function hasHatchData(doc){
 const m=doc?.metadata,n=hatchCount(doc)
 return !!(n&&m&&doc?.contextVerified!==false&&!m.partial&&!m.missing&&m.views+m.scales===n&&m.preserved===n)
}
function auxiliaryReport(doc){
 const m=doc?.metadata,n=hatchCount(doc),out=[]
 if(n)out.push('해치 주석 '+(hasHatchData(doc)?n+'건 판독 및 보존 가능':'일부 미확인'))
 if(m?.storage)out.push('AcDs 범위 검사 통과')
 if(m?.unread)out.push('AcDs 해석 불완전')
 return out.join(' · ')
}
