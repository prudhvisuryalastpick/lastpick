// The shop's map point, taken from the partner's phone while they are AT the shop (registration is done from the shop).
// 1. Type the pincode, 2. tap "Get my shop's location" (phone GPS: the Play Store app's own GPS, or the browser's on
// iPhone and Android), 3. a small map shows the pin. The point must be near the pincode and accurate enough.
// If location can't be used: paste the shop's Google Maps link (short maps.app.goo.gl links are opened by our server).
// The typed address is only kept for our records; it is never used to place the shop.
import { useEffect, useRef, useState } from "react";
import { api } from "../api/index.js";
import { errText } from "../lib/format.js";
import { pincodeCenter } from "../lib/address.js";
import { IS_NATIVE } from "../lib/config.js";

const IOS = typeof navigator !== "undefined" && /iPhone|iPad|iPod/i.test(navigator.userAgent || "");
const MAX_FROM_PINCODE_KM = 25; // farther than this from the typed pincode: not at the shop (or a wrong pincode)
const GOOD_ACCURACY_M = 150;    // GPS this good: saved as it is
const MAX_ACCURACY_M = 1000;    // rougher than this (e.g. iPhone with Precise Location off): not saved

export const kmBetween = (a, b) => {
  const r = (d) => (d * Math.PI) / 180;
  const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(x));
};
const inIndia = (p) => p && p.lat >= 6 && p.lat <= 37.6 && p.lng >= 68 && p.lng <= 97.5;

// A Google Maps link (or "17.48, 78.39") → { lat, lng }; null when the link itself doesn't hold the point (short links)
export function readMapPoint(text) {
  let t = String(text || "");
  try { t = decodeURIComponent(t); } catch { /* keep as typed */ }
  t = t.trim();
  const pats = [/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /[?&](?:q|query|ll|destination|center)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /^(-?\d+\.\d+)\s*[, ]\s*(-?\d+\.\d+)$/];
  for (const re of pats) { const m = t.match(re); if (m) return { lat: Number(m[1]), lng: Number(m[2]) }; }
  return null;
}
export const isShortMapLink = (t) => /(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)\//i.test(String(t || ""));

// The phone's current position, as precise as it can get: { lat, lng, accuracy } or throws { code: "denied" | "off" | "slow" }
export async function phonePosition() {
  const geo = IS_NATIVE ? window.Capacitor?.Plugins?.Geolocation : null;
  if (geo) {
    try {
      const perm = await geo.checkPermissions().catch(() => null);
      if (perm && perm.location !== "granted") {
        const asked = await geo.requestPermissions({ permissions: ["location"] }).catch(() => null);
        if (asked && asked.location !== "granted" && asked.coarseLocation !== "granted") throw Object.assign(new Error("denied"), { code: "denied" });
      }
      const p = await geo.getCurrentPosition({ enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
      return { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy || 9999 };
    } catch (e) {
      if (e.code) throw e;
      const m = String(e?.message || "");
      throw Object.assign(new Error(m), { code: /denied|permission/i.test(m) ? "denied" : /disabled|off|services/i.test(m) ? "off" : "slow" });
    }
  }
  if (typeof navigator === "undefined" || !navigator.geolocation) throw Object.assign(new Error("no gps"), { code: "off" });
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy || 9999 }),
      (e) => reject(Object.assign(new Error(e?.message || "gps"), { code: e?.code === 1 ? "denied" : e?.code === 2 ? "off" : "slow" })),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  });
}

// A small map with the shop's pin (OpenStreetMap, like the customers' map)
export function MiniMap({ lat, lng, height = 170 }) {
  const ref = useRef(null);
  const m = useRef(null);
  useEffect(() => {
    let gone = false;
    (async () => {
      try {
        const L = (await import("leaflet")).default;
        await import("leaflet/dist/leaflet.css");
        if (gone || !ref.current) return;
        if (!m.current) {
          const map = L.map(ref.current, { zoomControl: false, attributionControl: true, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, keyboard: false });
          L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
          const pin = L.marker([lat, lng], { icon: L.divIcon({ className: "", html: '<div class="shoppin">📍</div>', iconSize: [30, 30], iconAnchor: [15, 28] }) }).addTo(map);
          m.current = { map, pin };
          setTimeout(() => map.invalidateSize(), 300);
        }
        m.current.map.setView([lat, lng], 17);
        m.current.pin.setLatLng([lat, lng]);
      } catch { /* the text below still says where the shop is */ }
    })();
    return () => { gone = true; };
  }, [lat, lng]);
  useEffect(() => () => { if (m.current) { m.current.map.remove(); m.current = null; } }, []);
  return <div ref={ref} className="minimap" style={{ height }} role="img" aria-label="Map with your shop's pin" />;
}

