#!/usr/bin/env python3
"""
Extract and chroma-key all 8 uploaded ATC-Chibi illustrated asset sheets
into clean, halo-free assets under public/assets/.
"""

from collections import deque
import math
from pathlib import Path
from PIL import Image

UPLOAD_DIR = Path('/home/antigravity/upload')
OUT_DIR = Path('/home/antigravity/onic404-Liu/Game_ATC-Chibi/public/assets')

SRC_BG = UPLOAD_DIR / 'Gemini_Generated_Image_kp4yamkp4yamkp4y.jpg'
SRC_ISLAND = UPLOAD_DIR / 'Gemini_Generated_Image_kp4yamkp4yamkp4y_(1).jpg'
SRC_PROPS = UPLOAD_DIR / 'Gemini_Generated_Image_kp4yamkp4yamkp4y_(2).jpg'
SRC_PLANES = UPLOAD_DIR / 'Gemini_Generated_Image_zx6eizx6eizx6eiz.jpeg'
SRC_VFX = UPLOAD_DIR / 'Gemini_Generated_Image_kp4yamkp4yamkp4y_(4).jpg'
SRC_CATS = UPLOAD_DIR / 'Gemini_Generated_Image_kp4yamkp4yamkp4y_(5).jpg'
SRC_HUD = UPLOAD_DIR / 'Gemini_Generated_Image_kp4yamkp4yamkp4y_(6).jpg'
SRC_PANELS = UPLOAD_DIR / 'Gemini_Generated_Image_kp4yamkp4yamkp4y_(7).jpg'


