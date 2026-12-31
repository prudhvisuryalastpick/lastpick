import { createContext, useRef, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, finishGooglePurchases } from "./api/index.js";
import { DEFAULT_LOCATION, IS_ADMIN_APP, IS_OWNER_APP, MAJOR_CITIES, cityKey, applyPackGroups } from "./lib/config.js";
import { distanceKm } from "./lib/format.js";
import { DEFAULT_RADIUS_KM } from "./lib/geo.js";
import { addressFromLocation, setMapsOff } from "./lib/address.js";
import { LAST_ACTIVE_KEY } from "./lib/activity.js";

// ---------------- tiny hash router ----------------
const readHash = () => {
  const h = (typeof window !== "undefined" && window.location.hash.slice(1)) || "/";
  const [path, qs] = h.split("?");
  return { path: path || "/", query: Object.fromEntries(new URLSearchParams(qs || "")) };
};
// Pages visited inside the app (this tab/app session), so Back goes to the previous LastPick page, never out of
// the app or nowhere. A page opened directly (link, fresh start, after login) has no previous page: Back then goes
// to that page's parent (parentOf).
const navStack = [];
let replacing = false;
const hashNow = () => (typeof window !== "undefined" && window.location.hash.slice(1)) || "/";
function trackNav() {
  const h = hashNow();
  if (replacing) { replacing = false; if (navStack.length) navStack[navStack.length - 1] = h; else navStack.push(h); return; }
  if (navStack.length > 1 && navStack[navStack.length - 2] === h) navStack.pop(); // went back
  else if (navStack[navStack.length - 1] !== h) navStack.push(h);
}
if (typeof window !== "undefined") { trackNav(); window.addEventListener("hashchange", trackNav); }
export function navigate(to, { replace = false } = {}) {
  const same = window.location.hash.slice(1) === to;
  if (replace) { replacing = !same; window.location.replace("#" + to); }
  else window.location.hash = to;
  // going to the page you're already on: no hashchange fires, so re-render it anyway
  if (same) window.dispatchEvent(new HashChangeEvent("hashchange"));
}
// The page a screen belongs to, for Back when there's no earlier page in the app.
export function parentOf(path, { owner = false, loggedIn = false } = {}) {
  const home = owner ? "/owner" : "/"; // the partner app's home is /owner (logged in: dashboard; not: partner home)
  if (path === "/" || (owner && path === "/owner")) return null; // home: nothing above it
  if (path === "/login" || path === "/welcome") return home;
  if (path.startsWith("/owner/rentals/")) return "/owner/rentals";
  if (path.startsWith("/owner/")) return "/owner";
  if (path.startsWith("/support/")) return "/support";
  if (path.startsWith("/rental/")) return "/rentals";
  if (path.startsWith("/subscribe/")) return "/plans";
  if (path === "/help/compress") return "/help";
  if (["/account/privacy", "/delete-account", "/grievance", "/privacy", "/terms", "/refund", "/contact", "/rules", "/plans", "/savings", "/support", "/help"].includes(path)) return loggedIn ? "/account" : home;
  return home;
}
// Back: the previous page in the app, else the parent page. Returns false only on the home page (nothing to go to).
export function goBack({ fallback, owner = IS_OWNER_APP, loggedIn = false } = {}) {
  if (navStack.length > 1) { window.history.back(); return true; }
  const path = hashNow().split("?")[0] || "/";
  const to = fallback || parentOf(path, { owner, loggedIn });
  if (!to || to === path) return false;
  navigate(to, { replace: true });
  return true;
}
const routeListeners = new Set();
export const onRouteChange = (cb) => { routeListeners.add(cb); return () => routeListeners.delete(cb); };
export function useRoute() {
  const [r, setR] = useState(readHash);
  useEffect(() => {
    const on = () => { routeListeners.forEach((cb) => cb()); setR({ ...readHash(), at: Date.now() }); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", on);
    window.addEventListener("popstate", on);
    return () => { window.removeEventListener("hashchange", on); window.removeEventListener("popstate", on); };
  }, []);
  return r;
}
// match("/offer/:id", "/offer/abc") -> { id: "abc" } | null
export function match(pattern, path) {
  const a = pattern.split("/"), b = path.split("/");
  if (a.length !== b.length) return null;
  const params = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(":")) params[a[i].slice(1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

// ---------------- clock ----------------
export function useNow(ms = 1000) {
  const [t, setT] = useState(Date.now());
  useEffect(() => { const i = setInterval(() => setT(Date.now()), ms); return () => clearInterval(i); }, [ms]);
  return t;
}

// ---------------- app state ----------------
const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

const readMode = () => { try { return localStorage.getItem("lastpick-mode") || "customer"; } catch { return "customer"; } };
const readCity = () => { try { return JSON.parse(localStorage.getItem("lastpick-city") || "null"); } catch { return null; } };
export const nearestCity = (pos, cities = MAJOR_CITIES) => {
  let best = null, bestKm = Infinity;
  cities.filter((c) => c.lat != null).forEach((c) => { const km = distanceKm(pos, c); if (km < bestKm) { best = c; bestKm = km; } });
  return best ? { key: c2k(best), name: best.name, state: best.state, lat: best.lat, lng: best.lng } : null;
};
const c2k = (c) => c.key || cityKey(c.name);

const AREA = { mode: "near", radius: DEFAULT_RADIUS_KM };

export function AppProvider({ children }) {
  const [state, setState] = useState({ loading: true, session: null, profile: null, subs: { customer: null, owner: null }, business: null });
  const [mode, setModeState] = useState(readMode);
  const [toastMsg, setToastMsg] = useState("");
  const [location, setLocation] = useState({ ...DEFAULT_LOCATION, exact: false });
  const stored = readCity();
  const [city, setCityState] = useState(stored || { key: cityKey(DEFAULT_LOCATION.label), name: DEFAULT_LOCATION.label, state: "Karnataka", lat: DEFAULT_LOCATION.lat, lng: DEFAULT_LOCATION.lng, auto: true });
  const setCity = (c) => { setCityState(c); try { localStorage.setItem("lastpick-city", JSON.stringify(c)); } catch { /* ignore */ } };
  // Where the customer is looking: ALWAYS their live location, within 30 km. No manual pincode or city:
  // a typed pincode can be wrong (someone in 500090 typing 518501 sees the wrong town's offers).
  // Dec 2026: "Near me" (GPS, 30 km) or one of the 59 districts, remembered on this device
  const [district, setDistrictKey] = useState(() => { try { return localStorage.getItem("lp-district") || ""; } catch { return ""; } });
  // "" = not picked yet, "near" = Near me (live location), else a district or Hyderabad area
  const setDistrict = (k) => { setDistrictKey(k || ""); try { if (k) localStorage.setItem("lp-district", k); else localStorage.removeItem("lp-district"); } catch { /* ignore */ } };
  const area = useMemo(() => (district && district !== "near" ? { mode: "district", district } : AREA), [district]);
  const setArea = () => {};
  useEffect(() => { try { localStorage.removeItem("lastpick-area"); } catch { /* ignore */ } }, []); // old saved pincode/city choices
  const [place, setPlace] = useState(null); // { area, city, pincode } for the live location, shown on Home
  const [locationStatus, setLocationStatus] = useState("asking"); // asking | granted | denied | unavailable
  const [config, setConfig] = useState({ freeMode: false });
  // app settings (free launch mode, maintenance…)
  useEffect(() => {
    // Settings are checked when the app opens, every 3 minutes while it is on screen, and whenever it comes back
    // on screen. Nothing runs in the background. If the connection is lost it checks again after 8, 15, 30, then
    // every 60 seconds, and stops as soon as it is back.
    const EVERY = 180000, BACKOFF = [8000, 15000, 30000, 60000];
    let stop = false, down = false, busy = false, retry = null, fails = 0, last = 0;
    const visible = () => typeof document === "undefined" || document.visibilityState === "visible";
    const load = (fresh) => {
      if (busy || stop) return; busy = true;
      api.getConfig(fresh).then((c) => {
        if (stop) return;
        last = Date.now();
        down = !!c?.unreachable;
        // keep the last good settings while the connection is down
        if (c?.packs) applyPackGroups(c.packs); // plans saved in Admin → Plans
        // built-in pictures ("@categories/food-1.webp") ship inside the website and apps: use the app's own address
        const own = (v) => (typeof v === "string" ? (v.startsWith("@") ? `${import.meta.env.BASE_URL || "/"}${v.slice(1)}` : v)
          : Array.isArray(v) ? v.map(own) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, own(x)])) : v);
        if (c && !c.unreachable) { c.categoryPhotos = own(c.categoryPhotos); c.offerPhotos = own(c.offerPhotos); }
        if (c && !c.unreachable) setMapsOff(c.mapsOn === false);
        setConfig((prev) => (c?.unreachable ? { ...prev, unreachable: true, ok: !!prev.ok } : { ...c, ok: true }));
        clearTimeout(retry);
        if (down) { retry = setTimeout(() => { if (visible()) load(true); }, BACKOFF[Math.min(fails, BACKOFF.length - 1)]); fails += 1; }
        else fails = 0;
      }).catch(() => {}).finally(() => { busy = false; });
    };
    load(false);
    // a cheap 20-second tick (no network) that loads only once 3 minutes have passed since the last check
    const t = setInterval(() => { if (visible() && !down && last && Date.now() - last >= EVERY) load(true); }, 20000);
    const onShow = () => { if (visible() && (down || Date.now() - last > 30000)) load(true); };
    const again = () => { fails = 0; load(true); };
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("online", again);
    window.addEventListener("lastpick-recheck", again);
    return () => { stop = true; clearInterval(t); clearTimeout(retry); document.removeEventListener("visibilitychange", onShow); window.removeEventListener("online", again); window.removeEventListener("lastpick-recheck", again); };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const session = await api.getSession();
      if (!session) { setState({ loading: false, session: null, profile: null, subs: { customer: null, owner: null }, business: null }); return; }
      // the profile is required; plans and business are optional, so a problem there never blocks logging in
      const [profile, subs, business] = await Promise.all([
        api.getProfile(),
        api.mySubscriptions().catch((e) => { console.warn("plans", e); return { customer: null, owner: null }; }),
        api.myBusiness().catch((e) => { console.warn("business", e); return null; }),
      ]);
      setState({ loading: false, session, profile, subs, business });
    } catch (e) {
      console.error(e);
      // logged in but the profile couldn't load (e.g. offline): keep the session so the app doesn't bounce back to Log in
      const session = await api.getSession().catch(() => null);
      setState((s) => ({ ...s, loading: false, session, profile: session ? (s.profile || { id: session.user.id, loadError: true, name: "", phone: "", email: session.user.email || "", role: "user", regions: [] }) : null }));
    }
  }, []);

  useEffect(() => { refresh(); return api.onAuthChange(refresh); }, [refresh]);
  // Keep the partner's status and plan fresh: when the app comes back on screen and every 2 minutes while open,
  // so an approval or a new plan from admin shows without logging out and in again.
  const signedInNow = !!state.session;
  useEffect(() => {
    if (!signedInNow) return;
    const now = () => { if (document.visibilityState === "visible") refresh(); };
    const i = setInterval(now, 120000);
    document.addEventListener("visibilitychange", now);
    window.addEventListener("focus", now);
    let app = null;
    try { app = window.Capacitor?.Plugins?.App?.addListener?.("resume", now); } catch { /* not the Android app */ }
    return () => { clearInterval(i); document.removeEventListener("visibilitychange", now); window.removeEventListener("focus", now); Promise.resolve(app).then((h) => h?.remove?.()).catch(() => {}); };
  }, [signedInNow, refresh]);
  // tell the partner once when admin verifies them
  const bizStatus = state.business?.status;
  const prevStatus = useRef(bizStatus);
  useEffect(() => {
    if (prevStatus.current === "pending" && bizStatus === "verified") setToastMsg("You're verified! You can post offers now.");
    prevStatus.current = bizStatus;
  }, [bizStatus]);
  // Android partner app: finish Google Play purchases that completed while the app was closed or offline
  const signedIn = !!state.session;
  useEffect(() => {
    if (!signedIn) return;
    const run = () => finishGooglePurchases().then((n) => { if (n) { refresh(); setToastMsg("Payment received. Your plan is active."); } });
    run();
    const back = () => { if (document.visibilityState === "visible") run(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [signedIn, refresh]);

  const loggedIn = !!state.session;
  // Idle timeout (admin panel and Support Desk only): after 15 minutes without any tap, typing or scrolling, log out
  // automatically. The customer and partner apps stay logged in (a login lasts 30 days) so people aren't logged out every time.
  useEffect(() => {
    if (!loggedIn || !IS_ADMIN_APP) return undefined;
    const KEY = LAST_ACTIVE_KEY;
    const IDLE_MS = 15 * 60 * 1000;
    const mark = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* ignore */ } };
    const last = () => { try { return Number(localStorage.getItem(KEY)) || Date.now(); } catch { return Date.now(); } };
    const check = async () => {
      if (Date.now() - last() < IDLE_MS) return;
      try { localStorage.setItem("lastpick-logout-reason", "You were logged out after 15 minutes without activity. Please log in again."); localStorage.removeItem(KEY); } catch { /* ignore */ }
      await api.signOut();
      navigate("/login", { replace: true });
    };
    check();          // reopened after a long break
    mark();
    let lastMark = 0;
    const onActivity = () => { const n = Date.now(); if (n - lastMark > 15000) { lastMark = n; mark(); } };
    const events = ["pointerdown", "keydown", "scroll", "touchstart", "wheel"];
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    const onShow = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onShow);
    const i = setInterval(check, 180000); // every 3 minutes, and at once when the app comes back on screen
    return () => { clearInterval(i); events.forEach((e) => window.removeEventListener(e, onActivity)); document.removeEventListener("visibilitychange", onShow); };
  }, [loggedIn]); // eslint-disable-line react-hooks/exhaustive-deps

  // One device at a time: every 3 minutes, and whenever the app comes back to the screen, check the login is still
  // valid. If it was ended (logged in on another device), log out here and show why on the login screen.
  useEffect(() => {
    if (!loggedIn) return undefined;
    let busy = false;
    const check = async () => {
      if (busy || document.visibilityState === "hidden") return;
      busy = true;
      const ok = await api.checkSession();
      busy = false;
      if (!ok) navigate("/login", { replace: true });
    };
    const i = setInterval(check, 180000); // every 3 minutes, and at once when the app comes back on screen
    const onShow = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", check);
    return () => { clearInterval(i); document.removeEventListener("visibilitychange", onShow); window.removeEventListener("focus", check); };
  }, [loggedIn]);

  // Live location: asked when the app opens, kept up to date while it's open (watchPosition), and asked again
  // whenever the app comes back to the screen. Offers are always for within 30 km of here.
  const [locTry, setLocTry] = useState(0);
  // 31 Dec 2026: the customer app doesn't ask for location when it opens. It's used when it was already allowed, when the
  // customer picks "Near me" or taps "Use my location", and when Explore (the map) opens. Otherwise: the district drop-down.
  const [locWanted, setLocWanted] = useState(() => IS_ADMIN_APP ? false : (() => { try { return localStorage.getItem("lp-district") === "near"; } catch { return false; } })());
  const locWantedRef = useRef(locWanted); locWantedRef.current = locWanted;
  useEffect(() => {
    if (IS_OWNER_APP || IS_ADMIN_APP || locWanted) return;
    const nativeGeo = typeof window !== "undefined" && window.Capacitor?.isNativePlatform?.() ? window.Capacitor?.Plugins?.Geolocation : null;
    if (nativeGeo) nativeGeo.checkPermissions().then((p) => { if (p?.location === "granted" || p?.coarseLocation === "granted") setLocWanted(true); }).catch(() => {});
    else navigator.permissions?.query?.({ name: "geolocation" }).then((p) => { if (p.state === "granted") setLocWanted(true); }).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const webFix = useRef(null); // set by the effect below: asks the browser for a position (precise first, then approximate)
  const retryLocation = useCallback(() => {
    setLocWanted(true);
    setLocationStatus((s) => (s === "granted" ? s : "asking"));
    // iPhone Safari shows its "Allow location?" question only when asked straight from a tap, so ask here first
    if (webFix.current) webFix.current();
    setLocTry((n) => n + 1);
  }, []);
  useEffect(() => {
    // In the Play Store apps use the phone's own GPS (Capacitor Geolocation plugin): the web view's location can keep
    // handing back one old stored position. In a browser use navigator.geolocation. Always ask for a fresh fix.
    // the partner app never needs the live location: the shop location is taken once, in Business profile
    if (IS_OWNER_APP) { setLocationStatus("unavailable"); return undefined; }
    if (!locWanted) { setLocationStatus("off"); return undefined; } // not asked yet (see locWanted)
    const nativeGeo = typeof window !== "undefined" && window.Capacitor?.isNativePlatform?.() ? window.Capacitor?.Plugins?.Geolocation : null;
    if (!nativeGeo && (typeof navigator === "undefined" || !navigator.geolocation)) { setLocationStatus("unavailable"); return undefined; }
    let got = false;
    const ok = (p) => {
      got = true;
      const pos = { lat: p.coords.latitude, lng: p.coords.longitude };
      // ignore tiny GPS jitter (under ~300 m) so the list doesn't reload all the time
      setLocation((old) => (old.exact && distanceKm(old, pos) < 0.3 ? old : { ...pos, label: "Your location", exact: true }));
      setLocationStatus("granted");
      setCityState((c) => (c?.auto ? { ...(nearestCity(pos) || c), auto: true } : c));
    };
    const fail = (e) => {
      if (got) return;
      const denied = e?.code === 1 || /denied|permission/i.test(String(e?.message || ""));
      setLocationStatus(denied ? "denied" : "unavailable");
    };
    const opts = { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 };
    // Browsers (iPhone above all): a precise GPS fix often times out indoors. Try precise for 10 s, then accept an
    // approximate or recent position (Wi-Fi / mobile network, up to 5 minutes old). Only "denied" stops it.
    const PRECISE = { enableHighAccuracy: true, maximumAge: 60000, timeout: 10000 };
    const ROUGH = { enableHighAccuracy: false, maximumAge: 300000, timeout: 20000 };
    const askWeb = () => navigator.geolocation.getCurrentPosition(ok, (e) => {
      if (e?.code === 1) return fail(e);
      navigator.geolocation.getCurrentPosition(ok, fail, ROUGH);
    }, PRECISE);
    if (nativeGeo) {
      let id = null, alive = true;
      (async () => {
        try {
          const perm = await nativeGeo.checkPermissions().catch(() => null);
          if (perm && perm.location !== "granted" && perm.coarseLocation !== "granted") {
            const asked = await nativeGeo.requestPermissions().catch(() => null);
            if (asked && asked.location !== "granted" && asked.coarseLocation !== "granted") { fail({ code: 1 }); return; }
          }
          if (!alive) return;
          // precise GPS for 10 s, then an approximate or recent position (Wi-Fi / mobile network) instead of failing
          try { ok(await nativeGeo.getCurrentPosition({ enableHighAccuracy: true, maximumAge: 60000, timeout: 10000 })); }
          catch (e1) {
            if (/denied|permission/i.test(String(e1?.message || ""))) throw e1;
            ok(await nativeGeo.getCurrentPosition({ enableHighAccuracy: false, maximumAge: 300000, timeout: 20000 }));
          }
        } catch (e) { fail(e); }
        if (!alive) return;
        try { id = await nativeGeo.watchPosition(opts, (p, err) => (p ? ok(p) : (/denied|permission/i.test(String(err?.message || "")) ? fail(err) : null))); } catch { /* the first fix is enough */ }
        if (!alive && id) nativeGeo.clearWatch({ id });
      })();
      return () => { alive = false; if (id) nativeGeo.clearWatch({ id }); };
    }
    webFix.current = askWeb;
    askWeb();
    // keep it fresh while the app is open; a failed update never undoes a position we already have
    const watch = navigator.geolocation.watchPosition(ok, (e) => { if (e?.code === 1) fail(e); }, { enableHighAccuracy: true, maximumAge: 30000, timeout: 60000 });
    return () => navigator.geolocation.clearWatch(watch);
  }, [locTry, locWanted]);
  // back on screen (e.g. after turning location on in settings): try again
  useEffect(() => {
    const onShow = () => { if (document.visibilityState === "visible" && locWantedRef.current) retryLocation(); };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [retryLocation]);
  // pincode and town of the live location (OpenStreetMap), for the chip on Home: "Nandyal - 518501".
  // Tries again after 5 s if the lookup fails; keeps the last answer meanwhile.
  const mapsOn = config?.mapsOn !== false;
  useEffect(() => {
    if (!location.exact || !mapsOn) return undefined;
    let alive = true, t = null;
    const look = (left) => addressFromLocation(location.lat, location.lng)
      .then((a) => { if (alive && a && !a.outsideIndia) setPlace({ area: a.area, city: a.city, region: a.region, pincode: a.pincode }); })
      .catch(() => { if (alive && left > 0) t = setTimeout(() => look(left - 1), 5000); });
    look(2);
    return () => { alive = false; clearTimeout(t); };
  }, [location.exact, location.lat, location.lng, mapsOn]);

  // toast("text") is a short message at the bottom; toast({ fail: "text" }) is a problem: a ✋ guide box at the top of
  // the screen that stays until OK is tapped (or 12 seconds), so a partner can read it slowly (Dec 2026)
  useEffect(() => { if (!toastMsg) return; const t = setTimeout(() => setToastMsg(""), toastMsg?.fail ? 12000 : 2600); return () => clearTimeout(t); }, [toastMsg]);

  const setMode = (m) => { setModeState(m); try { localStorage.setItem("lastpick-mode", m); } catch { /* ignore */ } };

  const value = {
    ...state, refresh, mode, setMode, location, locationStatus, retryLocation, place, city, setCity, area, setArea, toast: setToastMsg,
    // There is no free version: access needs an active plan (an admin can still add extra days by hand via trialEndsAt).
    config, setConfig, freeMode: !!config?.freeMode, district, setDistrict,
    // Admin switch (Dec 2026): customer sign-in off = no sign-up or log-in in the customer app; offers open to everyone
    signInOff: !IS_OWNER_APP && !IS_ADMIN_APP && config?.customerLogin === false,
    // My photos and offer videos: admin switches (Admin → Settings), read from /api/config, so no app build is needed
    myPhotosOn: !!config?.myPhotos, videosOn: !!config?.offerVideos,
    // customers use LastPick free (the server's CUSTOMER_PASS setting brings the pass back; until the config loads, free)
    customersFree: config?.customersFree !== false,
    trial: { customer: state.profile?.trialEndsAt || null, owner: state.business?.trialEndsAt || null },
    // free launch mode (admin switch): everyone has the Customer Pass, verified businesses have Business Pro
    isCustomer: !!state.session && (config?.customersFree !== false || !!config?.freeMode || !!state.subs.customer?.active || (state.profile?.trialEndsAt || 0) > Date.now()),
    isOwner: !!state.session && ((!!config?.freeMode && state.business?.status === "verified") || !!state.subs.owner?.active || state.business?.status === "pending" || (state.business?.trialEndsAt || 0) > Date.now()),
    isAdmin: state.profile?.role === "admin", // super admin: all of India
    isStaff: ["admin", "moderator"].includes(state.profile?.role), // admin or city/state moderator
    isDesk: ["admin", "moderator", "support"].includes(state.profile?.role), // can use the Support Desk
  };
  return (
    <Ctx.Provider value={value}>
      {children}
      {toastMsg?.fail ? <div className="failtop" role="alert"><span aria-hidden="true">✋</span><div><b>{toastMsg.fail}</b>
          <p>Check it and try again. Still stuck? Tap the <b>?</b> button for help.</p></div>
          <button type="button" onClick={() => setToastMsg("")}>OK</button></div>
        : toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </Ctx.Provider>
  );
}
