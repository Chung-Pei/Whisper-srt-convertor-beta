using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace WhisperBurninHelper.Core
{
    // §9.4 編碼偵測：UTF-8 BOM → UTF-8；否則合法 UTF-8 → UTF-8；否則 Big5（code page 950）
    public static class SubtitleDecoder
    {
        public static string Decode(byte[] raw)
        {
            if (raw.Length >= 3 && raw[0] == 0xEF && raw[1] == 0xBB && raw[2] == 0xBF)
            {
                return new UTF8Encoding(false).GetString(raw, 3, raw.Length - 3);
            }
            try
            {
                return new UTF8Encoding(false, true).GetString(raw);
            }
            catch (DecoderFallbackException)
            {
                return Encoding.GetEncoding(950).GetString(raw);
            }
        }
    }

    // §9.5 換算：介面字級是 720p 基準、距離是畫面高度百分比。四捨五入一律半進位
    //（.NET 的 Math.Round 預設是銀行家捨入，不可直接用）。
    public static class StyleMath
    {
        public static int RoundHalfUp(double x)
        {
            return (int)Math.Floor(x + 0.5);
        }

        public static int FontToUi(double fontsize, int playResY)
        {
            return RoundHalfUp(fontsize * 720.0 / playResY);
        }

        public static int UiToFont(int ui, int playResY)
        {
            return Math.Max(1, RoundHalfUp(ui * (double)playResY / 720.0));
        }

        public static int MarginToUi(double marginV, int playResY)
        {
            return RoundHalfUp(marginV / (double)playResY * 100.0);
        }

        public static int UiToMargin(int percent, int playResY)
        {
            return RoundHalfUp(percent / 100.0 * playResY);
        }

        // Alignment 1–9；缺失或超出範圍視為 2
        public static int ParseAlignment(string s)
        {
            int v;
            if (int.TryParse((s ?? "").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out v) && v >= 1 && v <= 9)
            {
                return v;
            }
            return 2;
        }
    }

    // ASS 文字的唯讀解析結果＋只改寫主要樣式三個欄位的 Adjust（§9.5）。
    // 所有行以 '\n' 切開、保留行尾 '\r'，未動的部分逐字不變。
    public sealed class AssDocument
    {
        internal sealed class StyleEntry
        {
            public int LineIndex;
            public string Prefix;
            public string[] Fields;     // 欄位數與 Format 不符時為 null
            public string Eol;
            public string Display;
        }

        private static readonly Regex PlayResYRegex =
            new Regex(@"^\s*playresy\s*:\s*(\d+)\s*$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

        private static readonly Regex ColorField =
            new Regex(@"^&?[Hh]([0-9A-Fa-f]+)&?$", RegexOptions.CultureInvariant);

        private static readonly Regex AssTime =
            new Regex(@"^\s*([0-9]+):([0-9]{2}):([0-9]{2})\.([0-9]{1,2})\s*$", RegexOptions.CultureInvariant);

        private string[] lines;
        internal List<string> StyleFormat;
        internal List<string> EventsFormat;
        internal Dictionary<string, StyleEntry> Styles = new Dictionary<string, StyleEntry>();
        internal List<int> DialogueIndexes = new List<int>();
        internal StyleEntry Main;

        public string OriginalText { get; private set; }
        public int PlayResY { get; private set; }
        public int SegmentCount { get; private set; }
        public bool StylesReadable { get; private set; }
        public string MainStyleName { get; private set; }
        public int FontUi { get; private set; }
        public int Alignment { get; private set; }
        public int DistanceUi { get; private set; }
        public double? FirstEventStartSeconds { get; private set; }

        internal string[] Lines
        {
            get { return lines; }
        }

        // 事件欄位可供關鍵字上色：Format 有 Style，且 Text 是最後一欄
        public bool CanColorize
        {
            get
            {
                return EventsFormat != null && EventsFormat.IndexOf("style") >= 0
                    && EventsFormat.IndexOf("text") == EventsFormat.Count - 1;
            }
        }

        // 樣式名比對：忽略大小寫、去掉單一前導 '*'（libass 行為）
        internal static string Norm(string name)
        {
            name = name.Trim();
            if (name.StartsWith("*", StringComparison.Ordinal)) name = name.Substring(1);
            return name.ToLowerInvariant();
        }

        // 'Style: a,b' → body 'a,b'，prefix 含冒號與其後的空白
        internal static string SplitPrefixed(string line, out string prefix)
        {
            int j = line.IndexOf(':') + 1;
            while (j < line.Length && (line[j] == ' ' || line[j] == '\t')) j++;
            prefix = line.Substring(0, j);
            return line.Substring(j);
        }

        private static List<string> ParseFormat(string line)
        {
            string prefix;
            string body = SplitPrefixed(line, out prefix);
            return body.Split(',').Select(f => f.Trim().ToLowerInvariant()).ToList();
        }

        public static AssDocument Parse(string text)
        {
            var doc = new AssDocument();
            doc.OriginalText = text;
            doc.lines = text.Split('\n');
            doc.PlayResY = 288;      // 缺失或不合法時，libass 對缺 PlayRes 的假設基準 384×288
            doc.FontUi = 24;
            doc.Alignment = 2;
            doc.DistanceUi = 12;

            var styleOrder = new List<string>();
            var counts = new Dictionary<string, int>();
            var firstUse = new Dictionary<string, int>();
            string section = null;

            for (int idx = 0; idx < doc.lines.Length; idx++)
            {
                string raw = doc.lines[idx];
                string eol = raw.EndsWith("\r", StringComparison.Ordinal) ? "\r" : "";
                string line = eol.Length > 0 ? raw.Substring(0, raw.Length - 1) : raw;
                string trimmed = line.Trim();
                if (trimmed.StartsWith("[", StringComparison.Ordinal) && trimmed.EndsWith("]", StringComparison.Ordinal))
                {
                    section = trimmed.ToLowerInvariant();
                    continue;
                }
                string low = trimmed.ToLowerInvariant();

                if (section == "[script info]")
                {
                    Match m = PlayResYRegex.Match(line);
                    int v;
                    if (m.Success && int.TryParse(m.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out v) && v > 0)
                    {
                        doc.PlayResY = v;
                    }
                }
                else if (section == "[v4+ styles]")
                {
                    if (low.StartsWith("format:", StringComparison.Ordinal))
                    {
                        doc.StyleFormat = ParseFormat(line);
                    }
                    else if (low.StartsWith("style:", StringComparison.Ordinal) && doc.StyleFormat != null)
                    {
                        string prefix;
                        string body = SplitPrefixed(line, out prefix);
                        int n = doc.StyleFormat.Count;
                        string[] fields = body.Split(new[] { ',' }, n);
                        int nameIdx = doc.StyleFormat.IndexOf("name");
                        if (nameIdx >= 0 && fields.Length > nameIdx)
                        {
                            string key = Norm(fields[nameIdx]);
                            if (!doc.Styles.ContainsKey(key))
                            {
                                doc.Styles[key] = new StyleEntry
                                {
                                    LineIndex = idx,
                                    Prefix = prefix,
                                    Fields = fields.Length == n ? fields : null,
                                    Eol = eol,
                                    Display = fields[nameIdx].Trim()
                                };
                                styleOrder.Add(key);
                            }
                        }
                    }
                }
                else if (section == "[events]")
                {
                    if (low.StartsWith("format:", StringComparison.Ordinal))
                    {
                        doc.EventsFormat = ParseFormat(line);
                    }
                    else if (low.StartsWith("dialogue:", StringComparison.Ordinal) && doc.EventsFormat != null)
                    {
                        doc.SegmentCount++;
                        doc.DialogueIndexes.Add(idx);
                        int n = doc.EventsFormat.Count;
                        string prefix;
                        string[] fields = SplitPrefixed(line, out prefix).Split(new[] { ',' }, n);
                        int styleIdx = doc.EventsFormat.IndexOf("style");
                        if (styleIdx >= 0 && fields.Length == n)
                        {
                            string key = Norm(fields[styleIdx]);
                            if (doc.Styles.ContainsKey(key))
                            {
                                int c;
                                counts.TryGetValue(key, out c);
                                counts[key] = c + 1;
                                if (!firstUse.ContainsKey(key)) firstUse[key] = firstUse.Count;
                            }
                        }
                    }
                }
            }

            doc.FirstEventStartSeconds = doc.ReadFirstEventStart();

            // 主要樣式：最多 Dialogue；同票取在事件中最先被使用者；無 Dialogue → Default 否則第一個
            string mainKey = null;
            if (counts.Count > 0)
            {
                int best = counts.Values.Max();
                mainKey = counts.Where(kv => kv.Value == best).OrderBy(kv => firstUse[kv.Key]).First().Key;
            }
            else if (doc.Styles.ContainsKey("default"))
            {
                mainKey = "default";
            }
            else if (styleOrder.Count > 0)
            {
                mainKey = styleOrder[0];
            }
            if (mainKey == null) return doc;

            doc.Main = doc.Styles[mainKey];
            doc.MainStyleName = doc.Main.Display;
            string[] f = doc.Main.Fields;
            List<string> fmt = doc.StyleFormat;
            if (f == null || !fmt.Contains("fontsize") || !fmt.Contains("alignment") || !fmt.Contains("marginv")) return doc;

            double fontsize, marginV;
            if (!double.TryParse(f[fmt.IndexOf("fontsize")].Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out fontsize)) return doc;
            if (!double.TryParse(f[fmt.IndexOf("marginv")].Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out marginV)) return doc;

            doc.StylesReadable = true;
            doc.FontUi = StyleMath.FontToUi(fontsize, doc.PlayResY);
            doc.Alignment = StyleMath.ParseAlignment(f[fmt.IndexOf("alignment")]);
            doc.DistanceUi = StyleMath.MarginToUi(marginV, doc.PlayResY);
            return doc;
        }

        // 只改寫主要樣式那一行的 Fontsize / Alignment / MarginV（傳 null＝該項未調整，保留原字串）。
        // 全部 null 或樣式讀不到 → 回傳原文（逐字相同）。
        public string Adjust(int? fontUi, int? alignment, int? distanceUi)
        {
            if (!StylesReadable || (!fontUi.HasValue && !alignment.HasValue && !distanceUi.HasValue))
            {
                return OriginalText;
            }

            var fields = (string[])Main.Fields.Clone();
            if (fontUi.HasValue)
            {
                fields[StyleFormat.IndexOf("fontsize")] = StyleMath.UiToFont(fontUi.Value, PlayResY).ToString(CultureInfo.InvariantCulture);
            }
            if (alignment.HasValue)
            {
                fields[StyleFormat.IndexOf("alignment")] = alignment.Value.ToString(CultureInfo.InvariantCulture);
            }
            if (distanceUi.HasValue)
            {
                fields[StyleFormat.IndexOf("marginv")] = StyleMath.UiToMargin(distanceUi.Value, PlayResY).ToString(CultureInfo.InvariantCulture);
            }

            var copy = (string[])lines.Clone();
            copy[Main.LineIndex] = Main.Prefix + string.Join(",", fields) + Main.Eol;
            return string.Join("\n", copy);
        }

        // 樣式的 PrimaryColour → BBGGRR（忽略 alpha）；讀不到回傳 null
        internal string PrimaryBgrOf(StyleEntry style)
        {
            if (style == null || style.Fields == null || StyleFormat == null) return null;
            int i = StyleFormat.IndexOf("primarycolour");
            if (i < 0 || i >= style.Fields.Length) return null;
            Match m = ColorField.Match(style.Fields[i].Trim());
            if (!m.Success) return null;
            string digits = m.Groups[1].Value;
            digits = digits.Length >= 6 ? digits.Substring(digits.Length - 6) : digits.PadLeft(6, '0');
            return digits.ToUpperInvariant();
        }

        private double? ReadFirstEventStart()
        {
            if (EventsFormat == null || DialogueIndexes.Count == 0) return null;
            int startIdx = EventsFormat.IndexOf("start");
            if (startIdx < 0) return null;
            string line = lines[DialogueIndexes[0]].TrimEnd('\r');
            string prefix;
            string[] fields = SplitPrefixed(line, out prefix).Split(new[] { ',' }, EventsFormat.Count);
            if (fields.Length != EventsFormat.Count) return null;
            Match m = AssTime.Match(fields[startIdx]);
            if (!m.Success) return null;
            int h, min, sec, cs;
            if (!int.TryParse(m.Groups[1].Value, NumberStyles.None, CultureInfo.InvariantCulture, out h)
                || !int.TryParse(m.Groups[2].Value, NumberStyles.None, CultureInfo.InvariantCulture, out min)
                || !int.TryParse(m.Groups[3].Value, NumberStyles.None, CultureInfo.InvariantCulture, out sec)
                || !int.TryParse(m.Groups[4].Value.PadRight(2, '0'), NumberStyles.None, CultureInfo.InvariantCulture, out cs))
            {
                return null;     // 例如小時欄位超出 int 範圍：當作讀不到起點，不丟例外
            }
            return h * 3600.0 + min * 60 + sec + cs / 100.0;
        }
    }
}
