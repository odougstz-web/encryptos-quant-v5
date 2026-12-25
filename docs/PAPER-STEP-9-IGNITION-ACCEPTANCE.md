# PAPER 5.6.60 — qualify the initial wave separately from a reload
25 December, Brasília time. Incremental validation of the existing legacy v1.4 engine, no replacement, no changes to universe, ranking, HFT, Alpha, EMA/OI thresholds, position sizing or exit rules. Existing orders remain pinned to their original management plan.

## Audit
30 closed PAPER positions from 24 Dec 23:00 through the 25 Dec morning audit. Net R$1.91, 13 initial-stop exits totaling -R$11.03, eight with favorable price excursion below 1% (-R$6.62), eleven below 2% (-R$9.53). A stop is not proof an entry was avoidable; the later tape shows BTW legitimately built a new base after its failed reload. GWEI 11:17 had high OI and independent 1m recovery, yet the larger 5m shelf remained untested, observed buy quote share 46.47%, volume ratio 0.623. HOME was a returned higher-range test; its independent recovery is not automatically vetoed.

## Causal verification
For each saved decision, use its actual asOf timestamp and only 12 contiguous completed 5m bars from the same Binance USD-M contract, their observation times not exceeding the decision time. Compare the most recent three bars with the previous nine. No future data, synthesized candles, inferred market orders or native OI units. The active session and previous canonical close records provide context for a hard-stop recovery. Strict retained tape covered 19 of 30 closes; ten E2/E3 records were unavailable and one E1 remained untouched. No gate is introduced for absent data.
 
| Historical decision BRT | Refined state | Realized net BRL |
|--|--|--:|
| BTW 02:51 | WAIT_ACCEPTANCE: weak untested range + rejected micro | -0.62 |
| GWEI 05:41 | WAIT_RETURNED_RANGE: confirmed loss of the tested 5m low, no micro acceptance | -1.16 |
| 4USDT 07:18 | WAIT_RETURNED_RANGE (also covered by the existing 5.6.59 episode rule) | -1.13 |
| GWEI 11:17 | WAIT_ACCEPTANCE: independent local recovery after hard stop, freshly rejected 1m and weak untested 5m range | -0.68 |
| AT 11:30 | WAIT_ACCEPTANCE: weak untested range and actual 1m invalidation | -0.66 |

Sum R$4.24 of historical losses flagged, including R$1.13 already covered by the 5.6.59 episode guard. **Incremental** loss flagged by the candidate vs the prior guard is R$3.11. No recorded gain was deferred; the weak-flow-only detector would affect EVAA, so the general signal remains observational. Removing these five historical losses while holding other historical fills fixed gives R$6.15, not a simulated execution P&L; later entries, fills, timing and sizing may differ. 19 covered decisions and the in-sample design are insufficient to establish out-of-sample profitability.

## Implementation
- E2/E3 only: unchallenged prior range, actual lower buyer share (<50%) and declining quote volume (recent three average < prior nine median), plus causally observed 1m rejection / invalidation and no micro box crossing. Independent recovery remains eligible unless a recent canonical hard stop is followed by a newly rejected micro structure before the bigger range has been tested.
- E3 only: a 5m ceiling test returned inside the range; a later final close lost that actual test low, entry remains beneath the test candle body, and the micro box/test has not confirmed recovery. No independent recovery, no E2 generic rejection. This is loss of structure, not rejection of every pullback.
- Exempt genuinely observed accepted liquidation context and a proven paid macro wave with intact original floor. E1 unchanged. Missing or contradictory data only creates a diagnostic; no new cooldown, no retroactive trades. Re-evaluate at each original candidate cycle; no enforced extra 5m wait when actual acceptance changes.
- Existing route qualification and receipt preserved. Only PAPER order reservation temporarily deferred; the existing diary records state and precise reason. paperIgnitionAcceptancePaperEnabled defaults on in PAPER; false makes it shadow-only.
- Broad weak-flow/returned-range observations are retained as diagnostics. HOME, FIGHT and PLAY observations without definitive proof remain unblocked by this refinement. Further evaluation required.

Tested: six focused tests and 783 total under Node 22 before publication. No change to real orders or historical account.
