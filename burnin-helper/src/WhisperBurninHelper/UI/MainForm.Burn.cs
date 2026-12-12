using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using WhisperBurninHelper.Core;

namespace WhisperBurninHelper.UI
{
    // 開始前檢查（§10.1）、燒入／預覽流程、進度、取消、結果、關閉視窗
    public sealed partial class MainForm
    {
        // 在背景執行緒準備時用的輸入快照：不在背景執行緒讀控制項
        private sealed class PrepareInput
        {
            public string VideoPath;
            public SubtitleSession Subtitle;
            public StyleChoice Choice;
            public string Keyword;
            public string KeywordColor;
            public Quality Quality;
            public bool UseHardware;
            public bool IsPreview;
            public string FontOverride;     // ASS 路徑：force_style 只覆寫 FontName；null＝不覆寫
            public string SrtFont;          // SRT 路徑：寫進 Style 的字型名
        }

        private sealed class PreparedJob
        {
            public BurnPlan Plan;
            public string FinalPath;
            public TempWorkspace Workspace;
            public VideoInfo Video;
            public double TotalSeconds;
            public string Notice = "";
            public string Error;            // 非 null＝檢查沒過，人話訊息
            public bool Cancelled;
        }

        private bool running;
        private volatile bool cancelRequested;
        private bool closeWhenIdle;
        private BurnRunner runner;
        private Stopwatch stopwatch;
        private MovingAverage etaAverage;
        private double progressTotalSeconds;
        private string lastResultPath;

        private async void OnStartClick(object sender, EventArgs e)
        {
            await RunBurnAsync(false);
        }

        private async void OnPreviewClick(object sender, EventArgs e)
        {
            await RunBurnAsync(true);
        }

