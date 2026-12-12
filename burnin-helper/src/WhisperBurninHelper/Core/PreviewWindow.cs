using System;

namespace WhisperBurninHelper.Core
{
    // §8.5 預覽片段：從第一段字幕開始前 1 秒（不小於 0）起 10 秒；解析不到字幕起點則從影片時長 10% 處起；
    // 起點被夾在「時長 − 10 秒」以內，短影片就從頭取到結尾。
    public sealed class PreviewWindow
    {
        public const double Seconds = 10;

        public double Start;
        public double Length;

        public static PreviewWindow Compute(double? firstEventStartSeconds, double durationSeconds)
        {
            double start = firstEventStartSeconds.HasValue
                ? Math.Max(0, firstEventStartSeconds.Value - 1.0)
                : durationSeconds * 0.10;
            double latest = Math.Max(0, durationSeconds - Seconds);
            if (start > latest) start = latest;
            return new PreviewWindow { Start = start, Length = Math.Min(Seconds, durationSeconds - start) };
        }
    }
}
