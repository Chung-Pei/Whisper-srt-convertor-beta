# 文件同步矩陣（S3 文件部分）

最後更新：2026-12-12。依據：雙版定版規劃 §1.2／§1.4／§3.3／§3.4／S3.7。
本表是 S3 產出物的一部分：逐檔×逐段×改成什麼×階段，改完打勾；
狀態不留過時敘述。範圍只含 `README.md`、`CHANGELOG.md`、`LICENSE`、`docs/**`；
程式文案、build token 連動、pin 欄位已於 S3 整合對齊時逐項核對勾銷（見「連動勾銷」）。

## 現行口徑（所有文件一致）

- 雙版共用核心：個人私下版恰 7 檔（含引擎，只私下交付使用者本人）；
  公開版恰 4 檔（不含引擎，現階段不發佈）。兩版 GUI exe 逐字相同。
- 共用說明分流：先看資料夾裡有沒有 `ffmpeg.exe`。
- 引擎取得直連文案寫死：「下載 ffmpeg-9.0.2-essentials_build.zip（gyan 官方發佈）」，
  按下後瀏覽器直接開始下載；文案檔名＝URL 檔名＝pin 檔名。
  URL：`https://github.com/GyanD/codexffmpeg/releases/download/9.0.2/ffmpeg-9.0.2-essentials_build.zip`
- 嚴格 pin：只接受釘版兩 exe（大小＋SHA-256＋版本全核對、核對前不執行、無逃生門）；
  代價（gyan 同版重打包即不符）寫入使用說明。
- 不連網精確口徑：程式本身不發網路請求、不自動下載；
  只有使用者按引導按鈕時以 Process.Start 開瀏覽器下載引擎。
- 授權條件式：不無條件宣稱授權全文在程式資料夾；
  有 `LICENSE-ffmpeg.txt` 時全文在該檔，沒有時在下載的引擎 zip 內（`LICENSE`）。

## 逐檔矩陣

