using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace WhisperBurninHelper.Core
{
    public sealed class ProgressSnapshot
    {
        public double OutTimeSeconds;
        public double Speed;        // NaN＝未知
        public bool IsEnd;
    }

    // §9.7 解析 -progress pipe:1 的 key=value 區塊；遇到 progress=continue|end 結束一個區塊
    public sealed class ProgressParser
    {
        private double outTime;
        private bool hasMicroseconds;
        private double speed = double.NaN;

        public ProgressSnapshot Feed(string line)
        {
            if (line == null) return null;
            line = line.Trim();
            int eq = line.IndexOf('=');
            if (eq <= 0) return null;
            string key = line.Substring(0, eq).Trim();
            string val = line.Substring(eq + 1).Trim();

            switch (key)
            {
                case "out_time_us":
                    long us;
                    if (long.TryParse(val, NumberStyles.Integer, CultureInfo.InvariantCulture, out us) && us >= 0)
                    {
                        outTime = us / 1000000.0;
                        hasMicroseconds = true;
                    }
                    break;

                case "out_time":
                    double t;
                    if (!hasMicroseconds && TryParseClock(val, out t)) outTime = t;
                    break;

                case "speed":
                    double sp;
                    speed = double.TryParse(val.TrimEnd('x', 'X'), NumberStyles.Float, CultureInfo.InvariantCulture, out sp)
                        ? sp
                        : double.NaN;
                    break;

                case "progress":
                    var snap = new ProgressSnapshot { OutTimeSeconds = outTime, Speed = speed, IsEnd = val == "end" };
                    outTime = 0;
                    hasMicroseconds = false;
                    speed = double.NaN;
                    return snap;
            }
            return null;
        }

        private static bool TryParseClock(string s, out double seconds)
        {
            seconds = 0;
            string[] parts = s.Split(':');
            if (parts.Length != 3) return false;
            int h, m;
            double sec;
            if (!int.TryParse(parts[0], NumberStyles.Integer, CultureInfo.InvariantCulture, out h)) return false;
            if (!int.TryParse(parts[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out m)) return false;
            if (!double.TryParse(parts[2], NumberStyles.Float, CultureInfo.InvariantCulture, out sec)) return false;
            seconds = h * 3600 + m * 60 + sec;
            return seconds >= 0;
        }
    }

    public static class ProgressMath
    {
        // 上限 99.9%；只有 progress=end 且 exit 0（finished）才顯示 100%
        public static double Percent(double outSeconds, double totalSeconds, bool finished)
        {
            if (finished) return 100.0;
            if (totalSeconds <= 0 || outSeconds <= 0) return 0.0;
            double p = outSeconds / totalSeconds * 100.0;
            return p > 99.9 ? 99.9 : p;
        }

        // 進度 < 2% 回傳 null（介面顯示「計算中…」避免跳動）
        public static double? EtaSeconds(double elapsedSeconds, double percent)
        {
            if (percent < 2.0) return null;
            double p = percent / 100.0;
            return elapsedSeconds * (1.0 - p) / p;
        }
    }

    public sealed class MovingAverage
    {
        private readonly int window;
        private readonly Queue<double> samples = new Queue<double>();

        public MovingAverage(int window)
        {
            this.window = window;
        }

        public double Add(double value)
        {
            samples.Enqueue(value);
            while (samples.Count > window) samples.Dequeue();
            return samples.Average();
        }
    }

    // stderr 只保留尾段（供「複製錯誤詳情」）
    public sealed class TailBuffer
    {
        private readonly int maxChars;
        private readonly StringBuilder sb = new StringBuilder();
        private readonly object gate = new object();

        public TailBuffer(int maxChars)
        {
            this.maxChars = maxChars;
        }

        public void Append(string text)
        {
            lock (gate)
            {
                sb.Append(text);
                if (sb.Length > maxChars) sb.Remove(0, sb.Length - maxChars);
            }
        }

        public override string ToString()
        {
            lock (gate)
            {
                return sb.ToString();
            }
        }
    }

    // §9.7 看門狗：連續 120 秒無任何 progress 輸出視為卡住（只提示，不自動殺程序）
    public static class Watchdog
    {
        public const double StallSeconds = 120;

        public static bool IsStalled(DateTime lastOutputUtc, DateTime nowUtc)
        {
            return (nowUtc - lastOutputUtc).TotalSeconds >= StallSeconds;
        }
    }
}
