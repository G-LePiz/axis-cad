// Usage: node opening.test.cjs [local DWG ...] after build.py, with Playwright and Chromium.
const {chromium}=require('playwright'),assert=require('node:assert/strict')
const fs=require('node:fs')
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--disable-gpu']})
 try{
  const p=await b.newPage({offline:true,viewport:{width:933,height:704},hasTouch:true,isMobile:true})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  const url='https://axis.test/'
  const body=fs.readFileSync('../../FieldCAD.html')
  await p.route(url,r=>r.fulfill({contentType:'text/html',body}))
  const reset=async()=>{
   await p.goto(url)
   await p.evaluate(()=>{window.Device={drawingHeadroom:()=>3072,getBook:()=>'',putBook:()=>true}})
  }
  await reset()
  assert(await p.evaluate(async()=>{
   const data=new Uint8Array(8*1048576+64)
   const file=()=>new File([data],'same.skp',{lastModified:0})
   const hash=await openCache.digest(file(),()=>true)
   data[100000]=3
   if(!hash||hash===await openCache.digest(file(),()=>true))return false
   for(let i=0;i<3;i++)await openCache.put('dwg/'+i,{i},openCache.epoch)
   return !await openCache.get('dwg/0')&&(await openCache.get('dwg/2')).i===2
  }))
  const button=name=>p.getByRole('button',{name,exact:true}).click()
  const settings=async action=>{await p.click('#settingsBtn');await button('열기 캐시');await button(action)}
  await settings('끄고 캐시 삭제')
  await p.reload()
  assert.equal(await p.evaluate(()=>openCache.enabled),false)
  await settings('캐시 켜기')
  assert.equal(await p.evaluate(()=>openCache.get('dwg/2')),null)
  for(const file of process.argv.slice(2)){
   await p.evaluate(()=>openCache.clear())
   let original
   for(let pass=0;pass<2;pass++){
    await p.reload()
    await p.evaluate(()=>{window.Device={drawingHeadroom:()=>3072,getBook:()=>'',putBook:()=>true}})
    await p.setInputFiles('#file',file)
    await p.waitForFunction(()=>!openBtn.disabled&&telemetry.ms>0,null,{timeout:120000})
    if(!pass)await p.waitForFunction(()=>telemetry.saved!==undefined,null,{timeout:60000})
    const status=await p.evaluate(()=>[Math.round(telemetry.ms),!!telemetry.saved,!!telemetry.disk,!!telemetry.gridHit])
    console.log('Load ms, saved, restored, grid',status)
    assert(pass?status[2]&&status[3]:status[1])
    const sample=await p.evaluate(async()=>{
     const nums=new Float64Array(rows.length*5)
     let j=0
     for(const o of rows){
      nums[j++]=o.p[0];nums[j++]=o.p[1];nums[j++]=o.q?.[0]??o.r;nums[j++]=o.q?.[1]??o.h;nums[j++]=o.z
     }
     return [rows.length,await fileKey(nums),display.arcs,display.ellipses,tiles.length,mainExtent,
      rows.filter(o=>o[arcPart]).length,rows.filter(o=>o.sourcePoly).length,rows.filter(o=>o.rootEntity).length,
      project.sheets.map(s=>s.rows.length),await fileKey(new TextEncoder().encode(c.toDataURL()))]
    })
    if(pass)assert.deepEqual(sample,original)
    else original=sample
   }
  }
  assert.deepEqual(errors,[])
  console.log('PASS')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
