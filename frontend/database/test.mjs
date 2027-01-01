import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, mkdtempSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { randomBytes } from 'node:crypto'
import { openDatabase, counts, atomic } from './db.mjs'
import { verifyPassword, showId } from './seed.mjs'

const folder = mkdtempSync(join(tmpdir(),'lockseat-'))
const file = join(folder,'restart.test.sqlite')
process.env.LOCKSEAT_DB_PATH = file
const password = randomBytes(24).toString('hex')
process.env.LOCKSEAT_SEED_CUSTOMER_PASSWORD = password
process.env.LOCKSEAT_SEED_ADMIN_PASSWORD = randomBytes(24).toString('hex')
const migrated = openDatabase(false)
assert.equal(migrated.prepare('PRAGMA user_version').get().user_version,1)
migrated.close()
openDatabase().close()
delete process.env.LOCKSEAT_SEED_ADMIN_PASSWORD
delete process.env.LOCKSEAT_SEED_CUSTOMER_PASSWORD
const db = openDatabase()
console.table(counts(db))
assert.deepEqual(counts(db),{Users:11,Movies:10,Shows:10,Seats:20,Reservations:10,Payments:10,Watchlist:10,Reviews:10})
assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
assert.equal(db.prepare("SELECT count(*) n FROM Users WHERE role='admin'").get().n,1)
assert.equal(db.prepare("SELECT count(DISTINCT password_hash) n FROM Users").get().n,11)
const hash = db.prepare("SELECT password_hash FROM Users WHERE id='account-0'").get().password_hash
assert(verifyPassword(password,hash))
assert(!verifyPassword('incorrect',hash))
assert.equal(db.prepare(`SELECT count(*) n FROM Payments p JOIN Reservations r ON p.reservation_id=r.id
  JOIN Seats t ON t.id=r.seat_id JOIN Users u ON u.id=r.user_id JOIN Shows s ON s.id=r.show_id
  JOIN Movies m ON m.id=s.movie_id`).get().n,10)
assert.throws(()=>db.exec("INSERT INTO Watchlist(user_id,movie_id) VALUES ('missing',1)"),/FOREIGN KEY/)
assert.throws(()=>db.exec("UPDATE Reservations SET state='RELEASED' WHERE state='PAYMENT_PENDING'"),/Invalid reservation/)
assert.throws(()=>db.exec("UPDATE Payments SET status='PENDING',verified_at=NULL,booking_id=NULL WHERE status='VERIFIED_SUCCESS'"),/Invalid payment/)
const insert = db.prepare("INSERT INTO Reservations VALUES (?,'account-0',?,?,'LOCKED',0,60000)")
assert.throws(()=>atomic(db,()=>{
  insert.run('another-show','MATINEE-1','A4')
  insert.run('duplicate',showId,'A4')
}),/UNIQUE constraint failed: Reservations.show_id, Reservations.seat_id/)
assert.equal(counts(db).Reservations,10)
db.close()
console.log('Migration, repeat seed, password checks, relationships, state guards and rollback passed')

