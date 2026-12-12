using System;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;

namespace WhisperBurninHelper.Core
{
    public enum KeywordStatus
    {
        Empty,
        Ok,
        Illegal
    }

    public sealed class ColorizeResult
    {
        public string Text;
        public int Matches;     // M 處
        public int Segments;    // N 段（有至少一處匹配的 Dialogue 事件數）
    }

    // §9.6 特定字上色：字面子字串比對（大小寫不分、全半形視為不同）、同段由左至右不重疊；
    // 只在 Dialogue 文字欄位、override 區塊之外、非繪圖模式的純文字上色；
    // 匹配前後插入 {\c&H…&}，匹配後還原為「匹配點當下生效的顏色」。計數與套用共用同一套邏輯。
    public static class KeywordColorizer
    {
        private static readonly Regex ColorTag =
            new Regex(@"^1?c(?:&?[Hh]([0-9A-Fa-f]*)&?)?\z", RegexOptions.CultureInvariant);

        private static readonly Regex DrawingTag =
            new Regex(@"^p(-?\d+)\z", RegexOptions.CultureInvariant);

        // 去頭尾空白；空＝關閉；含 { } \ 任一字元＝不合法（不上色、不嘗試跳脫）
        public static KeywordStatus Validate(string raw, out string keyword)
        {
            keyword = (raw ?? "").Trim();
            if (keyword.Length == 0) return KeywordStatus.Empty;
            if (keyword.IndexOfAny(new[] { '{', '}', '\\' }) >= 0) return KeywordStatus.Illegal;
            return KeywordStatus.Ok;
        }

        public static ColorizeResult Apply(string assText, string keyword, string colorRgb)
        {
            return Apply(AssDocument.Parse(assText), keyword, colorRgb);
        }

        public static ColorizeResult Count(string assText, string keyword)
        {
            return Count(AssDocument.Parse(assText), keyword);
        }

        internal static ColorizeResult Count(AssDocument doc, string keyword)
        {
            ColorizeResult r = Apply(doc, keyword, "FFFFFF");
            return new ColorizeResult { Text = doc.OriginalText, Matches = r.Matches, Segments = r.Segments };
        }

        internal static ColorizeResult Apply(AssDocument doc, string keyword, string colorRgb)
        {
            var result = new ColorizeResult { Text = doc.OriginalText };
            string kw;
            if (Validate(keyword, out kw) != KeywordStatus.Ok) return result;
            if (!doc.CanColorize) return result;

            string kwBgr = RgbToBgr(colorRgb);
            List<string> fmt = doc.EventsFormat;
            int nFields = fmt.Count;
            int styleIdx = fmt.IndexOf("style");
            string mainPrimary = doc.PrimaryBgrOf(doc.Main);

            var lines = (string[])doc.Lines.Clone();
            foreach (int idx in doc.DialogueIndexes)
            {
                string raw = lines[idx];
                string eol = raw.EndsWith("\r", StringComparison.Ordinal) ? "\r" : "";
                string line = eol.Length > 0 ? raw.Substring(0, raw.Length - 1) : raw;
                string prefix;
                string[] fields = AssDocument.SplitPrefixed(line, out prefix).Split(new[] { ',' }, nFields);
                if (fields.Length != nFields) continue;

                string baseColor = null;
                AssDocument.StyleEntry style;
                if (doc.Styles.TryGetValue(AssDocument.Norm(fields[styleIdx]), out style))
                {
                    baseColor = doc.PrimaryBgrOf(style);
                }
                baseColor = baseColor ?? mainPrimary ?? "FFFFFF";

                var scanner = new EventScanner(kw, kwBgr, baseColor);
                string newText = scanner.Process(fields[nFields - 1]);
                if (scanner.Hits > 0)
                {
                    fields[nFields - 1] = newText;
                    lines[idx] = prefix + string.Join(",", fields) + eol;
                    result.Matches += scanner.Hits;
                    result.Segments++;
                }
            }

            result.Text = string.Join("\n", lines);
            return result;
        }

        // RRGGBB → BBGGRR
        internal static string RgbToBgr(string rgb)
        {
            if (rgb == null || !Regex.IsMatch(rgb, @"^[0-9A-Fa-f]{6}\z"))
            {
                throw new ArgumentException("顏色必須是 6 位 16 進位 RRGGBB：" + rgb);
            }
            rgb = rgb.ToUpperInvariant();
            return rgb.Substring(4, 2) + rgb.Substring(2, 2) + rgb.Substring(0, 2);
        }

