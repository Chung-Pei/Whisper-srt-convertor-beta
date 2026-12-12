using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using WhisperBurninHelper.Core;

namespace WhisperBurninHelper.Tests
{
    // 引擎閘門/狀態機單元測試（計畫 §3.3）：假 runner 計數證明未就緒零執行，
    // 逐檔狀態組合並列指名，連結文案/URL/pin 檔名三者一致。
    public class EngineGateTests
    {
        private const string Version = "9.0.2-essentials_build-www.gyan.dev";
        private static readonly byte[] FfmpegBytes = Encoding.ASCII.GetBytes("fake-ffmpeg-content-0123456789");
        private static readonly byte[] FfprobeBytes = Encoding.ASCII.GetBytes("fake-ffprobe-content-012345678");

        private sealed class FakeRunner : IEngineProcessRunner
        {
            public int Calls;
            public readonly List<string> Log = new List<string>();
            public Func<string, string[], RunResult> Handler;

            public RunResult Run(string exe, IEnumerable<string> args, int timeoutMs)
            {
                Calls++;
                string[] a = args.ToArray();
                Log.Add(Path.GetFileName(exe) + " " + string.Join(" ", a));
                if (Handler != null) return Handler(exe, a);
                return Default(exe, a);
            }

            public static RunResult Default(string exe, string[] args)
            {
                if (args.Contains("-filters"))
                    return Ok("Filters:\n ... subtitles         V->V       Render text subtitles\n");
                string name = Path.GetFileName(exe).StartsWith("ffprobe", StringComparison.OrdinalIgnoreCase)
                    ? "ffprobe" : "ffmpeg";
                return Ok(name + " version " + Version + " Copyright (c) 2000-2026 the FFmpeg developers\n");
            }

            public static RunResult Ok(string stdout)
            {
                return new RunResult { ExitCode = 0, StdOut = stdout };
            }
        }

        private sealed class TempEngine : IDisposable
        {
            public readonly string Dir;
            public string FfmpegPath { get { return Path.Combine(Dir, "ffmpeg.exe"); } }
            public string FfprobePath { get { return Path.Combine(Dir, "ffprobe.exe"); } }

