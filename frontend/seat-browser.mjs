import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
 const p=await browser.newPage({baseURL:process.env.STUDIO_URL||'http://127.0.0.1:3000', viewport:{width:1366,height:850},reducedMotion:'reduce'})
 p.setDefaultTimeout(90000)
 p.on('pageerror',e=>console.log('Page error',e.message))
 p.on('requestfailed',r=>{if(r.url().includes('/api/'))console.log(r.url(),r.failure())})
 let polls=0
 p.on('response',r=>{if(r.url().includes('/api/seats')){polls++;console.log('poll',polls,r.status())}})
 await p.goto('/seats',{waitUntil:'domcontentloaded'})
 await p.waitForSelector('.room canvas')
 await p.waitForSelector('.pin')
 const pin=id=>p.locator('[data-id="'+id+'"]')
 await pin('A2').click()
 assert.equal(await pin('A2').getAttribute('aria-pressed'),'true')
 console.log('label selected A2')
 const rect=await pin('D3').boundingBox()
 const x=rect.x+rect.width/2,y=rect.y-5
 console.log('hit target',await p.evaluate(([x,y])=>document.elementFromPoint(x,y)?.tagName,[x,y]))
 assert.equal(await p.evaluate(([x,y])=>document.elementFromPoint(x,y)?.tagName,[x,y]),'CANVAS')
 await p.mouse.move(x,y)
 await p.mouse.down()
 await p.mouse.move(x+55,y)
 await p.mouse.move(x,y)
 await p.mouse.up()
 assert.equal(await pin('A2').getAttribute('aria-pressed'),'true','Returning drag changed selection')
 // The camera interpolates after a drag. Sample the projected pin after it settles.
 const point=await pin('D3').evaluate(async el=>{
   let last=el.getBoundingClientRect(),stable=0
   for(let i=0;i<120 && stable<4;i++){
     await new Promise(resolve=>requestAnimationFrame(resolve))
     const next=el.getBoundingClientRect()
     stable=Math.hypot(next.x-last.x,next.y-last.y)<0.2?stable+1:0
     last=next
   }
   const x=last.x+last.width/2,y=last.y-5
   if(stable<4 || document.elementFromPoint(x,y)?.tagName!=='CANVAS')throw Error('D3 mesh target unavailable')
   return {x,y}
 })
 await p.mouse.click(point.x,point.y)
 await p.locator('[data-id="D3"][aria-pressed="true"]').waitFor({timeout:10000})
 assert.equal(await pin('D3').getAttribute('aria-pressed'),'true')
 console.log('mesh selected D3')
 await p.mouse.move(200,400);await p.mouse.down();await p.mouse.move(300,400,{steps:5});await p.mouse.up()
 assert.equal(await pin('D3').getAttribute('aria-pressed'),'true')
 await p.getByLabel('Reset view').click()
 await p.getByText('Map',{exact:true}).click()
 await pin('B3').click()
 await p.getByText('3D view',{exact:true}).click()
 assert.equal(await pin('B3').getAttribute('aria-pressed'),'true')
 console.log('map and drag passed')
 if(process.env.CHECK_RECOVERY){
   await p.locator('.cta:enabled').waitFor()
   const before=await p.locator('.room canvas').boundingBox()
   await p.route('**/api/seats',r=>r.abort('connectionfailed'))
   await p.getByText('Cannot reach the seat API.',{exact:false}).waitFor()
   assert.equal(await p.locator('.cta').isDisabled(),true)
   assert.deepEqual(await p.locator('.room canvas').boundingBox(),before,'Outage moved canvas')
   console.log('offline',await p.locator('main [role=alert]').innerText())
   await p.unroute('**/api/seats')
   await p.waitForSelector('main [role=alert]',{state:'hidden'})
   assert.equal(await p.locator('.cta').isEnabled(),true)
   assert.equal(await pin('B3').getAttribute('aria-pressed'),'true')
   console.log('recovered on live response')
   await p.context().setOffline(true)
   await p.locator('.cta:disabled').waitFor()
   await p.context().setOffline(false)
   await p.locator('.cta:enabled').waitFor()
   assert.equal(await pin('B3').getAttribute('aria-pressed'),'true')
   console.log('browser offline and online recovery passed')
   await p.locator('.cta').click()
   await p.waitForSelector('[data-id=B3].mine')
   await p.getByText('Release seat',{exact:true}).click()
   await p.waitForSelector('[data-id=B3].AVAILABLE')
   console.log('UI lock and release passed')
 }
}finally{await browser.close()}
