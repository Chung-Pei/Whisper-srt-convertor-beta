using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using WhisperBurninHelper.Core;

namespace WhisperBurninHelper.Tests
{
    // §9.2 字型缺失處理
    public class FontResolverTests
    {
        [Test]
        public void PreferredInstalledMeansNoOverride()
        {
            var fonts = new[] { "Arial", "noto sans tc" };       // 大小寫不分
            FontState state = FontResolver.Classify(fonts);
            Assert.Equal(FontState.Installed, state);
            Assert.Equal("Noto Sans TC", FontResolver.Resolve(state));
            Assert.Null(FontResolver.OverrideFor(state));
        }

        [Test]
        public void MissingFallsBackToJhengHei()
        {
            var fonts = new[] { "Arial", "Noto Sans TC Medium" };   // 只有近似名稱不算
            FontState state = FontResolver.Classify(fonts);
            Assert.Equal(FontState.NotInstalled, state);
            Assert.Equal("Microsoft JhengHei", FontResolver.Resolve(state));
            Assert.Equal("Microsoft JhengHei", FontResolver.OverrideFor(state));
        }

        // P1-05：列舉失敗不能被當成「未安裝」
        [Test]
        public void EnumerationFailureIsUnknownNotNotInstalled()
        {
            Assert.Null(InstalledFonts.ListOrNull(() => { throw new InvalidOperationException("boom"); }));
            FontState state = FontResolver.Classify(null);
            Assert.Equal(FontState.Unknown, state);
        }

        [Test]
        public void EmptyListIsUnknown()
        {
            Assert.Equal(FontState.Unknown, FontResolver.Classify(new string[0]));
        }

        [Test]
        public void SuccessfulEnumerationFlowsThroughListOrNull()
        {
            var withFont = InstalledFonts.ListOrNull(() => new[] { "Arial", "Noto Sans TC" });
            var withoutFont = InstalledFonts.ListOrNull(() => new[] { "Arial" });
            Assert.Equal(FontState.Installed, FontResolver.Classify(withFont));
            Assert.Equal(FontState.NotInstalled, FontResolver.Classify(withoutFont));
        }

        [Test]
        public void UnknownAndNotInstalledBurnTheSameAndPreviewUsesTheSameJudgement()
        {
            // 預覽與全燒都經過同一組 Resolve／OverrideFor（SnapshotInput），所以「無法確認」和「確認沒有」的結果必須相同
            Assert.Equal(FontResolver.Resolve(FontState.NotInstalled), FontResolver.Resolve(FontState.Unknown));
            Assert.Equal(FontResolver.OverrideFor(FontState.NotInstalled), FontResolver.OverrideFor(FontState.Unknown));
            Assert.Equal("Microsoft JhengHei", FontResolver.OverrideFor(FontState.Unknown));
        }

        [Test]
        public void PendingMustNotBeUsedForBurnDecisions()
        {
            Assert.Throws<InvalidOperationException>(() => FontResolver.Resolve(FontState.Pending));
            Assert.Throws<InvalidOperationException>(() => FontResolver.OverrideFor(FontState.Pending));
        }

        [Test]
        public void FontNoteIsHonestAboutWhatIsKnown()
        {
            Assert.Null(Messages.FontNote(FontState.Installed));
            Assert.Null(Messages.FontNote(FontState.Pending));
            Assert.Contains(Messages.FontNote(FontState.NotInstalled), "系統未安裝 Noto Sans TC");
            string unknown = Messages.FontNote(FontState.Unknown);
            Assert.Contains(unknown, "無法確認");
            Assert.DoesNotContain(unknown, "未安裝");
            Assert.Contains(unknown, "微軟正黑體");
        }

        [Test]
        public void InstalledFontListIsNotEmptyOnWindows()
        {
            List<string> fonts = InstalledFonts.ListOrNull();
            Assert.NotNull(fonts);
            Assert.True(fonts.Any());
        }
    }

    // §8.4 硬體加速探測順序：NVENC → QSV → AMF，第一個成功者採用
    public class HardwareProbeTests
    {
        [Test]
        public void FirstWorkingEncoderWins()
        {
            var tried = new List<HwEncoder>();
            HwEncoder got = HardwareProbe.Detect(e => { tried.Add(e); return e == HwEncoder.Qsv || e == HwEncoder.Amf; });
            Assert.Equal(HwEncoder.Qsv, got);
            Assert.SequenceEqual(new[] { HwEncoder.Nvenc, HwEncoder.Qsv }, tried);
        }

        [Test]
        public void NoneWorkingMeansSoftware()
        {
            Assert.Equal(HwEncoder.None, HardwareProbe.Detect(e => false));
        }
    }

    public class TempWorkspaceTests
    {
        [Test]
        public void WritesUtf8WithoutBomAndCleansUp()
        {
            string path;
            using (TempWorkspace ws = TempWorkspace.Create())
            {
                path = ws.Path;
                string file = ws.WriteSubtitle("[Script Info]\n字幕\n");
                Assert.Equal(System.IO.Path.Combine(path, "subs.ass"), file);
                byte[] raw = File.ReadAllBytes(file);
                Assert.True(raw.Length > 3 && !(raw[0] == 0xEF && raw[1] == 0xBB && raw[2] == 0xBF), "不得有 BOM");
                Assert.Equal("[Script Info]\n字幕\n", new System.Text.UTF8Encoding(false).GetString(raw));
                Assert.True(path.IndexOf("whisper-burnin-", StringComparison.Ordinal) >= 0);
            }
            Assert.False(Directory.Exists(path), "Dispose 後暫存目錄必須刪除");
        }
    }

    public class BurnRunnerStartFailureTests
    {
        // 嚴格 pin 閘門：沒有有效 permit 就不建構 BurnRunner、零執行
        // （舊行為「缺 ffmpeg 回報 StartFailed」已被閘門取代，啟動失敗分類
        // 另由 EngineGateTests 的假 starter 覆蓋）。
        [Test]
        public void NullPermitIsRejectedBeforeAnyExecution()
        {
            Assert.Throws<System.InvalidOperationException>(() => new BurnRunner(null));
        }
    }
}
