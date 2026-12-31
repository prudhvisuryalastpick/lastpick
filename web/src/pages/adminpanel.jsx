// LastPick admin panel: a side menu, one filter bar (state → city → pincode, category, search) shared by Overview,
// Partners and Areas, simple tables, and the app switches as square boxes in Settings.
import { readMapPoint } from "./shoplocation.jsx";
import { Logo } from "../lib/brand.jsx";
import { useEffect, useState } from "react";
import { api } from "../api/index.js";
import { Empty, NeedLogin, Sheet, Spinner, useLive } from "../components.jsx";
import { CATEGORIES, IS_ADMIN_APP, PLANS, categoryOf, BUS_PACKS, ADS_PACKS, packsForCategory } from "../lib/config.js";
import { ago, day, errText, prettyPhone, rupee } from "../lib/format.js";
import { navigate, useApp } from "../state.jsx";
import { AdminComplaints, AdminReports, AdminUsers, Reveal } from "./account.jsx";
import { AdminSupport } from "./impact.jsx";
import { AdminRevenue } from "./revenue.jsx";
import { AddShops } from "./addshop.jsx";
import { DEFAULT_OFFER_LISTS, SALE_CATEGORIES, useOfferLists } from "../lib/offerlists.js";

const NOFILTER = { state: "", city: "", pincode: "", category: "", q: "" };

export function Admin() {
  return <NeedLogin why="Log in as admin"><AdminPanel /></NeedLogin>;
}

function AdminPanel() {
  const { isStaff, isAdmin, profile, toast } = useApp();
  const [tab, setTab] = useState("overview");
  const [f, setF] = useState(NOFILTER);
  const [pendingCount, setPendingCount] = useState(null);
  const [changeCount, setChangeCount] = useState(null);
  useLive(() => {
    api.adminStats().then((d) => setPendingCount(d.totals?.pending ?? null)).catch(() => {});
    api.adminChangeRequests("open").then((l) => setChangeCount(l.length)).catch(() => {});
  });
  if (!isStaff) return <Empty icon="⛔" title="Admins only">Your account doesn't have admin access.</Empty>;
  const tabs = [
    ["overview", "Overview"], ["addshop", "Add shop"], ["partners", "Partners", pendingCount || ""], ["offers", "Offers"], ["changes", "Change requests", changeCount || ""], ["areas", "Areas"],
    ["reports", "Reports"], ["support", "Support"],
    ...(isAdmin ? [["complaints", "Complaints"], ["customers", "Customers"], ["banners", "Banners and boosts"], ["lists", "Offer lists"], ["plans", "Plans"], ["settings", "Settings"]] : []),
  ];
  const filtered = ["overview", "partners", "offers", "areas"].includes(tab);
  const pickPincode = (pin) => { setF((x) => ({ ...x, pincode: pin })); setTab("partners"); };
  return (
    <div className="adm">
      <nav className="adm-nav" aria-label="Admin sections">
        <div className="adm-brand"><Logo size={34} /><div><b>LastPick Admin</b>
          <div className="small">{isAdmin ? "All of India" : `Your area: ${[(profile?.regions || []).join(", "), (profile?.areaCities || []).join(", "), (profile?.areaPincodes || []).join(", ")].filter(Boolean).join(" · ") || "none yet"}`}</div></div></div>
        {tabs.map(([id, label, badge]) => (
          <button key={id} type="button" className={"adm-tab" + (tab === id ? " on" : "")} aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>
            <span>{label}</span>{badge ? <span className="adm-badge">{badge}</span> : null}</button>))}
        {IS_ADMIN_APP && <div className="adm-me small">{profile?.email}<br /><button type="button" className="link" onClick={async () => { await api.signOut(); navigate("/login"); }}>Log out</button></div>}
      </nav>
      <main className="adm-main">
        <h1 className="adm-h1">{tabs.find((t) => t[0] === tab)?.[1]}</h1>
        {filtered && <FilterBar f={f} setF={setF} />}
        {tab === "overview" && <Overview f={f} toast={toast} pickPincode={pickPincode} />}
        {tab === "addshop" && <AddShops toast={toast} />}
        {tab === "partners" && <Partners f={f} toast={toast} isAdmin={isAdmin} />}
        {tab === "offers" && <AdminOffers f={f} toast={toast} />}
        {tab === "changes" && <ChangeRequests toast={toast} isAdmin={isAdmin} onCount={setChangeCount} />}
        {tab === "areas" && <Areas f={f} toast={toast} pickPincode={pickPincode} />}
        {tab === "reports" && <AdminReports toast={toast} />}
        {tab === "support" && <AdminSupport toast={toast} />}
        {tab === "complaints" && isAdmin && <AdminComplaints toast={toast} />}
        {tab === "customers" && isAdmin && <AdminUsers toast={toast} />}
        {tab === "banners" && isAdmin && <AdminRevenue toast={toast} />}
        {tab === "lists" && isAdmin && <OfferLists toast={toast} />}
        {tab === "plans" && isAdmin && <AdminPlans toast={toast} />}
        {tab === "settings" && isAdmin && <Settings toast={toast} />}
      </main>
    </div>
  );
}

// State → city → pincode (each list narrows to the one before), category and search.
function FilterBar({ f, setF }) {
  const [areas, setAreas] = useState({ states: [], cities: [], pincodes: [] });
  useEffect(() => { api.adminAreas().then(setAreas).catch(() => {}); }, []);
  const cities = areas.cities.filter((c) => !f.state || c.state === f.state).map((c) => c.city);
  const pins = areas.pincodes.filter((p) => (!f.state || p.state === f.state) && (!f.city || p.city === f.city));
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  return (
    <section className="adm-filters" aria-label="Filters">
      <label>State<select value={f.state} onChange={(e) => set({ state: e.target.value, city: "", pincode: "" })}>
        <option value="">All states</option>{areas.states.map((s) => <option key={s}>{s}</option>)}</select></label>
      <label>City<select value={f.city} onChange={(e) => set({ city: e.target.value, pincode: "" })}>
        <option value="">All cities</option>{[...new Set(cities)].sort().map((c) => <option key={c}>{c}</option>)}</select></label>
      <label>Pincode<select value={f.pincode} onChange={(e) => set({ pincode: e.target.value })}>
        <option value="">All pincodes</option>{pins.map((p) => <option key={p.pincode} value={p.pincode}>{p.pincode}{p.area ? ` · ${p.area}` : ""}</option>)}</select></label>
      <label>Category<select value={f.category} onChange={(e) => set({ category: e.target.value })}>
        <option value="">All categories</option>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
      <label className="wide">Search<input type="search" value={f.q} placeholder="Shop, owner or phone" onChange={(e) => set({ q: e.target.value })} /></label>
      <button type="button" className="btn ghost sm" onClick={() => setF(NOFILTER)}>Clear</button>
    </section>
  );
}

const areaOnly = (f) => ({ state: f.state, city: f.city, pincode: f.pincode, category: f.category });

