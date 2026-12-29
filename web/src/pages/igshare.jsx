// "Also post on LastPick Instagram" (Dec 2026): a switch on the partner's post screen, shown only when a LastPick
// Instagram page covers the shop's town. On by default (remembered on the phone). After the offer is posted, the app
// makes the pictures and sends them; the offer itself is posted exactly as before, whatever happens here.
import { useEffect, useState } from "react";
import { api } from "../api/index.js";
import { Sheet, Spinner, Toggle } from "../components.jsx";
import { useApp } from "../state.jsx";
import { groupSlides, instagramStatus, loadForGroup, sendGroup, shareToInstagram } from "../lib/igslides.js";

const KEY = "lp-ig-share";
const saved = () => { try { return localStorage.getItem(KEY) !== "off"; } catch { return true; } };

export function useIgShare(category, editing) {
  const [st, setSt] = useState(null);
  const [on, setOnState] = useState(saved);
  useEffect(() => {
    if (editing) return;
    let alive = true;
    setSt(null);
    // the post button waits for this answer (a quick tap must not skip Instagram), but never more than 5 seconds
    const t = setTimeout(() => alive && setSt((x) => x || { available: false }), 5000);
    instagramStatus(category).then((s) => alive && setSt(s || { available: false }), () => alive && setSt({ available: false }));
    return () => { alive = false; clearTimeout(t); };
  }, [category, editing]);
  const setOn = (v) => { setOnState(v); try { localStorage.setItem(KEY, v ? "on" : "off"); } catch { /* private mode */ } };
  return { loading: !editing && st === null, available: !!st?.available && !editing, page: st?.page || null, approve: !!st?.approve, postedToday: st?.postedToday || null, on, setOn };
}

export function IgShareSwitch({ ig }) {
  if (!ig.available) return null;
  const name = ig.page?.username ? `@${ig.page.username}` : ig.page?.name || "LastPick Instagram";
  return (
    <div style={{ margin: "0 0 12px" }}>
      <Toggle on={ig.on && !ig.postedToday} onChange={ig.setOn} title="📷 Also post on LastPick Instagram"
        sub={ig.postedToday ? `Your shop's Instagram post for today is done ("${ig.postedToday}"). This offer shows in the app as usual.`
          : `Shown on ${name}, the same way customers see it in the app. One post a day per shop${ig.approve ? "; the LastPick team checks it first" : ""}.`} />
    </div>
  );
}

// after a successful post: quietly make and send the pictures; a short note when it's done
export function shareAfterPost(ig, source, id, { config, toast }) {
  if (!ig?.available || !ig.on || ig.postedToday || !id) return;
  shareToInstagram(source, id, { config }).then((r) => {
    if (r.ok) toast?.(r.status === "skipped" ? `📷 ${r.reason}` : r.status === "waiting" ? "📷 Sent to LastPick Instagram. It goes up once the team checks it." : "📷 Your offer is going up on LastPick Instagram");
  });
}

// My offers: each offer's LastPick Instagram post (on Instagram / waiting for the team / not posted and why)
export function useIgPosts(tick = 0) {
  const [map, setMap] = useState({});
  useEffect(() => { api.ownerIgPosts().then((l) => setMap(Object.fromEntries(l.map((x) => [x.id, x])))).catch(() => {}); }, [tick]);
  return map;
}
export function IgOfferStatus({ post }) {
  if (!post) return null;
  const st = post.status;
  if (st === "posted") return <div className="small" style={{ margin: "2px 0" }}>📷 On LastPick Instagram{post.together > 1 ? ` (with ${post.together - 1} other offer${post.together > 2 ? "s" : ""})` : ""}{post.permalink && <> · <a className="link" href={post.permalink} target="_blank" rel="noopener noreferrer">Open</a></>}</div>;
  if (st === "waiting") return <div className="small muted" style={{ margin: "2px 0" }}>📷 Instagram: the LastPick team is checking it</div>;
  if (st === "queued" || st === "posting") return <div className="small muted" style={{ margin: "2px 0" }}>📷 Going up on LastPick Instagram…</div>;
  if (st === "rejected") return <div className="small" style={{ margin: "2px 0", color: "var(--bad)" }}>📷 Not posted on Instagram: {post.reason || "the LastPick team didn't approve it"}. Your offer is live in the app as usual.</div>;
  if ((st === "skipped" || st === "expired" || st === "failed") && post.reason) return <div className="small muted" style={{ margin: "2px 0" }}>📷 Not on Instagram: {post.reason}</div>;
  return null;
}


