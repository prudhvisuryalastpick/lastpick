// Admin panel → Instagram (Dec 2026): LastPick's district Instagram pages. Partners' posts go to the page for their
// town, with the pictures the Partner app made (the offer as customers see it). A page with "Approve before posting" ON
// keeps them here until an admin approves; OFF: they go up by themselves. Super admins add pages and set the switch.
import { useEffect, useState } from "react";
import { api } from "../api/index.js";
import { Empty, Spinner, useLive } from "../components.jsx";
import { CATEGORIES, categoryOf } from "../lib/config.js";
import { errText } from "../lib/format.js";

const BOX = { background: "#fff", border: "1px solid #DCE4E4", borderRadius: 14, padding: 16, marginBottom: 14 };
const when = (ms) => (ms ? new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }) : "");

export function AdminInstagram({ toast, isAdmin }) {
  const [view, setView] = useState("waiting");
  const [st, setSt] = useState(null);
  const loadSt = () => api.adminIgSettings().then(setSt).catch((e) => toast(errText(e)));
  useLive(loadSt, []);
  if (!st) return <Spinner />;
  const views = [["waiting", "Waiting", st.waiting || ""], ["posted", "Posted"], ["removal", "Needs removal", st.needsRemoval || ""], ["rejected", "Rejected"], ["failed", "Couldn't post"], ["skipped", "Skipped"], ...(isAdmin ? [["pages", "Pages", st.broken ? "!" : ""]] : [])];
  return (
    <>
      <div style={{ ...BOX, display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 240 }}>
          <b>{st.on ? "🟢 Posting to Instagram is on" : "⚪ Posting to Instagram is off"}</b>
          <div className="small muted">{st.connected} of {st.pages} page{st.pages === 1 ? "" : "s"} connected. Partners' offers go to the page for their town (one post a shop a day). Pages with "Approve before posting" ON wait here for your OK.</div>
        </div>
        {isAdmin && <button type="button" className={"btn sm " + (st.on ? "ghost" : "main")} disabled={!st.on && !st.connected} title={!st.connected ? "Connect a page first" : ""}
          onClick={async () => { try { await api.adminIgSwitch(!st.on); loadSt(); toast(st.on ? "Instagram posting switched off" : "Instagram posting switched on"); } catch (e) { toast(errText(e)); } }}>
          {st.on ? "Switch off" : "Switch on"}</button>}
      </div>
      <div className="adm-chips">{views.map(([id, l, n]) => (
        <button key={id} type="button" className={"chip small " + (view === id ? "on" : "")} aria-pressed={view === id} onClick={() => setView(id)}>{l}{n ? <> <b>{n}</b></> : null}</button>))}</div>
      {st.broken > 0 && <div className="banner warn" style={{ margin: "0 0 12px" }}>⚠️<span><b>{st.broken} Instagram page{st.broken > 1 ? "s" : ""} need{st.broken > 1 ? "" : "s"} reconnecting.</b> Instagram stopped accepting the key, so posts can't go up. Make a new key on developers.facebook.com and paste it in Pages → Edit.</span></div>}
      {view === "pages" ? <IgPages toast={toast} onChange={loadSt} /> : view === "waiting" ? <IgWaiting toast={toast} onChange={loadSt} /> : view === "removal" ? <IgRemoval toast={toast} onChange={loadSt} /> : <IgDone status={view} toast={toast} />}
    </>
  );
}

function IgWaiting({ toast, onChange }) {
  const [list, setList] = useState(null);
  const load = (first) => api.adminIgPosts("waiting").then((l) => setList((old) => (first || !old ? l : l))).catch((e) => { toast(errText(e)); setList([]); });
  useLive(load, [], 60000);
  if (!list) return <Spinner />;
  if (!list.length) return <Empty icon="📸" title="Nothing waiting">Posts for pages with "Approve before posting" ON appear here as soon as the partner posts.</Empty>;
  return <div className="ig-list">{list.map((p) => <IgPostCard key={p.id} p={p} toast={toast} onDone={() => { setList((l) => l.filter((x) => x.id !== p.id)); onChange(); }} />)}</div>;
}

function IgPostCard({ p, toast, onDone }) {
  const [slides, setSlides] = useState(null);
  const [videos, setVideos] = useState([]);
  const [i, setI] = useState(0);
  const [caption, setCaption] = useState(p.caption);
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState(p.items || []);
  const [kind, setKind] = useState(p.kind);
  const [title, setTitle] = useState(p.title);
  const [round, setRound] = useState(0);
  useEffect(() => { let alive = true; api.adminIgSlides(p.id).then((r) => { if (alive) { setSlides(r.slides); setVideos(r.videos || []); } }).catch(() => alive && setSlides([])); return () => { alive = false; }; }, [p.id, round]);
  // a several-offers post: leave one offer out (the partner sees why on that offer); the post text is written again
  const [dropping, setDropping] = useState(null);
  const [dropReason, setDropReason] = useState("");
  const drop = async () => {
    setBusy(true);
    try {
      const r = await api.adminIgDrop(p.id, dropping.id, dropReason);
      if (r.empty || r.status === "rejected") { toast("Nothing left in this post: rejected. The partner sees the reason."); onDone(); return; }
      setItems(r.items); setCaption(r.caption); setKind(r.kind); setTitle(r.title); setI(0); setSlides(null); setRound((x) => x + 1); setDropping(null); setDropReason("");
      toast(`"${dropping.title}" left out. The partner sees the reason on that offer.`);
    } catch (e) { toast(errText(e)); } finally { setBusy(false); }
  };
  const approve = async () => {
    setBusy(true);
    try { await api.adminIgApprove(p.id, caption); toast(`Sending to ${p.page.name}…`); onDone(); }
    catch (e) { toast(errText(e)); } finally { setBusy(false); }
  };
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [trusted, setTrusted] = useState(!!p.shop.trusted);
  const reject = async () => { setBusy(true); try { await api.adminIgReject(p.id, reason); toast("Rejected. The partner sees the reason on the offer."); onDone(); } catch (e) { toast(errText(e)); } finally { setBusy(false); } };
  const trust = async (v) => { try { await api.adminIgTrust(p.shop.id, v); setTrusted(v); toast(v ? `${p.shop.name} is trusted: posts go up by themselves on pages with approval OFF` : `${p.shop.name} is no longer trusted`); } catch (e) { toast(errText(e)); } };
  const n = slides?.length || 0;
  return (
    <div style={{ ...BOX, display: "flex", gap: 18, flexWrap: "wrap" }}>
      <div style={{ width: 240, flex: "none" }}>
        {!slides ? <div style={{ width: 240, height: 300, display: "grid", placeItems: "center" }}><Spinner /></div>
          : n ? (videos.includes(Math.min(i, n - 1)) ? <video src={slides[Math.min(i, n - 1)]} controls muted playsInline style={{ width: 240, height: 300, borderRadius: 12, display: "block", objectFit: "cover", background: "#000" }} />
            : <img src={slides[Math.min(i, n - 1)]} alt={`Instagram picture ${i + 1} of ${n}`} style={{ width: 240, height: 300, borderRadius: 12, display: "block", objectFit: "cover" }} />)
          : <div className="small muted" style={{ width: 240, height: 300, display: "grid", placeItems: "center", background: "#F1F4F4", borderRadius: 12 }}>No pictures</div>}
        {n > 1 && <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 6 }}>
          <button type="button" className="btn ghost sm" disabled={i === 0} onClick={() => setI(i - 1)} aria-label="Previous picture">◀</button>
          <span className="small muted">{i + 1} / {n}</span>
          <button type="button" className="btn ghost sm" disabled={i >= n - 1} onClick={() => setI(i + 1)} aria-label="Next picture">▶</button></div>}
      </div>
      <div style={{ flex: 1, minWidth: 260 }}>
        <div className="small muted">To <b>{p.page.name}</b>{p.page.username ? ` (@${p.page.username})` : ""} · {when(p.createdAt)} · {kind === "reel" ? "🎬 Reel" : kind === "carousel" ? `🖼️ ${n} pictures` : "🖼️ Photo"}</div>
        <div style={{ margin: "4px 0 8px" }}><b>{title}</b> · {p.shop.name}, {[p.shop.area, p.shop.city].filter(Boolean).join(", ")}</div>
        {items.length > 1 && <div style={{ margin: "0 0 10px" }}>
          <div className="small muted" style={{ marginBottom: 4 }}>{items.filter((x) => !x.dropped).length} offers in this post (same date and time). Leave out any that isn't right:</div>
          {items.map((x) => (
            <div key={x.id} style={{ display: "flex", gap: 8, alignItems: "center", padding: "4px 0", opacity: x.dropped ? 0.5 : 1 }}>
              <button type="button" className="chip small" disabled={!x.slides.length} onClick={() => setI(x.slides[0] ?? 0)} title="Show its picture">{x.video ? "🎬" : "🖼️"} {x.slides.length ? x.slides.map((k) => k + 1).join(", ") : "–"}</button>
              <span className="small" style={{ flex: 1 }}>{x.title}{x.dropped && <span style={{ color: "#c92a2a" }}> · left out: {x.dropped}</span>}</span>
              {!x.dropped && items.filter((y) => !y.dropped).length > 1 && <button type="button" className="btn ghost sm" disabled={busy} onClick={() => { setDropping(x); setDropReason(""); }}>Leave out…</button>}
            </div>))}
          {dropping && <div style={{ marginTop: 6, padding: 10, background: "#FFF5F5", borderRadius: 10 }}>
            <div className="small" style={{ marginBottom: 6 }}>Leave out <b>{dropping.title}</b>. The rest still go up.</div>
            <div className="adm-chips" style={{ margin: "0 0 6px" }}>{["Prices are not visible on the photo", "The photo is not clear", "The photo isn't of this offer", "Not suitable for Instagram"].map((r) => (
              <button key={r} type="button" className={"chip small " + (dropReason === r ? "on" : "")} onClick={() => setDropReason(r)}>{r}</button>))}</div>
            <input value={dropReason} onChange={(e) => setDropReason(e.target.value)} placeholder="Reason the partner will see" maxLength={200} style={{ width: "100%" }} />
            <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
              <button type="button" className="btn danger sm" disabled={busy || !dropReason.trim()} onClick={drop}>Leave it out</button>
              <button type="button" className="btn ghost sm" disabled={busy} onClick={() => setDropping(null)}>Cancel</button></div>
          </div>}
        </div>}
        <label className="small muted" htmlFor={`cap-${p.id}`}>Post text (no phone numbers or e-mails)</label>
        <textarea id={`cap-${p.id}`} rows={8} value={caption} onChange={(e) => setCaption(e.target.value)} style={{ width: "100%", fontSize: 14 }} maxLength={2200} />
        <label className="small" style={{ display: "flex", gap: 8, alignItems: "center", margin: "6px 0" }}><input type="checkbox" checked={trusted} onChange={(e) => trust(e.target.checked)} /> Trusted shop: on pages with "Approve before posting" OFF, its posts go up without checking</label>
        {rejecting ? <div style={{ marginTop: 8 }}>
          <div className="adm-chips" style={{ margin: "0 0 6px" }}>{["Prices are not visible on the photo", "The photo is not clear", "The photo isn't of this offer", "Not suitable for Instagram"].map((r) => (
            <button key={r} type="button" className={"chip small " + (reason === r ? "on" : "")} onClick={() => setReason(r)}>{r}</button>))}</div>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason the partner will see" maxLength={200} style={{ width: "100%" }} />
          <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
            <button type="button" className="btn danger sm" disabled={busy || !reason.trim()} onClick={reject}>Reject</button>
            <button type="button" className="btn ghost sm" disabled={busy} onClick={() => setRejecting(false)}>Cancel</button></div>
        </div> : <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
          <button type="button" className="btn main sm" disabled={busy || !n || !caption.trim()} onClick={approve}>✅ Approve and post</button>
          <button type="button" className="btn ghost sm" disabled={busy} onClick={() => setRejecting(true)}>Reject…</button>
        </div>}
      </div>
    </div>
  );
}

