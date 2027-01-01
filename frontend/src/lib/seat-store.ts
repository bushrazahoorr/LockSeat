import crypto from "node:crypto";
import {
  BookingTicket,
  ConcurrencyTestResult,
  HOLD_DURATION_SECONDS,
  LogSeverity,
  OsLogEntry,
  PaymentInitiateResponse,
  PaymentOutcome,
  PaymentStatusResponse,
  SeatDTO,
  SeatState,
  SHOW_META,
  ShowStats,
  TICKET_PRICE_PAISA,
  TICKET_PRICE_PKR,
} from "./types";

import type { DatabaseSync } from "node:sqlite";
import { openDatabase, atomic } from "../../database/db.mjs";
import { seedInventory, merchant as DEMO_MERCHANT_ID } from "../../database/seed.mjs";

function ownerKey(session: string) {
  return crypto.createHash("sha256").update(session).digest("hex");
}

const inventory = `
  SELECT s.id, s.row, s.col, coalesce(r.state,'AVAILABLE') AS state,
    r.user_id AS owner, r.id AS reservationId, r.expires_ms AS expiresAtMs,
    p.transaction_ref AS transactionRef, p.booking_id AS bookingId
  FROM Seats s LEFT JOIN Reservations r ON r.seat_id=s.id AND r.show_id=?
    AND r.state IN ('LOCKED','PAYMENT_PENDING','BOOKED')
  LEFT JOIN Payments p ON p.reservation_id=r.id`;

const tickets = `
  SELECT p.booking_id AS bookingId, r.seat_id AS seatId, r.user_id AS owner,
    r.id AS reservationId, p.transaction_ref AS transactionRef, p.amount_paisa/100.0 AS amountPkr,
    p.currency, 'JazzCash' AS method, s.cinema, ? AS showName, p.verified_at AS confirmedAt
  FROM Payments p JOIN Reservations r ON p.reservation_id=r.id JOIN Shows s ON s.id=r.show_id
  WHERE r.show_id=? AND r.state='BOOKED'`;

interface InternalSeat {
  id: string;
  row: string;
  col: number;
  state: SeatState;
  owner: string | null;
  reservationId: string | null;
  transactionRef: string | null;
  bookingId: string | null;
  expiresAtMs: number | null;
}

interface InternalPayment {
  transactionRef: string;
  reservationId: string;
  seatId: string;
  owner: string;
  amountPaisa: number;
  currency: "PKR";
  status: "PENDING" | "VERIFIED_SUCCESS" | "VERIFIED_FAILURE";
  terminalOutcome: "SUCCESS" | "FAILURE" | null;
  bookingId: string | null;
  createdAt: string;
  verifiedAt: string | null;
  merchantRef: string;
}

interface InternalBooking extends BookingTicket {
  owner: string;
}

const MAX_LOGS = 80;

class LockSeatStore {
  private connection?: DatabaseSync;
  private get db(): DatabaseSync {
    return this.connection ??= openDatabase();
  }

  private transaction<T>(work: () => T): T {
    return atomic(this.db, work);
  }

  private seats(): InternalSeat[] {
    return this.db.prepare(inventory + " ORDER BY s.row,s.col").all(SHOW_META.showId) as unknown as InternalSeat[];
  }

  private seat(id: string): InternalSeat | undefined {
    return this.db.prepare(inventory + " WHERE s.id=?").get(SHOW_META.showId, id) as unknown as InternalSeat | undefined;
  }

  private payment(ref: string): InternalPayment | undefined {
    return this.db.prepare(`
      SELECT p.transaction_ref AS transactionRef, r.id AS reservationId, r.seat_id AS seatId,
        r.user_id AS owner, p.amount_paisa AS amountPaisa, p.currency, p.status,
        CASE p.status WHEN 'VERIFIED_SUCCESS' THEN 'SUCCESS' WHEN 'VERIFIED_FAILURE' THEN 'FAILURE' END AS terminalOutcome,
        p.booking_id AS bookingId, p.created_at AS createdAt, p.verified_at AS verifiedAt,
        p.merchant_ref AS merchantRef
      FROM Payments p JOIN Reservations r ON r.id=p.reservation_id
      WHERE p.transaction_ref=? AND r.show_id=?`).get(ref, SHOW_META.showId) as unknown as InternalPayment | undefined;
  }

