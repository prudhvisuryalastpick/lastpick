// "Choose the cover" for a video (31 Dec 2026): frames from the video in a row; tap one, or use a photo instead.
// const [coverUi, askCover] = useCoverChoice();  …  const blob = await askCover(videoBlob, fallbackPoster);
import { useRef, useState } from "react";
import { Sheet } from "../components.jsx";
import { videoFrames } from "../lib/frames.js";

export function useCoverChoice() {
  const [st, setSt] = useState(null); // { frames, pick, fallback }
  const done = useRef(null);
  const ask = async (videoBlob, fallback) => {
    let frames = [];
    try { frames = await videoFrames(videoBlob, 6); } catch { /* this browser can't read frames: the first frame is used */ }
    if (!frames.length) return fallback;
    return new Promise((ok) => { done.current = ok; setSt({ frames, pick: Math.min(1, frames.length - 1), fallback, photo: null }); });
  };
  const finish = (blob) => { const ok = done.current; done.current = null; setSt(null); ok?.(blob); };
  const ui = st && (
    <Sheet onClose={() => finish(st.photo || st.frames[st.pick]?.blob || st.fallback)}>
      <h2 className="title" style={{ fontSize: 19 }}>Choose the cover</h2>
      <p className="muted small" style={{ marginTop: 0 }}>Customers see this picture first, before they play the video.</p>
      <div className="cover-big"><img src={st.photo ? URL.createObjectURL(st.photo) : st.frames[st.pick].url} alt="Cover" /></div>
      <div className="cover-row">{st.frames.map((f, k) => (
        <button type="button" key={k} className={"cover-f" + (!st.photo && k === st.pick ? " on" : "")} onClick={() => setSt((x) => ({ ...x, pick: k, photo: null }))} aria-label={`Frame ${k + 1}`}><img src={f.url} alt="" /></button>))}</div>
      <label className="btn ghost" style={{ marginTop: 10, cursor: "pointer" }}>Use a photo instead
        <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setSt((x) => ({ ...x, photo: f })); e.target.value = ""; }} /></label>
      <button type="button" className="btn main" style={{ marginTop: 8 }} onClick={() => finish(st.photo || st.frames[st.pick].blob)}>Use this cover</button>
    </Sheet>
  );
  return [ui, ask];
}
