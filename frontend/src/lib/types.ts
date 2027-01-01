export type SeatState =
  | "AVAILABLE"
  | "LOCKED"
  | "PAYMENT_PENDING"
  | "BOOKED";

export type PaymentOutcome = "SUCCESS" | "FAILURE" | "UNKNOWN";

export type LogSeverity =
  | "acquired"
  | "waiting"
  | "released"
  | "conflict"
  | "pending"
  | "verified";

export interface SeatDTO {
  id: string; // e.g. "A1".."D5"
  row: string; // "A".."D"
  col: number; // 1..5
  state: SeatState;
  pricePkr: number;
  ownedByMe: boolean;
  reservationId?: string;
  transactionRef?: string;
  bookingId?: string;
  expiresAt?: string | null; // ISO timestamp for LOCKED state
  remainingSeconds?: number | null;
}

export interface ShowStats {
  showId: string;
  cinema: string;
  showName: string;
  pricePkr: number;
  holdSeconds: number;
  total: number;
  available: number;
  held: number;
  pending: number;
  booked: number;
  conflicts: number;
  totalRequests: number;
  activeThreads: number;
}

export interface SeatsResponse {
  serverTime: string;
  sessionId: string;
  stats: ShowStats;
  seats: SeatDTO[];
}

export interface LockResponse {
  ok: boolean;
  seat?: SeatDTO;
  reservationId?: string;
  expiresAt?: string;
  error?: string;
  code?: "CONFLICT" | "INVALID_SEAT" | "UNAUTHORISED";
}

export interface PaymentInitiateResponse {
  ok: boolean;
  transactionRef: string;
  reservationId: string;
  seatId: string;
  amountPkr: number;
  amountPaisa: number;
  currency: "PKR";
  merchantRef: string;
  signedPayloadPreview: {
    pp_MerchantID: string;
    pp_TxnRefNo: string;
    pp_Amount: string;
    pp_TxnCurrency: string;
    pp_TxnDateTime: string;
    pp_ReturnURL: string;
    pp_SecureHash: string;
  };
  gatewayNote: string;
}

export interface PaymentStatusResponse {
  signedPayloadPreview?: PaymentInitiateResponse["signedPayloadPreview"];
  ok: boolean;
  transactionRef: string;
  seatId: string;
  state: "PAYMENT_PENDING" | "BOOKED" | "AVAILABLE";
  status: "PENDING" | "VERIFIED_SUCCESS" | "VERIFIED_FAILURE";
  bookingId?: string;
  amountPkr: number;
  currency: "PKR";
  method: "JazzCash";
  verifiedAt?: string | null;
  message: string;
  idempotentReplay?: boolean;
  contradictionDetected?: boolean;
}

export interface BookingTicket {
  bookingId: string;
  seatId: string;
  reservationId: string;
  transactionRef: string;
  amountPkr: number;
  currency: "PKR";
  method: "JazzCash";
  cinema: string;
  showName: string;
  confirmedAt: string;
}

export interface OsLogEntry {
  id: string;
  timestamp: string;
  threadId: number;
  message: string;
  severity: LogSeverity;
  seatId?: string;
  httpStatus?: number;
}

export interface ConcurrencyTestResult {
  seatId: string;
  totalAttempts: number;
  accepted: number;
  rejected: number;
  winnerThread: number | null;
  winnerReservationId: string | null;
  elapsedMs: number;
  releasedAfterTest: boolean;
}

export const SEAT_ROWS = ["A", "B", "C", "D"] as const;
export const SEAT_COLS = [1, 2, 3, 4, 5] as const;
export const TICKET_PRICE_PKR = 500;
export const TICKET_PRICE_PAISA = 50000;
export const HOLD_DURATION_SECONDS = 60;
export const SHOW_META = {
  showId: "CAMPUS-EVENING-01",
  cinema: "Campus Cinema",
  showName: "Beyond Orbit - 8:00 PM",
  pricePkr: TICKET_PRICE_PKR,
  holdSeconds: HOLD_DURATION_SECONDS,
} as const;
