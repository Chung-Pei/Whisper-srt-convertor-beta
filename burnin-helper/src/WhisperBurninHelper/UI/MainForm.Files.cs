using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using WhisperBurninHelper.Core;

namespace WhisperBurninHelper.UI
{
    // 檔案載入、檔案資訊顯示、引擎閘門（啟動檢查/重新檢查/引導）、按鈕狀態
    public sealed partial class MainForm
    {
        private string videoPath;
        private VideoInfo video;
        private string subtitlePath;
        private SubtitleSession subtitle;
        private string autoFoundNote;
        private bool probing;

        // 單一引擎閘門（MF-2）：所有引擎執行點都先過它，未就緒零執行。
        private readonly EngineGate engineGate =
            new EngineGate(EnginePinValues.Current, ToolPaths.Ffmpeg, ToolPaths.Ffprobe);
        private bool engineGuideOpen;
        private string ffmpegVersion;

        // 字型列舉要數百毫秒，改在啟動檢查的背景工作中做；完成前是 Pending，燒入按鈕不可按。
        private FontState fontState = FontState.Pending;
        private bool fontCheckDone;

        // 狀態列的覆寫文字（完成／已取消／失敗）：使用者換檔或重新開始時清除
        private string statusOverride;
        private bool statusIsError;

        // ---------- 引擎檢查與引導（§3.3）
        // 啟動檢查：非同步驗證（大小→hash→執行確認），不凍結 UI。
        // 未就緒時開啟引導對話框；每次啟動未就緒都再出現（不做「不再顯示」）。
        private async void StartEngineCheck()
        {
            Task<List<string>> fontsTask = Task.Run(() => InstalledFonts.ListOrNull());
            EngineStatus status = null;
            try
            {
                status = await CheckEngineAsync(CancellationToken.None);
            }
            catch (OperationCanceledException)
            {
                // 視窗關閉時取消，不再更新畫面
            }
            List<string> fonts = await fontsTask;
            if (IsDisposed) return;
            fontState = FontResolver.Classify(fonts);
            fontCheckDone = true;
            UpdateAll();
            if (status != null && !status.IsReady && !IsDisposed)
            {
                ShowEngineGuide();
            }
            else if (status != null && status.IsReady)
            {
                await ProbePendingVideoAsync();
            }
        }

        // 啟動/重新檢查共用同一非同步流程與同一狀態機實例（MF-6）。
        // 回傳本次狀態；取消時丟 OperationCanceledException，閘門回到未就緒態。
        private async Task<EngineStatus> CheckEngineAsync(CancellationToken cancellationToken)
        {
            Task<EngineStatus> check = engineGate.CheckAsync(cancellationToken);
            UpdateAll();    // 檢查中：狀態列優先顯示「驗證引擎中…」，按鈕停用防連點
            EngineStatus status = await check;
            if (IsDisposed) return status;
            ffmpegVersion = status.IsReady ? status.Ffmpeg.Version : null;
            if (status.IsReady) statusOverride = null;
            UpdateAll();
            return status;
        }

        private void OnEngineButtonClick(object sender, EventArgs e)
        {
            ShowEngineGuide();
        }

        // 開啟引導（稍後再進入的常駐入口/About/啟動未就緒/批次重驗失敗共用）。
        // 對話框內重新檢查成功會自動關閉；關閉後就緒則補探測已選影片。
        private async void ShowEngineGuide()
        {
            if (engineGuideOpen || running || IsDisposed) return;
            EngineStatus status = engineGate.CurrentStatus;
            if (status == null || engineGate.IsChecking) return;
            engineGuideOpen = true;
            try
            {
                using (var dialog = new EngineGuideDialog(status, ct => CheckEngineAsync(ct)))
                {
                    dialog.ShowDialog(this);
                }
            }
            finally
            {
                engineGuideOpen = false;
            }
            if (IsDisposed) return;
            UpdateAll();
            if (engineGate.CanExecute)
            {
                await ProbePendingVideoAsync();
            }
        }

        // 就緒後自動補探測：未就緒時選的影片只記路徑、不探測、不誤報讀不懂。
        private async Task ProbePendingVideoAsync()
        {
            if (videoPath == null || video != null || probing || running) return;
            if (!engineGate.CanExecute) return;
            await LoadVideoAsync(videoPath);
            UpdateAll();
        }

        // ---------- 拖放與選檔
        private async void OnFilesDropped(string[] paths)
        {
            await HandleFilesAsync(paths);
        }

