using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;

namespace WhisperBurninHelper.Core
{
    public enum AudioMode
    {
        None,
        Copy,
        Aac
    }

    public sealed class VideoInfo
    {
        public bool HasVideo;
        public double DurationSeconds;
        // 顯示尺寸：ffmpeg 會先依旋轉 metadata 自動旋轉，後續濾鏡（含奇數尺寸修正）看到的就是這個尺寸
        public int Width;
        public int Height;
        public string VideoCodec;
        public int Rotation;
        public long FileSize;

        public bool IsOddSize
        {
            get { return (Width % 2) != 0 || (Height % 2) != 0; }
        }
    }

    // 解析 ffprobe -of flat 輸出（§8.3）
    public static class FfprobeParser
    {
        private static readonly Regex StreamLine =
            new Regex(@"^streams\.stream\.(\d+)\.(.+?)=(.*)$", RegexOptions.CultureInvariant);

        public static VideoInfo ParseFlat(string text)
        {
            var info = new VideoInfo();
            var streams = new Dictionary<int, Dictionary<string, string>>();
            string formatDuration = null;

            foreach (string raw in (text ?? "").Split('\n'))
            {
                string line = raw.Trim();
                if (line.Length == 0) continue;
                Match m = StreamLine.Match(line);
                if (m.Success)
                {
                    int index = int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture);
                    Dictionary<string, string> bag;
                    if (!streams.TryGetValue(index, out bag))
                    {
                        bag = new Dictionary<string, string>();
                        streams[index] = bag;
                    }
                    bag[m.Groups[2].Value] = Unquote(m.Groups[3].Value);
                }
                else if (line.StartsWith("format.duration=", StringComparison.Ordinal))
                {
                    formatDuration = Unquote(line.Substring("format.duration=".Length));
                }
            }

            Dictionary<string, string> video = null;
            foreach (KeyValuePair<int, Dictionary<string, string>> kv in streams.OrderBy(s => s.Key))
            {
                string type;
                if (kv.Value.TryGetValue("codec_type", out type) && type == "video")
                {
                    video = kv.Value;
                    break;
                }
            }
            if (video == null) return info;

            info.HasVideo = true;
            string codec;
            info.VideoCodec = video.TryGetValue("codec_name", out codec) ? codec : null;

            int width = ParseInt(video, "width");
            int height = ParseInt(video, "height");

            int rotation = 0;
            string rotateTag;
            if (video.TryGetValue("tags.rotate", out rotateTag))
            {
                rotation = NormalizeRotation(rotateTag);
            }
            foreach (KeyValuePair<string, string> kv in video)
            {
                if (kv.Key.StartsWith("side_data_list.", StringComparison.Ordinal) && kv.Key.EndsWith(".rotation", StringComparison.Ordinal))
                {
                    rotation = NormalizeRotation(kv.Value);
                }
            }
            info.Rotation = rotation;
            bool swap = rotation == 90 || rotation == 270;
            info.Width = swap ? height : width;
            info.Height = swap ? width : height;

            double duration;
            if (!TryDouble(formatDuration, out duration) || duration <= 0)
            {
                string streamDuration;
                if (!video.TryGetValue("duration", out streamDuration) || !TryDouble(streamDuration, out duration) || duration <= 0)
                {
                    duration = 0;
                }
            }
            info.DurationSeconds = duration;
            return info;
        }

        // ffprobe -select_streams a -show_entries stream=codec_name -of csv=p=0 → 每行一個音軌編碼名
        public static List<string> ParseAudioCodecs(string csv)
        {
            var codecs = new List<string>();
            foreach (string raw in (csv ?? "").Split('\n'))
            {
                string line = raw.Trim();
                if (line.Length > 0) codecs.Add(line);
            }
            return codecs;
        }

        private static string Unquote(string v)
        {
            v = v.Trim();
            if (v.Length >= 2 && v[0] == '"' && v[v.Length - 1] == '"') return v.Substring(1, v.Length - 2);
            return v;
        }

