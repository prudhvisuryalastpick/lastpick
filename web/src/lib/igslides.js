// Instagram district pages (Dec 2026): the Partner app makes the Instagram pictures for an offer right after it is
// posted, looking like the offer in the customer app: the first picture is the offer screen (photo, category, title,
// items with prices, when it ends, the verified shop), then one picture per item photo (a carousel, up to 10).
// The server writes the post text and posts it (never a phone number). If anything here fails, the offer is live as usual.
import { api } from "../api/index.js";
import { categoryOf } from "./config.js";
import { offerPicture } from "../components.jsx";
import { quoteForOffer } from "./quotes.js";
import { saleLineText } from "./offerlists.js";
import { rupee } from "./format.js";

const W = 1080, H = 1350, MAX_LEN = 520000;
const C = { bg: "#EEF6F4", ink: "#0B2826", muted: "#4B5B58", soft: "#E2EFEC", deep: "#06373A", brand: "#0E6B66", ok: "#0F7A43", price: "#0F6E56", pillBg: "#EAF3DE", pillInk: "#27500A", list: "#F4FAF8", warn: "#8A5A00" };
const TINT = { food: ["#FFF1E6", "#9A3412"], bakery: ["#FCE7F3", "#9D174D"], icecream: ["#FFF7ED", "#C2410C"], stay: ["#E9F0FF", "#1E40AF"], fashion: ["#FEF3C7", "#92400E"],
  beauty: ["#F4ECFF", "#6B21A8"], makeup: ["#FDE7F3", "#9D174D"], photography: ["#E0F2FE", "#075985"], appliances: ["#E0E7FF", "#3730A3"], bus: ["#E8F7F1", "#065F46"],
  rentals: ["#ECFDF5", "#065F46"], ads: ["#FEF9C3", "#854D0E"], pets: ["#F0FDF4", "#166534"] };
const font = (w, px) => `${w} ${px}px Inter, "Noto Sans Telugu", system-ui, -apple-system, "Segoe UI", sans-serif`;
const loadImg = (src) => new Promise((ok, no) => { if (!src) return no(new Error("no picture")); const i = new Image(); if (!src.startsWith("data:") && !src.startsWith("/")) i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = () => no(new Error("picture didn't load")); i.src = src; });
const tryImg = async (src) => { try { return await loadImg(src); } catch { return null; } };
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function fit(g, text, maxW) { let t = String(text || ""); if (g.measureText(t).width <= maxW) return t; while (t && g.measureText(t + "…").width > maxW) t = t.slice(0, -1); return t + "…"; }
function wrap(g, text, maxW, maxLines) {
  const words = String(text || "").split(/\s+/).filter(Boolean), lines = [];
  let line = "";
  for (const w of words) { const t = line ? line + " " + w : w; if (g.measureText(t).width <= maxW || !line) line = t; else { lines.push(line); line = w; } }
  if (line) lines.push(line);
  if (lines.length > maxLines) { const kept = lines.slice(0, maxLines); kept[maxLines - 1] = fit(g, lines.slice(maxLines - 1).join(" "), maxW); return kept; }
  return lines.map((l) => fit(g, l, maxW));
}
function cover(g, img, x, y, w, h) { const s = Math.max(w / img.width, h / img.height), iw = img.width * s, ih = img.height * s; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih); g.restore(); }
function pill(g, text, x, y, { bg, ink, px = 30, w = 800, padX = 22, h = 56, right = false }) {
  g.font = font(w, px); const tw = g.measureText(text).width + padX * 2; const left = right ? x - tw : x;
  rr(g, left, y, tw, h, h / 2); g.fillStyle = bg; g.fill(); g.fillStyle = ink; g.textBaseline = "middle"; g.textAlign = "left"; g.fillText(text, left + padX, y + h / 2 + 1); return tw;
}
const out = (c) => { let q = 0.86, d = c.toDataURL("image/jpeg", q); while (d.length > MAX_LEN && q > 0.4) { q -= 0.08; d = c.toDataURL("image/jpeg", q); } return d; };
const canvas = () => { const c = document.createElement("canvas"); c.width = W; c.height = H; return [c, c.getContext("2d")]; };
let logoP = null;
const logo = () => (logoP ||= tryImg(`${import.meta.env?.BASE_URL || "/"}icon-customer-512.png`));
async function badge(g, x, y, size) { const l = await logo(); g.save(); rr(g, x, y, size, size, size * 0.26); g.shadowColor = "rgba(0,0,0,.3)"; g.shadowBlur = 18; g.fillStyle = "#fff"; g.fill(); g.shadowBlur = 0; g.clip(); if (l) g.drawImage(l, x, y, size, size); g.restore(); }
function footer(g, text) { g.fillStyle = C.deep; g.fillRect(0, H - 92, W, 92); g.fillStyle = "#fff"; g.font = font(800, 34); g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(fit(g, text, W - 60), W / 2, H - 45); g.textAlign = "left"; }

