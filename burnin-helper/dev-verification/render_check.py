# -*- coding: utf-8 -*-
"""用真實 ffmpeg/libass 渲染，驗證 assproto 產生的 ASS 在畫面上的效果（§9.5/§9.6/§14.2 的可量測部分）。
黑底影片 → 任何非黑像素都是字幕，可量測包圍盒與顏色。需要 ffmpeg、numpy、PIL、Noto Sans CJK TC。"""
import io
import os
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import assproto as A
from test_assproto import make_ass, style, dlg

FONT = "Noto Sans CJK TC"
results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(("PASS  " if ok else "FAIL  ") + name + ("  — " + detail if detail else ""))


def render(ass_text, w=1280, h=720, t=1.0):
    d = tempfile.mkdtemp()
    with open(os.path.join(d, "subs.ass"), "w", encoding="utf-8", newline="") as f:
        f.write(ass_text)
    out = subprocess.run(
        ["ffmpeg", "-v", "error", "-nostdin", "-f", "lavfi", "-i", "color=c=black:s=%dx%d:d=3:r=10" % (w, h),
         "-vf", "subtitles=subs.ass", "-ss", str(t), "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"],
        cwd=d, capture_output=True)
    if out.returncode != 0:
        raise RuntimeError(out.stderr.decode("utf-8", "replace"))
    return np.asarray(Image.open(io.BytesIO(out.stdout)).convert("RGB")).astype(int)


def bbox(img, thr=40):
    m = img.max(axis=2) > thr
    ys, xs = np.where(m)
    if len(ys) == 0:
        return None
    return xs.min(), ys.min(), xs.max(), ys.max()


def ass(size="24", align="2", mv="86", play=("1280", "720"), text="HELLO WORLD", primary="&H00FFFFFF"):
    ev = "Dialogue: 0,0:00:00.50,0:00:02.50,Default,,0,0,0,,%s" % text
    return make_ass([style(size=size, align=align, mv=mv, font=FONT, primary=primary)], [ev], play_res=play)


def height_ratio(img):
    b = bbox(img)
    return (b[3] - b[1] + 1) / float(img.shape[0])


# 1. 字高佔畫面高度比例：720p / 4:3 768 / PlayRes1080 換算 一致
base = render(ass())
r720 = height_ratio(base)
r43 = height_ratio(render(ass(), 1024, 768))
check("字高比例 720p vs 1024x768（§9.8 PlayRes 縮放，以高度為準）", abs(r720 - r43) / r720 < 0.06, "%.4f vs %.4f" % (r720, r43))

t1080 = ass(size="36", mv="129", play=("1920", "1080"))
info = A.parse_ass(t1080)
check("PlayResY=1080 Fontsize 36 → 介面字級 24", info.font_ui == 24)
r1080 = height_ratio(render(t1080, 1920, 1080))
check("未調整 PlayRes1080 的字高比例 = 720p 同介面值", abs(r720 - r1080) / r720 < 0.06, "%.4f vs %.4f" % (r720, r1080))

adj = A.adjust(t1080, info, font_ui=28)
check("調成 28 → 副本 Fontsize 42（spec 範例）", "Noto Sans CJK TC,42," in adj)
big = ass(size="60", mv="129", play=("1920", "1080"))          # 介面字級 40
bi = A.parse_ass(big)
check("PlayResY=1080 Fontsize 60 → 介面字級 40", bi.font_ui == 40)
rb = height_ratio(render(big, 1920, 1080))
rb48 = height_ratio(render(A.adjust(big, bi, font_ui=48), 1920, 1080))     # 副本 Fontsize 72
check("字級 40→48（Fontsize 60→72）字高比 ≈ 1.2", abs(rb48 / rb - 1.2) < 0.05, "%.3f" % (rb48 / rb))

# 2. 字級 24→36 變大約 1.5 倍
t = ass()
r36 = height_ratio(render(A.adjust(t, A.parse_ass(t), font_ui=36)))
check("字級 24→36 字高約 1.5 倍", abs(r36 / r720 - 1.5) < 0.08, "%.3f" % (r36 / r720))

