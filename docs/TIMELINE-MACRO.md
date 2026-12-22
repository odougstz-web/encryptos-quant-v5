# Timeline macro: native export and separate historical backfill

The existing F1 collector remains unchanged in selection, count, ordering,
and polling interval. After the native panel snapshot is successfully saved,
the new sidecar samples the already-exported source fields **before** derived
matrix aliases and EXP BTC fallback values. This is not a new browser collector.

- Scope: native Top 35 and BTC reference. No external universe or ranking change.
- Frames: 1m, 5m, 15m, 30m, 1h, 4h, 1D, 1W when the corresponding native fields are actually present.
- History: up to 600 observed time buckets per frame, gaps explicit. Each record
  includes the panel receipt timestamp and actual sidecar observation time.
  These are not validated candle closes. Missing values stay null, zero stays zero.
- Native live context is refreshed on each existing panel receipt. For EMA,
  record actual observed transitions and their bounding times; an absent or
  stale feed never invents a transition. Context at a Paper decision is stored
  descriptively; the current E1/E2/E3 qualification and structural risk are unchanged.
- Private cloud archive path: timeline_native_v1, AES-256-GCM encrypted.
  Use TIMELINE_ARCHIVE_KEY (strong stable secret) or existing FIREBASE_SECRET as
  the key material; no key means no archive. Never log or publish the key.
  No raw account-only timeline rows are committed to Git. Recovery validates
  encrypted cursor and exact slots; failure is reported, not treated as data.
- Collector heartbeat timelineNative exposes archive status, counts, and actual
  timestamps. The Paper radar timelineNativeContext reports observation readiness.
- For historical replay: authorized historical export/import is still required.
  Screen labels from Timeline are not the source receipt timestamp; don't
  assign a later observation to an earlier decision. The archive does not claim
  a full 600-candle backfill or a native EMA for absent TFs.
- Offline reader: provide a private export of the encrypted archive and set the
  same stable key in the environment. Run
  `node tools/timeline-native-read.cjs archive.json SKYAIUSDT 2026-12-22T03:00:00Z private-output.json`.
  Files are written with private permissions. Do not commit the output/key.
- Reusing the private SQLite Timeline pilot: import native authorized historical
  exports separately, with symbol, timeframe, displayed time label, observation
  time and source. Wait for full native export to finish and preserve distinct
  observations. Do not treat the historical sample as a live candle or publish
  the account-only source rows. No additional automated navigation of the
  provider's account-only Timeline has been enabled by this version.

## Priority history queue (5.6.28)
The original Top 35 order is used as the allowed universe; the original Top 5
and Top 10 are read first (two concurrent private archive reads maximum).
The worker only reads the encrypted historical cache. Empty, partial, failed
and ready coverage is separately reported in `timelineHistoryQueue`. No
ranking, qualification, risk or exit logic is changed. The absence of a
historical import does not prevent a Paper candidate from being evaluated.

Supported normalized **authorized** import file:
```json
{"schema":"encryptos.timeline.authorized-import.v1","rows":[
{"symbol":"SKYAIUSDT","tf":"5m","label":"2026-12-21 22:20","observedAt":1797900000000,"price":0.04477,"ema":"NEGATIVE"}
]}
```
The label is the displayed time, never assigned a candle-close timestamp.
Use real observation times. Optional numeric keys are oi, lsr, oiTrend,
lsrTrend, trades, expBtc and range. Unknown values are null. The offline
`tools/timeline-history-pack.cjs` encrypts up to 600 distinct labels

per symbol/TF and preserves distinct observed revisions. Pass the existing
encrypted historical subtree if appending, so previous observations are merged.
An authorized administrator may import the resulting encrypted multi-path
patch into timeline_native_v1; the utility does not contact the provider or
write to a database. Never publish raw licensed history or archive keys.
The provider's native historical export/access must be verified separately.

## Context fusion (5.6.29)
The original selected Top 5 receives immediate read-only context even without a
trade. 1m observed EMA transitions and relative BTC direction describe a
reversal context; the 5m and macro frames remain independent evidence. Historical
coverage is separate from live observations, and zero/neutral are not missing.
Stale and future observations do not describe a current reversal. No score,
RSI veto, shortlist promotion, side authorization or position opening is added.
The same projection records diagnostics at the original Paper decision time.

## Collector-to-Desk IPC (5.6.31)
The live archive keeps a bounded private IPC ring (64 snapshots / 120 seconds).
A Paper decision may only read observations from its captured source batch or
earlier; the Desk separately reads the latest fresh context at publication.
This prevents a fast collector overwriting the snapshot a slower decision is
auditing. No new market data source or entry authority is involved.

## Prioridade operacional (5.6.33)
Cinco TFs principais: 1m (virada), 5m (entrada/fluxo), 15m (estrutura e
continuação), 1h e 4h (macro). 1D/30m/1W continuam visíveis se o exportador
nativo os fornecer; não são requisitos de entrada. O exportador já entrega
os campos juntos e não é consultado novamente por TF. O arquivo nativo
grava uma observação por bucket, inclusive 1D somente uma vez ao dia.
No USD-M, o aquecimento REST (quando disponível) prioriza 1m/5m/15m de
candidatos já escolhidos e vigias de retomada, com teto de 15 requisições
prioritárias dentro do orçamento de 35, deixando rotação justa para o
resto, inclusive 1h/4h. Cache persistido é recuperado na ordem nativa.
HTTP 451 permanece indisponibilidade, não é contornado ou convertido
em sinal. Nenhuma nova exigência de entrada, confirmação ou saída.
