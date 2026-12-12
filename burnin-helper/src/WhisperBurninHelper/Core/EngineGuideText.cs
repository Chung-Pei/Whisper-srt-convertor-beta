using System;
using System.IO;
using System.Text;

namespace WhisperBurninHelper.Core
{
    // 引導對話框文字（計畫 §3.3）：放 Core 讓連結三者一致、步驟陷阱、期望
    // 大小/版本、不可寫與 zip 預覽警告都能單元測試。UI 只負責版面與按鈕行為。
    public static class EngineGuideText
    {
        // 一句話（中性：個人版引擎遺失時亦成立）＋逐檔狀態＋下一步。
        public static string BuildMessage(EngineStatus status)
        {
            var sb = new StringBuilder();
            sb.AppendLine("燒入需要 FFmpeg 引擎，本程式沒有附帶（或引擎不見了／不正確）。請下載一次放進程式資料夾，之後不用再管。");
            sb.AppendLine();
            sb.AppendLine("目前狀態：" + status.Summary);
            sb.AppendLine(status.NextStep);
            sb.AppendLine();
            sb.AppendLine("程式本身不連網；只有你按下下面的下載按鈕時，才會開啟瀏覽器開始下載。每次開啟程式時若引擎仍未就緒，這個引導會再次出現。");
            return sb.ToString().TrimEnd();
        }

        public static string BuildSteps(EnginePinValues pin, string programFolder, bool folderWritable)
        {
            var sb = new StringBuilder();
            sb.AppendLine("步驟：");
            sb.AppendLine("1. 按「" + pin.DownloadButtonText + "」，瀏覽器會開始下載 " + pin.ZipFileName + "（通常在「下載」資料夾）。");
            sb.AppendLine("2. 把下載的 zip 解壓縮。");
            sb.AppendLine("3. 把解壓後 bin 資料夾內的 ffmpeg.exe、ffprobe.exe 複製到程式資料夾（路徑見下方；建議連同 LICENSE 改名為 LICENSE-ffmpeg.txt 一起複製）。");
            sb.AppendLine("4. 回到這裡按「重新檢查」。");
            sb.AppendLine();
            sb.AppendLine("放對的檢查點：");
            sb.AppendLine("・兩個檔案都要，不要改名，放在程式 exe 旁邊，不是 bin 子資料夾裡，也不要多包一層資料夾。");
            sb.AppendLine("・不要抓 full／shared 版、.7z 檔或最新版；檔名要是 " + pin.ZipFileName + "。");
            sb.AppendLine("・若檔案總管隱藏副檔名，認圖示與大小：ffmpeg.exe 應為 " + ExpectedSize(pin.FfmpegSize)
                + "，ffprobe.exe 應為 " + ExpectedSize(pin.FfprobeSize) + "。");
            sb.AppendLine("・期望版本：" + pin.VersionString + "。本程式只使用這個釘版引擎，沒有使用其他版本的選項；覆蓋舊檔時選「取代」。");
            if (!folderWritable)
            {
                sb.AppendLine();
                sb.AppendLine("注意：程式資料夾目前不能寫入。請先把整個程式資料夾移到桌面或文件資料夾，再把引擎檔複製進去；不要複製到不能寫入的位置。");
            }
            if (LooksLikeZipPreviewOrTemp(programFolder))
            {
                sb.AppendLine();
                sb.AppendLine("注意：程式目前看起來是從暫存位置開啟的（可能直接在 zip 預覽裡雙擊）。請先把整個 zip 解壓縮到桌面或文件資料夾，再從那裡開啟程式並放置引擎檔。");
            }
            return sb.ToString().TrimEnd();
        }

        private static string ExpectedSize(long size)
        {
            return size > 0 ? EngineFileResult.Bytes(size) : "（驗證資料未內嵌）";
        }

        // zip 預覽雙擊時 Windows 會把程式解到 %TEMP% 下執行；引擎放進去也會消失。
        public static bool LooksLikeZipPreviewOrTemp(string programFolder)
        {
            if (string.IsNullOrEmpty(programFolder)) return false;
            try
            {
                string temp = Path.GetTempPath();
                if (!string.IsNullOrEmpty(temp)
                    && programFolder.StartsWith(temp, StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }
            }
            catch (ArgumentException)
            {
            }
            catch (IOException)
            {
            }
            return programFolder.IndexOf("\\Temp\\", StringComparison.OrdinalIgnoreCase) >= 0
                || programFolder.IndexOf("\\Temporary Internet Files\\", StringComparison.OrdinalIgnoreCase) >= 0;
        }
    }
}