  private logs: OsLogEntry[] = [];
  private threadSeq = 101;
  private conflicts = 0;
  private totalRequests = 0;
  private activeThreads = 0;

  private nextThreadId(): number {
    const id = this.threadSeq++;
    if (this.threadSeq > 999) this.threadSeq = 101;
    return id;
  }

  private pushLog(
    threadId: number,
    message: string,
    severity: LogSeverity,
    extra?: { seatId?: string; httpStatus?: number }
  ): void {
    const entry: OsLogEntry = {
      id: `log-${crypto.randomBytes(4).toString("hex")}`,
      timestamp: new Date().toISOString(),
      threadId,
      message,
      severity,
      seatId: extra?.seatId,
      httpStatus: extra?.httpStatus,
    };
    this.logs.unshift(entry);
    if (this.logs.length > MAX_LOGS) {
      this.logs.length = MAX_LOGS;
    }
  }

  private sweepExpiredUnlocked(nowMs: number): void {
    const expired = this.db.prepare(`
      UPDATE Reservations SET state='EXPIRED', expires_ms=NULL
      WHERE state='LOCKED' AND expires_ms<=? RETURNING seat_id`).all(nowMs);
    for (const {seat_id} of expired) {
      this.pushLog(0, `Expired hold / ${seat_id} released`, "released", {seatId: String(seat_id)});
    }
  }

  private toDTO(seat: InternalSeat, sessionId: string, nowMs: number): SeatDTO {
    const ownedByMe = seat.owner !== null && seat.owner === ownerKey(sessionId);
    const remainingSeconds =
      seat.state === "LOCKED" && seat.expiresAtMs !== null
        ? Math.max(0, Math.ceil((seat.expiresAtMs - nowMs) / 1000))
        : null;

    return {
      id: seat.id,
      row: seat.row,
      col: seat.col,
      state: seat.state,
      pricePkr: TICKET_PRICE_PKR,
      ownedByMe,
      reservationId: ownedByMe ? (seat.reservationId ?? undefined) : undefined,
      transactionRef: ownedByMe ? (seat.transactionRef ?? undefined) : undefined,
      bookingId: ownedByMe ? (seat.bookingId ?? undefined) : undefined,
      expiresAt:
        seat.state === "LOCKED" && seat.expiresAtMs !== null
          ? new Date(seat.expiresAtMs).toISOString()
          : null,
      remainingSeconds,
    };
  }

  private computeStatsUnlocked(rows = this.seats()): ShowStats {
    let available = 0;
    let held = 0;
    let pending = 0;
    let booked = 0;
    for (const s of rows) {
      if (s.state === "AVAILABLE") available++;
      else if (s.state === "LOCKED") held++;
      else if (s.state === "PAYMENT_PENDING") pending++;
      else if (s.state === "BOOKED") booked++;
    }
    return {
      ...SHOW_META,
      total: rows.length,
      available,
      held,
      pending,
      booked,
      conflicts: this.conflicts,
      totalRequests: this.totalRequests,
      activeThreads: this.activeThreads,
    };
  }

  async getSeatsSnapshot(sessionId: string): Promise<{
    serverTime: string;
    sessionId: string;
    stats: ShowStats;
    seats: SeatDTO[];
  }> {
    return this.transaction(() => {
      const nowMs = Date.now();
      this.sweepExpiredUnlocked(nowMs);
      const rows = this.seats();
      const seats = rows.map((s) =>
        this.toDTO(s, sessionId, nowMs)
      );
      return {
        serverTime: new Date(nowMs).toISOString(),
        sessionId,
        stats: this.computeStatsUnlocked(rows),
        seats,
      };
    });
  }

