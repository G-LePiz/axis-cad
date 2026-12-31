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
 window.updates=0
 window.Device={openUpdates:()=>updates++}
})
const check=async selector=>{
 await p.click(selector)
 const item=p.getByRole('button',{name:'앱 업데이트',exact:true})
 assert(await item.isVisible())
 await item.click()
}
for(const [width,height] of [[475,699],[933,704]]){
 await p.setViewportSize({width,height})
 await check('#openBtn');await check('#bar button:last-child')
}
assert.equal(await p.evaluate(()=>updates),4)
await p.evaluate(()=>{dirty=true})
p.once('dialog',d=>d.dismiss())
await check('#openBtn')
assert.equal(await p.evaluate(()=>updates),4)
await p.evaluate(()=>{dirty=false;delete window.Device})
await p.click('#openBtn')
assert.equal(await p.getByRole('button',{name:'앱 업데이트',exact:true}).count(),0)
assert.deepEqual(errors,[])
console.log('PASS')
}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
