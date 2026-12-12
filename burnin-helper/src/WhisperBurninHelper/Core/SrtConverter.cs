using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace WhisperBurninHelper.Core
{
    // Message 即人話訊息，可直接顯示給使用者
    public sealed class SubtitleParseException : Exception
    {
        public SubtitleParseException(string message) : base(message) { }
    }

    public sealed class SrtResult
    {
        public string AssText;
        public int Skipped;     // 解析失敗而跳過的段落數
        public int CueCount;
    }

    // §9.3 SRT → ASS：產生與網頁同格式的 ASS（PlayRes 1280×720、Style Default）
    public static class SrtConverter
    {
        private static readonly Regex TimeLine = new Regex(
            @"^\s*([0-9]{1,2}):([0-9]{2}):([0-9]{2})[,.]([0-9]{1,3})\s*-->\s*([0-9]{1,2}):([0-9]{2}):([0-9]{2})[,.]([0-9]{1,3})",
            RegexOptions.CultureInvariant);

        private static readonly Regex HtmlTags = new Regex(
            @"</?(?:i|b|u|s|em|strong|font|span|strike)\b[^>]*>",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

        private static readonly Regex BlockSplit = new Regex(@"\n\s*\n", RegexOptions.CultureInvariant);

        private const string Header =
            "[Script Info]\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 720\nScaledBorderAndShadow: yes\n" +
            "YCbCr Matrix: TV.709\n\n[V4+ Styles]\n" +
            "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, " +
            "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, " +
            "Alignment, MarginL, MarginR, MarginV, Encoding\n";

        private sealed class Cue
        {
            public long StartMs;
            public long EndMs;
            public List<string> Lines;
        }

        // fontUi 是 720p 基準字級（SRT 的 PlayResY 就是 720，所以直接當 Fontsize）；
        // 位置在中間列（4/5/6）時 MarginV 為 0（§9.5）
        public static SrtResult ToAss(string srtText, string fontName, int fontUi, string colorRgb, int alignment, int distanceUi)
        {
            int skipped;
            List<Cue> cues = Parse(srtText, out skipped);
            if (cues.Count == 0) throw new SubtitleParseException(Messages.SrtUnreadable);

            string primary = "&H00" + KeywordColorizer.RgbToBgr(colorRgb);
            int marginV = (alignment >= 4 && alignment <= 6) ? 0 : StyleMath.UiToMargin(distanceUi, 720);

            var sb = new StringBuilder();
            sb.Append(Header);
            sb.Append("Style: Default,").Append(fontName).Append(',')
              .Append(fontUi.ToString(CultureInfo.InvariantCulture)).Append(',')
              .Append(primary)
              .Append(",&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,")
              .Append(alignment.ToString(CultureInfo.InvariantCulture)).Append(",80,80,")
              .Append(marginV.ToString(CultureInfo.InvariantCulture)).Append(",1\n");
            sb.Append("\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n");
            foreach (Cue cue in cues)
            {
                string text = string.Join("\\N", cue.Lines.Select(Escape));
                sb.Append("Dialogue: 0,").Append(AssTime(cue.StartMs)).Append(',').Append(AssTime(cue.EndMs))
                  .Append(",Default,,0,0,0,,").Append(text).Append('\n');
            }

            return new SrtResult { AssText = sb.ToString(), Skipped = skipped, CueCount = cues.Count };
        }

        // 第一個字幕的開始秒數；解析不到回傳 null（§8.5 預覽起點）
        public static double? FirstStartSeconds(string srtText)
        {
            int skipped;
            List<Cue> cues = Parse(srtText, out skipped);
            if (cues.Count == 0) return null;
            return cues[0].StartMs / 1000.0;
        }

        // 零寬、不換行的隔離字元（U+2060 WORD JOINER）。
        // ASS 沒有「字面反斜線」的跳脫寫法，libass 看到 \N \n \h \{ \} 一律當控制碼。
        // 在每個字面反斜線後面插一個零寬字元，後面的字元就不再和它配成控制碼；
        // 用 ffmpeg 6.1.1／libass 實測：6 種字型下畫面與沒有插入時逐像素相同，A\NB 顯示為 A\NB 且不換行（見 HANDOFF Ruling 38）。
        internal const char BackslashGuard = '\u2060';

        // 去 HTML 樣式標籤；字面反斜線加隔離字元；{ } 跳脫為 \{ \}，避免被 libass 當成 override 區塊。
        // 順序有意義：先處理字面反斜線，再加我們自己的 \{ \}。
        private static string Escape(string line)
        {
            string text = HtmlTags.Replace(line, "");
            text = text.Replace("\\", "\\" + BackslashGuard);
            return text.Replace("{", "\\{").Replace("}", "\\}");
        }

        // 毫秒 → 百分之一秒（半進位）→ H:MM:SS.cc
        private static string AssTime(long ms)
        {
            long cs = (ms + 5) / 10;
            return string.Format(CultureInfo.InvariantCulture, "{0}:{1:00}:{2:00}.{3:00}",
                cs / 360000, (cs / 6000) % 60, (cs / 100) % 60, cs % 100);
        }

        private static long ToMs(Match m, int firstGroup)
        {
            long h = long.Parse(m.Groups[firstGroup].Value, CultureInfo.InvariantCulture);
            long min = long.Parse(m.Groups[firstGroup + 1].Value, CultureInfo.InvariantCulture);
            long s = long.Parse(m.Groups[firstGroup + 2].Value, CultureInfo.InvariantCulture);
            long frac = long.Parse(m.Groups[firstGroup + 3].Value.PadRight(3, '0'), CultureInfo.InvariantCulture);
            return ((h * 60 + min) * 60 + s) * 1000 + frac;
        }

        private static bool AllDigits(string s)
        {
            if (s.Length == 0) return false;
            foreach (char c in s)
            {
                if (c < '0' || c > '9') return false;
            }
            return true;
        }

        private static List<Cue> Parse(string srtText, out int skipped)
        {
            skipped = 0;
            var cues = new List<Cue>();
            string t = (srtText ?? "").Replace("\r\n", "\n").Replace("\r", "\n");
            foreach (string block in BlockSplit.Split(t.Trim('\n')))
            {
                List<string> lines = block.Split('\n').Select(l => l.TrimEnd()).ToList();
                while (lines.Count > 0 && lines[0].Trim().Length == 0) lines.RemoveAt(0);
                if (lines.Count == 0) continue;

                int timeIdx = -1;
                if (TimeLine.IsMatch(lines[0]))
                {
                    timeIdx = 0;
                }
                else if (lines.Count > 1 && AllDigits(lines[0].Trim()) && TimeLine.IsMatch(lines[1]))
                {
                    timeIdx = 1;
                }
                if (timeIdx < 0)
                {
                    skipped++;
                    continue;
                }

                Match m = TimeLine.Match(lines[timeIdx]);
                List<string> body = lines.Skip(timeIdx + 1).Where(l => l.Trim().Length > 0).ToList();
                if (body.Count == 0) continue;
                cues.Add(new Cue { StartMs = ToMs(m, 1), EndMs = ToMs(m, 5), Lines = body });
            }
            return cues;
        }
    }
}