  async lockSeat(
    seatIdRaw: string,
    sessionId: string,
    options?: { threadId?: number; silentWaiting?: boolean }
  ): Promise<
    | { ok: true; seat: SeatDTO; reservationId: string; expiresAt: string }
    | { ok: false; status: number; code: "INVALID_SEAT" | "CONFLICT"; error: string }
  > {
    const seatId = seatIdRaw.trim().toUpperCase();
    const threadId = options?.threadId ?? this.nextThreadId();
    this.totalRequests++;
    this.activeThreads++;

    if (!options?.silentWaiting) {
      this.pushLog(threadId, `Thread ${threadId}  waiting for SQLite`, "waiting", {
        seatId,
      });
    }

    try {
      return await this.transaction(() => {
        const nowMs = Date.now();
        this.sweepExpiredUnlocked(nowMs);
        const seat = this.seat(seatId);
        if (!seat) {
          this.pushLog(
            threadId,
            `Thread ${threadId}  SQLite transaction / invalid seat ${seatId}`,
            "conflict",
            { seatId, httpStatus: 400 }
          );
          return {
            ok: false as const,
            status: 400,
            code: "INVALID_SEAT" as const,
            error: `Seat ${seatId} does not exist.`,
          };
        }

        if (seat.state !== "AVAILABLE") {
          const reason =
            seat.state === "BOOKED"
              ? `Seat ${seatId} is already booked.`
              : seat.state === "PAYMENT_PENDING"
                ? `Seat ${seatId} has a payment pending verification.`
                : seat.owner === ownerKey(sessionId)
                  ? `You already hold seat ${seatId}.`
                  : `Another user reserved ${seatId}.`;

          this.pushLog(
            threadId,
            `Thread ${threadId}  SQLite transaction / HTTP 409 conflict (${seatId})`,
            "conflict",
            { seatId, httpStatus: 409 }
          );
          this.pushLog(threadId, `Thread ${threadId}  transaction complete`, "released");

          this.conflicts++;
          return {
            ok: false as const,
            status: 409,
            code: "CONFLICT" as const,
            error: reason,
          };
        }

        const reservationId = "R-" + crypto.randomUUID();
        const owner = ownerKey(sessionId);
        const expiresAtMs = nowMs + HOLD_DURATION_SECONDS * 1000;
        this.db.prepare("INSERT INTO Users(id,name,role) VALUES (?,'Guest','customer') ON CONFLICT(id) DO NOTHING").run(owner);
        this.db.prepare(`INSERT INTO Reservations(id,user_id,show_id,seat_id,state,created_ms,expires_ms)
          VALUES (?,?,?,?,'LOCKED',?,?)`).run(reservationId, owner, SHOW_META.showId, seatId, nowMs, expiresAtMs);

        this.pushLog(
          threadId,
          `Thread ${threadId}  SQLite transaction / ${seatId} held`,
          "acquired",
          { seatId, httpStatus: 200 }
        );
        this.pushLog(threadId, `Thread ${threadId}  transaction complete`, "released");

        return {
          ok: true as const,
          seat: this.toDTO(this.seat(seatId)!, sessionId, nowMs),
          reservationId,
          expiresAt: new Date(expiresAtMs).toISOString(),
        };
      });
    } finally {
      this.activeThreads = Math.max(0, this.activeThreads - 1);
    }
  }

  async releaseSeat(
    seatIdRaw: string,
    sessionId: string,
    reservationId?: string
  ): Promise<
    | { ok: true; seat: SeatDTO }
    | { ok: false; status: number; error: string }
  > {
    const seatId = seatIdRaw.trim().toUpperCase();
    const threadId = this.nextThreadId();
    this.totalRequests++;

    return this.transaction(() => {
      const nowMs = Date.now();
      this.sweepExpiredUnlocked(nowMs);
      const seat = this.seat(seatId);
      if (!seat) {
        return { ok: false as const, status: 404, error: `Seat ${seatId} not found.` };
      }
      if (seat.state !== "LOCKED") {
        this.conflicts++;
        return {
          ok: false as const,
          status: 409,
          error:
            seat.state === "PAYMENT_PENDING"
              ? "Cannot release seat while payment is pending verification."
              : `Seat ${seatId} is not currently held.`,
        };
      }
      if (seat.owner !== ownerKey(sessionId)) {
        this.pushLog(
          threadId,
          `Thread ${threadId}  release denied / ownership mismatch (${seatId})`,
          "conflict",
          { seatId, httpStatus: 403 }
        );
        return {
          ok: false as const,
          status: 403,
          error: "Only the reservation owner can release this hold.",
        };
      }
      if (reservationId && seat.reservationId !== reservationId) {
        this.conflicts++;
        return {
          ok: false as const,
          status: 409,
          error: "Reservation reference does not match active hold.",
        };
      }

      this.db.prepare("UPDATE Reservations SET state='RELEASED', expires_ms=NULL WHERE id=? AND state='LOCKED'")
        .run(seat.reservationId);
      this.pushLog(
        threadId,
        `Thread ${threadId}  SQLite transaction / ${seatId} released by owner`,
        "released",
        { seatId, httpStatus: 200 }
      );
      return { ok: true as const, seat: this.toDTO(this.seat(seatId)!, sessionId, nowMs) };
    });
  }