function IgDone({ status, toast }) {
  const [list, setList] = useState(null);
  useLive((first) => { if (first) setList(null); api.adminIgPosts(status).then(setList).catch((e) => { toast(errText(e)); setList([]); }); }, [status], 30000);
  if (!list) return <Spinner />;
  if (!list.length) return <Empty icon="🗂️" title="Nothing here yet" />;
  return (
    <div className="adm-table"><table>
      <thead><tr><th>Offer</th><th>Shop</th><th>Page</th><th>{status === "posted" ? "Posted" : "When"}</th><th></th></tr></thead>
      <tbody>{list.map((p) => (
        <tr key={p.id}>
          <td><b>{p.title}</b>{p.kind === "reel" && <div className="small muted">🎬 Reel</div>}{p.error && <div className="small" style={{ color: "#c92a2a" }}>{p.error}</div>}
            {p.rejectReason && <div className="small" style={{ color: "#c92a2a" }}>Rejected: {p.rejectReason}</div>}
            {p.closing && <div className="small muted">💬 {p.closing === "ended" ? "Ended" : p.closing === "stopped" ? "Stopped early" : p.closing === "removed" ? "Removed" : "No longer available"}: comment added</div>}</td>
          <td>{p.shop.name}<div className="small muted">{[p.shop.area, p.shop.city].filter(Boolean).join(", ")}</div></td>
          <td>{p.page.name}</td>
          <td className="small">{when(p.postedAt || p.approvedAt || p.createdAt)}{p.status === "queued" || p.status === "posting" ? <div className="muted">Sending…</div> : null}</td>
          <td>{p.permalink && <a className="link small" href={p.permalink} target="_blank" rel="noopener noreferrer">Open on Instagram</a>}</td>
        </tr>))}</tbody>
    </table></div>
  );
}

