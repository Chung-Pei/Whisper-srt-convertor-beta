# 驗收清單（規格 §14＋雙版驗收矩陣）— 狀態表

最後更新：2026-12-12（雙版路線對齊）。**這份表只記錄實際做過的事；沒做的一律標未做，不打勾。**

雙版前提：個人私下版（7 檔含引擎，只私下交付使用者本人）與公開版（4 檔不含引擎，
使用者自抓釘版 ffmpeg、程式引導＋hash 核對）共用同一 GUI exe。
現階段不建立 tag、不發佈 Release、不上網頁下載列；公開發佈是未來可選關卡。
真機燒寫版本寫死：**短片＋55 分鐘在個人版燒；公開版驗引導到就緒＋一次預覽**，
公開版完整燒入靠「同 GUI exe hash＋同引擎 hash」推論，紀錄明示為推論證據，
不宣稱公開版已完整燒過。文件同步見 `docs/DOC-MATRIX.md`。

## 狀態代號

| 代號 | 意思 |
|---|---|
| **A** | 開發環境（Linux）已驗證「邏輯層」：Python 參考實作（`test_assproto.py` 79 項，含 SRT 反斜線保護）、真的 libass 渲染檢查（`render_check.py` 32/32）、ffmpeg 指令形式在本機 ffmpeg 6.1.1 上做過實驗（含預覽 `-ss` 位置、奇數解析度）。注意：實驗用的是手寫指令，不是 C# 實際組出的指令；C# 組出的字串由單元測試固定，整合測試（Windows）才會真的執行它。C# 版是照這些測試移植的，**尚未在 Windows 編譯執行**；請先跑 `build\run-tests.ps1` 確認 C# 版同樣通過。 |
| **W** | 一定要在 Windows 實機操作才能驗，開發環境做不到（沒有 .NET 編譯器、沒看過介面、沒有 Windows）。尚未驗證。 |
| **A+W** | 邏輯層為 A；介面行為與實機結果仍須 W。 |

## 驗收矩陣總表（逐階段出口證據，全部未做）

| 階段 | 出口證據（逐項打勾） | 狀態 |
|---|---|---|
| S2 三 hash 證據 | 下載紀錄齊（雙來源、重導向逐跳、大小）；發佈者 `.sha256` 嚴格解析＝pin；zip 實量相符；第二來源判定分開記錄；平台 digest 方法＋分欄或未取得明記；entry 全清單＋串流量測、exe 未落地未執行；三 hash＋兩大小逐值出處；LICENSE hash＋GPLv3 判定；pin 無原始碼包欄位 | 未做 |
| S3 本機組裝 | 引導狀態機單元測試（組合狀態逐格）；單一引擎閘門四路徑零執行證明；pin 常數產生＋負向紅燈；靜態鎖全過（無 tag publish workflow、上傳前 allowlist 規格、原始碼包殘留 grep、舊文案 grep＋白名單）；文件矩陣打勾；`git ls-files` 無引擎二進位；版本四處一致；deterministic 設定 | 未做 |
| S4 CI | 環境記錄（runner 映像、SDK、net48 targeting pack）；精確數字 `passed U, failed 0, skipped I`；SKIP 名稱逐項；警告處置；pin-flow 對帳；GUI 冒煙判定（引導標題或降級宣稱只證明不崩潰）；中文常值；throw／pin 負向紅燈；YAML 驗證；helper-ci 未下載 ffmpeg 證據 | 未做 |
| S5 打包＋組個人版 | 精確數字 `passed U+I, failed 0, skipped 0`；dispatch checkout SHA＝核准 HEAD；artifact 名稱含 SHA、retention ≤7、exact 三檔；上傳前 allowlist 斷言（dist 恰 3 檔、零 ffmpeg 全樹掃描、禁 glob）；公開 zip 恰 4 檔零引擎；SHA256SUMS 重算；GUI exe hash；完整 `-version`（含 versionString 判定）＋configuration 清單；deterministic 可重現實測；個人版 7 檔逐檔出處＋hash 表、GUI exe 與公開版相同、未經公開管道；私下驗收卡預填 | 未做 |
| S7 真機（三次） | 使用者端 zip hash 核對；公開版引導缺失→放置→就緒＋一次預覽；缺一檔指名；不符不執行＋拖檔不探測＋備份還原回就緒；稍後→再進入→重新檢查；鍵盤段；個人版直接就緒（hash 證據）；DPI 引導×4＋主視窗三檔＋150% 最小視窗；個人版短片四張＋專項；個人版 55 分鐘預填卡；不完整／被攔兩態真機未驗明記（靠單元測試）；公開版完整燒入推論明示 | 未做 |
| S8 合入＋私下交付 | main CI 綠；tree 等同；workflow 無 diff；文件狀態更新；個人版私下交付紀錄（連結、zip hash＝真機驗過 hash、過期、驗收卡） | 未做 |
| S9／S10 未來公開（現不執行） | release workflow 重建合入；draft→核對→轉正拆開確認；資產恰 2 檔（公開 zip＋SHA256SUMS）；等價核對對最終基準；CHANGELOG 首次公開處置；真下載引導冒煙；網頁雙連結同源；上線後 hash 驗證；回滾預寫 | 未做（未來可選） |

