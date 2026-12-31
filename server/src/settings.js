// Admin switches stored in app_settings. Not cached in memory: the customer, partner and admin servers are
// separate processes, and a switch must take effect everywhere at once (it's one tiny primary-key read).
import { one, q } from "./db.js";
import { GOOGLE_CLIENT_ID } from "./config.js";

export async function getSetting(key, fallback = null) {
  const row = await one("SELECT value FROM app_settings WHERE key = $1", [key]);
  return row ? row.value : fallback;
}
export async function setSetting(key, value, by) {
  await q(`INSERT INTO app_settings (key, value, updated_by) VALUES ($1, $2, $3)
           ON CONFLICT (key) DO UPDATE SET value = $2, updated_by = $3, updated_at = now()`, [key, JSON.stringify(value), by]);
}


// ---- One device at a time for customers. On unless an admin switches it off. ----
// (Partner and admin logins are always one device at a time.)
export const singleDeviceOn = async () => (await getSetting("single_device", true)) !== false;

// ---- Maps (OpenStreetMap) ----
// The map pictures and the address lookup (Nominatim) come from OpenStreetMap's free servers. If they are slow or
// down, an admin switches this off: the apps then show lists instead of maps and partners type their address.
export const mapsOn = async () => (await getSetting("maps_on", true)) !== false;

// ---- My photos and offer videos (Dec 2026) ----
// Off until an admin switches them on (Admin → Settings). The apps read both from /api/config, so turning one on
// needs no new app build. Off: the screens are hidden and the server refuses saved photos / videos in new posts;
// photos already saved stay (and keep being kept by the clean-up), offers already posted with a video keep it.
export const myPhotosOn = async () => (await getSetting("my_photos", false)) === true;
export const offerVideosOn = async () => (await getSetting("offer_videos", false)) === true;

// ---- Partner app on Google Play ----
// Registration from the Partner Play Store app (the website always allows it). On unless an admin switches it off.
export const partnerAppSignupOn = async () => (await getSetting("partner_app_signup", true)) !== false;
// Google Play Billing inside the apps. Off until the Google payments profile (BillDesk) is approved: the apps then
// show no prices or buy buttons at all, and partners pay on the website (Razorpay). The billing code stays in place.
export const playBillingOn = async () => (await getSetting("play_billing", false)) === true;

// Customer sign-in (30 Dec 2026): the super admin's switch in Admin → Settings. ON (the default) = as before, customers
// sign up and log in. OFF = customers use the app with no account: offers, prices, photos, the map and the shop's number;
// what needs an account (reviews, reports, saved contacts, sharing their number) isn't offered to them.
export async function customerLoginOn() { return (await getSetting("customer_login", true)) !== false; }
// Sign in with Google: the web client ID (…apps.googleusercontent.com), pasted in Admin → Settings; "" = not set up
export async function googleClientId() { const v = String((await getSetting("google_client_id", "")) || ""); return v || GOOGLE_CLIENT_ID; }
// Categories the admin switched off (31 Dec 2026): hidden from customers, and partners can't post in them
export async function categoriesOff() { const l = await getSetting("categories_off", []); return Array.isArray(l) ? l : []; }
// Hyderabad areas the team added in Admin (on top of the list in hydareas.js)
export async function hydAreasExtra() { const l = await getSetting("hyd_areas_extra", []); return Array.isArray(l) ? l : []; }
