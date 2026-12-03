import argparse, csv, hashlib, io, json, math, os, re, sys, time, datetime as dt
from pathlib import Path
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / 'state'; RAW = STATE / 'raw'
TPE = ZoneInfo('Asia/Taipei')
UA = {'User-Agent': 'oil-observatory-public/1.1 (public market data)'}
EIA = 'https://www.eia.gov/dnav/pet/hist_xls/'
SOURCES = {
    'wti_daily':   {'url': EIA + 'RWTCd.xls', 'file': 'RWTCd.xls', 'code': 'RWTC', 'freq': 'Daily', 'unit': 'Dollars per Barrel', 'min_rows': 5000,
                    'label': 'EIA 西德州現貨日價 RWTC', 'page': 'https://www.eia.gov/dnav/pet/hist/rwtcd.htm'},
    'wti_monthly': {'url': EIA + 'RWTCm.xls', 'file': 'RWTCm.xls', 'code': 'RWTC', 'freq': 'Monthly', 'unit': 'Dollars per Barrel', 'min_rows': 400,
                    'label': 'EIA 西德州現貨月均價 RWTC', 'page': 'https://www.eia.gov/dnav/pet/hist/rwtcm.htm'},
    'brent_daily': {'url': EIA + 'RBRTEd.xls', 'file': 'RBRTEd.xls', 'code': 'RBRTE', 'freq': 'Daily', 'unit': 'Dollars per Barrel', 'min_rows': 5000,
                    'label': 'EIA 布蘭特現貨日價 RBRTE', 'page': 'https://www.eia.gov/dnav/pet/hist/rbrted.htm'},
    'us_stocks':   {'url': EIA + 'WCESTUS1w.xls', 'file': 'WCESTUS1w.xls', 'code': 'WCESTUS1', 'freq': 'Weekly', 'unit': 'Thousand Barrels', 'min_rows': 1000,
                    'label': 'EIA 美國商業原油庫存 WCESTUS1', 'page': 'https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=WCESTUS1&f=W'},
    'cpc_marine':  {'url': 'https://vipmbr.cpc.com.tw/opendata/marinefuellistprice_international', 'file': 'cpc_marine.json',
                    'label': '中油國際線海運燃油牌價', 'page': 'https://data.gov.tw/dataset/25578'},
    'cpc_retail':  {'url': 'https://vipmbr.cpc.com.tw/openData/MainProdListPrice', 'file': 'cpc_retail.json',
                    'label': '中油主產品牌價', 'page': 'https://data.gov.tw/dataset/6339'},
}
MARINE = {'113F 6118100': 'MF-180', '113F 6119000': 'MF-380', '113F 5100700': 'MGO'}
MARINE_PORTS = {'Kaohsiung', 'Taichung', 'Keelung', 'Hualien, Suao'}
RETAIL = ['92無鉛汽油', '95無鉛汽油', '98無鉛汽油', '超級柴油']
PUBLIC_FAIL = '本次未取得'          # 公開頁面只寫這句，不帶原始錯誤
GAPS = {'Daily': (1, 21, 3), 'Weekly': (7, 35, 7), 'Monthly': (28, 31, 31)}   # 相鄰觀測日數：最短、最長、中位數上限（依 2026-12 實檔：日 1–14、週 7–28、月 28–31）


def get(url):
    for attempt in range(3):
        try:
            with urlopen(Request(url, headers=UA), timeout=60) as r:
                body = r.read(20_000_001)
            if len(body) > 20_000_000:
                raise ValueError('回應過大')
            return body
        except Exception:
            if attempt == 2:
                raise
            time.sleep(3 * 2 ** attempt)


