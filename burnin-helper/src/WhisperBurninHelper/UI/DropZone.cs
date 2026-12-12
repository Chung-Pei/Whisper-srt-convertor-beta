using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace WhisperBurninHelper.UI
{
    // §5.1-1 拖放區：虛線邊框；拖曳經過時邊框變色；點擊或按 Enter／空白鍵開啟選檔對話框。
    public sealed class DropZone : Control
    {
        private const string BigText = "把影片和字幕檔拖進來";
        private const string SmallText = "或點這裡選取檔案（支援 MP4 / MKV / MOV / WebM / AVI ＋ ASS / SRT）";

        private bool dragging;

        public event Action<string[]> FilesDropped;
        public event EventHandler BrowseRequested;

        public DropZone()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint
                | ControlStyles.OptimizedDoubleBuffer | ControlStyles.Selectable | ControlStyles.ResizeRedraw, true);
            TabStop = true;
            AllowDrop = true;
            Cursor = Cursors.Hand;
            Height = 110;
            AccessibleName = "拖放區：把影片和字幕檔拖進來，或按 Enter 選取檔案";
            AccessibleRole = AccessibleRole.PushButton;
        }

        // Enter 要送到本控制項（開啟選檔），不能被視窗的預設按鈕（開始燒入）搶走
        protected override bool IsInputKey(Keys keyData)
        {
            return keyData == Keys.Enter || keyData == Keys.Space || base.IsInputKey(keyData);
        }

        protected override void OnKeyDown(KeyEventArgs e)
        {
            base.OnKeyDown(e);
            if (e.KeyCode == Keys.Enter || e.KeyCode == Keys.Space)
            {
                e.Handled = true;
                RaiseBrowse();
            }
        }

        protected override void OnClick(EventArgs e)
        {
            base.OnClick(e);
            Focus();
            RaiseBrowse();
        }

        protected override void OnDragEnter(DragEventArgs drgevent)
        {
            base.OnDragEnter(drgevent);
            if (drgevent.Data.GetDataPresent(DataFormats.FileDrop))
            {
                drgevent.Effect = DragDropEffects.Copy;
                dragging = true;
                Invalidate();
            }
            else
            {
                drgevent.Effect = DragDropEffects.None;
            }
        }

        protected override void OnDragLeave(EventArgs e)
        {
            base.OnDragLeave(e);
            dragging = false;
            Invalidate();
        }

        protected override void OnDragDrop(DragEventArgs drgevent)
        {
            base.OnDragDrop(drgevent);
            dragging = false;
            Invalidate();
            var files = drgevent.Data.GetData(DataFormats.FileDrop) as string[];
            if (files != null && files.Length > 0 && FilesDropped != null) FilesDropped(files);
        }

        protected override void OnGotFocus(EventArgs e)
        {
            base.OnGotFocus(e);
            Invalidate();
        }

        protected override void OnLostFocus(EventArgs e)
        {
            base.OnLostFocus(e);
            Invalidate();
        }

        protected override void OnEnabledChanged(EventArgs e)
        {
            base.OnEnabledChanged(e);
            Invalidate();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(dragging ? Color.FromArgb(232, 241, 252) : SystemColors.ControlLightLight);

            Color border = !Enabled ? Color.LightGray : (dragging ? Color.FromArgb(0, 102, 204) : Color.Gray);
            using (var pen = new Pen(border, 2f))
            {
                pen.DashStyle = DashStyle.Dash;
                g.DrawRectangle(pen, 2, 2, Width - 5, Height - 5);
            }

            Color textColor = Enabled ? SystemColors.ControlText : SystemColors.GrayText;
            const TextFormatFlags flags = TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter
                | TextFormatFlags.WordBreak | TextFormatFlags.EndEllipsis;
            using (var big = new Font(Font.FontFamily, Font.Size + 4f, FontStyle.Bold))
            {
                TextRenderer.DrawText(g, BigText, big, new Rectangle(8, 6, Width - 16, Height * 55 / 100 - 6), textColor, flags);
            }
            TextRenderer.DrawText(g, SmallText, Font,
                new Rectangle(8, Height * 55 / 100, Width - 16, Height * 40 / 100), SystemColors.GrayText, flags);

            if (Focused && ShowFocusCues)
            {
                ControlPaint.DrawFocusRectangle(g, new Rectangle(6, 6, Width - 12, Height - 12));
            }
        }

        private void RaiseBrowse()
        {
            if (Enabled && BrowseRequested != null) BrowseRequested(this, EventArgs.Empty);
        }
    }
}
