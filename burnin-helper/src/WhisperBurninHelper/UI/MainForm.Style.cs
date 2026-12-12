using System;
using System.Drawing;
using System.Globalization;
using WhisperBurninHelper.Core;

namespace WhisperBurninHelper.UI
{
    // 字幕樣式區（§4.1-7、§4.1-8、§9.5）
    public sealed partial class MainForm
    {
        private StyleChoice choice = new StyleChoice { FontUi = 24, Alignment = 2, DistanceUi = 12, SrtColorRgb = "FFFFFF" };
        private bool loadingControls;

        // 載入字幕檔或按「回復原設定」：整區回到字幕檔原設定，關鍵字清空、顏色回黃色
        private void LoadStyleControls()
        {
            keywordTimer.Stop();
            loadingControls = true;
            try
            {
                StyleChoice c = subtitle != null
                    ? subtitle.DefaultChoice()
                    : new StyleChoice { FontUi = 24, Alignment = 2, DistanceUi = 12, SrtColorRgb = "FFFFFF" };
                choice = c;

                // 原設定超出 12–48／0–30 時，範圍自動擴大到包含原值（§4.1-7）
                fontTrack.Minimum = Math.Min(12, c.FontUi);
                fontTrack.Maximum = Math.Max(48, c.FontUi);
                fontTrack.Value = c.FontUi;
                distanceTrack.Minimum = Math.Min(0, c.DistanceUi);
                distanceTrack.Maximum = Math.Max(30, c.DistanceUi);
                distanceTrack.Value = c.DistanceUi;
                grid.Alignment = c.Alignment;
                srtColor.ColorRgb = c.SrtColorRgb;
                keywordBox.Text = "";
                keywordColor.ColorRgb = "FFFF00";
            }
            finally
            {
                loadingControls = false;
            }
            UpdateStyleUi();
            ApplyStyleEnabled();
        }

        // 哪些控制項可用：整區在未選字幕檔、執行中、讀取中都 disabled；ASS 讀不到樣式時樣式控制項 disabled
        private void ApplyStyleEnabled()
        {
            bool locked = running || probing;
            styleGroup.Enabled = subtitle != null && !locked;

            bool styleOk = subtitle != null && subtitle.StylesReadable;
            bool middle = choice.Alignment >= 4 && choice.Alignment <= 6;
            fontTrack.Enabled = styleOk;
            grid.Enabled = styleOk;
            distanceTrack.Enabled = styleOk && !middle;

            bool showSrtColor = subtitle != null && !subtitle.IsAss;
            colorCaption.Visible = showSrtColor;
            srtColor.Visible = showSrtColor;

            bool canColor = subtitle != null && subtitle.CanColorize;
            keywordBox.Enabled = canColor;
            keywordColor.Enabled = canColor;
        }

        private void UpdateStyleUi()
        {
            fontValueLabel.Text = choice.FontUi.ToString(CultureInfo.InvariantCulture);

            bool middle = choice.Alignment >= 4 && choice.Alignment <= 6;
            distanceCaption.Text = middle ? "離邊緣距離" : (choice.Alignment <= 3 ? "離底部距離" : "離頂部距離");
            distanceValueLabel.Text = middle
                ? Messages.CenterNeedsNoDistance
                : choice.DistanceUi.ToString(CultureInfo.InvariantCulture) + "%";
            distanceTrack.Enabled = subtitle != null && subtitle.StylesReadable && !middle;

            if (subtitle == null)
            {
                styleNote.Text = "";
            }
            else if (subtitle.IsAss)
            {
                styleNote.Text = subtitle.StylesReadable ? Messages.MainStyleNote(subtitle.MainStyleName) : Messages.StyleUnreadable;
            }
            else
            {
                styleNote.Text = "";
            }
            styleNote.Visible = styleNote.Text.Length > 0;

            UpdateKeywordHint();
            UpdateResetEnabled();
        }

        // 「已調整」或有關鍵字文字時才能按「回復原設定」（§4.1-7）
        private void UpdateResetEnabled()
        {
            resetButton.Enabled = subtitle != null
                && (subtitle.IsModified(choice, keywordBox.Text) || keywordBox.Text.Length > 0);
        }

        private void UpdateKeywordHint()
        {
            if (subtitle == null)
            {
                keywordHint.Text = "";
                keywordHint.Visible = false;
                return;
            }

            string text = "";
            Color color = SystemColors.ControlText;
            if (!subtitle.CanColorize)
            {
                text = Messages.KeywordUnavailable;
                color = SystemColors.GrayText;
            }
            else
            {
                string kw;
                switch (KeywordColorizer.Validate(keywordBox.Text, out kw))
                {
                    case KeywordStatus.Illegal:
                        text = Messages.KeywordIllegal;
                        color = Color.Firebrick;
                        break;
                    case KeywordStatus.Ok:
                        ColorizeResult found = subtitle.CountKeyword(kw);
                        if (found.Matches > 0)
                        {
                            text = Messages.KeywordFound(found.Matches, found.Segments);
                        }
                        else
                        {
                            text = Messages.KeywordNotFound;
                            color = Color.FromArgb(176, 96, 0);
                        }
                        break;
                }
            }
            keywordHint.Text = text;
            keywordHint.ForeColor = color;
            keywordHint.Visible = text.Length > 0;
        }

        private void OnFontChanged(object sender, EventArgs e)
        {
            if (loadingControls) return;
            choice.FontUi = fontTrack.Value;
            UpdateStyleUi();
        }

        private void OnDistanceChanged(object sender, EventArgs e)
        {
            if (loadingControls) return;
            choice.DistanceUi = distanceTrack.Value;
            UpdateStyleUi();
        }

        private void OnAlignmentChanged(object sender, EventArgs e)
        {
            if (loadingControls) return;
            choice.Alignment = grid.Alignment;
            UpdateStyleUi();
        }

        private void OnSrtColorChanged(object sender, EventArgs e)
        {
            if (loadingControls) return;
            choice.SrtColorRgb = srtColor.ColorRgb;
            UpdateResetEnabled();
        }

        // 輸入關鍵字時 300 毫秒內不重算，避免每個按鍵都掃一遍字幕
        private void OnKeywordTextChanged(object sender, EventArgs e)
        {
            if (loadingControls) return;
            keywordTimer.Stop();
            keywordTimer.Start();
            UpdateResetEnabled();
        }

        private void OnKeywordTimer(object sender, EventArgs e)
        {
            keywordTimer.Stop();
            UpdateKeywordHint();
            UpdateResetEnabled();
        }

        private void OnResetClick(object sender, EventArgs e)
        {
            if (subtitle == null) return;
            LoadStyleControls();
        }
    }
}
