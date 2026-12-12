using System;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;
using WhisperBurninHelper.Core;

namespace WhisperBurninHelper.UI
{
    // 主視窗（§5.1）。拆成四個檔案：本檔＝版面建構；MainForm.Files＝檔案載入；MainForm.Style＝字幕樣式區；MainForm.Burn＝燒入流程。
    public sealed partial class MainForm : Form
    {
        // 需要隨視窗寬度換行的標籤：Container 的寬度減去 OffsetLogical（邏輯像素）就是可用寬度
        private sealed class WrapInfo
        {
            public Label Label;
            public Control Container;
            public int OffsetLogical;
        }

        private readonly List<WrapInfo> wrapLabels = new List<WrapInfo>();

        // 版面
        private Panel scroll;
        private TableLayoutPanel content;
        private TableLayoutPanel bottom;
        private StatusStrip statusStrip;
        private ToolStripStatusLabel statusLabel;
        private ToolStripStatusLabel aboutLabel;
        private ToolStripStatusLabel versionLabel;

        // 引擎未就緒常駐入口（MF-5）：主區橫幅，鍵盤可達，狀態與選檔提示分開顯示
        private TableLayoutPanel engineBanner;
        private Label engineBannerLabel;
        private Button engineButton;

        // 檔案區
        private DropZone dropZone;
        private Label videoInfoLabel;
        private Label subtitleInfoLabel;
        private Label noteLabel;
        private Label outputLabel;

        // 選項區
        private GroupBox optionsGroup;
        private RadioButton qualityBest;
        private RadioButton qualityBalanced;
        private RadioButton qualityFast;
        private Label qualityDesc;
        private CheckBox hwCheck;

        // 字幕樣式區
        private GroupBox styleGroup;
        private TrackBar fontTrack;
        private Label fontValueLabel;
        private NineGrid grid;
        private Label distanceCaption;
        private TrackBar distanceTrack;
        private Label distanceValueLabel;
        private Label colorCaption;
        private ColorSwatches srtColor;
        private Label keywordCaption;
        private TextBox keywordBox;
        private Label keywordColorCaption;
        private ColorSwatches keywordColor;
        private Button resetButton;
        private Label keywordHint;
        private Label styleNote;

        // 底部固定區
        private Label previewHint;
        private Button previewButton;
        private Button startButton;
        private TableLayoutPanel resultPanel;
        private Label resultLabel;
        private Button openFolderButton;
        private Button openPreviewButton;
        private TableLayoutPanel progressPanel;
        private ProgressBar progressBar;
        private Label progressDetail;
        private Label stallLabel;
        private Button cancelButton;

        private System.Windows.Forms.Timer progressTimer;
        private System.Windows.Forms.Timer keywordTimer;

        public MainForm()
        {
            Text = AppInfo.ProgramName;
            Font = SystemFonts.MessageBoxFont;
            AutoScaleMode = AutoScaleMode.Dpi;
            AutoScaleDimensions = new SizeF(96F, 96F);
            ClientSize = new Size(720, 700);
            MinimumSize = new Size(660, 560);
            StartPosition = FormStartPosition.CenterScreen;

            BuildUi();
            WireEvents();
            OnQualityChanged(this, EventArgs.Empty);     // 顯示預設檔位（平衡）的說明
            LoadStyleControls();    // 還沒有字幕檔：整區 disabled
            UpdateAll();
        }

        private int Px(int logical)
        {
            return (int)Math.Round(logical * DeviceDpi / 96.0);
        }

        private Label MakeLabel(string text, bool wrap, bool gray, Control container, int offsetLogical)
        {
            var label = new Label
            {
                Text = text,
                AutoSize = true,
                Anchor = AnchorStyles.Left,
                Margin = new Padding(0, 2, 6, 2)
            };
            if (gray) label.ForeColor = SystemColors.GrayText;
            if (wrap) wrapLabels.Add(new WrapInfo { Label = label, Container = container, OffsetLogical = offsetLogical });
            return label;
        }

