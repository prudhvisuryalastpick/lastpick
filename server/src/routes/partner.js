// Business partner side: business profile, posting and ending offers, leads, reviews of my business.
import { notify } from "../notify.js";
import { needUser } from "../auth.js";
import { clearCache } from "../cache.js";
import { districtOfTown } from "../districts.js";
import { HYD_DISTRICTS, hydAreaOf } from "../hydareas.js";
import { many, one, q, tx } from "../db.js";
import { freeMode, planActive } from "../plans.js";
import { categoriesOff, getSetting, hydAreasExtra, myPhotosOn, offerVideosOn, partnerAppSignupOn } from "../settings.js";
import { limit } from "../ratelimit.js";
import { olderHistoryCsv } from "../history.js";
import { CHANGE_FIELDS, audit, mapBusiness, mapChangeRequest, mapOffer, mapReview, needConsent, offerSelect, socialLink } from "../shared.js";
import {
  ALWAYS_ON_DAYS, POSTING_HOURS, REPEAT_MAX_DAYS, REPEAT_CHOICES, latestEndIST, fixTitlePercent, postingOpen, runs24x7, MAX_OFFER_MS, POSTS_PER_DAY, BUS_MAX_ROUTES, STAY_MAX_ITEMS, PETS_MAX_ITEMS, MAX_ITEMS, PHOTO_ONLY_MAX, postsPerDay, onePhotoPost, bad, cityKey, denied, hasContactInfo, indianPhone, isDataImage, ms, needUuid, notFound, precondition, startOfDayIST, str,
} from "../util.js";
import { locateShop } from "../geocode.js";
import { R2_ON, deleteFile, newKey, objectSize, offerPhotoUrl, saveFile, uploadUrl } from "../storage.js";
import { offerPhotoInUse } from "../userfiles.js";

// LastPick runs only in these states for now (Dec 2026). The list is a setting ("served_states"); an empty list
// means all of India. Telangana pincodes start 50, Andhra Pradesh 51–53.
export const SERVED_STATES = ["Andhra Pradesh", "Telangana"];
const PIN_PREFIX = { "andhra pradesh": /^5[1-3]/, telangana: /^50/ };
export const servedStatesNow = async () => { const v = await getSetting("served_states", SERVED_STATES); return Array.isArray(v) ? v : SERVED_STATES; };
export function servedPlace(state, pincode, states = SERVED_STATES) {
  if (!states.length) return true;
  const st = String(state || "").trim().toLowerCase();
  const pin = String(pincode || "");
  const ok = states.find((x) => x.toLowerCase() === st);
  if (!ok) return false;
  return !PIN_PREFIX[st] || PIN_PREFIX[st].test(pin);
}

// item photos: one photo per item, up to 6 an offer (Other discounts: one photo an offer); not for bus tickets or rentals
// Dec 2026: every category can add item photos except bus tickets (rentals have their own photos and video)
const OFFER_PHOTO_CATEGORIES = (cat) => cat !== "rentals"; // Travel posts photos and videos too (31 Dec 2026)
const OFFER_PHOTOS_MAX = 10; // 31 Dec 2026: up to 10 photos or videos a post
export const PETS_PHOTOS_MAX = 10;
export const ADS_PHOTOS_MAX = 10; // Other discounts: a photo for each item, up to 6 (as before 9 Dec; the 11 Dec "one photo" rule is undone)
const OFFER_PHOTO_MAX = { card: 60000, full: 170000 }; // data URL length: about 45 KB and 125 KB

// sale line types for shops (fashion, appliances). fixed = the discount the type itself means.
const SALE_TYPES = { flat: {}, upto: {}, b1g1: { fixed: 50 }, b2g1: { fixed: 33 }, exchange: {}, emi: {} };

// Keep in sync with CATEGORIES in web/src/lib/config.js. A business posts offers ONLY in the categories it
// registered (a bakery posts only bakery offers). Job openings ("jobs") are no longer allowed.
// Keep in sync with CATEGORIES in web/src/lib/config.js (and migration 010).
// Food is meals only: sweets, cakes and ice cream are posted under Bakery or Ice cream
const MEAT_WORDS = /\b(chicken|mutton|lamb|goat|fish|prawns?|shrimps?|crabs?|eggs?|omelett?e|keema|meat|beef|pork|seafood|mandi|kebabs?|kababs?|shawarma)\b/i;
// Pet care is for services and products only: offers that look like selling animals are refused
const SELLING_PETS = /\b(puppies|kittens|(puppy|kitten|pups?|dogs?|cats?)\s+(for sale|available)|for sale|for adoption)\b/i;
const NOT_FOOD = /\b(sweets|mithai|cakes?|pastr(y|ies)|ice[ -]?creams?|kulfi|laddus?|jalebis?|gulab jamuns?)\b/i;
const REVIEW_BAIT = /\b(reviews?|ratings?|rate us|5[ -]?stars?|five[ -]?stars?|google review)\b/i;
const istDay = (d) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const HALF_HOUR = 30 * 60000; // every time a partner picks is on :00 or :30 (India is UTC+5:30, so the same marks)
export const CATEGORY_IDS = ["food", "bakery", "icecream", "stay", "beauty", "makeup", "photography", "fashion", "appliances", "bus", "rentals", "ads"]; // 11 Dec 2026: Other discounts (ads) is back in place of Pet care
const DAY = 86400000; // everything posted ends the same day (before midnight, India time)
// Gym and Other (Nov 2026) and Pet care (Dec 2026) were removed: old records with an unknown category show as Other discounts ("ads").
export const normCategory = (c) => (CATEGORY_IDS.includes(c) ? c : "ads");
const MAX_CATEGORIES = 3;

async function myBusiness(uid) {
  const b = await one(`SELECT b.*, c.phone, c.whatsapp FROM businesses b LEFT JOIN business_contacts c ON c.business_id = b.id WHERE b.id = $1`, [uid]);
  return mapBusiness(b);
}

const MY_ITEMS_MAX = 50;
// item names and quantities: one line, no ";" or ">" (the one-line History record is "Kaju katli 400>200; Samosa 60>40")
const cleanItemName = (v, max = 40) => str(v ?? "", max).replace(/[;>]+/g, " ").replace(/\s+/g, " ").trim();
// My items are kept per category (a partner who changes category, or a bus route, must not show up elsewhere)
async function saveMyItems(ownerId, names, category) {
  if (!category || category === "bus") return; // bus offers are routes, not items
  const n = (await one("SELECT count(*)::int AS n FROM partner_items WHERE owner_id = $1 AND category = $2", [ownerId, category])).n;
  const room = Math.max(0, MY_ITEMS_MAX - n);
  for (const name of [...new Set(names.filter((x) => x.length >= 2))].slice(0, room)) {
    await q("INSERT INTO partner_items (owner_id, category, name) VALUES ($1, $2, $3) ON CONFLICT (owner_id, category, lower(name)) DO NOTHING", [ownerId, category, name]);
  }
}

// the partner's registered (main) category; My items belong to it
const myCategory = async (id) => (await one("SELECT category FROM businesses WHERE id = $1", [id]))?.category || "";

// Travel cars without a fixed route: what the price is for
export const CAR_UNITS = { hire: ["per day", "per km", "per trip", "8 hrs / 80 km", "airport drop"], self: ["per day", "per 12 hours", "per week"] };

// The checks every offer goes through, when it is posted and when it is edited (same rules, same messages).
// edit: the offer being edited (its category stays; a repeat offer keeps its days and daily start time).
// An offer video, as kept in the item: { k: "up", u: <this partner's clip>, s: seconds } or { k: "yt" | "ig", id }.
// null when it isn't a video LastPick can play.
export const VIDEO_MAX_SECONDS = 15, VIDEO_MAX_BYTES = 6 * 1024 * 1024;
// shops the LastPick team adds (31 Dec 2026): clips up to 45 seconds
export const TEAM_VIDEO_MAX_SECONDS = 45, TEAM_VIDEO_MAX_BYTES = 14 * 1024 * 1024;
export function cleanVideo(u, vd, maxSec = VIDEO_MAX_SECONDS) {
  if (!vd || typeof vd !== "object") return null;
  if (vd.k === "up") {
    const ref = String(vd.u || "");
    if (!new RegExp(`^(r2|db):offers/${u.id}/video-[a-z0-9]+-[0-9a-f]+\\.(mp4|webm)$`).test(ref)) return null;
    const sec = Math.round(Number(vd.s) || 0);
    return { k: "up", u: ref, s: Math.min(Math.max(sec, 1), maxSec) };
  }
  if (vd.k === "yt" && /^[A-Za-z0-9_-]{11}$/.test(String(vd.id || ""))) return { k: "yt", id: vd.id };
  if (vd.k === "ig" && /^[A-Za-z0-9_-]{5,40}$/.test(String(vd.id || ""))) return { k: "ig", id: vd.id };
  return null;
}