| 檔案 | 段落／舊文案 | 改成什麼 | 階段 | 狀態 |
|---|---|---|---|---|
| `docs/usage-guide.txt` | 開頭「完全離線」；無分流 | 一、這是什麼：雙版共用說明，先看資料夾有無 `ffmpeg.exe` 分流（有→跳過引擎章節；沒有→公開版自抓） | S3 | [x] |
| `docs/usage-guide.txt` | 無引擎取得章節 | 新增二、燒入引擎（步驟前）：直連文案＋URL、解壓、`bin` 兩 exe 複製到程式資料夾、建議 `LICENSE` 改名、重新檢查；新手陷阱（缺一檔／放錯層／改名／副檔名隱藏／full・shared・`.7z`・最新版／zip 預覽／不可寫／覆蓋確認） | S3 | [x] |
| `docs/usage-guide.txt` | 無核對說明 | 程式怎麼確認引擎正確：hash＋版本核對後才執行、不符停用附理由、稍後再進入、未就緒可選檔就緒後補探測；手動核對 zip hash 指向 NOTICES | S3 | [x] |
| `docs/usage-guide.txt` | 使用步驟未分版 | 三、使用步驟：整包解壓不只搬 exe、無引擎先放引擎；升級／換電腦整包換新資料夾 | S3 | [x] |
| `docs/usage-guide.txt` | 「只從官方 Release 下載／SHA256SUMS」 | 四、SmartScreen＋hash 核對分版：私下版照驗收卡（無公開頁面）、公開版未來發佈後 SHA256SUMS | S3 | [x] |
| `docs/usage-guide.txt` | 「不用另外安裝任何東西」 | 五、系統需求：不需另外安裝 .NET；公開版第一次需自抓引擎一次，之後不需網路 | S3 | [x] |
| `docs/usage-guide.txt` | 「完全離線，不連網」 | 六、離線與隱私：程式本身不連網，唯一例外是按引導按鈕開瀏覽器下載引擎 | S3 | [x] |
| `docs/usage-guide.txt` | LICENSE-ffmpeg 無條件、原始碼在 Release、可自行替換 | 七、授權：不隨附前提、條件式全文位置、嚴格 pin 無逃生門＋重打包代價、升級隨新版程式 | S3 | [x] |
| `docs/usage-guide.txt` | FAQ 無引擎題 | 八、FAQ 新增：沒有 ffmpeg.exe、為什麼不附引擎、缺一檔／不符、連結失敗、不可寫、防毒隔離自救、換電腦、換版本；保留原功能 FAQ | S3 | [x] |
| `docs/THIRD-PARTY-NOTICES.template.txt` | 前提「本資料夾內的 ffmpeg」 | 開頭共用分流（先看有無 `ffmpeg.exe`）＋不隨附前提：自 gyan 取得的副本適用 GPLv3、mere aggregation | S3 | [x] |
| `docs/THIRD-PARTY-NOTICES.template.txt` | 對應原始碼節＋三個 source token | 整節與 token 刪除；改嚴格指定版本＋取得步驟（直連文案、放錯版警告）；保留版本／URL／三 hash／configuration token | S3 | [x] |
| `docs/THIRD-PARTY-NOTICES.template.txt` | LICENSE 同資料夾無條件；可替換不鎖雜湊 | 條件式全文位置；你的權利＋嚴格版本指定（其他版本拒絕執行） | S3 | [x] |
| `docs/release-notes.template.md` | 「解壓縮就能用／內附 FFmpeg／source 資產／只從 Release 下載」 | 改寫＋標休眠：檔頭註解與標題明示草稿未發佈、不得直接當發佈說明；公開版 4 檔清單、引擎自抓章節（直連文案＋URL＋嚴格 pin）、不連網口徑；資產只剩 zip＋SHA256SUMS | S3（S9 前移除休眠標示） | [x] |
| `README.md` | 「免網路解壓縮就能用」「只下載 Release zip」 | 雙版產物表（7 檔／4 檔、來源、交付、禁止）、現階段不 tag／不 Release／不上網頁列、引導與嚴格 pin＋代價 | S3 | [x] |
| `README.md` | 「不含任何網路 API」 | 不連網精確口徑：無 HttpClient／Socket、不自動下載，僅 Process.Start 開使用者點擊的直連 URL | S3 | [x] |
| `README.md` | first-run／原始碼包段、pin source 段、打包產 source 資產段、「內附 ffmpeg」 | 全刪改寫：三 hash 證據段、打包只產公開版 4 檔＋SHA256SUMS＋notes 草稿、helper-ci 不下載引擎、helper-package 上傳前 allowlist、helper-release 不合入、個人版本機組裝來源鏈 | S3 | [x] |
| `README.md` | 缺 `-ss` 與 SDK 需求 | 規格偏離段（預覽 `-ss` 在 `-i` 之後不要改回；§12.5 改嚴格 pin）；本機建置需求（.NET SDK＋net48 Developer Pack，使用者不需安裝） | S3 | [x] |
| `README.md` | 結構列 first-run／HANDOFF；授權段 | 結構更新（docs 新檔、pin 三 hash＋兩大小）；授權條件式＋個人版前提與停用條件；`LICENSE.txt` 來源與改名方式 | S3 | [x] |
| `LICENSE` | 「bundled ffmpeg…in the release zip」 | 公開包不含 FFmpeg；引擎在 GUI 旁時（私下包或自抓）為 GPLv3，見 NOTICES，`LICENSE-ffmpeg.txt` 存在時見該檔 | S3 | [x] |
| `CHANGELOG.md` | 1.0.0–1.0.2 像已發佈 | 檔頭未發佈加註（開發紀錄、日期非發佈日、舊口徑已被雙版取代、首次公開處置 S9 前定案）；三個版本標題加「未發佈」；歷史條目保留原文 | S3 | [x] |
| `docs/ffmpeg-pin-evidence.md` | 四 hash＋source／GPG／GPL 阻擋節 | 改三 hash 版：雙版前提（刪原始碼包／GPG 需求）、證據表（zip 根信任／兩 exe 衍生＋大小／versionString 打包才驗／LICENSE hash）、量測協定（只下載只量不執行）、判定閉合（根信任不符停、第二來源不符停並回報裁定、digest 分欄、候選推翻、versionString 不符換 pin）、誠實紀錄、確認紀錄表、升級流程 | S3（S2 實量已填，2026-12-12） | [x] |
| `docs/ACCEPTANCE.md` | 發版前必做（first-run／GPL 決定）、6 檔 zip、source 資產、不鎖雜湊 | 對齊新驗收矩陣：S2–S8 出口證據總表＋S9／S10 未來列；交付前順序；14.4 引導／先驗證後執行／不連網口徑／雙版 zip 列；14.0 授權與產物清單；規格偏離加嚴格 pin；真機三次（公開引導＋預覽、個人短片、個人 55）與備份還原；移除 HANDOFF 引用 | S3 | [x] |
| `docs/private-delivery-card.template.md` | 無 | 新增私下驗收卡範本（§1.4）：雙 zip 檔名／大小／hash 預填表、整段複製 hash 指令、整包升級、過期重傳同檔、被隔離自救、SmartScreen、雙版分辨與資料夾分名、不要轉傳、連結非加密、回報欄、交付者紀錄欄（每次上傳確認綁 zip hash）；檔頭明示範本與填好卡不進公開產物 | S3 | [x] |
| `docs/DOC-MATRIX.md` | 無 | 本表：口徑、逐檔矩陣、token 清單、grep 白名單、同步清單、待連動 | S3 | [x] |