// posts whose offer the team removed (or whose shop was suspended): delete them in the Instagram app, then tick here
function IgRemoval({ toast, onChange }) {
  const [list, setList] = useState(null);
  useLive((first) => { if (first) setList(null); api.adminIgRemoval().then(setList).catch((e) => { toast(errText(e)); setList([]); }); }, [], 60000);
  if (!list) return <Spinner />;
  if (!list.length) return <Empty icon="✅" title="Nothing to remove">Posts whose offer was removed by the team, or whose shop was suspended, appear here.</Empty>;
  const done = async (p) => { try { await api.adminIgRemoved(p.id); setList((l) => l.filter((x) => x.id !== p.id)); onChange(); } catch (e) { toast(errText(e)); } };
  return (
    <>
      <div className="small muted" style={{ margin: "0 0 10px" }}>A comment "This offer is no longer available" is already on each post. To remove a post completely: Open on Instagram → ⋯ → Delete, then tap Deleted here.</div>
      <div className="adm-table"><table>
        <thead><tr><th>Offer</th><th>Shop</th><th>Page</th><th></th></tr></thead>
        <tbody>{list.map((p) => (
          <tr key={p.id}>
            <td><b>{p.title}</b></td>
            <td>{p.shop.name}<div className="small muted">{[p.shop.area, p.shop.city].filter(Boolean).join(", ")}</div></td>
            <td>{p.page.name}</td>
            <td style={{ whiteSpace: "nowrap" }}>{p.permalink && <a className="link small" href={p.permalink} target="_blank" rel="noopener noreferrer">Open on Instagram</a>} <button type="button" className="btn ghost sm" onClick={() => done(p)}>Deleted ✓</button></td>
          </tr>))}</tbody>
      </table></div>
    </>
  );
}

