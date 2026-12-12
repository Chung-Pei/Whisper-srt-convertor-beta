using System.Collections.Generic;
using System.Text;

namespace WhisperBurninHelper.Core
{
    // §8.1 .NET Framework 沒有 ProcessStartInfo.ArgumentList，自行依 CommandLineToArgvW 規則組裝命令列。
    public static class ProcessArgs
    {
        public static string Quote(string arg)
        {
            return Quote(arg, false);
        }

        // 一律加引號（例如傳給 explorer.exe 開資料夾：逗號、括號等字元不被拆開）
        public static string QuoteAlways(string arg)
        {
            return Quote(arg, true);
        }

        // Explorer 的 /select, 參數：整個路徑一律用引號包住，空白、逗號、括號、單引號都不會被拆開
        public static string ExplorerSelect(string path)
        {
            return "/select," + Quote(path, true);
        }

        // always＝即使沒有特殊字元也加引號（空字串本來就會加）
        private static string Quote(string arg, bool always)
        {
            if (arg == null) arg = "";
            if (!always && arg.Length > 0 && arg.IndexOfAny(new[] { ' ', '\t', '\n', '\v', '"' }) < 0)
            {
                return arg;
            }

            var sb = new StringBuilder();
            sb.Append('"');
            int i = 0;
            while (i < arg.Length)
            {
                int backslashes = 0;
                while (i < arg.Length && arg[i] == '\\')
                {
                    backslashes++;
                    i++;
                }

                if (i == arg.Length)
                {
                    // 結尾的反斜線在收尾引號之前，必須加倍
                    sb.Append('\\', backslashes * 2);
                    break;
                }

                if (arg[i] == '"')
                {
                    // 引號前的反斜線加倍，再加一個反斜線跳脫引號本身
                    sb.Append('\\', backslashes * 2 + 1);
                    sb.Append('"');
                }
                else
                {
                    sb.Append('\\', backslashes);
                    sb.Append(arg[i]);
                }
                i++;
            }
            sb.Append('"');
            return sb.ToString();
        }

        public static string Join(IEnumerable<string> args)
        {
            var parts = new List<string>();
            foreach (string a in args)
            {
                parts.Add(Quote(a));
            }
            return string.Join(" ", parts);
        }
    }
}