        private async void OnBrowse(object sender, EventArgs e)
        {
            using (var dlg = new OpenFileDialog())
            {
                dlg.Title = "選取影片和字幕檔";
                dlg.Multiselect = true;
                dlg.CheckFileExists = true;
                dlg.Filter = "影片與字幕檔|*.mp4;*.m4v;*.mov;*.mkv;*.webm;*.avi;*.ass;*.srt|所有檔案|*.*";
                if (dlg.ShowDialog(this) != DialogResult.OK) return;
                await HandleFilesAsync(dlg.FileNames);
            }
        }

        private async Task HandleFilesAsync(string[] paths)
        {
            if (running || probing) return;

            DropResult dropped = MediaFiles.SortDropped(paths);
            if (dropped.Unsupported.Count > 0)
            {
                MessageBox.Show(this, Messages.UnsupportedDrop, AppInfo.ProgramName, MessageBoxButtons.OK, MessageBoxIcon.Information);
            }

            statusOverride = null;
            if (dropped.SubtitlePath != null) LoadSubtitle(dropped.SubtitlePath, null);

            if (dropped.VideoPath != null)
            {
                await LoadVideoAsync(dropped.VideoPath);
                if (dropped.SubtitlePath == null && videoPath != null)
                {
                    // 只拖入影片：同資料夾、同主檔名的字幕（.ass 優先，其次 .srt）自動配對（§4.1-2）
                    string sibling = MediaFiles.FindSiblingSubtitle(dropped.VideoPath);
                    if (sibling != null) LoadSubtitle(sibling, Messages.AutoFoundSubtitle(Path.GetFileName(sibling)));
                }
            }

            ClearResult();
            UpdateAll();
        }

