using WhisperBurninHelper.Core;

namespace WhisperBurninHelper.Tests
{
    // §8.5 預覽起點（預期值手算）
    public class PreviewWindowTests
    {
        private static void Check(double? first, double dur, double wantStart, double wantLen)
        {
            PreviewWindow w = PreviewWindow.Compute(first, dur);
            Assert.Near(wantStart, w.Start, 1e-9, "start");
            Assert.Near(wantLen, w.Length, 1e-9, "length");
        }

        [Test]
        public void OneSecondBeforeFirstSubtitle()
        {
            Check(65.5, 3302, 64.5, 10);
        }

        [Test]
        public void StartNeverNegative()
        {
            Check(0.5, 100, 0, 10);
        }

        [Test]
        public void NoSubtitleTimeUsesTenPercent()
        {
            Check(null, 3302, 330.2, 10);
        }

        [Test]
        public void ShortVideoStartsAtZeroAndEndsAtEnd()
        {
            Check(null, 6, 0, 6);
            Check(2.0, 8, 0, 8);
        }

        [Test]
        public void StartClampedSoTenSecondsFit()
        {
            Check(95, 100, 90, 10);
        }
    }
}
