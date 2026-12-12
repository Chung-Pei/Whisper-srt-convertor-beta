# ffmpeg 釘版證據（三 hash 版）

這份文件記錄 `ffmpeg-pin.json` 每個預期值的來源、狀態與判定規則。
**狀態日期：2026-12-12。結論：S2 三 hash 實量核對已完成（2026-12-12 19:18–19:20，
Asia/Taipei），實值已寫入 `ffmpeg-pin.json`；`versionString` 依協定未執行驗證，
留待 S5 打包 runner 以 hash 已驗證的 ffmpeg 執行 `-version` 核對。
在此之前仍不可建立 tag、不可發佈 Release、不可私下交付（後續關卡未完成）。**
（工程整理，不是法律意見。）

## 雙版前提（為什麼只剩三 hash）

- 公開版不隨附 ffmpeg／ffprobe，改由使用者自 gyan 官方發佈下載釘版 zip，
  程式引導放置並在執行前核對 hash／版本。因此公開產物不散布引擎二進位，
  原先「附上引擎散布＋對應原始碼包＋GPG 簽章」的證據需求整組刪除：
  pin 不再有原始碼包的 URL／hash 欄位，打包不下載、不產出原始碼包資產。
- 個人私下版只私下交付使用者本人自用，組裝時自同一釘版 zip 取兩 exe 與授權全文，
  同樣靠這三個 hash 核對；前提改變（要給他人、要公開）即停用該路徑。
- 嚴格 pin：程式只接受釘版兩 exe（大小、SHA-256、版本字串全核對，核對通過前不執行），
  沒有「仍要使用其他版本」逃生門。

## 名詞

- **根信任值**：`zipSha256`。來自下載檔以外的獨立來源（gyan 發佈者公布的 `.sha256`），
  必須由人填入，腳本不會自己量完就信。
- **衍生值**：`ffmpegExeSha256`、`ffprobeExeSha256` 與兩 exe 預期大小。
  只能由「已通過根信任值」的 zip 串流量測衍生（exe 不落地、不執行）。
- **版本字串**：`versionString`。量測階段永不執行引擎，此欄位要到打包 runner
  實際執行 `-version` 時才算驗證（見判定規則）。
- 措辭上限：「發佈者公布值＋平台 digest（若取得）＋實量三處一致」。
  GitHub 資產與 gyan.dev 同屬同一發佈者，不宣稱跨發佈者獨立；
  `ffprobeExeSha256` 無獨立來源，信任完全來自 zip hash。

## 三 hash 證據表

| 欄位 | 預期值（`ffmpeg-pin.json`） | 來源 | S2 實量值（2026-12-12） | 判定 |
|---|---|---|---|---|
| `zipSha256`＋`zipSizeBytes` | `60f467265b1e312373dbcd92200c2618a74850f98d3d078e94296bb3fa2047ba`；114,768,076 bytes | gyan 發佈者 `.sha256`（`https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-9.0.2-essentials_build.zip.sha256`，根信任值）；GitHub 資產 digest 分欄：唯讀 REST API 取得，`sha256:60f467265b1e312373dbcd92200c2618a74850f98d3d078e94296bb3fa2047ba`，與發佈者值相同 | GitHub 資產與 gyan.dev 同名包兩份皆同值、同大小，逐位元相同（`cmp`） | **根信任相符；第二來源相符**（兩停報情境皆未觸發） |
| `ffmpegExeSha256`＋`ffmpegExeSizeBytes` | `3256173f3f8bffd7df12227c68adf68025edb1832273a9530688a7bb1ed8edec`；105,423,872 bytes | 已驗證 zip 串流衍生（舊候選值來自第三方頁面，僅供對照） | 同值、同大小（zip 串流量測，exe 未落地、未執行） | **衍生相符**，候選獲已驗證 zip 證實 |
| `ffprobeExeSha256`＋`ffprobeExeSizeBytes` | `f0d36ecbbdd3bcfac3efa078c96c7271c2e68b3810595552ac3b7f17e9a65c52`；105,221,120 bytes | 已驗證 zip 串流衍生（**無獨立來源**，信任完全來自 zip 根信任值） | 同值、同大小（zip 串流量測，exe 未落地、未執行） | **衍生寫入** |
| `versionString` | `9.0.2-essentials_build-www.gyan.dev` | 打包 runner 執行 `-version` 才驗證 | **未量**（S2 永不執行） | **S5 才驗證**；不符走換 pin＋雙版重產，不在打包時就地改常數 |
| 引擎 zip 內 `LICENSE` | SHA-256 `8ceb4b9ee5adedde47b31e975c1d90c73ad27b6b165a1dcd80c7c545eb65b903`；35,147 bytes | 已驗證 zip 內 LICENSE 串流 hash，只讀確認首部為 GNU GENERAL PUBLIC LICENSE Version 3, 29 June 2007（**GPLv3** 全文） | 同值、同大小 | 個人版組裝時逐字核對此 hash |

下載網址（pin `zipUrl`，引導按鈕直連同一網址）：
`https://github.com/GyanD/codexffmpeg/releases/download/9.0.2/ffmpeg-9.0.2-essentials_build.zip`
按鈕文案：「下載 ffmpeg-9.0.2-essentials_build.zip（gyan 官方發佈）」。
文案檔名、URL 檔名、pin 檔名三者必須一致。

## 量測協定（只下載、只量 hash、永不執行）

