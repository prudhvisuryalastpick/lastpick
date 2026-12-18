// App notices (set in Admin → Settings → App notices):
// - NoticeBell: a bell beside the Instagram icon (logged in) with "New version available on Play Store" (when the
//   admin types the new version after uploading an AAB; gone once this phone has updated) and the admin's messages.
//   Red dot until opened.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isLive } from "../api/index.js";
import { useApp } from "../state.jsx";
import { APP_NAME, IS_NATIVE, IS_OWNER_APP, PLAY_URLS } from "../lib/config.js";
import { Icon } from "../lib/icons.jsx";

const MY_APP = IS_OWNER_APP ? "partner" : "customer";
const PLAY = IS_OWNER_APP ? PLAY_URLS.partner : PLAY_URLS.customer;
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

// Versions as on the Play Console ("1.0.57", "2.0.0"), compared number by number: 2.0.0 > 1.0.60 > 1.0.9.
const versionOf = (v) => { const s = String(v ?? "").trim().replace(/^v/i, ""); return /^\d+(\.\d+){0,3}$/.test(s) ? s : null; };
export function compareVersions(a, b) {
  const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}
// This phone's app version (Android tells the app its own version name). null on the website, where the newest
// version always loads by itself. (Demo mode: localStorage "lastpick-app-version" pretends to be an app.)
let versionPromise = null;
function appVersion() {
  if (!versionPromise) {
    versionPromise = (async () => {
      if (IS_NATIVE) { try { return versionOf((await window.Capacitor?.Plugins?.App?.getInfo?.())?.version); } catch { return null; } }
      if (!isLive) return versionOf(store.get("lastpick-app-version"));
      return null;
    })();
  }
  return versionPromise;
}
export function useUpdate(config) {
  const [mine, setMine] = useState(null);
  useEffect(() => { appVersion().then(setMine); }, []);
  const u = config?.notices?.update?.[MY_APP];
  // only when the Play Store has a newer version than this phone; equal or newer → nothing
  if (!mine || !versionOf(u?.latest) || compareVersions(mine, u.latest) >= 0) return null;
  return { latest: u.latest };
}

function UpdateButton({ className = "btn main" }) {
  return <a className={className} href={PLAY} target="_blank" rel="noreferrer"><Icon d="M12 4v11M7 10l5 5 5-5M5 20h14" size={18} stroke={2.2} />Update</a>;
}

// A strip on top of the home page while the Play Store has a newer version of this app: "Update now".
export function UpdateStrip() {
  const { config } = useApp();
  const update = useUpdate(config);
  if (!update) return null;
  return <a className="updstrip" href={PLAY} target="_blank" rel="noreferrer"><span>🎉 New version {update.latest} is ready</span><b>Update now</b></a>;
}

// Is this the website on an Android phone? (there the Play Store app is worth mentioning)
const onAndroidWeb = () => !IS_NATIVE && typeof navigator !== "undefined" && /android/i.test(navigator.userAgent || "");

// The bell beside the Instagram icon, for logged-in people (customer and partner apps, website and Android).
// It shows a new Play Store version (typed in Admin after an upload) and the admin's messages.
// A red dot while there's something this phone hasn't opened yet.
export function NoticeBell({ className = "" }) {
  const { session, config } = useApp();
  const update = useUpdate(config);
  const [open, setOpen] = useState(null); // where the dropdown opens: { top, right } under the bell
  const btn = useRef(null);
  const [seen, setSeen] = useState(() => { try { return JSON.parse(store.get("lastpick-notices-seen") || "[]"); } catch { return []; } });
  if (!session) return null;
  const latest = config?.notices?.update?.[MY_APP]?.latest;
  // the app: only when this phone is older; the website on Android: when the Play Store has a version
  const showUpdate = update ? update.latest : onAndroidWeb() && latest ? latest : null;
  const items = [
    ...(showUpdate ? [{ id: "v" + showUpdate, update: true }] : []),
    ...(config?.notices?.messages || []).filter((m) => m.apps?.includes(MY_APP)).map((m) => ({ id: m.id, text: m.text })),
  ];
  if (!items.length) return null;
  const unseen = items.some((i) => !seen.includes(i.id));
  const show = () => {
    const r = btn.current?.getBoundingClientRect();
    // falls down and to the left from the bell, kept on the screen; the little arrow points at the bell
    const w = Math.min(300, window.innerWidth - 24);
    const left = r ? Math.max(12, Math.min(window.innerWidth - w - 8, Math.round(r.right + 6 - w))) : 12;
    setOpen({ top: r ? Math.round(r.bottom + 10) : 70, left, width: w, arrow: r ? Math.round(left + w - (r.left + r.width / 2)) : 20 }); const ids = items.map((i) => i.id); store.set("lastpick-notices-seen", JSON.stringify(ids)); setSeen(ids); };
  return (
    <>
      <button ref={btn} type="button" className={"bellbtn " + className} aria-label={unseen ? "New alerts" : "Alerts"} onClick={show}>
        <Icon d="bell" size={18} stroke={2} />
        {unseen && <span className="belldot" aria-hidden="true" />}
      </button>
      {open && createPortal(
        // a dropdown that falls from the bell (top right) towards the left; tap outside to close
        <div className="belldim" onClick={() => setOpen(null)}>
          <div className={"belldrop" + (IS_OWNER_APP ? " partner" : "")} role="dialog" aria-label="Alerts" style={{ top: open.top, left: open.left, width: open.width, "--arrow": open.arrow + "px" }} onClick={(e) => e.stopPropagation()}>
            <b className="bdtitle">Alerts</b>
            {items.map((i) => i.update ? (
              <div key={i.id} className="bellrow">
                <span>New version available on Play Store</span>
                <a className="bellupd" href={PLAY} target="_blank" rel="noreferrer">Update</a>
              </div>
            ) : <div key={i.id} className="bellrow"><span>{i.text}</span></div>)}
          </div>
        </div>, document.body
      )}
    </>
  );
}