async function checkOffer(u, b, d, edit = null) {
  let title = str(d.title, 60); // the app allows 60 letters
  // An offer is a list of items: name, actual price, offer price (up to 6; Pet care 3). The offer's own price is its best deal.
  // ";" and ">" are taken out of item names: the one-line History record is "Kaju katli 400>200; Samosa 60>40"
  const items = Array.isArray(d.items) ? d.items.map((x) => {
    // shop sale lines (fashion, appliances): what is on sale, type of offer, discount %, brands. Kept with an
    // actual/offer pair of 100 → (100 − discount) so the % and the History line work like every other offer.
    if (x?.t && SALE_TYPES[x.t]) {
      const t = x.t, pct = SALE_TYPES[t].fixed ?? Math.round(Number(x?.d));
      const it = { n: cleanItemName(x?.n ?? x?.name), t, d: pct, a: 100, p: 100 - pct };
      const brands = cleanItemName(x?.b ?? "", 120);
      if (brands) it.b = brands;
      if (!(pct >= 1 && pct <= 95)) it.p = NaN; // caught below: "enter the discount"
      return it;
    }
    // photo-only item (po): a name and a photo, no prices (checked below: allowed categories, at most 2, photo needed)
    const it = x?.po === true || x?.photoOnly === true ? { n: cleanItemName(x?.n ?? x?.name), po: true }
      : { n: cleanItemName(x?.n ?? x?.name), a: Number(x?.a ?? x?.actual), p: Number(x?.p ?? x?.price) };
    const qty = cleanItemName(x?.q ?? x?.qty ?? "", 30); // optional: "10 plates", "3 rooms", "100 bags"
    if (qty) it.q = qty;
    if (x?.ph && (x.ph.card || x.ph.c)) it.ph = { c: x.ph.card ?? x.ph.c, f: x.ph.full ?? x.ph.f }; // checked below
    if (it.ph && x?.vd && typeof x.vd === "object") it.vd = x.vd; // a video: checked below (its poster is the photo)
    return it;
  }) : [];
  // Bus tickets: routes instead of items (up to 6): from, to, departure (today or within 24 hours), seats left, prices.
  // Each is kept as an item too ("Hyderabad to Vijayawada 10:30 PM", actual, offer) so the one-line History works the same.
  let busEnds = 0;
  if (Array.isArray(d.routes) && d.routes.length) {
    if (d.routes.length > BUS_MAX_ROUTES) throw bad(`Add up to ${BUS_MAX_ROUTES} routes`);
    items.length = 0;
    for (const x of d.routes) {
      // Travel also has car trips on a route (20 Dec 2026): v = "car", the car (model or type), and seats or the whole car
      const car = x?.v === "car" ? cleanItemName(x?.car ?? x?.cm, 40) : "";
      const whole = !!car && x?.whole === true;
      const f = cleanItemName(x?.from ?? x?.f, 40), t = cleanItemName(x?.to ?? x?.t, 40), dep = Number(x?.departs ?? x?.d), seats = whole ? 1 : Math.round(Number(x?.seats ?? x?.s));
      const a = Number(x?.a ?? x?.actual), pr = Number(x?.p ?? x?.price);
      if (f.length < 2 || t.length < 2) throw bad("Give every route a From and To");
      if (dep % HALF_HOUR) throw bad(`${f} to ${t}: pick a departure time on the hour or half hour`);
      if (x?.v === "car" && car.length < 2) throw bad(`${f} to ${t}: which car? (for example Swift Dzire, Innova)`);
      if (!(dep > Date.now() + 5 * 60000) || dep > latestEndIST("bus")) throw bad(`${f} to ${t}: the ${car ? "car" : "bus"} must leave within the next 24 hours`);
      if (!(seats >= 1 && seats <= (car ? 20 : 99))) throw bad(`${f} to ${t}: enter seats left (1 to ${car ? 20 : 99})`);
      const when = new Date(dep).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).toUpperCase();
      items.push({ n: cleanItemName(`${f} to ${t} ${when}${car ? ` (${car})` : ""}`, 60), a, p: pr, f, t, d: dep, s: seats, ...(car ? { v: "car", cm: car, ...(whole ? { wc: true } : {}) } : {}) });
      busEnds = Math.max(busEnds, dep);
    }
    d.endsAt = busEnds; // the offer lasts until its last bus leaves
  }
  // Travel: cars with a driver or self-drive, no fixed route (20 Dec 2026): car, price for (per day, per km, ...), prices
  let carOffer = false;
  if (Array.isArray(d.cars) && d.cars.length) {
    if (busEnds) throw bad("Post routes and cars for hire as separate offers");
    if (d.cars.length > MAX_ITEMS) throw bad(`Add up to ${MAX_ITEMS} cars`);
    items.length = 0;
    for (const x of d.cars) {
      const k = x?.k === "self" ? "self" : "hire";
      const m = cleanItemName(x?.m ?? x?.car, 40), u = CAR_UNITS[k].includes(x?.u) ? x.u : null, nt = cleanItemName(x?.note ?? x?.nt ?? "", 60);
      if (m.length < 2) throw bad("Give every car a name (for example Swift Dzire, Innova Crysta)");
      if (!u) throw bad(`${m}: pick what the price is for (${CAR_UNITS[k].join(", ")})`);
      items.push({ n: cleanItemName(`${m} ${k === "self" ? "self-drive" : "with driver"} ${u}`, 60), a: Number(x?.a), p: Number(x?.p), k, cm: m, u, ...(nt ? { nt } : {}) });
    }
    carOffer = true;
  }
  // an older app may still send one price pair without items: it becomes a single item named after the offer
  if (!items.length && Number(d.origPrice) > 0) items.push({ n: title.replace(/[;>]+/g, " ").slice(0, 60), a: Number(d.origPrice), p: Number(d.price) });
  if (items.length > MAX_ITEMS) throw bad(`Add up to ${MAX_ITEMS} items an offer`);
  if (d.category === "stay" && items.length > STAY_MAX_ITEMS) throw bad(`Hotels: add up to ${STAY_MAX_ITEMS} rooms an offer`);
  if (d.category === "pets" && items.length > PETS_MAX_ITEMS) throw bad(`Pet care: add up to ${PETS_MAX_ITEMS} items an offer`);
  const photoOnly = items.filter((it) => it.po);
  if (photoOnly.length) {
    const cat0 = normCategory(d.category || b.categories?.[0] || b.category || "ads");
    if (!OFFER_PHOTO_CATEGORIES(cat0)) throw bad("Every item needs an actual price and an offer price");
    if (photoOnly.length > PHOTO_ONLY_MAX) throw bad(`Up to ${PHOTO_ONLY_MAX} items can be photo only (no price). Add prices to the others.`);
    const noPic = photoOnly.find((it) => !it.ph);
    if (noPic) throw bad(`${noPic.n || "An item"}: add a photo, or enter its prices`);
  }
  for (const it of items) {
    if (it.n.length < 2) throw bad("Give every item a name");
    if (it.po) continue;
    if (it.t && !(it.p >= 0)) throw bad(`${it.n}: enter the discount (1 to 95%)`);
    if (!(it.a > 0) || !(it.p >= 0) || !(it.p < it.a) || it.a > 1e9) throw bad(`${it.n}: the offer price must be lower than the actual price`);
  }
  const best = items.filter((it) => !it.po).reduce((m, it) => (!m || 1 - it.p / it.a > 1 - m.p / m.a ? it : m), null);
  // an offer of photo-only items has no prices at all (0 and 0; customers see "Call for price")
  const allPhoto = items.length > 0 && photoOnly.length === items.length;
  const origPrice = best ? best.a : allPhoto ? 0 : Number(d.origPrice), price = best ? best.p : allPhoto ? 0 : Number(d.price);
  // every end time is on the hour or half hour, and nothing runs past today (12 midnight; most shops 11 PM).
  // An older app may send a length of time ("6 hours"): it is rounded up to the half hour and kept within today.
  let endsAt = Number(d.endsAt);
  if (title.length < 3) throw bad("Title is too short");
  // no offers that trade a discount for a review or rating (on LastPick, Google Maps or anywhere else: Google bans it)
  const said = [title, str(d.description, 1000), ...items.map((it) => `${it.n || ""} ${it.b || ""}`)].join(" ");
  if (REVIEW_BAIT.test(said)) throw bad("Offers can't ask for reviews or ratings (on LastPick, Google or anywhere else) in return for a discount or gift. Remove that and post again.");
  const allowed = b.categories?.length ? b.categories : [b.category || "ads"];
  // job openings (hiring) are not offered any more
  if (d.category === "jobs") throw bad("Job openings can't be posted on LastPick any more. Post an offer in your category.");
  const category = edit ? edit.category : d.category ? normCategory(d.category) : allowed[0];
  // switched off by the admin (31 Dec 2026): no new posts; live offers can still be edited or ended
  if (!edit && (await categoriesOff()).includes(category)) throw bad("Offers in this category are paused right now. Please check again later.");
  // Food offers say Veg or Non-veg (customers see the mark; the picture comes from the matching set)
  const foodType = category === "food" ? (["veg", "nonveg"].includes(d.foodType) ? d.foodType : null) : null;
  if (category === "food" && !foodType) throw bad("Choose Veg or Non-veg for this food offer");
  if (foodType === "veg" && MEAT_WORDS.test([title, ...items.map((it) => it.n || "")].join(" ")))
    throw bad("This looks non-veg (chicken, mutton, fish, prawns or egg). Choose Non-veg, or remove those items.");
  if (category === "pets" && SELLING_PETS.test([title, d.description || "", ...items.map((it) => it.n || "")].join(" ")))
    throw bad("Selling dogs, cats or any animal is not allowed on LastPick. Post only pet services and products. Posting animals for sale can lead to your account being closed.");
  if (category === "food" && NOT_FOOD.test([title, ...items.map((it) => it.n || "")].join(" "))) throw bad("Sweets, cakes and ice cream aren't posted under Food. Post them under Bakery or Ice cream.");
  const hiring = false;
  // a business posts only in its registered category
  if (!allowed.includes(category)) throw denied("Your business can post only in its registered category.");
  if (category === "bus" && !busEnds && !carOffer && !allPhoto) throw bad("Add a photo or video of your offer");
  if (category !== "bus" && (busEnds || carOffer)) throw bad("Routes and cars are only for Travel offers");
  // Every category: post 4 AM to 11 PM, ends by 11 PM the same day.
  const allDay = runs24x7(category);
  // Other discounts (was Local ads, one ad per plan): since Dec 2026 they post like every shop, 3 a day.
  const adPlan = null;
  // Dec 2026: salons are closed on Tuesday (India time): no new salon posts that day
  if (!edit && category === "beauty" && new Date(Date.now() + 5.5 * 3600000).getUTCDay() === 2) throw precondition("Salons are closed on Tuesday. Please post again tomorrow.");
  if (!edit && !postingOpen()) throw precondition(`Posting is open from ${POSTING_HOURS.from} AM to 11 PM (India time). Please post again at ${POSTING_HOURS.from} AM.`);
  if (hiring) {
    if (!(price > 0) || price > 1e7) throw bad("Enter the pay for this job");
  } else if (!allPhoto) {
    // offers and discounts only: the offer price must be lower than the normal price
    if (!(origPrice > 0) || !(price >= 0) || !(price < origPrice) || origPrice > 1e9) throw bad("Offer price must be lower than the normal price");
    // the % in the title is always the real discount, worked out from the prices
    title = fixTitlePercent(title, Math.round((1 - price / origPrice) * 100));
  }
  // optional: a festival tag (the partner's choice) and a later start time (goes live from the 5-minute timer)
  const festival = str(d.festival, 40) || null;
  // no scheduling: every offer goes live as soon as it is posted
  if (Number(d.startsAt) > 0) throw bad("Offers go live as soon as you post them. Remove the start time and post again.");
  const startsAt = 0;
  // No end time (30 Dec 2026): the offer stays until the shop ends it (kept ALWAYS_ON_DAYS at a time, see util.js).
  // Not for Travel: buses and trips leave at a set time. An edit keeps the offer's choice unless the partner changes it.
  const alwaysOn = edit ? (d.alwaysOn == null ? edit.always_on === true : d.alwaysOn === true) : d.alwaysOn === true;
  // routes leave at set times; a Travel photo or video offer (31 Dec 2026) can have a timer or no end time like any shop
  if (alwaysOn && (busEnds || carOffer)) throw bad("Bus routes leave at set times: they can't run without an end time");
  if (alwaysOn) endsAt = Date.now() + ALWAYS_ON_DAYS * 86400000;
  else if (adPlan) endsAt = adPlan.end.getTime(); // a local ad runs till the plan ends (11:59 PM on its last day)
  // editing a repeat offer that is waiting for its next day: its times stay as they are (only what it offers changes)
  else if (edit && edit.status === "scheduled") endsAt = new Date(edit.ends_at).getTime();
  else {
    // older hotel apps may still ask for up to 24 hours: their offer simply ends at today's closing time (11 PM)
    if (endsAt > 0) { endsAt = Math.ceil(endsAt / HALF_HOUR) * HALF_HOUR; if (allDay || category === "stay") endsAt = Math.min(endsAt, latestEndIST(category)); }
    if (!(endsAt > Date.now()) || endsAt > latestEndIST(category))
      throw bad(allDay || endsAt > Date.now() ? "Pick an end time within the next 24 hours, or post it with no end time" : "Pick an end time later than now");
  }
  // Item photos (Fashion, Home appliances, Local ads): each item may carry the two references from
  // POST /api/owner/offer-photo (or from a past offer, for "Post again"). They must be this partner's own files.
  // The offer card shows the first item's photo; without photos, the category picture as before.
  let photoThumb = null, photoRef = null;
  const mine = (ref) => typeof ref === "string" && new RegExp(`^(r2|db):offers/${u.id}/(card|full)-[a-z0-9]+-[0-9a-f]+\\.(webp|jpg)$`).test(ref);
  const withPhoto = items.filter((it) => it.ph);
  if (withPhoto.length) {
    if (!OFFER_PHOTO_CATEGORIES(category)) for (const it of withPhoto) delete it.ph; // other categories: no photos (ignored)
    else {
      if (withPhoto.length > OFFER_PHOTOS_MAX) throw bad(`Add up to ${OFFER_PHOTOS_MAX} photos`);
      if (onePhotoPost(category) && withPhoto.length > 1) throw bad("One photo or video a post. Post the next one as a new post (up to 10 posts a day).");
      if (category === "pets" && withPhoto.length > PETS_PHOTOS_MAX) throw bad(`Pet care: add up to ${PETS_PHOTOS_MAX} photos an offer`);
      if (category === "ads" && withPhoto.length > ADS_PHOTOS_MAX) throw bad(`Other discounts: add up to ${ADS_PHOTOS_MAX} photos an offer`);
      for (const it of withPhoto) if (!mine(it.ph.c) || !mine(it.ph.f)) throw bad(`${it.n}: that photo can't be used. Please add it again.`);
      // Videos (Dec 2026): an uploaded clip of this partner's, or a YouTube / Instagram link. New ones only while the
      // admin switch is on; an edit may keep the video the offer already has.
      const hadVideo = new Set((edit?.items || []).map((x) => (x?.vd ? JSON.stringify(cleanVideo(u, x.vd, b?.added_by ? TEAM_VIDEO_MAX_SECONDS : VIDEO_MAX_SECONDS)) : null)).filter(Boolean));
      let videosOn = null;
      for (const it of withPhoto) {
        if (!it.vd) continue;
        const v = cleanVideo(u, it.vd, b?.added_by ? TEAM_VIDEO_MAX_SECONDS : VIDEO_MAX_SECONDS);
        if (!v) throw bad(`${it.n}: that video can't be used. Please add it again.`);
        if (!hadVideo.has(JSON.stringify(v))) {
          if (videosOn == null) videosOn = await offerVideosOn();
          if (!videosOn) throw bad("Videos can't be added to offers right now. Use a photo instead.");
        }
        it.vd = v;
      }
      photoThumb = withPhoto[0].ph.c; photoRef = withPhoto[0].ph.f;
    }
  }
  const photo = null; // old in-database photos are no longer made
  // Repeat for up to REPEAT_MAX_DAYS days as one post: today as posted, then each next day from dailyStart (India
  // time; default: the time it was posted) to the same end time. Only today uses a post; the partner can end it any time.
  // editing keeps the offer's repeat days and daily start: only today's end time (and so the daily end) can move
  const repeatDays = edit ? Number(edit.repeat_days || 1) : d.repeatDays == null ? 1 : Number(d.repeatDays);
  // new posts repeat for 7 or 15 days only (Dec 2026); an edit keeps whatever the offer already had
  if (alwaysOn && repeatDays > 1) throw bad("An offer with no end time runs every day already: don't repeat it");
  if (!Number.isInteger(repeatDays) || repeatDays < 1 || repeatDays > REPEAT_MAX_DAYS || (!edit && repeatDays > 1 && !REPEAT_CHOICES.includes(repeatDays)))
    throw bad("Repeat an offer for 7 or 15 days");
  // bus seats and hotel rooms change every day: they post fresh each day (20 Dec 2026)
  if (repeatDays > 1 && (adPlan || ["rentals", "bus", "stay"].includes(category))) throw bad("Bus tickets and hotel rooms can't repeat: please post them fresh each day");
  const endMin = Math.round((endsAt - startOfDayIST(endsAt)) / 60000) || 24 * 60;
  let startMin = null;
  if (edit) {
    startMin = edit.daily_start_min ?? null;
    if (repeatDays > 1 && startMin != null && edit.status === "live" && startMin > endMin - 30) throw bad("Pick an end time at least 30 minutes after the daily start time of this repeat offer");
  } else if (repeatDays > 1) {
    // a repeat runs the same hours every day, so it must end by 12 midnight (24×7 offers that run past midnight don't repeat)
    if (endsAt > startOfDayIST() + 86400000) throw bad("A repeat offer must end by 12 midnight. Pick an earlier end time, or don't repeat it.");
    startMin = d.dailyStart == null ? Math.floor((Date.now() - startOfDayIST()) / 60000 / 30) * 30 : Number(d.dailyStart);
    const open = allDay ? 0 : POSTING_HOURS.from * 60;
    if (!Number.isInteger(startMin) || startMin < open || startMin > endMin - 30) throw bad(`Pick a daily start time from ${allDay ? "12 midnight" : `${POSTING_HOURS.from} AM`}, at least 30 minutes before the offer ends`);
  }

  return { title, items, category, endsAt, photoThumb, photoRef, hiring, price, origPrice, allPhoto, adPlan, foodType, festival, startsAt, repeatDays, startMin, endMin, photo, alwaysOn };
}

