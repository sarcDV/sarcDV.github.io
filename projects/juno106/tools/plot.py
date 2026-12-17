#!/usr/bin/env python3
"""Draws demo/verification.png from demo/verification.json.

Pure Pillow (matplotlib is not available in this environment). Each panel is a
self-contained plot with grid, ticks, legend and optional markers.
"""
import json
import math
import os

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "demo", "verification.json")
OUT = os.path.join(ROOT, "demo", "verification.png")

FONT_DIR = "/usr/share/fonts/truetype/dejavu"
F_BOLD = os.path.join(FONT_DIR, "DejaVuSans-Bold.ttf")
F_REG = os.path.join(FONT_DIR, "DejaVuSans.ttf")
F_MONO = os.path.join(FONT_DIR, "DejaVuSansMono.ttf")


def font(path, size):
    try:
        return ImageFont.truetype(path, size)
    except OSError:
        return ImageFont.load_default(size)


BG = (14, 16, 19)
PANEL = (23, 26, 31)
BORDER = (43, 48, 57)
GRID = (34, 39, 47)
INK = (231, 226, 212)
DIM = (150, 145, 133)
FAINT = (104, 100, 92)
GREEN = (123, 211, 137)
RED = (226, 80, 63)
AMBER = (255, 182, 72)

PAD_X = 26
PAD_TOP = 96
PAD_BOTTOM = 44
GAP = 22
COLS = 3
PW = 486
PH = 292
AX_L, AX_R, AX_T, AX_B = 54, 16, 46, 36


def fmt_tick(v):
    if v == 0:
        return "0"
    a = abs(v)
    if a >= 10000:
        return f"{v/1000:.0f}k"
    if a >= 1000:
        return f"{v/1000:.1f}k".replace(".0k", "k")
    if a >= 100:
        return f"{v:.0f}"
    if a >= 10:
        return f"{v:.0f}"
    if a >= 1:
        return f"{v:.1f}".rstrip("0").rstrip(".")
    return f"{v:.2f}".rstrip("0").rstrip(".")


def draw_dashed(draw, xy, fill, width=2, dash=7, gap=5):
    for (x0, y0), (x1, y1) in zip(xy, xy[1:]):
        dx, dy = x1 - x0, y1 - y0
        length = math.hypot(dx, dy)
        if length < 1e-6:
            continue
        ux, uy = dx / length, dy / length
        pos = 0.0
        while pos < length:
            end = min(pos + dash, length)
            draw.line([(x0 + ux * pos, y0 + uy * pos), (x0 + ux * end, y0 + uy * end)],
                      fill=fill, width=width)
            pos = end + gap


def reduce_points(pts, maxn=1500):
    if len(pts) <= maxn:
        return pts
    step = math.ceil(len(pts) / maxn)
    out = pts[::step]
    if out[-1] != pts[-1]:
        out.append(pts[-1])
    return out


def draw_panel(draw, x0, y0, panel, fonts):
    x1, y1 = x0 + PW, y0 + PH
    draw.rounded_rectangle([x0, y0, x1, y1], radius=8, fill=PANEL, outline=BORDER, width=1)

    title = panel.get("title", "")
    draw.text((x0 + 16, y0 + 14), title, font=fonts["title"], fill=INK)

    series = panel.get("series", [])
    xs = [p[0] for s in series for p in s["data"]]
    ys = [p[1] for s in series for p in s["data"]]
    if not xs:
        return

    logx = panel.get("logx", False)
    xmin = panel.get("xmin", min(xs))
    xmax = panel.get("xmax", max(xs))
    ymin = panel.get("ymin", min(ys))
    ymax = panel.get("ymax", max(ys))
    if xmax <= xmin:
        xmax = xmin + 1
    if ymax <= ymin:
        ymax = ymin + 1

    ax0, ay0 = x0 + AX_L, y0 + AX_T
    ax1, ay1 = x1 - AX_R, y1 - AX_B

    def px(xv):
        if logx:
            t = (math.log10(max(xv, 1e-9)) - math.log10(xmin)) / (math.log10(xmax) - math.log10(xmin))
        else:
            t = (xv - xmin) / (xmax - xmin)
        return max(ax0, min(ax1, ax0 + t * (ax1 - ax0)))

    def py(yv):
        t = (yv - ymin) / (ymax - ymin)
        return max(ay0, min(ay1, ay1 - t * (ay1 - ay0)))

    # grid + ticks
    for i in range(5):
        t = i / 4
        gx = ax0 + t * (ax1 - ax0)
        gy = ay0 + t * (ay1 - ay0)
        draw.line([gx, ay0, gx, ay1], fill=GRID)
        draw.line([ax0, gy, ax1, gy], fill=GRID)
        yv = ymax - t * (ymax - ymin)
        draw.text((ax0 - 8, gy - 5), fmt_tick(yv), font=fonts["tick"], fill=FAINT, anchor="ra")
        if logx:
            lv = math.log10(xmin) + t * (math.log10(xmax) - math.log10(xmin))
            xv = 10 ** lv
            if xv >= 1000:
                lab = f"{xv/1000:.0f}k"
            elif xv >= 10:
                lab = f"{xv:.0f}"
            else:
                lab = f"{xv:.1f}"
        else:
            xv = xmin + t * (xmax - xmin)
            lab = fmt_tick(xv)
        draw.text((gx, ay1 + 7), lab, font=fonts["tick"], fill=FAINT, anchor="ma")

    # axis border
    draw.rectangle([ax0, ay0, ax1, ay1], outline=(58, 63, 72), width=1)

    # vertical markers
    for vl in panel.get("vlines", []):
        vx = vl["x"]
        if vx < xmin or vx > xmax:
            continue
        x = px(vx)
        draw.line([x, ay0, x, ay1], fill=(90, 96, 108), width=1)
        if vl.get("label"):
            draw.text((x + 4, ay1 - 5), vl["label"], font=fonts["mark"], fill=(150, 156, 168), anchor="lb")

    # series
    for s in series:
        pts = reduce_points(s["data"])
        xy = [(px(p[0]), py(p[1])) for p in pts]
        col = tuple(s.get("color_rgb", (255, 255, 255)))
        if len(xy) > 1:
            if s.get("dash"):
                draw_dashed(draw, xy, col, width=2)
            else:
                draw.line(xy, fill=col, width=2, joint="curve")
        else:
            draw.point(xy, fill=col)

    # marks
    for m in panel.get("marks", []):
        if m["x"] < xmin or m["x"] > xmax:
            continue
        mx, my = px(m["x"]), py(m["y"])
        draw.ellipse([mx - 2, my - 2, mx + 2, my + 2], fill=AMBER)
        draw.text((mx + 4, my - 12), m.get("text", ""), font=fonts["mark"], fill=AMBER)

    # axis labels
    if panel.get("xlabel"):
        draw.text(((ax0 + ax1) / 2, y1 - 16), panel["xlabel"], font=fonts["axis"], fill=DIM, anchor="mm")
    if panel.get("ylabel"):
        draw.text((x0 + 14, y0 + 33), panel["ylabel"], font=fonts["axis"], fill=DIM)

    # legend: vertical list with a small backing plate (keeps gridlines from
    # showing through and copes with four entries in the narrow panels)
    if series:
        labels = [s.get("label", "") for s in series]
        tw = max(draw.textlength(lb, font=fonts["legend"]) for lb in labels)
        lw = tw + 40
        lh = len(series) * 14 + 8
        lx0 = ax1 - lw - 6
        ly0 = ay0 + 6
        draw.rounded_rectangle([lx0, ly0, lx0 + lw, ly0 + lh], radius=4,
                               fill=(27, 30, 36), outline=(48, 53, 62))
        for i, s in enumerate(series):
            yy = ly0 + 7 + i * 14
            draw.line([lx0 + 10, yy + 4, lx0 + 22, yy + 4],
                      fill=tuple(s.get("color_rgb", (255, 255, 255))), width=2)
            draw.text((lx0 + 26, yy - 2), labels[i], font=fonts["legend"], fill=(198, 192, 178))


