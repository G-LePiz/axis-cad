// FCAD v1: 8 byte header, original DWG/DXF, UTF-8 manifest with a sparse edit list.
// Unchanged rows retain source order. Compact runs avoid copying full geometry.
// Detect accidental corruption in the saved edits as well as the source.
function editCheck(state){
 let crc=-1
 for(const byte of new TextEncoder().encode(JSON.stringify(state))){
 crc^=byte
 for(let n=0;n<8;n++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)
 }
 return (~crc)>>>0
}
function packProject(recovery=false){
 const {source,model}=project,base=model.rows
 let runs=[],i=0,j=0,index
 while(i<rows.length&&j<base.length){
  if(rows[i]===base[j]){
   let start=j
   do{i++;j++}while(i<rows.length&&j<base.length&&rows[i]===base[j])
   runs.push([start,j-start])
  }else{
   // Edits replace a row, deletions remove a row, new objects are appended.
   if(!index)index=new Map()
   if(!index.size)for(let n=j;n<base.length;n++)index.set(base[n],n)
   let n=index.get(rows[i])
   if(n===undefined)runs.push(rows[i++])
   else if(n>j)j=n
   else throw Error('원본 순서가 변경됐습니다')
  }
 }
 while(i<rows.length)runs.push(rows[i++])
 const header=new Uint8Array(8);header.set([70,67,65,1])
 new DataView(header.buffer).setUint32(4,source.bytes.byteLength,true)
 const state={ext:source.ext,key:source.key,total:base.length,runs,book:book(),site:siteState(),studio:studioState(),hidden:[...hidden],layer}
 if(recovery)state.view=draftView()
 state.check=editCheck(state)
 const meta=new TextEncoder().encode(JSON.stringify(state))
 const bytes=new Uint8Array(8+source.bytes.byteLength+meta.length)
 bytes.set(header);bytes.set(new Uint8Array(source.bytes),8);bytes.set(meta,8+source.bytes.byteLength)
 return bytes
}
async function unpackProject(bytes){
 const view=new DataView(bytes)
 if(bytes.byteLength<9||view.getUint32(0)!==0x46434101)throw Error('FCAD 형식 오류')
 const end=view.getUint32(4,true)+8
 if(end>=bytes.byteLength)throw Error('FCAD 파일 손상')
 const m=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,end)))
 if(Object.hasOwn(m,'check')){
 const check=m.check;delete m.check
 if(editCheck(m)!==check)throw Error('FCAD 편집 기록 손상')
 }
 const original=bytes.slice(8,end),key=await fileKey(original)
 if(!['dwg','dxf'].includes(m.ext)||!Array.isArray(m.runs)||!Array.isArray(m.hidden)||!m.hidden.every(l=>typeof l==='string')||typeof m.layer!=='string'||(m.key&&m.key!==key))throw Error('FCAD 원본 확인 실패')
 return {original,m,key}
}
function restoreRows(m,base){
 if(m.total!==base.length){
 // v0.8–0.9.0 missed DWG bit 512. Expand old indices only after the edit list is applied.
 const previous=base.filter(o=>!o.curve122)
 const before=base.filter(o=>!o.supplement)
 const include=previous.length===m.total?o=>!o.curve122:o=>!o.supplement&&(before.length===m.total||(!o.closing&&!o.added))
 const old=base.filter(include)
 if(old.length!==m.total)throw Error('원본 도형 개수가 달라 복원할 수 없습니다')
 const edits=restoreRows(m,old),after=new Map(),retained=new Set(edits)
 let prev=null
 for(let o of base){
 if(include(o)){if(retained.has(o))prev=o}
 else {if(!after.has(prev))after.set(prev,[]);after.get(prev).push(o)}
 }
 const migrated=[...(after.get(null)||[])]
 for(let o of edits){migrated.push(o);if(after.has(o))for(const extra of after.get(o))migrated.push(extra)}
 return migrated
 }
 let list=[],end=0
 for(let item of m.runs){
  if(Array.isArray(item)){
   let [pos,n]=item
   if(!Number.isInteger(pos)||!Number.isInteger(n)||n<1||pos<end||pos+n>base.length)throw Error('FCAD 도형 참조 오류')
   end=pos+n
   for(let i=pos;i<end;i++)list.push(base[i])
  }else list.push(item)
  if(list.length>Math.max(500000,base.length+50000))throw Error('FCAD 도형 한도 초과')
 }
 return list
}
