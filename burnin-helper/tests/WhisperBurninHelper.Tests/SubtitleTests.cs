using System;
using System.Linq;
using System.Text;
using WhisperBurninHelper.Core;

namespace WhisperBurninHelper.Tests
{
    public class SubtitleDecoderTests
    {
        [Test]
        public void Utf8BomStripped()
        {
            byte[] raw = Concat(new byte[] { 0xEF, 0xBB, 0xBF }, new UTF8Encoding(false).GetBytes("字幕"));
            Assert.Equal("字幕", SubtitleDecoder.Decode(raw));
        }

        [Test]
        public void Utf8WithoutBom()
        {
            Assert.Equal("字幕", SubtitleDecoder.Decode(new UTF8Encoding(false).GetBytes("字幕")));
        }

        [Test]
        public void Big5Fallback()
        {
            Assert.Equal("字幕測試", SubtitleDecoder.Decode(Encoding.GetEncoding(950).GetBytes("字幕測試")));
        }

        private static byte[] Concat(byte[] a, byte[] b)
        {
            var r = new byte[a.Length + b.Length];
            a.CopyTo(r, 0);
            b.CopyTo(r, a.Length);
            return r;
        }
    }

    // §9.3 SRT → ASS
    public class SrtConverterTests
    {
        private const string Srt =
            "1\n00:00:01,000 --> 00:00:03,456\n<i>Hello</i> {world}\n\n" +
            "2\n01:02:03,005 --> 01:02:04,999\n<font color=\"red\">第一行</font>\n第二行\n";

        private const string Header =
            "[Script Info]\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 720\nScaledBorderAndShadow: yes\n" +
            "YCbCr Matrix: TV.709\n\n[V4+ Styles]\n" + TA.Fmt + "\n";

        private const string Events =
            "\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n" +
            @"Dialogue: 0,0:00:01.00,0:00:03.46,Default,,0,0,0,,Hello \{world\}" + "\n" +
            @"Dialogue: 0,1:02:03.01,1:02:05.00,Default,,0,0,0,,第一行\N第二行" + "\n";

        [Test]
        public void Defaults()
        {
            SrtResult r = SrtConverter.ToAss(Srt, "Noto Sans TC", 24, "FFFFFF", 2, 12);
            string want = Header +
                "Style: Default,Noto Sans TC,24,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,2,80,80,86,1\n" +
                Events;
            Assert.Equal(want, r.AssText);
            Assert.Equal(0, r.Skipped);
            Assert.Equal(2, r.CueCount);
        }

        [Test]
        public void TopCenterYellowSubstituteFont()
        {
            SrtResult r = SrtConverter.ToAss(Srt, "Microsoft JhengHei", 30, "FFFF00", 8, 10);
            Assert.Contains(r.AssText,
                "Style: Default,Microsoft JhengHei,30,&H0000FFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,8,80,80,72,1\n");
        }

        [Test]
        public void MiddleRowMarginZero()
        {
            SrtResult r = SrtConverter.ToAss(Srt, "Noto Sans TC", 24, "FFFFFF", 5, 12);
            Assert.Contains(r.AssText, ",1,2,1,5,80,80,0,1\n");
        }

        [Test]
        public void ColorBgrOrder()
        {
            SrtResult r = SrtConverter.ToAss(Srt, "Noto Sans TC", 24, "1A2B3C", 2, 12);
            Assert.Contains(r.AssText, "Default,Noto Sans TC,24,&H003C2B1A,");
        }

        [Test]
        public void SkipsBadBlockAndCounts()
        {
            SrtResult r = SrtConverter.ToAss(Srt + "\n3\nnot a time line\n壞掉\n", "Noto Sans TC", 24, "FFFFFF", 2, 12);
            Assert.Equal(1, r.Skipped);
            Assert.Equal(2, r.CueCount);
        }

        [Test]
        public void AllBadThrows()
        {
            Assert.Throws<SubtitleParseException>(() => SrtConverter.ToAss("hello\nworld\n", "Noto Sans TC", 24, "FFFFFF", 2, 12));
            Assert.Throws<SubtitleParseException>(() => SrtConverter.ToAss("", "Noto Sans TC", 24, "FFFFFF", 2, 12));
        }