# 3. 位置：底部/頂部/正中/左下
H = 720
b = bbox(base)
check("下置中 離底 12%：字幕底緣離畫面底部 ≈ 12%（容許字型度量 ±3%）", abs((H - 1 - b[3]) / H - 0.12) < 0.03, "%.3f" % ((H - 1 - b[3]) / H))
check("下置中：水平置中", abs((b[0] + b[2]) / 2 - 640) < 12)

t = ass()
top = bbox(render(A.adjust(t, A.parse_ass(t), align=8, dist_ui=10)))
check("上置中 離頂 10%：字幕頂緣 ≈ 10%（容許 ±3%）", abs(top[1] / H - 0.10) < 0.03, "%.3f" % (top[1] / H))
mid = bbox(render(A.adjust(t, A.parse_ass(t), align=5)))
check("正中央：垂直置中", abs((mid[1] + mid[3]) / 2 / H - 0.5) < 0.03)
ll = bbox(render(A.adjust(t, A.parse_ass(t), align=1)))
check("左下：靠左且左邊距維持原值 80/1280", abs(ll[0] / 1280 - 80 / 1280.0) < 0.012, "x0=%d" % ll[0])
dist = bbox(render(A.adjust(t, A.parse_ass(t), dist_ui=20)))
check("離底 12%→20%：字幕上移約 8%", abs((b[3] - dist[3]) / H - 0.08) < 0.015, "%.3f" % ((b[3] - dist[3]) / H))

# 4. 關鍵字上色：右半（WORLD）黃、左半（HELLO）白
tt = ass(size="60", text="HELLO WORLD")
col, m, n = A.colorize(tt, "world", "FFFF00")
img = render(col)
bb = bbox(img)
mid_x = (bb[0] + bb[2]) // 2
px = img.reshape(-1, 3)
yellow = (img[..., 0] > 200) & (img[..., 1] > 200) & (img[..., 2] < 80)
white = (img[..., 0] > 200) & (img[..., 1] > 200) & (img[..., 2] > 200)
ys, xs = np.where(yellow)
wy, wx = np.where(white)
check("關鍵字 WORLD（大小寫不同）計 1 處 1 段", (m, n) == (1, 1))
check("黃色像素只出現在右半邊（WORLD）", len(xs) > 200 and xs.min() > mid_x - 25, "yellow=%d minx=%d midx=%d" % (len(xs), xs.min() if len(xs) else -1, mid_x))
check("白色像素只出現在左半邊（HELLO）", len(wx) > 200 and wx.max() < mid_x + 25, "white=%d maxx=%d" % (len(wx), wx.max() if len(wx) else -1))

# 5. 還原色：原本是紅字，關鍵字黃，其後回到紅
red = ass(size="60", text="AAA BBB CCC", primary="&H000000FF")
col, _, _ = A.colorize(red, "BBB", "FFFF00")
img = render(col)
bb = bbox(img)
isy = (img[..., 0] > 200) & (img[..., 1] > 200) & (img[..., 2] < 80)
isr = (img[..., 0] > 200) & (img[..., 1] < 60) & (img[..., 2] < 60)
yx = np.where(isy)[1]
rx = np.where(isr)[1]
check("原色紅字：黃色在中間、紅色在兩側（還原色正確）",
      len(yx) > 100 and (rx < yx.min()).sum() > 100 and (rx > yx.max()).sum() > 100,
      "yellowX=[%d,%d] redLeft=%d redRight=%d" % (yx.min(), yx.max(), (rx < yx.min()).sum(), (rx > yx.max()).sum()))

