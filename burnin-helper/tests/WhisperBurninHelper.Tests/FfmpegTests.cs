using System;
using System.Collections.Generic;
using System.Linq;
using WhisperBurninHelper.Core;

namespace WhisperBurninHelper.Tests
{
    // 以真實 ffprobe 輸出（fixtures/）驗證解析
    public class FfprobeParserTests
    {
        [Test]
        public void NormalVideo()
        {
            VideoInfo v = FfprobeParser.ParseFlat(Fixture.Read("ffprobe_normal_flat.txt"));
            Assert.True(v.HasVideo);
            Assert.Equal(1024, v.Width);
            Assert.Equal(768, v.Height);
            Assert.Near(40.0, v.DurationSeconds, 0.001);
            Assert.Equal("h264", v.VideoCodec);
            Assert.Equal(0, v.Rotation);
            Assert.False(v.IsOddSize);
        }

        [Test]
        public void RotatedVideoReportsDisplayOrientation()
        {
            VideoInfo v = FfprobeParser.ParseFlat(Fixture.Read("ffprobe_rotated90_flat.txt"));
            Assert.Equal(90, v.Rotation);
            Assert.Equal(768, v.Width);       // ffmpeg 會先自動旋轉，後續濾鏡看到的是旋轉後尺寸
            Assert.Equal(1024, v.Height);
        }

        [Test]
        public void OddSizeFlag()
        {
            string odd = "streams.stream.0.index=0\nstreams.stream.0.codec_name=\"h264\"\nstreams.stream.0.codec_type=\"video\"\n" +
                         "streams.stream.0.width=1023\nstreams.stream.0.height=767\nformat.duration=\"3.000000\"\n";
            VideoInfo v = FfprobeParser.ParseFlat(odd);
            Assert.True(v.IsOddSize);
            Assert.Equal(1023, v.Width);
        }

        [Test]
        public void RotateTagMinus90Swaps()
        {
            string s = "streams.stream.0.codec_type=\"video\"\nstreams.stream.0.codec_name=\"h264\"\nstreams.stream.0.width=1920\n" +
                       "streams.stream.0.height=1080\nstreams.stream.0.tags.rotate=\"270\"\nformat.duration=\"5.0\"\n";
            VideoInfo v = FfprobeParser.ParseFlat(s);
            Assert.Equal(1080, v.Width);
            Assert.Equal(1920, v.Height);
        }

        [Test]
        public void WebmWithoutAudio()
        {
            VideoInfo v = FfprobeParser.ParseFlat(Fixture.Read("ffprobe_noaudio_flat.txt"));
            Assert.Equal("vp9", v.VideoCodec);
            Assert.Near(2.0, v.DurationSeconds, 0.001);
        }

        [Test]
        public void DurationFallsBackToStreamDuration()
        {
            string s = "streams.stream.0.codec_type=\"video\"\nstreams.stream.0.codec_name=\"vp9\"\nstreams.stream.0.width=640\n" +
                       "streams.stream.0.height=360\nstreams.stream.0.duration=\"12.5\"\nformat.duration=\"N/A\"\n";
            Assert.Near(12.5, FfprobeParser.ParseFlat(s).DurationSeconds, 0.001);
        }

        [Test]
        public void NoVideoStream()
        {
            string s = "streams.stream.0.codec_type=\"audio\"\nstreams.stream.0.codec_name=\"aac\"\nformat.duration=\"5.0\"\n";
            Assert.False(FfprobeParser.ParseFlat(s).HasVideo);
        }

        [Test]
        public void GarbageIsNotVideo()
        {
            VideoInfo v = FfprobeParser.ParseFlat("this is not ffprobe output");
            Assert.False(v.HasVideo);
            Assert.Near(0, v.DurationSeconds, 0.0001);
        }

        [Test]
        public void AudioCodecList()
        {
            Assert.SequenceEqual(new[] { "aac" }, FfprobeParser.ParseAudioCodecs(Fixture.Read("ffprobe_audio_aac.txt")));
            Assert.SequenceEqual(new[] { "aac", "opus" }, FfprobeParser.ParseAudioCodecs(Fixture.Read("ffprobe_audio_aac_opus.txt")));
            Assert.Equal(0, FfprobeParser.ParseAudioCodecs("").Count);
            Assert.SequenceEqual(new[] { "aac" }, FfprobeParser.ParseAudioCodecs("\r\naac\r\n\r\n"));
        }
    }

