using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace WhisperBurninHelper.Core
{
    public enum BurnOutcome
    {
        Success,
        Failed,
        Cancelled,
        RenameFailed,   // 燒好了但改不成正式檔名；.partial 保留
        StartFailed     // ffmpeg 啟動不了（找不到或被防毒擋下）
    }

    public sealed class BurnResult
    {
        public BurnOutcome Outcome;
        public int ExitCode;
        public string StderrTail = "";
        public string CommandLine = "";
        public string PartialPath;
        public string FinalPath;
        public bool OutputMissing;      // ffmpeg 回報成功卻找不到輸出檔（常見於防毒軟體隔離）
        public int StartErrorCode;      // StartFailed 時的 Win32 錯誤碼（分類用）
    }

    // 執行一次燒入（或 10 秒預覽）：啟動 ffmpeg、解析進度、處理取消，結束後依結果改名或刪除 .partial（§6.3、§10.3）。
    // Run 是阻塞呼叫，請在背景工作中執行；進度與取消可從其他執行緒讀取／呼叫。
    // 執行點受單一引擎閘門管轄：必須持有有效 EnginePermit（預覽/燒入批次前重驗取得），
    // 未就緒時建構即丟例外、Run 前 permit 失效也零執行。
    public sealed class BurnRunner
    {
        private const int StderrKeepChars = 65536;      // §9.7：stderr 保留尾段 64KB
        private const int GracefulExitWaitMs = 2000;    // §10.3：送 q 後等 2 秒，仍未結束就 Kill

        private readonly EnginePermit permit;
        private readonly Func<ProcessStartInfo, Process> starter;
        private readonly object gate = new object();
        private Process proc;
        private bool cancelRequested;
        private ProgressSnapshot latest;
        private DateTime lastOutputUtc = DateTime.UtcNow;

        public BurnRunner(EnginePermit permit) : this(permit, null)
        {
        }

        // starter 接縫供單元測試計數/模擬啟動失敗；正式路徑為 Process.Start。
        internal BurnRunner(EnginePermit permit, Func<ProcessStartInfo, Process> starter)
        {
            if (permit == null || !permit.IsValid)
                throw new InvalidOperationException(Messages.EngineNotReady);
            this.permit = permit;
            this.starter = starter ?? (psi => Process.Start(psi));
        }

        public ProgressSnapshot Latest
        {
            get { lock (gate) { return latest; } }
        }

        public DateTime LastOutputUtc
        {
            get { lock (gate) { return lastOutputUtc; } }
        }

        public bool CancelRequested
        {
            get { lock (gate) { return cancelRequested; } }
        }

        public BurnResult Run(BurnPlan plan, string workDir, string finalPath)
        {
            var result = new BurnResult { PartialPath = plan.OutputPartialPath, FinalPath = finalPath };
            if (!permit.IsValid)
            {
                // 批次重驗後、啟動前 permit 失效（例如重新檢查開始）：零執行。
                return StartFailure(result, Messages.EngineNotReady, 0);
            }
            var args = FfmpegCommand.BuildBurnArgs(plan);
            result.CommandLine = ProcessArgs.Join(args);

            var psi = new ProcessStartInfo
            {
                FileName = permit.FfmpegPath,
                Arguments = result.CommandLine,
                WorkingDirectory = workDir,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8
            };

            var stderr = new TailBuffer(StderrKeepChars);
            var parser = new ProgressParser();
            Process p;
            try
            {
                p = starter(psi);
            }
            catch (Win32Exception ex)
            {
                return StartFailure(result, ex.Message, ex.NativeErrorCode);
            }
            catch (InvalidOperationException ex)
            {
                return StartFailure(result, ex.Message, 0);
            }
            if (p == null) return StartFailure(result, "Process.Start returned null", 0);

            using (p)
            {
                lock (gate)
                {
                    proc = p;
                    lastOutputUtc = DateTime.UtcNow;
                }

                p.OutputDataReceived += (s, e) =>
                {
                    if (e.Data == null) return;
                    ProgressSnapshot snap = parser.Feed(e.Data);
                    lock (gate)
                    {
                        lastOutputUtc = DateTime.UtcNow;
                        if (snap != null) latest = snap;
                    }
                };
                p.ErrorDataReceived += (s, e) =>
                {
                    if (e.Data != null) stderr.Append(e.Data + "\n");
                };
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();

                // 取消在程序啟動前就被按下的情況：啟動後立刻照取消流程處理
                bool cancelNow;
                lock (gate) { cancelNow = cancelRequested; }
                if (cancelNow) BeginStop(p);

                p.WaitForExit();    // 等結束，並等非同步讀取器收完

                result.ExitCode = p.ExitCode;
                lock (gate) { proc = null; }
            }

            result.StderrTail = stderr.ToString();
            bool cancelled = CancelRequested;
            string partial = plan.OutputPartialPath;

            if (cancelled)
            {
                DeleteQuietly(partial);
                result.Outcome = BurnOutcome.Cancelled;
                return result;
            }

            if (result.ExitCode != 0)
            {
                DeleteQuietly(partial);
                result.Outcome = BurnOutcome.Failed;
                return result;
            }

            if (!File.Exists(partial))
            {
                result.Outcome = BurnOutcome.Failed;
                result.OutputMissing = true;
                return result;
            }

            try
            {
                File.Move(partial, finalPath);
                result.Outcome = BurnOutcome.Success;
            }
            catch (IOException)
            {
                result.Outcome = BurnOutcome.RenameFailed;      // 保留 .partial，告知使用者路徑
            }
            catch (UnauthorizedAccessException)
            {
                result.Outcome = BurnOutcome.RenameFailed;
            }
            return result;
        }

        // 可從任何執行緒呼叫；不阻塞呼叫端
        public void Cancel()
        {
            Process p;
            lock (gate)
            {
                cancelRequested = true;
                p = proc;
            }
            if (p != null) BeginStop(p);
        }

        // 先送 q 請 ffmpeg 優雅結束；2 秒內沒結束就 Kill（§10.3）
        private static void BeginStop(Process p)
        {
            Task.Run(() =>
            {
                try
                {
                    try
                    {
                        p.StandardInput.WriteLine("q");
                        p.StandardInput.Flush();
                    }
                    catch (IOException)
                    {
                    }
                    catch (InvalidOperationException)
                    {
                    }
                    if (!p.WaitForExit(GracefulExitWaitMs)) ProcessRunner.KillQuietly(p);
                }
                catch (InvalidOperationException)
                {
                    // Process 已被 Run 釋放（程序早已結束）
                }
            });
        }

        private static BurnResult StartFailure(BurnResult result, string message, int startErrorCode)
        {
            result.Outcome = BurnOutcome.StartFailed;
            result.StderrTail = message;
            result.StartErrorCode = startErrorCode;
            return result;
        }

        private static void DeleteQuietly(string path)
        {
            // 程序剛被終止時檔案可能暫時被占用，重試幾次
            for (int attempt = 0; attempt < 5; attempt++)
            {
                try
                {
                    if (File.Exists(path)) File.Delete(path);
                    return;
                }
                catch (IOException)
                {
                }
                catch (UnauthorizedAccessException)
                {
                }
                Thread.Sleep(200);
            }
        }
    }
}
