using System.Text.RegularExpressions;

namespace WhisperBurninHelper.Core
{
    // 執行確認的輸出解析（版本字串、subtitles 濾鏡）。
    // 嚴格 pin：大小與 SHA-256 先驗證相符後，EngineVerifier 才執行 -version/-filters；
    // 本類別不啟動任何程序（單一引擎閘門 MF-2），不提供使用其他版本的逃生門。
    public static class FfmpegSelfCheck
    {
        private static readonly Regex VersionLine =
            new Regex(@"^ffmpeg version (\S+)", RegexOptions.Multiline | RegexOptions.CultureInvariant);

        private static readonly Regex FfprobeVersionLine =
            new Regex(@"^ffprobe version (\S+)", RegexOptions.Multiline | RegexOptions.CultureInvariant);

        // 濾鏡清單的一行：「 ... subtitles    V->V    說明」，前面是兩到三個旗標字元（ffmpeg 8.1+/9.x 為 2 字元）
        private static readonly Regex SubtitlesLine =
            new Regex(@"^\s*[A-Za-z.]{2,3}\s+subtitles\s", RegexOptions.Multiline | RegexOptions.CultureInvariant);

        public static string ParseVersion(string versionOutput)
        {
            Match m = VersionLine.Match(versionOutput ?? "");
            return m.Success ? m.Groups[1].Value : null;
        }

        public static string ParseFfprobeVersion(string versionOutput)
        {
            Match m = FfprobeVersionLine.Match(versionOutput ?? "");
            return m.Success ? m.Groups[1].Value : null;
        }

        public static bool HasSubtitlesFilter(string filtersOutput)
        {
            return SubtitlesLine.IsMatch(filtersOutput ?? "");
        }
    }
}
