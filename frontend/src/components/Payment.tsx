"use client"
import Link from 'next/link'
import {useSearchParams,useRouter} from 'next/navigation'
import {Suspense,useEffect,useState} from 'react'
import {fetchBooking,fetchPaymentStatus,submitPaymentReturn} from '@/lib/api'
import type {BookingTicket,PaymentOutcome,PaymentStatusResponse} from '@/lib/types'
import {Film,PageHeader} from './PageHeader'

type Mode='handoff'|'status'|'failure'|'success'
const titles={handoff:'Payment',status:'Payment status',failure:'Payment failed',success:'Your ticket'}

export function Payment({mode}:{mode:Mode}){
 return <Suspense><Reference mode={mode}/></Suspense>
}
function Reference({mode}:{mode:Mode}){
 const params=useSearchParams()
 const id=(params.get(mode==='success'?'booking':'tx')||'').trim()
 const latest=mode==='success'&&!params.has('booking')&&params.get('latest')==='1'
 return <Details key={JSON.stringify([mode,id,latest])} {...{mode,id,latest}}/>
}
function Details({mode,id,latest}:{mode:Mode,id:string,latest:boolean}){
 const router=useRouter()
 const [payment,setPayment]=useState<PaymentStatusResponse>()
 const [ticket,setTicket]=useState<BookingTicket>()
 const [open,setOpen]=useState(false)
 const [error,fail]=useState('')
 const [notice,report]=useState('')
 const [busy,wait]=useState(true)
 const [version,reload]=useState(0)
 const success=mode==='success'
 useEffect(()=>{
  let active=true
  async function load(){
   if(!id&&!latest)throw Error('Missing '+(success?'booking':'transaction')+' reference.')
   if(success){
    const result=await fetchBooking(id||undefined)
    if(!result.ok||!result.booking||(!latest&&result.booking.bookingId!==id))throw Error(latest?'No tickets yet for this session.':'Ticket unavailable')
    if(active)setTicket(result.booking)
    return
   }
   const {data,ok}=await fetchPaymentStatus(id)
   if(!active)return
   if(!ok||!data||data.transactionRef!==id)throw Error('Transaction unavailable for this session.')
   if(data.status==='VERIFIED_SUCCESS'){
    router.replace('/payment/success?booking='+encodeURIComponent(data.bookingId||''))
   }else if(data.status==='VERIFIED_FAILURE'&&mode!=='failure'){
    router.replace('/payment/failure?tx='+encodeURIComponent(id))
   }else if(data.status==='PENDING'&&mode==='failure'){
    router.replace('/payment/status?tx='+encodeURIComponent(id))
   }else setPayment(data)
  }
  wait(true);fail('')
  load().catch(e=>{if(active)fail(e.message||'Unable to verify this reference.')}).finally(()=>{if(active)wait(false)})
  return ()=>{active=false}
 },[id,success,latest,mode,router,version])
 async function send(outcome:PaymentOutcome,mismatch=false){
  const current=payment||ticket
  if(!current||busy)return
  wait(true);fail('');report('')
  try{
   const result=await submitPaymentReturn({transactionRef:current.transactionRef,outcome,amountPaisa:mismatch?1:current.amountPkr*100,currency:'PKR'})
   if(!result.ok){fail(result.error);return}
   const data=result.data
   if(ticket){report(data.message);return}
   if(data.status==='VERIFIED_SUCCESS')router.push('/payment/success?booking='+encodeURIComponent(data.bookingId||''))
   else router.push('/payment/'+(data.status==='PENDING'?'status':'failure')+'?tx='+encodeURIComponent(id))
  }catch{fail('Could not contact the simulator. Check payment status before retrying.')}
  finally{wait(false)}
 }
 const current=ticket||payment
 return <>
  <PageHeader title={titles[mode]} step={success?3:2}/>
  <section className="receipt">
   <Film/>
   <div className="sheet">
    {error&&<p role="alert">{error}</p>}
    {!current&&!error&&<p role="status">Checking details…</p>}
    {current&&<>
     <h2 className={success?'AVAILABLE':mode==='failure'?'conflict':'PAYMENT_PENDING'}>
      {success?'Booking confirmed':mode==='handoff'?'JazzCash sandbox':mode==='failure'?'Seat released':'Verification pending'}
     </h2>
     <p>{success?'Demo payment verified':mode==='failure'?'Your payment failed. You can select another available seat.':mode==='status'?'Your seat stays protected until payment is resolved.':'Choose a simulated response. No real payment will be made.'}</p>
     <dl>
      {ticket&&<div><dt>Booking</dt><dd>{ticket.bookingId}</dd></div>}
      <div><dt>Transaction</dt><dd>{current.transactionRef}</dd></div>
      <div><dt>Campus Cinema · 8:00 PM</dt><dd>Seat {current.seatId}</dd></div>
      <div><dt>{current.method}</dt><dd>PKR {current.amountPkr}</dd></div>
     </dl>
     {ticket&&<>
      {open&&<div className="pass"><strong>Digital Cinema Pass</strong>
       <p>{ticket.cinema} · {ticket.showName}</p>
       <p>Seat {ticket.seatId} · {ticket.bookingId}</p>
       <button className="secondary" onClick={()=>window.print()}>Print ticket</button>
      </div>}
      <button className="cta" onClick={()=>setOpen(!open)}>{open?'Hide ticket':'View ticket'}</button>
      <button className="release" disabled={busy} onClick={()=>send('SUCCESS')}>Test duplicate callback</button>
      {notice&&<p role="status">{notice}</p>}
     </>}
     {mode==='handoff'&&!open&&<button className="cta" onClick={()=>setOpen(true)}>Continue to external gateway</button>}
     {mode==='status'&&<button className="cta" disabled={busy} onClick={()=>reload(v=>v+1)}>Check status</button>}
     {(mode==='status'||mode==='handoff'&&open)&&<fieldset disabled={busy}>
      <legend>Simulate gateway response</legend>
      <button className="secondary AVAILABLE" onClick={()=>send('SUCCESS')}>Verified success</button>
      <button className="secondary conflict" onClick={()=>send('FAILURE')}>Verified failure</button>
      {mode==='handoff'&&<>
       <button className="secondary" onClick={()=>send('UNKNOWN')}>Pending verification</button>
       <button className="secondary" onClick={()=>send('SUCCESS',true)}>Wrong amount</button>
      </>}
     </fieldset>}
     {mode==='handoff'&&payment?.signedPayloadPreview&&<details><summary>Sandbox payload</summary><pre>{JSON.stringify(payment.signedPayloadPreview,null,2)}</pre></details>}
    </>}
    {!current&&error&&id&&<button className="secondary" onClick={()=>reload(v=>v+1)}>Retry</button>}
    <Link className="release" href="/seats">Back to seats</Link>
   </div>
  </section>
 </>
}
