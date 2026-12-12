using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using WhisperBurninHelper.Core;

namespace WhisperBurninHelper.Tests
{
    // §8.1 Windows 命令列引號跳脫（CommandLineToArgvW 規則）
    public class ProcessArgsTests
    {
        [Test]
        public void PlainArgumentIsUnchanged()
        {
            Assert.Equal("abc", ProcessArgs.Quote("abc"));
            Assert.Equal("中文", ProcessArgs.Quote("中文"));
            Assert.Equal(@"D:\影片\v.mp4", ProcessArgs.Quote(@"D:\影片\v.mp4"));
        }

        // P1-07：Explorer /select, 的路徑一律加引號；中文、空白、括號、單引號、逗號都不能被拆開
        [Test]
        public void ExplorerSelectAlwaysQuotesThePath()
        {
            Assert.Equal("/select,\"D:\\影片\\v (1) 'a'.mp4\"", ProcessArgs.ExplorerSelect(@"D:\影片\v (1) 'a'.mp4"));
            Assert.Equal("/select,\"D:\\影片\\v.mp4\"", ProcessArgs.ExplorerSelect(@"D:\影片\v.mp4"));       // 沒有空白也要引號
            Assert.Equal("/select,\"D:\\a,b\\v.mp4\"", ProcessArgs.ExplorerSelect(@"D:\a,b\v.mp4"));        // 逗號
        }