  async initiatePayment(
    seatIdRaw: string,
    sessionId: string,
    reservationId?: string,
    origin = "http://localhost:3000"
  ): Promise<
    | { ok: true; payload: PaymentInitiateResponse }
    | { ok: false; status: number; error: string }
  > {
    const seatId = seatIdRaw.trim().toUpperCase();
    const threadId = this.nextThreadId();
    this.totalRequests++;

    return this.transaction(() => {
      const nowMs = Date.now();
      this.sweepExpiredUnlocked(nowMs);
      const seat = this.seat(seatId);
      if (!seat) {
        return { ok: false as const, status: 404, error: `Seat ${seatId} not found.` };
      }
      if (seat.owner !== ownerKey(sessionId)) {
        this.pushLog(
          threadId,
          `Thread ${threadId}  payment denied / not seat owner (${seatId})`,
          "conflict",
          { seatId, httpStatus: 403 }
        );
        return {
          ok: false as const,
          status: 403,
          error: "You do not hold an active reservation for this seat.",
        };
      }
      if (reservationId && seat.reservationId !== reservationId) {
        this.conflicts++;
        return {
          ok: false as const,
          status: 409,
          error: "Reservation has expired or does not match.",
        };
      }

      // Idempotent if already PAYMENT_PENDING for same owner
      if (seat.state === "PAYMENT_PENDING" && seat.transactionRef) {
        const existing = this.payment(seat.transactionRef);
        if (existing) {
          return {
            ok: true as const,
            payload: this.buildInitiatePayload(existing, origin),
          };
        }
      }

      if (seat.state !== "LOCKED" || !seat.reservationId) {
        this.conflicts++;
        return {
          ok: false as const,
          status: 409,
          error: `Seat ${seatId} hold is no longer active. Please reserve again.`,
        };
      }

      const transactionRef = "T-" + crypto.randomUUID();
      this.db.prepare(`INSERT INTO Payments(transaction_ref,reservation_id,amount_paisa,currency,
        merchant_ref,created_at,status) VALUES (?,?,?,'PKR',?,?,'PENDING')`)
        .run(transactionRef, seat.reservationId, TICKET_PRICE_PAISA, DEMO_MERCHANT_ID, new Date(nowMs).toISOString());
      const payment = this.payment(transactionRef)!;

      this.pushLog(
        threadId,
        `Payment  ${transactionRef} pending / transaction complete`,
        "pending",
        { seatId: seat.id, httpStatus: 200 }
      );

      return {
        ok: true as const,
        payload: this.buildInitiatePayload(payment, origin),
      };
    });
  }

  private buildInitiatePayload(
    payment: InternalPayment,
    origin: string
  ): PaymentInitiateResponse {
    const dt = payment.createdAt.replace(/[-:TZ.]/g, "").slice(0, 14);
    const previewHash = crypto
      .createHash("sha256")
      .update(
        `${payment.merchantRef}|${payment.transactionRef}|${payment.amountPaisa}|${payment.currency}`
      )
      .digest("hex")
      .slice(0, 24)
      .toUpperCase();

    return {
      ok: true,
      transactionRef: payment.transactionRef,
      reservationId: payment.reservationId,
      seatId: payment.seatId,
      amountPkr: TICKET_PRICE_PKR,
      amountPaisa: payment.amountPaisa,
      currency: "PKR",
      merchantRef: payment.merchantRef,
      signedPayloadPreview: {
        pp_MerchantID: payment.merchantRef,
        pp_TxnRefNo: payment.transactionRef,
        pp_Amount: String(payment.amountPaisa),
        pp_TxnCurrency: payment.currency,
        pp_TxnDateTime: dt,
        pp_ReturnURL: `${origin}/payment/status?tx=${payment.transactionRef}`,
        pp_SecureHash: `${previewHash}...`,
      },
      gatewayNote:
        "Sandbox simulation payload. No merchant secrets or real JazzCash credentials are stored or transmitted.",
    };
  }

