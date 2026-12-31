import { useEffect, useMemo, useRef, useState } from "react";
import { videoEmbedUrl, videoLabel } from "./lib/video.js";
import { POSTS_PER_DAY, APP_NAME, IS_ADMIN_APP, IS_NATIVE, IS_OWNER_APP, PLANS, PLAY_URLS, SOCIAL, SUPPORT_EMAIL, categoryOf, BUS_PACKS, ADS_PACKS, RENTALS, ROOMS_TRAVEL, runs24x7 } from "./lib/config.js";
import { install, isInstalled, onInstallChange } from "./lib/install.js";
import { api } from "./api/index.js";
import { Icon, catStyle } from "./lib/icons.jsx";
import { allPhoto, clockIST, discount, multiItem, distanceKm, hoursText, timerText, kmText, rupee, timeLeft, isJob } from "./lib/format.js";
import { goBack, navigate, useApp, useNow } from "./state.jsx";
import { msToNextSlot, quoteForOffer, stripQuotes } from "./lib/quotes.js";
import { PhotoSticker } from "./pages/hero.jsx";
import { Logo } from "./lib/brand.jsx";
import { qrSvg } from "./lib/qr.js";

export const Spinner = () => <div className="spinner" aria-label="Loading" />;

// Shown under a problem message (customer and partner apps): where to get help, and how long it takes.
export const TICKET_DAYS = "1–5 business days";
// payment: ask for a clear screenshot of the payment when they e-mail us
export function TicketHint({ style, payment = false }) {
  if (IS_ADMIN_APP) return null;
  const mail = <a className="link" href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(payment ? "Payment problem" : "Problem in LastPick")}`}>{SUPPORT_EMAIL}</a>;
  return <div className="muted small" style={{ marginTop: 6, ...style }}>Still a problem? <a className="link" href="#/support">Get help</a>, or e-mail {payment ? "a clear screenshot of the payment" : "the details (a screenshot helps)"} to {mail}. We reply within {TICKET_DAYS}.</div>;
}

// ---- live counts (real numbers from /api/stats, refreshed every minute) ----
// where = a 6-digit pincode, or { lat, lng }: "area" then counts verified partners within 30 km of that point
export function useStats(where) {
  const [s, setS] = useState(null);
  const key = where && typeof where === "object" ? (where.lat != null ? `${(+where.lat).toFixed(2)},${(+where.lng).toFixed(2)}` : "") : where || "";
  useEffect(() => {
    let alive = true;
    const load = () => api.stats(where).then((r) => alive && setS(r)).catch(() => {});
    load(); const t = setInterval(load, 60000);
    return () => { alive = false; clearInterval(t); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return s;
}
// counts up from 0 when shown (or from the old number when it changes), then shows "+"
// short Indian form for big counts: 999 · 4.5K · 12.5L · 140Cr (rounded down, so it never shows more than the real number)
export function shortCount(n) {
  const v = Math.max(0, Math.floor(Number(n) || 0));
  const cut = (x) => { const r = Math.floor(x * 10) / 10; return r % 1 === 0 ? String(r) : r.toFixed(1); };
  if (v >= 1e12) return "1L Cr+"; // beyond anything real (India is about 140 Cr people): never breaks the layout
  if (v >= 1e7) return cut(v / 1e7) + "Cr";
  if (v >= 1e5) return cut(v / 1e5) + "L";
  if (v >= 1e3) return cut(v / 1e3) + "K";
  return String(v);
}
export function CountUp({ n, short = false }) {
  const [v, setV] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = from.current, to = Number(n) || 0, t0 = performance.now(), dur = Math.min(1400, Math.max(500, Math.abs(to - start) * 160));
    if (matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setV(to); from.current = to; return; }
    let raf;
    const step = (t) => { const k = Math.min(1, (t - t0) / dur); setV(Math.round(start + (to - start) * (Math.abs(to - start) <= 12 ? k : 1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(step); else from.current = to; };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [n]);
  return <>{short ? shortCount(v) : v.toLocaleString("en-IN")}</>;
}
// two boxes side by side: [area count] [LastPick total]
export function StatPair({ left, right }) {
  return (
    <div className="statpair">
      {[left, right].filter(Boolean).map((b, i) => (
        <div key={i} className={"statbox " + (i ? "dark" : "")}>
          <div className="sl">{b.label}</div>
          <div className="sn" aria-live="polite"><CountUp n={b.n} /></div>
          {b.sub && <div className="ss">{b.sub}</div>}
        </div>
      ))}
    </div>
  );
}
// LastPick runs only in Andhra Pradesh and Telangana for now (Dec 2026): a highlighted strip on the homes and at
// partner registration. compact = one small line under the state dropdown.
export function ServedStates({ compact = false, partner = false }) {
  if (compact) return <span className="hint servedhint">🟢 Open now in <b>Andhra Pradesh</b> and <b>Telangana</b>. Other states are coming soon.</span>;
  const msg = "📍 LastPick is running only in Andhra Pradesh and Telangana for now  ·  More states coming soon  ·  ";
  return (
    <div className={"servedrun" + (partner ? " partner" : "")} role="note" aria-label="LastPick is running only in Andhra Pradesh and Telangana for now. More states coming soon.">
      <div className="sr-track" aria-hidden="true"><span>{msg}</span><span>{msg}</span></div>
    </div>
  );
}

// Area and India totals, centred in the middle of the home screen (customer and partner apps).
// Real counts from /api/stats: verified partners in this pincode and across India, registered customers across India.
// (Customers aren't counted by area: LastPick doesn't store where a customer lives.)
export function IndiaTotals({ stats, areaName, top, glass }) {
  if (!stats) return null;
  const hasArea = stats.partners.area != null;
  return (
    <div className={"indiatotals" + (top ? " top" : "") + (glass ? " glass" : "")} aria-live="polite">
      <div className={"it-cols" + (hasArea ? "" : " one")}>
        {hasArea && <div className="it-col">
          <div className="it-head"><Icon d="place" size={12} stroke={2.4} /> {areaName || "Your area"}</div>
          <span className="it-n" title={Number(stats.partners.area).toLocaleString("en-IN")}><CountUp n={stats.partners.area} short /></span><span className="it-l">Verified partners</span>
          {stats.partners.areaKm && <span className="it-km">within {stats.partners.areaKm} km</span>}
        </div>}
        <div className="it-col">
          <div className="it-head"><svg className="it-flag" viewBox="0 0 9 6" aria-hidden="true"><rect width="9" height="2" fill="#FF9933"/><rect y="2" width="9" height="2" fill="#fff"/><rect y="4" width="9" height="2" fill="#138808"/><circle cx="4.5" cy="3" r=".8" fill="none" stroke="#000080" strokeWidth=".3"/></svg> India</div>
          <div className="it-pair">
            <div><span className="it-n" title={Number(stats.partners.total).toLocaleString("en-IN")}><CountUp n={stats.partners.total} short /></span><span className="it-l">Verified partners</span></div>
            <div><span className="it-n" title={Number(stats.customers.total).toLocaleString("en-IN")}><CountUp n={stats.customers.total} short /></span><span className="it-l">Registered customers</span></div>
          </div>
        </div>
      </div>
    </div>
  );
}
// newly verified partners, one line at a time (real businesses: name and area only)
export function JoinedTicker({ joined }) {
  const [i, setI] = useState(0);
  const now = useNow(30000);
  useEffect(() => { if (!joined?.length) return; const t = setInterval(() => setI((x) => (x + 1) % joined.length), 3500); return () => clearInterval(t); }, [joined?.length]);
  if (!joined?.length) return null;
  const j = joined[i % joined.length];
  const mins = Math.max(1, Math.round((now - j.at) / 60000));
  const ago = mins < 60 ? `${mins} min ago` : mins < 1440 ? `${Math.round(mins / 60)} hr ago` : `${Math.round(mins / 1440)} day${mins >= 2880 ? "s" : ""} ago`;
  return (
    <div className="ticker" role="status"><span className="dot" aria-hidden="true" />
      <span key={i} className="tk"><b>{j.name}</b>{j.area ? ` from ${j.area}` : ""} joined · {ago}</span></div>
  );
}

export function Empty({ icon, title, children, action }) {
  return <div className="empty"><div className="e">{icon}</div><b>{title}</b><div>{children}</div>{action && <div style={{ marginTop: 16 }}>{action}</div>}</div>;
}

// Offers that run for days (local ads: one ad for the whole plan): how many India-time days are left after today
const IST_OFF = 19800000, DAY_MS = 86400000;
export const daysAfterToday = (end, now = Date.now()) => Math.floor((end + IST_OFF - 1) / DAY_MS) - Math.floor((now + IST_OFF) / DAY_MS);
const tillDate = (end) => new Date(end).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
// A repeat offer between its days (Dec 2026): "Starts again tomorrow at 9:00 AM" (shown in full, not faded)
export const startsAgainText = (o, now = Date.now()) => {
  const d = daysAfterToday(o.startsAt, now);
  return `Starts again ${d <= 0 ? "today" : d === 1 ? "tomorrow" : tillDate(o.startsAt)} at ${clockIST(o.startsAt)}`;
};
export function Countdown({ end, offer }) {
  const now = useNow(1000);
  if (offer?.alwaysOn && end > now) return <span className="tm open" title="No end time: on until the shop ends it">🟢 Every day</span>; // no end time (Dec 2026)
  if (offer?.upcoming && offer.startsAt > now) return <span className="tm starts" title={startsAgainText(offer, now)}>🔁 {startsAgainText(offer, now)}</span>;
  const ms = end - now;
  const n = daysAfterToday(end, now);
  // "Offer till Sat, 19 Dec · 11 days left", then "Last day today" (local ads posted on an earlier day)
  if (ms > 0 && n >= 1) return <span className="tm till" title={"Ends " + tillDate(end) + ", " + clockIST(end)}>Offer till {tillDate(end)} · {n} day{n > 1 ? "s" : ""} left</span>;
  if (ms > 0 && offer?.category === "ads" && offer.createdAt && daysAfterToday(now, offer.createdAt) >= 1) return /* old multi-day local ads */ <span className="tm till hot">Last day today · till {clockIST(end)}</span>;
  return <span className={"tm " + (ms < 3600000 ? "hot" : "")} title={ms > 0 ? "Ends at " + clockIST(end) : ""}>{ms > 0 ? "Ends in " + timerText(ms) : "Ended"}</span>;
}

// "Offer ends in" as a live timer that ticks every second: 2h 05m 09s (days away: "11 days (till 19 Dec)")
export function LiveTimer({ end }) {
  const now = useNow(1000);
  const n = daysAfterToday(end, now);
  if (end > now && n >= 1) return <span className="livetimer">{n} day{n > 1 ? "s" : ""} (till {tillDate(end)})</span>;
  return <span className="livetimer" style={{ fontVariantNumeric: "tabular-nums" }}>{timerText(end - now)}</span>;
}

// The offer's photo, or its category icon on the category colour when there's no photo.
// Food offers: the non-veg pictures only when the offer's words say so ("non-veg", or a meat/fish/egg word without
// "veg"); everything else gets the veg pictures, so a veg shop never shows meat.
const MEAT = /\b(chicken|mutton|lamb|goat|fish|prawns?|shrimps?|crabs?|eggs?|omelett?e|keema|meat|beef|pork|seafood|mandi|kebabs?|kababs?)\b/i;
export function isNonVeg(text) {
  const t = String(text || "").toLowerCase();
  if (/\bnon[- ]?veg/.test(t)) return true;
  return MEAT.test(t) && !/\b(pure )?veg\b|\bvegetarian\b/.test(t);
}
// The Indian food mark: green square with a dot for veg, red (brown) square with a triangle for non-veg
export function VegMark({ type, label }) {
  const nv = type === "nonveg";
  return <span className={"vegmark" + (nv ? " nv" : "")} role="img" aria-label={nv ? "Non-veg" : "Veg"} title={nv ? "Non-veg" : "Veg"}><i />{label && <b>{nv ? "Non-veg" : "Veg"}</b>}</span>;
}
export function offerPicture(set, offer) {
  if (!set) return null;
  if (typeof set === "string") return set;
  // items: a list on live offers, one line of text ("Kaju katli 400>200; Samosa 60>40") on past offers (History)
  const items = Array.isArray(offer.items) ? offer.items.map((it) => it?.n || it?.name || it) : typeof offer.items === "string" ? [offer.items] : [];
  const text = [offer.title, offer.description, ...items].join(" ");
  const nonveg = offer.foodType ? offer.foodType === "nonveg" : isNonVeg(text); // the partner's Veg / Non-veg choice
  const list = Array.isArray(set) ? set : nonveg ? set.nonveg : set.veg;
  const key = String(offer.id || offer.title || "");
  let h = 0; for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return list[h % list.length]; // the same offer always shows the same picture; different offers rotate
}

export function OfferImage({ offer, className = "top", children, size }) {
  const { config } = useApp();
  if (offer.photoUrl) return <div className={className} style={{ backgroundImage: `url("${offer.photoUrl}")` }}>{children}</div>;
  // bus tickets: one of 5 coach pictures (served with the site from Cloudflare), the same one for the same offer
  if (offer.category === "bus") {
    const h = [...String(offer.id || "")].reduce((x, ch) => (x * 31 + ch.charCodeAt(0)) >>> 0, 7);
    // car offers (trips, with driver, self-drive): one of 3 car photos (free Pexels photos)
    const car = offer.items?.some((x) => x.k || x.v === "car");
    const pic = car ? `car-${(h % 3) + 1}` : `bus-${(h % 5) + 1}`;
    return <div className={className + " busimg"} style={{ backgroundImage: `url("/bus/${pic}.webp")` }}>{children}</div>;
  }
  // other categories: a picture of the whole category (never a single dish or item, so it never looks like the wrong
  // food). Food, Bakery and Ice cream rotate through 5 combo pictures by offer, so neighbouring offers look different;
  // Food uses the non-veg set only when the offer's words say non-veg. Local ads keep their icon; no picture: the icon.
  const pic = offer.category !== "ads" && offerPicture(config?.offerPhotos?.[offer.category], offer);
  const mark = offer.foodType && <VegMark type={offer.foodType} />;
  if (pic && !className.includes("li")) return <div className={className + " busimg"} style={{ backgroundImage: `url("${pic}")` }}>{mark}{children}</div>;
  const s = catStyle(offer.category);
  const px = size || (className.includes("hero") ? 84 : className.includes("ic") || className.includes("li") ? 22 : 40);
  return <div className={className} style={{ background: s.tint, color: s.ink }}><Icon d={s.icon} size={px} stroke={1.6} />{children}</div>;
}

// Offer videos (Dec 2026): plays inside LastPick. An uploaded clip plays in the app's own player; a YouTube or
// Instagram link plays in their embedded player inside a sealed frame (no pop-ups, can't open the Instagram or YouTube
// app or leave LastPick), so customers stay here.
export function VideoView({ item, onClose }) {
  const vd = item?.vd;
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    const back = (e) => { e.preventDefault(); onClose(); };
    window.addEventListener("keydown", k); window.addEventListener("lp:back", back);
    return () => { window.removeEventListener("keydown", k); window.removeEventListener("lp:back", back); };
  }, [onClose]);
  if (!vd) return null;
  const embed = videoEmbedUrl(vd);
  return (
    <div className="videoview" role="dialog" aria-modal="true" aria-label={videoLabel(vd)}>
      <button type="button" className="pv-x" aria-label="Close video" onClick={onClose}>✕</button>
      <div className={"vv-box" + (vd.k === "ig" ? " tall" : "")}>
        {vd.k === "up"
          ? (vd.url ? <video src={vd.url} poster={item.img || undefined} controls autoPlay playsInline /> : <div className="vv-msg">This video isn't available any more.</div>)
          : <iframe title={videoLabel(vd)} src={embed} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen
              sandbox="allow-scripts allow-same-origin allow-presentation" referrerPolicy="strict-origin-when-cross-origin" />}
      </div>
      <div className="vv-cap">{vd.k === "up" ? "🎬 Video from the shop" : `🎬 ${videoLabel(vd)} · plays here in LastPick`}</div>
    </div>
  );
}
export const hasVideo = (offer) => !!offer?.items?.some?.((x) => x.vd);
// "📷 2 photos · 🎬 1 video · prices shown": what a photo/video offer holds (photos and videos counted apart)
export function MediaCount({ items }) {
  const v = items.filter((x) => x.vd).length, p = items.length - v;
  return <><b style={{ whiteSpace: "nowrap" }}>{[p && `📷 ${p} photo${p > 1 ? "s" : ""}`, v && `🎬 ${v} video${v > 1 ? "s" : ""}`].filter(Boolean).join(" · ")}</b> <span className="muted small" style={{ whiteSpace: "nowrap" }}>· prices {v && !p ? "in the video" : p && !v ? "on photos" : "shown"}</span></>;
}

export function OfferCard({ offer, preview = false }) {
  const { location, isCustomer, customersFree, signInOff } = useApp();
  const km = distanceKm(location, offer.business);
  const r = offer.business?.rating;
  const body = (
    <>
      <OfferImage offer={offer}>{isJob(offer) ? <span className="off">JOB</span> : offer.price != null && discount(offer) > 0 && <span className="off">-{discount(offer)}%</span>}</OfferImage>
      <div className="body">
        {offer.festival && <span className="festtag">🪔 {offer.festival} offer</span>}
        {hasVideo(offer) && <span className="vidtag">🎬 Video</span>}
        <div className="t">{offer.featured && <span className="featpill">Featured</span>}{offer.title}</div>
        <div className="s">{offer.business?.name}{r?.count ? <> · <span className="star">★ {Number(r.avg).toFixed(1)}</span></> : null} · {offer.business?.city}{km != null && km < 100 ? " · " + kmText(km) : ""}</div>
        <div className="foot">
          <div className="price">{offer.category === "bus" && offer.items?.length ? <><b>{offer.items.length} {offer.items.some((x) => x.k) ? "car" : offer.items.some((x) => x.v === "car") ? "trip" : "route"}{offer.items.length > 1 ? "s" : ""} · from {rupee(Math.min(...offer.items.map((x) => x.p)))}</b><span className="pct">Up to {discount(offer)}% off</span></> : allPhoto(offer) ? <MediaCount items={offer.items} /> : offer.items?.some((x) => x.t) ? <><b>{offer.items.length > 1 ? `${offer.items.length} sale lines` : offer.items[0].n}</b><span className="pct">Up to {discount(offer)}% off</span></> : offer.items?.length > 1 ? <><b>{offer.items.length} items</b>{discount(offer) > 0 && <span className="pct">Up to {discount(offer)}% off</span>}</> : isJob(offer) ? <b>Pay {rupee(offer.price)}</b> : <><b>{offer.price == null ? "₹ –" : offer.price === 0 ? "Free" : rupee(offer.price)}</b>{offer.price != null && offer.origPrice > offer.price && <><s>{rupee(offer.origPrice)}</s><span className="pct">{discount(offer)}% off</span></>}</>}</div>
          <Countdown end={offer.endsAt} offer={offer} />
        </div>
        <OfferQuote offer={offer} />
        {!(isCustomer || preview || signInOff) && <div className="lock">{customersFree ? "Log in free to see the number" : "Number locked · get the Customer Pass"}</div>}
      </div>
    </>
  );
  if (preview) return <div className="card" style={{ pointerEvents: "none" }}>{body}</div>;
  return <a className="card" href={"#/offer/" + offer.id}>{body}</a>;
}

// Re-renders exactly when the quotes change (every 30 minutes).
export function useQuoteTick() {
  const [, set] = useState(0);
  useEffect(() => { let t; const arm = () => { t = setTimeout(() => { set((n) => n + 1); arm(); }, msToNextSlot()); }; arm(); return () => clearTimeout(t); }, []);
}
// The short moral quote shown on every post. Picked automatically; changes every 30 minutes.
export function OfferQuote({ offer, big = false }) {
  useQuoteTick();
  return <div className={"oquote" + (big ? " big" : "")}><span aria-hidden="true">“</span>{quoteForOffer(offer)}</div>;
}
// Quotes scrolling from right to left. A fresh set every 30 minutes.
export const QUOTE_SHOW_MS = 7000;

export function QuoteStrip({ partner = false, variant = "bar" }) {
  useQuoteTick();
  const q = stripQuotes(partner);
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((n) => n + 1), QUOTE_SHOW_MS);
    return () => clearInterval(t);
  }, []);
  const text = q[i % q.length];
  return (
    <div className={variant === "bar" ? "qstrip" : "qstrip q" + variant} aria-live="polite">
      <span key={i + text} className="qitem qone"><i aria-hidden="true">✦</i>{text}</span>
    </div>
  );
}

export function CategoryChips({ value, onChange, categories }) {
  return (
    <div className="chips">
      <button className={"chip " + (value === "all" ? "on" : "")} onClick={() => onChange("all")}>✨ All</button>
      {categories.map((c) => <button key={c.id} className={"chip " + (value === c.id ? "on" : "")} onClick={() => onChange(c.id)}><Icon d={catStyle(c.id).icon} size={16} style={{ marginRight: 6, color: value === c.id ? "#fff" : catStyle(c.id).ink }} />{c.label}</button>)}
    </div>
  );
}

// fromDay: show "from ₹16.6 a day" (Plans page) instead of the 30-day price
export function PlanCard({ plan, fromDay, p: over }) {
  const p = over || PLANS[plan];
  return (
    <div className="plan">
      <div style={{ fontWeight: 700, opacity: .8 }}>{p.name}</div>
      <div style={{ fontFamily: "var(--font-h)", fontWeight: 800, fontSize: 18, marginTop: 4 }}>{p.tagline}{p.perPost || p.perDay ? ` · just ${p.perPost || p.perDay}` : ""}</div>
      {fromDay ? <div className="amt">from ₹{fromDay}<small> a day</small></div> : <div className="amt">{rupee(p.price)}<small> / {p.period || "30 days"}</small></div>}
      <ul>{p.perks.map((x) => <li key={x}>{x}</li>)}</ul>
    </div>
  );
}

// Every partner price in one place: who pays what, when they can post, how many posts a day.
// `mine` marks the partner's own group. Shown on the website only (the Play apps take no payments).
export const PRICE_GROUPS = [
  { id: "shops", names: ["Food", "Bakery", "Ice cream", "Salon", "Makeup", "Photography", "Fashion", "Electronics & Home appliances", "Other discounts"],
    cats: ["food", "bakery", "icecream", "beauty", "makeup", "photography", "fashion", "appliances", "ads"], hours: "24×7", allDay: false,
    rules: ["10 offers a day, up to 10 photos or videos each", "A timer up to 24 hours, or no end time"], packs: () => PLANS.owner.packs },
  { id: "rooms", names: ["Hotel rooms", "Travel"], cats: ["stay", "bus"], hours: "24×7", allDay: false,
    rules: ["10 offers a day, photos or videos", "A timer up to 24 hours, or no end time"], packs: () => BUS_PACKS },
  { id: "rentals", names: ["Home rentals", "Workspace rentals"], sub: "Paid per listing", cats: ["rentals"], hours: "Always on", allDay: true,
    rules: ["Live for the whole pack", "Up to 5 photos and 1 video"], packs: () => RENTALS.packs },
];
export const priceGroupOf = (cat) => (cat === "rentals" ? "rentals" : ROOMS_TRAVEL.includes(cat) ? "rooms" : "shops"); // other discounts: shops
export function PriceList({ mine, title = "All partner prices" }) {
  const { config } = useApp();
  return (
    <div className="pricelist">
      <div className="label-up" style={{ padding: "0 0 12px" }}>{title}</div>
      {PRICE_GROUPS.map((g) => {
        const pics = g.cats.map((c) => config?.categoryPhotos?.[c]?.[0]).filter(Boolean).slice(0, 5);
        const packs = g.packs();
        return (
          <section key={g.id} className={"pg" + (g.id === mine ? " mine" : "") + (g.allDay ? " allday" : "")} aria-label={g.names.join(", ")}>
            <div className="pghead">
              <div className="pgpics" aria-hidden="true">
                {pics.length ? pics.map((src, k) => <img key={src} src={src} alt="" style={{ zIndex: 10 - k }} />)
                  : g.cats.slice(0, 3).map((c, k) => { const st = catStyle(c); return <span key={c} className="pgic" style={{ background: st.tint, color: st.ink, zIndex: 10 - k }}><Icon d={st.icon} size={18} /></span>; })}
              </div>
              <span className="pghours">{g.allDay && g.hours === "24×7" ? <>🌙 24×7</> : g.allDay ? g.hours : <>🕓 {g.hours}</>}</span>
            </div>
            <div className="pgnames">{g.names.map((n) => <span key={n}>{n}</span>)}</div>
            {g.sub && <div className="pgsub">{g.sub}</div>}
            <div className="pgrules">{g.rules.map((r) => <span key={r}>✓ {r}</span>)}</div>
            <div className="pgpacks" style={{ gridTemplateColumns: `repeat(${packs.length}, 1fr)` }}>{packs.map((o, k) => (
              <span key={o.days} className={"pgpack" + (k === packs.length - 1 ? " top" : "")}>
                <span className="pd">{o.days === 1 ? "1 day" : packs.length > 3 ? `${o.days}d` : `${o.days} days`}</span>
                <b>{rupee(o.price)}</b>
                <span className="pp">₹{Math.round((o.price / o.days) * 10) / 10}/day</span>
              </span>))}</div>
            {g.id === mine && <div className="pgmine">Your plan</div>}
          </section>
        );
      })}
      <div className="muted small" style={{ padding: "2px 4px 0", textAlign: "center" }}>One payment · no auto-renewal · pay on the website</div>
    </div>
  );
}
// "Get the app" card on the website: our app icon, name, "Free on Google Play" and an Install button.
export function PlayCard({ partner = IS_OWNER_APP }) {
  if (IS_NATIVE) return null;
  return (
    <a className={"playcard" + (partner ? " partner" : "")} href={partner ? PLAY_URLS.partner : PLAY_URLS.customer} target="_blank" rel="noreferrer"
      aria-label={`Install ${partner ? "LastPick Partner" : "LastPick"} from Google Play`}>
      <Logo size={46} />
      <span className="pcx">
        <b>{partner ? "LastPick Partner" : "LastPick"}</b>
        <span className="pcs"><span className="pcstar">Free</span> on Google Play (Android)</span>
        <span className="pcios">On iPhone, use this website</span>
      </span>
      <span className="pcbtn"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>Install</span>
    </a>
  );
}

// A clear "open all day and night" note for 24x7 partners (rooms, bus travels, local ads)
export function AllDayNote({ category }) {
  if (!runs24x7(category)) return null;
  if (category === "ads") return (
    <div className="alldaynote" role="note"><span className="adi" aria-hidden="true">📣</span>
      <div><b>One ad for your whole plan</b><div className="small">Post it once, any time. It stays live every day till your plan ends. It can't be changed once posted.</div></div></div>);
  // Dec 2026: Food, Hotels and Travel run 24×7
  const what = category === "bus" ? "bus seats" : category === "stay" ? "rooms" : "food offers";
  return (
    <div className="alldaynote" role="note">
      <span className="adi" aria-hidden="true">🌙☀️</span>
      <div><b>Customers see your {what} 24×7</b><div className="small">Post any time · a timer up to 24 hours or no end time{category === "bus" ? " (or until the bus leaves)" : ""} · customers see it even at night.</div></div>
    </div>
  );
}

// How to turn location on, for the phone and browser in use. iPhones never ask again after "Don't Allow",
// so the steps there go through Settings.
export const IS_IPHONE = typeof navigator !== "undefined" && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
export function LocationHelp({ denied }) {
  if (IS_IPHONE && !IS_NATIVE) {
    const chrome = /CriOS/.test(navigator.userAgent);
    return (
      <div className="lochelp">
        <b>{denied ? "Location is blocked on this iPhone. To allow it:" : "On iPhone, if nothing happens:"}</b>
        <ol>
          <li>Open <b>Settings → Privacy & Security → Location Services</b> and turn it <b>On</b>.</li>
          <li>On the same screen tap <b>{chrome ? "Chrome" : "Safari Websites"}</b> → choose <b>While Using the App</b>, and turn on <b>Precise Location</b>.</li>
          {!chrome && <li>Back in Safari, tap <b>aA</b> (or ⋯) in the address bar → <b>Website Settings</b> → <b>Location</b> → <b>Allow</b>.</li>}
          <li>Come back here and tap the button again.</li>
        </ol>
      </div>
    );
  }
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const laptop = !IS_NATIVE && !/Android|iPhone|iPad|iPod|Mobile/.test(ua) && !(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (laptop) {
    const mac = /Macintosh|Mac OS X/.test(ua);
    return (
      <div className="lochelp">
        <b>{denied ? "Location is blocked on this computer. To allow it:" : "On a laptop, if nothing happens:"}</b>
        <ol>
          <li>Click the <b>🔒 lock</b> (or the location icon) at the left of the address bar → <b>Location</b> → <b>Allow</b>.</li>
          {mac
            ? <li>Open <b>System Settings → Privacy & Security → Location Services</b>, turn it <b>On</b>, and tick your browser (Chrome or Safari).</li>
            : <li>Open Windows <b>Settings → Privacy & security → Location</b>: turn on <b>Location services</b> and <b>Let apps access your location</b> (and <b>Let desktop apps access your location</b>).</li>}
          <li>Keep <b>Wi-Fi turned on</b>: laptops find their location from nearby Wi-Fi networks.</li>
          <li>Reload this page and click the button again.</li>
        </ol>
      </div>
    );
  }
  return <div className="lochelp">{denied
    ? <>Location is blocked for this app. Tap the 🔒 lock (or ⋮) next to the address → <b>Permissions</b> → <b>Location</b> → <b>Allow</b>, then tap the button again. In the Play Store app: phone <b>Settings → Apps → LastPick → Permissions → Location → Allow</b>.</>
    : <>Turn on Location (GPS) on your phone, then tap the button below.</>}</div>;
}

// Partner shares the customer app with their own customers: WhatsApp, the phone's share sheet, or copy.
export const CUSTOMER_SITE = import.meta.env?.VITE_CUSTOMER_URL || "https://customer.lastpick.in";
// Share a message through any app on the phone: the browser's share menu, the Android app's share menu
// (Capacitor Share plugin), or, if neither exists, copy it.
export async function shareAnywhere(text, toast, url) {
  try {
    const Share = window.Capacitor?.Plugins?.Share;
    if (IS_NATIVE && Share?.share) { await Share.share({ title: "LastPick", text, url, dialogTitle: "Share with" }); return; }
  } catch (e) { if (/cancel/i.test(String(e?.message || ""))) return; }
  if (navigator.share) { try { await navigator.share({ title: "LastPick", text }); return; } catch (e) { if (e?.name === "AbortError") return; } }
  await copyText(text); toast?.("Copied. Paste it in any app.");
}
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return; } catch { /* fall back below */ }
  const t = document.createElement("textarea"); t.value = text; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
  document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch { /* ignore */ } t.remove();
}

// Partner home: invite your customers to the LastPick customer app on the Play Store: one tap to WhatsApp (Telugu +
// English message with the shop's name), the phone's share menu, copy, or a QR poster to print or keep at the counter.
export const CUSTOMER_PLAY_URL = PLAY_URLS.customer;
export function inviteText(shop) {
  const name = shop ? `${shop} ` : "";
  return `${name}ఆఫర్లు ఇప్పుడు LastPick యాప్‌లో! 🛍️\nమా రోజువారీ ఆఫర్లు చూడటానికి LastPick యాప్ డౌన్‌లోడ్ చేసుకోండి:\n${CUSTOMER_PLAY_URL}\n\nSee ${shop ? shop + "'s" : "our"} daily offers on the LastPick app. Download from Google Play: ${CUSTOMER_PLAY_URL}`;
}
export function ShareCustomerApp({ compact = false }) {
  const { toast, business } = useApp();
  const [poster, setPoster] = useState(false);
  const msg = inviteText(business?.name);
  // compact (partner Home, Dec 2026): one slim line with three small buttons
  if (compact) return (
    <section className="invite-mini" aria-label="Invite your customers">
      <span className="im-ic" aria-hidden="true"><Icon d="share" size={18} stroke={2.2} /></span>
      <div className="grow"><b>Invite your customers</b><small>App link on WhatsApp, or a QR at your counter</small></div>
      <a className="im-b wa" href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer" aria-label="Invite on WhatsApp"><WaIcon size={18} /></a>
      <button type="button" className="im-b" onClick={() => setPoster(true)} aria-label="QR poster">▦</button>
      <button type="button" className="im-b" onClick={() => shareAnywhere(msg, toast, CUSTOMER_PLAY_URL)} aria-label="Share another way"><Icon d="share" size={16} stroke={2.2} /></button>
      {poster && <QrPoster shop={business?.name} onClose={() => setPoster(false)} />}
    </section>
  );
  return (
    <section className="soonbanner invitecard" aria-label="Invite your customers">
      <div className="soon-top">
        <span className="soon-ic" aria-hidden="true"><Icon d="share" size={24} stroke={2} /></span>
        <div>
          <b>Invite your customers</b>
          <p>Send the LastPick app link to your regular customers on WhatsApp, or keep a QR poster at your counter. They see your offers and call you directly.</p>
        </div>
      </div>
      <div className="soon-btns invite-btns">
        <a className="btn wa sm" href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer"><WaIcon size={17} /> WhatsApp</a>
        <button type="button" className="btn main sm" onClick={() => setPoster(true)}>▦ QR poster</button>
        <button type="button" className="btn ghost sm" onClick={() => shareAnywhere(msg, toast, CUSTOMER_PLAY_URL)}><Icon d="share" size={16} stroke={2} /> More</button>
      </div>
      {poster && <QrPoster shop={business?.name} onClose={() => setPoster(false)} />}
    </section>
  );
}

// The counter poster: shop name, "scan to get the LastPick app", the QR code (Play Store link). Print it, save it as a
// picture, or show it on the phone.
function QrPoster({ shop, onClose }) {
  const { toast } = useApp();
  const svg = useMemo(() => qrSvg(CUSTOMER_PLAY_URL, { dark: "#0B3B3A" }), []);
  const save = async () => {
    try {
      const W = 1240, H = 1754, c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d");
      g.fillStyle = "#FFF8EE"; g.fillRect(0, 0, W, H); g.fillStyle = "#0B3B3A"; g.fillRect(0, 0, W, 300);
      g.fillStyle = "#fff"; g.textAlign = "center"; g.font = "800 92px Inter, sans-serif"; g.fillText("LastPick", W / 2, 150);
      g.font = "600 40px Inter, sans-serif"; g.fillText("Daily offers near you", W / 2, 225);
      g.fillStyle = "#3a1d0e"; g.font = "800 64px Inter, 'Noto Sans Telugu', sans-serif"; g.fillText(String(shop || "").slice(0, 28), W / 2, 420);
      g.font = "700 46px 'Noto Sans Telugu', Inter, sans-serif"; g.fillText("మా ఆఫర్ల కోసం స్కాన్ చేయండి", W / 2, 510);
      const img = new Image(); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
      await img.decode(); g.imageSmoothingEnabled = false; g.drawImage(img, (W - 860) / 2, 580, 860, 860);
      g.fillStyle = "#3a1d0e"; g.font = "600 42px Inter, sans-serif"; g.fillText("Scan to get the LastPick app on Google Play", W / 2, 1530);
      g.font = "500 34px Inter, sans-serif"; g.fillStyle = "#6b5545"; g.fillText("See our offers and call us directly", W / 2, 1600);
      const url = c.toDataURL("image/png");
      const a = document.createElement("a"); a.href = url; a.download = "LastPick-QR-poster.png"; document.body.appendChild(a); a.click(); a.remove();
      if (IS_NATIVE) toast("If nothing downloaded, take a screenshot of the poster");
    } catch { toast("Couldn't save the poster. Take a screenshot instead."); }
  };
  return (
    <Sheet onClose={onClose}>
      <h3 style={{ margin: "0 0 10px", textAlign: "center" }}>QR poster for your counter</h3>
      <div className="qrposter" id="qrposter">
        <div className="qp-top"><b>LastPick</b><span>Daily offers near you</span></div>
        {shop && <div className="qp-shop">{shop}</div>}
        <div className="qp-te" lang="te">మా ఆఫర్ల కోసం స్కాన్ చేయండి</div>
        <div className="qp-code" dangerouslySetInnerHTML={{ __html: svg }} />
        <div className="qp-en">Scan to get the LastPick app on Google Play</div>
        <div className="qp-sub">See our offers and call us directly</div>
      </div>
      <div className="gap" style={{ justifyContent: "center", marginTop: 12 }}>
        {!IS_NATIVE && <button type="button" className="btn main sm" onClick={() => window.print()}>🖨 Print</button>}
        <button type="button" className={"btn sm " + (IS_NATIVE ? "main" : "ghost")} onClick={save}>⬇ Save picture</button>
      </div>
      <p className="muted small" style={{ textAlign: "center", marginTop: 8 }}>Customers scan it with their phone camera. It opens the LastPick app on Google Play.</p>
    </Sheet>
  );
}

export function Toggle({ on, onChange, title, sub }) {
  return (
    <div className="toggle">
      <div><b style={{ fontSize: 14 }}>{title}</b>{sub && <div className="muted small">{sub}</div>}</div>
      <button type="button" aria-pressed={on} className={"sw " + (on ? "on" : "")} onClick={() => onChange(!on)} />
    </div>
  );
}

// Mobile check by "send us the code on WhatsApp" (sign-up and KYC): a WhatsApp-style card with the exact message,
// a big button that opens WhatsApp with it typed in, and the app asking the server every 3 seconds until it arrives.
const WaIcon = ({ size = 20 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.1 5.1 0 0 0 1.1 2.7 11.7 11.7 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .1-1.3c0-.1-.2-.2-.4-.3z"/></svg>;
// Two small pictures that show how to send the code: 1) tap the green button here, 2) press Send in WhatsApp.
function WaSteps({ text, button }) {
  const msg = String(text || "LastPick code 123456").slice(0, 28);
  return (
    <div className="wastepswrap">
    <div className="wasteps" aria-label="How to verify: 2 steps">
      <div className="wastep">
        <div className="wpic p1" aria-hidden="true">
          <div className="wbar">LastPick</div>
          <div className="wbody"><i className="wl" /><i className="wl s" /><span className="wbtn"><WaIcon size={9} /> {button}</span><span className="tap" /></div>
        </div>
        <div className="wcap"><b>1</b><span>Tap <b>{button}</b></span></div>
      </div>
      <div className="warrow" aria-hidden="true">→</div>
      <div className="wastep">
        <div className="wpic p2" aria-hidden="true">
          <div className="wbar wa"><span className="wav">LP</span> LastPick</div>
          <div className="wbody chatbg" />
          <div className="winput"><span className="wtxt">{msg}</span><span className="wsend">➤</span><span className="tap" /></div>
        </div>
        <div className="wcap"><b>2</b><span>Press <b>Send ➤</b> in WhatsApp, then come back</span></div>
      </div>
    </div>
    <a className="wadl" href={`${import.meta.env.BASE_URL || "/"}whatsapp-steps.jpg`} download="LastPick-WhatsApp-steps.jpg" target="_blank" rel="noopener noreferrer">
      <Icon d="download" size={13} stroke={2.4} /> Download the steps</a>
    </div>
  );
}
export function WaReplyBox({ start, phone, verified, onVerified, onNewCode, compact }) {
  const [checking, setChecking] = useState(false);
  const [notYet, setNotYet] = useState(false);
  const checkNow = async () => {
    setChecking(true); setNotYet(false);
    try { const r = await api.phoneStatus(phone, start.code); if (r?.verified) onVerified(start.code); else setNotYet(true); } catch { setNotYet(true); }
    setChecking(false);
  };
  useEffect(() => {
    if (!start?.code || verified) return undefined;
    let stop = false;
    const tick = async () => {
      if (stop || document.hidden) return;
      try { const r = await api.phoneStatus(phone, start.code); if (r?.verified && !stop) onVerified(start.code); } catch { /* try again */ }
    };
    const t = setInterval(tick, 3000);
    const vis = () => { if (!document.hidden) tick(); };
    document.addEventListener("visibilitychange", vis);
    return () => { stop = true; clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, [start?.code, phone, verified]);
  const num = String(start?.number || "").replace(/^\+91(\d{5})(\d{5})$/, "+91 $1 $2");
  // light version (customer app): one line, one button, no chat preview
  if (compact) return (
    <div className="vbox walite">
      <div className="vh"><b><span className="waico" aria-hidden="true"><WaIcon size={18} /></span>2. Mobile on WhatsApp</b>
        <span className={"vs " + (verified ? "ok" : "wait")}>{verified ? "✓ Verified" : "Send 1 message"}</span></div>
      {verified ? <div className="vsub">Your number is verified.</div> : <>
        <WaSteps text={start?.text} button="Verify on WhatsApp" />
        <a className="wa-btn" href={start?.link} target="_blank" rel="noopener noreferrer"><WaIcon size={20} /> Verify on WhatsApp</a>
        <div className="vwait"><i className="dot" aria-hidden="true" /> Waiting · <button type="button" disabled={checking} onClick={checkNow}>{checking ? "Checking…" : "Check now"}</button>{onNewCode && <> · <button type="button" onClick={onNewCode}>New code</button></>}</div>
        {notYet && <div className="vwarn">Not received yet. Press Send in WhatsApp, then tap Check now.</div>}
      </>}
    </div>
  );
  return (
    <div className="wacard">
      <div className="wahead">
        <div className="av" aria-hidden="true">LP</div>
        <div><b>{APP_NAME}</b><small>{num} · business</small></div>
        <span className="vs">{verified ? "✓ Verified" : "Step 2"}</span>
      </div>
      <div className="chat" aria-label="Preview of the WhatsApp message">
        <div className="me">{start?.text}<small>now <i>✓✓</i></small></div>
        {verified && <div className="them">✅ Your mobile number is verified.</div>}
      </div>
      <div className="foot">
        {verified ? <div className="vdone">✓ Mobile number verified on WhatsApp</div> : <>
          <WaSteps text={start?.text} button="Open WhatsApp and send" />
          <a className="wa-btn" href={start?.link} target="_blank" rel="noopener noreferrer"><WaIcon size={22} /> Open WhatsApp and send</a>
          <div className="vwait"><i className="dot" aria-hidden="true" /> Waiting for your message · <button type="button" disabled={checking} onClick={checkNow}>{checking ? "Checking…" : "Check now"}</button>{onNewCode && <> · <button type="button" onClick={onNewCode}>New code</button></>}</div>
          {notYet && <div className="vwarn">Not received yet. Press Send in WhatsApp from {phone ? "this same number" : "your number"}, then tap Check now.</div>}
          <div className="vtrust"><span aria-hidden="true">🔒</span><span>Send it from the number you entered. We use this message only to check your number and never message you on WhatsApp.</span></div>
        </>}
      </div>
    </div>
  );
}

// 6 code boxes over one real input (so paste and the phone's code autofill still work)
export function OtpBoxes({ value, onChange, state, id, autoFocus }) {
  const [focus, setFocus] = useState(false);
  const v = String(value || "");
  return (
    <div className={"vcode" + (state ? " " + state : "")}>
      {[0, 1, 2, 3, 4, 5].map((i) => <span key={i} className={focus && !state && i === Math.min(v.length, 5) ? "cur" : ""}>{v[i] || ""}</span>)}
      <input id={id} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={v} autoFocus={autoFocus} aria-label="6-digit code"
        onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))} />
    </div>
  );
}

export function Sheet({ onClose, children }) {
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    const back = (e) => { e.preventDefault(); onClose(); }; // Android phone back closes the sheet first
    window.addEventListener("keydown", k);
    window.addEventListener("lp:back", back);
    return () => { window.removeEventListener("keydown", k); window.removeEventListener("lp:back", back); };
  }, [onClose]);
  return <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}><div className="sheet">{children}</div></div>;
}

// Back: the previous page in the app; with none (opened from a link, a fresh start), "to" or the page's parent.
export function BackButton({ to }) {
  const { session } = useApp();
  return <button className="back" aria-label="Back" onClick={() => goBack({ fallback: to, loggedIn: !!session }) || navigate("/")}><Icon d="back" size={20} stroke={2.2} /></button>;
}

// Requires login; otherwise shows a prompt that returns here after login.
export function NeedLogin({ children, why = "Log in to continue", browse = false }) {
  const { session, loading, signInOff } = useApp();
  if (browse && signInOff) return children; // customer sign-in is off (Admin switch): offers open to everyone
  if (signInOff && !session) return <Empty icon={<span className="emptyic"><Icon d="lock" size={30} /></span>} title="Not available right now" action={<a className="btn main" style={{ maxWidth: 320 }} href="#/">See offers</a>}>Browse offers and call shops directly.</Empty>;
  if (loading) return <Spinner />;
  if (!session) {
    const next = encodeURIComponent(window.location.hash.slice(1) || "/");
    return <Empty icon={<span className="emptyic"><Icon d="lock" size={30} /></span>} title={why} action={<a className="btn main" style={{ maxWidth: 320 }} href={`#/login?next=${next}`}><Icon d="user" size={18} stroke={2.2} />Log in or sign up</a>}>It takes less than a minute.</Empty>;
  }
  return children;
}

