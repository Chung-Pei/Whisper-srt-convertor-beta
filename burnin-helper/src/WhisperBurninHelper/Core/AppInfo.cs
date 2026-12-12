using System.IO;
using System.Reflection;

namespace WhisperBurninHelper.Core
{
    // 程式版本號唯一來源：AssemblyInfo（關於頁與錯誤詳情共用，§12.3）
    public static class AppInfo
    {
        public const string ProgramName = "字幕燒入小程式";

        public static string Version
        {
            get
            {
                System.Version v = Assembly.GetExecutingAssembly().GetName().Version;
                return v.Major + "." + v.Minor + "." + v.Build;
            }
        }
    }

    // §7.2 只用 GUI exe 同目錄的 ffmpeg.exe / ffprobe.exe；不找 PATH、不下載
    public static class ToolPaths
    {
        public static string Directory
        {
            get { return System.AppDomain.CurrentDomain.BaseDirectory; }
        }

        public static string Ffmpeg
        {
            get { return Path.Combine(Directory, "ffmpeg.exe"); }
        }

        public static string Ffprobe
        {
            get { return Path.Combine(Directory, "ffprobe.exe"); }
        }
    }
}
