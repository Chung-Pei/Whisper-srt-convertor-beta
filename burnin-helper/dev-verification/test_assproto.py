# -*- coding: utf-8 -*-
"""演算法原型的測試（先寫、先看它失敗）。預期值全部依 spec §9.3 / §9.5 / §9.6 手算，
不是由實作產出。通過後 export_golden.py 會把同一組案例輸出成 C# 測試用的黃金檔。"""
import unittest
import assproto as A

FMT = ("Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, "
       "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, "
       "Alignment, MarginL, MarginR, MarginV, Encoding")


def style(name="Default", size="24", primary="&H00FFFFFF", align="2", mv="86", font="Noto Sans TC"):
    return ("Style: %s,%s,%s,%s,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,%s,80,80,%s,1"
            % (name, font, size, primary, align, mv))


def make_ass(styles, events, play_res=("1280", "720"), nl="\n"):
    lines = ["[Script Info]", "ScriptType: v4.00+"]
    if play_res:
        lines += ["PlayResX: %s" % play_res[0], "PlayResY: %s" % play_res[1]]
    lines += ["", "[V4+ Styles]", FMT] + styles + ["", "[Events]",
              "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text"] + events
    return nl.join(lines) + nl


def dlg(text, st="Default"):
    return "Dialogue: 0,0:00:01.00,0:00:03.00,%s,,0,0,0,,%s" % (st, text)


YELLOW = "FFFF00"          # RGB 輸入
Y_TAG = r"{\c&H00FFFF&}"   # BBGGRR
W_TAG = r"{\c&HFFFFFF&}"


class Conversions(unittest.TestCase):
    def test_font_to_ui(self):
        self.assertEqual(A.font_to_ui(24, 720), 24)
        self.assertEqual(A.font_to_ui(36, 1080), 24)
        self.assertEqual(A.font_to_ui(25, 1080), 17)      # 16.67 → 17（spec 範例）
        self.assertEqual(A.font_to_ui(1, 1440), 1)        # 0.5 → 1（四捨五入，不是銀行家捨入）

    def test_ui_to_font(self):
        self.assertEqual(A.ui_to_font(28, 1080), 42)      # spec 範例
        self.assertEqual(A.ui_to_font(24, 720), 24)
        self.assertEqual(A.ui_to_font(1, 1440), 2)
        self.assertEqual(A.ui_to_font(1, 288), 1)         # 0.4 → 0 → 最小 1

    def test_margin(self):
        self.assertEqual(A.margin_to_ui(86, 720), 12)
        self.assertEqual(A.margin_to_ui(58, 720), 8)
        self.assertEqual(A.ui_to_margin(12, 720), 86)     # 86.4
        self.assertEqual(A.ui_to_margin(8, 720), 58)      # 57.6
        self.assertEqual(A.ui_to_margin(8, 1080), 86)     # 86.4
        self.assertEqual(A.ui_to_margin(0, 720), 0)

    def test_alignment_parse(self):
        self.assertEqual(A.parse_alignment("8"), 8)
        self.assertEqual(A.parse_alignment("0"), 2)
        self.assertEqual(A.parse_alignment("10"), 2)
        self.assertEqual(A.parse_alignment("abc"), 2)
        self.assertEqual(A.parse_alignment(""), 2)