        [Test]
        public void ExplorerSelectDoublesTrailingBackslashes()
        {
            Assert.Equal("/select,\"C:\\dir\\\\\"", ProcessArgs.ExplorerSelect(@"C:\dir\"));
        }

        [Test]
        public void EmptyBecomesTwoQuotes()
        {
            Assert.Equal("\"\"", ProcessArgs.Quote(""));
        }

        [Test]
        public void SpaceIsWrapped()
        {
            Assert.Equal("\"a b\"", ProcessArgs.Quote("a b"));
        }

        [Test]
        public void EmbeddedQuoteIsEscaped()
        {
            Assert.Equal("\"say \\\"hi\\\"\"", ProcessArgs.Quote("say \"hi\""));
        }

        [Test]
        public void TrailingBackslashIsDoubledInsideQuotes()
        {
            Assert.Equal("\"C:\\dir with space\\\\\"", ProcessArgs.Quote(@"C:\dir with space\"));
        }

        [Test]
        public void BackslashesBeforeQuoteAreDoubledPlusOne()
        {
            Assert.Equal("\"a\\\\\\\"b\"", ProcessArgs.Quote("a\\\"b"));
        }

        [Test]
        public void BackslashesNotBeforeQuoteAreLiteral()
        {
            Assert.Equal("\"a\\\\b c\"", ProcessArgs.Quote("a\\\\b c"));
        }

        [Test]
        public void ParenthesesAndSingleQuoteInFileName()
        {
            Assert.Equal("\"D:\\影片\\video (1)'s 測試.mp4\"", ProcessArgs.Quote(@"D:\影片\video (1)'s 測試.mp4"));
        }

        [Test]
        public void FilterWithForceStyleIsOneArgument()
        {
            string vf = "subtitles=subs.ass:force_style='FontName=Microsoft JhengHei'";
            Assert.Equal("\"" + vf + "\"", ProcessArgs.Quote(vf));
        }

        [Test]
        public void JoinSeparatesWithSpace()
        {
            Assert.Equal("-i \"a b\" out.mp4", ProcessArgs.Join(new[] { "-i", "a b", "out.mp4" }));
        }

        [Test]
        public void RoundTripThroughReferenceParser()
        {
            string[] samples =
            {
                "plain", "", "a b", "say \"hi\"", @"C:\dir with space\", "a\\\"b", "a\\\\b c",
                @"D:\影片\video (1)'s 測試.mp4", "subtitles=subs.ass:force_style='FontName=Microsoft JhengHei'",
                "tab\there", "\\\\server\\share\\x y\\", "\"", "\\\"", "x\\\\\"y z"
            };
            string line = ProcessArgs.Join(samples);
            Assert.SequenceEqual(samples, ParseArgv(line));
        }

        // 參考實作：CommandLineToArgvW（不含程式名）的規則
        private static List<string> ParseArgv(string s)
        {
            var result = new List<string>();
            int i = 0, n = s.Length;
            while (true)
            {
                while (i < n && (s[i] == ' ' || s[i] == '\t')) i++;
                if (i >= n) break;
                var sb = new StringBuilder();
                bool inQuote = false;
                while (i < n)
                {
                    int bs = 0;
                    while (i < n && s[i] == '\\') { bs++; i++; }
                    if (i < n && s[i] == '"')
                    {
                        sb.Append('\\', bs / 2);
                        if (bs % 2 == 0) inQuote = !inQuote;
                        else sb.Append('"');
                        i++;
                    }
                    else
                    {
                        sb.Append('\\', bs);
                        if (i >= n) break;
                        if (!inQuote && (s[i] == ' ' || s[i] == '\t')) break;
                        sb.Append(s[i]);
                        i++;
                    }
                }
                result.Add(sb.ToString());
            }
            return result;
        }
    }

    // §4.1-1/2 拖放分類與自動配對
    public class MediaFilesTests
    {
        [Test]
        public void ClassifyByExtension()
        {
            foreach (string ext in new[] { ".mp4", ".M4V", ".mov", ".mkv", ".webm", ".AVI" })
                Assert.Equal(FileKind.Video, MediaFiles.Classify("x" + ext), ext);
            foreach (string ext in new[] { ".ass", ".SRT" })
                Assert.Equal(FileKind.Subtitle, MediaFiles.Classify("x" + ext), ext);
            foreach (string name in new[] { "x.txt", "x.vtt", "x.png", "x.md", "noext" })
                Assert.Equal(FileKind.Unsupported, MediaFiles.Classify(name), name);
        }

        [Test]
        public void DropVideoAndSubtitleInAnyOrder()
        {
            DropResult a = MediaFiles.SortDropped(new[] { @"C:\v\a.mp4", @"C:\v\b.ass" });
            DropResult b = MediaFiles.SortDropped(new[] { @"C:\v\b.srt", @"C:\v\a.mkv" });
            Assert.Equal(@"C:\v\a.mp4", a.VideoPath);
            Assert.Equal(@"C:\v\b.ass", a.SubtitlePath);
            Assert.Equal(@"C:\v\a.mkv", b.VideoPath);
            Assert.Equal(@"C:\v\b.srt", b.SubtitlePath);
            Assert.Equal(0, a.Unsupported.Count);
        }

        [Test]
        public void UnsupportedAreReported()
        {
            DropResult r = MediaFiles.SortDropped(new[] { @"C:\v\a.txt", @"C:\v\b.vtt" });
            Assert.Null(r.VideoPath);
            Assert.Null(r.SubtitlePath);
            Assert.Equal(2, r.Unsupported.Count);
        }

        [Test]
        public void FirstOfEachKindWins()
        {
            DropResult r = MediaFiles.SortDropped(new[] { @"C:\v\a.mp4", @"C:\v\b.mp4", @"C:\v\c.ass", @"C:\v\d.srt" });
            Assert.Equal(@"C:\v\a.mp4", r.VideoPath);
            Assert.Equal(@"C:\v\c.ass", r.SubtitlePath);
        }

        [Test]
        public void SiblingAssPreferredOverSrt()
        {
            string ass = @"C:\v\a.ass";
            string srt = @"C:\v\a.srt";
            Assert.Equal(ass, MediaFiles.FindSiblingSubtitle(@"C:\v\a.mp4", p => p == ass || p == srt));
            Assert.Equal(srt, MediaFiles.FindSiblingSubtitle(@"C:\v\a.mp4", p => p == srt));
            Assert.Null(MediaFiles.FindSiblingSubtitle(@"C:\v\a.mp4", p => false));
        }
    }

    // §6.3 輸出命名、序號、.partial
    public class OutputNamingTests
    {
        [Test]
        public void FinalName()
        {
            Assert.Equal(@"D:\影片\video_1024x768_含字幕.mp4",
                OutputNaming.FinalPath(@"D:\影片\video_1024x768.mp4", p => false));
        }

        [Test]
        public void FinalNameAlwaysMp4()
        {
            Assert.Equal(@"D:\a\x_含字幕.mp4", OutputNaming.FinalPath(@"D:\a\x.mkv", p => false));
        }

        [Test]
        public void ExistingGetsSequenceNumber()
        {
            var taken = new HashSet<string> { @"D:\a\x_含字幕.mp4", @"D:\a\x_含字幕 (2).mp4" };
            Assert.Equal(@"D:\a\x_含字幕 (3).mp4", OutputNaming.FinalPath(@"D:\a\x.mp4", p => taken.Contains(p)));
            Assert.Equal(@"D:\a\x_含字幕 (2).mp4",
                OutputNaming.FinalPath(@"D:\a\x.mp4", p => p == @"D:\a\x_含字幕.mp4"));
        }

        [Test]
        public void PreviewName()
        {
            Assert.Equal(@"D:\a\x_預覽10秒.mp4", OutputNaming.PreviewPath(@"D:\a\x.mp4", p => false));
            Assert.Equal(@"D:\a\x_預覽10秒 (2).mp4",
                OutputNaming.PreviewPath(@"D:\a\x.mp4", p => p == @"D:\a\x_預覽10秒.mp4"));
        }

        [Test]
        public void PartialName()
        {
            Assert.Equal(@"D:\影片\video_含字幕.partial.mp4", OutputNaming.PartialPath(@"D:\影片\video_含字幕.mp4"));
        }

        [Test]
        public void SamePathIgnoresCaseAndNormalizes()
        {
            Assert.True(OutputNaming.SamePath(@"D:\a\b.mp4", @"d:\A\.\B.MP4"));
            Assert.False(OutputNaming.SamePath(@"D:\a\b.mp4", @"D:\a\c.mp4"));
        }
    }

    public class FormatTests
    {
        [Test]
        public void Duration()
        {
            Assert.Equal("55:02", Format.Duration(3302));
            Assert.Equal("1:02:05", Format.Duration(3725));
            Assert.Equal("0:59", Format.Duration(59));
            Assert.Equal("1:00", Format.Duration(59.6));
        }

        [Test]
        public void Size()
        {
            Assert.Equal("812 MB", Format.Size(851443712L));
            Assert.Equal("1.5 GB", Format.Size(1610612736L));
        }

        [Test]
        public void EtaText()
        {
            Assert.Equal("計算中…", Format.Eta(null));
            Assert.Equal("約 1:05", Format.Eta(65));
        }
    }

    public class PreflightTests
    {
        [Test]
        public void RequiredBytesAdds30Percent()
        {
            Assert.Equal(1300L, Preflight.RequiredBytes(1000L));
        }

        [Test]
        public void DiskSpaceMessageUsesGigabytes()
        {
            Assert.Equal("磁碟空間不足：預估需要約 2.5 GB，目前可用 1.0 GB。請清出空間或把影片移到其他磁碟。",
                Preflight.DiskSpaceMessage(2684354560L, 1073741824L));
        }

        [Test]
        public void TempFolderIsWritableMissingFolderIsNot()
        {
            string err;
            Assert.True(Preflight.IsDirectoryWritable(Path.GetTempPath(), out err));
            Assert.False(Preflight.IsDirectoryWritable(Path.Combine(Path.GetTempPath(), "wbh-no-such-" + Guid.NewGuid().ToString("N")), out err));
        }
    }

    public class ErrorDetailTests
    {
        [Test]
        public void ContainsRequiredFieldsAndScrubsSubtitleText()
        {
            string stderr = "line one\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,私人字幕內容\nComment: 0,0,0,x,,0,0,0,,秘密\nlast line";
            string d = ErrorDetail.Build(new DateTime(2026, 12, 6, 7, 22, 0), "1.0.0", "8.1.2-essentials_build-www.gyan.dev",
                @"D:\影片\v.mp4", 12345, "-i D:\\影片\\v.mp4 -vf subtitles=subs.ass", stderr);
            Assert.Contains(d, "2026-12-06 07:22:00");
            Assert.Contains(d, "1.0.0");
            Assert.Contains(d, "8.1.2-essentials_build-www.gyan.dev");
            Assert.Contains(d, @"D:\影片\v.mp4");
            Assert.Contains(d, "12345");
            Assert.Contains(d, "-vf subtitles=subs.ass");
            Assert.Contains(d, "line one");
            Assert.Contains(d, "last line");
            Assert.Contains(d, "輸出為標準 MP4（H.264）");
            Assert.DoesNotContain(d, "私人字幕內容");
            Assert.DoesNotContain(d, "秘密");
        }

        // P1-06：損壞 ASS、含醫學詞字幕、含路徑與字幕文字的 stderr，輸出不得含字幕原文
        private const string VideoPath = @"D:\影片\v.mp4";

        private static string Detail(string stderr)
        {
            return ErrorDetail.Build(new DateTime(2026, 12, 9, 12, 0, 0), "1.0.2", "9.0.2-essentials_build-www.gyan.dev",
                VideoPath, 1000, "-i D:\\影片\\v.mp4 -vf subtitles=subs.ass", stderr);
        }

        [Test]
        public void BrokenAssStderrWithMedicalTextNeverLeaksSubtitleText()
        {
            string stderr = string.Join("\n", new[]
            {
                "[Parsed_subtitles_0 @ 000002] Unable to open subs.ass",
                "[ass @ 000003] Invalid line: Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,患者主訴胸痛，疑似心肌梗塞",
                "[Parsed_subtitles_0 @ 000002] libass: [ass] Event at 1000: acute myocardial infarction treatment",
                "[Parsed_subtitles_0 @ 000002] libass: [ass] bronchiectasis with haemoptysis",
                "Style: Default,Noto Sans TC,24,&H00FFFFFF",
                "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
                "[Script Info]",
                "[V4+ Styles]",
                "[Events]",
                "0:00:01.00,0:00:03.46,Default,,0,0,0,,sepsis protocol",
                "00:00:01,000 --> 00:00:03,000",
                "{\\an8}Pulmonary embolism",
                "患者主訴胸痛",
                "Conversion failed!"
            });
            string d = Detail(stderr);
            foreach (string leaked in new[] { "胸痛", "心肌梗塞", "myocardial", "bronchiectasis", "haemoptysis", "sepsis", "Pulmonary", "Noto Sans TC", "MarginL" })
            {
                Assert.DoesNotContain(d, leaked);
            }
            Assert.Contains(d, "Unable to open subs.ass");      // 已知不含字幕文字的引擎訊息保留
            Assert.Contains(d, "Conversion failed!");
        }

        [Test]
        public void UsefulDiagnosticLinesSurvive()
        {
            string stderr = string.Join("\n", new[]
            {
                @"Error opening input file D:\影片\v.mp4.",                       // 使用者自己的路徑不是字幕文字
                "[AVFilterGraph @ 0000] Error initializing filter 'subtitles' with args 'subs.ass'",
                @"[Parsed_subtitles_0 @ 0000] fontselect: (Microsoft JhengHei, 400, 0) -> C:\Windows\Fonts\msjh.ttc, 0, MicrosoftJhengHei",
                "[libx264 @ 0000] using cpu capabilities: MMX2 SSE2Fast SSSE3",
                "Press [q] to stop, [?] for help"
            });
            string d = Detail(stderr);
            Assert.Contains(d, "Error opening input file");
            Assert.Contains(d, "Error initializing filter 'subtitles'");
            Assert.Contains(d, "fontselect: (Microsoft JhengHei, 400, 0)");
            Assert.Contains(d, "using cpu capabilities");
            Assert.Contains(d, "Press [q] to stop");
            Assert.False(d.Contains(ErrorDetail.RedactedLine) || d.Contains(ErrorDetail.RedactedEngineLine), "不該移除任何行");
        }

        [Test]
        public void EngineLinesOutsideTheKnownSafeKindsAreRemoved()
        {
            string d = Detail("[Parsed_subtitles_0 @ 0000] libass: [ass] acute kidney injury\nlast line");
            Assert.DoesNotContain(d, "kidney");
            Assert.Contains(d, ErrorDetail.RedactedEngineLine);
            Assert.Contains(d, "last line");
        }

        [Test]
        public void NonAsciiTextOutsideTheUserPathIsRemovedEvenWithoutMarkers()
        {
            string d = Detail("你好世界，這是字幕\n    comment         : 病人訪談\n[mp4 @ 0000] moov atom not found");
            Assert.DoesNotContain(d, "你好世界");
            Assert.DoesNotContain(d, "病人訪談");
            Assert.Contains(d, "moov atom not found");
        }

        // 輸出檔名固定帶「_含字幕」「_預覽10秒」後綴（OutputNaming），所以連 ASCII 檔名的輸出路徑也含非 ASCII 字元。
        // 磁碟滿、權限不足這類錯誤行會指到輸出檔，這些行要留下來；字幕文字仍要移除。
        [Test]
        public void LinesNamingTheOutputFileSurvive()
        {
            string d = Detail(string.Join("\n", new[]
            {
                @"Error opening output file D:\影片\v_含字幕.partial.mp4: No space left on device",
                @"Error opening output file D:\影片\v_預覽10秒 (2).partial.mp4: Permission denied",
                "last line"
            }));
            Assert.Contains(d, "No space left on device");
            Assert.Contains(d, "Permission denied");
            Assert.False(d.Contains(ErrorDetail.RedactedLine), "輸出路徑行不該被移除");
        }

        [Test]
        public void LinesNamingTheOutputFileOfANonAsciiVideoNameSurvive()
        {
            string d = ErrorDetail.Build(new DateTime(2026, 12, 12, 9, 0, 0), "1.0.2", "9.0.2-essentials_build-www.gyan.dev",
                @"D:\影片\課程錄影.mp4", 1000, "-i x", @"Error opening output file D:\影片\課程錄影_含字幕.partial.mp4: No space left on device");
            Assert.Contains(d, "No space left on device");
            Assert.False(d.Contains(ErrorDetail.RedactedLine), "輸出路徑行不該被移除");
        }

        [Test]
        public void OutputNameSuffixDoesNotLetSubtitleTextThrough()
        {
            // 只有「資料夾＋主檔名＋後綴」整段才放行；同一行多出來的中文、或只寫後綴，都仍要移除
            string d = Detail(@"D:\影片\v_含字幕.partial.mp4: 患者主訴胸痛" + "\n" + "v_含字幕 病人訪談");
            Assert.DoesNotContain(d, "胸痛");
            Assert.DoesNotContain(d, "病人訪談");
        }

        [Test]
        public void ScrubHandlesCarriageReturnsAndEmptyInput()
        {
            Assert.Equal("", ErrorDetail.ScrubSubtitleText(null));
            Assert.Equal("", ErrorDetail.ScrubSubtitleText(""));
            string d = ErrorDetail.ScrubSubtitleText("progress\rDialogue: x\rdone");
            Assert.DoesNotContain(d, "Dialogue");
            Assert.Contains(d, "progress");
            Assert.Contains(d, "done");
        }
    }
}
