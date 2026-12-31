// Demo backend: same interface as firebase.js, data kept in this browser's localStorage.
// Used automatically when VITE_FIREBASE_API_KEY is not set. No real payments happen here.
import { compressPhoto } from "../lib/image.js";
import { DISTRICTS, districtOfTown } from "../lib/districts.js";
import { HYD_AREAS, HYD_DISTRICTS, HYD_ZONES } from "../lib/hydareas.js";
import { loginClock } from "../lib/activity.js";
import { CONSENT_VERSION, cityKey, fixTitlePercent, onePhotoPost, postsPerDayFor, runs24x7 } from "../lib/config.js";
import { distanceKm, indianPhone } from "../lib/format.js";
const REVIEW_TAGS = ["Genuine offer", "Picked up the call", "Same price as shown", "Polite", "Clean place", "Quick service"];

const KEY = "lastpick-demo-v12";
const H = 3600000, D = 86400000;
const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const wait = (ms = 150) => new Promise((r) => setTimeout(r, ms));
const listeners = new Set();

export const DEMO_ACCOUNTS = [
  { email: "customer@demo.in", password: "demo1234", label: "Customer (Customer Pass)" },
  { email: "owner@demo.in", password: "demo1234", label: "Partner: Sunrise Bakery (Business Pro)" },
  { email: "admin@demo.in", password: "demo1234", label: "Admin (all India)" },
  { email: "moderator@demo.in", password: "demo1234", label: "Moderator (Telangana)" },
];

const PINS = {"Indiranagar": "560038", "MG Road": "560001", "Jayanagar": "560041", "Majestic": "560009", "HSR Layout": "560102", "Koramangala": "560034", "Commercial Street": "560001", "Whitefield": "560066", "Banjara Hills": "500034", "Andheri East": "400069", "T. Nagar": "600017"};

function seed() {
  const n = Date.now();
  const users = [
    { id: "u-cust", email: "customer@demo.in", password: "demo1234", name: "Priya", phone: "9000012345", role: "user" },
    { id: "u-own", email: "owner@demo.in", password: "demo1234", name: "Suresh", phone: "9845011223", role: "user" },
    { id: "u-admin", email: "admin@demo.in", password: "demo1234", name: "Admin", phone: "9000000000", role: "admin" },
    { id: "u-mod", email: "moderator@demo.in", password: "demo1234", name: "Kavya (Hyderabad)", phone: "9000000001", role: "moderator", regions: ["Telangana"] },
  ].map((u) => ({ ...u, phone: indianPhone(u.phone), createdAt: n - 10 * D, consent: CONSENT_VERSION, partnerConsent: CONSENT_VERSION }));
  const biz = [
    ["u-own", "Sunrise Bakery", "food", "Indiranagar", 12.9784, 77.6408, "9845011223"],
    ["o2", "Hotel Grand Residency", "stay", "MG Road", 12.9756, 77.6066, "8041255667"],
    ["o3", "Stitch Perfect Tailors", "fashion", "Jayanagar", 12.925, 77.5938, "9900123456"],
    ["o4", "Royal Travels", "travel", "Majestic", 12.9767, 77.5713, "9740088990"],
    ["o5", "KickOff Turf", "other", "HSR Layout", 12.9116, 77.6474, "9008044556"],
    ["o6", "Paws & Claws Pet Spa", "other", "Koramangala", 12.9352, 77.6245, "9632077889"],
    ["o7", "Trendz Fashion", "fashion", "Commercial Street", 12.9822, 77.6083, "9886133445"],
    ["o8", "Glow Salon", "beauty", "Whitefield", 12.9698, 77.75, "9812345670"],
    ["o10", "Paradise Fitness", "other", "Banjara Hills", 17.4156, 78.4347, "9849012345", "Hyderabad", "Telangana"],
    ["o11", "Hotel Sea Breeze", "stay", "Andheri East", 19.1136, 72.8697, "9820012345", "Mumbai", "Maharashtra"],
    ["o12", "Chennai Sweets", "food", "T. Nagar", 13.0418, 80.2341, "9840012345", "Chennai", "Tamil Nadu"],
    ["o14", "Indiranagar Mobile Hub", "appliances", "Indiranagar", 12.9731, 77.6385, "9845022334"],
    ["o15", "Greenwood Public School", "other", "Indiranagar", 12.9705, 77.6455, "8041234567"],
    ["o16", "Hotel Indira Comforts", "stay", "Indiranagar", 12.9762, 77.6399, "9900011122"],
    ["o17", "Speedy Bike Care", "other", "Indiranagar", 12.9748, 77.6421, "9900033344"],
    ["o18", "Indiranagar Kirana Stores", "shops", "Indiranagar", 12.9779, 77.6436, "9845055667"],
    ["o19", "Clean & Fresh Laundry", "other", "Indiranagar", 12.9718, 77.6412, "8041122334"],
    ["o20", "Frame Story Photography", "other", "Indiranagar", 12.9765, 77.6390, "9845066778"],
    ["o21", "Balloon Bliss Decorators", "other", "Domlur", 12.9609, 77.6387, "9900077889"],
    ["o22", "Glam by Divya (makeup)", "makeup", "Indiranagar", 12.9741, 77.6428, "9845099001"],
  ].map(([owner, name, category, area, lat, lng, phone, city = "Bengaluru", state = "Karnataka"], i) => ({
    id: "b" + (i + 1), ownerId: owner, name, category, categories: [category], about: "", address: `${area}, ${city}`, area, city, state, cityKey: cityKey(city), lat, lng,
    pincode: PINS[area] || "",
    status: "verified", statusNote: "", reportCount: 0, createdAt: n - 30 * D, phone: indianPhone(phone), whatsapp: true,
  }));
  biz.push({ id: "b99", ownerId: "o9", name: "New Mobile World", category: "appliances", about: "", address: "SP Road", area: "SP Road", city: "Bengaluru", state: "Karnataka", cityKey: "bengaluru", pincode: "560002", lat: 12.968, lng: 77.58, status: "pending", statusNote: "", reportCount: 0, createdAt: n - 2 * H, phone: indianPhone("9988776655"), whatsapp: true });
  biz.push({ id: "b98", ownerId: "o13", name: "Quick Deals Hyd", category: "appliances", about: "", address: "Ameerpet", area: "Ameerpet", city: "Hyderabad", state: "Telangana", cityKey: "hyderabad", pincode: "500016", lat: 17.4375, lng: 78.4482, status: "pending", statusNote: "", reportCount: 0, createdAt: n - 5 * H, phone: indianPhone("9849012345"), whatsapp: true });
  const subs = ["o2", "o3", "o4", "o5", "o6", "o7", "o8", "o10", "o11", "o12", "o14", "o15", "o16", "o17", "o18", "o19", "o20", "o21", "o22"].map((u) => ({ userId: u, plan: "owner", status: "active", currentPeriodEnd: n + 20 * D, provider: "demo" }));
  const o = (b, category, emoji, title, description, origPrice, price, quantity, endsIn, views) => ({
    id: rid(), businessId: b, title, description, category, emoji, photoUrl: null, origPrice, price, quantity,
    endsAt: Math.min(n + endsIn, tonight() - 60000), status: "live", views, createdAt: n - 26 * H,
  });
  const offers = [
    o("b1", "food", "🎂", "Fresh cakes & pastries before closing", "Today's cakes, pastries and breads at half price. Come before 10:30 PM.", 600, 299, "7 left", 95 * 60000, 142),
    o("b1", "food", "🥐", "Croissant box of 6, 35% off till closing", "Fresh from today's last batch.", 420, 260, "10 boxes", 9 * H, 63),
    o("b2", "stay", "🛏️", "Deluxe AC room for tonight", "Double bed, breakfast included. Check-in till midnight.", 3800, 1999, "3 rooms", 5 * H, 211),
    o("b3", "fashion", "🧵", "Blouse stitching ₹350 (normally ₹500), today's orders", "Ready in 3 days. Bring your fabric before 8 PM.", 500, 350, "15 orders", 10 * H, 188),
    o("b4", "travel", "🚌", "AC sleeper to Chennai, leaves 10:45 PM", "6 seats unsold. Board at Majestic bus stand.", 1400, 799, "6 seats", 150 * 60000, 96),
    o("b5", "other", "⚽", "5-a-side turf, 10 to 11 PM tonight", "Floodlights, bibs and ball included.", 1800, 900, "1 slot", 55 * 60000, 54),
    o("b6", "other", "🐾", "Dog bath & grooming 40% off today", "Bath, nail trim and ear cleaning. Slots till 7 PM.", 1000, 600, "6 slots", 9 * H, 120),
    o("b7", "fashion", "👕", "Last-season shirts, 3 for the price of 1, today only", "Sizes M to XL.", 2400, 799, "18 left", 20 * H, 77),
    o("b8", "beauty", "💇", "Haircut + head massage, 50% off this evening", "Senior stylists, 4 to 8 PM slots.", 900, 449, "8 slots", 7 * H, 40),
    o("b9", "other", "⚽", "Gym day pass ₹99 today", "All equipment, steam bath included. Valid till 10 PM.", 300, 99, "30 passes", 14 * H, 210),
    o("b10", "stay", "🛏️", "Business rooms near the airport tonight", "Free airport pickup after 10 PM.", 4500, 2499, "5 rooms", 6 * H, 133),
    o("b11", "food", "🍬", "Sweets and savouries at closing time", "Mixed boxes, 40% off after 8 PM.", 800, 480, "20 boxes", 3 * H, 88),
    o("b12", "appliances", "📱", "Phone screen guard + cover combo at ₹199 today", "All popular models. Fitted free in 5 minutes.", 499, 199, "40 combos", 9 * H, 230),
    o("b13", "other", "🎓", "Admission form fee waived today", "Nursery to Class 9, 2027-28. Visit the school office before 5 PM.", 1000, 0, "Today only", 8 * H, 512),
    o("b14", "stay", "🛏️", "Standard AC room tonight at ₹1,299", "Walk-in or call. Check-in till 1 AM.", 2200, 1299, "4 rooms", 14 * H, 64),
    o("b15", "other", "🔧", "Bike general service at 25% off today", "Oil change, wash and check-up. Drop by 1 PM, ready by 6 PM.", 800, 600, "6 slots", 9 * H, 41),
    o("b18", "other", "📷", "Birthday / family photo shoot, 40% off if booked today", "1 hour, 50 edited photos, at your home or a park.", 5000, 2999, "2 slots", 11 * H, 96),
    o("b19", "other", "🎈", "Balloon & flower decoration, 35% off for bookings today", "Birthday or anniversary setup at home, done in 2 hours.", 4000, 2600, "3 bookings", 12 * H, 72),
    o("b20", "makeup", "💄", "Party makeup at home, 30% off this evening", "HD makeup and hairstyle. 5 to 9 PM slots.", 2500, 1750, "2 slots", 7 * H, 58),
    o("b8", "beauty", "💅", "Manicure + pedicure combo at ₹499 today", "Normally ₹899. Walk in before 7 PM.", 899, 499, "10 slots", 9 * H, 64),
    o("b17", "other", "🧺", "Laundry and ironing 30% off today", "Drop before 6 PM, ready tomorrow morning. Free pickup within 2 km.", 300, 210, "Today only", 8 * H, 87),
    o("b16", "shops", "🥬", "Fresh vegetables 30% off till closing", "Today's stock of vegetables and fruits.", 300, 210, "Today's stock", 8 * H, 73),
    o("b16", "shops", "🍚", "Rice + dal + oil combo, 20% off today", "5 kg rice, 1 kg toor dal, 1 L oil.", 900, 720, "25 combos", 12 * H, 58),
    // job openings at the partner's own shop (local ads, shown within 10 km)
    o("b16", "jobs", "🛵", "Delivery person with own bike", "Home delivery within 3 km of Indiranagar Kirana Stores. Fuel paid.", 15000, 15000, "Pay per month", 4 * H, 66),
  ];
  const leads = [
    { id: rid(), offerId: offers[0].id, businessId: "b1", customerId: "x1", name: "Ravi Kumar", phone: "9876543210", status: "new", createdAt: n - 12 * 60000 },
    { id: rid(), offerId: offers[0].id, businessId: "b1", customerId: "x2", name: "Ananya S", phone: "9123456780", status: "contacted", createdAt: n - 48 * 60000 },
    { id: rid(), offerId: offers[1].id, businessId: "b1", customerId: "x3", name: "Mohammed Irfan", phone: "9986012345", status: "new", createdAt: n - 110 * 60000 },
  ];
  const archive = [
    { id: rid(), ownerId: "u-own", businessName: "Sunrise Bakery", title: "Diwali sweets box", category: "food", emoji: "🪔", origPrice: 900, price: 540, views: 410, leads: 23, status: "live", createdAt: n - 25 * D, endsAt: n - 20 * D },
    { id: rid(), ownerId: "u-own", businessName: "Sunrise Bakery", title: "Birthday cakes, 30% off", category: "food", emoji: "🎂", origPrice: 1200, price: 840, views: 176, leads: 9, status: "ended", createdAt: n - 14 * D, endsAt: n - 12 * D },
  ];
  const reviews = [
    { id: "b1_x1", businessId: "b1", customerId: "x1", name: "Ravi", rating: 5, text: "Cakes were fresh and the owner kept them aside for me. Great deal.", offerTitle: offers[0].title, status: "published", createdAt: n - 3 * D, reply: { text: "Thank you Ravi, see you again!", at: n - 2 * D } },
    { id: "b1_x2", businessId: "b1", customerId: "x2", name: "Ananya", rating: 4, text: "Good pastries. Came a bit late so fewer choices.", offerTitle: offers[0].title, status: "published", createdAt: n - 6 * D, reply: null },
  ];
  biz[0].rating = { avg: 4.5, count: 2 };
  // the demo customer's history, so My savings has something to show
  const contacts = [[0, "Called", 2 * D], [2, "WhatsApp", 9 * D], [3, "Viewed number", 35 * D], [6, "Shared my number", 70 * D], [7, "Called", 100 * D]]
    .map(([i, how, ago]) => ({ customerId: "u-cust", offerId: offers[i].id, how, at: n - ago, snap: { title: offers[i].title, category: offers[i].category, price: offers[i].price, origPrice: offers[i].origPrice, businessId: offers[i].businessId } }));
  const support = [{ id: "s1", userId: "u-cust", role: "customer", topic: "Using the app", status: "answered", createdAt: n - 2 * D, updatedAt: n - D,
    messages: [{ fromStaff: false, body: "How do I share my number with a business?", at: n - 2 * D }, { fromStaff: true, body: "Open the offer and tap \"Share my number\". You'll see exactly who gets it before it's sent.", at: n - D }] }];
  // revenue samples: one paid boost (live), one waiting for payment confirmation, one sponsored banner
  const bo = (i, hours, price, status, paidBy) => ({ id: rid(), offerId: offers[i].id, ownerId: biz.find((x) => x.id === offers[i].businessId).ownerId, hours, price, status, paidBy,
    startsAt: status === "active" ? n - H : null, endsAt: status === "active" ? Math.min(n + (hours - 1) * H, offers[i].endsAt) : null, createdAt: n - H, note: status === "active" ? "UPI ref 4471" : "",
    offerTitle: offers[i].title, businessName: biz.find((x) => x.id === offers[i].businessId).name, city: "Bengaluru" });
  const boosts = [bo(2, 6, 49, "active", "manual"), bo(6, 12, 79, "pending", null)];
  const banners = [{ id: rid(), title: "Weekend at Hotel Grand Residency: 40% off", subtitle: "Book tonight's rooms on LastPick", advertiser: "Hotel Grand Residency", cityKey: "bengaluru",
    offerId: offers[9].id, price: 1500, startsAt: n - D, endsAt: n + 6 * D, active: true, createdAt: n - D }];
  // sample paid plans (activated by the admin after UPI) so the Revenue page has real numbers
  subs.find((x) => x.userId === "o2").provider = "manual"; subs.find((x) => x.userId === "o2").months = 3;
  subs.find((x) => x.userId === "o5").provider = "manual"; subs.find((x) => x.userId === "o5").months = 1;
  subs.push({ userId: "u-cust", plan: "customer", status: "active", months: 1, currentPeriodEnd: n + 20 * D, provider: "manual" },
    { userId: "x1", plan: "customer", status: "active", months: 12, currentPeriodEnd: n + 300 * D, provider: "manual" },
    { userId: "x2", plan: "customer", status: "active", months: 1, currentPeriodEnd: n + 25 * D, provider: "manual" });
  const sales = [["o2", "owner", 1, 499], ["o5", "owner", 1, 499], ["x1", "customer", 1, 99], ["x2", "customer", 1, 99]]
    .map(([userId, plan, months, amount], i) => ({ userId, plan, months, amount, createdAt: n - (i + 1) * H }));
  { const sb = biz.find((b) => b.ownerId === "u-own"); if (sb) sb.trialEndsAt = n + 20 * D; } // the sample shop is in its free month, like partners today
  return { v: 12, sales, config: { freeMode: false }, session: null, users, businesses: biz, subs, offers, leads, contacts, reports: [], photos: {}, archive, reviews, grievances: [], consentLog: [], support, boosts, banners };
}

