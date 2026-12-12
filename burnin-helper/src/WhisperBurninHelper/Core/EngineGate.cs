using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace WhisperBurninHelper.Core
{
    // 逐檔狀態（計畫 §3.3 MF-4）。PinIncomplete 是建置缺陷態（fallback pin），
    // 不是使用者能修的狀態，但同樣零執行。
    public enum EngineFileState
    {
        Missing,                    // 缺失
        SizeMismatch,               // 大小不符（快速判定，不 hash、不執行）
        HashMismatch,               // hash 不符（不執行）
        ReadFailed,                 // 讀取失敗：被占用/權限/零位元組/同名資料夾/I/O 例外
        AwaitingExecutionCheck,     // 大小與 hash 相符，待執行確認
        ExecutionCheckFailed,       // 執行確認失敗（分類見 EngineExecutionFailure）
        Ready,                      // 就緒
        PinIncomplete               // pin 未內嵌/不完整（建置問題）
    }

    // 執行確認失敗分類（hash 已相符之後才可能發生）。
    public enum EngineExecutionFailure
    {
        None,
        Timeout,                    // 逾時
        StartFailedNotFound,        // 啟動失敗：找不到（驗證後被移走/隔離）
        StartFailedBlocked,         // 啟動失敗：被系統/防毒攔下（access denied 等）
        StartFailedInvalidProgram,  // 啟動失敗：不是有效 Win32 程式
        StartFailedOther,           // 啟動失敗：其他
        VersionMismatch,            // 版本字串不符或無法解析
        MissingSubtitlesFilter,     // ffmpeg 缺 subtitles 濾鏡
        NonZeroExit                 // 非零結束碼
    }

    public sealed class EngineFileResult
    {
        public string FileName;                 // ffmpeg.exe / ffprobe.exe
        public string Path;
        public EngineFileState State;
        public EngineExecutionFailure Failure;
        public long ExpectedSize;
        public long ActualSize = -1;            // -1＝未知（缺失/讀不到）
        public string ExpectedHash;
        public string ActualHash;               // null＝未計算（大小先不符時不 hash）
        public string Version;                  // 執行確認解析到的版本字串
        public string Detail;                   // 例外類型/系統訊息（診斷用，不當主訊息）

        public bool IsReady { get { return State == EngineFileState.Ready; } }

        // 逐檔一句話（並列指名用，ffmpeg 先、ffprobe 後由 EngineStatus 組合）。
        public string Describe()
        {
            switch (State)
            {
                case EngineFileState.Missing:
                    return FileName + "：缺失";
                case EngineFileState.SizeMismatch:
                    return FileName + "：大小不符（應為 " + Bytes(ExpectedSize) + "，目前 " + Bytes(ActualSize) + "）";
                case EngineFileState.HashMismatch:
                    return FileName + "：內容不符（雜湊與釘版不同）";
                case EngineFileState.ReadFailed:
                    return FileName + "：讀取失敗" + (ActualSize == 0 ? "（檔案大小為 0）" : "");
                case EngineFileState.AwaitingExecutionCheck:
                    return FileName + "：雜湊相符，待執行確認";
                case EngineFileState.ExecutionCheckFailed:
                    return FileName + "：雜湊相符，但" + FailureText(Failure);
                case EngineFileState.Ready:
                    return FileName + "：就緒";
                default:
                    return FileName + "：驗證資料未內嵌";
            }
        }

        internal static string FailureText(EngineExecutionFailure failure)
        {
            switch (failure)
            {
                case EngineExecutionFailure.Timeout: return "執行確認逾時";
                case EngineExecutionFailure.StartFailedNotFound: return "啟動時找不到檔案（可能在驗證後被移走或隔離）";
                case EngineExecutionFailure.StartFailedBlocked: return "啟動被系統或防毒軟體攔下";
                case EngineExecutionFailure.StartFailedInvalidProgram: return "不是有效的 Windows 程式";
                case EngineExecutionFailure.StartFailedOther: return "啟動失敗";
                case EngineExecutionFailure.VersionMismatch: return "版本與釘版不符";
                case EngineExecutionFailure.MissingSubtitlesFilter: return "缺少字幕濾鏡";
                case EngineExecutionFailure.NonZeroExit: return "執行確認以錯誤結束";
                default: return "執行確認失敗";
            }
        }

        internal static string Bytes(long value)
        {
            if (value < 0) return "未知";
            return value.ToString("#,##0", CultureInfo.InvariantCulture) + " 位元組（約 " + Format.Size(value) + "）";
        }
    }

    public sealed class EngineStatus
    {
        public EnginePinValues Pin;
        public EngineFileResult Ffmpeg;
        public EngineFileResult Ffprobe;
        public DateTime CheckedUtc;

        public bool IsReady
        {
            get { return Ffmpeg != null && Ffprobe != null && Ffmpeg.IsReady && Ffprobe.IsReady; }
        }

        public bool PinIncomplete
        {
            get { return Pin == null || !Pin.IsComplete; }
        }

        // 兩檔並列指名，順序固定 ffmpeg 先、ffprobe 後。
        public string Summary
        {
            get
            {
                if (Ffmpeg == null || Ffprobe == null) return "引擎狀態未知";
                return Ffmpeg.Describe() + "；" + Ffprobe.Describe() + "。";
            }
        }

        // 對話框標題分態（利截圖判讀）。
        public string DialogTitle
        {
            get
            {
                if (IsReady) return "燒入引擎已就緒";
                if (PinIncomplete) return "引擎驗證資料未內嵌";
                bool anyMissing = Ffmpeg.State == EngineFileState.Missing || Ffprobe.State == EngineFileState.Missing;
                bool anyBadFile = IsBadFile(Ffmpeg) || IsBadFile(Ffprobe);
                bool anyExecFailed = Ffmpeg.State == EngineFileState.ExecutionCheckFailed
                    || Ffprobe.State == EngineFileState.ExecutionCheckFailed;
                if (anyMissing && !anyBadFile && !anyExecFailed) return "還差一步：下載燒入引擎";
                if (anyExecFailed && !anyMissing && !anyBadFile) return "引擎無法執行確認";
                return "引擎檔案不正確";
            }
        }

        private static bool IsBadFile(EngineFileResult r)
        {
            return r.State == EngineFileState.SizeMismatch
                || r.State == EngineFileState.HashMismatch
                || r.State == EngineFileState.ReadFailed;
        }

        // 每一態的「使用者下一步」一句，不留死路。
        public string NextStep
        {
            get
            {
                if (IsReady) return "引擎已就緒，可以預覽與燒入。";
                if (PinIncomplete)
                    return "這個程式版本沒有內嵌引擎驗證資料，無法確認引擎是否正確。請改用正式打包的版本，或把診斷資訊回報給提供程式的人。";
                bool anyReadFailed = Ffmpeg.State == EngineFileState.ReadFailed || Ffprobe.State == EngineFileState.ReadFailed;
                bool anyExecFailed = Ffmpeg.State == EngineFileState.ExecutionCheckFailed
                    || Ffprobe.State == EngineFileState.ExecutionCheckFailed;
                if (anyReadFailed)
                    return "請先關閉可能占用引擎檔的程式，確認檔案不是 0 位元組、也不是同名資料夾，再重新放置正確檔案後按「重新檢查」。";
                if (anyExecFailed)
                    return "檔案雜湊已驗證相符，但執行確認失敗。請在防毒軟體中允許本程式與程式資料夾內的 ffmpeg.exe、ffprobe.exe，再按「重新檢查」；仍失敗請複製診斷資訊回報。";
                return "請依下面步驟下載釘版檔案，把 ffmpeg.exe 與 ffprobe.exe 放進程式資料夾，再按「重新檢查」。常見錯因：抓到 full／shared 版、.7z 檔、最新版而非釘版檔名，或只放了一個檔案。";
            }
        }

        // 可複製診斷資訊：狀態、逐檔結果、期望/實量大小與 hash、程式版本、路徑。
        public string DiagnosticText(string appVersion, string programFolder)
        {
            var sb = new StringBuilder();
            sb.AppendLine(AppInfo.ProgramName + " 引擎診斷資訊");
            sb.AppendLine("程式版本：" + appVersion);
            sb.AppendLine("檢查時間（UTC）：" + CheckedUtc.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture));
            sb.AppendLine("程式資料夾：" + programFolder);
            sb.AppendLine("期望版本：" + (Pin != null ? Pin.VersionString : "（無）"));
            sb.AppendLine("下載檔名：" + (Pin != null ? Pin.ZipFileName : "（無）"));
            sb.AppendLine("pin 完整：" + (!PinIncomplete ? "是" : "否") + "；pin 由 build 產生：" + (Pin != null && Pin.IsGenerated ? "是" : "否"));
            AppendFile(sb, Ffmpeg);
            AppendFile(sb, Ffprobe);
            sb.AppendLine("結論：" + Summary);
            sb.AppendLine("（" + Messages.PathPrivacyNote + "）");
            return sb.ToString();
        }

        private static void AppendFile(StringBuilder sb, EngineFileResult r)
        {
            if (r == null) return;
            sb.AppendLine(r.FileName + "：狀態=" + r.State
                + (r.Failure != EngineExecutionFailure.None ? "/" + r.Failure : "")
                + "；期望大小=" + r.ExpectedSize.ToString(CultureInfo.InvariantCulture)
                + "；實際大小=" + (r.ActualSize >= 0 ? r.ActualSize.ToString(CultureInfo.InvariantCulture) : "未知"));
            sb.AppendLine("  期望 SHA-256：" + (string.IsNullOrEmpty(r.ExpectedHash) ? "（無）" : r.ExpectedHash));
            sb.AppendLine("  實際 SHA-256：" + (string.IsNullOrEmpty(r.ActualHash) ? "（未計算）" : r.ActualHash));
            if (!string.IsNullOrEmpty(r.Version)) sb.AppendLine("  版本字串：" + r.Version);
            if (!string.IsNullOrEmpty(r.Detail)) sb.AppendLine("  詳情：" + r.Detail);
        }
    }

    // 引擎程序啟動接縫：正式路徑走 ProcessRunner；單元測試注入假 runner 計數，
    // 證明未就緒時零執行。所有引擎執行點都必須先持有 EnginePermit（見 EngineGate）。
    public interface IEngineProcessRunner
    {
        RunResult Run(string exe, IEnumerable<string> args, int timeoutMs);
    }

    public sealed class ProcessEngineRunner : IEngineProcessRunner
    {
        public RunResult Run(string exe, IEnumerable<string> args, int timeoutMs)
        {
            return ProcessRunner.Run(exe, args, timeoutMs);
        }
    }

    // 啟動失敗分類：不再把所有失敗都說成防毒（計畫 §3.3 錯誤分類）。
    public static class EngineStartFailureClassifier
    {
        public static EngineExecutionFailure Classify(int nativeErrorCode)
        {
            switch (nativeErrorCode)
            {
                case 2:     // ERROR_FILE_NOT_FOUND
                case 3:     // ERROR_PATH_NOT_FOUND
                    return EngineExecutionFailure.StartFailedNotFound;
                case 5:     // ERROR_ACCESS_DENIED
                case 740:   // ERROR_ELEVATION_REQUIRED
                case 1260:  // ERROR_ACCESS_DISABLED_BY_POLICY
                    return EngineExecutionFailure.StartFailedBlocked;
                case 193:   // ERROR_BAD_EXE_FORMAT
                case 216:   // ERROR_EXE_MACHINE_TYPE_MISMATCH
                    return EngineExecutionFailure.StartFailedInvalidProgram;
                default:
                    return EngineExecutionFailure.StartFailedOther;
            }
        }
    }

    // 逐檔驗證器（同步阻塞，呼叫端放背景執行緒）：大小快速判定 → hash →
    // 兩支 -version + 版本字串 → ffmpeg subtitles 濾鏡。順序寫死：
    // 任一檔大小/hash 未過，兩支都不執行（先驗證後執行，MF-2）。
    public sealed class EngineVerifier
    {
        // 執行確認逾時沿用現行自檢的 15 秒（計畫 §3.3 定案記錄）。
        public const int ExecutionCheckTimeoutMs = 15000;

        private readonly IEngineProcessRunner runner;

        public EngineVerifier(IEngineProcessRunner runner)
        {
            this.runner = runner ?? new ProcessEngineRunner();
        }

        public EngineStatus Verify(EnginePinValues pin, string ffmpegPath, string ffprobePath, CancellationToken cancellationToken)
        {
            var status = new EngineStatus
            {
                Pin = pin,
                CheckedUtc = DateTime.UtcNow,
                Ffmpeg = NewResult("ffmpeg.exe", ffmpegPath, pin != null ? pin.FfmpegSize : 0, pin != null ? pin.FfmpegSha256 : null),
                Ffprobe = NewResult("ffprobe.exe", ffprobePath, pin != null ? pin.FfprobeSize : 0, pin != null ? pin.FfprobeSha256 : null)
            };

            if (pin == null || !pin.IsComplete)
            {
                status.Ffmpeg.State = EngineFileState.PinIncomplete;
                status.Ffprobe.State = EngineFileState.PinIncomplete;
                return status;
            }

            // 階段一：逐檔大小快速判定（兩檔都判完才進 hash）。
            CheckSize(status.Ffmpeg);
            CheckSize(status.Ffprobe);
            cancellationToken.ThrowIfCancellationRequested();

            // 階段二：大小相符者 hash；任一未過都不執行任何一支。
            if (status.Ffmpeg.State == EngineFileState.AwaitingExecutionCheck)
                CheckHash(status.Ffmpeg, cancellationToken);
            if (status.Ffprobe.State == EngineFileState.AwaitingExecutionCheck)
                CheckHash(status.Ffprobe, cancellationToken);
            cancellationToken.ThrowIfCancellationRequested();

            if (status.Ffmpeg.State != EngineFileState.AwaitingExecutionCheck
                || status.Ffprobe.State != EngineFileState.AwaitingExecutionCheck)
            {
                return status;
            }

            // 階段三：執行確認。兩支 -version 都跑（hash 已驗證，安全），
            // 讓組合狀態能並列指名；subtitles 濾鏡只在 ffmpeg 版本相符後查。
            CheckVersion(status.Ffmpeg, true, pin.VersionString, cancellationToken);
            CheckVersion(status.Ffprobe, false, pin.VersionString, cancellationToken);
            if (status.Ffmpeg.State == EngineFileState.Ready)
                CheckSubtitlesFilter(status.Ffmpeg, cancellationToken);
            status.CheckedUtc = DateTime.UtcNow;
            return status;
        }

        private static EngineFileResult NewResult(string fileName, string path, long expectedSize, string expectedHash)
        {
            return new EngineFileResult
            {
                FileName = fileName,
                Path = path,
                State = EngineFileState.Missing,
                ExpectedSize = expectedSize,
                ExpectedHash = expectedHash
            };
        }

        private static void CheckSize(EngineFileResult r)
        {
            try
            {
                if (Directory.Exists(r.Path))
                {
                    r.State = EngineFileState.ReadFailed;
                    r.Detail = "同名資料夾冒充檔案";
                    return;
                }
                if (!File.Exists(r.Path))
                {
                    r.State = EngineFileState.Missing;
                    return;
                }
                r.ActualSize = new FileInfo(r.Path).Length;
            }
            catch (Exception ex) when (!(ex is OutOfMemoryException))
            {
                r.State = EngineFileState.ReadFailed;
                r.Detail = ex.GetType().Name + ": " + ex.Message;
                return;
            }

            if (r.ActualSize == 0)
            {
                r.State = EngineFileState.ReadFailed;
                r.Detail = "檔案大小為 0 位元組";
            }
            else if (r.ActualSize != r.ExpectedSize)
            {
                r.State = EngineFileState.SizeMismatch;
            }
            else
            {
                r.State = EngineFileState.AwaitingExecutionCheck;
            }
        }

        private static void CheckHash(EngineFileResult r, CancellationToken cancellationToken)
        {
            try
            {
                r.ActualHash = ComputeSha256Hex(r.Path, cancellationToken);
            }
            catch (OperationCanceledException)
            {
                throw;
            }
            catch (Exception ex) when (!(ex is OutOfMemoryException))
            {
                // 被占用/權限/I/O：讀取失敗，不誤診為不符或防毒。
                r.State = EngineFileState.ReadFailed;
                r.Detail = ex.GetType().Name + ": " + ex.Message;
                return;
            }

            if (!string.Equals(r.ActualHash, r.ExpectedHash, StringComparison.OrdinalIgnoreCase))
            {
                r.State = EngineFileState.HashMismatch;
            }
        }

        internal static string ComputeSha256Hex(string path, CancellationToken cancellationToken)
        {
            using (var sha = SHA256.Create())
            using (var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, 81920))
            {
                var buffer = new byte[81920];
                int read;
                while ((read = stream.Read(buffer, 0, buffer.Length)) > 0)
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    sha.TransformBlock(buffer, 0, read, null, 0);
                }
                sha.TransformFinalBlock(new byte[0], 0, 0);
                var sb = new StringBuilder(64);
                foreach (byte b in sha.Hash) sb.Append(b.ToString("x2", CultureInfo.InvariantCulture));
                return sb.ToString();
            }
        }

        private void CheckVersion(EngineFileResult r, bool isFfmpeg, string expectedVersion, CancellationToken cancellationToken)
        {
            RunResult run = RunGuarded(r, new List<string> { "-version" });
            if (run == null) return;
            cancellationToken.ThrowIfCancellationRequested();
            string output = (run.StdOut ?? "") + "\n" + (run.StdErr ?? "");
            r.Version = isFfmpeg ? FfmpegSelfCheck.ParseVersion(output) : FfmpegSelfCheck.ParseFfprobeVersion(output);
            if (!string.Equals(r.Version, expectedVersion, StringComparison.Ordinal))
            {
                Fail(r, EngineExecutionFailure.VersionMismatch,
                    "期望版本 " + expectedVersion + "，實際 " + (r.Version ?? "（無法解析）"));
                return;
            }
            r.State = EngineFileState.Ready;
        }

        private void CheckSubtitlesFilter(EngineFileResult r, CancellationToken cancellationToken)
        {
            RunResult run = RunGuarded(r, new List<string> { "-hide_banner", "-filters" });
            if (run == null) return;
            cancellationToken.ThrowIfCancellationRequested();
            if (!FfmpegSelfCheck.HasSubtitlesFilter((run.StdOut ?? "") + "\n" + (run.StdErr ?? "")))
            {
                Fail(r, EngineExecutionFailure.MissingSubtitlesFilter, "-filters 清單無 subtitles");
            }
        }

        // 回傳 null 表示已把失敗寫進 r（逾時/啟動失敗/非零結束/例外）。
        private RunResult RunGuarded(EngineFileResult r, List<string> args)
        {
            RunResult run;
            try
            {
                run = runner.Run(r.Path, args, ExecutionCheckTimeoutMs);
            }
            catch (Exception ex) when (!(ex is OutOfMemoryException))
            {
                Fail(r, EngineExecutionFailure.StartFailedOther, ex.GetType().Name + ": " + ex.Message);
                return null;
            }
            if (run == null)
            {
                Fail(r, EngineExecutionFailure.StartFailedOther, "runner 回傳 null");
                return null;
            }
            if (run.StartFailed)
            {
                Fail(r, EngineStartFailureClassifier.Classify(run.StartErrorCode),
                    "啟動失敗，系統錯誤碼 " + run.StartErrorCode.ToString(CultureInfo.InvariantCulture)
                    + (string.IsNullOrEmpty(run.StartErrorMessage) ? "" : "：" + run.StartErrorMessage));
                return null;
            }
            if (run.TimedOut)
            {
                Fail(r, EngineExecutionFailure.Timeout, "超過 " + (ExecutionCheckTimeoutMs / 1000) + " 秒未回應");
                return null;
            }
            if (run.ExitCode != 0)
            {
                Fail(r, EngineExecutionFailure.NonZeroExit,
                    "結束碼 " + run.ExitCode.ToString(CultureInfo.InvariantCulture));
                return null;
            }
            return run;
        }

        private static void Fail(EngineFileResult r, EngineExecutionFailure failure, string detail)
        {
            r.State = EngineFileState.ExecutionCheckFailed;
            r.Failure = failure;
            r.Detail = detail;
        }
    }

    // 本次檢查通過的執行許可。所有引擎執行點（MediaProbe、HardwareProbe、
    // BurnRunner、預覽/燒入批次）都必須持有有效 permit；重新檢查開始即失效。
    public sealed class EnginePermit
    {
        private readonly EngineGate gate;
        private readonly int generation;

        internal EnginePermit(EngineGate gate, int generation, string ffmpegPath, string ffprobePath)
        {
            this.gate = gate;
            this.generation = generation;
            FfmpegPath = ffmpegPath;
            FfprobePath = ffprobePath;
        }

        public string FfmpegPath { get; private set; }
        public string FfprobePath { get; private set; }

        public bool IsValid
        {
            get { return gate != null && gate.IsPermitValid(generation); }
        }
    }

    public sealed class EngineBatchResult
    {
        public EngineStatus Status;
        public EnginePermit Permit;     // null＝未就緒，呼叫端不得執行任何引擎
    }

    // 單一引擎閘門（MF-2 紅線）：啟動自檢、重新檢查、每次預覽/燒入批次前
    // 都走同一非同步流程重跑完整狀態機（至少重 hash 兩檔，不看快取、
    // 不以 mtime/size 快取冒充驗證）；檢查中與未就緒一律零執行。
    public sealed class EngineGate
    {
        private readonly object sync = new object();
        private readonly EngineVerifier verifier;
        private EngineStatus current;
        private bool checking;
        private bool conclusionInvalidated;  // 取消/失敗後舊結論作廢，但保留狀態供顯示與再進入
        private int generation;
        private Task<EngineStatus> checkTask;

        public EngineGate(EnginePinValues pin, string ffmpegPath, string ffprobePath, IEngineProcessRunner runner = null)
        {
            Pin = pin;
            FfmpegPath = ffmpegPath;
            FfprobePath = ffprobePath;
            verifier = new EngineVerifier(runner);
        }

        public EnginePinValues Pin { get; private set; }
        public string FfmpegPath { get; private set; }
        public string FfprobePath { get; private set; }

        public bool IsChecking { get { lock (sync) { return checking; } } }

        public EngineStatus CurrentStatus { get { lock (sync) { return current; } } }

        // 檢查被取消/失敗後需要重新檢查（舊就緒結論已作廢）。
        public bool NeedsRecheck
        {
            get { lock (sync) { return conclusionInvalidated && !checking; } }
        }

        // 只有「本次檢查通過且不在檢查中」才可執行。
        public bool CanExecute
        {
            get { lock (sync) { return !checking && !conclusionInvalidated && current != null && current.IsReady; } }
        }

        // 非同步檢查（hash 在背景執行緒，不凍結 UI）。檢查中重入回傳同一個
        // Task（防連點）；取消時丟 OperationCanceledException 且不留半套狀態
        // （舊就緒結論作廢、舊 permit 失效，回到未就緒態等重新檢查）。
        public Task<EngineStatus> CheckAsync(CancellationToken cancellationToken = default(CancellationToken))
        {
            lock (sync)
            {
                if (checking && checkTask != null) return checkTask;
                checking = true;
                generation++;
                int gen = generation;
                checkTask = Task.Run(() =>
                {
                    try
                    {
                        EngineStatus status = verifier.Verify(Pin, FfmpegPath, FfprobePath, cancellationToken);
                        lock (sync)
                        {
                            if (gen == generation)
                            {
                                current = status;
                                conclusionInvalidated = false;
                                checking = false;
                            }
                        }
                        return status;
                    }
                    catch
                    {
                        lock (sync)
                        {
                            if (gen == generation)
                            {
                                // 取消/失敗不留半套狀態：舊就緒結論作廢、須重新檢查，
                                // 但保留上次狀態供顯示與再進入入口（不卡在檢查中）。
                                conclusionInvalidated = true;
                                checking = false;
                            }
                        }
                        throw;
                    }
                });
                return checkTask;
            }
        }

        // 預覽/燒入使用批次前重驗：若已有檢查進行中，先等它結束再跑一次新的，
        // 確保這一批次的 hash 是本次點擊後量的，不沿用啟動快取。
        public async Task<EngineBatchResult> VerifyForUseAsync(CancellationToken cancellationToken = default(CancellationToken))
        {
            Task<EngineStatus> inFlight;
            lock (sync) { inFlight = checking ? checkTask : null; }
            if (inFlight != null)
            {
                try { await inFlight.ConfigureAwait(false); }
                catch (OperationCanceledException) { /* 前一次檢查被取消，照樣跑新的 */ }
            }
            EngineStatus status = await CheckAsync(cancellationToken).ConfigureAwait(false);
            return new EngineBatchResult { Status = status, Permit = CurrentPermit() };
        }

        public EnginePermit CurrentPermit()
        {
            lock (sync)
            {
                if (checking || conclusionInvalidated || current == null || !current.IsReady) return null;
                return new EnginePermit(this, generation, FfmpegPath, FfprobePath);
            }
        }

        internal bool IsPermitValid(int permitGeneration)
        {
            lock (sync)
            {
                return !checking && !conclusionInvalidated && permitGeneration == generation
                    && current != null && current.IsReady;
            }
        }
    }
}