        private async Task LoadVideoAsync(string path)
        {
            videoPath = path;
            video = null;

            // 未就緒/檢查中拖檔寫死（MF-2）：可選檔、可載字幕與樣式，
            // 但不探測、不誤報「讀不懂影片」；就緒後由 ProbePendingVideoAsync 補探測。
            EnginePermit permit = engineGate.CurrentPermit();
            if (permit == null)
            {
                probing = false;
                UpdateAll();
                return;
            }

            probing = true;
            UpdateAll();

            string error = null;
            bool engineNotReady = false;
            VideoInfo info = null;
            try
            {
                info = await Task.Run(() => MediaProbe.GetVideoInfo(permit, path));
            }
            catch (MediaProbeException ex)
            {
                error = ex.Message;
                engineNotReady = ex.IsEngineNotReady;
            }
            catch (Exception ex) when (!(ex is OutOfMemoryException))
            {
                error = Messages.VideoUnreadable;
            }
            finally
            {
                probing = false;     // 任何例外都要放開，否則拖放區會永遠 disabled
            }

            if (IsDisposed) return;
            if (engineNotReady)
            {
                // 探測前 permit 失效（重新檢查開始）：保留選檔等就緒補探測，不誤報。
                video = null;
            }
            else if (error != null)
            {
                videoPath = null;
                video = null;
                MessageBox.Show(this, error, AppInfo.ProgramName, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
            else
            {
                video = info;
            }
        }

        private void LoadSubtitle(string path, string note)
        {
            SubtitleSession session;
            try
            {
                session = SubtitleSession.Load(path);
            }
            catch (SubtitleParseException ex)
            {
                MessageBox.Show(this, ex.Message, AppInfo.ProgramName, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }

            subtitle = session;
            subtitlePath = path;
            autoFoundNote = note;
            LoadStyleControls();        // 換字幕檔：整區重置為新檔的預設值、關鍵字清除（§4.1-7/8）
        }

        // ---------- 畫面狀態
        private void UpdateAll()
        {
            UpdateInfoLabels();
            UpdateButtons();
            UpdateStatus();
        }

        private void UpdateInfoLabels()
        {
            if (video != null)
            {
                videoInfoLabel.Text = "影片：" + Path.GetFileName(videoPath) + "（" + video.Width + "×" + video.Height
                    + "，" + Format.Duration(video.DurationSeconds) + "，" + Format.Size(video.FileSize) + "）";
            }
            else if (videoPath != null)
            {
                videoInfoLabel.Text = "影片：" + Path.GetFileName(videoPath) + "（"
                    + (probing ? "讀取中…" : Messages.VideoPendingEngine) + "）";
            }
            else
            {
                videoInfoLabel.Text = "影片：尚未選取";
            }

            if (subtitle != null)
            {
                string kind = subtitle.IsAss ? "ASS" : "SRT";
                string count = subtitle.SegmentCount > 0 ? subtitle.SegmentCount + " 段" : "讀不到字幕段落";
                subtitleInfoLabel.Text = "字幕：" + subtitle.FileName + "（" + kind + "，" + count + "）";
            }
            else
            {
                subtitleInfoLabel.Text = "字幕：尚未選取";
            }

            var notes = new List<string>();
            if (!string.IsNullOrEmpty(autoFoundNote) && subtitle != null) notes.Add(autoFoundNote);
            string fontNote = subtitle != null ? Messages.FontNote(fontState) : null;
            if (fontNote != null) notes.Add(fontNote);
            if (subtitle != null && subtitle.SkippedBlocks > 0) notes.Add(Messages.SkippedBlocks(subtitle.SkippedBlocks));
            if (video != null && subtitle == null) notes.Add(Messages.NeedSubtitle);
            if (video == null && videoPath == null && !probing && subtitle != null) notes.Add(Messages.NeedVideo);
            noteLabel.Text = string.Join("\n", notes);
            noteLabel.Visible = notes.Count > 0;

            if (videoPath != null)
            {
                string outName = Path.GetFileName(OutputNaming.FinalPath(videoPath, File.Exists));
                outputLabel.Text = "輸出：" + outName + "（與影片同一資料夾）";
            }
            else
            {
                outputLabel.Text = "輸出：—";
            }
        }

        private bool CanStart()
        {
            return video != null && subtitle != null && !probing && !running
                && fontCheckDone && engineGate.CanExecute;
        }

        private void UpdateButtons()
        {
            bool ready = CanStart();
            startButton.Enabled = ready;
            previewButton.Enabled = ready;
            bool locked = running || probing;
            dropZone.Enabled = !locked;
            optionsGroup.Enabled = !locked;
            ApplyStyleEnabled();

            // 常駐再進入入口：未就緒（含檢查中）顯示；停用理由寫在鄰近文字，
            // 不只靠 tooltip（鍵盤焦點到不了停用按鈕時仍可讀理由）。
            bool engineReady = engineGate.CanExecute;
            bool engineChecking = engineGate.IsChecking || engineGate.CurrentStatus == null;
            engineBanner.Visible = !engineReady;
            engineButton.Enabled = !engineChecking && !running && !engineGuideOpen;
            if (engineChecking)
            {
                engineBannerLabel.Text = Messages.CheckingEngine + "預覽與燒入暫時停用。";
            }
            else if (!engineReady)
            {
                EngineStatus status = engineGate.CurrentStatus;
                engineBannerLabel.Text = engineGate.NeedsRecheck
                    ? "引擎檢查已取消，預覽與燒入已停用。請按「設定燒入引擎」重新檢查。"
                    : "燒入引擎尚未就緒，預覽與燒入已停用。"
                        + (status != null ? status.Summary : "")
                        + "請按「設定燒入引擎」依引導完成設定。";
            }
        }

        // 狀態列優先序寫死（MF-5）：檢查中＞未就緒（附入口）＞就緒/選檔提示；
        // statusOverride（完成/已取消）只在就緒時顯示，不蓋掉引擎狀態。
        private void UpdateStatus()
        {
            if (running) return;    // 執行中由燒入流程自己設定

            if (engineGate.IsChecking || engineGate.CurrentStatus == null)
            {
                SetStatus(Messages.CheckingEngine, false);
            }
            else if (!engineGate.CanExecute)
            {
                SetStatus(Messages.EngineNotReady, true);
            }
            else if (statusOverride != null)
            {
                SetStatus(statusOverride, statusIsError);
            }
            else if (video == null || subtitle == null)
            {
                SetStatus(Messages.SelectBoth, false);
            }
            else
            {
                SetStatus(Messages.Ready, false);
            }
        }

        private void SetStatus(string text, bool isError)
        {
            statusLabel.Text = text;
            statusLabel.ForeColor = isError ? Color.Firebrick : SystemColors.ControlText;
        }

        private void OnQualityChanged(object sender, EventArgs e)
        {
            string text;
            if (qualityBest.Checked) text = "畫質優先：畫質最好，需要的時間較長。";
            else if (qualityFast.Checked) text = "快速：最快完成，畫質略低、檔案略大。";
            else text = "平衡（建議）：畫質好，55 分鐘影片約需 7–18 分鐘（推估，依電腦而異）。";
            qualityDesc.Text = text;
        }

        private Quality SelectedQuality()
        {
            if (qualityBest.Checked) return Quality.Best;
            if (qualityFast.Checked) return Quality.Fast;
            return Quality.Balanced;
        }
    }
}
