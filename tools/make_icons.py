#!/usr/bin/env python3
"""Génère l'icône R.Net (web + mipmaps Android) sans dépendance externe."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
FONT_BOLD = "C:/Windows/Fonts/arialbd.ttf"
FONT = "C:/Windows/Fonts/arial.ttf"


def font(path, size):
    try:
        return ImageFont.truetype(path, size)
    except OSError:
        return ImageFont.load_default()


def icon(size):
    img = Image.new("RGBA", (size, size), (227, 6, 19, 255))
    d = ImageDraw.Draw(img)
    pad = max(2, size // 22)
    d.rounded_rectangle((pad, pad, size - pad, size - pad), radius=size // 12,
                        outline=(255, 255, 255, 70), width=max(1, size // 110))
    big = font(FONT_BOLD, int(size * 0.56))
    d.text((size * 0.18, size * 0.17), "R", font=big, fill=(255, 255, 255, 255))
    dot = int(size * 0.075)
    d.ellipse((size * 0.62, size * 0.53, size * 0.62 + dot, size * 0.53 + dot), fill=(255, 255, 255, 255))
    small = font(FONT_BOLD, max(7, int(size * 0.1)))
    d.text((size * 0.6, size * 0.68), "NET", font=small, fill=(255, 255, 255, 255))
    return img


def main():
    assets = ROOT / "public" / "assets"
    assets.mkdir(parents=True, exist_ok=True)
    icon(512).save(assets / "icon-512.png")
    icon(192).save(assets / "icon-192.png")
    icon(180).save(assets / "apple-touch-icon.png")

    sizes = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    for density, size in sizes.items():
        target = ROOT / "android" / "res" / f"mipmap-{density}"
        target.mkdir(parents=True, exist_ok=True)
        icon(size).save(target / "ic_launcher.png")
    print("icônes générées")


if __name__ == "__main__":
    main()
