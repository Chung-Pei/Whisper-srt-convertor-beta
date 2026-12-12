using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace WhisperBurninHelper.Core
{
    // §10.2「複製錯誤詳情」的內容。隱私：不得含字幕文字（§10.2、§11）。
    // 策略是保守的：寧可多移除幾行 ffmpeg 輸出，也不要讓字幕文字進到可複製的詳情裡。
    // 錯誤類型、exit code、ffmpeg 版本、完整指令參數不在 stderr 尾段裡，不受影響。
    public static class ErrorDetail
    {
        public const string RedactedLine = "（此行含字幕內容，已移除）";
        public const string RedactedEngineLine = "（此行來自字幕引擎，已移除）";

        // ASS／SRT 檔案結構與事件行的標記
        private static readonly string[] Markers =
        {
            "Dialogue", "Comment:", "Style:", "Format:", "[Events]", "[V4+ Styles]", "[V4 Styles]",
            "[Script Info]", "[Fonts]", "[Graphics]", "ScriptType", "PlayRes", "WrapStyle", "Event at"
        };

        // 兩個時間戳記用逗號或 --> 相連：ASS 事件行（0:00:01.00,0:00:03.46,）與 SRT 時間行
        private static readonly Regex TimestampPair = new Regex(
            @"[0-9]+:[0-9]{2}:[0-9]{2}[.,][0-9]{2,3}\s*(?:,|-->)\s*[0-9]+:[0-9]{2}:[0-9]{2}[.,][0-9]{2,3}",
            RegexOptions.CultureInvariant);

        // ASS override 區塊開頭：{\an8}、{\c&H...}
        private static readonly Regex OverrideBlock = new Regex(@"\{\\", RegexOptions.CultureInvariant);

        // 字幕引擎（libass／subtitles 濾鏡）的訊息可能原文回顯字幕行
        private static readonly Regex EngineOrigin = new Regex(
            @"libass|\[ass\b|\bass @|Parsed_subtitles|\[subtitles",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

        // 字幕引擎訊息中，只放行這幾種已知不含字幕文字的類型（字型選擇、開檔失敗）
        private static readonly Regex BenignEngine = new Regex(
            @"fontselect|font provider|Using font|Added subtitle file|fontconfig|Unable to open|Error initializing",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

        public static string Build(DateTime when, string appVersion, string ffmpegVersion, string inputPath,
            long inputSize, string commandLine, string stderrTail)
        {
            var sb = new StringBuilder();
            sb.AppendLine(AppInfo.ProgramName + " 錯誤詳情");
            sb.AppendLine("時間：" + when.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture));
            sb.AppendLine("程式版本：" + appVersion);
            sb.AppendLine("ffmpeg 版本：" + (string.IsNullOrEmpty(ffmpegVersion) ? "未知" : ffmpegVersion));
            sb.AppendLine("輸入檔：" + inputPath + "（" + inputSize.ToString(CultureInfo.InvariantCulture) + " 位元組）");
            sb.AppendLine("輸出格式：輸出為標準 MP4（H.264）；10-bit / HDR 來源會轉成 8-bit SDR。");
            sb.AppendLine("字幕編碼：以 UTF-8 或 Big5 讀取；其他編碼（如簡中 GBK）可能顯示亂碼。");
            sb.AppendLine("完整指令參數：" + commandLine);
            sb.AppendLine("ffmpeg 輸出尾段：");
            sb.AppendLine(ScrubSubtitleText(stderrTail, inputPath));
            sb.AppendLine("（" + Messages.PathPrivacyNote + "）");
            return sb.ToString();
        }

        // knownPath：使用者自己的影片路徑（詳情本來就會列出，路徑隱私另有提示）。
        // 它和所在資料夾不算「字幕文字」，先從該行拿掉再判斷是否含非 ASCII 字元。
        internal static string ScrubSubtitleText(string text, string knownPath = null)
        {
            if (string.IsNullOrEmpty(text)) return "";
            string[] known = KnownPaths(knownPath);
            string[] lines = text.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n');
            for (int i = 0; i < lines.Length; i++)
            {
                string line = lines[i];
                if (LooksLikeSubtitleContent(line, known)) lines[i] = RedactedLine;
                else if (EngineOrigin.IsMatch(line) && !BenignEngine.IsMatch(line)) lines[i] = RedactedEngineLine;
            }
            return string.Join("\n", lines).TrimEnd('\n');
        }

        private static bool LooksLikeSubtitleContent(string line, string[] knownPaths)
        {
            foreach (string marker in Markers)
            {
                if (line.IndexOf(marker, StringComparison.OrdinalIgnoreCase) >= 0) return true;
            }
            if (TimestampPair.IsMatch(line) || OverrideBlock.IsMatch(line)) return true;

            // ffmpeg 自己的訊息是英文；拿掉使用者路徑後還有非 ASCII 字元，就當成字幕文字
            string rest = line;
            foreach (string path in knownPaths) rest = RemoveIgnoreCase(rest, path);
            foreach (char c in rest)
            {
                if (c > 0x7F) return true;
            }
            return false;
        }

        // 順序有意義：資料夾是其他路徑的前綴，要最後才拿掉。
        private static string[] KnownPaths(string knownPath)
        {
            if (string.IsNullOrEmpty(knownPath)) return new string[0];
            string folder = null;
            string stem = null;
            try
            {
                folder = Path.GetDirectoryName(knownPath);
                stem = Path.GetFileNameWithoutExtension(knownPath);
            }
            catch (ArgumentException)
            {
                // 路徑含不合法字元：只用完整路徑本身
            }
            catch (IOException)
            {
                // 路徑太長：同上
            }
            var known = new List<string> { knownPath };
            if (!string.IsNullOrEmpty(folder) && !string.IsNullOrEmpty(stem))
            {
                // 輸出檔（含 .partial）的名稱 = 輸入主檔名 + 固定後綴（OutputNaming），後綴含非 ASCII 字元。
                // 磁碟滿、權限不足的錯誤行會指到輸出檔，所以「資料夾＋主檔名＋後綴」這一整段也不算字幕文字。
                // 只拿掉整段，不單獨拿掉後綴或主檔名：夾在字幕文字裡的同名字串仍會被移除。
                known.Add(Path.Combine(folder, stem + OutputNaming.FinalSuffix));
                known.Add(Path.Combine(folder, stem + OutputNaming.PreviewSuffix));
            }
            if (!string.IsNullOrEmpty(folder)) known.Add(folder);
            return known.ToArray();
        }

        private static string RemoveIgnoreCase(string s, string needle)
        {
            if (string.IsNullOrEmpty(needle)) return s;
            var sb = new StringBuilder();
            int pos = 0;
            while (true)
            {
                int k = s.IndexOf(needle, pos, StringComparison.OrdinalIgnoreCase);
                if (k < 0) break;
                sb.Append(s, pos, k - pos);
                pos = k + needle.Length;
            }
            sb.Append(s, pos, s.Length - pos);
            return sb.ToString();
        }
    }
}
