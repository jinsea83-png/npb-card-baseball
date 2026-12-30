# -*- coding: utf-8 -*-
"""Generates 4x-supersampled localized home menu tiles (en / ja / zh-TW) from the original ko tiles."""
import os, sys
import numpy as np
import cv2
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'work_tiles')
OUT = os.path.join(ROOT, 'work_tiles', 'out')
os.makedirs(OUT, exist_ok=True)

FONTS = {
 'en': os.path.join(ROOT, 'tools/fonts_src/NotoSansKR[wght].ttf'),
 'ja': os.path.join(ROOT, 'tools/fonts_src/NotoSansJP[wght].ttf'),
 'zh-TW': os.path.join(ROOT, 'tools/fonts_src/NotoSansTC[wght].ttf'),
 'ko': os.path.join(ROOT, 'tools/fonts_src/NotoSansKR[wght].ttf'),
}
LABELS = {
 'en': {'t-game': 'MATCH', 't-pvp': 'DUEL', 't-ranking': 'RANKING', 't-deck': 'DECK', 't-gacha': 'DRAW', 't-season': 'SEASON', 't-shop': 'SHOP', 't-ad': 'ADS'},
 'ja': {'t-game': '試合', 't-pvp': '対戦', 't-ranking': 'ランキング', 't-deck': 'デッキ', 't-gacha': 'ドロー', 't-season': 'シーズン', 't-shop': 'ショップ', 't-ad': '広告報酬'},
 'zh-TW': {'t-game': '比賽', 't-pvp': '對戰', 't-ranking': '排行榜', 't-deck': '牌組', 't-gacha': '抽卡', 't-season': '賽季', 't-shop': '商店', 't-ad': '廣告獎勵'},
 'ko': {'t-game': '경기', 't-pvp': '대전', 't-ranking': '랭킹', 't-deck': '덱', 't-gacha': '뽑기', 't-season': '시즌', 't-shop': '상점', 't-ad': '광고보상'},
}
# region of baked korean label per tile (x0,y0,x1,y1) in 512x256 space
BOX = {
 't-game': (150, 150, 366, 252), 't-pvp': (165, 150, 350, 252), 't-ranking': (165, 150, 350, 252), 't-deck': (170, 155, 340, 250),
 't-gacha': (150, 150, 360, 252), 't-season': (160, 148, 352, 250), 't-shop': (150, 150, 362, 252), 't-ad': (120, 150, 392, 252),
}
CJK_LANGS = ('ja', 'zh-TW')


def remove_label(im_bgr, box):
    mask = np.zeros(im_bgr.shape[:2], np.uint8)
    x0, y0, x1, y1 = box
    mask[y0:y1, x0:x1] = 255
    return cv2.inpaint(im_bgr, mask, 7, cv2.INPAINT_TELEA)


def add_plate(img, box, scale):
    """Soft dark elliptical plate behind the label to hide inpaint smudge and lift contrast."""
    w, h = img.size
    layer = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(layer)
    cx = (box[0] + box[2]) / 2 * scale
    cy = (box[1] + box[3]) / 2 * scale + 6 * scale
    rx = (box[2] - box[0]) / 2 * scale * 1.30 + 46 * scale
    ry = (box[3] - box[1]) / 2 * scale * 1.20 + 22 * scale
    d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=118)
    layer = layer.filter(ImageFilter.GaussianBlur(60 * scale))
    dark = Image.new('RGB', (w, h), (5, 11, 22))
    img.paste(dark, (0, 0), layer)
    return img


def fit_font(path, text, max_w, max_h, start):
    size = start
    while size > 20:
        f = ImageFont.truetype(path, size)
        try:
            f.set_variation_by_axes([800])
        except Exception:
            pass
        b = f.getbbox(text, stroke_width=int(size * 0.085))
        w = b[2] - b[0]
        h = b[3] - b[1]
        if w <= max_w and h <= max_h:
            return f, size
        size -= 2
    return ImageFont.truetype(path, 24), 24


def draw_label(base_img, lang, tile, text, box):
    S = 4
    W, H = 512 * S, 256 * S
    img = base_img.resize((W, H), Image.LANCZOS).convert('RGB')
    img = add_plate(img, box, S)
    font_path = FONTS[lang]
    max_w = min((box[2] - box[0]) * S * (1.15 if lang == 'en' else 1.25), 272 * S)
    max_h = (box[3] - box[1]) * S * 0.80
    start = 84 * S if lang in CJK_LANGS else 78 * S
    font, size = fit_font(font_path, text, max_w, max_h, start)
    cx = (box[0] + box[2]) / 2 * S
    cy = (box[1] + box[3]) / 2 * S + 4 * S
    sw = max(4, int(size * 0.085))

    # shadow layer
    shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ds = ImageDraw.Draw(shadow)
    try:
        ds.text((cx + 4 * S, cy + 6 * S), text, font=font, anchor='mm', fill=(0, 0, 0, 210), stroke_width=sw + 4 * S, stroke_fill=(0, 0, 0, 210))
    except Exception:
        pass
    shadow = shadow.filter(ImageFilter.GaussianBlur(5 * S))
    img = Image.alpha_composite(img.convert('RGBA'), shadow)

    # outline layer (dark navy)
    outline = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    do = ImageDraw.Draw(outline)
    do.text((cx, cy), text, font=font, anchor='mm', fill=(7, 16, 30, 255), stroke_width=sw, stroke_fill=(7, 16, 30, 255))
    img = Image.alpha_composite(img, outline)

    # gold gradient fill via mask
    mask = Image.new('L', (W, H), 0)
    dm = ImageDraw.Draw(mask)
    dm.text((cx, cy), text, font=font, anchor='mm', fill=255)
    grad = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    bbox = mask.getbbox()
    y0, y1 = bbox[1], bbox[3]
    stops = [(0.0, (255, 246, 213)), (0.42, (255, 213, 90)), (0.78, (224, 160, 33)), (1.0, (180, 123, 18))]
    for y in range(y0, y1 + 1):
        t = (y - y0) / max(1, (y1 - y0))
        for i in range(len(stops) - 1):
            if stops[i][0] <= t <= stops[i + 1][0]:
                a, b = stops[i], stops[i + 1]
                k = (t - a[0]) / (b[0] - a[0])
                col = tuple(int(a[1][j] + (b[1][j] - a[1][j]) * k) for j in range(3))
                gd.line([(0, y), (W, y)], fill=col + (255,))
                break
    img = Image.composite(grad, img, mask)
    return img.convert('RGB').resize((512, 256), Image.LANCZOS)


def main():
    for lang in ('en', 'ja', 'zh-TW'):
        for tile in ('t-game', 't-pvp', 't-ranking', 't-deck', 't-gacha', 't-season', 't-shop', 't-ad'):
            bgr = cv2.imread(os.path.join(SRC, tile + '.webp'))
            clean = remove_label(bgr, BOX[tile])
            base = Image.fromarray(cv2.cvtColor(clean, cv2.COLOR_BGR2RGB))
            out = draw_label(base, lang, tile, LABELS[lang][tile], BOX[tile])
            p = os.path.join(OUT, '%s_%s.webp' % (tile, lang.replace('-', '')))
            out.save(p, 'WEBP', quality=80, method=6)
            print(p, os.path.getsize(p))


if __name__ == '__main__':
    main()
