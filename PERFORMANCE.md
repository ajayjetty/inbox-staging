# Performance

Measured figures, their machine and their method are in `docs/perf/README.md`. The command is `npx tsx scripts/load-test.mts`.

**Cost and time of a real model turn: not measured.** Every figure there uses the stand-in, which makes no network call. A real run needs the owner's key (`STATUS.md`, "Owner list for V1"). When it is run, `npx tsx scripts/eval-v1.mts` records each call's tokens and milliseconds.
