# LockSeat — university OS project starter

Start with 03-Documentation/LockSeat-Project-Report.docx and 02-SRS/LockSeat-SRS.pdf.
The UI screens in 01-Figma-Screens are original design references, with SVG import assets
and PNG previews; they are NOT yet a hosted Figma file. Follow the Word guide to create
the Figma file, copy its real URL, and capture your own Git/GitHub screenshots.

## Run the actual C++17 console concurrency prototype
Open Git Bash in the project folder and run:
```sh
cd 04-Cpp-Project
g++ -std=c++17 -Wall -Wextra -pthread main.cpp -o lockseat
./lockseat
```
Windows: use a GCC toolchain supporting C++ threads; use `-o lockseat.exe` and run
`./lockseat.exe` in Git Bash. The default reservation hold is 60 seconds; tests use
100 ms for expiry demonstrations.

## Scope and limitations
The C++ example is a compiled, single-process in-memory OS proof of concept.
It models reservation, release, expiry, pending payment, verified test outcomes and
idempotency. It has no HTTP server, SQLite integration or real payment adapter.
Payment outcomes in the test are trusted synthetic inputs, NOT JazzCash responses.
The report and SRS define the target web system, including cpp-httplib, sessions,
SQLite and actual JazzCash sandbox integration; implement and verify these before
claiming they work. Never add merchant secrets to Git. A Figma URL, remote GitHub URL,
and genuine account screenshots must be provided by the student.

## Interactive Next.js cinema preview

See the [3D design and previews](01-Figma-Screens/Studio/README.md) and [frontend setup](frontend/README.md). The Next.js application runs independently of the original C++ console prototype.
