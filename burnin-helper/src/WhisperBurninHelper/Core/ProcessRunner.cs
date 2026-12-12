using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Text;

namespace WhisperBurninHelper.Core
{
    public sealed class RunResult
    {
        public int ExitCode = -1;
        public string StdOut = "";
        public string StdErr = "";
        public bool TimedOut;
        public bool StartFailed;
        public int StartErrorCode;      // Win32 NativeErrorCode；0＝未知/非 Win32 失敗
        public string StartErrorMessage;
    }

    // 執行外部程式（ffmpeg / ffprobe）並收集輸出。不開視窗、不經 shell、不讀 stdin。
    // 啟動失敗不丟例外，回報在 RunResult.StartFailed + StartErrorCode 供分類（找不到/被擋/非有效程式）。
    // 注意：本類別是低階啟動器，呼叫端必須先過引擎閘門（EngineGate/EnginePermit）。
    public static class ProcessRunner
    {
        public static RunResult Run(string exe, IEnumerable<string> args, int timeoutMs, string workingDir = null)
        {
            var result = new RunResult();
            var psi = new ProcessStartInfo
            {
                FileName = exe,
                Arguments = ProcessArgs.Join(args),
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8
            };
            if (!string.IsNullOrEmpty(workingDir)) psi.WorkingDirectory = workingDir;

            var stdout = new StringBuilder();
            var stderr = new StringBuilder();
            Process p;
            try
            {
                p = Process.Start(psi);
            }
            catch (Win32Exception ex)
            {
                result.StartFailed = true;
                result.StartErrorCode = ex.NativeErrorCode;
                result.StartErrorMessage = ex.Message;
                return result;
            }
            catch (InvalidOperationException ex)
            {
                result.StartFailed = true;
                result.StartErrorMessage = ex.Message;
                return result;
            }
            if (p == null)
            {
                result.StartFailed = true;
                return result;
            }

            using (p)
            {
                p.OutputDataReceived += (s, e) =>
                {
                    if (e.Data == null) return;
                    lock (stdout) stdout.Append(e.Data).Append('\n');
                };
                p.ErrorDataReceived += (s, e) =>
                {
                    if (e.Data == null) return;
                    lock (stderr) stderr.Append(e.Data).Append('\n');
                };
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
                CloseStdin(p);

                int wait = timeoutMs > 0 ? timeoutMs : -1;
                if (!p.WaitForExit(wait))
                {
                    result.TimedOut = true;
                    KillQuietly(p);
                }
                p.WaitForExit();    // 無參數版本會等非同步讀取器收完

                result.ExitCode = p.ExitCode;
            }

            lock (stdout) result.StdOut = stdout.ToString();
            lock (stderr) result.StdErr = stderr.ToString();
            return result;
        }

        internal static void CloseStdin(Process p)
        {
            try
            {
                p.StandardInput.Close();
            }
            catch (IOException)
            {
            }
            catch (InvalidOperationException)
            {
            }
        }

        internal static void KillQuietly(Process p)
        {
            try
            {
                if (!p.HasExited) p.Kill();
            }
            catch (InvalidOperationException)
            {
                // 已經結束
            }
            catch (Win32Exception)
            {
                // 正在結束或沒有權限；呼叫端會再等待結束
            }
        }
    }
}
