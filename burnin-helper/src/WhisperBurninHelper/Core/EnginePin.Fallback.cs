namespace WhisperBurninHelper.Core
{
    // 本機無 build 產生檔 EnginePin.g.cs 時的編譯 fallback（見 EnginePin.cs 契約）。
    // hash 與大小故意留空：IsComplete=false，閘門永遠不就緒、永不執行引擎，
    // 不構成「使用其他版本」的逃生門。打包出貨前 build 必須產生真 pin 並斷言
    // IsGenerated=true；此檔在產生檔存在時由 csproj 排除編譯。
    public static class EnginePinGenerated
    {
        public const bool IsGenerated = false;
        public const string VersionString = "9.0.2-essentials_build-www.gyan.dev";
        public const string FfmpegSha256 = "";
        public const string FfprobeSha256 = "";
        public const long FfmpegSize = 0L;
        public const long FfprobeSize = 0L;
        public const string DownloadUrl = "https://github.com/GyanD/codexffmpeg/releases/download/9.0.2/ffmpeg-9.0.2-essentials_build.zip";
        public const string ZipFileName = "ffmpeg-9.0.2-essentials_build.zip";
    }
}
