using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using WhisperBurninHelper.Core;

namespace WhisperBurninHelper.UI
{
    // 首次啟動引導對話框（計畫 §3.3）：缺失/不符/讀取失敗/執行確認失敗都走這裡，
    // 不報死錯誤。下載按鈕是使用者點擊後開瀏覽器直連下載釘版 zip，程式本身不連網。
    // 鍵盤契約：Tab 序 訊息→步驟→路徑→下載→開啟資料夾→重新檢查→稍後；
    // 初始焦點「重新檢查」；Enter 不綁下載（AcceptButton 為 null）；
    // Esc／X＝稍後。複製按鈕以存取鍵（Alt+C/I/U）到達，不插入上述 Tab 序。
    public sealed class EngineGuideDialog : Form
    {
        private readonly Func<CancellationToken, Task<EngineStatus>> recheck;
        private readonly string programFolder;

        private readonly TextBox messageBox;
        private readonly TextBox stepsBox;
        private readonly TextBox pathBox;
        private readonly Button copyPathButton;
        private readonly TableLayoutPanel urlRow;
        private readonly TextBox urlBox;
        private readonly Button copyUrlButton;
        private readonly Label feedbackLabel;
        private readonly Button downloadButton;
        private readonly Button openFolderButton;
        private readonly Button recheckButton;
        private readonly Button laterButton;
        private readonly Button copyDiagnosticButton;

        private CancellationTokenSource checkCts;
        private bool checking;
        private bool closingAsReady;

        public EngineStatus Status { get; private set; }

