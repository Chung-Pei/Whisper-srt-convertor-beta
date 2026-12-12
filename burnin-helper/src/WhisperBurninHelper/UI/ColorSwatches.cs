using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.Windows.Forms;

namespace WhisperBurninHelper.UI
{
    // 快速色票＋自訂顏色按鈕（§4.1-7 SRT 顏色、§4.1-8 關鍵字顏色）。顏色以 "RRGGBB" 表示。
    // 選中的色票以「✓ ＋ 粗邊框」標示。
    public sealed class ColorSwatches : FlowLayoutPanel
    {
        private sealed class Swatch
        {
            public string Name;
            public string Rgb;
            public Button Button;
        }

        private readonly List<Swatch> swatches = new List<Swatch>();
        private readonly Button custom;
        private readonly ToolTip tips = new ToolTip();
        private string current;

        public event EventHandler ColorChanged;

        public ColorSwatches(IEnumerable<KeyValuePair<string, string>> presets, string initialRgb)
        {
            AutoSize = true;
            WrapContents = false;
            Margin = new Padding(0);
            current = initialRgb.ToUpperInvariant();

            foreach (KeyValuePair<string, string> p in presets)
            {
                var swatch = new Swatch { Name = p.Key, Rgb = p.Value.ToUpperInvariant() };
                swatch.Button = MakeButton(p.Key);
                swatch.Button.Click += (s, e) => SetColor(swatch.Rgb, true);
                tips.SetToolTip(swatch.Button, p.Key);
                swatches.Add(swatch);
                Controls.Add(swatch.Button);
            }

            custom = new Button
            {
                Text = "自訂…",
                AutoSize = true,
                AutoSizeMode = AutoSizeMode.GrowAndShrink,
                Margin = new Padding(2),
                MinimumSize = new Size(60, 26),
                AccessibleName = "自訂顏色"
            };
            custom.Click += OnCustomClick;
            Controls.Add(custom);
            UpdateVisuals();
        }

        // RRGGBB；用程式設定值不會觸發 ColorChanged
        public string ColorRgb
        {
            get { return current; }
            set
            {
                current = value.ToUpperInvariant();
                UpdateVisuals();
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) tips.Dispose();
            base.Dispose(disposing);
        }

        private static Button MakeButton(string name)
        {
            return new Button
            {
                Size = new Size(30, 26),
                Margin = new Padding(2),
                FlatStyle = FlatStyle.Flat,
                AccessibleName = name,
                TextAlign = ContentAlignment.MiddleCenter
            };
        }

        private void SetColor(string rgb, bool raise)
        {
            current = rgb.ToUpperInvariant();
            UpdateVisuals();
            if (raise && ColorChanged != null) ColorChanged(this, EventArgs.Empty);
        }

        private void OnCustomClick(object sender, EventArgs e)
        {
            using (var dlg = new ColorDialog { FullOpen = true, AnyColor = true, Color = ToColor(current) })
            {
                if (dlg.ShowDialog(FindForm()) != DialogResult.OK) return;
                Color c = dlg.Color;
                SetColor(string.Format(CultureInfo.InvariantCulture, "{0:X2}{1:X2}{2:X2}", c.R, c.G, c.B), true);
            }
        }

        private void UpdateVisuals()
        {
            bool matched = false;
            foreach (Swatch s in swatches)
            {
                bool on = s.Rgb == current;
                matched |= on;
                Color fill = ToColor(s.Rgb);
                s.Button.BackColor = fill;
                s.Button.ForeColor = Brightness(fill) > 140 ? Color.Black : Color.White;
                s.Button.Text = on ? "✓" : "";
                s.Button.FlatAppearance.BorderSize = on ? 3 : 1;
                s.Button.FlatAppearance.BorderColor = on ? Color.Black : Color.Gray;
            }

            if (matched)
            {
                custom.UseVisualStyleBackColor = true;
                custom.ForeColor = SystemColors.ControlText;
                custom.Text = "自訂…";
            }
            else
            {
                Color fill = ToColor(current);
                custom.BackColor = fill;
                custom.ForeColor = Brightness(fill) > 140 ? Color.Black : Color.White;
                custom.Text = "✓ 自訂";
            }
        }

        private static Color ToColor(string rgb)
        {
            return Color.FromArgb(
                int.Parse(rgb.Substring(0, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture),
                int.Parse(rgb.Substring(2, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture),
                int.Parse(rgb.Substring(4, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture));
        }

        private static double Brightness(Color c)
        {
            return 0.299 * c.R + 0.587 * c.G + 0.114 * c.B;
        }
    }
}
