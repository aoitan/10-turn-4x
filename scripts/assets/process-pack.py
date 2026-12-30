#!/usr/bin/env python3
"""
10ターン4X M14-WP8 決定論的アセット加工スクリプト。
art/<packId>/<slot>/image.png (および civ_mask.png) を読み込み、
public/assets/packs/<packId>/ へ配布用 PNG と pack.json を生成し、
art/<packId>/contact-sheet{,-gray}.png を生成する。
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parents[2]
ART_ROOT = ROOT / "art"
PACK_OUT_ROOT = ROOT / "public" / "assets" / "packs"

PACKS = {
    "astral_sanctuary": {
        "bg": (28, 60, 96, 255),
        "outline": False,
    },
    "ferro_cogs": {
        "bg": (38, 43, 51, 255),
        "outline": True,
    },
    "spore_veins": {
        "bg": (19, 42, 39, 255),
        "outline": True,
    },
}

REQUIRED_SLOTS = [
    ("terrain_plain", "terrain.plain", "terrain", 192, False),
    ("terrain_sea", "terrain.sea", "terrain", 192, False),
    ("terrain_mountain", "terrain.mountain", "terrain", 200, False),
    ("feature_forest", "feature.forest", "facility", 144, False),
    ("feature_hill", "feature.hill", "facility", 144, False),
    ("feature_ruins", "feature.ruins", "facility", 144, False),
    ("resource_slot_1", "resource.slot_1", "facility", 144, False),
    ("resource_slot_2", "resource.slot_2", "facility", 144, False),
    ("resource_slot_3", "resource.slot_3", "facility", 144, False),
    ("facility_economic", "facility.economic", "facility", 144, False),
    ("facility_science", "facility.science", "facility", 144, False),
    ("facility_defense", "facility.defense", "facility", 144, False),
    ("capital", "capital", "facility", 144, True),
    ("unit_default", "unit.default", "unit", 144, True),
    ("icon_island_badge", "icon.island_badge", "icon", 112, False),
]

CIV_RGB = {
    "A": (59, 130, 246),
    "B": (217, 72, 72),
}


def resize_max(im: Image.Image, max_side: int) -> Image.Image:
    w, h = im.size
    if max(w, h) <= max_side:
        return im
    scale = max_side / float(max(w, h))
    nw = max(1, int(round(w * scale)))
    nh = max(1, int(round(h * scale)))
    return im.resize((nw, nh), Image.Resampling.LANCZOS)


# --- 上面六角タイル（terrain_plain / terrain_sea）専用 ---
# 原本は 35° 俯瞰の浮島六角タイル（1024x1024）。上面は「縦に約 0.574 倍へ潰れた pointy-top 正六角形」で、
# 3島×2種とも頂点が (510,185) / (828,298) / (828,490) / (510,605) / (195,490) / (195,298) 付近に揃う。
# 台座・側面の金装飾・外枠の縁を避けるため、中心 (FACE_CX, FACE_CY) から FACE_INSET 倍へ内側へ縮めた領域だけを切り出し、
# 縦横を独立に拡縮して正六角形へ戻し（透視の補正）、同じ六角形でアルファマスクする。
FACE_CX, FACE_CY = 512.0, 395.0
FACE_HALF_W, FACE_HALF_H = 316.0, 210.0
FACE_INSET = 0.90
HEX_TILE_ASPECT = 2.0 / 3.0 ** 0.5  # pointy-top 正六角形の 高さ/幅
HEX_TILE_MAX_BYTES = 80 * 1024
HEX_TILE_WIDTHS = (192, 176, 160, 144)


def hex_mask(w: int, h: int, scale: int = 4) -> Image.Image:
    """w x h に内接する pointy-top 正六角形のアルファマスク（4x 超サンプリングで縁を滑らかにする）。"""
    big = Image.new("L", (w * scale, h * scale), 0)
    pts = [(0.5, 0.0), (1.0, 0.25), (1.0, 0.75), (0.5, 1.0), (0.0, 0.75), (0.0, 0.25)]
    ImageDraw.Draw(big).polygon([(x * w * scale, y * h * scale) for x, y in pts], fill=255)
    return big.resize((w, h), Image.Resampling.LANCZOS)


def make_hex_tile(raw: Image.Image, out_w: int) -> Image.Image:
    out_h = int(round(out_w * HEX_TILE_ASPECT))
    sx, sy = raw.width / 1024.0, raw.height / 1024.0
    hw, hh = FACE_HALF_W * FACE_INSET, FACE_HALF_H * FACE_INSET
    box = (
        (FACE_CX - hw) * sx,
        (FACE_CY - hh) * sy,
        (FACE_CX + hw) * sx,
        (FACE_CY + hh) * sy,
    )
    face = raw.convert("RGB").resize((out_w, out_h), Image.Resampling.LANCZOS, box=box)
    tile = face.convert("RGBA")
    tile.putalpha(hex_mask(out_w, out_h))
    return tile


def encoded_size(im: Image.Image, path: Path) -> int:
    im.save(path, "PNG", optimize=True)
    return path.stat().st_size


def trim_alpha(im: Image.Image) -> tuple[Image.Image, tuple[int, int, int, int]]:
    alpha = im.getchannel("A")
    bbox = alpha.point(lambda a: 255 if a > 8 else 0).getbbox()
    if bbox is None:
        return im, (0, 0, im.width, im.height)
    return im.crop(bbox), bbox


def apply_light_outline(im: Image.Image, color=(245, 248, 255), alpha_strength=115) -> Image.Image:
    padded = Image.new("RGBA", (im.width + 4, im.height + 4), (0, 0, 0, 0))
    padded.paste(im, (2, 2))
    alpha = padded.getchannel("A")
    dilated = alpha.filter(ImageFilter.MaxFilter(3))
    out = padded.copy()
    p_orig = padded.load()
    p_alpha = alpha.load()
    p_dil = dilated.load()
    p_out = out.load()
    for y in range(out.height):
        for x in range(out.width):
            oa = p_alpha[x, y]
            da = p_dil[x, y]
            if oa < 24 and da > 120:
                halo_a = min(alpha_strength, int(da * (alpha_strength / 255.0)))
                p_out[x, y] = (color[0], color[1], color[2], halo_a)
            else:
                p_out[x, y] = p_orig[x, y]
    trimmed, _ = trim_alpha(out)
    return trimmed


def make_memory_variant(im: Image.Image) -> Image.Image:
    r, g, b, a = im.split()
    rgb = Image.merge("RGB", (r, g, b))
    rgb = ImageEnhance.Color(rgb).enhance(0.30)
    rgb = ImageEnhance.Brightness(rgb).enhance(0.68)
    mr, mg, mb = rgb.split()
    return Image.merge("RGBA", (mr, mg, mb, a))


def load_civ_mask(mask_path: Path, size: tuple[int, int]) -> Image.Image | None:
    if not mask_path.exists():
        return None
    raw = Image.open(mask_path)
    if raw.mode == "RGBA":
        a = raw.getchannel("A")
        extrema = a.getextrema()
        gray = a if extrema[0] < 250 else raw.convert("L")
    else:
        gray = raw.convert("L")
    return gray.resize(size, Image.Resampling.BILINEAR)


def make_civ_variant(im: Image.Image, mask_gray: Image.Image | None, civ_rgb: tuple[int, int, int]) -> Image.Image:
    out = im.copy()
    px = out.load()
    mpx = mask_gray.load() if mask_gray is not None else None
    cr, cg, cb = civ_rgb
    for y in range(out.height):
        for x in range(out.width):
            r, g, b, a = px[x, y]
            if a <= 8:
                continue
            from_mask = (mpx[x, y] > 96) if mpx is not None else False
            from_red = r > 80 and r > g * 1.55 and r > b * 1.55
            if from_mask or from_red:
                v = min(1.18, max(r, g, b) / 215.0)
                nr = min(255, max(0, int(round(cr * v))))
                ng = min(255, max(0, int(round(cg * v))))
                nb = min(255, max(0, int(round(cb * v))))
                px[x, y] = (nr, ng, nb, a)
    return out


# src/web/asset-pack.ts の bounds（SVG 論理 px）と同一値。変更時は asset-pack.ts と併せて更新すること。
SLOT_BOUNDS = {
    "terrain_plain": (160, 185),
    "terrain_sea": (160, 185),
    "terrain_mountain": (176, 163),
    "feature_forest": (120, 105),
    "feature_hill": (120, 105),
    "feature_ruins": (120, 105),
    "resource_slot_1": (120, 105),
    "resource_slot_2": (120, 105),
    "resource_slot_3": (120, 105),
    "facility_economic": (76, 67),
    "facility_science": (76, 67),
    "facility_defense": (76, 67),
    "capital": (130, 138),
    "unit_default": (100, 102),
    "icon_island_badge": (32, 32),
}

SHEET_W = 960
BOARD_ZOOM = 2.0  # ボード比例行は全スロット同一倍率（1 SVG 単位 = 2px）
MOBILE_SCALE = 0.38  # 盤面最小縮尺


def fit_to_bounds(spr: Image.Image, bounds: tuple[int, int], zoom: float) -> Image.Image:
    """board.ts renderSlotImage と同じ min(bw/w, bh/h) 縮小に zoom を乗じた表示サイズへ縮小する。"""
    scale = min(bounds[0] / spr.width, bounds[1] / spr.height) * zoom
    nw, nh = max(1, int(round(spr.width * scale))), max(1, int(round(spr.height * scale)))
    return spr.resize((nw, nh), Image.Resampling.LANCZOS if scale < 1 else Image.Resampling.NEAREST)


def build_contact_sheet(pack_id: str, bg_color: tuple[int, int, int, int], dst_pack: Path, entries: list[tuple[str, Path]]) -> None:
    fg = (240, 240, 235, 255)
    dim = (190, 190, 185, 255)
    frame = (255, 255, 255, 60)
    pad = 10

    # --- セクション計画（高さを先に確定して 1 枚のキャンバスへ描く） ---
    board_items = []
    for slot_dir, *_ in REQUIRED_SLOTS:
        bounds = SLOT_BOUNDS[slot_dir]
        board_items.append((slot_dir, fit_to_bounds(Image.open(dst_pack / f"{slot_dir}.png").convert("RGBA"), bounds, BOARD_ZOOM), bounds))

    def flow(items, cell_w_fn, cell_h_fn):
        """行ごとに高さを揃えて折り返す。戻り値: [(x, y, w, h)], 合計高さ。"""
        rows, cur, x = [], [], pad
        for it in items:
            cw = cell_w_fn(it)
            if cur and x + cw > SHEET_W - pad:
                rows.append(cur)
                cur, x = [], pad
            cur.append((it, x, cw))
            x += cw + 6
        if cur:
            rows.append(cur)
        out, y = [], 0
        for row in rows:
            rh = max(cell_h_fn(it) for it, _, _ in row)
            for it, rx, cw in row:
                out.append((rx, y, cw, rh))
            y += rh + 6
        return out, y

    board_pos, board_h = flow(
        board_items,
        lambda it: max(int(it[2][0] * BOARD_ZOOM) + 8, 100),
        lambda it: int(it[2][1] * BOARD_ZOOM) + 38,
    )

    mobile_names = [
        ("unit_default", "unit_default"), ("unit_default_civ_a", "unit_default"), ("unit_default_civ_b", "unit_default"),
        ("capital_civ_a", "capital"), ("capital_civ_b", "capital"), ("terrain_mountain", "terrain_mountain"),
        ("facility_economic", "facility_economic"), ("facility_science", "facility_science"), ("facility_defense", "facility_defense"),
        ("resource_slot_1", "resource_slot_1"), ("resource_slot_2", "resource_slot_2"), ("resource_slot_3", "resource_slot_3"),
    ]
    mobile_items = []
    for fname, bname in mobile_names:
        spr = Image.open(dst_pack / f"{fname}.png").convert("RGBA")
        mobile_items.append((fname, fit_to_bounds(spr, SLOT_BOUNDS[bname], MOBILE_SCALE)))
    mag = 3  # 実寸の隣に NEAREST 拡大を並べ、潰れ・色識別を目視できるようにする
    mobile_pos, mobile_h = flow(
        mobile_items,
        lambda it: max(it[1].width * mag, 24 + it[1].width) + 14 + 40,
        lambda it: it[1].height * mag + 30,
    )

    cols, cell_w, cell_h = 6, 156, 170
    grid_rows = (len(entries) + cols - 1) // cols
    grid_h = grid_rows * cell_h

    y_board = 30
    y_mobile = y_board + 22 + board_h + 10
    y_grid = y_mobile + 22 + mobile_h + 10
    total_h = y_grid + 22 + grid_h + 10

    sheet = Image.new("RGBA", (SHEET_W, total_h), bg_color)
    draw = ImageDraw.Draw(sheet)
    draw.text((12, 8), f"{pack_id} (oblique_35)  contact sheet", fill=fg)

    # --- A: ボード比例スケール行 ---
    draw.text((12, y_board), f"A. board-proportional (bounds-fit, uniform {BOARD_ZOOM:g}x: 1 SVG unit = {BOARD_ZOOM:g}px; box = bounds)", fill=fg)
    for (name, img, bounds), (x, y, cw, rh) in zip(board_items, board_pos):
        y0 = y_board + 22 + y
        draw.rectangle([x, y0, x + cw, y0 + rh], outline=frame)
        bw, bh = int(bounds[0] * BOARD_ZOOM), int(bounds[1] * BOARD_ZOOM)
        draw.rectangle([x + 4, y0 + 4, x + 4 + bw, y0 + 4 + bh], outline=(255, 255, 255, 40))
        sheet.alpha_composite(img, (x + 4 + (bw - img.width) // 2, y0 + 4 + (bh - img.height) // 2))
        draw.text((x + 5, y0 + rh - 30), name[:20], fill=fg)
        draw.text((x + 5, y0 + rh - 17), f"{bounds[0]}x{bounds[1]}", fill=dim)

    # --- B: モバイル最小縮尺 ---
    draw.text((12, y_mobile), f"B. mobile min scale {MOBILE_SCALE}x: actual px (left) and {mag}x nearest enlargement (right)", fill=fg)
    for (name, img), (x, y, cw, rh) in zip(mobile_items, mobile_pos):
        y0 = y_mobile + 22 + y
        draw.rectangle([x, y0, x + cw, y0 + rh], outline=frame)
        sheet.alpha_composite(img, (x + 4, y0 + 4))
        big = img.resize((img.width * mag, img.height * mag), Image.Resampling.NEAREST)
        sheet.alpha_composite(big, (x + 14 + img.width + 6, y0 + 4))
        draw.text((x + 5, y0 + rh - 14), name.replace("_default", "").replace("resource_", "res_").replace("facility_", "fac_")[:18], fill=fg)

    # --- C: 詳細グリッド ---
    draw.text((12, y_grid), "C. detail grid (normal / _mem / _A / _B variants)", fill=fg)
    for idx, (label, path) in enumerate(entries):
        r_idx, c_idx = divmod(idx, cols)
        x0 = 8 + c_idx * cell_w
        y0 = y_grid + 22 + r_idx * cell_h
        draw.rectangle([x0 + 2, y0 + 2, x0 + cell_w - 6, y0 + cell_h - 6], outline=frame)
        spr = Image.open(path).convert("RGBA")
        thumb = resize_max(spr, 112)
        px = x0 + (cell_w - thumb.width) // 2
        py = y0 + 8 + (120 - thumb.height) // 2
        sheet.alpha_composite(thumb, (px, py))
        draw.text((x0 + 8, y0 + 136), label[:22], fill=fg)
    out_dir = ART_ROOT / pack_id
    sheet.convert("RGB").save(out_dir / "contact-sheet.png", optimize=True)
    ImageOps.grayscale(sheet.convert("RGB")).save(out_dir / "contact-sheet-gray.png", optimize=True)


def process_pack(pack_id: str, cfg: dict) -> dict:
    src_pack = ART_ROOT / pack_id
    dst_pack = PACK_OUT_ROOT / pack_id
    dst_pack.mkdir(parents=True, exist_ok=True)
    slots_meta: dict[str, dict] = {}
    sheet_entries: list[tuple[str, Path]] = []

    for slot_dir, logical_id, kind, max_side, is_civ in REQUIRED_SLOTS:
        slot_path = src_pack / slot_dir
        img_path = slot_path / "image.png"
        raw = Image.open(img_path).convert("RGBA")
        if slot_dir in ("terrain_plain", "terrain_sea"):
            out_sprite = dst_pack / f"{slot_dir}.png"
            hex_tile = None
            for width in HEX_TILE_WIDTHS:
                hex_tile = make_hex_tile(raw, width)
                mem = make_memory_variant(hex_tile)
                mem_path = dst_pack / f"{slot_dir}_memory.png"
                if encoded_size(hex_tile, out_sprite) <= HEX_TILE_MAX_BYTES and encoded_size(mem, mem_path) <= HEX_TILE_MAX_BYTES:
                    break
            else:
                raise SystemExit(f"{pack_id}/{slot_dir}: {HEX_TILE_MAX_BYTES} bytes 以下に収まらない")
            sheet_entries.append((slot_dir, out_sprite))
            sheet_entries.append((f"{slot_dir}_mem", mem_path))
            slots_meta[logical_id] = {
                "logicalId": logical_id,
                "kind": kind,
                "sprite": f"{slot_dir}.png",
                "width": hex_tile.width,
                "height": hex_tile.height,
                "camera": "oblique_35",
                "memorySprite": f"{slot_dir}_memory.png",
            }
            continue
        trimmed, bbox = trim_alpha(raw)
        mask_full = load_civ_mask(slot_path / "civ_mask.png", raw.size)
        mask_trimmed = mask_full.crop(bbox) if mask_full is not None else None

        resized = resize_max(trimmed, max_side)
        mask_resized = mask_trimmed.resize(resized.size, Image.Resampling.BILINEAR) if mask_trimmed is not None else None

        if cfg["outline"] and kind in ("unit", "facility", "icon") and slot_dir != "terrain_mountain":
            base_spr = apply_light_outline(resized)
        else:
            base_spr = resized

        out_sprite = dst_pack / f"{slot_dir}.png"
        base_spr.save(out_sprite, "PNG", optimize=True)
        sheet_entries.append((slot_dir, out_sprite))

        entry: dict = {
            "logicalId": logical_id,
            "kind": kind,
            "sprite": f"{slot_dir}.png",
            "width": base_spr.width,
            "height": base_spr.height,
            "camera": "oblique_35",
        }

        if is_civ:
            civ_map: dict[str, str] = {}
            for side, rgb in CIV_RGB.items():
                colored = make_civ_variant(resized, mask_resized, rgb)
                if cfg["outline"]:
                    colored = apply_light_outline(colored)
                fname = f"{slot_dir}_civ_{side.lower()}.png"
                out_civ = dst_pack / fname
                colored.save(out_civ, "PNG", optimize=True)
                civ_map[side] = fname
                sheet_entries.append((f"{slot_dir}_{side}", out_civ))
            entry["civVariants"] = civ_map
        elif kind in ("terrain", "facility"):
            mem_spr = make_memory_variant(base_spr)
            fname = f"{slot_dir}_memory.png"
            out_mem = dst_pack / fname
            mem_spr.save(out_mem, "PNG", optimize=True)
            entry["memorySprite"] = fname
            sheet_entries.append((f"{slot_dir}_mem", out_mem))

        slots_meta[logical_id] = entry

    pack_json = {
        "packId": pack_id,
        "islandId": pack_id,
        "schemaVersion": 1,
        "camera": "oblique_35",
        "license": "Apache-2.0",
        "slots": slots_meta,
    }
    (dst_pack / "pack.json").write_text(json.dumps(pack_json, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    build_contact_sheet(pack_id, cfg["bg"], dst_pack, sheet_entries)
    return pack_json


def main() -> int:
    summary = {}
    for pack_id, cfg in PACKS.items():
        summary[pack_id] = process_pack(pack_id, cfg)
    print(json.dumps({p: {k: (v["width"], v["height"]) for k, v in s["slots"].items()} for p, s in summary.items()}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