class ParseAss(unittest.TestCase):
    def test_web_default_read(self):
        t = make_ass([style()], [dlg("你好")])
        i = A.parse_ass(t)
        self.assertTrue(i.readable)
        self.assertEqual((i.main_name, i.play_res_y), ("Default", 720))
        self.assertEqual((i.font_ui, i.alignment, i.distance_ui), (24, 2, 12))
        self.assertEqual(i.segment_count, 1)

    def test_web_yellow_28_8(self):
        t = make_ass([style(size="28", primary="&H0000FFFF", mv="58")], [dlg("x")])
        i = A.parse_ass(t)
        self.assertEqual((i.font_ui, i.alignment, i.distance_ui), (28, 2, 8))

    def test_playres_1080(self):
        i = A.parse_ass(make_ass([style(size="36", mv="129")], [dlg("x")], play_res=("1920", "1080")))
        self.assertEqual(i.font_ui, 24)
        self.assertEqual(i.distance_ui, 12)               # 129/1080 = 11.94 → 12

    def test_playres_missing_uses_288(self):
        i = A.parse_ass(make_ass([style(size="20", mv="36")], [dlg("x")], play_res=None))
        self.assertEqual(i.play_res_y, 288)
        self.assertEqual(i.font_ui, 50)                   # 20*720/288
        self.assertEqual(i.distance_ui, 13)               # 36/288*100 = 12.5 → 13

    def test_main_style_most_used(self):
        t = make_ass([style("Title", size="40"), style("Default")],
                     [dlg("a", "Default"), dlg("b", "Title"), dlg("c", "Default")])
        self.assertEqual(A.parse_ass(t).main_name, "Default")

    def test_main_style_tie_first_used_in_events(self):
        t = make_ass([style("Default"), style("Title", size="40")], [dlg("a", "Title"), dlg("b", "Default")])
        self.assertEqual(A.parse_ass(t).main_name, "Title")

    def test_main_style_no_dialogue_prefers_default(self):
        t = make_ass([style("Title", size="40"), style("Default")], [])
        self.assertEqual(A.parse_ass(t).main_name, "Default")

    def test_main_style_no_dialogue_no_default_takes_first(self):
        t = make_ass([style("Zed"), style("Alpha")], [])
        self.assertEqual(A.parse_ass(t).main_name, "Zed")

    def test_comment_not_counted(self):
        t = make_ass([style("Default"), style("Title", size="40")],
                     [dlg("a", "Default"), "Comment: 0,0:00:01.00,0:00:03.00,Title,,0,0,0,,x",
                      "Comment: 0,0:00:01.00,0:00:03.00,Title,,0,0,0,,y"])
        i = A.parse_ass(t)
        self.assertEqual(i.main_name, "Default")
        self.assertEqual(i.segment_count, 1)

    def test_style_format_in_other_order(self):
        fmt = "Format: Fontsize, Name, Alignment, MarginV, Fontname, PrimaryColour"
        t = "\n".join(["[Script Info]", "PlayResY: 720", "", "[V4+ Styles]", fmt,
                        "Style: 30,Default,8,20,Arial,&H00FFFFFF", "", "[Events]",
                        "Format: Start, End, Text, Style, Layer, Name, MarginL, MarginR, MarginV, Effect",
                        "Dialogue: 0:00:01.00,0:00:02.00,hi,Default,0,,0,0,0,"]) + "\n"
        i = A.parse_ass(t)
        self.assertTrue(i.readable)
        self.assertEqual((i.font_ui, i.alignment, i.distance_ui), (30, 8, 3))   # 20/720 = 2.78 → 3

    def test_broken_style_unreadable(self):
        t = make_ass(["Style: Default,Arial,24"], [dlg("x")])
        self.assertFalse(A.parse_ass(t).readable)

    def test_missing_styles_section_unreadable(self):
        self.assertFalse(A.parse_ass("[Script Info]\nPlayResY: 720\n\n[Events]\n").readable)

    def test_alignment_out_of_range_reads_as_2(self):
        i = A.parse_ass(make_ass([style(align="11")], [dlg("x")]))
        self.assertEqual(i.alignment, 2)


