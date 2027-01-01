"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Theatre } from './Theatre'
import { PageHeader, Film } from './PageHeader'
import { ArrowRight, CalendarDays, MapPin, Monitor, Armchair, Clock3 } from 'lucide-react'
import {
  fetchSeats,
  requestSeatLock,
  requestSeatRelease,
  simulateConflict,
} from "@/lib/api";
import type { SeatDTO } from "@/lib/types";
import { TICKET_PRICE_PKR } from "@/lib/types";

function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function SeatsExperience() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialSeat = searchParams.get("seat")?.toUpperCase() ?? "C3";

  const [seats, setSeats] = useState<SeatDTO[]>([]);
  const [selectedId, setSelectedId] = useState<string>(/^[A-D][1-5]$/.test(initialSeat)?initialSeat:"C3");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [conflictSeatId, setConflictSeatId] = useState<string | null>(null);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [connectionError,setConnectionError]=useState("")
  const offline=!!connectionError
  const revision=useRef(0);
  const pending=useRef<AbortController|null>(null)
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const mountedRef = useRef(true);
  const lastSuccess = useRef(0);

  const loadSnapshot = useCallback(async (background=false) => {
    if(background && pending.current)return
    pending.current?.abort()
    const requestController=new AbortController()
    pending.current=requestController
    const request=++revision.current;
    const stale=setTimeout(()=>{
      if(mountedRef.current && request===revision.current){
        setConnectionError("Waiting for the seat API.")
      }
    },10000)
    try {
      const snap = await fetchSeats(requestController.signal);
      if (!mountedRef.current || request!==revision.current) return;
      lastSuccess.current = Date.now();
      setSeats(snap.seats);
      setConnectionError("");
      setClockOffsetMs(new Date(snap.serverTime).getTime() - Date.now());
      setLoading(false);
    } catch (error) {
      if (!mountedRef.current || request!==revision.current) return;
      setConnectionError(error instanceof Error?error.message:"Seat updates interrupted.");
      setLoading(false);
    } finally {
      clearTimeout(stale);
      if(request===revision.current)pending.current=null;
    }
  }, []);

  // FR-08: Poll seat status every 1 second
  useEffect(() => {
    mountedRef.current = true;
    // Skip a cancelled Strict Mode mount before issuing a session cookie.
    const first=setTimeout(()=>loadSnapshot(true),0);
    const poll = setInterval(()=>loadSnapshot(true), 1000);
    const tick = setInterval(() => setNowMs(Date.now()), 250);
    function disconnect() {
      revision.current++;
      pending.current?.abort();
      pending.current=null;
      setConnectionError("Network offline.");
    }
    function reconnect() {
      void loadSnapshot();
    }
    function resume() {
      if(document.visibilityState!=="visible" || !lastSuccess.current)return;
      if(Date.now()-lastSuccess.current>10000){
        setConnectionError("Refreshing seat availability.");
        reconnect();
      }
    }
    window.addEventListener("offline",disconnect);
    window.addEventListener("online",reconnect);
    document.addEventListener("visibilitychange",resume);
    return () => {
      window.removeEventListener("offline",disconnect);
      window.removeEventListener("online",reconnect);
      document.removeEventListener("visibilitychange",resume);
      mountedRef.current = false;
      clearTimeout(first);
      revision.current++;
      pending.current?.abort();pending.current=null;
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [loadSnapshot]);

  const selectedSeat = useMemo(
    () => seats.find((s) => s.id === selectedId) ?? null,
    [seats, selectedId]
  );

  const isHeldByMe =
    selectedSeat?.state === "LOCKED" && selectedSeat.ownedByMe === true;
  const isConflictView =
    conflictSeatId === selectedId && conflictMessage !== null && selectedSeat?.state !== "AVAILABLE";

  const liveRemainingSeconds = useMemo(() => {
    if (!selectedSeat || selectedSeat.state !== "LOCKED" || !selectedSeat.expiresAt) {
      return selectedSeat?.remainingSeconds ?? 0;
    }
    const serverNow = nowMs + clockOffsetMs;
    const expiresMs = new Date(selectedSeat.expiresAt).getTime();
    return Math.max(0, Math.ceil((expiresMs - serverNow) / 1000));
  }, [selectedSeat, nowMs, clockOffsetMs]);

  const expired=useRef<string|undefined>(undefined)
  // If my hold hits 0, refresh immediately so UI transitions cleanly back to Available
  useEffect(() => {
    if (isHeldByMe && liveRemainingSeconds <= 0 && expired.current!==selectedSeat.reservationId) {
      expired.current=selectedSeat.reservationId;
      loadSnapshot();
    }
  }, [isHeldByMe, selectedSeat?.reservationId, liveRemainingSeconds, loadSnapshot]);

  function handleSelectSeat(seat: SeatDTO) {
    setSelectedId(seat.id);
    setErrorBanner(null);
    if (conflictSeatId !== seat.id) {
      setConflictSeatId(null);
      setConflictMessage(null);
    }
  }

  async function handleReserve() {
    if (busy || offline || selectedSeat?.state!=="AVAILABLE") return;
    setBusy(true);
    setErrorBanner(null);
    setConflictSeatId(null);
    setConflictMessage(null);

    try {
      const { status, data } = await requestSeatLock(selectedId);
      await loadSnapshot();
      if (status === 409 || !data.ok) {
        setConflictSeatId(selectedId);
        setConflictMessage(data.error ?? `Another user reserved ${selectedId}.`);
      }
    } catch {
      setErrorBanner("Network error while locking seat. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRelease() {
    if (!selectedSeat || !isHeldByMe || busy) return;
    setBusy(true);
    setErrorBanner(null);
    try {
      const res = await requestSeatRelease(
        selectedSeat.id,
        selectedSeat.reservationId
      );
      if (!res.ok) {
        setErrorBanner(res.error ?? "Unable to release reservation.");
      }
      await loadSnapshot();
    } catch {
      setErrorBanner("Network error while releasing reservation.");
    } finally {
      setBusy(false);
    }
  }

  function handleChooseAnother() {
    setConflictSeatId(null);
    setConflictMessage(null);
    const score=(s:SeatDTO)=>Math.abs(s.row.charCodeAt(0)-selectedId.charCodeAt(0))
      +Math.abs(s.col-Number(selectedId[1]))+Math.abs(s.col-3)*.55
    const nextAvailable=seats.filter(s=>s.state==="AVAILABLE"&&s.id!==selectedId)
      .sort((a,b)=>score(a)-score(b))[0]
    if (nextAvailable) {
      setSelectedId(nextAvailable.id);
    }
  }

  async function handleSimulateConflict() {
    if (!selectedId || busy) return;
    setBusy(true);
    setErrorBanner(null);
    try {
      // First let a competing session lock this seat, then attempt our own lock to trigger a genuine HTTP 409
      await simulateConflict(selectedId);
      const { status, data } = await requestSeatLock(selectedId);
      await loadSnapshot();
      if (status === 409 || !data.ok) {
        setConflictSeatId(selectedId);
        setConflictMessage(data.error ?? `Another user reserved ${selectedId}.`);
      }
    } catch {
      setErrorBanner("Failed to simulate conflict.");
    } finally {
      setBusy(false);
    }
  }

  const available=selectedSeat?.state==="AVAILABLE"
  const price=selectedSeat?.pricePkr??TICKET_PRICE_PKR
  const blocked=busy||loading||offline||!selectedSeat
  const message=isConflictView?conflictMessage:isHeldByMe?"Held for you · "+formatCountdown(liveRemainingSeconds):
    selectedSeat?.state==="LOCKED"?"Held by another guest":selectedSeat?.state==="BOOKED"?"Booked":selectedSeat?.state==="PAYMENT_PENDING"?"Payment pending":loading?"Loading…":"Available"
  return <div className="booking">
    <PageHeader title="Choose your seat" step={1}/>
    {(offline||errorBanner)&&<p role="alert">{offline?<>{connectionError} {seats.length?"Showing last known seats. ":""}Reconnecting… <button className="underline" onClick={()=>loadSnapshot()}>Retry now</button></>:errorBanner}</p>}
    <div className="booking-grid">
      <Theatre seats={seats} selected={selectedId} onSelect={handleSelectSeat} disabled={busy||loading||!seats.length} live={!offline&&!loading}/>
      <aside className="ticket">
        <Film/>
        <div className="details">
          <dl>
            <div><dt><MapPin/>Cinema</dt><dd>Campus Cinema</dd></div>
            <div><dt><CalendarDays/>Showtime</dt><dd>Today, 8:00 PM</dd></div>
            <div><dt><Monitor/>Screen</dt><dd>01 &nbsp;·&nbsp; Dolby Atmos</dd></div>
          </dl>
          <div className="selection">
            <strong><Armchair/>Seat {selectedId}</strong>
            <span className={isHeldByMe?"mine":selectedSeat?.state} role="status">{offline?"Offline":message}</span>
          </div>
          <div className="total">Total <strong>PKR {price}</strong></div>
          {isHeldByMe?<><button className="cta" disabled={blocked||!liveRemainingSeconds} onClick={()=>router.push('/checkout/'+selectedId+'?res='+encodeURIComponent(selectedSeat.reservationId??''))}>Checkout <ArrowRight/></button>
          <button className="release" disabled={blocked} onClick={handleRelease}>Release seat</button></>:
          selectedSeat?.ownedByMe&&selectedSeat.state==='PAYMENT_PENDING'&&selectedSeat.transactionRef?
          <Link className="cta" href={'/payment/status?tx='+encodeURIComponent(selectedSeat.transactionRef)}>Check payment</Link>:
          selectedSeat?.ownedByMe&&selectedSeat.bookingId?
          <Link className="cta" href={'/payment/success?booking='+encodeURIComponent(selectedSeat.bookingId)}>View ticket</Link>:
          available&&!isConflictView||loading||!selectedSeat?<><button className="cta" disabled={blocked} onClick={handleReserve}>{busy?"Reserving…":offline?"Waiting for live seats":loading?"Loading seats…":"Reserve "+selectedId}<ArrowRight/></button>
          <small><Clock3/>60-second hold before payment</small></>:
          <button className="cta" disabled={blocked||!seats.some(s=>s.state==='AVAILABLE')} onClick={handleChooseAnother}>{seats.some(s=>s.state==='AVAILABLE')?'Choose another seat':'No seats available'}</button>}
        </div>
      </aside>
    </div>
    {searchParams.has("demo")&&<button className="release" disabled={blocked||!available} onClick={handleSimulateConflict}>Simulate booking conflict</button>}
  </div>
}
