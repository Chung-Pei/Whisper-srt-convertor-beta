using System;
using System.IO;

namespace WhisperBurninHelper.Core
{
    // 介面上字幕樣式區的目前值。字級是 720p 基準，距離是畫面高度百分比（§9.5）。
    public sealed class StyleChoice
    {
        public int FontUi;
        public int Alignment;
        public int DistanceUi;
        public string SrtColorRgb;      // 只對 SRT 有意義（ASS 的顏色來自 Style，不改寫）
    }

    // 一個已載入的字幕檔：保存解析結果與預設值，並產生燒入用的 ASS 文字。
    // 預覽與正式燒入都呼叫同一個 Render（§8.5：同一條暫存副本管線）。原始檔只讀不寫。
    public sealed class SubtitleSession
    {
        private const int SrtDefaultFontUi = 24;
        private const int SrtDefaultAlignment = 2;
        private const int SrtDefaultDistanceUi = 12;
        private const string SrtDefaultColorRgb = "FFFFFF";
        private const string CountingFont = "Noto Sans TC";

        private readonly AssDocument assDoc;        // ASS 路徑：原始文件
        private readonly string srtText;            // SRT 路徑：解碼後原文
        private AssDocument srtCountDoc;            // SRT 路徑：僅供關鍵字計數用的 ASS 解析（惰性建立）

        public string FileName { get; private set; }
        public bool IsAss { get; private set; }
        public int SegmentCount { get; private set; }
        public int SkippedBlocks { get; private set; }
        public bool StylesReadable { get; private set; }
        public string MainStyleName { get; private set; }
        public int DefaultFontUi { get; private set; }
        public int DefaultAlignment { get; private set; }
        public int DefaultDistanceUi { get; private set; }
        public string DefaultSrtColorRgb { get; private set; }
        public double? FirstStartSeconds { get; private set; }

        public bool CanColorize { get; private set; }

        private SubtitleSession(AssDocument ass, string srt)
        {
            assDoc = ass;
            srtText = srt;
        }

        public static SubtitleSession Load(string path)
        {
            byte[] raw;
            try
            {
                raw = File.ReadAllBytes(path);
            }
            catch (IOException)
            {
                throw new SubtitleParseException(Messages.SubtitleUnreadable);
            }
            catch (UnauthorizedAccessException)
            {
                throw new SubtitleParseException(Messages.SubtitleUnreadable);
            }
            return FromBytes(Path.GetFileName(path), raw);
        }

        public static SubtitleSession FromBytes(string fileName, byte[] raw)
        {
            string text = SubtitleDecoder.Decode(raw);
            bool isAss = string.Equals(Path.GetExtension(fileName ?? ""), ".ass", StringComparison.OrdinalIgnoreCase);

            if (isAss)
            {
                AssDocument doc = AssDocument.Parse(text);
                return new SubtitleSession(doc, null)
                {
                    FileName = fileName,
                    IsAss = true,
                    SegmentCount = doc.SegmentCount,
                    StylesReadable = doc.StylesReadable,
                    MainStyleName = doc.MainStyleName,
                    DefaultFontUi = doc.FontUi,
                    DefaultAlignment = doc.Alignment,
                    DefaultDistanceUi = doc.DistanceUi,
                    DefaultSrtColorRgb = SrtDefaultColorRgb,
                    FirstStartSeconds = doc.FirstEventStartSeconds,
                    CanColorize = doc.CanColorize
                };
            }

            // SRT：先試轉一次，讀不懂就在載入時丟人話錯誤
            SrtResult probe = SrtConverter.ToAss(text, CountingFont, SrtDefaultFontUi, SrtDefaultColorRgb,
                SrtDefaultAlignment, SrtDefaultDistanceUi);
            var session = new SubtitleSession(null, text)
            {
                FileName = fileName,
                IsAss = false,
                SegmentCount = probe.CueCount,
                SkippedBlocks = probe.Skipped,
                StylesReadable = true,
                DefaultFontUi = SrtDefaultFontUi,
                DefaultAlignment = SrtDefaultAlignment,
                DefaultDistanceUi = SrtDefaultDistanceUi,
                DefaultSrtColorRgb = SrtDefaultColorRgb,
                FirstStartSeconds = SrtConverter.FirstStartSeconds(text),
                CanColorize = true
            };
            session.srtCountDoc = AssDocument.Parse(probe.AssText);
            return session;
        }

        public StyleChoice DefaultChoice()
        {
            return new StyleChoice
            {
                FontUi = DefaultFontUi,
                Alignment = DefaultAlignment,
                DistanceUi = DefaultDistanceUi,
                SrtColorRgb = DefaultSrtColorRgb
            };
        }

        // 「已調整」＝目前值與預設值不同，或有可用的關鍵字。調回預設值就不算調整（§9.5 未調整保留規則）。
        public bool IsModified(StyleChoice choice, string keyword)
        {
            string kw;
            if (CanColorize && KeywordColorizer.Validate(keyword, out kw) == KeywordStatus.Ok) return true;
            if (!StylesReadable) return false;
            if (choice.FontUi != DefaultFontUi || choice.Alignment != DefaultAlignment || choice.DistanceUi != DefaultDistanceUi)
            {
                return true;
            }
            return !IsAss && !string.Equals(choice.SrtColorRgb, DefaultSrtColorRgb, StringComparison.OrdinalIgnoreCase);
        }

        public ColorizeResult CountKeyword(string keyword)
        {
            AssDocument doc = IsAss ? assDoc : srtCountDoc;
            return KeywordColorizer.Count(doc, keyword);
        }

        // 產生燒入用的 ASS 全文。ASS：只改寫被動過的欄位（未動的保留原字串），再做關鍵字上色；
        // SRT：依目前選擇轉成 ASS（字型名用實際可用字型），再做關鍵字上色。
        public string Render(StyleChoice choice, string keyword, string keywordColorRgb, string srtFontName)
        {
            string ass;
            if (IsAss)
            {
                ass = assDoc.Adjust(
                    choice.FontUi != DefaultFontUi ? (int?)choice.FontUi : null,
                    choice.Alignment != DefaultAlignment ? (int?)choice.Alignment : null,
                    choice.DistanceUi != DefaultDistanceUi ? (int?)choice.DistanceUi : null);
            }
            else
            {
                ass = SrtConverter.ToAss(srtText, srtFontName, choice.FontUi, choice.SrtColorRgb,
                    choice.Alignment, choice.DistanceUi).AssText;
            }

            string kw;
            if (CanColorize && KeywordColorizer.Validate(keyword, out kw) == KeywordStatus.Ok)
            {
                return KeywordColorizer.Apply(ass, kw, keywordColorRgb).Text;
            }
            return ass;
        }
    }
}
