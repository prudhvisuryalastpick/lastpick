import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api/index.js";
import { SponsoredBanner } from "./revenue.jsx";
import { StickerHero, IconSticker, PhotoSticker } from "./hero.jsx";
import { ContactCard } from "./contactus.jsx";
import { Logo } from "../lib/brand.jsx";
import { ShopSocial, RefreshButton, ServedStates, LocationHelp, copyText, shareAnywhere, useNoPayApp, InstallTopButton, useCanInstall, useInstall, JoinedTicker, useStats, TicketHint, BackButton, CategoryChips, Countdown, LiveTimer, daysAfterToday, startsAgainText, Disclaimer, Empty, MapView, NeedLogin, WaReplyBox, OfferCard, OfferImage, Sheet, SocialLinks, Spinner, catLabel, OfferQuote, QuoteStrip, PlayCard, VideoView } from "../components.jsx";
import { APP_NAME, CATEGORIES, IS_CUSTOMER_APP, IS_NATIVE, IS_OWNER_APP, MAJOR_CITIES, PARTNER_URL, PLANS, PLAY_URLS, REPORT_REASONS, categoryOf, cityKey } from "../lib/config.js";
import { HOME_TILES, Icon, catStyle } from "../lib/icons.jsx";
import { RatingBadge, ReviewSheet, ReviewsBlock } from "./reviews.jsx";
import { ago, allPhoto, clockIST, day, daysLeft, discount, itemsSummary, multiItem, hoursText, distanceKm, errText, isJob, kmText, prettyPhone, rupee, telLink, timeLeft, typePhone, validPhone, waLink } from "../lib/format.js";
import { navigate, useApp, useNow } from "../state.jsx";
import { placeLabel } from "../lib/address.js";
import { saleTypeOf } from "../lib/offerlists.js";
import { NoticeBell } from "./notices.jsx";
import { DISTRICTS } from "../lib/districts.js";
import { PostCard } from "./post.jsx";
import { GREATER_HYD, HYD_AREAS } from "../lib/hydareas.js";

