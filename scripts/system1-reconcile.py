"""python3 scripts/system1-reconcile.py anterior.csv posterior.csv
Cruza somente IDs comuns. Nunca soma exportações ou escolhe uma saída divergente.
"""
import csv
import json
import sys
from datetime import datetime
from decimal import Decimal as D
from collections import Counter


def millis(value):
    if value.isdigit():
        return int(value) * (1000 if len(value) <= 10 else 1)
    stamp = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if not stamp.tzinfo:
        raise ValueError('Horário sem fuso')
    return round(stamp.timestamp() * 1000)


def load(path):
    out = {}
    with open(path, encoding='utf-8-sig', newline='') as f:
        for row in csv.DictReader(f):
            key = row['ID'].strip()
            if not key or key in out:
                raise ValueError('ID ausente ou duplicado em ' + path)
            out[key] = row
    return out


def signature(row):
    return (row['Ativo'], row['TF'], row['Lado'], row['Setup'],
            *(D(row[k]) for k in ['Entrada', 'Saída', 'Alavancagem', 'Net USD']),
            millis(row['Data fechamento']))


def reconcile(a, b):
    shared = sorted(a.keys() & b.keys())
    changed = []
    matches = []
    missing = []
    origins = Counter()
    for key in shared:
        x, y = a[key], b[key]
        origins[(x['Origem'], y['Origem'])] += 1
        if any(not r[k].strip() for r in (x, y) for k in
               ('Entrada','Saída','Net USD','Data fechamento','Alavancagem')):
            missing.append(key)
        elif signature(x) != signature(y):
            changed.append(dict(id=key, records=[
                {k:r[k] for k in ['Data fechamento','Saída','Motivo','Net USD']} for r in (x,y)]))
        else:
            matches.append(key)
    rows = [a[i] for i in matches]
    return dict(common=len(shared), first_only=len(a.keys()-b.keys()),
                second_only=len(b.keys()-a.keys()), origins=[
                    [x,y,n] for (x,y),n in origins.items()],
                missing=missing, conflicts=changed, consistent_ids=matches,
                consistent_net_usd=str(sum(D(r['Net USD']) for r in rows)) if rows else None,
                consistent_without_best_usd=str(sum(D(r['Net USD']) for r in rows)
                    - max(D(r['Net USD']) for r in rows)) if len(rows)>1 else None)


if __name__ == '__main__':
    print(json.dumps(reconcile(load(sys.argv[1]),load(sys.argv[2])),ensure_ascii=False,indent=2))
