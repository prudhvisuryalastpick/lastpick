// Admin → Add shop (Dec 2026): the LastPick team adds shops itself, district by district, and posts their offers
// for them. These shops have no login of their own; a shop can take over later by registering with the same number.
import { useEffect, useRef, useState } from "react";
import { api } from "../api/index.js";
import { Empty, Sheet, Spinner } from "../components.jsx";
import { CATEGORIES, categoryOf } from "../lib/config.js";
import { DISTRICTS, districtOfTown } from "../lib/districts.js";
import { GREATER_HYD, HYD_AREAS, HYD_DISTRICTS, HYD_ZONES, hydAreaOf } from "../lib/hydareas.js";
import { errText, prettyPhone } from "../lib/format.js";
import { offerPhotoAllowed } from "./owner.jsx";
import { makeOfferPhoto } from "../lib/image.js";
import { shrinkVideo } from "../lib/video.js";
import { useCoverChoice } from "./cover.jsx";
import { DAYS, hhmm, hoursText } from "../lib/hours.js";

const STATES = ["Andhra Pradesh", "Telangana"];
const districtName = (k) => (k === GREATER_HYD ? "Greater Hyderabad" : DISTRICTS.find((d) => d.key === k)?.name || "No district");

function DistrictSelect({ value, onChange, all, label = "District" }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      <option value="">{all ? "All districts" : "Pick the district"}</option>
      {all && <option value={GREATER_HYD}>Greater Hyderabad (all areas)</option>}
      {STATES.map((st) => <optgroup key={st} label={st}>{DISTRICTS.filter((d) => d.state === st).map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}</optgroup>)}
    </select>
  );
}

// Greater Hyderabad's areas (31 Dec 2026), with the ones the team added; shown for shops in its three districts
function useHydAreas() {
  const [l, setL] = useState(HYD_AREAS);
  const reload = () => api.hydAreas().then((r) => setL(r.areas || HYD_AREAS)).catch(() => {});
  useEffect(() => { reload(); }, []);
  return [l, reload];
}
function AreaSelect({ value, onChange, areas, label = "Hyderabad area" }) {
  return (
    <select value={value || ""} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      <option value="">No area</option>
      {HYD_ZONES.map((z) => <optgroup key={z} label={z}>{areas.filter((a) => a.zone === z).map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}</optgroup>)}
    </select>
  );
}


const MEDIA_MAX = 10, TEAM_VIDEO_SECONDS = 45;
const HALF_HOURS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
export { hoursText } from "../lib/hours.js";

// 1 Jan 2027: "Different hours on some days": tap a day, pick its own times (e.g. Sunday 10 AM – 2 PM)
function SpecialDays({ hours, setHours }) {
  const sp = hours.special || {};
  const [on, setOn] = useState(Object.keys(sp).length > 0);
  const setDay = (d, x) => setHours((h) => { const n = { ...(h.special || {}) }; if (x) n[d] = x; else delete n[d]; return { ...h, special: n }; });
  if (!on) return <button type="button" className="link small" style={{ background: "none", border: 0, padding: 0, margin: "10px 0 2px", cursor: "pointer", fontWeight: 700 }} onClick={() => setOn(true)}>＋ Different hours on some days</button>;
  return (
    <div className="spdays">
      <div className="muted small" style={{ margin: "10px 0 4px" }}>Different hours on (tap a day):</div>
      <div className="chips">{DAYS.map((d, i) => { const has = !!sp[i]; const shut = (hours.closed || []).includes(i); return <button key={d} type="button" disabled={shut} title={shut ? "Marked closed" : undefined} className={"chip small " + (has ? "on" : "")} aria-pressed={has}
        onClick={() => setDay(i, has ? null : { open: hours.open, close: hours.close })}>{d}</button>; })}</div>
      {Object.keys(sp).map(Number).filter((i) => !(hours.closed || []).includes(i)).sort().map((i) => (
        <div key={i} className="gap spday" style={{ marginTop: 8, alignItems: "center" }}>
          <b style={{ width: 40 }}>{DAYS[i]}</b>
          <select value={sp[i].open} onChange={(e) => setDay(i, { ...sp[i], open: e.target.value })} aria-label={`${DAYS[i]} opens at`}>{HALF_HOURS.map((t) => <option key={t} value={t}>Opens {hhmm(t)}</option>)}</select>
          <select value={sp[i].close} onChange={(e) => setDay(i, { ...sp[i], close: e.target.value })} aria-label={`${DAYS[i]} closes at`}>{HALF_HOURS.map((t) => <option key={t} value={t}>Closes {hhmm(t)}</option>)}</select>
        </div>))}
    </div>
  );
}