        public EngineGuideDialog(EngineStatus status, Func<CancellationToken, Task<EngineStatus>> recheck)
        {
            this.recheck = recheck;
            programFolder = ToolPaths.Directory;
            Status = status;

            Font = SystemFonts.MessageBoxFont;
            AutoScaleMode = AutoScaleMode.Dpi;
            AutoScaleDimensions = new SizeF(96F, 96F);
            FormBorderStyle = FormBorderStyle.Sizable;
            StartPosition = FormStartPosition.CenterParent;
            MinimizeBox = false;
            MaximizeBox = false;
            ShowInTaskbar = false;
            MinimumSize = new Size(560, 520);
            ClientSize = new Size(680, 640);
            Padding = new Padding(12);
            AcceptButton = null;    // Enter 不綁開瀏覽器/下載，防誤觸

            messageBox = MakeReadOnlyBox("引擎狀態訊息", "目前逐檔狀態與下一步");
            messageBox.TabIndex = 0;
            stepsBox = MakeReadOnlyBox("下載與放置步驟", "下載釘版引擎並放進程式資料夾的步驟");
            stepsBox.TabIndex = 1;
            pathBox = new TextBox
            {
                ReadOnly = true,
                Dock = DockStyle.Fill,
                TabIndex = 2,
                AccessibleName = "程式資料夾路徑",
                AccessibleDescription = "把 ffmpeg.exe 與 ffprobe.exe 複製到這個資料夾"
            };
            copyPathButton = MakeButton("複製路徑(&C)", "複製程式資料夾路徑", false);
            copyPathButton.Click += (s, e) => CopyText(pathBox.Text, "已複製程式資料夾路徑。");

            urlBox = new TextBox
            {
                ReadOnly = true,
                Dock = DockStyle.Fill,
                TabIndex = 7,
                AccessibleName = "下載連結",
                AccessibleDescription = "瀏覽器開啟失敗時可複製這個連結手動下載"
            };
            copyUrlButton = MakeButton("複製連結(&U)", "複製下載連結", false);
            copyUrlButton.Click += (s, e) => CopyText(urlBox.Text, "已複製下載連結。");

            feedbackLabel = new Label
            {
                AutoSize = true,
                Dock = DockStyle.Fill,
                AccessibleName = "操作回饋"
            };

            // 下載按鈕文案逐字定案（直連、預告瀏覽器開始下載），不加存取鍵字元。
            downloadButton = MakeButton("", "開啟瀏覽器下載釘版引擎 zip", true);
            downloadButton.TabIndex = 3;
            downloadButton.Click += OnDownloadClick;
            openFolderButton = MakeButton("開啟程式資料夾(&O)", "用檔案總管開啟程式資料夾", true);
            openFolderButton.TabIndex = 4;
            openFolderButton.Click += OnOpenFolderClick;
            recheckButton = MakeButton("重新檢查(&R)", "重新驗證程式資料夾內的引擎檔案", true);
            recheckButton.TabIndex = 5;
            recheckButton.Click += OnRecheckClick;
            laterButton = MakeButton("稍後(&L)", "關閉引導，回到主視窗；預覽與燒入維持停用", true);
            laterButton.TabIndex = 6;
            laterButton.DialogResult = DialogResult.Cancel;
            copyDiagnosticButton = MakeButton("複製診斷資訊(&I)", "複製引擎狀態診斷資訊供回報", false);
            copyDiagnosticButton.Click += (s, e) =>
                CopyText(Status.DiagnosticText(AppInfo.Version, programFolder), "已複製診斷資訊（" + Messages.PathPrivacyNote + "）");

            CancelButton = laterButton;     // Esc＝稍後

            var pathRow = new TableLayoutPanel { Dock = DockStyle.Fill, AutoSize = true, ColumnCount = 2, Margin = new Padding(0, 6, 0, 0) };
            pathRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            pathRow.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            pathRow.Controls.Add(pathBox, 0, 0);
            pathRow.Controls.Add(copyPathButton, 1, 0);

            urlRow = new TableLayoutPanel { Dock = DockStyle.Fill, AutoSize = true, ColumnCount = 2, Visible = false, Margin = new Padding(0, 6, 0, 0) };
            urlRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            urlRow.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            urlRow.Controls.Add(urlBox, 0, 0);
            urlRow.Controls.Add(copyUrlButton, 1, 0);

            var buttons = new FlowLayoutPanel
            {
                Dock = DockStyle.Fill,
                AutoSize = true,
                WrapContents = true,
                Margin = new Padding(0, 8, 0, 0)
            };
            buttons.Controls.Add(downloadButton);
            buttons.Controls.Add(openFolderButton);
            buttons.Controls.Add(recheckButton);
            buttons.Controls.Add(laterButton);
            buttons.Controls.Add(copyDiagnosticButton);

            // 文字區可捲動、按鈕列永遠可見：訊息/步驟吃剩餘高度，其餘自動高度。
            var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 6 };
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 42F));
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 58F));
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            layout.Controls.Add(messageBox, 0, 0);
            layout.Controls.Add(stepsBox, 0, 1);
            layout.Controls.Add(pathRow, 0, 2);
            layout.Controls.Add(urlRow, 0, 3);
            layout.Controls.Add(feedbackLabel, 0, 4);
            layout.Controls.Add(buttons, 0, 5);
            Controls.Add(layout);

            ApplyStatus(status);
        }

        private static TextBox MakeReadOnlyBox(string accessibleName, string accessibleDescription)
        {
            return new TextBox
            {
                ReadOnly = true,
                Multiline = true,
                WordWrap = true,
                ScrollBars = ScrollBars.Vertical,
                Dock = DockStyle.Fill,
                AccessibleName = accessibleName,
                AccessibleDescription = accessibleDescription
            };
        }

        private static Button MakeButton(string text, string accessibleDescription, bool tabStop)
        {
            return new Button
            {
                Text = text,
                AutoSize = true,
                AutoSizeMode = AutoSizeMode.GrowAndShrink,
                MinimumSize = new Size(96, 34),
                Margin = new Padding(0, 0, 8, 6),
                TabStop = tabStop,
                AccessibleDescription = accessibleDescription
            };
        }

        private void ApplyStatus(EngineStatus status)
        {
            Status = status;
            Text = status.DialogTitle;
            messageBox.Text = EngineGuideText.BuildMessage(status);
            string writeError;
            bool writable = Preflight.IsDirectoryWritable(programFolder, out writeError);
            stepsBox.Text = EngineGuideText.BuildSteps(status.Pin, programFolder, writable);
            pathBox.Text = programFolder;
            downloadButton.Text = status.Pin.DownloadButtonText;
            downloadButton.AccessibleName = status.Pin.DownloadButtonText;
            messageBox.SelectionStart = 0;
            stepsBox.SelectionStart = 0;
        }

        protected override void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            // 最大尺寸相對工作區（DPI/小螢幕不超出），最小尺寸已寫死。
            Rectangle area = Screen.FromControl(this).WorkingArea;
            MaximumSize = new Size((int)(area.Width * 0.95), (int)(area.Height * 0.95));
            if (Width > MaximumSize.Width || Height > MaximumSize.Height)
                Size = new Size(Math.Min(Width, MaximumSize.Width), Math.Min(Height, MaximumSize.Height));
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            feedbackLabel.MaximumSize = new Size(Math.Max(200, ClientSize.Width - 24), 0);
            ActiveControl = recheckButton;     // 初始焦點：重新檢查
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            if (feedbackLabel != null)
                feedbackLabel.MaximumSize = new Size(Math.Max(200, ClientSize.Width - 24), 0);
        }

        private void OnDownloadClick(object sender, EventArgs e)
        {
            EnginePinValues pin = Status.Pin;
            if (!pin.IsHttpsUrlEndingWithZipFileName())
            {
                ShowUrl(pin.DownloadUrl, "下載連結與釘版檔名不一致，已停止開啟。請複製連結並回報。");
                return;
            }
            try
            {
                // 使用者點擊後才開瀏覽器；程式本身不發網路請求、不自動下載。
                Process.Start(new ProcessStartInfo(pin.DownloadUrl) { UseShellExecute = true });
                feedbackLabel.Text = "已開啟瀏覽器開始下載 " + pin.ZipFileName + "。下載完成後依步驟解壓縮、複製兩個檔案，再按「重新檢查」。";
            }
            catch (Exception ex) when (ex is Win32Exception || ex is InvalidOperationException)
            {
                ShowUrl(pin.DownloadUrl, "無法開啟瀏覽器。請複製下方連結，貼到瀏覽器下載。");
            }
        }

        private void ShowUrl(string url, string feedback)
        {
            urlBox.Text = url ?? "";
            urlRow.Visible = true;
            feedbackLabel.Text = feedback;
        }

        private void OnOpenFolderClick(object sender, EventArgs e)
        {
            if (!Directory.Exists(programFolder))
            {
                feedbackLabel.Text = "程式資料夾不存在或已被移動。請複製下方路徑確認位置；若程式被移動，請從新位置重新開啟。";
                return;
            }
            try
            {
                Process.Start("explorer.exe", ProcessArgs.Quote(programFolder, true));
                feedbackLabel.Text = "已開啟程式資料夾。把 ffmpeg.exe 與 ffprobe.exe 複製到這裡，再按「重新檢查」。";
            }
            catch (Exception ex) when (ex is Win32Exception || ex is InvalidOperationException)
            {
                feedbackLabel.Text = "無法開啟程式資料夾。請複製下方路徑，貼到檔案總管開啟。";
            }
        }

        // 重新檢查語意（MF-6）：與啟動檢查同一非同步流程；檢查中停用防連點；
        // 仍未就緒原地更新訊息並把焦點移回訊息區；就緒先顯示確認再自動關閉。
        private async void OnRecheckClick(object sender, EventArgs e)
        {
            if (checking) return;
            checking = true;
            SetButtonsEnabled(false);
            feedbackLabel.Text = Messages.CheckingEngine;
            checkCts = new CancellationTokenSource();
            try
            {
                EngineStatus status = await recheck(checkCts.Token);
                if (IsDisposed) return;
                ApplyStatus(status);
                if (status.IsReady)
                {
                    closingAsReady = true;
                    feedbackLabel.Text = Messages.EngineReadyStatus + "，即將關閉引導。";
                    await Task.Delay(900);
                    if (IsDisposed) return;
                    DialogResult = DialogResult.OK;
                    Close();
                    return;
                }
                feedbackLabel.Text = "仍未就緒，請依上面狀態處理後再按「重新檢查」。";
                messageBox.Focus();
                messageBox.SelectionStart = 0;
            }
            catch (OperationCanceledException)
            {
                // 檢查中關閉對話框＝取消本次檢查，回主視窗未就緒態。
            }
            catch (Exception ex)
            {
                if (ex is OutOfMemoryException) throw;
                if (!IsDisposed)
                    feedbackLabel.Text = "重新檢查失敗：" + ex.Message + " 請再試一次，或複製診斷資訊回報。";
            }
            finally
            {
                checking = false;
                if (checkCts != null)
                {
                    checkCts.Dispose();
                    checkCts = null;
                }
                if (!IsDisposed && !closingAsReady) SetButtonsEnabled(true);
            }
        }

        private void SetButtonsEnabled(bool enabled)
        {
            downloadButton.Enabled = enabled;
            openFolderButton.Enabled = enabled;
            recheckButton.Enabled = enabled;
            copyPathButton.Enabled = enabled;
            copyDiagnosticButton.Enabled = enabled;
            // 稍後維持可用：檢查中按稍後/Esc/X＝取消檢查並關閉。
            laterButton.Enabled = true;
        }

        private void CopyText(string text, string successFeedback)
        {
            try
            {
                Clipboard.SetText(text ?? "");
                feedbackLabel.Text = successFeedback;
            }
            catch (ExternalException)
            {
                feedbackLabel.Text = "複製失敗（剪貼簿被其他程式占用），請再試一次，或手動選取文字複製。";
            }
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            // 檢查中允許關閉並取消檢查，不留半套狀態（閘門端作廢舊結論）。
            if (checking && checkCts != null) checkCts.Cancel();
            base.OnFormClosing(e);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && checkCts != null) checkCts.Dispose();
            base.Dispose(disposing);
        }
    }
}