const NEW_PAGE = { id: null, name: "", state: "", towns: [], categories: [], catchAll: false, approve: true, active: true, token: "", accountId: "" };
function IgPages({ toast, onChange }) {
  const [pages, setPages] = useState(null);
  const [towns, setTowns] = useState([]);
  const [edit, setEdit] = useState(null);
  const load = () => { api.adminIgPages().then(setPages).catch((e) => { toast(errText(e)); setPages([]); }); api.adminIgTowns().then(setTowns).catch(() => {}); };
  useEffect(load, []);
  if (!pages) return <Spinner />;
  if (edit) return <IgPageForm page={edit} towns={towns} toast={toast} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); onChange(); }} />;
  return (
    <>
      <div className="small" style={BOX}>
        <b>How to connect a page</b>
        <ol style={{ margin: "6px 0 0 18px", padding: 0 }}>
          <li>Create the Instagram page (for example <i>lastpick.guntur</i>) and switch it to a <b>Business</b> account in Instagram's settings.</li>
          <li>In your LastPick app on <b>developers.facebook.com</b>, open <i>Use cases → Customize → API setup with Unified login</i>. Make the page an <i>Instagram tester</i> (Roles), then under <i>Generate access tokens</i> tap <i>Add account</i>.</li>
          <li>Tap <i>Generate token</i>, sign in to the page yourself, and copy the access key. Note the number under the account name too (the Instagram account ID).</li>
          <li>Paste it here with the towns the page covers. LastPick checks it with Instagram and keeps it locked.</li>
        </ol>
      </div>
      <button type="button" className="btn main sm" onClick={() => setEdit(NEW_PAGE)} style={{ marginBottom: 12 }}>➕ Add a page</button>
      {pages.length === 0 ? <Empty icon="📷" title="No Instagram pages yet">Add your first district page.</Empty> : (
        <div className="adm-table"><table>
          <thead><tr><th>Page</th><th>Towns</th><th>Instagram</th><th>Approve first</th><th>Last 24 h</th><th></th></tr></thead>
          <tbody>{pages.map((g) => (
            <tr key={g.id}>
              <td><b>{g.name}</b><div className="small muted">{g.state}{!g.active && " · switched off"}</div></td>
              <td className="small">{g.towns.length ? g.towns.map((k) => towns.find((t) => t.key === k)?.city || k).join(", ") : "—"}{g.catchAll && <div className="muted">+ towns without their own page</div>}{g.categories.length > 0 && <div className="muted">Only: {g.categories.map((c) => categoryOf(c)?.label || c).join(", ")}</div>}</td>
              <td>{g.keyError ? <span className="pill p-bad" title={g.keyError}>⚠️ Reconnect @{g.username}</span> : g.connected ? <span className="pill p-ok">@{g.username}</span> : <span className="pill p-mute">Not connected</span>}</td>
              <td>{g.approve ? <span className="pill">ON · you approve</span> : <span className="pill p-ok">OFF · automatic</span>}</td>
              <td className="small">{g.postedToday} of 100</td>
              <td><button type="button" className="link small" onClick={() => setEdit({ ...g, token: "" })}>Edit</button></td>
            </tr>))}</tbody>
        </table></div>)}
    </>
  );
}