        private async Task RunBurnAsync(bool preview)
        {
            if (!CanStart()) return;

            // §10.1-1 檔案仍在
            if (!File.Exists(videoPath) || !File.Exists(subtitlePath))
            {
                MessageBox.Show(this, Messages.FileMissing, AppInfo.ProgramName, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }

            // §10.1-7 關鍵字不合法：再提醒一次，使用者同意才繼續（此時不會上色）
            string keyword;
            if (subtitle.CanColorize && KeywordColorizer.Validate(keywordBox.Text, out keyword) == KeywordStatus.Illegal)
            {
                DialogResult answer = MessageBox.Show(this, Messages.KeywordConfirm, AppInfo.ProgramName,
                    MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2);
                if (answer != DialogResult.Yes) return;
            }

            PrepareInput input = SnapshotInput(preview);
            string inputVideo = videoPath;

            running = true;
            cancelRequested = false;
            runner = null;
            statusOverride = null;
            ClearResult();
            ShowProgressUi(true);
            UpdateButtons();

            PreparedJob job = null;
            bool showGuideAfter = false;
            try
            {
                // 每次預覽/燒入使用批次前重跑完整狀態機（至少重 hash 兩檔，
                // 不看啟動快取）；未就緒零執行，開引導讓使用者處理後再按一次。
                SetStatus(Messages.CheckingEngine, false);
                EngineBatchResult batch = await engineGate.VerifyForUseAsync();
                if (batch.Permit == null)
                {
                    ffmpegVersion = null;
                    showGuideAfter = true;
                    return;
                }
                ffmpegVersion = batch.Status.Ffmpeg.Version;
                if (cancelRequested)
                {
                    FinishCancelled();
                    return;
                }
                SetStatus(Messages.Preparing, false);
                EnginePermit permit = batch.Permit;
                job = await Task.Run(() => Prepare(input, permit));

                if (job.Cancelled)
                {
                    FinishCancelled();
                    return;
                }
                if (job.Error != null)
                {
                    statusOverride = "無法開始";
                    statusIsError = true;
                    SetStatus(statusOverride, true);
                    ErrorDialog.Show(this, AppInfo.ProgramName, job.Error, null);
                    return;
                }

                runner = new BurnRunner(permit);
                if (cancelRequested) runner.Cancel();     // 準備期間按的取消：runner 當時還不存在，這裡補送
                stopwatch = Stopwatch.StartNew();
                etaAverage = new MovingAverage(5);
                progressTotalSeconds = job.TotalSeconds;
                BeginRunningDisplay();

                BurnResult result = await Task.Run(() => runner.Run(job.Plan, job.Workspace.Path, job.FinalPath));
                progressTimer.Stop();
                HandleResult(result, job, preview, inputVideo);
            }
            catch (Exception ex)
            {
                if (ex is OutOfMemoryException) throw;
                SetStatus("發生未預期的錯誤", true);
                string detail = ErrorDetail.Build(DateTime.Now, AppInfo.Version, ffmpegVersion, inputVideo,
                    video != null ? video.FileSize : 0, "", ex.GetType().Name + ": " + ex.Message);
                ErrorDialog.Show(this, AppInfo.ProgramName, Messages.UnexpectedError, detail);
            }
            finally
            {
                progressTimer.Stop();
                if (job != null && job.Workspace != null)
                {
                    TempWorkspace workspace = job.Workspace;
                    await Task.Run(() => workspace.Dispose());      // 成功、失敗、取消都要刪暫存目錄（§11）
                }
                running = false;
                runner = null;
                ShowProgressUi(false);
                UpdateAll();
                if (closeWhenIdle) BeginInvoke(new Action(Close));
                else if (showGuideAfter) ShowEngineGuide();
            }
        }

        private PrepareInput SnapshotInput(bool preview)
        {
            string keyword;
            KeywordColorizer.Validate(keywordBox.Text, out keyword);
            return new PrepareInput
            {
                VideoPath = videoPath,
                Subtitle = subtitle,
                Choice = new StyleChoice
                {
                    FontUi = choice.FontUi,
                    Alignment = choice.Alignment,
                    DistanceUi = choice.DistanceUi,
                    SrtColorRgb = choice.SrtColorRgb
                },
                Keyword = keyword,
                KeywordColor = keywordColor.ColorRgb,
                Quality = SelectedQuality(),
                UseHardware = hwCheck.Checked,
                IsPreview = preview,
                FontOverride = subtitle.IsAss ? FontResolver.OverrideFor(fontState) : null,
                SrtFont = FontResolver.Resolve(fontState)
            };
        }

        // 背景執行緒：§10.1 其餘檢查＋建立暫存副本。檢查不過回傳 Error；使用者取消回傳 Cancelled。
        // 暫存目錄一旦建立，所有失敗路徑都在這裡負責刪除；成功才交給呼叫端（交接後由呼叫端的 finally 刪）。
        private PreparedJob Prepare(PrepareInput input, EnginePermit permit)
        {
            var job = new PreparedJob();

            // §10.1-2 ffprobe 能判讀影片（同時取得時長、尺寸、檔案大小與音訊處理方式）
            VideoInfo info;
            AudioMode audio;
            try
            {
                info = MediaProbe.GetVideoInfo(permit, input.VideoPath);
                audio = MediaProbe.GetAudioMode(permit, input.VideoPath);
            }
            catch (MediaProbeException ex)
            {
                job.Error = ex.Message;
                return job;
            }
            if (cancelRequested) return Cancelled(job);

            // §10.1-3 輸出資料夾可寫入
            string folder = Path.GetDirectoryName(input.VideoPath);
            string writeError;
            if (!Preflight.IsDirectoryWritable(folder, out writeError))
            {
                job.Error = Messages.FolderNotWritable;
                return job;
            }

            // §10.1-4 磁碟空間（10 秒預覽輸出很小，略過）
            if (!input.IsPreview)
            {
                long? free = Preflight.GetFreeBytes(folder);
                long required = Preflight.RequiredBytes(info.FileSize);
                if (free.HasValue && free.Value < required)
                {
                    job.Error = Preflight.DiskSpaceMessage(required, free.Value);
                    return job;
                }
            }

            // §10.1-6 輸出路徑不得與輸入相同
            string finalPath = input.IsPreview
                ? OutputNaming.PreviewPath(input.VideoPath, File.Exists)
                : OutputNaming.FinalPath(input.VideoPath, File.Exists);
            string partialPath = OutputNaming.PartialPath(finalPath);
            if (OutputNaming.SamePath(finalPath, input.VideoPath) || OutputNaming.SamePath(partialPath, input.VideoPath))
            {
                job.Error = Messages.OutputSameAsInput;
                return job;
            }

            // §8.4 硬體加速探測：不可用就退回軟體編碼並告知
            HwEncoder hardware = HwEncoder.None;
            if (input.UseHardware)
            {
                try
                {
                    hardware = HardwareProbe.Detect(permit);
                }
                catch (InvalidOperationException)
                {
                    job.Error = Messages.EngineNotReady;
                    return job;
                }
                if (hardware == HwEncoder.None) job.Notice += Messages.HwUnavailable + " ";
            }
            if (audio == AudioMode.Aac) job.Notice += Messages.AudioConverted + " ";
            if (cancelRequested) return Cancelled(job);

            // §8.1 暫存副本：預覽與正式燒入共用同一條 Render 管線（§8.5）
            PreviewWindow window = input.IsPreview
                ? PreviewWindow.Compute(input.Subtitle.FirstStartSeconds, info.DurationSeconds)
                : null;

            TempWorkspace workspace = TempWorkspace.Create();
            bool handedOff = false;
            try
            {
                string assText = input.Subtitle.Render(input.Choice, input.Keyword, input.KeywordColor, input.SrtFont);
                workspace.WriteSubtitle(assText);
                if (cancelRequested) return Cancelled(job);

                job.Plan = new BurnPlan
                {
                    VideoPath = input.VideoPath,
                    OutputPartialPath = partialPath,
                    SubtitleFileName = TempWorkspace.SubtitleName,
                    OddSize = info.IsOddSize,
                    FontOverride = input.FontOverride,
                    Audio = audio,
                    Quality = input.Quality,
                    Hw = hardware,
                    PreviewStartSeconds = window != null ? window.Start : 0,
                    PreviewDurationSeconds = window != null ? window.Length : 0
                };
                job.FinalPath = finalPath;
                job.Video = info;
                job.TotalSeconds = window != null ? window.Length : info.DurationSeconds;
                job.Workspace = workspace;
                handedOff = true;
                return job;
            }
            finally
            {
                if (!handedOff) workspace.Dispose();
            }
        }

        private static PreparedJob Cancelled(PreparedJob job)
        {
            job.Cancelled = true;
            return job;
        }

        // ---------- 進度
        private void ShowProgressUi(bool on)
        {
            progressPanel.Visible = on;
            stallLabel.Visible = false;
            cancelButton.Enabled = on;
            if (on)
            {
                // 準備階段：還不知道進度，用跑馬燈
                progressBar.Style = ProgressBarStyle.Marquee;
                progressBar.MarqueeAnimationSpeed = 30;
                progressDetail.Text = Messages.Preparing;
                SetStatus(Messages.Preparing, false);
            }
            else
            {
                progressBar.MarqueeAnimationSpeed = 0;
                progressBar.Style = ProgressBarStyle.Continuous;
                progressBar.Value = 0;
            }
        }

        private void BeginRunningDisplay()
        {
            progressBar.MarqueeAnimationSpeed = 0;
            progressBar.Style = ProgressBarStyle.Continuous;
            progressBar.Value = 0;
            progressDetail.Text = Format.Percent(0) + "　已用 0:00　剩餘 " + Format.Eta(null);
            SetStatus(Messages.Burning, false);
            progressTimer.Start();
        }

        private void OnProgressTick(object sender, EventArgs e)
        {
            BurnRunner current = runner;
            if (current == null || stopwatch == null) return;

            ProgressSnapshot snap = current.Latest;
            double elapsed = stopwatch.Elapsed.TotalSeconds;
            double percent = snap == null ? 0 : ProgressMath.Percent(snap.OutTimeSeconds, progressTotalSeconds, false);
            progressBar.Value = Math.Max(0, Math.Min(1000, (int)Math.Round(percent * 10)));

            // 剩餘時間：進度 < 2% 顯示「計算中…」；之後取最近 5 次的移動平均，避免數字跳動（§9.7）
            double? eta = ProgressMath.EtaSeconds(elapsed, percent);
            double? shown = eta.HasValue ? (double?)etaAverage.Add(eta.Value) : null;

            string text = Format.Percent(percent) + "　已用 " + Format.Duration(elapsed) + "　剩餘 " + Format.Eta(shown);
            if (snap != null && !double.IsNaN(snap.Speed) && snap.Speed > 0)
            {
                text += "　約 " + snap.Speed.ToString("0.0", CultureInfo.InvariantCulture) + " 倍速";
            }
            progressDetail.Text = text;

            stallLabel.Visible = Watchdog.IsStalled(current.LastOutputUtc, DateTime.UtcNow);
        }

        // ---------- 取消
        private void OnCancelClick(object sender, EventArgs e)
        {
            RequestCancel();
        }

        private void RequestCancel()
        {
            if (!running) return;
            cancelRequested = true;
            cancelButton.Enabled = false;
            SetStatus("正在取消…", false);
            BurnRunner current = runner;
            if (current != null) current.Cancel();
        }

        private void FinishCancelled()
        {
            statusOverride = "已取消";
            statusIsError = false;
            SetStatus(statusOverride, false);
            ShowResultText(Messages.Cancelled, null);
        }

        // ---------- 結果
        private void HandleResult(BurnResult result, PreparedJob job, bool preview, string inputVideo)
        {
            switch (result.Outcome)
            {
                case BurnOutcome.Success:
                    statusOverride = Messages.Done;
                    statusIsError = false;
                    SetStatus(statusOverride, false);
                    lastResultPath = result.FinalPath;
                    ShowResultText(Messages.Done + (preview ? "預覽檔：" : "輸出：") + result.FinalPath
                        + (job.Notice.Length > 0 ? "\n" + job.Notice.Trim() : ""), preview);
                    break;

                case BurnOutcome.Cancelled:
                    FinishCancelled();
                    break;

                case BurnOutcome.RenameFailed:
                    ReportFailure("燒入完成但無法改檔名", Messages.RenameFailedPrefix + result.PartialPath, result, job, inputVideo);
                    break;

                case BurnOutcome.StartFailed:
                    ReportFailure("無法啟動燒入引擎",
                        Messages.EngineStartFailure(EngineStartFailureClassifier.Classify(result.StartErrorCode)),
                        result, job, inputVideo);
                    break;

                default:
                    string message = result.OutputMissing ? Messages.OutputMissingBlocked : Messages.BurnFailed;
                    if (job.Plan.Hw != HwEncoder.None) message += "\n" + Messages.BurnFailedHardwareAdvice;
                    ReportFailure("燒入失敗", message, result, job, inputVideo);
                    break;
            }
        }

        private void ReportFailure(string status, string message, BurnResult result, PreparedJob job, string inputVideo)
        {
            statusOverride = status;
            statusIsError = true;
            SetStatus(status, true);
            string detail = ErrorDetail.Build(DateTime.Now, AppInfo.Version, ffmpegVersion, inputVideo,
                job.Video != null ? job.Video.FileSize : 0, result.CommandLine, result.StderrTail);
            ErrorDialog.Show(this, AppInfo.ProgramName, message, detail);
        }

        // previewKind：true＝預覽檔（顯示「開啟預覽檔」）、false＝全片（顯示「開啟所在資料夾」）、null＝沒有按鈕
        private void ShowResultText(string text, bool? previewKind)
        {
            resultLabel.Text = text;
            openPreviewButton.Visible = previewKind == true;
            openFolderButton.Visible = previewKind == false;
            resultPanel.Visible = true;
        }

        private void ClearResult()
        {
            resultPanel.Visible = false;
            resultLabel.Text = "";
            openPreviewButton.Visible = false;
            openFolderButton.Visible = false;
            lastResultPath = null;
        }

        private void OnOpenFolderClick(object sender, EventArgs e)
        {
            if (lastResultPath == null) return;
            if (!File.Exists(lastResultPath))
            {
                MessageBox.Show(this, Messages.ResultFileMissing, AppInfo.ProgramName, MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            try
            {
                // 開啟檔案總管並選取輸出檔；引號與跳脫交給 ProcessArgs
                Process.Start("explorer.exe", ProcessArgs.ExplorerSelect(lastResultPath));
            }
            catch (Win32Exception)
            {
                MessageBox.Show(this, "無法開啟檔案總管。輸出檔在：" + lastResultPath, AppInfo.ProgramName,
                    MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
        }

        private void OnOpenPreviewClick(object sender, EventArgs e)
        {
            if (lastResultPath == null) return;
            if (!File.Exists(lastResultPath))
            {
                MessageBox.Show(this, Messages.ResultFileMissing, AppInfo.ProgramName, MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            try
            {
                Process.Start(new ProcessStartInfo(lastResultPath) { UseShellExecute = true });    // 系統預設播放器；路徑不經命令列解析
            }
            catch (Win32Exception)
            {
                MessageBox.Show(this, "無法開啟預覽檔。預覽檔在：" + lastResultPath, AppInfo.ProgramName,
                    MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
        }

        // ---------- 關閉視窗
        private void OnFormClosing(object sender, FormClosingEventArgs e)
        {
            // 引擎檢查中允許關閉（引導對話框內檢查會先取消；啟動檢查隨程式結束），不留半套狀態。
            if (!running) return;

            e.Cancel = true;    // 執行中一律先擋下；使用者確認後取消燒入，結束時自動關閉
            DialogResult answer = MessageBox.Show(this, Messages.CloseWhileRunning, AppInfo.ProgramName,
                MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2);
            if (answer == DialogResult.Yes)
            {
                closeWhenIdle = true;
                RequestCancel();
            }
        }
    }
}
