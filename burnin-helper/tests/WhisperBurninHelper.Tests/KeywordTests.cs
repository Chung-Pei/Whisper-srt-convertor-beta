using System.Collections.Generic;
using System.Linq;
using WhisperBurninHelper.Core;

namespace WhisperBurninHelper.Tests
{
    // §9.6 關鍵字上色。預期值與 dev-verification/test_assproto.py 的 Keyword 類別一一對應（手算）。
    public class KeywordTests
    {
        private sealed class Run
        {
            public string Text;
            public int M;
            public int N;
            public string Full;
        }

        private static Run RunKw(string textField, string kw = "測試", string styleName = "Default",
            string[] styles = null, string[] extraEvents = null, string rgb = "FFFF00")
        {
            styles = styles ?? new[] { TA.Style() };
            var events = new List<string> { TA.Dlg(textField, styleName) };
            if (extraEvents != null) events.AddRange(extraEvents);
            string t = TA.MakeAss(styles, events.ToArray());
            ColorizeResult r = KeywordColorizer.Apply(t, kw, rgb);
            string line = r.Text.Split('\n').First(l => l.StartsWith("Dialogue:"));
            return new Run { Text = line.Split(new[] { ',' }, 10)[9], M = r.Matches, N = r.Segments, Full = r.Text };
        }

        [Test]
        public void BasicTwoHits()
        {
            Run r = RunKw("這是測試字幕，測試很重要");
            Assert.Equal("這是" + TA.YTag + "測試" + TA.WTag + "字幕，" + TA.YTag + "測試" + TA.WTag + "很重要", r.Text);
            Assert.Equal(2, r.M);
            Assert.Equal(1, r.N);
        }

        [Test]
        public void CaseInsensitive()
        {
            Run r = RunKw("Cat cat CAT", "cat");
            Assert.Equal(TA.YTag + "Cat" + TA.WTag + " " + TA.YTag + "cat" + TA.WTag + " " + TA.YTag + "CAT" + TA.WTag, r.Text);
            Assert.Equal(3, r.M);
            Assert.Equal(1, r.N);
        }

        [Test]
        public void FullWidthDoesNotMatchHalfWidth()
        {
            Run r = RunKw("A a", "Ａ");
            Assert.Equal("A a", r.Text);
            Assert.Equal(0, r.M);
            Assert.Equal(0, r.N);
        }

        [Test]
        public void InsideWord()
        {
            Run r = RunKw("category", "cat");
            Assert.Equal(TA.YTag + "cat" + TA.WTag + "egory", r.Text);
            Assert.Equal(1, r.M);
        }

        [Test]
        public void NonOverlapping()
        {
            Run r = RunKw("aaa", "aa");
            Assert.Equal(TA.YTag + "aa" + TA.WTag + "a", r.Text);
            Assert.Equal(1, r.M);
        }

        [Test]
        public void RestorePreviousInlineColor()
        {
            Run r = RunKw(@"{\c&H0000FF&}前面測試後面");
            Assert.Equal(@"{\c&H0000FF&}前面" + TA.YTag + "測試" + @"{\c&H0000FF&}" + "後面", r.Text);
        }

        [Test]
        public void RestoreAfterResetIsStylePrimary()
        {
            Run r = RunKw(@"{\c&H0000FF&}紅{\r}測試");
            Assert.Equal(@"{\c&H0000FF&}紅{\r}" + TA.YTag + "測試" + TA.WTag, r.Text);
        }

        [Test]
        public void Short1cFormPadded()
        {
            Run r = RunKw(@"{\1c&HFF&}測試");
            Assert.Equal(@"{\1c&HFF&}" + TA.YTag + "測試" + @"{\c&H0000FF&}", r.Text);
        }

        [Test]
        public void BoldOverrideUntouched()
        {
            Run r = RunKw(@"{\b1}粗體測試{\b0}後");
            Assert.Equal(@"{\b1}粗體" + TA.YTag + "測試" + TA.WTag + @"{\b0}後", r.Text);
        }

        [Test]
        public void OverrideBlockContentNotMatched()
        {
            Run r = RunKw(@"{\fnTest}Test", "Test");
            Assert.Equal(@"{\fnTest}" + TA.YTag + "Test" + TA.WTag, r.Text);
            Assert.Equal(1, r.M);
        }

