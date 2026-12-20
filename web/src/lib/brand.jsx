// The "LP" monogram logo: L and P in white, with a price-tag hole in the P (partner adds a PARTNER label).
// Same mark in each app's own colour, so the apps never look the same:
//   customer: teal tile, lime dot · partner: plum tile, mauve dot · admin: slate tile, blue dot
import { APP_NAME, IS_ADMIN_APP, IS_OWNER_APP, IS_SUPPORT_APP } from "./config.js";
import { logoSvg as rawLogoSvg } from "./brand-svg.js";

const VARIANT = IS_ADMIN_APP ? "admin" : IS_OWNER_APP ? "partner" : "customer";

const MARKS = {
  customer: {
    bg: ["#13867F", "#06373A"], label: APP_NAME, sub: "Deals near you", theme: "#06373A",
  },
  partner: {
    bg: ["#8A4E57", "#2E0F33"], label: `${APP_NAME} Partner`, sub: "For businesses", theme: "#2E0F33",
  },
  admin: {
    bg: ["#475569", "#0F172A"], label: `${APP_NAME} Admin`, sub: "Team only", theme: "#0F172A",
  },
};
if (IS_SUPPORT_APP) MARKS.admin = { ...MARKS.admin, label: `${APP_NAME} Support Desk`, sub: "Support team only" };
export const BRAND = MARKS[VARIANT];

export function logoSvg(v = VARIANT) {
  return rawLogoSvg(v);
}

// The LP logo is a trademark (application no. 8157129, India): a small ™ sits at its top-right corner everywhere.
export const TRADEMARK = { appNo: "8157129", owner: "Puluri Prudhvi Surya", filed: "2 Dec 2026", cls: "35" };
export function Logo({ size = 38 }) {
  return (
    <span className="logo-wrap" style={{ width: size, height: size }}>
      <span className="logo-mark" style={{ width: size, height: size }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: logoSvg() }} />
      <sup className="logo-tm" style={{ fontSize: Math.max(9, Math.round(size * 0.26)) }} aria-label="trademark">™</sup>
    </span>
  );
}

// Logo + app name, used on the welcome and login screens.
export function Brand({ light = false, style }) {
  return (
    <div className={"brand brandmark" + (light ? " light" : "")} style={style}>
      <Logo size={40} />
      <span><b>{BRAND.label.startsWith("LastPick") ? <>LastPick<sup className="tm" aria-label="trademark">™</sup>{BRAND.label.slice(8)}</> : BRAND.label}</b><small>{BRAND.sub}</small></span>
    </div>
  );
}

// Tab icon, page title and browser colour per app.
export function applyBrand() {
  if (typeof document === "undefined") return;
  const href = "data:image/svg+xml," + encodeURIComponent(logoSvg());
  let link = document.querySelector("link[rel='icon']");
  if (!link) { link = document.createElement("link"); link.rel = "icon"; document.head.appendChild(link); }
  link.type = "image/svg+xml"; link.href = href;
  document.title = VARIANT === "customer" ? `${APP_NAME} · Today's deals near you` : BRAND.label;
  const meta = document.querySelector("meta[name='theme-color']");
  if (meta) meta.content = BRAND.theme;
}
