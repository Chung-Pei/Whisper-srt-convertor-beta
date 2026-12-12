using System;
using System.Globalization;

namespace WhisperBurninHelper.Core
{
    // 介面用的時間／大小／剩餘時間文字
    public static class Format
    {
        private static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

        public static string Duration(double seconds)
        {
            int total = (int)Math.Round(seconds < 0 ? 0 : seconds, MidpointRounding.AwayFromZero);
            int h = total / 3600;
            int m = (total / 60) % 60;
            int s = total % 60;
            if (h > 0) return string.Format(Inv, "{0}:{1:00}:{2:00}", h, m, s);
            return string.Format(Inv, "{0}:{1:00}", m, s);
        }

        public static string Size(long bytes)
        {
            if (bytes >= 1073741824L) return (bytes / 1073741824.0).ToString("0.0", Inv) + " GB";
            return Math.Round(bytes / 1048576.0, MidpointRounding.AwayFromZero).ToString("0", Inv) + " MB";
        }

        public static string Eta(double? seconds)
        {
            if (!seconds.HasValue) return "計算中…";
            return "約 " + Duration(seconds.Value);
        }

        public static string Percent(double percent)
        {
            return percent.ToString("0.0", Inv) + "%";
        }
    }
}
