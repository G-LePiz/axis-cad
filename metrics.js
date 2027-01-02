let telemetry={samples:[],ms:0,submitted:0,started:0,lastFrame:0,lastMove:0},logKey='',recent=[],showHud=false
function beginOpen(){
 if(window.Device?.resetFrames)Device.resetFrames()
 telemetry={samples:[],ms:0,submitted:0,opening:[],started:performance.now(),lastFrame:0,lastMove:0}
 recent=[];logKey=''
}
function logsFor(key){
 if(!key)return
 logKey='log'+key.slice(3)
 try{
 let txt=window.Device?Device.getBook(logKey):localStorage.getItem(logKey)
 recent=txt?JSON.parse(txt).slice(-12):[]
 }catch{recent=[]}
}
function logIssue(where,error){
 const msg=String(error?.message||error).replace(/[\r\n]/g,' ').slice(0,200)
 recent.push(new Date().toISOString().slice(0,19)+'Z '+where+' · '+msg)
 recent=recent.slice(-12)
 if(!logKey)return
 try{
 let value=JSON.stringify(recent)
 if(window.Device)Device.putBook(logKey,value)
 else localStorage.setItem(logKey,value)
 }catch{}
}
window.addEventListener('error',e=>logIssue('화면',e.message))
window.addEventListener('unhandledrejection',e=>logIssue('작업',e.reason))
function sampleMotion(stamp){
 let now=performance.now()
 if(telemetry.lastMove&&stamp-telemetry.lastMove>100){
 telemetry.lastFrame=0
 telemetry.gaps=(telemetry.gaps||0)+1
 }
 telemetry.lastMove=stamp
 telemetry.maxDelay=Math.max(telemetry.maxDelay||0,now-stamp)
 if(telemetry.pending)return
 const m=telemetry;m.pending=true
 requestAnimationFrame(t=>{
 if(m!==telemetry)return
 m.pending=false
 if(m.lastFrame&&t>m.lastFrame){
 m.samples.push(t-m.lastFrame)
 if(m.samples.length>240)m.samples.shift()
 }
 m.lastFrame=t
 updateHud()
 })
}
function fps(){
 const arr=telemetry.samples
 return arr.length<2?'이동·확대 후 표시':(1000*arr.length/arr.reduce((a,b)=>a+b,0)).toFixed(1)+' fps · 최저 '+(1000/Math.max(...arr)).toFixed(1)
}
function updateHud(){
 hud.hidden=!showHud
 if(showHud&&performance.now()-(telemetry.lastHud||-200)>=160){
 telemetry.lastHud=performance.now();hud.textContent=fps()+' / '+telemetry.submitted.toLocaleString()+'개'
 }
}
function motionStats(){
 const a=telemetry.samples.slice().sort((a,b)=>a-b)
 return '연속 이동 P95 '+(a.length?a[Math.ceil(.95*a.length)-1].toFixed(1)+' ms':'-')+' · 50 ms 이상 '+a.filter(n=>n>=50).length+'회 · 입력 간격 100 ms 초과 분리 '+(telemetry.gaps||0)+'회\n최대 입력 처리 대기 '+(telemetry.maxDelay||0).toFixed(1)+' ms · 최대 그리기 명령 '+(telemetry.maxDraw||0).toFixed(1)+' ms · 현재 공간 '+(paper?.name||'모델')
}
function deviceDetails(){
 let str='브라우저 테스트 · Android 수치 미수집'
 try{if(window.Device)str=Device.deviceInfo()}catch{}
 const b=telemetry.conversion
 const info=['메타데이터 재사용 '+(telemetry.metadataHit?'예':'아니요'),'원본 모델 재사용 '+(telemetry.cacheHit?'예':'아니요')+' · 이동 미리보기 '+(telemetry.previewFrames||0)+'프레임']
 info.push('이동 중 전체 다시 그리기 '+(telemetry.motionFull||0)+'회 · 확장 미리보기 생성 '+(telemetry.padBuilds||0)+'회 · 재사용 '+(telemetry.padReuse||0)+'회'+(telemetry.padFailed?' · 일반 표시로 전환':''))
 info.push('이동 중 전체 그리기 명령 최대 '+(telemetry.moveMax||0).toFixed(1)+' ms · 정지 후 복원 명령 최대 '+(telemetry.settleMax||0).toFixed(1)+' ms')
 info.push('이동 중 전체도 재사용 '+(telemetry.mapBlits||0)+'회 · 20 ms 초과 '+telemetry.samples.filter(ms=>ms>20).length+'구간')
 if(telemetry.padBuilds)info.push('확장 미리보기 최대 명령 시간 '+telemetry.padMax.toFixed(1)+' ms · 픽셀 버퍼 '+(telemetry.padPixels*4/1048576).toFixed(1)+' MiB')
 if(b?.fastLines)info.push('선 블록 일괄 변환 '+b.fastLines+'개')
 if(telemetry.opening?.length)info.push('열기 경과 '+telemetry.opening.map(([name,ms])=>name+' '+ms+' ms').join(' → '))
 info.push('기기 캐시 '+(telemetry.disk?'복원':telemetry.saved?'저장':openCache.enabled?'미사용':'꺼짐')+' · 구역 색인 '+(telemetry.gridHit?'복원':telemetry.gridWorker?'병렬':'기본')+' · 공유한 블록 선 '+(b?.shared||0))
 if(telemetry.fileBytes)info.push('원본 '+telemetry.fileBytes+' bytes')
 if(b)info.push(b.space+' · 객체 처리 '+b.visits+'/'+b.visitLimit+' · 변환 도형 '+b.rows+'/'+b.limit+' · 블록 내부 도형 재사용 '+b.reused+'건 · 시스템 여유 '+(b.available===null?'미확인':b.available+' MiB')+(b.stop?' · 중단 '+b.stop:''))
 return [str,...info,'주석 판독 · '+(telemetry.parallel?'병렬':'기본')+' · 모델 벡터 원호 '+(telemetry.arcs||0)+'개','화면 '+screenSize()+' · DPR '+devicePixelRatio,'도면 캔버스 '+c.width+' × '+c.height+' px','불러오기 '+(telemetry.ms/1000).toFixed(2)+'초 · 그리기 명령 '+(telemetry.drawMs||0).toFixed(1)+' ms','이동 프레임 추정 '+fps()+' ('+telemetry.samples.length+'구간)',motionStats(),'배치 화면 재사용 '+(telemetry.reused||0)+'회','마지막 화면 후보 '+telemetry.submitted+'개 (구역 기준, 배치 반복 포함)']
}
function screenSize(){return Math.round(window.screen.width*devicePixelRatio)+' × '+Math.round(window.screen.height*devicePixelRatio)+' px 추정'}
function warningText(code){
 const names=['CRC 불일치','지원하지 않는 기능','미처리 클래스','잘못된 객체 유형','잘못된 핸들','잘못된 외부 데이터','허용 범위 밖의 값','클래스 누락']
 return names.filter((s,i)=>code&(1<<i)).join(', ')||'추가 경고 정보 없음'
}
function errorReport(){
 return ['AXIS CAD 0.95.0',...deviceDetails(),'최근 기록 (UTC, 최대 12건)',...recent].join('\n')
}
function previewMenu(){
 let list=(paper||currentScene).inserts
 if(!list.length)return say('현재 공간에 삽입 문서가 없습니다')
 let labels=list.map((o,i)=>'문서 '+(i+1)+(o.image?'':' · 미지원'))
 menu('삽입 문서 확대',labels,name=>{
 const {p,q}=list[labels.indexOf(name)]
 autoFit=false;frameBox([Math.min(p[0],q[0]),Math.min(p[1],q[1]),Math.max(p[0],q[0]),Math.max(p[1],q[1])],.9);draw();say(name+' · 정적 미리보기')
 },'저장된 미리보기의 문자와 표 선을 표시합니다. 수식과 매크로는 실행하지 않습니다.')
}
