// Shared helpers and app rules (kept in sync with web/src/lib/config.js).
export class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
export const bad = (m) => new HttpError(400, m, "invalid-argument");
export const unauth = (m = "Please log in") => new HttpError(401, m, "unauthenticated");
export const denied = (m) => new HttpError(403, m, "permission-denied");
export const notFound = (m) => new HttpError(404, m, "not-found");
export const precondition = (m) => new HttpError(409, m, "failed-precondition");
export const tooMany = (m = "Too many requests. Please try again later.") => new HttpError(429, m, "resource-exhausted");

export const DAY = 86400000;
// No free period at sign-up (customers are free anyway).
export const TRIAL_DAYS = 0;
export const POSTS_PER_DAY = 3;
// Every category (Dec 2026): 3 posts a day between 4 AM and 11 PM. Bus tickets and hotels: up to 6 routes / items an offer.
export const BUS_POSTS_PER_DAY = 3, BUS_MAX_ROUTES = 6, STAY_MAX_ITEMS = 10, PETS_MAX_ITEMS = 10, MAX_ITEMS = 10; // items an offer: 6 (Pet care 3)
// Photo-only items: in every category that takes photos, up to 2 of an offer's items may be just a photo (a menu card,
// price list or product photo) with no prices; an offer can be only photos.
// 31 Dec 2026 (Instagram-style posts): a post is up to 10 photos or videos, swiped side by side; prices on the photos
export const PHOTO_ONLY_MAX = 10;
// Dec 2026: hotels and travel keep 3 posts a day (POSTS_PER_DAY); every other category posts 10 a day, 1 photo or video each
export const SHOP_POSTS_PER_DAY = 10;
export const ADS_POSTS_PER_DAY = SHOP_POSTS_PER_DAY; // Other discounts: like every shop
// 31 Dec 2026: every category 10 posts a day (Travel and Hotels too); posts reset at 12 midnight India time
export const postsPerDay = () => SHOP_POSTS_PER_DAY;
// one photo or video a post, except hotels (rooms keep up to 6)
export const onePhotoPost = () => false; // 31 Dec 2026: every post can hold up to 10 photos or videos
// Every offer must be completed within 24 hours: LastPick is only for same-day offers and discounts.
export const MAX_OFFER_MS = DAY;
export const CONSENT_VERSION = "2026-12-18";
// Terms versions still accepted: the newest, plus the one inside Play Store apps that haven't updated yet (an old app
// shows its own Terms and could otherwise never get past the "accept" screen). Remove old ones once every phone has updated.
export const CONSENT_ACCEPTED = [CONSENT_VERSION, "2026-11-22"];
export const PLANS = ["customer", "owner"];
export const STATUSES = ["pending", "verified", "rejected", "suspended"];
// How long things are kept (DPDP Rules 2025: logs of number exchange for 1 year).
export const RETENTION = { endedOfferVisibleDays: 0, archiveDays: 30, leadsDays: 365, contactsDays: 30, reportsDays: 365, auditDays: 365, closedGrievanceDays: 730 };
export const GRIEVANCE_TYPES = ["Offer or business", "My account or data (privacy)", "A review", "Payments or plans", "Something else"];

// ---- Working hours (India time). Outside them only ALWAYS_OPEN categories are shown and can be contacted.
// 30 Dec 2026: open 24×7, every day of the year. Partners post any time, offers are shown day and night, and an offer
// either has a timer (up to 24 hours ahead) or no end time at all (ALWAYS_ON_DAYS below). Travel always has its times.
// (Before: shown and posted 4 AM – 11 PM, ending by 11 PM. OPEN_HOUR / CLOSE_HOUR / POST_* can still set hours.)
export const BUSINESS_HOURS = { open: Number(process.env.OPEN_HOUR ?? 0), close: Number(process.env.CLOSE_HOUR ?? 24) };
export const POSTING_HOURS = { from: Number(process.env.POST_FROM_HOUR ?? 0), till: Number(process.env.POST_TILL_HOUR ?? 24) };
// An offer with no end time stays this many days, then needs the shop's "still on" (asked after ALWAYS_ON_REMIND_DAYS).
export const ALWAYS_ON_DAYS = 37, ALWAYS_ON_REMIND_DAYS = 30;
export const OPEN_ALL_DAY = () => BUSINESS_HOURS.open <= 0 && BUSINESS_HOURS.close >= 24;
// no 24×7 categories: every offer ends by 11 PM (23 Dec 2026: Food, Hotels and Travel 24×7 tried, then dropped;
// at night customers see repeat offers with "Starts again tomorrow")
export const ALWAYS_OPEN = [];
export const istHour = (now = Date.now()) => new Date(now + 5.5 * 3600000).getUTCHours();
export const isNight = (now = Date.now()) => { const h = istHour(now); return h < BUSINESS_HOURS.open || h >= BUSINESS_HOURS.close; };

