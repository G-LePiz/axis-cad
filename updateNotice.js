// The native bridge passes a bounded plain text summary. Never render HTML.
const installedSummary=/*installedSummary*/null
function renderChangeList(list,source){
 list.replaceChildren()
 if(typeof source==='string'){
  for(const line of source.split('\n').slice(0,3)){
   const m=/^(새 기능|개선|수정)\t([^<>\u0000-\u001f]{1,90})$/u.exec(line)
   if(!m)continue
   const item=document.createElement('li'),tag=document.createElement('span')
   tag.dataset.kind=m[1];tag.textContent=m[1]
   item.append(tag,document.createTextNode(m[2]))
   list.append(item)
  }
 }
 list.hidden=!list.childElementCount
 list.scrollTop=0
}
function installedChanges(){
 const [build,...lines]=installedSummary.split('\n')
 menu('AXIS CAD '+build.split(' ')[0],[],()=>{},'설치된 버전의 변경 내용입니다.')
 const list=document.createElement('ul')
 list.className='releaseList'
 renderChangeList(list,lines.join('\n'))
 items.append(list)
}
let updateRequestSequence=0
let activeUpdateRequest=0
let updatePhase=''
let updateBytes=0

function showUpdateScreen(title,message,{cancel='취소',action='',progress=false}={}){
 updateDialog.dataset.phase=updatePhase
 updateTitle.textContent=title
 updateMessage.textContent=message
 updateMessage.hidden=!message
 renderChangeList(updateChanges,'')
 updateDataNotice.hidden=true
 updateAdvice.hidden=true
 updateProgress.hidden=!progress
 updateMeter.removeAttribute('value')
 updatePercent.textContent=''
 updateCancel.textContent=cancel
 updatePrimary.textContent=action
 updatePrimary.hidden=!action
 updatePrimary.disabled=false
 if(updateDialog.open&&!action)updateCancel.focus()
}
function checkAppUpdate(){
 if(updateDialog.open&&updatePhase!=='error')return
 releaseBar.hidden=true
 activeUpdateRequest=++updateRequestSequence
 updatePhase='checking'
 showUpdateScreen('최신 버전 확인 중','GitHub Releases에 연결하고 있어요.',{progress:true})
 if(!updateDialog.open)updateDialog.showModal()
 try{Device.openUpdates(activeUpdateRequest)}
 catch{onUpdateState(activeUpdateRequest,'error','업데이트 기능을 열 수 없어요.')}
}
function closeAppUpdate(){
 if(!updateDialog.open)return false
 const request=activeUpdateRequest
 activeUpdateRequest=0
 updatePhase=''
 updateDialog.close()
 Device.cancelUpdate(request)
 return true
}
updateDialog.addEventListener('cancel',event=>{
 event.preventDefault()
 closeAppUpdate()
})
updateCancel.onclick=closeAppUpdate

