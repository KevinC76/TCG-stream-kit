"""Removes the background from Riftbound legend artwork. Finished legends are skipped.

    uv run --python 3.12 --exclude-newer 2026-12-28 --with "rembg[cpu]==2.0.98" scripts/cutout-legends.py [--force]

Run `npm run cards -- --images` first. The first model download is about 214 MB.
"""
import json
import os
import sys
from pathlib import Path

from PIL import Image
from rembg import new_session, remove

data = Path(os.environ.get("OVERLAY_DATA", Path(__file__).resolve().parent.parent / "data"))
legends = json.loads((data / "cards" / "legend-images.json").read_text())
session = None
for i, legend in enumerate(legends, 1):
    out = data / "legends" / legend["cutout"]
    if out.exists() and "--force" not in sys.argv:
        continue
    session = session or new_session("birefnet-general-lite")
    card = Image.open(data / "cache" / legend["image"]).convert("RGB")
    w, h = card.size
    # Artwork area only: above the name label, inside the card border.
    art = card.crop((int(w * 0.03), int(h * 0.03), int(w * 0.97), int(h * 0.64)))
    cut = remove(art, session=session)
    box = cut.getchannel("A").point(lambda a: 255 if a > 40 else 0).getbbox()
    if not box:
        print(f"FAILED {legend['name']}: no object detected", flush=True)
        continue
    tmp = out.with_suffix(".tmp")
    # The bottom edge is kept so the image sits on the scoreboard.
    cut.crop((box[0], box[1], box[2], art.height)).save(tmp, "WEBP", quality=90)
    tmp.replace(out)
    print(f"{i}/{len(legends)} {legend['name']}", flush=True)