function IgPageForm({ page, towns, toast, onClose, onSaved }) {
  const [f, setF] = useState(page);
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const states = [...new Set(towns.map((t) => t.state))].sort();
  const shown = towns.filter((t) => (!f.state || t.state === f.state) && (!find || t.city.toLowerCase().includes(find.toLowerCase())));
  const toggle = (k) => set("towns", f.towns.includes(k) ? f.towns.filter((x) => x !== k) : [...f.towns, k]);
  const save = async () => {
    setBusy(true);
    try {
      const body = { name: f.name, state: f.state, towns: f.towns, categories: f.categories, catchAll: f.catchAll, approve: f.approve, active: f.active, ...(f.token.trim() ? { token: f.token.trim(), accountId: (f.accountId || "").trim() } : {}) };
      const g = await api.adminIgSavePage(f.id, body);
      toast(g.connected ? `Saved. Connected to @${g.username}` : "Saved"); onSaved();
    } catch (e) { toast(errText(e)); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm(`Remove ${f.name} from LastPick? The Instagram page itself stays as it is.`)) return;
    setBusy(true);
    try { await api.adminIgDeletePage(f.id); onSaved(); } catch (e) { toast(errText(e)); } finally { setBusy(false); }
  };
  return (
    <div style={{ ...BOX, maxWidth: 720, display: "flex", flexDirection: "column", gap: 12 }}>
      <h3 style={{ margin: 0 }}>{f.id ? `Edit ${page.name}` : "Add an Instagram page"}</h3>
      <div className="fld"><label htmlFor="igp-name">Name in the panel</label><input id="igp-name" value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="LastPick Guntur" maxLength={80} /></div>
      <div className="fld"><label htmlFor="igp-state">State</label>
        <select id="igp-state" value={f.state} onChange={(e) => set("state", e.target.value)}><option value="">Pick the state</option>{states.map((x) => <option key={x}>{x}</option>)}</select></div>
      <div className="fld"><label htmlFor="igp-find">Towns this page covers ({f.towns.length} picked)</label>
        <input id="igp-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search towns" />
        <div style={{ maxHeight: 220, overflow: "auto", border: "1.5px solid #E5E5EA", borderRadius: 14, padding: "8px 12px" }}>
          {shown.length === 0 ? <div className="small muted">No towns with partners yet{f.state ? " in " + f.state : ""}.</div> : shown.map((t) => (
            <label key={t.state + t.key} className="small" style={{ display: "flex", gap: 8, alignItems: "center", padding: "4px 0" }}>
              <input type="checkbox" style={{ width: "auto", flex: "none" }} checked={f.towns.includes(t.key)} onChange={() => toggle(t.key)} />
              <span>{t.city} <span className="muted">· {t.partners} partner{t.partners === 1 ? "" : "s"}{t.page && t.page !== page.name ? ` · on ${t.page}` : ""}</span></span></label>))}
        </div></div>
      <div className="fld"><label>Categories (none picked: all categories)</label>
        <div className="adm-chips" style={{ margin: 0 }}>{CATEGORIES.map((c) => (
          <button key={c.id} type="button" className={"chip small " + (f.categories.includes(c.id) ? "on" : "")} aria-pressed={f.categories.includes(c.id)}
            onClick={() => set("categories", f.categories.includes(c.id) ? f.categories.filter((x) => x !== c.id) : [...f.categories, c.id])}>{c.icon} {c.label}</button>))}</div></div>
      <div style={{ border: "1.5px solid #E5E5EA", borderRadius: 14, padding: "10px 14px" }}>
        <label style={{ display: "flex", gap: 10, alignItems: "center", fontWeight: 700 }}><input type="checkbox" style={{ width: "auto" }} checked={f.approve} onChange={(e) => set("approve", e.target.checked)} /> Approve before posting</label>
        <div className="small muted" style={{ marginTop: 4 }}>{f.approve ? "ON: each partner post waits in the Waiting list until you approve it." : "OFF: partner posts go up on Instagram by themselves within a minute or two."}</div>
      </div>
      <label className="small" style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={f.catchAll} onChange={(e) => set("catchAll", e.target.checked)} /> Also post offers from towns that don't have their own page</label>
      <label className="small" style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={f.active} onChange={(e) => set("active", e.target.checked)} /> Page is on</label>
      <div className="fld"><label htmlFor="igp-key">Instagram access key{page.connected ? ` (connected to @${page.username}; paste a new key only to change it)` : ""}</label>
        <input id="igp-key" type="password" autoComplete="off" value={f.token} onChange={(e) => set("token", e.target.value)} placeholder={page.connected ? "••••••••  (kept)" : "Paste the key from developers.facebook.com"} /></div>
      <div className="fld"><label htmlFor="igp-acc">Instagram account ID (for keys starting with EAA)</label>
        <input id="igp-acc" inputMode="numeric" value={f.accountId || ""} onChange={(e) => set("accountId", e.target.value.replace(/\D/g, ""))} placeholder="The number Meta shows under the account name, e.g. 17841…" />
        <span className="hint">On developers.facebook.com → your app → Instagram API → Generate access tokens, the number under the account name.</span></div>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <button type="button" className="btn main sm" disabled={busy || !f.name.trim()} onClick={save}>Save</button>
        <button type="button" className="btn ghost sm" disabled={busy} onClick={onClose}>Cancel</button>
        {f.id && <button type="button" className="link small" style={{ marginLeft: "auto", color: "#c92a2a" }} disabled={busy} onClick={remove}>Remove page</button>}
      </div>
    </div>
  );
}
