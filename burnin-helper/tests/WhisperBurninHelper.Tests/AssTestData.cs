using System.Collections.Generic;

namespace WhisperBurninHelper.Tests
{
    // 測試用 ASS 組裝（對應 dev-verification/test_assproto.py 的 make_ass / style / dlg）
    internal static class TA
    {
        public const string Fmt =
            "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, " +
            "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, " +
            "Alignment, MarginL, MarginR, MarginV, Encoding";

        public const string EventsFmt = "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text";

        public const string YTag = @"{\c&H00FFFF&}";   // 黃色（RGB FFFF00 → BBGGRR 00FFFF）
        public const string WTag = @"{\c&HFFFFFF&}";   // 白色

        public static string Style(string name = "Default", string size = "24", string primary = "&H00FFFFFF",
            string align = "2", string mv = "86", string font = "Noto Sans TC")
        {
            return "Style: " + name + "," + font + "," + size + "," + primary +
                   ",&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1," + align + ",80,80," + mv + ",1";
        }

        public static string Dlg(string text, string style = "Default")
        {
            return "Dialogue: 0,0:00:01.00,0:00:03.00," + style + ",,0,0,0,," + text;
        }

        // playResX 傳 null → 不寫 PlayRes 兩行
        public static string MakeAss(string[] styles, string[] events, string playResX = "1280",
            string playResY = "720", string nl = "\n")
        {
            var lines = new List<string>();
            lines.Add("[Script Info]");
            lines.Add("ScriptType: v4.00+");
            if (playResX != null)
            {
                lines.Add("PlayResX: " + playResX);
                lines.Add("PlayResY: " + playResY);
            }
            lines.Add("");
            lines.Add("[V4+ Styles]");
            lines.Add(Fmt);
            lines.AddRange(styles);
            lines.Add("");
            lines.Add("[Events]");
            lines.Add(EventsFmt);
            lines.AddRange(events);
            return string.Join(nl, lines) + nl;
        }
    }
}
