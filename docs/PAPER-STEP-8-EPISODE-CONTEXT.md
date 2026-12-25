# PAPER 5.6.59 — continuity, positioning and re-entry audit (25 Dec)
Scope: retain the legacy v1.4 E1/E2/E3 motor, native funnel and current R$250 PAPER session. No real execution, old position plans, margin, loss limits or historical trades are changed.

## Observed episodes (BRT, ledger through 10:25)
| Asset | Finding |
|---|---|
| EVAA | Three profitable closes (+R$3.85), fourth opened 10:25. Initial 03:16 entry 0.4859; its initial stop 0.474646737231 survived the observed 5m sequence through 10:25. Peak 0.5683 (+16.96% from entry). Third position tightened to 0.53643165 on 15m at 10:00, despite existing macro shadow SUSTAINED 4h; exited 10:09. Not evidence that holding to the peak would have been executable or better. |
| BTW | First zero, second reload at 02:51 failed without favorable movement, third at 03:51 had proven new defended base and gained R$2.79. Initial floor stayed intact in observed later candles. |
| PLAY | First +R$1.27, later E3 lost R$0.56 with micro warmup and missing macro context. Do not veto missing data alone. |
| 4USDT | First +R$1.39, later E3 at 07:18 lost R$1.13: 1m invalidation, 4h false break, no crossed box, no independent acceptance and actual 1m resistance. |
| GWEI | Initial stop, later zero, repeated reload lacking verified native fuel; one later initial stop reached. |
| ESPORTS / FIGHT / RIVER / SKYAI | Genuine initial floor breaches occurred in the audited sequences; later distinct bases must remain eligible. |

22 closes through EVAA 10:09: 8 winners (+R$11.32), 8 losses (-R$5.63), 6 zeros. All eight winners had an unconfirmed micro route; a general veto would damage the strategy. E3 existing shadow remains observational; it flagged two EVAA winners in this cohort. Data completeness is distinct from strategy fault.

## Changes
- Exact final native recorder and verified macro archive/aggregate bars are accepted as macro phase context only, with transport counts, same symbol and causal observation. Recovered 4h evidence in 6/8 audited symbols and both 1h/4h in 4/8 in retained snapshots; gaps remain real.
- eAssets OI direction now compares observations separated by 240–360s instead of relying on an instant change. Keeps source and timestamp separate from native contract units. Independently accepts native 15m contract OI delta when the official adjacent observations are present, even when heatmap model is unavailable. HTTP 451 may still prevent native OI. No fabricated liquidations, no extra endpoint polling.
- Compact six-hour canonical episode memory, four closes per asset in active session; reports actual floor continuity only on contiguous final native candles, separates fresh-base proof and returned breakouts. No new read of the database root. 
- Narrow candidate deferral E3 only: prior protected, non-negative close plus simultaneous 1m invalidation and 4h false break, actual 1m resistance above entry, no crossed box, unconfirmed micro and no independent new base. As soon as conditions change, existing engine re-evaluates; no extra cooldown. Retrospective receipt pass flagged exactly one 4USDT losing re-entry (-US$0.19913, roughly -R$1.13); no other close flagged in the retained sample. The sample is small and not a proof of future gains.
- For new version-pinned PAPER positions only, after a verified paid partial and existing net protection, both causal macro frames must be fresh with no invalidation/false break, and the selected macro frame expanding. Use a valid 1h structural trail or hold existing stop instead of tightening to a 15m shelf. When evidence fails or gap is present, baseline behavior remains. Never lower a stop, never ignore a hard stop, existing liquidity rejection or actual partial. Future results need to be measured; incomplete retained historical tape does not permit a reliable counterfactual P&L of EVAA.
- New settings paperMacroRunnerPaperEnabled and paperEpisodeGuardPaperEnabled default on in PAPER; explicit false disables. Current open positions retain their original plan. Compact diagnostic receipt exposes reason, local vs macro candidate, episode history and relevant veto.

Validation: 777 automated tests locally, prior 767 preserved. Causal receipt review is not a full backtest; no hypothetical fills recorded.
