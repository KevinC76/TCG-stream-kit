const MAX = 840;

/** Trims transparent edges and shrinks the logo, so every logo shows as large as possible on the overlay. */
export async function fitLogo(file: File): Promise<File> {
  try {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    await img.decode().finally(() => URL.revokeObjectURL(url));
    // Checking at working size is enough; large photos need not be read pixel by pixel.
    const scale = Math.min(1, (MAX * 2) / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const work = canvas(w, h);
    work.drawImage(img, 0, 0, w, h);
    const { data } = work.getImageData(0, 0, w, h);
    let [left, top, right, bottom] = [w, h, -1, -1];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (data[(y * w + x) * 4 + 3] > 12) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
    if (right < 0) return file;
    const [cw, ch] = [right - left + 1, bottom - top + 1];
    const fit = Math.min(1, MAX / Math.max(cw, ch));
    const out = canvas(Math.max(1, Math.round(cw * fit)), Math.max(1, Math.round(ch * fit)));
    out.imageSmoothingQuality = 'high';
    out.drawImage(work.canvas, left, top, cw, ch, 0, 0, out.canvas.width, out.canvas.height);
    const blob = await new Promise<Blob | null>((done) => out.canvas.toBlob(done, 'image/png'));
    return blob ? new File([blob], 'logo.png', { type: 'image/png' }) : file;
  } catch {
    return file; // the server still checks the content
  }
}

/** A stream is 1920x1080, so a larger photo only costs the laptop memory. */
export async function fitPicture(file: File): Promise<File> {
  try {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    await img.decode().finally(() => URL.revokeObjectURL(url));
    const scale = Math.max(1920 / img.naturalWidth, 1080 / img.naturalHeight);
    if (scale >= 1) return file;
    const out = canvas(Math.round(img.naturalWidth * scale), Math.round(img.naturalHeight * scale));
    // JPEG has no transparency; without this, clear parts would turn black.
    out.fillStyle = '#14171c';
    out.fillRect(0, 0, out.canvas.width, out.canvas.height);
    out.imageSmoothingQuality = 'high';
    out.drawImage(img, 0, 0, out.canvas.width, out.canvas.height);
    const blob = await new Promise<Blob | null>((done) => out.canvas.toBlob(done, 'image/jpeg', 0.88));
    return blob ? new File([blob], 'background.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file; // the server still checks the content
  }
}

function canvas(width: number, height: number) {
  const ctx = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d');
  if (!ctx) throw new Error('canvas is not available');
  return ctx;
}
