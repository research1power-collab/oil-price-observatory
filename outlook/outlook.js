'use strict';
(() => {
  const byId = id => document.getElementById(id);
  const set = (id, value) => { byId(id).textContent = value; };
  const price = value => Number.isFinite(value)
    ? value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—';
  const money = value => Number.isFinite(value) ? price(value) + ' 美元／桶' : '—';
  const monthName = value => value.slice(0, 4) + ' 年 ' + Number(value.slice(5)) + ' 月';
  const shortDate = value => value ? value.slice(0, 10).replaceAll('-', '/') : '—';
  const twTime = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Taipei', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit',
  });
  const stamp = date => Number.isFinite(Date.parse(date)) ? twTime.format(new Date(date)).replaceAll('-', '/') : '—';
  const svgNS = 'http://www.w3.org/2000/svg';
  const svgEl = (tag, attributes) => {
    const item = document.createElementNS(svgNS, tag);
    for (const [k,v] of Object.entries(attributes)) item.setAttribute(k,String(v));
    return item;
  };
  const option = (value, text) => new Option(text, value);
  const monthCode = s => Number(s.slice(0,4)) * 12 + Number(s.slice(5,7)) - 1;
  const monthKey = code => Math.floor(code / 12) + '-' + String(code % 12 + 1).padStart(2,'0');
  const direction = d => d > 0 ? '高' : d < 0 ? '低' : '相同';
  let data, mode='issued', record, months=[], span=12, loading=false, lastAttempt=0;
  let chartRows=[], highlight=0, chartLayout=null, refreshFailed=false;
  let playTimer=null, playMonths=[], playIndex=-1;

  function applyTheme(value, persist) {
    document.documentElement.dataset.theme = value;
    byId('theme').setAttribute('aria-pressed',String(value==='dark'));
    set('theme',value==='dark' ? '☀ 淺色' : '☾ 深色');
    byId('theme').setAttribute('aria-label',value==='dark' ? '切換淺色主題' : '切換深色主題');
    if (persist) try { localStorage.setItem('oil-pub-theme',value); } catch (_) {}
  }
  applyTheme(document.documentElement.dataset.theme,false);
  byId('theme').addEventListener('click',() =>
    applyTheme(document.documentElement.dataset.theme==='dark' ? 'light':'dark',true));

  function renderStatus() {
    if (!data) return;
    const sources=data.sources;
    const sourceCheck=Date.parse(sources.checked_at);
    const overdue=!Number.isFinite(sourceCheck) || Date.now()-sourceCheck > 86400000;
    const quoteOld = Date.now()-Date.parse(sources.wti_date+'T23:59:59Z') > 7*86400000;
    const retained=data.status==='retained';
    let status='每小時自動檢查行情';
    if (quoteOld) status='最近可用行情已超過七天';
    if (overdue) status='超過一天未確認來源更新';
    if (retained) status=data.status_detail || '本次沿用上次展望';
    if (refreshFailed) status='連線中斷，顯示上次載入的展望';
    set('data-status', status);
    byId('data-status').classList.toggle('warn', Boolean(overdue||quoteOld||retained||refreshFailed));
    set('checked','來源最近檢查　'+stamp(sources.checked_at)+' 台北');
  }

  function orderedRows() {
    return mode==='issued' ? data.issued : data.backtest;
  }
  function selectedHash() {
    const params=new URLSearchParams({mode,month:record.target_month});
    if(mode==='issued') params.set('id',record.id);
    return '#'+params;
  }
  function putHash(hash) {
    history.replaceState(null,'',location.pathname+location.search+hash);
    byId('share-url').hidden=true;set('share-status','');
  }
  function fromHash() {
    const p=new URLSearchParams(location.hash.slice(1));
    const m=p.get('mode'), month=p.get('month');
    if(!['issued','backtest'].includes(m)||!/^\d{4}-\d{2}$/.test(month || '')) return false;
    const rows=m==='issued'?data.issued:data.backtest;
    if(!rows.some(r=>r.target_month===month && (m!=='issued'||!p.has('id')||p.get('id')===r.id))) return false;
    selectMode(m,month,p.get('id'));
    return true;
  }
  function saveSelection(fn) {
    return ()=>{stopPlayback();fn();putHash(selectedHash());};
  }
  function stopPlayback() {
    clearTimeout(playTimer);playTimer=null;playMonths=[];playIndex=-1;
    byId('playback').setAttribute('aria-pressed','false');
    set('playback','▶ 播放近 12 期');set('play-status','');
  }
  function pausePlayback() {
    clearTimeout(playTimer);playTimer=null;
    byId('playback').setAttribute('aria-pressed','false');
    set('playback','▶ 繼續播放');
    set('play-status','已暫停 · '+(playIndex+1)+' / '+playMonths.length);
  }
  function playFrame() {
    const month=playMonths[playIndex];
    selectMode('backtest',month);
    putHash(selectedHash());
    if(playIndex===playMonths.length-1) {
      const count=playMonths.length;
      stopPlayback();set('play-status','已播完 '+count+' 期');
      return;
    }
    byId('playback').setAttribute('aria-pressed','true');
    set('playback','Ⅱ 暫停');
    set('play-status','歷史模擬 · '+(playIndex+1)+' / '+playMonths.length);
    playTimer=setTimeout(()=>{playIndex++;playFrame();},2400);
  }
  byId('playback').addEventListener('click',()=>{
    if(playTimer!==null){pausePlayback();return;}
    if(!playMonths.length){
      playMonths=[...new Set(data.backtest.map(r=>r.target_month))].sort().slice(-12);
      playIndex=0;
    }
    playFrame();
  });
  function selectMode(next, wantedMonth, wantedId) {
    mode=next;
    const rows=orderedRows();
    months=[...new Set(rows.map(item=>item.target_month))].sort().reverse();
    const years=[...new Set(months.map(m=>m.slice(0,4)))];
    byId('year').replaceChildren(...years.map(y=>option(y,y+' 年')));
    const selected=months.includes(wantedMonth) ? wantedMonth : months[0];
    byId('year').value=selected.slice(0,4);
    for (const value of ['issued','backtest']) byId('mode-'+value).setAttribute('aria-pressed',String(value===mode));
    selectYear(selected,wantedId);
  }
  function selectYear(wantedMonth,wantedId) {
    const candidates=months.filter(m=>m.startsWith(byId('year').value+'-'));
    byId('month').replaceChildren(...candidates.map(m=>option(m,Number(m.slice(5))+' 月')));
    byId('month').value=candidates.includes(wantedMonth) ? wantedMonth : candidates[0];
    selectMonth(wantedId);
  }
  function selectMonth(wantedId) {
    const rows=orderedRows().filter(r=>r.target_month===byId('month').value);
    if (mode==='issued') rows.sort((a,b)=>Date.parse(b.issued_at)-Date.parse(a.issued_at));
    byId('issue-part').hidden=mode!=='issued' || rows.length<2;
    if (mode==='issued') {
      byId('issue').replaceChildren(...rows.map(r=>option(r.id, stamp(r.issued_at)+' 台北')));
      record=rows.find(r=>r.id===wantedId)||rows[0];
      byId('issue').value=record.id;
    } else { record=rows[0]; }
    paintRecord(true);
  }
  function paintRecord(animate) {
    const r=record, issued=mode==='issued';
    const actual=data.actuals[r.target_month] ?? r.actual;
    const reference=r.reference_month??r.training_through;
    const refPrice=r.reference_price??data.actuals[reference];
    set('target-label',monthName(r.target_month)+'平均價');
    set('record-kind',!issued ? '歷史模擬' : r.id===data.latest.id ? '最新已發展望' : '已發展望存檔');
    set('spot-value',price(r.spot)); set('xgb-value',price(r.xgb));
    set('spot-note','沿用 '+shortDate(r.wti_date)+' 的 WTI 現貨價');
    const gap=r.xgb-r.spot;
    if(Number.isFinite(actual)) {
      const deviation=r.xgb-actual;
      set('xgb-note',Math.abs(deviation)<.005 ? '與實際月均價相同' : '實際 '+price(actual)+'，模型'+(deviation>0?'高估':'低估')+' '+price(Math.abs(deviation))+' 美元／桶');
    } else {
      set('xgb-note',Math.abs(gap)<.005 ? '與現貨基準相同' : '較現貨基準'+direction(gap)+' '+price(Math.abs(gap))+' 美元／桶');
    }
    const hasBand=Number.isFinite(r.low)&&Number.isFinite(r.high);
    set('range-value',hasBand ? price(r.low)+'–'+price(r.high) : '—');
    set('range-note',hasBand ? '依過去 '+r.calibration_n+' 期基準誤差的第 80 百分位估算' : '累積足夠的逐期誤差後提供');
    const label=issued ? '發布時間':'模擬形成日';
    set('date-term',label);set('record-date',issued ? stamp(r.issued_at)+' 台北' : shortDate(r.origin_date));
    set('wti-date',shortDate(r.wti_date));
    byId('brent-fact').hidden=!r.brent_date;
    set('brent-date',shortDate(r.brent_date));
    set('outcome',Number.isFinite(actual) ? money(actual) : '尚待公布');
    const known=Number.isFinite(actual), comparison=known ? actual : refPrice;
    const difference=r.spot-comparison;
    set('insight-value',Number.isFinite(difference)?(difference>0?'+':'')+price(difference):'—');
    const compared=known?'該月實際均價':reference?monthName(reference)+'已公布均價':'當時最近月均價';
    set('insight-note', Number.isFinite(difference)
      ? (Math.abs(difference)<.005 ? '現貨基準與'+compared+'相同。' : '現貨基準比'+compared+'（'+price(comparison)+'）'+direction(difference)+' '+price(Math.abs(difference))+' 美元／桶。')
      : '目前尚無可比較的月均價。');
    const s=data.scores;
    set('sample',monthName(s.start)+'至 '+monthName(s.end)+'，共 '+s.n+' 個月的歷史模擬。');
    set('spot-score',price(s.spot_mae));set('xgb-score',price(s.xgb_mae));
    chartRows=[];
    paintChart(animate);
  }

  function paintChart(animate=false) {
    if (!data || !record) return;
    const r=record, last=monthCode(r.target_month);
    const until=r.reference_month||r.training_through;
    const selectedActual=data.actuals[r.target_month]??r.actual;
    const previous=chartRows[highlight]?.month;
    chartRows=Array.from({length:span},(_,i)=>{
      const month=monthKey(last-span+i+1);
      const isTarget=month===r.target_month;
      const actual=isTarget ? selectedActual : month<=until ? data.actuals[month] : undefined;
      return {month, actual, spot:isTarget?r.spot:null, xgb:isTarget?r.xgb:null};
    });
    highlight=chartRows.findIndex(row=>row.month===previous);
    if (highlight<0) highlight=span-1;
    const svg=byId('chart');
    const width=Math.max(230,svg.clientWidth), height=Math.max(180,svg.clientHeight);
    svg.setAttribute('viewBox','0 0 '+width+' '+height);
    svg.replaceChildren();
    const add=(type,attrs,text) => {const el=svgEl(type,attrs); if(text!==undefined) el.textContent=text; svg.append(el); return el;};
    const values=[r.spot,r.xgb,r.low,r.high,...chartRows.map(c=>c.actual)].filter(Number.isFinite);
    const min=Math.min(...values), max=Math.max(...values);
    const raw=Math.max(max-min,2)/4, power=10**Math.floor(Math.log10(raw));
    const step=[1,2,2.5,5,10].map(n=>n*power).find(s=>s>=raw);
    const ymin=Math.floor((min-.15*step)/step)*step, ymax=Math.ceil((max+.15*step)/step)*step;
    const left=width<400?36:43,right=width<400?22:28,top=16,bottom=height-30;
    const x=i=>left+(width-left-right)*i/(span-1);
    const y=v=>bottom-(v-ymin)/(ymax-ymin)*(bottom-top);
    const targetX=x(span-1), bandWidth=Math.max(10,Math.min(28,(x(1)-x(0))*.78));
    add('rect',{x:targetX-bandWidth*.77,y:top,width:bandWidth*1.54,height:bottom-top,class:'target',rx:2});
    for(let tick=ymin;tick<=ymax+step*.01;tick+=step) {
      add('line',{x1:left,x2:targetX+bandWidth*.5,y1:y(tick),y2:y(tick),class:'grid'});
      add('text',{x:left-7,y:y(tick)+4,'text-anchor':'end'},String(Math.round(tick*100)/100));
    }
    const labelCount=width<420?3:width<630?5:7;
    const labelIndices=new Set(Array.from({length:Math.min(labelCount,span)},(_,i)=>Math.round(i*(span-1)/(Math.min(labelCount,span)-1))));
    for (const i of labelIndices) {
      const month=chartRows[i].month;
      add('text',{x:x(i),y:height-6,'text-anchor':i===span-1?'end':'middle'},month.slice(2,4)+'/'+month.slice(5));
    }
    let path='', active=false, prevIdx=-1;
    chartRows.slice(0,-1).forEach((c,i)=>{
      if(!Number.isFinite(c.actual)){active=false;return;}
      path+=(active?' L':' M')+x(i)+' '+y(c.actual);active=true;prevIdx=i;
    });
    if(path) add('path',{d:path,class:'line'+(animate?' draw':''),pathLength:1});
    if(prevIdx>=0) add('line',{x1:x(prevIdx),y1:y(chartRows[prevIdx].actual),x2:targetX,y2:y(r.spot),class:'projection'});
    if(Number.isFinite(r.low)&&Number.isFinite(r.high)) add('rect',{x:targetX-bandWidth/2,y:y(r.high),width:bandWidth,height:Math.max(1,y(r.low)-y(r.high)),class:'band',rx:2});
    chartRows.forEach((c,i)=>{
      if(Number.isFinite(c.actual)) add('circle',{cx:x(i),cy:y(c.actual),r:i===span-1?4.5:span>12?1.9:2.65,class:'dot'});
    });
    add('circle',{cx:targetX,cy:y(r.spot),r:5.2,class:'forecast'});
    const cy=y(r.xgb), off=Math.abs(cy-y(r.spot))<10 ? 6:0, dx=targetX+off;
    add('path',{d:'M '+dx+' '+(cy-5.4)+' l 5.4 5.4 -5.4 5.4 -5.4 -5.4 Z',class:'model'});
    const cursor=add('line',{y1:top,y2:bottom,class:'cursor'});
    const cellWidth=x(1)-x(0);
    chartRows.forEach((row,i)=>{
      const hit=add('rect',{x:Math.max(0,x(i)-cellWidth/2),y:top,width:cellWidth,height:bottom-top,class:'hit','aria-hidden':'true'});
      hit.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse') inspect(i);});
      hit.addEventListener('click',()=>{stopPlayback();inspect(i);});
    });
    chartLayout={x,cursor,svg};
    inspect(highlight);
    const body=byId('chart-table');body.replaceChildren();
    for(const row of chartRows.slice().reverse()){
      const tr=document.createElement('tr');
      [row.month,price(row.actual),price(row.spot),price(row.xgb)].forEach((value,i)=>{
        const cell=document.createElement(i?'td':'th');if(!i) cell.scope='row';cell.textContent=value;tr.append(cell);
      });
      body.append(tr);
    }
  }
  function inspect(index) {
    highlight=index;
    const row=chartRows[index];if(!row || !chartLayout) return;
    chartLayout.cursor.setAttribute('x1',chartLayout.x(index));chartLayout.cursor.setAttribute('x2',chartLayout.x(index));
    const parts=[row.month];
    if (Number.isFinite(row.actual)) parts.push('實績 '+price(row.actual));
    if (Number.isFinite(row.spot)) parts.push('現貨基準 '+price(row.spot),'XGBoost '+price(row.xgb));
    if(parts.length===1) parts.push('發布時尚無月均價');
    set('chart-detail',parts.join('　'));
  }
  byId('chart').addEventListener('keydown',event=>{
    const next={ArrowLeft:Math.max(0,highlight-1),ArrowRight:Math.min(span-1,highlight+1),Home:0,End:span-1};
    if(Object.hasOwn(next,event.key)){ event.preventDefault(); stopPlayback();inspect(next[event.key]); }
  });
  for(const period of [6,12,24]) {
    byId('window-'+period).setAttribute('aria-pressed',String(period===span));
    byId('window-'+period).addEventListener('click',()=>{
      stopPlayback();
      span=period;
      for(const val of [6,12,24]) byId('window-'+val).setAttribute('aria-pressed',String(val===period));
      paintChart(true);
    });
  }
  byId('mode-issued').addEventListener('click',saveSelection(()=>selectMode('issued',byId('month').value)));
  byId('mode-backtest').addEventListener('click',saveSelection(()=>selectMode('backtest',byId('month').value)));
  byId('year').addEventListener('change',saveSelection(()=>selectYear(byId('year').value+'-'+byId('month').value.slice(5))));
  byId('month').addEventListener('change',saveSelection(()=>selectMonth(null)));
  byId('issue').addEventListener('change',saveSelection(()=>selectMonth(byId('issue').value)));
  byId('latest').addEventListener('click',()=>{stopPlayback();putHash('');selectMode('issued',data.latest.target_month,data.latest.id);});
  byId('share').addEventListener('click',async()=>{
    const url=new URL(location.href);url.hash=selectedHash();
    try {
      await navigator.clipboard.writeText(url.href);
      set('share-status','已複製');byId('share-url').hidden=true;
    } catch (_) {
      const field=byId('share-url');field.value=url.href;field.hidden=false;
      field.focus();field.select();set('share-status','可複製選取的網址');
    }
  });
  window.addEventListener('hashchange',()=>{
    stopPlayback();
    if(data&&!fromHash()) selectMode('issued',data.latest.target_month,data.latest.id);
  });

  function validate(batch) {
    if(batch?.schema_version!==1 || !batch.latest || !batch.sources || !batch.actuals ||
       !batch.scores?.n || !Array.isArray(batch.issued) || !Array.isArray(batch.backtest) ||
       !batch.issued.some(r=>r.id===batch.latest.id) || !batch.backtest.length) throw Error('invalid forecast');
    for(const r of [...batch.issued,...batch.backtest]) {
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(r.target_month) ||
         !Number.isFinite(r.spot) || !Number.isFinite(r.xgb)) throw Error('invalid observation');
    }
  }
  async function refresh() {
    if(loading) return;
    loading=true;lastAttempt=Date.now();
    const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),18000);
    try {
      const response=await fetch('../state/forecast.json',{cache:'no-cache',signal:controller.signal});
      if(!response.ok) throw Error('forecast unavailable');
      const batch=await response.json();validate(batch);
      const followLatest=!record || (mode==='issued' && record.id===data?.latest.id);
      const changed=!data || batch.updated_at!==data.updated_at || batch.latest.id!==data.latest.id ||
          batch.issued.length!==data.issued.length || batch.sources.checked_at!==data.sources.checked_at;
      data=batch;refreshFailed=false;byId('error').hidden=true;byId('app').hidden=false;
      renderStatus();
      if(changed && !fromHash()) selectMode(followLatest?'issued':mode,followLatest?data.latest.target_month:record.target_month,followLatest?data.latest.id:record.id);
    } catch (_) {
      refreshFailed=true;
      byId('error').hidden=false;
      set('error-message',data?'更新未完成，可繼續查閱已載入的展望。':'暫時無法取得展望，請稍後再試。');
      if(data) renderStatus();
      else {set('data-status','展望尚未載入');byId('data-status').classList.add('warn');}
    } finally { clearTimeout(timeout);loading=false; }
  }
  byId('retry').addEventListener('click',refresh);
  window.addEventListener('online',refresh);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden && playTimer!==null) pausePlayback();
    if(!document.hidden){renderStatus();if(Date.now()-lastAttempt>60000) refresh();}
  });
  setInterval(()=>{if(!document.hidden){renderStatus();refresh();}},300000);
  let chartWidth=0;
  const observer=new ResizeObserver(entries=>{
    const width=Math.round(entries[0].contentRect.width);
    if(width && width!==chartWidth){chartWidth=width;paintChart();}
  });
  observer.observe(byId('chart'));
  refresh();
})();
