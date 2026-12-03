import json, re, sys, os
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]; WEB = ROOT / 'web'
args = sys.argv[1:]
site = None
if '--site' in args:
    i = args.index('--site'); site = Path(args[i + 1]); del args[i:i + 2]
out = Path(args[0]) if args else ROOT / 'index.html'
src = json.loads((ROOT / 'state' / 'public_data.json').read_text(encoding='utf-8'))
keep = ['checked_at', 'wti_last', 'brent_last', 'daily', 'monthly', 'inventory', 'cpc', 'retail', 'revisions', 'sources', 'fetch']
data = {k: src[k] for k in keep}
data['marine_quotes'] = src.get('marine_quotes', [[day, 'Kaohsiung', grade, spot, None, source] for day, grade, spot, source in data['cpc']])
# 抓取狀態只能是空白或「本次未取得」，原始錯誤訊息（可能含本機路徑）不得進公開頁
for k, v in data['fetch'].items():
    if set(v) - {'label', 'ok_at', 'tried_at', 'error'} or v.get('error') not in ('', '本次未取得'):
        sys.exit(f'抓取狀態含非公開欄位或錯誤細節：{k}')
blob = json.dumps(data, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
bad = [w for w in ['model', 'forecast', 'prediction', 'case', 'curve', 'licensed', 'rmse', 'replay', '研討會', '簡報']
       if ('"' + w) in blob.lower() or w in ('研討會', '簡報') and w in blob]
if bad:
    sys.exit(f'公開資料版不可含模型或研討會內容：{bad}')
env = {'STYLE': 'style.css', 'THREE': 'three.min.js', 'TERRAIN': 'terrain.js', 'APP': 'app.js', 'LICENSE': 'THREE-LICENSE.txt',
       'MARKET_FILTERS': 'market_filters.js', 'MARINE_FILTERS': 'marine_filters.js',
       'GLOBE': 'globe.js', 'PORT_MAP': 'port_map.js', 'LAND': 'land.geojson'}
env = {k: (WEB / v).read_text(encoding='utf-8') for k, v in env.items()}
for style in ['market_filters.css', 'marine_filters.css']:
    env['STYLE'] += '\n' + (WEB / style).read_text(encoding='utf-8')
env['DATA'] = blob.replace('<', '\\u003c')
tpl = (WEB / 'index.html').read_text(encoding='utf-8')
for k in env:
    if tpl.count('@@' + k + '@@') != 1:
        sys.exit('範本記號錯誤 ' + k)
html = re.sub(r'@@([A-Z_]+)@@', lambda m: env[m.group(1)], tpl).encode('utf-8')
for target in [out] + ([site / 'index.html'] if site else []):
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix('.tmp'); tmp.write_bytes(html); os.replace(tmp, target)
if site:
    (site / 'THREE-LICENSE.txt').write_bytes((WEB / 'THREE-LICENSE.txt').read_bytes())
    forecast_path = ROOT / 'state' / 'forecast.json'
    forecast_bytes = forecast_path.read_bytes()
    forecast = json.loads(forecast_bytes)
    latest = forecast.get('latest') or {}
    if (forecast.get('schema_version') != 1 or not latest.get('id')
            or latest not in forecast.get('issued', []) or not forecast.get('backtest')):
        sys.exit('次月展望缺少已發報的預測或歷史檢驗，停止發布')
    (site / 'state').mkdir(exist_ok=True)
    (site / 'state' / 'forecast.json').write_bytes(forecast_bytes)
    (site / 'outlook').mkdir(exist_ok=True)
    for asset in ('index.html', 'outlook.js', 'outlook.css'):
        (site / 'outlook' / asset).write_bytes((ROOT / 'outlook' / asset).read_bytes())
print(out, len(html))
