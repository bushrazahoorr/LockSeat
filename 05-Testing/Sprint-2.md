# LockSeat Sprint 2 verification

This report records the frontend before database integration. See [Sprint 2 database verification](Sprint-2-Database.md) for current storage, reset behavior and restart tests. Processes sharing the same SQLite file now share inventory.

## Latest verification on 1 January 2027

Use [the verified development server](http://127.0.0.1:3018/seats). Ports 3000, 3014 and 3015 were already occupied and returned inventory when checked. Each process has its own store. Use the same origin in two separate browser profiles to test competition.

| Check | Latest result |
| --- | --- |
| Development setup | Bun 1.4.2 started Next.js 15.5.31 using local Node 22.24.0. All declared packages were installed. No external API URL was needed. |
| Interrupted updates | Chrome passed both an aborted real request and offline/online recovery. B3 remained selected, the canvas stayed in place and the reservation button stayed disabled until a successful refresh. |
| 3D controls | Chrome with software WebGL passed A2 label selection, D3 mesh selection, a drag back to its origin, rotation, reset, B3 map selection, return to 3D, reserve and release. The first loaded run missed D3. Two subsequent runs passed. |
| All 12 API routes | The disposable production server on 3017 passed the HTTP coverage below. Reset was confined to this process. A lock took 12 ms. Exactly one of 50 concurrent HTTP requests succeeded and 49 received 409. The separate stress route also reported one winner. |
| Reservation lifecycle | Owner release, rejection of another session and stale references, 60-second expiry and reacquisition with a different ID passed. Pending payment prevented release and competing locks. Replay returned the same booking and a booked seat rejected another lock. |
| Verification | Workspace type checking and a production build in a temporary copy passed. The copy protects the running production server's build files. The C++ source and cinema rendering code were left intact. |

### Findings and changes

The original incident has no recorded root cause. During simultaneous build and browser testing, a development inventory request took 40.6 seconds and Chrome recorded an aborted request. Slow compilation and stalled requests can leave the previous selection stale. The existing 10-second stale warning and 45-second timeout remain in place. The client now invalidates pending work on disconnect, refreshes on reconnect and rechecks stale inventory when a tab becomes visible. The API disallows caching of session-specific snapshots. The client rejects incomplete or incompatible inventories for the existing 4 by 5 auditorium. No fallback seats were added.

The old gesture handler compared only the initial and final coordinates. A drag ending near its start could select a chair. It now tracks the active pointer and remembers whether it crossed the drag threshold. The warning previously shifted the room when it appeared or cleared. It now sits outside normal layout flow.

### Sprint status

Single-process seat selection, reservation and conflict handling passed. The remaining requirements listed below still apply. In particular, the process-local maps provide no restart recovery or cross-process protection. The latest development UI lock took 1,264 ms and release took 1,713 ms. Some refreshes exceeded two seconds. The timing targets remain unverified. No C++ compiler was found on PATH. Payment tests use the existing simulator. No separate formal Sprint 2 backlog was found.

To restart the verified instance after it stops, run the following in PowerShell from the repository root.

```powershell
Set-Location frontend
$env:LOCKSEAT_ISOLATED_DEV = '3018'
bun run dev --hostname 127.0.0.1 --port 3018
```

## Earlier verification record

1 January 2027 · feature/frontend · Windows

## Scope

No separate Sprint 2 backlog was present in the workspace. This assessment uses the requested work and the seat reservation requirements in [LockSeat-SRS.pdf](../02-SRS/LockSeat-SRS.pdf), especially FR-01 through FR-10 and NFR-01 through NFR-09. It is a technical verification, not a formal sprint acceptance record.

## What works

| Area | Evidence | Status |
| --- | --- | --- |
| Development environment | Bun 1.4.2 launched Next.js 15.5.31 with the local Node 22.24 runtime. The original Bun process occupied port 3000, so the verified dev instance uses [port 3015](http://127.0.0.1:3015/seats). | Running at handoff |
| Session isolation and ownership | Separate cookies received different session tags. A non-owner received 403 for release, payment initiation, status and ticket lookup. | Passed in one process |
| 3D interaction | Headless Chrome with WebGL selected A2 by label, D3 through the canvas, preserved the choice during a drag and selected B3 in the map before switching back to 3D. | Passed |
| Live updates | Aborted the browser request to the actual seats endpoint. Booking was blocked, the last selection remained visible and the next HTTP 200 enabled booking. B3 was locked and released through the UI. | Recovery passed |
| Locking and release | A rival received 409, a stale reservation reference was rejected, and the owner released successfully. An unpaid A1 hold expired after 60 seconds and a second session acquired a new reservation ID. | Passed |
| Concurrent requests | 50 simultaneous HTTP lock attempts for C3 returned one 200 and 49 conflicts. The separate in-process stress route also reported one acceptance and 49 rejections. Both exercise the Next.js store. | Passed |
| Payment state machine | Repeated initiation returned the same reference. Pending payment blocked release and a rival lock. Wrong amount returned 422. Unknown outcome remained pending. Simulated success and a duplicate callback produced one booking ID. A later lock failed. | Passed for the simulator |
| OS prototype | No source changes under 04-Cpp-Project. The C++ mutex, lock guard and steady clock remain intact. | Preserved |

## Connection diagnosis

The original server returned valid seat JSON during the baseline check. The exact historical outage could not be reproduced. A pending fetch previously had no deadline and could block further polls. Failed refreshes also disabled both browsing and booking. A dev response took 17.6 seconds under build load, exceeding an intermediate 15-second deadline. Another took 21.95 seconds during browser testing.

The client now reports network, HTTP, invalid JSON and inventory errors, marks data stale after 10 seconds, aborts a stuck request at 45 seconds and retries on the one-second poll schedule. Manual retry cancels the previous request. Booking requires live inventory. Browsing the last valid selection is allowed during an outage. No substitute inventory is generated on failure. New development builds and production builds use separate output directories. The room's shadow map is reused when geometry does not change.

## Build and configuration

- Both bun run typecheck and bun run build exited successfully. Next.js generated all 11 static pages and listed the 12 dynamic API routes.
- Three final GET requests to the development seats endpoint each returned HTTP 200 and 20 seats. They took 965 ms, 646 ms and 716 ms on this machine.
- Bun listed all declared frontend packages. The project supplies the Windows Node runtime locally. No global Node or g++ command was found on PATH.
- The development server uses LOCKSEAT_ISOLATED_DEV=1 and bun run dev --hostname 127.0.0.1 --port 3015. It uses .next-test to avoid interfering with the already-running port 3000 instance. Standard dev uses .next-dev and production uses .next. Each running process has separate in-memory inventory.
- No Git commit or push was made.

## HTTP coverage

Tested against a separate local production instance on port 3016. Test reset was confined to that disposable instance.

| Method | Route | Checks |
| --- | --- | --- |
| GET | /api/seats | Inventory, cookie, ownership, expiry |
| POST | /api/lock | Invalid input, race, conflict, re-lock |
| POST | /api/release | Ownership, stale reference, successful release, pending rejection |
| POST | /api/payment/initiate | Ownership, duplicate initiation |
| POST | /api/payment/return | Mismatch, unknown outcome, success, replay |
| GET | /api/payment/status | Owner access and pending state |
| GET | /api/booking | Owner ticket and non-owner denial |
| GET | /api/stats | Booking count |
| GET | /api/logs | Activity returned |
| POST | /api/test/concurrency | 50 attempts |
| POST | /api/test/conflict | Competing reservation and 409 |
| POST | /api/test/reset | Fresh inventory reset |

## Remaining requirements

- **Persistence and recovery.** No configured persistent database, migrations, SQL adapter or database files were found in the project. The Next.js store uses process-local maps with pre-existing demo inventory. Restarting loses changes. Add atomic persistent reservations, transactions and bookings, test restart recovery and enforce the one-seat rule across processes. FR-10 and NFR-08 remain open.
- **C++ integration.** The C++ console prototype is separate. The web routes use a TypeScript mutex. Connect the native HTTP service and repeat the integration tests against it. No C++ compiler was available on PATH, so the existing console results were not re-run.
- **Timing.** One production lock measured 9 ms. The dev browser run recorded 1,102 ms for lock and 1,983 ms for release. Refreshes sometimes exceeded two seconds. One-second lock and two-second freshness targets are not established. Profile a warmed deployment under representative load. Expiry is swept on access and polling, with no independent durable expiry worker.
- **Production payments and access control.** The JazzCash callback is a simulator. Add authenticated provider verification, HTTPS, persistent session validation and restricted access to monitor, test and reset routes before deployment.
- **Acceptance.** Confirm the official Sprint 2 checklist and intended cinema inventory before declaring the sprint complete.

## Reproducible tests

The scripts are in frontend. Use a dedicated instance for tests. The API script checks for the explicit disposable flag and an unused local instance and calls the reset route. Never aim it at shared inventory.

- Browser test: seat-browser.mjs uses Playwright and installed Chrome. STUDIO_URL selects the server. CHECK_RECOVERY=1 also exercises an interrupted request and a temporary hold.
- API test: seat-api.mjs uses Node 22. Set LOCKSEAT_TEST_ORIGIN to a fresh loopback server and LOCKSEAT_DISPOSABLE=yes only for a disposable test instance.
- The default API is same-origin. NEXT_PUBLIC_API_BASE_URL was unset. No external C++ service or live payment provider was used.
