# Stage 1G — Native 1m warmup for newly ranked contracts

PAPER data only. At 06:40 BRT 25 Dec, the worker had 32/35 ready 1m
windows, while all priority positions and watches had current marks.
The remaining missing closes were not in either recorder: MON (new
roster member, zero closes), AT (5 contiguous), JTO (10 contiguous).
Official historical REST in Actions reports HTTP 451. Waiting for
44 future closes on every new roster member is not equivalent to
preloading data.

The existing market-wide 5m recorder keeps its persistent ring and
writes unchanged. Both independent recorder lanes additionally listen
for the official 1m native kline stream on their existing bounded
shards (120 contracts, max 240 streams per connection). Discard
forming/future/foreign packets. Hold only final rows in a volatile
80-slot tail per contract (BTC 239). Nothing from out-of-roster 1m
is written to Firebase. When the unchanged native Top35 or a valid
management pin requests a contract, promote its actual final rows
to the existing recorder ring; dedupe by exact native minute and
do not fabricate live marks or bridge missing minutes.

No enlargement of execution universe, no risk changes, no strategy
changes, no additional all-market RTDB writes. Cold-start warmup
still needs real observations, and both lanes remain staggered.
Verify both lanes' minuteWarm.ready/slots/lastFinalAt and
promotedMinuteSlots, worker 1m/5m coverage/current priority marks,
ACK/failure/drop and CPU/connection stability before stage 2.
