"""python3 scripts/system1-audit.py conta_paper_consolidada.csv
Audita o extrato local. Não publica os dados e não imputa valores ausentes.
"""
import csv
import json
import sys
from decimal import Decimal
from collections import defaultdict
from datetime import datetime, timezone, timedelta

BRT = timezone(timedelta(hours=-3))


def as_time(raw):
    ts = int(raw)
    return datetime.fromtimestamp(ts / 1000 if ts >= 10**12 else ts, BRT)


def summarize(rows):
    known = [r for r in rows if r['Net USD'].strip()]
    values = [Decimal(r['Net USD']) for r in known]
    losses = -sum(v for v in values if v < 0)
    gains = sum(v for v in values if v > 0)
    best = max(known, key=lambda r: Decimal(r['Net USD']), default=None)
    return dict(total=len(rows), net_known=len(values),
                net_usd=str(sum(values)) if values else None,
                wins=sum(v > 0 for v in values),
                profit_factor=round(float(gains / losses), 3) if losses else None,
                best=[best['Ativo'], best['Net USD'], as_time(best['Data abertura']).isoformat()] if best else None)


def audit(rows):
    seen = set()
    groups = defaultdict(list)
    checks = []
    for r in rows:
        if not r['ID'] or r['ID'] in seen:
            raise ValueError('ID ausente ou duplicado')
        seen.add(r['ID'])
        groups[r['Pipeline']].append(r)
        if r['Pipeline'] != 'SUPER_PANEL_RADAR' or not r['Signal Audit JSON']:
            continue
        data = json.loads(r['Signal Audit JSON'])
        entry, stop = map(Decimal, [r['Entrada'], r['Stop inicial']])
        ratios = {}
        if entry != stop:
            for k in ['Liq1', 'Liq2', 'Surf']:
                if r[k]:
                    ratios[k] = str(((Decimal(r[k])-entry)/(entry-stop)).quantize(Decimal('.0001')))
        checks.append(dict(symbol=r['Ativo'], engine=data.get('engineId'),
                           trades_min=data.get('metrics', {}).get('tradesPerMinute'),
                           targets_R=ratios, exit=r['Motivo']))
    out = {}
    for group, trades in groups.items():
        other = [r for r in trades if not any(k in r['Motivo'].upper()
                 for k in ['MANUAL', 'USUÁRIO', 'USUARIO', 'PELA DESK', 'PELO DESK'])]
        out[group] = dict(all=summarize(trades), excluding_explicit_manual=summarize(other))
    return dict(pipelines=out, panel_checks=checks)


if __name__ == '__main__':
    with open(sys.argv[1], encoding='utf-8-sig', newline='') as f:
        print(json.dumps(audit(csv.DictReader(f)), ensure_ascii=False, indent=2))
