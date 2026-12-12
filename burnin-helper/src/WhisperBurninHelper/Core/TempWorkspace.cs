using System;
using System.IO;
using System.Text;
using System.Threading;

namespace WhisperBurninHelper.Core
{
    // §8.1 / §11 暫存目錄：%TEMP%\whisper-burnin-<guid>\，內放 ASCII 檔名的 subs.ass（UTF-8 無 BOM）。
    // Dispose 時整個刪除；呼叫端必須用 using / finally 確保成功、失敗、取消三條路徑都會刪。
    public sealed class TempWorkspace : IDisposable
    {
        public const string SubtitleName = "subs.ass";
        private const string Prefix = "whisper-burnin-";

        public string Path { get; private set; }

        private TempWorkspace(string path)
        {
            Path = path;
        }

        public static TempWorkspace Create()
        {
            string dir = System.IO.Path.Combine(System.IO.Path.GetTempPath(), Prefix + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(dir);
            return new TempWorkspace(dir);
        }

        public string WriteSubtitle(string assText)
        {
            string file = System.IO.Path.Combine(Path, SubtitleName);
            File.WriteAllText(file, assText, new UTF8Encoding(false));
            return file;
        }

        public void Dispose()
        {
            // ffmpeg 剛被終止時檔案控制代碼可能還沒放開，重試幾次
            for (int attempt = 0; attempt < 5; attempt++)
            {
                try
                {
                    if (Directory.Exists(Path)) Directory.Delete(Path, true);
                    return;
                }
                catch (IOException)
                {
                }
                catch (UnauthorizedAccessException)
                {
                }
                Thread.Sleep(200);
            }
        }
    }
}