const children = new Set()
function run(args,env) {
  const child = spawn(process.execPath,args,{env:{...process.env,...env},stdio:'inherit',windowsHide:true})
  children.add(child)
  child.once('exit',()=>children.delete(child))
  return child
}
async function stop(child) {
  if (!children.has(child)) return
  const done = once(child,'exit')
  child.kill()
  await done
}
async function server(path, disposable=false) {
  const socket = createServer()
  socket.listen(0,'127.0.0.1')
  await once(socket,'listening')
  const port = socket.address().port
  await new Promise(resolve=>socket.close(resolve))
  const origin = 'http://127.0.0.1:'+port
  const child = run(['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(port)],
    {LOCKSEAT_DB_PATH:path,LOCKSEAT_DISPOSABLE:disposable?'yes':'no'})
  for(let i=0;i<120 && children.has(child);i++){
    await sleep(250)
    const res = await fetch(origin+'/api/seats').catch(()=>null)
    if (res) {
      assert.equal(res.status,200)
      assert.equal((await res.json()).seats.length,20)
      return {child,origin}
    }
  }
  throw Error('Server did not start')
}
async function suite(script,env) {
  const [code] = await once(run([script],env),'exit')
  assert.equal(code,0,script)
}
async function apiSuite(){
  const path = join(folder,'api.test.sqlite')
  copyFileSync(file,path)
  const s = await server(path,true)
  await suite('seat-api.mjs',{LOCKSEAT_TEST_ORIGIN:s.origin,LOCKSEAT_DISPOSABLE:'yes'})
  await stop(s.child)
}
function client(){
  let cookie=''
  return async ({origin},route,body,expected=200)=>{
    const response=await fetch(origin+'/api/'+route,{method:body?'POST':'GET',
      headers:{cookie,'Content-Type':'application/json'},body:JSON.stringify(body)})
    cookie=response.headers.get('set-cookie')?.split(';')[0] || cookie
    const data=await response.json()
    if(expected) assert.equal(response.status,expected,route+' '+JSON.stringify(data).slice(0,180))
    return {...data,http:response.status}
  }
}
async function restartSuite(){
  const a=await server(file), b=await server(file)
  const owner=client(), rival=client()
  await owner(a,'test/reset',{},403)
  const race=await Promise.all(Array.from({length:50},(_,i)=>client()(i%2?a:b,'lock',{seatId:'D2'},0)))
  assert.equal(race.filter(r=>r.http===200).length,1)
  assert.equal(race.filter(r=>r.http===409).length,49)
  console.log('Two server processes, 50 simultaneous requests, one winner and 49 conflicts')
  async function startPayment(seatId) {
    const {reservationId}=await owner(a,'lock',{seatId})
    return owner(b,'payment/initiate',{seatId,reservationId})
  }
  const pending=await startPayment('D4')
  const paid=await startPayment('A3')
  const callback={transactionRef:paid.transactionRef,outcome:'SUCCESS'}
  const ticket=await owner(a,'payment/return',callback)
  assert.ok(ticket.bookingId)
  const hold=await owner(b,'lock',{seatId:'B5'})
  assert.equal((await owner(a,'seats')).seats.find(s=>s.id==='B5').reservationId,hold.reservationId)
  await Promise.all([stop(a.child),stop(b.child)])
  const c=await server(file)
  const seat=async id=>(await owner(c,'seats')).seats.find(s=>s.id===id)
  assert.equal((await seat('B5')).expiresAt,hold.expiresAt)
  assert.equal((await seat('B5')).reservationId,hold.reservationId)
  assert.equal((await seat('D4')).transactionRef,pending.transactionRef)
  assert.equal((await owner(c,'booking')).booking.bookingId,ticket.bookingId)
  assert.equal((await owner(c,'payment/return',callback)).bookingId,ticket.bookingId)
  assert((await owner(c,'payment/return',{...callback,outcome:'FAILURE'})).contradictionDetected)
  console.log('Restart preserved owner, deadline, pending payment, ticket and replay')
  await sleep(Math.max(0,Date.parse(hold.expiresAt)-Date.now()+300))
  assert.equal((await seat('B5')).state,'AVAILABLE')
  for(const seatId of ['D4','A3']) await rival(c,'lock',{seatId},409)
  assert.equal((await seat('D4')).state,'PAYMENT_PENDING')
  assert.equal((await seat('A3')).state,'BOOKED')
  const failed=await owner(c,'payment/return',{transactionRef:pending.transactionRef,outcome:'FAILURE'})
  assert.equal(failed.status,'VERIFIED_FAILURE')
  await rival(c,'lock',{seatId:'D4'})
  const check=openDatabase()
  assert.deepEqual(check.prepare('PRAGMA foreign_key_check').all(),[])
  assert.equal(check.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
  check.close()
  console.log('Post-restart expiry, protected payments and tickets, failure release and integrity passed')
  if(process.env.CHECK_BROWSER==='1') await suite('seat-browser.mjs',{STUDIO_URL:c.origin,CHECK_RECOVERY:'1'})
  await stop(c.child)
}
try {
  await Promise.all([apiSuite(),restartSuite()])
} finally {
  await Promise.all([...children].map(stop))
}
