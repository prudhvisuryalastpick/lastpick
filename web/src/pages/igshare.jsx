// "Also post on LastPick Instagram" (Dec 2026): a switch on the partner's post screen, shown only when a LastPick
// Instagram page covers the shop's town. On by default (remembered on the phone). After the offer is posted, the app
// makes the pictures and sends them; the offer itself is posted exactly as before, whatever happens here.
import { useEffect, useState } from "react";
import { api } from "../api/index.js";
import { Toggle } from "../components.jsx";
import { instagramStatus, shareToInstagram } from "../lib/igslides.js";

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
export function useIgPosts() {
  const [map, setMap] = useState({});
  useEffect(() => { api.ownerIgPosts().then((l) => setMap(Object.fromEntries(l.map((x) => [x.id, x])))).catch(() => {}); }, []);
  return map;
}
export function IgOfferStatus({ post }) {
  if (!post) return null;
  const st = post.status;
  if (st === "posted") return <div className="small" style={{ margin: "2px 0" }}>📷 On LastPick Instagram{post.permalink && <> · <a className="link" href={post.permalink} target="_blank" rel="noopener noreferrer">Open</a></>}</div>;
  if (st === "waiting") return <div className="small muted" style={{ margin: "2px 0" }}>📷 Instagram: the LastPick team is checking it</div>;
  if (st === "queued" || st === "posting") return <div className="small muted" style={{ margin: "2px 0" }}>📷 Going up on LastPick Instagram…</div>;
  if (st === "rejected") return <div className="small" style={{ margin: "2px 0", color: "var(--bad)" }}>📷 Not posted on Instagram: {post.reason || "the LastPick team didn't approve it"}. Your offer is live in the app as usual.</div>;
  if ((st === "skipped" || st === "expired" || st === "failed") && post.reason) return <div className="small muted" style={{ margin: "2px 0" }}>📷 Not on Instagram: {post.reason}</div>;
  return null;
}