class AdjustAss(unittest.TestCase):
    def test_untouched_is_byte_identical(self):
        t = make_ass([style(size="25", mv="77")], [dlg("你好")], play_res=("1920", "1080"))
        self.assertEqual(A.adjust(t, A.parse_ass(t)), t)

    def test_untouched_crlf_identical(self):
        t = make_ass([style()], [dlg("a")], nl="\r\n")
        self.assertEqual(A.adjust(t, A.parse_ass(t)), t)

    def test_font_only_1080(self):
        t = make_ass([style(size="36", mv="129")], [dlg("a")], play_res=("1920", "1080"))
        out = A.adjust(t, A.parse_ass(t), font_ui=28)
        self.assertEqual(out, t.replace(",36,&H00FFFFFF", ",42,&H00FFFFFF"))   # Fontsize 36→42，其餘不動（MarginV 129 保留）

    def test_font_25_untouched_stays_25(self):
        t = make_ass([style(size="25")], [dlg("a")], play_res=("1920", "1080"))
        i = A.parse_ass(t)
        self.assertEqual(i.font_ui, 17)
        self.assertEqual(A.adjust(t, i), t)

    def test_alignment_only_keeps_marginv(self):
        t = make_ass([style(mv="77")], [dlg("a")])
        out = A.adjust(t, A.parse_ass(t), align=8)
        self.assertEqual(out, t.replace(",1,2,1,2,80,80,77,1", ",1,2,1,8,80,80,77,1"))

    def test_distance_only(self):
        t = make_ass([style()], [dlg("a")])
        out = A.adjust(t, A.parse_ass(t), dist_ui=20)
        self.assertEqual(out, t.replace(",2,80,80,86,1", ",2,80,80,144,1"))    # 20% × 720

    def test_all_three(self):
        t = make_ass([style()], [dlg("a")])
        out = A.adjust(t, A.parse_ass(t), font_ui=36, align=5, dist_ui=10)
        self.assertIn("Style: Default,Noto Sans TC,36,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,5,80,80,72,1", out)

    def test_multi_style_only_main_changes(self):
        t = make_ass([style("Default"), style("Title", size="40", align="8", mv="30")],
                     [dlg("a"), dlg("b"), dlg("c", "Title")])
        out = A.adjust(t, A.parse_ass(t), font_ui=30)
        self.assertEqual(out, t.replace("Style: Default,Noto Sans TC,24,", "Style: Default,Noto Sans TC,30,"))

    def test_crlf_preserved_when_editing(self):
        t = make_ass([style()], [dlg("a")], nl="\r\n")
        out = A.adjust(t, A.parse_ass(t), font_ui=30)
        self.assertEqual(out, t.replace(",24,&H00FFFFFF", ",30,&H00FFFFFF"))

    def test_unreadable_never_rewrites(self):
        t = make_ass(["Style: Default,Arial,24"], [dlg("x")])
        self.assertEqual(A.adjust(t, A.parse_ass(t), font_ui=40, align=8, dist_ui=5), t)