## 範本 token 清單（build 連動依據）

- `THIRD-PARTY-NOTICES.template.txt`：`{{APP_VERSION}}`、`{{FFMPEG_VERSION_STRING}}`、
  `{{FFMPEG_VERSION_LINE}}`、`{{FFMPEG_ZIP_FILE_NAME}}`、`{{FFMPEG_ZIP_URL}}`、`{{FFMPEG_ZIP_SHA256}}`、
  `{{FFMPEG_EXE_SHA256}}`、`{{FFPROBE_EXE_SHA256}}`、`{{FFMPEG_CONFIGURATION}}`。
  source 相關 token 已全刪，build 不得再提供或要求；build 另提供
  `{{FFMPEG_EXE_SIZE_BYTES}}`／`{{FFPROBE_EXE_SIZE_BYTES}}`，範本目前未用（保留）。
- `release-notes.template.md`：`{{VERSION}}`、`{{CHANGES}}`、`{{ZIP_NAME}}`、
  `{{FFMPEG_VERSION}}`、`{{FFMPEG_ZIP_FILE_NAME}}`、`{{FFMPEG_ZIP_URL}}`、
  `{{ZIP_SHA256}}`、`{{EXE_SHA256}}`（與 build `noteTokens` 恰好相等，無多餘）。
- `usage-guide.txt` 與 `private-delivery-card.template.md` 為靜態檔（無 token）：
  引擎檔名與 URL 直接寫死，換 pin 時必須同步改（見同步清單）；build 仍讓 usage-guide
  通過 token 展開，誤加 token 會直接失敗。兩份 `.txt` 維持 UTF-8 BOM＋CRLF（Windows 記事本）。
- 對齊由 `dev-verification/test_static_repo.py` 鎖定：範本 token ⊆ build 清單、
  多餘 token 只准上述兩大小、靜態檔零 token。

## 舊文案 grep 結果與白名單（2026-12-12 實跑）

指令（範圍：`README.md CHANGELOG.md LICENSE docs/` 與 `src/**/*.cs`，本表自身除外，理由見末列；
S3 整合對齊已把此 grep 納入 `dev-verification/test_static_repo.py` 靜態鎖，
含 MF-10 source 欄位與 `helper-release`／`first-run`／`HANDOFF`／`.tar.xz`，白名單依下表類別）：

```
grep -RInE '內附|隨附|解壓縮就能用|解壓即用|不用另外安裝|官方 Release|自行替換|不鎖.*雜湊|只確認它能執行|下載頁|完整的 zip|完全離線|原始碼見|ffmpeg-source|SOURCE_|sourceSha256|releases/latest|LICENSE-ffmpeg' README.md CHANGELOG.md LICENSE docs
```

結果：共 27 處命中，全部屬下列白名單類別，無舊口徑殘句：

