using System;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using WhisperBurninHelper.Core;

namespace WhisperBurninHelper.UI
{
    // 關於：程式版本、引擎狀態（條件式措辭 MF-5/MF-8）、授權、離線聲明。
    // 未就緒時顯示期望版本＋目前狀態＋「開啟引導」按鈕。
    // LICENSE-ffmpeg.txt 與 THIRD-PARTY-NOTICES.txt 依實際檔案在場與否措辭，不無條件宣稱。
    public sealed class AboutForm : Form
    {
        private readonly Font titleFont;

        // 使用者按「開啟引導」時觸發；MainForm 關閉本視窗後開引導對話框。
        public event EventHandler GuideRequested;

        public AboutForm(EngineStatus engineStatus, EnginePinValues pin)
        {
            Text = "關於 " + AppInfo.ProgramName;
            Font = SystemFonts.MessageBoxFont;
            AutoScaleMode = AutoScaleMode.Dpi;
            AutoScaleDimensions = new SizeF(96F, 96F);
            FormBorderStyle = FormBorderStyle.FixedDialog;
            StartPosition = FormStartPosition.CenterParent;
            MinimizeBox = false;
            MaximizeBox = false;
            ShowInTaskbar = false;
            AutoSize = true;
            AutoSizeMode = AutoSizeMode.GrowAndShrink;
            Padding = new Padding(16);

            bool ready = engineStatus != null && engineStatus.IsReady;
            string folder = ToolPaths.Directory;
            bool licensePresent = File.Exists(Path.Combine(folder, "LICENSE-ffmpeg.txt"));
            bool noticesPresent = File.Exists(Path.Combine(folder, "THIRD-PARTY-NOTICES.txt"));

            var layout = new TableLayoutPanel { AutoSize = true, ColumnCount = 1, Dock = DockStyle.Fill };
            titleFont = new Font(Font.FontFamily, Font.Size + 4f, FontStyle.Bold);
            layout.Controls.Add(MakeLabel(AppInfo.ProgramName, titleFont, 4));
            layout.Controls.Add(MakeLabel("版本 " + AppInfo.Version, Font, 12));
            if (ready)
            {
                layout.Controls.Add(MakeLabel(Messages.AboutFfmpeg(engineStatus.Ffmpeg.Version), Font, 8));
            }
            else
            {
                string summary = engineStatus != null ? engineStatus.Summary : "尚未檢查完成。";
                layout.Controls.Add(MakeLabel(
                    Messages.AboutFfmpegNotReady(pin != null ? pin.VersionString : "（未內嵌）", summary), Font, 8));
            }
            layout.Controls.Add(MakeLabel("輸出為標準 MP4（H.264）。", Font, 8));
            layout.Controls.Add(MakeLabel("本程式以 MIT 授權釋出（授權全文見原始碼的 LICENSE）。"
                + Messages.AboutLicenseFiles(licensePresent, noticesPresent), Font, 8));
            layout.Controls.Add(MakeLabel(Messages.Offline, Font, 12));

            var buttons = new FlowLayoutPanel
            {
                AutoSize = true,
                FlowDirection = FlowDirection.RightToLeft,
                Dock = DockStyle.Fill,
                Margin = new Padding(0)
            };
            var ok = new Button { Text = "確定", DialogResult = DialogResult.OK, AutoSize = true, MinimumSize = new Size(80, 30) };
            buttons.Controls.Add(ok);
            if (!ready && engineStatus != null)
            {
                var guide = new Button
                {
                    Text = "開啟引導",
                    AutoSize = true,
                    MinimumSize = new Size(96, 30),
                    AccessibleDescription = "開啟燒入引擎設定引導"
                };
                guide.Click += (s, e) =>
                {
                    EventHandler handler = GuideRequested;
                    DialogResult = DialogResult.Retry;
                    Close();
                    if (handler != null) handler(this, EventArgs.Empty);
                };
                buttons.Controls.Add(guide);
            }
            layout.Controls.Add(buttons);
            AcceptButton = ok;
            CancelButton = ok;
            Controls.Add(layout);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) titleFont.Dispose();
            base.Dispose(disposing);
        }

        private static Label MakeLabel(string text, Font font, int bottomMargin)
        {
            return new Label
            {
                Text = text,
                Font = font,
                AutoSize = true,
                MaximumSize = new Size(420, 0),
                Margin = new Padding(0, 0, 0, bottomMargin)
            };
        }
    }
}
