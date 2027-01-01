"use client";

import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import {
  fetchMonitorData,
  resetDemoState,
  runConcurrencyStressTest,
} from "@/lib/api";
import type {
  ConcurrencyTestResult,

  OsLogEntry,
  ShowStats,
} from "@/lib/types";



export default function MonitorPage() {
  const [stats, setStats] = useState<ShowStats | null>(null);
  const [logs, setLogs] = useState<OsLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [lastTest, setLastTest] = useState<ConcurrencyTestResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const data = await fetchMonitorData();
      setStats(data.stats);
      setLogs(data.logs);
      setErrorMsg(null);
      setLoading(false);
    } catch {
      setErrorMsg("Unable to load monitor metrics.");
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 1500);
    return () => clearInterval(timer);
  }, [refresh]);

  async function handleRunStressTest() {
    if (testing) return;
    setTesting(true);
    setErrorMsg(null);
    try {
      const res = await runConcurrencyStressTest(undefined, true);
      setLastTest(res);
      await refresh();
    } catch {
      setErrorMsg("Failed to execute concurrency test.");
    } finally {
      setTesting(false);
    }
  }

  async function handleReset() {
    if (resetting||!window.confirm("Reset demo inventory? All test bookings and holds will be cleared.")) return;
    setResetting(true);
    try {
      await resetDemoState();
      setLastTest(null);
      await refresh();
    } catch {
      setErrorMsg("Failed to reset demo state.");
    } finally {
      setResetting(false);
    }
  }


  return <>
    <PageHeader title="Seat monitor"/>
    <div className="pair flexible"><p>Campus Cinema · Screen 01 · {loading?'Connecting…':stats?.total+' seats'}</p>
      <div className="actions"><button className="secondary" disabled={testing||resetting} onClick={handleReset}>Reset demo</button>
      <button className="cta" disabled={testing||resetting} onClick={handleRunStressTest}>{testing?'Testing…':'Run 50-thread test'}</button></div>
    </div>
    {errorMsg&&<p role="alert">{errorMsg}</p>}
    {lastTest&&<p className="report">Seat {lastTest.seatId} · {lastTest.accepted} accepted · {lastTest.rejected} rejected · {lastTest.elapsedMs} ms · {lastTest.releasedAfterTest?'Released':'Held'}</p>}
    {stats&&<div className="metrics">{[['Available',stats.available,'AVAILABLE'],['Held',stats.held,'LOCKED'],['Pending',stats.pending,'PAYMENT_PENDING'],['Booked',stats.booked,'BOOKED']].map(([label,value,tone])=>
      <div key={label}>{label}<strong className={String(tone)}>{value}</strong></div>)}</div>}
    <section className="events">
      <div className="pair flexible"><h2>Activity log</h2><span>{stats?.totalRequests??0} requests · {stats?.conflicts??0} {stats?.conflicts===1?"conflict":"conflicts"} (409) · {stats?.activeThreads??0} active threads</span></div>
      {logs.map(log=><div className="event" key={log.id}><time>{new Date(log.timestamp).toLocaleTimeString('en-GB')}</time>
        <strong className={log.severity}>{log.severity}</strong><span>{log.message}</span></div>)}
    </section>
  </>
}