class Keyword(unittest.TestCase):
    def run_kw(self, text_field, kw="測試", style_name="Default", styles=None, extra_events=None, rgb=YELLOW):
        styles = styles or [style()]
        events = [dlg(text_field, style_name)] + (extra_events or [])
        t = make_ass(styles, events)
        out, m, n = A.colorize(t, kw, rgb)
        line = [l for l in out.split("\n") if l.startswith("Dialogue:")][0]
        return line.split(",", 9)[9], m, n, out

    def test_basic_two_hits(self):
        got, m, n, _ = self.run_kw("這是測試字幕，測試很重要")
        self.assertEqual(got, "這是" + Y_TAG + "測試" + W_TAG + "字幕，" + Y_TAG + "測試" + W_TAG + "很重要")
        self.assertEqual((m, n), (2, 1))

    def test_case_insensitive(self):
        got, m, n, _ = self.run_kw("Cat cat CAT", kw="cat")
        self.assertEqual(got, Y_TAG + "Cat" + W_TAG + " " + Y_TAG + "cat" + W_TAG + " " + Y_TAG + "CAT" + W_TAG)
        self.assertEqual((m, n), (3, 1))

    def test_fullwidth_not_matching_halfwidth(self):
        got, m, n, _ = self.run_kw("A a", kw="Ａ")
        self.assertEqual((got, m, n), ("A a", 0, 0))

    def test_inside_word(self):
        got, m, _, _ = self.run_kw("category", kw="cat")
        self.assertEqual(got, Y_TAG + "cat" + W_TAG + "egory")
        self.assertEqual(m, 1)

    def test_non_overlapping(self):
        got, m, _, _ = self.run_kw("aaa", kw="aa")
        self.assertEqual(got, Y_TAG + "aa" + W_TAG + "a")
        self.assertEqual(m, 1)

    def test_restore_previous_inline_color(self):
        got, _, _, _ = self.run_kw(r"{\c&H0000FF&}前面測試後面")
        self.assertEqual(got, r"{\c&H0000FF&}前面" + Y_TAG + "測試" + r"{\c&H0000FF&}" + "後面")

    def test_restore_after_reset_is_style_primary(self):
        got, _, _, _ = self.run_kw(r"{\c&H0000FF&}紅{\r}測試")
        self.assertEqual(got, r"{\c&H0000FF&}紅{\r}" + Y_TAG + "測試" + W_TAG)

    def test_short_1c_form_padded(self):
        got, _, _, _ = self.run_kw(r"{\1c&HFF&}測試")
        self.assertEqual(got, r"{\1c&HFF&}" + Y_TAG + "測試" + r"{\c&H0000FF&}")

    def test_bold_override_untouched(self):
        got, _, _, _ = self.run_kw(r"{\b1}粗體測試{\b0}後")
        self.assertEqual(got, r"{\b1}粗體" + Y_TAG + "測試" + W_TAG + r"{\b0}後")

    def test_override_block_content_not_matched(self):
        got, m, _, _ = self.run_kw(r"{\fnTest}Test", kw="Test")
        self.assertEqual(got, r"{\fnTest}" + Y_TAG + "Test" + W_TAG)
        self.assertEqual(m, 1)

    def test_newline_and_hard_space_break_matching(self):
        for sep in (r"\N", r"\n", r"\h"):
            got, m, n, _ = self.run_kw("測" + sep + "試")
            self.assertEqual((got, m, n), ("測" + sep + "試", 0, 0), sep)

    def test_separator_letters_are_not_text(self):
        # 分隔符 \N \n \h 的字母不屬於文字：關鍵字 N試／n試／h試 不能靠它們湊成
        for sep, kw in ((r"\N", "N試"), (r"\n", "n試"), (r"\h", "h試")):
            got, m, n, _ = self.run_kw("測" + sep + "試", kw=kw)
            self.assertEqual((got, m, n), ("測" + sep + "試", 0, 0), sep)

    def test_animation_color_followed_by_other_tag_ignored(self):
        got, _, _, _ = self.run_kw(r"{\t(0,500,\c&H0000FF&\fs50)}測試")
        self.assertEqual(got, r"{\t(0,500,\c&H0000FF&\fs50)}" + Y_TAG + "測試" + W_TAG)

    def test_match_on_each_side_of_newline(self):
        got, m, _, _ = self.run_kw(r"測試\N測試")
        self.assertEqual(got, Y_TAG + "測試" + W_TAG + r"\N" + Y_TAG + "測試" + W_TAG)
        self.assertEqual(m, 2)

    def test_escaped_braces_are_plain_text(self):
        got, m, _, _ = self.run_kw(r"\{測試\}")
        self.assertEqual(got, r"\{" + Y_TAG + "測試" + W_TAG + r"\}")
        self.assertEqual(m, 1)

    def test_drawing_mode_skipped(self):
        got, m, _, _ = self.run_kw(r"{\p1}m 0 0 l 10 10 測試{\p0}測試")
        self.assertEqual(got, r"{\p1}m 0 0 l 10 10 測試{\p0}" + Y_TAG + "測試" + W_TAG)
        self.assertEqual(m, 1)

    def test_commas_in_text_field(self):
        got, m, _, _ = self.run_kw("你好,測試,再見")
        self.assertEqual(got, "你好," + Y_TAG + "測試" + W_TAG + ",再見")
        self.assertEqual(m, 1)

    def test_comment_lines_untouched(self):
        _, m, n, out = self.run_kw("測試", extra_events=["Comment: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,測試"])
        self.assertEqual((m, n), (1, 1))
        self.assertIn("Comment: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,測試", out)

    def test_restore_uses_event_style_primary(self):
        styles = [style("Default"), style("Title", primary="&H0000FF00")]   # alpha 00, BB=00 GG=FF RR=00
        got, _, _, _ = self.run_kw("測試", style_name="Title", styles=styles)
        self.assertEqual(got, Y_TAG + "測試" + r"{\c&H00FF00&}")

    def test_alpha_of_style_ignored(self):
        styles = [style("Default", primary="&H80ABCDEF")]
        got, _, _, _ = self.run_kw("測試", styles=styles)
        self.assertEqual(got, Y_TAG + "測試" + r"{\c&HABCDEF&}")

    def test_animation_color_inside_parentheses_ignored(self):
        got, _, _, _ = self.run_kw(r"{\t(0,500,\c&H0000FF&)}測試")
        self.assertEqual(got, r"{\t(0,500,\c&H0000FF&)}" + Y_TAG + "測試" + W_TAG)

    def test_clip_tag_not_a_color(self):
        got, _, _, _ = self.run_kw(r"{\clip(0,0,10,10)}測試")
        self.assertEqual(got, r"{\clip(0,0,10,10)}" + Y_TAG + "測試" + W_TAG)

    def test_unknown_style_falls_back_to_main_then_white(self):
        got, _, _, _ = self.run_kw("測試", style_name="Nope")
        self.assertEqual(got, Y_TAG + "測試" + W_TAG)

    def test_segments_count_events_not_hits(self):
        t = make_ass([style()], [dlg("測試測試"), dlg("沒有"), dlg("測試")])
        _, m, n = A.colorize(t, "測試", YELLOW)
        self.assertEqual((m, n), (3, 2))

    def test_count_equals_applied(self):
        t = make_ass([style()], [dlg("測試a測試"), dlg(r"{\b1}測試{\b0}")])
        out, m, _ = A.colorize(t, "測試", YELLOW)
        self.assertEqual(out.count(Y_TAG), m)
        self.assertEqual(A.count_keyword(t, "測試"), (m, 2))

    def test_empty_keyword_is_noop(self):
        t = make_ass([style()], [dlg("測試")])
        self.assertEqual(A.colorize(t, "", YELLOW), (t, 0, 0))

    def test_everything_else_untouched(self):
        t = make_ass([style()], [dlg("沒有關鍵字")])
        self.assertEqual(A.colorize(t, "測試", YELLOW)[0], t)

    def test_no_events_section_returns_unchanged(self):
        t = "[Script Info]\nPlayResY: 720\n"
        self.assertEqual(A.colorize(t, "測試", YELLOW), (t, 0, 0))


