"""Public USD-M observations only. Write outside the repository."""
import json
import sys
import time
from pathlib import Path
from urllib.request import urlopen

folder = Path(sys.argv[1])
folder.mkdir(parents=True, exist_ok=True)
end = 1797624900000  # 18 Dec 2026 20:15 UTC, last 15m close before dossier
for tf in ('15m', '5m'):
    for symbol in 'BTC LISTA EDEN STAR MMT ARX FF ICNT BAN INIT ZIL STRK KAVA'.split():
        endpoints = {'bars': f'fapi/v1/klines?interval={tf}&endTime={end-1}'}
        if tf == '15m' and symbol != 'BTC':
            for series in ('openInterestHist', 'globalLongShortAccountRatio'):
                endpoints[series] = f'futures/data/{series}?period={tf}&endTime={end}'
        for name, path in endpoints.items():
            dest = folder / f'{symbol}-{tf}-{name}.json'
            if dest.exists():
                continue
            url = f'https://fapi.binance.com/{path}&symbol={symbol}USDT&limit=499'
            for retry in range(3):
                try:
                    with urlopen(url, timeout=12) as response:
                        data = json.load(response)
                    if not isinstance(data, list) or not data:
                        raise ValueError('Empty response')
                    dest.write_text(json.dumps(data))
                    print(dest.name, len(data), flush=True)
                    break
                except Exception as error:
                    if getattr(error, 'code', 0) in (418, 429):
                        raise
                    print(dest.name, error, flush=True)
                    time.sleep(2**retry)
            time.sleep(0.2)