        // 掃描單一事件文字：把文字切成「純文字段」（可比對）與「override 區塊／\N \n \h 分隔」（原樣輸出），
        // 邊掃邊追蹤目前顏色與繪圖模式。
        private sealed class EventScanner
        {
            private readonly string keyword;
            private readonly string keywordBgr;
            private readonly string baseColor;
            private readonly StringBuilder output = new StringBuilder();
            private readonly StringBuilder run = new StringBuilder();
            private string current;
            private bool drawing;

            public int Hits;

            public EventScanner(string keyword, string keywordBgr, string baseColor)
            {
                this.keyword = keyword;
                this.keywordBgr = keywordBgr;
                this.baseColor = baseColor;
                current = baseColor;
            }

            public string Process(string s)
            {
                int i = 0;
                int n = s.Length;
                while (i < n)
                {
                    char c = s[i];
                    if (c == '\\' && i + 1 < n && (s[i + 1] == 'N' || s[i + 1] == 'n' || s[i + 1] == 'h'))
                    {
                        // 換行與硬空白是分隔：關鍵字不跨越，這兩個字元本身也不是可比對的文字
                        Flush();
                        output.Append(s, i, 2);
                        i += 2;
                    }
                    else if (c == '\\' && i + 1 < n && (s[i + 1] == '{' || s[i + 1] == '}'))
                    {
                        // 跳脫的大括號是一般文字字元
                        run.Append(s, i, 2);
                        i += 2;
                    }
                    else if (c == '{')
                    {
                        int j = s.IndexOf('}', i + 1);
                        if (j < 0)
                        {
                            run.Append(c);      // 沒有收尾的 { 當一般字元
                            i++;
                        }
                        else
                        {
                            Flush();
                            output.Append(s, i, j - i + 1);
                            ApplyBlock(s.Substring(i + 1, j - i - 1));
                            i = j + 1;
                        }
                    }
                    else
                    {
                        run.Append(c);
                        i++;
                    }
                }
                Flush();
                return output.ToString();
            }

            private void Flush()
            {
                string text = run.ToString();
                run.Clear();
                if (text.Length == 0) return;
                if (drawing)
                {
                    output.Append(text);
                    return;
                }

                int pos = 0;
                while (true)
                {
                    int k = text.IndexOf(keyword, pos, StringComparison.OrdinalIgnoreCase);
                    if (k < 0) break;
                    output.Append(text, pos, k - pos);
                    output.Append("{\\c&H").Append(keywordBgr).Append("&}");
                    output.Append(text, k, keyword.Length);
                    output.Append("{\\c&H").Append(current).Append("&}");
                    pos = k + keyword.Length;
                    Hits++;
                }
                output.Append(text, pos, text.Length - pos);
            }

            // 追蹤 override 區塊內（括號深度 0）的 \c／\1c、\r、\p
            private void ApplyBlock(string content)
            {
                foreach (string tag in Depth0Tags(content))
                {
                    Match color = ColorTag.Match(tag);
                    if (color.Success)
                    {
                        string digits = color.Groups[1].Value;
                        if (digits.Length == 0)
                        {
                            current = baseColor;
                        }
                        else
                        {
                            digits = digits.Length >= 6 ? digits.Substring(digits.Length - 6) : digits.PadLeft(6, '0');
                            current = digits.ToUpperInvariant();
                        }
                    }
                    else if (tag.StartsWith("r", StringComparison.Ordinal))
                    {
                        current = baseColor;
                        drawing = false;
                    }
                    else
                    {
                        Match p = DrawingTag.Match(tag);
                        if (p.Success)
                        {
                            int level;
                            drawing = int.TryParse(p.Groups[1].Value, out level) && level != 0;
                        }
                    }
                }
            }

            // 以括號深度 0 的反斜線切出標籤；\t(…\c…) 之類括號內的標籤不算
            private static List<string> Depth0Tags(string content)
            {
                var tags = new List<string>();
                var cur = new StringBuilder();
                int depth = 0;
                foreach (char ch in content)
                {
                    if (ch == '(') depth++;
                    else if (ch == ')') depth = Math.Max(0, depth - 1);

                    if (ch == '\\' && depth == 0)
                    {
                        tags.Add(cur.ToString());
                        cur.Clear();
                        continue;
                    }
                    cur.Append(ch);
                }
                tags.Add(cur.ToString());
                tags.RemoveAt(0);       // 第一段是第一個反斜線之前的文字，不是標籤
                return tags;
            }
        }
    }
}