export function AddShops({ toast }) {
  const [district, setDistrict] = useState("");
  const [list, setList] = useState(null);
  const [editing, setEditing] = useState(null); // {} = a new shop, or the shop being edited
  const [posting, setPosting] = useState(null);
  const [offersOf, setOffersOf] = useState(null);
  const [areas, reloadAreas] = useHydAreas();
  const [newArea, setNewArea] = useState(false);
  const setArea = async (shop, key) => {
    try { await api.adminSetHydArea(shop.id, key); toast(key ? `${shop.name} is now in ${areas.find((a) => a.key === key)?.name || key}` : `${shop.name} has no area now`); load(); } catch (e) { toast({ fail: errText(e) }); }
  };
  const load = () => api.adminShops(district).then(setList).catch((e) => { toast({ fail: errText(e) }); setList([]); });
  useEffect(() => { setList(null); load(); }, [district]); // eslint-disable-line react-hooks/exhaustive-deps
  const stillOn = async (shop) => {
    try { const r = await api.adminShopStillOn(shop.id); toast(`${r.offers} offer${r.offers === 1 ? "" : "s"} of ${shop.name} kept live`); load(); } catch (e) { toast({ fail: errText(e) }); }
  };
  const moveTo = async (shop, key) => {
    try { await api.adminSetDistrict(shop.id, key); toast(`${shop.name} is now in ${districtName(key)}`); load(); } catch (e) { toast({ fail: errText(e) }); }
  };
  return (
    <div className="adm-sec">
      <div className="adm-row" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <h2 style={{ margin: 0, flex: 1 }}>Shops added by the team</h2>
        <DistrictSelect value={district} onChange={setDistrict} all />
        <button type="button" className="btn ghost sm" onClick={() => setNewArea(true)}>＋ New Hyderabad area</button>
        <button type="button" className="btn main sm" onClick={() => setEditing({})}>＋ Add a shop</button>
      </div>
      <p className="muted small" style={{ marginTop: 0 }}>Add a shop with its number and town, then post its offers here: up to {MEDIA_MAX} photos or videos at a time, each its own offer. Offers can have a timer (up to 24 hours) or no end time. These shops need no plan and have no daily limit.</p>
      {!list ? <Spinner /> : list.length === 0 ? <Empty icon="🏪" title={district ? `No shops in ${districtName(district)} yet` : "No shops added yet"} action={<button className="btn main" onClick={() => setEditing({})}>＋ Add a shop</button>}>Start with the shops you know best.</Empty> : (
        <table className="adm-table">
          <thead><tr><th>Shop</th><th>Category</th><th>Town</th><th>District</th><th>Hyderabad area</th><th>Live offers</th><th /></tr></thead>
          <tbody>{list.map((b) => (
            <tr key={b.id}>
              <td><b>{b.name}</b><div className="muted small">{prettyPhone(b.phone)}</div>
                {b.hours && <div className="muted small">🕘 {hoursText(b.hours)}</div>}
                <div className="small">{b.instagram && <a href={b.instagram} target="_blank" rel="noreferrer">Instagram</a>}{b.instagram && b.youtube && " · "}{b.youtube && <a href={b.youtube} target="_blank" rel="noreferrer">YouTube</a>}{b.lat == null && !b.mapsUrl && <span className="muted"> No map location yet</span>}</div></td>
              <td>{categoryOf(b.category)?.label || b.category}</td>
              <td>{b.city}{b.pincode ? ` · ${b.pincode}` : ""}</td>
              <td><DistrictSelect value={b.district || ""} onChange={(k) => moveTo(b, k)} label={`District of ${b.name}`} /></td>
              <td>{HYD_DISTRICTS.includes(b.district) ? <AreaSelect value={b.hydArea} onChange={(k) => setArea(b, k)} areas={areas} label={`Hyderabad area of ${b.name}`} /> : <span className="muted small">—</span>}</td>
              <td>{b.liveOffers}{b.askStillOn > 0 && <div><button type="button" className="chip small" onClick={() => stillOn(b)} title="Offers with no end time, live 30 days">❓ Still on? Yes</button></div>}</td>
              <td><div className="gap" style={{ flexWrap: "wrap", gap: 6 }}>
                <button type="button" className="btn main sm" onClick={() => setPosting(b)}>Post offers</button>
                <button type="button" className="btn ghost sm" onClick={() => setOffersOf(b)}>Offers</button>
                <button type="button" className="btn ghost sm" onClick={() => setEditing(b)}>Edit</button>
              </div></td>
            </tr>))}</tbody>
        </table>
      )}
      {newArea && <NewAreaSheet toast={toast} onClose={() => setNewArea(false)} onDone={() => { setNewArea(false); reloadAreas(); }} />}
      {editing && <ShopSheet shop={editing.id ? editing : null} areas={areas} district={district === GREATER_HYD ? "hyderabad" : district} toast={toast} onClose={() => setEditing(null)}
        onDone={(b, wasNew) => { setEditing(null); load(); if (wasNew) setPosting(b); }} onDeleted={() => { setEditing(null); load(); }} />}
      {posting && <PostForShop shop={posting} toast={toast} onClose={() => setPosting(null)} onDone={() => { setPosting(null); load(); }} />}
      {offersOf && <ShopOffers shop={offersOf} toast={toast} onClose={() => { setOffersOf(null); load(); }} />}
    </div>
  );
}

