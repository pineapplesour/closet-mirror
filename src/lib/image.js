// Browser-side image prep: re-encode to JPEG (drops camera metadata such as GPS),
// cap the long side at 1600 px (keeps uploads well under the 4 MB API limit),
// and read a garment's dominant colour from a small copy.
import { dominantColor, nameColor } from "./color.js";

export async function loadBitmap(blob) {
  if ("createImageBitmap" in window) {
    try { return await createImageBitmap(blob, { imageOrientation: "from-image" }); } catch {}
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function prepareJpeg(blob, maxSide = 1600, quality = 0.9) {
  const bmp = await loadBitmap(blob);
  const w = bmp.width, h = bmp.height;
  const s = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * s);
  c.height = Math.round(h * s);
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; // transparent PNG garments get a white backdrop
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  const out = await new Promise((r) => c.toBlob(r, "image/jpeg", quality));
  return { blob: out, width: c.width, height: c.height };
}

export async function garmentColor(blob) {
  const bmp = await loadBitmap(blob);
  const n = 64, s = n / Math.max(bmp.width, bmp.height);
  const c = document.createElement("canvas");
  c.width = Math.max(8, Math.round(bmp.width * s));
  c.height = Math.max(8, Math.round(bmp.height * s));
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(bmp, 0, 0, c.width, c.height);
  const { data } = g.getImageData(0, 0, c.width, c.height);
  const { rgb } = dominantColor(data, c.width, c.height);
  return { rgb, ...nameColor(rgb) };
}

export async function sha16(blob) {
  const buf = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(buf)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}