def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def main():
    with open(DATA) as f:
        report = json.load(f)

    panels = report["panels"]
    for p in panels:
        for s in p.get("series", []):
            s["color_rgb"] = hex_rgb(s.get("color", "#ffffff"))

    rows = math.ceil(len(panels) / COLS)
    W = PAD_X * 2 + COLS * PW + (COLS - 1) * GAP
    H = PAD_TOP + rows * PH + (rows - 1) * GAP + PAD_BOTTOM

    img = Image.new("RGB", (W, H), BG)
    draw = ImageDraw.Draw(img)

    fonts = {
        "h1": font(F_BOLD, 26),
        "sub": font(F_REG, 12),
        "title": font(F_BOLD, 13),
        "tick": font(F_MONO, 9),
        "mark": font(F_REG, 9),
        "axis": font(F_REG, 10),
        "legend": font(F_REG, 9),
        "stat": font(F_BOLD, 13),
        "statl": font(F_REG, 11),
    }

    draw.text((PAD_X, 26), "JUNO-106  ·  DSP VERIFICATION", font=fonts["h1"], fill=INK)
    draw.text(
        (PAD_X, 60),
        f"{report['sampleRate']/1000:.0f} kHz  ·  {len(panels)} panels  ·  generated {report['generated'][:19].replace('T', ' ')} UTC",
        font=fonts["sub"], fill=DIM,
    )

    passed, total = report["passed"], len(report["metrics"])
    ok = report["failed"] == 0
    stat = f"{passed}/{total} measurements passed"
    tw = draw.textlength(stat, font=fonts["stat"])
    draw.rounded_rectangle([W - PAD_X - tw - 34, 24, W - PAD_X, 62], radius=19,
                           fill=(20, 38, 24) if ok else (44, 22, 20),
                           outline=(46, 92, 55) if ok else (110, 46, 40))
    draw.ellipse([W - PAD_X - tw - 24, 39, W - PAD_X - tw - 14, 49], fill=GREEN if ok else RED)
    draw.text((W - PAD_X - tw - 6, 35), stat, font=fonts["stat"], fill=GREEN if ok else RED)

    for i, panel in enumerate(panels):
        col = i % COLS
        row = i // COLS
        x0 = PAD_X + col * (PW + GAP)
        y0 = PAD_TOP + row * (PH + GAP)
        draw_panel(draw, x0, y0, panel, fonts)

    draw.text((PAD_X, H - 28), "JUNO-106 VIRTUAL ANALOG  ·  DCO · PWM · SUB · VCF · ADSR · LFO · BBD CHORUS · PORTAMENTO",
              font=fonts["sub"], fill=FAINT)
    draw.text((W - PAD_X, H - 28), "demo/audio/*.wav", font=fonts["tick"], fill=FAINT, anchor="ra")

    img.save(OUT)
    print(f"wrote {os.path.relpath(OUT, ROOT)} ({W}x{H})")


if __name__ == "__main__":
    main()
