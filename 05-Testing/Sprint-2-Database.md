# LockSeat Sprint 2 database verification

1 January 2027 · Windows · feature/database · based on merge 9e76b0d

## Running the database

Run from `frontend` with Node 22.24.0 and Bun 1.4.2. Node 22 labels its built-in SQLite driver experimental. The Windows installation includes Node in `node_modules/node-win-x64/bin`. For PowerShell sessions without Node on PATH, use the following commands after `bun install`.

```powershell
$env:Path = "$(Get-Location)\node_modules\node-win-x64\bin;$env:Path"
bun run db:migrate
bun run db:seed
bun run db:counts
bun run dev
```

The server lazily opens `frontend/data/lockseat.sqlite` on first database access. The migration and seed also run automatically then. Run them ahead of time to keep password hashing out of the first request. For a different location set `LOCKSEAT_DB_PATH` in the shell before starting the server and scripts. Use one absolute path on a persistent local disk for all server processes. Keep the SQL migration file available relative to the frontend working directory. Leave `NEXT_PUBLIC_API_BASE_URL` unset for the built-in routes. SQLite files and sidecars are ignored by Git.

[Migration 001](../frontend/database/migrations/001-cinema.sql) uses SQLite's user_version. Schema changes and [initial data](../frontend/database/seed.mjs) run under a write transaction. Seed skips an initialized database with existing users. It never resets existing bookings or repairs partially edited fixtures. The counts command applies pending migrations without seeding.

## Measured seed counts

| Table | Rows | Meaning |
| --- | ---: | --- |
| Users | 11 | 10 customers and one admin |
| Movies | 10 | Titles, genres and running times |
| Shows | 10 | Each references a movie |
| Seats | 20 | A1 through D5, reused per screening |
| Reservations | 10 | Five on the active screening and five on earlier shows |
| Payments | 10 | Nine confirmed and one pending |
| Watchlist | 10 | Unique customer and movie pairs |
| Reviews | 10 | One rating and comment per customer and movie pair |

The same counts were observed after two seed runs. The current screening has 15 available seats. A4, B1, C2 and D5 are booked and B4 is pending. Confirmed tickets use the unique booking ID on Payments.

Seed accounts use independent random passwords by default. Plaintext is discarded. For a fresh test database only, the shell variables `LOCKSEAT_SEED_ADMIN_PASSWORD` and `LOCKSEAT_SEED_CUSTOMER_PASSWORD` can set initial passwords of at least 16 characters. The customer override is shared across demo customers. Each hash has its own 16-byte salt and uses scrypt with N=131072, r=8 and p=1. The verification helper uses a timing-safe comparison. There is no login UI. The existing cookie identifies a guest customer by its digest on first successful hold. The database retains the booking even after the cookie expires, but ticket retrieval still needs the original session.

## Atomicity and recovery

The [store](../frontend/src/lib/seat-store.ts) uses SQLite transactions with BEGIN IMMEDIATE, WAL and full synchronization. The partial unique index covers locked, payment-pending and booked seats per show. Unpaid holds have an absolute 60-second deadline. Inventory reads and reservation operations expire due holds before checking availability. Expiry is demand-driven, including after downtime.

Payment insertion moves a hold to pending and clears the deadline. Settlement triggers either confirm the ticket or mark the reservation failed. Repeated terminal callbacks preserve the original result. The normal reset route returns 403. Test reset requires both a server-side `LOCKSEAT_DISPOSABLE=yes` and a database path ending in `.test.sqlite`. Never enable it on shared data.

## Reproduce the checks

```powershell
bun run typecheck
bun run build
$env:CHECK_BROWSER = '1'
bun run db:test
```

The [test harness](../frontend/database/test.mjs) creates temporary databases and starts its own loopback production servers on unused ports. It runs [HTTP coverage](../frontend/seat-api.mjs) separately from the cross-process checks. The optional [browser run](../frontend/seat-browser.mjs) requires Chrome. Temporary files stay in the OS temporary directory.

| Check | Observed result |
| --- | --- |
| Relationships and constraints | All 10 payments joined to reservations, customers, seats, shows and movies. Rejected an orphan watchlist row, a duplicate active seat, pending release and terminal payment modification. The duplicate rolled back the whole transaction. |
| Credentials | All 11 hashes distinct. Correct test password accepted and incorrect password rejected. |
| HTTP | All 12 routes passed, including owner checks, stale IDs, payment mismatch, unknown status, replay, reset isolation and expiry with reacquisition. |
| Race | One 200 and 49 HTTP 409 responses for 50 requests on one server. Same result for 25 requests to each of two processes sharing a file. |
| Restart | Both processes stopped. A new server recovered the same hold ID and deadline, pending transaction and owner ticket. Replay kept the booking ID and contradictory failure was ignored. After 60 seconds only unpaid holds expired. Verified failure freed the pending seat. |
| SQLite | Zero foreign-key violations. Integrity check returned ok. |
| Chrome | Passed A2 label selection, D3 canvas selection, drag, reset, B3 map selection, network interruption, offline recovery, reserve and release. The first run missed D3. The corrected browser test waits for a stable projected position after dragging. |
| Timing | Two isolated production runs measured a single lock at 16 ms and 19 ms respectively. |
| Build | Type checking passed. Next.js 15.5.31 built all 11 static pages and listed 12 dynamic API routes. |

## Scope

The existing frontend presents one screening. Account login, admin authorization, watchlist and review screens, provider verification, C++ HTTP integration and deployment backups remain separate work. Logs and monitor counters are process-local. The stress and conflict tools can affect live inventory and should be restricted before deployment. A local race test does not establish sustained production latency or multi-host support.