  async applyPaymentReturn(params: {
    transactionRef: string;
    outcome: PaymentOutcome;
    amountPaisa?: number;
    currency?: string;
    merchantRef?: string;
    sessionId: string;
  }): Promise<
    | { ok: true; data: PaymentStatusResponse }
    | { ok: false; status: number; error: string }
  > {
    const threadId = this.nextThreadId();
    this.totalRequests++;

    return this.transaction(() => {
      const payment = this.payment(params.transactionRef);
      if (!payment) {
        return {
          ok: false as const,
          status: 404,
          error: `Transaction ${params.transactionRef} not found.`,
        };
      }
      if (payment.owner !== ownerKey(params.sessionId)) {
        return {
          ok: false as const,
          status: 403,
          error: "Transaction does not belong to your session.",
        };
      }

      const amount = params.amountPaisa ?? TICKET_PRICE_PAISA;
      const currency = params.currency ?? "PKR";
      const merchantRef = params.merchantRef ?? DEMO_MERCHANT_ID;

      // FR-13: Match merchant, amount, currency and transaction reference
      if (
        amount !== payment.amountPaisa ||
        currency !== payment.currency ||
        merchantRef !== payment.merchantRef
      ) {
        this.pushLog(
          threadId,
          `Payment  ${payment.transactionRef} rejected / mismatch (amount/currency/merchant)`,
          "conflict",
          { seatId: payment.seatId, httpStatus: 422 }
        );
        return {
          ok: false as const,
          status: 422,
          error: `Verification mismatch: expected ${payment.merchantRef}, PKR ${payment.amountPaisa / 100}. Seat ${payment.seatId} remains pending.`,
        };
      }

      const seat = this.seat(payment.seatId)!;

      // FR-16: Duplicate / contradictory terminal response handling
      if (payment.terminalOutcome !== null) {
        if (params.outcome === "UNKNOWN") {
          return {
            ok: true as const,
            data: this.toPaymentStatus(payment, seat, {
              idempotentReplay: true,
              message:
                payment.terminalOutcome === "SUCCESS"
                  ? "Booking already verified; late unknown status ignored."
                  : "Failure already verified; seat already released.",
            }),
          };
        }
        if (params.outcome === payment.terminalOutcome) {
          this.pushLog(
            threadId,
            `Payment  ${payment.transactionRef} duplicate callback ignored (idempotent)`,
            "pending",
            { seatId: payment.seatId }
          );
          return {
            ok: true as const,
            data: this.toPaymentStatus(payment, seat, {
              idempotentReplay: true,
              message: `Duplicate ${params.outcome.toLowerCase()} response processed idempotently.`,
            }),
          };
        } else {
          this.pushLog(
            threadId,
            `Payment  ${payment.transactionRef} contradictory terminal outcome flagged`,
            "conflict",
            { seatId: payment.seatId, httpStatus: 200 }
          );
          return {
            ok: true as const,
            data: this.toPaymentStatus(payment, seat, {
              contradictionDetected: true,
              message: `Contradictory callback (${params.outcome}) ignored. Original verified state (${payment.terminalOutcome}) preserved for reconciliation.`,
            }),
          };
        }
      }

      if (params.outcome === "UNKNOWN") {
        // FR-15: Timeout / unknown keeps seat protected in PAYMENT_PENDING
        this.pushLog(
          threadId,
          `Payment  ${payment.transactionRef} unknown / ${payment.seatId} remains pending`,
          "pending",
          { seatId: payment.seatId }
        );
        return {
          ok: true as const,
          data: this.toPaymentStatus(payment, seat, {
            message:
              "Gateway result unresolved. Seat remains protected in PAYMENT_PENDING until verified.",
          }),
        };
      }

      const success = params.outcome === "SUCCESS";
      const bookingId = success ? "LS-" + crypto.randomUUID() : null;
      this.db.prepare(`UPDATE Payments SET status=?, verified_at=?, booking_id=? WHERE transaction_ref=?`)
        .run(success ? "VERIFIED_SUCCESS" : "VERIFIED_FAILURE", new Date().toISOString(), bookingId, payment.transactionRef);
      const settled = this.payment(payment.transactionRef)!;

      if (success) {
        this.pushLog(
          threadId,
          `Verified success / ${seat.id} booked once (${bookingId})`,
          "verified",
          { seatId: seat.id, httpStatus: 200 }
        );

        return {
          ok: true as const,
          data: this.toPaymentStatus(settled, seat, {
            message: `Payment verified and booking ${bookingId} confirmed.`,
          }),
        };
      }

      this.pushLog(
        threadId,
        `Verified failure / ${seat.id} released`,
        "conflict",
        { seatId: seat.id, httpStatus: 200 }
      );

      return {
        ok: true as const,
        data: this.toPaymentStatus(settled, seat, {
          message: `Verified payment failure. Seat ${seat.id} has been released.`,
        }),
      };
    });
  }