## 交付前必做（順序）

**現況：下面每一步都還沒做；任何一步沒完成，就不要私下交付，更不要建立 tag 或發佈 Release。**

0. S2：讀 `docs\ffmpeg-pin-evidence.md`，照量測協定完成三 hash＋兩大小證據，填確認紀錄。
1. S3／S4：本機組裝（引導功能、雙版打包規格、文件矩陣）→ push 分支跑 helper-ci（不下載 ffmpeg）；
   精確數字與 SKIP 逐項核對，未達門檻不進打包。
2. S5：dispatch 打包 workflow 產公開版 artifact（上傳前 allowlist 零 ffmpeg）→ 回收逐檔核對
   → 本機組個人版（共用 4 檔取公開 zip、引擎重下載重驗）→ 私下驗收卡預填。
3. S7：真機三次——公開版引導＋預覽、個人版短片、個人版 55 分鐘。**先短片，全過才跑 55 分鐘。**
4. S8：合入 main＋main CI 綠後，個人版以真機驗過的同一 zip hash 私下交付（不重建再交付）。

記錄環境：Windows 版本與組建＿＿＿＿＿＿　CPU／GPU／RAM＿＿＿＿＿＿　顯示縮放＿＿＿＿＿＿　是否安裝 Noto Sans TC＿＿＿＿＿＿　引擎版本字串＿＿＿＿＿＿　雙版 zip 檔名／大小／SHA-256（驗收卡預填核對）＿＿＿＿＿＿

## 14.1 主流程

| 項目 | 狀態 | 依據／結果 |
|---|---|---|
| 拖入影片＋ASS（先影片後字幕、先字幕後影片、一次兩個）皆正確配對 | A+W | `MediaFiles.SortDropped` 以副檔名分類、與拖放順序無關（單元測試）；拖放介面 W |
| 只拖影片：自動找同名 ASS／SRT 並提示；都沒有則提示拖入字幕 | A+W | `FindSiblingSubtitle`（.ass 優先、其次 .srt）單元測試；提示文字 W |
| 平衡檔燒入：可播放、時機正確、音畫同步、音訊 copy | A+W | 指令含 `-c:a copy`（AAC 以外轉 AAC）；指令形式已在 ffmpeg 6.1.1 實驗；C# 實際燒入與 55 分鐘實檔 W |
| 記錄 55 分鐘實際耗時與速度倍率（校正文案「約 7–18 分鐘」） | W | 結果：＿＿＿＿ |
| 輸出檔名、原檔未修改、同名加序號 | A+W | `OutputNaming`（`_含字幕`、`(2)`…、`.partial.mp4`）單元測試；原檔雜湊 W |
| 10 秒預覽：字幕可見、樣式一致、開啟按鈕可用 | A+W | 預覽與正式共用 `BuildBurnArgs`，測試證明僅 `-ss`／`-t`／輸出名不同；`-ss` 放在 `-i` 之後（見下方「規格偏離」）；整合測試 `PreviewDrawsSubtitleAtTheRightTimeOnly`（Windows 才會跑）用全黑來源驗證字幕在正確時間出現且之後消失，同一做法已在 ffmpeg 6.1.1 驗證：正確寫法 0.2 秒＝255、1.8 秒＝0，規格字面寫法 0.2 秒＝0、1.8 秒＝255；按鈕 W |

