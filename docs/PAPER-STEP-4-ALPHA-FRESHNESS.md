# PAPER step 4 — canonical Alpha registry freshness

The audit found shared registry evidence almost 12 days old. The old worker accepted a stale Firebase package and returned without refreshing; the panel merged membership and published only when the number of official symbols increased. Keep the existing Alpha policy, Top35/Top10/Top5 and HFT 753 selection intact. Obtain complete evidence from the same native official Binance Alpha, USD-M exchange and spot sources. Replace a verified complete registry even if symbol count is unchanged; preserve old known membership and the real old timestamp on failure, make staleness visible, and use bounded retry/cooldown. Old cold-start worker FAPI/VISION fallback remains local-only and UNVERIFIED, never overwrites a known shared registry. Use ETag publication for verified complete data, not optimistic partial union. No new strategy signal or external scanner. Test real worker/browser entry points with incomplete/HTTP-blocked, equal-count membership, conflicts and frozen v1.4 selection controls. Production acceptance requires actual verified receipt and source results; if HTTP 451 remains, report stale preserved registry instead of claiming fresh data.

## Production compatibility correction

The actual legacy shared package contained the quote-only literal `USDT`
in both derivative lists. The previous worker discarded that sentinel,
leaving 660 official bases, 157 valid perp-only symbols and 160 valid
subtypes. The first strict parser discarded the entire package and cloud
REST returned 451. Ignore this exact sentinel only in the known pre-v2
bapi-alpha+fapi package; keep original timestamp and STALE/UNVERIFIED
status. Strict v2 verification and count checks are unchanged. No data
rewrite, no symbol expansion, no new entry decision.