def eia_series(raw, spec, today):
    book = pd.read_excel(io.BytesIO(raw), sheet_name=None, header=None, engine='xlrd')
    if set(book) != {'Contents', 'Data 1'}:
        raise ValueError('EIA 活頁簿結構不符')
    toc, f = book['Contents'], book['Data 1']
    freq = [str(toc.iat[i, 4]).strip() for i in range(len(toc)) if toc.shape[1] > 4 and str(toc.iat[i, 1]).strip() == 'Data 1']
    if freq != [spec['freq']]:
        raise ValueError(f"EIA 頻率不符：應為 {spec['freq']}，檔案標示 {freq}")
    if f.iat[1, 1] != spec['code'] or spec['unit'] not in str(f.iat[2, 1]):
        raise ValueError(f"EIA 序列或單位不符：{f.iat[1, 1]} {f.iat[2, 1]}")
    d = f.iloc[3:, :2].dropna()
    s = pd.Series(pd.to_numeric(d.iloc[:, 1], errors='raise').values, index=pd.to_datetime(d.iloc[:, 0], errors='raise')).sort_index()
    lo, hi = (100_000, 1_000_000) if spec['code'] == 'WCESTUS1' else (-100, 500)  # WTI 2020-04-20 曾為負值，屬真實資料
    if s.index.duplicated().any() or len(s) < spec['min_rows'] or not s.map(math.isfinite).all() or s.min() < lo or s.max() > hi:
        raise ValueError('EIA 資料列數、重複或數值異常')
    gaps = s.index.to_series().diff().dt.days.dropna()
    g0, g1, gm = GAPS[spec['freq']]
    if gaps.min() < g0 or gaps.max() > g1 or gaps.median() > gm:
        raise ValueError(f"EIA 日期間隔不符 {spec['freq']}：{int(gaps.min())}–{int(gaps.max())} 天")
    if s.index[-1].date() > today:
        raise ValueError('EIA 最新日期晚於今天')
    if spec['freq'] == 'Monthly':
        months = s.index.to_period('M')
        if months.duplicated().any():
            raise ValueError('EIA 月檔月份重複')
        if months[-1] >= pd.Period(today, 'M'):
            raise ValueError('EIA 月檔含尚未結束的月份')
    return s


def check_monthly_against_daily(monthly, daily):
    """月均價須與日價的同月平均相符（最近 24 個有日價的月份，差距 0.5 美元內）。"""
    dm = daily.groupby(daily.index.to_period('M')).mean()
    common = [p for p in monthly.index.to_period('M') if p in dm.index][-24:]
    if len(common) < 12:
        raise ValueError('月檔與日檔重疊月份不足，無法互相核對')
    mm = pd.Series(monthly.values, index=monthly.index.to_period('M'))
    worst = max(abs(mm[p] - dm[p]) for p in common)
    if worst > 0.5:
        raise ValueError(f'月均價與日價月平均不符，最大差 {worst:.2f}')


def marine_ports(raw):
    rows = []
    seen = set()
    for r in json.loads(raw.decode('utf-8-sig')):
        port = r.get('Port')
        if port not in MARINE_PORTS or r.get('Codenumber') not in MARINE:
            continue
        grade = MARINE[r['Codenumber']]
        if (port, grade) in seen:
            raise ValueError('船燃港區與油品重複')
        seen.add((port, grade))
        if r.get('Unit') != 'USD/MT':
            raise ValueError('船燃單位不符')
        day = str(r.get('牌價生效日期', '')).strip()
        if not re.fullmatch(r'\d{8}', day):
            raise ValueError('船燃生效日須為西元八碼')
        d = dt.datetime.strptime(day, '%Y%m%d').date().isoformat()
        spot = float(r['Spot']); con = None if r.get('Contract') in (None, '') else float(r['Contract'])
        if not 100 < spot < 5000:
            raise ValueError('船燃現貨價超出合理範圍')
        if con is not None and not 100 < con < 5000:
            raise ValueError('船燃合約價超出合理範圍')
        rows.append({'date': d, 'port': port, 'grade': grade, 'spot': spot, 'contract': con})
    if {g for p, g in seen if p == 'Kaohsiung'} != set(MARINE.values()):
        raise ValueError('船燃三個油品不齊或重複')
    return rows


def cpc_marine(raw):
    """保留既有高雄三油品介面。"""
    return [{k: v for k, v in r.items() if k != 'port'}
            for r in marine_ports(raw) if r['port'] == 'Kaohsiung']


