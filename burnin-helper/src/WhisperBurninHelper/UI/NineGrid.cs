using System;
using System.Drawing;
using System.Windows.Forms;

namespace WhisperBurninHelper.UI
{
    // §5.1-4 位置九宮格：3×3 單選按鈕，對應 ASS Alignment 1–9（7 8 9 / 4 5 6 / 1 2 3）。
    // 選中格以「● ＋ 粗邊框 ＋ 底色」標示，不只靠顏色；方向鍵在格間移動並選定，Tab 進出整組。
    public sealed class NineGrid : TableLayoutPanel
    {
        private static readonly int[][] GridOrder =
        {
            new[] { 7, 8, 9 },
            new[] { 4, 5, 6 },
            new[] { 1, 2, 3 }
        };

        private static readonly string[] PositionNames =
        {
            "", "左下", "下方置中", "右下", "左側置中", "正中央", "右側置中", "左上", "上方置中", "右上"
        };

        private static readonly Color SelectedFill = Color.FromArgb(204, 228, 247);
        private static readonly Color SelectedBorder = Color.FromArgb(0, 84, 166);

        private readonly RadioButton[] cells = new RadioButton[10];   // 索引 1–9
        private readonly ToolTip tips = new ToolTip();
        private readonly Font onFont;
        private readonly Font offFont;
        private bool suppress;

        public event EventHandler AlignmentChanged;

        public NineGrid()
        {
            AutoSize = true;
            ColumnCount = 3;
            RowCount = 3;
            Margin = new Padding(0);
            onFont = new Font(Font.FontFamily, 13f, FontStyle.Bold);
            offFont = new Font(Font.FontFamily, 11f, FontStyle.Regular);

            for (int r = 0; r < 3; r++)
            {
                RowStyles.Add(new RowStyle(SizeType.Absolute, 34));
                ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 34));
                for (int c = 0; c < 3; c++)
                {
                    int a = GridOrder[r][c];
                    var cell = new RadioButton
                    {
                        Appearance = Appearance.Button,
                        FlatStyle = FlatStyle.Flat,
                        TextAlign = ContentAlignment.MiddleCenter,
                        Dock = DockStyle.Fill,
                        Margin = new Padding(1),
                        AccessibleName = "字幕位置：" + PositionNames[a]
                    };
                    cell.FlatAppearance.CheckedBackColor = SelectedFill;
                    cell.CheckedChanged += OnCellCheckedChanged;
                    tips.SetToolTip(cell, PositionNames[a]);
                    cells[a] = cell;
                    Controls.Add(cell, c, r);
                }
            }
            for (int a = 1; a <= 9; a++) ApplyVisual(cells[a]);
        }

        // 1–9；用程式設定值不會觸發 AlignmentChanged
        public int Alignment
        {
            get
            {
                for (int a = 1; a <= 9; a++)
                {
                    if (cells[a].Checked) return a;
                }
                return 2;
            }
            set
            {
                int target = (value >= 1 && value <= 9) ? value : 2;
                suppress = true;
                try
                {
                    cells[target].Checked = true;
                    for (int i = 1; i <= 9; i++) ApplyVisual(cells[i]);
                }
                finally
                {
                    suppress = false;
                }
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                tips.Dispose();
                onFont.Dispose();
                offFont.Dispose();
            }
            base.Dispose(disposing);
        }

        private void OnCellCheckedChanged(object sender, EventArgs e)
        {
            var cell = (RadioButton)sender;
            ApplyVisual(cell);
            if (suppress || !cell.Checked) return;
            if (AlignmentChanged != null) AlignmentChanged(this, EventArgs.Empty);
        }

        private void ApplyVisual(RadioButton cell)
        {
            bool on = cell.Checked;
            cell.Text = on ? "●" : "·";
            cell.Font = on ? onFont : offFont;
            cell.BackColor = on ? SelectedFill : SystemColors.Control;
            cell.FlatAppearance.BorderSize = on ? 3 : 1;
            cell.FlatAppearance.BorderColor = on ? SelectedBorder : Color.Gray;
        }
    }
}