def chroma_key_crop(img: Image.Image, deep_magenta: bool = False) -> Image.Image:
    """
    Precision chroma-key for #FF00FF JPEG-compressed sheets:
    1. Seed strict high-purity magenta pixels + outer 1px border.
    2. BFS flood-fill through JPEG magenta transition fringe.
    3. 2-pixel boundary despill + soft edge alpha without touching purple/pink interior art.
    """
    rgba = img.convert('RGBA')
    w, h = rgba.size
    px = rgba.load()

    bg = [[False] * w for _ in range(h)]
    q = deque()

    # Step 1: seed outer border + strong magenta cores (catches enclosed holes too)
    for y in range(h):
        for x in range(w):
            r, g, b, _ = px[x, y]
            is_border = x == 0 or y == 0 or x == w - 1 or y == h - 1
            if deep_magenta:
                is_core_mag = (
                    r >= 125
                    and b >= 115
                    and g <= 75
                    and (r - g) >= 75
                    and (b - g) >= 70
                )
            else:
                is_core_mag = (
                    r >= 165
                    and b >= 165
                    and g <= 75
                    and (r - g) >= 105
                    and (b - g) >= 105
                )
            if (is_border and min(r, b) > g + 35) or is_core_mag:
                bg[y][x] = True
                q.append((x, y))

    # Step 2: 8-connected BFS into JPEG magenta transition fringe
    while q:
        cx, cy = q.popleft()
        for dy in (-1, 0, 1):
            ny = cy + dy
            if ny < 0 or ny >= h:
                continue
            for dx in (-1, 0, 1):
                nx = cx + dx
                if nx < 0 or nx >= w or bg[ny][nx]:
                    continue
                r, g, b, _ = px[nx, ny]
                min_edge = 55 if deep_magenta else 75
                min_ch = 110 if deep_magenta else 135
                if r > min_ch and b > (min_ch - 10) and g < 120 and (min(r, b) - g) > min_edge:
                    bg[ny][nx] = True
                    q.append((nx, ny))

    # Apply alpha=0 to flooded background
    for y in range(h):
        for x in range(w):
            if bg[y][x]:
                r, g, b, _ = px[x, y]
                px[x, y] = (r, g, b, 0)

    # Step 3: 2-pixel boundary anti-aliasing & magenta despill
    # Distance 1 = 4-connected to bg; Distance 2 = within 2px (Chebyshev) of bg
    dist1 = [[False] * w for _ in range(h)]
    dist2 = [[False] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            if bg[y][x]:
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < w and 0 <= ny < h and bg[ny][nx]:
                    dist1[y][x] = True
                    break
            found2 = dist1[y][x]
            if not found2:
                for dy in range(-2, 3):
                    ny = y + dy
                    if ny < 0 or ny >= h:
                        continue
                    for dx in range(-2, 3):
                        nx = x + dx
                        if 0 <= nx < w and bg[ny][nx]:
                            found2 = True
                            break
                    if found2:
                        break
            dist2[y][x] = found2

    for y in range(h):
        for x in range(w):
            if bg[y][x] or not dist2[y][x]:
                continue
            r, g, b, a = px[x, y]
            excess = min(r, b) - g
            if excess > 18:
                pull = min(excess, int(excess * 0.92))
                nr = max(0, r - pull)
                nb = max(0, b - pull)
                na = a
                if dist1[y][x] and excess > 35:
                    na = max(60, min(255, int(255 * (1.0 - (excess - 35) / 150.0))))
                px[x, y] = (nr, g, nb, na)

    return rgba


def remove_specks(rgba: Image.Image, max_area: int = 5) -> Image.Image:
    w, h = rgba.size
    px = rgba.load()
    vis = [[False] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            if px[x, y][3] > 0 and not vis[y][x]:
                q = deque([(x, y)])
                vis[y][x] = True
                pts = []
                while q:
                    cx, cy = q.popleft()
                    pts.append((cx, cy))
                    for dy in (-1, 0, 1):
                        ny = cy + dy
                        if ny < 0 or ny >= h:
                            continue
                        for dx in (-1, 0, 1):
                            nx = cx + dx
                            if 0 <= nx < w and not vis[ny][nx] and px[nx, ny][3] > 0:
                                vis[ny][nx] = True
                                q.append((nx, ny))
                if len(pts) <= max_area:
                    for sx, sy in pts:
                        r, g, b, _ = px[sx, sy]
                        px[sx, sy] = (r, g, b, 0)
    return rgba


def trim_sprite(
    rgba: Image.Image,
    *,
    auto_trim: bool = True,
    square_center: bool = False,
    pad: int = 2,
    fixed_size: tuple[int, int] | None = None,
    max_width: int | None = None,
    max_side: int | None = None,
) -> Image.Image:
    if auto_trim:
        bbox = rgba.getbbox()
        if bbox:
            bx0, by0, bx1, by1 = bbox
            w, h = rgba.size
            if square_center:
                cx = (bx0 + bx1) / 2.0
                cy = (by0 + by1) / 2.0
                half = math.ceil(max(bx1 - bx0, by1 - by0) / 2.0) + pad
                side = int(half * 2)
                canvas = Image.new('RGBA', (side, side), (0, 0, 0, 0))
                sx0 = int(round(cx - half))
                sy0 = int(round(cy - half))
                src_x0 = max(0, sx0)
                src_y0 = max(0, sy0)
                src_x1 = min(w, sx0 + side)
                src_y1 = min(h, sy0 + side)
                crop_part = rgba.crop((src_x0, src_y0, src_x1, src_y1))
                canvas.paste(crop_part, (src_x0 - sx0, src_y0 - sy0))
                rgba = canvas
            else:
                cx0 = max(0, bx0 - pad)
                cy0 = max(0, by0 - pad)
                cx1 = min(w, bx1 + pad)
                cy1 = min(h, by1 + pad)
                rgba = rgba.crop((cx0, cy0, cx1, cy1))

    if fixed_size is not None:
        rgba = rgba.resize(fixed_size, Image.Resampling.LANCZOS)
    else:
        w, h = rgba.size
        scale = 1.0
        if max_width is not None and w > max_width:
            scale = min(scale, max_width / w)
        if max_side is not None and max(w, h) > max_side:
            scale = min(scale, max_side / max(w, h))
        if scale < 1.0:
            nw = max(1, int(round(w * scale)))
            nh = max(1, int(round(h * scale)))
            rgba = rgba.resize((nw, nh), Image.Resampling.LANCZOS)

    return rgba


def clean_water_rim(rgba: Image.Image, radius: int = 5) -> Image.Image:
    """Turn lavender/dark-violet JPEG-bleed on the outer turquoise water rim into clean feathered turquoise."""
    w, h = rgba.size
    px = rgba.load()
    dist_map = [[99] * w for _ in range(h)]

    for y in range(h):
        for x in range(w):
            if px[x, y][3] == 0:
                dist_map[y][x] = 0
                continue
            best = 99
            for dy in range(-radius, radius + 1):
                ny = y + dy
                if ny < 0 or ny >= h:
                    continue
                for dx in range(-radius, radius + 1):
                    nx = x + dx
                    if 0 <= nx < w and px[nx, ny][3] == 0:
                        d = max(abs(dx), abs(dy))
                        if d < best:
                            best = d
            dist_map[y][x] = best

    for y in range(h):
        for x in range(w):
            d = dist_map[y][x]
            if d == 0 or d > radius:
                continue
            r, g, b, a = px[x, y]
            # Outer shallow lagoon is always turquoise/white; strip magenta R-spike and dark violet edge dip
            if r > g - 4 or b > g + 22:
                nr = max(0, min(r, g - 12))
                ng = max(g, min(235, int(b * 0.86))) if b > g + 22 else g
                nb = min(255, max(ng + 14, b))
                if d == 1:
                    na = min(a, 35)
                elif d == 2:
                    na = min(a, 145)
                else:
                    na = a
                px[x, y] = (nr, ng, nb, na)
    return rgba


def make_seamless_starry_tile(crop: Image.Image, size: tuple[int, int] = (240, 240)) -> Image.Image:
    """Normalize vertical sky gradient to a uniform deep starry navy and cross-blend tile edges."""
    rgb = crop.convert('RGB').resize(size, Image.Resampling.LANCZOS)
    w, h = rgb.size
    px = rgb.load()
    target_bg = (21, 35, 72)

    # Estimate per-row background color via low-percentile (30th pct) pixel per channel (excludes bright stars)
    row_bg = []
    for y in range(h):
        rs = sorted(px[x, y][0] for x in range(w))
        gs = sorted(px[x, y][1] for x in range(w))
        bs = sorted(px[x, y][2] for x in range(w))
        idx = int(w * 0.3)
        row_bg.append((rs[idx], gs[idx], bs[idx]))

    out = Image.new('RGB', (w, h))
    opx = out.load()
    for y in range(h):
        br, bg, bb = row_bg[y]
        for x in range(w):
            r, g, b = px[x, y]
            nr = max(0, min(255, target_bg[0] + (r - br)))
            ng = max(0, min(255, target_bg[1] + (g - bg)))
            nb = max(0, min(255, target_bg[2] + (b - bb)))
            opx[x, y] = (nr, ng, nb)

    # Mirror-free soft 12px toroidal edge cross-fade against target_bg only where background differs
    blend = 12
    for y in range(h):
        fy = min(y, h - 1 - y) / blend if min(y, h - 1 - y) < blend else 1.0
        for x in range(w):
            fx = min(x, w - 1 - x) / blend if min(x, w - 1 - x) < blend else 1.0
            k = min(fx, fy)
            if k < 1.0:
                r, g, b = opx[x, y]
                # Keep bright stars intact, smooth only subtle background variation
                if max(r, g, b) < 95:
                    opx[x, y] = (
                        int(target_bg[0] + (r - target_bg[0]) * k),
                        int(target_bg[1] + (g - target_bg[1]) * k),
                        int(target_bg[2] + (b - target_bg[2]) * k),
                    )
    return out.convert('RGBA')


def extract_one(
    src_img: Image.Image,
    box: tuple[int, int, int, int],
    out_name: str,
    *,
    chroma: bool = True,
    deep_magenta: bool = False,
    water_rim_clean: bool = False,
    speck_clean: bool = False,
    auto_trim: bool = True,
    square_center: bool = False,
    fixed_size: tuple[int, int] | None = None,
    max_width: int | None = None,
    max_side: int | None = None,
) -> None:
    crop = src_img.crop(box)
    rgba = chroma_key_crop(crop, deep_magenta=deep_magenta) if chroma else crop.convert('RGBA')
    if deep_magenta:
        px = rgba.load()
        for y in range(rgba.height):
            for x in range(rgba.width):
                r, g, b, a = px[x, y]
                if a > 0 and r > 105 and b > 80 and (min(r, b) - g) > 25:
                    px[x, y] = (r, g, b, 0)
    if water_rim_clean:
        rgba = clean_water_rim(rgba, radius=5)
    if speck_clean:
        rgba = remove_specks(rgba)
    out = trim_sprite(
        rgba,
        auto_trim=auto_trim,
        square_center=square_center,
        fixed_size=fixed_size,
        max_width=max_width,
        max_side=max_side,
    )
    out_path = OUT_DIR / out_name
    out.save(out_path, format='PNG', optimize=True)
    print(f'  saved {out_name:28s} {out.size[0]}x{out.size[1]} ({out_path.stat().st_size // 1024} KB)')


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    # Remove legacy JPEG cat portraits
    for old_name in ('cat_normal.jpg', 'cat_happy.jpg', 'cat_alert.jpg'):
        old_path = OUT_DIR / old_name
        if old_path.exists():
            old_path.unlink()
            print(f'  removed legacy {old_name}')

    # 1. Backdrop ocean & sky (no chroma key)
    bg = Image.open(SRC_BG).convert('RGB')
    bg_out = OUT_DIR / 'bg_ocean.jpg'
    bg.save(bg_out, format='JPEG', quality=92, optimize=True)
    print(f'  saved bg_ocean.jpg                 {bg.size[0]}x{bg.size[1]} ({bg_out.stat().st_size // 1024} KB)')

    # 2. Island airport (exact crop, no auto-trim so affine coordinates lock)
    island = Image.open(SRC_ISLAND)
    extract_one(island, (70, 52, 976, 548), 'island_airport.png', water_rim_clean=True, auto_trim=False)

    # 3. Props sheet (9 sprites)
    props = Image.open(SRC_PROPS)
    prop_specs = {
        'prop_control_tower.png': (20, 20, 350, 350),
        'prop_beacon_tower.png': (360, 20, 660, 350),
        'prop_trees.png': (680, 20, 1004, 350),
        'prop_bush.png': (20, 370, 350, 670),
        'prop_windsock.png': (360, 370, 660, 670),
        'prop_service_cart.png': (680, 370, 1004, 670),
        'prop_jetbridge.png': (20, 690, 345, 1004),
        'prop_tugboat.png': (350, 690, 675, 1004),
        'prop_ferry.png': (680, 690, 1004, 1004),
    }
    for fname, box in prop_specs.items():
        is_beacon = fname == 'prop_beacon_tower.png'
        extract_one(props, box, fname, deep_magenta=is_beacon, speck_clean=is_beacon, max_side=220)

    # 4. 12 airline x model planes
    planes = Image.open(SRC_PLANES)
    airlines = ['CRN', 'BLU', 'GRN', 'RBW']
    models = ['DH8B', 'B737', 'B777']
    for r_i, al in enumerate(airlines):
        for c_i, md in enumerate(models):
            box = (
                20 + c_i * 332,
                40 + r_i * 238,
                336 + c_i * 332 if c_i < 2 else 1004,
                275 + r_i * 238 if r_i < 3 else 1000,
            )
            extract_one(planes, box, f'plane_{al}_{md}.png', max_width=200)

    # 5. Special planes, weather & VFX (9 sprites)
    vfx = Image.open(SRC_VFX)
    extract_one(vfx, (10, 40, 340, 320), 'plane_vip.png', max_width=200)
    extract_one(vfx, (345, 30, 680, 320), 'plane_sos.png', max_width=200)
    extract_one(vfx, (690, 30, 1004, 330), 'vfx_thundercloud.png', max_side=200)
    extract_one(vfx, (10, 360, 340, 650), 'vfx_cloud_lg.png', max_side=200)
    extract_one(vfx, (350, 360, 670, 650), 'vfx_cloud_sm.png', max_side=200)
    extract_one(vfx, (685, 355, 1010, 670), 'vfx_smoke_puff.png', max_side=200)
    extract_one(vfx, (15, 690, 335, 1004), 'vfx_select_ring.png', square_center=True, max_side=200)
    extract_one(vfx, (360, 700, 660, 1000), 'vfx_sweat.png', max_side=200)
    extract_one(vfx, (690, 700, 1004, 1004), 'vfx_star_burst.png', max_side=200)

    # 6. Cat instructor portraits (4 moods, square 240x240)
    cats = Image.open(SRC_CATS)
    for fname, box in (
        ('cat_normal.png', (30, 30, 512, 512)),
        ('cat_happy.png', (512, 30, 1000, 512)),
        ('cat_alert.png', (30, 512, 512, 1000)),
        ('cat_victory.png', (512, 512, 1000, 1000)),
    ):
        extract_one(cats, box, fname, square_center=True, fixed_size=(240, 240))

    # 7. HUD plaques, bezel, candy buttons & stress faces (11 items)
    hud = Image.open(SRC_HUD)
    extract_one(hud, (20, 50, 360, 340), 'ui_wood_plaque.png', max_width=280)
    extract_one(hud, (365, 50, 665, 350), 'ui_radar_bezel.png', speck_clean=True, square_center=True, fixed_size=(240, 240))
    extract_one(hud, (675, 80, 1004, 320), 'ui_combo_ribbon.png', max_width=280)
    for fname, box in (
        ('ui_btn_pause.png', (50, 370, 330, 655)),
        ('ui_btn_restart.png', (375, 370, 655, 655)),
        ('ui_btn_speed.png', (700, 370, 980, 655)),
        ('ui_btn_audio.png', (50, 695, 330, 980)),
        ('ui_btn_help.png', (375, 695, 655, 980)),
    ):
        extract_one(hud, box, fname, square_center=True, fixed_size=(128, 128))
    extract_one(hud, (690, 775, 791, 910), 'ui_stress_happy.png', square_center=True, max_side=96)
    extract_one(hud, (791, 775, 882, 910), 'ui_stress_sweat.png', square_center=True, max_side=96)
    extract_one(hud, (881, 775, 985, 910), 'ui_stress_angry.png', square_center=True, max_side=96)

    # 8. Sidebar starry panel (seamless tile) + command buttons + cat speech bubble (6 items)
    panels = Image.open(SRC_PANELS)
    starry_out = make_seamless_starry_tile(panels.crop((132, 67, 396, 331)), (240, 240))
    starry_path = OUT_DIR / 'ui_starry_panel.png'
    starry_out.save(starry_path, format='PNG', optimize=True)
    print(f'  saved ui_starry_panel.png          {starry_out.size[0]}x{starry_out.size[1]} ({starry_path.stat().st_size // 1024} KB)')
    extract_one(panels, (510, 60, 1004, 340), 'ui_cmd_green.png', max_width=320)
    extract_one(panels, (20, 385, 505, 650), 'ui_cmd_red.png', max_width=320)
    extract_one(panels, (515, 385, 1004, 650), 'ui_cmd_blue.png', max_width=320)
    extract_one(panels, (20, 700, 505, 975), 'ui_cmd_slate.png', max_width=320)
    extract_one(panels, (510, 680, 1004, 995), 'ui_cat_bubble.png', max_width=360)

    # 9. Supplementary sheets (bkq2...): VIP/VFX/faces, result UI, HUD bases, buttons
    sup0 = Image.open(UPLOAD_DIR / 'Gemini_Generated_Image_bkq2r5bkq2r5bkq2.jpeg')
    extract_one(sup0, (10, 70, 330, 290), 'plane_vip_crown.png', max_width=300)
    extract_one(sup0, (390, 80, 630, 265), 'vfx_crown.png', max_side=160)
    extract_one(sup0, (730, 60, 980, 290), 'vfx_sos_siren.png', square_center=True, max_side=128)
    extract_one(sup0, (70, 400, 270, 625), 'vfx_gear.png', max_side=160)
    extract_one(sup0, (385, 385, 640, 635), 'vfx_prop_blur.png', square_center=True, max_side=200)
    extract_one(sup0, (735, 435, 970, 600), 'face_sleepy.png', square_center=True, max_side=96)
    extract_one(sup0, (35, 770, 310, 920), 'face_worried.png', square_center=True, max_side=96)
    extract_one(sup0, (390, 740, 650, 935), 'face_surprised.png', square_center=True, max_side=96)
    extract_one(sup0, (735, 775, 970, 935), 'face_happy.png', square_center=True, max_side=96)

    sup1 = Image.open(UPLOAD_DIR / 'Gemini_Generated_Image_bkq2r5bkq2r5bkq2_(1).jpeg')
    extract_one(sup1, (70, 50, 395, 355), 'ui_star_full.png', square_center=True, max_side=96)
    extract_one(sup1, (630, 50, 955, 355), 'ui_star_empty.png', square_center=True, max_side=96)
    extract_one(sup1, (55, 405, 410, 675), 'ui_trophy.png', max_side=200)
    extract_one(sup1, (650, 395, 935, 675), 'ui_seal.png', square_center=True, max_side=140)
    extract_one(sup1, (75, 705, 950, 985), 'ui_title_banner.png', max_width=520)

    sup2 = Image.open(UPLOAD_DIR / 'Gemini_Generated_Image_bkq2r5bkq2r5bkq2_(2).jpeg')
    for fname, box in (
        ('ui_strip_CRN.png', (40, 85, 500, 260)),
        ('ui_strip_BLU.png', (520, 85, 980, 260)),
        ('ui_strip_GRN.png', (40, 285, 500, 460)),
        ('ui_strip_RBW.png', (520, 285, 980, 460)),
    ):
        extract_one(sup2, box, fname, max_width=300)
    for fname, box in (
        ('ui_gate_CRN.png', (40, 505, 255, 720)),
        ('ui_gate_BLU.png', (285, 505, 500, 720)),
        ('ui_gate_GRN.png', (525, 505, 740, 720)),
        ('ui_gate_RBW.png', (770, 505, 985, 720)),
    ):
        extract_one(sup2, box, fname, square_center=True, fixed_size=(96, 96))
    extract_one(sup2, (40, 770, 500, 925), 'ui_wind_pill.png', max_width=240)
    extract_one(sup2, (525, 760, 980, 935), 'ui_radio_box.png', max_width=320)

    sup3 = Image.open(UPLOAD_DIR / 'Gemini_Generated_Image_bkq2r5bkq2r5bkq2_(3).jpeg')
    for fname, box in (
        ('ui_btn_zoom.png', (70, 90, 290, 310)),
        ('ui_btn_play.png', (290, 90, 510, 310)),
        ('ui_btn_bell.png', (510, 90, 730, 310)),
        ('ui_btn_mute.png', (730, 90, 950, 310)),
    ):
        extract_one(sup3, box, fname, square_center=True, fixed_size=(128, 128))
    extract_one(sup3, (70, 720, 950, 945), 'ui_cmd_gold.png', max_width=320)


if __name__ == '__main__':
    main()
