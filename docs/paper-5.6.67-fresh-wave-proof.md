# PAPER 5.6.67 — fresh execution proof

The legacy E1/E2/E3 setup and score remain authoritative for selection. A
historical LTB and accumulated OI are context, not proof of a new wave.
Two additional receipt-based timing checks are run only on an otherwise
qualified PAPER signal, before reserving a position in the Ledger.

- Across E1/E2/E3: if the last protected exit belongs to the same session,
  final native USD-M minutes prove the original floor is still intact, and
  the entry has less than one initial risk unit of room below the prior
  wave's proven high, wait for the prior ceiling to be accepted or a
  genuine independent base. Missing a minute, peak, clock or lineage
  leaves the original decision intact. Actual accepted short liquidation
  is an independent exception; structural acceptance alone is not
  reported as an observed liquidation.
- E1 after a different setup's actual stop: wait when the original floor
  was lost and the live quote crosses a known 1h ceiling without a final
  1m close above it and the final 15m remains underneath.
- E3 after an actual stop: wait when an old LTB predates the exit, the
  previously closed box is already returned at the live quote, and both
  dominant 5m and 15m lines remain overhead. Genuine new independent
  recovery and observed accepted short liquidation are preserved.
- Two lower-confidence patterns (E2 in damaged 4h with weak demand under
  two dominant lines, E3 after a paid wave with old proof and weak demand
  under two HTF lines) remain observation-only. No blanket phase or
  indicator threshold is introduced.

The latest canonical close lookup extends to 24 hours without extending
existing 6-hour episode guards. Bounded 320-minute native history is
used in memory; a complete prior peak can be retained with the existing
last-trade record at close. There are no extra downloads, and the diary
only stores compact state changes. Peak coverage beyond existing data
retention is explicitly unavailable, not approximated from MFE.

Flags: `paperWaveCeilingPaperEnabled`, `paperEntryProofPaperEnabled` (default
true; false records shadow timing only). This does not change selection,
risk, stops, exits, positions already open, or real execution. Regression
tests cover receipt lineage, boundaries, exemptions and first-effective
veto semantics. Historical reconstruction is not an independent live
trial. Validate net P&L and winner retention prospectively before
expanding the two observational patterns.