    public class AudioPolicyTests
    {
        [Test]
        public void Decisions()
        {
            Assert.Equal(AudioMode.None, AudioPolicy.Decide(new string[0]));
            Assert.Equal(AudioMode.Copy, AudioPolicy.Decide(new[] { "aac" }));
            Assert.Equal(AudioMode.Copy, AudioPolicy.Decide(new[] { "aac", "mp3", "ac3", "eac3", "alac" }));
            Assert.Equal(AudioMode.Copy, AudioPolicy.Decide(new[] { "AAC" }));
            Assert.Equal(AudioMode.Aac, AudioPolicy.Decide(new[] { "aac", "opus" }));
            Assert.Equal(AudioMode.Aac, AudioPolicy.Decide(new[] { "vorbis" }));
            Assert.Equal(AudioMode.Aac, AudioPolicy.Decide(new[] { "flac" }));
            Assert.Equal(AudioMode.Aac, AudioPolicy.Decide(new[] { "pcm_s16le" }));
        }
    }

    public class FfmpegSelfCheckTests
    {
        [Test]
        public void ParsesVersionFromRealOutput()
        {
            Assert.Equal("6.1.1-3ubuntu5", FfmpegSelfCheck.ParseVersion(Fixture.Read("ffmpeg_version.txt")));
        }

        [Test]
        public void ParsesGyanVersion()
        {
            Assert.Equal("8.1.2-essentials_build-www.gyan.dev",
                FfmpegSelfCheck.ParseVersion("ffmpeg version 8.1.2-essentials_build-www.gyan.dev Copyright (c) 2000-2026 the FFmpeg developers\nbuilt with gcc"));
            Assert.Null(FfmpegSelfCheck.ParseVersion("nonsense"));
        }

        [Test]
        public void DetectsSubtitlesFilter()
        {
            Assert.True(FfmpegSelfCheck.HasSubtitlesFilter(Fixture.Read("ffmpeg_filters.txt")));
            // ffmpeg 8.1+/9.x -filters flags column is 2 chars (was 3); real gyan 9.0.2 line:
            Assert.True(FfmpegSelfCheck.HasSubtitlesFilter(" .. subtitles         V->V       Render text subtitles onto input video using the libass library.\n"));
            Assert.False(FfmpegSelfCheck.HasSubtitlesFilter(" ... ass               V->V       Render ASS subtitles\n ... scale  V->V  x\n"));
        }
    }

    // §8.2 / §8.4 / §8.5 指令組裝
    public class FfmpegCommandTests
    {
        private const string Video = @"D:\影片\v.mp4";
        private const string Partial = @"D:\影片\v_含字幕.partial.mp4";

        private static BurnPlan Plan()
        {
            return new BurnPlan
            {
                VideoPath = Video,
                OutputPartialPath = Partial,
                Audio = AudioMode.Copy,
                Quality = Quality.Balanced,
                Hw = HwEncoder.None
            };
        }

        private static string Line(BurnPlan p)
        {
            return string.Join(" ", FfmpegCommand.BuildBurnArgs(p));
        }

        [Test]
        public void BalancedAssAudioCopy()
        {
            Assert.Equal(
                @"-hide_banner -nostdin -y -i D:\影片\v.mp4 -vf subtitles=subs.ass -map 0:v:0 -map 0:a? " +
                @"-c:v libx264 -preset veryfast -crf 20 -pix_fmt yuv420p -c:a copy -movflags +faststart " +
                @"-progress pipe:1 -nostats D:\影片\v_含字幕.partial.mp4",
                Line(Plan()));
        }

        [Test]
        public void QualityPresets()
        {
            BurnPlan p = Plan();
            p.Quality = Quality.Best;
            Assert.Contains(Line(p), "-c:v libx264 -preset medium -crf 19 ");
            p.Quality = Quality.Fast;
            Assert.Contains(Line(p), "-c:v libx264 -preset superfast -crf 22 ");
        }

        [Test]
        public void OddSizeScalesBeforeSubtitles()
        {
            BurnPlan p = Plan();
            p.OddSize = true;
            Assert.Contains(Line(p), "-vf scale=trunc(iw/2)*2:trunc(ih/2)*2,subtitles=subs.ass -map");
        }

