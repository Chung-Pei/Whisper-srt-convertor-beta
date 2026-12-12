# 字幕燒入小程式（WhisperBurninHelper）

把校對好的字幕（ASS / SRT）燒進影片的 Windows 小工具。免安裝；雙版共用同一份 GUI 程式，
差別只在包裝與燒入引擎是否已在資料夾裡（見「雙版產物」）。
規格：「字幕燒入小程式（Windows）— 實作規格」v1.2，兩處刻意偏離見「規格偏離」。

> **目前狀態**：雙版路線已定案（個人私下版＋公開自抓連結版），文件與程式正依此組裝中。
> C# 程式尚未完成 Windows 編譯／真機驗收；ffmpeg 釘版三個 hash 尚未全部完成實量核對
> （見 `docs/ffmpeg-pin-evidence.md`）；雙版 zip 尚未產出。
> 現階段**不建立 tag、不發佈 Release、不上網頁下載列**；個人版只私下交付使用者本人，
> 公開版只備齊停放。文件同步狀態見 `docs/DOC-MATRIX.md`，驗收狀態見 `docs/ACCEPTANCE.md`。

## 雙版產物

兩版 GUI exe 必須逐字相同（hash 對照），共用同一份使用說明與 THIRD-PARTY-NOTICES，
以「先看資料夾裡有沒有 `ffmpeg.exe`」分流。根資料夾都是「字幕燒入小程式」。

| 項目 | 個人私下版 | 公開版 |
|---|---|---|
| 檔名 | `WhisperBurninHelper-win64-personal.zip` | `WhisperBurninHelper-win64.zip` |
| 內容（恰） | `WhisperBurninHelper.exe`、`ffmpeg.exe`、`ffprobe.exe`、`LICENSE-ffmpeg.txt`、`THIRD-PARTY-NOTICES.txt`、`使用說明.txt`、`LICENSE.txt`（MIT）＝7 檔 | `WhisperBurninHelper.exe`、`THIRD-PARTY-NOTICES.txt`、`使用說明.txt`、`LICENSE.txt`（MIT）＝4 檔 |
| ffmpeg 來源 | 組裝時自 gyan 官方釘版 zip 取出，hash 全驗 | 使用者自抓：引導按鈕直連釘版 zip，放置後程式驗 hash／版本 |
| 交付 | 只以私下檔案連結交付使用者本人，附私下驗收卡（範本 `docs/private-delivery-card.template.md`，填好的卡不進公開產物） | 現階段不公開交付；打包 artifact 僅供回收核對與真機驗引導（真機亦私下交付） |
| 禁止 | 進公開 repo、Actions artifact、Release、網頁下載列或任何公開連結 | 含任何 ffmpeg／ffprobe 二進位、`LICENSE-ffmpeg.txt` 或原始碼包資產 |

公開版不隨附引擎，第一次開啟會出現引導：按「下載 ffmpeg-9.0.2-essentials_build.zip（gyan 官方發佈）」
（按下後瀏覽器直接開始下載），解壓後把 `bin` 內的 `ffmpeg.exe`、`ffprobe.exe`
（建議連同 `LICENSE` 改名 `LICENSE-ffmpeg.txt`）複製到程式資料夾，再按「重新檢查」。
引擎遺失或不正確時個人版也會出現同一引導，可照步驟自救。

**嚴格 pin**：程式只接受釘版的 `ffmpeg.exe`／`ffprobe.exe`（大小、SHA-256、版本字串全核對，
核對通過前不執行任一支），其他版本拒絕執行，沒有「仍要使用」逃生門。
已知代價：gyan 同版重打包即會判定不符；升級引擎＝新版小程式（新 pin）重跑證據與真機矩陣。

## 重點行為

- **所見即所輸出**：網頁匯出 ASS 的樣式（字型、大小、位置、顏色）原樣承接；不動任何調整，
  燒入結果等於網頁預覽（保證範圍為網頁匯出 ASS，不宣稱像素級相同）。
