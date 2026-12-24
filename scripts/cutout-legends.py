"""Menghapus background artwork legend Riftbound. Sekali jalan; legend yang sudah jadi dilewati.

    uv run --python 3.12 --with "rembg[cpu]" scripts/cutout-legends.py [--force]

Butuh `npm run cards -- --images` lebih dulu. Unduhan model pertama sekitar 214 MB.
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
    # Hanya area artwork: di atas label nama, di dalam tepi kartu.
    art = card.crop((int(w * 0.03), int(h * 0.03), int(w * 0.97), int(h * 0.64)))
    cut = remove(art, session=session)
    box = cut.getchannel("A").point(lambda a: 255 if a > 40 else 0).getbbox()
    if not box:
        print(f"GAGAL {legend['name']}: tidak ada objek terdeteksi", flush=True)
        continue
    tmp = out.with_suffix(".tmp")
    # Tepi bawah dipertahankan agar gambar menempel ke papan skor.
    cut.crop((box[0], box[1], box[2], art.height)).save(tmp, "WEBP", quality=90)
    tmp.replace(out)
    print(f"{i}/{len(legends)} {legend['name']}", flush=True)
