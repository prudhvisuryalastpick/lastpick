// Shrink a photo to a small JPEG data URL (stored inline with the offer, ~30–120 KB).
export async function compressPhoto(file, maxSide = 900, maxChars = 190000) {
  const dataUrl = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Couldn't read that photo")); i.src = dataUrl; });
  let side = maxSide, quality = 0.75, out = "";
  for (let i = 0; i < 6; i++) {
    const s = Math.min(1, side / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    out = c.toDataURL("image/jpeg", quality);
    if (out.length <= maxChars) return out;
    side *= 0.8; quality = Math.max(0.5, quality - 0.08);
  }
  throw new Error("Photo is too large. Try a smaller one.");
}

export function dataUrlToBlob(dataUrl) {
  const [head, b64] = dataUrl.split(",");
  const type = /data:([^;]+)/.exec(head)?.[1] || "application/octet-stream";
  const bin = atob(b64); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

// length of a video file in seconds (read on the phone, nothing is uploaded)
export function videoSeconds(file) {
  return new Promise((res) => {
    const v = document.createElement("video"); v.preload = "metadata";
    const url = URL.createObjectURL(file);
    const done = (n) => { URL.revokeObjectURL(url); res(n); };
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : 0);
    v.onerror = () => done(0);
    v.src = url;
  });
}

// upload a file with progress (0-100), e.g. straight to R2 with a signed link
export function putWithProgress(url, blob, type, onProgress) {
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    if (type) x.setRequestHeader("Content-Type", type);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
    x.onload = () => (x.status >= 200 && x.status < 300 ? res() : rej(new Error("Upload failed. Please try again.")));
    x.onerror = () => rej(new Error("Upload failed. Check your internet and try again."));
    x.send(blob);
  });
}

// ---------- offer photo ----------
// One photo per offer, shrunk on the phone into two small pictures before anything is uploaded:
//   card ~480 px wide (offer lists), full ~900 px (offer page). WebP where the phone can make it, else JPEG.
// A 4 MB camera photo ends up around 15–30 KB + 40–80 KB.
async function loadImage(file) {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Couldn't read that photo. Try another one.")); i.src = url; });
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
function shrinkTo(img, maxSide, maxChars) {
  let side = maxSide, quality = 0.72, out = "";
  for (let i = 0; i < 7; i++) {
    const s = Math.min(1, side / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s));
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    out = c.toDataURL("image/webp", quality);
    if (!out.startsWith("data:image/webp")) out = c.toDataURL("image/jpeg", quality); // older iPhones can't make WebP
    if (out.length <= maxChars) return { url: out, w: c.width, h: c.height };
    side *= 0.85; quality = Math.max(0.45, quality - 0.07);
  }
  throw new Error("That photo is too large. Try another one.");
}
export const dataUrlBytes = (u) => Math.round(((u.length - u.indexOf(",") - 1) * 3) / 4);
export async function makeOfferPhoto(file) {
  if (!file || !/^image\//.test(file.type || "image/")) throw new Error("Please pick a photo.");
  if (file.size > 25 * 1024 * 1024) throw new Error("That photo is too large. Try another one.");
  const img = await loadImage(file);
  const full = shrinkTo(img, 900, 165000);
  const card = shrinkTo(img, 480, 58000);
  return { card: card.url, full: full.url, original: file.size, saved: dataUrlBytes(card.url) + dataUrlBytes(full.url), w: full.w, h: full.h };
}
// "4.2 MB", "46 KB"
export const sizeText = (b) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