class ValidateKeyword(unittest.TestCase):
    def test_statuses(self):
        self.assertEqual(A.validate_keyword("  測試  "), ("ok", "測試"))
        self.assertEqual(A.validate_keyword("   "), ("empty", ""))
        self.assertEqual(A.validate_keyword("a{b"), ("illegal", "a{b"))
        self.assertEqual(A.validate_keyword("a}b"), ("illegal", "a}b"))
        self.assertEqual(A.validate_keyword("a\\b"), ("illegal", "a\\b"))


SRT = ("1\n00:00:01,000 --> 00:00:03,456\n<i>Hello</i> {world}\n\n"
       "2\n01:02:03,005 --> 01:02:04,999\n<font color=\"red\">第一行</font>\n第二行\n")
HEADER = ("[Script Info]\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 720\nScaledBorderAndShadow: yes\n"
          "YCbCr Matrix: TV.709\n\n[V4+ Styles]\n" + FMT + "\n")


class SrtToAss(unittest.TestCase):
    EVENTS = ("\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
              "Dialogue: 0,0:00:01.00,0:00:03.46,Default,,0,0,0,,Hello \\{world\\}\n"
              "Dialogue: 0,1:02:03.01,1:02:05.00,Default,,0,0,0,,第一行\\N第二行\n")

    def test_defaults(self):
        out, skipped = A.srt_to_ass(SRT, "Noto Sans TC", 24, "FFFFFF", 2, 12)
        want = HEADER + ("Style: Default,Noto Sans TC,24,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,"
                         "0,0,0,0,100,100,0,0,1,2,1,2,80,80,86,1\n") + self.EVENTS
        self.assertEqual(out, want)
        self.assertEqual(skipped, 0)

    def test_top_center_yellow_substitute_font(self):
        out, _ = A.srt_to_ass(SRT, "Microsoft JhengHei", 30, "FFFF00", 8, 10)
        self.assertIn("Style: Default,Microsoft JhengHei,30,&H0000FFFF,&H000000FF,&H00000000,&H80000000,"
                      "0,0,0,0,100,100,0,0,1,2,1,8,80,80,72,1\n", out)

    def test_middle_row_margin_zero(self):
        out, _ = A.srt_to_ass(SRT, "Noto Sans TC", 24, "FFFFFF", 5, 12)
        self.assertIn(",1,2,1,5,80,80,0,1\n", out)

    def test_color_bgr_order(self):
        out, _ = A.srt_to_ass(SRT, "Noto Sans TC", 24, "1A2B3C", 2, 12)
        self.assertIn("Default,Noto Sans TC,24,&H003C2B1A,", out)

    def test_skips_bad_block_and_counts(self):
        bad = SRT + "\n3\nnot a time line\n壞掉\n"
        out, skipped = A.srt_to_ass(bad, "Noto Sans TC", 24, "FFFFFF", 2, 12)
        self.assertEqual(skipped, 1)
        self.assertEqual(out.count("Dialogue:"), 2)

    def test_all_bad_raises(self):
        with self.assertRaises(ValueError):
            A.srt_to_ass("hello\nworld\n", "Noto Sans TC", 24, "FFFFFF", 2, 12)

    def test_crlf_and_no_sequence_number(self):
        s = "00:00:01,000 --> 00:00:02,000\r\nA\r\nB\r\n\r\n00:00:03,000 --> 00:00:04,000\r\nC\r\n"
        out, skipped = A.srt_to_ass(s, "Noto Sans TC", 24, "FFFFFF", 2, 12)
        self.assertIn("Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,A\\NB\n", out)
        self.assertIn("Dialogue: 0,0:00:03.00,0:00:04.00,Default,,0,0,0,,C\n", out)
        self.assertEqual(skipped, 0)

    def test_dot_millisecond_separator_accepted(self):
        out, _ = A.srt_to_ass("1\n00:00:01.500 --> 00:00:02.000\nA\n", "Noto Sans TC", 24, "FFFFFF", 2, 12)
        self.assertIn("0:00:01.50,0:00:02.00", out)

    def test_colorize_on_generated_ass_restores_srt_color(self):
        out, _ = A.srt_to_ass("1\n00:00:01,000 --> 00:00:02,000\n測試\n", "Noto Sans TC", 24, "FF0000", 2, 12)
        res, m, n = A.colorize(out, "測試", YELLOW)
        self.assertIn(Y_TAG + "測試" + r"{\c&H0000FF&}", res)
        self.assertEqual((m, n), (1, 1))