// A partner who may post or edit offers: verified, plan active, contact number and address filled in.
// An offer photo (two small pictures made on the phone), kept under the shop's own folder. Also used by Admin → Add
// shop, where the team adds photos for a shop it added (Dec 2026).
export async function saveOfferPhoto(ownerId, d) {
  const card = String(d.card || ""), full = String(d.full || "");
  for (const [x, max] of [[card, OFFER_PHOTO_MAX.card], [full, OFFER_PHOTO_MAX.full]])
    if (!/^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(x) || x.length > max) throw bad("That photo couldn't be used. Please pick it again.");
  await limit(ownerId, "offerPhoto", 40, 86400, "Too many photos today. Try again tomorrow.");
  const ext = (x) => (x.startsWith("data:image/webp") ? "webp" : "jpg");
  const cardRef = await saveFile(`offers/${ownerId}/` + newKey("card", ext(card)), card);
  const fullRef = await saveFile(`offers/${ownerId}/` + newKey("full", ext(full)), full);
  return { photo: { card: cardRef, full: fullRef }, cardUrl: offerPhotoUrl(cardRef), fullUrl: offerPhotoUrl(fullRef) };
}


// Posting an offer: the partner's own post, or the LastPick team's for a shop it added (Admin → Add shop, Dec 2026).
// Same checks and daily limit either way. by = the staff member, for the audit.
export async function postOffer(u, b, d, { by = null } = {}) {
  const { title, items, category, endsAt, photoThumb, photoRef, hiring, price, origPrice, allPhoto, adPlan, foodType, festival, startsAt, repeatDays, startMin, endMin, photo, alwaysOn } = await checkOffer(u, b, d);

  await limit(u.id, "offer", b.added_by ? 300 : 30, 86400);
  const result = await tx(async (c) => {
    // lock the business row so two posts at the same moment can't both slip under the daily limit
    await c.query("SELECT 1 FROM businesses WHERE id = $1 FOR UPDATE", [u.id]);
    // count today's ended offers too: they leave the live table within 5 minutes, and must still use up a post
    const today = (await c.query(
      `SELECT (SELECT count(*) FROM offers WHERE owner_id = $1 AND created_at >= $2 AND repeat_day = 1)
            + (SELECT count(*) FROM offer_archive WHERE owner_id = $1 AND created_at >= $2 AND repeat_day = 1) AS n`, [u.id, new Date(startOfDayIST())])).rows[0].n;
    const perDay = postsPerDay(category);
    if (adPlan && (await c.query("SELECT 1 FROM offers WHERE owner_id = $1 AND category = 'ads' AND status = 'live' AND ends_at > now()", [u.id])).rowCount)
      throw precondition("Your ad is already live. You can post a new ad when your plan ends.");
    // shops the team adds have no daily limit (the team fills the app with them)
    if (!adPlan && !b.added_by && today >= perDay) throw precondition(`You can post ${perDay === 1 ? "1 ad" : `${perDay} offers`} a day. Your posts reset at 12 midnight; posting opens at 4 AM.`);
    const { rows } = await c.query(
      `INSERT INTO offers (owner_id, title, description, category, emoji, photo_thumb, has_photo, orig_price, price, quantity, ends_at, flags, items, festival, starts_at, status, photo_ref, repeat_days, repeat_left, daily_start_min, daily_end_min, always_on, confirmed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, CASE WHEN $22 THEN now() END) RETURNING id`,
      [u.id, title, str(d.description, 1000), category, str(d.emoji, 8) || "📦", photoThumb, !!photoRef, hiring ? price : origPrice, price, str(d.quantity, 60),
        new Date(endsAt), [...(!hiring && !allPhoto && 1 - price / origPrice >= 0.9 ? ["very-high-discount"] : []), ...(adPlan ? ["plan-ad"] : []), ...(foodType ? [foodType] : [])], JSON.stringify(items),
        festival, startsAt ? new Date(startsAt) : null, startsAt ? "scheduled" : "live", photoRef, repeatDays, repeatDays - 1, startMin, repeatDays > 1 ? endMin : null, alwaysOn]);
    if (photo) await c.query("INSERT INTO offer_photos (offer_id, data) VALUES ($1, $2)", [rows[0].id, photo]);
    return { id: rows[0].id, postsLeftToday: adPlan ? 0 : perDay - today - 1, ...(adPlan ? { endsAt } : {}) };
  });
  clearCache("feed:"); clearCache("cities:");
  // every item name posted goes into My items (names only), up to MY_ITEMS_MAX
  await saveMyItems(u.id, items.map((x) => x.n), category).catch(() => {});
  // the posting rules pop-up (unlawful posts: partnership cancelled, legal action) was shown and accepted
  audit("offer_created", by || u.id, { offerId: result.id, category, ...(by ? { forShop: u.id } : {}), rulesAccepted: d.rulesAccepted === true, rulesVersion: str(d.rulesVersion, 20) || null });
  return { ...result, visible: b.status === "verified", scheduled: !!startsAt };
}