  private toPaymentStatus(
    payment: InternalPayment,
    seat: InternalSeat,
    extra: {
      message: string;
      idempotentReplay?: boolean;
      contradictionDetected?: boolean;
    }
  ): PaymentStatusResponse {
    const state: PaymentStatusResponse["state"] =
      payment.status === "VERIFIED_SUCCESS"
        ? "BOOKED"
        : payment.status === "VERIFIED_FAILURE"
          ? "AVAILABLE"
          : seat.state === "PAYMENT_PENDING"
            ? "PAYMENT_PENDING"
            : "AVAILABLE";

    return {
      ok: true,
      transactionRef: payment.transactionRef,
      seatId: payment.seatId,
      state,
      status: payment.status,
      bookingId: payment.bookingId ?? undefined,
      amountPkr: payment.amountPaisa / 100,
      currency: payment.currency,
      method: "JazzCash",
      verifiedAt: payment.verifiedAt,
      message: extra.message,
      idempotentReplay: extra.idempotentReplay,
      contradictionDetected: extra.contradictionDetected,
    };
  }

  async getPaymentStatus(
    transactionRef: string,
    sessionId: string,
    origin: string
  ): Promise<
    | { ok: true; data: PaymentStatusResponse }
    | { ok: false; status: number; error: string }
  > {
    return this.transaction(() => {
      const payment = this.payment(transactionRef);
      if (!payment) {
        return {
          ok: false as const,
          status: 404,
          error: `Transaction ${transactionRef} not found.`,
        };
      }
      if (payment.owner !== ownerKey(sessionId)) {
        return {
          ok: false as const,
          status: 403,
          error: "Unauthorised access to transaction status.",
        };
      }
      const seat = this.seat(payment.seatId)!;
      const msg =
        payment.status === "VERIFIED_SUCCESS"
          ? `Payment verified. Booking ${payment.bookingId} confirmed.`
          : payment.status === "VERIFIED_FAILURE"
            ? `Verified payment failure. Seat ${payment.seatId} has been released.`
            : "Waiting for verified gateway status.";
      return {
        ok: true as const,
        data: {...this.toPaymentStatus(payment, seat, {message:msg}), signedPayloadPreview:this.buildInitiatePayload(payment, origin).signedPayloadPreview},
      };
    });
  }

  async getBooking(
    bookingId: string,
    sessionId: string
  ): Promise<
    | { ok: true; booking: BookingTicket }
    | { ok: false; status: number; error: string }
  > {
    return this.transaction(() => {
      const b = this.db.prepare(tickets + " AND p.booking_id=?")
        .get(SHOW_META.showName, SHOW_META.showId, bookingId) as unknown as InternalBooking | undefined;
      if (!b) {
        return { ok: false as const, status: 404, error: "Booking not found." };
      }
      if (b.owner !== ownerKey(sessionId)) {
        return {
          ok: false as const,
          status: 403,
          error: "Unauthorised access to booking ticket.",
        };
      }
      const { owner: _omit, ...publicTicket } = b;
      return { ok: true as const, booking: publicTicket };
    });
  }