// the customer test app keeps its own login (csession), so the partner and customer test apps can run side by side
// in one browser and share the same offers (Dec 2026)
const CUST_APP = import.meta.env?.VITE_APP_VARIANT === "customer";
function load() {
  let db;
  try { db = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { db = null; }
  if (db && CUST_APP) { db.__ownerSession = db.session ?? null; db.session = db.csession ?? null; }
  // reseed when empty or when every demo offer has expired
  if (!db || db.v !== 12 || !db.offers.some((o) => o.status === "live" && o.endsAt > Date.now())) {
    const fresh = seed();
    if (db?.session) fresh.session = db.session;
    if (db && CUST_APP) fresh.__ownerSession = db.__ownerSession;
    db = fresh;
    save(db);
  }
  if (tick(db)) save(db);
  return db;
}
// the 5-minute jobs of the real server, in short (Dec 2026): a repeat offer whose day is over waits for its next day
// ("Starts again tomorrow"), goes live at its start time, and when all its days are done it moves to History and
// partner Home asks "Repeat again?"
const istStart = (t) => Math.floor((t + 5.5 * H) / D) * D - 5.5 * H;
function tick(db) {
  const now = Date.now(); let changed = false;
  for (const o of db.offers) {
    if (o.status === "live" && o.endsAt <= now && o.repeat && o.repeat.left > 0 && o.dailyStart != null) {
      let day = istStart(o.endsAt) + D;
      if (o.category === "beauty" && new Date(day + 5.5 * H).getUTCDay() === 2) day += D; // salons: not Tuesday
      Object.assign(o, { status: "scheduled", startsAt: day + o.dailyStart * 60000, endsAt: day + (o.dailyEnd || 23 * 60) * 60000,
        repeat: { ...o.repeat, day: o.repeat.day + 1, left: o.repeat.left - 1 } });
      changed = true;
    }
    if (o.status === "scheduled" && o.startsAt <= now) { o.status = "live"; changed = true; }
    if (o.status === "live" && o.endsAt <= now && o.repeat && o.repeat.left === 0 && !o.archived) {
      const b = db.businesses.find((x) => x.id === o.businessId);
      db.archive = db.archive || [];
      db.archive.push({ id: o.id, ownerId: b?.ownerId, businessName: b?.name, title: o.title, category: o.category, emoji: o.emoji, origPrice: o.origPrice, price: o.price,
        views: o.views, leads: 0, status: "ended", createdAt: o.createdAt, endsAt: o.endsAt, items: (o.items || []).map((x) => (x.po ? `${x.n} (photo)` : `${x.n} ${x.a}>${x.p}`)).join("; "),
        photos: (o.items || []).filter((x) => x.img).map((x) => ({ n: x.n, card: x.ph?.card || "", full: "", cardUrl: x.img })), repeatDays: o.repeat.days, dailyStart: o.dailyStart, renew: null });
      o.status = "ended"; o.archived = true; changed = true;
    }
  }
  for (const b of db.businesses) if (b.hiddenUntil && b.hiddenUntil <= now) { b.hiddenUntil = null; changed = true; }
  return changed;
}
// plan prices by months (same as the server) and the record of every plan sale
const PLAN_PRICES = { customer: { 1: 99 }, owner: { 1: 499 } };
const planPrice = (plan, m) => PLAN_PRICES[plan][1] * Math.max(1, Number(m) || 1);
const recordSale = (db, userId, plan, months) => { db.sales = db.sales || []; db.sales.push({ userId, plan, months, amount: planPrice(plan, months), createdAt: Date.now() }); };
// personal data is masked in admin lists, like the real server
const maskPhone = (p) => { const d = String(p || "").replace(/\D/g, "").slice(-10); return d.length === 10 ? `+91 ${d.slice(0, 2)}•••••${d.slice(-3)}` : (p ? "•••" : ""); };
const maskEmail = (e) => { const [u, dom] = String(e || "").split("@"); return dom ? `${u.slice(0, 2)}•••@${dom}` : (e ? "•••" : ""); };
function save(db) {
  let out = db;
  if (CUST_APP) { out = { ...db, csession: db.session ?? null, session: db.__ownerSession ?? null }; delete out.__ownerSession; }
  try { localStorage.setItem(KEY, JSON.stringify(out)); } catch { /* storage full or blocked */ }
}
function me(db) {
  const u = db.users.find((x) => x.id === db.session);
  if (!u) throw new Error("Please log in");
  return u;
}
function inTrial(db, userId, plan) {
  // no free version: only extra days an admin gave by hand count
  if (plan === "customer") { const u = db.users.find((x) => x.id === userId); return !!u && (u.trialEndsAt || 0) > Date.now(); }
  const b = db.businesses.find((x) => x.ownerId === userId);
  return !!b && b.status === "verified" && (b.trialEndsAt || 0) > Date.now();
}
// like the live app: while the Customer Pass is off (the default), customers see numbers for free
const hasPlan = (db, userId, plan) => (plan === "customer" && !db.config?.customerPass) || inTrial(db, userId, plan) || db.subs.some((s) => s.userId === userId && s.plan === plan && ["active", "cancelled"].includes(s.status) && s.currentPeriodEnd > Date.now());
const isAdmin = (db) => { const u = db.users.find((x) => x.id === db.session); return u?.role === "admin"; };
function staff(db, superOnly = false) {
  const u = db.users.find((x) => x.id === db.session);
  if (u?.role === "admin") return { role: "admin", regions: null, canSee: () => true };
  if (u?.role === "moderator" && !superOnly) {
    // area agent: states, optionally narrowed to cities and/or pincodes
    const cities = u.areaCities || [], pins = u.areaPincodes || [];
    const canSee = (p) => { p = typeof p === "string" ? { state: p } : p || {};
      return (u.regions || []).includes(p.state) && (!cities.length || p.city == null || cities.includes(cityKey(p.city))) && (!pins.length || p.pincode == null || pins.includes(String(p.pincode))); };
    return { role: "moderator", regions: u.regions || [], areaCities: cities, areaPincodes: pins, canSee };
  }
  throw new Error(superOnly ? "Super admins only" : "Admins only");
}
const bizVisible = (db, b) => b && b.status === "verified" && hasPlan(db, b.ownerId, "owner") && !(b.hiddenUntil && b.hiddenUntil > Date.now()); // "Busy": hidden
const pub = (b) => b && ({ id: b.id, name: b.name, category: b.category, rating: b.rating?.count ? b.rating : null, about: b.about, area: b.area, city: b.city, state: b.state, cityKey: b.cityKey, pincode: b.pincode, address: b.address, lat: b.lat, lng: b.lng, status: b.status, instagram: b.instagram || "", youtube: b.youtube || "", phoneHidden: !!b.hidePhone });
// same rules as socialLink() in server/src/shared.js
const demoSocial = (kind, v) => {
  const s = String(v ?? "").trim(); if (!s) return ""; if (s.length > 200) return null;
  if (kind === "instagram") {
    const m = s.match(/^(?:https?:\/\/)?(?:www\.|m\.)?instagram\.com\/([A-Za-z0-9._]{1,30})\/?(?:\?.*)?$/i) || s.match(/^@?([A-Za-z0-9._]{1,30})$/);
    return m && /[A-Za-z]/.test(m[1]) && !["p", "reel", "explore", "accounts"].includes(m[1].toLowerCase()) ? `https://instagram.com/${m[1]}` : null;
  }
  let m = s.match(/^@([A-Za-z0-9._-]{3,30})$/); if (m) return `https://youtube.com/@${m[1]}`;
  m = s.match(/^(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\/((?:@|c\/|channel\/|user\/)[A-Za-z0-9._-]{2,60})\/?(?:\?.*)?$/i);
  return m ? `https://youtube.com/${m[1]}` : null;
};
const boostLive = (db, id) => (db.boosts || []).some((x) => x.offerId === id && x.status === "active" && x.endsAt > Date.now());
// the India-time day, "2026-12-22" (one edit a day per post)
const istDay = (t = Date.now()) => new Date(t + 5.5 * 3600000).toISOString().slice(0, 10);
const withBiz = (db, o) => ({ ...o, featured: boostLive(db, o.id), business: pub(db.businesses.find((b) => b.id === o.businessId)) });
let lastSession = (() => { try { return JSON.parse(localStorage.getItem(KEY) || "null")?.session || null; } catch { return null; } })(); // the clock restarts only when the login changes
const emit = () => { const s = load().session || null; if (s !== lastSession) { lastSession = s; loginClock(!!s); } listeners.forEach((cb) => cb()); };
// working hours 6 AM - 11 PM India time; hotels stay open 24x7; hiring ads and local sales only within 10 km
const ALWAYS_OPEN = []; // no 24×7 categories
const LOCAL_ONLY = ["jobs"];
const tonight = () => Math.floor((Date.now() + 5.5 * H) / D) * D - 5.5 * H + D;
const night = () => { const h = new Date(Date.now() + 5.5 * H).getUTCHours(); return h < 4 || h >= 23; };
const openNow = (o) => !night() || runs24x7(o.category);
const listedNow = (o, now = Date.now()) => (o.status === "live" && o.endsAt > now && openNow(o)) || (o.status === "scheduled" && o.repeat?.day > 1 && o.startsAt > now);
const upFlag = (o) => (o.status === "scheduled" && o.repeat?.day > 1 && o.startsAt > Date.now() ? { ...o, upcoming: true } : o);
const snapOf = (db, c) => c.snap || (() => { const o = db.offers.find((x) => x.id === c.offerId); return o ? { title: o.title, category: o.category, price: o.price, origPrice: o.origPrice, businessId: o.businessId } : null; })();
const monthsBack = (rows, field) => {
  const out = []; const d0 = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(d0.getFullYear(), d0.getMonth() - i, 1);
    const key = d.toISOString().slice(0, 7);
    out.push({ month: key, label: d.toLocaleString("en-IN", { month: "short" }), [field]: rows.filter((r) => r.month === key).reduce((s, r) => s + r[field], 0), customers: rows.filter((r) => r.month === key).length, deals: rows.filter((r) => r.month === key).length });
  }
  return out;
};
function rerate(db, businessId) {
  const b = db.businesses.find((x) => x.id === businessId); if (!b) return;
  const rs = db.reviews.filter((r) => r.businessId === businessId && r.status === "published");
  b.rating = { avg: rs.length ? Math.round((rs.reduce((n, r) => n + r.rating, 0) / rs.length) * 10) / 10 : 0, count: rs.length };
}
const DEMO_PACKS = { shops: [{ days: 15, price: 299 }, { days: 30, price: 499 }], rooms: [{ days: 15, price: 299 }, { days: 30, price: 499 }],
  ads: [{ days: 5, price: 149 }, { days: 15, price: 349 }, { days: 30, price: 599 }], rentals: [{ days: 15, price: 249 }, { days: 30, price: 499 }] };
const demoPlans = (db) => ({ ...DEMO_PACKS, ...(db?.settings?.plans || {}) });
const settingsOut = (db) => ({ plans: demoPlans(db), planDefaults: DEMO_PACKS, singleDevice: db.settings?.singleDevice !== false, mapsOn: db.settings?.mapsOn !== false, myPhotos: db.settings?.myPhotos === true, offerVideos: db.settings?.offerVideos === true, freeMode: db.settings?.freeMode !== false, customerPass: !!db.settings?.customerPass,
  maintenance: db.settings?.maintenance || { on: false, from: null, until: null, apps: ["customer", "partner"], message: "" }, notices: demoNotices(db) });
const NO_NOTICES = { update: { customer: { latest: null, at: null }, partner: { latest: null, at: null } }, messages: [] };
const demoNotices = (db) => ({ ...NO_NOTICES, ...(db.settings?.notices || {}), messages: db.settings?.notices?.messages || [] });
const noticesState = (n, now = Date.now()) => ({ update: n.update, messages: n.messages.filter((m) => (m.from == null || now >= m.from) && (m.until == null || now < m.until)).sort((a, b) => (b.at || 0) - (a.at || 0)) });
// admin filter: { state, city, pincode, category, q, plan } over the businesses this staff member can see
function demoBizFilter(db, s, f = {}) {
  const q = String(f.q || "").toLowerCase(), digits = q.replace(/\D/g, "");
  return db.businesses.filter((b) => s.canSee(b) && (!f.state || b.state === f.state) && (!f.city || (b.city || "").toLowerCase() === String(f.city).toLowerCase())
    && (!f.pincode || b.pincode === f.pincode) && (!f.category || b.category === f.category || (b.categories || []).includes(f.category))
    && (!q || (b.name || "").toLowerCase().includes(q) || (db.users.find((u) => u.id === b.ownerId)?.name || "").toLowerCase().includes(q) || (digits.length >= 6 && (b.phone || "").includes(digits))));
}
const subOut = (s) => s && ({ ...s, active: ["active", "cancelled"].includes(s.status) && s.currentPeriodEnd > Date.now() });

export const api = {
  mode: "demo",

  async getSession() {
    const db = load();
    const u = db.users.find((x) => x.id === db.session);
    return u ? { user: { id: u.id, email: u.email } } : null;
  },
  onAuthChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
  async signIn(email, password) {
    await wait();
    const db = load();
    const u = db.users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase() && x.password === password);
    if (!u) throw new Error("Wrong email or password");
    db.session = u.id; save(db); emit();
  },
  async signUp({ email, password, name, phone, consent }) {
    await wait();
    const db = load();
    if (db.users.some((x) => x.email.toLowerCase() === email.trim().toLowerCase())) throw new Error("An account with this email already exists");
    const u = { id: "u-" + rid(), email: email.trim(), password, name, phone: indianPhone(phone) || phone, role: "user", createdAt: Date.now(), trialEndsAt: null, consent: consent ? CONSENT_VERSION : null };
    if (consent) db.consentLog.push({ userId: u.id, kind: "user", version: CONSENT_VERSION, items: consent.items || [], at: Date.now() });
    db.users.push(u); db.session = u.id; save(db); emit();
    return { needsConfirmation: false };
  },
  async resetPassword() { await wait(); },
  // ---------- one-time codes (demo: the code is always 123456) ----------
  async sendPhoneOtp(phone) { await wait(300); const p = indianPhone(phone); if (!p) throw new Error("Please enter a valid Indian mobile number"); this._otp = { kind: "phone", value: p }; return { sent: true, to: "your e-mail" }; },
  async sendResetCode() { await wait(300); return { sent: true, to: "your e-mail" }; },
  async sendEmailOtp(email) { await wait(300); if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error("Please enter a valid e-mail address"); this._otp = { kind: "email", value: email.trim().toLowerCase() }; },
  async verifyPhoneOtp(phone, code) { return this._verifyOtp(code); },
  async verifyEmailOtp(email, code) { return this._verifyOtp(code); },
  async _verifyOtp(code) {
    await wait(300);
    if (!this._otp) throw new Error("Ask for a code first");
    if (String(code) !== "123456") throw new Error("That code is not right. Check it and try again.");
    const db = load(); const { kind, value } = this._otp;
    let u = db.users.find((x) => (kind === "phone" ? x.phone === value : (x.email || "").toLowerCase() === value));
    const isNew = !u;
    if (!u) { u = { id: "u-" + rid(), email: kind === "email" ? value : "", phone: kind === "phone" ? value : "", role: "user", createdAt: Date.now(), needsProfile: true }; db.users.push(u); }
    db.session = u.id; this._otp = null; save(db); emit();
    return { isNew };
  },
  async completeProfile({ name, phone, email, consent }) {
    await wait();
    const db = load(); const u = me(db);
    Object.assign(u, { name, phone: u.phone || indianPhone(phone) || phone, email: u.email || (email || "").trim(), needsProfile: false, consent: CONSENT_VERSION });
    db.consentLog.push({ userId: u.id, kind: "user", version: CONSENT_VERSION, items: consent?.items || [], at: Date.now() });
    save(db); emit();
  },
  async signOut() { const db = load(); db.session = null; save(db); emit(); },
  async checkSession() { return true; },
  async profilePhotoFrom(file) { return new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(file); }); },
  async myPhoto() { return null; },
  async setMyPhoto() {},
  async adminUserPhoto() { return null; },
  async checkEmailCode() { return { ok: true }; },
  async phoneStatus() { return { verified: false }; },
  async sendMyPhoneCode() { return { sent: true, channel: "whatsapp", expiresIn: 600 }; },
  async verifyMyPhone() { return { verified: true }; },
  async getProfile() {
    const u = me(load());
    if (u.needsProfile) return { id: u.id, needsProfile: true, name: "", phone: u.phone || "", email: u.email || "", role: "user", regions: [] };
    return { trialEndsAt: u.trialEndsAt || null, id: u.id, name: u.name, phone: u.phone, email: u.email, role: u.role, regions: u.regions || [], areaCities: u.areaCities || [], areaPincodes: u.areaPincodes || [], consentVersion: u.consent || null, partnerConsentVersion: u.partnerConsent || null };
  },
  async updateProfile({ name, phone }) { const db = load(); const u = me(db); u.name = name; u.phone = indianPhone(phone) || phone; save(db); },

  async mySubscriptions() {
    const db = load(); const u = me(db);
    const find = (p) => subOut(db.subs.find((s) => s.userId === u.id && s.plan === p));
    return { customer: find("customer"), owner: find("owner") };
  },
  async subscribe(plan, _profile, days = 30) {
    await wait(700);
    const db = load(); const u = me(db);
    let s = db.subs.find((x) => x.userId === u.id && x.plan === plan);
    if (!s) { s = { userId: u.id, plan, provider: "demo" }; db.subs.push(s); }
    // like the real server: the day of payment is Day 1, the plan runs till 11:59 PM India time on its last day;
    // a top-up (same pack only) adds the days after the current last day
    const IST = 5.5 * H, endOfDay = (t) => (Math.floor((t + IST) / D) + 1) * D - IST - 1000;
    const running = s.status === "active" && s.currentPeriodEnd > Date.now();
    if (running && s.packDays && s.packDays !== days) throw new Error(`Your ${s.packDays}-day plan is running. Top up with ${s.packDays} more days, or pick another pack after it ends.`);
    if (running) s.currentPeriodEnd = endOfDay(s.currentPeriodEnd) + days * D;
    else { s.currentPeriodEnd = endOfDay(Date.now()) + (days - 1) * D; s.periodStart = Date.now(); s.packDays = days; }
    s.status = "active";
    save(db);
  },
  async cancelPlan(plan) {
    const db = load(); const u = me(db);
    const s = db.subs.find((x) => x.userId === u.id && x.plan === plan);
    if (s) s.status = "cancelled";
    save(db);
  },

  // rentals: the demo keeps listings in memory only
  async myRentals() { return (this._rentals || []).map((l) => ({ ...l, cover: l.photos?.[0]?.url || null })); },
  async myRental(id) { return (this._rentals || []).find((x) => x.id === id) || null; },
  async createRental(f) { const l = { ...f, id: "r" + Date.now(), status: "draft", photos: [], video: null, views: 0, calls: 0, createdAt: Date.now() }; (this._rentals ||= []).unshift(l); return l; },
  async updateRental(id, f) { const l = (this._rentals || []).find((x) => x.id === id); Object.assign(l, f); return l; },
  async addRentalMedia(id, file, kind) {
    const l = (this._rentals || []).find((x) => x.id === id); const url = URL.createObjectURL(file);
    if (kind === "video") l.video = { id: "v" + Date.now(), url }; else l.photos.push({ id: "p" + Date.now(), url });
    return { photos: l.photos, video: l.video };
  },
  async removeRentalMedia(id, mid) { const l = (this._rentals || []).find((x) => x.id === id); l.photos = l.photos.filter((p) => p.id !== mid); if (l.video?.id === mid) l.video = null; return { photos: l.photos, video: l.video }; },
  async publishRental(id, days) { const l = (this._rentals || []).find((x) => x.id === id); Object.assign(l, { status: "live", days, startsAt: Date.now(), endsAt: Date.now() + days * 86400000 }); return { live: true }; },
  async closeRental(id) { const l = (this._rentals || []).find((x) => x.id === id); Object.assign(l, { status: "closed", closedReason: l.kind === "work" ? "leased" : "rented", closedAt: Date.now() }); return l; },
  async reopenRental(id) { const l = (this._rentals || []).find((x) => x.id === id); Object.assign(l, { status: "live", closedReason: null }); return l; },
  async removeRental(id) { this._rentals = (this._rentals || []).filter((x) => x.id !== id); return { removed: true }; },
  async rentalsNear() { return []; },
  async rental() { return null; },
  async rentalContact() { return { phone: "9000000000", whatsapp: true }; },
  async myBusiness() {
    const db = load(); const u = me(db);
    const b = db.businesses.find((x) => x.ownerId === u.id);
    return b ? { ...b, trialEndsAt: b.trialEndsAt || null } : null;
  },
  async resolveMapLink() { return { lat: 17.4935, lng: 78.3918 }; },
  async setSocial({ instagram, youtube, hidePhone }) {
    await wait(); const db = load(); const u = me(db); const b = db.businesses.find((x) => x.id === u.id || x.ownerId === u.id);
    if (!b) throw new Error("Register your shop first");
    const ig = demoSocial("instagram", instagram), yt = demoSocial("youtube", youtube);
    if (ig === null) throw new Error("Enter your Instagram page, like instagram.com/yourshop or @yourshop");
    if (yt === null) throw new Error("Enter your YouTube channel, like youtube.com/@yourshop");
    if (hidePhone && !ig && !yt) throw new Error("Add your Instagram or YouTube link first, so customers can reach you");
    b.instagram = ig; b.youtube = yt; b.hidePhone = !!hidePhone; save(db); return b;
  },
  async setPlaceName(city) {
    await wait(); const db = load(); const u = me(db); const b = db.businesses.find((x) => x.id === u.id || x.ownerId === u.id);
    const c = String(city || "").trim().replace(/\s+/g, " ").slice(0, 80);
    if (!b) throw new Error("Register your shop first"); if (c.length < 2) throw new Error("Type your town or city name");
    b.city = c; b.cityKey = c.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); save(db); return b;
  },
  async saveBusiness(b) {
    await wait();
    const db = load(); const u = me(db);
    const fields = { name: b.name, category: b.category, categories: [...new Set([b.category, ...(b.categories || [])].filter(Boolean))].slice(0, 3), about: b.about, address: b.address, area: b.area, city: b.city, state: b.state, cityKey: cityKey(b.city),
      pincode: String(b.pincode || "").trim(),
      lat: b.lat, lng: b.lng, phone: indianPhone(b.phone) || b.phone, whatsapp: !!b.whatsapp };
    let x = db.businesses.find((y) => y.ownerId === u.id);
    // shop details are locked after registration (a change request goes to the LastPick team)
    if (x && x.status !== "rejected") { for (const k of ["name", "address", "area", "phone", "pincode", "city", "state", "cityKey", "lat", "lng"]) delete fields[k]; }
    if (x) Object.assign(x, fields);
    else { x = { id: "b-" + rid(), ownerId: u.id, status: "pending", statusNote: "", reportCount: 0, createdAt: Date.now(), ...fields }; db.businesses.push(x); }
    save(db);
    return x.id;
  },

  async myChangeRequests() {
    const db = load(); const u = me(db); const b = db.businesses.find((x) => x.ownerId === u.id);
    return (db.changeRequests || []).filter((r) => b && r.businessId === b.id);
  },
  async requestChange(field, details, reason) {
    await wait();
    const db = load(); const u = me(db); const b = db.businesses.find((x) => x.ownerId === u.id);
    if (!b) throw new Error("Register your business first.");
    if (String(details || "").trim().length < 3) throw new Error("Write the new details");
    if (String(reason || "").trim().length < 3) throw new Error("Write the reason for the change");
    db.changeRequests ||= [];
    if (db.changeRequests.some((r) => r.businessId === b.id && r.field === field && r.status === "open")) throw new Error("You already have a request for this waiting. Our team will get back to you.");
    const r = { id: rid(), businessId: b.id, businessName: b.name, city: b.city, field, details: details.trim(), reason: reason.trim(), status: "open", note: "", createdAt: Date.now(), decidedAt: null };
    db.changeRequests.unshift(r); save(db); return r;
  },
  async adminChangeRequests(status = "open") {
    const db = load();
    return (db.changeRequests || []).filter((r) => r.status === status).map((r) => {
      const b = db.businesses.find((x) => x.id === r.businessId) || {};
      return { ...r, businessName: b.name, city: b.city, current: { name: b.name, phone: b.phone, address: [b.address, b.area, b.city, b.pincode].filter(Boolean).join(", "), area: b.area }[r.field] ?? null };
    });
  },
  async adminResolveChange(id, status, note = "") {
    const db = load(); const r = (db.changeRequests || []).find((x) => x.id === id && x.status === "open");
    if (!r) throw new Error("This request is already closed");
    Object.assign(r, { status, note, decidedAt: Date.now() }); save(db); return r;
  },

  async listLive(city) {
    await wait(80);
    const db = load(), now = Date.now();
    return db.offers.filter((o) => listedNow(o, now) && !LOCAL_ONLY.includes(o.category))
      .map((o) => withBiz(db, upFlag(o))).filter((o) => o.business?.cityKey === city && bizVisible(db, db.businesses.find((b) => b.id === o.businessId)))
      .sort((a, b) => a.endsAt - b.endsAt);
  },
  async listNearby(lat, lng, radiusKm) {
    await wait(80);
    const db = load(), now = Date.now();
    return db.offers.filter((o) => listedNow(o, now)).map((o) => withBiz(db, upFlag(o)))
      .filter((o) => bizVisible(db, db.businesses.find((b) => b.id === o.businessId)) && o.business?.lat != null
        && distanceKm({ lat, lng }, o.business) <= (LOCAL_ONLY.includes(o.category) ? Math.min(radiusKm, 10) : radiusKm))
      .sort((a, b) => a.endsAt - b.endsAt);
  },
  async liveCount(where) {
    const list = where.pincode ? await this.listByPincode(where.pincode) : where.city ? await this.listLive(where.city) : await this.listNearby(where.lat, where.lng, where.radius);
    const byCategory = {};
    for (const o of list) if (o.category !== "jobs" && !o.upcoming) byCategory[o.category] = (byCategory[o.category] || 0) + 1;
    return { total: Object.values(byCategory).reduce((a, b) => a + b, 0), byCategory };
  },
  // Dec 2026: the 59 districts (a demo shop's district comes from its town)
  async listByDistrict(key) {
    await wait(80);
    const db = load(), now = Date.now();
    return db.offers.filter((o) => listedNow(o, now)).map((o) => withBiz(db, upFlag(o)))
      .filter((o) => (o.business?.district || districtOfTown(o.business?.city)) === key && bizVisible(db, db.businesses.find((b) => b.id === o.businessId)))
      .sort((a, b) => a.endsAt - b.endsAt);
  },
  async districts() {
    const db = load(), now = Date.now(), n = {};
    for (const o of db.offers) if (listedNow(o, now)) { const b = db.businesses.find((x) => x.id === o.businessId); const k = b && (b.district || districtOfTown(b.city)); if (k) n[k] = (n[k] || 0) + 1; }
    return DISTRICTS.map(({ key, name, state }) => ({ key, name, state, liveOffers: n[key] || 0 }));
  },
  async ownerStillOn(id) { const db = load(); const o = db.offers.find((x) => x.id === id); if (o) { o.endsAt = Date.now() + 37 * 86400000; o.askStillOn = false; } save(db); },
  async adminShops() { return []; },
  async shop(id) {
    const db = load(), now = Date.now(), b = db.businesses.find((x) => x.id === id);
    if (!b) throw new Error("Shop not found");
    const posts = db.offers.filter((o) => o.businessId === id && listedNow(o, now)).map((o) => withBiz(db, upFlag(o)));
    return { shop: { id: b.id, name: b.name, category: b.category, address: b.address || "", area: b.area || "", city: b.city, lat: b.lat, lng: b.lng }, posts, counts: { posts: posts.length, photos: 0, videos: 0 } };
  },
  async googleSignIn() { throw new Error("Google sign-in works on the live app only"); },
  async hydAreas() { return { zones: HYD_ZONES, districts: HYD_DISTRICTS, total: 0, areas: HYD_AREAS.map((a) => ({ ...a, liveOffers: 0 })) }; },
  async adminSetHydArea() { return { ok: true }; },
  async adminAddHydArea() { throw new Error("Adding areas works on the live app only"); },
  async adminAddShop() { throw new Error("Adding shops works on the live app only"); },
  async adminSetDistrict() { return { ok: true }; },
  async adminShopStillOn() { return { ok: true, offers: 0 }; },
  async adminShopPhoto() { throw new Error("Adding shops works on the live app only"); },
  async adminShopOffer() { throw new Error("Adding shops works on the live app only"); },
  async listByPincode(pin) {
    await wait(80);
    const db = load(), now = Date.now();
    return db.offers.filter((o) => listedNow(o, now)).map((o) => withBiz(db, upFlag(o)))
      .filter((o) => o.business?.pincode === String(pin) && bizVisible(db, db.businesses.find((b) => b.id === o.businessId)))
      .sort((a, b) => a.endsAt - b.endsAt);
  },
  async getConfig() {
    const db = load();
    // the same built-in pictures as the real server ("@categories/..." ship inside the app)
    const five = (n) => [1, 2, 3, 4, 5].map((k) => `@categories/${n}-${k}.webp`);
    const categoryPhotos = Object.fromEntries(["food", "bakery", "icecream", "stay", "beauty", "makeup", "photography", "fashion", "appliances", "bus", "rentals", "ads"].map((c) => [c, five(c)]));
    categoryPhotos.pets = five("pets").slice(0, 4);
    const offerPhotos = { food: { veg: five("food-veg"), nonveg: five("food-nonveg") }, bakery: five("bakery-offer"), icecream: five("icecream-offer"),
      ...Object.fromEntries(["stay", "beauty", "makeup", "photography", "fashion", "appliances"].map((c) => [c, `@categories/${c}-offer.webp`])) };
    return { freeMode: db.settings?.freeMode !== false, mapsOn: db.settings?.mapsOn !== false, myPhotos: db.settings?.myPhotos === true, offerVideos: db.settings?.offerVideos === true, customersFree: !db.config?.customerPass, night: night(), hours: { open: 4, close: 23 }, alwaysOpen: ALWAYS_OPEN, packs: demoPlans(db), notices: noticesState(demoNotices(db)), categoryPhotos, offerPhotos };
  },
  async adminSettings() { const db = load(); staff(db); return settingsOut(db); },
  async adminPartnerEmailPreview() { const db = load(); staff(db, true); const l = db.businesses.filter((b) => b.status === "verified").map((b) => ({ b, u: db.users.find((u) => u.id === (b.ownerId || b.id)) })).filter((x) => x.u?.email);
    return { count: l.length, sample: l.slice(0, 5).map((x) => ({ name: x.u.name, email: maskEmail(x.u.email) })) }; },
  async adminPartnerEmail(subject, message, expect) { const pv = await this.adminPartnerEmailPreview(); if (expect !== pv.count) throw new Error("The list of partners changed. Preview again."); return { queued: pv.count }; },
  async adminOfferNames() { return []; },
  async signUpAvailable(email, phone) { const db = load(); return { emailTaken: db.users.some((u) => u.email.toLowerCase() === String(email).toLowerCase()), phoneTaken: !!phone && db.users.some((u) => u.phone && u.phone.slice(-10) === String(phone).replace(/\D/g, "").slice(-10)) }; },
  async setAdminSettings(v) {
    const db = load(); staff(db, true); const s = { ...(db.settings || {}) };
    for (const k of ["singleDevice", "freeMode", "customerPass", "mapsOn", "myPhotos", "offerVideos"]) if (typeof v[k] === "boolean") s[k] = v[k];
    if (v.plans === null) delete s.plans; else if (v.plans && typeof v.plans === "object") s.plans = Object.fromEntries(Object.entries(v.plans).map(([g, l]) => [g, [...l].sort((a, b) => a.days - b.days)]));
    if (v.maintenance && typeof v.maintenance === "object") {
      const m = { ...(s.maintenance || { on: false, from: null, until: null, apps: ["customer", "partner"], message: "" }), ...v.maintenance };
      if (v.maintenance.endNow) { m.on = false; m.from = null; m.until = null; }
      delete m.endNow; s.maintenance = m;
    }
    if (v.notices && typeof v.notices === "object") {
      const cur = JSON.parse(JSON.stringify(demoNotices(db))), u = v.notices.update;
      const versionOf = (x) => { const t = String(x ?? "").trim().replace(/^v/i, ""); return /^\d+(\.\d+){0,3}$/.test(t) ? t : null; };
      if (u) for (const a of ["customer", "partner"]) if (u[a]) {
        if ("latest" in u[a]) { cur.update[a].latest = u[a].latest === null || u[a].latest === "" ? null : versionOf(u[a].latest); cur.update[a].at = Date.now(); }
      }
      if (v.notices.addMessage) {
        const m = v.notices.addMessage; if (!String(m.text || "").trim()) throw new Error("Type the message first");
        cur.messages.push({ id: Date.now().toString(36), text: String(m.text).trim(), apps: m.apps?.length ? m.apps : ["customer", "partner"], from: m.from ?? null, until: m.until ?? null, at: Date.now() });
      }
      if (v.notices.removeMessage) cur.messages = cur.messages.filter((x) => x.id !== v.notices.removeMessage);
      s.notices = cur;
    }
    db.settings = s; save(db); return settingsOut(db);
  },
  async adminAreas() {
    const db = load(); const s = staff(db);
    const bs = db.businesses.filter((b) => s.canSee(b) && b.state);
    return { states: [...new Set(bs.map((b) => b.state))].sort(),
      cities: [...new Map(bs.filter((b) => b.city).map((b) => [b.state + "|" + b.city, { state: b.state, city: b.city }])).values()],
      pincodes: [...new Map(bs.filter((b) => b.pincode).map((b) => [b.pincode, { pincode: b.pincode, area: b.area, city: b.city, state: b.state }])).values()] };
  },
  async adminSetConfig() { const db = load(); staff(db, true); throw new Error("There is no free version. Turn plans on for people in Admin → Plans."); },
  async listCities() {
    const db = load(), now = Date.now(), map = {};
    db.businesses.forEach((b) => { if (b.cityKey && !map[b.cityKey]) map[b.cityKey] = { key: b.cityKey, name: b.city, state: b.state, lat: b.lat, lng: b.lng, liveOffers: 0 }; });
    db.offers.forEach((o) => {
      const b = db.businesses.find((x) => x.id === o.businessId);
      if (b && map[b.cityKey] && o.status === "live" && o.endsAt > now && bizVisible(db, b)) map[b.cityKey].liveOffers++;
    });
    return Object.values(map).sort((a, b) => b.liveOffers - a.liveOffers);
  },
  async getOfferPhoto(id) { return load().photos?.[id] || null; },
  async myArchive() {
    const db = load(); const u = me(db);
    return (db.archive || []).filter((a) => a.ownerId === u.id).sort((a, b) => b.endsAt - a.endsAt);
  },
  async getOffer(id) {
    const db = load(); const o = db.offers.find((x) => x.id === id);
    if (!o) return null;
    const b = db.businesses.find((x) => x.id === o.businessId);
    if (b?.ownerId !== db.session && !bizVisible(db, b)) return null; // hidden ("Busy") or not verified
    return withBiz(db, upFlag(o));
  },
  // "Busy" switch and "Repeat again?" (Dec 2026), like the real server
  async setVisibility(hide) {
    await wait();
    const db = load(); const u = me(db); const b = db.businesses.find((x) => x.ownerId === u.id);
    const now = Date.now(), nextOpen = istStart(now) + 4 * H + (now >= istStart(now) + 4 * H ? D : 0);
    b.hiddenUntil = hide === "1h" ? now + H : hide === "2h" ? now + 2 * H : hide === "today" ? nextOpen : hide === "manual" ? Date.UTC(2100, 0, 1) : null;
    save(db); return { hiddenUntil: b.hiddenUntil };
  },
  async setCalls(on) {
    await wait();
    const db = load(); const u = me(db); const b = db.businesses.find((x) => x.ownerId === u.id);
    b.callsOff = !on; save(db); return { callsOff: b.callsOff };
  },
  async myRenewals() {
    const db = load(); const u = me(db);
    return (db.archive || []).filter((a) => a.ownerId === u.id && a.repeatDays > 1 && a.renew == null && a.endsAt > Date.now() - 3 * D).sort((a, b) => b.endsAt - a.endsAt).slice(0, 5);
  },
  async answerRenewal(id, answer) {
    const db = load(); const u = me(db);
    const a = (db.archive || []).find((x) => x.id === id && x.ownerId === u.id);
    if (!a) throw new Error("Offer not found");
    a.renew = answer; save(db); return { ok: true };
  },
  // My photos (demo): saved product photos, up to 30; the pictures are kept as data URLs in this browser
  async myPhotos() {
    const db = load(); const u = me(db);
    return (db.myPhotos || []).filter((x) => x.ownerId === u.id).sort((a, b) => b.createdAt - a.createdAt).map(({ id, name, card, full, cardUrl }) => ({ id, name, card, full, cardUrl }));
  },
  async addMyPhoto(p) {
    await wait();
    const db = load(); const u = me(db);
    db.myPhotos = db.myPhotos || [];
    if (db.myPhotos.filter((x) => x.ownerId === u.id).length >= 30) throw new Error("You can save up to 30 photos. Delete one first.");
    const have = db.myPhotos.find((x) => x.ownerId === u.id && x.card === p.card);
    if (have) return have;
    const it = { id: rid(), ownerId: u.id, name: String(p.name || "").trim().slice(0, 40), card: p.card, full: p.full, cardUrl: window.__demoPhotos?.[p.card] || p.cardUrl || "", createdAt: Date.now() };
    db.myPhotos.push(it); save(db);
    return it;
  },
  async updateMyPhoto(id, p) {
    await wait();
    const db = load(); const u = me(db);
    const it = (db.myPhotos || []).find((x) => x.id === id && x.ownerId === u.id);
    if (!it) throw new Error("Photo not found");
    if (p.name != null) it.name = String(p.name).trim().slice(0, 40);
    if (p.card && p.full) { it.card = p.card; it.full = p.full; it.cardUrl = window.__demoPhotos?.[p.card] || p.cardUrl || it.cardUrl; }
    save(db);
    return it;
  },
  async removeMyPhoto(id) { const db = load(); const u = me(db); db.myPhotos = (db.myPhotos || []).filter((x) => !(x.id === id && x.ownerId === u.id)); save(db); },
  async myItems() {
    const db = load(); const u = me(db);
    return (db.myItems || []).filter((x) => x.ownerId === u.id).sort((a, b) => b.createdAt - a.createdAt).map(({ id, name }) => ({ id, name }));
  },
  async addMyItem(name) {
    const db = load(); const u = me(db);
    name = String(name || "").replace(/[;>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
    if (name.length < 2) throw new Error("Give the item a name");
    db.myItems = db.myItems || [];
    const have = db.myItems.find((x) => x.ownerId === u.id && x.name.toLowerCase() === name.toLowerCase());
    if (have) return { id: have.id, name: have.name };
    if (db.myItems.filter((x) => x.ownerId === u.id).length >= 50) throw new Error("You can keep up to 50 items. Remove one first.");
    const it = { id: rid(), ownerId: u.id, name, createdAt: Date.now() };
    db.myItems.push(it); save(db);
    return { id: it.id, name };
  },
  async removeMyItem(id) {
    const db = load(); const u = me(db);
    db.myItems = (db.myItems || []).filter((x) => !(x.id === id && x.ownerId === u.id)); save(db);
    return { removed: true };
  },
  async myOffers() {
    const db = load(); const u = me(db);
    const b = db.businesses.find((x) => x.ownerId === u.id);
    return b ? db.offers.filter((o) => o.businessId === b.id).sort((a, c) => c.createdAt - a.createdAt).map((o) => ({ ...withBiz(db, o), editedToday: o.editedOn === istDay() })) : [];
  },
  async uploadOfferPhoto(p) {
    await new Promise((r) => setTimeout(r, 900)); // like a real upload
    const id = Math.random().toString(16).slice(2, 14).padEnd(12, "0"), t = Date.now().toString(36), ext = p.card.startsWith("data:image/webp") ? "webp" : "jpg";
    window.__demoPhotos = { ...(window.__demoPhotos || {}), [`db:offers/demo/card-${t}-${id}.${ext}`]: p.card, [`db:offers/demo/full-${t}-${id}.${ext}`]: p.full };
    return { photo: { card: `db:offers/demo/card-${t}-${id}.${ext}`, full: `db:offers/demo/full-${t}-${id}.${ext}` }, cardUrl: p.card, fullUrl: p.full };
  },
  async createOffer(o) {
    await wait();
    const db = load(); const u = me(db);
    const b = db.businesses.find((x) => x.ownerId === u.id);
    if (!b) throw new Error("Set up your business first");
    if (b.status !== "verified") throw new Error("Only verified partners can post. Our team checks every business, usually within 1 working day.");
    if (!hasPlan(db, u.id, "owner")) throw new Error("Business Pro is not active. Pick a plan to post offers (there is no free version).");
    const allowed = b.categories?.length ? b.categories : [b.category || "other"];
    if (o.category !== "jobs" && !allowed.includes(o.category)) throw new Error("Your business can post only in its registered category. Every business can also post a job opening.");
    const allDay = runs24x7(o.category);
    const h = (Date.now() + 5.5 * H) % D / H;
    if (!(h >= 4 && h < 23)) throw new Error("Posting is open from 4 AM to 11 PM (India time)."); // hotels too
    if (o.category === "beauty" && new Date(Date.now() + 5.5 * H).getUTCDay() === 2) throw new Error("Salons are closed on Tuesday. Please post again tomorrow.");
    // an offer is a list of items: its prices are the best item's (like the real server)
    // bus routes become items (from, to, departure, seats, prices), like the real server; the offer ends at the last bus
    if (Array.isArray(o.routes) && o.routes.length) {
      o = { ...o, items: o.routes.map((r) => ({ n: `${r.from} → ${r.to}`, f: r.from, t: r.to, d: Number(r.departs), s: r.whole ? 1 : Number(r.seats), a: Number(r.a), p: Number(r.p), ...(r.v === "car" ? { v: "car", cm: r.car, ...(r.whole ? { wc: true } : {}) } : {}) })), endsAt: Math.max(...o.routes.map((r) => Number(r.departs))) };
      delete o.routes;
    }
    // Travel cars with a driver / self-drive (no route)
    if (Array.isArray(o.cars) && o.cars.length) {
      o = { ...o, items: o.cars.map((c) => ({ n: `${c.m} ${c.u}`, k: c.k, cm: c.m, u: c.u, a: Number(c.a), p: Number(c.p), ...(c.note ? { nt: c.note } : {}) })) };
      delete o.cars;
    }
    const its = Array.isArray(o.items) ? o.items.filter((x) => x.a > 0 && x.p >= 0 && x.p < x.a) : [];
    if (its.length) { const best = its.reduce((m, x) => (1 - x.p / x.a > 1 - m.p / m.a ? x : m)); o = { ...o, origPrice: best.a, price: best.p }; }
    const allPhotoItems = Array.isArray(o.items) && o.items.length > 0 && o.items.every((x) => x.po);
    if (allPhotoItems) o = { ...o, origPrice: 0, price: 0 };
    if (o.category === "jobs") {
      if (!(o.price > 0)) throw new Error("Enter the pay for this opening");
    } else if (!allPhotoItems) {
      if (!(o.price < o.origPrice)) throw new Error("Offer price must be lower than the normal price");
      o = { ...o, title: fixTitlePercent(o.title, Math.round((1 - o.price / o.origPrice) * 100)) };
    }
    if (Number(o.startsAt) > 0) throw new Error("Offers go live as soon as you post them.");
    const latest = allDay ? Math.floor((Date.now() + D) / (H / 2)) * (H / 2) : tonight() - D + 23 * H;
    if (o.endsAt > latest) throw new Error(allDay ? "Pick an end time within the next 24 hours" : "Offers are for the same day only: they must end by 11 PM (India time)");
    if (o.repeatDays > 1 && ![7, 15].includes(o.repeatDays)) throw new Error("Repeat an offer for 7 or 15 days");
    if (o.repeatDays > 1 && o.endsAt > tonight()) throw new Error("A repeat offer must end by 12 midnight. Pick an earlier end time, or don't repeat it.");
    if (!b.city || !b.state || !b.pincode) throw new Error("Add your city, state and pincode in Business profile first");
    const dayStart = Math.floor((Date.now() + 5.5 * H) / D) * D - 5.5 * H;
    { const per = postsPerDayFor(o.category); if (db.offers.filter((x) => x.businessId === b.id && x.createdAt >= dayStart).length >= per) throw new Error(`You can post ${per} offers a day. You can post again after midnight.`); }
    if (onePhotoPost(o.category) && (o.items || []).filter((x) => x.ph).length > 1) throw new Error("One photo or video a post. Post the next one as a new post (up to 10 posts a day).");
    const id = rid();
    // item photos (demo): the uploaded pictures are kept in memory; the offer stores their data URLs
    const demoItems = (o.items || []).map((it) => { if (!it.ph) return it; const { ph, ...rest } = it; return { ...rest, ...(it.vd?.k === "up" ? { vd: { ...it.vd, url: window.__demoVideos?.[it.vd.u] } } : {}), img: window.__demoPhotos?.[ph.card], imgFull: window.__demoPhotos?.[ph.full], ph: { ...ph, cardUrl: window.__demoPhotos?.[ph.card] } }; });
    const firstPh = (o.items || []).find((it) => it.ph)?.ph;
    db.offers.push({ id, businessId: b.id, foodType: o.foodType || null, title: o.title, description: o.description, category: o.category, emoji: o.emoji, photoUrl: firstPh ? window.__demoPhotos?.[firstPh.card] || null : null,
      hasPhoto: !!firstPh, items: demoItems, origPrice: o.origPrice, price: o.price, quantity: o.quantity, endsAt: o.endsAt, status: "live", views: 0, createdAt: Date.now(), repeat: o.repeatDays > 1 ? { days: o.repeatDays, day: 1, left: o.repeatDays - 1 } : null, ...(o.repeatDays > 1 ? { dailyStart: o.dailyStart ?? 9 * 60, dailyEnd: Math.round((o.endsAt - istStart(o.endsAt)) / 60000) || 24 * 60 } : {}),
      flags: o.category !== "jobs" && !allPhotoItems && 1 - o.price / o.origPrice >= 0.9 ? ["very-high-discount"] : [] });
    if (firstPh && window.__demoPhotos?.[firstPh.full]) { db.photos = db.photos || {}; db.photos[id] = window.__demoPhotos[firstPh.full]; }
    save(db);
  },
  // edit (demo): same as the real server in short: the offer keeps its id, views, category and repeat days
  async updateOffer(id, o) {
    await wait();
    const db = load(); const u = me(db);
    const b = db.businesses.find((x) => x.ownerId === u.id);
    const old = db.offers.find((x) => x.id === id && x.businessId === b?.id);
    if (!old || !["live", "scheduled"].includes(old.status) || old.endsAt <= Date.now()) throw new Error("This offer has ended, so it can't be edited. Use Post again in History to post it fresh.");
    const today = istDay();
    if (old.editedOn === today) throw new Error(old.repeat ? "You've already edited this offer today. You can edit it again tomorrow, or make a new post." : "This offer was already edited once. To show something new, make a new post.");
    const its = Array.isArray(o.items) ? o.items.filter((x) => x.a > 0 && x.p >= 0 && x.p < x.a) : [];
    const best = its.length ? its.reduce((m, x) => (1 - x.p / x.a > 1 - m.p / m.a ? x : m)) : null;
    const allPhotoItems = Array.isArray(o.items) && o.items.length > 0 && o.items.every((x) => x.po);
    if (!allPhotoItems && best && !(best.p < best.a)) throw new Error("Offer price must be lower than the normal price");
    const demoItems = (o.items || old.items || []).map((it) => { if (!it.ph) return it; const { ph, ...rest } = it; if (it.vd?.k === "up") rest.vd = { ...it.vd, url: window.__demoVideos?.[it.vd.u] }; const url = window.__demoPhotos?.[ph.card] || it.img || ph.cardUrl; return { ...rest, img: url, imgFull: window.__demoPhotos?.[ph.full] || url, ph: { ...ph, cardUrl: url } }; });
    const firstPh = demoItems.find((it) => it.ph);
    Object.assign(old, { title: best ? fixTitlePercent(o.title, Math.round((1 - best.p / best.a) * 100)) : o.title, items: demoItems, origPrice: allPhotoItems ? 0 : best?.a ?? old.origPrice, price: allPhotoItems ? 0 : best?.p ?? old.price,
      photoUrl: firstPh?.img || null, hasPhoto: !!firstPh, foodType: o.foodType || old.foodType || null, festival: o.festival || null,
      ...(old.status === "live" && o.endsAt ? { endsAt: o.endsAt } : {}), editedOn: today });
    save(db);
    return { ok: true, id };
  },
  // offer video (demo): kept in this browser tab only
  async uploadOfferVideo(blob) {
    await wait();
    const ref = `db:offers/${me(load()).id}/video-${Date.now().toString(36)}-${rid()}.mp4`;
    window.__demoVideos = window.__demoVideos || {};
    window.__demoVideos[ref] = URL.createObjectURL(blob);
    return { ref, url: window.__demoVideos[ref] };
  },
  async endOffer(id) { const db = load(); const o = db.offers.find((x) => x.id === id); if (o && o.status === "live") o.status = "ended"; save(db); },
  // ---- revenue: boosted offers, sponsored banners, admin revenue page
  async boostOffer(id, hours) {
    await wait(); const db = load(); const u = me(db);
    const price = { 6: 49, 12: 79, 24: 99 }[hours];
    if (!price) throw new Error("Choose 6, 12 or 24 hours");
    const o = db.offers.find((x) => x.id === id);
    const b = db.businesses.find((x) => x.id === o?.businessId);
    if (!o || b?.ownerId !== u.id) throw new Error("Offer not found");
    if (o.status !== "live" || o.endsAt <= Date.now()) throw new Error("This offer has ended");
    db.boosts = db.boosts || [];
    if (db.boosts.some((x) => x.offerId === id && (x.status === "pending" || (x.status === "active" && x.endsAt > Date.now())))) throw new Error("This offer is already boosted (or waiting for payment confirmation)");
    // always paid: the boost waits until the admin confirms the payment
    const row = { id: rid(), offerId: id, ownerId: u.id, hours, price, status: "pending", paidBy: null,
      startsAt: null, endsAt: null, createdAt: Date.now(), offerTitle: o.title, businessName: b.name, city: b.city, note: "" };
    row.live = row.status === "active";
    db.boosts.push(row); save(db); emit();
    return row;
  },
  async myBoosts() { const db = load(); const u = me(db); return (db.boosts || []).filter((x) => x.ownerId === u.id).map((x) => ({ ...x, live: x.status === "active" && x.endsAt > Date.now() })).reverse(); },
  async stats(where) {
    const near = where && typeof where === "object" && where.lat != null;
    return { partners: { area: near || where ? 12 : null, areaKm: near ? 30 : null, total: 140 }, customers: { total: 2400 }, joinedWeek: 6,
      joined: [{ name: "Sri Sai Bakery", area: "Kukatpally", at: Date.now() - 4 * 60000 }, { name: "Green Leaf Salon", area: "Madhapur", at: Date.now() - 18 * 60000 }] };
  },
  async banners(city) {
    const db = load(), now = Date.now();
    return (db.banners || []).filter((x) => x.active && x.startsAt <= now && x.endsAt > now && (!x.cityKey || x.cityKey === city)).reverse();
  },
  async adminBoosts(status = "pending") { const db = load(); if (!isAdmin(db)) throw new Error("Only super admins can manage revenue"); return (db.boosts || []).filter((x) => x.status === status).map((x) => ({ ...x, live: x.status === "active" && x.endsAt > Date.now() })).reverse(); },
  async decideBoost(id, action, note = "") {
    const db = load(); if (!isAdmin(db)) throw new Error("Only super admins can manage revenue");
    const x = (db.boosts || []).find((b) => b.id === id); if (!x || x.status !== "pending") throw new Error("This boost was already decided");
    const o = db.offers.find((y) => y.id === x.offerId);
    if (action === "approve") { if (!o || o.endsAt <= Date.now()) throw new Error("The offer has ended; reject this boost instead"); Object.assign(x, { status: "active", paidBy: "manual", startsAt: Date.now(), endsAt: Math.min(Date.now() + x.hours * H, o.endsAt), note }); }
    else Object.assign(x, { status: "rejected", note });
    save(db); emit(); return x;
  },
  async adminBanners() { const db = load(); if (!isAdmin(db)) throw new Error("Only super admins can manage revenue"); return (db.banners || []).map((x) => ({ ...x, live: x.active && x.endsAt > Date.now() })).reverse(); },
  async createBanner(d) {
    const db = load(); if (!isAdmin(db)) throw new Error("Only super admins can manage revenue");
    if (!d.title || d.title.trim().length < 3) throw new Error("Add a banner title");
    if (!d.advertiser || d.advertiser.trim().length < 2) throw new Error("Who is paying for this banner?");
    const days = Number(d.days); if (!(days >= 1 && days <= 90)) throw new Error("A banner runs 1 to 90 days");
    const row = { id: rid(), title: d.title.trim(), subtitle: (d.subtitle || "").trim(), advertiser: d.advertiser.trim(), cityKey: d.city ? cityKey(d.city) : null,
      offerId: d.offerId || null, price: Math.round(Number(d.price) || 0), startsAt: Date.now(), endsAt: Date.now() + days * D, active: true, createdAt: Date.now() };
    db.banners = db.banners || []; db.banners.push(row); save(db); emit(); return row;
  },
  async stopBanner(id) { const db = load(); const x = (db.banners || []).find((b) => b.id === id); if (x) x.active = false; save(db); emit(); return x; },
  async revenue() {
    const db = load(); if (!isAdmin(db)) throw new Error("Only super admins can manage revenue");
    const m0 = new Date(); m0.setDate(1); m0.setHours(0, 0, 0, 0); const month = m0.getTime(), now = Date.now();
    const bs = db.boosts || [], bn = db.banners || [];
    const paid = bs.filter((x) => ["manual", "gateway"].includes(x.paidBy) && x.startsAt >= month), waived = bs.filter((x) => x.paidBy === "launch_free" && x.createdAt >= month);
    const sold = bn.filter((x) => x.createdAt >= month);
    const sum = (l, f) => l.reduce((t, x) => t + x[f], 0);
    const plan = (p) => {
      const act = db.subs.filter((s) => s.plan === p && ["active", "cancelled"].includes(s.status) && s.currentPeriodEnd > now && s.provider !== "demo");
      const sl = (db.sales || []).filter((x) => x.plan === p && x.createdAt >= month);
      return { active: act.length, mrr: Math.round(act.reduce((t, s) => t + planPrice(p, s.months || 1) / (s.months || 1), 0)), soldThisMonth: sum(sl, "amount"), soldCount: sl.length,
        byMonths: Object.fromEntries([1, 3, 6, 12].map((m) => [m, act.filter((s) => (s.months || 1) === m).length])) };
    };
    const cp = plan("customer"), bp = plan("owner");
    return {
      freeMode: false,
      subscriptions: { customerPass: cp, businessPro: bp, prices: PLAN_PRICES, mrr: cp.mrr + bp.mrr },
      boosts: { paid: sum(paid, "price"), paidCount: paid.length, waived: sum(waived, "price"), waivedCount: waived.length, pending: bs.filter((x) => x.status === "pending").length, live: bs.filter((x) => x.status === "active" && x.endsAt > now).length, prices: { 6: 49, 12: 79, 24: 99 } },
      banners: { sold: sum(sold, "price"), soldCount: sold.length, live: bn.filter((x) => x.active && x.endsAt > now).length },
      totalThisMonth: cp.soldThisMonth + bp.soldThisMonth + sum(paid, "price") + sum(sold, "price"),
    };
  },
  async addView(id) { const db = load(); const o = db.offers.find((x) => x.id === id); if (o) { o.views += 1; save(db); } },
  async uploadPhoto(file) {
    const [thumb, photo] = await Promise.all([compressPhoto(file, 360, 28000), compressPhoto(file, 1000, 190000)]);
    return { thumb, photo };
  },

  async revealContact(offerId) {
    await wait(120);
    const db = load(); const u = me(db);
    const o = db.offers.find((x) => x.id === offerId); if (!o) throw new Error("Offer not found");
    const b = db.businesses.find((x) => x.id === o.businessId);
    if (b?.callsOff && b.ownerId !== u.id) return { phone: null, noCalls: true }; // calls switched off (Dec 2026)
    const own = b.ownerId === u.id;
    if (!(hasPlan(db, u.id, "customer") || own || isAdmin(db))) throw new Error("Subscribe to the Customer Pass to see this number");
    if (!own && hasPlan(db, u.id, "customer") && !db.contacts.some((c) => c.customerId === u.id && c.offerId === offerId)) {
      db.contacts.push({ customerId: u.id, offerId, how: "viewed", at: Date.now() }); save(db);
    }
    if (!own && b.hidePhone && (b.instagram || b.youtube)) return { phone: null, hidden: true, instagram: b.instagram || "", youtube: b.youtube || "" };
    return { phone: b.phone, whatsapp: b.whatsapp };
  },
  async logContact(offerId, how) {
    const db = load(); const u = me(db);
    if (!hasPlan(db, u.id, "customer")) return;
    const c = db.contacts.find((x) => x.customerId === u.id && x.offerId === offerId);
    if (c) { c.how = how; c.at = Date.now(); } else db.contacts.push({ customerId: u.id, offerId, how, at: Date.now() });
    save(db);
  },
  async shareNumber(offerId) {
    await wait();
    const db = load(); const u = me(db);
    if (!hasPlan(db, u.id, "customer")) throw new Error("Subscribe to the Customer Pass first");
    if (!u.phone) throw new Error("Add your phone number in Account first");
    const o = db.offers.find((x) => x.id === offerId);
    if (!o || o.status !== "live" || o.endsAt <= Date.now()) throw new Error("This offer has ended");
    const b = db.businesses.find((x) => x.id === o.businessId);
    if (b.ownerId === u.id) throw new Error("This is your own offer");
    if (!db.leads.some((l) => l.offerId === offerId && l.customerId === u.id)) {
      db.leads.unshift({ id: rid(), offerId, businessId: b.id, customerId: u.id, name: u.name || "Customer", phone: u.phone, status: "new", createdAt: Date.now() });
    }
    const c = db.contacts.find((x) => x.customerId === u.id && x.offerId === offerId);
    if (c) { c.how = "Shared my number"; c.at = Date.now(); } else db.contacts.push({ customerId: u.id, offerId, how: "Shared my number", at: Date.now() });
    save(db);
  },
  async mySharedOfferIds() { const db = load(); const u = me(db); return db.leads.filter((l) => l.customerId === u.id).map((l) => l.offerId); },
  async myContacts() {
    const db = load(); const u = me(db);
    return db.contacts.filter((c) => c.customerId === u.id).sort((a, b) => b.at - a.at)
      .map((c) => { const o = db.offers.find((x) => x.id === c.offerId); return o && { offer: withBiz(db, o), how: c.how, at: c.at }; }).filter(Boolean);
  },
  async ownerLeads() { // names only: partners never see customer numbers
    const db = load(); const u = me(db);
    const b = db.businesses.find((x) => x.ownerId === u.id);
    if (!b || !hasPlan(db, u.id, "owner")) return [];
    return db.leads.filter((l) => l.businessId === b.id).sort((a, c) => c.createdAt - a.createdAt).map((l) => {
      const o = db.offers.find((x) => x.id === l.offerId);
      return { ...l, phone: undefined, name: undefined, offerTitle: o?.title || "", offerEmoji: o?.emoji || "📦" };
    });
  },
  async setLeadStatus(id, status) { const db = load(); const l = db.leads.find((x) => x.id === id); if (l) l.status = status; save(db); },

  async report(offerId, reason, details) {
    await wait();
    const db = load(); const u = me(db);
    const o = db.offers.find((x) => x.id === offerId);
    const b = o && db.businesses.find((x) => x.id === o.businessId);
    if (b) b.reportCount = (b.reportCount || 0) + 1;
    db.reports.unshift({ id: rid(), offerId, reporterId: u.id, reason, details, status: "open", createdAt: Date.now(), state: b?.state || "", city: b?.city || "" });
    save(db);
  },

  // ---------- admin & moderators ----------
  async adminPincodes(filter = {}) {
    const db = load(); const s = staff(db); const now = Date.now();
    const f = typeof filter === "string" ? { category: filter } : filter;
    const bs = demoBizFilter(db, s, { ...f, pincode: "" }).filter((b) => b.pincode);
    const map = {};
    for (const b of bs) {
      const x = (map[b.pincode] ||= { pincode: b.pincode, area: b.area, city: b.city, state: b.state, partners: 0, verified: 0, pending: 0, today: 0, live: 0, subs: 0, ending: 0 });
      x.partners++; if (b.status === "verified") x.verified++; if (b.status === "pending") x.pending++;
      if (now - b.createdAt < D) x.today++;
      x.live += db.offers.filter((o) => o.businessId === b.id && o.endsAt > now).length;
      const sub = db.subs.find((y) => y.userId === b.ownerId && y.plan === "owner" && y.status === "active" && y.currentPeriodEnd > now);
      if (sub) { x.subs++; if (sub.currentPeriodEnd - now < 3 * D) x.ending++; }
    }
    return { pincodes: Object.values(map).sort((a, b) => b.partners - a.partners), customers: { n: db.users.filter((u) => !db.businesses.some((b) => b.ownerId === u.id)).length, today: 0 } };
  },
  async adminStats(filter = {}) {
    const db = load(); const s = staff(db);
    const now = Date.now();
    const fb = demoBizFilter(db, s, filter);
    const ownerSubs = db.subs.filter((x) => x.plan === "owner" && x.status === "active" && x.currentPeriodEnd > now && fb.some((b) => b.ownerId === x.userId));
    const cities = (await this.listCities()).filter((c) => s.canSee(c.state))
      .map((c) => ({ ...c, verifiedBusinesses: db.businesses.filter((b) => b.cityKey === c.key && b.status === "verified").length }));
    const active = (p) => db.subs.filter((x) => x.plan === p && ["active", "cancelled"].includes(x.status) && x.currentPeriodEnd > now).length;
    return {
      role: s.role, regions: s.regions, freeMode: false,
      totals: { noMapPoint: fb.filter((b) => (b.lat == null || b.lng == null) && ["pending", "verified"].includes(b.status)).length, 
        users: db.users.length, verified: db.businesses.filter((b) => b.status === "verified").length,
        pending: db.businesses.filter((b) => b.status === "pending").length, suspended: db.businesses.filter((b) => b.status === "suspended").length,
        customers: active("customer"), owners: ownerSubs.length, leads30: db.leads.filter((l) => l.createdAt > now - 30 * D).length,
        openReports: db.reports.filter((r) => r.status === "open").length, archived: (db.archive || []).length,
        openGrievances: s.role === "admin" ? db.grievances.filter((g) => ["open", "acknowledged"].includes(g.status)).length : null,
        reviews: db.reviews.filter((r) => r.status === "published").length,
        liveOffers: db.offers.filter((o) => o.endsAt > now && fb.some((b) => b.id === o.businessId)).length,
        partners: fb.length, ownersFiltered: ownerSubs.length, ownersEnding: ownerSubs.filter((x) => x.currentPeriodEnd - now < 3 * D).length,
        customersRegistered: db.users.filter((u) => (u.role || "user") === "user" && !db.businesses.some((b) => b.ownerId === u.id)).length, customersToday: 0,
      },
      cities,
      openSupport: (db.support || []).filter((t) => t.status === "open").length,
      impact: (() => {
        const rows = db.contacts.map((c) => snapOf(db, c)).filter(Boolean);
        const value = rows.reduce((t, s) => t + s.price, 0) + (db.archive || []).reduce((t, a) => t + a.leads * a.price, 0);
        return { value, saved: rows.reduce((t, s) => t + Math.max(0, s.origPrice - s.price), 0), customers: new Set(db.contacts.map((c) => c.customerId)).size + 32,
          businesses: db.businesses.filter((b) => b.status === "verified").length, value30: rows.reduce((t, s) => t + s.price, 0) };
      })(),
    };
  },
  async adminFindUsers(q) {
    const db = load(); staff(db, true);
    const t = String(q || "").trim().toLowerCase(), d = t.replace(/\D/g, "");
    const list = !t ? db.users : db.users.filter((u) => u.email.toLowerCase().includes(t) || (d.length >= 6 && (u.phone || "").includes(d)) || (u.name || "").toLowerCase().startsWith(t));
    const sub = (u, p) => { const x = subOut(db.subs.find((s) => s.userId === u.id && s.plan === p)); return x && { status: x.status, until: x.currentPeriodEnd, active: x.active }; };
    return list.slice(0, 50).map((u) => {
      const b = db.businesses.find((x) => x.ownerId === u.id);
      return { id: u.id, name: u.name, phone: maskPhone(u.phone), email: maskEmail(u.email), masked: true, role: u.role || "user", regions: u.regions || [], areaCities: u.areaCities || [], areaPincodes: u.areaPincodes || [], createdAt: u.createdAt || null,
        customer: sub(u, "customer"), owner: sub(u, "owner"), business: b ? { name: b.name, city: b.city, state: b.state, status: b.status } : null };
    });
  },
  async adminUsers(kind, q) {
    const all = await this.adminFindUsers(q);
    return all.filter((u) => (kind === "partners" ? !!u.business : !u.business && u.role === "user"));
  },
  async adminExportUsers(kind) {
    const db = load(); staff(db, true);
    const list = await this.adminUsers(kind, "");
    return list.map((u) => { const full = db.users.find((x) => x.id === u.id) || {}; return { ...u, email: full.email || "", phone: full.phone || "", masked: false }; });
  },
  async adminSetPlanFor(userId, plan, months) { const db = load(); const u = db.users.find((x) => x.id === userId); if (!u) throw new Error("No such user"); return this.adminSetPlan(u.email, plan, months); },
  async revealUser(id) { const db = load(); staff(db, true); const u = db.users.find((x) => x.id === id); if (!u) throw new Error("User not found"); return { phone: u.phone || "", email: u.email || "" }; },
  async revealBusiness(id) { const db = load(); const s = staff(db); const b = db.businesses.find((x) => x.id === id); if (!b) throw new Error("Business not found"); if (!s.canSee(b)) throw new Error("This business is outside your area"); return { phone: b.phone || "" }; },
  async adminTeam() { const db = load(); staff(db, true); return db.users.filter((u) => ["admin", "moderator"].includes(u.role)).map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, regions: u.regions || [], areaCities: u.areaCities || [], areaPincodes: u.areaPincodes || [] })); },
  async adminSetRole(email, role, regions, cities = [], pincodes = []) {
    const db = load(); const s = staff(db, true);
    const u = db.users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase());
    if (!u) throw new Error("No user with that email");
    if (u.id === db.session && role !== "admin") throw new Error("You can't remove your own admin access");
    const agent = role === "moderator";
    if (agent && !(regions || []).length) throw new Error("Pick at least one state for the area agent");
    u.role = role; u.regions = agent ? regions || [] : [];
    u.areaCities = agent ? [...new Set(cities.map((c) => cityKey(c)).filter(Boolean))] : [];
    u.areaPincodes = agent ? [...new Set(pincodes.map((x) => String(x).replace(/\D/g, "")).filter((x) => /^[1-9]\d{5}$/.test(x)))] : [];
    save(db);
    return s;
  },
  async adminOffers(filter = {}) {
    const db = load(); const s = staff(db); const now = Date.now();
    const shops = new Map(demoBizFilter(db, s, filter).map((b) => [b.id, b]));
    const q = String(filter.q || "").toLowerCase();
    return db.offers.filter((o) => ["live", "scheduled"].includes(o.status) && o.endsAt > now && shops.has(o.businessId))
      .filter((o) => !q || o.title.toLowerCase().includes(q) || shops.get(o.businessId).name.toLowerCase().includes(q)).map((o) => {
        const b = shops.get(o.businessId); const hidden = b.hiddenUntil && b.hiddenUntil > now;
        return { id: o.id, title: o.title, category: o.category, state: hidden ? "hidden" : o.status === "scheduled" ? "upcoming" : "live", endsAt: o.endsAt, startsAt: o.startsAt || null,
          createdAt: o.createdAt, views: o.views || 0, leads: 0, repeat: o.repeat ? { day: o.repeat.day, days: o.repeat.days } : null, photos: (o.items || []).filter((x) => x.img).length,
          business: { id: b.id, name: b.name, area: b.area, city: b.city, state: b.state, pincode: b.pincode, callsOff: !!b.callsOff, hiddenUntil: hidden ? b.hiddenUntil : null } };
      }).filter((o) => !filter.status || filter.status === "all" || o.state === filter.status);
  },
  async adminBusinesses({ status, ...filter } = {}) {
    const db = load(); const s = staff(db);
    const list = demoBizFilter(db, s, filter).filter((b) => !status || b.status === status).sort((a, b) => b.createdAt - a.createdAt);
    return list.map((b) => {
      const flags = [];
      if ((b.reportCount || 0) >= 2) flags.push(`Reported ${b.reportCount}×`);
      if (db.businesses.filter((x) => x.phone === b.phone).length > 1) flags.push("Same phone as another business");
      if (b.lat == null || b.lng == null) flags.unshift("No map point · customers can't see its offers");
      if (Date.now() - b.createdAt < 2 * D) flags.push("New in last 48 h");
      const sub = db.subs.find((x) => x.userId === b.ownerId && x.plan === "owner" && x.status === "active" && x.currentPeriodEnd > Date.now());
      const owner = db.users.find((u) => u.id === b.ownerId);
      return { ...b, noMapPoint: b.lat == null || b.lng == null, phone: maskPhone(b.phone), masked: true, flags, trialEndsAt: b.trialEndsAt || null, planUntil: sub ? sub.currentPeriodEnd : null,
        ownerName: owner?.name || "", liveOffers: db.offers.filter((o) => o.businessId === b.id && o.endsAt > Date.now()).length,
        pastOffers: (db.archive || []).filter((a) => a.ownerId === b.ownerId).length,
        plan: !sub ? "none" : sub.currentPeriodEnd - Date.now() < 3 * D ? "expiring" : "active" };
    });
  },
  async setBusinessStatus(id, status, note) {
    const db = load(); const s = staff(db);
    const b = db.businesses.find((x) => x.id === id);
    if (!b) throw new Error("Business not found");
    if (!s.canSee(b)) throw new Error("This business is outside your area");
    if (status === "verified" && !b.trialEndsAt) b.trialEndsAt = Date.now() + 30 * 86400000; // 30 free days from KYC completion
    b.status = status; b.statusNote = note || "";
    save(db);
  },
  async adminReports() {
    const db = load(); const s = staff(db);
    return db.reports.filter((r) => r.status === "open" && s.canSee(r.state))
      .map((r) => {
        const o = r.offerId && db.offers.find((x) => x.id === r.offerId);
        const rv = r.reviewId && db.reviews.find((x) => x.id === r.reviewId);
        return { ...r, type: r.type || "offer", offer: o && withBiz(db, o), review: rv && { ...rv, businessName: db.businesses.find((b) => b.id === rv.businessId)?.name || "" } };
      });
  },
  async resolveReport(id, status, removeOffer = false) {
    const db = load(); const s = staff(db);
    const r = db.reports.find((x) => x.id === id);
    if (!r) throw new Error("Report not found");
    if (!s.canSee(r.state)) throw new Error("This report is outside your region");
    if (removeOffer && r.offerId) { const o = db.offers.find((x) => x.id === r.offerId); if (o) o.status = "removed"; }
    if (removeOffer && r.reviewId) { const rv = db.reviews.find((x) => x.id === r.reviewId); if (rv) { rv.status = "hidden"; rerate(db, rv.businessId); } }
    r.status = status; save(db);
  },
  async adminSetPlan(email, plan, months) {
    const db = load(); staff(db, true);
    const u = db.users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase());
    if (!u) throw new Error("No user with that email");
    let s = db.subs.find((x) => x.userId === u.id && x.plan === plan);
    if (!s) { s = { userId: u.id, plan, provider: "manual" }; db.subs.push(s); }
    if (months > 0) { s.status = "active"; s.months = months; s.currentPeriodEnd = Math.max(s.currentPeriodEnd || 0, Date.now()) + months * 30 * D; recordSale(db, u.id, plan, months); }
    else { s.status = "expired"; s.currentPeriodEnd = Date.now(); }
    save(db);
  },

  // ---------- reviews ----------
  async listReviews(businessId) {
    await wait(60);
    return load().reviews.filter((r) => r.businessId === businessId && r.status === "published").sort((a, b) => b.createdAt - a.createdAt);
  },
  async myReview(businessId) { const db = load(); const u = me(db); return db.reviews.find((r) => r.businessId === businessId && r.customerId === u.id) || null; },
  async ownerReviews() {
    const db = load(); const u = me(db); const b = db.businesses.find((x) => x.ownerId === u.id);
    return b ? db.reviews.filter((r) => r.businessId === b.id).sort((a, c) => c.createdAt - a.createdAt) : [];
  },
  async reviewSummary(businessId) {
    const rows = load().reviews.filter((r) => r.businessId === businessId && r.status === "published");
    const counts = {}; for (const r of rows) for (const t of r.tags || []) counts[t] = (counts[t] || 0) + 1;
    const count = rows.length;
    return { count, avg: count ? Math.round((rows.reduce((n, r) => n + r.rating, 0) / count) * 10) / 10 : 0, dist: [5, 4, 3, 2, 1].map((n) => rows.filter((r) => r.rating === n).length),
      tags: Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([tag, n]) => ({ tag, n })), allTags: REVIEW_TAGS };
  },
  async submitReview(businessId, rating, text, tags = []) {
    await wait();
    const db = load(); const u = me(db);
    const b = db.businesses.find((x) => x.id === businessId);
    if (!b) throw new Error("Business not found");
    if (b.ownerId === u.id) throw new Error("You can't review your own business");
    if (!(rating >= 1 && rating <= 5)) throw new Error("Pick 1 to 5 stars");
    if (/[6-9]\d{9}/.test(text.replace(/[\s().+-]/g, "")) || /https?:\/\/|www\.|\S+@\S+\.\S+/i.test(text)) throw new Error("Please don't include phone numbers, e-mails or links in a review");
    const contacted = db.contacts.find((c) => c.customerId === u.id && db.offers.find((o) => o.id === c.offerId)?.businessId === businessId)
      || db.leads.find((l) => l.customerId === u.id && l.businessId === businessId);
    if (!contacted) throw new Error("You can review a business after you contact it through LastPick");
    const id = `${businessId}_${u.id}`;
    const prev = db.reviews.find((r) => r.id === id);
    const offerTitle = db.offers.find((o) => o.id === contacted.offerId)?.title || "";
    tags = (tags || []).filter((t) => REVIEW_TAGS.includes(t));
    if (prev) Object.assign(prev, { rating, text: text.trim(), tags, edited: true, updatedAt: Date.now() });
    else db.reviews.unshift({ id, businessId, customerId: u.id, name: (u.name || "Customer").split(" ")[0], rating, text: text.trim(), tags, offerTitle, status: "published", createdAt: Date.now(), reply: null });
    rerate(db, businessId); save(db);
    return { ok: true };
  },
  async replyReview(reviewId, text) {
    const db = load(); const u = me(db);
    const r = db.reviews.find((x) => x.id === reviewId);
    const b = r && db.businesses.find((x) => x.id === r.businessId);
    if (!b || b.ownerId !== u.id) throw new Error("Only the business owner can reply");
    r.reply = text.trim() ? { text: text.trim(), at: Date.now() } : null; save(db);
  },
  async reportReview(reviewId, reason, details) {
    await wait();
    const db = load(); const u = me(db);
    const r = db.reviews.find((x) => x.id === reviewId); if (!r) throw new Error("Review not found");
    const b = db.businesses.find((x) => x.id === r.businessId);
    db.reports.unshift({ id: rid(), type: "review", reviewId, businessId: r.businessId, reporterId: u.id, reason, details, status: "open", createdAt: Date.now(), state: b?.state || "", city: b?.city || "" });
    save(db);
  },

  // ---------- privacy & complaints ----------
  async recordConsent(kind) {
    const db = load(); const u = me(db);
    if (kind === "partner") u.partnerConsent = CONSENT_VERSION; else u.consent = CONSENT_VERSION;
    db.consentLog.push({ userId: u.id, kind, version: CONSENT_VERSION, at: Date.now() }); save(db);
  },
  async exportMyData() {
    await wait(300);
    const db = load(); const u = me(db);
    const b = db.businesses.find((x) => x.ownerId === u.id);
    const { password, ...profile } = u; // eslint-disable-line no-unused-vars
    return {
      exportedAt: new Date().toISOString(), app: "LastPick (demo)", profile, business: b || null,
      contacts: db.contacts.filter((c) => c.customerId === u.id), numbersShared: db.leads.filter((l) => l.customerId === u.id),
      leadsReceived: b ? db.leads.filter((l) => l.businessId === b.id) : [], reviewsWritten: db.reviews.filter((r) => r.customerId === u.id),
      grievances: db.grievances.filter((g) => g.userId === u.id), consents: db.consentLog.filter((c) => c.userId === u.id),
    };
  },
  async deleteMyAccount() {
    await wait(300);
    const db = load(); const u = me(db);
    if (["admin", "moderator"].includes(u.role)) throw new Error("Staff accounts must have their admin role removed by another admin before they can be deleted");
    const b = db.businesses.find((x) => x.ownerId === u.id);
    if (b) { db.offers = db.offers.filter((o) => o.businessId !== b.id); db.leads = db.leads.filter((l) => l.businessId !== b.id); db.reviews = db.reviews.filter((r) => r.businessId !== b.id); db.businesses = db.businesses.filter((x) => x !== b); }
    db.contacts = db.contacts.filter((c) => c.customerId !== u.id); db.leads = db.leads.filter((l) => l.customerId !== u.id);
    const touched = db.reviews.filter((r) => r.customerId === u.id).map((r) => r.businessId);
    db.reviews = db.reviews.filter((r) => r.customerId !== u.id); touched.forEach((id) => rerate(db, id));
    db.subs = db.subs.filter((x) => x.userId !== u.id); db.users = db.users.filter((x) => x !== u); db.session = null;
    save(db); emit();
  },
  async submitGrievance(g) {
    await wait();
    const db = load(); const u = me(db);
    if ((g.subject || "").trim().length < 3 || (g.details || "").trim().length < 10) throw new Error("Please add a subject and some details");
    const ticket = "LP" + Date.now().toString(36).toUpperCase().slice(-6) + Math.floor(10 + Math.random() * 89);
    db.grievances.unshift({ ticket, userId: u.id, email: u.email, type: g.type, subject: g.subject.trim(), details: g.details.trim(), status: "open", reply: "", createdAt: Date.now(), updatedAt: Date.now() });
    save(db);
    return { ticket };
  },
  async myGrievances() { const db = load(); const u = me(db); return db.grievances.filter((g) => g.userId === u.id); },
  async adminCategoryPhoto() {},
  async adminLocateBusiness() { throw new Error("The map service couldn't find this address right now."); },
  async adminSetMapPoint(id, lat, lng) { const db = load(); staff(db); const b = db.businesses.find((x) => x.id === id); if (b) { b.lat = lat; b.lng = lng; save(db); } return { lat, lng }; },
  async categoryPhotoFrom() { return ""; },
  async adminChangeCategory(businessId, category) {
    const b = this._db?.businesses?.find?.((x) => x.id === businessId); if (b) { b.category = category; b.categories = [category]; }
    return { category, endedOffers: 0 };
  },
  async adminBusinessPlan(businessId, action, { months, days } = {}) {
    await wait();
    const db = load(); staff(db, true);
    const b = db.businesses.find((x) => x.id === businessId); if (!b) throw new Error("Business not found");
    let s = db.subs.find((x) => x.userId === b.ownerId && x.plan === "owner");
    const now = Date.now();
    if (action === "unlock") {
      if (!s) { s = { userId: b.ownerId, plan: "owner", provider: "manual" }; db.subs.push(s); }
      const base = s.status === "active" && s.currentPeriodEnd > now ? s.currentPeriodEnd : now;
      s.status = "active"; s.months = months; s.provider = "manual"; s.currentPeriodEnd = base + months * 30 * D;
      recordSale(db, b.ownerId, "owner", months);
    } else if (action === "pack") {
      if (!s) { s = { userId: b.ownerId, plan: "owner", provider: "manual" }; db.subs.push(s); }
      const IST = 5.5 * H, endOfDay = (t) => (Math.floor((t + IST) / D) + 1) * D - IST - 1000;
      const running = s.status === "active" && s.currentPeriodEnd > now;
      s.currentPeriodEnd = running ? endOfDay(s.currentPeriodEnd) + days * D : endOfDay(now) + (days - 1) * D;
      if (!running) { s.periodStart = now; s.packDays = days; }
      s.status = "active"; s.provider = "manual";
    } else if (action === "extendTrial") {
      const cur = b.trialEndsAt || 0;
      b.trialEndsAt = Math.max(now, cur) + days * D;
    } else if (action === "end") { if (s) { s.status = "expired"; s.currentPeriodEnd = now; } b.trialEndsAt = now; }
    save(db);
  },
  async adminGrievances(status = "open") { const db = load(); staff(db, true); return db.grievances.filter((g) => g.status === status).map((g) => ({ ...g, id: g.ticket })); },
  async adminUpdateGrievance(ticket, status, reply) {
    const db = load(); staff(db, true);
    const g = db.grievances.find((x) => x.ticket === ticket); if (!g) throw new Error("Ticket not found");
    Object.assign(g, { status, reply: reply || "", updatedAt: Date.now() }); save(db);
  },
  // ---------- dashboards ----------
  async mySavings() {
    const db = load(); const u = me(db);
    const rows = db.contacts.filter((c) => c.customerId === u.id && c.at > Date.now() - 365 * D).map((c) => ({ c, s: snapOf(db, c) })).filter((x) => x.s);
    const saved = rows.reduce((t, x) => t + Math.max(0, x.s.origPrice - x.s.price), 0);
    const spent = rows.reduce((t, x) => t + x.s.price, 0);
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
    const cats = {};
    rows.forEach((x) => { cats[x.s.category] = (cats[x.s.category] || 0) + Math.max(0, x.s.origPrice - x.s.price); });
    return {
      saved, spentLocal: spent, deals: rows.length, businessesHelped: new Set(rows.map((x) => x.s.businessId)).size,
      savedThisMonth: rows.filter((x) => x.c.at >= monthStart).reduce((t, x) => t + Math.max(0, x.s.origPrice - x.s.price), 0),
      percent: saved + spent ? Math.round((saved / (saved + spent)) * 100) : 0,
      months: monthsBack(rows.map((x) => ({ month: new Date(x.c.at).toISOString().slice(0, 7), saved: Math.max(0, x.s.origPrice - x.s.price) })), "saved"),
      categories: Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([category, s]) => ({ category, saved: s, deals: rows.filter((x) => x.s.category === category).length })),
      recent: rows.sort((a, b) => b.c.at - a.c.at).slice(0, 5).map((x) => ({ title: x.s.title, business: db.businesses.find((b) => b.id === x.s.businessId)?.name || "", saved: Math.max(0, x.s.origPrice - x.s.price), how: x.c.how, at: x.c.at })),
      period: "last 12 months",
    };
  },
  async ownerInsights() {
    const db = load(); const u = me(db);
    const b = db.businesses.find((x) => x.ownerId === u.id);
    if (!b) throw new Error("Set up your business first");
    const mine = db.offers.filter((o) => o.businessId === b.id);
    const ids = new Set(mine.map((o) => o.id));
    // demo: the business's leads plus customers' contacts on its offers
    const rows = [...db.contacts.filter((c) => ids.has(c.offerId)).map((c) => ({ at: c.at, how: c.how, o: db.offers.find((o) => o.id === c.offerId), who: c.customerId })),
      ...db.leads.filter((l) => l.businessId === b.id).map((l) => ({ at: l.createdAt, how: "Shared my number", o: db.offers.find((o) => o.id === l.offerId), who: l.customerId }))].filter((r) => r.o);
    const value = rows.reduce((t, r) => t + r.o.price, 0);
    const views = mine.reduce((t, o) => t + (o.views || 0), 0) + (db.archive || []).filter((a) => a.ownerId === u.id).reduce((t, a) => t + a.views, 0);
    const archived = (db.archive || []).filter((a) => a.ownerId === u.id);
    const archValue = archived.reduce((t, a) => t + a.leads * a.price, 0);
    const customers = new Set(rows.map((r) => r.who)).size + archived.reduce((t, a) => t + a.leads, 0);
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
    const by = {}; rows.forEach((r) => { by[r.o.title] = by[r.o.title] || { title: r.o.title, customers: 0, value: 0 }; by[r.o.title].customers++; by[r.o.title].value += r.o.price; });
    archived.forEach((a) => { by[a.title] = { title: a.title, customers: a.leads, value: a.leads * a.price }; });
    const leads = db.leads.filter((l) => l.businessId === b.id);
    return {
      businessGenerated: value + archValue, businessThisMonth: rows.filter((r) => r.at >= monthStart).reduce((t, r) => t + r.o.price, 0), customers, contacts: rows.length,
      views, posts: mine.length + archived.length,
      funnel: { views, numberViews: Math.round(customers * 1.6), calls: Math.round(customers * 0.9), whatsapp: Math.round(customers * 0.5), shared: leads.length },
      leads: leads.length, leadsFollowedUp: leads.filter((l) => l.status !== "new").length,
      conversion: views ? Math.round((customers / views) * 1000) / 10 : 0, rating: b.rating?.count ? b.rating : null,
      months: monthsBack([...rows.map((r) => ({ month: new Date(r.at).toISOString().slice(0, 7), value: r.o.price })), ...archived.map((a) => ({ month: new Date(a.endsAt).toISOString().slice(0, 7), value: a.leads * a.price }))], "value"),
      topOffers: Object.values(by).sort((a, c) => c.value - a.value).slice(0, 5), period: "last 12 months",
    };
  },
  // ---------- help & support ----------
  async createSupport({ topic, message, role }) {
    await wait(); const db = load(); const u = me(db);
    if (!message || message.trim().length < 5) throw new Error("Please tell us a little more");
    const t = { id: rid(), userId: u.id, role: role || "customer", topic, status: "open", createdAt: Date.now(), updatedAt: Date.now(), messages: [{ fromStaff: false, body: message.trim(), at: Date.now() }] };
    (db.support ||= []).unshift(t); save(db); return { id: t.id };
  },
  async mySupport() {
    const db = load(); const u = me(db);
    return (db.support || []).filter((t) => t.userId === u.id).map((t) => ({ ...t, lastMessage: t.messages.at(-1)?.body || "", lastFromStaff: !!t.messages.at(-1)?.fromStaff }));
  },
  async supportThread(id) { const db = load(); const u = me(db); const t = (db.support || []).find((x) => x.id === id && x.userId === u.id); if (!t) throw new Error("Conversation not found"); return t; },
  async supportReply(id, message) { const db = load(); const u = me(db); const t = (db.support || []).find((x) => x.id === id && x.userId === u.id); if (!t) throw new Error("Conversation not found"); t.messages.push({ fromStaff: false, body: message, at: Date.now() }); t.status = "open"; t.updatedAt = Date.now(); save(db); },
  async requestCallback({ topic, bestTime, note, role }) {
    const db = load(); const u = me(db); if (!u.phone) throw new Error("Add your phone number in Account first, so we can call you");
    db.callbacks = db.callbacks || []; const open = db.callbacks.find((c) => c.userId === u.id && c.status === "new"); if (open) return { id: open.id, already: true };
    const c = { id: rid(), userId: u.id, role: role || "customer", topic, bestTime, note: note || "", status: "new", createdAt: Date.now() }; db.callbacks.push(c); save(db); return { id: c.id };
  },
  async myCallback() { const db = load(); const u = me(db); return (db.callbacks || []).find((c) => c.userId === u.id && c.status === "new") || null; },
  async adminCallbacks(status = "new") { const db = load(); staff(db); return (db.callbacks || []).filter((c) => c.status === status).map((c) => { const u = db.users.find((x) => x.id === c.userId) || {}; return { ...c, user: { name: u.name, email: u.email, phone: u.phone } }; }); },
  async adminCallbackDone(id) { const db = load(); staff(db); const c = (db.callbacks || []).find((x) => x.id === id); if (c) { c.status = "done"; c.doneAt = Date.now(); save(db); } },
  async adminSupport(status = "open") {
    const db = load(); staff(db);
    return (db.support || []).filter((t) => t.status === status).map((t) => { const u = db.users.find((x) => x.id === t.userId) || {}; return { ...t, user: { name: u.name, email: u.email, phone: u.phone }, lastMessage: t.messages.at(-1)?.body || "" }; });
  },
  async adminSupportThread(id) { const db = load(); staff(db); const t = (db.support || []).find((x) => x.id === id); if (!t) throw new Error("Conversation not found"); const u = db.users.find((x) => x.id === t.userId) || {}; return { ...t, user: { name: u.name, email: u.email, phone: u.phone } }; },
  async adminSupportReply(id, message, close = false) {
    const db = load(); staff(db); const t = (db.support || []).find((x) => x.id === id); if (!t) throw new Error("Conversation not found");
    if (message) t.messages.push({ fromStaff: true, body: message, at: Date.now() });
    t.status = close ? "closed" : "answered"; t.updatedAt = Date.now(); save(db);
  },

  async logClientError(e) { console.warn("[client error]", e?.message); },
};