        [Test]
        public void FontOverrideOnlyOverridesFontName()
        {
            BurnPlan p = Plan();
            p.FontOverride = "Microsoft JhengHei";
            Assert.Contains(Line(p), "-vf subtitles=subs.ass:force_style='FontName=Microsoft JhengHei' -map");
            p.OddSize = true;
            Assert.Contains(Line(p), "-vf scale=trunc(iw/2)*2:trunc(ih/2)*2,subtitles=subs.ass:force_style='FontName=Microsoft JhengHei' -map");
        }

        [Test]
        public void AudioVariants()
        {
            BurnPlan p = Plan();
            p.Audio = AudioMode.Aac;
            Assert.Contains(Line(p), "-pix_fmt yuv420p -c:a aac -b:a 192k -movflags");
            p.Audio = AudioMode.None;
            Assert.DoesNotContain(Line(p), "-c:a");
            Assert.Contains(Line(p), "-pix_fmt yuv420p -movflags +faststart");
        }

        [Test]
        public void HardwareEncoders()
        {
            BurnPlan p = Plan();
            p.Hw = HwEncoder.Nvenc;
            Assert.Contains(Line(p), "-c:v h264_nvenc -preset p5 -tune hq -rc vbr -cq 23 -b:v 0 -pix_fmt yuv420p");
            p.Quality = Quality.Best;
            Assert.Contains(Line(p), "-c:v h264_nvenc -preset p6 -tune hq -rc vbr -cq 20 -b:v 0 ");
            p.Quality = Quality.Fast;
            Assert.Contains(Line(p), "-c:v h264_nvenc -preset p4 -tune hq -rc vbr -cq 26 -b:v 0 ");

            p.Quality = Quality.Balanced;
            p.Hw = HwEncoder.Qsv;
            Assert.Contains(Line(p), "-c:v h264_qsv -preset medium -global_quality 23 -pix_fmt yuv420p");
            p.Quality = Quality.Best;
            Assert.Contains(Line(p), "-global_quality 20 ");
            p.Quality = Quality.Fast;
            Assert.Contains(Line(p), "-global_quality 26 ");

            p.Quality = Quality.Balanced;
            p.Hw = HwEncoder.Amf;
            Assert.Contains(Line(p), "-c:v h264_amf -rc cqp -qp_i 23 -qp_p 23 -pix_fmt yuv420p");
            p.Quality = Quality.Best;
            Assert.Contains(Line(p), "-qp_i 20 -qp_p 20 ");
        }

        [Test]
        public void PreviewSeeksAfterInputAndLimitsDuration()
        {
            BurnPlan p = Plan();
            p.OutputPartialPath = @"D:\影片\v_預覽10秒.partial.mp4";
            p.PreviewStartSeconds = 12.5;
            p.PreviewDurationSeconds = 10;
            Assert.True(p.IsPreview);
            // -ss 在 -i 之後（輸出端）：在 -i 之前會讓 subtitles 濾鏡的時間軸偏移，預覽完全看不到字幕（Task 2 實測）
            Assert.Equal(
                @"-hide_banner -nostdin -y -i D:\影片\v.mp4 -ss 12.5 -vf subtitles=subs.ass -map 0:v:0 -map 0:a? " +
                @"-c:v libx264 -preset veryfast -crf 20 -pix_fmt yuv420p -c:a copy -movflags +faststart " +
                @"-progress pipe:1 -nostats -t 10 D:\影片\v_預覽10秒.partial.mp4",
                Line(p));
        }

        // 刻意偏離 spec v1.2 §8.5 的字面寫法（-ss 在 -i 之前）：實測 -i 之前的 -ss 會讓 subtitles 濾鏡的時間軸偏移，
        // 預覽看不到字幕。正確性優先（§1.2「預覽與全燒一致」）。這個測試防止日後有人「照舊 spec 修正」而改回錯誤行為。
        [Test]
        public void PreviewSeekMustFollowTheInputNeverPrecedeIt()
        {
            BurnPlan p = Plan();
            p.PreviewStartSeconds = 12.5;
            p.PreviewDurationSeconds = 10;
            List<string> args = FfmpegCommand.BuildBurnArgs(p);
            int input = args.IndexOf("-i");
            int seek = args.IndexOf("-ss");
            Assert.True(input >= 0, "沒有 -i");
            Assert.True(seek >= 0, "預覽沒有 -ss");
            Assert.True(seek > input, "-ss 必須在 -i 之後（輸出端定位），不得改到 -i 之前");
            Assert.Equal(1, args.Count(a => a == "-ss"));
            Assert.Equal(Video, args[input + 1]);
            Assert.Equal("-ss", args[input + 2]);       // 緊接在輸入檔之後
            Assert.True(args.IndexOf("-vf") > seek, "-ss 應在 -vf 之前（仍屬輸出選項）");
        }

