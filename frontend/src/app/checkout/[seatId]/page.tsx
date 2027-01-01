"use client";

import { Suspense, use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { PageHeader, Film } from "@/components/PageHeader";
import { fetchSeats, initiatePayment } from "@/lib/api";
import { TICKET_PRICE_PKR } from "@/lib/types";

function CheckoutContent({ seatId }: { seatId: string }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const resParam = searchParams.get("res") ?? undefined;

  const [reservationId, setReservationId] = useState<string | undefined>(
    resParam
  );
  const [deadline,setDeadline]=useState<number>()
  const [now,tick]=useState(Date.now)
  const remaining=deadline?Math.max(0,Math.ceil((deadline-now)/1000)):0
  useEffect(()=>{
    const timer=setInterval(()=>tick(Date.now()),250)
    return ()=>clearInterval(timer)
  },[])
  const [holdError, setHoldError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if(submitting)return;
    let active = true;
    let checking=false;
    async function check() {
      if(!active||checking)return;
      checking=true;
      try {
        const snap = await fetchSeats();
        if (!active) return;
        const seat = snap.seats.find((s) => s.id === seatId);
        if (!seat) {
          setHoldError(`Seat ${seatId} does not exist.`);
          return;
        }
        if (seat.state === "PAYMENT_PENDING" && seat.ownedByMe && seat.transactionRef) {
          active=false;
          router.replace(`/payment/handoff?tx=${encodeURIComponent(seat.transactionRef)}&seat=${encodeURIComponent(seatId)}`);
          return;
        }
        if (seat.state !== "LOCKED" || !seat.ownedByMe) {
          setHoldError(
            `Your temporary reservation for seat ${seatId} is not active or has expired.`
          );
          return;
        }
        setReservationId(seat.reservationId);
        if(resParam&&resParam!==seat.reservationId){
          setHoldError("This reservation has been replaced.")
          return
        }
        const current=Date.now()
        tick(current)
        setDeadline(current+(seat.expiresAt?Date.parse(seat.expiresAt)-Date.parse(snap.serverTime):(seat.remainingSeconds??0)*1000))
        setHoldError(null);
      } catch {
        if (!active) return;
        setHoldError("Unable to verify reservation status right now.");
      } finally {
        checking=false;
      }
    }
    check();
    const timer = setInterval(check, 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [seatId, router, submitting, resParam]);

  async function handlePay() {
    if (submitting || holdError) return;
    setSubmitting(true);
    try {
      const result = await initiatePayment(seatId, reservationId);
      if (!result.ok) {
        setHoldError(result.error);
        setSubmitting(false);
        return;
      }
      const { transactionRef } = result.data;
      router.push(
        `/payment/handoff?tx=${encodeURIComponent(transactionRef)}&seat=${encodeURIComponent(seatId)}`
      );
    } catch {
      setHoldError("Failed to start payment session. Please try again.");
      setSubmitting(false);
    }
  }


  const error=holdError||(deadline&&!remaining?'Your hold has expired. Choose your seat again.':null)
  return <>
    <PageHeader title="Checkout" step={2}/>
    <section className="receipt">
      <Film/>
      <div className="sheet">
        <div className="pair"><h2>Booking summary</h2>
        {!error&&<strong className="mine">{deadline?'Hold '+Math.floor(remaining/60).toString().padStart(2,'0')+':'+(remaining%60).toString().padStart(2,'0'):'Checking hold…'}</strong>}</div>
        <dl>
          <div><dt>Campus Cinema</dt><dd>Screen 01</dd></div>
          <div><dt>Today, 8:00 PM</dt><dd>Seat {seatId}</dd></div>
          <div><dt>Payment method</dt><dd>JazzCash · Demo</dd></div>
        </dl>
        <div className="total">Total <strong>PKR {TICKET_PRICE_PKR}</strong></div>
        {error?<><p role="alert">{error}</p><Link className="cta" href="/seats">Back to seats</Link></>:
        <button className="cta" disabled={submitting||!remaining||!reservationId} onClick={handlePay}>
          {submitting?'Starting payment…':'Pay PKR '+TICKET_PRICE_PKR}
        </button>}
        <p className="caption">This demo uses a simulated payment. No money will be charged.</p>
      </div>
    </section>
  </>
}

export default function CheckoutPage({params}:{params:Promise<{seatId:string}>}){
  const seatId=use(params).seatId.toUpperCase()
  return <Suspense><CheckoutContent key={seatId} seatId={seatId}/></Suspense>
}