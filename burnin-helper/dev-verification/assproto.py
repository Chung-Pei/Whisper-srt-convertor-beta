# -*- coding: utf-8 -*-
"""字幕演算法原型（spec §9.3 / §9.4 / §9.5 / §9.6）。
目的：在沒有 C# 編譯器的環境裡，用可執行的程式先驗證演算法與黃金測資，再一對一移植成 C#。
這份檔案不隨產品散布。"""
import math
import re

# ---------- §9.5 換算（四捨五入＝半進位，不是銀行家捨入） ----------


def _round(x):
    return int(math.floor(x + 0.5))


def font_to_ui(fontsize, play_res_y):
    return _round(fontsize * 720.0 / play_res_y)


def ui_to_font(ui, play_res_y):
    return max(1, _round(ui * play_res_y / 720.0))


def margin_to_ui(margin_v, play_res_y):
    return _round(margin_v / float(play_res_y) * 100)


def ui_to_margin(pct, play_res_y):
    return _round(pct / 100.0 * play_res_y)


def parse_alignment(s):
    try:
        v = int(str(s).strip())
    except ValueError:
        return 2
    return v if 1 <= v <= 9 else 2


# ---------- §9.4 編碼 ----------


def decode_subtitle(raw):
    if raw[:3] == b"\xef\xbb\xbf":
        return raw[3:].decode("utf-8")
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("cp950")


# ---------- ASS 解析 ----------


def _norm(name):
    name = name.strip()
    if name.startswith("*"):
        name = name[1:]
    return name.lower()


def _split_prefixed(line):
    """'Style: a,b,c' → (prefix 'Style: ', body 'a,b,c')；prefix 含冒號與其後空白。"""
    colon = line.index(":")
    j = colon + 1
    while j < len(line) and line[j] in " \t":
        j += 1
    return line[:j], line[j:]


def _color_bgr(field):
    m = re.fullmatch(r"&?H([0-9A-Fa-f]+)&?", field.strip(), re.I)
    if not m:
        return None
    return m.group(1)[-6:].zfill(6).upper()


def _to_float(s):
    try:
        return float(s.strip())
    except ValueError:
        return None


class AssInfo(object):
    pass


def parse_ass(text):
    info = AssInfo()
    info.lines = text.split("\n")
    info.play_res_y = 288
    info.styles = {}            # norm name -> dict(idx, prefix, fields, eol)
    info.style_order = []
    info.style_format = None
    info.events_format = None
    info.dialogue_idx = []      # (line index)
    info.segment_count = 0
    info.readable = False
    info.main_name = None
    info.main = None
    info.font_ui = info.alignment = info.distance_ui = None

    section = None
    first_use = {}
    counts = {}
    for idx, raw in enumerate(info.lines):
        eol = "\r" if raw.endswith("\r") else ""
        line = raw[:-1] if eol else raw
        s = line.strip()
        if s.startswith("[") and s.endswith("]"):
            section = s.lower()
            continue
        low = s.lower()
        if section == "[script info]":
            m = re.match(r"^\s*playresy\s*:\s*(\d+)\s*$", line, re.I)
            if m and int(m.group(1)) > 0:
                info.play_res_y = int(m.group(1))
        elif section == "[v4+ styles]":
            if low.startswith("format:"):
                info.style_format = [f.strip().lower() for f in _split_prefixed(line)[1].split(",")]
            elif low.startswith("style:") and info.style_format:
                prefix, body = _split_prefixed(line)
                n = len(info.style_format)
                fields = body.split(",", n - 1)
                ok = len(fields) == n
                name_i = info.style_format.index("name") if "name" in info.style_format else -1
                if name_i >= 0 and len(fields) > name_i:
                    key = _norm(fields[name_i])
                    if key not in info.styles:
                        info.styles[key] = dict(idx=idx, prefix=prefix, fields=fields if ok else None,
                                                eol=eol, display=fields[name_i].strip())
                        info.style_order.append(key)
        elif section == "[events]":
            if low.startswith("format:"):
                info.events_format = [f.strip().lower() for f in _split_prefixed(line)[1].split(",")]
            elif low.startswith("dialogue:") and info.events_format:
                info.segment_count += 1
                info.dialogue_idx.append(idx)
                n = len(info.events_format)
                fields = _split_prefixed(line)[1].split(",", n - 1)
                if "style" in info.events_format and len(fields) == n:
                    key = _norm(fields[info.events_format.index("style")])
                    if key in info.styles:
                        counts[key] = counts.get(key, 0) + 1
                        first_use.setdefault(key, len(first_use))

    # 主要樣式：最多 Dialogue；同票取在事件中先出現者；無 Dialogue → Default 否則第一個
    if counts:
        best = max(counts.values())
        info.main_name = min((k for k, v in counts.items() if v == best), key=lambda k: first_use[k])
    elif "default" in info.styles:
        info.main_name = "default"
    elif info.style_order:
        info.main_name = info.style_order[0]
    if info.main_name is None:
        return info
    info.main = info.styles[info.main_name]
    info.main_name = info.main["display"]      # 對外顯示原樣樣式名（內部以正規化鍵比對）
    f = info.main["fields"]
    fmt = info.style_format
    if f is None or not all(k in fmt for k in ("fontsize", "alignment", "marginv")):
        return info
    fs = _to_float(f[fmt.index("fontsize")])
    mv = _to_float(f[fmt.index("marginv")])
    if fs is None or mv is None:
        return info
    info.readable = True
    info.font_ui = font_to_ui(fs, info.play_res_y)
    info.alignment = parse_alignment(f[fmt.index("alignment")])
    info.distance_ui = margin_to_ui(mv, info.play_res_y)
    return info


