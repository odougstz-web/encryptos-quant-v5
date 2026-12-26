# PAPER 5.6.69 — dominant cycle memory and entry acceptance

Only the existing PAPER entry path changes. No change to universe, scores, ranking,
leverage, sizing, stops, partials, Ledger, existing positions or surf. No real
orders. The original 48-bar structural view is retained for every existing gate.
The additional dominant receipt uses 168 final 4h candles, 48 final daily candles
and 48 final hourly candles, with exact symbol, source, times and continuity.
Daily basic readiness now requires 12 candles; separate cycle readiness requires
the longer verified history. A chronological daily impulse receipt describes the
earlier low, subsequent peak and post-peak retracement without attributing
unobservable liquidation or future direction to candles.

The stream keeps bounded 168/48 rings using separate slot prefixes so previous
slots remain recoverable. Backfill uses existing official closed-day archives,
requesting only missing dates, at most 13 per coin/pass, three coins and three
days per request batch. Short-term priority and 451/429 backoff remain unchanged.
No root database reads or synthetic candle insertion. Long history is warmed in
the background and never a hard readiness dependency of existing entry routes.

Two temporary, selective PAPER deferrals (paperCycleEntryPaperEnabled, default
true) require a matching finalized 1m close:

* PAPER_WAIT_DOMINANT_CYCLE_RECOVERY: E3 only, both long daily and 4h legs
  damaged, 1h has no accepted/defended recovery, current box not accepted and
  quote plus last closed 1m remain inside/below the ceiling. A new accepted
  structure or observed accepted short liquidation releases the route. E1/E2,
  proven recovery and missing long context are unaffected.
* PAPER_WAIT_STOP_RETURNED_BOX_RECLAIM: E3 after canonical hard stop, prior
  original floor proven lost before the decision, current box returned and
  micro not accepted. Wait for actual acceptance rather than reuse a label.
* Repeated failed same-box (receipt excursion only) and mature E2 promoted to
  E3 using old 4h proof are shadow watches only. These cannot veto. A receipt
  excursion may differ from the native candle path, so it must not be treated
  as confirmed lack of continuation.

State changes are written to the existing decision diary. Historical replay
with original entry receipts and reconstructed final USD-M candles preserved
every observed positive closing trade in the recent validation cohort; it
also revealed a positive counterexample to the repeated-stop shadow watch.
Historical simulations are not prospective profitability estimates.
