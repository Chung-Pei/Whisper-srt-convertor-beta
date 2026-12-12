using System;

namespace WhisperBurninHelper.Core
{
    // §8.4 硬體加速探測：依 NVENC → QSV → AMF 順序各試編 0.1 秒，第一個成功者採用；都不行就用軟體編碼。
    // 執行點受單一引擎閘門管轄：必須持有有效 EnginePermit，未就緒零執行。
    public static class HardwareProbe
    {
        private static readonly HwEncoder[] Order = { HwEncoder.Nvenc, HwEncoder.Qsv, HwEncoder.Amf };

        public static HwEncoder Detect(Func<HwEncoder, bool> works)
        {
            foreach (HwEncoder e in Order)
            {
                if (works(e)) return e;
            }
            return HwEncoder.None;
        }

        public static HwEncoder Detect(EnginePermit permit, IEngineProcessRunner runner = null)
        {
            if (permit == null || !permit.IsValid)
                throw new InvalidOperationException(Messages.EngineNotReady);
            IEngineProcessRunner actual = runner ?? new ProcessEngineRunner();
            return Detect(e =>
            {
                RunResult r = actual.Run(permit.FfmpegPath, FfmpegCommand.HwProbeArgs(e), 20000);
                return r != null && !r.StartFailed && !r.TimedOut && r.ExitCode == 0;
            });
        }
    }
}
