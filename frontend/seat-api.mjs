// Run only against an isolated instance. This exercises reset and payment writes.
import assert from 'node:assert/strict'
const base=process.env.LOCKSEAT_TEST_ORIGIN
assert.match(base||'',/^http:\/\/127\.0\.0\.1:\d+$/)
assert.equal(process.env.LOCKSEAT_DISPOSABLE,'yes')
function client(){
 let cookie=''
 return async (path,body,expected=200)=>{
  const res=await fetch(base+'/api/'+path,{
   method:body===undefined?'GET':'POST',
   headers:{cookie,'content-type':'application/json'},body:JSON.stringify(body)
  })
  cookie=res.headers.get('set-cookie')?.split(';')[0]||cookie
  const data=await res.json()
  if(expected!==0)assert.equal(res.status,expected,path+' '+JSON.stringify(data).slice(0,140))
  return {...data,http:res.status}
 }
}
const a=client(),b=client(),seatId='C3'
const snapshot=await a('seats')
assert.equal(snapshot.seats.length,20)
assert.equal(snapshot.stats.totalRequests,0,'Needs an unused local instance')
assert.notEqual(snapshot.sessionId,(await b('seats')).sessionId)
await a('test/reset',{})
for(const path of ['lock','release','payment/initiate','payment/return','test/conflict','test/concurrency'])await a(path,null,400)
await a('lock',{seatId:'Z9'},400)
const start=performance.now()
const held=await a('lock',{seatId})
console.log('HTTP lock ms',Math.round(performance.now()-start))
assert.equal(held.seat.ownedByMe,true)
const hold={seatId,reservationId:held.reservationId}
await b('lock',{seatId},409)
await b('release',hold,403)
await b('payment/initiate',hold,403)
await a('release',{...hold,reservationId:'wrong'},409)
await a('release',hold)
assert.equal((await b('seats')).seats.find(s=>s.id===seatId).state,'AVAILABLE')
console.log('Lock, ownership, conflict and release passed')
const expires=await a('lock',{seatId:'A1'})
const race=await Promise.all(Array.from({length:50},async()=>{
 const user=client()
 const result=await user('lock',{seatId},0)
 return {user,result}
}))
assert.equal(race.filter(r=>r.result.http===409).length,49)
const winners=race.filter(r=>r.result.http===200)
assert.equal(winners.length,1)
const [{user,result}]=winners
console.log('50 concurrent HTTP locks: 1 accepted and 49 conflicts')
const winner={seatId,reservationId:result.reservationId}
const tx=await user('payment/initiate',winner)
const ref=tx.transactionRef
assert.ok(ref)
assert.equal((await user('payment/initiate',winner)).transactionRef,ref)
await a('lock',{seatId},409)
await user('release',winner,409)
await b('payment/status?tx='+ref,undefined,403)
const callback={transactionRef:ref,outcome:'SUCCESS',amountPaisa:tx.amountPaisa,currency:'PKR'}
await user('payment/return',{...callback,amountPaisa:1},422)
await user('payment/return',{...callback,outcome:'UNKNOWN'})
assert.equal((await user('payment/status?tx='+ref)).status,'PENDING')
const ticket=await user('payment/return',callback)
assert.equal(ticket.status,'VERIFIED_SUCCESS')
assert.equal((await user('payment/return',callback)).bookingId,ticket.bookingId)
await b('booking?id='+ticket.bookingId,undefined,403)
assert.equal((await user('booking?id='+ticket.bookingId)).booking.seatId,seatId)
await b('lock',{seatId},409)
console.log('Pending protection, validation, single booking, replay and ticket ownership passed')
const stress=await a('test/concurrency',{seatId:'D1'})
assert.equal(stress.accepted,1)
assert.equal(stress.rejected,49)
assert.equal((await a('test/conflict',{seatId:'B2'})).ok,true)
await a('lock',{seatId:'B2'},409)
assert.ok((await a('logs')).logs.length)
assert.equal((await a('stats')).booked,snapshot.stats.booked+1)
console.log('Stats, logs, stress and conflict routes passed. Waiting for server expiry.')
await new Promise(resolve=>setTimeout(resolve,Math.max(0,Date.parse(expires.expiresAt)-Date.now()+350)))
assert.equal((await a('seats')).seats.find(s=>s.id==='A1').state,'AVAILABLE')
const second=await b('lock',{seatId:'A1'})
assert.notEqual(second.reservationId,expires.reservationId)
await b('release',{seatId:'A1',reservationId:second.reservationId})
await a('test/reset',{})
console.log('60-second expiry, re-lock and reset passed. All 12 routes checked.')
