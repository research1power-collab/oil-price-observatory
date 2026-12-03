(() => {
  'use strict';

  const host = document.getElementById('marine-explorer');
  if (!host) return;
  const data = JSON.parse(document.getElementById('pubData').textContent);
  const quotes = data.marine_quotes || data.cpc.map(([date, grade, spot, source]) =>
    [date, 'Kaohsiung', grade, spot, null, source]);
  const labels = new Map([
    ['Kaohsiung', '高雄港'], ['Taichung', '臺中港'],
    ['Keelung', '基隆港'], ['Hualien, Suao', '花蓮、蘇澳港']
  ]);
  const grades = ['MF-180', 'MF-380', 'MGO'];
  const ports = [...labels.keys()].filter(port => quotes.some(row => row[1] === port));
  if (!ports.length) {
    host.textContent = '目前沒有可供比較的港區牌價。';
    return;
  }
  const palette = ['var(--wti)', 'var(--brent)', 'var(--marine-third)', 'var(--marine-fourth)', 'var(--text)'];
  const bySeries = new Map();
  const seriesKey = (port, grade) => port + '/' + grade;
  for (const row of quotes) {
    const key = seriesKey(row[1], row[2]);
    if (!bySeries.has(key)) bySeries.set(key, new Map());
    bySeries.get(key).set(row[0], row);
  }
  const dates = [...new Set(quotes.map(row => row[0]))].sort();
  const firstDay = dates[0], lastDay = dates.at(-1);
  const local = id => host.querySelector('#marine-' + id);
  const portOptions = ports.map(port => '<option value="' + port + '">' + labels.get(port) + '</option>').join('');
  const gradeOptions = grades.map(grade => '<option>' + grade + '</option>').join('');
  host.innerHTML = `
    <div class="marine-filters">
      <fieldset><legend>基準報價</legend>
        <label>基準港區<select id="marine-port">${portOptions}</select></label>
        <label>基準油品<select id="marine-grade">${gradeOptions}</select></label>
      </fieldset>
      <button id="marine-swap" class="btn marine-swap" type="button">對調</button>
      <fieldset><legend>比較報價</legend>
        <label>比較港區<select id="marine-peer">${portOptions}</select></label>
        <label>比較油品<select id="marine-peer-grade">${gradeOptions}</select></label>
      </fieldset>
    </div>
    <details class="marine-more"><summary>同時比較其他港區</summary>
      <fieldset id="marine-other-ports"><legend>依比較油品加選港區</legend></fieldset>
    </details>
    <div class="marine-period">
      <label>牌價類別<select id="marine-kind"><option value="spot">現貨</option><option value="contract">合約</option></select></label>
      <label>起始生效日<input id="marine-from" type="date"></label>
      <label>截止生效日<input id="marine-to" type="date"></label>
      <div class="marine-tools"><button type="button" class="btn" id="marine-latest">最新一期</button>
      <button type="button" class="btn" id="marine-reset">重設</button></div>
    </div>
    <div class="marine-figure-head">
      <p class="marine-summary" id="marine-summary" role="status"></p>
      <div class="seg" role="group" aria-label="船燃圖表指標">
        <button type="button" id="marine-price">牌價</button><button type="button" id="marine-spread">價差</button>
      </div>
    </div>
    <p class="src" id="marine-range-note"></p>
    <div id="marine-chart"></div>
    <div id="marine-legend" class="marine-legend"></div>
    <div class="marine-table-head"><h3>篩選明細</h3><button type="button" class="btn" id="marine-download">下載 CSV</button></div>
    <div class="marine-table-wrap" tabindex="0" aria-label="船燃生效日與價格明細"><table id="marine-table">
      <caption class="marine-sr">各港區牌價與同日價差，單位為美元／公噸</caption><thead></thead><tbody></tbody>
    </table></div>
    <p class="src" id="marine-coverage"></p>`;

  const state = {mode: 'price', records: [], headers: [], csvRows: [], series: []};
  const priceFormat = new Intl.NumberFormat('zh-TW', {maximumFractionDigits: 2});
  const number = (n, signed = false) =>
    n == null ? '—' : (signed && n > 0 ? '+' : '') + priceFormat.format(n);
  const displayDate = day => day.replaceAll('-', '/');
  const quoteLabel = item => labels.get(item.port) + ' ' + item.grade;
  const different = (a, b) => a != null && b != null ? Math.round((a - b) * 100) / 100 : null;
  const make = (tag, text) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    return node;
  };
  const checks = new Map();
  for (const port of ports) {
    const label = make('label');
    const check = make('input');
    check.type = 'checkbox';
    check.value = port;
    checks.set(port, check);
    label.append(check, document.createTextNode(labels.get(port)));
    local('other-ports').append(label);
  }
  for (const id of ['from', 'to']) {
    local(id).min = firstDay;
    local(id).max = lastDay;
  }

  function reset() {
    // 預設比同港兩種重油：有完整歷史、價差有意義；跨港比較仍可由比較港區切換
    local('port').value = ports.includes('Kaohsiung') ? 'Kaohsiung' : ports[0];
    local('peer').value = local('port').value;
    local('grade').value = 'MF-180';
    local('peer-grade').value = 'MF-380';
    local('kind').value = 'spot';
    local('from').value = firstDay;
    local('to').value = lastDay;
    for (const check of checks.values()) check.checked = false;
    state.mode = 'price';
    render();
  }

  function selections() {
    const base = {port: local('port').value, grade: local('grade').value};
    const peer = {port: local('peer').value, grade: local('peer-grade').value};
    const selected = [base, peer];
    for (const [port, check] of checks) {
      const redundant = port === peer.port || (port === base.port && base.grade === peer.grade);
      check.disabled = redundant;
      if (redundant) check.checked = false;
      if (check.checked) selected.push({port, grade: peer.grade});
    }
    return selected;
  }

  function getSelection() {
    return {port: local('port').value, grade: local('grade').value, kind: local('kind').value,
      peer: local('peer').value, from: local('from').value || firstDay, to: local('to').value || lastDay};
  }

  function makeRecords(selected, start, end) {
    const position = local('kind').value === 'spot' ? 3 : 4;
    const maps = selected.map(item => bySeries.get(seriesKey(item.port, item.grade)) || new Map());
    const days = [...new Set(maps.flatMap(map => [...map.keys()]))]
      .filter(day => day >= start && day <= end).sort();
    return days.map(day => {
      const values = maps.map(map => map.get(day)?.[position] ?? null);
      const spreads = values.slice(1).map(value => different(values[0], value));
      return {day, values, spreads};
    });
  }

  function renderTable(rows, selected, kind) {
    const unit = '（美元／公噸）';
    const columns = ['生效日', ...selected.map((item, i) =>
      (i === 0 ? '基準 ' : '') + quoteLabel(item) + ' ' + kind), ...selected.slice(1).map(item =>
      '基準 − ' + quoteLabel(item))];
    const header = make('tr');
    for (const title of columns) {
      const th = make('th', title); th.scope = 'col'; header.append(th);
    }
    local('table').tHead.replaceChildren(header);
    const body = local('table').tBodies[0];
    body.replaceChildren();
    state.headers = columns.map((s, i) => i ? s + unit : s);
    state.csvRows = [];
    if (!rows.length) {
      const tr = make('tr'), td = make('td', '所選期間沒有生效牌價。');
      td.colSpan = columns.length; tr.append(td); body.append(tr);
      return;
    }
    for (const row of [...rows].reverse()) {
      const tr = make('tr');
      const th = make('th', displayDate(row.day)); th.scope = 'row'; tr.append(th);
      tr.dataset.date = row.day;
      for (const value of row.values) tr.append(make('td', number(value)));
      for (const spread of row.spreads) tr.append(make('td', number(spread, true)));
      body.append(tr);
      state.csvRows.push([row.day, ...row.values, ...row.spreads]);
    }
  }

  function chartSeries(selected) {
    if (state.mode === 'spread') return selected.slice(1).map((item, i) => ({
      label: quoteLabel(selected[0]) + ' − ' + quoteLabel(item),
      value: row => row.spreads[i], color: palette[(i + 1) % palette.length]
    }));
    return selected.map((item, i) => ({
      label: (i === 0 ? '基準 ' : '') + quoteLabel(item), value: row => row.values[i], color: palette[i % palette.length]
    }));
  }

  function drawChart() {
    const chart = local('chart'), legend = local('legend');
    chart.replaceChildren(); legend.replaceChildren();
    const series = state.series, rows = state.records;
    const numbers = series.flatMap(item => rows.map(item.value)).filter(n => n != null);
    const spread = state.mode === 'spread';
    if (!numbers.length) {
      const empty = make('p', spread ? '所選期間沒有可計算價差的同日報價。' : '所選期間沒有這些油品的牌價。');
      empty.className = 'marine-empty'; chart.append(empty); return;
    }
    for (const item of series) {
      const label = make('span'), dot = make('i');
      dot.style.backgroundColor = item.color; label.append(dot, document.createTextNode(item.label));
      legend.append(label);
    }
    const NS = 'http://www.w3.org/2000/svg';
    const svgNode = (tag, attrs, text) => {
      const el = document.createElementNS(NS, tag);
      for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
      if (text != null) el.textContent = text;
      return el;
    };
    const width = Math.max(220, Math.floor(chart.clientWidth) || 640);
    const height = width < 480 ? 190 : 220;
    const left = 51, right = width - 12, top = 16, bottom = height - 30;
    const observed = rows.filter(row => series.some(item => item.value(row) != null));
    const dayNumber = day => Date.parse(day + 'T00:00:00Z');
    const t0 = dayNumber(observed[0].day), t1 = dayNumber(observed.at(-1).day);
    const min = Math.min(...numbers, ...(spread ? [0] : [])), max = Math.max(...numbers, ...(spread ? [0] : []));
    const margin = Math.max((max - min) * 0.12, 1);
    const roughStep = (max - min + 2 * margin) / 4;
    const power = 10 ** Math.floor(Math.log10(roughStep));
    const step = [1, 2, 2.5, 5, 10].map(v => v * power).find(v => v >= roughStep);
    const low = Math.floor((min - margin) / step) * step, high = Math.ceil((max + margin) / step) * step;
    const x = day => t0 === t1 ? (left + right) / 2 : left + (right - left) * (dayNumber(day) - t0) / (t1 - t0);
    const y = value => bottom - (bottom - top) * (value - low) / (high - low);
    const svg = svgNode('svg', {viewBox: '0 0 ' + width + ' ' + height, role: 'img',
      'aria-label': (spread ? '同日價差' : '各期牌價') + '，單位美元／公噸。詳細數值請見下方表格。'});
    for (let k = 0; k <= Math.round((high - low) / step); k++) {
      const v = +(low + step * k).toFixed(4), py = y(v);
      svg.append(svgNode('line', {x1: left, x2: right, y1: py, y2: py, class: v === 0 && spread ? 'marine-zero' : 'marine-grid'}));
      svg.append(svgNode('text', {x: left - 8, y: py + 5, 'text-anchor': 'end'}, number(v, spread)));
    }
    const start = observed[0].day, end = observed.at(-1).day;
    if (start === end) svg.append(svgNode('text', {x: (left + right) / 2, y: height - 5, 'text-anchor': 'middle'}, displayDate(start)));
    else {
      svg.append(svgNode('text', {x: left, y: height - 5}, displayDate(start)));
      svg.append(svgNode('text', {x: right, y: height - 5, 'text-anchor': 'end'}, displayDate(end)));
    }
    // 典藏是離散觀測。相同日期、同價的點以同心圓呈現，避免後畫的港區蓋住其他港區。
    const groups = new Map();
    for (const row of observed) for (const item of series) {
      const value = item.value(row);
      if (value == null) continue;
      const key = row.day + '/' + value;
      if (!groups.has(key)) groups.set(key, {day: row.day, value, items: []});
      groups.get(key).items.push(item);
    }
    for (const point of groups.values()) {
      const title = displayDate(point.day) + '　' + point.items.map(s => s.label).join('、') + '　' +
        number(point.value, spread) + ' 美元／公噸';
      const group = svgNode('g', {});
      group.append(svgNode('title', {}, title));
      point.items.forEach((item, i) => {
        group.append(svgNode('circle', {cx: x(point.day), cy: y(point.value), fill: item.color,
          r: 4 + 2 * (point.items.length - i - 1)}));
      });
      svg.append(group);
    }
    chart.append(svg);
  }

  function render() {
    const selected = selections();
    const start = local('from').value || firstDay, end = local('to').value || lastDay;
    const kind = local('kind').value === 'spot' ? '現貨' : '合約';
    const rows = makeRecords(selected, start, end);
    state.series = chartSeries(selected);
    state.records = rows;
    local('price').setAttribute('aria-pressed', String(state.mode === 'price'));
    local('spread').setAttribute('aria-pressed', String(state.mode === 'spread'));
    local('from').setAttribute('aria-invalid', String(start > end));
    local('to').setAttribute('aria-invalid', String(start > end));
    const common = rows.filter(row => row.spreads[0] != null);
    const recent = common.at(-1);
    const summary = local('summary'); summary.replaceChildren();
    if (start > end) summary.textContent = '起始生效日須早於或等於截止生效日。';
    else if (recent) {
      const desc = make('span', '最近同日價差 · ' + displayDate(recent.day));
      const value = make('strong', number(recent.spreads[0], true));
      summary.append(desc, value, document.createTextNode(' 美元／公噸'));
    } else summary.textContent = '所選期間兩項報價沒有可比對的同一生效日。';
    local('range-note').textContent = quoteLabel(selected[0]) + ' − ' + quoteLabel(selected[1]) +
      '，' + kind + '牌價。所選期間共有 ' + common.length + ' 個生效日可比較。';
    renderTable(rows, selected, kind); drawChart();
    local('download').disabled = !rows.length;
    const coverage = selected.filter((item, i) => selected.findIndex(s => s.port === item.port && s.grade === item.grade) === i)
      .map(item => {
        const allRows = [...(bySeries.get(seriesKey(item.port, item.grade)) || new Map()).values()];
        const col = local('kind').value === 'spot' ? 3 : 4;
        const days = allRows.filter(q => q[col] != null).map(q => q[0]).sort();
        if (!days.length) return quoteLabel(item) + ' 查無' + kind + '報價';
        if (days.length === 1) return quoteLabel(item) + ' 僅收錄 ' + displayDate(days[0]) + ' 一期';
        return quoteLabel(item) + ' 收錄 ' + days.length + ' 期（' + displayDate(days[0]) + ' 至 ' + displayDate(days.at(-1)) + '）';
      });
    local('coverage').textContent = '中油國際線船舶燃油公告及歷史典藏。' + coverage.join('。') + '。破折號表示該日無報價。';
    document.dispatchEvent(new CustomEvent('public-marine-change', {detail: getSelection()}));
  }

  host.addEventListener('change', event => {
    if (event.target.matches('select, input')) render();
  });
  local('swap').addEventListener('click', () => {
    const a = local('port').value, g = local('grade').value;
    local('port').value = local('peer').value; local('grade').value = local('peer-grade').value;
    local('peer').value = a; local('peer-grade').value = g;
    render();
  });
  local('reset').addEventListener('click', reset);
  local('latest').addEventListener('click', () => {
    const selected = selections();
    const eligible = makeRecords(selected, firstDay, lastDay).filter(row => row.values.some(v => v != null));
    const day = eligible.at(-1)?.day || lastDay;
    local('from').value = day; local('to').value = day; render();
  });
  for (const id of ['price', 'spread']) local(id).addEventListener('click', () => {
    state.mode = id; render();
  });
  local('download').addEventListener('click', () => {
    const quote = s => '"' + String(s ?? '').replaceAll('"', '""') + '"';
    const csv = [state.headers, ...state.csvRows].map(row => row.map(quote).join(',')).join('\r\n');
    const href = URL.createObjectURL(new Blob(['\uFEFF', csv], {type: 'text/csv;charset=utf-8'}));
    const link = make('a');
    link.href = href;
    link.download = '船舶燃油牌價_' + (local('from').value || firstDay) + '_' + (local('to').value || lastDay) + '.csv';
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 10000);
  });
  window.PublicMarine = {getSelection, select({port, grade, peer, kind, from, to} = {}) {
    if (ports.includes(port)) local('port').value = port;
    if (ports.includes(peer)) local('peer').value = peer;
    if (grades.includes(grade)) local('grade').value = grade;
    if (kind === 'spot' || kind === 'contract') local('kind').value = kind;
    if (from !== undefined) local('from').value = from || firstDay;
    if (to !== undefined) local('to').value = to || lastDay;
    if (local('port').value === local('peer').value && local('grade').value === local('peer-grade').value)
      local('peer-grade').value = local('grade').value === 'MF-180' ? 'MF-380' : 'MF-180';
    render();
  }};
  reset();
  if ('ResizeObserver' in window) {
    let previousWidth = 0;
    new ResizeObserver(entries => {
      const width = entries[0].contentRect.width;
      if (width !== previousWidth) { previousWidth = width; drawChart(); }
    }).observe(local('chart'));
  }
})();
