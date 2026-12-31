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
 releaseBar.hidden=false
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
