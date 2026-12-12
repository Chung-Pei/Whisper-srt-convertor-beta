using WhisperBurninHelper.Core;

namespace WhisperBurninHelper.Tests
{
    // §9.5 換算（四捨五入＝半進位，不是 .NET 預設的銀行家捨入）
    public class ConversionTests
    {
        [Test]
        public void FontToUi()
        {
            Assert.Equal(24, StyleMath.FontToUi(24, 720));
            Assert.Equal(24, StyleMath.FontToUi(36, 1080));
            Assert.Equal(17, StyleMath.FontToUi(25, 1080));   // 16.67 → 17（spec 範例）
            Assert.Equal(1, StyleMath.FontToUi(1, 1440));     // 0.5 → 1（銀行家捨入會是 0）
        }

        [Test]
        public void UiToFont()
        {
            Assert.Equal(42, StyleMath.UiToFont(28, 1080));   // spec 範例
            Assert.Equal(24, StyleMath.UiToFont(24, 720));
            Assert.Equal(2, StyleMath.UiToFont(1, 1440));
            Assert.Equal(1, StyleMath.UiToFont(1, 288));      // 0.4 → 0 → 最小 1
        }

        [Test]
        public void Margin()
        {
            Assert.Equal(12, StyleMath.MarginToUi(86, 720));
            Assert.Equal(8, StyleMath.MarginToUi(58, 720));
            Assert.Equal(86, StyleMath.UiToMargin(12, 720));  // 86.4
            Assert.Equal(58, StyleMath.UiToMargin(8, 720));   // 57.6
            Assert.Equal(86, StyleMath.UiToMargin(8, 1080));  // 86.4
            Assert.Equal(0, StyleMath.UiToMargin(0, 720));
        }

        [Test]
        public void AlignmentParse()
        {
            Assert.Equal(8, StyleMath.ParseAlignment("8"));
            Assert.Equal(2, StyleMath.ParseAlignment("0"));
            Assert.Equal(2, StyleMath.ParseAlignment("10"));
            Assert.Equal(2, StyleMath.ParseAlignment("abc"));
            Assert.Equal(2, StyleMath.ParseAlignment(""));
            Assert.Equal(7, StyleMath.ParseAlignment(" 7 "));
        }
    }

    public class ParseAssTests
    {
        [Test]
        public void WebDefaultRead()
        {
            var doc = AssDocument.Parse(TA.MakeAss(new[] { TA.Style() }, new[] { TA.Dlg("你好") }));
            Assert.True(doc.StylesReadable);
            Assert.Equal("Default", doc.MainStyleName);
            Assert.Equal(720, doc.PlayResY);
            Assert.Equal(24, doc.FontUi);
            Assert.Equal(2, doc.Alignment);
            Assert.Equal(12, doc.DistanceUi);
            Assert.Equal(1, doc.SegmentCount);
        }

        [Test]
        public void WebYellow28Bottom8()
        {
            var doc = AssDocument.Parse(TA.MakeAss(
                new[] { TA.Style(size: "28", primary: "&H0000FFFF", mv: "58") }, new[] { TA.Dlg("x") }));
            Assert.Equal(28, doc.FontUi);
            Assert.Equal(2, doc.Alignment);
            Assert.Equal(8, doc.DistanceUi);
        }

        [Test]
        public void PlayRes1080()
        {
            var doc = AssDocument.Parse(TA.MakeAss(new[] { TA.Style(size: "36", mv: "129") },
                new[] { TA.Dlg("x") }, "1920", "1080"));
            Assert.Equal(24, doc.FontUi);
            Assert.Equal(12, doc.DistanceUi);                 // 129/1080 = 11.94 → 12
        }

        [Test]
        public void PlayResMissingUses288()
        {
            var doc = AssDocument.Parse(TA.MakeAss(new[] { TA.Style(size: "20", mv: "36") },
                new[] { TA.Dlg("x") }, playResX: null));
            Assert.Equal(288, doc.PlayResY);
            Assert.Equal(50, doc.FontUi);                     // 20*720/288
            Assert.Equal(13, doc.DistanceUi);                 // 36/288*100 = 12.5 → 13
        }