export const Disclaimer = () => (
  <div className="note">
    {APP_NAME} only connects customers and owners. The offer, payment and service are between you and the other party, and {APP_NAME} is not
    responsible for them. Never pay an advance to someone you haven't verified. See our <a className="link" href="#/terms">terms</a>.
  </div>
);

// Leaflet map, loaded only when shown.
// Map of offers around the customer. Built ONCE, then only the markers and centre are updated, so it doesn't flash
// or lose its tiles when the list refreshes. Re-measures itself when its box changes size (the usual reason a
// Leaflet map shows grey or half-loaded tiles).
// Google Maps at a point (opens the Google Maps app on phones that have it)
export const gmapsUrl = (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

export function MapView({ offers, center, me = true }) {
  const { config } = useApp();
  if (config?.mapsOn === false) return <MapsOffList offers={offers} center={center} />;
  return <LeafletMap offers={offers} center={center} showMe={me} />;
}
// Maps switched off by the admin (OpenStreetMap slow or down): just a short note, no map.
function MapsOffList() {
  return <Empty icon="🗺️" title="Map is paused now" />;
}
function LeafletMap({ offers, center, showMe = true }) {
  const ref = useRef(null);
  const mapRef = useRef(null);   // { L, map, layer, me }
  const fitted = useRef(false);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let cancelled = false, ro = null;
    (async () => {
      try {
        const L = (await import("leaflet")).default;
        await import("leaflet/dist/leaflet.css");
        if (cancelled || !ref.current) return;
        const map = L.map(ref.current, { zoomControl: true }).setView([center.lat, center.lng], 12);
        const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" });
        let errors = 0;
        tiles.on("tileerror", () => { errors += 1; if (errors > 20) setFailed(true); });
        tiles.on("load", () => { errors = 0; });
        tiles.addTo(map);
        const layer = L.layerGroup().addTo(map);
        const me = L.circleMarker([center.lat, center.lng], { radius: 8, color: "#fff", weight: 3, fillColor: "#2f7bff", fillOpacity: 1 }); // "you are here" (only with live location)
        mapRef.current = { L, map, layer, me };
        // measure again once the page has laid out, and whenever the box resizes
        requestAnimationFrame(() => map.invalidateSize());
        setTimeout(() => map.invalidateSize(), 400);
        if (typeof ResizeObserver !== "undefined") { ro = new ResizeObserver(() => map.invalidateSize()); ro.observe(ref.current); }
        setReady(true);
      } catch (e) {
        console.error(e);
        setFailed(true);
      }
    })();
    return () => { cancelled = true; if (ro) ro.disconnect(); if (mapRef.current) { mapRef.current.map.remove(); mapRef.current = null; } };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // markers: replaced when the offers change, without rebuilding the map
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m) return;
    m.layer.clearLayers();
    m.me.setLatLng([center.lat, center.lng]);
    if (showMe && !m.map.hasLayer(m.me)) m.me.addTo(m.map); else if (!showMe && m.map.hasLayer(m.me)) m.me.remove();
    const pts = [];
    (offers || []).filter((o) => o.business?.lat != null).forEach((o) => {
      const icon = m.L.divIcon({ className: "", html: `<div class="price-pin">${multiItem(o) ? `Up to ${discount(o)}%` : rupee(o.price)}</div>`, iconSize: null });
      // tap a pin: the deal, with a link to open it and one to see the shop in Google Maps
      const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
      m.L.marker([o.business.lat, o.business.lng], { icon }).addTo(m.layer).bindPopup(
        `<div class="mpop"><b>${esc(o.title)}</b><div>${esc(o.business?.name)}${o.business?.city ? " · " + esc(o.business.city) : ""}</div>`
        + `<a href="#/offer/${encodeURIComponent(o.id)}">View offer</a><a href="${gmapsUrl(o.business.lat, o.business.lng)}" target="_blank" rel="noreferrer">Open in Google Maps</a></div>`);
      pts.push([o.business.lat, o.business.lng]);
    });
    // zoom to fit only the first time, so a refresh doesn't jump the map while someone is looking around
    if (!fitted.current) {
      if (pts.length) m.map.fitBounds(showMe ? [...pts, [center.lat, center.lng]] : pts, { padding: [40, 40], maxZoom: 14 });
      else m.map.setView([center.lat, center.lng], 12);
      fitted.current = true;
    }
  }, [ready, offers, center.lat, center.lng, showMe]);
  if (failed) return <Empty icon="🗺️" title="Map couldn't load" action={<button className="btn ghost" onClick={() => window.location.reload()}>Try again</button>}>Check your internet connection and try again. You can still open each deal from Home and find the shop in Google Maps.</Empty>;
  return <div className="map-box" ref={ref} />;
}