class SrtBackslash(unittest.TestCase):
    """P1-04：SRT 原文的字面反斜線序列要原樣顯示（鏡像 C# SrtConverterTests；libass 實測見 render_check.py）。"""
    G = A.BACKSLASH_GUARD

    def dialogue(self, body):
        out, _ = A.srt_to_ass("1\n00:00:01,000 --> 00:00:02,000\n" + body + "\n", "Noto Sans TC", 24, "FFFFFF", 2, 12)
        d = [l for l in out.split("\n") if l.startswith("Dialogue:")][0]
        return d.split(",,0,0,0,,", 1)[1]

    def test_literal_backslash_n_is_not_a_line_break(self):
        self.assertEqual(self.dialogue(r"A\NB"), "A\\" + self.G + "NB")

    def test_lower_n_and_h(self):
        self.assertEqual(self.dialogue(r"A\nB"), "A\\" + self.G + "nB")
        self.assertEqual(self.dialogue(r"A\hB"), "A\\" + self.G + "hB")

    def test_braces(self):
        self.assertEqual(self.dialogue(r"a\{b"), "a\\" + self.G + "\\{b")
        self.assertEqual(self.dialogue(r"a\}b"), "a\\" + self.G + "\\}b")
        self.assertEqual(self.dialogue("{文字}"), "\\{文字\\}")

    def test_double_backslash_then_n(self):
        self.assertEqual(self.dialogue(r"x\\N"), "x\\" + self.G + "\\" + self.G + "N")

    def test_backslash_at_line_end_then_real_break(self):
        self.assertEqual(self.dialogue("C:\\\n下一行"), "C:\\" + self.G + "\\N下一行")

    def test_real_multiline_and_plain_text_untouched(self):
        self.assertEqual(self.dialogue("第一行\n第二行"), "第一行\\N第二行")
        self.assertEqual(self.dialogue("沒有反斜線 plain text"), "沒有反斜線 plain text")

    def test_no_control_code_left_in_generated_text(self):
        """產生的 Text 欄位：除了我們自己的 \\N 與 \\{ \\}，不得有任何反斜線後面直接接 N n h { }。"""
        import re
        for body in [r"A\NB", r"A\nB", r"A\hB", r"x\\N", "C:\\\n下一行", r"\{\}", "{a}\\N{b}"]:
            text = self.dialogue(body)
            stripped = text.replace("\\N", "").replace("\\{", "").replace("\\}", "")
            self.assertIsNone(re.search(r"\\[NnH{}h]", stripped), (body, text))

    def test_keyword_coloring_coexists(self):
        out, _ = A.srt_to_ass("1\n00:00:01,000 --> 00:00:02,000\nC:\\Windows \\N 測試\n", "Noto Sans TC", 24, "FFFFFF", 2, 12)
        res, m, n = A.colorize(out, "測試", YELLOW)
        self.assertEqual((m, n), (1, 1))
        self.assertIn("C:\\" + self.G + "Windows \\" + self.G + "N ", res)
        self.assertIn(Y_TAG + "測試" + r"{\c&HFFFFFF&}", res)


class Decode(unittest.TestCase):
    def test_utf8_bom_stripped(self):
        self.assertEqual(A.decode_subtitle(b"\xef\xbb\xbf" + "字幕".encode("utf-8")), "字幕")

    def test_utf8_without_bom(self):
        self.assertEqual(A.decode_subtitle("字幕".encode("utf-8")), "字幕")

    def test_big5_fallback(self):
        self.assertEqual(A.decode_subtitle("字幕測試".encode("big5")), "字幕測試")


class FirstEvent(unittest.TestCase):
    def test_first_dialogue_start_seconds_ass(self):
        t = make_ass([style()], ["Dialogue: 0,0:01:05.50,0:01:07.00,Default,,0,0,0,,b",
                                 "Dialogue: 0,0:00:03.25,0:00:04.00,Default,,0,0,0,,a"])
        self.assertAlmostEqual(A.first_event_start(t), 65.5)    # 檔案中第一個事件（非最早）

    def test_srt_first_cue(self):
        self.assertAlmostEqual(A.first_event_start_srt(SRT), 1.0)

    def test_none_when_unparseable(self):
        self.assertIsNone(A.first_event_start("nothing"))


if __name__ == "__main__":
    unittest.main(verbosity=1)
