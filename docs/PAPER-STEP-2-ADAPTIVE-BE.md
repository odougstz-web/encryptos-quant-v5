# PAPER step 2 — adaptive breakeven and exit coverage

Scope: no change to E1/E2/E3, ranking, selection, size/leverage, original hard stop, Ledger or prior position exit plans. No real orders. New structural PAPER positions carry a position-pinned adaptive-BE version, default enabled in this release; the canonical Desk config can opt new positions out with `paperAdaptiveBePaperEnabled: false`. Old plans retain mechanical protection. Browser routes lacking exact causal evidence cannot defer their ordinary stop.

## Evidence and policy

The mechanical BE threshold could be reached before LIQ1; e.g., 4USDT and BIRB exited at the fee-adjusted entry without an actual partial and later continued toward LIQ1. Removing BE indiscriminately was unsound: six of thirteen actual pre-partial BE exits later reached original LIQ1 before their initial stop, six touched initial stop first, and one was unresolved.

Defer standalone BE only when final 5m and 15m structure expand, 15m has a confirmed higher low, and verified USD-M contract OI is expanding or a sampled short-liquidation sweep has genuine acceptance. Falling LSR is context, not a hard requirement. Unknown context, rejected structure or missing history cannot authorize deferral. Keep the hard stop binding and optionally tighten to a confirmed supported 5m floor below breakeven; never move a stop down. A previously armed deferral can survive a normal defended pullback while the structure remains intact; on failure/unavailable context, protect on the next actually executable price above BE. A price already below BE cannot be treated as a BE fill. First real partials, fee accounting, actual quantity and net break-even logic remain unchanged. The runtime uses the actual native positioning receipt and observed liquidation sample; historical processing uses only as-of checkpoints, not current/future context.

## Replay and limitations

Offline controlled same-price-path comparison of 55 closed PAPER operations from the current R$250 training session, cutoff 2026-12-25 02:27 UTC. Public official Binance USD-M 1m final candles, aligned 5m/15m aggregation, 15m native OI/LSR changes from 5m samples available at modeled one-minute publication lag. It uses actual stored entry, initial stop, BE threshold, LIQ1 and position quantity, conservative stop-before-target when both occur in one bar, and applies stop changes forward only. It evaluates only the path until first actual-size partial or stop, not realized full-trade P&L. Historical order book, liquidations, live quotes and exact worker receipt times are not reproduced. Repeated same-symbol operations overlap: do not add counterfactual profits or claim their simultaneous executions.

- Baseline: 10 first partials / 45 first stops. Candidate: 13 first partials / 42 first stops. Seven positions deferred in the simulation.
- Of 13 actual pre-partial 0x0 closes, paired baseline stopped all 13; candidate reached first partial on three (BIRB 02:27 BRT; 4USDT 09:49 and 11:42), five total deferrals. Fourth 4USDT case at 13:45 reverted to protection and stopped. LIT incurred a small additional modeled loss before first partial; this is an explicit tradeoff, no guaranteed profit.
- Other 42 controls retain the same first-partial/stop counts; the replay does not establish final profitability or out-of-sample gain.
- Reproducible offline script `tools/replay-paper-adaptive-be.cjs` takes a locally authorized ledger export, folders of exact public raw kline and OI/LSR JSON, session ID and cutoff. No account export committed.

## Missing data during open positions

Track unresolved historical close intervals independently of the execution cursor. When a later close is processed across a missing older portion, retain explicit gap/observed-but-bypassed diagnostics, rather than presenting uninterrupted history. Later repaired historical bars reconcile observation coverage only, never retroactively infer fills using a newer stop or position state. Fresh native live hard-stop protection is always prioritized. No new widening or speculative BE during a gap. Persist only meaningful coverage-band and adaptive-policy changes; Telegram `/surf` includes both states.

Validate in PAPER after publication: same session and existing position plans, fresh marks/coverage, adaptive decision and real partial receipts on new positions, actual net P&L after costs, stop protection, and comparison with untouched baseline. Monitor stage 1 recorder coverage independently; do not claim full recovery on a release that has not yet had both recorder lanes rotated.