def roc(s):
    s = str(s or '').strip()
    if not re.fullmatch(r'\d{7}', s):
        return None
    return dt.date(int(s[:3]) + 1911, int(s[3:5]), int(s[5:])).isoformat()   # 不存在的日期會丟 ValueError


def cpc_retail(raw):
    rows = []
    for r in json.loads(raw.decode('utf-8-sig')):
        name = str(r.get('產品名稱', '')).strip()
        if name not in RETAIL or str(r.get('交貨地點', '')).strip() != '中油自營站':
            continue
        if re.sub(r'\s', '', str(r.get('計價單位', ''))) != '元/公升':
            raise ValueError('車用油價計價單位不是「元/公升」')
        price, day = float(r['參考牌價_金額']), roc(r.get('牌價生效日期'))
        if not day or not 10 < price < 80:
            raise ValueError('車用油價日期或金額異常')
        rows.append({'date': day, 'product': name, 'price': price})
    if sorted(r['product'] for r in rows) != sorted(RETAIL):
        raise ValueError('車用油品不齊或重複')
    return rows


def parse_source(name, raw, today):
    if name == 'cpc_marine':
        return marine_ports(raw)
    if name == 'cpc_retail':
        return cpc_retail(raw)
    return eia_series(raw, SOURCES[name], today)


def validate(name, raw, today, parsed):
    s = parse_source(name, raw, today)
    if name == 'wti_monthly':
        check_monthly_against_daily(s, parsed['wti_daily'])
    return s


def content_dates(name, series):
    if name == 'cpc_marine':
        return {(r['port'], r['grade']): r['date'] for r in series}
    if name == 'cpc_retail':
        return {r['product']: r['date'] for r in series}
    return {name: series.index[-1].date().isoformat()}


def check_against_cache(name, incoming, cached_bytes, today):
    try:
        stored = parse_source(name, cached_bytes, today)
    except Exception:
        # 已驗證的新公告可修復無法解析或不符該來源規格的舊檔。
        return
    previous = content_dates(name, stored)
    current = content_dates(name, incoming)
    if any(current[key] < previous[key] for key in current.keys() & previous.keys()):
        raise ValueError('新取得的公告早於已保存的報價日期')


def write_atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + '.tmp')
    tmp.write_bytes(data)
    os.replace(tmp, path)


def num(v):
    return None if v in (None, '') else round(float(v), 4)


def merge_history(path, header, rows, key, values, now, legacy):
    """只增不改。新鍵追加；同鍵同值不動；同鍵異值追加修訂列。回傳全部列（檔案順序）。"""
    old, fields = [], []
    if path.exists():
        with open(path, encoding='utf-8-sig', newline='') as f:
            rd = csv.DictReader(f)
            old = [legacy(dict(r)) for r in rd]; fields = rd.fieldnames or []
    latest = {}
    for r in old:
        latest[key(r)] = r
    added = []
    for r in rows:
        r = {k: ('' if v is None else str(v)) for k, v in r.items()}
        prev = latest.get(key(r))
        if prev is not None and values(prev) == values(r):
            continue
        r.update(source='api', observed_at=now)
        added.append(r); latest[key(r)] = r
    if added or fields != header:   # 有新列，或舊檔欄位是 v1.0 格式，就整份重寫（舊列內容不變）
        buf = io.StringIO()
        w = csv.DictWriter(buf, fieldnames=header, extrasaction='ignore', lineterminator='\n')
        w.writeheader()
        for r in old + added:
            w.writerow({k: r.get(k, '') for k in header})
        write_atomic(path, buf.getvalue().encode('utf-8'))
    return old + added


def effective(rows, key, value):
    """每個鍵取檔案中最後一列為現行值；有多個不同值者列為修訂。"""
    cur, changes = {}, {}
    for r in rows:
        k, v = key(r), value(r); cur[k] = r
        ch = changes.setdefault(k, [])
        if not ch or ch[-1][0] != v:          # 只記錄這個值真正改變的列（合約價等其他欄位變動不算）
            ch.append((v, r.get('observed_at', '')))
    revs = [[k[0], k[1], ch[-2][0], ch[-1][0], ch[-1][1][:16]] for k, ch in changes.items() if len(ch) > 1]
    return cur, sorted(revs)


