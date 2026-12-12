using System.Collections.Generic;
using System.Globalization;

namespace WhisperBurninHelper.Core
{
    // §4.1-5 品質三檔
    public enum Quality
    {
        Best,       // 畫質優先
        Balanced,   // 平衡（預設）
        Fast        // 快速
    }

    // §8.4 硬體編碼器
    public enum HwEncoder
    {
        None,
        Nvenc,
        Qsv,
        Amf
    }

    // 一次燒入（或 10 秒預覽）所需的全部參數。預覽與正式燒入用同一個型別、同一個組裝函式（§8.5）。
    public sealed class BurnPlan
    {
        public string VideoPath;
        public string OutputPartialPath;
        public string SubtitleFileName = "subs.ass";   // 相對於工作目錄的 ASCII 檔名（§8.1）
        public bool OddSize;
        public string FontOverride;                     // null＝不覆寫；否則 force_style 只覆寫 FontName（§9.2）
        public AudioMode Audio;
        public Quality Quality;
        public HwEncoder Hw;
        public double PreviewStartSeconds;
        public double PreviewDurationSeconds;           // > 0 即為預覽

        public bool IsPreview
        {
            get { return PreviewDurationSeconds > 0; }
        }
    }

    public static class FfmpegCommand
    {
        private const string VideoProbeEntries =
            "format=duration:stream=index,codec_type,codec_name,width,height,duration:stream_tags=rotate:stream_side_data=rotation";

        // §8.2 / §8.4 / §8.5：全片與預覽的唯一組裝點。
        // 預覽只多 -ss（放在 -i 之後）與 -t；-ss 放在 -i 之前會讓 subtitles 濾鏡的時間軸整體晚 ss 秒，字幕錯位甚至落到預覽區間外（Task 2、Task 8 實測）。
        public static List<string> BuildBurnArgs(BurnPlan p)
        {
            var a = new List<string> { "-hide_banner", "-nostdin", "-y", "-i", p.VideoPath };

            if (p.IsPreview)
            {
                a.Add("-ss");
                a.Add(Num(p.PreviewStartSeconds));
            }

            a.Add("-vf");
            a.Add(BuildFilter(p));
            a.Add("-map");
            a.Add("0:v:0");
            a.Add("-map");
            a.Add("0:a?");
            a.AddRange(VideoCodecArgs(p.Hw, p.Quality));
            a.Add("-pix_fmt");
            a.Add("yuv420p");

            if (p.Audio == AudioMode.Copy)
            {
                a.Add("-c:a");
                a.Add("copy");
            }
            else if (p.Audio == AudioMode.Aac)
            {
                a.Add("-c:a");
                a.Add("aac");
                a.Add("-b:a");
                a.Add("192k");
            }

            a.Add("-movflags");
            a.Add("+faststart");
            a.Add("-progress");
            a.Add("pipe:1");
            a.Add("-nostats");

            if (p.IsPreview)
            {
                a.Add("-t");
                a.Add(Num(p.PreviewDurationSeconds));
            }

            a.Add(p.OutputPartialPath);
            return a;
        }

        // 奇數解析度先修尺寸再燒字（字幕座標以輸出尺寸為準）；字型缺失只覆寫 FontName
        private static string BuildFilter(BurnPlan p)
        {
            string subs = "subtitles=" + p.SubtitleFileName;
            if (!string.IsNullOrEmpty(p.FontOverride))
            {
                subs += ":force_style='FontName=" + p.FontOverride + "'";
            }
            return p.OddSize ? "scale=trunc(iw/2)*2:trunc(ih/2)*2," + subs : subs;
        }

        private static List<string> VideoCodecArgs(HwEncoder hw, Quality q)
        {
            switch (hw)
            {
                case HwEncoder.Nvenc:
                    return new List<string>
                    {
                        "-c:v", "h264_nvenc", "-preset", q == Quality.Best ? "p6" : (q == Quality.Fast ? "p4" : "p5"),
                        "-tune", "hq", "-rc", "vbr", "-cq", HwQuality(q), "-b:v", "0"
                    };
                case HwEncoder.Qsv:
                    return new List<string> { "-c:v", "h264_qsv", "-preset", "medium", "-global_quality", HwQuality(q) };
                case HwEncoder.Amf:
                    return new List<string> { "-c:v", "h264_amf", "-rc", "cqp", "-qp_i", HwQuality(q), "-qp_p", HwQuality(q) };
                default:
                    switch (q)
                    {
                        case Quality.Best:
                            return new List<string> { "-c:v", "libx264", "-preset", "medium", "-crf", "19" };
                        case Quality.Fast:
                            return new List<string> { "-c:v", "libx264", "-preset", "superfast", "-crf", "22" };
                        default:
                            return new List<string> { "-c:v", "libx264", "-preset", "veryfast", "-crf", "20" };
                    }
            }
        }

        // 硬體編碼的品質對應：畫質優先 20、平衡 23、快速 26
        private static string HwQuality(Quality q)
        {
            return q == Quality.Best ? "20" : (q == Quality.Fast ? "26" : "23");
        }

        public static string EncoderName(HwEncoder e)
        {
            switch (e)
            {
                case HwEncoder.Nvenc: return "h264_nvenc";
                case HwEncoder.Qsv: return "h264_qsv";
                case HwEncoder.Amf: return "h264_amf";
                default: return "libx264";
            }
        }

        // §8.4 探測：0.1 秒試編
        public static List<string> HwProbeArgs(HwEncoder e)
        {
            return new List<string>
            {
                "-hide_banner", "-f", "lavfi", "-i", "nullsrc=s=320x240:d=0.1", "-c:v", EncoderName(e), "-f", "null", "-"
            };
        }

        public static List<string> VideoProbeArgs(string path)
        {
            var a = new List<string> { "-v", "error", "-show_entries", VideoProbeEntries, "-of", "flat" };
            if (path != null) a.Add(path);
            return a;
        }

        // §8.3 音訊判讀指令
        public static List<string> AudioProbeArgs(string path)
        {
            var a = new List<string> { "-v", "error", "-select_streams", "a", "-show_entries", "stream=codec_name", "-of", "csv=p=0" };
            if (path != null) a.Add(path);
            return a;
        }

        private static string Num(double v)
        {
            return v.ToString("0.###", CultureInfo.InvariantCulture);
        }
    }
}