# 6. SRT → ASS 實際可渲染，顏色/位置生效（上置中、青色）
srt = "1\n00:00:00,500 --> 00:00:02,500\nSRT TEST\n"
a, _ = A.srt_to_ass(srt, FONT, 60, "00FFFF", 8, 10)
img = render(a)
bb = bbox(img)
cy = (img[..., 0] < 80) & (img[..., 1] > 200) & (img[..., 2] > 200)
check("SRT 轉 ASS：上置中、青色字", bb[1] / H < 0.2 and cy.sum() > 200, "top=%.3f cyan=%d" % (bb[1] / H, cy.sum()))

# 7. 中文（含替代字型情境以外的一般情況）可渲染、無豆腐（粗略：有足夠像素）
zh = ass(text="醫學微生物免疫測試字幕")
check("中文字幕可渲染", bbox(render(zh)) is not None)

# 8. P1-04：SRT 字面反斜線序列要原樣顯示（不換行、不被當成控制碼）。
# 用等寬字型（每格同寬）：A\\NB 這 4 個字元的墨跡寬度必須等於參照 A\\xB（x 不是控制碼）；且只有 1 行。
import shutil
MONO = "DejaVu Sans Mono"


def srt_ass_mono(body):
    a, _ = A.srt_to_ass("1\n00:00:00,000 --> 00:00:03,000\n" + body + "\n", MONO, 60, "FFFFFF", 5, 0)
    return a


def text_rows(img, thr=60):
    rows = (img.max(axis=2) > thr).any(axis=1)
    return int(np.sum(rows[1:] & ~rows[:-1]) + (1 if rows[0] else 0))


def ink_width(img):
    b = bbox(img)
    return b[2] - b[0] + 1


ref_img = render(srt_ass_mono("A\\xB").replace("\\" + A.BACKSLASH_GUARD, "\\"), 1280, 360)    # 參照：沒有隔離字元、後面不是控制碼
ref_w = ink_width(ref_img)
for label, body in [("A\\NB", "A\\NB"), ("A\\nB", "A\\nB"), ("A\\hB", "A\\hB"), ("a\\{b", "a\\{b"), ("a\\}b", "a\\}b")]:
    img = render(srt_ass_mono(body), 1280, 360)
    check("SRT 字面 %s：單行、寬度同 4 個字元" % label, text_rows(img) == 1 and abs(ink_width(img) - ref_w) <= 1,
          "rows=%d width=%d ref=%d" % (text_rows(img), ink_width(img), ref_w))

# 對照組：沒有隔離字元的舊行為確實會換行（證明這個檢查抓得到問題）
old = srt_ass_mono("A\\NB").replace(A.BACKSLASH_GUARD, "")
check("對照：沒有隔離字元時 A\\NB 會被換成兩行（舊行為）", text_rows(render(old, 1280, 360)) == 2)

# 隔離字元本身不畫任何東西：6 種字型下，加或不加的畫面逐像素相同
for fnt in ["Noto Sans CJK TC", "Inter", "Roboto", "DejaVu Sans Mono", "Poppins", "Cardo"]:
    def one(guard):
        a, _ = A.srt_to_ass("1\n00:00:00,000 --> 00:00:03,000\nA\\xB\n", fnt, 60, "FFFFFF", 5, 0)
        return render(a if guard else a.replace(A.BACKSLASH_GUARD, ""), 1280, 360)
    check("隔離字元不可見、不佔寬度（%s）" % fnt, (one(True) == one(False)).all())

if shutil.which("tesseract"):
    import subprocess
    d = tempfile.mkdtemp()
    p_png = os.path.join(d, "x.png")
    Image.fromarray(render(srt_ass_mono("A\\NB"), 1280, 360).astype("uint8")).save(p_png)
    txt = subprocess.run(["tesseract", p_png, "-", "--psm", "7"], capture_output=True, text=True).stdout.strip()
    check("OCR 讀到 A\\NB", txt == "A\\NB", repr(txt))
else:
    print("SKIP  OCR 檢查（沒有 tesseract）")

print()
print("%d/%d 通過" % (sum(results), len(results)))
sys.exit(0 if all(results) else 1)