        [Test]
        public void FullBurnHasNoSeekAtAll()
        {
            Assert.False(FfmpegCommand.BuildBurnArgs(Plan()).Contains("-ss"));
        }

        [Test]
        public void PreviewEqualsFullBurnExceptSeekDurationAndOutput()
        {
            // §8.5 / §14.2：預覽與正式燒入共用同一個組裝函式，只差 -ss / -t / 輸出名
            foreach (HwEncoder hw in new[] { HwEncoder.None, HwEncoder.Nvenc, HwEncoder.Qsv, HwEncoder.Amf })
            {
                foreach (AudioMode audio in new[] { AudioMode.None, AudioMode.Copy, AudioMode.Aac })
                {
                    BurnPlan full = Plan();
                    full.Hw = hw;
                    full.Audio = audio;
                    full.OddSize = true;
                    full.FontOverride = "Microsoft JhengHei";
                    full.Quality = Quality.Best;

                    BurnPlan prev = Plan();
                    prev.Hw = hw;
                    prev.Audio = audio;
                    prev.OddSize = true;
                    prev.FontOverride = "Microsoft JhengHei";
                    prev.Quality = Quality.Best;
                    prev.OutputPartialPath = @"D:\影片\v_預覽10秒.partial.mp4";
                    prev.PreviewStartSeconds = 3.25;
                    prev.PreviewDurationSeconds = 10;

                    List<string> a = FfmpegCommand.BuildBurnArgs(full);
                    List<string> b = FfmpegCommand.BuildBurnArgs(prev);
                    b.RemoveAt(b.Count - 1);                       // 輸出名
                    a.RemoveAt(a.Count - 1);
                    int ss = b.IndexOf("-ss");
                    b.RemoveRange(ss, 2);
                    int t = b.IndexOf("-t");
                    b.RemoveRange(t, 2);
                    Assert.SequenceEqual(a, b, hw + "/" + audio);
                }
            }
        }

        [Test]
        public void ShortPreviewDurationIsFormattedInvariant()
        {
            BurnPlan p = Plan();
            p.PreviewStartSeconds = 0;
            p.PreviewDurationSeconds = 4.5;
            string line = Line(p);
            Assert.Contains(line, "-ss 0 ");
            Assert.Contains(line, "-nostats -t 4.5 ");
        }

        [Test]
        public void HardwareProbeArguments()
        {
            Assert.Equal("-hide_banner -f lavfi -i nullsrc=s=320x240:d=0.1 -c:v h264_nvenc -f null -",
                string.Join(" ", FfmpegCommand.HwProbeArgs(HwEncoder.Nvenc)));
            Assert.Equal("h264_qsv", FfmpegCommand.EncoderName(HwEncoder.Qsv));
            Assert.Equal("h264_amf", FfmpegCommand.EncoderName(HwEncoder.Amf));
        }

        [Test]
        public void ProbeAndSelfCheckArguments()
        {
            Assert.Equal("-v error -show_entries format=duration:stream=index,codec_type,codec_name,width,height,duration:stream_tags=rotate:stream_side_data=rotation -of flat",
                string.Join(" ", FfmpegCommand.VideoProbeArgs(null)));
            Assert.Equal("-v error -select_streams a -show_entries stream=codec_name -of csv=p=0",
                string.Join(" ", FfmpegCommand.AudioProbeArgs(null)));
        }
    }

