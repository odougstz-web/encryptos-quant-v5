# PAPER 5.6.64 — restore macro readiness before runner decisions

The 15m ratchet was not itself the only issue. At actual recorded stop-ratchet times on December 25, the persisted executor tape had only two contiguous 4h candles for AT and PLAY, three for USELESS, and one for RECALL. Both recorder lanes missed the same intraday 4h candle(s), because the symbols were not in the subscribed roster at those closes. Historical archive covers completed UTC days only. A later archive is not a contemporaneous receipt.

A separate replay of official completed Binance USD-M candles as of each recorded ratchet time (simulated on-time receipts, no order book or tick sequence) gave:

| Symbol | Ratchet BRT | Full data wave | Existing paid runner policy |
| --- | --- | --- | --- |
| AT | 17:00 | SUSTAINED, 4h accepted | macro trail/hold |
| PLAY | 19:05 | SUSTAINED, 4h accepted | macro trail/hold |
| USELESS | 19:15 | SUSTAINED, 4h break pending with expansion | macro trail/hold |
| RECALL | 16:15 | EXHAUSTION | local baseline |
| GWEI | 16:00 | PULLBACK, 1h FALSE_BREAK | local baseline |

The tests use real closed candle values and a synthetic paid position: they validate classification and authority, not guaranteed fills or incremental P&L. AT later advanced 14.48% from its realized exit before hitting the initial stop over the following two hours; it is not a guaranteed capture. No stop is loosened and no existing position or risk parameter is altered.

## Fix

- Reuse the existing two wide market-history recorder lanes to retain native, final 1h bars before a contract joins the Top35; an isolated ring of 24 hourly closes. Four aligned, verified hourly closes already reconstruct a missing 4h bar in the existing executor; no extra 4h subscriptions. The ordinary all-market 1m volatile promotion and 5m ring remain unchanged.
- Read each hourly lane only for the exact symbol/frame if the two standard recorder lanes cannot prove the requested contiguous tail. Existing executor recovery restamps its actual receipt and refuses future bars. No root reads, no fabricated OHLC, no extra alternate exchange/REST endpoint.
- No ranking, universe, entry, leverage, stop, partial or runner-rule changes. Existing recorded bars are never removed. Three subscriptions per contract on existing 120-contract shards (360 per shard); at max 1,200 contracts, incremental bounded storage is 57,600 packed rows across both lanes at full retention; ~10MB at 175 bytes/row, before RTDB overhead. Final writes only: one hourly row per contract-hr, not every tick. Actual bandwidth and recorder queue should be observed. Full history warms progressively; missing earlier candles still require native receipts or legitimate published archives.
- Regression tests: bounded wide macro prewarm, exact final source, separate dedupe from 5m, gap recovery across two lanes, aligned 4h aggregation, executor arrival chronology, no synthetic mark, and five retrospective market controls.

Release is PAPER only. Monitor macro coverage, pending persistence/drops, and runner state with confirmed paid partials. Do not claim the replay's favorable prices as realized results.