function Overview({ f, toast, pickPincode }) {
  const [data, setData] = useState(null);
  const key = JSON.stringify(areaOnly(f));
  useLive((first) => api.adminStats(areaOnly(f)).then(setData).catch((e) => { if (first) { toast(errText(e)); setData({ totals: {} }); } }), [key]);
  if (!data) return <Spinner />;
  const t = data.totals;
  const kpis = [
    [t.partners, "Partners"], [t.owners, "Business Pro active"], [t.ownersEnding, "Ending in 3 days"],
    [t.pending, "Waiting for KYC"], [t.liveOffers, "Live offers"],
    [t.customersRegistered, "Registered customers (all India)"],
  ];
  return (
    <>
      {t.noMapPoint > 0 && <div className="banner bad" style={{ marginBottom: 12 }}><b>📍 {t.noMapPoint} shop{t.noMapPoint > 1 ? "s have" : " has"} no map location.</b> Customers near {t.noMapPoint > 1 ? "them" : "it"} can't see {t.noMapPoint > 1 ? "their" : "its"} offers. Open Partners → "No map point" and set it.</div>}
      <div className="adm-kpis">{kpis.map(([n, l]) => <div className="adm-kpi" key={l}><div className="n">{n ?? "–"}</div><div className="l">{l}</div></div>)}</div>
      <h2 className="adm-h2">Partners and Business Pro by pincode</h2>
      <AreaTable f={f} toast={toast} pickPincode={pickPincode} />
    </>
  );
}

function Areas({ f, toast, pickPincode }) {
  return <AreaTable f={f} toast={toast} pickPincode={pickPincode} />;
}

function AreaTable({ f, toast, pickPincode }) {
  const [data, setData] = useState(null);
  const key = JSON.stringify(areaOnly(f));
  useEffect(() => { setData(null); api.adminPincodes({ state: f.state, city: f.city, category: f.category }).then(setData).catch((e) => { toast(errText(e)); setData({ pincodes: [] }); }); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return <Spinner />;
  const rows = (data.pincodes || []).filter((x) => !f.pincode || x.pincode === f.pincode);
  if (!rows.length) return <Empty icon="📍" title="No partners here">No partner matches these filters yet.</Empty>;
  const sum = (k) => rows.reduce((t, x) => t + (x[k] || 0), 0);
  return (
    <div className="adm-table"><table>
      <thead><tr><th>Pincode</th><th>Area · city</th><th>State</th><th>Partners</th><th>Verified</th><th>Waiting</th><th>Business Pro active</th><th>Ending in 3 days</th><th>Live offers</th></tr></thead>
      <tbody>
        {rows.map((x) => (
          <tr key={x.pincode}>
            <td><button type="button" className="link" onClick={() => pickPincode(x.pincode)}><b>{x.pincode}</b></button></td>
            <td>{[x.area, x.city].filter(Boolean).join(", ")}</td><td>{x.state}</td>
            <td>{x.partners}</td><td>{x.verified}</td><td>{x.pending ?? "–"}</td><td><b>{x.subs ?? "–"}</b></td><td>{x.ending ?? "–"}</td><td>{x.live ?? "–"}</td>
          </tr>))}
        <tr className="tot"><td>Total</td><td /><td /><td>{sum("partners")}</td><td>{sum("verified")}</td><td>{sum("pending")}</td><td>{sum("subs")}</td><td>{sum("ending")}</td><td>{sum("live")}</td></tr>
      </tbody>
    </table></div>
  );
}

const STATUS_CHIPS = [["all", "All"], ["nomap", "📍 No map point"], ["app", "Registered in app · to complete"], ["pending", "Waiting for KYC"], ["verified", "Verified"], ["suspended", "Suspended"], ["rejected", "Rejected"], ["expiring", "Plan ending soon"]];
const planText = (b) => {
  const now = Date.now();
  if (b.planUntil && b.planUntil > now) { const d = Math.ceil((b.planUntil - now) / 86400000); return [b.plan === "expiring" ? "warn" : "ok", d <= 3 ? `Ends in ${d} day${d === 1 ? "" : "s"}` : `Active · ${d} days`]; }
  if (b.trialEndsAt && b.trialEndsAt > now) return ["ok", `Extra days till ${day(b.trialEndsAt)}`];
  return ["mute", "No plan"];
};

// Every partner offer in the chosen area (Dec 2026): live now, a repeat waiting for its next day, or hidden by the
// partner's busy switch. Filter by state / city / pincode / category above; search by shop or offer name.
const OFFER_CHIPS = [["all", "All"], ["live", "Live now"], ["upcoming", "Starts again"], ["hidden", "Hidden (busy)"]];
function AdminOffers({ f, toast }) {
  const [list, setList] = useState(null);
  const [chip, setChip] = useState("all");
  const key = JSON.stringify(f);
  const load = (first = false) => { if (first) setList(null); api.adminOffers({ ...areaOnly(f), q: f.q }).then(setList).catch((e) => { if (first) { toast(errText(e)); setList([]); } }); };
  useLive(load, [key]);
  if (!list) return <Spinner />;
  const rows = list.filter((o) => chip === "all" || o.state === chip);
  const t = (ts) => new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
  const SITE = "https://customer.lastpick.in/#/offer/";
  return (
    <>
      <div className="adm-chips">{OFFER_CHIPS.map(([c, l]) => (
        <button key={c} type="button" className={"chip small " + (chip === c ? "on" : "")} aria-pressed={chip === c} onClick={() => setChip(c)}>{l} <b>{list.filter((o) => c === "all" || o.state === c).length}</b></button>))}</div>
      {rows.length === 0 ? <Empty icon="🗂️" title="No offers in this area right now">Pick another state, city or pincode above.</Empty> : (
        <div className="adm-table"><table>
          <thead><tr><th>Offer</th><th>Shop</th><th>Area</th><th>Category</th><th>Status</th><th>Time</th><th>Seen</th><th></th></tr></thead>
          <tbody>{rows.map((o) => (
            <tr key={o.id}>
              <td><b>{o.title}</b>{o.repeat && <div className="small muted">🔁 Day {o.repeat.day} of {o.repeat.days}</div>}{o.photos ? <div className="small muted">📷 {o.photos} photo{o.photos > 1 ? "s" : ""}</div> : null}</td>
              <td>{o.business.name}{o.business.callsOff && <div className="small muted">📵 Calls off</div>}</td>
              <td>{[o.business.area, o.business.city].filter(Boolean).join(", ")}<div className="small muted">{o.business.state} {o.business.pincode}</div></td>
              <td>{categoryOf(o.category)?.label || o.category}</td>
              <td>{o.state === "live" ? <span className="pill p-ok">Live</span> : o.state === "upcoming" ? <span className="pill">Starts again</span> : <span className="pill p-mute">Hidden (busy)</span>}</td>
              <td className="small">{o.state === "upcoming" ? <>From {t(o.startsAt)}</> : o.state === "hidden" ? <>Back {t(o.business.hiddenUntil)}</> : <>Ends {t(o.endsAt)}</>}</td>
              <td className="small">👁 {o.views} · 🙋 {o.leads}</td>
              <td><a className="link small" href={SITE + o.id} target="_blank" rel="noopener noreferrer">View</a></td>
            </tr>))}</tbody>
        </table></div>)}
    </>
  );
}

function Partners({ f, toast, isAdmin }) {
  const [list, setList] = useState(null);
  const [chip, setChip] = useState("all");
  const [sel, setSel] = useState(null);
  const key = JSON.stringify(f);
  const load = (first = false) => { if (first) setList(null); api.adminBusinesses({ ...areaOnly(f), q: f.q }).then(setList).catch((e) => { if (first) { toast(errText(e)); setList([]); } }); };
  useLive(load, [key]);
  if (!list) return <Spinner />;
  // "Registered in app": signed up in the Partner Play Store app (no payments there) and not yet complete
  const appTodo = (b) => b.viaApp && (b.status !== "verified" || (b.plan === "none" && !(b.trialEndsAt > Date.now())));
  const match = (b, c) => c === "all" || (c === "nomap" && b.noMapPoint && ["pending", "verified"].includes(b.status)) || b.status === c || (c === "expiring" && b.plan === "expiring") || (c === "app" && appTodo(b));
  const rows = list.filter((b) => match(b, chip));
  const verify = async (b) => { try { await api.setBusinessStatus(b.id, "verified", ""); toast(`${b.name} verified`); load(); } catch (e) { toast(errText(e)); } };
  return (
    <>
      <div className="adm-chips">{STATUS_CHIPS.map(([c, l]) => (
        <button key={c} type="button" className={"chip small " + (chip === c ? "on" : "")} aria-pressed={chip === c} onClick={() => setChip(c)}>{l} <b>{list.filter((b) => match(b, c)).length}</b></button>))}</div>
      {rows.length === 0 ? <Empty icon="✅" title="No partners match these filters" /> : (
        <div className="adm-table"><table>
          <thead><tr><th>Shop</th><th>Owner · phone</th><th>Category</th><th>Area</th><th>Status</th><th>Business Pro</th><th>Offers</th><th>Actions</th></tr></thead>
          <tbody>{rows.map((b) => { const [tone, ptxt] = planText(b); return (
            <tr key={b.id}>
              <td><b>{b.name}</b><div className="muted small">Joined {b.createdAt ? ago(b.createdAt) : "–"}{b.viaApp ? " · 📱 in app" : ""}</div></td>
              <td>{b.ownerName || "–"}<div className="muted small">{b.phone || "No number"}</div></td>
              <td>{(b.categories || [b.category]).map((c) => categoryOf(c)?.label || c).join(", ")}</td>
              <td>{[b.city, b.state].filter(Boolean).join(", ") || "–"}<div className="muted small">{[b.pincode, b.area].filter(Boolean).join(" · ")}</div>
                {b.noMapPoint && <span className="pill p-bad" title="Customers near this shop can't see its offers">📍 No map point</span>}</td>
              <td><span className={"pill " + (b.status === "verified" ? "p-ok" : b.status === "pending" ? "p-warn" : "p-bad")}>{b.status === "pending" ? "Waiting" : b.status}</span></td>
              <td><span className={"pill p-" + tone}>{ptxt}</span></td>
              <td>{b.liveOffers ?? 0} live · {b.pastOffers ?? 0} past</td>
              <td><div className="gap">
                {b.noMapPoint ? <button type="button" className="btn main sm" onClick={() => setSel(b)}>Set map point</button>
                  : b.status === "pending" && <button type="button" className="btn main sm" onClick={() => verify(b)}>Verify</button>}
                <button type="button" className="btn ghost sm" onClick={() => setSel(b)}>{isAdmin ? "Manage" : "Open"}</button></div></td>
            </tr>); })}</tbody>
        </table></div>)}
      <div className="muted small" style={{ marginTop: 8 }}>Showing {rows.length} of {list.length} partners</div>
      {sel && <ManagePartner b={sel} isAdmin={isAdmin} toast={toast} onClose={() => setSel(null)} onDone={() => { setSel(null); load(); }} />}
    </>
  );
}

// Partners' requests to change their locked shop details. The team checks (video KYC where needed), edits the
// details in Manage → Edit details, then marks the request done; or rejects it with a reason. The partner gets an e-mail.
const CHANGE_LABELS = { name: "Business name", phone: "Contact number", address: "Shop address", area: "Area", other: "Something else" };
function ChangeRequests({ toast, isAdmin, onCount }) {
  const [status, setStatus] = useState("open");
  const [list, setList] = useState(null);
  const [sel, setSel] = useState(null);
  const [notes, setNotes] = useState({});
  const [busy, setBusy] = useState(false);
  const load = () => api.adminChangeRequests(status).then((l) => { setList(l); if (status === "open") onCount?.(l.length); }).catch((e) => { toast(errText(e)); setList([]); });
  useLive(load, [status]);
  const open = async (r) => {
    try { const all = await api.adminBusinesses({}); const b = all.find((x) => x.id === r.businessId); if (b) setSel(b); else toast("Partner not found"); } catch (e) { toast(errText(e)); }
  };
  const resolve = async (r, st) => {
    setBusy(true);
    try { await api.adminResolveChange(r.id, st, (notes[r.id] || "").trim()); toast(st === "done" ? "Marked done. The partner gets an e-mail." : "Rejected. The partner gets an e-mail."); load(); } catch (e) { toast(errText(e)); }
    setBusy(false);
  };
  return (
    <>
      <div className="muted small" style={{ marginBottom: 8 }}>Shop details are locked for partners. Check the request (video KYC where needed), change the details with <b>Edit details</b>, then mark it done.</div>
      <div className="adm-chips">{[["open", "Waiting"], ["done", "Done"], ["rejected", "Rejected"]].map(([c, l]) => (
        <button key={c} type="button" className={"chip small " + (status === c ? "on" : "")} aria-pressed={status === c} onClick={() => { setList(null); setStatus(c); }}>{l}</button>))}</div>
      {!list ? <Spinner /> : list.length === 0 ? <Empty icon="✅" title={status === "open" ? "No change requests waiting" : "Nothing here"} /> : (
        <div className="adm-table"><table>
          <thead><tr><th>Shop</th><th>Change</th><th>Now</th><th>New details</th><th>Reason</th><th>{status === "open" ? "Actions" : "Result"}</th></tr></thead>
          <tbody>{list.map((r) => (
            <tr key={r.id}>
              <td><b>{r.businessName}</b><div className="muted small">{r.city || ""} · {ago(r.createdAt)}</div></td>
              <td>{CHANGE_LABELS[r.field] || r.field}</td>
              <td className="small">{r.field === "phone" && r.current ? prettyPhone(r.current) : r.current || "–"}</td>
              <td className="small" style={{ whiteSpace: "pre-wrap" }}>{r.details}</td>
              <td className="small">{r.reason}</td>
              <td>{status === "open" ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 200 }}>
                  <button type="button" className="btn ghost sm" onClick={() => open(r)}>{isAdmin ? "Edit details" : "Open partner"}</button>
                  {isAdmin && <>
                    <input value={notes[r.id] || ""} onChange={(e) => setNotes((x) => ({ ...x, [r.id]: e.target.value }))} placeholder="Note to partner (needed to reject)" aria-label="Note to partner" />
                    <div className="gap">
                      <button type="button" className="btn main sm" disabled={busy} onClick={() => resolve(r, "done")}>Mark done</button>
                      <button type="button" className="btn ghost sm" disabled={busy || (notes[r.id] || "").trim().length < 3} onClick={() => resolve(r, "rejected")}>Reject</button>
                    </div></>}
                </div>) : <span className="small">{r.status === "done" ? "Done" : "Rejected"}{r.note ? ` · ${r.note}` : ""}<div className="muted">{r.decidedAt ? ago(r.decidedAt) : ""}</div></span>}</td>
            </tr>))}</tbody>
        </table></div>)}
      {sel && <ManagePartner b={sel} isAdmin={isAdmin} toast={toast} onClose={() => setSel(null)} onDone={() => setSel(null)} />}
    </>
  );
}