// the item lines, as the customer app lists them (also sent to the server for the post text)
export function itemLines(o) {
  const items = o.items || [];
  if (o.category === "bus") return items.map((it) => it.k ? `🚗 ${it.cm || it.n} (${it.k === "self" ? "self-drive" : "with driver"}) ${it.u || ""}: ${rupee(it.a)} → ${rupee(it.p)}`
    : `${it.f} → ${it.t}${it.v === "car" ? ` (🚗 ${it.cm})` : ""}, leaves ${new Date(it.d).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" })}: ${rupee(it.a)} → ${rupee(it.p)}${it.wc ? " (whole car)" : it.s ? ` · ${it.s} seats` : ""}`);
  if (items.length && items.every((x) => x.po)) return [`📷 ${items.length > 1 ? `${items.length} photos` : "Photo"}: prices are on the photo${items.length > 1 ? "s" : ""} (swipe to see)`];
  return items.map((it) => (it.t ? saleLineText(it) : it.po ? `${it.n} (price on the photo)` : `${it.n}: ${rupee(it.a)} → ${rupee(it.p)} (${Math.round((1 - it.p / it.a) * 100)}% off)${it.q ? ` · ${it.q} left` : ""}`));
}

// picture 1: the offer screen of the customer app
async function offerSlide(d, config) {
  const o = d.offer, shop = d.shop, [c, g] = canvas();
  const [tint, tink] = TINT[o.category] || ["#E2EFEC", C.deep];
  g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
  // the photo on top: the offer's own photo, else the same category picture the app shows, else the category colour
  const HERO = 470;
  const pic = d.hero ? await tryImg(d.hero) : o.category === "bus" ? await tryImg(`/bus/bus-${(([...String(o.id)].reduce((x, ch) => (x * 31 + ch.charCodeAt(0)) >>> 0, 7)) % 5) + 1}.webp`)
    : o.category !== "ads" ? await tryImg(offerPicture(config?.offerPhotos?.[o.category], o)) : null;
  if (pic) cover(g, pic, 0, 0, W, HERO + 40);
  else { g.fillStyle = tint; g.fillRect(0, 0, W, HERO + 40); g.font = font(400, 200); g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(categoryOf(o.category)?.icon || "🛍️", W / 2, HERO / 2); g.textAlign = "left"; }
  await badge(g, 36, 36, 104);
  pill(g, o.when.replace(/^[⏰🔁]\s*/u, ""), W - 36, 52, { bg: C.deep, ink: "#fff", px: 30, h: 66, right: true });
  // the sheet
  rr(g, 0, HERO, W, H - HERO + 40, 52); g.fillStyle = C.bg; g.fill();
  let y = HERO + 44;
  const cat = categoryOf(o.category);
  const pw = pill(g, `${cat?.icon || ""} ${cat?.label || ""}`.trim(), 48, y, { bg: tint, ink: tink, px: 28, h: 52 });
  g.fillStyle = C.muted; g.font = font(600, 30); g.textBaseline = "middle"; g.fillText(fit(g, [shop.city, o.festival ? `🪔 ${o.festival} offer` : "", o.foodType === "veg" ? "🟢 Veg" : o.foodType === "nonveg" ? "🔴 Non-veg" : ""].filter(Boolean).join(" · "), W - 120 - pw), 48 + pw + 18, y + 27);
  y += 76;
  g.fillStyle = C.ink; g.font = font(800, 58); g.textBaseline = "top";
  for (const l of wrap(g, o.title, W - 96, 2)) { g.fillText(l, 48, y); y += 68; }
  y += 8;
  // the items list (the first 4; the rest are in the app and the post text)
  const items = o.items || [], photoOnly = items.length > 0 && items.every((x) => x.po);
  const rows = photoOnly ? [] : items.slice(0, o.category === "bus" ? 3 : 4);
  if (photoOnly) {
    rr(g, 48, y, W - 96, 78, 22); g.fillStyle = C.list; g.fill();
    g.fillStyle = C.muted; g.font = font(600, 30); g.textBaseline = "middle"; g.fillText(fit(g, `📷 Prices are on the photos · swipe to see ${items.length > 1 ? "them" : "it"} ➜`, W - 140), 72, y + 40); y += 96;
  } else if (rows.length) {
    const rh = o.category === "bus" ? 96 : 76, boxH = rows.length * rh + 20 + (items.length > rows.length ? 50 : 0);
    rr(g, 48, y, W - 96, boxH, 24); g.fillStyle = C.list; g.fill();
    let ry = y + 10;
    rows.forEach((it, i) => {
      const mid = ry + rh / 2;
      g.textBaseline = "middle";
      let right = W - 72;
      const priced = !it.t && !it.po && it.a > 0;
      if (it.t) { g.font = font(800, 32); g.fillStyle = C.price; g.textAlign = "right"; g.fillText(saleLineText(it).split(": ").pop(), right, mid); g.textAlign = "left"; right -= g.measureText(saleLineText(it).split(": ").pop()).width + 20; }
      else if (priced) {
        const pct = Math.round((1 - it.p / it.a) * 100);
        if (pct > 0) { g.font = font(800, 26); const pt = `${pct}% off`, pw2 = g.measureText(pt).width + 26; rr(g, right - pw2, mid - 20, pw2, 40, 20); g.fillStyle = C.pillBg; g.fill(); g.fillStyle = C.pillInk; g.fillText(pt, right - pw2 + 13, mid + 1); right -= pw2 + 14; }
        g.font = font(800, 36); g.fillStyle = C.price; g.textAlign = "right"; g.fillText(rupee(it.p), right, mid); right -= g.measureText(rupee(it.p)).width + 14;
        g.font = font(500, 28); g.fillStyle = C.muted; const st = rupee(it.a); g.fillText(st, right, mid); const sw = g.measureText(st).width; g.fillRect(right - sw, mid, sw, 2); right -= sw + 20; g.textAlign = "left";
      }
      const name = o.category === "bus" ? (it.k ? `🚗 ${it.cm || it.n}` : `${it.f} → ${it.t}`) : it.n;
      g.font = font(600, 32); g.fillStyle = C.ink; g.fillText(fit(g, name, right - 72), 72, o.category === "bus" ? mid - 16 : mid);
      if (o.category === "bus") { g.font = font(500, 26); g.fillStyle = C.muted; g.fillText(fit(g, it.k ? `${it.k === "self" ? "Self-drive" : "With driver"} · ${it.u || ""}` : `Leaves ${new Date(it.d).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" })} · ${it.wc ? "Whole car" : `${it.s} seats left`}`, right - 72), 72, mid + 22); }
      else if (it.q) { g.font = font(700, 24); g.fillStyle = C.warn; g.fillText(`${it.q} left`, 72, mid + 26); }
      if (i < rows.length - 1) { g.fillStyle = "rgba(0,0,0,.10)"; for (let x = 72; x < W - 72; x += 14) g.fillRect(x, ry + rh, 7, 2); }
      ry += rh;
    });
    if (items.length > rows.length) { g.font = font(700, 28); g.fillStyle = C.brand; g.fillText(`+${items.length - rows.length} more in the LastPick app`, 72, ry + 26); }
    y += boxH + 18;
  }
  // the quote the app shows, then when it ends
  const quote = quoteForOffer(o);
  if (quote && y + 90 + 112 <= H - 92 - 190) { g.font = font(700, 30); const qh = 74; rr(g, 48, y, W - 96, qh, 22); g.fillStyle = "#DDF3EE"; g.fill(); g.fillStyle = C.brand; g.font = "italic " + font(700, 30); g.textBaseline = "middle"; g.fillText(fit(g, `“ ${quote}`, W - 150), 72, y + qh / 2); y += qh + 16; }
  if (y + 112 <= H - 92 - 190) { // when it ends (also on the photo, top right); left out only when the item list is long
    rr(g, 48, y, W - 96, 96, 24); g.fillStyle = C.soft; g.fill();
    g.fillStyle = C.muted; g.font = font(600, 26); g.textBaseline = "top"; g.fillText(o.repeat ? "Repeat offer" : "Offer ends", 72, y + 14);
    g.fillStyle = C.ink; g.font = font(800, 36); g.fillText(fit(g, o.when.replace(/^[⏰🔁]\s*/u, ""), W - 150), 72, y + 46);
    y += 112;
  }
  // the shop
  const shopTop = Math.min(y, H - 92 - 190);
  rr(g, 48, shopTop, W - 96, 172, 28); g.fillStyle = "#fff"; g.shadowColor = "rgba(6,55,58,.10)"; g.shadowBlur = 24; g.fill(); g.shadowBlur = 0;
  rr(g, 72, shopTop + 30, 92, 92, 26); g.fillStyle = C.deep; g.fill(); g.fillStyle = "#fff"; g.font = font(800, 44); g.textAlign = "center"; g.textBaseline = "middle"; g.fillText((shop.name || "?")[0].toUpperCase(), 118, shopTop + 78); g.textAlign = "left";
  g.textBaseline = "top"; g.fillStyle = C.ink; g.font = font(800, 38);
  const nm = fit(g, shop.name, W - 300 - (shop.rating ? 130 : 0)); g.fillText(nm, 188, shopTop + 26);
  const nmW = g.measureText(nm).width;
  if (shop.rating) { g.font = font(800, 28); g.fillStyle = "#B45309"; g.fillText(`★ ${shop.rating.avg}`, 188 + nmW + 18, shopTop + 34); }
  g.fillStyle = C.ok; g.font = font(700, 28); g.fillText(fit(g, `✓ Verified partner${shop.city ? " · " + shop.city : ""}`, W - 300), 188, shopTop + 76);
  g.fillStyle = C.muted; g.font = font(500, 27); g.fillText(fit(g, `📍 ${[shop.area, shop.city].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(", ")}${shop.instagram ? "  ·  📷 Instagram" : ""}`, W - 300), 188, shopTop + 118);
  footer(g, shop.phoneHidden && shop.instagram ? "💬 Message the shop on Instagram · More offers on LastPick" : "📲 Call this shop from the LastPick app · Play Store");
  return out(c);
}