def adjust(text, info, font_ui=None, align=None, dist_ui=None):
    if not info.readable or (font_ui is None and align is None and dist_ui is None):
        return text
    fmt = info.style_format
    fields = list(info.main["fields"])
    if font_ui is not None:
        fields[fmt.index("fontsize")] = str(ui_to_font(font_ui, info.play_res_y))
    if align is not None:
        fields[fmt.index("alignment")] = str(align)
    if dist_ui is not None:
        fields[fmt.index("marginv")] = str(ui_to_margin(dist_ui, info.play_res_y))
    lines = list(info.lines)
    lines[info.main["idx"]] = info.main["prefix"] + ",".join(fields) + info.main["eol"]
    return "\n".join(lines)


# ---------- §9.6 關鍵字 ----------


def validate_keyword(raw):
    kw = raw.strip()
    if kw == "":
        return ("empty", "")
    if any(c in kw for c in "{}\\"):
        return ("illegal", kw)
    return ("ok", kw)


def _rgb_to_bgr(rgb):
    rgb = rgb.upper()
    return rgb[4:6] + rgb[2:4] + rgb[0:2]


def _find_ci(hay, needle, start):
    h, n = hay.lower(), needle.lower()
    if len(h) != len(hay) or len(n) != len(needle):   # 罕見的大小寫會改長度的字元：退回精確比對
        return hay.find(needle, start)
    return h.find(n, start)


_COLOR_TAG = re.compile(r"1?c(?:&?H([0-9A-Fa-f]*)&?)?")
_P_TAG = re.compile(r"p(-?\d+)")


def _depth0_tags(content):
    tags, cur, depth = [], [], 0
    for ch in content:
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth = max(0, depth - 1)
        if ch == "\\" and depth == 0:
            tags.append("".join(cur))
            cur = []
            continue
        cur.append(ch)
    tags.append("".join(cur))
    return tags[1:]           # 第一段是第一個反斜線之前的文字（非標籤）


def _colorize_event_text(s, kw, kw_bgr, base):
    out, run = [], []
    state = {"cur": base, "drawing": False, "hits": 0}

    def flush():
        text = "".join(run)
        del run[:]
        if not text:
            return
        if state["drawing"]:
            out.append(text)
            return
        pos = 0
        while True:
            k = _find_ci(text, kw, pos)
            if k < 0:
                break
            out.append(text[pos:k])
            out.append("{\\c&H" + kw_bgr + "&}" + text[k:k + len(kw)] + "{\\c&H" + state["cur"] + "&}")
            pos = k + len(kw)
            state["hits"] += 1
        out.append(text[pos:])

    def apply_block(content):
        for t in _depth0_tags(content):
            m = _COLOR_TAG.fullmatch(t)
            if m:
                digits = m.group(1)
                state["cur"] = base if not digits else digits[-6:].zfill(6).upper()
            elif t.startswith("r"):
                state["cur"] = base
                state["drawing"] = False
            else:
                p = _P_TAG.fullmatch(t)
                if p:
                    state["drawing"] = int(p.group(1)) != 0

    i, n = 0, len(s)
    while i < n:
        c = s[i]
        if c == "\\" and i + 1 < n and s[i + 1] in "Nnh":
            flush()
            out.append(s[i:i + 2])
            i += 2
        elif c == "\\" and i + 1 < n and s[i + 1] in "{}":
            run.append(s[i:i + 2])
            i += 2
        elif c == "{":
            j = s.find("}", i + 1)
            if j < 0:
                run.append(c)
                i += 1
            else:
                flush()
                out.append(s[i:j + 1])
                apply_block(s[i + 1:j])
                i = j + 1
        else:
            run.append(c)
            i += 1
    flush()
    return "".join(out), state["hits"]


def colorize(text, keyword, rgb):
    status, kw = validate_keyword(keyword)
    if status != "ok":
        return text, 0, 0
    info = parse_ass(text)
    fmt = info.events_format
    if not fmt or "text" not in fmt or "style" not in fmt or fmt.index("text") != len(fmt) - 1:
        return text, 0, 0
    kw_bgr = _rgb_to_bgr(rgb)
    main_primary = None
    if info.main is not None and info.main["fields"] and info.style_format and "primarycolour" in info.style_format:
        main_primary = _color_bgr(info.main["fields"][info.style_format.index("primarycolour")])
    lines = list(info.lines)
    n_fields = len(fmt)
    matches = segments = 0
    for idx in info.dialogue_idx:
        raw = lines[idx]
        eol = "\r" if raw.endswith("\r") else ""
        line = raw[:-1] if eol else raw
        prefix, body = _split_prefixed(line)
        fields = body.split(",", n_fields - 1)
        if len(fields) != n_fields:
            continue
        base = None
        st = info.styles.get(_norm(fields[fmt.index("style")]))
        if st and st["fields"] and info.style_format and "primarycolour" in info.style_format:
            base = _color_bgr(st["fields"][info.style_format.index("primarycolour")])
        base = base or main_primary or "FFFFFF"
        new_text, hits = _colorize_event_text(fields[-1], kw, kw_bgr, base)
        if hits:
            fields[-1] = new_text
            lines[idx] = prefix + ",".join(fields) + eol
            matches += hits
            segments += 1
    return "\n".join(lines), matches, segments


