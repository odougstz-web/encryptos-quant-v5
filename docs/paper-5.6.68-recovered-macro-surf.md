# PAPER 5.6.68 — recovered higher-frame surf

The previous runner rejected all 4h FALSE_BREAK frames, even where two
subsequent final 1h bars had actually reaccepted the same frozen 4h
ceiling. This could promote the full remaining position's stop to a local
15m shelf in an already-paid wave, then trigger a redundant reentry.

For newly opened PAPER positions with verified positive partials and
existing net protection, the local 15m stop proposal may wait when:

* the last 4h frame actually reported FALSE_BREAK and its exact ceiling is
  known; the 1h frame has verified DEFENDED_RETEST or ACCEPTED;
* two complete, successive 1h candles after the failed 4h frame close
  above the same 4h ceiling and above their previous highs;
* the higher low is defended, above the initial stop; the live quote
  remains above the recovered ceiling and the prior protected stop.

This selects a valid tighter 1h structural stop if available; otherwise
keeps the already-effective protected stop unchanged. It cannot lower an
existing stop, defer an actual liquidity rejection, affect a pre-partial
position, or invent missing candles. When recovered structure fails the
usual runner resumes. No change to entry filters, ranking, risk, stop
execution, current positions or historical ledger.

The flag `paperMacroRecoveryRunnerPaperEnabled` defaults true for new
PAPER position snapshots; false restores existing runner behavior.
One targeted historical example matched among 19 reviewed closed
15m-trail cases. Conditional replay at the ratchet with the previously
known net floor reproduced the early exit and showed a retained runner;
this is not proof of future returns nor a complete reconstruction of
every previous stop promotion. Observe future cases before extending
the pattern to other macro contexts.
