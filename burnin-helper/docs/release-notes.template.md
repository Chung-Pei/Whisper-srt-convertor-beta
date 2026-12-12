<!-- 休眠範本（現階段不發佈）：公開版目前只備齊、不建立 Release、不上網頁下載列。
     本範本產出的 release-notes.md 只是打包核對用的草稿，不得直接當成發佈說明使用。
     未來決定公開發佈時，須先移除本註解與下方「草稿」標示，並逐項核對版本、連結與 SHA-256。 -->

## 字幕燒入小程式 {{VERSION}}（發佈說明草稿，尚未發佈）

把校對好的字幕（ASS / SRT）燒進影片的 Windows 小工具。免安裝；公開版不隨附燒入引擎，
第一次使用需要照程式引導下載一次引擎（見下方「燒入引擎」），之後燒入不需要網路。

### 變更

{{CHANGES}}

### 下載

- `{{ZIP_NAME}}`：Windows 10 1903（64 位元）以上、Windows 11（64 位元）。不需另外安裝 .NET。
  zip 內含 `WhisperBurninHelper.exe`、`THIRD-PARTY-NOTICES.txt`、`使用說明.txt`、`LICENSE.txt`，
  不含 ffmpeg / ffprobe。
- `SHA256SUMS.txt`：zip 與 exe 的 SHA-256。

### 燒入引擎（第一次使用下載一次）

公開版不隨附 FFmpeg 引擎。第一次開啟程式會出現引導視窗，按
「下載 {{FFMPEG_ZIP_FILE_NAME}}（gyan 官方發佈）」按鈕，
或直接開啟下載網址：
{{FFMPEG_ZIP_URL}}

下載後解壓縮，把 `bin` 資料夾裡的 `ffmpeg.exe`、`ffprobe.exe` 複製到程式資料夾
（`WhisperBurninHelper.exe` 旁邊），再按「重新檢查」。
引擎版本是嚴格指定的（`{{FFMPEG_VERSION}}`，gyan.dev essentials 正式版）：
其他版本會被判定不正確、拒絕執行。程式會在執行前核對兩個檔案的 SHA-256 與版本。
詳細步驟與常見錯誤見 zip 內的 `使用說明.txt` 第二節。

### 第一次執行會出現藍色警告

Windows SmartScreen 會顯示「Windows 已保護您的電腦」，因為本程式沒有購買簽章憑證。請點「其他資訊」→「仍要執行」。
請只從正式發佈頁面下載，並核對 SHA-256。

### SHA-256

```
{{ZIP_SHA256}}  {{ZIP_NAME}}
{{EXE_SHA256}}  WhisperBurninHelper.exe
```

PowerShell 核對指令：

```powershell
Get-FileHash -Algorithm SHA256 .\{{ZIP_NAME}}
```

### 系統需求

Windows 10 1903（64 位元）以上，或 Windows 11（64 位元）。
程式本身不連網、不蒐集資料；只有你按下引導視窗的下載按鈕時，程式會開啟瀏覽器下載燒入引擎。