// pictures 2…: each item photo, full size, with its name and price as in the app's photo view
async function photoSlide(src, caption, n, total) {
  const img = await tryImg(src);
  if (!img) return null;
  const [c, g] = canvas();
  g.fillStyle = "#111"; g.fillRect(0, 0, W, H);
  // blurred fill behind, the whole photo in front (nothing cut off: prices may be written on it)
  g.save(); g.filter = "blur(28px) brightness(.55)"; cover(g, img, -40, -40, W + 80, H + 80); g.restore();
  const s = Math.min(W / img.width, (H - 200) / img.height), iw = img.width * s, ih = img.height * s;
  g.drawImage(img, (W - iw) / 2, (H - 200 - ih) / 2 + 20, iw, ih);
  await badge(g, 36, 36, 92);
  pill(g, `${n} / ${total}`, W - 36, 50, { bg: "rgba(0,0,0,.55)", ink: "#fff", px: 28, h: 58, right: true });
  g.fillStyle = "rgba(0,0,0,.72)"; g.fillRect(0, H - 200, W, 108);
  g.fillStyle = "#fff"; g.font = font(800, 40); g.textBaseline = "middle"; g.fillText(fit(g, caption, W - 96), 48, H - 146);
  footer(g, "📲 More local offers on the LastPick app · Play Store");
  return out(c);
}