export async function partnerForPosting(u) {
  const b = await one("SELECT b.*, c.phone FROM businesses b LEFT JOIN business_contacts c ON c.business_id = b.id WHERE b.id = $1", [u.id]);
  if (!b) throw precondition("Set up your business first");
  if (["rejected", "suspended"].includes(b.status)) throw denied("Your business is " + b.status);
  // only trusted partners post: the LastPick team must verify the business first
  if (b.status !== "verified") {
    const e = denied("Only verified partners can post. Our team checks every business, usually within 1 working day. We'll let you know when you're verified.");
    e.code = "not_verified";
    throw e;
  }
  // a shop the LastPick team added (Admin → Add shop) posts through the team, with no plan
  if (!b.added_by && !(await planActive(u.id, "owner"))) throw denied("Your plan isn't active right now, so you can't post offers. Contact the LastPick team to continue posting.");
  if (!b.phone) throw precondition("Add your contact number in Business profile first");
  if (!b.city || !b.state || !b.pincode) throw precondition("Add your city, state and pincode in Business profile first");

  return b;
}

export function partnerRoutes(r) {
  // ---------- business profile ----------
  r.get("/api/business", async (ctx) => myBusiness(needUser(ctx).id));

  // The partner can correct the town / city name shown on their offers (the pincode's district is sometimes old, e.g.
  // "Kurnool" for a shop in Nandyal). Only the name: the map pin, pincode and state stay locked.
  r.patch("/api/business/place-name", async (ctx) => {
    const u = needUser(ctx);
    const city = str(ctx.body?.city, 80).replace(/\s+/g, " ");
    if (city.length < 2 || !/[a-z\u0C00-\u0C7F]/i.test(city)) throw bad("Type your town or city name");
    await limit("u:" + u.id, "place-name", 10, 86400);
    const prev = await one("SELECT city FROM businesses WHERE id = $1", [u.id]);
    if (!prev) throw notFound("Register your shop first");
    if (prev.city === city) return myBusiness(u.id);
    await q("UPDATE businesses SET city = $2, city_key = $3, updated_at = now() WHERE id = $1", [u.id, city, cityKey(city)]);
    audit("partner_place_name", u.id, { from: prev.city, to: city });
    clearCache("feed:"); clearCache("cities:");
    return myBusiness(u.id);
  });

  // Instagram page and YouTube channel, and whether customers see the phone number. The number can be hidden only when
  // at least one link is there, so customers always have a way to reach the shop.
  r.patch("/api/business/social", async (ctx) => {
    const u = needUser(ctx);
    const b = ctx.body || {};
    const instagram = socialLink("instagram", b.instagram);
    const youtube = socialLink("youtube", b.youtube);
    if (instagram === null) throw bad("Enter your Instagram page, like instagram.com/yourshop or @yourshop");
    if (youtube === null) throw bad("Enter your YouTube channel, like youtube.com/@yourshop");
    const hidePhone = b.hidePhone === true;
    if (hidePhone && !instagram && !youtube) throw bad("Add your Instagram or YouTube link first, so customers can reach you");
    await limit("u:" + u.id, "social", 30, 86400);
    const r0 = await one("UPDATE businesses SET instagram = $2, youtube = $3, hide_phone = $4, updated_at = now() WHERE id = $1 RETURNING id", [u.id, instagram || null, youtube || null, hidePhone]);
    if (!r0) throw notFound("Register your shop first");
    audit("partner_social", u.id, { instagram: !!instagram, youtube: !!youtube, hidePhone });
    clearCache("feed:");
    return myBusiness(u.id);
  });

  r.put("/api/business", async (ctx) => {
    const u = needUser(ctx);
    const b = ctx.body || {};
    const name = str(b.name, 100);
    // a new shop must pick one of today's categories (Pet care can't be picked since 11 Dec 2026)
    const prevCat = (await one("SELECT category FROM businesses WHERE id = $1", [u.id]))?.category;
    if (!prevCat && !CATEGORY_IDS.includes(b.category)) throw bad("Pick a category for your business");
    const category = normCategory(b.category);
    const categories = [...new Set([category, ...(Array.isArray(b.categories) ? b.categories : []).filter((c) => CATEGORY_IDS.includes(c))])].slice(0, MAX_CATEGORIES);
    const phone = indianPhone(b.phone);
    const pincode = String(b.pincode || "").replace(/\D/g, "");
    const lat = typeof b.lat === "number" && Math.abs(b.lat) <= 90 ? b.lat : null;
    const lng = typeof b.lng === "number" && Math.abs(b.lng) <= 180 ? b.lng : null;
    if (name.length < 2) throw bad("Please enter your business name");
    if (!phone) throw bad("Please enter a valid Indian phone number for your business");
    if (pincode && pincode.length !== 6) throw bad("Enter a 6-digit pincode");
    // LastPick runs only in Andhra Pradesh and Telangana for now: new shops must be there (state and pincode).
    // Shops already registered elsewhere keep their place (it's locked after registration).
    const prevPlace = await one("SELECT pincode, lat FROM businesses WHERE id = $1", [u.id]);
    const served = await servedStatesNow();
    if (!(prevPlace && /^\d{6}$/.test(prevPlace.pincode || "") && prevPlace.lat != null) && pincode && !servedPlace(str(b.state, 60), pincode, served))
      throw bad(`LastPick is open only in ${served.join(" and ")} for now. Your state will be added soon.`);
    const city = str(b.city, 80);
    const fields = [name, category, categories, str(b.about, 1000), str(b.address, 300), str(b.area, 100), city, str(b.state, 60), cityKey(city), pincode, lat, lng];
    // no map point sent (registration from home): place the shop from its typed pincode and address
    if (fields[10] == null && /^\d{6}$/.test(pincode)) {
      const pt = await locateShop({ address: fields[4], area: fields[5], city, state: fields[7], pincode });
      if (pt) { fields[10] = pt.lat; fields[11] = pt.lng; }
    }
    let isNew = false, locked = false;
    await tx(async (c) => {
      const prev = (await c.query("SELECT b.categories, b.pincode, b.lat, b.lng, b.state, b.city, b.city_key, b.name, b.address, b.area, b.status, k.phone FROM businesses b LEFT JOIN business_contacts k ON k.business_id = b.id WHERE b.id = $1 FOR UPDATE OF b", [u.id])).rows[0];
      isNew = !prev;
      // shop details are locked after registration, to protect customers: name, contact number, address and area stay
      // as registered (a partner sends a change request; the LastPick team changes them). A rejected registration can be fixed.
      locked = !!prev && prev.status !== "rejected";
      if (locked) { fields[0] = prev.name; fields[4] = prev.address; fields[5] = prev.area; }
      if (prev) {
        const changed = [...prev.categories].sort().join() !== [...categories].sort().join();
        // the category is fixed after registration; only the LastPick team can change it (admin panel)
        if (changed) throw precondition("Your category can't be changed here. To change it, contact LastPick support.");
        // the shop location is set once at registration: after that the partner can't move it (support / admin can)
        if (/^\d{6}$/.test(prev.pincode || "") && prev.lat != null) {
          fields[6] = prev.city; fields[7] = prev.state; fields[8] = prev.city_key; fields[9] = prev.pincode; fields[10] = prev.lat; fields[11] = prev.lng;
        }
        await c.query(`UPDATE businesses SET name = $2, category = $3, categories = $4, about = $5, address = $6, area = $7, city = $8, state = $9,
                       city_key = $10, pincode = $11, lat = $12, lng = $13, updated_at = now()${changed ? ", categories_changed_at = now()" : ""} WHERE id = $1`, [u.id, ...fields]);
      } else {
        // registering in the Partner app on Google Play can be switched off by an admin (the website always works)
        if (b.viaApp === true && !(await partnerAppSignupOn())) throw precondition("Registration in the app is closed right now. Please contact LastPick support.");
        await c.query(`INSERT INTO businesses (id, name, category, categories, about, address, area, city, state, city_key, pincode, lat, lng, via_app)
                       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`, [u.id, ...fields, b.viaApp === true]);
      }
      if (!(locked && prev.phone)) await c.query(`INSERT INTO business_contacts (business_id, phone, whatsapp) VALUES ($1, $2, $3)
                     ON CONFLICT (business_id) DO UPDATE SET phone = $2, whatsapp = $3, updated_at = now()`, [u.id, phone, b.whatsapp !== false]);
    });
    // the shop's district (Dec 2026), from its town when the town is a district's main town; the team sets the rest
    await q("UPDATE businesses SET district = $2 WHERE id = $1 AND district IS NULL AND $2::text IS NOT NULL", [u.id, districtOfTown(fields[6])]);
    // a Hyderabad shop's area (31 Dec 2026), from its area or town text; the team fixes the rest in Admin
    const extra = await hydAreasExtra();
    await q(`UPDATE businesses SET hyd_area = $2 WHERE id = $1 AND hyd_area IS NULL AND $2::text IS NOT NULL AND district = ANY($3)`,
      [u.id, hydAreaOf(fields[5], extra) || hydAreaOf(fields[6], extra), HYD_DISTRICTS]);
    clearCache("feed:"); clearCache("cities:"); clearCache("districts:");
    if (isNew) await notify(u.id, "business_received", { business: name });
    return myBusiness(u.id);
  });

  // ---------- locked shop details: change requests (the LastPick team checks and changes them) ----------
  r.get("/api/business/change-requests", async (ctx) => {
    const u = needUser(ctx);
    const rows = await many("SELECT * FROM business_change_requests WHERE business_id = $1 ORDER BY created_at DESC LIMIT 20", [u.id]);
    return rows.map(mapChangeRequest);
  });
  r.post("/api/business/change-requests", async (ctx) => {
    const u = needUser(ctx);
    const biz = await one("SELECT id FROM businesses WHERE id = $1", [u.id]);
    if (!biz) throw precondition("Register your business first.");
    const field = CHANGE_FIELDS.includes(ctx.body?.field) ? ctx.body.field : null;
    if (!field) throw bad("Choose what you want to change");
    const details = str(ctx.body?.details, 500);
    const reason = str(ctx.body?.reason, 300);
    if (details.length < 3) throw bad("Write the new details");
    if (reason.length < 3) throw bad("Write the reason for the change");
    await limit(u.id, "changeRequest", 5, 86400, "You've sent 5 requests today. Our team will get back to you.");
    const open = await one("SELECT id FROM business_change_requests WHERE business_id = $1 AND field = $2 AND status = 'open'", [u.id, field]);
    if (open) throw precondition("You already have a request for this waiting. Our team will get back to you.");
    const row = (await q("INSERT INTO business_change_requests (business_id, field, details, reason) VALUES ($1, $2, $3, $4) RETURNING *", [u.id, field, details, reason])).rows[0];
    await audit("change_requested", u.id, { field });
    return mapChangeRequest(row);
  }, { limit: "write" });

  // ---------- offers ----------
  r.get("/api/owner/offers", async (ctx) => {
    const u = needUser(ctx);
    const free = await freeMode();
    const rows = await many(`SELECT ${offerSelect(free)}, o.photo_ref FROM offers o JOIN businesses b ON b.id = o.owner_id WHERE o.owner_id = $1 ORDER BY o.created_at DESC LIMIT 200`, [u.id]);
    // the partner's own offers carry their photo references, so "Post again" can reuse the photo
    return rows.map((r) => { const o = mapOffer(r); return { ...o, items: o.items.map((it, i) => (r.items?.[i]?.ph ? { ...it, ph: { card: r.items[i].ph.c, full: r.items[i].ph.f }, ...(r.items[i].vd ? { vd: { ...it.vd, ...r.items[i].vd } } : {}) } : it)) }; });
  });

  // "Is this offer still on?" (Dec 2026): an offer with no end time is kept 37 days at a time. The shop's yes keeps it
  // another 37 days from now (asked again after 30). No yes: it ends by itself at its 37th day.
  r.post("/api/owner/offers/:id/still-on", async (ctx) => {
    const u = needUser(ctx);
    needUuid(ctx.params.id, "offer");
    const r2 = await one(`UPDATE offers SET confirmed_at = now(), reminded_at = NULL, ends_at = now() + make_interval(days => $3)
                          WHERE id = $1 AND owner_id = $2 AND always_on AND status = 'live' RETURNING ends_at`, [ctx.params.id, u.id, ALWAYS_ON_DAYS]);
    if (!r2) throw notFound("Offer not found, or it has already ended");
    clearCache("feed:");
    return { ok: true, endsAt: ms(r2.ends_at) };
  });

  // ---------- offer photo (one per offer, optional) ----------
  // The phone shrinks the photo first and sends two small pictures: "card" (~480 px, lists) and "full" (~900 px, offer page).
  // They're saved under offers/<partner id>/ in R2 and the post form keeps the two references until the offer is posted.
  r.post("/api/owner/offer-photo", async (ctx) => {
    const u = needUser(ctx);
    needConsent(u, "partner");
    const b = await one("SELECT status, category FROM businesses WHERE id = $1", [u.id]);
    if (!b || b.status !== "verified") throw denied("Only verified partners can post");
    if (!OFFER_PHOTO_CATEGORIES(b.category)) throw bad("Photos aren't used for this kind of offer");
    return saveOfferPhoto(u.id, ctx.body || {});
  });

  // ---------- offer video (Dec 2026, admin switch "offer_videos") ----------
  // The phone shrinks the clip first (15 seconds, about 1-2 MB). 1. ask: with R2 the phone gets a link to upload
  // straight to R2 (too big to pass through the server); 2. done: the size is checked. Without R2 (tests): send it.
  const videoPartner = async (u) => {
    needConsent(u, "partner");
    const b = await one("SELECT status, category FROM businesses WHERE id = $1", [u.id]);
    if (!b || b.status !== "verified") throw denied("Only verified partners can post");
    if (!OFFER_PHOTO_CATEGORIES(b.category)) throw bad("Videos aren't used for this kind of offer");
    if (!(await offerVideosOn())) throw precondition("Videos can't be added to offers right now. Use a photo instead.");
  };
  r.post("/api/owner/offer-video", async (ctx) => {
    const u = needUser(ctx);
    await videoPartner(u);
    return videoStart(u.id, ctx.body);
  });
  r.post("/api/owner/offer-video/data", async (ctx) => {
    const u = needUser(ctx);
    await videoPartner(u);
    return videoData(u.id, ctx.body);
  });
  r.post("/api/owner/offer-video/done", async (ctx) => {
    const u = needUser(ctx);
    await videoPartner(u);
    return videoDone(u.id, ctx.body);
  });

  // ---------- My photos (Dec 2026, admin switch "my_photos") ----------
  // The partner's saved product photos (up to 30): the same two files an offer photo uses (POST /api/owner/offer-photo),
  // picked again when posting, so nothing is uploaded twice. Kept by the clean-up jobs until the partner deletes them.
  const MY_PHOTOS_MAX = 30;
  const minePhoto = (u, ref) => typeof ref === "string" && new RegExp(`^(r2|db):offers/${u.id}/(card|full)-[a-z0-9]+-[0-9a-f]+\\.(webp|jpg)$`).test(ref);
  const mapMedia = (m) => ({ id: m.id, name: m.name, card: m.card_ref, full: m.full_ref, cardUrl: offerPhotoUrl(m.card_ref), fullUrl: offerPhotoUrl(m.full_ref), createdAt: ms(m.created_at) });
  const libraryPartner = async (u) => {
    needConsent(u, "partner");
    const b = await one("SELECT status, category FROM businesses WHERE id = $1", [u.id]);
    if (!b) throw precondition("Set up your business first");
    if (!OFFER_PHOTO_CATEGORIES(b.category)) throw bad("Photos aren't used for this kind of offer");
  };
  r.get("/api/owner/photos", async (ctx) => {
    const u = needUser(ctx);
    // listing stays available with the switch off, so nothing saved is ever hidden for good
    const rows = await many("SELECT * FROM partner_media WHERE owner_id = $1 ORDER BY created_at DESC LIMIT $2", [u.id, MY_PHOTOS_MAX]);
    return rows.map(mapMedia);
  });
  r.post("/api/owner/photos", async (ctx) => {
    const u = needUser(ctx);
    await libraryPartner(u);
    if (!(await myPhotosOn())) throw precondition("My photos isn't open yet.");
    const card = ctx.body?.card, full = ctx.body?.full;
    if (!minePhoto(u, card) || !minePhoto(u, full)) throw bad("That photo can't be saved. Please add it again.");
    await limit(u.id, "myPhotos", 100, 86400);
    const name = str(ctx.body?.name, 40);
    const row = await tx(async (c) => {
      await c.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [u.id]);
      const have = (await c.query("SELECT * FROM partner_media WHERE owner_id = $1 AND card_ref = $2", [u.id, card])).rows[0];
      if (have) return have; // the same photo saved twice: one copy
      const n = (await c.query("SELECT count(*)::int AS n FROM partner_media WHERE owner_id = $1", [u.id])).rows[0].n;
      if (n >= MY_PHOTOS_MAX) throw precondition(`You can save up to ${MY_PHOTOS_MAX} photos. Delete one first.`);
      return (await c.query("INSERT INTO partner_media (owner_id, name, card_ref, full_ref) VALUES ($1, $2, $3, $4) RETURNING *", [u.id, name, card, full])).rows[0];
    });
    return mapMedia(row);
  });
  // rename, or replace the photo (the old files go once nothing else uses them)
  r.patch("/api/owner/photos/:id", async (ctx) => {
    const u = needUser(ctx);
    needUuid(ctx.params.id, "photo");
    const m = await one("SELECT * FROM partner_media WHERE id = $1 AND owner_id = $2", [ctx.params.id, u.id]);
    if (!m) throw notFound("Photo not found");
    const d = ctx.body || {};
    let { name, card_ref: card, full_ref: full } = m;
    if (d.name !== undefined) name = str(d.name, 40);
    if (d.card !== undefined || d.full !== undefined) {
      await libraryPartner(u);
      if (!minePhoto(u, d.card) || !minePhoto(u, d.full)) throw bad("That photo can't be saved. Please add it again.");
      card = d.card; full = d.full;
      if (card !== m.card_ref && (await one("SELECT 1 FROM partner_media WHERE owner_id = $1 AND card_ref = $2", [u.id, card]))) throw precondition("This photo is already in My photos.");
    }
    const row = await one("UPDATE partner_media SET name = $3, card_ref = $4, full_ref = $5 WHERE id = $1 AND owner_id = $2 RETURNING *", [m.id, u.id, name, card, full]);
    if (card !== m.card_ref) for (const ref of [m.card_ref, m.full_ref]) if (!(await offerPhotoInUse(ref))) await deleteFile(ref).catch(() => {});
    return mapMedia(row);
  });
  // delete: offers already posted with it keep their photo (the files go once no offer or History uses them)
  r.post("/api/owner/photos/:id/remove", async (ctx) => {
    const u = needUser(ctx);
    needUuid(ctx.params.id, "photo");
    const m = await one("DELETE FROM partner_media WHERE id = $1 AND owner_id = $2 RETURNING *", [ctx.params.id, u.id]);
    if (!m) throw notFound("Photo not found");
    for (const ref of [m.card_ref, m.full_ref]) if (!(await offerPhotoInUse(ref))) await deleteFile(ref).catch(() => {});
    return { ok: true };
  });

  r.post("/api/owner/offers", async (ctx) => {
    const u = needUser(ctx);
    needConsent(u, "partner");
    return postOffer(u, await partnerForPosting(u), ctx.body || {});
  });

  // Edit a live offer, or a repeat offer waiting for its next day (Dec 2026): a wrong photo, price, item or end time can be
  // fixed without ending it. Same checks as posting; doesn't use a post; the category, repeat days and daily start stay.
  // A repeat offer can be edited on any of its days, and the change carries on to the days after.
  r.put("/api/owner/offers/:id", async (ctx) => {
    const u = needUser(ctx);
    needConsent(u, "partner");
    needUuid(ctx.params.id, "offer");
    const id = ctx.params.id;
    const b = await partnerForPosting(u);
    const o = await one(`SELECT id, category, status, ends_at, flags, repeat_days, daily_start_min, daily_end_min, items, always_on,
        (edited_on = (now() AT TIME ZONE 'Asia/Kolkata')::date) AS edited_today FROM offers WHERE id = $1 AND owner_id = $2`, [id, u.id]);
    if (!o) throw notFound("Offer not found");
    if (!["live", "scheduled"].includes(o.status) || new Date(o.ends_at) <= new Date())
      throw precondition("This offer has ended, so it can't be edited. Use Post again in History to post it fresh.");
    const d = { ...(ctx.body || {}), category: o.category };
    const c = await checkOffer(u, b, d, o);
    // Dec 2026: one edit a day per post (a repeat offer: once on each of its days). A refused edit doesn't count.
    if (o.edited_today) throw precondition(Number(o.repeat_days || 1) > 1
      ? "You've already edited this offer today. You can edit it again tomorrow, or make a new post."
      : "This offer was already edited once. To show something new, make a new post.");
    await limit(u.id, "offerEdit", 30, 86400);
    // flags worked out from the offer are set again; any other flag on it (for example from the LastPick team) stays
    const own = ["very-high-discount", "veg", "nonveg", "plan-ad"];
    const flags = [...(o.flags || []).filter((x) => !own.includes(x)), ...(!c.allPhoto && 1 - c.price / c.origPrice >= 0.9 ? ["very-high-discount"] : []), ...(c.foodType ? [c.foodType] : [])];
    const dailyEnd = Number(o.repeat_days || 1) > 1 ? (o.status === "live" ? c.endMin : o.daily_end_min) : null;
    const r2 = await q(
      `UPDATE offers SET title = $3, description = $4, photo_thumb = $5, has_photo = $6, orig_price = $7, price = $8, quantity = $9,
              ends_at = $10, flags = $11, items = $12, festival = $13, photo_ref = $14, daily_end_min = $15,
              always_on = $16, confirmed_at = CASE WHEN $16 THEN now() END, reminded_at = NULL,
              edited_on = (now() AT TIME ZONE 'Asia/Kolkata')::date
        WHERE id = $1 AND owner_id = $2 AND status IN ('live', 'scheduled')
          AND edited_on IS DISTINCT FROM (now() AT TIME ZONE 'Asia/Kolkata')::date RETURNING id`,
      [id, u.id, c.title, str(d.description, 1000), c.photoThumb, !!c.photoRef, c.origPrice, c.price, str(d.quantity, 60),
        new Date(c.endsAt), flags, JSON.stringify(c.items), c.festival, c.photoRef, dailyEnd, c.alwaysOn]);
    if (!r2.rowCount) throw precondition("This offer can't be edited now: it has ended, or it was already edited today.");
    clearCache("feed:"); clearCache("cities:");
    await saveMyItems(u.id, c.items.map((x) => x.n), c.category).catch(() => {});
    audit("offer_edited", u.id, { offerId: id, category: c.category });
    return { ok: true, id };
  });

  // Bus tickets: update seats left on a live offer as tickets sell (0 = sold out). Free: doesn't use a post.
  r.post("/api/owner/offers/:id/seats", async (ctx) => {
    const u = needUser(ctx);
    needUuid(ctx.params.id, "offer");
    const id = ctx.params.id;
    const o = await one("SELECT items FROM offers WHERE id = $1 AND owner_id = $2 AND category = 'bus' AND status = 'live'", [id, u.id]);
    if (!o) throw notFound("Live bus offer not found");
    const seats = Array.isArray(ctx.body.seats) ? ctx.body.seats.map((x) => Math.round(Number(x))) : [];
    if (seats.length !== o.items.length || seats.some((x) => !(x >= 0 && x <= 99))) throw bad("Send seats left (0 to 99) for every route");
    const items = o.items.map((it, i) => ({ ...it, s: seats[i] }));
    await q("UPDATE offers SET items = $2 WHERE id = $1", [id, JSON.stringify(items)]);
    clearCache("feed:");
    return { ok: true, items };
  });

  // ---------- "Busy" switch (Dec 2026) ----------
  // Hide every offer from customers for 1 hour, 2 hours, the rest of today (till 4 AM) or until turned back on.
  // Timers keep running (an offer that ends at 9 PM still ends at 9 PM); repeat offers carry on the next day.
  r.post("/api/owner/visibility", async (ctx) => {
    const u = needUser(ctx);
    needConsent(u, "partner");
    const hide = ctx.body?.hide;
    const now = Date.now(), H = 3600000;
    const nextOpen = startOfDayIST(now) + 4 * H + (now >= startOfDayIST(now) + 4 * H ? 86400000 : 0);
    const until = hide === "1h" ? now + H : hide === "2h" ? now + 2 * H : hide === "today" ? nextOpen
      : hide === "manual" ? Date.UTC(2100, 0, 1) : hide === false || hide === "off" || hide == null ? null : undefined;
    if (until === undefined) throw bad("Choose how long to hide your offers");
    const b = await one("UPDATE businesses SET hidden_until = $2 WHERE id = $1 RETURNING hidden_until", [u.id, until ? new Date(until) : null]);
    if (!b) throw precondition("Set up your business first");
    audit(until ? "offers_hidden" : "offers_shown", u.id, { hide: hide || "off" });
    return { hiddenUntil: until };
  });

  // ---------- "Customers can call me" switch (Dec 2026) ----------
  // Off: customers don't see the number (offers stay live; they can still tap "I'm interested" or visit). The app asks
  // "Are you sure?" before switching it back on, because customers may call any time an offer is live.
  r.post("/api/owner/calls", async (ctx) => {
    const u = needUser(ctx);
    needConsent(u, "partner");
    if (typeof ctx.body?.on !== "boolean") throw bad("Choose on or off");
    const b = await one("UPDATE businesses SET calls_off = $2 WHERE id = $1 RETURNING calls_off", [u.id, !ctx.body.on]);
    if (!b) throw precondition("Set up your business first");
    audit(ctx.body.on ? "calls_on" : "calls_off", u.id, {});
    return { callsOff: b.calls_off };
  });

  // ---------- ask before repeating again (Dec 2026) ----------
  // A repeat offer that ran all its days: "Repeat for 7 more days?" on partner Home, for 3 days. [Repeat] opens the
  // post form filled in (the usual checks; it uses one post), [No, stop] hides the question.
  r.get("/api/owner/renewals", async (ctx) => {
    const u = needUser(ctx);
    const rows = await many(`SELECT * FROM offer_archive WHERE owner_id = $1 AND repeat_days > 1 AND repeat_day >= repeat_days
                               AND renew IS NULL AND status <> 'removed' AND ends_at > now() - interval '3 days'
                             ORDER BY ends_at DESC LIMIT 5`, [u.id]);
    return rows.map((a) => ({
      id: a.id, title: a.title, category: a.category, emoji: a.emoji, origPrice: Number(a.orig_price), price: Number(a.price),
      views: a.views, leads: a.leads, items: a.items || "", endsAt: ms(a.ends_at), repeatDays: a.repeat_days, dailyStart: a.daily_start_min,
      photos: (a.item_photos || []).filter((x) => x.c && x.f).map((x) => ({ n: x.n, card: x.c, full: x.f, cardUrl: offerPhotoUrl(x.c) })),
    }));
  });
  r.post("/api/owner/renewals/:id", async (ctx) => {
    const u = needUser(ctx);
    needUuid(ctx.params.id, "offer");
    const answer = ctx.body?.answer;
    if (!["repeat", "stop"].includes(answer)) throw bad("Choose Repeat or No");
    const a = await one("UPDATE offer_archive SET renew = $3 WHERE id = $1 AND owner_id = $2 RETURNING id", [ctx.params.id, u.id, answer]);
    if (!a) throw notFound("Offer not found");
    return { ok: true };
  });

  r.post("/api/owner/offers/:id/end", async (ctx) => {
    const u = needUser(ctx);
    needUuid(ctx.params.id, "offer");
    const r2 = await q("UPDATE offers SET status = 'ended' WHERE id = $1 AND owner_id = $2 AND status IN ('live', 'scheduled')", [ctx.params.id, u.id]);
    if (!r2.rowCount) throw notFound("Offer not found");
    await q("DELETE FROM offer_photos WHERE offer_id = $1", [ctx.params.id]); // full photo goes as soon as the offer ends
    await q("UPDATE offers SET has_photo = false WHERE id = $1", [ctx.params.id]);
    clearCache("feed:"); clearCache("cities:");
  });

  // ---------- My items: the partner's own list of item names (no prices), picked from when posting ----------
  r.get("/api/owner/items", async (ctx) => {
    const u = needUser(ctx);
    const cat = await myCategory(u.id);
    return (await many("SELECT id, name FROM partner_items WHERE owner_id = $1 AND category = $2 ORDER BY created_at DESC LIMIT $3", [u.id, cat, MY_ITEMS_MAX]));
  });
  r.post("/api/owner/items", async (ctx) => {
    const u = needUser(ctx);
    const name = cleanItemName(ctx.body?.name);
    if (name.length < 2) throw bad("Give the item a name");
    await limit(u.id, "myItems", 200, 86400);
    const cat = await myCategory(u.id);
    if (cat === "bus") throw bad("Bus offers use routes, not items");
    const n = (await one("SELECT count(*)::int AS n FROM partner_items WHERE owner_id = $1 AND category = $2", [u.id, cat])).n;
    const have = await one("SELECT id, name FROM partner_items WHERE owner_id = $1 AND category = $2 AND lower(name) = lower($3)", [u.id, cat, name]);
    if (have) return have;
    if (n >= MY_ITEMS_MAX) throw bad(`You can keep up to ${MY_ITEMS_MAX} items. Remove one first.`);
    return await one("INSERT INTO partner_items (owner_id, category, name) VALUES ($1, $2, $3) RETURNING id, name", [u.id, cat, name]);
  });
  r.post("/api/owner/items/:id/remove", async (ctx) => {
    const u = needUser(ctx);
    const r2 = await q("DELETE FROM partner_items WHERE id = $1 AND owner_id = $2", [needUuid(ctx.params.id, "item"), u.id]);
    if (!r2.rowCount) throw notFound("Item not found");
    return { removed: true };
  });

  // Older history (before the last 7 days) lives in compressed monthly files in R2 (history.js).
  r.get("/api/owner/archive/older", async (ctx) => {
    const u = needUser(ctx);
    const rows = await many("SELECT month, offers FROM partner_months WHERE owner_id = $1 AND file_key IS NOT NULL ORDER BY month DESC", [u.id]);
    return { months: rows.map((m) => ({ month: m.month, offers: m.offers })) };
  });
  r.post("/api/owner/archive/download", async (ctx) => {
    const u = needUser(ctx);
    await limit(u.id, "historyDownload", 10, 3600, "Too many downloads. Try again in an hour.");
    return olderHistoryCsv(u.id, ctx.body?.months);
  });

  r.get("/api/owner/archive", async (ctx) => {
    const u = needUser(ctx);
    const rows = await many("SELECT * FROM offer_archive WHERE owner_id = $1 ORDER BY ends_at DESC LIMIT 300", [u.id]); // the last 30 days
    return rows.map((a) => ({
      id: a.id, title: a.title, category: a.category, emoji: a.emoji, origPrice: Number(a.orig_price), price: Number(a.price),
      views: a.views, leads: a.leads, items: a.items || "", status: a.status, createdAt: ms(a.created_at), endsAt: ms(a.ends_at),
      // item photos kept 7 days after the offer ended, for "Post again" (matched to the items by name)
      photos: (a.item_photos || []).filter((x) => x.c && x.f).map((x) => ({ n: x.n, card: x.c, full: x.f, cardUrl: offerPhotoUrl(x.c) })),
    }));
  });

  // ---------- leads (customers who shared their number) ----------
  r.get("/api/owner/leads", async (ctx) => {
    const u = needUser(ctx);
    if (!(await planActive(u.id, "owner"))) return []; // leads show only while Business Pro is active; partners see counts only: never the customer's name or number
    const rows = await many("SELECT * FROM leads WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 300", [u.id]);
    return rows.map((x) => ({ id: x.id, offerId: x.offer_id, offerTitle: x.offer_title, offerEmoji: x.offer_emoji, status: x.status, createdAt: ms(x.created_at) }));
  });
  r.patch("/api/owner/leads/:id", async (ctx) => {
    const u = needUser(ctx);
    needUuid(ctx.params.id, "lead");
    if (!["new", "contacted", "closed"].includes(ctx.body.status)) throw bad("Unknown status");
    const r2 = await q("UPDATE leads SET status = $3 WHERE id = $1 AND owner_id = $2", [ctx.params.id, u.id, ctx.body.status]);
    if (!r2.rowCount) throw notFound("Lead not found");
  });

  // ---------- reviews of my business ----------
  r.get("/api/owner/reviews", async (ctx) => {
    const u = needUser(ctx);
    return (await many("SELECT r.* FROM reviews r JOIN businesses b ON b.id = r.business_id WHERE r.business_id = $1 AND r.category = b.category ORDER BY r.created_at DESC LIMIT 200", [u.id])).map(mapReview);
  });
  r.post("/api/reviews/:id/reply", async (ctx) => {
    const u = needUser(ctx);
    needUuid(ctx.params.id, "review");
    const rv = await one("SELECT business_id FROM reviews WHERE id = $1", [ctx.params.id]);
    if (!rv || rv.business_id !== u.id) throw denied("Only the business owner can reply");
    const text = str(ctx.body.text, 500);
    if (hasContactInfo(text)) throw bad("Please don't include phone numbers, e-mails or links in a reply");
    await limit(u.id, "reply", 50, 86400);
    await q("UPDATE reviews SET reply_text = $2, reply_at = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END WHERE id = $1", [ctx.params.id, text || null]);
  });
}

