const deskState={motion:true,autoHide:false,width:208,grid:false,order:0,right:false,pen:false,light:false,quick:'',allTools:false,wideList:false,theme:'dark',recent:[],favorites:['거리','다중 선택','폴리선'],haptic:true}
function applyDesk(){
 document.body.classList.toggle('reverse',deskState.right)
 document.body.classList.toggle('day',deskState.light)
 applyTheme()
 document.body.classList.toggle('still',!deskState.motion)
 document.body.style.setProperty('--rail',deskState.width+'px')
 railSize.value=deskState.width
 pinTools.replaceChildren()
 for(const m of deskState.favorites){
 const b=document.createElement('button');b.textContent=m;b.onclick=()=>runTool(m);pinTools.append(b)
 }
 quickBtn.hidden=!deskState.quick
 quickBtn.textContent='★ '+deskState.quick
 try{localStorage.setItem('axis.workspace',JSON.stringify(deskState))}catch{}
}
function setFocus(on){
 document.body.classList.toggle('focusMode',on);exitFocus.hidden=!on
}
let systemBarStyle
function applyTheme(force=false){
 const systemDark=window.Device?.systemDark?.()??matchMedia('(prefers-color-scheme: dark)').matches
 const light=deskState.theme==='light'||deskState.theme==='system'&&!systemDark
 document.documentElement.classList.toggle('light',light)
 syncSystemBars(force)
}
function syncSystemBars(force=false){
 if(!window.Device?.setLightUi)return
 const root=document.documentElement
 const light=root.classList.contains('light')
 const home=!space3d.open&&(!fileHome.hidden||!library.hidden)
 const style=light+'|'+home
 if(!force&&style===systemBarStyle)return
 systemBarStyle=style
 const property=home?'--system-home-top':'--system-edit-top'
 Device.setLightUi(light,getComputedStyle(root).getPropertyValue(property).trim())
}
const systemBarObserver=new MutationObserver(()=>syncSystemBars())
for(const screen of [fileHome,library,space3d])systemBarObserver.observe(screen,{attributes:true,attributeFilter:['hidden','open']})
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>applyTheme())
function themeMenu(){
 const names={system:'시스템 설정 따라가기',light:'라이트',dark:'다크'}
 menu('화면 테마',Object.entries(names).map(([k,n])=>n+(deskState.theme===k?' ✓':'')),choice=>{
  deskState.theme=Object.keys(names).find(k=>choice.startsWith(names[k]));applyDesk()
 },'도면 배경은 화면 설정에서 따로 바꿀 수 있어요.')
}
function workspaceMenu(){
 menu('화면 설정',[deskState.motion?'애니메이션 끄기':'애니메이션 켜기',deskState.autoHide?'자동 숨김 끄기':'자동 숨김 켜기',deskState.right?'도구 왼쪽':'도구 오른쪽',deskState.light?'도면 어두운 배경':'도면 밝은 배경','도구 고정',deskState.pen?'손가락 필기 허용':'펜 전용 필기','집중 모드','즐겨찾기 편집',deskState.haptic?'진동 끄기':'진동 켜기'],t=>{
 if(t.startsWith('애니메이션')){deskState.motion=!deskState.motion;applyDesk();return}
 if(t.startsWith('자동 숨김')){deskState.autoHide=!deskState.autoHide;applyDesk();return}
 if(t==='즐겨찾기 편집')return editDock()
 if(t.startsWith('진동')){deskState.haptic=!deskState.haptic;applyDesk();pulse();return}
 if(t==='도구 고정')return menu('바로 가기',['해제','선','원','사각형',...kinds,...siteModes,...Object.keys(editHints)],m=>{
 deskState.quick=m==='해제'?'':m;applyDesk()
 })
 if(t==='집중 모드')return setFocus(true)
 if(t.startsWith('도구'))deskState.right=!deskState.right
 else if(t.includes('필기'))deskState.pen=!deskState.pen
 else deskState.light=!deskState.light
 applyDesk()
 },'넓은 화면에서 도구 위치를 바꿀 수 있어요. 밝은 배경은 2D 도면과 참조 이미지의 화면 색을 바꿉니다. 키보드 D 거리 · L 선 · F 전체 보기 · Esc 이동 · Ctrl Z/Y 취소 및 다시 실행')
}
exitFocus.onclick=()=>setFocus(false)
quickBtn.onclick=()=>select(deskState.quick)
try{
 const v=JSON.parse(localStorage.getItem('axis.workspace'))
 if(v){
 const valid=['선','원','사각형','문자','옮기기','복사','회전','자르기','삭제',...kinds,...siteModes,...Object.keys(editHints),...Object.keys(studioHints)]
 for(const key of ['recent','favorites'])if(Array.isArray(v[key]))deskState[key]=v[key].filter(t=>valid.includes(t)).slice(0,6)
 deskState.motion=v.motion!==false;deskState.autoHide=!!v.autoHide
 deskState.grid=!!v.grid
 if([0,1,2].includes(v.order))deskState.order=v.order
 if(Number.isInteger(v.width)&&v.width>=176&&v.width<=320)deskState.width=v.width
 deskState.haptic=v.haptic!==false
 deskState.allTools=!!v.allTools
 deskState.wideList=!!v.wideList
 deskState.theme=['system','light','dark'].includes(v.theme)?v.theme:'dark'
 deskState.pen=!!v.pen;deskState.right=!!v.right;deskState.light=!!v.light
 if(['선','원','사각형',...kinds,...siteModes,...Object.keys(editHints)].includes(v.quick))deskState.quick=v.quick
 }
}catch{}
applyDesk()
document.addEventListener('keydown',e=>{
 if(e.target.matches('input,select,textarea')||!fileHome.hidden||!library.hidden||panel.open||busy.open||updateDialog.open||e.altKey||e.repeat)return
 if(space3d.open){
 if(e.key==='Escape'){space3d.close();return}
 if(!document.body.classList.contains('paired')||space3d.contains(e.target))return
 }
 if(e.key==='Escape'){setFocus(false);select('이동');return}
 const key=e.key.toLowerCase()
 if(e.ctrlKey||e.metaKey){
 if(paper||!['z','y'].includes(key))return
 e.preventDefault()
 if(key==='z'&&!e.shiftKey)undo.click();else back(true)
 }else if(key==='f')fit()
 else if(!paper&&['l','d'].includes(key))select(key==='l'?'선':'거리')
})
function pulse(snap=false){
 if(!deskState.haptic)return
 if(snap===true&&window.Device?.snapPulse)Device.snapPulse()
 else window.Device?.pulse?.()
}
function runTool(m){
 if(m==='다시 실행')return back(true)
 if(m==='블록 삽입'){
 const names=[...blockDefs().keys()]
 if(!names.length)return say('다중 선택 → 완료 → 블록 만들기부터 진행하세요')
 return menu('삽입할 블록',names,name=>{insertName=name;select(m)})
 }
 if(m==='붙여넣기'&&!clipShapes.length)return say('다중 선택 → 완료 → 클립보드 복사부터 진행하세요')
 select(m)
}
function rememberTool(m){
 if(m==='이동'||deskState.recent[0]===m)return
 deskState.recent=[m,...deskState.recent.filter(t=>t!==m)].slice(0,6)
 applyDesk()
}
function dockMenu(){
 const favorites=deskState.favorites,recent=deskState.recent.filter(m=>!favorites.includes(m))
 const choices=[...favorites.map(t=>'★ '+t),...recent.map(t=>'최근 · '+t),'즐겨찾기 편집','화면 설정']
 menu('빠른 도구',choices,t=>{
 if(t==='화면 설정')return workspaceMenu()
 if(t==='즐겨찾기 편집')return editDock()
 runTool([...favorites,...recent][choices.indexOf(t)])
 })
}
function editDock(){
 const list=tools.flat().filter(t=>!['다시 실행','이동'].includes(t)).concat(siteModes)
 const opts=list.map(t=>(deskState.favorites.includes(t)?'★ ':'＋ ')+t)
 menu('즐겨찾기 · 최대 6개',opts,t=>{
 const m=list[opts.indexOf(t)],a=deskState.favorites
 if(a.includes(m))a.splice(a.indexOf(m),1)
 else if(a.length<6)a.push(m)
 else return say('기존 도구를 먼저 해제하세요')
 applyDesk();editDock()
 })
}
toolDock.onclick=dockMenu
c.addEventListener('contextmenu',e=>{e.preventDefault();if(e.pointerType==='mouse'&&!paper&&!panel.open){resetGesture();dockMenu()}})
document.addEventListener('keydown',e=>{
 if(e.target.matches('input,select,textarea')||!fileHome.hidden||!library.hidden||panel.open||busy.open||updateDialog.open||paper||space3d.open||placing||e.repeat)return
 const key=e.key.toLowerCase()
 if((e.ctrlKey||e.metaKey)&&['c','v'].includes(key)){
 e.preventDefault()
 if(key==='v')return runTool('붙여넣기')
 if(!multiSet.size&&sel>=0){multiSet.add(sel);expandBlocks()}
 if(multiSet.size)studioCommand('클립보드 복사')
 else say('먼저 객체를 선택하세요')
 }else if(key==='delete'&&multiSet.size){
 commit(rows.filter((_,i)=>!multiSet.has(i)))
 }else if(key==='enter'&&!finish.hidden&&e.target.tagName!=='BUTTON'){e.preventDefault();finish.click()}
})