function NewAreaSheet({ toast, onClose, onDone }) {
  const [name, setName] = useState(""), [zone, setZone] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const save = async () => {
    setBusy(true); setErr("");
    try { const r = await api.adminAddHydArea(name, zone); toast(`${r.name} added to ${r.zone}`); onDone(); } catch (e) { setErr(errText(e)); }
    setBusy(false);
  };
  return (
    <Sheet onClose={onClose}>
      <h2 className="title" style={{ fontSize: 19 }}>New Hyderabad area</h2>
      <p className="muted small">For an area the list doesn't have yet. Customers see it in the drop-down right away.</p>
      <div className="fld"><label>Area name</label><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Bandlaguda Jagir" /></div>
      <div className="fld"><label>Zone</label><select value={zone} onChange={(e) => setZone(e.target.value)}><option value="">Pick the zone</option>{HYD_ZONES.map((z) => <option key={z} value={z}>{z}</option>)}</select></div>
      {err && <div className="error" role="alert">{err}</div>}
      <div className="gap" style={{ marginTop: 12 }}><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn main" disabled={busy || name.trim().length < 3 || !zone} onClick={save}>{busy ? "Adding…" : "Add area"}</button></div>
    </Sheet>
  );
}

// Add a shop, or edit one: its details, links, map and working hours (31 Dec 2026). Delete shop is here too.
function ShopSheet({ shop, district, areas, toast, onClose, onDone, onDeleted }) {
  const [v, setV] = useState(() => ({ name: "", category: "food", phone: "", address: "", area: "", city: "", pincode: "", district, hydArea: "", instagram: "", youtube: "", mapsUrl: "",
    ...(shop ? { ...shop, phone: (shop.phone || "").replace(/^\+91/, ""), hydArea: shop.hydArea || "", instagram: shop.instagram || "", youtube: shop.youtube || "", mapsUrl: shop.mapsUrl || "" } : {}) }));
  const [hours, setHours] = useState(() => shop?.hours || null); // null = not given
  const [areaPicked, setAreaPicked] = useState(!!shop);
  const [picked, setPicked] = useState(!!district || !!shop); // the district was picked by hand (don't overwrite it from the town)
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sure, setSure] = useState(false);
  const set = (k, x) => setV((p) => ({ ...p, [k]: x }));
  const guessArea = (p) => (areaPicked ? p.hydArea : hydAreaOf(p.area, areas) || hydAreaOf(p.city, areas) || "");
  const setTown = (x) => setV((p) => { const n = { ...p, city: x }; n.hydArea = guessArea(n); return { ...n, district: picked ? p.district : districtOfTown(x) || (n.hydArea ? "hyderabad" : p.district) }; });
  const setAreaText = (x) => setV((p) => { const n = { ...p, area: x }; n.hydArea = guessArea(n); return n; });
  const showArea = HYD_DISTRICTS.includes(v.district) || !!v.hydArea;
  const setH = (k, x) => setHours((h) => ({ open: "09:00", close: "21:00", closed: [], ...(h || {}), [k]: x }));
  const save = async () => {
    setBusy(true); setErr("");
    const body = { ...v, hours, ...(shop && v.mapsUrl !== (shop.mapsUrl || "") ? { lat: null, lng: null } : {}) };
    if (hours?.allDay) body.hours = { allDay: true, closed: hours.closed || [] };
    try {
      const b = shop ? await api.adminEditShop(shop.id, body) : await api.adminAddShop(body);
      toast(shop ? `${b.name} saved${b.endedOffers ? ` · ${b.endedOffers} live offers ended (new category)` : ""}` : `${b.name} added in ${districtName(b.district)}`);
      onDone(b, !shop);
    } catch (e) { setErr(errText(e)); }
    setBusy(false);
  };
  const del = async () => {
    setBusy(true); setErr("");
    try { const r = await api.adminDeleteShop(shop.id); toast(`${shop.name} deleted${r.offers ? ` with its ${r.offers} offers` : ""}`); onDeleted(); } catch (e) { setErr(errText(e)); }
    setBusy(false);
  };
  return (
    <Sheet onClose={onClose}>
      <h2 className="title" style={{ fontSize: 19 }}>{shop ? `Edit ${shop.name}` : "Add a shop"}</h2>
      <div className="fld"><label>Shop name</label><input value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="Sri Lakshmi Tiffins" /></div>
      <div className="fld"><label>Category</label><select value={v.category} onChange={(e) => set("category", e.target.value)}>{CATEGORIES.filter((c) => c.id !== "jobs").map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
        {shop && v.category !== shop.category && <span className="hint">Changing the category ends this shop's live offers.</span>}</div>
      <div className="fld"><label>Shop's mobile number</label><input inputMode="tel" value={v.phone} onChange={(e) => set("phone", e.target.value)} placeholder="98765 43210" /><span className="hint">Customers call this number.</span></div>
      <div className="fld"><label>Address</label><input value={v.address} onChange={(e) => set("address", e.target.value)} placeholder="Door no, street" /></div>
      <div className="fld"><label>Area</label><input value={v.area} onChange={(e) => setAreaText(e.target.value)} placeholder="Near bus stand" /></div>
      <div className="fld"><label>Town</label><input value={v.city} onChange={(e) => setTown(e.target.value)} placeholder="Nandyal" /></div>
      <div className="fld"><label>Pincode</label><input inputMode="numeric" maxLength={6} value={v.pincode} onChange={(e) => set("pincode", e.target.value.replace(/\D/g, ""))} placeholder="518501" /></div>
      <div className="fld"><label>District</label><DistrictSelect value={v.district} onChange={(k) => { set("district", k); setPicked(true); }} /></div>
      {showArea && <div className="fld"><label>Hyderabad area</label><AreaSelect value={v.hydArea} onChange={(k) => { set("hydArea", k); setAreaPicked(true); }} areas={areas} /><span className="hint">Filled in from the area or town when it matches. Missing? Use "＋ New Hyderabad area".</span></div>}
      <div className="fld"><label>Google Maps link (for Directions)</label><input value={v.mapsUrl} onChange={(e) => set("mapsUrl", e.target.value.trim())} placeholder="https://maps.app.goo.gl/…" />
        <span className="hint">In Google Maps: open the shop → Share → Copy link, and paste it here.{shop?.lat != null && v.mapsUrl === (shop.mapsUrl || "") ? " Map location is set." : ""}</span></div>
      <div className="fld"><label>Instagram page (optional)</label><input value={v.instagram} onChange={(e) => set("instagram", e.target.value.trim())} placeholder="@shopname or instagram.com/shopname" /></div>
      <div className="fld"><label>YouTube channel (optional)</label><input value={v.youtube} onChange={(e) => set("youtube", e.target.value.trim())} placeholder="@channel or youtube.com/@channel" /></div>
      <div className="fld"><label>Working hours</label>
        <div className="chips" style={{ marginBottom: 8 }}>
          <button type="button" className={"chip " + (!hours ? "on" : "")} onClick={() => setHours(null)}>Not given</button>
          <button type="button" className={"chip " + (hours && !hours.allDay ? "on" : "")} onClick={() => setHours({ open: "09:00", close: "21:00", closed: hours?.closed || [] })}>Set times</button>
          <button type="button" className={"chip " + (hours?.allDay ? "on" : "")} onClick={() => setHours({ allDay: true, closed: hours?.closed || [] })}>Open 24 hours</button>
        </div>
        {hours && !hours.allDay && <div className="gap" style={{ marginBottom: 8 }}>
          <select value={hours.open} onChange={(e) => setH("open", e.target.value)} aria-label="Opens at">{HALF_HOURS.map((t) => <option key={t} value={t}>Opens {hhmm(t)}</option>)}</select>
          <select value={hours.close} onChange={(e) => setH("close", e.target.value)} aria-label="Closes at">{HALF_HOURS.map((t) => <option key={t} value={t}>Closes {hhmm(t)}</option>)}</select>
        </div>}
        {hours && <><div className="muted small" style={{ marginBottom: 4 }}>Closed on (tap the days it's closed):</div>
          <div className="chips">{DAYS.map((d, i) => { const off = (hours.closed || []).includes(i); return <button key={d} type="button" className={"chip small " + (off ? "on" : "")} aria-pressed={off}
            onClick={() => setHours((h) => ({ ...h, closed: off ? h.closed.filter((x) => x !== i) : [...(h.closed || []), i].sort() }))}>{d}</button>; })}</div>
          {!hours.allDay && <SpecialDays hours={hours} setHours={setHours} />}
          <span className="hint">{hoursText(hours)}</span></>}
      </div>
      {err && <div className="error" role="alert">{err}</div>}
      <div className="gap" style={{ marginTop: 12 }}><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn main" disabled={busy} onClick={save}>{busy ? "Saving…" : shop ? "Save" : "Add shop"}</button></div>
      {shop && <div style={{ marginTop: 18, borderTop: "1px solid var(--line, #e3e3e3)", paddingTop: 12 }}>
        {!sure ? <button type="button" className="btn ghost sm" style={{ color: "#B3261E" }} onClick={() => setSure(true)}>Delete this shop…</button>
          : <div className="banner warn" style={{ margin: 0, alignItems: "center" }}>⚠️<span style={{ flex: 1 }}>Delete <b>{shop.name}</b> and all its offers, photos and videos? This can't be undone.</span>
            <button type="button" className="btn ghost sm" onClick={() => setSure(false)}>Keep it</button><button type="button" className="btn main sm" style={{ background: "#B3261E" }} disabled={busy} onClick={del}>Delete shop</button></div>}
      </div>}
    </Sheet>
  );
}

// A team shop's offers: live ones first, each with End offer (31 Dec 2026)
function ShopOffers({ shop, toast, onClose }) {
  const [list, setList] = useState(null);
  const load = () => api.adminShopOffers(shop.id).then(setList).catch((e) => { toast({ fail: errText(e) }); setList([]); });
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const end = async (o) => { try { await api.adminEndShopOffer(shop.id, o.id); toast(`"${o.title}" ended`); load(); } catch (e) { toast({ fail: errText(e) }); } };
  return (
    <Sheet onClose={onClose}>
      <h2 className="title" style={{ fontSize: 19 }}>{shop.name}: offers</h2>
      {!list ? <Spinner /> : list.length === 0 ? <div className="muted">No offers yet.</div> : list.map((o) => (
        <div key={o.id} className="gap" style={{ alignItems: "center", padding: "8px 0", borderBottom: "1px solid var(--line, #eee)" }}>
          {o.photoUrl ? <img src={o.photoUrl} alt="" style={{ width: 48, height: 48, objectFit: "cover", borderRadius: 8 }} /> : <span style={{ width: 48 }} />}
          <div style={{ flex: 1 }}><b>{o.title}</b>{o.video && " 🎬"}<div className="muted small">{o.live ? (o.alwaysOn ? "Live · no end time" : `Live · ends ${clock(o.endsAt)}`) : "Ended"}</div></div>
          {o.live && <button type="button" className="btn ghost sm" onClick={() => end(o)}>Delete post</button>}
        </div>))}
    </Sheet>
  );
}

// the end choices: no end time, or a clock time every 30 minutes for the next 24 hours (India time)
function endChoices(now = Date.now()) {
  const first = Math.ceil((now + 30 * 60000) / 1800000) * 1800000;
  const out = [];
  for (let t = first; t <= now + 24 * 3600000; t += 1800000) out.push(t);
  return out;
}
const clock = (t) => new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" })
  + (new Date(t + 19800000).getUTCDate() !== new Date(Date.now() + 19800000).getUTCDate() ? " tomorrow" : "");

// Post offers for a team shop (31 Dec 2026): pick up to 10 photos or videos at once (videos up to 45 seconds, made
// small on this device). Each becomes its own offer with the same title and end time. Or one offer of priced items.
function PostForShop({ shop, toast, onClose, onDone }) {
  const photos = offerPhotoAllowed(shop.category);
  const [title, setTitle] = useState("");
  const [media, setMedia] = useState([]); // { id, kind: "photo" | "video", preview, ph?, vd?, status: "working" | "ready" | "failed", note }
  const [items, setItems] = useState([{ n: "", a: "", p: "" }]);
  const [food, setFood] = useState("veg");
  const [end, setEnd] = useState("none");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [err, setErr] = useState("");
  const pick = useRef(null);
  const queue = useRef(Promise.resolve()); // videos are made small one at a time (each plays through once)
  const [coverUi, askCover] = useCoverChoice(); // 31 Dec 2026: pick each video's cover
  const ends = endChoices();
  const setItem = (i, k, x) => setItems((l) => l.map((r, j) => (j === i ? { ...r, [k]: x } : r)));
  const priced = items.filter((x) => x.n.trim() || x.a || x.p).map((x) => ({ n: x.n.trim(), a: Number(x.a), p: Number(x.p) }));
  const patch = (id, x) => setMedia((l) => l.map((m) => (m.id === id ? { ...m, ...x } : m)));
  const uploadPhoto = async (file) => {
    const small = await makeOfferPhoto(file);
    const r = await api.adminShopPhoto(shop.id, { card: small.card, full: small.full });
    return { ph: r.photo, preview: r.cardUrl || small.card };
  };
  const addFiles = (files) => {
    const room = MEDIA_MAX - media.length;
    const list = [...files].slice(0, room);
    if (files.length > room) toast({ fail: `Up to ${MEDIA_MAX} at a time. ${files.length - room} not added.` });
    for (const file of list) {
      const id = Math.random().toString(36).slice(2);
      const isVideo = /^video\//.test(file.type);
      setMedia((l) => [...l, { id, kind: isVideo ? "video" : "photo", preview: isVideo ? null : URL.createObjectURL(file), status: "working", note: isVideo ? "Waiting…" : "Uploading…" }]);
      if (!isVideo) { uploadPhoto(file).then((r) => patch(id, { ...r, status: "ready", note: "" })).catch((e) => patch(id, { status: "failed", note: errText(e) })); continue; }
      queue.current = queue.current.then(async () => {
        try {
          patch(id, { note: "Making it small… 0%" });
          const v = await shrinkVideo(file, { maxSec: TEAM_VIDEO_SECONDS, onProgress: (p) => patch(id, { note: `Making it small… ${Math.round(p * 100)}%` }) });
          patch(id, { note: "Choose the cover…" });
          const cover = await askCover(v.blob, v.poster);
          patch(id, { note: "Uploading…" });
          const poster = await uploadPhoto(new File([cover], "poster.jpg", { type: "image/jpeg" }));
          const up = await api.adminShopVideo(shop.id, v.blob);
          patch(id, { ph: poster.ph, preview: poster.preview, vd: { k: "up", u: up.ref, s: v.seconds }, status: "ready", note: `${v.seconds} s` });
        } catch (e) { patch(id, { status: "failed", note: e?.message || "Couldn't add this video" }); }
      });
    }
  };
  const move = (i, d) => setMedia((l) => { const n = [...l]; const j = i + d; if (j < 0 || j >= n.length) return l; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const ready = media.filter((m) => m.status === "ready");
  const working = media.some((m) => m.status === "working");
  const post = async () => {
    setBusy(true); setErr("");
    const base = { title: title.trim().length >= 3 ? title.trim() : "Today's offer", category: shop.category, ...(shop.category === "food" ? { foodType: food } : {}), ...(end === "none" ? { alwaysOn: true } : { endsAt: Number(end) }), rulesAccepted: true };
    // 31 Dec 2026: everything picked together is ONE post (swiped side by side), like Instagram
    const posts = [{ ...base, items: ready.length ? ready.map((m, i) => ({ n: `${m.kind === "video" ? "Video" : "Photo"} ${i + 1}`, po: true, ph: m.ph, ...(m.vd ? { vd: m.vd } : {}) })) : priced }];
    let done = 0;
    try {
      for (const o of posts) { setProgress(`Posting ${done + 1} of ${posts.length}…`); await api.adminShopOffer(shop.id, o); done++; }
      toast(`Post is live for ${shop.name}`); onDone();
    } catch (e) { setErr(`${done ? `${done} posted. ` : ""}${errText(e)}`); if (done) setMedia((l) => l.filter((m) => !ready.slice(0, done).includes(m))); }
    setProgress(""); setBusy(false);
  };
  return (
    <Sheet onClose={onClose}>
      {coverUi}
      <h2 className="title" style={{ fontSize: 19 }}>Post for {shop.name}</h2>
      <div className="muted small" style={{ marginBottom: 10 }}>{categoryOf(shop.category)?.label} · {shop.city} · {districtName(shop.district)}</div>
      <div className="fld"><label>Offer title (optional)</label><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Tiffin combo ₹49" /><span className="hint">Left empty: "Today's offer". Prices can be on the photos.</span></div>
      {shop.category === "food" && <div className="chips" style={{ marginBottom: 10 }}>{[["veg", "🟢 Veg"], ["nonveg", "🔴 Non-veg"]].map(([k, l]) => <button key={k} type="button" className={"chip " + (food === k ? "on" : "")} onClick={() => setFood(k)}>{l}</button>)}</div>}
      {photos && <div className="fld"><label>Photos and videos ({media.length}/{MEDIA_MAX}): one post, swiped side by side</label>
        <div className="mediagrid">
          {media.map((m, i) => (
            <div key={m.id} className={"mtile " + m.status}>
              {m.preview ? <img src={m.preview} alt="" /> : <span className="mph">🎬</span>}
              {m.kind === "video" && <span className="mbadge">▶ {m.vd ? m.note : ""}</span>}
              {m.status !== "ready" && <span className="mnote">{m.note}</span>}
              <button type="button" className="mx" aria-label="Remove" onClick={() => setMedia((l) => l.filter((x) => x.id !== m.id))}>✕</button>
              <div className="mmove"><button type="button" aria-label="Move left" disabled={i === 0} onClick={() => move(i, -1)}>‹</button><b>{i + 1}</b><button type="button" aria-label="Move right" disabled={i === media.length - 1} onClick={() => move(i, 1)}>›</button></div>
            </div>))}
          {media.length < MEDIA_MAX && <button type="button" className="mtile add" onClick={() => pick.current?.click()}>＋<span>Photos or videos</span></button>}
        </div>
        <input ref={pick} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { addFiles(e.target.files || []); e.target.value = ""; }} />
        <span className="hint">Pick up to {MEDIA_MAX} at once. Videos: up to {TEAM_VIDEO_SECONDS} seconds (longer ones use the first {TEAM_VIDEO_SECONDS}); keep this page open while they're made small. Real photos only, no people's faces.</span></div>}
      {!media.length && <div className="fld"><label>{photos ? "Or one offer with items and prices" : "Items with prices"}</label>
        {items.map((x, i) => (
          <div key={i} className="gap" style={{ marginBottom: 6 }}>
            <input style={{ flex: 2 }} value={x.n} onChange={(e) => setItem(i, "n", e.target.value)} placeholder="Item" aria-label="Item name" />
            <input style={{ flex: 1 }} inputMode="numeric" value={x.a} onChange={(e) => setItem(i, "a", e.target.value.replace(/\D/g, ""))} placeholder="Actual ₹" aria-label="Actual price" />
            <input style={{ flex: 1 }} inputMode="numeric" value={x.p} onChange={(e) => setItem(i, "p", e.target.value.replace(/\D/g, ""))} placeholder="Offer ₹" aria-label="Offer price" />
          </div>))}
        {items.length < 5 && <button type="button" className="chip" onClick={() => setItems((l) => [...l, { n: "", a: "", p: "" }])}>＋ Another item</button>}
      </div>}
      <div className="fld"><label>Offer ends at</label>
        <select value={end} onChange={(e) => setEnd(e.target.value)}>
          <option value="none">No end time · stays until you end it</option>
          {ends.map((t) => <option key={t} value={t}>{clock(t)}</option>)}
        </select>
        <span className="hint">{end === "none" ? "Stays live day and night. After 30 days we ask if it's still on." : "Ends at this time."}</span></div>
      {err && <div className="error" role="alert">{err}</div>}
      <div className="gap" style={{ marginTop: 12 }}><button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn main" disabled={busy || working || (media.length ? false : title.trim().length < 3) || (media.length ? !ready.length : priced.length === 0)} onClick={post}>
          {busy ? progress || "Posting…" : working ? "Getting photos and videos ready…" : ready.length > 1 ? `🚀 Post ${ready.length} photos & videos` : "🚀 Make offer live"}</button></div>
    </Sheet>
  );
}