// a rental listing (rooms, PG, shops for rent): its photo, rent and details, then its other photos
async function rentalSlides(d) {
  const l = d.listing, shop = d.shop, [c, g] = canvas();
  g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
  const HERO = 560, first = await tryImg(d.photos[0]);
  if (first) cover(g, first, 0, 0, W, HERO + 40); else { g.fillStyle = TINT.rentals[0]; g.fillRect(0, 0, W, HERO + 40); }
  await badge(g, 36, 36, 104);
  rr(g, 0, HERO, W, H - HERO + 40, 52); g.fillStyle = C.bg; g.fill();
  let y = HERO + 44;
  pill(g, "🏠 To let", 48, y, { bg: TINT.rentals[0], ink: TINT.rentals[1], px: 28, h: 52 });
  g.fillStyle = C.muted; g.font = font(600, 30); g.textBaseline = "middle"; g.fillText(fit(g, [l.area, l.city].filter(Boolean).join(", "), 700), 260, y + 27);
  y += 76;
  g.fillStyle = C.ink; g.font = font(800, 58); g.textBaseline = "top"; for (const t of wrap(g, rentalTitle(l), W - 96, 2)) { g.fillText(t, 48, y); y += 68; }
  g.fillStyle = C.price; g.font = font(800, 52); g.fillText(`${rupee(l.rent)}${l.kind === "work" && l.dayPass ? "" : " / month"}`, 48, y + 6); y += 80;
  g.fillStyle = C.muted; g.font = font(600, 30);
  for (const t of rentalFacts(l).slice(0, 3)) { g.fillText(fit(g, "• " + t, W - 96), 48, y); y += 44; }
  footer(g, `✓ Verified partner · ${shop.name} · Call from the LastPick app`);
  const slides = [out(c)];
  for (let i = 1; i < d.photos.length && slides.length < 10; i++) { const s = await photoSlide(d.photos[i], rentalTitle(l), i + 1, d.photos.length); if (s) slides.push(s); }
  return slides;
}
const rentalTitle = (l) => `${l.type || "Space"} for rent`;
const rentalFacts = (l) => [l.deposit ? `Deposit ${rupee(l.deposit)}` : "", l.furnishing ? `${l.furnishing[0].toUpperCase()}${l.furnishing.slice(1)} furnished`.replace("Unfurnished furnished", "Unfurnished").replace("Semi furnished", "Semi-furnished") : "",
  l.tenant ? `For ${l.tenant}` : "", l.size ? `${l.size} ${l.kind === "work" ? "seats / sq ft" : "sq ft"}` : "", l.minLease ? `Minimum ${l.minLease}` : "", l.availableFrom ? `Available from ${l.availableFrom}` : ""].filter(Boolean);

