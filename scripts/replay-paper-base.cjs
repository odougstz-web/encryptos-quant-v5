'use strict';
// node scripts/replay-paper-base.cjs /path/to/paper_execution_ledger.json
// Historical quantities and exits only. Include realized partials of open positions once.
const {baseWindowReason} = require('../cloud-worker/paper-base-window');
const ledger = JSON.parse(require('node:fs').readFileSync(process.argv[2],'utf8'));
const account = ledger.account;
const session = account.paperSession;
const positions = Object.values(ledger.positions).filter(p=>p.paperSessionId===session.id);
const groups = {};
let total=0, kept=0;
for (const p of positions) {
  const closed = p.status==='CLOSED';
  if (!closed && p.status!=='OPEN') throw Error('Unexpected status');
  const snap = closed ? p.closeRecord.snapshot : p.snapshot;
  const net = closed ? p.closeRecord.netUsd : p.realizedNetUsd;
  if (!Number.isFinite(net) || !snap.legacyPaperReceipt || snap.side!=='LONG' ||
      !['E1','E2','E3'].includes(snap.strategyKey)) throw Error('Unsupported position '+p.id);
  const row = {...snap.signalMetrics, symbol:p.symbol, ts:snap.legacyPaperReceipt.decidedMs,
    tf:snap.tf, strategyKey:snap.strategyKey, structureAudit:{legacyReceipt:snap.legacyPaperReceipt}};
  const reason = baseWindowReason(row,snap.paperEntryContext);
  const g = groups[snap.strategyKey+' '+(reason || 'ACCEPT')] ??= {closed:0,wins:0,open:0,netBRL:0};
  if (closed) { g.closed++; if(net>0) g.wins++; } else g.open++;
  g.netBRL+=net*session.brlPerUsd;
  total+=net;
  if (!reason) kept+=net;
}
if (Math.abs(total-account.realizedNetUsd)>0.00001) throw Error('Ledger reconciliation failed');
for(const g of Object.values(groups)) g.netBRL=Number(g.netBRL.toFixed(2));
console.table(groups);
const balance = net=>(session.initialBrl+net*session.brlPerUsd).toFixed(2);
console.log({asOf:new Date(ledger.updatedAt).toISOString(),originalBRL:balance(total),filteredBRL:balance(kept)});