- 選填調整：字型大小（720p 基準 12–48）、九宮格位置＋離邊緣距離、SRT 字幕顏色、單一關鍵字上色。
- 10 秒預覽與正式燒入共用同一個指令組裝函式（`FfmpegCommand.BuildBurnArgs`），只差起點、長度與輸出檔名。
- **不連網的精確口徑**：GUI 程式本身不發網路請求、不遙測、不自動下載引擎
  （無 HttpClient／Socket 等網路 API）；唯一的例外是使用者按下引導的下載按鈕時，
  程式以 `Process.Start` 開啟瀏覽器下載釘版引擎 zip。下載完成後燒入全程離線。
- 原字幕檔不會被修改；暫存檔只放在 `%TEMP%` 並在成功、失敗、取消時清除。
- 只用 GUI exe 同目錄的引擎，不改用 PATH 上的 ffmpeg。

## 規格偏離

- **預覽 `-ss` 位置**：規格 v1.2 把預覽的 `-ss` 放在 `-i` 之前，實測字幕時間軸會整體晚 ss 秒
  （字幕錯位、常落到預覽區間外）。實作改放在 `-i` 之後，**不要改回**；代價是預覽起點很晚時較慢。
- **引擎替換自由改嚴格 pin**：規格 §12.5 允許使用者更換引擎；雙版路線改為嚴格 pin
  （見上），以已驗證路徑優先。

## 專案結構

```
burnin-helper/
├─ src/WhisperBurninHelper/      GUI（WinForms，net48，x64，零 NuGet）
│  ├─ Core/                      不依賴 UI 的邏輯（引擎閘門／狀態機、ffmpeg 指令、ASS/SRT、進度、預檢、錯誤訊息）
│  └─ UI/                        視窗與控制項（程式碼建立，無設計工具檔；含引擎引導對話框）
├─ tests/WhisperBurninHelper.Tests/   自帶迷你測試執行器（零 NuGet），連結 Core 原始碼
├─ build/                        build.ps1 · run-tests.ps1 · pin-ffmpeg.ps1 · test-pin-flow.ps1 · lib/ffmpeg-verify.ps1
├─ docs/                         使用說明、NOTICES／Release 說明範本、驗收清單、釘版證據、文件矩陣、私下驗收卡範本
├─ dev-verification/             Python 參考實作、libass 渲染檢查與靜態檢查（開發證據，不屬於產品）
├─ ffmpeg-pin.json               釘版 ffmpeg 的預期值（三 hash＋兩 exe 預期大小，見證據文件）
├─ CHANGELOG.md · LICENSE
```

GitHub Actions 工作流程放在主 repo **根目錄**的 `.github/workflows/`（GitHub 只讀那裡），
`burnin-helper/` 裡沒有副本。現行只保留 `helper-ci`（不下載 ffmpeg）與 `helper-package`
（打包公開版 artifact）；`helper-release` 本輪不合入，未來決定公開時才以新 PR 重建
draft 兩段式版。個人版永不由 workflow 產出、永不上傳 artifact。

## 本機建置

需求（開發者）：Windows 10/11 x64、**.NET SDK**（`dotnet build` 用）與
**.NET Framework 4.8 Developer Pack／targeting pack**（Visual Studio 2022 的
「.NET 桌面開發」工作負載已含）。一般使用者不需安裝 SDK 或 .NET
（Windows 10 1903 以上已內建 .NET Framework 4.8）。

**Visual Studio 2022**：開啟 `src\WhisperBurninHelper\WhisperBurninHelper.csproj`，組態選 Release | x64，建置。

**命令列**（PowerShell）：

```powershell
dotnet build .\src\WhisperBurninHelper\WhisperBurninHelper.csproj -c Release -o .\build\out
# 或用 MSBuild：
msbuild .\src\WhisperBurninHelper\WhisperBurninHelper.csproj /p:Configuration=Release
```

專案不依賴任何需另外下載的套件（零 NuGet）。要在本機直接執行，把釘版的
`ffmpeg.exe`、`ffprobe.exe` 放在 `WhisperBurninHelper.exe` 同一資料夾；
版本或 hash 不符時程式會拒絕執行並顯示引導（嚴格 pin）。

## 測試

```powershell
# 單元測試（不需要 ffmpeg）
powershell -ExecutionPolicy Bypass -File .\build\run-tests.ps1
# 連同整合測試（用真的釘版 ffmpeg 燒短片）
powershell -ExecutionPolicy Bypass -File .\build\run-tests.ps1 -FfmpegDir C:\tools\ffmpeg\bin
# 只跑名稱含關鍵字的測試
powershell -ExecutionPolicy Bypass -File .\build\run-tests.ps1 -Filter Keyword
```