// How to switch location on, for the phone in hand
function HowToAllow() {
  if (IS_NATIVE) return <ol className="howto"><li>Open your phone's <b>Settings → Apps → LastPick Partner → Permissions → Location</b> and choose <b>Allow only while using the app</b>.</li><li>Turn on <b>Location</b> in the quick settings (swipe down from the top).</li><li>Come back here and tap <b>Get my shop's location</b> again.</li></ol>;
  if (IOS) return <ol className="howto"><li>iPhone <b>Settings → Privacy &amp; Security → Location Services</b>: turn it on, then <b>Safari Websites</b> → <b>While Using the App</b> and turn on <b>Precise Location</b>.</li><li>In Safari, tap <b>aA</b> in the address bar → <b>Website Settings</b> → <b>Location → Allow</b>.</li><li>Come back here and tap <b>Get my shop's location</b> again.</li></ol>;
  return <ol className="howto"><li>Turn on <b>Location</b> in your phone's quick settings (swipe down from the top).</li><li>In Chrome, tap the <b>🔒 icon</b> next to the address → <b>Permissions → Location → Allow</b>.</li><li>Come back here and tap <b>Get my shop's location</b> again.</li></ol>;
}

// value: { lat, lng, accuracy?, via: "gps" | "link" } or null
export function ShopLocation({ pincode, value, onChange }) {
  const [state, setState] = useState(""); // "", "asking", "denied", "off", "slow", "rough", "far", "nopin"
  const [info, setInfo] = useState(null);  // { accuracy, km }
  const [showLink, setShowLink] = useState(false);
  const [link, setLink] = useState("");
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkErr, setLinkErr] = useState("");
  const center = useRef({ pin: "", pt: null });
  const pinCenter = async () => {
    if (center.current.pin !== pincode) center.current = { pin: pincode, pt: await pincodeCenter(pincode).catch(() => null) };
    return center.current.pt;
  };
  // checks a point against the pincode: returns an error text or "" when it's fine
  const check = async (pt) => {
    if (!inIndia(pt)) return "This point is not in India. Please check.";
    const c = await pinCenter();
    const km = c ? kmBetween(c, pt) : null;
    setInfo((x) => ({ ...(x || {}), km }));
    if (km != null && km > MAX_FROM_PINCODE_KM) return `This place is ${Math.round(km)} km from pincode ${pincode}.`;
    return "";
  };

  const useGps = async () => {
    setState("asking"); setInfo(null); setLinkErr("");
    try {
      const p = await phonePosition();
      setInfo({ accuracy: Math.round(p.accuracy) });
      if (p.accuracy > MAX_ACCURACY_M) { setState("rough"); onChange(null); return; }
      const err = await check(p);
      if (err) { setState("far"); onChange(null); return; }
      setState("");
      onChange({ lat: Number(p.lat.toFixed(6)), lng: Number(p.lng.toFixed(6)), accuracy: Math.round(p.accuracy), via: "gps" });
    } catch (e) {
      setState(e.code || "slow"); onChange(null);
    }
  };

  const useLink = async () => {
    setLinkErr(""); setLinkBusy(true);
    try {
      let pt = readMapPoint(link);
      if (!pt && isShortMapLink(link)) pt = await api.resolveMapLink(link.trim());
      if (!pt) { setLinkErr("That doesn't look like a Google Maps link to a place. In Google Maps, open your shop, tap Share and copy the link."); return; }
      const err = await check(pt);
      if (err) { setLinkErr(err + " Please paste the link of your shop."); return; }
      setState(""); setShowLink(false);
      onChange({ lat: Number(pt.lat.toFixed(6)), lng: Number(pt.lng.toFixed(6)), via: "link" });
    } catch (e) { setLinkErr(errText(e)); }
    finally { setLinkBusy(false); }
  };

  const noPin = !/^\d{6}$/.test(pincode || "");
  return (
    <div className="shoploc">
      <b className="sl-h">Shop location on the map</b>
      {value ? (
        <>
          <MiniMap lat={value.lat} lng={value.lng} />
          <div className="banner ok" style={{ margin: "8px 0 0" }}><span aria-hidden="true">✓</span><span>
            <b>Shop location saved</b>{value.via === "gps" ? ` from your phone${value.accuracy ? ` (accurate to about ${value.accuracy} m)` : ""}.` : " from your Google Maps link."}
            {value.accuracy > GOOD_ACCURACY_M && <><br /><span className="small">Not very precise. If the pin isn't on your shop, step outside the shop and tap Try again.</span></>}
            <br /><span className="small">Customers within 30 km of this pin see your offers.</span></span></div>
          <button type="button" className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => { onChange(null); setState(""); }}>Try again</button>
        </>
      ) : (
        <>
          <button type="button" className="btn main" disabled={noPin || state === "asking"} onClick={useGps}>
            {state === "asking" ? "Getting your location…" : "📍 Get my shop's location"}</button>
          <div className="small muted" style={{ marginTop: 6 }}>{noPin ? "Type your shop's pincode first." : "Stand inside or right outside your shop, then tap. Your phone will ask to allow location: tap Allow."}</div>
          {state === "denied" && <div className="banner bad" style={{ margin: "8px 0 0", alignItems: "flex-start" }}><span aria-hidden="true">📍</span><span><b>Location is blocked for LastPick.</b><HowToAllow /></span></div>}
          {state === "off" && <div className="banner bad" style={{ margin: "8px 0 0", alignItems: "flex-start" }}><span aria-hidden="true">📍</span><span><b>Your phone's location is switched off.</b><HowToAllow /></span></div>}
          {state === "slow" && <div className="banner warn" style={{ margin: "8px 0 0" }}><span aria-hidden="true">📍</span><span><b>Couldn't get a GPS signal.</b> Step outside the shop for a moment and tap again.</span></div>}
          {state === "rough" && <div className="banner warn" style={{ margin: "8px 0 0", alignItems: "flex-start" }}><span aria-hidden="true">📍</span><span><b>Your location is not precise{info?.accuracy ? ` (about ${info.accuracy >= 1000 ? `${Math.round(info.accuracy / 1000)} km` : `${info.accuracy} m`} off)` : ""}.</b> {IOS ? "Turn on Precise Location: iPhone Settings → Privacy & Security → Location Services → Safari Websites → Precise Location." : "Turn on precise location (Google Location Accuracy) in your phone's location settings."} Then tap again.</span></div>}
          {state === "far" && <div className="banner bad" style={{ margin: "8px 0 0", alignItems: "flex-start" }}><span aria-hidden="true">📍</span><span><b>You don't seem to be at your shop{info?.km ? ` (${Math.round(info.km)} km from pincode ${pincode})` : ""}.</b> Please register while you are at your shop, or check the pincode.</span></div>}
          {!noPin && (showLink ? (
            <div className="fld" style={{ marginTop: 10 }}><label>Paste your shop's Google Maps link</label>
              <input value={link} onChange={(e) => { setLink(e.target.value); setLinkErr(""); }} placeholder="https://maps.app.goo.gl/…" inputMode="url" autoCapitalize="off" autoCorrect="off" />
              <span className="hint">In Google Maps, find your shop, tap <b>Share</b>, then <b>Copy link</b>.</span>
              {linkErr && <div className="error">{linkErr}</div>}
              <button type="button" className="btn dark sm" style={{ marginTop: 6 }} disabled={!link.trim() || linkBusy} onClick={useLink}>{linkBusy ? "Checking…" : "Use this link"}</button></div>
          ) : (
            <button type="button" className="link" style={{ marginTop: 10, fontSize: 13.5 }} onClick={() => setShowLink(true)}>Can't use location? Paste your shop's Google Maps link</button>
          ))}
        </>
      )}
    </div>
  );
}