// Is there a LastPick Instagram page for this shop? (for the switch on the post screen)
export async function instagramStatus(category) { try { return await api.ownerIg(category); } catch { return { available: false }; } }

// After a successful post: make the pictures and send them. Quiet: returns a short result, never throws.
export async function shareToInstagram(source, id, { config } = {}) {
  try {
    const d = await api.ownerIgItem(source, id);
    let slides, lines, title;
    if (source === "rental") { slides = await rentalSlides(d); lines = rentalFacts(d.listing); title = rentalTitle(d.listing); }
    else {
      slides = [await offerSlide(d, config)];
      const items = d.offer.items || [];
      const photos = d.itemPhotos.map((src, i) => (src ? { src, it: items[i] } : null)).filter(Boolean);
      for (let i = 0; i < photos.length && slides.length < 10; i++) {
        const { src, it } = photos[i];
        const s = await photoSlide(src, it.po || it.t ? it.n + (it.t ? ` · ${saleLineText(it).split(": ").pop()}` : "") : `${it.n} · ${rupee(it.a)} → ${rupee(it.p)}`, i + 2, photos.length + 1);
        if (s) slides.push(s);
      }
      lines = itemLines(d.offer);
    }
    for (let i = 0; i < slides.length; i++) await api.ownerIgSlide(source, id, i, slides.length, slides[i]);
    const r = await api.ownerIgDone(source, id, { lines, title });
    return { ok: true, status: r.status };
  } catch (e) { return { ok: false, error: e?.message || "" }; }
}

// for the admin preview and tests: the pictures only
export async function makeSlides(d, config) { return d.listing ? rentalSlides(d) : [await offerSlide(d, config)]; }
