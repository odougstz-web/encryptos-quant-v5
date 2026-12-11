'use strict';

function createTimelineCollector({ normSym, EASSETS_PANEL_URL, sleep, TIMELINE_WAIT_MS, DT_REGEX, fbRequest, log }) {
async function harvestCoinTimelineInDedicatedTab(context, tlPageRef, rawSymbol) {
  const cleanSym = normSym(rawSymbol), baseCoin = cleanSym.replace(/(USDT|USDC)$/, '');
  try {
    if (!tlPageRef.page || tlPageRef.page.isClosed()) {
      tlPageRef.page = await context.newPage();
      await tlPageRef.page.goto(EASSETS_PANEL_URL, { waitUntil: 'domcontentloaded', timeout: 35000 });
      await sleep(8000);
    }
    const page = tlPageRef.page;
    await page.evaluate(() => {
      const b = Array.from(document.querySelectorAll('button')).find((x) => /\btimeline\b/i.test((x.innerText || '').trim()) || x.querySelector('.lucide-activity'));
      if (b) b.click();
    });
    await sleep(700);
    const same = await page.evaluate((tSym) => {
      const btn = Array.from(document.querySelectorAll('button[data-slot="popover-trigger"], button[aria-haspopup="dialog"]'))
        .find((b) => !/timeline/i.test(b.innerText || '') && (/\b[A-Z0-9]{2,15}(?:USDT|USDC)\b/i.test((b.textContent || '').trim()) || b.querySelector('.lucide-chevrons-up-down')));
      if (!btn) return true;
      if ((btn.textContent || '').trim().toUpperCase() === tSym) return true;
      btn.click();
      return false;
    }, cleanSym);

    if (!same) {
      await sleep(450);
      const inp = page.locator('input[data-slot="command-input"], input[cmdk-input], [role="dialog"] input').first();
      if (await inp.count()) {
        await inp.fill(cleanSym);
        await sleep(550);
        const opt = page.locator('[data-slot="command-item"], [cmdk-item], [role="option"]').filter({ hasText: new RegExp(`^${cleanSym}\\b|^${baseCoin}\\b`, 'i') }).first();
        if (await opt.count()) await opt.click(); else await inp.press('Enter');
      }
    }
    await sleep(TIMELINE_WAIT_MS);
    const rows = await page.evaluate((dtPat) => {
      const dtRe = new RegExp(dtPat), map = new Map();
      const pShort = (s) => {
        const m = String(s || '').trim().replace(/[,%]/g, '').match(/^([+−-]?\d+(?:\.\d+)?)([kKmMbB])?$/);
        if (!m) return NaN;
        const n = parseFloat(m[1].replace('−', '-')), u = (m[2] || '').toLowerCase();
        return u === 'b' ? n * 1e9 : u === 'm' ? n * 1e6 : u === 'k' ? n * 1e3 : n;
      };
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
      let node;
      while ((node = walker.nextNode())) {
        const m = (node.nodeValue || '').match(dtRe);
        if (!m) continue;
        const dtStr = m[1], tsSec = Math.floor(new Date(dtStr.replace(/\//g, '-').replace(/\s+/, 'T')).getTime() / 1000);
        if (!Number.isFinite(tsSec) || tsSec <= 0) continue;
        let rowEl = node.parentElement;
        for (let d = 0; d < 5 && rowEl?.parentElement && rowEl.parentElement !== document.body; d++) {
          if (((rowEl.parentElement.innerText || '').match(/20\d{2}[-/]\d{2}[-/]\d{2}\s+\d{2}:\d{2}/g) || []).length > 1) break;
          rowEl = rowEl.parentElement;
        }
        const after = (rowEl.innerText || '').replace(/\s+/g, ' ').slice((rowEl.innerText || '').indexOf(dtStr) + dtStr.length).trim();
        const chgM = after.match(/([+−-]?\d+(?:\.\d+)?)%/);
        const nums = after.replace(/([+−-]?\d+(?:\.\d+)?)%/g, ' ').replace(/[⌃^▲↑⌄∨▼↓—–■▪]/g, ' ').split(/\s+/).map((t) => ({ raw: t, val: pShort(t) })).filter((x) => Number.isFinite(x.val));
        if (nums.length < 6 || nums[0].val <= 0) continue;
        const hasLvl = nums.length >= 7 && nums[2].val >= 1 && nums[2].val <= 20 && !/[kKmMbB]/.test(nums[2].raw), off = hasLvl ? 1 : 0;
        map.set(tsSec, {
          time: tsSec, dt: dtStr, price: nums[0].val, chgPct: chgM ? parseFloat(chgM[1].replace('−', '-')) : 0,
          emaDir: /[⌃^▲↑]/.test(after) ? 1 : /[⌄∨▼↓]/.test(after) ? -1 : 0, trades: nums[1]?.val ?? 0,
          trdLvl: hasLvl ? nums[2].val : 0, trdMin: nums[2 + off]?.val ?? 0, tps: nums[3 + off]?.val ?? 0,
          rsi: nums[4 + off]?.val ?? 50, exp: nums[5 + off]?.val ?? 0, expBtc: nums[6 + off]?.val ?? 0, rangeLvl: 0
        });
      }
      return Array.from(map.values()).sort((a, b) => a.time - b.time).slice(-240);
    }, DT_REGEX.source);

    if (rows.length > 0) {
      await fbRequest(`timelines/${cleanSym}`, 'PUT', { __timeline: true, symbol: cleanSym, count: rows.length, ts: Date.now(), source: 'CloudTimelineTab', rows });
      log('TL-OK', `⚡ Timeline ${cleanSym} (${rows.length}m) salvo!`);
    }
  } catch (e) {
    log('TL-ERR', `${cleanSym}: ${e.message}`);
  }
}

  return { harvestCoinTimelineInDedicatedTab };
}

module.exports = { createTimelineCollector };
