import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {mkdirSync,existsSync} from 'node:fs'
const output=process.env.STUDIO_OUT||'../05-Testing/browser-'+Date.now()
if(!existsSync(output))mkdirSync(output,{recursive:true})
const base=process.env.STUDIO_URL||'http://127.0.0.1:3014/'
const browser=await chromium.launch({
 ...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'}),
 args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']
})
try{
 const p=await browser.newPage({baseURL:base,reducedMotion:'reduce',viewport:{width:1366,height:850}})
 const errors=[]
 const initial=await (await p.request.get('/api/stats')).json()
 p.on('pageerror',e=>errors.push(e.message))
 p.setDefaultTimeout(45000)
 const click=text=>p.getByText(text,{exact:true}).click()
 const toggle=()=>p.click('.top button')
 async function snap(name){
  await p.waitForTimeout(330)
  const mobile=p.viewportSize().width===390
  const theme=await p.evaluate(()=>document.documentElement.dataset.theme||'dark')
  const check=await p.evaluate(()=>{
   const pins=[...document.querySelectorAll('.pin')].map(el=>el.getBoundingClientRect())
   const overlap=pins.some((a,i)=>pins.slice(i+1).some(b=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top))
   return {overlap,overflow:document.documentElement.scrollWidth>innerWidth}
  })
  await p.screenshot({path:output+'/'+name+'-'+theme+(mobile?'-mobile':'')+'.png',fullPage:true})
  assert.deepEqual(check,{overlap:false,overflow:false},name+JSON.stringify(check))
 }
 async function capture(name){
  for(const [width,height] of [[1366,850],[390,844]]){
   await p.setViewportSize({width,height})
   await snap(name)
   await toggle()
   await snap(name)
  }
  console.log(name,'OK')
 }
 await p.goto('/seats')
 await p.waitForSelector('.room canvas')
 await p.waitForSelector('.pin')
 await p.waitForTimeout(1200)
 await capture('seats')
 await click('Map')
 await snap('map')
 assert.equal(await p.locator('.room canvas').isVisible(),false)
 await p.locator('[data-id=B2]').click()
 await p.locator('[data-id=C3]').click()
 await click('3D view')
 await click('View from C3')
 await snap('sightline')
 await click('Back to seats')
 const choice=p.locator('.pin.AVAILABLE')
 const seat=await choice.evaluateAll(els=>els.find(e=>e.dataset.id==='B3')?.dataset.id||els[0].dataset.id)
 await p.click('[data-id="'+seat+'"]')
 await p.click('.cta')
 await p.waitForSelector('.pin.mine')
 const other=await browser.newContext({baseURL:base})
 const conflict=await other.request.post('/api/lock',{data:{seatId:seat}})
 assert.equal(conflict.status(),409)
 await other.close()
 await snap('hold')
 await p.click('.cta')
 await p.locator('.sheet .cta:enabled').waitFor()
 await capture('checkout')
 await click('Pay PKR 500')
 await click('Continue to external gateway')
 await p.reload()
 await p.waitForSelector('summary')
 await click('Continue to external gateway')
 await capture('handoff')
 await click('Wrong amount')
 await p.waitForSelector('[role=alert]')
 await snap('mismatch')
 await click('Pending verification')
 await p.waitForURL('**/payment/status?**')
 await p.getByText('Check status',{exact:true}).waitFor()
 await capture('status')
 await click('Verified success')
 await click('View ticket')
 await p.waitForSelector('.pass')
 await capture('ticket')
 assert.match(await p.locator('.pass').innerText(),new RegExp('Seat '+seat))
 const stats=await (await p.request.get('/api/stats')).json()
 assert.equal(stats.conflicts,initial.conflicts+1,'409 and validation errors must be separate')
 await p.goto('/monitor')
 await p.waitForSelector('.metrics')
 await capture('monitor')
 for(const url of ['/payment/success?booking=invalid','/payment/failure','/payment/status','/payment/handoff']){
   await p.goto(url)
   await p.waitForSelector('[role=alert]')
   assert.equal(await p.getByText('Booking confirmed').count(),0)
 }
 // Exercise a definitive failure without altering the confirmed ticket.
 const free=(await (await p.request.get('/api/seats')).json()).seats.find(s=>s.state==='AVAILABLE')
 const lock=await (await p.request.post('/api/lock',{data:{seatId:free.id}})).json()
 const tx=await (await p.request.post('/api/payment/initiate',{data:{seatId:free.id,reservationId:lock.reservationId}})).json()
 assert.ok(tx.transactionRef)
 await p.goto('/payment/handoff?tx='+tx.transactionRef)
 await click('Continue to external gateway')
 await click('Verified failure')
 await p.getByText('Seat released').waitFor()
 await capture('failure')
 assert.deepEqual(errors,[])
 console.log('All checks passed',output)
}finally{await browser.close()}
