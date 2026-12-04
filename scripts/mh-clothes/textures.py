"""Converts the textures of the wardrobe items that have one (wardrobe.json "texture") into
<out-dir>/<id>.webp, at most 2048 px on a side (mobile limit), with no alpha unless the image has some.

    python3 -I scripts/mh-clothes/textures.py <assets-dir> <out-dir>      (needs Pillow)

Part of RipplePose, GPL-3.0-or-later (see LICENSE).
"""
import json
import os
import sys

from PIL import Image

MAX_SIDE = 2048


def main(assets, out):
    here = os.path.dirname(os.path.abspath(__file__))
    with open(os.path.join(here, "wardrobe.json")) as f:
        wardrobe = json.load(f)
    os.makedirs(out, exist_ok=True)
    for item in wardrobe["items"]:
        if "texture" not in item:
            continue
        src = os.path.join(assets, item.get("texturePack", item["pack"]), item["texture"])
        img = Image.open(src)
        img.load()
        img = img.convert("RGBA" if "A" in img.getbands() else "RGB")
        if max(img.size) > MAX_SIDE:
            k = MAX_SIDE / max(img.size)
            img = img.resize((round(img.width * k), round(img.height * k)), Image.LANCZOS)
        dest = os.path.join(out, item["id"] + ".webp")
        img.save(dest, "WEBP", quality=85, method=6)
        print(item["id"], img.size, os.path.getsize(dest), "bytes")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("usage: textures.py <assets-dir> <out-dir>")
    main(sys.argv[1], sys.argv[2])