## 14.2 樣式與字型

| 項目 | 狀態 | 依據／結果 |
|---|---|---|
| 所見即所輸出：網頁 ASS 不調整直接燒（字級 28、離底 8%、黃字） | A+W | 預設值讀取（`test_web_yellow_28_8`）；未調整時副本與原檔逐位元組相同（`test_untouched_is_byte_identical`、CRLF 版）；截圖比對網頁預覽 W |
| 白字預設：字級 24、底部置中、離底 12% | A | `test_web_default_read`；libass 渲染：離底 12% 實測 ≈12%（容許 ±3%） |
| 改色／字級／位置後匯出，燒入跟著變，預設值讀到改過的值 | A | `test_web_yellow_28_8`、字級與位置渲染檢查 |
| 預覽樣片同參數；改設定後重做預覽立即反映 | A+W | 同一組參數來自同一快照（`SnapshotInput`）；介面 W |
| 4:3（1024×768）＋PlayRes 1280×720：字高、離底比例與預覽一致、不溢出 | A | libass 渲染：720p 與 1024×768 字高比例一致（§9.8，以高度為準） |
| 字級 24→36 變大約 1.5 倍；回復原設定後相同 | A+W | 渲染檢查 ≈1.5；回復按鈕 W |
| 位置：上置中離頂生效；正中央時距離滑桿 disabled；左下靠左且邊距維持 | A+W | 渲染檢查（上置中、正中央、左下 80/1280）；滑桿 disabled 邏輯 `ApplyStyleEnabled`，W |
| 非 720 PlayRes：1080/36→24；未調整仍 36；改 28→42；25@1080 未調整仍 25 | A | `test_playres_1080`、`test_font_only_1080`、`test_font_25_untouched_stays_25`；渲染檢查 |
| 多 Style：只改主要樣式，介面註明主要樣式 | A+W | `test_multi_style_only_main_changes`；註明文字 W |
| 讀不到樣式的 ASS：樣式區 disabled、仍可原樣燒入 | A+W | `test_broken_style_unreadable`、`test_unreadable_never_rewrites`；disabled 外觀 W |
| 原始字幕檔保護（雜湊不變） | A+W | 程式只讀原檔、只寫 `%TEMP%` 副本；調整後燒入的雜湊比對 W |
| 無 Noto Sans TC 時替代微軟正黑體、有提示、無豆腐字 | A+W | `FontResolver` 單元測試；實機字型與抽查生僻字 W；字型列舉自 v1.0.1 起在背景執行，提示於自檢完成後才判定；v1.0.2 起有三態（已安裝／未安裝／無法確認），列舉失敗不會說「未安裝」 |
| SRT 字幕文字含字面 `\N`、`\n`、`\h`、`\{`：畫面原樣顯示，不換行、不出現方框 | A+W | v1.0.2：每個反斜線後插入 U+2060；Python 8 項測試＋libass 0.17.1 渲染檢查（單列、寬度與參考相同、六種字型像素相同）；C# 7 項測試未跑；Windows gyan 9.0.2 的 libass W |
| SRT 路徑：預設樣式、改字級／顏色／位置後預覽與正式一致 | A+W | `SrtConverter` 測試與渲染檢查（上置中、青色字）；實機 W |
| Big5 SRT、UTF-8 BOM SRT | A | `test_big5_fallback`、`test_utf8_bom_stripped` |
| 關鍵字上色（ASS／SRT）：計數「M 處（N 段）」、預覽與正式皆上色 | A+W | 計數與套用一致（`test_count_equals_applied`、`test_segments_count_events_not_hits`）；渲染檢查：黃色只在 WORLD、白色只在 HELLO；SRT 白底時關鍵字黃 W |
| 比對規則：不分大小寫、全形≠半形、詞中也上色、重疊只一處 | A | `test_case_insensitive`、`test_fullwidth_not_matching_halfwidth`、`test_inside_word`、`test_non_overlapping` |
| 與既有 override 共存：還原 inline 色、粗體不消失、override 區塊內不上色 | A | `test_restore_previous_inline_color`、`test_bold_override_untouched`、`test_override_block_content_not_matched`；渲染檢查：紅字還原 |
| 邊界：清空關鍵字無上色；含 `{` 提示並確認；換檔後清除並回預設 | A+W | `KeywordColorizer.Validate` 測試；`LoadStyleControls` 重置；確認對話框 W |

