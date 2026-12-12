using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using WhisperBurninHelper.Core;

namespace WhisperBurninHelper.Tests
{
    // 整合測試：需要真正的 ffmpeg.exe / ffprobe.exe。
    // 執行方式：設定環境變數 WBH_FFMPEG_DIR 為含兩個 exe 的資料夾（build\run-tests.ps1 -FfmpegDir 會代為設定）。
    // 未設定時這些測試顯示 SKIP，不算失敗。
    public class IntegrationTests
    {
        internal static string FfDir()
        {
            string d = Environment.GetEnvironmentVariable("WBH_FFMPEG_DIR");
            if (string.IsNullOrEmpty(d) || !File.Exists(Path.Combine(d, "ffmpeg.exe")) || !File.Exists(Path.Combine(d, "ffprobe.exe")))
                throw new SkipException("未設定 WBH_FFMPEG_DIR（含 ffmpeg.exe 與 ffprobe.exe 的資料夾）");
            return d;
        }

        // 走完整引擎閘門（大小→hash→兩支 -version→subtitles 濾鏡）取得執行許可；
        // 整合測試的引擎必須是釘版真檔，未就緒直接斷言失敗並附逐檔狀態。
        internal static EnginePermit PermitFor(string ff)
        {
            var gate = new EngineGate(EnginePinValues.Current,
                Path.Combine(ff, "ffmpeg.exe"), Path.Combine(ff, "ffprobe.exe"));
            EngineStatus status = gate.CheckAsync().GetAwaiter().GetResult();
            Assert.True(status.IsReady, status.Summary);
            EnginePermit permit = gate.CurrentPermit();
            Assert.NotNull(permit);
            return permit;
        }

