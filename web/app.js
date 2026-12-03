/* 油價觀測室：行情摘要、月均價、庫存與公告牌價。 */
(() => {
  'use strict';
  const D = JSON.parse(document.querySelector('#pubData').textContent);
  const $ = q => document.querySelector(q), all = q => [...document.querySelectorAll(q)];
  const fmt = (x, n = 2) => x == null ? '—' : Number(x).toLocaleString('en-US', { minimumFractionDigits: n, maximumFractionDigits: n });
  const ymd = s => s.replace(/-/g, '/');
  const ym = s => s.slice(0, 4) + ' 年 ' + (+s.slice(5, 7)) + ' 月';
  const pct = (a, b) => (a / b - 1) * 100;
  function ticks(lo, hi, n = 4) { const raw = (hi - lo) / n, p = Math.pow(10, Math.floor(Math.log10(raw))), st = [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= raw); const a = Math.floor(lo / st) * st, b = Math.ceil(hi / st) * st, out = []; for (let v = a; v <= b + st / 2; v += st) out.push(+v.toFixed(6)); return out; }
  const arrow = (v, unit = '%', n = 1) => Math.abs(v) < 0.5 * Math.pow(10, -n) ? '<span class="flat">持平</span>' : `<span class="${v > 0 ? 'up' : 'down'}">${v > 0 ? '▲ 上漲' : '▼ 下跌'} ${fmt(Math.abs(v), n)}${unit}</span>`;
  const prevName = r => r[3] === 'archive' ? '網頁典藏' : '前次觀測';
  // 同一生效日被中油更正過時，揭露原值與更正時間
  const revNote = (kind, day, item, n) => { const r = ((D.revisions || {})[kind] || []).find(x => x[0] === day && x[1] === item); return r ? `（中油更正同日牌價，原為 ${fmt(r[2], n)}${r[4] ? '；本頁 ' + ymd(r[4].slice(0, 10)) + ' 取得更正值' : ''}）` : ''; };
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (_) { return null; } };
  let theme = store('oil-pub-theme') === 'light' ? 'light' : 'dark', big = store('oil-pub-size') === 'large';

  // ── 三個重點 ──
  const [wd, wv] = D.wti_last, daily = D.daily, monthly = D.monthly;
  // 一個月前＝上個月的同一天（該月沒有這天就取月底），再取當天或之前最近的交易日
  const monthAgoDay = (() => { const [y, m, d] = wd.split('-').map(Number), last = new Date(Date.UTC(y, m - 1, 0)).getUTCDate(); return new Date(Date.UTC(y, m - 2, Math.min(d, last))).toISOString().slice(0, 10); })();
  const monthAgo = daily.filter(r => r[0] <= monthAgoDay && r[1] != null).at(-1);
  const lastM = monthly.at(-1);
  $('#aWti').textContent = fmt(wv);
  $('#aWtiSay').innerHTML = `比一個月前（${ymd(monthAgo[0])}，${fmt(monthAgo[1])}）${arrow(pct(wv, monthAgo[1]))}`;
  $('#aWtiSrc').textContent = `EIA 現貨價，${ymd(wd)}。${ym(lastM[0])}均價為 ${fmt(lastM[1])} 美元／桶。`;
  const ten = monthly.slice(-120), cheaper = ten.filter(r => r[1] < wv).length, share = Math.round(cheaper / ten.length * 100);
  $('#aRank').textContent = share + '%'; $('#aRankUnit').textContent = '的月份均價較低';
  $('#aRankSay').innerHTML = `近十年 ${ten.length} 個月中，有 ${cheaper} 個月的均價低於本期現貨價。`;
  $('#aRankSrc').textContent = `以 ${ymd(wd)} 現貨價對照 EIA 月均價 ${ten[0][0].replace('-', '/')}–${lastM[0].replace('-', '/')}。`;
  const cpcRows = g => D.cpc.filter(r => r[1] === g).sort((a, b) => a[0].localeCompare(b[0]));
  const mf = cpcRows('MF-180'), mfNow = mf.at(-1), mfPrev = mf.at(-2);
  $('#aCpc').textContent = fmt(mfNow[2], 0);
  $('#aCpcSay').innerHTML = `比${prevName(mfPrev)}（${ymd(mfPrev[0])}，${fmt(mfPrev[2], 0)}）${arrow(pct(mfNow[2], mfPrev[2]))}`;
  $('#aCpcSrc').textContent = `中油國際線現貨牌價，${ymd(mfNow[0])} 生效。` + revNote('cpc', mfNow[0], 'MF-180', 0);

  // ── 3D 地形 ──
  const vals = monthly.map(r => r[1]);
  const find = (rows, f) => rows.reduce((a, b) => (f(b[1], a[1]) ? b : a));
  const marks = [
    ['最新月份', lastM],
    ['1986 年以來最高', find(monthly, (a, b) => a > b)],
    ['近十年最高', find(ten, (a, b) => a > b)],
    ['2000 年後最低', find(monthly.filter(r => r[0] >= '2000'), (a, b) => a < b)],
    ['1986 年以來最低', find(monthly, (a, b) => a < b)]
  ];
  const lastYear = +lastM[0].slice(0, 4);
  const ranges = { '10': [lastYear - 9, lastYear], '2000': [2000, lastYear], 'all': [+monthly[0][0].slice(0, 4), lastYear] };
  let range = store('oil-pub-range') in ranges ? store('oil-pub-range') : (innerWidth < 640 ? '10' : '2000'), pick = lastM[0];
  function readout(key) {
    const row = monthly.find(r => r[0] === key); if (!row) return; pick = key;
    const rank = vals.filter(v => v > row[1]).length + 1;
    $('#rMonth').textContent = ym(key);
    $('#rPrice').textContent = fmt(row[1]);
    const vsNow = pct(wv, row[1]);
    $('#rSay').innerHTML = `在 ${monthly.length} 個月中，由高至低排第 <b>${rank}</b>。<br>${ymd(wd)} 現貨價${Math.abs(vsNow) < 0.05 ? '與該月均價相同' : (vsNow > 0 ? '高於' : '低於') + '該月均價 ' + fmt(Math.abs(vsNow), 1) + '%'}。`;
    all('.marks button').forEach(b => b.setAttribute('aria-pressed', b.dataset.key === key));
  }
  $('#marks').innerHTML = marks.map(([t, r]) => `<button data-key="${r[0]}">${t}：${r[0].replace('-', '/')}　<b>${fmt(r[1])}</b></button>`).join('');
  let terrain = null;
  function mountTerrain() {
    terrain = window.OilTerrain.mount($('#terrain'), { rows: monthly, years: ranges[range], theme, pick, onPick: c => readout(c.key) });
    if (terrain.mode === '2d') $('#terrainSub').textContent = '每格代表一個月，顏色越暖，月均價越高。點選月份查價，也可用方向鍵切換。';
    legend();
  }
  function legend() {
    const L = terrain.legend(); $('#scaleLo').textContent = fmt(L.min, 0); $('#scaleHi').textContent = fmt(L.max, 0);
    $('#scaleBar').style.background = `linear-gradient(90deg,${L.stops.join(',')})`;
  }
  function setRange(r) {
    range = r; store('oil-pub-range', r);
    all('[data-range]').forEach(b => b.setAttribute('aria-pressed', b.dataset.range === r));
    const [a, b] = ranges[r]; if (+pick.slice(0, 4) < a) { pick = lastM[0]; readout(pick); }
    terrain?.update({ years: ranges[r], pick });
  }

  // ── 國際原油日價與同日價差 ──
  const { drawDaily, drawSpread } = window.OilMarket.mount(daily);

  // ── 牌價卡 ──
  const names = { 'MF-180': '低硫船用燃料油 0.5%', 'MF-380': '船用燃油', 'MGO': '海運輕柴油' };
  function drawGrades() {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    $('#grades').innerHTML = Object.keys(names).map(g => { const rows = cpcRows(g), now = rows.at(-1), prev = rows.at(-2);
      return `<div class="grade"><h4><a href="#sec-marine" data-marine-grade="${g}" aria-label="比較高雄港 ${g}">${g} ↗</a></h4><p class="gname">${names[g]}</p><p class="gv"><strong>${fmt(now[2], 0)}</strong><span>美元／公噸・${ymd(now[0])} 生效</span></p><p class="gchg">比${prevName(prev)} ${ymd(prev[0])} ${arrow(now[2] - prev[2], '', 0)}</p>${revNote('cpc', now[0], g, 0) ? `<p class="src">${revNote('cpc', now[0], g, 0)}</p>` : ''}<div class="gchart" data-g="${g}"></div></div>`; }).join('');
    // 以容器實際像素寬作畫，字級不被 viewBox 縮小
    all('#grades .gchart').forEach(box => {
      const g = box.dataset.g, rows = cpcRows(g), now = rows.at(-1), W = Math.max(200, box.clientWidth), H = Math.round(rem * 6.6), L = 6, R = 6, T = rem * .9, B = rem * 1.5;
      const lo = Math.min(...rows.map(r => r[2])), hi = Math.max(...rows.map(r => r[2]));
      const t0 = Date.parse(rows[0][0]), t1 = Date.parse(now[0]), x = d => L + (Date.parse(d) - t0) / (t1 - t0) * (W - L - R), y = v => T + (hi - v) / (hi - lo || 1) * (H - T - B);
      let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${g} 歷次牌價">` + `<path d="${rows.map((r, i) => (i ? 'L' : 'M') + x(r[0]).toFixed(1) + ' ' + y(r[2]).toFixed(1)).join('')}" fill="none" stroke="var(--line)" stroke-width="2"/>`;
      rows.forEach((r, i) => { s += `<circle cx="${x(r[0])}" cy="${y(r[2])}" r="${i === rows.length - 1 ? 5 : 3.5}" fill="${i === rows.length - 1 ? 'var(--warm)' : 'var(--accent)'}"><title>${ymd(r[0])}　${fmt(r[2], 0)}</title></circle>`; });
      s += `<text x="${L}" y="${H - 2}">${rows[0][0].slice(0, 4)}</text><text x="${W - R}" y="${H - 2}" text-anchor="end">${now[0].slice(0, 4)}</text></svg>`;
      box.innerHTML = s;
    });
  }
  // ── 台灣車用油價（中油主產品牌價；歷史由每次更新累積） ──
  const fuels = ['92無鉛汽油', '95無鉛汽油', '98無鉛汽油', '超級柴油'];
  const retailRows = p => (D.retail || []).filter(r => r[1] === p).sort((a, b) => a[0].localeCompare(b[0]));
  const firstRetail = (D.retail || []).map(r => r[0]).sort()[0];
  function retailChange(p) {
    const rows = retailRows(p), now = rows.at(-1), prev = rows.at(-2);
    if (!prev) return `<span class="muted">僅有一期牌價</span>`;
    return `比 ${ymd(prev[0])} ${arrow(now[2] - prev[2], ' 元', 1)}`;
  }
  const g95 = retailRows('95無鉛汽油').at(-1);
  $('#aTw').textContent = fmt(g95[2], 1);
  $('#aTwSay').innerHTML = `${retailChange('95無鉛汽油')}`;
  $('#aTwSrc').textContent = `中油自營站，${ymd(g95[0])} 生效。` + revNote('retail', g95[0], '95無鉛汽油', 1);
  $('#retail').innerHTML = fuels.map(p => { const now = retailRows(p).at(-1);
    return `<div class="fuel"><h4>${p.replace('無鉛汽油', ' 無鉛汽油')}</h4><p class="gv"><strong>${fmt(now[2], 1)}</strong><span>元／公升</span></p><p class="gchg">${retailChange(p)}</p><p class="src">${ymd(now[0])} 生效${revNote('retail', now[0], p, 1)}</p></div>`; }).join('');
  $('#retailNote').textContent = `單位為新台幣／公升。可查牌價自 ${ymd(firstRetail)} 起。`;

  // ── 美國原油庫存 ──
  const inv = D.inventory || [], invNow = inv.at(-1);
  if (invNow) {
    const diff = pct(invNow[1], invNow[4]);
    $('#stNow').textContent = fmt(invNow[1], 1);
    $('#stSay').innerHTML = `比過去五年同週平均${diff >= 0 ? '多' : '少'} ${fmt(Math.abs(diff), 1)}%` + (invNow[1] < invNow[2] ? '，<b>低於過去五年同週最低值</b>' : invNow[1] > invNow[3] ? '，<b>高於過去五年同週最高值</b>' : '');
    $('#stSrc').textContent = `EIA 每週美國商業原油庫存（不含戰略儲備），截至 ${ymd(invNow[0])} 當週。`;
  }
  function drawStock() {
    const box = $('#stock'); if (!inv.length) { box.innerHTML = '<p class="sub">庫存資料暫缺。</p>'; return; }
    const W = Math.max(300, box.clientWidth), rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const H = Math.round(W < 600 ? W * 0.7 : Math.min(340, W * 0.3)), L = rem * 2.6, R = rem * .8, T = rem * .6, B = rem * 1.8;
    const tk = ticks(Math.min(...inv.map(r => Math.min(r[1], r[2]))), Math.max(...inv.map(r => Math.max(r[1], r[3])))), lo = tk[0], hi = tk.at(-1);
    const t0 = Date.parse(inv[0][0]), t1 = Date.parse(invNow[0]), x = d => L + (Date.parse(d) - t0) / (t1 - t0) * (W - L - R), y = v => T + (hi - v) / (hi - lo) * (H - T - B);
    let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="美國商業原油庫存與過去五年同週範圍">`;
    tk.forEach(v => { s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - rem * .4}" y="${y(v) + rem * .3}" text-anchor="end">${fmt(v, 0)}</text>`; });
    s += `<polygon points="${inv.map(r => x(r[0]).toFixed(1) + ',' + y(r[3]).toFixed(1)).concat(inv.slice().reverse().map(r => x(r[0]).toFixed(1) + ',' + y(r[2]).toFixed(1))).join(' ')}" fill="var(--accent)" opacity=".18"/>`;
    s += `<path d="${inv.map((r, i) => (i ? 'L' : 'M') + x(r[0]).toFixed(1) + ' ' + y(r[4]).toFixed(1)).join('')}" fill="none" stroke="var(--text)" stroke-dasharray="6 4" stroke-width="1.6"/>`;
    s += `<path d="${inv.map((r, i) => (i ? 'L' : 'M') + x(r[0]).toFixed(1) + ' ' + y(r[1]).toFixed(1)).join('')}" fill="none" stroke="var(--wti)" stroke-width="2.8" stroke-linejoin="round"/>`;
    s += `<circle cx="${x(invNow[0])}" cy="${y(invNow[1])}" r="5" fill="var(--wti)"/>`;
    const years = [...new Set(inv.map(r => r[0].slice(0, 4)))];
    years.forEach(yr => { const first = inv.find(r => r[0].startsWith(yr)); if (first && first[0].slice(5, 7) === '01') s += `<line class="grid" x1="${x(first[0])}" x2="${x(first[0])}" y1="${T}" y2="${H - B}"/><text x="${x(first[0])}" y="${H - rem * .4}" text-anchor="middle">${yr} 年</text>`; });
    box.innerHTML = s + '</svg>';
  }

  // ── 來源與抓取狀態 ──
  // 六個來源各列一行；月均價與日價分開判讀
  const latestDay = { wti_daily: wd, wti_monthly: lastM[0], brent_daily: D.brent_last[0], us_stocks: invNow?.[0], cpc_marine: (D.marine_quotes || D.cpc).map(r => r[0]).sort().at(-1), cpc_retail: g95[0] };
  const sourceNames = { wti_daily: 'EIA｜WTI 原油現貨日價', wti_monthly: 'EIA｜WTI 原油月均價', brent_daily: 'EIA｜Brent 原油現貨日價', us_stocks: 'EIA｜美國商業原油週庫存', cpc_marine: '台灣中油｜國際線船舶燃油牌價', cpc_retail: '台灣中油｜車用汽柴油牌價' };
  const when = s => s ? s.slice(0, 16).replace('T', ' ') : '';
  $('#sources').innerHTML = Object.keys(latestDay).map(key => {
    const f = (D.fetch || {})[key] || {}, label = f.label || key, u = (D.sources || {})[label], day = latestDay[key];
    // 有錯誤＝最近一次沒抓到；沒錯誤且有成功時間＝寫出實際取得時間；兩者都沒有＝時間不明（不猜）
    const st = f.error ? `<span class="status-bad">${f.tried_at ? when(f.tried_at) + ' ' : '最近一次'}未取得，沿用${f.ok_at ? ' ' + when(f.ok_at) + ' 取得' : '前次'}的資料</span>`
      : f.ok_at ? `<span class="status-ok">${when(f.ok_at)} 取得</span>` : `<span class="status-bad">取得時間不明</span>`;
    const name = u ? `<a href="${u}" target="_blank" rel="noreferrer">${sourceNames[key]}</a>` : sourceNames[key];
    return `<li>${name}　最新資料 ${day ? ymd(day) : '—'}　${st}</li>`;
  }).join('');
  $('#built').textContent = D.checked_at ? D.checked_at.slice(0, 16).replace('T', ' ') + '（台北）' : '時間不明';
  // 導覽列標示目前區塊
  const links = all('.jump a'), io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) links.forEach(a => a.setAttribute('aria-current', a.getAttribute('href') === '#' + e.target.id)); }), { rootMargin: '-40% 0px -55% 0px' });
  all('main section[id]').forEach(s => io.observe(s));

  // ── 外觀與大字 ──
  function setTheme(t) { theme = t; document.documentElement.dataset.theme = t; store('oil-pub-theme', t); $('#theme').textContent = t === 'dark' ? '☀ 淺色' : '☾ 深色'; terrain?.update({ theme: t }); if (terrain) legend(); }
  function setSize(b) { big = b; document.documentElement.dataset.size = b ? 'large' : 'normal'; store('oil-pub-size', b ? 'large' : 'normal'); $('#size').setAttribute('aria-pressed', b); redraw(); }
  function redraw() { drawDaily(); drawSpread(); drawStock(); drawGrades(); }
  document.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.range) setRange(b.dataset.range);
    else if (b.dataset.key) { readout(b.dataset.key); const yy = +b.dataset.key.slice(0, 4); if (yy < ranges[range][0]) setRange(yy >= 2000 ? '2000' : 'all'); terrain?.update({ pick: b.dataset.key }); }
    else if (b.id === 'theme') setTheme(theme === 'dark' ? 'light' : 'dark');
    else if (b.id === 'size') setSize(!big);
  });
  $('#present').hidden = !document.fullscreenEnabled;
  $('#present').onclick = async () => { try { document.fullscreenElement ? await document.exitFullscreen() : await document.documentElement.requestFullscreen(); } catch (_) { $('#present').hidden = true; } };
  document.addEventListener('fullscreenchange', () => { $('#present').textContent = document.fullscreenElement ? '離開全螢幕' : '全螢幕'; });
  let rt = 0; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(redraw, 150); });
  document.documentElement.dataset.size = big ? 'large' : 'normal'; $('#size').setAttribute('aria-pressed', big);
  setTheme(theme); readout(pick); mountTerrain(); setRange(range); redraw();
})();
