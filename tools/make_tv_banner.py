from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "android" / "res" / "mipmap-xxxhdpi" / "ic_launcher.png"
OUT = ROOT / "android" / "res" / "drawable" / "tv_banner.png"


def font(size, bold=False):
    names = ["segoeuib.ttf" if bold else "segoeui.ttf", "arialbd.ttf" if bold else "arial.ttf"]
    for name in names:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


banner = Image.new("RGB", (320, 180), "#0e1014")
draw = ImageDraw.Draw(banner)
draw.rectangle([0, 0, 5, 180], fill="#e30613")
draw.rectangle([6, 0, 319, 179], outline="#252b36", width=1)

icon = Image.open(SRC).convert("RGBA").resize((92, 92), Image.LANCZOS)
banner.paste(icon, (26, 44), icon)

draw.text((138, 42), "R.Net", font=font(40, True), fill="#f3f5f9")
draw.text((140, 92), "TÉLÉVISION", font=font(12, True), fill="#ff3b45")
draw.text((140, 114), "RETROTV · ANDROID TV", font=font(9), fill="#8f99a8")
draw.text((140, 130), "SATELLITE / IP", font=font(9), fill="#5f6a7a")

OUT.parent.mkdir(parents=True, exist_ok=True)
banner.save(OUT, "PNG", optimize=True)
print(OUT)