沒有設定 `-FfmpegDir` 時，整合測試顯示 SKIP，不算失敗。
精確通過門檻與 SKIP 逐項核對見 `docs/ACCEPTANCE.md`。

## 釘版 ffmpeg（三 hash 證據）

`ffmpeg-pin.json` 放的是**預期值**，根信任值（zip SHA-256）必須來自下載檔以外的獨立來源，
兩個 exe 的 hash 與預期大小只能由已驗證的 zip 串流量測衍生。順序是「先驗證、後執行」：
下載後先比對 zip hash，相符才量測兩 exe；hash 核對通過前不執行下載來的檔案（包含 `-version`）。
版本字串要到打包 runner 實際執行 `-version` 時才算驗證。

目前三個 hash 的來源、狀態與判定規則（不符時停、不就地改值）都在
`docs/ffmpeg-pin-evidence.md`。升級 ffmpeg＝改 pin 版本與網址、清空三 hash 與大小、
重做證據文件、重跑 `docs/ACCEPTANCE.md` 驗收矩陣，並隨新版小程式交付。

## 打包

本機打包（輸出到 `dist\`，只產公開版）：

```powershell
powershell -ExecutionPolicy Bypass -File .\build\build.ps1
```

流程：建置 GUI → 驗證釘版 ffmpeg 雜湊（建置期測試用，不進公開產物）→ 跑測試（含整合測試）
→ 組公開版 zip（恰 4 檔，零 ffmpeg）＋`SHA256SUMS.txt`（zip＋exe 兩行）
＋`release-notes.md` 草稿（休眠範本產出，現階段不發佈）。

**GitHub Actions**（主 repo 根目錄 `.github/workflows/`）：

- `helper-ci.yml`：建置並跑單元測試與靜態鎖；**不下載 ffmpeg**。權限只有 `contents: read`。
- `helper-package.yml`：手動 dispatch 打包公開版 artifact；只有這個 workflow 於建置期
  下載釘版 ffmpeg 跑整合測試（hash 先驗、引擎目錄在 dist／stage 之外、永不複製進 stage）。
  上傳前 allowlist 斷言：dist 恰 3 檔、全 dist 無 ffmpeg／ffprobe／`LICENSE-ffmpeg*`／原始碼包、
  artifact 逐檔 exact 路徑上傳（禁 glob）；斷言失敗不上傳。
- 個人版在本機組裝：共用 4 檔取自已驗證的公開版 zip，兩 exe 與 `LICENSE-ffmpeg.txt`
  自組裝時重下載並重驗的 gyan 釘版 zip 取出；只私下交付，不進 artifact。

未來若決定公開發佈，才走 tag／draft Release／網頁下載列關卡（逐關確認，現不執行）；
屆時 Release 資產恰 2 檔（公開版 zip＋`SHA256SUMS.txt`）。

## 版本號

唯一來源是 `src\WhisperBurninHelper\Properties\AssemblyInfo.cs`。
關於頁、錯誤詳情、zip 說明都讀這裡；版本一致性檢查涵蓋 AssemblyInfo、manifest、
測試 csproj 與 CHANGELOG 首段。

## 執行檔名稱

zip 內的程式檔名是英文的 `WhisperBurninHelper.exe`（減少路徑編碼風險）；
視窗標題與根資料夾名稱是中文「字幕燒入小程式」。公開版 zip 內的 MIT 授權檔名為
`LICENSE.txt`（來源為 repo 內的 `LICENSE`，打包時複製改名）。

## 授權

本程式 MIT（見 `LICENSE`）。公開版不隨附 ffmpeg；使用者自 gyan 官方發佈取得的
ffmpeg／ffprobe 副本為 GPLv3，版本、來源、hash 核對值與條件式授權全文位置見
zip 內的 `THIRD-PARTY-NOTICES.txt`（資料夾裡有 `LICENSE-ffmpeg.txt` 時全文在該檔，
沒有時在下載的引擎 zip 內）。個人私下版前提僅為使用者本人自用、私下交付；
前提改變（要給他人、要公開）立即停用該路徑，改走公開版。授權段落為工程整理，非法律意見。