// My offers → "Post on LastPick Instagram" (Dec 2026): the partner picks which of today's offers go on Instagram,
// one or several with the same date and time (one post a day per shop). A preview of the pictures, then Send.
export function IgPicker({ onSent }) {
  const { toast, config } = useApp();
  const [info, setInfo] = useState(null);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState([]); // offer ids, in post order
  const [made, setMade] = useState(null); // the pictures, once "See the post" is tapped
  const [busy, setBusy] = useState("");
  const load = () => api.ownerIgPicker().then(setInfo).catch(() => setInfo({ available: false }));
  useEffect(() => { load(); }, []);
  if (!info?.available) return null;
  const name = info.page?.username ? `@${info.page.username}` : info.page?.name || "LastPick Instagram";
  if (info.postedToday) return <div className="banner ok" style={{ margin: "0 16px 10px" }}>📷<span>Today's LastPick Instagram post is done ("{info.postedToday}"). You can post again tomorrow.</span></div>;
  const offers = info.offers || [];
  const can = offers.filter((x) => !x.why);
  if (!can.length) return null;
  const whenOf = (id) => offers.find((x) => x.id === id)?.when;
  const groups = [...new Set(offers.map((x) => x.when))].map((w) => ({ when: w, list: offers.filter((x) => x.when === w) }));
  const pickedWhen = picked.length ? whenOf(picked[0]) : null;
  const toggle = (o) => {
    setMade(null);
    if (picked.includes(o.id)) return setPicked(picked.filter((x) => x !== o.id));
    if (pickedWhen && o.when !== pickedWhen) return toast("Only offers with the same date and time go in one post");
    if (picked.length >= info.max) return toast(`Up to ${info.max} offers in one post`);
    setPicked([...picked, o.id]);
  };
  const move = (i, d) => { const a = [...picked]; [a[i], a[i + d]] = [a[i + d], a[i]]; setPicked(a); setMade(null); };
  const preview = async () => {
    setBusy("Making the pictures…");
    try { setMade(await groupSlides(await loadForGroup(picked), config)); } catch (e) { toast({ fail: e?.message || "The pictures couldn't be made" }); }
    setBusy("");
  };
  const send = async () => {
    setBusy("Sending to Instagram…");
    try {
      const r = await sendGroup(picked, made);
      toast(r.status === "skipped" ? `📷 ${r.reason}` : `📷 ${r.reason ? r.reason + " " : ""}${r.status === "waiting" ? "Sent to LastPick Instagram. It goes up once the team checks it." : "Going up on LastPick Instagram."}`);
      setOpen(false); setPicked([]); setMade(null); load(); onSent?.();
    } catch (e) { toast({ fail: e?.message || "Couldn't send. Please try again." }); }
    setBusy("");
  };
  const titleOf = (id) => offers.find((x) => x.id === id)?.title || "";
  return (
    <>
      <button type="button" className="menu-item" style={{ width: "100%", textAlign: "left" }} onClick={() => setOpen(true)}>
        📷 Post on LastPick Instagram <span className="muted small">pick today's offers for {name}</span><span className="chev">›</span>
      </button>
      {open && (
        <Sheet onClose={() => !busy && setOpen(false)}>
          <h2 className="title" style={{ fontSize: 19 }}>Post on LastPick Instagram</h2>
          {!made ? <>
            <p className="muted small" style={{ marginTop: 0 }}>Pick one offer, or several with the <b>same date and time</b>: they go up together as one post on {name}. One post a day per shop{info.approve ? "; the LastPick team checks it first" : ""}.</p>
            {groups.map((g) => {
              const other = pickedWhen && g.when !== pickedWhen;
              return (
                <div key={g.when} style={{ marginBottom: 12, opacity: other ? 0.45 : 1 }}>
                  <div className="small" style={{ fontWeight: 800, margin: "6px 0" }}>{g.when}{other ? " · different time" : ""}</div>
                  {g.list.map((o) => (
                    <label key={o.id} className="item" style={{ padding: "8px 10px", cursor: o.why ? "default" : "pointer", opacity: o.why ? 0.55 : 1 }}>
                      <input type="checkbox" disabled={!!o.why || !!other} checked={picked.includes(o.id)} onChange={() => toggle(o)} style={{ width: 20, height: 20 }} />
                      <div className="grow"><b style={{ fontSize: 14 }}>{o.video ? "🎬 " : "📷 "}{o.title}</b>{o.why && <div className="muted small">{o.why}</div>}</div>
                    </label>
                  ))}
                </div>
              );
            })}
            {picked.length > 1 && <div style={{ margin: "4px 0 12px" }}>
              <div className="small" style={{ fontWeight: 800, marginBottom: 6 }}>Order in the post</div>
              {picked.map((id, i) => (
                <div key={id} className="row" style={{ gap: 8, padding: "4px 0" }}>
                  <span className="small grow">{i + 1}. {titleOf(id)}</span>
                  <button type="button" className="chip" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
                  <button type="button" className="chip" disabled={i === picked.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
                </div>))}
            </div>}
            {busy ? <Spinner /> : <button type="button" className="btn main" disabled={!picked.length} onClick={preview} style={{ width: "100%" }}>See the post ({picked.length} offer{picked.length === 1 ? "" : "s"}) ▶</button>}
          </> : <>
            <p className="muted small" style={{ marginTop: 0 }}>This is how it looks on Instagram{made.entries.length > 1 ? " (people swipe through)" : ""}. Instagram posts can't be changed later, so check the prices on each photo.</p>
            <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 8 }}>
              {made.entries.filter((e) => !e.cover || picked.length > 0).map((e, i) => (
                <div key={i} style={{ position: "relative", flex: "0 0 auto" }}>
                  <img src={e.img} alt={`Picture ${i + 1}`} style={{ width: 150, height: 188, objectFit: "cover", borderRadius: 10, display: "block" }} />
                  {e.video && <span style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", fontSize: 40, color: "#fff", textShadow: "0 2px 8px #000" }}>▶</span>}
                  <span style={{ position: "absolute", bottom: 6, left: 6, fontSize: 10, fontWeight: 700, lineHeight: "16px", padding: "0 6px", borderRadius: 8, background: "rgba(0,0,0,.55)", color: "#fff" }}>{i + 1}/{made.entries.length}</span>
                </div>))}
            </div>
            {picked.length === 1 && offers.find((x) => x.id === picked[0])?.video && <div className="muted small" style={{ marginBottom: 8 }}>🎬 One video alone goes up as a Reel (more people see Reels).</div>}
            {busy ? <Spinner /> : <div className="gap"><button type="button" className="btn ghost" onClick={() => setMade(null)}>◀ Change</button><button type="button" className="btn main" onClick={send}>📷 Send to Instagram</button></div>}
          </>}
          {busy && <div className="muted small" style={{ textAlign: "center", marginTop: 6 }}>{busy}</div>}
        </Sheet>
      )}
    </>
  );
}
