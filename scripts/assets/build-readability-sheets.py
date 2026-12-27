#!/usr/bin/env python3
"""Issue #11: color/ のスクリーンショットからグレースケール版とコンタクトシートを作る（Pillow）。

使い方: python3 scripts/assets/build-readability-sheets.py art/readability
出力はすべて引数のフォルダ（art/readability/）の中だけ。
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ISLANDS = ["astral_sanctuary", "ferro_cogs", "spore_veins", "classic_mediterranean"]
VIEWS = ["desktop", "mobile"]
BG = (24, 24, 28)
FG = (235, 235, 235)


def font(size):
    for p in ["/System/Library/Fonts/ヒラギノ角ゴシック W4.ttc", "/System/Library/Fonts/Hiragino Sans GB.ttc",
              "/System/Library/Fonts/Supplemental/Arial Unicode.ttf", "/System/Library/Fonts/Helvetica.ttc"]:
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            continue
    return ImageFont.load_default()


def fit(img, box_w, box_h):
    s = min(box_w / img.width, box_h / img.height)
    return img.resize((max(1, round(img.width * s)), max(1, round(img.height * s))), Image.LANCZOS)


def grid(rows, cols_labels, row_labels, cell_w, cell_h, title):
    """rows[r][c] = Image。左に行ラベル、上に列ラベル。"""
    f, ft = font(18), font(24)
    left, top, pad = 250, 70, 12
    W = left + len(cols_labels) * (cell_w + pad) + pad
    H = top + 34 + len(rows) * (cell_h + pad) + pad
    sheet = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(sheet)
    d.text((pad, 14), title, font=ft, fill=FG)
    for c, lab in enumerate(cols_labels):
        d.text((left + pad + c * (cell_w + pad), top), lab, font=f, fill=FG)
    for r, row in enumerate(rows):
        y = top + 34 + pad + r * (cell_h + pad) - pad
        d.text((pad, y + cell_h // 2 - 10), row_labels[r], font=f, fill=FG)
        for c, im in enumerate(row):
            im = fit(im.convert("RGB"), cell_w, cell_h)
            sheet.paste(im, (left + pad + c * (cell_w + pad) + (cell_w - im.width) // 2, y + (cell_h - im.height) // 2))
    return sheet


def main(out):
    out = Path(out)
    (out / "gray").mkdir(parents=True, exist_ok=True)
    color, gray = {}, {}
    for i in ISLANDS:
        for v in VIEWS:
            src = out / "color" / f"{i}-{v}.png"
            im = Image.open(src).convert("RGB")
            g = im.convert("L")
            g.save(out / "gray" / f"{i}-{v}.png", optimize=True)
            color[(i, v)], gray[(i, v)] = im, g.convert("RGB")
    # desktop: 4島(行) × カラー/グレー(列)
    grid([[color[(i, "desktop")], gray[(i, "desktop")]] for i in ISLANDS], ["カラー", "グレースケール"], ISLANDS,
         620, 388, "Desktop 1280x800  4島 × カラー/グレー").save(out / "contact-sheet-desktop.png", optimize=True)
    # mobile: 4島 × カラー/グレー(2列) を 1 行に
    grid([[color[(i, "mobile")], gray[(i, "mobile")]] for i in ISLANDS], ["カラー", "グレースケール"], ISLANDS,
         330, 714, "Mobile 390x844 (DSF2)  4島 × カラー/グレー").save(out / "contact-sheet-mobile.png", optimize=True)
    # all: 全16枚。行=島、列=desktop色/desktop灰/mobile色/mobile灰
    labels = ["Desktop カラー", "Desktop グレー", "Mobile カラー", "Mobile グレー"]
    rows = [[color[(i, "desktop")], gray[(i, "desktop")], color[(i, "mobile")], gray[(i, "mobile")]] for i in ISLANDS]
    grid(rows, labels, ISLANDS, 420, 262, "全16枚 俯瞰（4島 × 2画面幅 × カラー/グレー）").save(out / "contact-sheet-all.png", optimize=True)
    print("sheets written to", out)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "art/readability")