## 14.3 邊界與錯誤

| 項目 | 狀態 | 依據／結果 |
|---|---|---|
| 檔名含中文、空白、括號、單引號 | A+W | 引數以 `ProcessArgs` 引用，濾鏡只用相對名 `subs.ass`；整合測試 `FullBurnWithAwkwardFileName` 在 Windows 跑 |
| 奇數解析度（1023×767） | A+W | 指令含偶數化縮放；整合測試 `OddSizeSourceBurnsWithScaleFix`（Windows 才會跑）；`scale=trunc(iw/2)*2:trunc(ih/2)*2` 形式已在 ffmpeg 6.1.1 實驗 |
| 手機直拍旋轉 metadata | A+W | ffprobe 旋轉夾具測試（`ffprobe_rotated90_flat`）；實機 W |
| 無音軌、MKV＋Opus 轉 AAC 有提示 | A+W | 兩份 ffprobe 夾具測試；提示文字 W |
| 不支援檔案（.txt、.vtt、圖片）人話提示 | A+W | `SortDropped` 把不支援檔放進 `Unsupported`；對話框 W |
| 損壞影片（改副檔名的文字檔）人話錯誤 | A+W | 已實作：`MediaProbe` 對 ffprobe 失敗丟 `MediaProbeException`（人話訊息）；沒有專屬測試；實機 W |
| 損壞 ASS 讓 ffmpeg 失敗：錯誤詳情不含任何字幕文字 | A+W | v1.0.2：`ErrorDetail` 黑名單＋非 ASCII＋引擎行規則；5 組 C# 測試（未跑）；用故意壞掉的 .ass 實測 W |
| 預覽開啟與「在檔案總管顯示」：檔名含逗號、空白、中文；結果檔被移走時有訊息 | A+W | v1.0.2：`ProcessArgs.ExplorerSelect` 測試（未跑）；`File.Exists` 預檢與人話訊息；實機 W |
| 磁碟空間不足：開始前擋下並顯示數字 | A+W | `Preflight.RequiredBytes`／`DiskSpaceMessage` 單元測試；小容量隨身碟實測 W |
| 取消：程序結束、無 `.partial`、可立即再跑 | A+W | 整合測試 `CancelLeavesNoPartialAndNoOutput`；介面 W |
| 燒入中關閉視窗：確認、清理乾淨 | W | `OnFormClosing` 已寫；從未執行 |
| 引擎缺失／缺一檔／不符／讀取失敗：引導指名、預覽與燒入停用附理由、不執行不符檔案、不崩潰；拖影片不探測、不誤報「讀不懂影片」 | W（待 S3 單元測試） | 單一引擎閘門＋逐檔狀態機；四路徑零執行假 runner 測試；真機引導段 W |
| 硬體加速：探測成功完成燒入／無 GPU 自動退回並告知 | W | `HardwareProbe` 邏輯有單元測試；實機 GPU W。結果：＿＿＿＿ |
| 1 分鐘與 5 秒短片的燒入與預覽；預覽起點不超出片長 | A+W | `PreviewWindow` 5 項測試（含 5 秒片）；實跑 W |