        [Test]
        public void NewlineAndHardSpaceBreakMatching()
        {
            foreach (string sep in new[] { @"\N", @"\n", @"\h" })
            {
                Run r = RunKw("測" + sep + "試");
                Assert.Equal("測" + sep + "試", r.Text, sep);
                Assert.Equal(0, r.M, sep);
                Assert.Equal(0, r.N, sep);
            }
        }

        [Test]
        public void SeparatorLettersAreNotText()
        {
            // 分隔符 \N \n \h 的字母不屬於文字：關鍵字 N試／n試／h試 不能靠它們湊成
            string[][] cases = { new[] { @"\N", "N試" }, new[] { @"\n", "n試" }, new[] { @"\h", "h試" } };
            foreach (string[] c in cases)
            {
                Run r = RunKw("測" + c[0] + "試", c[1]);
                Assert.Equal("測" + c[0] + "試", r.Text, c[0]);
                Assert.Equal(0, r.M, c[0]);
            }
        }

        [Test]
        public void AnimationColorInsideParenthesesIgnored()
        {
            Run r = RunKw(@"{\t(0,500,\c&H0000FF&)}測試");
            Assert.Equal(@"{\t(0,500,\c&H0000FF&)}" + TA.YTag + "測試" + TA.WTag, r.Text);
        }

        [Test]
        public void AnimationColorFollowedByOtherTagIgnored()
        {
            Run r = RunKw(@"{\t(0,500,\c&H0000FF&\fs50)}測試");
            Assert.Equal(@"{\t(0,500,\c&H0000FF&\fs50)}" + TA.YTag + "測試" + TA.WTag, r.Text);
        }

        [Test]
        public void MatchOnEachSideOfNewline()
        {
            Run r = RunKw(@"測試\N測試");
            Assert.Equal(TA.YTag + "測試" + TA.WTag + @"\N" + TA.YTag + "測試" + TA.WTag, r.Text);
            Assert.Equal(2, r.M);
        }

        [Test]
        public void EscapedBracesArePlainText()
        {
            Run r = RunKw(@"\{測試\}");
            Assert.Equal(@"\{" + TA.YTag + "測試" + TA.WTag + @"\}", r.Text);
            Assert.Equal(1, r.M);
        }

        [Test]
        public void DrawingModeSkipped()
        {
            Run r = RunKw(@"{\p1}m 0 0 l 10 10 測試{\p0}測試");
            Assert.Equal(@"{\p1}m 0 0 l 10 10 測試{\p0}" + TA.YTag + "測試" + TA.WTag, r.Text);
            Assert.Equal(1, r.M);
        }

        [Test]
        public void CommasInTextField()
        {
            Run r = RunKw("你好,測試,再見");
            Assert.Equal("你好," + TA.YTag + "測試" + TA.WTag + ",再見", r.Text);
            Assert.Equal(1, r.M);
        }

        [Test]
        public void CommentLinesUntouched()
        {
            string comment = "Comment: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,測試";
            Run r = RunKw("測試", extraEvents: new[] { comment });
            Assert.Equal(1, r.M);
            Assert.Equal(1, r.N);
            Assert.Contains(r.Full, comment);
        }

        [Test]
        public void RestoreUsesEventStylePrimary()
        {
            // Title 的 PrimaryColour &H0000FF00：alpha 00、BB=00 GG=FF RR=00 → 還原 00FF00
            Run r = RunKw("測試", styleName: "Title", styles: new[] { TA.Style("Default"), TA.Style("Title", primary: "&H0000FF00") });
            Assert.Equal(TA.YTag + "測試" + @"{\c&H00FF00&}", r.Text);
        }

        [Test]
        public void AlphaOfStyleIgnored()
        {
            Run r = RunKw("測試", styles: new[] { TA.Style("Default", primary: "&H80ABCDEF") });
            Assert.Equal(TA.YTag + "測試" + @"{\c&HABCDEF&}", r.Text);
        }

        [Test]
        public void ClipTagIsNotAColor()
        {
            Run r = RunKw(@"{\clip(0,0,10,10)}測試");
            Assert.Equal(@"{\clip(0,0,10,10)}" + TA.YTag + "測試" + TA.WTag, r.Text);
        }