def count_keyword(text, keyword):
    _, m, n = colorize(text, keyword, "FFFFFF")
    return m, n


# ---------- §9.3 SRT → ASS ----------

_TIME = re.compile(r"^\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})")
_TAGS = re.compile(r"</?(?:i|b|u|s|em|strong|font|span|strike)\b[^>]*>", re.I)

_ASS_HEADER = ("[Script Info]\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 720\nScaledBorderAndShadow: yes\n"
               "YCbCr Matrix: TV.709\n\n[V4+ Styles]\n"
               "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, "
               "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, "
               "Alignment, MarginL, MarginR, MarginV, Encoding\n")


def _ms(h, m, s, frac):
    return ((int(h) * 60 + int(m)) * 60 + int(s)) * 1000 + int(frac.ljust(3, "0"))


def _ass_time(ms):
    cs = (ms + 5) // 10
    return "%d:%02d:%02d.%02d" % (cs // 360000, (cs // 6000) % 60, (cs // 100) % 60, cs % 100)


def _parse_srt(srt_text):
    t = srt_text.replace("\r\n", "\n").replace("\r", "\n")
    cues, skipped = [], 0
    for block in re.split(r"\n\s*\n", t.strip("\n")):
        lines = [l.rstrip() for l in block.split("\n")]
        while lines and lines[0].strip() == "":
            lines.pop(0)
        if not lines:
            continue
        ti = 0 if _TIME.match(lines[0]) else (1 if len(lines) > 1 and lines[0].strip().isdigit() and _TIME.match(lines[1]) else -1)
        if ti < 0:
            skipped += 1
            continue
        g = _TIME.match(lines[ti]).groups()
        body = [l for l in lines[ti + 1:] if l.strip() != ""]
        if not body:
            continue
        cues.append((_ms(*g[0:4]), _ms(*g[4:8]), body))
    return cues, skipped


# U+2060 WORD JOINER：零寬、不換行。ASS 沒有字面反斜線的跳脫寫法；在每個字面反斜線後插一個，
# libass 就不會把後面的字元和它配成 \N \n \h \{ \} 控制碼（libass 實測見 render_check.py）
BACKSLASH_GUARD = "\u2060"


def srt_escape(line):
    """對應 C# SrtConverter.Escape：去 HTML 標籤 → 字面反斜線加隔離字元 → { } 跳脫。順序有意義。"""
    t = _TAGS.sub("", line)
    t = t.replace("\\", "\\" + BACKSLASH_GUARD)
    return t.replace("{", "\\{").replace("}", "\\}")


def srt_to_ass(srt_text, font, size, color_rgb, align, dist_pct):
    cues, skipped = _parse_srt(srt_text)
    if not cues:
        raise ValueError("字幕檔讀不懂，請確認是 SRT 格式")
    rgb = color_rgb.upper()
    primary = "&H00" + rgb[4:6] + rgb[2:4] + rgb[0:2]
    margin_v = 0 if align in (4, 5, 6) else ui_to_margin(dist_pct, 720)
    out = [_ASS_HEADER,
           "Style: Default,%s,%d,%s,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,%d,80,80,%d,1\n"
           % (font, size, primary, align, margin_v),
           "\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"]
    for start, end, body in cues:
        txt = "\\N".join(srt_escape(l) for l in body)
        out.append("Dialogue: 0,%s,%s,Default,,0,0,0,,%s\n" % (_ass_time(start), _ass_time(end), txt))
    return "".join(out), skipped


# ---------- §8.5 預覽起點 ----------


def _ass_seconds(s):
    m = re.match(r"^\s*(\d+):(\d{2}):(\d{2})[.](\d{1,2})\s*$", s)
    if not m:
        return None
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + int(m.group(3)) + int(m.group(4).ljust(2, "0")) / 100.0


def first_event_start(text):
    info = parse_ass(text)
    fmt = info.events_format
    if not fmt or "start" not in fmt or not info.dialogue_idx:
        return None
    line = info.lines[info.dialogue_idx[0]].rstrip("\r")
    fields = _split_prefixed(line)[1].split(",", len(fmt) - 1)
    if len(fields) != len(fmt):
        return None
    return _ass_seconds(fields[fmt.index("start")])


def first_event_start_srt(text):
    cues, _ = _parse_srt(text)
    return cues[0][0] / 1000.0 if cues else None