## 14.4 散布與體驗

| 項目 | 狀態 | 依據／結果 |
|---|---|---|
| 全新下載／私下交付 zip（Mark-of-the-Web）：SmartScreen 步驟可完成（兩份 exe 可能各出現一次） | W | 使用說明.txt 第四節已寫該步驟；私下交付附驗收卡 |
| Windows Defender 未攔截（記錄；誤判依 §10.2 處置） | W | 結果：＿＿＿＿ |
| 高 DPI 125%／150% 無裁切 | W | manifest 為 PerMonitorV2；版面用 TableLayoutPanel／AutoSize；從未目視 |
| 引擎引導：缺失→按直連按鈕下載釘版 zip→放置兩 exe→重新檢查→就緒；稍後→常駐入口再進入；鍵盤 Tab／Esc／Enter 不誤觸下載 | W | 引導規格（狀態機、稍後再進入、重新檢查語意、DPI／鍵盤契約）；真機第一次 W |
| 先驗證後執行（建置端＋GUI 端）：hash 不符永不執行；建置端負向（雜湊不符、快取污染、zip-slip）符合預期 | A+W | 建置端 `build\test-pin-flow.ps1` 靜態鎖順序；GUI 端單一引擎閘門待 S3 測試；PowerShell／真機執行 W |
| 程式本身不連網：無 HttpClient／Socket 等網路 API，僅使用者按引導按鈕時以 Process.Start 開瀏覽器下載引擎 | A+W | 程式碼 grep 靜態檢查；真機下載段與燒入段分開記錄 W |
| 雙版 zip 內容：公開版恰 4 檔零引擎、個人版恰 7 檔、GUI exe 逐字相同、SHA256SUMS 相符 | W | 上傳前 allowlist 斷言＋回收逐檔核對；個人版逐檔出處表；實際產出 W |
| 使用說明.txt 共用分流（先看資料夾有無 ffmpeg.exe）由非開發者照做：公開版完成引擎放置＋一次預覽、個人版完成一次燒入 | W | 找一位未參與開發者實測（公開後） |

## 14.0 授權與產物清單（雙版）

| 項目 | 狀態 |
|---|---|
| 公開版 zip 恰 4 檔（GUI exe、NOTICES、使用說明、MIT `LICENSE.txt`），零 ffmpeg／ffprobe／`LICENSE-ffmpeg.txt`／原始碼包 | W：上傳前 allowlist 斷言＋回收核對，實際產出未做 |
| 個人版 zip 恰 7 檔，逐檔出處（共用 4 檔取公開 zip、兩 exe＋`LICENSE-ffmpeg.txt` 自重下載重驗的釘版 zip），未進 repo／artifact／公開連結 | W：組裝腳本斷言＋逐檔 hash 表，未做 |
| `THIRD-PARTY-NOTICES.txt`：不隨附前提、嚴格 pin、版本／URL／三 hash、configuration 行、版權、GPLv3、條件式授權全文位置；無原始碼包 token 殘留 | A+W：範本已改寫（S3 文件矩陣）；實際產出與 token 替換 W |
| 使用說明共用分流＋引擎取得章節＋FAQ；直連文案「下載 ffmpeg-9.0.2-essentials_build.zip（gyan 官方發佈）」與 URL／pin 檔名一致 | A+W：說明已改寫；真機照做 W |
| 三 hash＋兩大小證據完成，pin 無原始碼包欄位 | **未完成**：見 `docs/ffmpeg-pin-evidence.md` 證據表 |
| 關於頁：引擎狀態條件式措辭（未就緒顯示期望版本＋狀態＋開啟引導；不無條件宣稱授權全文在程式資料夾） | W：待 S3 實作與目視 |
| 嚴格 pin：其他版本引擎拒絕執行、無逃生門 | W：待 S3 閘門測試與真機不符路徑 |
| GUI 原始碼 MIT 並附 LICENSE（zip 內名 `LICENSE.txt`） | A |
| 私下驗收卡隨交付附上（hash 預填、整包升級、過期重傳、被隔離自救、雙版分辨），填好的卡不進公開產物 | W：範本已備（`docs/private-delivery-card.template.md`），實際交付未做 |