// One partner: status (verify / reject / suspend, with a note) and, for super admins, Business Pro days.
// A shop's map point: customers within 30 km of it see its offers. Without one, nobody near it does. Nothing here
// runs by itself: the team presses Find location again, or pastes the shop's Google Maps link (or the two numbers).
function MapPointBox({ b, toast, onDone }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [shortPt, setShortPt] = useState(null); // a short maps.app.goo.gl link, opened by our server
  const pt = readMapPoint(text) || shortPt;
  const short = /goo\.gl|maps\.app/i.test(text) && !readMapPoint(text);
  const go = async (fn, msg) => { setBusy(true); try { await fn(); toast(msg); onDone(); } catch (e) { toast(errText(e)); setBusy(false); } };
  return (
    <div className="panel mappoint" style={{ marginTop: 12, padding: 12, ...(b.noMapPoint ? { border: "2px solid var(--bad)", background: "var(--bad-soft)" } : {}) }}>
      <b>📍 Map point</b>
      {b.noMapPoint
        ? <div className="small" style={{ margin: "4px 0 8px" }}><b className="bad-text">Not set.</b> Customers near this shop can't see its offers, and it can't be verified until it's set. Check the spot with the partner, then set it.</div>
        : <div className="small" style={{ margin: "4px 0 8px" }}>Set at {Number(b.lat).toFixed(5)}, {Number(b.lng).toFixed(5)} · <a className="link" href={`https://www.google.com/maps?q=${b.lat},${b.lng}`} target="_blank" rel="noopener noreferrer">Check on Google Maps</a></div>}
      <div className="gap" style={{ flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" className="btn ghost sm" disabled={busy} onClick={() => go(() => api.adminLocateBusiness(b.id), "Map point found from the address")}>Find location again</button>
      </div>
      <div className="fld" style={{ marginTop: 8 }}><label>Or paste the shop's Google Maps link, or latitude, longitude</label>
        <input value={text} placeholder="https://www.google.com/maps/place/…/@17.5366,78.3644,17z   or   17.5366, 78.3644" onChange={(e) => { setText(e.target.value); setShortPt(null); }} /></div>
      {short && !shortPt && <button type="button" className="btn ghost sm" style={{ marginTop: 6 }} disabled={busy} onClick={async () => { setBusy(true); try { setShortPt(await api.resolveMapLink(text.trim())); } catch (e) { toast(errText(e)); } setBusy(false); }}>Read this short link</button>}
      {pt && <div className="muted small">Found {pt.lat.toFixed(5)}, {pt.lng.toFixed(5)} · <a className="link" href={`https://www.google.com/maps?q=${pt.lat},${pt.lng}`} target="_blank" rel="noopener noreferrer">check it</a></div>}
      <button type="button" className="btn main sm" style={{ marginTop: 8 }} disabled={busy || !pt} onClick={() => go(() => api.adminSetMapPoint(b.id, pt.lat, pt.lng), "Map point saved")}>Save map point</button>
    </div>
  );
}

function ManagePartner({ b, isAdmin, toast, onClose, onDone }) {
  const [note, setNote] = useState("");
  const [free, setFree] = useState(7);
  const [busy, setBusy] = useState(false);
  const [newCat, setNewCat] = useState("");
  const [why, setWhy] = useState("");
  const [newName, setNewName] = useState("");
  // edit details: every field starts with today's value; only changed ones are sent
  const start = { name: b.name || "", area: b.area || "", address: b.address || "", city: b.city || "", state: b.state || "", pincode: b.pincode || "", about: b.about || "" };
  const [ed, setEd] = useState(start);
  const [edPhone, setEdPhone] = useState("");
  const [edWhy, setEdWhy] = useState("");
  const edChanged = Object.keys(start).filter((k) => ed[k].trim() !== start[k]);
  const run = async (fn, msg) => { setBusy(true); try { await fn(); toast(msg); onDone(); } catch (e) { toast(errText(e)); setBusy(false); } };
  const status = (st) => run(() => api.setBusinessStatus(b.id, st, st === "verified" ? "" : note.trim()), `${b.name}: ${st}`);
  const plan = (action, extra, msg) => run(() => api.adminBusinessPlan(b.id, action, extra), msg);
  const [, ptxt] = planText(b);
  return (
    <Sheet onClose={onClose}>
      <h2 style={{ margin: "0 0 2px" }}>{b.name}</h2>
      <div className="muted small">{[b.address, b.area, b.city, b.state, b.pincode].filter(Boolean).join(", ")}</div>
      <div className="adm-sheetrow"><span>Phone</span><b>{b.phone ? <Reveal masked={b.phone} load={() => api.revealBusiness(b.id)} render={(c) => <>{prettyPhone(c.phone)} <a className="link" href={"tel:" + c.phone}>Call</a></>} /> : "No number"}</b></div>
      {b.flags?.length > 0 && <div className="adm-sheetrow"><span>Flags</span><b>{b.flags.join(" · ")}</b></div>}
      <MapPointBox b={b} toast={toast} onDone={onDone} />
      <div className="fld" style={{ marginTop: 10 }}><label>Note to the owner (when rejecting or suspending)</label><input value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <div className="gap" style={{ flexWrap: "wrap" }}>
        {b.status !== "verified" && <button type="button" className="btn main sm" disabled={busy || b.noMapPoint} title={b.noMapPoint ? "Set the map point first" : undefined} onClick={() => status("verified")}>Verify</button>}
        {["pending", "verified", "suspended"].includes(b.status) && <button type="button" className="btn ghost sm" disabled={busy} onClick={() => status("rejected")}>Reject</button>}
        {b.status === "verified" && <button type="button" className="btn ghost sm bc-danger" disabled={busy} onClick={() => status("suspended")}>Suspend</button>}
      </div>
      {isAdmin && <>
        <h3 style={{ margin: "16px 0 4px" }}>{b.category === "bus" ? "Bus agency plan" : "Business Pro"} · {ptxt}</h3>
        <div className="muted small">Payment received (UPI or cash). Days are added after the current last day; the partner gets a receipt e-mail. Extra days let the partner post the same way, with no payment.</div>
        <div className="adm-packs">{packsForCategory(b.category).map((p) => (
          <button key={p.days} type="button" className="btn ghost" disabled={busy} onClick={() => plan("pack", { days: p.days }, `${p.days === 1 ? "1 day" : `${p.days} days`} added`)}>{p.days === 1 ? "1 day" : `${p.days} days`} · {rupee(p.price)}</button>))}</div>
        <div className="gap" style={{ marginTop: 10, alignItems: "center" }}>
          <input type="number" min="1" max="365" value={free} onChange={(e) => setFree(Number(e.target.value))} aria-label="Extra days" style={{ width: 90 }} />
          <button type="button" className="btn ghost sm" disabled={busy || !(free >= 1 && free <= 365)} onClick={() => plan("extendTrial", { days: free }, `${free} extra days given`)}>Give extra days</button>
          <button type="button" className="btn ghost sm bc-danger" disabled={busy} onClick={() => plan("end", {}, "Plan ended")}>End plan</button>
        </div>
      </>}
      {isAdmin && <>
        <h3 style={{ margin: "16px 0 4px" }}>Change category · now {categoryOf(b.category)?.label}</h3>
        <div className="muted small">Partners can't change their own category. Their live offers end; the reason is kept in the log.</div>
        <div className="gap" style={{ marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
          <select value={newCat} onChange={(e) => setNewCat(e.target.value)} aria-label="New category" style={{ maxWidth: 200 }}>
            <option value="">New category…</option>
            {CATEGORIES.filter((c) => c.id !== b.category).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={`New shop name (optional, now "${b.name}")`} aria-label="New shop name" style={{ flex: 1, minWidth: 180 }} />
          <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Reason, e.g. ticket #LP-10241" aria-label="Reason" style={{ flex: 1, minWidth: 160 }} />
          <button type="button" className="btn dark sm" disabled={busy || !newCat || why.trim().length < 3}
            onClick={() => run(async () => { const r = await api.adminChangeCategory(b.id, newCat, why.trim(), newName.trim()); if (r.endedOffers) toast(`${r.endedOffers} live offer(s) ended`); }, `Category changed to ${categoryOf(newCat)?.label}`)}>Change category</button>
        </div>
      </>}
      {isAdmin && <>
        <h3 style={{ margin: "16px 0 4px" }}>Edit details</h3>
        <div className="muted small">Correct the shop name, address or contact number. Only what you change is saved; old and new values and the reason go in the log.</div>
        <div className="adm-edit">
          {[["name", "Shop name"], ["area", "Area / locality"], ["address", "Address"], ["city", "City / town"], ["state", "State"], ["pincode", "Pincode"]].map(([k, l]) => (
            <label key={k}>{l}<input value={ed[k]} maxLength={k === "pincode" ? 6 : k === "address" ? 300 : 120} inputMode={k === "pincode" ? "numeric" : undefined} onChange={(e) => setEd((x) => ({ ...x, [k]: e.target.value }))} /></label>
          ))}
          <label className="wide">About<textarea rows={2} value={ed.about} maxLength={1000} onChange={(e) => setEd((x) => ({ ...x, about: e.target.value }))} /></label>
          <label>New contact number (optional)<input value={edPhone} inputMode="tel" maxLength={14} placeholder="10-digit mobile" onChange={(e) => setEdPhone(e.target.value)} /></label>
          <label>Reason<input value={edWhy} placeholder="e.g. owner asked on call" onChange={(e) => setEdWhy(e.target.value)} /></label>
        </div>
        <button type="button" className="btn dark sm" style={{ marginTop: 8 }} disabled={busy || (!edChanged.length && !edPhone.trim()) || edWhy.trim().length < 3}
          onClick={() => run(async () => {
            const fields = Object.fromEntries(edChanged.map((k) => [k, ed[k].trim()]));
            if (edPhone.trim()) fields.phone = edPhone.trim();
            const r = await api.adminEditBusiness(b.id, fields, edWhy.trim());
            if (r?.mapPointNotFound) toast("The map service couldn't place the new address. Open this shop again and set its map point.");
          }, "Details saved")}>Save details{edChanged.length || edPhone.trim() ? ` (${edChanged.length + (edPhone.trim() ? 1 : 0)} change${edChanged.length + (edPhone.trim() ? 1 : 0) > 1 ? "s" : ""})` : ""}</button>
      </>}
      <button type="button" className="btn ghost" style={{ marginTop: 14, width: "100%" }} onClick={onClose}>Close</button>
    </Sheet>
  );
}

// ---------- Settings: the app switches as square boxes ----------
const toLocal = (ms) => { if (!ms) return ""; const d = new Date(ms + 5.5 * 3600000); return d.toISOString().slice(0, 16); }; // India time
const fromLocal = (v) => (v ? new Date(v + ":00+05:30").getTime() : null);

// Sign in with Google (31 Dec 2026): paste the web client ID from Google Cloud (it isn't a secret). Empty = button hidden.
function GoogleIdBox({ s, save, busy }) {
  const [v, setV] = useState(s.googleClientId || "");
  useEffect(() => setV(s.googleClientId || ""), [s.googleClientId]);
  const on = !!s.googleClientId;
  return (
    <div className="panel" style={{ marginTop: 22, maxWidth: 760 }}>
      <b>Sign in with Google</b> <span className={"pill " + (on ? "p-ok" : "p-mute")}>{on ? "ON · customers see Continue with Google" : "Not set up"}</span>
      <div className="muted small" style={{ margin: "4px 0 10px" }}>Paste the OAuth client ID (Web application) from Google Cloud. It ends in .apps.googleusercontent.com. Never paste the client secret here.</div>
      <div className="gap" style={{ flexWrap: "wrap" }}>
        <input style={{ flex: 1, minWidth: 260 }} value={v} onChange={(e) => setV(e.target.value.trim())} placeholder="1234567890-abc123.apps.googleusercontent.com" aria-label="Google client ID" />
        <button type="button" className="btn main sm" disabled={busy || v === (s.googleClientId || "")} onClick={() => save({ googleClientId: v }, v ? "Sign in with Google is on" : "Sign in with Google is off")}>Save</button>
        {on && <button type="button" className="btn ghost sm" disabled={busy} onClick={() => save({ googleClientId: "" }, "Sign in with Google is off")}>Turn off</button>}
      </div>
    </div>
  );
}

function Settings({ toast }) {
  const { refresh } = useApp();
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(false);
  const [sched, setSched] = useState(false);
  const [quick, setQuick] = useState(null); // "Back by" time and note for the Maintenance switch
  useEffect(() => { api.adminSettings().then(setS).catch((e) => { toast(errText(e)); setS({}); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return <Spinner />;
  const m = s.maintenance || { on: false, from: null, until: null, apps: ["customer", "partner"], message: "" };
  const qv = quick || { until: m.until && m.until > Date.now() ? m.until : null, message: m.message || "" };
  const save = async (patch, msg) => {
    setBusy(true);
    try { const r = await api.setAdminSettings(patch); setS(r); toast(msg); refresh?.(); } catch (e) { toast(errText(e)); }
    setBusy(false);
  };
  const now = Date.now();
  const windowRunning = !!m.from && m.from <= now && (!m.until || m.until > now);
  const maintOn = m.on || windowRunning;
  const apps = m.apps || [];
  const appNames = [apps.includes("customer") && "Customer app", apps.includes("partner") && "Partner app", apps.includes("website") && "lastpick.in"].filter(Boolean).join(" + ") || "nothing picked";
  const setApps = (a) => {
    const next = apps.includes(a) ? apps.filter((x) => x !== a) : [...apps, a];
    save({ maintenance: { ...m, apps: next } }, `Maintenance applies to: ${[next.includes("customer") && "Customer app", next.includes("partner") && "Partner app"].filter(Boolean).join(" + ") || "no app"}`);
  };
  const boxes = [
    { key: "maint", title: "Maintenance", on: maintOn, status: maintOn ? `ON · ${appNames} paused` : m.from ? `Scheduled · ${toLocal(m.from).replace("T", " ")}` : "OFF · apps working",
      text: "Shows a \"We'll be right back\" page in the apps and website picked below. The admin panel keeps working.",
      flip: () => (maintOn ? save({ maintenance: { endNow: true } }, "Maintenance is off") : save({ maintenance: { ...m, on: true, until: qv.until, message: qv.message } }, `Maintenance is on: ${appNames} paused${qv.until ? `, back by ${toLocal(qv.until).slice(11)}` : ""}`)), danger: true },
    { key: "pass", title: "Customer plan (Customer Pass)", on: !!s.customerPass, status: s.customerPass ? "ON · customers pay to see numbers" : "OFF · customers are free",
      text: `When ON, customers need a pass (${PLANS.customer.packs.map((p) => `${rupee(p.price)} / ${p.days} days`).join(", ")}) to see shop numbers.`,
      flip: () => save({ customerPass: !s.customerPass }, s.customerPass ? "Customer Pass is off: customers are free" : "Customer Pass is on") },
    { key: "free", title: "Free launch mode", on: !!s.freeMode, status: s.freeMode ? "ON · partners post free" : "OFF · partners need Business Pro",
      text: "When ON, every verified partner can post without paying. Turn it OFF when Business Pro payments start.",
      flip: () => save({ freeMode: !s.freeMode }, s.freeMode ? "Free launch mode is off" : "Free launch mode is on") },
    { key: "appsignup", title: "Registration in Partner app", on: s.partnerAppSignup !== false, status: s.partnerAppSignup !== false ? "ON · partners can register in the Play Store app" : "OFF · register button hidden in the app",
      text: "Partners who register in the Play Store app see \"Our team will contact you soon to complete your registration\" and can't post until you complete it. The website always allows registration.",
      flip: () => save({ partnerAppSignup: s.partnerAppSignup === false }, s.partnerAppSignup === false ? "Registration in the Partner app is on" : "Registration in the Partner app is off") },
    { key: "myphotos", title: "My photos (partners)", on: !!s.myPhotos, status: s.myPhotos ? "ON · partners save photos and reuse them" : "OFF · My photos hidden",
      text: "When ON, partners see My photos: every new offer photo is saved (up to 30) and they can pick saved photos when posting, without uploading again. Turning it OFF hides it; saved photos are kept.",
      flip: () => save({ myPhotos: !s.myPhotos }, s.myPhotos ? "My photos is off" : "My photos is on") },
    { key: "videos", title: "Videos in offers", on: !!s.offerVideos, status: s.offerVideos ? "ON · partners can add a 15-second video" : "OFF · photos only",
      text: "When ON, partners can add a video (up to 15 seconds from the phone, or a YouTube / Instagram link) in place of a photo. Turning it OFF stops new videos; offers already posted keep theirs.",
      flip: () => save({ offerVideos: !s.offerVideos }, s.offerVideos ? "Videos in offers are off" : "Videos in offers are on") },
    { key: "maps", title: "Maps (OpenStreetMap)", on: s.mapsOn !== false, status: s.mapsOn !== false ? "ON · maps and address lookup working" : "OFF · \"Map is paused now\" shown",
      text: "Maps and the automatic address lookup come from OpenStreetMap's free servers. If they are slow or not working, turn this OFF: Explore shows \"Map is paused now\", partners type their address and use GPS, and nothing is looked up on OpenStreetMap.",
      flip: () => save({ mapsOn: s.mapsOn === false }, s.mapsOn === false ? "Maps are on" : "Maps are off") },
    { key: "custlogin", title: "Customer sign-in", on: s.customerLogin !== false, status: s.customerLogin !== false ? "ON · customers sign up and log in" : "OFF · anyone sees offers, no sign-in",
      text: "ON is the app as it works today. OFF removes sign-up and log-in from the customer app: anyone can see offers and call shops. Reviews, reports and saved offers are hidden while it is OFF.",
      flip: () => save({ customerLogin: s.customerLogin === false }, s.customerLogin === false ? "Customer sign-in is on" : "Customer sign-in is off") },
    { key: "device", title: "One device at a time", on: s.singleDevice !== false, status: s.singleDevice !== false ? "ON · one phone app + one browser per customer" : "OFF · several devices allowed",
      text: "Each customer can be logged in on one phone app and one browser. Logging in on another phone logs out the old phone (another browser: the old browser). Partners always follow this rule.",
      flip: () => save({ singleDevice: s.singleDevice === false }, s.singleDevice === false ? "One device at a time is on" : "Customers can use several devices") },
  ];
  return (
    <>
      <div className="adm-boxes">{boxes.map((b) => (
        <div key={b.key} className={"adm-box" + (b.on ? " on" : "")}>
          <div className="adm-boxtop"><b>{b.title}</b>
            <button type="button" role="switch" aria-checked={b.on} aria-label={b.title} className={"sw " + (b.on ? "on" : "")} disabled={busy} onClick={b.flip} /></div>
          <span className={"pill " + (b.on ? (b.danger ? "p-bad" : "p-ok") : "p-mute")}>{b.status}</span>
          <div className="muted small grow">{b.text}</div>
        </div>))}</div>
      <GoogleIdBox s={s} save={save} busy={busy} />
      <div className="panel" style={{ marginTop: 22, maxWidth: 760 }}>
        <b>Categories</b>
        <div className="muted small" style={{ margin: "4px 0 12px" }}>Switch a category off to hide it from customers and stop new posts in it. Its offers are kept and show again when you switch it back on.</div>
        <div className="adm-cats">{CATEGORIES.filter((c) => c.id !== "jobs").map((c) => { const on = !(s.categoriesOff || []).includes(c.id); return (
          <div key={c.id} className={"adm-cat" + (on ? " on" : "")}>
            <span>{c.icon} <b>{c.label}</b> <span className={"pill " + (on ? "p-ok" : "p-mute")}>{on ? "ON" : "OFF"}</span></span>
            <button type="button" role="switch" aria-checked={on} aria-label={`${c.label} on or off`} className={"sw " + (on ? "on" : "")} disabled={busy}
              onClick={() => save({ categoryOff: { id: c.id, off: on } }, on ? `${c.label} is off: hidden from customers` : `${c.label} is on again`)} />
          </div>); })}</div>
      </div>
      <div className="panel" style={{ marginTop: 22, maxWidth: 760 }}>
        <b>Maintenance pauses</b>
        <div className="gap" style={{ flexWrap: "wrap", margin: "8px 0 14px" }}>{[["customer", "Customer app"], ["partner", "Partner app"], ["website", "Website (lastpick.in)"]].map(([a, l]) => (
          <button key={a} type="button" className={"chip small " + (apps.includes(a) ? "on" : "")} aria-pressed={apps.includes(a)} disabled={busy} onClick={() => setApps(a)}>{l}</button>))}</div>
        <div className="row" style={{ flexWrap: "wrap", gap: 10 }}><b>Maintenance time shown to customers (optional)</b>
          <button type="button" className="link small" onClick={() => setSched(!sched)}>{sched ? "Hide schedule" : "Schedule a window instead"}</button></div>
        <div className="adm-filters" style={{ border: 0, padding: "8px 0 0", margin: 0 }}>
          <label>Back by (India time)<input type="datetime-local" value={toLocal(qv.until)} onChange={(e) => setQuick({ ...qv, until: fromLocal(e.target.value) })} /></label>
          <label className="wide">Note for customers<input maxLength={300} value={qv.message} placeholder="Upgrading payments. Back soon." onChange={(e) => setQuick({ ...qv, message: e.target.value })} /></label>
        </div>
        {maintOn && quick && <button type="button" className="btn dark sm" style={{ marginTop: 10 }} disabled={busy} onClick={async () => { await save({ maintenance: { until: qv.until, message: qv.message } }, qv.until ? `Customers see: back by ${toLocal(qv.until).slice(11)}` : "Time cleared: customers see \"back soon\""); setQuick(null); }}>Save time and note</button>}
        <div className="muted small" style={{ marginTop: 6 }}>{qv.until ? `Apps and lastpick.in show "Back by ${toLocal(qv.until).replace("T", " ")}", and maintenance switches off by itself then.` : "No time set: apps and lastpick.in show \"We'll be back soon\"."} Set it before switching Maintenance on, or change it while it's on.</div>
      </div>
      {sched && <MaintenanceSchedule m={m} busy={busy} save={save} />}
      <AppNotices n={s.notices} busy={busy} save={save} toast={toast} />
      <PartnerEmail toast={toast} />
      <StorageCard toast={toast} />
      <CategoryPhotos toast={toast} />
    </>
  );
}

// E-mail all partners (super admins): subject + message, preview who gets it, then send. Each partner gets one e-mail
// starting "Hi <first name>," and ending with the LastPick signature.
function PartnerEmail({ toast }) {
  const [subject, setSubject] = useState(""); const [message, setMessage] = useState("");
  const [pv, setPv] = useState(null); const [busy, setBusy] = useState(false); const [sent, setSent] = useState(null);
  const ready = subject.trim().length >= 3 && message.trim().length >= 10;
  const preview = async () => { setBusy(true); try { setPv(await api.adminPartnerEmailPreview()); } catch (e) { toast(errText(e)); } setBusy(false); };
  const send = async () => {
    setBusy(true);
    try { const r = await api.adminPartnerEmail(subject.trim(), message.trim(), pv.count); setSent(r.queued); setPv(null); setSubject(""); setMessage(""); toast(`Sending to ${r.queued} partners`); }
    catch (e) { toast(errText(e)); setPv(null); }
    setBusy(false);
  };
  return (
    <div className="panel" style={{ marginTop: 22, maxWidth: 760 }}>
      <b>E-mail all partners</b>
      <div className="muted small" style={{ margin: "4px 0 10px" }}>Goes to every verified partner with an e-mail, one e-mail each, starting "Hi &lt;name&gt;," and ending with the LastPick signature. Use it to announce changes (for example before switching Free mode off).</div>
      <div style={{ display: "grid", gap: 10 }}>
        <label className="small" style={{ display: "grid", gap: 4 }}><b>Subject</b><input maxLength={120} value={subject} style={{ font: "inherit", padding: 10, borderRadius: 10, border: "1px solid var(--line)" }} placeholder="New on LastPick: invite customers in one tap" onChange={(e) => { setSubject(e.target.value); setPv(null); }} /></label>
        <label className="small" style={{ display: "grid", gap: 4 }}><b>Message</b><textarea rows={6} maxLength={4000} value={message} placeholder="Write your message here…" onChange={(e) => { setMessage(e.target.value); setPv(null); }} style={{ width: "100%", font: "inherit", padding: 10, borderRadius: 10, border: "1px solid var(--line)" }} /></label>
      </div>
      {!pv ? <button type="button" className="btn dark sm" style={{ marginTop: 10 }} disabled={busy || !ready} onClick={preview}>Preview recipients</button>
        : <div style={{ marginTop: 10 }}>
          <div className="small"><b>{pv.count} verified partner{pv.count === 1 ? "" : "s"}</b> will get this e-mail{pv.sample?.length ? `, for example ${pv.sample.map((x) => `${x.name} (${x.email})`).join(", ")}` : ""}.</div>
          <div className="gap" style={{ marginTop: 8 }}>
            <button type="button" className="btn main sm" disabled={busy || !pv.count} onClick={send}>Send to {pv.count} partner{pv.count === 1 ? "" : "s"}</button>
            <button type="button" className="btn ghost sm" disabled={busy} onClick={() => setPv(null)}>Cancel</button>
          </div></div>}
      {sent != null && <div className="banner ok" style={{ marginTop: 10 }}>✓ Sending to {sent} partners. It takes a few minutes; each send is recorded in the audit log.</div>}
    </div>
  );
}

// Home category photos: 5 per category, from R2. Tap one to replace it (shrunk to 160 px on this device first).
const PHOTO_CATS = ["food", "bakery", "icecream", "stay", "beauty", "makeup", "photography", "fashion", "appliances", "bus", "rentals", "ads"];
function CategoryPhotos({ toast }) {
  const { config } = useApp();
  const [cat, setCat] = useState("food");
  const [busy, setBusy] = useState(0);
  const photos = config?.categoryPhotos?.[cat] || [];
  const offerPic = config?.offerPhotos?.[cat];
  const offerSlot = !["bus", "ads", "rentals", "food", "bakery", "icecream"].includes(cat); // these rotate through 5 fixed pictures
  const replace = async (slot, file) => {
    if (!file) return;
    setBusy(slot);
    try { await api.adminCategoryPhoto(cat, slot, await api.categoryPhotoFrom(file, slot === "offer")); toast(slot === "offer" ? "Offer picture saved" : `Photo ${slot} replaced`); window.dispatchEvent(new Event("lastpick-recheck")); }
    catch (e) { toast(errText(e)); }
    setBusy(0);
  };
  return (
    <div className="adm-card" style={{ marginTop: 16 }}>
      <div className="row" style={{ flexWrap: "wrap", gap: 10 }}><b>Category photos on Home</b>
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category" style={{ maxWidth: 220 }}>
          {PHOTO_CATS.map((id) => <option key={id} value={id}>{id === "rentals" ? "Rentals" : categoryOf(id)?.label}</option>)}</select></div>
      <div className="muted small" style={{ margin: "6px 0 10px" }}>Each tile on Home fades through these 5 photos. Tap one to replace it. Photos are shrunk to 160 px (a few KB) and stored in R2.</div>
      {!photos.length ? <div className="muted">Photo storage isn't set up yet.</div>
        : <div className="gap" style={{ flexWrap: "wrap" }}>{photos.map((src, k) => (
          <label key={k} className={"catphoto" + (busy === k + 1 ? " is-busy" : "")} title={`Replace photo ${k + 1}`}>
            <img src={src} alt={`Photo ${k + 1}`} width="96" height="96" />
            <span>{busy === k + 1 ? "Uploading…" : `Replace ${k + 1}`}</span>
            <input type="file" accept="image/*" style={{ display: "none" }} disabled={!!busy} onChange={(e) => replace(k + 1, e.target.files?.[0])} />
          </label>))}</div>}
      {photos.length > 0 && offerSlot && offerPic && <>
        <div className="row" style={{ marginTop: 16 }}><b>Picture on every {categoryOf(cat)?.label || "Rentals"} offer</b></div>
        <div className="muted small" style={{ margin: "6px 0 10px" }}>One common picture shown on all offers of this category, in both apps. Use a picture of the whole category (for Food: a table with many dishes), never one dish or item, so it never looks like the wrong product. Free-to-use photos only (StockCake, Pexels, Unsplash, Pixabay), no brand names or logos. </div>
        <label className={"catphoto offerpic" + (busy === "offer" ? " is-busy" : "")} title="Set the offer picture">
          <img src={offerPic} alt="Offer picture" width="160" height="160" />
          <span>{busy === "offer" ? "Uploading…" : "Replace offer picture"}</span>
          <input type="file" accept="image/*" style={{ display: "none" }} disabled={!!busy} onChange={(e) => replace("offer", e.target.files?.[0])} />
        </label></>}
    </div>
  );
}

// Database size, partner history (last 30 days in the database; older records deleted nightly) and the last clean-up.
const mb = (b) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(2)} GB` : b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(0.1, (b || 0) / 1024).toFixed(1)} KB`);
function StorageCard({ toast }) {
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.adminStorage?.().then(setSt).catch(() => setSt(false)); }, []);
  if (!st) return null;
  const lm = st.lastMove;
  const moveNow = async () => { setBusy(true); try { setSt(await api.adminStorageMoveNow()); toast("Old history cleaned up"); } catch (e) { toast(errText(e)); } setBusy(false); };
  const tiles = [["Database", mb(st.dbBytes), "Free plan 500 MB · Pro 8 GB"], ["Live offers", st.liveOffers, "Removed when the timer ends"],
    [`Last ${st.dbDays} days`, st.recentRecords, "One-line records in the database"], ["Old history files in R2", mb(st.archiveBytes), st.archiveFiles ? `${st.archiveFiles} files left from before: deleted tonight` : "None: records older than 30 days are deleted"]];
  return (
    <div className="adm-card" style={{ marginTop: 16 }}>
      <div className="row" style={{ flexWrap: "wrap", gap: 10 }}><b>Storage</b>
        <button type="button" className="btn ghost sm" disabled={busy} onClick={moveNow}>{busy ? "Cleaning…" : "Clean up old history now"}</button></div>
      <div className="adm-stats" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10, margin: "10px 0" }}>
        {tiles.map(([k, v, s]) => <div key={k} className="panel" style={{ padding: 12 }}><div className="muted small">{k}</div><b style={{ fontSize: 20 }}>{v}</b><div className="muted small">{s}</div></div>)}</div>
      {lm?.failed ? <div className="banner warn">Last clean-up had {lm.failed} problem{lm.failed > 1 ? "s" : ""}: {lm.lastError}. Nothing was deleted for those; it tries again tonight.</div>
        : <div className="muted small">{lm ? `Last clean-up ${new Date(lm.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}: ${lm.removed ?? lm.moved ?? 0} records older than 30 days deleted, ${lm.filesDeleted} old files deleted.` : "Old history is cleaned up every night at 2:30 AM."}</div>}
    </div>
  );
}

// App notices (the bell beside the Instagram icon, for logged-in people): after uploading a new AAB, the admin types its
// version here and phones with an older version see "New version available on Play Store"; plus the admin's messages.
const NO_NOTICES = { update: { customer: { latest: null }, partner: { latest: null } }, messages: [] };
const appsText = (a = []) => (a.includes("customer") && a.includes("partner") ? "Customers and partners" : a.includes("partner") ? "Partners" : "Customers");
const whenText = (ms) => new Date(ms).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
function AppNotices({ n = NO_NOTICES, busy, save, toast }) {
  const [u, setU] = useState(() => ({ customer: n.update.customer.latest || "", partner: n.update.partner.latest || "" }));
  const [msg, setMsg] = useState({ text: "", apps: ["customer", "partner"], from: null, until: null });
  const versionOf = (v) => { const s = String(v ?? "").trim().replace(/^v/i, ""); return /^\d+(\.\d+){0,3}$/.test(s) ? s : null; };
  const saveUpdate = () => {
    const c = u.customer.trim() ? versionOf(u.customer) : null, p = u.partner.trim() ? versionOf(u.partner) : null;
    if ((u.customer.trim() && !c) || (u.partner.trim() && !p)) return toast("Type the version as on the Play Console, e.g. 1.0.57 or 2.0.0");
    save({ notices: { update: { customer: { latest: c }, partner: { latest: p } } } }, "Saved: phones with an older version now see \"New version available on Play Store\"");
  };
  const add = async () => {
    if (!msg.text.trim()) return toast("Type the message first");
    await save({ notices: { addMessage: msg } }, msg.from && msg.from > Date.now() ? "Message scheduled" : "Message sent to the apps");
    setMsg({ text: "", apps: ["customer", "partner"], from: null, until: null });
  };
  const now = Date.now();
  const app = (k, l) => (
    <div className="panel" style={{ padding: 12, flex: "1 1 240px" }}>
      <b>{l}</b>
      <div className="muted small" style={{ marginTop: 4 }}>{n.update[k].latest ? `On the Play Store: ${n.update[k].latest}${n.update[k].at ? ` · since ${whenText(n.update[k].at)}` : ""}` : "No version saved yet"}</div>
      <label className="small" style={{ display: "block", marginTop: 8 }}>Latest version on the Play Store
        <input value={u[k]} placeholder="1.0.57" onChange={(e) => setU({ ...u, [k]: e.target.value })} /></label>
    </div>);
  return (
    <div className="panel" style={{ marginTop: 22, maxWidth: 760 }}>
      <b>App notices (the bell beside Instagram)</b>
      <div className="muted small" style={{ margin: "4px 0 10px" }}>Logged-in customers and partners see a bell with a red dot when there's something new. After you upload a new AAB to the Play Store, type its version here (as on the Play Console, e.g. 1.0.60): phones with an older version see "New version available on Play Store" with an Update button, until they update.</div>
      <div className="gap" style={{ flexWrap: "wrap", alignItems: "stretch" }}>
        {app("customer", "Customer app (LastPick)")}
        {app("partner", "Partner app (LastPick Partner)")}
      </div>
      <button type="button" className="btn ghost sm" style={{ marginTop: 10, width: "auto" }} disabled={busy} onClick={saveUpdate}>Save versions</button>

      <div style={{ marginTop: 24 }}><b>Messages in the bell</b></div>
      {n.messages.length === 0 ? <div className="muted small" style={{ margin: "6px 0 10px" }}>No messages yet.</div> : (
        <div style={{ margin: "8px 0 14px" }}>{n.messages.map((m) => {
          const state = m.until && m.until <= now ? "Ended" : m.from && m.from > now ? `From ${whenText(m.from)}` : "Showing";
          return (
            <div key={m.id} className="row" style={{ gap: 10, padding: "10px 0", borderTop: "1px solid var(--line)", alignItems: "flex-start" }}>
              <div style={{ minWidth: 0 }}><div>{m.text}</div>
                <div className="muted small">{appsText(m.apps)} · {state}{m.until && m.until > now ? ` · until ${whenText(m.until)}` : ""}</div></div>
              <button type="button" className="btn ghost sm" style={{ width: "auto" }} disabled={busy} onClick={() => save({ notices: { removeMessage: m.id } }, "Message removed")}>Remove</button>
            </div>);
        })}</div>)}
      <div className="gap" style={{ flexWrap: "wrap", margin: "4px 0 8px" }}>{[["customer", "Customer app"], ["partner", "Partner app"]].map(([a, l]) => (
        <button key={a} type="button" className={"chip small " + (msg.apps.includes(a) ? "on" : "")} aria-pressed={msg.apps.includes(a)} onClick={() => setMsg({ ...msg, apps: msg.apps.includes(a) ? msg.apps.filter((x) => x !== a) : [...msg.apps, a] })}>{l}</button>))}</div>
      <div className="adm-filters" style={{ border: 0, padding: 0, margin: 0 }}>
        <label className="wide">New message<input maxLength={300} value={msg.text} placeholder="Diwali week: post your festival offers early!" onChange={(e) => setMsg({ ...msg, text: e.target.value })} /></label>
        <label>From (optional, India time)<input type="datetime-local" value={toLocal(msg.from)} onChange={(e) => setMsg({ ...msg, from: fromLocal(e.target.value) })} /></label>
        <label>Until (optional)<input type="datetime-local" value={toLocal(msg.until)} onChange={(e) => setMsg({ ...msg, until: fromLocal(e.target.value) })} /></label>
      </div>
      <button type="button" className="btn dark sm" style={{ marginTop: 10, width: "auto" }} disabled={busy} onClick={add}>Add message</button>
    </div>
  );
}

function MaintenanceSchedule({ m, busy, save }) {
  const [v, setV] = useState({ from: m.from, until: m.until, message: m.message || "" });
  return (
    <div className="panel" style={{ marginTop: 14, maxWidth: 760 }}>
      <b>Schedule maintenance (India time)</b>
      <div className="adm-filters" style={{ border: 0, padding: "8px 0 0", margin: 0 }}>
        <label>From<input type="datetime-local" value={toLocal(v.from)} onChange={(e) => setV({ ...v, from: fromLocal(e.target.value) })} /></label>
        <label>Until<input type="datetime-local" value={toLocal(v.until)} onChange={(e) => setV({ ...v, until: fromLocal(e.target.value) })} /></label>
        <label className="wide">Message (optional)<input maxLength={300} value={v.message} placeholder="Quick maintenance. Deals will be back soon." onChange={(e) => setV({ ...v, message: e.target.value })} /></label>
      </div>
      <div className="gap" style={{ marginTop: 10 }}>
        <button type="button" className="btn dark sm" disabled={busy} onClick={() => save({ maintenance: { ...m, ...v } }, "Maintenance scheduled")}>Save schedule</button>
        {(m.from || m.until) && <button type="button" className="btn ghost sm" disabled={busy} onClick={() => save({ maintenance: { ...m, from: null, until: null } }, "Schedule cleared")}>Clear schedule</button>}
      </div>
      <div className="muted small" style={{ marginTop: 6 }}>Customers see a warning banner up to 24 hours before. It ends by itself at "Until".</div>
    </div>
  );
}

// ---------- Offer lists: the dropdowns partners pick from when posting, and festivals (no app update needed) ----------
const LIST_CATS = ["food", "bakery", "icecream", "stay", "beauty", "makeup", "photography", "fashion", "appliances", "bus"];
const toLines = (a) => (a || []).join("\n");
const fromLines = (t) => [...new Set(String(t || "").split("\n").map((x) => x.trim()).filter(Boolean))];
const festToText = (l) => (l || []).map((f) => `${f.name} | ${f.date} | ${(f.cats || []).join(", ")}`).join("\n");
const festFromText = (t) => String(t || "").split("\n").map((x) => x.split("|").map((y) => y.trim())).filter((x) => x[0] && /^\d{4}-\d{2}-\d{2}$/.test(x[1] || ""))
  .map(([name, date, cats]) => ({ name, date, cats: (cats || "").split(",").map((c) => c.trim()).filter(Boolean) }));

function OfferLists({ toast }) {
  const { refresh } = useApp();
  const lists = useOfferLists();
  const [cat, setCat] = useState("food");
  const [ed, setEd] = useState(() => ({
    names: Object.fromEntries(LIST_CATS.map((c) => [c, toLines(lists.names[c])])),
    items: Object.fromEntries(LIST_CATS.map((c) => [c, toLines(lists.items[c])])),
    brands: Object.fromEntries(SALE_CATEGORIES.map((c) => [c, toLines(lists.brands[c])])),
    festivals: festToText(lists.festivals),
  }));
  const [busy, setBusy] = useState(false);
  const [names, setNames] = useState(null);
  useEffect(() => { api.adminOfferNames().then(setNames).catch(() => setNames([])); }, []);
  const setPart = (part, v) => setEd((e) => ({ ...e, [part]: { ...e[part], [cat]: v } }));
  const save = async () => {
    setBusy(true);
    try {
      const offerLists = {
        names: Object.fromEntries(LIST_CATS.map((c) => [c, fromLines(ed.names[c])])),
        items: Object.fromEntries(LIST_CATS.filter((c) => c !== "bus").map((c) => [c, fromLines(ed.items[c])])),
        brands: Object.fromEntries(SALE_CATEGORIES.map((c) => [c, fromLines(ed.brands[c])])),
        festivals: festFromText(ed.festivals),
      };
      await api.setAdminSettings({ offerLists });
      await refresh?.();
      toast("Offer lists saved. Partners see them right away.");
    } catch (e) { toast(errText(e)); }
    setBusy(false);
  };
  const inList = (n) => [...fromLines(ed.items[cat] || ""), ...fromLines(ed.names[cat] || "")].some((x) => x.toLowerCase() === n);
  const others = (names || []).filter((x) => x.category === cat && !inList(x.name)).slice(0, 30);
  const box = { width: "100%", minHeight: 160, fontFamily: "inherit", fontSize: 14 };
  return (
    <div className="pad">
      <h2 style={{ marginTop: 0 }}>Offer lists</h2>
      <p className="muted small">The dropdowns partners pick from when posting. One option per line. Partners can always choose "Other" and type their own. Local ads have no lists (partners type freely).</p>
      <div className="chips wrap" style={{ marginBottom: 12 }}>{LIST_CATS.map((c) => <button key={c} className={"chip " + (cat === c ? "on" : "")} onClick={() => setCat(c)}>{categoryOf(c)?.label || c}</button>)}</div>
      <div className="two">
        <label className="fld"><span>Offer names</span><textarea style={box} value={ed.names[cat] || ""} onChange={(e) => setPart("names", e.target.value)} /></label>
        {cat !== "bus" && <label className="fld"><span>{SALE_CATEGORIES.includes(cat) ? "What's on sale" : "Items"}</span><textarea style={box} value={ed.items[cat] || ""} onChange={(e) => setPart("items", e.target.value)} /></label>}
      </div>
      {SALE_CATEGORIES.includes(cat) && <label className="fld"><span>Brands</span><textarea style={{ ...box, minHeight: 110 }} value={ed.brands[cat] || ""} onChange={(e) => setPart("brands", e.target.value)} /></label>}
      <h3>What partners type under "Other" ({categoryOf(cat)?.label}, last 30 days)</h3>
      {names == null ? <Spinner /> : others.length === 0 ? <p className="muted small">Nothing new: partners find what they need in the lists.</p> : (
        <div className="list">{others.map((x) => (
          <div key={x.name} className="row" style={{ justifyContent: "space-between", padding: "6px 0", borderBottom: "1px solid var(--line, #eee)" }}>
            <span><b>{x.name}</b> <span className="muted small">· {x.partners} partner{x.partners > 1 ? "s" : ""}, {x.times} time{x.times > 1 ? "s" : ""}</span></span>
            {cat !== "bus" && <button className="btn ghost sm" onClick={() => setPart("items", (ed.items[cat] ? ed.items[cat] + "\n" : "") + x.name.replace(/\b\w/g, (c) => c.toUpperCase()))}>Add to list</button>}
          </div>))}</div>)}
      <h3>Festivals</h3>
      <p className="muted small">One per line: <b>Name | YYYY-MM-DD | categories</b>. Partners see a festival from 14 days before its date until the day after. Please check the dates each year. Categories: food, stay, beauty, makeup, photography, fashion, appliances.</p>
      <textarea style={{ ...box, minHeight: 220 }} value={ed.festivals} onChange={(e) => setEd((x) => ({ ...x, festivals: e.target.value }))} />
      <div className="row" style={{ gap: 8, marginTop: 12 }}>
        <button className="btn main" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save offer lists"}</button>
        <button className="btn ghost" onClick={() => setEd({
          names: Object.fromEntries(LIST_CATS.map((c) => [c, toLines(DEFAULT_OFFER_LISTS.names[c])])),
          items: Object.fromEntries(LIST_CATS.map((c) => [c, toLines(DEFAULT_OFFER_LISTS.items[c])])),
          brands: Object.fromEntries(SALE_CATEGORIES.map((c) => [c, toLines(DEFAULT_OFFER_LISTS.brands[c])])),
          festivals: festToText(DEFAULT_OFFER_LISTS.festivals),
        })}>Reset to the built-in lists</button>
      </div>
    </div>
  );
}

// Admin → Plans: the packs partners can buy on the website, per group. Saved plans show at once on the website
// (tiles, plan boxes, Plans page) and the server charges exactly these prices. Partners who already paid keep their plan.
const PLAN_GROUPS = [
  ["shops", "Food, Bakery, Ice cream, Salon, Makeup, Photography, Fashion, Electronics & Home appliances, Other discounts"],
  ["rooms", "Hotels and Travel"],
  ["rentals", "Rentals (per listing)"],
];
function AdminPlans({ toast }) {
  const { refresh } = useApp();
  const [s, setS] = useState(null);
  const [plans, setPlans] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.adminSettings().then((r) => { setS(r); setPlans(JSON.parse(JSON.stringify(r.plans || {}))); }).catch((e) => toast(errText(e))); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!plans) return <Spinner />;
  const change = (g, i, k, v) => setPlans((p) => ({ ...p, [g]: p[g].map((x, j) => (j === i ? { ...x, [k]: v } : x)) }));
  const add = (g) => setPlans((p) => ({ ...p, [g]: [...p[g], { days: "", price: "" }] }));
  const remove = (g, i) => setPlans((p) => ({ ...p, [g]: p[g].filter((_, j) => j !== i) }));
  const save = async (reset) => {
    setBusy(true);
    try {
      const r = await api.setAdminSettings({ plans: reset ? null : Object.fromEntries(Object.entries(plans).map(([g, l]) => [g, l.map((x) => ({ days: Number(x.days), price: Number(x.price) }))])) });
      setS(r); setPlans(JSON.parse(JSON.stringify(r.plans || {}))); toast(reset ? "Plans reset to the defaults" : "Plans saved. The website shows them now."); refresh?.();
      try { window.dispatchEvent(new Event("lastpick-recheck")); } catch { /* ignore */ }
    } catch (e) { toast(errText(e)); }
    setBusy(false);
  };
  return (
    <div className="adplans">
      <p className="muted">The packs partners can buy on the website. Saved plans show at once on the website and are what Razorpay charges. Partners who already paid keep their current plan. The Play Store apps show no prices.</p>
      {PLAN_GROUPS.map(([g, label]) => (
        <section key={g} className="card adpg">
          <b>{label}</b>
          <div className="adprow head"><span>Days</span><span>Price (₹)</span><span>Per day</span><span /></div>
          {(plans[g] || []).map((x, i) => (
            <div key={i} className="adprow">
              <input type="number" min="1" max="365" value={x.days} onChange={(e) => change(g, i, "days", e.target.value)} aria-label="Days" />
              <input type="number" min="1" value={x.price} onChange={(e) => change(g, i, "price", e.target.value)} aria-label="Price in rupees" />
              <span className="muted small">{Number(x.days) > 0 && Number(x.price) > 0 ? `₹${Math.round((x.price / x.days) * 10) / 10}` : "–"}</span>
              <button type="button" className="btn ghost sm" onClick={() => remove(g, i)} disabled={(plans[g] || []).length <= 1} aria-label="Remove pack">✕</button>
            </div>
          ))}
          {(plans[g] || []).length < 6 && <button type="button" className="link small" onClick={() => add(g)}>+ Add a pack</button>}
        </section>
      ))}
      <div className="gap" style={{ marginTop: 12 }}>
        <button className="btn main" disabled={busy} onClick={() => save(false)}>{busy ? "Saving…" : "Save plans"}</button>
        <button className="btn ghost" disabled={busy} onClick={() => save(true)}>Reset to defaults</button>
      </div>
    </div>
  );
}