// Offers load when the page opens, when the customer taps Refresh or pulls the page down, and when the app comes
// back on screen after 10 minutes or more. No timer in the background: that keeps the database work low.
const STALE_MS = 10 * 60 * 1000;
function useFresh(load, key, enabled = true) {
  const [offers, setOffers] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState(0);
  const reload = useRef(null);
  useEffect(() => {
    if (!enabled) { setOffers(null); return undefined; }
    let alive = true, again = null, last = 0;
    setOffers(null); setError("");
    const run = () => { setBusy(true); return load().then((o) => { if (!alive) return; last = Date.now(); setAt(last); setOffers(o); setError(""); })
      .catch((e) => { if (!alive) return; if (e?.offline) { again = setTimeout(run, 10000); return; } setError(errText(e)); })
      .finally(() => { if (alive) setBusy(false); }); };
    reload.current = run;
    run();
    const back = () => { if (document.visibilityState === "visible" && last && Date.now() - last >= STALE_MS) run(); };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("lp:refresh", run);
    return () => { alive = false; clearTimeout(again); document.removeEventListener("visibilitychange", back); window.removeEventListener("lp:refresh", run); };
  }, [key, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  // Refresh button: spins for at least 0.8 s and says "Offers updated", so a tap always shows it worked (one request only)
  const refresh = async (toast) => {
    if (busy) return;
    const t0 = Date.now();
    await reload.current?.();
    await new Promise((r) => setTimeout(r, Math.max(0, 800 - (Date.now() - t0))));
    toast?.("Offers updated");
  };
  return { offers, error, busy, at, refresh };
}

function useLiveOffers(city) {
  const { offers, error } = useFresh(() => api.listLive(city), city);
  return { offers, error };
}

// Offers for the area the customer chose: within N km of them, in a pincode, or a whole city.
// Logged out there are no offers, only how many are live (counts: { total, byCategory }).
function useAreaOffers() {
  const { area, location, locationStatus, city, session, signInOff } = useApp();
  const needGps = area.mode === "near" && !location.exact;
  const loggedIn = !!session || signInOff;
  const key = (area.mode === "district" ? `dist:${area.district}` : area.mode === "near" ? `near:${area.radius}:${location.lat.toFixed(3)},${location.lng.toFixed(3)}:${location.exact}`
    : area.mode === "pincode" ? `pin:${area.pincode}` : `city:${city.key}`) + (loggedIn ? ":in" : ":out");
  const where = area.mode === "district" ? { district: area.district } : area.mode === "near" ? { lat: location.lat, lng: location.lng, radius: area.radius }
    : area.mode === "pincode" ? { pincode: area.pincode } : { city: city.key };
  // logged out: only how many offers are live (counts: { total, byCategory })
  const loadOffers = () => (area.mode === "district" ? api.listByDistrict(area.district) : area.mode === "near" ? api.listNearby(location.lat, location.lng, area.radius)
    : area.mode === "pincode" ? api.listByPincode(area.pincode) : api.listLive(city.key));
  const f = useFresh(() => (loggedIn ? loadOffers() : api.liveCount(where)), key, !needGps);
  const counts = !loggedIn && f.offers && !Array.isArray(f.offers) ? f.offers : null;
  const offers = loggedIn && Array.isArray(f.offers) ? f.offers : null;
  return { offers, counts, error: f.error, needGps, locationStatus, refresh: f.refresh, busy: f.busy, at: f.at };
}

export function areaLabel(area, city) {
  if (area.mode === "district" && area.district === GREATER_HYD) return "Greater Hyderabad";
  if (area.mode === "district" && area.district.startsWith("hyd:")) return HYD_AREAS.find((a) => a.key === area.district.slice(4))?.name || area.hydName || "Hyderabad";
  if (area.mode === "district") return DISTRICTS.find((d) => d.key === area.district)?.name || "District";
  if (area.mode === "near") return `Within ${area.radius} km of you`;
  if (area.mode === "pincode") return `Pincode ${area.pincode}`;
  return city.name;
}

// ------------------------------------------------------------------ Home
const hourText = (h) => (h === 0 || h === 24 ? "12 AM" : h === 12 ? "12 PM" : h > 12 ? `${h - 12} PM` : `${h} AM`);
const initialsOf = (name) => String(name || "").trim().split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
const offLabel = (o) => (o.price === 0 ? "FREE" : discount(o) > 0 ? `-${discount(o)}%` : "");

// "Nandyal - 518501" chip beside the logo, on both homes; tap to refresh the location
export function useWhere() {
  const { location, locationStatus, place } = useApp();
  return location.exact
    ? (placeLabel(place) || "Finding your area…")
    : locationStatus === "asking" ? "Finding you…" : locationStatus === "off" ? "Pick your district" : "Location is off";
}
export function WhereChip({ where }) {
  const { location, retryLocation, toast } = useApp();
  return (
    <button className="cwho glassy" onClick={() => { retryLocation(); if (location.exact) toast("Showing offers within 30 km of you"); }} aria-label="Your location (tap to refresh)">
      <Icon d="place" size={16} stroke={2} /><span>{where}</span>
    </button>
  );
}

// Shown at the top of Home only when no partner has joined this pincode yet and there are no live deals within
// 30 km. Once even one partner joins, it's gone. The normal home page continues below it.
function ComingSoonBanner({ place }) {
  const { toast } = useApp();
  const town = place?.region || place?.city || "your area";
  const msg = `Post your shop's offers on ${APP_NAME} and reach customers near you: ${PARTNER_URL}`;
  return (
    <section className="soonbanner" aria-label={`${APP_NAME} is coming to ${town}`}>
      <div className="soon-top">
        <span className="soon-ic" aria-hidden="true"><Icon d="rocket" size={26} stroke={2} /></span>
        <div>
          <b>{APP_NAME} will be live in {town} soon</b>
          <p>We're signing up shops near you. Deals will show here as soon as the first ones go live. Know a shop? Invite them.</p>
        </div>
      </div>
      <div className="soon-btns">
        <button type="button" className="btn main sm" onClick={() => shareAnywhere(msg, toast, PARTNER_URL)}><Icon d="share" size={16} stroke={2} /> Invite a shop</button>
        <button type="button" className="btn ghost sm" onClick={async () => { await copyText(PARTNER_URL); toast("Link copied"); }}>⧉ Copy link</button>
      </div>
    </section>
  );
}

// Dec 2026: see offers near you (GPS, 30 km) or in any of the 59 districts of Andhra Pradesh and Telangana
// Greater Hyderabad (31 Dec 2026): one choice for the whole city (it spreads over three districts), then any of its areas
function DistrictPicker() {
  const { district, setDistrict, locationStatus, retryLocation } = useApp();
  const [counts, setCounts] = useState({});
  const [hyd, setHyd] = useState(null); // { zones, areas, total }
  useEffect(() => { api.districts?.().then((l) => setCounts(Object.fromEntries((l || []).map((d) => [d.key, d.liveOffers])))).catch(() => {}); }, []);
  const inHyd = district === GREATER_HYD || district.startsWith("hyd:");
  useEffect(() => { if (inHyd && !hyd) api.hydAreas?.().then(setHyd).catch(() => setHyd({ zones: [], areas: HYD_AREAS, total: 0 })); }, [inHyd]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = (k) => (counts[k] ? ` · ${counts[k]} live` : "");
  const label = (d) => `${d.name}${n(d.key)}`;
  const areaLabel2 = (a) => `${a.name}${a.liveOffers ? ` · ${a.liveOffers} live` : ""}`;
  return (
    <>
      <div className="distpick">
        <Icon d="place" size={18} stroke={2} />
        <select value={inHyd ? GREATER_HYD : district || (locationStatus === "granted" ? "near" : "")} onChange={(e) => { setDistrict(e.target.value); if (e.target.value === "near") retryLocation(); }} aria-label="Show offers in">
          <option value="" disabled>Pick your district</option>
          <option value="near">📍 Near me (30 km)</option>
          {["Andhra Pradesh", "Telangana"].map((st) => <optgroup key={st} label={st}>
            {st === "Telangana" && <option value={GREATER_HYD}>Greater Hyderabad (all areas)</option>}
            {DISTRICTS.filter((d) => d.state === st).map((d) => <option key={d.key} value={d.key}>{label(d)}</option>)}</optgroup>)}
        </select>
      </div>
      {inHyd && <div className="distpick sub">
        <Icon d="search" size={16} stroke={2} />
        <select value={district} onChange={(e) => setDistrict(e.target.value)} aria-label="Area in Hyderabad">
          <option value={GREATER_HYD}>All areas of Hyderabad{hyd?.total ? ` · ${hyd.total} live` : ""}</option>
          {(hyd?.zones?.length ? hyd.zones : [...new Set((hyd?.areas || HYD_AREAS).map((a) => a.zone))]).map((z) => <optgroup key={z} label={z}>
            {(hyd?.areas || HYD_AREAS).filter((a) => a.zone === z).map((a) => <option key={a.key} value={"hyd:" + a.key}>{areaLabel2(a)}</option>)}</optgroup>)}
        </select>
      </div>}
    </>
  );
}

export function Home() {
  const { location, isCustomer, session: realSession, loading, profile, config, place, retryLocation, toast, signInOff } = useApp();
  const session = realSession || (signInOff ? "guest" : null); // sign-in off: everyone sees offers as if logged in
  const { offers, counts, error, needGps, locationStatus, refresh, busy, at } = useAreaOffers();
  const [allCats, setAllCats] = useState(false);
  const [q, setQ] = useState("");
  const now = useNow(30000);
  // area = verified partners within 30 km of the phone (the same 30 km the offers come from)
  const stats = useStats(location.exact ? { lat: location.lat, lng: location.lng } : place?.pincode || "");
  const all = useMemo(() => (offers || []).filter((o) => o.endsAt > now), [offers, now]);
  // live now only: repeat offers waiting for tomorrow ("Starts again") are listed, but not counted as live
  const live = useMemo(() => all.filter((o) => !isJob(o) && !o.upcoming), [all]);
  const later = useMemo(() => all.filter((o) => o.upcoming), [all]);
  const ending = useMemo(() => live.filter((o) => o.endsAt - now <= 3600000).sort((a, b) => a.endsAt - b.endsAt).slice(0, 8), [live, now]);
  const featured = useMemo(() => live.filter((o) => o.featured).slice(0, 4), [live]);
  const results = useMemo(() => { const n = q.trim().toLowerCase(); return n ? live.filter((o) => `${o.title} ${o.description} ${o.business?.name} ${categoryOf(o.category)?.label || ""}`.toLowerCase().includes(n)) : []; }, [live, q]);
  const open = (id) => navigate(id === "rentals" ? "/rentals" : "/c/" + id);
  // logged out: the numbers only (offers need a login)
  const liveTotal = session ? (offers ? live.length : null) : counts ? counts.total : null;
  const catCount = (id) => (session ? live.filter((o) => o.category === id).length : counts?.byCategory?.[id] || 0);
  const catLater = (id) => (session ? later.filter((o) => o.category === id).length : 0);
  const known = session ? !!offers : !!counts;
  const noLocation = needGps && locationStatus !== "asking";
  const hours = config?.hours || { open: 4, close: 23 };
  const { area } = useApp();
  const whereText = area.mode === "district" ? `in ${areaLabel(area)}` : "near you";
  // always the live location (GPS): the area name, e.g. "Chikkadpally"
  const where = location.exact
    ? (placeLabel(place) || "Finding your area…")
    : locationStatus === "asking" ? "Finding you…" : locationStatus === "off" ? "Pick your district" : "Location is off";
  const top = (
    <div className="shero-top">
      {/* Dec 2026: no area name here (reverse lookup was sometimes wrong); the map is in Explore. The chip shows only
          when the location is off or still being found, so customers can tap to retry. */}
      <span className="tleft"><span className="plogo"><Logo size={38} /></span>{!location.exact && area.mode !== "district" && <WhereChip where={where} />}</span>
      <span className="gap" style={{ gap: 8 }}>
      <InstallTopButton />
      {session && !needGps && <RefreshButton busy={busy} at={at} onClick={() => refresh(toast)} />}
      <SocialLinks className="glassy-icons" />
      <NoticeBell />
      {signInOff ? null : session
        ? <a className="cround glassy" href="#/account" aria-label="Your account">{initialsOf(profile?.name) || <Icon d="user" size={18} stroke={2} />}</a>
        : <a className="pill light sm" href="#/login">Log in</a>}
      </span>
    </div>
  );
  return (
    <>
      <StickerHero top={top} liveCount={liveTotal} onOpen={open} whereText={whereText}
        pill={!session && !loading ? <a className="pill light locked" href="#/login"><b>{liveTotal != null ? `${liveTotal} live ${whereText}` : `Live ${whereText}`}</b><small><Icon d="lock" size={11} stroke={2.4} /> Log in to see</small></a> : null} />
      {known && liveTotal === 0 && !noLocation && stats?.partners?.area === 0 && <ComingSoonBanner place={place} />}
      <DistrictPicker />
      <ServedStates />
      {/* "Why LastPick" video hidden (31 Dec 2026) until its wording is updated for all of AP and Telangana */}
      <QuoteStrip variant="inline" />
      {/* Dec 2026: categories right after the quote, before help and search */}
      <SectionHead title="Shop by category" action="All" onAction={() => setAllCats(true)} />
      <div className="catgrid">
        {HOME_TILES.filter((t) => !(config?.categoriesOff || []).includes(t.id)).map((t, k) => { const st = catStyle(t.id); const n = catCount(t.id); return (
          <button key={t.id} className="cattile" onClick={() => open(t.id)}>
            <PhotoSticker photos={config?.categoryPhotos?.[t.id]} icon={st.icon} bg={st.tint} fg={st.ink} size={54} rot={[-6, 4, -3, 6][k % 4]} offset={k} />
            <b>{st.short}</b><span>{known ? (n ? `${n} live` : catLater(t.id) ? `${catLater(t.id)} tomorrow` : "None yet") : " "}</span>
          </button>); })}
      </div>
      {noLocation ? <LocationScreen status={locationStatus} onRetry={retryLocation} /> : q.trim() && !session ? (
        <NeedLogin why="Log in to search offers" />
      ) : q.trim() ? (
        <>
          <div className="shead"><h2>Results for "{q.trim()}"</h2></div>
          {results.length === 0 ? <Empty icon={<span className="emptyic"><Icon d="search" size={30} /></span>} title="Nothing matches right now">Try another word, or check back this evening.</Empty> : results.map((o) => <OfferCard key={o.id} offer={o} />)}
        </>
      ) : <>
        {config?.night && <div className="nightcard"><Icon d="moon" size={22} /><span><b>Night hours.</b> Shops reopen at {hourText(hours.open)}. Open a category to see offers that start again tomorrow.</span></div>}
        {!isCustomer && realSession && <a className="cbanner" href="#/plans"><span className="bi"><Icon d="lock" size={20} /></span><span>{PLANS.customer.tagline} · just {PLANS.customer.perDay} ({rupee(PLANS.customer.price)} for {PLANS.customer.period}). See shops' numbers and contact them.</span></a>}
        {error && <div className="pad"><div className="error">{error}</div><TicketHint /></div>}
        <PlayCard />
        <CustomerWhy />
        <SponsoredBanner />
        {!known && !error && !needGps && <Spinner />}
      </>}
      {allCats && <AllCategories value="all" onPick={(id) => { setAllCats(false); open(id); }} onClose={() => setAllCats(false)} />}
    </>
  );
}

// One category's offers only (Home tiles and the hero open this page).
// Bus tickets: each route with a live "leaves in 2h 05m 09s" timer; routes whose bus has left disappear,
// sold-out routes show "Sold out". First 3, then "Show all routes".
const hms = (ms) => { const t = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60; return `${h ? h + "h " : ""}${String(m).padStart(h ? 2 : 1, "0")}m ${String(x).padStart(2, "0")}s`; };
// Shown with bus tickets: who the agencies are and how booking works
export function BusTrust() {
  return <div className="bustrust"><Icon d="shield" size={18} stroke={2.2} /><span><b>Verified travel agencies, trusted partners of {APP_NAME}.</b> We check each agency's licence and office before they can post. Call the agency to book; you pay them directly.</span></div>;
}
// Travel cars with a driver or self-drive (no fixed route): car, what the price is for, prices, a short note
export function CarRates({ items }) {
  return (
    <div className="busroutes" aria-label="Cars in this offer">
      {items.map((it, i) => {
        const pct = Math.round((1 - it.p / it.a) * 100);
        return (
          <div className="br" key={i}>
            <div className="brt"><b>🚗 {it.cm || it.n}</b><span className="chip small seat">{it.k === "self" ? "Self-drive" : "With driver"}</span></div>
            <div className="brt"><span className="muted small">{it.u}{it.nt ? ` · ${it.nt}` : ""}</span>
              <span><s>{rupee(it.a)}</s> <b className="brp">{rupee(it.p)}</b>{pct > 0 && <small className="brpc">{pct}% off</small>}</span></div>
          </div>
        );
      })}
    </div>
  );
}
export function BusRoutes({ items }) {
  const now = useNow(1000);
  const [all, setAll] = useState(false);
  const live = items.filter((it) => !it.d || it.d > now).sort((a, b) => (a.d || 0) - (b.d || 0));
  if (!live.length) return <div className="olist"><div className="oi"><span className="muted">All {items.some((x) => x.v === "car") ? "cars" : "buses"} in this offer have left.</span></div></div>;
  const shown = all ? live : live.slice(0, 3);
  return (
    <div className="busroutes" aria-label="Routes in this offer">
      {shown.map((it, i) => {
        const pct = Math.round((1 - it.p / it.a) * 100), sold = it.s === 0;
        return (
          <div className={"br" + (sold ? " sold" : "")} key={i}>
            <div className="brt"><b>{it.f} → {it.t}</b><span className={"chip small " + (sold ? "" : "seat")}>{sold ? (it.wc ? "Booked" : "Sold out") : it.wc ? "Whole car" : `${it.s} seat${it.s === 1 ? "" : "s"} left`}</span></div>
            {it.v === "car" && <div className="brcar">🚗 {it.cm}</div>}
            <div className="brt"><span className="muted small">Leaves {clockTime(it.d)} · in <b className={it.d - now < 3600000 ? "soonred" : ""}>{hms(it.d - now)}</b></span>
              <span><s>{rupee(it.a)}</s> <b className="brp">{rupee(it.p)}</b>{pct > 0 && <small className="brpc">{pct}% off</small>}</span></div>
          </div>
        );
      })}
      {live.length > 3 && <button className="btn line sm" style={{ width: "100%" }} onClick={() => setAll((x) => !x)}>{all ? "Show fewer" : `Show all ${live.length} routes`}</button>}
    </div>
  );
}

// Offers need a login: logged out, the category, map and offer pages ask to log in first.
export function CategoryPage({ id }) {
  return <NeedLogin browse why={`Log in to see ${categoryOf(id)?.label || "offers"} near you`}><CategoryInner id={id} /></NeedLogin>;
}
function CategoryInner({ id }) {
  const { config: cfg } = useApp();
  if ((cfg?.categoriesOff || []).includes(id)) return <Empty icon={<span className="emptyic"><Icon d={catStyle(id).icon} size={30} /></span>} title={`${categoryOf(id)?.label || "This category"} is coming back soon`} action={<a className="btn ghost" href="#/">See other categories</a>}>Meanwhile, see the offers in other categories.</Empty>;
  return <CategoryList id={id} />;
}
function CategoryList({ id }) {
  const { offers, error, needGps } = useAreaOffers();
  const { location, config, area } = useApp();
  const hours = config?.hours || { open: 4, close: 23 };
  const whereText = area.mode === "district" ? `in ${areaLabel(area)}` : "near you";
  const [sort, setSort] = useState("new"); // newest first, like Instagram (31 Dec 2026)
  const [from, setFrom] = useState(""), [to, setTo] = useState(""); // bus tickets: From → To search
  const now = useNow(30000);
  const st = catStyle(id);
  const starts = (a, b) => !b.trim() || (a || "").toLowerCase().startsWith(b.trim().toLowerCase());
  const list = useMemo(() => (offers || []).filter((o) => o.endsAt > now && o.category === id)
    .filter((o) => id !== "bus" || (!from.trim() && !to.trim()) || (o.items || []).some((it) => it.d > now && starts(it.f, from) && starts(it.t, to)))
    .map((o) => ({ o, km: distanceKm(location, o.business) }))
    .sort((a, b) => (b.o.featured ? 1 : 0) - (a.o.featured ? 1 : 0) || (sort === "near" ? (a.km ?? 1e9) - (b.km ?? 1e9) : sort === "off" ? discount(b.o) - discount(a.o) : sort === "new" ? (b.o.createdAt || 0) - (a.o.createdAt || 0) : a.o.endsAt - b.o.endsAt))
    .map((x) => x.o), [offers, id, sort, location, now, from, to]);
  return (
    <>
      <div className="phead"><a className="cround" href="#/" aria-label="Back to home"><Icon d="M15 5l-7 7 7 7" size={20} stroke={2.2} /></a><IconSticker icon={st.icon} bg={st.tint} fg={st.ink} size={44} rot={-6} /><div><h1>{categoryOf(id)?.label || "Offers"}</h1><div className="sub">{offers ? `${list.filter((o) => !o.upcoming).length} live deal${list.filter((o) => !o.upcoming).length === 1 ? "" : "s"} ${whereText}${list.some((o) => o.upcoming) ? ` · ${list.filter((o) => o.upcoming).length} start again tomorrow` : ""}` : "Loading…"}</div></div><QuoteStrip variant="head" /></div>
      {id === "bus" && <div style={{ padding: "0 14px 8px" }}><BusTrust /></div>}
      {id === "bus" && <div className="bussearch">
        <input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="From (e.g. Hyderabad)" aria-label="From" />
        <Icon d="M5 12h14M13 6l6 6-6 6" size={18} stroke={2.2} />
        <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="To (e.g. Vijayawada)" aria-label="To" />
      </div>}
      <div className="chips" style={{ padding: "4px 14px 10px" }}>
        {[["new", "Newest"], ["ending", "Ending soon"], ["near", "Nearest"], ["off", "Biggest discount"]].map(([k, l]) => <button key={k} className={"chip " + (sort === k ? "on" : "")} onClick={() => setSort(k)}>{l}</button>)}
      </div>
      {error && <div className="pad"><div className="error">{error}</div><TicketHint /></div>}
      {!offers && !error && !needGps && <Spinner />}
      {offers && list.length === 0 && <Empty icon={<span className="emptyic"><Icon d={st.icon} size={30} /></span>} title={config?.night ? "Shops are closed for the night" : "Nothing here right now"} action={<a className="btn ghost" href="#/">Back to all categories</a>}>{config?.night ? `New offers from ${hourText(hours.open)}. Offers that repeat every day show here with "Starts again tomorrow".` : "New deals appear through the day. Check back this evening."}</Empty>}
      <div className="postfeed">{list.map((o) => <PostCard key={o.id} offer={o} />)}</div>
    </>
  );
}

// Big rotating banner: boosted (paid) offers first, then the biggest discounts.
const FEATURE_BG = { food: "#7A3410", stay: "#06373A", beauty: "#6B2350" };
function Featured({ offers }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (offers.length < 2) return;
    const t = setInterval(() => setI((x) => (x + 1) % offers.length), 5000);
    return () => clearInterval(t);
  }, [offers.length]);
  if (!offers.length) return null;
  const o = offers[i % offers.length];
  const bg = FEATURE_BG[o.category] || "#06373A";
  const st = catStyle(o.category);
  return (
    <a className="feature" href={"#/offer/" + o.id} style={{ background: bg }} key={o.id}>
      <span className="kick">{o.featured ? "Featured · " : ""}{categoryOf(o.category).label}{offLabel(o) ? " · " + offLabel(o) : ""}</span>
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <span className="fi" style={{ color: bg }}><Icon d={st.icon} size={26} stroke={2} /></span>
        <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
          <b style={{ fontSize: 16, lineHeight: 1.25 }}>{o.title}</b>
          <span style={{ fontSize: 12.5, opacity: .9 }}>{o.business?.name}{o.business?.city ? " · " + o.business.city : ""}</span>
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <span style={{ fontSize: 13, opacity: .95 }}>{multiItem(o) || allPhoto(o) ? <b style={{ fontSize: 15 }}>{itemsSummary(o)}</b> : <><b style={{ fontSize: 16 }}>{o.price === 0 ? "Free" : rupee(o.price)}</b> {o.origPrice > o.price && <s style={{ opacity: .7 }}>{rupee(o.origPrice)}</s>}</>} · {o.alwaysOn ? "every day" : <>ends in <LiveTimer end={o.endsAt} /></>}</span>
        <span className="go" style={{ color: bg }}>See deal</span>
      </div>
      {offers.length > 1 && <div className="dots" onClick={(e) => e.preventDefault()}>{offers.map((x, k) => <button key={x.id} className={k === i % offers.length ? "on" : ""} aria-label={`Banner ${k + 1}`} onClick={(e) => { e.preventDefault(); setI(k); }} />)}</div>}
    </a>
  );
}

// 31 Dec 2026: on the customer home, after the Google Play card: two big cards and "How it works" (like the partner home)
function CustomerWhy() {
  const go = () => { const el = document.querySelector(".catgrid"); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); };
  return (
    <>
      <div className="bigbanners">
        <button type="button" className="bigban dark" onClick={go}><span><small>DEALS NEAR YOU</small><b>Call the shop directly</b><em>Within 30 km, or pick any district</em></span><IconSticker icon="phone" bg="#FFEDD5" fg="#9A3412" size={58} rot={8} /></button>
        <button type="button" className="bigban light" onClick={go}><span><small>NO MIDDLEMAN</small><b>Pay at the shop</b><em>You deal with the shop yourself</em></span><IconSticker icon="handshake" bg="#DCFCE7" fg="#15803D" size={58} rot={-6} /></button>
      </div>
      <SectionHead title="How it works" />
      <div className="howgrid">
        {[["1", "Sign in with Google", "One tap. No phone number needed."], ["2", "Pick a category", "Food, travel, hotels and more across Andhra Pradesh and Telangana."], ["3", "Call or visit", "Call the shop or get directions, and pay them directly."]].map(([n, t, d]) => (
          <div key={n} className="howcard"><span className="num">{n}</span><b>{t}</b><span>{d}</span></div>))}
      </div>
      <ContactCard style={{ margin: "14px 16px 16px" }} />
    </>
  );
}

export function SectionHead({ title, icon, color, action, onAction, badge }) {
  return (
    <div className="shead">
      <h2>{icon && <Icon d={icon} size={18} stroke={2.2} style={{ color }} />}{title}</h2>
      {badge ? <span className="badge">{badge}</span> : action && <button onClick={onAction}>{action}</button>}
    </div>
  );
}

function MiniRail({ title, icon, color, items, action, onAction }) {
  const { location } = useApp();
  if (!items.length) return null;
  return (
    <>
      <SectionHead title={title} icon={icon} color={color} action={action} onAction={onAction} />
      <div className="hrail">{items.map((o) => {
        const km = distanceKm(location, o.business);
        return (
          <a key={o.id} className="mini" href={"#/offer/" + o.id}>
            <OfferImage offer={o} className="mt" size={34}>
              {offLabel(o) && <span className="b1">{offLabel(o)}</span>}
              <span className="b2">{o.upcoming ? startsAgainText(o).replace("Starts again ", "From ") : o.alwaysOn ? "Every day · no end time" : <>Ends in <LiveTimer end={o.endsAt} /></>}</span>
            </OfferImage>
            <span className="mb">
              <b className="tt">{o.title}</b>
              <span className="w">{o.business?.name}{km != null && km < 100 ? " · " + kmText(km) : ""}</span>
              <span className="pr">{multiItem(o) || allPhoto(o) ? <b>{itemsSummary(o)}</b> : <><b>{o.price === 0 ? "Free" : rupee(o.price)}</b> {o.origPrice > o.price && <s>{rupee(o.origPrice)}</s>}</>}</span>
            </span>
          </a>
        );
      })}</div>
    </>
  );
}

function TripList({ items }) {
  if (!items.length) return null;
  return (
    <>
      <SectionHead title="Bus & travel seats" icon="bus" color="#0F6E5C" />
      <div className="trips">{items.slice(0, 4).map((o) => (
        <a key={o.id} className="trip" href={"#/offer/" + o.id}>
          <span className="r1"><span className="tt">{o.title}</span><span className="p">{rupee(o.price)}<small> /seat</small></span></span>
          <span className="r2">
            <span className="ini" style={{ background: "#FCE9F2", color: "#9C1F5A" }}>{initialsOf(o.business?.name)}</span>
            <span className="ellipsis">{o.business?.name} · {o.upcoming ? startsAgainText(o).toLowerCase() : o.alwaysOn ? "every day" : <>ends in <LiveTimer end={o.endsAt} /></>}</span>
            {o.quantity && <span className="seats" style={{ color: "#9C1F5A" }}>{o.quantity}</span>}
          </span>
        </a>
      ))}</div>
    </>
  );
}



// Local businesses with live offers, as round badges (tap = their soonest-ending offer).
function Shops({ offers }) {
  const seen = new Map();
  [...offers].sort((a, b) => a.endsAt - b.endsAt).forEach((o) => { if (o.business?.name && !seen.has(o.business.name)) seen.set(o.business.name, o); });
  const list = [...seen.values()].slice(0, 5);
  if (list.length < 2) return null;
  return (
    <>
      <div className="shead"><h2>Local businesses near you</h2></div>
      <div className="shops">{list.map((o) => {
        const st = catStyle(o.category);
        return (
          <a key={o.id} className="shop" href={"#/offer/" + o.id}>
            <span className="sa" style={{ background: st.ink, borderColor: st.tint }}>{initialsOf(o.business.name)}</span>
            <span className="sn">{o.business.name}</span>
          </a>
        );
      })}</div>
    </>
  );
}

function AllCategories({ value, onPick, onClose }) {
  const { config } = useApp();
  return (
    <Sheet onClose={onClose}>
      <h2 className="title" style={{ fontSize: 19, marginBottom: 16 }}>All categories</h2>
      <div className="tilegrid">
        <button className={"tile" + (value === "all" ? " on" : "")} onClick={() => onPick("all")}>
          <span className="ti" style={{ background: "var(--brand-soft)", color: "var(--brand)" }}><Icon d="more" size={24} /></span><span className="tl">Everything</span>
        </button>
        {CATEGORIES.filter((c) => !(config?.categoriesOff || []).includes(c.id)).map((c) => {
          const st = catStyle(c.id);
          return (
            <button key={c.id} className={"tile" + (value === c.id ? " on" : "")} onClick={() => onPick(c.id)}>
              <span className="ti" style={{ background: st.tint, color: st.ink }}><Icon d={st.icon} size={24} /></span><span className="tl">{c.label}</span>
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}

// Location is off or not allowed. LastPick needs the live location (offers within 30 km), so there is no
// manual pincode: ask the user to turn location on.
// The shop's working hours (31 Dec 2026), India time: "Open now · closes 10 PM", "Closed now · opens 9 AM", "Closed today"
function OpenNow({ hours: h }) {
  const t = new Date(Date.now() + 5.5 * 3600000);
  const day = t.getUTCDay(), mins = t.getUTCHours() * 60 + t.getUTCMinutes();
  const m = (x) => { const [a, b] = x.split(":").map(Number); return a * 60 + b; };
  const lab = (x) => { const [a, b] = x.split(":").map(Number); return `${a % 12 || 12}${b ? ":" + String(b).padStart(2, "0") : ""} ${a < 12 ? "AM" : "PM"}`; };
  const closedDay = (d) => (h.closed || []).includes(d);
  let text, open;
  if (h.allDay) { open = !closedDay(day); text = open ? "Open now · 24 hours" : "Closed today"; }
  else {
    const o = m(h.open), c = m(h.close), late = c <= o; // late: closes after midnight
    const inToday = late ? mins >= o : mins >= o && mins < c;
    const fromYesterday = late && mins < c && !closedDay((day + 6) % 7);
    open = (inToday && !closedDay(day)) || fromYesterday;
    text = open ? `Open now · closes ${lab(h.close)}` : closedDay(day) ? "Closed today" : mins < o ? `Closed now · opens ${lab(h.open)}` : "Closed now · opens tomorrow";
  }
  return <div className="small" style={{ marginTop: 4, fontWeight: 600, color: open ? "#137333" : "#B3261E" }}>🕘 {text}</div>;
}

function LocationScreen({ status, onRetry }) {
  // not asked yet (31 Dec 2026): no location needed, pick a district; location only if they want offers near them
  if (status === "off") return (
    <div className="pinscreen">
      <div className="pinradar" aria-hidden="true"><span className="c1" /><span className="c2" /><span className="sw2" /><span className="pin">📍</span></div>
      <h1 className="title" style={{ fontSize: 26, lineHeight: 1.1 }}>Where do you want to see offers?</h1>
      <p className="muted" style={{ fontSize: 14.5, lineHeight: 1.5 }}>Pick your district above: all 59 districts of Andhra Pradesh and Telangana, and every area of Hyderabad.</p>
      <button className="btn ghost" style={{ marginTop: 16 }} onClick={() => { const el = document.querySelector(".distpick select"); el?.scrollIntoView({ block: "center" }); el?.focus(); el?.showPicker?.(); }}>Pick your district</button>
      <button className="btn main" style={{ marginTop: 10 }} onClick={onRetry}>📍 Use my location</button>
      <div className="note center">Your location stays on your phone. It's never saved.</div>
    </div>
  );
  return (
    <div className="pinscreen">
      <div className="pinradar" aria-hidden="true"><span className="c1" /><span className="c2" /><span className="sw2" /><span className="pin">📍</span></div>
      <h1 className="title" style={{ fontSize: 28, lineHeight: 1.08 }}>Turn on your location</h1>
      <p className="muted" style={{ fontSize: 14.5, lineHeight: 1.5 }}>To see offers within 30 km of you, LastPick needs your location. Or pick your district from the drop-down above.</p>
      <div style={{ marginTop: 14 }}><LocationHelp denied={status === "denied"} /></div>
      <button className="btn main" style={{ marginTop: 20 }} onClick={onRetry}>📍 Use my location</button>
      <div className="note center">Your location stays on your phone. It's never saved.</div>
    </div>
  );
}

// ------------------------------------------------------------------ Map
export function MapPage() {
  return <NeedLogin browse why="Log in to see offers on the map"><MapInner /></NeedLogin>;
}
function MapInner() {
  const { location, place, locationStatus, retryLocation, config, area } = useApp();
  const { offers, needGps } = useAreaOffers();
  // Explore is where location is asked (31 Dec 2026); with a district picked the map still shows its offers meanwhile
  useEffect(() => { if (locationStatus === "off") retryLocation(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const firstShop = (offers || []).find((o) => o.business?.lat != null)?.business;
  const center = location.exact || !firstShop ? location : { lat: firstShop.lat, lng: firstShop.lng };
  return (
    <>
      <div className="phead"><span className="cround"><Icon d="map" size={20} stroke={2} /></span><div><h1>Explore</h1>
        <div className="sub">{needGps ? "Turn on location to see offers near you." : area.mode === "district" ? `Deals in ${areaLabel(area)}.` : "Deals within 30 km of you."}</div></div></div>
      {needGps ? (locationStatus === "asking" ? <Spinner /> : <LocationScreen status={locationStatus} onRetry={retryLocation} />)
        : offers ? <>{area.mode === "district" && !location.exact && locationStatus !== "asking" && <div className="banner" style={{ margin: "0 0 10px" }}>📍<span>Turn on location to see where you are on the map. <button type="button" className="link" onClick={retryLocation}>Use my location</button></span></div>}
          <MapView offers={offers} center={center} me={!!location.exact} />
          {config?.mapsOn !== false && <div className="note" style={{ textAlign: "center" }}>Tap a deal to open it, or to find the shop in Google Maps.</div>}</> : <Spinner />}
    </>
  );
}

// ------------------------------------------------------------------ Offer detail
export function OfferPage({ id }) {
  return <NeedLogin browse why="Log in to see this offer"><OfferInner id={id} /></NeedLogin>;
}
function OfferInner({ id }) {
  const { session, profile, isCustomer, location, toast, business, signInOff } = useApp();
  const [offer, setOffer] = useState(undefined);
  const [contact, setContact] = useState(null);
  const [contactErr, setContactErr] = useState("");
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [confirmShare, setConfirmShare] = useState(false);
  const now = useNow();
  const own = !!business && offer?.businessId === business.id;

  const [photo, setPhoto] = useState(null);
  const [big, setBig] = useState(null); // item photo opened full screen
  const [play, setPlay] = useState(null); // item video playing (inside LastPick)
  const open = (it) => (it.vd ? setPlay(it) : setBig(it));
  useEffect(() => {
    let alive = true;
    api.getOffer(id).then((o) => {
      if (!alive) return;
      setOffer(o);
      if (o) { if (firstView(id)) api.addView(id); if (o.hasPhoto) api.getOfferPhoto(id).then((p) => alive && p && setPhoto(p)); }
    }).catch(() => alive && setOffer(null));
    return () => { alive = false; };
  }, [id]);

  useEffect(() => {
    if (!offer || !(signInOff || (session && (isCustomer || own)))) return; // sign-in off: anyone can call
    if (offer.upcoming && !own) return; // a repeat offer waiting for tomorrow: the number opens when it starts again
    api.revealContact(offer.id).then(setContact).catch((e) => setContactErr(errText(e)));
    if (isCustomer && session) api.mySharedOfferIds().then((ids) => setShared(ids.includes(offer.id))).catch(() => {});
  }, [offer, session, isCustomer, own, signInOff]);

  if (offer === undefined) return <Spinner />;
  if (!offer) return <><div style={{ position: "relative", height: 60 }}><BackButton to="/" /></div><Empty icon="🫥" title="Offer not available">It may have ended or been removed.</Empty></>;

  const rem = offer.endsAt - now;
  const upcoming = !!offer.upcoming && offer.startsAt > now; // repeat offer between its days: "Starts again tomorrow"
  const ended = !upcoming && (rem <= 0 || offer.status !== "live");
  const km = distanceKm(location, offer.business);
  const contactText = isJob(offer) ? `Hi, I saw your job opening on ${APP_NAME}: "${offer.title}". I would like to apply.` : `Hi, I saw your offer on ${APP_NAME}: "${offer.title}". Is it still available?`;

  const share = async () => {
    if (!validPhone(profile?.phone)) { toast("Add your phone number in Account first"); navigate("/account"); return; }
    setBusy(true); setConfirmShare(false);
    try { await api.shareNumber(offer.id); setShared(true); toast(`${offer.business?.name} can see 1 more customer is interested`); }
    catch (e) { toast({ fail: errText(e) }); }
    setBusy(false);
  };
  const askShare = () => {
    if (!validPhone(profile?.phone)) { toast("Add your phone number in Account first"); navigate("/account"); return; }
    setConfirmShare(true);
  };

  return (
    <>
      <OfferImage offer={photo ? { ...offer, photoUrl: photo } : offer} className="hero">
        <BackButton to="/" />
        {(!ended || upcoming) && <Countdown end={offer.endsAt} offer={offer} />}
      </OfferImage>
      <div className="pad">
        <div className="catline"><span className="catpill" style={{ background: catStyle(offer.category).tint, color: catStyle(offer.category).ink }}><Icon d={catStyle(offer.category).icon} size={14} stroke={2.2} />{categoryOf(offer.category).label}</span><span className="muted small">{offer.business?.city}{km != null && km < 100 ? " · " + kmText(km) : ""}</span></div>
        {offer.festival && <span className="festtag">🪔 {offer.festival} offer</span>}
        <h1 className="title" style={{ margin: "6px 0 6px", lineHeight: 1.2 }}>{offer.title}</h1>
        {offer.description && <div className="muted" style={{ whiteSpace: "pre-line" }}>{offer.description}</div>}
        {offer.category === "bus" && offer.items?.length > 0 && <>{offer.items.some((x) => x.k) ? <CarRates items={offer.items} /> : <BusRoutes items={offer.items} />}<BusTrust /></>}
        {allPhoto(offer) && <div className="ogallery" aria-label="Photos of this offer">
          <div className="og-note">{offer.items.some((x) => x.vd) ? (offer.items.every((x) => x.vd) ? "🎬 Prices are shown in the video. Tap ▶ to play it here." : "📷 Prices are on the photos and in the videos. Tap a photo to see it big, or ▶ to play a video.") : "📷 Prices are on the photos. Tap a photo to see it big."}</div>
          <div className="og-grid">{offer.items.filter((it) => it.img).map((it, i) => (
            <button type="button" key={i} className={it.vd ? "isvid" : ""} onClick={() => open(it)} aria-label={it.vd ? `Play video ${i + 1}` : `See photo ${i + 1}`}><img src={it.img} alt="" loading="lazy" />{it.vd && <span className="vplay" aria-hidden="true">▶</span>}</button>))}</div>
        </div>}
        {offer.category !== "bus" && !allPhoto(offer) && offer.items?.length > 0 && <div className="olist" aria-label="Items in this offer">{offer.items.map((it, i) => (
          it.t
            ? <div className="oi" key={i}><span>{it.n}{it.b && <em className="qleft">{it.b}</em>}</span><span><b>{saleTypeOf(it.t).text(it.d)}</b></span></div>
            : <div className={"oi" + (it.img ? " withimg" : "")} key={i}>
                {it.img && <button type="button" className={"oimg" + (it.vd ? " isvid" : "")} onClick={() => open(it)} aria-label={it.vd ? `Play video of ${it.n}` : `See photo of ${it.n}`}><img src={it.img} alt="" loading="lazy" />{it.vd && <span className="vplay" aria-hidden="true">▶</span>}</button>}
                <span>{it.n}{it.q && <em className="qleft">{it.q} left</em>}</span>{it.po ? <span className="muted small">📷 Call for price</span> : <span><s>{rupee(it.a)}</s><b>{rupee(it.p)}</b><small>{Math.round((1 - it.p / it.a) * 100)}% off</small></span>}</div>
        ))}</div>}
        {big && <div className="photoview" role="dialog" aria-label={`Photo of ${big.n}`} onClick={() => setBig(null)}>
          <img src={big.imgFull || big.img} alt={big.n} /><div className="pv-cap">{big.po ? "Prices are on the photo" : big.n}{big.po ? "" : <> · <s>{rupee(big.a)}</s> <b>{rupee(big.p)}</b></>}</div>
          <button type="button" className="pv-x" aria-label="Close">✕</button></div>}
        {play && <VideoView item={play} onClose={() => setPlay(null)} />}
        <OfferQuote offer={offer} big />

        <div className="box row" style={{ marginTop: 14 }}>
          {/* Offers with items show every item's own prices in the list above, so no separate "best price" here (it
              confused customers: one item's price looked like the price of the whole offer). Only job openings
              (pay) and old single-price offers without items show a price here. */}
          {offer.items?.length && !isJob(offer)
            ? null
            : <div className="price">{isJob(offer) && <span className="muted small" style={{ marginRight: 6 }}>Pay</span>}<b style={{ fontSize: 26 }}>{offer.price === 0 ? "Free" : rupee(offer.price)}</b>{!isJob(offer) && offer.origPrice > offer.price && <><s>{rupee(offer.origPrice)}</s><span className="pill p-ok">{discount(offer)}% off</span></>}</div>}
          <div style={{ textAlign: offer.items?.length && !isJob(offer) ? "left" : "right" }}><div className="muted small">{upcoming ? "Starts again" : ended ? "Status" : offer.alwaysOn ? "Offer" : "Offer ends in"}</div><b style={{ color: upcoming ? "var(--brand)" : rem < 3600000 ? "var(--bad)" : "var(--ink)" }}>{upcoming ? startsAgainText(offer, now).replace("Starts again ", "").replace(/^./, (c) => c.toUpperCase()) : ended ? "Ended" : offer.alwaysOn ? "Every day" : <LiveTimer end={offer.endsAt} />}</b>{upcoming ? <div className="muted small">till {clockIST(offer.endsAt)}</div> : offer.alwaysOn && !ended ? <div className="muted small">no end time</div> : !ended && <div className="muted small">at {clockIST(offer.endsAt)} {daysAfterToday(offer.endsAt) === 0 ? "today" : daysAfterToday(offer.endsAt) === 1 ? "tomorrow" : `on ${new Date(offer.endsAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}`}</div>}</div>
        </div>
        {offer.quantity && <div className="row" style={{ marginTop: 10 }}><span className="muted">Available</span><b>{offer.quantity}</b></div>}

        <div className="panel" style={{ margin: "14px 0 0" }}>
          <div className="owner-row">
            <div className="avatar">{(offer.business?.name || "?")[0]}</div>
            <div className="grow"><b>{offer.business?.name}</b> <RatingBadge rating={offer.business?.rating} /><div className="verified" style={{ display: "flex", alignItems: "center", gap: 4 }}><Icon d="shield" size={14} stroke={2.2} />Verified partner{offer.business?.city ? " · " + offer.business.city : ""}</div>
              {(offer.business?.address || offer.business?.pincode) && <div className="muted small" style={{ marginTop: 2 }}>📍 {[offer.business.address, offer.business.city].filter(Boolean).join(", ")}{offer.business.pincode ? " - " + offer.business.pincode : ""}{(offer.business.lat != null || offer.business.mapsUrl) && <> · <a className="link" href={offer.business.lat != null ? `https://www.google.com/maps/search/?api=1&query=${offer.business.lat},${offer.business.lng}` : offer.business.mapsUrl} target="_blank" rel="noreferrer">Directions</a></>}</div>}
              {offer.business?.hours && <OpenNow hours={offer.business.hours} />}</div>
          </div>
          <ShopSocial instagram={offer.business?.instagram} youtube={offer.business?.youtube} name={offer.business?.name} style={{ marginTop: 12 }} />

          {own ? (
            <div className="banner ok" style={{ margin: "12px 0 0" }}>{offer.business?.phoneHidden ? "This is your offer. Your number is hidden: customers contact you on Instagram / YouTube." : "This is your offer. Customers who log in see your number here."}</div>
          ) : upcoming ? (
            <div className="startsbox" style={{ marginTop: 12 }}><b>🔁 {startsAgainText(offer, now)}</b><span>This shop runs this offer every day. Call and "I'm interested" open when it starts again.</span></div>
          ) : offer.business?.phoneHidden && (offer.business?.instagram || offer.business?.youtube) ? (
            <div className="muted" style={{ marginTop: 10 }}>{offer.business?.name} takes enquiries on {[offer.business?.instagram && "Instagram", offer.business?.youtube && "YouTube"].filter(Boolean).join(" and ")}. Send them a message there.</div>
          ) : !signInOff && (!session || !isCustomer) ? (
            <>
              <div className="num blur" style={{ marginTop: 12 }} aria-hidden="true">+91 98••• •••••</div>
              {IS_NATIVE ? <>
                <div className="muted" style={{ marginTop: 6 }}>{session ? `Your account doesn't have an active ${PLANS.customer.name}.` : "Log in to see the owner's number. It's free."}</div>
                {!session && <a className="btn main" style={{ marginTop: 12 }} href={`#/login?next=${encodeURIComponent("/offer/" + offer.id)}`}>Log in</a>}
              </> : <>
                <div className="muted" style={{ marginTop: 6 }}>{session ? "Subscribe to see the owner's number and contact them, and share your number with them." : "Log in to see the owner's number and call them. It's free."}</div>
                <a className="btn main" style={{ marginTop: 12 }} href={session ? "#/plans" : `#/login?next=${encodeURIComponent("/offer/" + offer.id)}`}>
                  {session ? `🔓 ${PLANS.customer.tagline} · just ${PLANS.customer.perDay}` : "🔓 Log in to see the number"}
                </a>
              </>}
            </>
          ) : contactErr ? (
            /no(t added a)? contact number/i.test(contactErr)
              ? <div className="walkin"><b>Walk in to get this deal</b><span>This business hasn't shared a phone number. Visit them at {[offer.business?.address, offer.business?.city].filter(Boolean).join(", ")}.</span></div>
              : <><div className="error" style={{ marginTop: 12 }}>{contactErr}</div><TicketHint /></>
          ) : !contact ? <Spinner /> : contact.noCalls ? (
            <>
              <div className="walkin"><b>📵 Not taking calls right now</b><span>{offer.business?.name} has switched off calls. Visit them at {[offer.business?.address, offer.business?.city].filter(Boolean).join(", ")}.</span></div>
              {!ended && validPhone(profile?.phone) && <button className="btn ghost" style={{ marginTop: 10 }} disabled={shared || busy} onClick={askShare}><Icon d="check" size={18} stroke={2.2} />{shared ? "The business knows 1 more customer is interested" : busy ? "Sending…" : "I'm interested"}</button>}
            </>
          ) : contact.hidden ? (
            <div className="muted" style={{ marginTop: 10 }}>{offer.business?.name} takes enquiries on Instagram / YouTube. Send them a message there.</div>
          ) : (
            <>
              <div className="num" style={{ marginTop: 12 }}>{prettyPhone(contact.phone)}</div>
              {!ended && <a className="btn main" style={{ marginTop: 10 }} href={"tel:" + contact.phone} onClick={() => api.logContact?.(offer.id, "Called")}><Icon d="phone" size={18} stroke={2.2} />{offer.category === "bus" ? "Call to book" : `Call ${offer.business?.name || "the business"}`}</a>}
              <div className="muted small" style={{ marginTop: 6 }}>Businesses never see your name or number.</div>
              {!ended && session && validPhone(profile?.phone) && (
                <button className="btn ghost" style={{ marginTop: 10 }} disabled={shared || busy} onClick={askShare}>
                  <Icon d="check" size={18} stroke={2.2} />{shared ? "The business knows 1 more customer is interested" : busy ? "Sending…" : "I'm interested"}
                </button>
              )}
            </>
          )}
        </div>

        {!signInOff && <ReviewsBlock business={offer.business} own={own} />}
        <Disclaimer />
        {session && !own && !signInOff && <button className="btn ghost sm" style={{ marginTop: 12 }} onClick={() => setReporting(true)}><Icon d="flag" size={16} stroke={2.2} />Report this offer</button>}
      </div>
      {reporting && <ReportSheet offerId={offer.id} onClose={() => setReporting(false)} />}
      {confirmShare && (
        <Sheet onClose={() => setConfirmShare(false)}>
          <h2 className="title" style={{ fontSize: 19 }}>Tell the business you're interested?</h2>
          <p className="muted"><b>{offer.business?.name}</b> sees only a count: "1 more customer is interested". Your name and number are never shown to businesses; you call them when you want.</p>
          <div className="gap"><button className="btn ghost" onClick={() => setConfirmShare(false)}>Cancel</button><button className="btn main" onClick={share}>Yes, I'm interested</button></div>
        </Sheet>
      )}
    </>
  );
}

// "Seen" counts each phone once per offer: opening the same offer again doesn't add another view.
function firstView(id) {
  try {
    const seen = JSON.parse(localStorage.getItem("lp-seen") || "[]");
    if (seen.includes(id)) return false;
    localStorage.setItem("lp-seen", JSON.stringify([id, ...seen].slice(0, 400)));
  } catch { /* storage blocked: count it */ }
  return true;
}

function ReportSheet({ offerId, onClose }) {
  const { toast } = useApp();
  const [reason, setReason] = useState(REPORT_REASONS[0]);
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try { await api.report(offerId, reason, details.trim()); toast("Thanks. Our team will review this offer."); onClose(); }
    catch (e) { toast({ fail: errText(e) }); setBusy(false); }
  };
  return (
    <Sheet onClose={onClose}>
      <h2 className="title" style={{ fontSize: 19 }}>Report this offer</h2>
      <div className="form" style={{ padding: "12px 0 0" }}>
        <div className="fld"><label>What's wrong?</label>
          <select value={reason} onChange={(e) => setReason(e.target.value)}>{REPORT_REASONS.map((r) => <option key={r}>{r}</option>)}</select></div>
        <div className="fld"><label>Details (optional)</label><textarea rows="3" maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} /></div>
        <button className="btn main" disabled={busy} onClick={send}>{busy ? "Sending…" : "Send report"}</button>
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------------ Contacts
const clockTime = (t) => new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).toUpperCase();
const istDay = (x) => new Date(x).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const sameDay = (a, b) => istDay(a) === istDay(b);
function endedWhen(t, now) {
  const d = istDay;
  if (d(t) === d(now)) return clockTime(t);
  if (d(t) === d(now - 86400000)) return "yesterday";
  return new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}
export function Contacts() {
  return <NeedLogin why="Log in to see your contacts"><ContactsInner /></NeedLogin>;
}
function ContactsInner() {
  const { isCustomer } = useApp();
  const now = useNow(30000); // tags move from "Live" to "Ends soon" to "Offer ended" by themselves
  const [list, setList] = useState(null);
  const [phones, setPhones] = useState({});
  const [rating, setRating] = useState(null);
  useEffect(() => { if (isCustomer) api.myContacts().then(setList).catch(() => setList([])); }, [isCustomer]);
  const reveal = async (offerId) => {
    try { const c = await api.revealContact(offerId); setPhones((p) => ({ ...p, [offerId]: c })); } catch (e) { setPhones((p) => ({ ...p, [offerId]: { error: errText(e) } })); }
  };
  useEffect(() => { (list || []).forEach((c) => !phones[c.offer.id] && !(c.offer.endsAt && c.offer.endsAt <= Date.now()) && reveal(c.offer.id)); }, [list]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div className="phead"><span className="cround"><Icon d="phone" size={20} stroke={2} /></span><div><h1>History</h1><div className="sub">Businesses you contacted in the last 30 days. Older entries are deleted automatically.</div></div></div>
      <div style={{ height: 12 }} />
      {!isCustomer ? (
        <Empty icon={<span className="emptyic"><Icon d="lock" size={30} /></span>} title={`Needs the ${PLANS.customer.name}`} action={<a className="btn main" href="#/plans">See plans · from {rupee(PLANS.customer.price)} for 30 days</a>}>Businesses you contact will appear here.</Empty>
      ) : !list ? <Spinner /> : list.length === 0 ? (
        <Empty icon={<span className="emptyic"><Icon d="phone" size={30} /></span>} title="No businesses contacted yet" action={<a className="btn ghost" href="#/">Browse deals</a>}>Open a deal to see the owner's number. Everyone you contact shows up here.</Empty>
      ) : list.map((c) => {
        const ended = !!c.offer.endsAt && c.offer.endsAt <= now;
        const p = ended ? null : phones[c.offer.id];
        const left = c.offer.endsAt ? c.offer.endsAt - now : null;
        const tag = left == null ? null : ended ? ["end", `Offer ended · ${endedWhen(c.offer.endsAt, now)}`]
          : left <= 3600000 ? ["soon", `Ends in ${Math.max(1, Math.ceil(left / 60000))} min`] : ["live", `Live · ends ${sameDay(c.offer.endsAt, now) ? "" : "tomorrow "}${clockTime(c.offer.endsAt)}`];
        const how = c.how === "Shared my number" ? "Sent my name" : c.how;
        return (
          <div className={"item" + (ended ? " gone" : "")} key={c.offer.id}>
            <a href={"#/offer/" + c.offer.id} style={{ flex: "none" }}><OfferImage offer={c.offer} className="ic" /></a>
            <a className="grow" href={"#/offer/" + c.offer.id}>
              <b className="ellipsis" style={{ display: "block", fontSize: 14 }}>{c.offer.business?.name}</b>
              <div className="muted small ellipsis">{c.offer.title}</div>
              <div className="muted small">{how} · {ago(c.at)}{p?.error && !/contact number/i.test(p.error) ? " · can't contact now" : p?.error ? " · walk-in only" : ""}</div>
              {tag && <span className={"htag " + tag[0]}>{tag[1]}</span>}
            </a>
            {p?.hidden && (p.instagram || p.youtube) && <a className="hcall" href={p.instagram || p.youtube} target="_blank" rel="noopener noreferrer" aria-label={`Message ${c.offer.business?.name}`}>{p.instagram ? "Instagram" : "YouTube"}</a>}
            {p?.phone && <a className="hcall" href={"tel:" + p.phone} aria-label={`Call ${c.offer.business?.name}`}><Icon d="phone" size={16} stroke={2.2} />Call</a>}
            {c.offer.businessId && <button className="icon-btn soft" aria-label={`Rate ${c.offer.business?.name}`} onClick={() => setRating(c.offer)}><Icon d="star" size={18} stroke={2} /></button>}
          </div>
        );
      })}
      {rating && <ContactReview offer={rating} onClose={() => setRating(null)} />}
    </>
  );
}

// A titled box of menu rows, each with an icon tile: [icon, label, link or action, tint?, ink?, newTab?]
function MenuGroup({ title, items }) {
  const rows = items.filter(Boolean);
  return (
    <>
      <div className="secthead">{title}</div>
      <div className="menubox">{rows.map(([icon, label, to, tint, ink, newTab]) => {
        const inner = <><span className="mic" style={tint ? { background: tint, color: ink } : null}><Icon d={icon} size={18} stroke={2.1} /></span>{label}<span className="chev"><Icon d="chevRight" size={18} stroke={2} /></span></>;
        return typeof to === "function"
          ? <button key={label} className="mi" onClick={to}>{inner}</button>
          : <a key={label} className="mi" href={to} {...(newTab ? { target: "_blank", rel: "noreferrer" } : {})}>{inner}</a>;
      })}</div>
    </>
  );
}

function ContactReview({ offer, onClose }) {
  const [existing, setExisting] = useState(undefined);
  useEffect(() => { api.myReview(offer.businessId).then(setExisting).catch(() => setExisting(null)); }, [offer.businessId]);
  if (existing === undefined) return null;
  return <ReviewSheet businessId={offer.businessId} businessName={offer.business?.name} existing={existing} onClose={onClose} onDone={onClose} />;
}

// ------------------------------------------------------------------ Account
// KYC status: e-mail verified, mobile verified (with "Verify now" by WhatsApp/SMS code), partner photo
export function KycStatus({ compact }) {
  const { profile, business, refresh, toast } = useApp();
  const [open, setOpen] = useState(false);
  const [agree, setAgree] = useState(!!profile?.whatsappOptIn);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [waStart, setWaStart] = useState(null); // reply mode: the person sends the code to our WhatsApp
  if (!profile) return null;
  const viaWa = profile.phoneCheck === "whatsapp";
  // customers don't give a mobile number (31 Dec 2026): only partners have it checked
  const canVerify = IS_OWNER_APP && !!profile.phoneCheck && !!profile.phone && !profile.phoneVerified;
  const phoneCheckOn = IS_OWNER_APP && !!profile.phoneCheck; // mobile check switched off: the number is only saved, not verified
  const allOk = profile.emailVerified && (!phoneCheckOn || profile.phoneVerified) && (!IS_OWNER_APP || profile.hasPhoto);
  const send = async () => {
    if (viaWa && !agree) return toast("Please tick the WhatsApp box first");
    setBusy(true);
    try { const r = await api.sendMyPhoneCode(agree); if (r?.verified) { await refresh(); setOpen(false); } else if (r?.mode === "reply") { setWaStart(r); setSent(true); } else { setSent(true); toast(`Code sent on ${viaWa ? "WhatsApp" : "SMS"}`); } } catch (x) { toast({ fail: errText(x) }); }
    setBusy(false);
  };
  const verify = async (c = code) => {
    if (!/^\d{6}$/.test(String(c).trim())) return toast("Enter the 6-digit code");
    setBusy(true);
    try { await api.verifyMyPhone(c); await refresh(); toast("Mobile number verified"); setOpen(false); } catch (x) { toast({ fail: errText(x) }); }
    setBusy(false);
  };
  const rows = [
    ["E-mail", profile.emailVerified ? "✓ Verified" : "Not verified", profile.emailVerified],
    ...(!IS_OWNER_APP ? [] : [phoneCheckOn
      ? ["Mobile number", profile.phoneVerified ? "✓ Verified" : profile.phone ? "Not verified" : "Not added", profile.phoneVerified]
      : ["Mobile number", profile.phone ? "✓ Added" : "Not added", !!profile.phone]]),
    ...(IS_OWNER_APP ? [["Shop photo", profile.hasPhoto ? "✓ Added" : "Needed", profile.hasPhoto]] : []),
    ...(IS_OWNER_APP && business ? [["Business check by LastPick", business.status === "verified" ? "✓ Verified" : business.status === "pending" ? "In progress" : "Action needed", business.status === "verified"]] : []),
  ];
  return (
    <div style={{ background: "#fff", borderRadius: 16, padding: "12px 14px", margin: compact ? 0 : "0 14px 12px", boxShadow: compact ? "none" : "var(--shadow)" }}>
      <div className="row" style={{ alignItems: "center" }}>
        <b>KYC</b>
        <span style={{ fontSize: 12, fontWeight: 800, borderRadius: 999, padding: "4px 10px", background: allOk ? "var(--ok-soft)" : "#FFEDD5", color: allOk ? "var(--ok)" : "#9A3412" }}>{allOk ? "✓ Completed" : "● In progress"}</span>
      </div>
      {rows.map(([a, b, ok]) => <div key={a} className="row" style={{ padding: "10px 0", borderBottom: "1px solid var(--soft)", fontSize: 13.5 }}><span>{a}</span><b style={{ color: ok ? "var(--ok)" : "var(--warn)" }}>{b}</b></div>)}
      {canVerify && <button className="btn main" style={{ marginTop: 12, width: "100%" }} onClick={() => setOpen(true)}>Verify mobile number</button>}
      {open && <Sheet onClose={() => setOpen(false)}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <h2 style={{ margin: 0 }}>Verify {prettyPhone(profile.phone)}</h2>
          {!sent ? <>
            <p className="muted" style={{ margin: 0 }}>{profile.phoneMode === "reply" ? "You'll send us one WhatsApp message from this number to prove it's yours." : `We'll send a 6-digit code to this number ${viaWa ? "on WhatsApp" : "by SMS"}.`}</p>
            {viaWa && <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13, lineHeight: 1.45 }}>
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ width: 20, height: 20, flex: "none" }} />
              <span>{profile.phoneMode === "reply" ? <>I'll send one WhatsApp message to {APP_NAME} from this number. It's used <b>only to verify my number</b>: {APP_NAME} doesn't keep the WhatsApp message or chat.</> : `I agree to get my verification codes and account messages from ${APP_NAME} on WhatsApp at this number.`}</span></label>}
            <button className="btn main" disabled={busy} onClick={send}>{busy ? "Please wait…" : profile.phoneMode === "reply" ? "Continue" : "Send code"}</button>
          </> : waStart ? <WaReplyBox start={waStart} phone={profile.phone} verified={false} onVerified={(c) => verify(c)} onNewCode={send} /> : <>
            <div className="fld"><label htmlFor="kyc-code">6-digit code from {viaWa ? "WhatsApp" : "SMS"}</label>
              <input id="kyc-code" className="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} placeholder="••••••" autoFocus /></div>
            <button className="btn main" disabled={busy} onClick={() => verify()}>{busy ? "Checking…" : "Verify"}</button>
            <button className="link small" onClick={send} disabled={busy}>Send a new code</button>
          </>}
        </div>
      </Sheet>}
    </div>
  );
}

export function Account() {
  return <NeedLogin why="Log in to your account"><AccountInner /></NeedLogin>;
}
function AccountInner() {
  const { profile, subs, business, isStaff, refresh, toast, setMode, trial, customersFree, freeMode } = useApp();
  const noPay = useNoPayApp(); // Play Store app with Google Play Billing off: no plans or prices
  const canInstall = useCanInstall();
  const [runInstall, installUi] = useInstall();
  const [name, setName] = useState(profile?.name || "");
  const [phone, setPhone] = useState(profile?.phone || "");
  const [saving, setSaving] = useState(false);
  const [cancelling, setCancelling] = useState(null);
  const dirty = name !== (profile?.name || "") || (IS_OWNER_APP && phone !== (profile?.phone || ""));

  const save = async () => {
    if (!name.trim()) return toast("Please enter your name");
    if (IS_OWNER_APP && !validPhone(phone)) return toast("Please enter a valid Indian mobile number");
    setSaving(true);
    try { await api.updateProfile({ name: name.trim(), ...(IS_OWNER_APP ? { phone: phone.trim() } : {}) }); await refresh(); toast("Saved"); } catch (e) { toast({ fail: errText(e) }); }
    setSaving(false);
  };
  const cancel = async (plan) => {
    try { await api.cancelPlan(plan); await refresh(); toast("Subscription cancelled. It stays active until the end of this period."); } catch (e) { toast({ fail: errText(e) }); }
    setCancelling(null);
  };

  return (
    <>
      <div className="acchead"><span className="cavatar">{initialsOf(profile?.name) || "?"}</span><div style={{ minWidth: 0 }}><h1>{profile?.name || "Your account"}</h1><div className="muted small ellipsis">{profile?.email}{profile?.phone ? " · " + prettyPhone(profile.phone) : ""}</div></div></div>
      <div className="lift2">
      <KycStatus />

      {["customer", "owner"].map((plan) => {
        const s = subs[plan];
        if (plan === "owner" && (IS_CUSTOMER_APP || !business)) return null;
        if (plan === "customer" && (IS_OWNER_APP || customersFree)) return null; // customers are free: no plan card
        if (plan === "owner" && freeMode && !s?.active) return null; // free mode: nothing about plans or prices (Dec 2026)
        const left = daysLeft(trial?.[plan]);
        const [cls, icon, title, sub] = s?.active
          ? ["ok", "✅", `${PLANS[plan].name} · active`, noPay ? `Active till ${day(s.currentPeriodEnd)}` : `Active till ${day(s.currentPeriodEnd)} · pay again any time to add more days`]
          : left > 0 ? ["ok", "🎁", `Extra days from ${APP_NAME} · ${left} day${left > 1 ? "s" : ""} left`, noPay ? `Until ${day(trial[plan])}.` : `Until ${day(trial[plan])}. Then ${PLANS[plan].name} from ${rupee(PLANS[plan].price)} for 30 days.`]
            : plan === "owner" && business.status !== "verified" ? ["no", "⏳", "Waiting for verification", noPay ? "Our team will contact you soon to complete your registration." : `After that, ${PLANS.owner.name} from ${rupee(PLANS.owner.price)} for 30 days.`]
              : ["no", "⚠️", `${PLANS[plan].name} · not active`, noPay ? "Our team will contact you soon to complete your registration." : plan === "customer" ? "Pick a plan to see businesses' numbers" : "Pick a plan to keep posting offers"];
        return (
          <div key={plan} className={"status " + cls} style={{ margin: "0 14px 12px", background: "#fff", boxShadow: "var(--shadow)" }}>
            <span className="mic" style={{ width: 40, height: 40, borderRadius: 12, display: "grid", placeItems: "center", flex: "none", background: cls === "ok" ? "var(--ok-soft)" : "var(--warn-soft)", color: cls === "ok" ? "var(--ok)" : "var(--warn)" }}><Icon d={cls === "ok" ? (s?.active ? "check" : "gift") : "clock"} size={20} stroke={2.2} /></span>
            <div className="grow"><b>{title}</b><div className="muted small">{sub}</div></div>
            {!noPay && <a className="btn ghost sm" href={"#/plans" }>{s?.active ? "Renew" : "Plans"}</a>}
          </div>
        );
      })}

      </div>
      <div className="secthead">Your details</div>
      <div className="form panel" style={{ margin: "0 14px 6px", padding: 14 }}>
        <div className="fld"><label>Name</label><input value={name} onChange={(e) => setName(e.target.value)} /></div>
        {IS_OWNER_APP && <div className="fld"><label>Phone number</label><div className="pfx"><span aria-hidden="true">+91</span><input inputMode="numeric" autoComplete="tel-national" maxLength={14} value={typePhone(phone)} onChange={(e) => setPhone(typePhone(e.target.value))} placeholder="10-digit mobile number" /></div>
          {profile?.phoneCheck && profile?.phone && !profile?.phoneVerified
            ? <span className="hint" style={{ color: "var(--warn)", fontWeight: 800 }}>⚠️ Mobile number is not verified. Tap "Verify mobile number" in KYC.</span>
            : profile?.phoneCheck && profile?.phoneVerified ? <span className="hint" style={{ color: "var(--ok)", fontWeight: 800 }}>✓ Mobile number verified · Never shown to businesses.</span>
            : <span className="hint">Never shown to businesses.</span>}</div>}
        {dirty && <button className="btn dark" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save changes"}</button>}
      </div>

      <MenuGroup title="Your LastPick" items={[
        !IS_NATIVE && ["install", "Get the app on Google Play · Android only", IS_OWNER_APP ? PLAY_URLS.partner : PLAY_URLS.customer, IS_OWNER_APP ? "#F1E4EE" : "#E4F5F2", IS_OWNER_APP ? "#2E0F33" : "#0F6E5C", true],
        !(IS_CUSTOMER_APP && customersFree) && !noPay && !freeMode && ["card", "Plans and pricing", "#/plans"],
        IS_CUSTOMER_APP ? ["store", "Own a business? Get LastPick Partner", PLAY_URLS.partner, "#FFF1E0", "#B35A00", true]
          : IS_OWNER_APP ? ["store", "Business profile", "#/owner/business"]
            : ["store", business ? "Switch to owner mode" : "Post offers as a business owner", () => { setMode("owner"); navigate("/owner"); }, "#FFF1E0", "#B35A00"],
      ]} />
      <MenuGroup title="Help" items={[
        ["headset", `Contact ${APP_NAME}`, "#/get-help", "#E4F5F2", "#0F6E5C"],
        ["handshake", `How ${APP_NAME} works & rules`, "#/rules"],
        ["receipt", "Complaints", "#/grievance"],
        ["mail", "Contact us", "#/contact"],
      ]} />
      <MenuGroup title="Privacy & legal" items={[
        ["lock", "Privacy & your data", "#/account/privacy"],
        ["doc", "Terms & disclaimer", "#/terms"],
        ["shield", "Privacy notice", "#/privacy"],
        ["rupeeSave", "Refund & cancellation policy", "#/refund"],
      ]} />
      <div className="menubox"><button className="mi bad" onClick={async () => { await api.signOut(); navigate("/"); }}><span className="mic"><Icon d="logout" size={18} stroke={2.1} /></span>Log out</button></div>
      <div className="center muted small" style={{ padding: "8px 0 4px" }}>Follow {APP_NAME}</div>
      <SocialLinks style={{ justifyContent: "center", paddingBottom: 16 }} />
      {installUi}
      {cancelling && (
        <Sheet onClose={() => setCancelling(null)}>
          <h2 className="title" style={{ fontSize: 19 }}>Cancel {PLANS[cancelling].name}?</h2>
          <p className="muted">You keep access until {day(subs[cancelling].currentPeriodEnd)}. After that {cancelling === "customer" ? "owners' numbers are hidden again" : "your offers stop showing to customers"}.</p>
          <div className="gap"><button className="btn ghost" onClick={() => setCancelling(null)}>Keep plan</button><button className="btn danger" onClick={() => cancel(cancelling)}>Cancel plan</button></div>
        </Sheet>
      )}
    </>
  );
}