            public TempEngine()
            {
                Dir = Path.Combine(Path.GetTempPath(), "wbh-engine-" + Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(Dir);
            }

            public void WriteBoth()
            {
                File.WriteAllBytes(FfmpegPath, FfmpegBytes);
                File.WriteAllBytes(FfprobePath, FfprobeBytes);
            }

            public EnginePinValues Pin()
            {
                return new EnginePinValues
                {
                    VersionString = Version,
                    FfmpegSha256 = Sha256Hex(FfmpegBytes),
                    FfprobeSha256 = Sha256Hex(FfprobeBytes),
                    FfmpegSize = FfmpegBytes.Length,
                    FfprobeSize = FfprobeBytes.Length,
                    ZipFileName = "ffmpeg-9.0.2-essentials_build.zip",
                    DownloadUrl = "https://github.com/GyanD/codexffmpeg/releases/download/9.0.2/ffmpeg-9.0.2-essentials_build.zip",
                    IsGenerated = true
                };
            }

            public EngineStatus Verify(FakeRunner runner)
            {
                return new EngineVerifier(runner).Verify(Pin(), FfmpegPath, FfprobePath, CancellationToken.None);
            }

            public void Dispose()
            {
                try { Directory.Delete(Dir, true); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }

        private static string Sha256Hex(byte[] bytes)
        {
            using (var sha = SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(bytes);
                var sb = new StringBuilder(64);
                foreach (byte b in hash) sb.Append(b.ToString("x2", CultureInfo.InvariantCulture));
                return sb.ToString();
            }
        }

        [Test]
        public void BothMissingZeroExecution()
        {
            using (var t = new TempEngine())
            {
                var runner = new FakeRunner();
                EngineStatus s = t.Verify(runner);
                Assert.Equal(EngineFileState.Missing, s.Ffmpeg.State);
                Assert.Equal(EngineFileState.Missing, s.Ffprobe.State);
                Assert.False(s.IsReady);
                Assert.Equal(0, runner.Calls);
                Assert.Contains(s.Summary, "ffmpeg.exe：缺失");
                Assert.Contains(s.Summary, "ffprobe.exe：缺失");
            }
        }

        [Test]
        public void MissingPlusSizeMismatchListedInOrder()
        {
            using (var t = new TempEngine())
            {
                File.WriteAllBytes(t.FfprobePath, new byte[] { 1, 2, 3 });
                var runner = new FakeRunner();
                EngineStatus s = t.Verify(runner);
                Assert.Equal(EngineFileState.Missing, s.Ffmpeg.State);
                Assert.Equal(EngineFileState.SizeMismatch, s.Ffprobe.State);
                Assert.True(s.Summary.IndexOf("ffmpeg.exe", StringComparison.Ordinal)
                    < s.Summary.IndexOf("ffprobe.exe", StringComparison.Ordinal));
                Assert.Equal(0, runner.Calls);
            }
        }

        [Test]
        public void SizeMismatchSkipsHashAndExecution()
        {
            using (var t = new TempEngine())
            {
                File.WriteAllBytes(t.FfmpegPath, new byte[] { 9 });
                File.WriteAllBytes(t.FfprobePath, FfprobeBytes);
                var runner = new FakeRunner();
                EngineStatus s = t.Verify(runner);
                Assert.Equal(EngineFileState.SizeMismatch, s.Ffmpeg.State);
                Assert.Null(s.Ffmpeg.ActualHash);
                // ffprobe 大小相符仍 hash 供並列診斷，但兩支都不執行
                Assert.Equal(EngineFileState.AwaitingExecutionCheck, s.Ffprobe.State);
                Assert.Equal(0, runner.Calls);
            }
        }

        [Test]
        public void HashMismatchSameSizeZeroExecution()
        {
            using (var t = new TempEngine())
            {
                byte[] tampered = (byte[])FfmpegBytes.Clone();
                tampered[0] = (byte)'X';
                File.WriteAllBytes(t.FfmpegPath, tampered);
                File.WriteAllBytes(t.FfprobePath, FfprobeBytes);
                var runner = new FakeRunner();
                EngineStatus s = t.Verify(runner);
                Assert.Equal(EngineFileState.HashMismatch, s.Ffmpeg.State);
                Assert.NotNull(s.Ffmpeg.ActualHash);
                Assert.Equal(0, runner.Calls);
            }
        }

        [Test]
        public void SameNameDirectoryIsReadFailed()
        {
            using (var t = new TempEngine())
            {
                Directory.CreateDirectory(t.FfmpegPath);
                File.WriteAllBytes(t.FfprobePath, FfprobeBytes);
                var runner = new FakeRunner();
                EngineStatus s = t.Verify(runner);
                Assert.Equal(EngineFileState.ReadFailed, s.Ffmpeg.State);
                Assert.Equal(0, runner.Calls);
            }
        }

        [Test]
        public void ZeroByteIsReadFailed()
        {
            using (var t = new TempEngine())
            {
                File.WriteAllBytes(t.FfmpegPath, new byte[0]);
                File.WriteAllBytes(t.FfprobePath, FfprobeBytes);
                EngineStatus s = t.Verify(new FakeRunner());
                Assert.Equal(EngineFileState.ReadFailed, s.Ffmpeg.State);
                Assert.Contains(s.Summary, "檔案大小為 0");
            }
        }

        [Test]
        public void LockedFileIsReadFailed()
        {
            if (Environment.OSVersion.Platform != PlatformID.Win32NT)
                throw new SkipException("檔案鎖定語意只在 Windows 驗證");
            using (var t = new TempEngine())
            {
                t.WriteBoth();
                using (new FileStream(t.FfmpegPath, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
                {
                    var runner = new FakeRunner();
                    EngineStatus s = t.Verify(runner);
                    Assert.Equal(EngineFileState.ReadFailed, s.Ffmpeg.State);
                    Assert.Equal(0, runner.Calls);
                }
            }
        }

        [Test]
        public void ReadyRunsBothVersionsThenFiltersInOrder()
        {
            using (var t = new TempEngine())
            {
                t.WriteBoth();
                var runner = new FakeRunner();
                EngineStatus s = t.Verify(runner);
                Assert.True(s.IsReady, s.Summary);
                Assert.Equal(EngineFileState.Ready, s.Ffmpeg.State);
                Assert.Equal(EngineFileState.Ready, s.Ffprobe.State);
                Assert.SequenceEqual(
                    new[] { "ffmpeg.exe -version", "ffprobe.exe -version", "ffmpeg.exe -hide_banner -filters" },
                    runner.Log);
            }
        }

        [Test]
        public void FfprobeVersionMismatchNamed()
        {
            using (var t = new TempEngine())
            {
                t.WriteBoth();
                var runner = new FakeRunner
                {
                    Handler = (exe, args) => Path.GetFileName(exe).StartsWith("ffprobe", StringComparison.OrdinalIgnoreCase)
                        ? FakeRunner.Ok("ffprobe version 8.0-other\n")
                        : FakeRunner.Default(exe, args)
                };
                EngineStatus s = t.Verify(runner);
                Assert.Equal(EngineFileState.Ready, s.Ffmpeg.State);
                Assert.Equal(EngineFileState.ExecutionCheckFailed, s.Ffprobe.State);
                Assert.Equal(EngineExecutionFailure.VersionMismatch, s.Ffprobe.Failure);
                Assert.False(s.IsReady);
            }
        }

        [Test]
        public void FfmpegVersionMismatchSkipsFilters()
        {
            using (var t = new TempEngine())
            {
                t.WriteBoth();
                var runner = new FakeRunner
                {
                    Handler = (exe, args) => Path.GetFileName(exe).StartsWith("ffprobe", StringComparison.OrdinalIgnoreCase)
                        ? FakeRunner.Default(exe, args)
                        : FakeRunner.Ok("ffmpeg version 8.0-other\n")
                };
                EngineStatus s = t.Verify(runner);
                Assert.Equal(EngineExecutionFailure.VersionMismatch, s.Ffmpeg.Failure);
                Assert.Equal(EngineFileState.Ready, s.Ffprobe.State);
                Assert.False(runner.Log.Any(l => l.Contains("-filters")));
            }
        }

        [Test]
        public void MissingSubtitlesFilterClassified()
        {
            using (var t = new TempEngine())
            {
                t.WriteBoth();
                var runner = new FakeRunner
                {
                    Handler = (exe, args) => args.Contains("-filters")
                        ? FakeRunner.Ok(" ... ass               V->V       Render ASS subtitles\n")
                        : FakeRunner.Default(exe, args)
                };
                EngineStatus s = t.Verify(runner);
                Assert.Equal(EngineFileState.ExecutionCheckFailed, s.Ffmpeg.State);
                Assert.Equal(EngineExecutionFailure.MissingSubtitlesFilter, s.Ffmpeg.Failure);
            }
        }

        [Test]
        public void ExecutionTimeoutClassified()
        {
            using (var t = new TempEngine())
            {
                t.WriteBoth();
                var runner = new FakeRunner
                {
                    Handler = (exe, args) => new RunResult { TimedOut = true, ExitCode = -1 }
                };
                EngineStatus s = t.Verify(runner);
                Assert.Equal(EngineExecutionFailure.Timeout, s.Ffmpeg.Failure);
                Assert.Equal(EngineExecutionFailure.Timeout, s.Ffprobe.Failure);
            }
        }

        [Test]
        public void StartFailureCodesClassified()
        {
            Assert.Equal(EngineExecutionFailure.StartFailedNotFound, EngineStartFailureClassifier.Classify(2));
            Assert.Equal(EngineExecutionFailure.StartFailedNotFound, EngineStartFailureClassifier.Classify(3));
            Assert.Equal(EngineExecutionFailure.StartFailedBlocked, EngineStartFailureClassifier.Classify(5));
            Assert.Equal(EngineExecutionFailure.StartFailedInvalidProgram, EngineStartFailureClassifier.Classify(193));
            Assert.Equal(EngineExecutionFailure.StartFailedOther, EngineStartFailureClassifier.Classify(999));

            using (var t = new TempEngine())
            {
                t.WriteBoth();
                var runner = new FakeRunner
                {
                    Handler = (exe, args) => new RunResult { StartFailed = true, StartErrorCode = 5 }
                };
                EngineStatus s = t.Verify(runner);
                Assert.Equal(EngineExecutionFailure.StartFailedBlocked, s.Ffmpeg.Failure);
                Assert.Contains(s.NextStep, "防毒");
            }
        }

        [Test]
        public void PinIncompleteZeroExecution()
        {
            using (var t = new TempEngine())
            {
                t.WriteBoth();
                EnginePinValues pin = t.Pin();
                pin.FfprobeSha256 = "";
                pin.FfprobeSize = 0;
                var runner = new FakeRunner();
                EngineStatus s = new EngineVerifier(runner).Verify(pin, t.FfmpegPath, t.FfprobePath, CancellationToken.None);
                Assert.True(s.PinIncomplete);
                Assert.False(s.IsReady);
                Assert.Equal(0, runner.Calls);
            }
        }

        [Test]
        public void SummaryCombinationsKeepFfmpegFirst()
        {
            EngineFileState[] states =
            {
                EngineFileState.Missing, EngineFileState.SizeMismatch, EngineFileState.HashMismatch,
                EngineFileState.ReadFailed, EngineFileState.AwaitingExecutionCheck,
                EngineFileState.ExecutionCheckFailed, EngineFileState.Ready
            };
            foreach (EngineFileState a in states)
            {
                foreach (EngineFileState b in states)
                {
                    var s = new EngineStatus
                    {
                        Ffmpeg = new EngineFileResult { FileName = "ffmpeg.exe", State = a, ExpectedSize = 10, ActualSize = 3 },
                        Ffprobe = new EngineFileResult { FileName = "ffprobe.exe", State = b, ExpectedSize = 10, ActualSize = 3 }
                    };
                    Assert.True(s.Summary.IndexOf("ffmpeg.exe", StringComparison.Ordinal)
                        < s.Summary.IndexOf("ffprobe.exe", StringComparison.Ordinal), a + "/" + b);
                    Assert.Equal(a == EngineFileState.Ready && b == EngineFileState.Ready, s.IsReady);
                }
            }
        }

        [Test]
        public void DialogTitleStates()
        {
            using (var t = new TempEngine())
            {
                EngineStatus missing = t.Verify(new FakeRunner());
                Assert.Equal("還差一步：下載燒入引擎", missing.DialogTitle);

                File.WriteAllBytes(t.FfmpegPath, new byte[] { 1 });
                File.WriteAllBytes(t.FfprobePath, FfprobeBytes);
                Assert.Equal("引擎檔案不正確", t.Verify(new FakeRunner()).DialogTitle);

                t.WriteBoth();
                var blocked = new FakeRunner
                {
                    Handler = (exe, args) => new RunResult { StartFailed = true, StartErrorCode = 5 }
                };
                Assert.Equal("引擎無法執行確認", t.Verify(blocked).DialogTitle);
                Assert.Equal("燒入引擎已就緒", t.Verify(new FakeRunner()).DialogTitle);
            }
        }

        [Test]
        public void LinkThreeWayConsistency()
        {
            using (var t = new TempEngine())
            {
                EnginePinValues pin = t.Pin();
                Assert.Equal("下載 ffmpeg-9.0.2-essentials_build.zip（gyan 官方發佈）", pin.DownloadButtonText);
                Assert.True(pin.DownloadUrl.EndsWith("/" + pin.ZipFileName, StringComparison.Ordinal));
                Assert.True(pin.IsHttpsUrlEndingWithZipFileName());
                Assert.Contains(pin.ZipFileName, pin.VersionString.Split('-')[0]);
            }
        }

        [Test]
        public void CurrentPinLinkThreeWayConsistency()
        {
            EnginePinValues pin = EnginePinValues.Current;
            Assert.Equal("下載 " + pin.ZipFileName + "（gyan 官方發佈）", pin.DownloadButtonText);
            Assert.True(pin.DownloadUrl.EndsWith("/" + pin.ZipFileName, StringComparison.Ordinal),
                pin.DownloadUrl);
            Assert.Contains(pin.ZipFileName, pin.VersionString.Split('-')[0]);
            // fallback pin 不完整＝永不就緒；build 產生 pin 則必須完整
            Assert.Equal(pin.IsGenerated, pin.IsComplete);
        }

        [Test]
        public void IncompletePinIsNeverComplete()
        {
            // 嚴格 pin 無逃生門：六常數任一缺失/形狀錯誤，IsComplete 必須為 false，
            // 引擎永不就緒（fallback pin 即此形狀，打包不得出貨）。
            using (var t = new TempEngine())
            {
                Assert.True(t.Pin().IsComplete);
                EnginePinValues p = t.Pin(); p.FfmpegSha256 = "";
                Assert.False(p.IsComplete, "empty ffmpeg hash");
                p = t.Pin(); p.FfprobeSha256 = "xyz";
                Assert.False(p.IsComplete, "malformed ffprobe hash");
                p = t.Pin(); p.FfmpegSize = 0;
                Assert.False(p.IsComplete, "zero ffmpeg size");
                p = t.Pin(); p.FfprobeSize = 0;
                Assert.False(p.IsComplete, "zero ffprobe size");
                p = t.Pin(); p.VersionString = "";
                Assert.False(p.IsComplete, "empty version string");
                p = t.Pin(); p.DownloadUrl = p.DownloadUrl.Replace("https://", "http://");
                Assert.False(p.IsComplete, "non-https download URL");
                p = t.Pin(); p.ZipFileName = "ffmpeg-other.zip";
                Assert.False(p.IsComplete, "zip file name does not match URL");
            }
        }

        [Test]
        public void GuideTextStepsAndWarnings()
        {
            using (var t = new TempEngine())
            {
                EnginePinValues pin = t.Pin();
                string steps = EngineGuideText.BuildSteps(pin, @"C:\Users\test\程式", true);
                Assert.Contains(steps, pin.DownloadButtonText);
                Assert.Contains(steps, "bin 資料夾內的 ffmpeg.exe、ffprobe.exe");
                Assert.Contains(steps, "不要改名");
                Assert.Contains(steps, "LICENSE-ffmpeg.txt");
                Assert.Contains(steps, pin.VersionString);
                Assert.Contains(steps, pin.FfmpegSize.ToString("#,##0", CultureInfo.InvariantCulture));
                Assert.DoesNotContain(steps, "不能寫入");

                string notWritable = EngineGuideText.BuildSteps(pin, @"C:\Program Files\程式", false);
                Assert.Contains(notWritable, "不能寫入");
                Assert.Contains(notWritable, "桌面或文件");

                string temp = EngineGuideText.BuildSteps(pin, Path.Combine(Path.GetTempPath(), "wbh-zip"), true);
                Assert.Contains(temp, "zip 預覽");
            }
        }

        [Test]
        public void DiagnosticTextContents()
        {
            using (var t = new TempEngine())
            {
                byte[] tampered = (byte[])FfmpegBytes.Clone();
                tampered[0] = (byte)'X';
                File.WriteAllBytes(t.FfmpegPath, tampered);
                File.WriteAllBytes(t.FfprobePath, FfprobeBytes);
                EngineStatus s = t.Verify(new FakeRunner());
                string text = s.DiagnosticText("1.0.2", t.Dir);
                Assert.Contains(text, "狀態=HashMismatch");
                Assert.Contains(text, s.Ffmpeg.ExpectedHash);
                Assert.Contains(text, s.Ffmpeg.ActualHash);
                Assert.Contains(text, Messages.PathPrivacyNote);
            }
        }

        // ---- 假 runner 四路徑零執行（自檢/拖檔探測/硬體探測/預覽燒入批次） ----

        [Test]
        public void SelfCheckPathZeroExecutionWhenMissing()
        {
            using (var t = new TempEngine())
            {
                var runner = new FakeRunner();
                var gate = new EngineGate(t.Pin(), t.FfmpegPath, t.FfprobePath, runner);
                EngineStatus s = gate.CheckAsync().GetAwaiter().GetResult();
                Assert.False(s.IsReady);
                Assert.False(gate.CanExecute);
                Assert.Null(gate.CurrentPermit());
                Assert.Equal(0, runner.Calls);
            }
        }

        [Test]
        public void DragProbePathZeroExecutionWhenNotReady()
        {
            var runner = new FakeRunner();
            try
            {
                MediaProbe.GetVideoInfo(null, @"C:\影片\v.mp4", runner);
                throw new AssertionException("未就緒探測應丟 MediaProbeException");
            }
            catch (MediaProbeException ex)
            {
                Assert.True(ex.IsEngineNotReady);
                Assert.DoesNotContain(ex.Message, "讀不懂");
            }
            Assert.Equal(0, runner.Calls);
        }

        [Test]
        public void HardwareProbePathZeroExecutionWhenNotReady()
        {
            var runner = new FakeRunner();
            Assert.Throws<InvalidOperationException>(() => HardwareProbe.Detect(null, runner));
            Assert.Equal(0, runner.Calls);
        }

        [Test]
        public void PreviewBurnBatchPathZeroExecutionWhenNotReady()
        {
            using (var t = new TempEngine())
            {
                var runner = new FakeRunner();
                var gate = new EngineGate(t.Pin(), t.FfmpegPath, t.FfprobePath, runner);
                EngineBatchResult batch = gate.VerifyForUseAsync().GetAwaiter().GetResult();
                Assert.Null(batch.Permit);
                Assert.Equal(0, runner.Calls);

                int starterCalls = 0;
                Assert.Throws<InvalidOperationException>(() =>
                    new BurnRunner(batch.Permit, psi => { starterCalls++; return null; }));
                Assert.Equal(0, starterCalls);
            }
        }

        [Test]
        public void RecheckInvalidatesOldPermit()
        {
            using (var t = new TempEngine())
            {
                t.WriteBoth();
                var runner = new FakeRunner();
                var gate = new EngineGate(t.Pin(), t.FfmpegPath, t.FfprobePath, runner);
                gate.CheckAsync().GetAwaiter().GetResult();
                EnginePermit oldPermit = gate.CurrentPermit();
                Assert.NotNull(oldPermit);
                Assert.True(oldPermit.IsValid);

                using (var entered = new ManualResetEventSlim(false))
                using (var release = new ManualResetEventSlim(false))
                {
                    runner.Handler = (exe, args) =>
                    {
                        entered.Set();
                        release.Wait(10000);
                        return FakeRunner.Default(exe, args);
                    };
                    System.Threading.Tasks.Task<EngineStatus> recheck = gate.CheckAsync();
                    Assert.True(entered.Wait(10000), "重新檢查應進入執行確認");
                    Assert.True(gate.IsChecking);
                    Assert.False(oldPermit.IsValid);

                    var probeRunner = new FakeRunner();
                    Assert.Throws<MediaProbeException>(() =>
                        MediaProbe.GetVideoInfo(oldPermit, @"C:\影片\v.mp4", probeRunner));
                    Assert.Equal(0, probeRunner.Calls);

                    release.Set();
                    EngineStatus s = recheck.GetAwaiter().GetResult();
                    Assert.True(s.IsReady);
                    Assert.True(gate.CurrentPermit().IsValid);
                }
            }
        }

[Test]
        public void CancelledRecheckInvalidatesConclusionButKeepsReentry()
        {
            using (var t = new TempEngine())
            {
                t.WriteBoth();
                var runner = new FakeRunner();
                var gate = new EngineGate(t.Pin(), t.FfmpegPath, t.FfprobePath, runner);
                gate.CheckAsync().GetAwaiter().GetResult();
                Assert.True(gate.CanExecute);

                using (var entered = new ManualResetEventSlim(false))
                using (var release = new ManualResetEventSlim(false))
                using (var cts = new CancellationTokenSource())
                {
                    runner.Handler = (exe, args) =>
                    {
                        entered.Set();
                        release.Wait(10000);
                        return FakeRunner.Default(exe, args);
                    };
                    System.Threading.Tasks.Task<EngineStatus> recheck = gate.CheckAsync(cts.Token);
                    Assert.True(entered.Wait(10000));
                    cts.Cancel();
                    release.Set();
                    try
                    {
                        recheck.GetAwaiter().GetResult();
                        throw new AssertionException("取消的檢查應丟 OperationCanceledException");
                    }
                    catch (OperationCanceledException)
                    {
                    }
                }
                Assert.False(gate.IsChecking);
                Assert.False(gate.CanExecute);
                Assert.True(gate.NeedsRecheck);
                Assert.NotNull(gate.CurrentStatus);
                Assert.Null(gate.CurrentPermit());

                runner.Handler = null;
                Assert.True(gate.CheckAsync().GetAwaiter().GetResult().IsReady);
                Assert.True(gate.CanExecute);
            }
        }

        [Test]
        public void RecheckAfterFixingFilesBecomesReady()
        {
            using (var t = new TempEngine())
            {
                var runner = new FakeRunner();
                var gate = new EngineGate(t.Pin(), t.FfmpegPath, t.FfprobePath, runner);
                Assert.False(gate.CheckAsync().GetAwaiter().GetResult().IsReady);
                t.WriteBoth();
                EngineStatus s = gate.CheckAsync().GetAwaiter().GetResult();
                Assert.True(s.IsReady, s.Summary);
                Assert.NotNull(gate.CurrentPermit());
            }
        }

        [Test]
        public void BatchReverifyDetectsTamperSameSize()
        {
            using (var t = new TempEngine())
            {
                t.WriteBoth();
                var runner = new FakeRunner();
                var gate = new EngineGate(t.Pin(), t.FfmpegPath, t.FfprobePath, runner);
                gate.CheckAsync().GetAwaiter().GetResult();
                Assert.True(gate.CanExecute);
                int callsWhenReady = runner.Calls;

                byte[] tampered = (byte[])FfmpegBytes.Clone();
                tampered[1] = (byte)'Y';
                File.WriteAllBytes(t.FfmpegPath, tampered);

                EngineBatchResult batch = gate.VerifyForUseAsync().GetAwaiter().GetResult();
                Assert.Null(batch.Permit);
                Assert.Equal(EngineFileState.HashMismatch, batch.Status.Ffmpeg.State);
                // 重驗在 hash 階段就擋下，沒有再執行任何一支
                Assert.Equal(callsWhenReady, runner.Calls);
            }
        }

        [Test]
        public void BurnRunnerStartFailureKeepsErrorCode()
        {
            using (var t = new TempEngine())
            {
                t.WriteBoth();
                var gate = new EngineGate(t.Pin(), t.FfmpegPath, t.FfprobePath, new FakeRunner());
                gate.CheckAsync().GetAwaiter().GetResult();
                var runner = new BurnRunner(gate.CurrentPermit(),
                    psi => { throw new Win32Exception(5); });
                var plan = new BurnPlan
                {
                    VideoPath = @"C:\影片\v.mp4",
                    OutputPartialPath = Path.Combine(t.Dir, "v.partial.mp4"),
                    Audio = AudioMode.None,
                    Quality = Quality.Balanced,
                    Hw = HwEncoder.None
                };
                BurnResult r = runner.Run(plan, t.Dir, Path.Combine(t.Dir, "v.mp4"));
                Assert.Equal(BurnOutcome.StartFailed, r.Outcome);
                Assert.Equal(5, r.StartErrorCode);
                Assert.Contains(Messages.EngineStartFailure(
                    EngineStartFailureClassifier.Classify(r.StartErrorCode)), "雜湊已驗證");
            }
        }

        [Test]
        public void MessagesConditionalWording()
        {
            Assert.Contains(Messages.AboutLicenseFiles(true, true), "見程式資料夾內的 LICENSE-ffmpeg.txt");
            Assert.Contains(Messages.AboutLicenseFiles(false, false), "目前沒有 LICENSE-ffmpeg.txt");
            Assert.Contains(Messages.AboutFfmpegNotReady(Version, "ffmpeg.exe：缺失。"), Version);
            Assert.Contains(Messages.Offline, "下載按鈕");
            Assert.Contains(Messages.EngineStartFailure(EngineExecutionFailure.StartFailedInvalidProgram), "不是有效的 Windows 程式");
            Assert.DoesNotContain(Messages.EngineMissing, "完整的 zip");
            Assert.DoesNotContain(Messages.AntivirusBlocked, "下載頁");
        }

        [Test]
        public void ParsesFfprobeVersion()
        {
            Assert.Equal(Version, FfmpegSelfCheck.ParseFfprobeVersion(
                "ffprobe version " + Version + " Copyright (c) 2007-2026 the FFmpeg developers\n"));
            Assert.Null(FfmpegSelfCheck.ParseFfprobeVersion("ffmpeg version " + Version));
        }
    }
}
