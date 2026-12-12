using System;
using System.Collections.Generic;
using System.IO;

namespace WhisperBurninHelper.Core
{
    public enum FileKind
    {
        Video,
        Subtitle,
        Unsupported
    }

    public sealed class DropResult
    {
        public string VideoPath;
        public string SubtitlePath;
        public List<string> Unsupported = new List<string>();
    }

    // §4.1-1/2 拖放分類與同主檔名字幕自動配對
    public static class MediaFiles
    {
        private static readonly HashSet<string> VideoExtensions =
            new HashSet<string>(StringComparer.OrdinalIgnoreCase) { ".mp4", ".m4v", ".mov", ".mkv", ".webm", ".avi" };

        private static readonly HashSet<string> SubtitleExtensions =
            new HashSet<string>(StringComparer.OrdinalIgnoreCase) { ".ass", ".srt" };

        public static FileKind Classify(string path)
        {
            string ext = Path.GetExtension(path ?? "");
            if (VideoExtensions.Contains(ext)) return FileKind.Video;
            if (SubtitleExtensions.Contains(ext)) return FileKind.Subtitle;
            return FileKind.Unsupported;
        }

        // 每種各取第一個；資料夾與不支援的格式一律列入 Unsupported（讓介面人話提示，不靜默忽略）
        public static DropResult SortDropped(IEnumerable<string> paths)
        {
            var result = new DropResult();
            foreach (string p in paths)
            {
                FileKind kind = Directory.Exists(p) ? FileKind.Unsupported : Classify(p);
                if (kind == FileKind.Video)
                {
                    if (result.VideoPath == null) result.VideoPath = p;
                }
                else if (kind == FileKind.Subtitle)
                {
                    if (result.SubtitlePath == null) result.SubtitlePath = p;
                }
                else
                {
                    result.Unsupported.Add(p);
                }
            }
            return result;
        }

        // 同資料夾、同主檔名：.ass 優先，其次 .srt
        public static string FindSiblingSubtitle(string videoPath, Func<string, bool> exists)
        {
            foreach (string ext in new[] { ".ass", ".srt" })
            {
                string candidate = Path.ChangeExtension(videoPath, ext);
                if (exists(candidate)) return candidate;
            }
            return null;
        }

        public static string FindSiblingSubtitle(string videoPath)
        {
            return FindSiblingSubtitle(videoPath, File.Exists);
        }
    }

    // §6.3 輸出命名、衝突序號、.partial 暫存檔
    public static class OutputNaming
    {
        public const string FinalSuffix = "_含字幕";
        public const string PreviewSuffix = "_預覽10秒";

        public static string FinalPath(string videoPath, Func<string, bool> exists)
        {
            return Numbered(videoPath, FinalSuffix, exists);
        }

        public static string PreviewPath(string videoPath, Func<string, bool> exists)
        {
            return Numbered(videoPath, PreviewSuffix, exists);
        }

        public static string PartialPath(string finalPath)
        {
            string dir = Path.GetDirectoryName(finalPath) ?? "";
            return Path.Combine(dir, Path.GetFileNameWithoutExtension(finalPath) + ".partial.mp4");
        }

        public static bool SamePath(string a, string b)
        {
            return string.Equals(Path.GetFullPath(a), Path.GetFullPath(b), StringComparison.OrdinalIgnoreCase);
        }

        private static string Numbered(string videoPath, string suffix, Func<string, bool> exists)
        {
            string dir = Path.GetDirectoryName(videoPath) ?? "";
            string stem = Path.GetFileNameWithoutExtension(videoPath);
            string candidate = Path.Combine(dir, stem + suffix + ".mp4");
            int n = 2;
            while (exists(candidate))
            {
                candidate = Path.Combine(dir, stem + suffix + " (" + n + ").mp4");
                n++;
            }
            return candidate;
        }
    }
}
