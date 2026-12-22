"""Draws the icons. Run from this folder: python make_icons.py"""
from PIL import Image, ImageDraw
S = 512
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle([16, 16, S - 16, S - 16], radius=104, fill=(35, 64, 199))
d.polygon([(150, 330), (150, 440), (270, 330)], fill="white")
d.rounded_rectangle([92, 104, 420, 350], radius=54, fill="white")
d.rounded_rectangle([146, 168, 366, 202], radius=17, fill=(255, 190, 40))
d.rounded_rectangle([146, 248, 300, 282], radius=17, fill=(35, 64, 199))
for n in (16, 32, 48, 128):
    img.resize((n, n), Image.LANCZOS).save(f"{n}.png")