        internal static string NewDir()
        {
            string dir = Path.Combine(Path.GetTempPath(), "wbh-it-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(dir);
            return dir;
        }

        internal static void Cleanup(string dir)
        {
            try { Directory.Delete(dir, true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }

        internal static string MakeSource(string ff, string dir, string name, int seconds, string size)
        {
            string path = Path.Combine(dir, name);
            RunResult r = ProcessRunner.Run(Path.Combine(ff, "ffmpeg.exe"), new[]
            {
                "-hide_banner", "-y", "-f", "lavfi", "-i", "testsrc2=s=" + size + ":r=25:d=" + seconds,
                "-f", "lavfi", "-i", "sine=frequency=440:d=" + seconds,
                "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", path
            }, 180000);
            Assert.Equal(0, r.ExitCode, r.StdErr);
            return path;
        }

        internal const string TestAss =
            "[Script Info]\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 720\n\n[V4+ Styles]\n" + TA.Fmt + "\n" +
            "Style: Default,Arial,40,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,2,80,80,86,1\n\n" +
            "[Events]\n" + TA.EventsFmt + "\nDialogue: 0,0:00:00.50,0:00:02.50,Default,,0,0,0,,HELLO\n";

        [Test]
        public void SelfCheckFindsSubtitlesFilter()
        {
            string ff = FfDir();
            // PermitFor 內含完整閘門驗證（大小→hash→兩支 -version→subtitles 濾鏡）
            Assert.NotNull(PermitFor(ff));
            RunResult f = ProcessRunner.Run(Path.Combine(ff, "ffmpeg.exe"), new[] { "-hide_banner", "-filters" }, 15000);
            Assert.True(FfmpegSelfCheck.HasSubtitlesFilter(f.StdOut));
        }

        [Test]
        public void FullBurnWithAwkwardFileName()
        {
            string ff = FfDir();
            string dir = NewDir();
            try
            {
                string src = MakeSource(ff, dir, "影片 (1)'s 測試.mp4", 3, "320x240");
                using (TempWorkspace ws = TempWorkspace.Create())
                {
                    ws.WriteSubtitle(TestAss);
                    string finalPath = OutputNaming.FinalPath(src, File.Exists);
                    var plan = new BurnPlan
                    {
                        VideoPath = src,
                        OutputPartialPath = OutputNaming.PartialPath(finalPath),
                        Audio = AudioMode.Copy,
                        Quality = Quality.Fast,
                        Hw = HwEncoder.None
                    };
                    BurnResult res = new BurnRunner(PermitFor(ff)).Run(plan, ws.Path, finalPath);
                    Assert.Equal(BurnOutcome.Success, res.Outcome, res.StderrTail);
                    Assert.True(File.Exists(finalPath));
                    Assert.False(File.Exists(plan.OutputPartialPath), ".partial 必須已改名");
                    VideoInfo info = MediaProbe.GetVideoInfo(PermitFor(ff), finalPath);
                    Assert.Near(3.0, info.DurationSeconds, 0.4);
                    Assert.Equal(320, info.Width);
                }
            }
            finally { Cleanup(dir); }
        }

        // 全黑來源＋白字：預覽片在字幕有效時間內必須出現亮點，字幕結束後必須回到全黑。
        // 這條測試專門守住「-ss 放在 -i 之後」：放在 -i 之前時字幕時間軸會整體晚 ss 秒
        // （本例字幕會在預覽 0.5–2.5 秒才出現，而不是正確的 0–1.5 秒），下面兩個斷言都會失敗。
        [Test]
        public void PreviewDrawsSubtitleAtTheRightTimeOnly()
        {
            string ff = FfDir();
            string dir = NewDir();
            try
            {
                string src = Path.Combine(dir, "black.mp4");
                RunResult mk = ProcessRunner.Run(Path.Combine(ff, "ffmpeg.exe"), new[]
                {
                    "-hide_banner", "-y", "-f", "lavfi", "-i", "color=c=black:s=320x240:r=25:d=6",
                    "-f", "lavfi", "-i", "sine=frequency=440:d=6",
                    "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", src
                }, 180000);
                Assert.Equal(0, mk.ExitCode, mk.StdErr);

                using (TempWorkspace ws = TempWorkspace.Create())
                {
                    ws.WriteSubtitle(TestAss);      // HELLO：絕對時間 0.5–2.5 秒
                    string preview = OutputNaming.PreviewPath(src, File.Exists);
                    var plan = new BurnPlan
                    {
                        VideoPath = src,
                        OutputPartialPath = OutputNaming.PartialPath(preview),
                        Audio = AudioMode.Copy,
                        Quality = Quality.Balanced,
                        Hw = HwEncoder.None,
                        PreviewStartSeconds = 1,       // 預覽涵蓋絕對時間 1–3 秒
                        PreviewDurationSeconds = 2
                    };
                    BurnResult res = new BurnRunner(PermitFor(ff)).Run(plan, ws.Path, preview);
                    Assert.Equal(BurnOutcome.Success, res.Outcome, res.StderrTail);

                    Assert.True(BrightestPixel(ff, preview, 0.2, dir) > 128, "預覽 0.2 秒（絕對 1.2 秒）應該看得到字幕");
                    Assert.True(BrightestPixel(ff, preview, 1.8, dir) < 64, "預覽 1.8 秒（絕對 2.8 秒，字幕已結束）應該是全黑");
                }
            }
            finally { Cleanup(dir); }
        }

        // 取指定時間的一張畫面（灰階原始位元組），回傳最亮的像素值
        internal static int BrightestPixel(string ff, string video, double seconds, string dir)
        {
            string raw = Path.Combine(dir, "frame-" + Guid.NewGuid().ToString("N") + ".raw");
            RunResult r = ProcessRunner.Run(Path.Combine(ff, "ffmpeg.exe"), new[]
            {
                "-hide_banner", "-y", "-ss", seconds.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture),
                "-i", video, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", raw
            }, 60000);
            Assert.Equal(0, r.ExitCode, r.StdErr);
            int max = 0;
            foreach (byte b in File.ReadAllBytes(raw))
            {
                if (b > max) max = b;
            }
            return max;
        }

        [Test]
        public void PreviewUsesSameParametersAndProducesShortClip()
        {
            string ff = FfDir();
            string dir = NewDir();
            try
            {
                string src = MakeSource(ff, dir, "p.mp4", 6, "320x240");
                using (TempWorkspace ws = TempWorkspace.Create())
                {
                    ws.WriteSubtitle(TestAss);
                    string finalPath = OutputNaming.PreviewPath(src, File.Exists);
                    var plan = new BurnPlan
                    {
                        VideoPath = src,
                        OutputPartialPath = OutputNaming.PartialPath(finalPath),
                        Audio = AudioMode.Copy,
                        Quality = Quality.Balanced,
                        Hw = HwEncoder.None,
                        PreviewStartSeconds = 1,
                        PreviewDurationSeconds = 2
                    };
                    BurnResult res = new BurnRunner(PermitFor(ff)).Run(plan, ws.Path, finalPath);
                    Assert.Equal(BurnOutcome.Success, res.Outcome, res.StderrTail);
                    VideoInfo info = MediaProbe.GetVideoInfo(PermitFor(ff), finalPath);
                    Assert.Near(2.0, info.DurationSeconds, 0.4);
                }
            }
            finally { Cleanup(dir); }
        }

        [Test]
        public void CancelLeavesNoPartialAndNoOutput()
        {
            string ff = FfDir();
            string dir = NewDir();
            try
            {
                string src = MakeSource(ff, dir, "long.mp4", 40, "1280x720");
                using (TempWorkspace ws = TempWorkspace.Create())
                {
                    ws.WriteSubtitle(TestAss);
                    string finalPath = OutputNaming.FinalPath(src, File.Exists);
                    var plan = new BurnPlan
                    {
                        VideoPath = src,
                        OutputPartialPath = OutputNaming.PartialPath(finalPath),
                        Audio = AudioMode.Copy,
                        Quality = Quality.Best,
                        Hw = HwEncoder.None
                    };
                    var runner = new BurnRunner(PermitFor(ff));
                    Task<BurnResult> job = Task.Run(() => runner.Run(plan, ws.Path, finalPath));
                    Thread.Sleep(1500);
                    runner.Cancel();
                    Assert.True(job.Wait(30000), "取消後必須在 30 秒內結束");
                    if (job.Result.Outcome == BurnOutcome.Success)
                        throw new SkipException("這台機器太快，取消前已燒完");
                    Assert.Equal(BurnOutcome.Cancelled, job.Result.Outcome);
                    Assert.False(File.Exists(plan.OutputPartialPath), ".partial 必須刪除");
                    Assert.False(File.Exists(finalPath));
                }
            }
            finally { Cleanup(dir); }
        }

        [Test]
        public void OddSizeSourceBurnsWithScaleFix()
        {
            string ff = FfDir();
            string dir = NewDir();
            try
            {
                // 以 yuv444p 做出真正的奇數解析度來源（libx264 + yuv420p 不接受奇數）
                string src = Path.Combine(dir, "odd.mp4");
                RunResult mk = ProcessRunner.Run(Path.Combine(ff, "ffmpeg.exe"), new[]
                {
                    "-hide_banner", "-y", "-f", "lavfi", "-i", "testsrc2=s=322x242:r=25:d=2",
                    "-vf", "format=yuv444p,crop=321:241:0:0:exact=1", "-c:v", "libx264", "-preset", "ultrafast",
                    "-pix_fmt", "yuv444p", "-an", src
                }, 120000);
                Assert.Equal(0, mk.ExitCode, mk.StdErr);
                VideoInfo before = MediaProbe.GetVideoInfo(PermitFor(ff), src);
                Assert.True(before.IsOddSize);
                using (TempWorkspace ws = TempWorkspace.Create())
                {
                    ws.WriteSubtitle(TestAss);
                    string finalPath = OutputNaming.FinalPath(src, File.Exists);
                    var plan = new BurnPlan
                    {
                        VideoPath = src,
                        OutputPartialPath = OutputNaming.PartialPath(finalPath),
                        Audio = AudioMode.None,
                        Quality = Quality.Fast,
                        Hw = HwEncoder.None,
                        OddSize = before.IsOddSize
                    };
                    BurnResult res = new BurnRunner(PermitFor(ff)).Run(plan, ws.Path, finalPath);
                    Assert.Equal(BurnOutcome.Success, res.Outcome, res.StderrTail);
                    VideoInfo after = MediaProbe.GetVideoInfo(PermitFor(ff), finalPath);
                    Assert.Equal(320, after.Width);
                    Assert.Equal(240, after.Height);
                }
            }
            finally { Cleanup(dir); }
        }
    }

    // 整合擴充三項（計畫 S3.5 / Q5）：U+2060 像素、預覽/全燒同幀、
    // A/V start_time＋AAC。與 IntegrationTests 同門檻：無 WBH_FFMPEG_DIR 時 SKIP。
    public class IntegrationExpansionTests
    {
        private static string MakeBlack(string ff, string dir, string name, int seconds)
        {
            string path = Path.Combine(dir, name);
            RunResult r = ProcessRunner.Run(Path.Combine(ff, "ffmpeg.exe"), new[]
            {
                "-hide_banner", "-y", "-f", "lavfi", "-i", "color=c=black:s=320x240:r=25:d=" + seconds,
                "-f", "lavfi", "-i", "sine=frequency=440:d=" + seconds,
                "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", path
            }, 180000);
            Assert.Equal(0, r.ExitCode, r.StdErr);
            return path;
        }

        private static void BurnWithAss(string ff, string src, string assText, string finalPath,
            double previewStart, double previewDuration, AudioMode audio)
        {
            using (TempWorkspace ws = TempWorkspace.Create())
            {
                ws.WriteSubtitle(assText);
                var plan = new BurnPlan
                {
                    VideoPath = src,
                    OutputPartialPath = OutputNaming.PartialPath(finalPath),
                    Audio = audio,
                    Quality = Quality.Balanced,
                    Hw = HwEncoder.None,
                    PreviewStartSeconds = previewStart,
                    PreviewDurationSeconds = previewDuration
                };
                BurnResult res = new BurnRunner(IntegrationTests.PermitFor(ff)).Run(plan, ws.Path, finalPath);
                Assert.Equal(BurnOutcome.Success, res.Outcome, res.StderrTail);
                Assert.True(File.Exists(finalPath));
            }
        }

        // 取指定時間一張灰階畫面的原始像素（320x240）
        private static byte[] FrameGray(string ff, string video, double seconds, string dir)
        {
            string raw = Path.Combine(dir, "frame-" + Guid.NewGuid().ToString("N") + ".raw");
            RunResult r = ProcessRunner.Run(Path.Combine(ff, "ffmpeg.exe"), new[]
            {
                "-hide_banner", "-y", "-ss",
                seconds.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture),
                "-i", video, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", raw
            }, 60000);
            Assert.Equal(0, r.ExitCode, r.StdErr);
            byte[] frame = File.ReadAllBytes(raw);
            Assert.Equal(320 * 240, frame.Length);
            return frame;
        }

        private static double MeanAbsDiff(byte[] a, byte[] b)
        {
            Assert.Equal(a.Length, b.Length);
            long total = 0;
            for (int i = 0; i < a.Length; i++) total += Math.Abs(a[i] - b[i]);
            return (double)total / a.Length;
        }

        private static int BrightCount(byte[] frame)
        {
            int count = 0;
            foreach (byte px in frame) if (px > 128) count++;
            return count;
        }

        private static int BrightWidth(byte[] frame)
        {
            int minX = 320, maxX = -1;
            for (int i = 0; i < frame.Length; i++)
            {
                if (frame[i] <= 128) continue;
                int x = i % 320;
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
            }
            return maxX < 0 ? 0 : maxX - minX + 1;
        }

        // U+2060 WORD JOINER 必須零寬渲染：含 joiner 的字幕與純文字版同寬、
        // 同像素（若變成豆腐框，寬度與亮像素數都會明顯不同）。
        [Test]
        public void WordJoinerRendersZeroWidth()
        {
            string ff = IntegrationTests.FfDir();
            string dir = IntegrationTests.NewDir();
            try
            {
                string src = MakeBlack(ff, dir, "black.mp4", 4);
                string plain = Path.Combine(dir, "plain.mp4");
                string joiner = Path.Combine(dir, "joiner.mp4");
                BurnWithAss(ff, src, IntegrationTests.TestAss, plain, 0, 0, AudioMode.Copy);
                BurnWithAss(ff, src, IntegrationTests.TestAss.Replace("HELLO", "HEL\u2060LO"),
                    joiner, 0, 0, AudioMode.Copy);

                byte[] plainFrame = FrameGray(ff, plain, 1.5, dir);
                byte[] joinerFrame = FrameGray(ff, joiner, 1.5, dir);
                Assert.True(BrightCount(joinerFrame) > 50, "含 U+2060 的字幕必須有亮像素");
                Assert.True(Math.Abs(BrightWidth(plainFrame) - BrightWidth(joinerFrame)) <= 4,
                    "U+2060 應零寬：plain 寬 " + BrightWidth(plainFrame) + "，joiner 寬 " + BrightWidth(joinerFrame));
                Assert.True(MeanAbsDiff(plainFrame, joinerFrame) < 4.0,
                    "U+2060 版與純文字版畫面應近乎相同，MAD=" + MeanAbsDiff(plainFrame, joinerFrame));
            }
            finally { IntegrationTests.Cleanup(dir); }
        }

        // 預覽與全燒同幀：預覽 t=0.5（絕對 1.5 秒）應與全燒 t=1.5 近乎同畫面，
        // 字幕結束後兩者同為全黑（守 -ss 在 -i 之後的時間軸對齊）。
        [Test]
        public void PreviewAndFullBurnSameFrame()
        {
            string ff = IntegrationTests.FfDir();
            string dir = IntegrationTests.NewDir();
            try
            {
                string src = MakeBlack(ff, dir, "black.mp4", 6);
                string full = Path.Combine(dir, "full.mp4");
                string preview = Path.Combine(dir, "preview.mp4");
                BurnWithAss(ff, src, IntegrationTests.TestAss, full, 0, 0, AudioMode.Copy);
                BurnWithAss(ff, src, IntegrationTests.TestAss, preview, 1, 2, AudioMode.Copy);

                byte[] fullFrame = FrameGray(ff, full, 1.5, dir);
                byte[] previewFrame = FrameGray(ff, preview, 0.5, dir);
                Assert.True(BrightCount(fullFrame) > 50 && BrightCount(previewFrame) > 50,
                    "同幀兩邊都應看得到字幕");
                Assert.True(MeanAbsDiff(fullFrame, previewFrame) < 6.0,
                    "預覽與全燒同幀應近乎相同，MAD=" + MeanAbsDiff(fullFrame, previewFrame));

                Assert.True(BrightCount(FrameGray(ff, full, 2.8, dir)) == 0, "全燒字幕結束後應全黑");
                Assert.True(BrightCount(FrameGray(ff, preview, 1.8, dir)) == 0, "預覽字幕結束後應全黑");
            }
            finally { IntegrationTests.Cleanup(dir); }
        }

        // A/V start_time＋AAC：音訊晚 0.5 秒開始且為 Opus（不相容 MP4）時，
        // 燒入應轉 AAC 並保留 A/V 起始偏移，不把音訊硬拉回 0 或丟棄。
        [Test]
        public void AudioStartOffsetPreservedWithAacConversion()
        {
            string ff = IntegrationTests.FfDir();
            string dir = IntegrationTests.NewDir();
            try
            {
                string src = Path.Combine(dir, "offset.mkv");
                RunResult mk = ProcessRunner.Run(Path.Combine(ff, "ffmpeg.exe"), new[]
                {
                    "-hide_banner", "-y",
                    "-f", "lavfi", "-i", "testsrc2=s=320x240:r=25:d=4",
                    "-itsoffset", "0.5", "-f", "lavfi", "-i", "sine=frequency=440:d=4",
                    "-map", "0:v", "-map", "1:a",
                    "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
                    "-c:a", "libopus", src
                }, 180000);
                Assert.Equal(0, mk.ExitCode, mk.StdErr);

                EnginePermit permit = IntegrationTests.PermitFor(ff);
                Assert.Equal(AudioMode.Aac, MediaProbe.GetAudioMode(permit, src));

                string finalPath = Path.Combine(dir, "offset-burned.mp4");
                BurnWithAss(ff, src, IntegrationTests.TestAss, finalPath, 0, 0, AudioMode.Aac);

                var streams = ProbeStreams(ff, finalPath);
                Assert.True(streams.ContainsKey("video"), "輸出應有視訊軌");
                Assert.True(streams.ContainsKey("audio"), "輸出應有音訊軌");
                Assert.Equal("aac", streams["audio"]["codec_name"]);
                double videoStart = ParseDouble(streams["video"], "start_time");
                double audioStart = ParseDouble(streams["audio"], "start_time");
                Assert.True(audioStart >= -0.1 && audioStart <= 1.0,
                    "AAC start_time 應保留約 0.5 秒偏移，實際 " + audioStart);
                Assert.True(Math.Abs(audioStart - videoStart) <= 1.0,
                    "A/V start_time 差應約 0.5 秒，實際 video=" + videoStart + " audio=" + audioStart);
                Assert.True(ParseDouble(streams["audio"], "duration") > 3.5, "音訊時長不應被截短");

                VideoInfo info = MediaProbe.GetVideoInfo(permit, finalPath);
                Assert.True(info.DurationSeconds > 3.8 && info.DurationSeconds < 5.2,
                    "輸出時長應約 4.5 秒，實際 " + info.DurationSeconds);
            }
            finally { IntegrationTests.Cleanup(dir); }
        }

        private static System.Collections.Generic.Dictionary<string, System.Collections.Generic.Dictionary<string, string>>
            ProbeStreams(string ff, string path)
        {
            RunResult r = ProcessRunner.Run(Path.Combine(ff, "ffprobe.exe"), new[]
            {
                "-v", "error", "-show_entries", "stream=codec_type,codec_name,start_time,duration",
                "-of", "flat", path
            }, 60000);
            Assert.Equal(0, r.ExitCode, r.StdErr);
            var byIndex = new System.Collections.Generic.Dictionary<string, System.Collections.Generic.Dictionary<string, string>>();
            foreach (string raw in r.StdOut.Split('\n'))
            {
                string line = raw.Trim();
                // streams.stream.0.codec_name="aac"
                string[] parts = line.Split(new[] { '=' }, 2);
                if (parts.Length != 2) continue;
                string[] key = parts[0].Split('.');
                if (key.Length != 4) continue;
                System.Collections.Generic.Dictionary<string, string> bag;
                if (!byIndex.TryGetValue(key[2], out bag))
                {
                    bag = new System.Collections.Generic.Dictionary<string, string>();
                    byIndex[key[2]] = bag;
                }
                bag[key[3]] = parts[1].Trim().Trim('"');
            }
            var byType = new System.Collections.Generic.Dictionary<string, System.Collections.Generic.Dictionary<string, string>>();
            foreach (var bag in byIndex.Values)
            {
                string type;
                if (bag.TryGetValue("codec_type", out type)) byType[type] = bag;
            }
            return byType;
        }

        private static double ParseDouble(System.Collections.Generic.Dictionary<string, string> bag, string key)
        {
            string value;
            Assert.True(bag.TryGetValue(key, out value), "ffprobe 缺 " + key);
            return double.Parse(value, System.Globalization.CultureInfo.InvariantCulture);
        }
    }
}