1. 下載硬化：隔離目錄拒覆寫、只准 https（含重導向逐跳記錄）、TLS 下限、禁略過憑證驗證、
   雙來源不同落地名、大小上限。`.sha256` 嚴格解析：恰一筆、格式與檔名核對。
2. 下載三樣：gyan 發佈者 `.sha256`、zip 兩來源（GitHub 資產＋gyan.dev 同名包）各一份。
   不下載原始碼包。
3. zip hash 通過後，以串流方式量兩 exe 的 hash 與大小，exe 不落地；
   記錄 zip entry 全清單，兩 exe 與 LICENSE 的 exact entry 各恰一，
   拒 symlink／加密／壓縮炸彈／路徑穿越。LICENSE 只讀確認 GPLv3 並記錄 hash。
4. 量測結果寫回本表（實量值、判定、日期／執行者）與 pin 草案：
   三 hash＋兩大小＋版本字串＋URL＋zip 檔名，無原始碼包欄位。

## 判定規則（不符時怎麼辦，逐項寫死）

- **根信任值與實際使用 zip（GitHub 資產）不符**：停、隔離該檔，
  自另一官方來源重下載一次；仍不符回報。不得把實量值直接寫成預期值矇混。
- **第二來源（gyan.dev 自家 zip）與根信任值不符**（發佈者來源自相矛盾）：
  停並回報，由使用者裁定是否續行；不自動以任一來源為準、不只記錄不停工。
  兩種不符情境分開記錄。
- **GitHub 資產 digest**：取得方法於量測時記錄（唯讀 API／網頁擇一）；
  平台 digest 與發佈者值分欄；取得不到明記「未取得」不擋，存在但不符擋下後續組裝。
- **`ffmpegExeSha256` 候選被推翻**：以已驗證 zip 的衍生值為準，記錄差異，不停工。
- **`versionString` 在打包 runner 不符**：走換 pin 流程並雙版重產，
  不在打包當下就地改常數。
- 快取或既有檔重用一律重驗 hash，不符即停、不靜默覆寫。

## 已做過的查證（誠實紀錄）

- 2026-12-10：讀 gyan.dev 建置頁，確認 9.0.2 列為 previous release；
  建置頁沒有 hash 值，只有連結。
- 2026-12-10：讀 gyan.dev 的 `ffmpeg-9.0.2-essentials_build.zip.sha256`，值與 pin 的 `zipSha256` 相同。
  同值亦見於第三方頁面（SubtitleEdit support-files），僅作對照、不是根信任來源。
- `ffmpegExeSha256` 候選值來自第三方頁面（SubtitleEdit support-files、CrowSo，兩者相同）；
  2026-12-12 S2 實量已證實該候選值（見證據表）。
- 2026-12-10 當時未實際下載任何檔案量測，網頁內容透過摘要式抓取工具讀到；
  該狀態已被 2026-12-12 S2 實量取代：雙來源 zip 實量、平台 digest、兩 exe 與
  LICENSE 串流衍生、entry 全清單與拒絕檢查（symlink／加密／穿越／壓縮炸彈）皆完成，
  全程未執行任何 exe。
- ffmpeg 版本維持 9.0.2（嚴格 pin）；gyan.dev 已有更新版本，要不要升版是維護者決定，
  升版走下方流程，不自行換版。

## 確認紀錄（量測時填寫）

| 項目 | 日期 | 執行者 | 結果（相符／不符） | 備註 |
|---|---|---|---|---|
| 發佈者 `.sha256` 嚴格解析＝pin `zipSha256` | 2026-12-12 | Hana（S2） | 相符 | 恰 64 bytes、一筆 64 位小寫 hex、無檔名欄位 |
| GitHub 資產 zip 實量＝根信任值 | 2026-12-12 | Hana（S2） | 相符 | 114,768,076 bytes |
| gyan.dev 第二來源 zip 實量判定 | 2026-12-12 | Hana（S2） | 相符 | 與 GitHub 資產逐位元相同 |
| GitHub 資產 digest（方法／值／未取得） | 2026-12-12 | Hana（S2） | 已取得、相符 | 唯讀 REST API，未帶憑證；與發佈者值分欄（見證據表） |
| `ffmpeg.exe` 衍生 hash＋大小（對候選值） | 2026-12-12 | Hana（S2） | 相符 | 105,423,872 bytes |
| `ffprobe.exe` 衍生 hash＋大小 | 2026-12-12 | Hana（S2） | 衍生寫入 | 105,221,120 bytes；無獨立來源 |
| LICENSE hash＋GPLv3 確認 | 2026-12-12 | Hana（S2） | GPLv3 | 35,147 bytes；hash 見證據表 |
| entry 全清單、exe 未落地未執行 | 2026-12-12 | Hana（S2） | 完成 | 49 筆 entry；兩 exe 與 LICENSE exact entry 各恰一；拒絕檢查全過 |
| `versionString`（打包 runner `-version`） | | | **待 S5** | S2 永不執行；不符走換 pin＋雙版重產 |

## 升級 ffmpeg 時

1. 改 `ffmpeg-pin.json` 的版本、URL、zip 檔名，清空三 hash 與兩大小。
2. 重做本文件量測協定與判定，更新證據表；引導按鈕文案、使用說明、NOTICES、
   release-notes 範本的檔名／URL 同步改（見 `docs/DOC-MATRIX.md` 同步清單）。
3. 重跑整合測試、引導與真機矩陣（`docs/ACCEPTANCE.md`），雙版重產。
4. 不要為了讓腳本通過，把程式量到的值直接貼進根信任欄位。
