(function (root) {
  'use strict';
  // Display only. Unix timestamps, candle boundaries, drawings and
  // crosshair events remain in UTC so all market data stays synchronized.
  const zone = 'America/Sao_Paulo';
  const formatter = new Intl.DateTimeFormat('pt-BR', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });
  function parts(time) {
    if (typeof time === 'number' && Number.isFinite(time)) {
      return Object.fromEntries(formatter.formatToParts(new Date(time * 1000))
        .filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
    }
    // Lightweight Charts BusinessDay values describe a date, not an instant.
    const d = typeof time === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(time)
      ? {year: time.slice(0,4), month: time.slice(5,7), day: time.slice(8,10)}
      : time;
    if (d && d.year && d.month && d.day) return {
      year: String(d.year), month: String(d.month).padStart(2,'0'), day: String(d.day).padStart(2,'0')
    };
    return null;
  }
  function tickMarkFormatter(time, type) {
    const p = parts(time);
    if (!p) return null;
    // Lightweight Charts v4 TickMarkType: Year, Month, DayOfMonth, Time, TimeWithSeconds.
    if (type === 0) return p.year;
    if (type === 1) return p.month + '/' + p.year;
    if (type === 2 || !p.hour) return p.day + '/' + p.month;
    if (type === 4) return p.hour + ':' + p.minute + ':' + p.second;
    if (p.hour === '00' && p.minute === '00') return p.day + '/' + p.month;
    return p.hour + ':' + p.minute;
  }
  function timeFormatter(time) {
    const p = parts(time);
    if (!p) return '';
    const date = p.day + '/' + p.month + '/' + p.year;
    return p.hour ? date + ' ' + p.hour + ':' + p.minute + ' BRT' : date;
  }
  root.EncryptosChartTime = Object.freeze({ zone, tickMarkFormatter, timeFormatter });
  if (typeof module === 'object' && module.exports) module.exports = root.EncryptosChartTime;
})(typeof window !== 'undefined' ? window : globalThis);