        [Test]
        public void CrLfAndNoSequenceNumber()
        {
            string s = "00:00:01,000 --> 00:00:02,000\r\nA\r\nB\r\n\r\n00:00:03,000 --> 00:00:04,000\r\nC\r\n";
            SrtResult r = SrtConverter.ToAss(s, "Noto Sans TC", 24, "FFFFFF", 2, 12);
            Assert.Contains(r.AssText, @"Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,A\NB" + "\n");
            Assert.Contains(r.AssText, "Dialogue: 0,0:00:03.00,0:00:04.00,Default,,0,0,0,,C\n");
            Assert.Equal(0, r.Skipped);
        }

        [Test]
        public void DotMillisecondSeparatorAccepted()
        {
            SrtResult r = SrtConverter.ToAss("1\n00:00:01.500 --> 00:00:02.000\nA\n", "Noto Sans TC", 24, "FFFFFF", 2, 12);
            Assert.Contains(r.AssText, "0:00:01.50,0:00:02.00");
        }

        [Test]
        public void BomLeadingSequenceNumberStillParses()
        {
            // 解碼後 BOM 已移除；這裡確認首行序號前沒有殘留字元也能解析
            SrtResult r = SrtConverter.ToAss("1\n00:00:01,000 --> 00:00:02,000\nA\n", "Noto Sans TC", 24, "FFFFFF", 2, 12);
            Assert.Equal(1, r.CueCount);
        }

        // P1-04：SRT 原文的字面反斜線序列要原樣顯示；只有程式自己產生的換行 \N 與關鍵字 override 可以被 libass 解讀
        private const char G = SrtConverter.BackslashGuard;

        private static string DialogueText(string srtBody)
        {
            SrtResult r = SrtConverter.ToAss("1\n00:00:01,000 --> 00:00:02,000\n" + srtBody + "\n", "Noto Sans TC", 24, "FFFFFF", 2, 12);
            string[] lines = r.AssText.Split('\n');
            string d = lines.First(l => l.StartsWith("Dialogue:", StringComparison.Ordinal));
            return d.Substring(d.IndexOf(",,0,0,0,,", StringComparison.Ordinal) + ",,0,0,0,,".Length);
        }

        [Test]
        public void LiteralBackslashNIsNotALineBreak()
        {
            Assert.Equal("A\\" + G + "NB", DialogueText(@"A\NB"));
        }

        [Test]
        public void LiteralBackslashLowerNAndHAreNotControlCodes()
        {
            Assert.Equal("A\\" + G + "nB", DialogueText(@"A\nB"));
            Assert.Equal("A\\" + G + "hB", DialogueText(@"A\hB"));
        }

        [Test]
        public void LiteralBackslashBraceAndPlainBracesDoNotFormOverrideBlocks()
        {
            Assert.Equal("a\\" + G + "\\{b", DialogueText(@"a\{b"));
            Assert.Equal("a\\" + G + "\\}b", DialogueText(@"a\}b"));
            Assert.Equal("\\{文字\\}", DialogueText("{文字}"));
        }

        [Test]
        public void DoubleBackslashThenNStaysLiteral()
        {
            // 若只在 \N \n \h \{ \} 前處理，\\N 會漏掉：第二個反斜線會和 N 配成換行
            Assert.Equal("x\\" + G + "\\" + G + "N", DialogueText(@"x\\N"));
        }

        [Test]
        public void BackslashAtLineEndThenRealLineBreak()
        {
            // 第一行以反斜線結尾，後面接程式產生的 \N：反斜線是字面字元，\N 才是換行
            Assert.Equal("C:\\" + G + "\\N下一行", DialogueText("C:\\\n下一行"));
        }

        [Test]
        public void RealMultiLineStillBreaksAndPlainTextIsUntouched()
        {
            Assert.Equal("第一行\\N第二行", DialogueText("第一行\n第二行"));
            Assert.Equal("沒有反斜線 plain text", DialogueText("沒有反斜線 plain text"));
        }

        [Test]
        public void KeywordColorizingCoexistsWithBackslashText()
        {
            SrtResult r = SrtConverter.ToAss("1\n00:00:01,000 --> 00:00:02,000\nC:\\Windows \\N 測試\n", "Noto Sans TC", 24, "FFFFFF", 2, 12);
            ColorizeResult c = KeywordColorizer.Apply(r.AssText, "測試", "FFFF00");
            Assert.Equal(1, c.Matches);
            Assert.Contains(c.Text, "C:\\" + G + "Windows \\" + G + "N ");              // 反斜線文字原樣保留
            Assert.Contains(c.Text, TA.YTag + "測試" + @"{\c&HFFFFFF&}");
            // 不得出現會被 libass 當成控制碼的字面序列
            Assert.DoesNotContain(c.Text, "C:\\W");
            Assert.DoesNotContain(c.Text, "s \\N 測");
        }