        [Test]
        public void UnknownStyleFallsBackToMainThenWhite()
        {
            Run r = RunKw("測試", styleName: "Nope");
            Assert.Equal(TA.YTag + "測試" + TA.WTag, r.Text);
        }

        [Test]
        public void SegmentsCountEventsNotHits()
        {
            string t = TA.MakeAss(new[] { TA.Style() }, new[] { TA.Dlg("測試測試"), TA.Dlg("沒有"), TA.Dlg("測試") });
            ColorizeResult r = KeywordColorizer.Apply(t, "測試", "FFFF00");
            Assert.Equal(3, r.Matches);
            Assert.Equal(2, r.Segments);
        }

        [Test]
        public void CountEqualsApplied()
        {
            string t = TA.MakeAss(new[] { TA.Style() }, new[] { TA.Dlg("測試a測試"), TA.Dlg(@"{\b1}測試{\b0}") });
            ColorizeResult applied = KeywordColorizer.Apply(t, "測試", "FFFF00");
            ColorizeResult counted = KeywordColorizer.Count(t, "測試");
            int tagPairs = applied.Text.Split(new[] { TA.YTag }, System.StringSplitOptions.None).Length - 1;
            Assert.Equal(applied.Matches, tagPairs);
            Assert.Equal(applied.Matches, counted.Matches);
            Assert.Equal(applied.Segments, counted.Segments);
            Assert.Equal(2, counted.Segments);
            Assert.Equal(t, counted.Text);                 // 計數不改文字
        }

        [Test]
        public void EmptyKeywordIsNoop()
        {
            string t = TA.MakeAss(new[] { TA.Style() }, new[] { TA.Dlg("測試") });
            ColorizeResult r = KeywordColorizer.Apply(t, "", "FFFF00");
            Assert.Equal(t, r.Text);
            Assert.Equal(0, r.Matches);
        }

        [Test]
        public void IllegalKeywordIsNoop()
        {
            string t = TA.MakeAss(new[] { TA.Style() }, new[] { TA.Dlg("a{b") });
            ColorizeResult r = KeywordColorizer.Apply(t, "a{b", "FFFF00");
            Assert.Equal(t, r.Text);
            Assert.Equal(0, r.Matches);
        }

        [Test]
        public void EverythingElseUntouched()
        {
            string t = TA.MakeAss(new[] { TA.Style() }, new[] { TA.Dlg("沒有關鍵字") });
            Assert.Equal(t, KeywordColorizer.Apply(t, "測試", "FFFF00").Text);
        }

        [Test]
        public void NoEventsSectionReturnsUnchanged()
        {
            string t = "[Script Info]\nPlayResY: 720\n";
            ColorizeResult r = KeywordColorizer.Apply(t, "測試", "FFFF00");
            Assert.Equal(t, r.Text);
            Assert.Equal(0, r.Matches);
            Assert.Equal(0, r.Segments);
        }

        [Test]
        public void CrLfPreserved()
        {
            string t = TA.MakeAss(new[] { TA.Style() }, new[] { TA.Dlg("測試") }, nl: "\r\n");
            string expected = t.Replace(",,測試\r\n", ",," + TA.YTag + "測試" + TA.WTag + "\r\n");
            Assert.Equal(expected, KeywordColorizer.Apply(t, "測試", "FFFF00").Text);
        }

        [Test]
        public void ValidateStatuses()
        {
            string kw;
            Assert.Equal(KeywordStatus.Ok, KeywordColorizer.Validate("  測試  ", out kw));
            Assert.Equal("測試", kw);
            Assert.Equal(KeywordStatus.Empty, KeywordColorizer.Validate("   ", out kw));
            Assert.Equal("", kw);
            Assert.Equal(KeywordStatus.Illegal, KeywordColorizer.Validate("a{b", out kw));
            Assert.Equal(KeywordStatus.Illegal, KeywordColorizer.Validate("a}b", out kw));
            Assert.Equal(KeywordStatus.Illegal, KeywordColorizer.Validate("a\\b", out kw));
            Assert.Equal(KeywordStatus.Empty, KeywordColorizer.Validate(null, out kw));
        }
    }
}