        private void BuildUi()
        {
            SuspendLayout();

            // ---------- 內容區（可捲動，§5.1）
            content = new TableLayoutPanel
            {
                Dock = DockStyle.Top,
                AutoSize = true,
                ColumnCount = 1,
                Padding = new Padding(12, 10, 12, 6)
            };
            content.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            scroll = new Panel { Dock = DockStyle.Fill, AutoScroll = true };
            scroll.Controls.Add(content);

            engineBanner = BuildEngineBanner();
            content.Controls.Add(engineBanner);

            dropZone = new DropZone { Dock = DockStyle.Fill, MinimumSize = new Size(0, 110), Margin = new Padding(0, 0, 0, 8) };
            videoInfoLabel = MakeLabel("影片：尚未選取", true, false, scroll, 30);
            subtitleInfoLabel = MakeLabel("字幕：尚未選取", true, false, scroll, 30);
            noteLabel = MakeLabel("", true, true, scroll, 30);
            outputLabel = MakeLabel("輸出：—", true, false, scroll, 30);
            content.Controls.Add(dropZone);
            content.Controls.Add(videoInfoLabel);
            content.Controls.Add(subtitleInfoLabel);
            content.Controls.Add(noteLabel);
            content.Controls.Add(outputLabel);

            content.Controls.Add(BuildOptionsGroup());
            content.Controls.Add(BuildStyleGroup());

            // ---------- 底部固定區（按鈕列、結果、進度）
            bottom = new TableLayoutPanel
            {
                Dock = DockStyle.Fill,
                AutoSize = true,
                ColumnCount = 1,
                Padding = new Padding(12, 6, 12, 6)
            };
            bottom.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            bottom.Controls.Add(BuildButtonRow());
            bottom.Controls.Add(BuildResultPanel());
            bottom.Controls.Add(BuildProgressPanel());

            var root = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 2 };
            root.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            root.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
            root.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            root.Controls.Add(scroll, 0, 0);
            root.Controls.Add(bottom, 0, 1);

            // ---------- 狀態列
            statusStrip = new StatusStrip();
            statusLabel = new ToolStripStatusLabel(Messages.CheckingEngine) { Spring = true, TextAlign = ContentAlignment.MiddleLeft };
            aboutLabel = new ToolStripStatusLabel("關於（F1）") { IsLink = true };
            versionLabel = new ToolStripStatusLabel("v" + AppInfo.Version) { ForeColor = SystemColors.GrayText };
            statusStrip.Items.AddRange(new ToolStripItem[] { statusLabel, aboutLabel, versionLabel });

            Controls.Add(root);
            Controls.Add(statusStrip);     // 先加填滿的、後加貼邊的，停靠順序才正確

            progressTimer = new System.Windows.Forms.Timer { Interval = 1000 };
            keywordTimer = new System.Windows.Forms.Timer { Interval = 300 };

            AcceptButton = startButton;
            ResumeLayout(false);
            PerformLayout();
        }

        private TableLayoutPanel BuildEngineBanner()
        {
            var banner = new TableLayoutPanel
            {
                Dock = DockStyle.Fill,
                AutoSize = true,
                ColumnCount = 2,
                Margin = new Padding(0, 0, 0, 8),
                Visible = false
            };
            banner.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            banner.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            engineBannerLabel = MakeLabel("", true, false, scroll, 190);
            engineBannerLabel.Anchor = AnchorStyles.Left | AnchorStyles.Right;
            engineButton = new Button
            {
                Text = "設定燒入引擎(&E)",
                AutoSize = true,
                AutoSizeMode = AutoSizeMode.GrowAndShrink,
                MinimumSize = new Size(140, 36),
                Margin = new Padding(8, 2, 0, 2),
                AccessibleName = "設定燒入引擎",
                AccessibleDescription = "開啟引導，下載釘版引擎並放進程式資料夾"
            };
            banner.Controls.Add(engineBannerLabel, 0, 0);
            banner.Controls.Add(engineButton, 1, 0);
            return banner;
        }

