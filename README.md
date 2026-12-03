# 油價觀測室

互動比較 WTI、Brent、台灣車用油品及國際航線船燃牌價。可依日期、油品、港區和現貨或合約查價，切換圖表、下載篩選後的明細，也可依公噸數試算油款。深淺色、大字及全螢幕模式方便會議展示。

## 資料與授權

- WTI、Brent 現貨、WTI 月均價及美國商業原油庫存取自美國能源資訊署。[EIA](https://www.eia.gov/petroleum/data.php)
- 車用油品與船燃牌價取自台灣中油，依政府資料開放授權條款第 1 版使用。歷史船燃公告為抽樣觀測。[車用油品牌價](https://data.gov.tw/dataset/6339) · [國際線船燃牌價](https://data.gov.tw/dataset/25578) · [授權條款](https://data.gov.tw/license)
- 海岸線資料取自 Natural Earth，港口位置參考臺灣港務公司。[Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) · [臺灣港務公司](https://www.twport.com.tw/zh-tw/business/Guide?a=110)
- 互動立體地圖與月均價圖使用 Three.js。[Three.js 授權](THREE-LICENSE.txt)

## 自動更新

[WTI 次月展望](https://research1power-collab.github.io/oil-price-observatory/outlook/) 顯示下一個曆月的 WTI 平均現貨價估計。可查歷次發報與公布後的實績，亦可查相同條件的歷史模擬。現貨延續估計與 XGBoost 都以美元／桶呈現。

GitHub Actions 排定每小時第 20 分查詢 EIA 的兩個原油日價及 WTI 月均價，每日台北時間 09:20、17:20 同時查詢全部六項來源。排程可能排隊。網站可隨時查看最近一次成功發布，各來源按其公告頻率更新。每筆預測保留發報時讀到的行情日期、目標月份及估值。歷史模擬使用現有版本的 EIA 歷史資料。

推送至 `main` 或在 Actions 手動執行「更新行情與發布網站」都會跑完整流程。資料與展示頁在同一次成功執行時發布至 GitHub Pages。資料來源、實際查詢時間與預測發報時間可在網站查看。

## 本機使用

直接開啟 `index.html` 即可離線操作。若要自行更新，使用 Python 3.12 執行以下命令。

```sh
python -m pip install -r requirements.txt
python pipeline/fetch_public.py
python pipeline/forecast_wti.py
python pipeline/build_page.py
```

要預覽含查詢功能的預測頁，在儲存庫目錄執行 `python -m http.server 8000`，以瀏覽器開啟 `http://localhost:8000/outlook/`。