// midnight today in India (UTC+05:30)
const IST = 5.5 * 3600000;
export const startOfDayIST = (now = Date.now()) => Math.floor((now + IST) / DAY) * DAY - IST;
// hotels and local ads run 24×7
export const runs24x7 = (category) => ALWAYS_OPEN.includes(category);
// "Haircut slots, 40% off" with prices 400 -> 80 becomes "Haircut slots, 80% off"
export function fixTitlePercent(title, pct) {
  if (!(pct > 0)) return title;
  return title.replace(/\b\d{1,3}(\.\d+)?\s*%\s*(off|discount)?/i, (m, _d, word) => `${pct}%${word ? " " + word : ""}`);
}
export const postingOpen = (now = Date.now()) => { const d = new Date(now + IST); const h = d.getUTCHours() + d.getUTCMinutes() / 60; return h >= POSTING_HOURS.from && h < POSTING_HOURS.till; };
// latest end time for an offer posted today: 11 PM, or 12 midnight for hotels
// An offer can repeat for up to this many days as one post (20 Dec 2026)
// Repeat an offer for 7 or 15 days (Dec 2026); when it ends the partner is asked whether to repeat it again
export const REPEAT_MAX_DAYS = 15;
export const REPEAT_CHOICES = [7, 15];
export const closingTimeIST = (category, now = Date.now()) => startOfDayIST(now) + (ALWAYS_OPEN.includes(category) ? DAY : BUSINESS_HOURS.close * 3600000);
// the latest an offer posted now may end: 24×7 categories up to 24 hours from now (on the half hour), others 11 PM today
// open all day (Dec 2026): a timer can be set up to 24 hours ahead, past midnight
export const latestEndIST = (category, now = Date.now()) => (ALWAYS_OPEN.includes(category) || OPEN_ALL_DAY() ? Math.floor((now + DAY) / 1800000) * 1800000 : closingTimeIST(category, now));

export const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
export const ms = (d) => (d == null ? null : new Date(d).getTime());
export const num = (v) => (v == null ? null : Number(v));
// Personal data is masked in the admin panel; showing it in full is a separate, logged request.
export const maskPhone = (p) => { const d = String(p || "").replace(/\D/g, "").slice(-10); return d.length === 10 ? `+91 ${d.slice(0, 2)}•••••${d.slice(-3)}` : (p ? "•••" : ""); };
export const maskEmail = (e) => { const [u, dom] = String(e || "").split("@"); return dom ? `${u.slice(0, 2)}•••@${dom}` : (e ? "•••" : ""); };
export const cityKey = (name) => String(name || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const isUuid = (v) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function needUuid(v, what = "item") { if (!isUuid(v)) throw notFound(`${what[0].toUpperCase() + what.slice(1)} not found`); return v; }

// Phone numbers, links and e-mails are not allowed in reviews and replies (contact stays inside the number exchange).
export const hasContactInfo = (t) => /[6-9]\d{9}/.test(String(t).replace(/[\s().+-]/g, "")) || /https?:\/\/|www\.|\S+@\S+\.\S+/i.test(t);
export const firstName = (n) => String(n || "Customer").trim().split(/\s+/)[0].slice(0, 30) || "Customer";
export const isDataImage = (v, max) => typeof v === "string" && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length <= max;

// Indian numbers only. Mobile: 10 digits starting 6-9. Landline: 0 + STD code + number.
export function indianPhone(p) {
  let d = String(p || "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0") && /^[6-9]/.test(d[1])) d = d.slice(1);
  if (/^[6-9]\d{9}$/.test(d)) return "+91" + d;
  if (/^0[1-9]\d{9}$/.test(d)) return "+91" + d.slice(1);
  return null;
}
// A mobile number for an account: must be a real-looking Indian mobile (10 digits starting 6-9), not an obvious fake
// like 9999999999, 9000000000 or 9876543210. (Without an SMS code we can't prove ownership; this catches typos/fakes.)
export function mobileProblem(p) {
  // only digits, spaces, dashes, brackets and a leading +91 are allowed (no letters or other symbols)
  if (!/^\s*(\+?91[\s-]*)?[\d\s()-]+$/.test(String(p || ""))) return "A mobile number can only have digits (no letters or symbols)";
  const n = indianPhone(p);
  const d = n ? n.slice(3) : "";
  if (!/^[6-9]\d{9}$/.test(d)) return "Enter a valid 10-digit Indian mobile number (starting with 6, 7, 8 or 9)";
  const most = Math.max(...[..."0123456789"].map((x) => d.split(x).length - 1));
  const fake = most >= 7 // e.g. 9999999990
    || /(\d)\1{5}/.test(d) // six of the same digit in a row
    || /^(\d\d)\1{4}$/.test(d) // 9898989898
    || /^(\d{5})\1$/.test(d) // 9876598765
    || "01234567890123456789".includes(d) || "98765432109876543210".includes(d); // 6789012345, 9876543210
  if (fake) return "This doesn't look like a real mobile number. Please enter your own mobile number";
  return null;
}
export const normEmail = (e) => String(e || "").trim().toLowerCase();
export const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 120;