        private Control BuildOptionsGroup()
        {
            optionsGroup = new GroupBox
            {
                Text = "輸出設定",
                AutoSize = true,
                AutoSizeMode = AutoSizeMode.GrowAndShrink,
                Dock = DockStyle.Fill,
                Padding = new Padding(10, 6, 10, 8),
                Margin = new Padding(0, 8, 0, 4)
            };
            var table = new TableLayoutPanel { Dock = DockStyle.Top, AutoSize = true, ColumnCount = 1 };
            table.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));

            var qualityRow = new FlowLayoutPanel { AutoSize = true, WrapContents = true, Margin = new Padding(0), Dock = DockStyle.Fill };
            var caption = new Label { Text = "品質：", AutoSize = true, Margin = new Padding(0, 6, 6, 0) };
            qualityBest = new RadioButton { Text = "畫質優先", AutoSize = true, Margin = new Padding(0, 3, 12, 3) };
            qualityBalanced = new RadioButton { Text = "平衡（建議）", AutoSize = true, Checked = true, Margin = new Padding(0, 3, 12, 3) };
            qualityFast = new RadioButton { Text = "快速", AutoSize = true, Margin = new Padding(0, 3, 12, 3) };
            qualityRow.Controls.Add(caption);
            qualityRow.Controls.Add(qualityBest);
            qualityRow.Controls.Add(qualityBalanced);
            qualityRow.Controls.Add(qualityFast);
            table.Controls.Add(qualityRow);

            qualityDesc = MakeLabel("", true, true, optionsGroup, 40);
            table.Controls.Add(qualityDesc);

            hwCheck = new CheckBox { Text = "快速模式（硬體加速）", AutoSize = true, Margin = new Padding(0, 6, 0, 0) };
            table.Controls.Add(hwCheck);
            table.Controls.Add(MakeLabel("速度快很多，畫質略遜、檔案略大。需要支援的顯示卡。", true, true, optionsGroup, 40));

            optionsGroup.Controls.Add(table);
            return optionsGroup;
        }

        private Control BuildStyleGroup()
        {
            styleGroup = new GroupBox
            {
                Text = Messages.StyleGroupTitle,
                AutoSize = true,
                AutoSizeMode = AutoSizeMode.GrowAndShrink,
                Dock = DockStyle.Fill,
                Padding = new Padding(10, 6, 10, 8),
                Margin = new Padding(0, 4, 0, 4)
            };

            var table = new TableLayoutPanel { Dock = DockStyle.Top, AutoSize = true, ColumnCount = 4 };
            table.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            table.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            table.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            table.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));

            // r0 字型大小
            var fontCaption = MakeLabel("字型大小", false, false, styleGroup, 0);
            fontTrack = MakeTrack(12, 48, 24, "字型大小（720p 基準）");
            fontValueLabel = MakeLabel("24", false, false, styleGroup, 0);
            var positionCaption = MakeLabel("擺放位置", false, false, styleGroup, 0);
            table.Controls.Add(fontCaption, 0, 0);
            table.Controls.Add(fontTrack, 1, 0);
            table.Controls.Add(fontValueLabel, 2, 0);
            table.Controls.Add(positionCaption, 3, 0);

            // r1 距離（右側九宮格橫跨 r1–r3）
            distanceCaption = MakeLabel("離底部距離", false, false, styleGroup, 0);
            distanceTrack = MakeTrack(0, 30, 12, "離邊緣距離（畫面高度的百分比）");
            distanceValueLabel = MakeLabel("12%", false, false, styleGroup, 0);
            distanceValueLabel.MinimumSize = new Size(110, 0);
            grid = new NineGrid { Anchor = AnchorStyles.Top | AnchorStyles.Left, Margin = new Padding(6, 0, 0, 0) };
            table.Controls.Add(distanceCaption, 0, 1);
            table.Controls.Add(distanceTrack, 1, 1);
            table.Controls.Add(distanceValueLabel, 2, 1);
            table.Controls.Add(grid, 3, 1);
            table.SetRowSpan(grid, 3);

            // r2 SRT 顏色（只有 SRT 顯示）
            colorCaption = MakeLabel("字幕顏色", false, false, styleGroup, 0);
            srtColor = new ColorSwatches(new[]
            {
                new KeyValuePair<string, string>("白色", "FFFFFF"),
                new KeyValuePair<string, string>("黃色", "FFFF00"),
                new KeyValuePair<string, string>("青色", "00FFFF")
            }, "FFFFFF") { Anchor = AnchorStyles.Left };
            table.Controls.Add(colorCaption, 0, 2);
            table.Controls.Add(srtColor, 1, 2);
            table.SetColumnSpan(srtColor, 2);

            // r3 關鍵字
            keywordCaption = MakeLabel("特定字上色（選填）", false, false, styleGroup, 0);
            keywordBox = new TextBox { Anchor = AnchorStyles.Left | AnchorStyles.Right, Margin = new Padding(0, 3, 6, 3), AccessibleName = "特定字上色的關鍵字" };
            table.Controls.Add(keywordCaption, 0, 3);
            table.Controls.Add(keywordBox, 1, 3);
            table.SetColumnSpan(keywordBox, 2);

            // r4 關鍵字顏色＋回復原設定
            keywordColorCaption = MakeLabel("關鍵字顏色", false, false, styleGroup, 0);
            keywordColor = new ColorSwatches(new[]
            {
                new KeyValuePair<string, string>("黃色", "FFFF00"),
                new KeyValuePair<string, string>("青色", "00FFFF"),
                new KeyValuePair<string, string>("綠色", "00FF00"),
                new KeyValuePair<string, string>("紅色", "FF0000")
            }, "FFFF00") { Anchor = AnchorStyles.Left };
            resetButton = new Button
            {
                Text = "回復原設定",
                AutoSize = true,
                AutoSizeMode = AutoSizeMode.GrowAndShrink,
                MinimumSize = new Size(100, 28),
                Anchor = AnchorStyles.Top | AnchorStyles.Left,
                Margin = new Padding(6, 3, 0, 3)
            };
            table.Controls.Add(keywordColorCaption, 0, 4);
            table.Controls.Add(keywordColor, 1, 4);
            table.SetColumnSpan(keywordColor, 2);
            table.Controls.Add(resetButton, 3, 4);

            // 提示文字放在表格下方的單欄容器：不跨欄，才不會把自動寬度的欄位撐開
            keywordHint = MakeLabel("", true, false, styleGroup, 44);
            styleNote = MakeLabel("", true, true, styleGroup, 44);

            // Tab 順序（§5.3）：字級→位置九宮格→距離→顏色→關鍵字→回復原設定
            fontTrack.TabIndex = 0;
            grid.TabIndex = 1;
            distanceTrack.TabIndex = 2;
            srtColor.TabIndex = 3;
            keywordBox.TabIndex = 4;
            keywordColor.TabIndex = 5;
            resetButton.TabIndex = 6;

            var outer = new TableLayoutPanel { Dock = DockStyle.Top, AutoSize = true, ColumnCount = 1 };
            outer.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            table.Dock = DockStyle.Fill;
            outer.Controls.Add(table);
            outer.Controls.Add(keywordHint);
            outer.Controls.Add(styleNote);
            styleGroup.Controls.Add(outer);
            return styleGroup;
        }

        private static TrackBar MakeTrack(int min, int max, int value, string accessibleName)
        {
            return new TrackBar
            {
                Minimum = min,
                Maximum = max,
                Value = value,
                SmallChange = 1,
                LargeChange = 4,
                TickStyle = TickStyle.None,
                AutoSize = false,
                Height = 34,
                Anchor = AnchorStyles.Left | AnchorStyles.Right,
                Margin = new Padding(0),
                AccessibleName = accessibleName
            };
        }

        private Control BuildButtonRow()
        {
            var row = new TableLayoutPanel { Dock = DockStyle.Fill, AutoSize = true, ColumnCount = 2, Margin = new Padding(0, 0, 0, 4) };
            row.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            row.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));

            previewHint = MakeLabel(Messages.PreviewHint, true, true, bottom, 360);
            previewHint.Anchor = AnchorStyles.Left | AnchorStyles.Right;
            row.Controls.Add(previewHint, 0, 0);

            var buttons = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Margin = new Padding(0) };
            previewButton = new Button { Text = "先看 10 秒預覽", Size = new Size(150, 46), Margin = new Padding(0, 0, 8, 0) };
            startButton = new Button
            {
                Text = "開始燒入",
                Size = new Size(170, 46),
                Margin = new Padding(0),
                Font = new Font(Font.FontFamily, Font.Size + 2f, FontStyle.Bold)
            };
            buttons.Controls.Add(previewButton);
            buttons.Controls.Add(startButton);
            row.Controls.Add(buttons, 1, 0);
            return row;
        }

        private Control BuildResultPanel()
        {
            resultPanel = new TableLayoutPanel { Dock = DockStyle.Fill, AutoSize = true, ColumnCount = 2, Visible = false, Margin = new Padding(0, 4, 0, 4) };
            resultPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            resultPanel.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));

            resultLabel = MakeLabel("", true, false, bottom, 190);
            resultLabel.Anchor = AnchorStyles.Left | AnchorStyles.Right;
            var buttons = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Margin = new Padding(0) };
            openFolderButton = new Button { Text = "開啟所在資料夾", AutoSize = true, MinimumSize = new Size(130, 30), Visible = false };
            openPreviewButton = new Button { Text = "開啟預覽檔", AutoSize = true, MinimumSize = new Size(110, 30), Visible = false };
            buttons.Controls.Add(openFolderButton);
            buttons.Controls.Add(openPreviewButton);
            resultPanel.Controls.Add(resultLabel, 0, 0);
            resultPanel.Controls.Add(buttons, 1, 0);
            return resultPanel;
        }

        private Control BuildProgressPanel()
        {
            progressPanel = new TableLayoutPanel { Dock = DockStyle.Fill, AutoSize = true, ColumnCount = 2, Visible = false, Margin = new Padding(0, 4, 0, 0) };
            progressPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            progressPanel.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));

            progressBar = new ProgressBar
            {
                Minimum = 0,
                Maximum = 1000,
                Anchor = AnchorStyles.Left | AnchorStyles.Right,
                Height = 22,
                Margin = new Padding(0, 3, 8, 3)
            };
            cancelButton = new Button { Text = "取消", AutoSize = true, MinimumSize = new Size(90, 30), Margin = new Padding(0) };
            progressDetail = MakeLabel("", true, false, bottom, 24);
            progressDetail.Anchor = AnchorStyles.Left | AnchorStyles.Right;
            stallLabel = MakeLabel(Messages.StalledHint, true, false, bottom, 24);
            stallLabel.ForeColor = Color.Firebrick;
            stallLabel.Visible = false;

            progressPanel.Controls.Add(progressBar, 0, 0);
            progressPanel.Controls.Add(cancelButton, 1, 0);
            progressPanel.Controls.Add(progressDetail, 0, 1);
            progressPanel.SetColumnSpan(progressDetail, 2);
            progressPanel.Controls.Add(stallLabel, 0, 2);
            progressPanel.SetColumnSpan(stallLabel, 2);
            return progressPanel;
        }

        private void WireEvents()
        {
            dropZone.FilesDropped += OnFilesDropped;
            dropZone.BrowseRequested += OnBrowse;

            qualityBest.CheckedChanged += OnQualityChanged;
            qualityBalanced.CheckedChanged += OnQualityChanged;
            qualityFast.CheckedChanged += OnQualityChanged;

            fontTrack.ValueChanged += OnFontChanged;
            distanceTrack.ValueChanged += OnDistanceChanged;
            grid.AlignmentChanged += OnAlignmentChanged;
            srtColor.ColorChanged += OnSrtColorChanged;
            keywordBox.TextChanged += OnKeywordTextChanged;
            keywordBox.Enter += (s, e) => AcceptButton = null;          // 輸入框內按 Enter 不觸發燒入（§5.3）
            keywordBox.Leave += (s, e) => AcceptButton = startButton;
            keywordTimer.Tick += OnKeywordTimer;
            resetButton.Click += OnResetClick;

            engineButton.Click += OnEngineButtonClick;
            previewButton.Click += OnPreviewClick;
            startButton.Click += OnStartClick;
            cancelButton.Click += OnCancelClick;
            openFolderButton.Click += OnOpenFolderClick;
            openPreviewButton.Click += OnOpenPreviewClick;
            progressTimer.Tick += OnProgressTick;

            aboutLabel.Click += (s, e) => ShowAbout();
            scroll.ClientSizeChanged += (s, e) => UpdateWrapWidths();
            bottom.ClientSizeChanged += (s, e) => UpdateWrapWidths();
            Shown += OnShown;
            FormClosing += OnFormClosing;
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            if (keyData == Keys.F1)
            {
                ShowAbout();
                return true;
            }
            return base.ProcessCmdKey(ref msg, keyData);
        }

        private void ShowAbout()
        {
            bool guideRequested = false;
            using (var about = new AboutForm(engineGate.CurrentStatus, engineGate.Pin))
            {
                about.GuideRequested += (s, e) => guideRequested = true;
                about.ShowDialog(this);
            }
            if (guideRequested) ShowEngineGuide();
        }

        // 讓說明文字依視窗寬度換行
        private void UpdateWrapWidths()
        {
            foreach (WrapInfo w in wrapLabels)
            {
                int available = w.Container.ClientSize.Width - Px(w.OffsetLogical);
                if (w.Container == scroll) available -= SystemInformation.VerticalScrollBarWidth;
                w.Label.MaximumSize = new Size(Math.Max(Px(160), available), 0);
            }
        }

        private void OnShown(object sender, EventArgs e)
        {
            // 初始尺寸不得超過螢幕工作區（§5.1）
            Rectangle area = Screen.FromControl(this).WorkingArea;
            if (Width > area.Width || Height > area.Height)
            {
                Size = new Size(Math.Min(Width, area.Width), Math.Min(Height, area.Height));
                Location = new Point(area.Left + (area.Width - Width) / 2, area.Top + (area.Height - Height) / 2);
            }
            UpdateWrapWidths();
            StartEngineCheck();
        }
    }
}