        private static int ParseInt(Dictionary<string, string> bag, string key)
        {
            string s;
            int n;
            if (bag.TryGetValue(key, out s) && int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out n)) return n;
            return 0;
        }

        private static bool TryDouble(string s, out double value)
        {
            value = 0;
            if (string.IsNullOrEmpty(s)) return false;
            return double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out value);
        }

        private static int NormalizeRotation(string s)
        {
            double d;
            if (!TryDouble(s, out d)) return 0;
            int r = (int)Math.Round(d, MidpointRounding.AwayFromZero);
            return ((r % 360) + 360) % 360;
        }
    }

    // §8.3 音訊判讀：全部屬於 MP4 相容集合 → copy；任一不相容 → 全部轉 AAC；無音軌 → 不加參數
    public static class AudioPolicy
    {
        private static readonly HashSet<string> Mp4Compatible =
            new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "aac", "mp3", "ac3", "eac3", "alac" };

        public static AudioMode Decide(IEnumerable<string> codecs)
        {
            List<string> list = codecs.ToList();
            if (list.Count == 0) return AudioMode.None;
            return list.All(c => Mp4Compatible.Contains(c)) ? AudioMode.Copy : AudioMode.Aac;
        }
    }

    public sealed class MediaProbeException : Exception
    {
        public MediaProbeException(string message) : base(message) { }

        // true＝引擎未就緒（不是影片讀不懂）：呼叫端應保留選檔、就緒後補探測，
        // 不得誤報「讀不懂影片」。
        public bool IsEngineNotReady;
    }

    // 以 ffprobe 取得影片資訊與音訊處理方式；失敗丟 MediaProbeException（Message 即人話訊息）。
    // 執行點受單一引擎閘門管轄：必須持有有效 EnginePermit，未就緒零執行。
    public static class MediaProbe
    {
        public static VideoInfo GetVideoInfo(EnginePermit permit, string videoPath, IEngineProcessRunner runner = null)
        {
            RunResult r = RunProbe(permit, FfmpegCommand.VideoProbeArgs(videoPath), runner);
            if (r.TimedOut || r.ExitCode != 0) throw new MediaProbeException(Messages.VideoUnreadable);
            VideoInfo v = FfprobeParser.ParseFlat(r.StdOut);
            if (!v.HasVideo || v.DurationSeconds <= 0) throw new MediaProbeException(Messages.VideoUnreadable);
            try
            {
                v.FileSize = new FileInfo(videoPath).Length;
            }
            catch (IOException)
            {
                v.FileSize = 0;
            }
            return v;
        }

        public static AudioMode GetAudioMode(EnginePermit permit, string videoPath, IEngineProcessRunner runner = null)
        {
            RunResult r = RunProbe(permit, FfmpegCommand.AudioProbeArgs(videoPath), runner);
            if (r.TimedOut || r.ExitCode != 0) throw new MediaProbeException(Messages.VideoUnreadable);
            return AudioPolicy.Decide(FfprobeParser.ParseAudioCodecs(r.StdOut));
        }

        private static RunResult RunProbe(EnginePermit permit, System.Collections.Generic.List<string> args, IEngineProcessRunner runner)
        {
            if (permit == null || !permit.IsValid)
                throw new MediaProbeException(Messages.EngineNotReady) { IsEngineNotReady = true };
            IEngineProcessRunner actual = runner ?? new ProcessEngineRunner();
            RunResult r = actual.Run(permit.FfprobePath, args, 60000);
            if (r != null && r.StartFailed)
            {
                throw new MediaProbeException(
                    Messages.EngineStartFailure(EngineStartFailureClassifier.Classify(r.StartErrorCode)));
            }
            if (r == null) throw new MediaProbeException(Messages.VideoUnreadable);
            return r;
        }
    }
}