## 規格偏離與衝突裁決

- **`-ss` 位置**：規格 §8.5 把預覽的 `-ss` 放在輸入前，但實測這樣字幕時間軸會整體晚 ss 秒（字幕錯位、常落到預覽區間外）。改放在 `-i` 之後；預覽與正式其餘參數相同。這是**刻意偏離，不要改回**（`PreviewSeekMustFollowTheInputNeverPrecedeIt` 測試鎖住）。代價：起點很晚時預覽較慢。
- **取消**：規格同時要求 `-nostdin` 與「送 `q`」。`-nostdin` 讓 `q` 無效，因此送 `q`、等 2 秒、再強制結束，並刪除 `.partial`。
- **§4.2 選填功能**：未做（規格標為選填）。
- **引擎替換改嚴格 pin**：規格 §12.5 允許更換引擎；雙版路線改為只接受釘版兩 exe
  （大小＋hash＋版本全核對、核對前不執行、無逃生門）。代價：gyan 同版重打包即判定不符，
  升級引擎隨新版小程式走證據與真機矩陣。

## 真機驗收記錄（修正規格 §5）

**全部未做。** 以下是要填的記錄表；不得在沒做的項目上打勾。私人影片與字幕不要上傳，只記錄檔名、大小、SHA-256 與規格。

### 環境與測試素材

| 項目 | 記錄 |
|---|---|
| Windows 版本與組建、CPU、GPU、RAM | |
| 顯示縮放（引導與主視窗各檔） | |
| 雙版 zip 檔名、大小、SHA-256（對驗收卡預填值） | |
| 是否安裝 Noto Sans TC | |
| 短片與字幕的檔名、大小、SHA-256 | |
| 55 分鐘案例規格（預期 1024×768、745 段 ASS；不同就記錄差異） | |

### 產物核對（真機前，Hana 記錄）

- [ ] 公開版 artifact：上傳前 allowlist 斷言證據、exact 三檔、SHA256SUMS 重算相符。
- [ ] 公開 zip 恰 4 檔、條目 `/` 分隔、零 ffmpeg／ffprobe／`LICENSE-ffmpeg.txt`／原始碼包；GUI exe hash 記錄。
- [ ] 個人 zip 恰 7 檔、逐檔出處與 hash 表、共用 4 檔＝公開版、兩 exe＝pin（含大小）、
      `LICENSE-ffmpeg.txt` hash＝證據記錄；組裝與交付未經公開管道。
- [ ] 完整 `-version` 與 configuration 清單逐項判定；精確測試數字；deterministic 可重現實測記錄。
- [ ] 私下驗收卡預填完成（雙 zip 檔名／大小／hash），連結只經原對話交付。

### 第一次真機：公開版引導（無引擎資料夾先做，截圖後才解個人版）