        [Test]
        public void ColorizeOnGeneratedAssRestoresSrtColor()
        {
            SrtResult r = SrtConverter.ToAss("1\n00:00:01,000 --> 00:00:02,000\n測試\n", "Noto Sans TC", 24, "FF0000", 2, 12);
            ColorizeResult c = KeywordColorizer.Apply(r.AssText, "測試", "FFFF00");
            Assert.Contains(c.Text, TA.YTag + "測試" + @"{\c&H0000FF&}");
            Assert.Equal(1, c.Matches);
            Assert.Equal(1, c.Segments);
        }

        [Test]
        public void FirstStartSeconds()
        {
            Assert.Near(1.0, SrtConverter.FirstStartSeconds(Srt).Value, 0.0001);
            Assert.Null(SrtConverter.FirstStartSeconds("nothing"));
        }
    }

    public class AssFirstEventTests
    {
        [Test]
        public void FirstDialogueInFileOrder()
        {
            string t = TA.MakeAss(new[] { TA.Style() }, new[]
            {
                "Dialogue: 0,0:01:05.50,0:01:07.00,Default,,0,0,0,,b",
                "Dialogue: 0,0:00:03.25,0:00:04.00,Default,,0,0,0,,a"
            });
            Assert.Near(65.5, AssDocument.Parse(t).FirstEventStartSeconds.Value, 0.0001);
        }

        [Test]
        public void NoneWhenUnparseable()
        {
            Assert.Null(AssDocument.Parse("nothing").FirstEventStartSeconds);
        }

        [Test]
        public void HugeHourFieldIsNullNotException()
        {
            string t = TA.MakeAss(new[] { TA.Style() }, new[]
            {
                "Dialogue: 0,99999999999:00:00.00,0:00:04.00,Default,,0,0,0,,a"
            });
            Assert.Null(AssDocument.Parse(t).FirstEventStartSeconds);
        }
    }

    // SubtitleSession：載入 → 預設值 → 依「目前值 ≠ 預設值」判定已調整 → 產生燒入用 ASS（預覽與正式共用）
    public class SubtitleSessionTests
    {
        private static byte[] Utf8(string s)
        {
            return new UTF8Encoding(false).GetBytes(s);
        }

        [Test]
        public void AssWebDefaultsAndUntouchedRenderIsOriginal()
        {
            string t = TA.MakeAss(new[] { TA.Style() }, new[] { TA.Dlg("你好") });
            SubtitleSession s = SubtitleSession.FromBytes("a.ass", Utf8(t));
            Assert.True(s.IsAss);
            Assert.Equal(24, s.DefaultFontUi);
            Assert.Equal(2, s.DefaultAlignment);
            Assert.Equal(12, s.DefaultDistanceUi);
            Assert.True(s.StylesReadable);
            Assert.Equal(t, s.Render(s.DefaultChoice(), "", "FFFF00", "Noto Sans TC"));
            Assert.False(s.IsModified(s.DefaultChoice(), ""));
        }

        [Test]
        public void AssWebYellow28Bottom8IsShownAndKeptVerbatim()
        {
            string t = TA.MakeAss(new[] { TA.Style(size: "28", primary: "&H0000FFFF", mv: "58") }, new[] { TA.Dlg("你好") });
            SubtitleSession s = SubtitleSession.FromBytes("a.ass", Utf8(t));
            Assert.Equal(28, s.DefaultFontUi);
            Assert.Equal(8, s.DefaultDistanceUi);
            Assert.Equal(t, s.Render(s.DefaultChoice(), "", "FFFF00", "Noto Sans TC"));   // MarginV 58 不被換算成 8%→58 以外的值
        }

        [Test]
        public void FontChangeRewritesOnlyFontsize()
        {
            string t = TA.MakeAss(new[] { TA.Style() }, new[] { TA.Dlg("你好") });
            SubtitleSession s = SubtitleSession.FromBytes("a.ass", Utf8(t));
            StyleChoice c = s.DefaultChoice();
            c.FontUi = 36;
            Assert.True(s.IsModified(c, ""));
            Assert.Equal(t.Replace(",24,&H00FFFFFF", ",36,&H00FFFFFF"), s.Render(c, "", "FFFF00", "Noto Sans TC"));
        }

