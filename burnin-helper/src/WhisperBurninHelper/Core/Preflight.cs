using System;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;

namespace WhisperBurninHelper.Core
{
    // §10.1 開始前檢查的可單獨測試部分
    public static class Preflight
    {
        private const double BytesPerGiB = 1073741824.0;

        // 預估輸出大小以來源檔案大小為上限，再加 30%（faststart 搬移需額外空間）
        public static long RequiredBytes(long sourceBytes)
        {
            return sourceBytes + sourceBytes * 3 / 10;
        }

        public static string DiskSpaceMessage(long requiredBytes, long availableBytes)
        {
            return "磁碟空間不足：預估需要約 " + Gb(requiredBytes) + " GB，目前可用 " + Gb(availableBytes)
                + " GB。請清出空間或把影片移到其他磁碟。";
        }

        // 試寫一個會自動刪除的暫存檔；失敗時 error 帶系統訊息（供錯誤詳情，不顯示給使用者）
        public static bool IsDirectoryWritable(string directory, out string error)
        {
            error = null;
            try
            {
                string probe = Path.Combine(directory, ".wbh-write-test-" + Guid.NewGuid().ToString("N") + ".tmp");
                using (new FileStream(probe, FileMode.CreateNew, FileAccess.Write, FileShare.None, 1, FileOptions.DeleteOnClose))
                {
                }
                return true;
            }
            catch (IOException ex)
            {
                error = ex.Message;
            }
            catch (UnauthorizedAccessException ex)
            {
                error = ex.Message;
            }
            catch (ArgumentException ex)
            {
                error = ex.Message;
            }
            catch (NotSupportedException ex)
            {
                error = ex.Message;
            }
            return false;
        }

        // 目錄所在磁碟的可用位元組數；查不到回傳 null（此時略過空間檢查，不擋使用者）
        public static long? GetFreeBytes(string directory)
        {
            try
            {
                string dir = directory.EndsWith("\\", StringComparison.Ordinal) ? directory : directory + "\\";
                ulong freeToCaller, total, free;
                if (!GetDiskFreeSpaceEx(dir, out freeToCaller, out total, out free)) return null;
                return freeToCaller > long.MaxValue ? long.MaxValue : (long)freeToCaller;
            }
            catch (DllNotFoundException)
            {
                return null;
            }
            catch (EntryPointNotFoundException)
            {
                return null;
            }
        }

        private static string Gb(long bytes)
        {
            return (bytes / BytesPerGiB).ToString("0.0", CultureInfo.InvariantCulture);
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GetDiskFreeSpaceEx(string lpDirectoryName, out ulong lpFreeBytesAvailable,
            out ulong lpTotalNumberOfBytes, out ulong lpTotalNumberOfFreeBytes);
    }
}
