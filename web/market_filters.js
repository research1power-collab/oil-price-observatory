window.OilMarket = (() => {
  'use strict';
  const oil = {
    wti: { name: 'WTI', column: 1, color: 'var(--wti)' },
    brent: { name: 'Brent', column: 2, color: 'var(--brent)' }
  };
  const money = n => n == null ? '—' : n.toFixed(2);
  const signed = n => (n > 0 ? '+' : '') + money(n);
  const dateText = s => s.replace(/-/g, '/');
  const paired = r => r[1] != null && r[2] != null;
  const difference = r => Number((r[2] - r[1]).toFixed(2));
  const periods = { '1m': 1, '3m': 3, '1y': 12, 'all': 0 };
  const pageSize = 15;
  const byId = id => document.getElementById(id);

  function monthsBefore(day, count) {
    const [y, m, d] = day.split('-').map(Number);
    const target = new Date(Date.UTC(y, m - 1 - count, 1));
    const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    target.setUTCDate(Math.min(d, lastDay));
    return target.toISOString().slice(0, 10);
  }

  function gridTicks(values) {
    let low = Math.min(...values), high = Math.max(...values);
    if (low === high) { low -= 1; high += 1; }
    const raw = (high - low) / 4;
    const factor = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].find(k => k * factor >= raw) * factor;
    const first = Math.floor(low / step), last = Math.ceil(high / step);
    return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toFixed(4)));
  }

  function chart(box, rows, keys, spread, mean) {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const width = Math.max(180, box.clientWidth);
    const height = spread ? Math.round(rem * 10.5) : Math.round(Math.min(365, Math.max(rem * 12, width * .43)));
    const left = rem * 3, right = width - rem * .8, top = rem * .8, bottom = height - rem * 2;
    const values = spread ? rows.map(difference).concat(0) : rows.flatMap(r => keys.map(k => r[oil[k].column])).filter(v => v != null);
    const ticks = gridTicks(values);
    const times = rows.map(r => Date.parse(r[0]));
    const t0 = times[0], t1 = times.at(-1);
    const barHalf = spread && t1 > t0 ? Math.min(6, (right - left) * 86400000 / (t1 - t0) * .4) : 0;
    const x = index => t0 === t1 ? (left + right) / 2 : left + barHalf + (times[index] - t0) / (t1 - t0) * (right - left - 2 * barHalf);
    const y = value => bottom - (value - ticks[0]) / (ticks.at(-1) - ticks[0]) * (bottom - top);
    const marks = ticks.map(v => `<line class="grid" x1="${left}" x2="${right}" y1="${y(v)}" y2="${y(v)}"/><text x="${left - rem * .4}" y="${y(v) + rem * .27}" text-anchor="end">${v}</text>`);
    const dates = width >= 580 && rows.length > 6 ? [0, Math.round(rows.length / 2), rows.length - 1] : [0, rows.length - 1];
    [...new Set(dates)].forEach(i => {
      const anchor = rows.length === 1 ? 'middle' : i === 0 ? 'start' : i === rows.length - 1 ? 'end' : 'middle';
      marks.push(`<text x="${x(i)}" y="${height - rem * .4}" text-anchor="${anchor}">${dateText(rows[i][0])}</text>`);
    });
    if (spread) {
      const bw = rows.length === 1 ? rem * .65 : Math.max(1, barHalf * 2);
      rows.forEach((r, i) => {
        const value = difference(r), barTop = Math.min(y(0), y(value));
        marks.push(`<rect x="${x(i) - bw / 2}" y="${barTop}" width="${bw}" height="${Math.max(1, Math.abs(y(0) - y(value)))}" fill="var(--brent)" opacity=".8"/>`);
      });
      marks.push(`<line x1="${left}" x2="${right}" y1="${y(mean)}" y2="${y(mean)}" stroke="var(--text)" stroke-dasharray="5 4" stroke-width="1.5"/>`);
    } else {
      for (const key of keys) {
        const { column, color } = oil[key];
        let path = '';
        rows.forEach((r, i) => {
          if (r[column] == null) return;   // 該市場當天休市：跳過這一天，線段直接連到下一個報價日
          path += (path ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(r[column]).toFixed(1);
          if (rows.length <= 15) marks.push(`<circle cx="${x(i)}" cy="${y(r[column])}" r="3.2" fill="${color}"/>`);
        });
        if (!path.includes('L')) rows.forEach((r, i) => { if (r[column] != null && rows.length > 15) marks.push(`<circle cx="${x(i)}" cy="${y(r[column])}" r="3.2" fill="${color}"/>`); });
        marks.push(`<path d="${path}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round"/>`);
      }
    }
    const title = spread ? '每日 Brent 減 WTI 現貨價差' : keys.map(k => oil[k].name).join(' 與 ') + ' 每日現貨價';
    const hover = spread ? 'spreadHover' : 'hover';
    const textId = spread ? 'spreadHvText' : 'hvText';
    box.innerHTML = `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" tabindex="0" role="img" aria-label="${title}，美元／桶。按左右方向鍵逐日查價。" ><g>${marks.join('')}</g>
      <g id="${hover}" visibility="hidden" pointer-events="none"><line y1="${top}" y2="${bottom}" stroke="var(--dim)" stroke-dasharray="4 3"/><rect rx="5" fill="var(--bar)" stroke="var(--line)"/><text id="${textId}"></text></g></svg>
      <p class="market-readout" aria-live="polite"></p>`;
    const svg = box.querySelector('svg'), tip = byId(hover);
    let active = rows.length - 1;
    function show(i, announce) {
      active = Math.max(0, Math.min(rows.length - 1, i));
      const row = rows[active];
      const lines = [dateText(row[0]), ...(spread ? ['價差 ' + signed(difference(row))] : keys.map(k => oil[k].name + ' ' + money(row[oil[k].column])))];
      const xx = x(active), w = Math.min(right - left, 7.2 * rem);
      const bx = Math.min(width - w - 2, Math.max(2, xx + w + 10 > width ? xx - w - 7 : xx + 7));
      const line = tip.querySelector('line'), rect = tip.querySelector('rect');
      line.setAttribute('x1', xx); line.setAttribute('x2', xx);
      Object.entries({ x: bx, y: top, width: w, height: (lines.length * 1.18 + .36) * rem }).forEach(([k, v]) => rect.setAttribute(k, v));
      byId(textId).innerHTML = lines.map((s, index) => `<tspan x="${bx + .4 * rem}" y="${top + (index * 1.18 + 1) * rem}">${s}</tspan>`).join('');
      tip.setAttribute('visibility', 'visible');
      if (announce) box.querySelector('.market-readout').textContent = lines.join('　');
    }
    function nearest(event) {
      const bounds = svg.getBoundingClientRect(), px = (event.clientX - bounds.left) * width / bounds.width;
      const target = t0 + (px - left - barHalf) / Math.max(1, right - left - 2 * barHalf) * (t1 - t0);
      let found = 0;
      times.forEach((t, i) => { if (Math.abs(t - target) < Math.abs(times[found] - target)) found = i; });
      show(found, false);
    }
    function hide() { tip.setAttribute('visibility', 'hidden'); box.querySelector('.market-readout').textContent = ''; }
    svg.onpointermove = nearest;
    svg.onpointerdown = nearest;
    svg.onpointerleave = event => { if (event.pointerType === 'mouse' && document.activeElement !== svg) hide(); };
    svg.onfocus = () => show(active, true);
    svg.onblur = hide;
    svg.onkeydown = event => {
      const index = { ArrowLeft: active - 1, ArrowRight: active + 1, Home: 0, End: rows.length - 1 }[event.key];
      if (index == null) return;
      event.preventDefault();
      show(index, true);
    };
  }

  function mount(observations) {
    const controls = byId('market-controls'), records = byId('market-records');
    controls.classList.add('market-panel');
    controls.innerHTML = `<div class="market-picks">
      <div class="market-dates"><label>原油基準<select id="market-series"><option value="both">WTI 與 Brent</option><option value="wti">WTI 西德州</option><option value="brent">Brent 布蘭特</option></select></label>
      <label>起日<input id="market-from" type="date"></label><label>迄日<input id="market-to" type="date"></label></div>
      <div class="market-presets" role="group" aria-label="國際行情查詢期間">
      <button type="button" class="btn" data-market-period="1m">近一個月</button><button type="button" class="btn" data-market-period="3m">近三個月</button>
      <button type="button" class="btn" data-market-period="1y">近一年</button><button type="button" class="btn" data-market-period="all">全部</button>
      <button type="button" class="btn" id="market-reset">重設</button></div></div>
      <p id="market-summary" aria-live="polite"></p>`;
    records.innerHTML = `<details id="market-details" class="market-panel"><summary>逐日行情與下載</summary>
      <div class="market-table-actions"><button type="button" class="btn" id="market-csv">下載 CSV</button>
      <button type="button" class="btn" id="market-prev">上一頁</button><button type="button" class="btn" id="market-next">下一頁</button>
      <span id="market-page" aria-live="polite"></span></div>
      <div class="market-table-scroll"><table id="market-table" aria-label="原油現貨逐日行情，美元／桶"></table></div></details>`;
    const select = byId('market-series'), from = byId('market-from'), to = byId('market-to');
    const first = observations[0]?.[0], last = observations.at(-1)?.[0];
    let rows = [], shared = [], keys = [], page = 0, period = '1y', mean = null;
    function setPeriod(value) {
      period = value;
      if (first && last) {
        from.value = value === 'all' ? first : [first, monthsBefore(last, periods[value])].sort().at(-1);
        to.value = last;
      }
      update();
    }
    function columns() {
      return ['日期', ...keys.map(k => oil[k].name + '（美元／桶）'), ...(keys.length === 2 ? ['Brent－WTI（美元／桶）'] : [])];
    }
    function cells(row) {
      return [row[0], ...keys.map(k => row[oil[k].column]), ...(keys.length === 2 ? [paired(row) ? difference(row) : null] : [])];
    }
    function drawTable() {
      const count = Math.ceil(rows.length / pageSize);
      byId('market-page').textContent = count ? `第 ${page + 1}／${count} 頁，共 ${rows.length} 個報價日` : '0 個報價日';
      byId('market-prev').disabled = page === 0;
      byId('market-next').disabled = page + 1 >= count;
      byId('market-csv').disabled = !rows.length;
      const head = columns().map(c => '<th scope="col">' + c + '</th>').join('');
      const visible = rows.slice(Math.max(0, rows.length - (page + 1) * pageSize), rows.length - page * pageSize).reverse();
      const body = visible.map(row => '<tr>' + cells(row).map((v, i) => '<td>' + (i === 0 ? dateText(v) : v == null ? '—' : i === 3 ? signed(v) : money(v)) + '</td>').join('') + '</tr>').join('');
      byId('market-table').innerHTML = '<thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody>';
    }
    function drawDaily() {
      const box = byId('daily');
      const legend = box.parentElement.querySelector('.legend');
      if (legend) legend.querySelectorAll('span').forEach(span => { span.hidden = !keys.some(k => span.querySelector('.' + k)); });
      if (rows.length) chart(box, rows, keys, false);
      else box.innerHTML = '<p class="market-empty">此區間沒有可顯示的現貨報價。</p>';
    }
    function drawSpread() {
      const box = byId('spChart'), single = keys.length === 1;
      const now = shared.at(-1);
      const show = !single && !!now;
      byId('spNow').textContent = show ? signed(difference(now)) : '—';
      byId('spSay').textContent = show ? `${dateText(now[0])} 同日價差，區間平均 ${signed(mean)} 美元／桶。` : single ? '選擇「WTI 與 Brent」即可比較價差。' : '所選期間沒有兩種原油同日報價。';
      byId('spSrc').textContent = show ? `${dateText(shared[0][0])} 至 ${dateText(now[0])}，共 ${shared.length} 個同日報價。虛線為區間平均，正值表示 Brent 較高。` : '';
      if (show) chart(box, shared, keys, true, mean);
      else box.replaceChildren();
    }
    function update() {
      const start = from.value, end = to.value;
      const validRange = start && end && start <= end;
      keys = select.value === 'both' ? ['wti', 'brent'] : [select.value];
      rows = validRange ? observations.filter(r => r[0] >= start && r[0] <= end && keys.some(k => r[oil[k].column] != null)) : [];
      shared = keys.length === 2 ? rows.filter(paired) : [];
      mean = shared.length ? shared.reduce((sum, r) => sum + difference(r), 0) / shared.length : null;
      let summary = '';
      if (!first) summary = '目前沒有可查詢的日價。';
      else if (!start || !end) summary = '請輸入完整的起日和迄日。';
      else if (start > end) summary = '起日須早於或等於迄日。';
      else if (!rows.length) summary = `${dateText(start)} 至 ${dateText(end)} 沒有報價。`;
      else {
        const averages = keys.map(k => {
          const values = rows.map(r => r[oil[k].column]).filter(v => v != null);
          return oil[k].name + (values.length ? ` 均價 ${money(values.reduce((a, b) => a + b, 0) / values.length)}（${values.length} 日）` : ' 無報價');
        });
        summary = `區間均價（美元／桶）　${averages.join('　／　')}`;
      }
      byId('market-summary').textContent = summary;
      controls.querySelectorAll('[data-market-period]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.marketPeriod === period)));
      page = 0;
      drawDaily(); drawSpread(); drawTable();
    }
    controls.querySelectorAll('[data-market-period]').forEach(button => { button.onclick = () => setPeriod(button.dataset.marketPeriod); });
    select.onchange = update;
    [from, to].forEach(input => { if (first && last) { input.min = first; input.max = last; } input.onchange = () => { period = null; update(); }; });
    byId('market-reset').onclick = () => { select.value = 'both'; setPeriod('1y'); };
    byId('market-prev').onclick = () => { if (page > 0) { page--; drawTable(); } };
    byId('market-next').onclick = () => { if ((page + 1) * pageSize < rows.length) { page++; drawTable(); } };
    byId('market-csv').onclick = () => {
      const csv = [columns().join(','), ...rows.map(r => cells(r).map((v, i) => v == null ? '' : i === 0 ? v : money(v)).join(','))].join('\r\n');
      const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `原油現貨_${keys.map(k => oil[k].name).join('-')}_${from.value}_${to.value}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    setPeriod('1y');
    return { drawDaily, drawSpread };
  }
  return { mount };
})();