async function acceptAppDownload(){
 const request=activeUpdateRequest
 updatePrimary.disabled=true
 try{
  await flushDraft()
  if(request!==activeUpdateRequest)return
  if(dirty&&backupState.textContent==='자동 저장 실패'){
   updateAdvice.textContent='자동 저장에 실패했어요. 창을 닫고 도면의 사본을 저장한 뒤 다시 시도하세요.'
   updateAdvice.hidden=false
   updatePrimary.disabled=false
   return
  }
  Device.downloadUpdate(request)
 }catch{
  onUpdateState(request,'error','다운로드를 시작할 수 없어요.')
 }
}
updatePrimary.onclick=()=>{
 if(updatePhase==='confirm')return acceptAppDownload()
 if(updatePhase==='error')return checkAppUpdate()
 if(updatePhase==='permission'){
  updatePrimary.disabled=true
  Device.openUpdateSettings(activeUpdateRequest)
 }
}
function onUpdateState(request,phase,...details){
 if(request!==activeUpdateRequest||!updateDialog.open)return
 const previousPhase=updatePhase
 updatePhase=phase
 switch(phase){
  case 'confirm': {
   const [version,bytes,notes,metered]=details
   const size=(bytes/1000000).toFixed(1)
   updateBytes=bytes
   showUpdateScreen('AXIS CAD '+version,'GitHub Releases · '+size+' MB',{cancel:'나중에',action:'다운로드'})
   renderChangeList(updateChanges,notes)
   updateDataNotice.hidden=!metered
   updateAdvice.textContent=dirty
    ?'설치하면 앱이 종료돼요. 사본을 먼저 저장하려면 나중에를 누르세요.'
    :'다운로드 후 Android에서 설치를 확인할 수 있어요.'
   updateAdvice.hidden=false
   break
  }
  case 'download': {
   const [percent]=details
   if(previousPhase!==phase){
    showUpdateScreen('업데이트 다운로드 중','',{progress:true})
   }
   updateMeter.value=percent
   updatePercent.textContent=percent+'%'
   updatePercent.dataset.size=updateBytes?(updateBytes*percent/1e8).toFixed(1)+' / '+(updateBytes/1e6).toFixed(1)+' MB':''
   if(percent===100)updateTitle.textContent='설치 파일 확인 중'
   break
  }
  case 'verifying':
   showUpdateScreen('설치 파일 확인 중','APK 무결성과 배포 인증서를 다시 확인하고 있어요.')
   break
  case 'permission':
   showUpdateScreen('설치 권한 확인','Android 설정에서 AXIS CAD의 앱 설치를 허용하면 설치를 계속할 수 있어요.',{action:'설정 열기'})
   break
  case 'settings':
   showUpdateScreen('설치 권한 확인 중','Android 설정에서 돌아오면 설치 권한을 확인해요.')
   break
  case 'current':
   showUpdateScreen('최신 버전이에요','현재 설치된 AXIS CAD가 최신 버전입니다.',{cancel:'닫기'})
   break
  case 'error':
   showUpdateScreen('업데이트를 완료하지 못했어요',details[0],{cancel:'닫기',action:'다시 시도'})
   break
  case 'installer':
   closeAppUpdate()
   break
 }
}
let releaseCandidate=0
const autoUpdateEnabled=()=>localStorage.getItem('axis.notify')!=='off'
function onReleaseAvailable(code,version,notes=''){
 if(!window.Device?.requestVersion||!Number.isSafeInteger(code)||code<=Device.installedBuild()||
 !/^\d{1,6}(\.\d{1,6}){2}$/.test(version)||!autoUpdateEnabled())return
 if(code<releaseCandidate)return
 releaseCandidate=code
 if(code===Number(localStorage.getItem('axis.skipCode'))&&Date.now()<Number(localStorage.getItem('axis.skipUntil')))return
 renderChangeList(releaseNotes,notes)
 releaseName.textContent='AXIS CAD '+version
 releaseBar.hidden=updateDialog.open
}
releaseLater.onclick=()=>{
 releaseBar.hidden=true
 localStorage.setItem('axis.skipCode',releaseCandidate)
 localStorage.setItem('axis.skipUntil',Date.now()+24*60*60*1000)
 say('이 버전의 알림을 하루 동안 숨깁니다.')
}
releaseNow.onclick=()=>checkAppUpdate()
function updateNoticeSettings(){
 const enabled=autoUpdateEnabled()
 menu('업데이트 알림',[enabled?'자동 확인 끄기':'자동 확인 켜기','지금 확인','설치 버전 변경 내용'],t=>{
 if(t==='설치 버전 변경 내용')return installedChanges()
 if(t==='지금 확인')return checkAppUpdate()
 localStorage.setItem('axis.notify',enabled?'off':'on')
 releaseBar.hidden=true
 if(!enabled){
 localStorage.removeItem('axis.skipUntil')
 Device.requestVersion()
 }
 say(enabled?'시작할 때 자동 확인 꺼짐':'시작할 때 자동 확인 켜짐')
 },'시작할 때 자동 확인 '+(enabled?'켜짐':'꺼짐')+' · 새 버전이 있으면 앱 안에서 알려드려요. 나중에를 누르면 같은 버전의 알림을 하루 동안 숨깁니다.')
}
let lastNoticeCheck=0
function checkOnLaunch(){
 if(!window.Device?.requestVersion||!autoUpdateEnabled()||document.hidden)return
 if(lastNoticeCheck&&Date.now()-lastNoticeCheck<6*3600000)return
 lastNoticeCheck=Date.now()
 Device.requestVersion()
}
window.addEventListener('load',checkOnLaunch,{once:true})
document.addEventListener('visibilitychange',checkOnLaunch)