        [Test]
        public void ChangeThenRestoreEqualsOriginal()
        {
            string t = TA.MakeAss(new[] { TA.Style(size: "25") }, new[] { TA.Dlg("a") }, "1920", "1080");
            SubtitleSession s = SubtitleSession.FromBytes("a.ass", Utf8(t));
            Assert.Equal(17, s.DefaultFontUi);
            StyleChoice c = s.DefaultChoice();
            c.FontUi = 18;
            Assert.True(s.IsModified(c, ""));
            c.FontUi = 17;                                  // 調回
            Assert.False(s.IsModified(c, ""));
            Assert.Equal(t, s.Render(c, "", "FFFF00", "Noto Sans TC"));   // Fontsize 25 沒有漂移成 26
        }

        [Test]
        public void KeywordMakesItModifiedAndColorsRender()
        {
            string t = TA.MakeAss(new[] { TA.Style() }, new[] { TA.Dlg("這是測試") });
            SubtitleSession s = SubtitleSession.FromBytes("a.ass", Utf8(t));
            Assert.True(s.IsModified(s.DefaultChoice(), "測試"));
            Assert.Contains(s.Render(s.DefaultChoice(), "測試", "FFFF00", "Noto Sans TC"), TA.YTag + "測試" + TA.WTag);
            Assert.Equal(1, s.CountKeyword("測試").Matches);
            Assert.True(s.CanColorize);
        }

        [Test]
        public void IllegalKeywordRendersUncolored()
        {
            string t = TA.MakeAss(new[] { TA.Style() }, new[] { TA.Dlg("a{b") });
            SubtitleSession s = SubtitleSession.FromBytes("a.ass", Utf8(t));
            Assert.Equal(t, s.Render(s.DefaultChoice(), "a{b", "FFFF00", "Noto Sans TC"));
        }

        [Test]
        public void SrtDefaults()
        {
            SubtitleSession s = SubtitleSession.FromBytes("a.srt", Utf8("1\n00:00:01,000 --> 00:00:02,000\nA\n"));
            Assert.False(s.IsAss);
            Assert.Equal(24, s.DefaultFontUi);
            Assert.Equal(2, s.DefaultAlignment);
            Assert.Equal(12, s.DefaultDistanceUi);
            Assert.Equal("FFFFFF", s.DefaultSrtColorRgb);
            Assert.Equal(1, s.SegmentCount);
            Assert.Contains(s.Render(s.DefaultChoice(), "", "FFFF00", "Microsoft JhengHei"),
                "Style: Default,Microsoft JhengHei,24,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,2,80,80,86,1");
        }

        [Test]
        public void SrtChoiceAppliedAndKeywordColored()
        {
            SubtitleSession s = SubtitleSession.FromBytes("a.srt", Utf8("1\n00:00:01,000 --> 00:00:02,000\n測試\n"));
            StyleChoice c = s.DefaultChoice();
            c.FontUi = 30;
            c.Alignment = 8;
            c.DistanceUi = 10;
            c.SrtColorRgb = "00FFFF";
            string ass = s.Render(c, "測試", "FFFF00", "Noto Sans TC");
            Assert.Contains(ass, "Default,Noto Sans TC,30,&H00FFFF00,");     // 青色 00FFFF → BBGGRR FFFF00
            Assert.Contains(ass, ",1,2,1,8,80,80,72,1\n");
            Assert.Contains(ass, TA.YTag + "測試" + @"{\c&HFFFF00&}");
            Assert.True(s.IsModified(c, ""));
        }

        [Test]
        public void SrtBig5Decodes()
        {
            byte[] raw = Encoding.GetEncoding(950).GetBytes("1\n00:00:01,000 --> 00:00:02,000\n字幕測試\n");
            SubtitleSession s = SubtitleSession.FromBytes("a.srt", raw);
            Assert.Contains(s.Render(s.DefaultChoice(), "", "FFFF00", "Noto Sans TC"), "字幕測試");
        }

        [Test]
        public void SrtUnreadableThrows()
        {
            Assert.Throws<SubtitleParseException>(() => SubtitleSession.FromBytes("a.srt", Utf8("hello")));
        }

        [Test]
        public void AssWithoutEventsStillLoadsButCannotColorize()
        {
            SubtitleSession s = SubtitleSession.FromBytes("a.ass", Utf8("[Script Info]\nPlayResY: 720\n"));
            Assert.False(s.StylesReadable);
            Assert.False(s.CanColorize);
            Assert.Equal(0, s.SegmentCount);
        }
    }
}
