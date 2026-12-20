import json,re,time
from pathlib import Path
from playwright.sync_api import sync_playwright,TimeoutError

def now(): return int(time.time()*1000)
def grab(ctx,asset):
    page=ctx.new_page()
    page.set_default_timeout(4500)
    out={'orders':[],'levels':[]}
    url='https://www.coinglass.com/large-orderbook-statistics/'+asset
    try:
        page.goto(url,wait_until='domcontentloaded',timeout=40000)
        page.get_by_role('heading',name=asset+' large orders',exact=True).wait_for(timeout=20000)
        candidates=page.get_by_role('row',name=re.compile(r'Binance Perp (Ask|Bid).*Open'))
        candidates.first.wait_for(timeout=25000)
        if page.url.rstrip('/')!=url: return out
        options=[]
        for row in candidates.all()[:100]:
            cells=row.locator('td').all_inner_texts()
            if len(cells)!=9 or cells[-1].strip()!='Open':continue
            try: dist=abs(float(cells[2].strip().rstrip('%').replace(',','')))
            except ValueError:continue
            options.append((dist,cells[1].strip(),cells[0].split()[-1]))
        seen=set()
        for _,price,side in sorted(options)[:12]:
            if (price,side) in seen or side not in ('Bid','Ask'):continue
            try:
                target=page.get_by_role('row',name=re.compile(r'Binance Perp '+side+' '+re.escape(price)+r'\s.*Open'))
                if target.count()!=1:continue
                target.click(timeout=2000)
                card=page.locator('aside').filter(has_text='Order details').filter(has_text=asset+' / USDT').filter(has=page.get_by_text(price,exact=True))
                text=card.inner_text(timeout=2000)
                out['orders'].append(dict(price=price,side=side,text=text,at=now()))
                seen.add((price,side))
            except TimeoutError:continue
    except Exception as e:print(asset,'orders',type(e).__name__)
    try:
        url='https://www.coinglass.com/liquidation-levels/'+asset
        page.goto(url,wait_until='domcontentloaded',timeout=40000)
        page.get_by_role('heading',name=re.compile('Binance '+asset+'USDT Liquidation Levels')).wait_for(timeout=20000)
        page.get_by_text(re.compile(r'^Last price [0-9]')).first.wait_for(timeout=18000)
        text=page.locator('body').inner_text()
        if page.url.rstrip('/')==url and 'Within ±2%' in text and 'Key liquidation levels' in text:
            section=text.split('Key liquidation levels',1)[1].split('CLLD history')[0]
            out['levels']=[l.split('\t') for l in section.splitlines() if l.startswith(('Long\t','Short\t'))]
            out['levelsAt']=now()
            out['empty']='No open liquidation levels within ±2%' in section and not out['levels']
    except Exception as e:print(asset,'levels',type(e).__name__)
    finally:page.close()
    return out

with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True)
    for asset in ('SKYAI','USELESS'):
        context=browser.new_context(locale='en-US',timezone_id='UTC',service_workers='block')
        Path(asset+'.json').write_text(json.dumps(grab(context,asset)))
        context.close()
    browser.close()