def main():
    ap = argparse.ArgumentParser()
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument('--offline', action='store_true')
    mode.add_argument('--forecast-sources-only', action='store_true', help='只向 EIA 查詢 WTI 日價、月價與 Brent 日價')
    a = ap.parse_args()
    fetch_names = {'wti_daily', 'wti_monthly', 'brent_daily'} if a.forecast_sources_only else set(SOURCES)
    nowdt = dt.datetime.now(TPE); now = nowdt.isoformat(timespec='seconds'); today = nowdt.date()
    logp = STATE / 'fetch_log.json'
    log = json.loads(logp.read_text(encoding='utf-8')) if logp.exists() else {}
    parsed, problems = {}, []
    for name, spec in SOURCES.items():
        entry = log.setdefault(name, {})
        path = RAW / spec['file']
        if not a.offline and name in fetch_names:
            entry['tried_at'] = now
            try:
                body = get(spec['url'])
                incoming = validate(name, body, today, parsed)
                previous_bytes = path.read_bytes() if path.exists() else None
                if previous_bytes != body:
                    if previous_bytes is not None:
                        check_against_cache(name, incoming, previous_bytes, today)
                    write_atomic(path, body)
                entry.update(ok_at=now, sha256=hashlib.sha256(body).hexdigest(), error='')
                parsed[name] = incoming
                continue
            except Exception as e:
                entry['error'] = PUBLIC_FAIL
                problems.append(f'{name} 抓取失敗，沿用上次原檔（{type(e).__name__}）。')
        if not path.exists():
            print(f'致命：{name} 從未成功取得，停止。', file=sys.stderr)
            logp.write_text(json.dumps(log, ensure_ascii=False, indent=1), encoding='utf-8')
            return 2
        try:
            parsed[name] = validate(name, path.read_bytes(), today, parsed)
        except Exception as e:
            print(f'致命：{name} 已存原檔也驗證不過（{type(e).__name__}: {e}），停止。', file=sys.stderr)
            logp.write_text(json.dumps(log, ensure_ascii=False, indent=1), encoding='utf-8')
            return 2
    logp.write_text(json.dumps(log, ensure_ascii=False, indent=1), encoding='utf-8')

    r2 = lambda x: None if x is None or pd.isna(x) else round(float(x), 2)
    wti, brent, mon, stocks = parsed['wti_daily'], parsed['brent_daily'], parsed['wti_monthly'], parsed['us_stocks']
    start = max(wti.index[-1], brent.index[-1]) - pd.Timedelta(days=800)
    market_days = wti.index.union(brent.index).sort_values()
    daily = [[d.strftime('%Y-%m-%d'), r2(wti.get(d)), r2(brent.get(d))]
             for d in market_days[market_days >= start]]
    monthly = [[d.strftime('%Y-%m'), r2(v)] for d, v in mon.items()]
    # 美國商業原油庫存：近 104 週，每週附過去五年同一 ISO 週的最小、最大、平均（百萬桶）
    iso = pd.DataFrame({'v': stocks.values / 1000}, index=stocks.index)
    iso['y'] = [d.isocalendar()[0] for d in iso.index]; iso['w'] = [d.isocalendar()[1] for d in iso.index]
    inv = []
    for d, row in iso[iso.index >= stocks.index[-1] - pd.Timedelta(weeks=103)].iterrows():
        band = iso[(iso.w == row.w) & (iso.y >= row.y - 5) & (iso.y <= row.y - 1)].v
        if len(band) < 5:
            continue
        inv.append([d.strftime('%Y-%m-%d'), round(row.v, 1), round(band.min(), 1), round(band.max(), 1), round(band.mean(), 1)])

    seed = ROOT / 'seed' / 'cpc_marine_archive.csv'
    mhist_path = STATE / 'cpc_marine_history.csv'
    if not mhist_path.exists():
        mhist_path.write_bytes(seed.read_bytes())
    def mlegacy(r):   # v1.0 舊檔沒有 source 欄：有典藏網址的是網頁典藏，其餘為開放資料
        r.setdefault('source', 'archive' if r.get('archive_url') else 'api'); r.setdefault('observed_at', ''); return r
    def rlegacy(r):
        r.setdefault('source', 'api'); r.setdefault('observed_at', ''); return r
    mk = lambda r: (r['date'], r['grade']); mv = lambda r: (num(r['spot']), num(r.get('contract')))
    port_rows = parsed['cpc_marine']
    marine_observed = log['cpc_marine'].get('ok_at') or ''
    mrows = merge_history(mhist_path, ['date', 'grade', 'spot', 'contract', 'source', 'observed_at', 'archive_url'],
                          [r for r in port_rows if r['port'] == 'Kaohsiung'], mk, mv, marine_observed, mlegacy)
    pk = lambda r: (r['date'], r['port'], r['grade'])
    prows = merge_history(STATE / 'cpc_marine_ports_history.csv',
                          ['date', 'port', 'grade', 'spot', 'contract', 'source', 'observed_at'],
                          [r for r in port_rows if r['port'] != 'Kaohsiung'], pk, mv, marine_observed, rlegacy)
    # 歷史追加保留每次公告；同鍵比價只取最後一筆，並依油品自身的生效日期配對。
    pcur = {pk(r): r for r in prows}
    rk = lambda r: (r['date'], r['product']); rv = lambda r: num(r['price'])
    rrows = merge_history(STATE / 'cpc_retail_history.csv', ['date', 'product', 'price', 'source', 'observed_at'],
                          parsed['cpc_retail'], rk, rv, log['cpc_retail'].get('ok_at') or '', rlegacy)
    mcur, mrev = effective(mrows, mk, lambda r: num(r['spot']))
    rcur, rrev = effective(rrows, rk, rv)

    def pub(name):
        e = log.get(name, {})
        return {'label': SOURCES[name]['label'], 'ok_at': e.get('ok_at', ''), 'tried_at': e.get('tried_at', ''),
                'error': PUBLIC_FAIL if e.get('error') else ''}
    out = {
        'built_by': 'fetch_public.py v1.1',
        # 離線重整沒有實際連線，檢查時間沿用最近一次真正嘗試抓取的時間
        'checked_at': now if not a.offline else (max((e.get('tried_at', '') for e in log.values()), default='')
                                                 or max((e.get('ok_at', '') for e in log.values()), default='')),
        'wti_last': [wti.index[-1].strftime('%Y-%m-%d'), r2(wti.iloc[-1])],
        'brent_last': [brent.index[-1].strftime('%Y-%m-%d'), r2(brent.iloc[-1])],
        'daily': daily, 'monthly': monthly, 'inventory': inv,
        'cpc': sorted([[d, g, float(r['spot']), r['source']] for (d, g), r in mcur.items()]),
        'marine_quotes': sorted(
            [[d, 'Kaohsiung', g, num(r['spot']), num(r.get('contract')), r['source']]
             for (d, g), r in mcur.items()] +
            [[d, p, g, num(r['spot']), num(r.get('contract')), r['source']]
             for (d, p, g), r in pcur.items()]),
        'retail': sorted([[d, p, float(r['price']), r['source']] for (d, p), r in rcur.items()]),
        'revisions': {'cpc': mrev, 'retail': rrev},
        'sources': {s['label']: s['page'] for s in SOURCES.values()},
        'fetch': {k: pub(k) for k in SOURCES},
    }
    write_atomic(STATE / 'public_data.json', json.dumps(out, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode('utf-8'))
    for p in problems:
        print('警告：' + p)
    print(f"完成：WTI {out['wti_last']}、Brent {out['brent_last']}、庫存 {inv[-1][0] if inv else '—'}、船燃 {len(out['cpc'])} 筆、車用 {len(out['retail'])} 筆、修訂 {len(mrev) + len(rrev)} 筆")
    return 0


if __name__ == '__main__':
    sys.exit(main())