export const catLabel = (id) => { const c = categoryOf(id); return `${c.icon} ${c.label}`; };

// Keeps a page's data fresh: loads now, again every 20 seconds, whenever the window comes back into view, and when the
// person pulls the page down (pull to refresh). load(first) gets true only for the first load, so later reloads can
// skip the spinner.
export function useLive(load, deps = [], ms = 20000) {
  useEffect(() => {
    load(true);
    const t = setInterval(() => { if (document.visibilityState !== "hidden") load(false); }, ms);
    const back = () => { if (document.visibilityState !== "hidden") load(false); };
    const pulled = () => load(false);
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    window.addEventListener("lp:refresh", pulled);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", back); window.removeEventListener("focus", back); window.removeEventListener("lp:refresh", pulled); };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}

// Pull to refresh (customer and partner apps): at the top of a page, pull down and let go: every list on the page
// reloads ("lp:refresh"). Not while a pop-up sheet is open.
export function PullToRefresh() {
  const [pull, setPull] = useState(0); const [busy, setBusy] = useState(false);
  useEffect(() => {
    let y0 = null, d = 0;
    const start = (e) => { y0 = window.scrollY <= 0 && !document.querySelector(".overlay") && e.touches.length === 1 ? e.touches[0].clientY : null; d = 0; };
    const move = (e) => { if (y0 == null) return; d = Math.max(0, e.touches[0].clientY - y0); if (window.scrollY > 0) { y0 = null; d = 0; } setPull(Math.min(d, 110)); };
    const end = () => {
      if (y0 != null && d > 75) { setBusy(true); window.dispatchEvent(new Event("lp:refresh")); setTimeout(() => setBusy(false), 900); }
      y0 = null; d = 0; setPull(0);
    };
    window.addEventListener("touchstart", start, { passive: true }); window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", end); window.addEventListener("touchcancel", end);
    return () => { window.removeEventListener("touchstart", start); window.removeEventListener("touchmove", move); window.removeEventListener("touchend", end); window.removeEventListener("touchcancel", end); };
  }, []);
  if (!busy && pull < 12) return null;
  const ready = pull > 75;
  return <div className={"ptr" + (busy ? " busy" : "")} style={busy ? undefined : { transform: `translate(-50%, ${pull * 0.6}px)` }} role="status" aria-live="polite">
    <span className="ptr-ic" style={busy ? undefined : { transform: `rotate(${pull * 3}deg)` }}>↻</span>{busy ? "Refreshing…" : ready ? "Release to refresh" : "Pull to refresh"}</div>;
}

// Customer app: a round ↻ button (beside Instagram on Home, in the header of a category). Offers reload only when it
// is tapped or the page is pulled down; it spins while loading and says when the offers were last updated.
export function RefreshButton({ busy, at, onClick, className = "cround glassy" }) {
  const now = useNow(30000);
  const mins = at ? Math.floor((now - at) / 60000) : null;
  const ago = mins == null ? "" : mins < 1 ? "updated just now" : mins < 60 ? `updated ${mins} min ago` : `updated ${Math.floor(mins / 60)} h ago`;
  const [spin, setSpin] = useState(false);
  const go = async () => { if (spin) return; setSpin(true); try { await onClick(); } finally { setSpin(false); } };
  busy = busy || spin;
  return (
    <button type="button" className={className + " refbtn" + (busy ? " busy" : "")} disabled={busy} onClick={go}
      aria-label={busy ? "Refreshing offers" : `Refresh offers${ago ? ", " + ago : ""}`} title={busy ? "Refreshing…" : `Refresh offers${ago ? " (" + ago + ")" : ""}`}>
      <Icon d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" size={19} stroke={2.2} />
    </button>
  );
}

// A shop's own Instagram page and YouTube channel (partner adds them in Business profile). Shown on the offer page.
const IG_SVG = <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" /></svg>;
const YT_SVG = <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="4" /><path d="M10 9.2v5.6l4.8-2.8z" fill="currentColor" /></svg>;
export function ShopSocial({ instagram, youtube, name = "the shop", style }) {
  if (!instagram && !youtube) return null;
  return (
    <div className="shopsocial" style={style}>
      {instagram && <a className="ss-ig" href={instagram} target="_blank" rel="noopener noreferrer" aria-label={`${name} on Instagram`}>{IG_SVG}Instagram</a>}
      {youtube && <a className="ss-yt" href={youtube} target="_blank" rel="noopener noreferrer" aria-label={`${name} on YouTube`}>{YT_SVG}YouTube</a>}
    </div>
  );
}

// Instagram icon. While a link isn't set yet, the icon is shown greyed out with "coming soon".
export function SocialLinks({ style, className = "" }) {
  const items = [
    ["instagram", "Instagram", <svg key="i" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" /></svg>],
  ];
  return (
    <div className={"social-links " + className} style={style}>
      {items.map(([k, label, icon]) => (SOCIAL[k]
        ? <a key={k} href={SOCIAL[k]} target="_blank" rel="noopener noreferrer" aria-label={`${APP_NAME} on ${label}`} title={label}>{icon}</a>
        : <span key={k} className="soon" aria-label={`${label} (coming soon)`} title={`${label} (coming soon)`}>{icon}</span>))}
    </div>
  );
}


// ------------------------------------------------------------------ Install app (add to home screen)
// Shown only to subscribed users (during free launch: logged-in customers and verified partners), and never once installed.
export function useCanInstall() {
  const [, bump] = useState(0);
  useEffect(() => onInstallChange(() => bump((n) => n + 1)), []);
  // anyone can install, signed in or not, subscribed or not
  return !IS_NATIVE && !isInstalled();
}

export function InstallSheet({ mode, onClose }) {
  return (
    <Sheet onClose={onClose}>
      {mode === "ios" ? <>
        <h2 className="title" style={{ fontSize: 19 }}>Install on iPhone</h2>
        <p className="muted" style={{ margin: "2px 0 10px" }}>Open this page in Safari, then:</p>
        <ol className="isteps">
          <li><b>Tap Share</b> <span className="ikey" aria-hidden="true">⬆</span> at the bottom of Safari</li>
          <li>Scroll and tap <b>Add to Home Screen</b></li>
          <li>Tap <b>Add</b>. The {APP_NAME} icon appears on your phone.</li>
        </ol>
      </> : mode === "inapp" ? <>
        <h2 className="title" style={{ fontSize: 19 }}>Open in your browser first</h2>
        <p className="muted">Apps like Instagram and WhatsApp can't install other apps. Tap <b>⋮</b> or <b>…</b> at the top and choose <b>Open in browser</b> (Chrome or Safari), then tap Install app again.</p>
      </> : <>
        <h2 className="title" style={{ fontSize: 19 }}>Install {APP_NAME}</h2>
        <ol className="isteps">
          <li>Open the browser menu <b>⋮</b> (top right in Chrome)</li>
          <li>Tap <b>Install app</b> or <b>Add to Home screen</b></li>
          <li>Tap <b>Install</b>. The {APP_NAME} icon appears on your phone.</li>
        </ol>
      </>}
      <button className="btn dark" style={{ width: "100%", marginTop: 12 }} onClick={onClose}>Got it</button>
    </Sheet>
  );
}

export function useInstall() {
  const [sheet, setSheet] = useState(null);
  const run = async () => { const r = await install(); if (r === "ios" || r === "inapp" || r === "manual") setSheet(r); };
  const ui = sheet ? <InstallSheet mode={sheet} onClose={() => setSheet(null)} /> : null;
  return [run, ui];
}

// Round "Install app" button for the top bar of the home pages (before Instagram). Hidden once installed.
// Switched off for now (owner's choice, Play Store apps first); set SHOW_INSTALL_TOP = true to bring it back.
const SHOW_INSTALL_TOP = false;
export function InstallTopButton() {
  const [, bump] = useState(0);
  useEffect(() => onInstallChange(() => bump((n) => n + 1)), []);
  if (!SHOW_INSTALL_TOP || IS_NATIVE || isInstalled()) return null;
  return (
    <>
      <a className="cround glassy installtop" href={IS_OWNER_APP ? PLAY_URLS.partner : PLAY_URLS.customer} target="_blank" rel="noreferrer" aria-label="Get the app on Google Play (Android)" title="Get the app on Google Play (Android)">
        <Icon d="install" size={18} stroke={2} />
      </a>
    </>
  );
}

// ---------- Play Store apps with no payments ----------
// While Google Play Billing is off (admin switch, until the Google payments profile is approved) the Play Store
// apps show no plans, prices or buy buttons at all. Partners pay on the website (Razorpay); partners who register
// in the app are contacted by the LastPick team to complete their registration.
export function useNoPayApp() { const { config } = useApp(); return IS_NATIVE && !config?.googlePlay; }
const TEAM_MSG = {
  register: ["Thank you for registering! 🎉", "Our team will contact you soon to complete your registration. You can post offers once this is done."],
  plan: ["Almost there", "Our team will contact you soon to complete your registration. You can post offers once this is done."],
  rental: ["Our team will contact you", "To put your listing live, our team will contact you soon to complete it."],
};
export function TeamWillContact({ kind = "register", style }) {
  const [t, d] = TEAM_MSG[kind] || TEAM_MSG.register;
  return (
    <div className="teamcard" role="status" style={style}>
      <span className="tci" aria-hidden="true"><Icon d="headset" size={22} stroke={2} /></span>
      <div><b>{t}</b><div className="small">{d}</div><div className="small muted" style={{ marginTop: 6 }}>Questions? <a className="link" href={"mailto:" + SUPPORT_EMAIL}>{SUPPORT_EMAIL}</a></div></div>
    </div>
  );
}

// ---------- Partner plan bar: one bar for the current plan, at the top of the partner's screens ----------
// The day of payment is Day 1 and a plan runs till 11:59 PM (India time) on its last day.
const IST_MS = 19800000;
const istDayNo = (t) => Math.floor((t + IST_MS) / 86400000);
const shortDay = (ts) => new Date(ts).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata",
  ...(new Date(ts).getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
export function planBarState({ sub, trialEnd, freeMode, now = Date.now() }) {
  if (sub?.active && sub.currentPeriodEnd > now) {
    const left = istDayNo(sub.currentPeriodEnd) - istDayNo(now) + 1;
    const total = sub.periodStart ? istDayNo(sub.currentPeriodEnd) - istDayNo(sub.periodStart) + 1 : null;
    const dayNo = sub.periodStart ? istDayNo(now) - istDayNo(sub.periodStart) + 1 : null;
    return { kind: "pro", title: `${PLANS.owner.name}${sub.packDays ? ` · ${sub.packDays} days` : ""}`, left, total, dayNo, until: sub.currentPeriodEnd, packDays: sub.packDays || null };
  }
  if (trialEnd && trialEnd > now) {
    const left = istDayNo(trialEnd) - istDayNo(now) + 1;
    // extra days an admin gave by hand
    return { kind: "free", title: "🎁 Extra days from LastPick", left, total: left, until: trialEnd };
  }
  return { kind: "none", title: "No active plan", left: 0, freeMode };
}
export function PlanBar({ topUp = true }) {
  const { subs, trial, config, business } = useApp();
  const noPay = useNoPayApp();
  const now = useNow(60000);
  const st = planBarState({ sub: subs?.owner, trialEnd: trial?.owner, freeMode: !!config?.freeMode, now });
  if (st.kind === "none" && st.freeMode) return null; // Free mode: no plan bar, nothing about plans or prices
  if (st.kind === "free") return null; // days given by LastPick: no plan bar at all (nothing about free days or plans for partners)
  if (st.kind === "pro") st.title = "Business Pro";
  const low = st.left > 0 && st.left <= 2;
  const color = st.kind === "none" ? "#A23B2A" : low ? "#B45309" : "#8A4E57";
  // days left from the real end date and time; an hour countdown only in the last 24 hours
  const DAY = 86400000;
  const msLeft = st.kind !== "none" && st.until > now ? st.until - now : 0;
  const hourly = msLeft > 0 && msLeft < DAY;
  const hLeft = Math.floor(msLeft / 3600000), mLeft = Math.floor((msLeft % 3600000) / 60000);
  const dLeft = Math.ceil(msLeft / DAY);
  const start = subs?.owner?.periodStart || (st.until - Math.max(1, st.total || 1) * DAY);
  const endTime = st.until ? new Date(st.until).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).toUpperCase() : "";
  const leftText = st.kind === "none" ? "No plan" : hourly ? (hLeft ? `${hLeft}h ${mLeft}m left` : `${mLeft} min left`) : `${dLeft} day${dLeft === 1 ? "" : "s"} left`;
  const pct = msLeft ? Math.min(100, Math.max(4, ((now - start) / (st.until - start)) * 100)) : st.kind === "none" ? 0 : 100;
  return (
    <div className="planbar" role="status" aria-label={`Your plan: ${st.title}, ${leftText}`}>
      <div className="pbtop"><div><div className="pbk">Your plan</div><div className="pbt">{st.title}</div></div>
        <div className="pbl" style={{ color: hourly && hLeft < 3 ? "#B45309" : color }}>{leftText}</div></div>
      <div className="pbtrack"><div style={{ width: pct + "%", background: color }} /></div>
      <div className="pbsub">
        <span>{st.kind === "pro" || st.kind === "free" ? `Ends ${shortDay(st.until)}, ${endTime}`
            : noPay ? "Our team will contact you to complete it" : "Pick 15 or 30 days to post offers"}</span>
        {topUp && !noPay && !config?.freeMode && <a href="#/plans">{st.kind === "pro" ? "Top up" : "See packs"}</a>}
      </div>
    </div>
  );
}

// Partner app: the quality note in Telugu and English (welcome page and partner home). Nothing about free or paid plans.
export function QualityNote() {
  return (
    <div className="qnote">
      <div className="qnote-h" lang="te">⭐ LastPick లో మంచి సర్వీస్ ఇచ్చేవారికే చోటు</div>
      <div className="qnote-en">Good service keeps your place on LastPick</div>
      <p lang="te">కస్టమర్ల నుండి మంచి రివ్యూలు వచ్చిన పార్ట్‌నర్లకే మేము ప్రాధాన్యత ఇస్తాం.<span className="qnote-en">We give priority to partners with good customer reviews.</span></p>
      <div className="qnote-r"><span>⚠️</span><span><span lang="te">రివ్యూలు బాగాలేకపోతే పార్ట్‌నర్‌గా తొలగించబడతారు.</span><span className="qnote-en">Partners with poor reviews will be removed.</span></span></div>
      <div className="qnote-r"><span>💬</span><span><span lang="te">మంచి సర్వీస్ ఇవ్వండి, కస్టమర్లను రివ్యూ ఇవ్వమని అడగండి.</span><span className="qnote-en">Give good service and ask your customers for a review.</span></span></div>
    </div>
  );
}

// Partner sign-up: register while standing at the shop (the phone's GPS puts the shop on the map). Telugu + English.
export function AtShopNote({ style }) {
  return (
    <div className="qnote atshop" style={style}>
      <div className="qnote-r"><span>📍</span><span>
        <b lang="te">దయచేసి మీ షాప్ దగ్గర ఉండి రిజిస్టర్ చేసుకోండి.</b>
        <span lang="te" className="qnote-te2">మీ ఫోన్ లొకేషన్‌తో మీ షాప్‌ను మ్యాప్‌లో పెడతాం. దగ్గర్లోని కస్టమర్లు మీ ఆఫర్లు చూసేది దీని ద్వారానే.</span>
        <span className="qnote-en"><b>Please register while you are at your shop.</b> We use your phone's location to put your shop on the map, so nearby customers can see your offers.</span>
      </span></div>
    </div>
  );
}

// Dec 2026: the guide box at the top of a step. When a partner (or customer) misses something, it says what is
// wrong in one line and exactly what to do next, in plain words. The field to fix gets a red outline (class "need").
export function GuideBox({ guide }) {
  if (!guide) return null;
  return (
    <div className="wz-guide" role="alert"><span aria-hidden="true">✋</span>
      <div><b>{guide.t}</b>{guide.how && <p>{guide.how}</p>}</div></div>
  );
}
// what to do for a sign-up / log-in message, and which box to outline. Unknown messages show alone.
const SIGNUP_HOWS = [
  [/already registered/i, "Tap “Already have an account? Log in” at the bottom and log in with this e-mail or number.", ""],
  [/e-mail or .*mobile/i, "Type the e-mail or the 10-digit mobile number you registered with, then your password.", ""],
  [/owner's name|enter your name/i, "Type your name in the first box, for example Ramesh.", "su-name"],
  [/valid e-mail/i, "Type your e-mail, for example ramesh@gmail.com. It needs an @ and no spaces.", "su-email"],
  [/mobile number|digits/i, "Type your 10-digit WhatsApp number, without +91 or 0. For example 94401 23456.", "su-phone"],
  [/at least 8/i, "Make a password with 8 or more letters or numbers, for example Ramesh@123. Write it down so you remember it.", "su-pass"],
  [/don't match/i, "Type the same password again in the “Confirm password” box. Tap 👁 to see what you typed.", "su-pass2"],
  [/terms/i, "Tap the blue words “Terms”, scroll down to the end, then tap “I'm 18+ and I agree”.", "su-consent"],
  [/code from your e-mail|6-digit/i, "Open your e-mail app, find the message from LastPick (look in Spam too) and type the 6 numbers in the boxes.", "su-otp"],
  [/whatsapp message/i, "Tap the green WhatsApp button, send the message as it is, then come back to this app.", ""],
  [/what you sell/i, "Tap the box that matches your business, for example Food or Beauty.", "su-tiles"],
  [/photo/i, "Tap “Shop photo” and take a photo of your shop from the front, with your name board in it.", "su-photo"],
  [/wrong|incorrect|not right|doesn't match our records/i, "Check what you typed. Tap 👁 to see your password. Forgot it? Tap “Forgot password” to make a new one.", ""],
  [/code/i, "Type the 6 numbers we sent you. No message? Wait a minute, check Spam, or tap “Send again”.", ""],
  [/no account|not registered|not found/i, "Check the number or e-mail. New here? Tap “Create account” or “Register your business”.", ""],
];
export function signupGuide(err) {
  if (!err) return null;
  const m = SIGNUP_HOWS.find(([re]) => re.test(err));
  return { t: err, how: m ? m[1] : "", field: m ? m[2] : "" };
}
