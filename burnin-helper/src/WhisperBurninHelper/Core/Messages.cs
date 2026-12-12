namespace WhisperBurninHelper.Core
{
    // §5.2 / §10.2 人話訊息（zh-TW）。格式：發生什麼事＋使用者能做什麼。主介面不出現 ffmpeg 術語。
    public static class Messages
    {
        public const string UnsupportedDrop = "這個檔案不是支援的影片或字幕格式。影片請用 MP4/MKV/MOV/WebM/AVI，字幕請用 ASS/SRT。";
        public const string VideoUnreadable = "讀不懂這個影片檔，可能已損壞或不是影片。請換一個檔案試試。";
        public const string SubtitleUnreadable = "字幕檔讀不懂，請確認是 ASS 或 SRT 格式，且內容完整。";
        public const string SrtUnreadable = "字幕檔讀不懂，請確認是 SRT 格式。";
        public const string EngineMissing = "燒入需要 FFmpeg 引擎，本程式沒有附帶。請按「設定燒入引擎」，依引導下載釘版檔案並放進程式資料夾。";
        public const string EngineIncomplete = "引擎檔案不完整或不正確（大小、雜湊或版本與釘版不符）。請按「設定燒入引擎」，依引導重新下載釘版檔案；本程式只使用釘版引擎，沒有使用其他版本的選項。";
        public const string FolderNotWritable = "影片所在資料夾不能寫入。請把影片移到桌面或文件資料夾再試。";
        public const string HwUnavailable = "這台電腦的顯示卡不支援硬體加速，已改用一般模式繼續。";
        public const string BurnFailed = "燒入失敗。常見原因：影片損壞、磁碟空間不足、字幕檔異常。可按『複製錯誤詳情』回報，或先試 10 秒預覽確認。";
        public const string BurnFailedHardwareAdvice = "已勾選快速模式（硬體加速）時，建議取消勾選後重試。";
        public const string KeywordIllegal = "關鍵字不能包含 { } \\ 這三個符號，請改用一般文字。";
        public const string KeywordNotFound = "字幕裡找不到這個詞，燒入時不會有上色效果。";
        public const string KeywordConfirm = "特定字上色的關鍵字含有不能用的符號（{ } \\），這次燒入不會上色。要繼續嗎？";
        public const string StyleUnreadable = "讀不到字幕樣式，將依字幕檔原樣燒入。";
        public const string CenterNeedsNoDistance = "置中時不需距離";
        public const string Cancelled = "已取消，沒有產生輸出檔。";
        public const string AntivirusBlocked = "引擎檔案的雜湊已驗證相符，但啟動被系統或防毒軟體攔下了。請在防毒軟體中允許本程式與程式資料夾內的 ffmpeg.exe、ffprobe.exe，再按「重新檢查」。";
        public const string AudioConverted = "音訊已轉換為 AAC。";
        public const string CloseWhileRunning = "燒入進行中，確定要取消並關閉嗎？";
        public const string RenameFailedPrefix = "影片已燒好，但無法改成正式檔名（檔案可能被占用）。暫存檔保留在：";
        public const string StalledHint = "很久沒有進度了，可能卡住。可以按『取消』結束後重試。";
        public const string SelectBoth = "請先選好影片和字幕檔。";
        public const string StyleGroupTitle = "字幕樣式（不調整就依網頁設好的樣子燒入）";
        public const string PreviewHint = "建議先看 10 秒預覽，確認跟網頁看到的一樣再燒全片";
        public const string PathPrivacyNote = "詳情含檔案路徑，分享前請留意。";
        public const string Offline = "本程式本身不連網、不蒐集資料；只有你按下引導中的下載按鈕時，才會開啟瀏覽器下載引擎。";

        public const string ResultFileMissing = "找不到輸出檔，可能已被移動或刪除。";
        public const string FileMissing = "找不到影片或字幕檔，可能已被移動或刪除。請重新選取。";
        public const string OutputSameAsInput = "輸出檔名和影片相同，無法繼續。請把影片改個檔名再試。";
        public const string KeywordUnavailable = "讀不到字幕內容，無法使用特定字上色（不影響燒入）。";
        public const string NeedVideo = "請再拖入影片檔。";
        public const string NeedSubtitle = "找不到同名字幕，請再拖入字幕檔（ASS 或 SRT）。";
        public const string Preparing = "準備中…";
        public const string Burning = "燒入中…";
        public const string Ready = "就緒";
        public const string Done = "完成！";
        public const string CheckingEngine = "驗證引擎中…";
        public const string EngineReadyStatus = "燒入引擎已就緒";
        public const string EngineNotReady = "燒入引擎尚未就緒，預覽與燒入已停用。請按「設定燒入引擎」依引導完成設定。";
        public const string VideoPendingEngine = "引擎就緒後自動讀取";
        public const string OutputMissingBlocked = "燒入回報完成卻找不到輸出檔，可能被防毒軟體隔離。請檢查防毒軟體紀錄，允許本程式與引擎後，按「設定燒入引擎」重新檢查再試。";
        public const string UnexpectedError = "發生未預期的錯誤。請關掉程式重開再試；若一再發生，請按『複製錯誤詳情』回報。";

        // 字型提示：只在實際改用微軟正黑體時顯示；「無法確認」不宣稱「未安裝」
        public static string FontNote(FontState state)
        {
            if (state == FontState.NotInstalled) return "字型：微軟正黑體（系統未安裝 Noto Sans TC，自動替代）";
            if (state == FontState.Unknown) return "字型：微軟正黑體（無法確認系統字型，已改用微軟正黑體）";
            return null;
        }

        public static string SkippedBlocks(int count)
        {
            return "有 " + count + " 段字幕格式不正確，已略過。";
        }

        public static string AutoFoundSubtitle(string fileName)
        {
            return "已自動找到字幕：" + fileName;
        }

        public static string MainStyleNote(string styleName)
        {
            return "調整套用到主要字幕樣式（" + styleName + "）";
        }

        public static string KeywordFound(int matches, int segments)
        {
            return "找到 " + matches + " 處（" + segments + " 段）";
        }

        // 條件式措辭（MF-8）：依引擎實際狀態與 LICENSE 檔是否在場，不無條件宣稱。
        public static string AboutFfmpeg(string version)
        {
            return "本程式使用 FFmpeg（GPLv3 授權），版本 " + version
                + "。本程式沒有附帶 FFmpeg；引擎由你依引導自 gyan 官方發佈取得。";
        }

        public static string AboutFfmpegNotReady(string expectedVersion, string statusSummary)
        {
            return "燒入引擎尚未就緒。期望版本：" + expectedVersion + "。目前狀態：" + statusSummary
                + "本程式沒有附帶 FFmpeg；請按「開啟引導」依步驟下載釘版檔案放進程式資料夾。";
        }

        public static string AboutLicenseFiles(bool licensePresent, bool noticesPresent)
        {
            string license = licensePresent
                ? "FFmpeg 的 GPLv3 全文見程式資料夾內的 LICENSE-ffmpeg.txt。"
                : "程式資料夾內目前沒有 LICENSE-ffmpeg.txt；依引導放置引擎時，建議把 zip 內的 LICENSE 改名為 LICENSE-ffmpeg.txt 一起複製進來。";
            string notices = noticesPresent
                ? "第三方元件資訊見程式資料夾內的 THIRD-PARTY-NOTICES.txt。"
                : "程式資料夾內目前沒有 THIRD-PARTY-NOTICES.txt。";
            return license + notices;
        }

        // 啟動失敗分類的人話訊息（不再全部說成防毒）。
        public static string EngineStartFailure(EngineExecutionFailure failure)
        {
            switch (failure)
            {
                case EngineExecutionFailure.StartFailedNotFound:
                    return "引擎檔案在驗證後不見了（可能被移走或被防毒軟體隔離）。請按「設定燒入引擎」重新檢查。";
                case EngineExecutionFailure.StartFailedBlocked:
                    return AntivirusBlocked;
                case EngineExecutionFailure.StartFailedInvalidProgram:
                    return "引擎檔案不是有效的 Windows 程式。請按「設定燒入引擎」，依引導重新下載釘版檔案。";
                case EngineExecutionFailure.Timeout:
                    return "引擎執行確認逾時。請按「設定燒入引擎」重新檢查；仍失敗請複製診斷資訊回報。";
                default:
                    return "引擎啟動失敗。請按「設定燒入引擎」重新檢查；仍失敗請複製診斷資訊回報。";
            }
        }
    }
}
