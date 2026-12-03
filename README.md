# 油價觀測室

互動比較 WTI、Brent、台灣車用油品及國際航線船燃牌價。可依日期、油品、港區和現貨或合約查價，切換圖表、下載篩選後的明細，也可依公噸數試算油款。深淺色、大字及全螢幕模式方便會議展示。

## 資料與授權

- WTI、Brent 現貨、WTI 月均價及美國商業原油庫存取自美國能源資訊署。[EIA](https://www.eia.gov/petroleum/data.php)
- 車用油品與船燃牌價取自台灣中油，依政府資料開放授權條款第 1 版使用。歷史船燃公告為抽樣觀測。[車用油品牌價](https://data.gov.tw/dataset/6339) · [國際線船燃牌價](https://data.gov.tw/dataset/25578) · [授權條款](https://data.gov.tw/license)
- 海岸線資料取自 Natural Earth，港口位置參考臺灣港務公司。[Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) · [臺灣港務公司](https://www.twport.com.tw/zh-tw/business/Guide?a=110)
- 互動立體地圖與月均價圖使用 Three.js。[Three.js 授權](THREE-LICENSE.txt)

## 自動更新

GitHub Actions 每日台北時間 09:20、17:20 排程查詢六項公開來源，保存歷史紀錄並部署至 GitHub Pages。各來源的公告生效日與最近查詢時間可在展示頁查看。來源暫時無法取得時，頁面會標示狀態並沿用先前已驗證的公告。GitHub 排程實際啟動時間可能稍晚。

推送至 `main` 會發布目前收錄的行情。需要立即抓取資料時，可在 Actions 中選擇「更新行情與發布網站」，從 `main` 執行 Run workflow。網站的 Pages 發布來源使用 GitHub Actions。

## 本機使用

直接開啟 `index.html` 即可離線操作。若要自行更新，使用 Python 3.12 執行以下命令。

```sh
python -m pip install -r requirements.txt
python pipeline/fetch_public.py
python pipeline/build_page.py
```