  async getMyLatestBooking(sessionId: string): Promise<BookingTicket | null> {
    return this.transaction(() => {
      const latest = this.db.prepare(tickets + " AND r.user_id=? ORDER BY p.verified_at DESC, p.rowid DESC LIMIT 1")
        .get(SHOW_META.showName, SHOW_META.showId, ownerKey(sessionId)) as unknown as InternalBooking | undefined;
      if (!latest) return null;
      const { owner: _omit, ...publicTicket } = latest;
      return publicTicket;
    });
  }

  async getStats(): Promise<ShowStats> {
    return this.transaction(() => {
      this.sweepExpiredUnlocked(Date.now());
      return this.computeStatsUnlocked();
    });
  }

  async getLogs(): Promise<OsLogEntry[]> {
    return [...this.logs];
  }

  async runConcurrencyTest(
    targetSeatId?: string,
    releaseAfterTest = true
  ): Promise<ConcurrencyTestResult> {
    // Pick an available seat if none supplied
    const chosenSeatId = await this.transaction(() => {
      this.sweepExpiredUnlocked(Date.now());
      if (targetSeatId) {
        const s = this.seat(targetSeatId.toUpperCase());
        if (s && s.state === "AVAILABLE") return s.id;
      }
      for (const s of this.seats()) {
        if (s.state === "AVAILABLE") return s.id;
      }
      return "D5";
    });

    const totalAttempts = 50;
    const start = performance.now();
    const baseThread = 201;

    const attempts = Array.from({ length: totalAttempts }, (_, idx) => {
      const threadId = baseThread + idx;
      const fakeOwner = `stress_worker_${threadId}`;
      return this.lockSeat(chosenSeatId, fakeOwner, {
        threadId,
        silentWaiting: true,
      }).then((res) => ({ res, threadId, fakeOwner }));
    });

    const results = await Promise.all(attempts);
    const elapsedMs = Math.round((performance.now() - start) * 100) / 100;

    let accepted = 0;
    let rejected = 0;
    let winnerThread: number | null = null;
    let winnerOwner: string | null = null;
    let winnerReservationId: string | null = null;

    for (const item of results) {
      if (item.res.ok) {
        accepted++;
        winnerThread = item.threadId;
        winnerOwner = item.fakeOwner;
        winnerReservationId = item.res.reservationId;
      } else {
        rejected++;
      }
    }

    if (releaseAfterTest && winnerOwner && winnerReservationId) {
      await this.releaseSeat(chosenSeatId, winnerOwner, winnerReservationId);
    }

    this.pushLog(
      0,
      `Stress test  50 threads on ${chosenSeatId} -> ${accepted} accepted, ${rejected} rejected (${elapsedMs} ms)`,
      accepted === 1 && rejected === 49 ? "verified" : "conflict",
      { seatId: chosenSeatId }
    );

    return {
      seatId: chosenSeatId,
      totalAttempts,
      accepted,
      rejected,
      winnerThread,
      winnerReservationId,
      elapsedMs,
      releasedAfterTest: releaseAfterTest,
    };
  }

  async simulateConflictOnSeat(seatIdRaw: string): Promise<{
    ok: boolean;
    seatId: string;
    message: string;
  }> {
    const seatId = seatIdRaw.trim().toUpperCase();
    const result = await this.lockSeat(seatId, `competitor_${Date.now()}`, {
      threadId: this.nextThreadId(),
    });
    if (result.ok) {
      return {
        ok: true,
        seatId,
        message: `Simulated competing session acquired ${seatId} (${result.reservationId}).`,
      };
    }
    return {
      ok: false,
      seatId,
      message: result.error,
    };
  }

  async resetDemo(): Promise<void> {
    await this.transaction(() => {
      this.db.exec("DELETE FROM Payments; DELETE FROM Reservations; DELETE FROM Users WHERE email IS NULL");
      seedInventory(this.db);
      this.logs = [];
      this.totalRequests = this.conflicts = 0;
    });
  }
}

const globalForStore = globalThis as unknown as {
  __lockSeatStore?: LockSeatStore;
};

export const lockSeatStore =
  globalForStore.__lockSeatStore ??
  (globalForStore.__lockSeatStore = new LockSeatStore());
