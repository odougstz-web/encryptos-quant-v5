# PAPER step 1 — USD-M data continuity

Scope: closed-candle collection, persistence and diagnostics only. No change to the original eligible universe, ranking, E1/E2/E3, position sizing, Ledger, trade stops/targets, Telegram commands or report cadence. Existing 5m reservoir stays unchanged.

## Evidence

On December 24, PAPER showed 6/35 then 19/35 native 1m histories ready while 5m was 35/35. REST returned HTTP 451. Two completed collector jobs logged 115 and 185 closed-history write failures (attempts, not distinct lost bars). Before this change, a forced shutdown flush returned immediately while a routine write was in progress; newly arrived closures could remain pending when the worker exited. The minute backup read lane A only.

## Change

- 256 rows per ACK-only patch; a handoff waits for the active ACK and drains at most eight additional batches. Unacknowledged rows remain dirty. A failed or incomplete handoff reports bounded pending count, drops and sanitized error class.
- Independently staggered recorder lanes A and B retain native closed 1m for the same roster and its existing bounded retention. Lane B is read only when lane A cannot prove the requested contiguous minute tail; cache cannot mask the next minute boundary. The market-wide reservoir remains 5m only.
- Six existing frame-backup jobs per batch: preferentially four minute jobs plus two other TF jobs, with unused slots available to either. Urgent managed/reentry/native shortlist retry after 1m; other minute jobs after 3m. This changes I/O scheduling, not opportunity selection.
- Publish exact priority-symbol 1m close continuity, first missing candle opening, current quote availability and persistence counters. Recorder health publishes 1m/5m coverage.

## Validation

Regression tests reproduce an in-flight ACK plus later close, rejected write retention, lane A outage, lane B only on gaps, boundary cache invalidation, and a controlled 4USDT fixture from the official Binance public USD-M endpoint (80 closed candles ending 2026-12-24 19:17 UTC). The fixture uses simulated recorder receipt times; after one missing historical minute is recovered from B, all 80 closes are contiguous, while no live mark is fabricated. This is a data recovery test, not a replay of the exact historical worker decision or a confirmed trade.

Production acceptance: both recorder lanes on the new commit; check verified 1m coverage and per-priority gap evidence across multiple turns, persistence backlog and actual ACK times, 5m coverage, PAPER session and Ledger continuity and Telegram periodic report. No claim that all gaps are repaired until actual telemetry confirms it. Next isolated substep: surf consumer should preserve unresolved historical gap state while protecting positions from actual live hard-stop marks; this PR deliberately does not alter exit decisions or retroactively infer fills.

## Follow-up: adaptive persistence under real timeouts

At 23:38 BRT 24/12, the released worker showed 17 TIMEOUT attempts and 1,887 pending slots, zero reported drops, with the latest acknowledged write older than several cycles. The earlier flush-race fix was necessary but not sufficient. A narrower ACK-only writer now adapts its batch size (128 initially, shrink on transport/5xx/413 failures, grow after repeated successful writes), backs off, and falls back to smaller exact symbol/TF subpaths after repeated failures. Keys are unchanged; timeouts are ambiguous, so rows remain pending until ACK and retries are idempotent. The same single writer prioritizes fresh native 1m with a bounded share for older dirty slots, drains up to three successful batches with a wall-clock budget in a 10s background timer, and joins one bounded shutdown drain. Recorder workflow also triggers on stream code changes; lane concurrency remains staggered, with no simultaneous cancellation. Telemetry includes batch scope/size, ACK count, retry time and duration. Mock TIMEOUT regression proves all 100 slots survive and are eventually confirmed using smaller/scoped writes; it does not prove the external Firebase service has recovered.