    public class ProgressTests
    {
        [Test]
        public void ParsesRealProgressOutput()
        {
            var parser = new ProgressParser();
            var snaps = new List<ProgressSnapshot>();
            foreach (string line in Fixture.Read("ffmpeg_progress.txt").Split('\n'))
            {
                ProgressSnapshot s = parser.Feed(line);
                if (s != null) snaps.Add(s);
            }
            Assert.Equal(3, snaps.Count);
            Assert.Near(0.065125, snaps[0].OutTimeSeconds, 1e-6);
            Assert.Near(0.215, snaps[0].Speed, 1e-6);
            Assert.False(snaps[0].IsEnd);
            Assert.Near(5.103855, snaps[1].OutTimeSeconds, 1e-6);
            Assert.Near(6.35, snaps[1].Speed, 1e-6);
            Assert.Near(9.980045, snaps[2].OutTimeSeconds, 1e-6);
            Assert.True(snaps[2].IsEnd);
        }

        [Test]
        public void SpeedNotAvailableIsNaN()
        {
            var parser = new ProgressParser();
            parser.Feed("out_time_us=1000000");
            parser.Feed("speed=N/A");
            ProgressSnapshot s = parser.Feed("progress=continue");
            Assert.Near(1.0, s.OutTimeSeconds, 1e-9);
            Assert.True(double.IsNaN(s.Speed));
        }

        [Test]
        public void OutTimeNotAvailableKeepsZero()
        {
            var parser = new ProgressParser();
            parser.Feed("out_time_us=N/A");
            ProgressSnapshot s = parser.Feed("progress=continue");
            Assert.Near(0.0, s.OutTimeSeconds, 1e-9);
        }

        [Test]
        public void FallsBackToOutTimeText()
        {
            var parser = new ProgressParser();
            parser.Feed("out_time=00:01:02.500000");
            ProgressSnapshot s = parser.Feed("progress=continue");
            Assert.Near(62.5, s.OutTimeSeconds, 1e-6);
        }

        [Test]
        public void BlocksDoNotLeakIntoEachOther()
        {
            var parser = new ProgressParser();
            parser.Feed("out_time_us=5000000");
            parser.Feed("speed=2.0x");
            parser.Feed("progress=continue");
            parser.Feed("out_time_us=N/A");
            ProgressSnapshot s = parser.Feed("progress=continue");
            Assert.Near(0.0, s.OutTimeSeconds, 1e-9);
            Assert.True(double.IsNaN(s.Speed));
        }

        [Test]
        public void IgnoresBlankAndUnknownLines()
        {
            var parser = new ProgressParser();
            Assert.Null(parser.Feed(""));
            Assert.Null(parser.Feed("frame=10"));
            Assert.Null(parser.Feed(null));
        }

        [Test]
        public void PercentIsCappedUntilFinished()
        {
            Assert.Near(50.0, ProgressMath.Percent(30, 60, false), 1e-9);
            Assert.Near(99.9, ProgressMath.Percent(60, 60, false), 1e-9);
            Assert.Near(99.9, ProgressMath.Percent(61, 60, false), 1e-9);
            Assert.Near(100.0, ProgressMath.Percent(60, 60, true), 1e-9);
            Assert.Near(0.0, ProgressMath.Percent(5, 0, false), 1e-9);
            Assert.Near(0.0, ProgressMath.Percent(-1, 60, false), 1e-9);
        }

        [Test]
        public void EtaNeedsTwoPercent()
        {
            Assert.Near(10.0, ProgressMath.EtaSeconds(10, 50).Value, 1e-9);
            Assert.Null(ProgressMath.EtaSeconds(10, 1.9));
            Assert.Near(10 * 0.98 / 0.02, ProgressMath.EtaSeconds(10, 2.0).Value, 1e-9);
        }

        [Test]
        public void MovingAverageWindow()
        {
            var avg = new MovingAverage(3);
            Assert.Near(10, avg.Add(10), 1e-9);
            Assert.Near(15, avg.Add(20), 1e-9);
            Assert.Near(20, avg.Add(30), 1e-9);
            Assert.Near(30, avg.Add(40), 1e-9);       // (20+30+40)/3
        }

        [Test]
        public void TailBufferKeepsLastChars()
        {
            var buf = new TailBuffer(10);
            buf.Append("0123456789");
            buf.Append("ABC");
            Assert.Equal("3456789ABC", buf.ToString());
        }

        [Test]
        public void WatchdogStallsAfter120Seconds()
        {
            DateTime now = new DateTime(2026, 1, 1, 0, 10, 0, DateTimeKind.Utc);
            Assert.False(Watchdog.IsStalled(now.AddSeconds(-119), now));
            Assert.True(Watchdog.IsStalled(now.AddSeconds(-120), now));
        }
    }
}