- [ ] 解壓前以驗收卡指令核對公開 zip SHA-256；解壓到 `測試-公開版\`，雙擊 exe，SmartScreen 步驟完成。
- [ ] 引導缺失態截圖（指名兩檔）→ 按直連按鈕下載釘版 zip → 解壓複製兩 exe 到程式資料夾
      → 重新檢查 → 就緒截圖 → 一次預覽成功（證明自抓引擎可燒）。
- [ ] 缺一檔（只放 ffmpeg、缺 ffprobe）：指名缺失、預覽／燒入停用附理由。
- [ ] 不符路徑：先備份原檔、複製 ffprobe 改名 ffmpeg 造不符 → 不符訊息且不執行、
      拖影片不探測不誤報 → 還原原檔、重新檢查回就緒截圖。
- [ ] 稍後段：稍後 → 停用＋理由 → 常駐「設定燒入引擎」入口再進入 → 重新檢查成功。
- [ ] 鍵盤段：Tab 走四按鈕、Esc＝稍後、Enter 不誤觸下載。
- [ ] 個人版就緒確認：解壓到 `測試-個人版\`，核對 zip hash 後雙擊 → 直接就緒截圖。

### 第二次真機：DPI＋短片主流程（個人版燒，全過才跑長片）

準備網頁匯出的 ASS：字級 28、離底 8%、黃字；短片至少含第一段字幕不在片頭的案例。

- [ ] 解壓正式 zip 到含中文與空白的路徑，雙擊 exe；SmartScreen 依使用說明完成；記錄 Defender 是否攔截。
- [ ] DPI：引導對話框 100／125／150% 各一張（缺失態）＋150% 不符態一張；主視窗 100／125／150% 各一張＋150% 最小視窗，無裁切。
- [ ] 拖入影片＋ASS 兩種順序、一次拖兩個，配對正確。
- [ ] 不調整先做 10 秒預覽，再燒全片；同時間點截圖比對文字、時機、顏色、字高比例、離底比例。
- [ ] 預覽字幕出現時機與全燒一致（`-ss` 在 `-i` 後）。
- [ ] 原 ASS 與原影片雜湊不變。
- [ ] 改字級、九宮格位置、邊距、關鍵字上色；預覽與全燒一致；回復後回到原樣。
- [ ] SRT 預設、Big5 SRT、UTF-8 BOM SRT 各一例；SRT 字面 `\N`／`\n`／`\h` 不被誤解讀。
- [ ] 中文＋空白＋括號＋單引號檔名成功；預覽開啟與 Explorer 定位成功。
- [ ] 奇數解析度、無音軌、MKV Opus 轉 AAC、損壞影片、不支援檔：各有人話結果且不崩潰。（引擎缺失／不符已在第一次引導段驗）
- [ ] 燒入中取消與關閉視窗：ffmpeg 結束、無 `.partial`、暫存刪除、可立即重跑。
- [ ] 硬體加速勾選：記錄探測的編碼器與成功或退回提示；取消勾選後軟體路徑正常。
- [ ] 損壞 ASS 的錯誤詳情不含字幕文字。

### WYSIWYG 專項（規格 §9.8、§14.2）

- [ ] 樣式區預設值等於網頁 ASS 設定。
- [ ] 未調整副本的 Style 原值不變；BOM／Big5 只有編碼正規化。
- [ ] 文字內容與出現時機完全相同；顏色色值相同（BGR 沒寫反）。
- [ ] 字高佔畫面高度的比例相同（容許字型度量小差）；離邊緣距離比例差 ≤1% 畫面高度。
- [ ] 描邊銳利度與斷行點可有引擎差異，但不溢出、不影響閱讀。
- [ ] 4:3 影片＋PlayRes 1280×720 ASS 不調整燒入，比例正確；非 720 PlayRes 未調整無字級漂移，調整後換算正確。
- [ ] 多 Style 只改主要樣式；樣式損壞時降級為原樣燒入。

### 第三次真機：55 分鐘長片（個人版燒，短片全過才跑）

| 項目 | 記錄 |
|---|---|
| 設定（平衡檔、硬體加速預設關） | |
| 開始、結束時間、總耗時、速度倍率、輸出大小 | |
| 輸出可播放；頭／中／尾各抽查至少 3 段，文字與時機正確 | |
| 音畫同步；音訊 copy 時 ffprobe 證明編碼與來源相同，否則記錄轉 AAC 的原因 | |
| 原影片與原字幕的雜湊不變 | |
| 同名輸出自動加序號，不覆寫舊檔 | |
| 暫存與 `.partial` 清理乾淨 | |
| 若勾選硬體加速另跑：與軟體結果分開記錄，不混稱 | |
