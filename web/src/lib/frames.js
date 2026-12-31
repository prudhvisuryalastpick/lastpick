// Video cover (31 Dec 2026): a few frames from a video, so the person picks the cover customers see first.
// Runs on the phone or computer; nothing is uploaded until a frame is chosen.
export async function videoFrames(blob, count = 6, { width = 720 } = {}) {
  const url = URL.createObjectURL(blob);
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
  try {
    await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error("Couldn't read the video")); setTimeout(() => no(new Error("The video took too long to open")), 15000); });
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 1;
    const w = Math.min(width, v.videoWidth || width), h = Math.round(w * ((v.videoHeight || 1) / (v.videoWidth || 1)));
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d");
    const out = [];
    for (let k = 0; k < count; k++) {
      // from about 1 second in (the very first frame is often black) to near the end
      const t = Math.min(dur - 0.05, Math.max(0.05, dur < 2 ? (dur * k) / count : 1 + ((dur - 1.2) * k) / Math.max(1, count - 1)));
      await new Promise((ok) => { v.onseeked = ok; v.currentTime = t; setTimeout(ok, 3000); });
      g.drawImage(v, 0, 0, w, h);
      const b = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.86));
      if (b) out.push({ blob: b, url: URL.createObjectURL(b), at: t });
    }
    return out;
  } finally { URL.revokeObjectURL(url); }
}