        [Test]
        public void MainStyleIsMostUsed()
        {
            var doc = AssDocument.Parse(TA.MakeAss(new[] { TA.Style("Title", size: "40"), TA.Style("Default") },
                new[] { TA.Dlg("a", "Default"), TA.Dlg("b", "Title"), TA.Dlg("c", "Default") }));
            Assert.Equal("Default", doc.MainStyleName);
        }

        [Test]
        public void MainStyleTieTakesFirstUsedInEvents()
        {
            var doc = AssDocument.Parse(TA.MakeAss(new[] { TA.Style("Default"), TA.Style("Title", size: "40") },
                new[] { TA.Dlg("a", "Title"), TA.Dlg("b", "Default") }));
            Assert.Equal("Title", doc.MainStyleName);
        }

        [Test]
        public void MainStyleNoDialoguePrefersDefault()
        {
            var doc = AssDocument.Parse(TA.MakeAss(new[] { TA.Style("Title", size: "40"), TA.Style("Default") }, new string[0]));
            Assert.Equal("Default", doc.MainStyleName);
        }

        [Test]
        public void MainStyleNoDialogueNoDefaultTakesFirst()
        {
            var doc = AssDocument.Parse(TA.MakeAss(new[] { TA.Style("Zed"), TA.Style("Alpha") }, new string[0]));
            Assert.Equal("Zed", doc.MainStyleName);
        }

        [Test]
        public void CommentNotCounted()
        {
            var doc = AssDocument.Parse(TA.MakeAss(new[] { TA.Style("Default"), TA.Style("Title", size: "40") },
                new[]
                {
                    TA.Dlg("a", "Default"),
                    "Comment: 0,0:00:01.00,0:00:03.00,Title,,0,0,0,,x",
                    "Comment: 0,0:00:01.00,0:00:03.00,Title,,0,0,0,,y"
                }));
            Assert.Equal("Default", doc.MainStyleName);
            Assert.Equal(1, doc.SegmentCount);
        }

        [Test]
        public void StyleFormatInOtherOrder()
        {
            string t = string.Join("\n", new[]
            {
                "[Script Info]", "PlayResY: 720", "", "[V4+ Styles]",
                "Format: Fontsize, Name, Alignment, MarginV, Fontname, PrimaryColour",
                "Style: 30,Default,8,20,Arial,&H00FFFFFF", "", "[Events]",
                "Format: Start, End, Text, Style, Layer, Name, MarginL, MarginR, MarginV, Effect",
                "Dialogue: 0:00:01.00,0:00:02.00,hi,Default,0,,0,0,0,"
            }) + "\n";
            var doc = AssDocument.Parse(t);
            Assert.True(doc.StylesReadable);
            Assert.Equal(30, doc.FontUi);
            Assert.Equal(8, doc.Alignment);
            Assert.Equal(3, doc.DistanceUi);                  // 20/720 = 2.78 → 3
        }

        [Test]
        public void BrokenStyleUnreadable()
        {
            var doc = AssDocument.Parse(TA.MakeAss(new[] { "Style: Default,Arial,24" }, new[] { TA.Dlg("x") }));
            Assert.False(doc.StylesReadable);
        }

        [Test]
        public void MissingStylesSectionUnreadable()
        {
            Assert.False(AssDocument.Parse("[Script Info]\nPlayResY: 720\n\n[Events]\n").StylesReadable);
        }

        [Test]
        public void AlignmentOutOfRangeReadsAs2()
        {
            var doc = AssDocument.Parse(TA.MakeAss(new[] { TA.Style(align: "11") }, new[] { TA.Dlg("x") }));
            Assert.Equal(2, doc.Alignment);
        }

