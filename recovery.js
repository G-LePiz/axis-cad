let backupTimer=0,backupQueued=false,writing=null
function draftView(){
 if(paper)return null
 return {center:world([W/2,H/2]),scale:k}
}
function resumeView(v){
 if(!Array.isArray(v?.center)||v.center.length!==2||!v.center.every(Number.isFinite)||!Number.isFinite(v.scale)||v.scale<1e-10||v.scale>1e10)return
 const [u,t]=v.center
 if(!Number.isFinite(u*v.scale)||!Number.isFinite(t*v.scale))return
 autoFit=false;k=v.scale;x=W/2-u*k;y=H/2+t*k;draw()
}
function serializeWork(){
 return project?.source?packProject(true):new TextEncoder().encode(JSON.stringify({fieldCAD:2,unit:sourceUnit,book:book(),site:siteState(),studio:studioState(),hidden:[...hidden],layer,rows:portableRows(rows),view:draftView()}))
}
function recoveryDB(){
 return new Promise((resolve,reject)=>{
 const req=indexedDB.open('axis-recovery',1)
 req.onupgradeneeded=()=>req.result.createObjectStore('work')
 req.onerror=()=>reject(req.error)
 req.onsuccess=()=>resolve(req.result)
 })
}
async function draft(value){
 if(window.Device){
 if(value===null)return Device.clearDraft()
 if(value){
 const {name,data}=value
 if(!Device.beginDraft(name,data.length))throw Error('복구본 준비 실패')
 try{
 for(let i=0;i<data.length;i+=196608){
 let raw=''
 const end=Math.min(data.length,i+196608)
 for(let j=i;j<end;j+=16384)raw+=String.fromCharCode(...data.subarray(j,Math.min(j+16384,end)))
 if(!Device.appendDraft(btoa(raw)))throw Error('복구본 기록 실패')
 }
 }catch(e){Device.abortDraft();throw e}
 return
 }
 const header=Device.draftHeader()
 if(!header)return null
 try{
 const [name,len]=header.split('\n'),data=new Uint8Array(Number(len))
 for(let i=0;i<data.length;){
 const chunk=atob(Device.draftChunk())
 if(!chunk.length||i+chunk.length>data.length)throw Error('복구본 길이 오류')
 for(let j=0;j<chunk.length;j++)data[i++]=chunk.charCodeAt(j)
 }
 return {name,data}
 }finally{Device.endRead()}
 }
 const db=await recoveryDB()
 return new Promise((resolve,reject)=>{
 const tx=db.transaction('work',value===undefined?'readonly':'readwrite'),s=tx.objectStore('work')
 const req=value===undefined?s.get('latest'):value===null?s.delete('latest'):s.put(value,'latest')
 tx.oncomplete=()=>{db.close();resolve(req.result)}
 tx.onabort=()=>{db.close();reject(tx.error)}
 })
}
function scheduleDraft(){
 clearTimeout(backupTimer);backupQueued=true
 backupTimer=setTimeout(flushDraft,1200)
}
async function flushDraft(){
 while(writing)await writing
 if(!backupQueued)return
 writing=writeQueued()
 try{await writing}finally{writing=null}
}
async function writeQueued(){
 if(!backupQueued)return
 clearTimeout(backupTimer);backupQueued=false
 try{
 const name='AXIS-'+Date.now()+(project?.source?'.fcad':'.json')
 await draft({name,data:serializeWork()})
 backupState.textContent='자동 저장됨';backupState.title=name
 }catch(e){backupState.textContent='자동 저장 실패';logIssue('자동 저장',e);say('자동 저장 실패 · 사본을 저장하세요')}
}
window.addEventListener('pagehide',flushDraft)
document.addEventListener('visibilitychange',()=>{if(document.hidden)flushDraft()})
async function restoreDraft(){
 try{
 const work=await draft()
 if(!work)return say('저장된 복구본이 없습니다')
 if(dirty&&!await ask('자동 저장본을 열까요?','현재 작업을 닫고 마지막 자동 저장본을 열어요.','열기'))return
 await openFile(new File([work.data],work.name),true)
 }catch(e){say('복구 실패 · '+e.message)}
}
