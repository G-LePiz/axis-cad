const {chromium}=require('playwright'),fs=require('fs'),assert=require('node:assert/strict')
;(async()=>{
 const b=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']})
 try{
 const p=await b.newPage({offline:true,viewport:{width:1280,height:899},hasTouch:true,isMobile:true,deviceScaleFactor:1})
 const errors=[]
 p.on('pageerror',e=>{console.error(e);errors.push(e.message)})
 await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:fs.readFileSync('../../FieldCAD.html')}))
 await p.goto('https://axis.test')
 await p.waitForFunction(()=>typeof rows!=='undefined'&&W>0)
 await p.evaluate(()=>{
  window.updates=0;window.deleted=0;window.initial=rows
  window.Device={openUpdates:()=>updates++,cancelUpdate(){},requestVersion(){},draftHeader:()=>null,clearDraft:()=>deleted++}
 })
 const button=name=>p.getByRole('button',{name,exact:true}).click({timeout:4000})
 const settings=async name=>{await p.click('#settingsBtn');await button(name)}
 const options=()=>p.evaluate(()=>[...items.querySelectorAll('button')].map(b=>b.getAttribute('aria-label')||b.textContent))
 const check=async()=>assert.deepEqual(await p.evaluate(()=>[...document.querySelectorAll('header,#items button')].filter(e=>e.scrollWidth>e.clientWidth+1||e.scrollHeight>e.clientHeight+1).map(e=>e.id||e.textContent)),[])
 const sizes=[[360,732],[320,680],[390,824],[410,886],[475,699],[933,704],[1280,899],[699,320]]
 for(const [width,height] of sizes){
  await p.setViewportSize({width,height})
  assert(await p.locator("#settingsBtn svg").isVisible(), "Missing settings icon at "+width)
  await p.click('#openBtn')
  assert.deepEqual(await options(),['기기 파일','3D 모델 열기','새 도면','연습 도면'])
  if(process.env.PREVIEW&&[320,360,933].includes(width))await p.screenshot({path:process.env.PREVIEW+'/AXIS-321-open-'+width+'.png'})
  await check()
  await p.click('#closeBtn')
  await p.click('#settingsBtn')
  assert.deepEqual(await options(),['자동 저장 복구','열기 캐시','복구본 삭제','앱 업데이트','업데이트 알림'])
  if(process.env.PREVIEW&&[320,360,933].includes(width))await p.screenshot({path:process.env.PREVIEW+'/AXIS-321-settings-'+width+'.png'})
  await check()
  await button('앱 업데이트')
  assert(await p.locator('#updateDialog').isVisible())
  await p.click('#updateCancel')
  await p.click('#bar button:last-child')
  assert(!(await options()).includes('앱 업데이트'))
  await p.click('#closeBtn')
 }
 assert.equal(await p.evaluate(()=>updates),sizes.length)
 await p.evaluate(()=>{dirty=true})
 await settings('앱 업데이트')
 await p.click('#updateCancel')
 assert.equal(await p.evaluate(()=>updates),sizes.length+1)
 p.once('dialog',d=>d.dismiss())
 await settings('복구본 삭제')
 assert.equal(await p.evaluate(()=>deleted),0)
 p.once('dialog',d=>d.accept())
 await settings('복구본 삭제')
 assert.equal(await p.evaluate(()=>deleted),1)
 await settings('자동 저장 복구')
 assert.equal(await p.evaluate(()=>msg.textContent),'저장된 복구본이 없습니다')
 assert(await p.evaluate(()=>initial===rows&&dirty))
 await p.evaluate(()=>{dirty=false;delete window.Device})
 await p.click('#settingsBtn')
 assert.deepEqual(await options(),['자동 저장 복구','열기 캐시','복구본 삭제'])
 assert.deepEqual(errors,[])
 console.log('PASS',sizes.length,'viewports')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
