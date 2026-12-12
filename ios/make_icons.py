#!/usr/bin/env python3
"""Generate iOS 6 icons and launch images for the RetroTV client."""

import os

from PIL import Image

ROOT = os.path.dirname(os.path.abspath(__file__))
SOURCE = os.path.join(ROOT, "..", "public", "assets", "icon-512.png")
OUTPUT = os.path.join(ROOT, "RetroTV", "Resources")

ICONS = {
    "Icon.png": 57,
    "Icon@2x.png": 114,
    "Icon-72.png": 72,
    "Icon-72@2x.png": 144,
    "Icon-Small.png": 29,
    "Icon-Small@2x.png": 58,
    "Icon-Small-50.png": 50,
    "Icon-Small-50@2x.png": 100,
}

LAUNCH = {
    "Default.png": (320, 480),
    "Default@2x.png": (640, 960),
    "Default-568h@2x.png": (640, 1136),
    "Default-Landscape.png": (480, 320),
    "Default-Landscape@2x.png": (960, 640),
    "Default-Landscape-568h@2x.png": (1136, 640),
    "Default-Portrait.png": (768, 1024),
    "Default-Portrait@2x.png": (1536, 2048),
    "Default-Landscape~ipad.png": (1024, 768),
    "Default-Landscape@2x~ipad.png": (2048, 1536),
    "Default-Portrait~ipad.png": (768, 1024),
    "Default-Portrait@2x~ipad.png": (1536, 2048),
}


def resize(source, size):
    method = getattr(Image, "Resampling", Image).LANCZOS
    return source.resize((size, size), method)


def make_icon(source, size):
    icon = resize(source, size)
    background = Image.new("RGB", (size, size), (200, 10, 20))
    if icon.mode == "RGBA":
        background.paste(icon, (0, 0), icon)
    else:
        background.paste(icon.convert("RGB"), (0, 0))
    return background


def make_launch(source, size, mark_size):
    image = Image.new("RGB", size, (9, 11, 16))
    icon = resize(source, mark_size)
    x = (size[0] - mark_size) // 2
    y = (size[1] - mark_size) // 2
    if icon.mode == "RGBA":
        image.paste(icon, (x, y), icon)
    else:
        image.paste(icon.convert("RGB"), (x, y))
    return image


def make_placeholder(source, size):
    image = Image.new("RGB", size, (18, 22, 28))
    icon = resize(source, size[1] // 2)
    x = (size[0] - icon.size[0]) // 2
    y = (size[1] - icon.size[1]) // 2
    if icon.mode == "RGBA":
        image.paste(icon, (x, y), icon)
    else:
        image.paste(icon.convert("RGB"), (x, y))
    return image


def main():
    os.makedirs(OUTPUT, exist_ok=True)
    source = Image.open(SOURCE).convert("RGBA")

    for name, size in ICONS.items():
        make_icon(source, size).save(os.path.join(OUTPUT, name), "PNG")

    for name, size in LAUNCH.items():
        mark = min(size) // 3
        if mark < 64:
            mark = 64
        make_launch(source, size, mark).save(os.path.join(OUTPUT, name), "PNG")

    make_placeholder(source, (160, 90)).save(os.path.join(OUTPUT, "ChannelPlaceholder.png"), "PNG")
    make_placeholder(source, (320, 180)).save(os.path.join(OUTPUT, "ChannelPlaceholder@2x.png"), "PNG")

    print("Generated %d icons, %d launch images and 2 placeholders in %s" %
          (len(ICONS), len(LAUNCH), OUTPUT))


if __name__ == "__main__":
    main()