| 類別 | 位置 | 理由 |
|---|---|---|
| 否定式「不隨附」（現行口徑本身） | README.md:26,159；CHANGELOG.md:6；docs/release-notes.template.md:7,23；docs/usage-guide.txt:13,18,136,152；docs/THIRD-PARTY-NOTICES.template.txt:19；docs/ffmpeg-pin-evidence.md:10；docs/ACCEPTANCE.md:119 | 明示公開版不含引擎，是新口徑而非舊文案 |
| `LICENSE-ffmpeg.txt` 個人版清單／禁止清單／核對清單 | README.md:21,24,137,139；docs/ACCEPTANCE.md:117,118,154,156 | 個人版 7 檔之一、公開版禁止含、產物核對項，屬雙版定義 |
| `LICENSE-ffmpeg.txt` 條件式／改名建議 | README.md:28,161；LICENSE:27；docs/usage-guide.txt:32,138；docs/THIRD-PARTY-NOTICES.template.txt:62-63；src AboutForm.cs／Messages.cs／EngineGuideText.cs | 依實際檔案狀態措辭或建議複製改名，不宣稱公開版內含 |
| 歷史 CHANGELOG 條目原文 | CHANGELOG.md:30（「完全離線」） | 1.0.0 未發佈歷史條目，檔頭已加註舊口徑已被取代，保留供追溯 |
| 本表自身 | docs/DOC-MATRIX.md 全檔 | grep 指令、舊文案欄與白名單表必然引用舊詞；靜態鎖掃描 docs 時本檔整檔白名單 |

擴大掃描（`first-run|HANDOFF|helper-release|sourceUrl|tar.xz|GPG|解壓.*就能用|免網路|6 檔|bundled` 等）
殘留皆合理：README 明示 `helper-release` 不合入、CHANGELOG 歷史條目提 HANDOFF、
src 註解引歷史 HANDOFF Ruling、pin 證據說明已刪除的 GPG 需求。直連文案在 README／usage-guide／
NOTICES／release-notes／pin 證據／ACCEPTANCE／驗收卡範本共 8 處，檔名與 URL 一致
（NOTICES／release-notes 經 token 帶入，渲染後同文案）。

## 同步清單（換 pin／換版本時逐項改）

- [ ] 引擎檔名、URL、版本字串：usage-guide（靜態寫死）、private-delivery-card 範本（靜態）、
      README、ffmpeg-pin-evidence、本表口徑段；NOTICES／release-notes 走 token 由 build 帶入，
      仍須核對產出。
- [ ] 三 hash＋兩大小：pin 檔（S3 其他部分）→ 證據表實量欄 → NOTICES 產出核對。
- [ ] 程式版本：AssemblyInfo 為唯一來源；CHANGELOG 首段、NOTICES `{{APP_VERSION}}`、
      release-notes `{{VERSION}}` 產出核對。
- [ ] 雙版檔名／檔數變更：README 產物表、usage-guide 分流、ACCEPTANCE 矩陣與 14.0、
      驗收卡範本、本表口徑段同步。

## 連動勾銷（S3 整合對齊，2026-12-12 逐項核對）

- [x] 程式文案：About 條件式＋未就緒入口、Messages 條件式授權句、引導文案嚴格 pin。
- [x] build：NOTICES token 表刪 source 三項且與範本對齊、公開版 4 檔組裝與 allowlist、
      release-notes 草稿產出、`LICENSE` 複製改名 `LICENSE.txt`、
      usage-guide 複製改名「使用說明.txt」；EnginePin 產生器依 C# 契約
      （`EnginePinGenerated`／`IsGenerated = true`），打包斷言產生檔存在且非 fallback。
- [x] pin：刪原始碼包欄位、三 hash＋兩 exe 大小為 S2 實值（證據表已填，versionString 待 S5）。
- [x] 靜態鎖：舊文案／MF-10 grep 擴到 docs 範本與 src，白名單依本表類別實作
      （含本檔整檔白名單），`test_static_repo.py` 全綠；CI 實際執行待 S4。
- [ ] 未勾銷（非文件連動）：C#／PowerShell 實際編譯與執行、versionString `-version` 核對、
      真機矩陣——屬 S4／S5／S7，文件不得宣稱已完成。
