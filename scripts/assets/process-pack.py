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


def build_contact_sheet(pack_id: str, bg_color: tuple[int, int, int, int], entries: list[tuple[str, Path]]) -> None:
    cols = 6
    cell_w, cell_h = 156, 170
    rows = (len(entries) + cols - 1) // cols
    sheet = Image.new("RGBA", (cols * cell_w + 16, rows * cell_h + 40), bg_color)
    draw = ImageDraw.Draw(sheet)
    draw.text((12, 10), f"{pack_id} (oblique_35)", fill=(245, 245, 240, 255))
    for idx, (label, path) in enumerate(entries):
        r_idx, c_idx = divmod(idx, cols)
        x0 = 8 + c_idx * cell_w
        y0 = 32 + r_idx * cell_h
        draw.rectangle([x0 + 2, y0 + 2, x0 + cell_w - 6, y0 + cell_h - 6], outline=(255, 255, 255, 45))
        spr = Image.open(path).convert("RGBA")
        thumb = resize_max(spr, 112)
        px = x0 + (cell_w - thumb.width) // 2
        py = y0 + 8 + (120 - thumb.height) // 2
        sheet.alpha_composite(thumb, (px, py))
        draw.text((x0 + 8, y0 + 136), label[:20], fill=(235, 235, 230, 255))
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
    build_contact_sheet(pack_id, cfg["bg"], sheet_entries)
    return pack_json


def main() -> int:
    summary = {}
    for pack_id, cfg in PACKS.items():
        summary[pack_id] = process_pack(pack_id, cfg)
    print(json.dumps({p: {k: (v["width"], v["height"]) for k, v in s["slots"].items()} for p, s in summary.items()}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
