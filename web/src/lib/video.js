// Offer videos (Dec 2026). Two ways, one per video:
//  - upload from the phone: up to 15 seconds, shrunk on the phone (about 480p, no sound) before it is sent, so a
//    15-second clip is about 1-2 MB instead of 30-50 MB;
//  - a YouTube or Instagram link: nothing is stored by LastPick. It plays INSIDE the app (an embedded player in a
//    sealed frame that can't open Instagram or YouTube), so customers stay in LastPick.
// Every video also has a poster picture (a frame of the clip, or a "Tap to watch" card for links), kept like a photo.

export const VIDEO_MAX_SECONDS = 15;

// "https://youtu.be/abc", ".../shorts/abc", "instagram.com/reel/XYZ" -> { k: "yt" | "ig", id } (null if not a video link)
export function parseVideoLink(s) {
  const t = String(s || "").trim();
  let m = t.match(/^(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[?&#/].*)?$/i);
  if (m) return { k: "yt", id: m[1] };
  m = t.match(/^(?:https?:\/\/)?(?:www\.|m\.)?instagram\.com\/(?:[A-Za-z0-9._]+\/)?(?:reels?|p|tv)\/([A-Za-z0-9_-]{5,40})\/?(?:[?#].*)?$/i);
  if (m) return { k: "ig", id: m[1] };
  return null;
}
export const videoLabel = (vd) => (vd?.k === "yt" ? "YouTube video" : vd?.k === "ig" ? "Instagram reel" : "Video");
// the player address for a link (no autoplay of sound; the player stays inside LastPick)
export function videoEmbedUrl(vd) {
  if (vd?.k === "yt") return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(vd.id)}?autoplay=1&playsinline=1&rel=0&modestbranding=1`;
  if (vd?.k === "ig") return `https://www.instagram.com/reel/${encodeURIComponent(vd.id)}/embed/`;
  return null;
}

const once = (el, ev) => new Promise((ok, no) => {
  const done = () => { el.removeEventListener(ev, done); el.removeEventListener("error", bad); ok(); };
  const bad = () => { el.removeEventListener(ev, done); el.removeEventListener("error", bad); no(new Error("This video can't be read on this phone. Try another one.")); };
  el.addEventListener(ev, done); el.addEventListener("error", bad);
});
const canvasToBlob = (c, type, q) => new Promise((ok) => c.toBlob(ok, type, q));

// Shrinks a video on the phone: the first 15 seconds, shorter side about 480 px, no sound, about 0.9 Mbit/s.
// Takes about as long as the clip plays. onProgress(0..1). Returns { blob, type, poster (Blob, JPEG), seconds, original, saved, trimmed }.
// signal: an AbortController's signal; Cancel stops the work at once (the promise rejects with { cancelled: true })
export async function shrinkVideo(file, { maxSec = VIDEO_MAX_SECONDS, side = 480, bitrate = 900000, onProgress, signal } = {}) {
  if (!file || !/^video\//.test(file.type || "video/")) throw new Error("Please pick a video.");
  if (file.size > 300 * 1024 * 1024) throw new Error("That video is too large. Pick a shorter one.");
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) throw new Error("This phone can't shrink videos. Paste a YouTube or Instagram link instead.");
  const types = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  const type = types.find((t) => MediaRecorder.isTypeSupported?.(t));
  if (!type) throw new Error("This phone can't shrink videos. Paste a YouTube or Instagram link instead.");
  const cancelled = () => Object.assign(new Error("Cancelled"), { cancelled: true });
  if (signal?.aborted) throw cancelled();
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
  try {
    await once(v, "loadedmetadata");
    if (!(v.videoWidth > 0)) throw new Error("This video can't be read on this phone. Try another one.");
    const seconds = Math.min(maxSec, Number.isFinite(v.duration) ? v.duration : maxSec);
    const k = Math.min(1, side / Math.min(v.videoWidth, v.videoHeight));
    const w = Math.max(2, Math.round((v.videoWidth * k) / 2) * 2), h = Math.max(2, Math.round((v.videoHeight * k) / 2) * 2);
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d");
    // the poster: a frame half a second in
    v.currentTime = Math.min(0.5, seconds / 2); await once(v, "seeked");
    g.drawImage(v, 0, 0, w, h);
    const poster = await canvasToBlob(c, "image/jpeg", 0.82);
    v.currentTime = 0; await once(v, "seeked");
    const stream = c.captureStream(30);
    // Dec 2026: keep the sound. The clip's audio goes into the recording (not to the speaker, so the phone stays
    // quiet while it works). A phone that won't allow it records without sound, as before.
    let actx = null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        actx = new AC();
        const src = actx.createMediaElementSource(v), dest = actx.createMediaStreamDestination();
        src.connect(dest);
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
        await actx.resume().catch(() => {});
        v.muted = false;
      }
    } catch { actx = null; v.muted = true; }
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: bitrate, audioBitsPerSecond: 64000 });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    const stopped = new Promise((ok) => { rec.onstop = ok; });
    rec.start(500);
    try { await v.play(); } catch { v.muted = true; await v.play(); } // a phone that blocks sound: record without it
    // draw each frame until the clip ends or reaches 15 seconds. The "ended" event and a timer also finish it: after the
    // last frame no more frame callbacks come, which used to leave a short clip stuck near 100%.
    await new Promise((ok) => {
      let done = false;
      const finish = () => { if (done) return; done = true; clearTimeout(guard); v.removeEventListener("ended", finish); onProgress?.(1); ok(); };
      const guard = setTimeout(finish, (seconds + 3) * 1000);
      v.addEventListener("ended", finish);
      signal?.addEventListener("abort", finish, { once: true });
      const step = () => {
        if (done) return;
        g.drawImage(v, 0, 0, w, h);
        onProgress?.(Math.min(1, v.currentTime / seconds));
        if (v.ended || v.currentTime >= seconds - 0.05) { finish(); return; }
        if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(step); else requestAnimationFrame(step);
      };
      step();
    });
    v.pause(); rec.stop(); await stopped;
    stream.getTracks().forEach((t) => t.stop());
    actx?.close().catch(() => {});
    if (signal?.aborted) throw cancelled();
    const blob = new Blob(chunks, { type: type.split(";")[0] });
    if (!blob.size) throw new Error("Couldn't make the video small. Try again, or paste a link instead.");
    return { blob, type: type.split(";")[0], poster, seconds: Math.round(seconds), original: file.size, saved: blob.size, trimmed: v.duration > maxSec + 0.5 };
  } finally { URL.revokeObjectURL(url); v.removeAttribute("src"); }
}

// The poster for a link: a "Tap to watch" card in the site's colours (YouTube red, Instagram pink-orange)
export async function linkPoster(vd) {
  const c = document.createElement("canvas"); c.width = 640; c.height = 640;
  const g = c.getContext("2d");
  const gr = g.createLinearGradient(0, 0, 640, 640);
  if (vd.k === "yt") { gr.addColorStop(0, "#2B0A0A"); gr.addColorStop(1, "#C4161C"); } else { gr.addColorStop(0, "#5B21B6"); gr.addColorStop(0.55, "#DB2777"); gr.addColorStop(1, "#F59E0B"); }
  g.fillStyle = gr; g.fillRect(0, 0, 640, 640);
  g.fillStyle = "rgba(255,255,255,.95)"; g.beginPath(); g.arc(320, 290, 92, 0, Math.PI * 2); g.fill();
  g.fillStyle = vd.k === "yt" ? "#C4161C" : "#BE185D"; g.beginPath(); g.moveTo(292, 240); g.lineTo(292, 340); g.lineTo(372, 290); g.closePath(); g.fill();
  g.fillStyle = "#fff"; g.textAlign = "center"; g.font = "700 40px system-ui, sans-serif"; g.fillText(videoLabel(vd), 320, 460);
  g.font = "500 30px system-ui, sans-serif"; g.fillText("Tap to watch", 320, 510);
  return canvasToBlob(c, "image/jpeg", 0.85);
}
