# App 生產線看板

每個 App 是一張工單，流過九個工作站：規劃 → 開發 → 測試 → 優化 → 再測試 → 打包 → 影片 → 上架 → 宣傳。
機器人（GitHub Actions）跑完一站就回報結果，看板即時亮燈，卡關亮紅燈。

線上版：https://susan-chiu.github.io/app-pipeline/

## 怎麼用

1. 開啟看板，第一次按「註冊」。
2. 按「開新工單」，填 App 名稱與 GitHub repo。
3. 右側會給這個 App 的**回報金鑰**，複製它。
4. 到那個 App 的 repo → Settings → Secrets and variables → Actions → New repository secret，
   名稱 `PIPELINE_TOKEN`，值貼上金鑰。
5. 之後該 App 的工作流程跑完，看板就會自動更新。

## 讓一個 App 回報

在它的 GitHub Actions 工作流程加上回報步驟（可參考 Smart_mouse 的 `.github/workflows/android.yml`）：

```yaml
- name: Report to pipeline board
  if: always() && env.PIPELINE_TOKEN != ''
  run: |
    body=$(jq -n --arg t "$PIPELINE_TOKEN" --arg url "$RUN_URL" \
      '{p_token:$t, p_stage:"build", p_status:"passed", p_summary:"建置完成", p_log_url:$url}')
    curl -fsS -X POST "$PIPELINE_URL/rest/v1/rpc/report_stage" \
      -H "apikey: $PIPELINE_KEY" -H "Authorization: Bearer $PIPELINE_KEY" \
      -H "Content-Type: application/json" -d "$body"
```

`p_stage` 可填：plan、develop、test、optimize、retest、build、video、release、promote
`p_status` 可填：running（開始）、passed（通過）、failed（失敗）

## 檔案

| 檔案 | 用途 |
| --- | --- |
| `index.html`、`app.js` | 看板本身 |
| `config.js` | Supabase 網址與公開金鑰（本來就公開，資料靠 RLS 保護） |
| `vendor/supabase.js` | supabase-js 2.45.4，MIT 授權（見 `vendor/supabase-LICENSE`） |
| `manifest.webmanifest`、`icon-*.png` | 加到手機主畫面用 |

## 安全性

- 看板用 Supabase 公開金鑰 + 列級權限（RLS），每個人只看得到自己的工單。
- 每個 App 有一把專用回報金鑰，只能回報自己的站別結果，讀不到任何資料。
- 簽章密碼等真正的機密仍只放在各 App 的 GitHub Secrets。