        [Test]
        public void StyleNameMatchIgnoresCaseAndLeadingStar()
        {
            // libass：樣式名不分大小寫，前導 * 會被忽略
            var doc = AssDocument.Parse(TA.MakeAss(new[] { TA.Style("Default"), TA.Style("Title", size: "40") },
                new[] { TA.Dlg("a", "*title"), TA.Dlg("b", "TITLE"), TA.Dlg("c", "Default") }));
            Assert.Equal("Title", doc.MainStyleName);
        }
    }

    public class AdjustAssTests
    {
        [Test]
        public void UntouchedIsByteIdentical()
        {
            string t = TA.MakeAss(new[] { TA.Style(size: "25", mv: "77") }, new[] { TA.Dlg("你好") }, "1920", "1080");
            Assert.Equal(t, AssDocument.Parse(t).Adjust(null, null, null));
        }

        [Test]
        public void UntouchedCrLfIdentical()
        {
            string t = TA.MakeAss(new[] { TA.Style() }, new[] { TA.Dlg("a") }, nl: "\r\n");
            Assert.Equal(t, AssDocument.Parse(t).Adjust(null, null, null));
        }

        [Test]
        public void FontOnly1080()
        {
            string t = TA.MakeAss(new[] { TA.Style(size: "36", mv: "129") }, new[] { TA.Dlg("a") }, "1920", "1080");
            string expected = t.Replace(",36,&H00FFFFFF", ",42,&H00FFFFFF");     // 只改 Fontsize；MarginV 129 保留
            Assert.Equal(expected, AssDocument.Parse(t).Adjust(28, null, null));
        }

        [Test]
        public void Font25Untouched()
        {
            string t = TA.MakeAss(new[] { TA.Style(size: "25") }, new[] { TA.Dlg("a") }, "1920", "1080");
            var doc = AssDocument.Parse(t);
            Assert.Equal(17, doc.FontUi);
            Assert.Equal(t, doc.Adjust(null, null, null));
        }

        [Test]
        public void AlignmentOnlyKeepsMarginV()
        {
            string t = TA.MakeAss(new[] { TA.Style(mv: "77") }, new[] { TA.Dlg("a") });
            Assert.Equal(t.Replace(",1,2,1,2,80,80,77,1", ",1,2,1,8,80,80,77,1"),
                AssDocument.Parse(t).Adjust(null, 8, null));
        }

        [Test]
        public void DistanceOnly()
        {
            string t = TA.MakeAss(new[] { TA.Style() }, new[] { TA.Dlg("a") });
            Assert.Equal(t.Replace(",2,80,80,86,1", ",2,80,80,144,1"), AssDocument.Parse(t).Adjust(null, null, 20));   // 20% × 720
        }

        [Test]
        public void AllThree()
        {
            string t = TA.MakeAss(new[] { TA.Style() }, new[] { TA.Dlg("a") });
            string outText = AssDocument.Parse(t).Adjust(36, 5, 10);
            Assert.Contains(outText, "Style: Default,Noto Sans TC,36,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,5,80,80,72,1");
        }

        [Test]
        public void MultiStyleOnlyMainChanges()
        {
            string t = TA.MakeAss(new[] { TA.Style("Default"), TA.Style("Title", size: "40", align: "8", mv: "30") },
                new[] { TA.Dlg("a"), TA.Dlg("b"), TA.Dlg("c", "Title") });
            Assert.Equal(t.Replace("Style: Default,Noto Sans TC,24,", "Style: Default,Noto Sans TC,30,"),
                AssDocument.Parse(t).Adjust(30, null, null));
        }

        [Test]
        public void CrLfPreservedWhenEditing()
        {
            string t = TA.MakeAss(new[] { TA.Style() }, new[] { TA.Dlg("a") }, nl: "\r\n");
            Assert.Equal(t.Replace(",24,&H00FFFFFF", ",30,&H00FFFFFF"), AssDocument.Parse(t).Adjust(30, null, null));
        }

        [Test]
        public void UnreadableNeverRewrites()
        {
            string t = TA.MakeAss(new[] { "Style: Default,Arial,24" }, new[] { TA.Dlg("x") });
            Assert.Equal(t, AssDocument.Parse(t).Adjust(40, 8, 5));
        }
    }
}
