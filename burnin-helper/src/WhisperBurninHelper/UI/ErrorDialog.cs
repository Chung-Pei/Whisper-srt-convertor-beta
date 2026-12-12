using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using WhisperBurninHelper.Core;

namespace WhisperBurninHelper.UI
{
    // 人話錯誤對話框（§10.2）：訊息＋（有詳情時）「複製錯誤詳情」按鈕。
    public sealed class ErrorDialog : Form
    {
        private readonly string detail;
        private readonly Button copyButton;

        private ErrorDialog(string title, string message, string detailText)
        {
            detail = detailText;
            Text = title;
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

            var layout = new TableLayoutPanel
            {
                AutoSize = true,
                ColumnCount = 1,
                Dock = DockStyle.Fill
            };
            layout.Controls.Add(new Label
            {
                Text = message,
                AutoSize = true,
                MaximumSize = new Size(440, 0),
                Margin = new Padding(0, 0, 0, 12)
            });

            var buttons = new FlowLayoutPanel
            {
                AutoSize = true,
                FlowDirection = FlowDirection.RightToLeft,
                Dock = DockStyle.Fill,
                Margin = new Padding(0)
            };
            var ok = new Button { Text = "確定", DialogResult = DialogResult.OK, AutoSize = true, MinimumSize = new Size(80, 30) };
            buttons.Controls.Add(ok);
            AcceptButton = ok;
            CancelButton = ok;

            if (!string.IsNullOrEmpty(detail))
            {
                copyButton = new Button { Text = "複製錯誤詳情", AutoSize = true, MinimumSize = new Size(110, 30) };
                copyButton.Click += OnCopy;
                buttons.Controls.Add(copyButton);
                layout.Controls.Add(new Label
                {
                    Text = Messages.PathPrivacyNote,
                    AutoSize = true,
                    ForeColor = SystemColors.GrayText,
                    MaximumSize = new Size(440, 0),
                    Margin = new Padding(0, 0, 0, 8)
                });
            }
            layout.Controls.Add(buttons);
            Controls.Add(layout);
        }

        public static void Show(IWin32Window owner, string title, string message, string detail)
        {
            using (var dlg = new ErrorDialog(title, message, detail))
            {
                dlg.ShowDialog(owner);
            }
        }

        private void OnCopy(object sender, EventArgs e)
        {
            try
            {
                Clipboard.SetText(detail);
                copyButton.Text = "已複製";
            }
            catch (ExternalException)
            {
                copyButton.Text = "複製失敗，請再試一次";   // 剪貼簿被其他程式占用
            }
        }
    }
}
