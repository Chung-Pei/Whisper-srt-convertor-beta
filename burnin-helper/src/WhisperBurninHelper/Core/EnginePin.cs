using System;

namespace WhisperBurninHelper.Core
{
    // 嚴格 pin 的六個常數（計畫 §3.3 / MF-15）：版本字串、兩支 exe 的 SHA-256、
    // 兩支 exe 的預期大小、下載直連 URL、zip 檔名。
    //
    // 單一來源契約（與 build 子任務對齊的假設）：
    // build 在呼叫 dotnet build「之前」，由 ffmpeg-pin.json 產生
    //   src/WhisperBurninHelper/Core/EnginePin.g.cs
    // 內容固定為 namespace WhisperBurninHelper.Core 內的
    //   public static class EnginePinGenerated
    //   {
    //       public const bool IsGenerated = true;
    //       public const string VersionString = "...";
    //       public const string FfmpegSha256 = "...";   // 64 位小寫 hex
    //       public const string FfprobeSha256 = "...";  // 64 位小寫 hex
    //       public const long FfmpegSize = ...;
    //       public const long FfprobeSize = ...;
    //       public const string DownloadUrl = "https://.../ffmpeg-....zip";
    //       public const string ZipFileName = "ffmpeg-....zip";
    //   }
    // 產生檔不進 repo（.gitignore 由 build 端負責）；產生檔存在時 csproj 以
    // Compile Remove 排除 EnginePin.Fallback.cs，不存在時用 fallback 才能編譯。
    // 打包必須在產生檔缺失或 IsGenerated=false 時失敗，不得出貨 fallback 版：
    // fallback 的 hash/大小為空，IsComplete=false，引擎永遠不會就緒、永不執行
    // （嚴格 pin、無逃生門），只保留引導文案所需的檔名/URL/版本字串。
    public sealed class EnginePinValues
    {
        public string VersionString;
        public string FfmpegSha256;
        public string FfprobeSha256;
        public long FfmpegSize;
        public long FfprobeSize;
        public string DownloadUrl;
        public string ZipFileName;
        public bool IsGenerated;

        public static EnginePinValues Current
        {
            get
            {
                return new EnginePinValues
                {
                    VersionString = EnginePinGenerated.VersionString,
                    FfmpegSha256 = EnginePinGenerated.FfmpegSha256,
                    FfprobeSha256 = EnginePinGenerated.FfprobeSha256,
                    FfmpegSize = EnginePinGenerated.FfmpegSize,
                    FfprobeSize = EnginePinGenerated.FfprobeSize,
                    DownloadUrl = EnginePinGenerated.DownloadUrl,
                    ZipFileName = EnginePinGenerated.ZipFileName,
                    IsGenerated = EnginePinGenerated.IsGenerated
                };
            }
        }

        // 六常數齊全且形狀正確才算完整 pin；不完整一律不執行任何引擎檔。
        public bool IsComplete
        {
            get
            {
                return !string.IsNullOrEmpty(VersionString)
                    && IsSha256Hex(FfmpegSha256)
                    && IsSha256Hex(FfprobeSha256)
                    && FfmpegSize > 0
                    && FfprobeSize > 0
                    && !string.IsNullOrEmpty(ZipFileName)
                    && IsHttpsUrlEndingWithZipFileName();
            }
        }

        // 引導下載按鈕文案（Q1 定案，逐字）：文案檔名＝URL 檔名＝pin 檔名。
        public string DownloadButtonText
        {
            get { return "下載 " + ZipFileName + "（gyan 官方發佈）"; }
        }

        public bool IsHttpsUrlEndingWithZipFileName()
        {
            if (string.IsNullOrEmpty(DownloadUrl) || string.IsNullOrEmpty(ZipFileName)) return false;
            Uri uri;
            if (!Uri.TryCreate(DownloadUrl, UriKind.Absolute, out uri)) return false;
            if (!string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase)) return false;
            string path = uri.AbsolutePath;
            int slash = path.LastIndexOf('/');
            string fileName = slash >= 0 ? path.Substring(slash + 1) : path;
            return string.Equals(Uri.UnescapeDataString(fileName), ZipFileName, StringComparison.Ordinal);
        }

        internal static bool IsSha256Hex(string value)
        {
            if (value == null || value.Length != 64) return false;
            foreach (char c in value)
            {
                bool hex = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
                if (!hex) return false;
            }
            return true;
        }
    }
}
