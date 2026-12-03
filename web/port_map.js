/* 港口牌價與加油量試算，地點使用臺灣港務公司的港口代表座標。 */
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const data = JSON.parse(byId('pubData').textContent);
  const selection = window.PublicMarine;
  if (!selection) return;
  const filterBar = byId('marine-explorer').querySelector('.marine-period');
  filterBar.after(byId('port-globe').closest('.port-overview'));
  const quotes = data.marine_quotes;
  const ports = [
    {id: 'Kaohsiung', group: 'Kaohsiung', label: '高雄港', lon: 120.2569, lat: 22.6169},
    {id: 'Taichung', group: 'Taichung', label: '臺中港', lon: 120.5169, lat: 24.2900},
    {id: 'Keelung', group: 'Keelung', label: '基隆港', lon: 121.7396, lat: 25.1574},
    {id: 'Hualien', group: 'Hualien, Suao', label: '花蓮港', lon: 121.6264, lat: 23.9864},
    {id: 'Suao', group: 'Hualien, Suao', label: '蘇澳港', lon: 121.8733, lat: 24.5961}
  ].filter(p => quotes.some(row => row[1] === p.group));
  const groupLabel = Object.fromEntries(ports.map(p => [p.group, p.label]));
  groupLabel['Hualien, Suao'] = '花蓮、蘇澳港';
  const currency = new Intl.NumberFormat('zh-TW', {maximumFractionDigits: 2});
  const input = byId('bunker-quantity');
  let selectedPrice = null;
  const globe = window.OilGlobe.mount(byId('port-globe'), {
    land: JSON.parse(byId('landData').textContent), ports,
    theme: document.documentElement.dataset.theme,
    onPick(id) { selection.select({port: ports.find(p => p.id === id).group}); }
  });

  function updateCost() {
    const quantity = input.valueAsNumber;
    const cost = quantity * selectedPrice;
    byId('bunker-total').textContent = selectedPrice != null && quantity >= 0 && Number.isFinite(cost)
      ? currency.format(cost) : '—';
  }

  function update({port, grade, kind, from, to}) {
    const column = kind === 'contract' ? 4 : 3;
    const latest = new Map();
    for (const row of quotes) {
      if (row[2] !== grade || row[column] == null || (from && row[0] < from) || (to && row[0] > to)) continue;
      if (!latest.has(row[1]) || latest.get(row[1])[0] < row[0]) latest.set(row[1], row);
    }
    // 每個港口都顯示選定期間自身最近的牌價，跨港同日價差由明細另外計算。
    const values = Object.fromEntries(ports.map(p => [p.id, latest.get(p.group)?.[column]]));
    const active = ports.filter(p => p.group === port).map(p => p.id);
    globe.update({values, selected: active, focus: active.length === 1 ? active[0] : null});
    const row = latest.get(port);
    selectedPrice = row?.[column] ?? null;
    byId('quote-title').textContent = groupLabel[port];
    byId('quote-description').textContent = grade + ' · ' + (kind === 'contract' ? '合約牌價' : '現貨牌價');
    byId('quote-price').textContent = selectedPrice == null ? '—' : currency.format(selectedPrice);
    byId('quote-date').textContent = row ? row[0].replaceAll('-', '/') + ' 生效（所選期間最近一期）' : '所選期間無此報價';
    updateCost();
  }
  update(selection.getSelection());
  document.addEventListener('public-marine-change', e => update(e.detail));
  input.addEventListener('input', updateCost);
  new MutationObserver(() => globe.update({theme: document.documentElement.dataset.theme}))
    .observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});
  document.addEventListener('click', event => {
    const link = event.target.closest('[data-marine-grade]');
    if (!link) return;
    // 行情摘要及油品卡連到高雄最新現貨，不繼承先前的歷史日期窗。
    selection.select({port: 'Kaohsiung', grade: link.dataset.marineGrade, kind: 'spot', from: '', to: ''});
  });
})();