// Offer video upload in 3 steps (shared by the partner app and Admin → Add shop, 31 Dec 2026). The phone shrinks the clip
// first. 1. start: with R2 the phone gets a link to upload to; 2. without R2 the clip is sent here (data); 3. done.
const VIDEO_TYPES = { "video/mp4": "mp4", "video/webm": "webm" };
const ownVideoRef = (ownerId, ref) => {
  const v = cleanVideo({ id: ownerId }, { k: "up", u: ref, s: 1 });
  if (!v) throw bad("That video can't be used. Please add it again.");
  return v.u;
};
const tooBig = (team) => bad(`This video is too big. Keep it to ${team ? TEAM_VIDEO_MAX_SECONDS : VIDEO_MAX_SECONDS} seconds.`);
export async function videoStart(ownerId, body, { team = false } = {}) {
  const type = String(body?.type || "video/mp4").split(";")[0];
  const bytes = Number(body?.bytes || 0);
  if (!VIDEO_TYPES[type]) throw bad("Choose an MP4 video");
  if (!(bytes > 0 && bytes <= (team ? TEAM_VIDEO_MAX_BYTES : VIDEO_MAX_BYTES))) throw tooBig(team);
  await limit(ownerId, "offerVideo", team ? 200 : 20, 86400, "Too many videos today. Try again tomorrow.");
  const key = `offers/${ownerId}/` + newKey("video", VIDEO_TYPES[type]);
  return { ref: (R2_ON ? "r2:" : "db:") + key, uploadUrl: R2_ON ? uploadUrl(key) : null, contentType: type };
}
export async function videoData(ownerId, body, { team = false } = {}) {
  if (R2_ON) throw precondition("Upload with the link instead");
  const ref = ownVideoRef(ownerId, body?.ref);
  const data = String(body?.data || "");
  if (!/^data:video\/(mp4|webm)(;[^,]*)?;base64,[A-Za-z0-9+/=]+$/.test(data) || data.length > Math.ceil((team ? TEAM_VIDEO_MAX_BYTES : VIDEO_MAX_BYTES) * 1.37)) throw bad("That video couldn't be used. Please pick it again.");
  await saveFile(ref.slice(3), data);
  return { ref, url: offerPhotoUrl(ref) };
}
export async function videoDone(ownerId, body, { team = false } = {}) {
  const ref = ownVideoRef(ownerId, body?.ref);
  if (!ref.startsWith("r2:")) throw bad("That video can't be used. Please add it again.");
  const size = await objectSize(ref.slice(3));
  if (size == null) throw precondition("The upload didn't finish. Please try again.");
  if (size > (team ? TEAM_VIDEO_MAX_BYTES : VIDEO_MAX_BYTES)) { await deleteFile(ref).catch(() => {}); throw tooBig(team); }
  return { ref, url: offerPhotoUrl(ref) };
}
