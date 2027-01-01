# LockSeat Frontend (Next.js)

Next.js App Router frontend built from `LockSeat-SRS.pdf` and the 10 reference screens in `../01-Figma-Screens`.

## Cinema preview

Run `bun install` and `bun run dev` from this folder. Open the local address shown by Next.js. The preview uses the built-in demo API unless NEXT_PUBLIC_API_BASE_URL is configured. For Node-based installs use Node 22 and npm.

- Choose a labeled seat, drag the room horizontally, use zoom and reset, or inspect the screen from that seat. Map mode works without WebGL.
- A4, B1, C2 and D5 start booked. Charcoal seats marked with an X represent confirmed bookings. Gold marks your choice and your hold, violet marks another hold, and blue marks pending verification. B4 is awaiting payment. Only the Reserve button starts the 60-second hold.
- Test competing sessions with a private browser window or open /seats?demo=1 for the conflict control. Use the monitor to reset the demo inventory.
- The screening, room dimensions, showtime and sound format are illustrative. Preview sightlines should be calibrated to the actual venue before use.
- The store is process-local and resets on restart. Payment results are simulated. Restrict monitor and test routes, add real authentication, persistent transactional inventory and verified provider integration before deployment.

## Screens Mapped
| Route | Figma Reference | Purpose |
| --- | --- | --- |
| `/` | `01-Home` | Opens the live 3D booking room |
| `/seats` | `02-Seat-Selection`, `03-Seat-Locked`, `04-Booking-Conflict` | Live 1s-polled 4×5 seat map, atomic lock, 60s server countdown, release, and HTTP 409 conflict view |
| `/checkout/[seatId]` | `05-Checkout` | Booking summary and JazzCash hosted checkout initiation |
| `/payment/handoff` | `06-JazzCash-Handoff` | External sandbox gateway concept + callback simulator (success, failure, unknown, wrong amount) |
| `/payment/status` | `07-Payment-Pending` | Protected pending payment verification screen |
| `/payment/success` | `08-Payment-Success` | Verified booking confirmation, printable ticket pass, idempotency replay test |
| `/payment/failure` | `09-Payment-Failure` | Definitive verified failure and seat release confirmation |
| `/monitor` | `10-OS-Dashboard` | Live mutex/thread log console, 4 KPI counters, and 50-thread concurrency stress test |

## Run Locally
With **Bun** (installed on this machine):
```bash
cd frontend
bun install
bun run dev
```

Or with **Node.js / npm**:
```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:3000.

## Connecting to the C++17 Backend
Built-in Next.js API routes under `src/app/api/*` mirror the SRS contract and `04-Cpp-Project/SeatManager.hpp` using an in-memory async mutex. To point at the external C++17 HTTP backend later, set `NEXT_PUBLIC_API_BASE_URL` in `.env.local` (see `.env.example`).

## Browser smoke test

Start a fresh local demo on port 3014 with `bun run start --hostname 127.0.0.1 --port 3014` after `bun run build`. Run `bun run check:studio` in another terminal. Set CHROME_PATH for another Chrome executable and STUDIO_URL for another local demo address. The test books one demo ticket, checks that a competing session receives HTTP 409, verifies the failure and invalid-reference flows and saves screenshots in a timestamped folder under ../05-Testing. Set STUDIO_OUT to choose a screenshot folder. Use a disposable demo inventory.
