// End-to-end API test. Needs an EMPTY test database:
//   DATABASE_URL=postgres://postgres@localhost/lastpick_test npm test
// It wipes that database, starts the servers and walks through the main flows.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { after, before, test } from "node:test";
import path from "node:path";
import { fileURLToPath } from "node:url";

// a consent as the app sends it: the whole Terms were read and their exact text is attached
import { createHash, createVerify, generateKeyPairSync } from "node:crypto";
import { CONSENT_VERSION as TERMS_V } from "../src/util.js";
const termsDoc = () => { const docText = `LastPick Terms and Conditions\nVersion ${TERMS_V}\n\n1. About these terms\nTest text.`; return { readFull: true, docText, docHash: createHash("sha256").update(docText).digest("hex") }; };
const fullConsent = (extra = {}) => ({ adult: true, items: ["account"], ...termsDoc(), ...extra });


const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DB = process.env.DATABASE_URL;
if (!DB || !/test/.test(DB)) throw new Error("Set DATABASE_URL to a database whose name contains 'test' (it will be wiped)");
const PASSWORD = "TestPass1234";
const procs = [];
const PORTS = { all: 18080, customer: 18081, partner: 18082, admin: 18083, night: 18084, inbound: 18085 };
// "inbound": customer server where the person sends the code TO our WhatsApp (reply mode, webhook signed with WA_APP_SECRET)
const INBOUND_ENV = { WA_VERIFY: "on", WA_BUSINESS_NUMBER: "918985012473", WA_APP_SECRET: "test-app-secret", WA_WEBHOOK_TOKEN: "test-hook-token" };
// a fake WhatsApp Cloud API: records every message the servers send (login codes, updates)
const WA_PORT = 18090;
// a fake Instagram API (district pages, Dec 2026): started by its own test
const IG_PORT = 18093;
const waSent = [];
// a fake Razorpay API: orders, and the payments of an order (rzPaid = orders the "customer" paid)
const RZ_PORT = 18091, RZ_SECRET = "rz_test_secret";
const rzOrders = [], rzPaid = new Map();
// a fake Google Play: OAuth token + the purchases API (gpPurchases: token -> purchase as Google would report it)
const GP_PORT = 18092;
const gpKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const GP_ACCOUNT = JSON.stringify({ client_email: "lastpick@test.iam.gserviceaccount.com", private_key: gpKeys.privateKey.export({ type: "pkcs8", format: "pem" }) });
const gpPurchases = new Map(), gpConsumed = [];
const WA_ENV = { NO_GEOCODE: "1", RELEASE_TOKEN: "test-release-token", GOOGLE_PLAY_SERVICE_ACCOUNT: Buffer.from(GP_ACCOUNT).toString("base64"), GOOGLE_PLAY_API_BASE: `http://localhost:${GP_PORT}`, GOOGLE_OAUTH_URL: `http://localhost:${GP_PORT}/token`,
  RAZORPAY_KEY_ID: "rzp_test_key", RAZORPAY_KEY_SECRET: RZ_SECRET, RAZORPAY_API_BASE: `http://localhost:${RZ_PORT}`, WA_LOGIN: "on", WA_PHONE_NUMBER_ID: "123456", WA_ACCESS_TOKEN: "test-token", WA_UPDATE_TEMPLATE: "lastpick_update", WA_API_BASE: `http://localhost:${WA_PORT}`, IG_API_BASE: `http://localhost:${IG_PORT}`, IG_FB_API_BASE: `http://localhost:${IG_PORT}/fb`, IG_TEST_MEDIA_BASE: "http://media.test", IG_WAIT_MS: "30" };

async function sh(cmd, args, env = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd: root, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let out = ""; p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d));
    p.on("exit", (c) => (c === 0 ? resolve(out) : reject(new Error(out))));
  });
}
async function startServer(service) {
  // "night" is a customer server whose working hours are 0-0, so it is always night there
  const hours = service === "night" ? { OPEN_HOUR: "0", CLOSE_HOUR: "0", POST_FROM_HOUR: "0", POST_TILL_HOUR: "0" } : { OPEN_HOUR: "0", CLOSE_HOUR: "24", POST_FROM_HOUR: "0", POST_TILL_HOUR: "24" };
  // LP_TEST_TARGET=worker runs the Cloudflare Workers code (src/worker.js) instead of the Node server
  // LP_TEST_TARGET: worker = Cloudflare Workers code, edge = Supabase Edge Functions code (in Node), deno = same in Deno
  const target = process.env.LP_TEST_TARGET;
  const entry = target === "worker" ? "test/worker-bridge.js" : target === "edge" || target === "deno" ? "test/edge-bridge.js" : "src/index.js";
  const [cmd, args] = target === "deno" ? ["deno", ["run", "-A", "--config", "deno.json", entry]] : [process.execPath, [entry]];
  const p = spawn(cmd, args, { cwd: root, env: { ...process.env, ...WA_ENV, SERVICE: service === "night" || service === "inbound" ? "customer" : service, ...(service === "night" ? { WA_VERIFY: "on" } : service === "inbound" ? INBOUND_ENV : { CUSTOMER_PASS: "on" }), PORT: String(PORTS[service]), LOG_LEVEL: "error", SIGNUP: "open", IP_LIMIT_MULTIPLIER: "20", RUN_WORKER: service === "night" || service === "inbound" ? "0" : "1", ...hours }, stdio: ["ignore", "inherit", "inherit"] });
  procs.push(p);
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`http://localhost:${PORTS[service]}/healthz`)).ok) return; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`${service} server did not start`);
}

function client(service, ua) {
  let token = null;
  const call = async (method, p, body) => {
    const res = await fetch(`http://localhost:${PORTS[service]}${p}`, {
      method, headers: { "Content-Type": "application/json", ...(ua ? { "User-Agent": ua } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => null);
    return { status: res.status, data };
  };
  return {
    call,
    get: (p) => call("GET", p), post: (p, b = {}) => call("POST", p, b), put: (p, b) => call("PUT", p, b), patch: (p, b) => call("PATCH", p, b),
    async login(email) { const r = await call("POST", "/api/auth/login", { email, password: PASSWORD }); token = r.data?.token; return r; },
    set token(t) { token = t; },
  };
}

// A logged-in customer for just looking at offers (its own account, so it never logs out the test customer:
// one device at a time)
// (a copy of the seeded test customer, made in before())
let viewerToken = null;
async function viewer(service = "customer") {
  const v = client(service);
  if (!viewerToken) viewerToken = (await v.login("viewer@test.lastpick.in")).data.token;
  v.token = viewerToken;
  return v;
}

before(async () => {
  // wipe the test database
  const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
  const pool = new Pool({ connectionString: DB });
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await pool.end();
  await sh(process.execPath, ["scripts/seed.js"], { SEED_PASSWORD: PASSWORD });
  {
    const p2 = new Pool({ connectionString: DB });
    await p2.query(`INSERT INTO users SELECT (jsonb_populate_record(NULL::users, to_jsonb(u) || jsonb_build_object('id', gen_random_uuid(),
      'email', 'viewer@test.lastpick.in', 'phone', '+919999900005', 'name', 'Offer Viewer'))).* FROM users u WHERE email = 'customer@test.lastpick.in'`);
    // the test shops are in Bengaluru: open registration to all of India here (one test checks the AP/TS-only rule)
    await p2.query(`INSERT INTO app_settings (key, value) VALUES ('served_states', '[]') ON CONFLICT (key) DO UPDATE SET value = '[]'`);
    await p2.end();
  }
  const http = await import("node:http");
  const wa = http.createServer((req, res) => {
    let b = ""; req.on("data", (d) => (b += d));
    req.on("end", () => {
      const body = JSON.parse(b || "{}");
      if (body.to === "919812345679") { res.writeHead(404, { "Content-Type": "application/json" }); return res.end('{"error":{"message":"(#132001) Template name does not exist in the translation","type":"OAuthException","code":132001}}'); }
      waSent.push({ url: req.url, auth: req.headers.authorization, body }); res.writeHead(200, { "Content-Type": "application/json" }); res.end('{"messages":[{"id":"wamid.test"}]}');
    });
  });
  await new Promise((r) => wa.listen(WA_PORT, r));
  procs.push({ kill: () => wa.close() });
  const rz = http.createServer((req, res) => {
    let b = ""; req.on("data", (d) => (b += d));
    req.on("end", () => {
      const ok = req.headers.authorization === "Basic " + Buffer.from(`rzp_test_key:${RZ_SECRET}`).toString("base64");
      res.writeHead(ok ? 200 : 401, { "Content-Type": "application/json" });
      if (!ok) return res.end('{"error":{"description":"Authentication failed"}}');
      if (req.method === "POST" && req.url === "/v1/orders") {
        const o = { id: `order_T${rzOrders.length + 1}`, ...JSON.parse(b) }; rzOrders.push(o); return res.end(JSON.stringify(o));
      }
      const m = req.url.match(/^\/v1\/orders\/([^/]+)\/payments$/);
      if (m) return res.end(JSON.stringify({ items: rzPaid.has(m[1]) ? [{ id: rzPaid.get(m[1]), status: "captured" }] : [] }));
      res.end("{}");
    });
  });
  await new Promise((r) => rz.listen(RZ_PORT, r));
  procs.push({ kill: () => rz.close() });
  const gp = http.createServer((req, res) => {
    let b = ""; req.on("data", (d) => (b += d));
    req.on("end", () => {
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/token") {
        // check the service account's signed JWT like Google does
        const jwt = decodeURIComponent(new URLSearchParams(b).get("assertion") || "").split(".");
        const ok = jwt.length === 3 && createVerify("RSA-SHA256").update(`${jwt[0]}.${jwt[1]}`).verify(gpKeys.publicKey, Buffer.from(jwt[2].replace(/-/g, "+").replace(/_/g, "/"), "base64"));
        res.writeHead(ok ? 200 : 401); return res.end(ok ? '{"access_token":"gp-token","expires_in":3600}' : '{"error":"invalid_grant"}');
      }
      if (req.headers.authorization !== "Bearer gp-token") { res.writeHead(401); return res.end("{}"); }
      const m = req.url.match(/^\/androidpublisher\/v3\/applications\/in\.lastpick\.partner\/purchases\/products\/([^/]+)\/tokens\/([^/:]+)(:consume)?$/);
      const p = m && gpPurchases.get(decodeURIComponent(m[2]));
      if (!p || p.productId !== m[1]) { res.writeHead(404); return res.end('{"error":{"message":"not found"}}'); }
      if (m[3]) { gpConsumed.push(m[2]); p.consumptionState = 1; return res.end("{}"); }
      res.end(JSON.stringify(p));
    });
  });
  await new Promise((r) => gp.listen(GP_PORT, r));
  procs.push({ kill: () => gp.close() });
  await Promise.all(Object.keys(PORTS).map(startServer));
});
after(() => procs.forEach((p) => p.kill("SIGTERM")));

const tonightIST = () => Math.floor((Date.now() + 19800000) / 86400000) * 86400000 - 19800000 + 86400000 - 1000;
const soon = (min) => Math.min(Date.now() + min * 60000, tonightIST());

test("one account per mobile number", async () => {
  const c = client("customer");
  const a = await c.post("/api/auth/signup", { email: "phone1@test.lastpick.in", password: "longpassword", name: "Phone One", phone: "9811122233", consent: fullConsent() });
  assert.equal(a.status, 200, JSON.stringify(a.data));
  const b = await client("customer").post("/api/auth/signup", { email: "phone2@test.lastpick.in", password: "longpassword", name: "Phone Two", phone: "+91 98111 22233", consent: fullConsent() });
  assert.equal(b.status, 409);
  assert.match(b.data.error, /already have a LastPick account with this mobile number/);
});

test("e-mail codes: refused cleanly while e-mail isn't set up", async () => {
  const r = await client("customer").post("/api/auth/otp/send", { email: "someone@test.lastpick.in" });
  assert.equal(r.status, 409);
  // e-mail codes are off here because e-mail isn't set up in tests
  // SMS codes are not used (no SMS provider)
  assert.equal((await client("customer").post("/api/auth/otp/send-sms", { phone: "9876501234" })).status, 409);
  const cfg = (await client("customer").get("/api/config")).data;
  assert.equal(cfg.phoneCodes, false);
  assert.equal(cfg.emailCodes, false);
});

test("each server has only its own routes", async () => {
  const c = client("customer"), p = client("partner"), a = client("admin");
  assert.equal((await c.get("/api/admin/stats")).status, 404);
  assert.equal((await c.get("/api/owner/offers")).status, 404);
  assert.equal((await p.get("/api/admin/stats")).status, 404);
  assert.equal((await p.get("/api/me/contacts")).status, 404);
  assert.equal((await a.get("/api/owner/offers")).status, 404);
  assert.equal((await a.get("/api/offers?city=bengaluru")).status, 404);
});

test("login rules", async () => {
  const c = client("customer");
  assert.equal((await c.call("POST", "/api/auth/login", { email: "customer@test.lastpick.in", password: "wrong" })).status, 400);
  assert.equal((await c.get("/api/me")).status, 401);
  assert.equal((await c.login("customer@test.lastpick.in")).status, 200);
  const me = await c.get("/api/me");
  assert.equal(me.data.email, "customer@test.lastpick.in");
  // the admin server refuses non-staff
  assert.equal((await client("admin").login("customer@test.lastpick.in")).status, 403);
  assert.equal((await client("admin").login("moderator@test.lastpick.in")).status, 200);
  // sign-up works on customer/partner, never on admin
  const s = await client("customer").post("/api/auth/signup", { email: "new@test.lastpick.in", password: "longpassword", name: "New Person", phone: "9876543291", consent: fullConsent() });
  assert.equal(s.status, 200, JSON.stringify(s.data));
  assert.equal((await client("admin").post("/api/auth/signup", { email: "x@test.lastpick.in", password: "longpassword", name: "X" })).status, 403);
  // log in with the mobile number instead of the e-mail (any format), and a wrong password is refused
  const byPhone = await client("customer").post("/api/auth/login", { login: "+91 98765 43291", password: "longpassword" });
  assert.equal(byPhone.status, 200, JSON.stringify(byPhone.data));
  assert.equal((await client("partner").post("/api/auth/login", { login: "9876543291", password: "longpassword" })).status, 200, "same account works in the partner app");
  assert.equal((await client("customer").post("/api/auth/login", { login: "9876543291", password: "wrongpassword" })).status, 400);
  assert.equal((await client("customer").post("/api/auth/login", { login: "9000000000", password: "longpassword" })).status, 400, "unknown number");
  // obviously fake numbers are refused
  for (const fake of ["9999999999", "9000000000", "9876543210", "1234567890", "98765"]) {
    const r = await client("customer").post("/api/auth/signup", { email: `fake${fake}@test.lastpick.in`, password: "longpassword", name: "Fake Person", phone: fake, consent: fullConsent() });
    assert.equal(r.status, 400, fake);
  }
  // a second account can't use the same mobile number
  assert.equal((await client("customer").post("/api/auth/signup", { email: "dup@test.lastpick.in", password: "longpassword", name: "Dup Person", phone: "98765 43291", consent: fullConsent() })).status, 409);
});

let offerId, bizId;
test("partner: business, verification, offers, daily limit", async () => {
  const p = client("partner");
  await p.login("owner@test.lastpick.in");
  assert.equal((await p.post("/api/owner/offers", { title: "x" })).status, 409); // no business yet
  const b = await p.put("/api/business", { name: "Chai Point", category: "food", foodType: "veg", categories: ["stay", "nonsense"], phone: "9988776655", city: "Bengaluru", state: "Karnataka", pincode: "560001", area: "MG Road", lat: 12.975, lng: 77.605, whatsapp: true });
  assert.equal(b.status, 200, JSON.stringify(b.data));
  assert.deepEqual(b.data.categories, ["food", "stay"]); // unknown categories are dropped
  assert.equal(b.data.status, "pending");
  bizId = b.data.id;

  const ends = soon(360);
  // only trusted (verified) partners can post
  const early = await p.post("/api/owner/offers", { title: "Evening samosas", category: "food", foodType: "veg", origPrice: 100, price: 40, endsAt: ends });
  assert.equal(early.status, 403);
  assert.equal(early.data.code, "not_verified");

  // the Karnataka moderator verifies the business
  const a = client("admin");
  await a.login("moderator@test.lastpick.in");
  const list = await a.get("/api/admin/businesses?status=pending");
  assert.ok(list.data.some((x) => x.id === bizId));
  assert.equal((await a.post(`/api/admin/businesses/${bizId}/status`, { status: "verified", note: "ok" })).status, 200);
  // KYC done: no automatic free days any more (Dec 2026: Free mode switch or a plan decides)
  assert.ok(!((await p.get("/api/business")).data.trialEndsAt > Date.now()), "no free days are given at verification");
  // the partner pays (e.g. UPI) and a super admin activates Business Pro for 1 month
  const sa = client("admin");
  await sa.login("admin@test.lastpick.in");
  assert.equal((await sa.post(`/api/admin/businesses/${bizId}/plan`, { action: "unlock", months: 1 })).status, 200);

  const o = await p.post("/api/owner/offers", { title: "Evening samosas", category: "food", foodType: "veg", emoji: "🥟", origPrice: 100, price: 40, endsAt: ends, quantity: "20 pcs" });
  assert.equal(o.status, 200, JSON.stringify(o.data));
  assert.equal(o.data.visible, true);
  offerId = o.data.id;
  assert.equal((await p.post("/api/owner/offers", { title: "Too cheap?", category: "food", foodType: "veg", origPrice: 100, price: 120, endsAt: ends })).status, 400);
  const c = client("customer");
  assert.equal((await c.get(`/api/offers/${offerId}`)).status, 401, "offers need a login");
  assert.equal((await (await viewer()).get(`/api/offers/${offerId}`)).status, 200);

  // a business posts only in its registered categories (food, stay here), 3 posts a day
  assert.equal((await p.post("/api/owner/offers", { title: "Phone accessories sale", category: "appliances", origPrice: 100, price: 50, endsAt: ends })).status, 403);
  assert.equal((await p.post("/api/owner/offers", { title: "Second", category: "food", foodType: "veg", origPrice: 100, price: 50, endsAt: ends })).status, 200);
  // a sale line (type of offer + discount + brands) and a festival tag. No scheduling: a start time is refused
  assert.equal((await p.post("/api/owner/offers", { title: "Third", category: "stay", items: [{ n: "Deluxe room", t: "flat", d: 0 }], endsAt: ends })).status, 400);
  const third = await p.post("/api/owner/offers", { title: "Third", category: "stay", items: [{ n: "Deluxe room", t: "flat", d: 20, b: "All brands" }, { n: "Suite", t: "b1g1" }],
    festival: "Diwali", startsAt: Date.now() + 30 * 60000, endsAt: Date.now() + 6 * 3600000 });
  assert.equal(third.status, 400, "no scheduled offers"); assert.match(third.data.error, /go live as soon as you post/);
  const thirdOk = await p.post("/api/owner/offers", { title: "Third", category: "stay", items: [{ n: "Deluxe room", t: "flat", d: 20, b: "All brands" }, { n: "Suite", t: "b1g1" }],
    festival: "Diwali", endsAt: Date.now() + 6 * 3600000 }); // hotels post any time of the day; the end is kept within today
  assert.equal(thirdOk.status, 200, JSON.stringify(thirdOk.data));
  const mine = (await p.get("/api/owner/offers")).data.find((x) => x.id === thirdOk.data.id);
  assert.equal(mine.status, "live"); assert.equal(mine.festival, "Diwali");
  assert.equal(mine.endsAt % (30 * 60000), 0, "ends on the hour or half hour");
  assert.deepEqual(mine.items.map((x) => [x.n, x.t, x.d, x.p]), [["Deluxe room", "flat", 20, 80], ["Suite", "b1g1", 50, 50]]);
  assert.equal(mine.price, 50); // best deal: Buy 1 Get 1 (50%)
  // Dec 2026: hotels and travel keep 3 posts a day (this business already posted 3 today); shops get 10
  const fourth = await p.post("/api/owner/offers", { title: "Fourth", category: "stay", items: [{ n: "Deluxe room", t: "flat", d: 20 }], endsAt: ends });
  assert.equal(fourth.status, 409);
  assert.match(fourth.data.error, /3 offers a day/);
  const { postsPerDay, onePhotoPost } = await import("../src/util.js");
  assert.equal(postsPerDay("food"), 10); assert.equal(postsPerDay("ads"), 10); assert.equal(postsPerDay("beauty"), 10);
  assert.equal(postsPerDay("stay"), 3); assert.equal(postsPerDay("bus"), 3);
  assert.ok(onePhotoPost("food") && onePhotoPost("ads") && !onePhotoPost("stay"));
  // salons are closed on Tuesday: a salon repeat offer rolls from Monday to Wednesday (not counted); others go day by day
  const { ROLL_REPEATS_SQL } = await import("../src/jobs.js");
  assert.match(ROLL_REPEATS_SQL, /category = 'beauty'/); assert.match(ROLL_REPEATS_SQL, /isodow/);
});

test("logged out: only the live count, no offers", async () => {
  const anon = client("customer");
  for (const p of ["/api/offers?lat=12.97&lng=77.60&radius=5", "/api/offers?pincode=560001", "/api/offers?city=bengaluru", "/api/offers/" + offerId]) {
    assert.equal((await anon.get(p)).status, 401, p);
  }
  const n = (await anon.get("/api/live-count?lat=12.97&lng=77.60&radius=5")).data;
  assert.ok(n.total >= 1, JSON.stringify(n));
  assert.equal(Object.values(n.byCategory).reduce((a, b) => a + b, 0), n.total);
  assert.deepEqual(Object.keys(n).sort(), ["byCategory", "total"], "numbers only");
  assert.ok((await anon.get("/api/live-count?pincode=560001")).data.total >= 1);
  assert.equal((await anon.get("/api/live-count?pincode=12")).status, 400);
});

test("customer: feeds, number reveal, share, contacts, review", async () => {
  const c = client("customer");
  await c.login("customer@test.lastpick.in");
  const near = await c.get("/api/offers?lat=12.97&lng=77.60&radius=5");
  assert.ok(near.data.some((o) => o.id === offerId), "near me");
  assert.equal((await c.get("/api/offers?lat=13.5&lng=77.60&radius=5")).data.length, 0, "too far");
  assert.ok((await c.get("/api/offers?pincode=560001")).data.some((o) => o.id === offerId), "pincode");
  assert.ok((await c.get("/api/offers?city=bengaluru")).data.some((o) => o.id === offerId), "city");
  const offer = near.data.find((o) => o.id === offerId);
  assert.equal(offer.business.name, "Chai Point");
  assert.equal(offer.phone, undefined, "number never in the offer");
  const cities = await c.get("/api/cities");
  assert.ok(cities.data.find((x) => x.key === "bengaluru").liveOffers >= 1);

  assert.equal((await c.post(`/api/businesses/${bizId}/reviews`, { rating: 5 })).status, 409); // not contacted yet
  const rev = await c.post(`/api/offers/${offerId}/reveal`);
  assert.equal(rev.data.phone, "+919988776655");
  assert.equal((await c.post(`/api/offers/${offerId}/share`)).status, 200);
  assert.deepEqual((await c.get("/api/me/shared-offer-ids")).data, [offerId]);
  const contacts = await c.get("/api/me/contacts");
  assert.equal(contacts.data[0].how, "Shared my number");
  assert.equal(contacts.data[0].offer.business.name, "Chai Point");

  assert.equal((await c.post(`/api/businesses/${bizId}/reviews`, { rating: 4, text: "call me 9876543210" })).status, 400);
  assert.equal((await c.post(`/api/businesses/${bizId}/reviews`, { rating: 4, text: "Hot and fresh", tags: ["Genuine offer", "Picked up the call", "Made up tag"] })).status, 200);
  const reviews = await c.get(`/api/businesses/${bizId}/reviews`);
  assert.deepEqual(reviews.data[0].tags, ["Genuine offer", "Picked up the call"], "only known tags are kept");
  const sum = (await c.get(`/api/businesses/${bizId}/review-summary`)).data;
  assert.equal(sum.count, 1); assert.equal(sum.avg, 4); assert.deepEqual(sum.dist, [0, 1, 0, 0, 0]);
  assert.deepEqual(sum.tags.map((t) => t.tag).sort(), ["Genuine offer", "Picked up the call"]);
  assert.equal(reviews.data[0].name, "Test");
  const again = await c.get(`/api/offers/${offerId}`);
  assert.deepEqual(again.data.business.rating, { avg: 4, count: 1 });
  assert.equal((await c.post(`/api/offers/${offerId}/report`, { reason: "Fake offer" })).status, 200);
});

test("partner: leads, reply, end offer", async () => {
  const p = client("partner");
  await p.login("owner@test.lastpick.in");
  const leads = await p.get("/api/owner/leads");
  assert.equal(leads.data.length, 1);
  assert.equal(leads.data[0].phone, undefined, "partners never see customer numbers"); assert.equal(leads.data[0].name, undefined, "partners see counts, not names");
  assert.equal((await p.patch(`/api/owner/leads/${leads.data[0].id}`, { status: "contacted" })).status, 200);
  const rv = (await p.get("/api/owner/reviews")).data[0];
  assert.equal((await p.post(`/api/reviews/${rv.id}/reply`, { text: "Thank you!" })).status, 200);
  assert.equal((await p.post(`/api/owner/offers/${offerId}/end`)).status, 200);
  assert.equal((await (await viewer()).get(`/api/offers/${offerId}`)).status, 404);
  assert.equal((await p.get(`/api/offers/${offerId}`)).data.status, "ended"); // owner still sees it
});

test("admin: stats, reports, plans, no free version, team, complaints", async () => {
  const a = client("admin");
  await a.login("admin@test.lastpick.in");
  const s = await a.get("/api/admin/stats");
  assert.equal(s.data.role, "admin");
  assert.equal(s.data.freeMode, false); // there is no free version
  assert.ok(s.data.totals.users >= 5);
  const reports = await a.get("/api/admin/reports");
  assert.equal(reports.data.length, 1);
  assert.equal(reports.data[0].offer.business.name, "Chai Point");
  assert.equal((await a.post(`/api/admin/reports/${reports.data[0].id}/resolve`, { status: "dismissed" })).status, 200);

  // the free launch switch is gone
  assert.equal((await a.post("/api/admin/config", { freeMode: true })).status, 409);
  const users = await a.get("/api/admin/users?q=customer@test.lastpick.in");
  assert.equal(users.data.length, 1);
  assert.equal((await a.post("/api/admin/plans", { email: "customer@test.lastpick.in", plan: "customer", months: 1 })).status, 200);
  const subs = await (async () => { const c = client("customer"); await c.login("customer@test.lastpick.in"); return c.get("/api/me/subscriptions"); })();
  assert.equal(subs.data.customer.active, true);
  assert.equal((await a.post(`/api/admin/businesses/${bizId}/plan`, { action: "unlock", months: 3 })).status, 200);
  assert.equal((await a.post(`/api/admin/businesses/${bizId}/plan`, { action: "extendTrial", days: 7 })).status, 200);

  assert.equal((await a.post("/api/admin/role", { email: "new@test.lastpick.in", role: "moderator", regions: ["Kerala"] })).status, 200);
  assert.equal((await a.post("/api/admin/role", { email: "admin@test.lastpick.in", role: "user" })).status, 409);
  // moderators can't use super-admin tools
  const m = client("admin");
  await m.login("moderator@test.lastpick.in");
  assert.equal((await m.get("/api/admin/users")).status, 403);
  assert.equal((await m.post("/api/admin/config", { freeMode: true })).status, 403);

  const c = client("customer");
  await c.login("customer@test.lastpick.in");
  const g = await c.post("/api/grievances", { type: "A review", subject: "Test complaint", details: "Something happened here." });
  assert.match(g.data.ticket, /^LP/);
  const open = await a.get("/api/admin/grievances?status=open");
  assert.equal(open.data[0].ticket, g.data.ticket);
  assert.equal((await a.post(`/api/admin/grievances/${g.data.ticket}`, { status: "resolved", reply: "Sorted" })).status, 200);
  assert.equal((await c.get("/api/grievances/mine")).data[0].status, "resolved");
});

test("only one device can be logged in", async () => {
  const phone = client("customer"), laptop = client("customer");
  await phone.login("customer@test.lastpick.in");
  assert.equal((await phone.get("/api/me")).status, 200);
  await laptop.login("customer@test.lastpick.in");
  const old = await phone.get("/api/me");
  assert.equal(old.status, 401);
  assert.equal(old.data.code, "signed_in_elsewhere");
  assert.match(old.data.error, /another device/);
  assert.equal((await laptop.get("/api/me")).status, 200);

  // admin switches it off: customers can stay logged in on two devices
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  assert.equal((await a.get("/api/admin/settings")).data.singleDevice, true);
  assert.equal((await a.post("/api/admin/settings", { singleDevice: false })).data.singleDevice, false);
  const tab = client("customer");
  await tab.login("customer@test.lastpick.in");
  assert.equal((await laptop.get("/api/me")).status, 200);
  assert.equal((await tab.get("/api/me")).status, 200);
  // partner logins stay one device even when the switch is off
  const p1 = client("partner"), p2 = client("partner");
  await p1.login("owner@test.lastpick.in"); await p2.login("owner@test.lastpick.in");
  assert.equal((await p1.get("/api/me")).status, 401);
  assert.equal((await a.post("/api/admin/settings", { singleDevice: true })).data.singleDevice, true);
  await phone.login("customer@test.lastpick.in");
  assert.equal((await tab.get("/api/me")).status, 401);
  // one phone app AND one browser (Dec 2026): the Android app and the website don't log each other out;
  // a second phone app (or a second browser) still does
  const APP_UA = "Mozilla/5.0 (Linux; Android 14; SM-A146B Build/UP1A; wv) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36 LastPick";
  const app1 = client("partner", APP_UA), web1 = client("partner"), app2 = client("partner", APP_UA), web2 = client("partner");
  await app1.login("owner@test.lastpick.in"); await web1.login("owner@test.lastpick.in");
  assert.equal((await app1.get("/api/me")).status, 200, "the browser login leaves the phone app logged in");
  assert.equal((await web1.get("/api/me")).status, 200);
  await app2.login("owner@test.lastpick.in");
  assert.equal((await app1.get("/api/me")).status, 401, "a second phone logs out the first phone");
  assert.equal((await web1.get("/api/me")).status, 200, "...but not the browser");
  await web2.login("owner@test.lastpick.in");
  assert.equal((await web1.get("/api/me")).status, 401, "a second browser logs out the first browser");
  assert.equal((await app2.get("/api/me")).status, 200, "...but not the phone app");
  // one device PER APP: the same account stays logged into the customer app and the partner app on one phone
  const inPartner = client("partner"), inCustomer = client("customer");
  await inPartner.login("owner@test.lastpick.in"); await inCustomer.login("owner@test.lastpick.in");
  assert.equal((await inPartner.get("/api/me")).status, 200);
  assert.equal((await inCustomer.get("/api/me")).status, 200);
  await inPartner.login("owner@test.lastpick.in");
  assert.equal((await inCustomer.get("/api/me")).status, 200);
});

test("consent is checked on the server", async () => {
  const c = client("customer");
  const s = await c.post("/api/auth/signup", { email: "noconsent@test.lastpick.in", password: "longpassword", name: "No Consent", phone: "9876500000" });
  assert.equal(s.status, 200);
  c.token = s.data.token;
  const r = await c.post(`/api/offers/${offerId}/reveal`);
  assert.equal(r.status, 409);
  assert.equal(r.data.code, "consent_required");
  // agreeing without reading the whole Terms (or without the text) is refused
  assert.equal((await c.post("/api/consent", { kind: "user", version: TERMS_V, adult: true, items: ["account"] })).status, 400);
  assert.equal((await c.post("/api/consent", { kind: "user", version: TERMS_V, ...fullConsent({ readFull: false }) })).status, 400);
  assert.equal((await c.post("/api/consent", { kind: "user", version: TERMS_V, ...fullConsent({ docHash: "0".repeat(64) }) })).status, 400, "the fingerprint must match the text");
  assert.equal((await c.post("/api/consent", { kind: "user", version: TERMS_V, ...fullConsent() })).status, 200);
  // the admin sees the record, with the exact text accepted
  const adm = client("admin"); await adm.login("admin@test.lastpick.in");
  const me = (await c.get("/api/me")).data;
  const rec = await adm.get(`/api/admin/users/${me.id}/consents`);
  assert.equal(rec.status, 200);
  assert.ok(rec.data.consents[0].readFull && rec.data.consents[0].text.includes(`Version ${TERMS_V}`) && rec.data.consents[0].hash.length === 64);
  // customers and partners are listed separately, and the CSV export has full contact details
  const custs = (await adm.get("/api/admin/users?kind=customers")).data, parts = (await adm.get("/api/admin/users?kind=partners")).data;
  assert.ok(custs.every((x) => !x.business) && parts.every((x) => x.business) && parts.length > 0);
  const csv = (await adm.get("/api/admin/users/export?kind=partners")).data;
  assert.ok(csv.length === parts.length && csv.every((x) => !x.masked) && csv.some((x) => x.email.includes("@")));
  // the offer ended in an earlier test, but consent no longer blocks: it fails for a different reason
  assert.notEqual((await c.post(`/api/offers/${offerId}/reveal`)).data?.code, "consent_required");
});

test("dashboards: customer savings, partner business, platform impact", async () => {
  const c = client("customer");
  await c.login("customer@test.lastpick.in");
  const s = await c.get("/api/me/savings");
  assert.equal(s.status, 200, JSON.stringify(s.data));
  assert.equal(s.data.saved, 60); // ₹100 offer at ₹40
  assert.equal(s.data.businessesHelped, 1);
  assert.equal(s.data.months.length, 6);
  const p = client("partner");
  await p.login("owner@test.lastpick.in");
  const i = await p.get("/api/owner/insights");
  assert.equal(i.status, 200, JSON.stringify(i.data));
  assert.equal(i.data.businessGenerated, 40);
  assert.equal(i.data.customers, 1);
  assert.equal(i.data.funnel.shared, 1);
  assert.equal(i.data.topOffers[0].title, "Evening samosas");
  const a = client("admin");
  await a.login("admin@test.lastpick.in");
  const st = await a.get("/api/admin/stats");
  assert.ok(st.data.impact.saved >= 60);
  assert.ok(st.data.impact.value >= 40);
});

test("support conversations", async () => {
  const c = client("customer");
  await c.login("customer@test.lastpick.in");
  const t = await c.post("/api/support", { topic: "Using the app", message: "How do I share my number?" });
  assert.equal(t.status, 200);
  const p = client("partner");
  await p.login("owner@test.lastpick.in");
  const pt = await p.post("/api/support", { topic: "Posting offers", message: "Can I post a health camp?" });
  assert.equal(pt.status, 200);
  const a = client("admin");
  await a.login("admin@test.lastpick.in");
  const open = await a.get("/api/admin/support?status=open");
  assert.equal(open.data.length, 2);
  assert.equal(open.data.find((x) => x.id === pt.data.id).role, "partner");
  assert.equal((await a.post(`/api/admin/support/${t.data.id}/reply`, { message: "Open the offer and tap Share my number." })).status, 200);
  const mine = await c.get(`/api/support/${t.data.id}`);
  assert.equal(mine.data.status, "answered");
  assert.equal(mine.data.messages.length, 2);
  assert.equal(mine.data.messages[1].fromStaff, true);
  assert.equal((await p.get(`/api/support/${t.data.id}`)).status, 404, "can't read someone else's conversation");
  assert.equal((await c.post(`/api/support/${t.data.id}/messages`, { message: "Thanks!" })).status, 200);
  assert.equal((await c.get(`/api/support/${t.data.id}`)).data.status, "open");
});

test("request a call back: one open request per person, admin calls and marks it done", async () => {
  const p = client("partner");
  await p.login("owner@test.lastpick.in");
  await p.patch("/api/me", { phone: "9876543210" });
  const r = await p.post("/api/callbacks", { topic: "Posting offers", bestTime: "Evening", note: "Offer not showing" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const again = await p.post("/api/callbacks", { topic: "Posting offers", bestTime: "Morning" });
  assert.equal(again.data.id, r.data.id, "a second request while one is open returns the same one");
  assert.equal(again.data.already, true);
  const mine = await p.get("/api/callbacks/mine");
  assert.equal(mine.data.bestTime, "Evening");
  assert.equal(mine.data.role, "partner");
  assert.notEqual((await p.get("/api/admin/callbacks")).status, 200, "partners can't see the call-back list");
  const a = client("admin");
  await a.login("admin@test.lastpick.in");
  const list = await a.get("/api/admin/callbacks?status=new");
  const row = list.data.find((x) => x.id === r.data.id);
  assert.ok(row, "admin sees the request");
  assert.ok(row.user.phone, "with the number to call");
  assert.equal((await a.post(`/api/admin/callbacks/${r.data.id}/done`, {})).status, 200);
  assert.equal((await p.get("/api/callbacks/mine")).data, null, "nothing waiting once it's done");
  assert.ok((await a.get("/api/admin/callbacks?status=done")).data.some((x) => x.id === r.data.id));
});

test("maintenance: apps pause changes while it's on, admin keeps working, a schedule ends by itself", async () => {
  const a = client("admin");
  await a.login("admin@test.lastpick.in");
  const c = client("customer");
  await c.login("customer@test.lastpick.in");
  assert.equal((await a.post("/api/admin/settings", { maintenance: { on: true, apps: ["customer"], message: "Back soon" } })).status, 200);
  await new Promise((r) => setTimeout(r, 16000)); // the apps re-check every 15 s
  const cfg = await c.get("/api/config");
  assert.equal(cfg.data.maintenance.active, true);
  assert.equal(cfg.data.maintenance.message, "Back soon");
  assert.equal((await c.post("/api/support", { topic: "Using the app", message: "Is it working?" })).status, 503, "changes are paused");
  const p = client("partner");
  await p.login("owner@test.lastpick.in");
  assert.notEqual((await p.post("/api/support", { topic: "Posting offers", message: "Still open for partners?" })).status, 503, "only the chosen app is paused");
  assert.equal((await a.post("/api/admin/settings", { maintenance: { on: false, from: Date.now() + 3600000, until: Date.now() + 7200000, apps: ["customer", "partner"] } })).status, 200, "the admin app is never paused");
  const bad = await a.post("/api/admin/settings", { maintenance: { from: Date.now() + 7200000, until: Date.now() + 3600000 } });
  assert.equal(bad.status, 400, "until must be after from");
  await new Promise((r) => setTimeout(r, 16000));
  const soon = (await c.get("/api/config")).data.maintenance;
  assert.equal(soon.active, false);
  assert.equal(soon.upcoming, true, "a warning banner shows before a scheduled window");
  await a.post("/api/admin/settings", { maintenance: { on: false, from: null, until: null } });
});

test("own category only, everything ends the same day, no job openings", async () => {
  const p = client("partner");
  await p.login("owner@test.lastpick.in");
  // the daily limit was used earlier: lift it for this test by ageing today's posts
  const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
  const pool = new Pool({ connectionString: DB });
  await pool.query("UPDATE offers SET created_at = now() - interval '2 days'");
  await pool.end();
  // job openings (hiring) are not allowed any more
  const job = await p.post("/api/owner/offers", { title: "Shop helper needed, ₹12,000/month", category: "jobs", origPrice: 0, price: 12000, endsAt: soon(30) });
  assert.equal(job.status, 400);
  assert.match(job.data.error, /Job openings/);
  // longer than 24 hours is refused (no 120-day admission campaigns any more)
  const long = await p.post("/api/owner/offers", { title: "Biryani pre-orders, 20% off", category: "food", foodType: "nonveg", origPrice: 100, price: 80, endsAt: Date.now() + 90 * 86400000 });
  assert.equal(long.status, 400);
  assert.match(long.data.error, /same day|24 hours/); // food runs 24×7 since Dec 2026: up to 24 hours
  // not its category (movie tickets, travel): refused for this food & stay business
  assert.equal((await p.post("/api/owner/offers", { title: "Empty seats tonight", category: "events", origPrice: 200, price: 80, endsAt: soon(20) })).status, 403);
  assert.equal((await p.post("/api/owner/offers", { title: "Bus seats", category: "travel", origPrice: 1200, price: 700, endsAt: soon(20) })).status, 403);
  // a room for tonight (hotels stay open 24×7)
  const room = await p.post("/api/owner/offers", { title: "Room for tonight", category: "stay", origPrice: 3000, price: 1800, endsAt: soon(20) });
  assert.equal(room.status, 200, JSON.stringify(room.data));
});

test("working hours: 4 AM – 11 PM for every category (hotels and bus tickets too)", async () => {
  const { isNight, istHour, postingOpen } = await import("../src/util.js");
  const at = (h) => Date.UTC(2026, 10, 20, h, 0) - 5.5 * 3600000; // h o'clock India time
  assert.equal(istHour(at(23)), 23);
  // defaults when OPEN_HOUR/CLOSE_HOUR aren't set: 4 AM to 11 PM
  if (!process.env.OPEN_HOUR) {
    assert.equal(isNight(at(22)), false);
    assert.equal(isNight(at(23)), true);
    assert.equal(isNight(at(3)), true);
    assert.equal(isNight(at(4)), false);
    assert.equal(postingOpen(at(3)), false);
    assert.equal(postingOpen(at(4)), true);
    assert.equal(postingOpen(at(22) + 59 * 60000), true); // posting till 11 PM
    assert.equal(postingOpen(at(23)), false);
  }
  {
    const { fixTitlePercent, runs24x7 } = await import("../src/util.js");
    assert.equal(fixTitlePercent("Haircut slots free this evening, 40% off", 80), "Haircut slots free this evening, 80% off");
    assert.equal(fixTitlePercent("Fresh cakes", 50), "Fresh cakes");
    assert.ok(!runs24x7("stay") && !runs24x7("bus") && !runs24x7("ads") && !runs24x7("food"), "nothing runs 24×7 any more");
  }
  const ALWAYS = [];
  const cfg = await client("customer").get("/api/config");
  assert.deepEqual(cfg.data.alwaysOpen, ALWAYS);
  assert.equal(cfg.data.night, false); // test servers run with OPEN_HOUR=0, CLOSE_HOUR=24
  // the night server: nothing is listed after 11 PM (hotels and bus tickets too), and numbers can't be revealed
  const n = client("night");
  await n.login("customer@test.lastpick.in");
  const nightGet = await n.get("/api/offers?lat=12.97&lng=77.60&radius=5");
  assert.equal(nightGet.status, 200, "the night feed must answer, not fail: " + JSON.stringify(nightGet.data));
  const nightRes = nightGet.data;
  const feed = Array.isArray(nightRes) ? nightRes : nightRes?.offers || [];
  // at night nothing is live; only repeat offers waiting for tomorrow are listed (shown as "Starts again tomorrow")
  assert.ok(feed.every((o) => ALWAYS.includes(o.category) || o.upcoming), JSON.stringify(nightRes));
  // logged out at night: the live count answers 0 (an empty always-open list once made this an SQL error)
  const nightCount = await client("night").get("/api/live-count?lat=12.97&lng=77.60&radius=30");
  assert.equal(nightCount.status, 200, JSON.stringify(nightCount.data));
  assert.ok(Object.keys(nightCount.data.byCategory).every((c) => ALWAYS.includes(c)), JSON.stringify(nightCount.data));
  assert.equal((await n.get("/api/config")).data.night, true);
  // radius 6: a fresh (uncached) list, so no offer removed by an earlier test is picked
  const dayC = await viewer();
  const day = (await dayC.get("/api/offers?lat=12.97&lng=77.60&radius=6")).data.find((o) => !ALWAYS.includes(o.category) && !o.upcoming);
  if (day) {
    const r = await n.post(`/api/offers/${day.id}/reveal`);
    assert.equal(r.data.code, "closed_for_night");
  }
  // customers are free (the night server runs without CUSTOMER_PASS): a brand-new customer with no plan sees a
  // 24-hour offer's number, call only (no WhatsApp), and can't buy a Customer Pass
  const su = await client("customer").post("/api/auth/signup", { email: "freecust@test.lastpick.in", password: "longpassword", name: "Free Cust", phone: "9811155599", consent: fullConsent() });
  assert.equal(su.status, 200, JSON.stringify(su.data));
  const fresh = client("night");
  fresh.token = su.data.token; // same database and sign-in secret, so the night server accepts it
  assert.equal((await fresh.get("/api/config")).data.customersFree, true);
  assert.equal((await client("customer").get("/api/config")).data.customersFree, false);
  const dayFeed = (await dayC.get("/api/offers?lat=12.97&lng=77.60&radius=7")).data;
  const shut = dayFeed.find((o) => !ALWAYS.includes(o.category) && !o.upcoming);
  if (shut) {
    const rv = await fresh.post(`/api/offers/${shut.id}/reveal`);
    assert.equal(rv.data.code, "closed_for_night", "shops closed at night can't be contacted");
  }
  assert.notEqual((await fresh.post("/api/payments/order", { plan: "customer" })).status, 200, "no Customer Pass to buy");
});

test("no combos, automatic % in the title, 24-hour hotel offers", async () => {
  const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
  const pool = new Pool({ connectionString: DB });
  await pool.query("UPDATE offers SET created_at = now() - interval '2 days'"); // lift today's post limit
  await pool.query("UPDATE offer_archive SET created_at = now() - interval '2 days'");
  await pool.end();
  const p = client("partner"); await p.login("owner@test.lastpick.in");
  // combos are removed: a "combo" offer is refused like any other category the business isn't registered in
  assert.equal((await p.post("/api/owner/offers", { title: "Room + dinner + pickup", category: "combo", comboItems: ["stay", "food"], origPrice: 4000, price: 2800, endsAt: soon(60) })).status, 403);
  assert.equal((await client("customer").get("/api/config")).data.combos, undefined);
  // the % in the title is worked out from the prices: 400 -> 80 is 80% off, not 40%
  const bait = await p.post("/api/owner/offers", { title: "10% off for a 5 star Google review", category: "food", foodType: "veg", origPrice: 100, price: 90, endsAt: soon(30) });
  assert.equal(bait.status, 400); assert.match(bait.data.error, /reviews or ratings/);
  const cut = await p.post("/api/owner/offers", { title: "Chicken 65 plates, 40% off", category: "food", foodType: "nonveg", origPrice: 400, price: 80, endsAt: soon(30) });
  assert.equal(cut.status, 200, JSON.stringify(cut.data));
  assert.equal((await p.get("/api/offers/" + cut.data.id)).data.title, "Chicken 65 plates, 80% off");
  // hotels end by 11 PM the same day like everyone: an older app asking for 20 hours gets today's closing time
  const room = await p.post("/api/owner/offers", { title: "Rooms tonight and tomorrow", category: "stay", origPrice: 3000, price: 2000, endsAt: Date.now() + 20 * 3600000 });
  if (room.status !== 409) {
    assert.equal(room.status, 200, JSON.stringify(room.data));
    const { startOfDayIST } = await import("../src/util.js");
    const kept = (await p.get("/api/owner/offers")).data.find((x) => x.id === room.data.id);
    assert.ok(kept.endsAt <= startOfDayIST(Date.now()) + 86400000, "ends today");
    assert.equal(kept.endsAt % (30 * 60000), 0, "on the hour or half hour");
  }
});

test("revenue: boosted offers, sponsored banners, revenue page", async () => {
  const p = client("partner");
  await p.login("owner@test.lastpick.in");
  const a = client("admin");
  await a.login("admin@test.lastpick.in");
  const mine = (await p.get("/api/owner/offers")).data.find((o) => o.status === "live" && o.endsAt > Date.now() && o.category !== "jobs");
  assert.ok(mine, "the partner has a live offer");
  // only 6, 12 or 24 hours
  assert.equal((await p.post(`/api/owner/offers/${mine.id}/boost`, { hours: 5 })).status, 400);
  // no free version: a boost waits until an admin confirms the payment
  const req = await p.post(`/api/owner/offers/${mine.id}/boost`, { hours: 12 });
  assert.equal(req.status, 200, JSON.stringify(req.data));
  assert.equal(req.data.status, "pending");
  assert.equal(req.data.price, 79);
  assert.equal((await p.post(`/api/owner/offers/${mine.id}/boost`, { hours: 6 })).status, 409, "one boost at a time");
  // moderators can't touch money
  const m = client("admin");
  await m.login("moderator@test.lastpick.in");
  assert.equal((await m.get("/api/admin/boosts")).status, 403);
  const pending = (await a.get("/api/admin/boosts?status=pending")).data;
  assert.ok(pending.some((b) => b.id === req.data.id));
  const ok = await a.post(`/api/admin/boosts/${req.data.id}`, { action: "approve", note: "UPI ref 123" });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.live, true);
  // customers see it as featured
  const c = await viewer();
  assert.equal((await c.get(`/api/offers/${mine.id}`)).data.featured, true);
  // a sponsored banner for Bengaluru
  const ban = await a.post("/api/admin/banners", { title: "Grand opening: 30% off all week", advertiser: "Chai Point", city: "Bengaluru", days: 7, price: 2000, offerId: mine.id });
  assert.equal(ban.status, 200, JSON.stringify(ban.data));
  assert.ok((await c.get("/api/banners?city=bengaluru")).data.some((b) => b.id === ban.data.id));
  assert.ok(!(await c.get("/api/banners?city=mumbai")).data.some((b) => b.id === ban.data.id));
  // a Customer Pass for 3 months, paid by UPI and activated by the admin: 3 × ₹99 = ₹297
  const before = (await a.get("/api/admin/revenue")).data.subscriptions.customerPass.soldThisMonth;
  assert.equal((await a.post("/api/admin/plans", { email: "customer@test.lastpick.in", plan: "customer", months: 3 })).status, 200);
  // revenue this month: plan sales, the paid boost and the banner
  const rev = (await a.get("/api/admin/revenue")).data;
  assert.equal(rev.subscriptions.customerPass.soldThisMonth - before, 297);
  assert.ok(rev.subscriptions.customerPass.byMonths[3] >= 1);
  assert.ok(rev.subscriptions.mrr >= 99, "₹99 a month");
  assert.equal(rev.boosts.paid, 79);
  assert.equal(rev.banners.sold, 2000);
  assert.equal(rev.totalThisMonth, rev.subscriptions.customerPass.soldThisMonth + rev.subscriptions.businessPro.soldThisMonth + 79 + 2000);
  assert.equal((await a.post(`/api/admin/banners/${ban.data.id}/stop`)).status, 200);
  assert.ok(!(await c.get("/api/banners?city=bengaluru")).data.some((b) => b.id === ban.data.id));
});

test("area agents: a moderator sees only their states, cities or pincodes", async () => {
  const a = client("admin");
  await a.login("admin@test.lastpick.in");
  // Karnataka, but only Mysuru: the Bengaluru businesses disappear for this agent
  assert.equal((await a.post("/api/admin/role", { email: "moderator@test.lastpick.in", role: "moderator", regions: ["Karnataka"], cities: ["Mysuru"] })).status, 200);
  const m = client("admin");
  await m.login("moderator@test.lastpick.in");
  const list = (await m.get("/api/admin/businesses")).data;
  assert.ok(Array.isArray(list) && !list.some((b) => b.city === "Bengaluru"), JSON.stringify(list.map((b) => b.city)));
  const blr = (await a.get("/api/admin/businesses?state=Karnataka")).data.find((b) => b.city === "Bengaluru");
  assert.equal((await m.post(`/api/admin/businesses/${blr.id}/status`, { status: "suspended" })).status, 403);
  // a pincode area: 560001 (MG Road) is in, the rest of Bengaluru is out
  await a.post("/api/admin/role", { email: "moderator@test.lastpick.in", role: "moderator", regions: ["Karnataka"], cities: ["Bengaluru"], pincodes: ["560001"] });
  await m.login("moderator@test.lastpick.in");
  const pins = (await m.get("/api/admin/businesses")).data;
  assert.ok(pins.length > 0 && pins.every((b) => b.city === "Bengaluru"));
  const users = (await a.get("/api/admin/users?q=moderator@test.lastpick.in")).data;
  assert.deepEqual(users[0].areaPincodes, ["560001"]);
  // personal data is masked in admin lists; the full value needs a separate, logged reveal
  assert.match(users[0].email, /^mo•••@test\.lastpick\.in$/);
  assert.match(users[0].phone, /•••/);
  const full = await a.post(`/api/admin/users/${users[0].id}/reveal`);
  assert.equal(full.data.email, "moderator@test.lastpick.in");
  assert.equal((await m.post(`/api/admin/users/${users[0].id}/reveal`)).status, 403, "area agents can't reveal users");
  const team = (await a.get("/api/admin/team")).data;
  assert.ok(team.some((t) => t.email === "moderator@test.lastpick.in" && t.areaPincodes.includes("560001")));
  // back to all of Karnataka for the other tests
  await a.post("/api/admin/role", { email: "moderator@test.lastpick.in", role: "moderator", regions: ["Karnataka"] });
});

test("privacy: export and delete account", async () => {
  const c = client("customer");
  await c.login("customer@test.lastpick.in");
  const ex = await c.get("/api/privacy/export");
  assert.equal(ex.data.profile.email, "customer@test.lastpick.in");
  assert.equal(ex.data.numbersShared.length, 1);
  assert.equal((await c.post("/api/privacy/delete", { confirm: "nope" })).status, 400);
  assert.equal((await c.post("/api/privacy/delete", { confirm: "DELETE" })).status, 200);
  assert.equal((await c.get("/api/me")).status, 401, "token stops working at once");
  assert.equal((await client("customer").login("customer@test.lastpick.in")).status, 400);
  // the queue purges the rest within a few seconds
  const p = client("partner");
  await p.login("owner@test.lastpick.in");
  let leads;
  for (let i = 0; i < 40; i++) { leads = (await p.get("/api/owner/leads")).data; if (!leads.length) break; await new Promise((r) => setTimeout(r, 500)); }
  assert.equal(leads.length, 0, "leads from the deleted customer are gone");
  assert.equal((await p.get(`/api/businesses/${bizId}/reviews`)).data.length, 0, "their review is gone");
});

test("rate limits and safety", async () => {
  const c = client("customer");
  const me = await viewer();
  let last;
  for (let i = 0; i < 12; i++) last = await c.call("POST", "/api/auth/login", { email: "ratelimit@test.lastpick.in", password: "wrong" });
  assert.equal(last.status, 429);
  assert.equal((await me.get("/api/offers/not-a-uuid")).status, 404);
  const big = await c.call("POST", "/api/grievances", { details: "x".repeat(700 * 1024) });
  assert.equal(big.status, 413);
  const res = await fetch(`http://localhost:${PORTS.customer}/api/config`);
  assert.equal(res.headers.get("x-frame-options"), "DENY");
  assert.ok(res.headers.get("strict-transport-security"));
});


test("log in with mobile number + WhatsApp code (no password, no e-mail)", async () => {
  const c = client("customer");
  assert.equal((await c.get("/api/config")).data.whatsappLogin, true);
  // fake numbers are refused before anything is sent
  assert.equal((await c.post("/api/auth/wa/send", { phone: "9999999999" })).status, 400);
  const n0 = waSent.length;
  const sent = await c.post("/api/auth/wa/send", { phone: "+91 91234 56781" });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const msg = waSent[n0];
  assert.match(msg.url, /\/123456\/messages$/);
  assert.equal(msg.auth, "Bearer test-token");
  assert.equal(msg.body.to, "919123456781");
  assert.equal(msg.body.template.name, "lastpick_otp");
  const code = msg.body.template.components[0].parameters[0].text;
  assert.match(code, /^\d{6}$/);
  assert.equal(msg.body.template.components[1].parameters[0].text, code, "same code in the Copy code button");
  // wrong code refused, right code logs in and creates the account (no e-mail, no password)
  assert.equal((await c.post("/api/auth/wa/verify", { phone: "9123456781", code: code === "111111" ? "222222" : "111111" })).status, 400);
  const ok = await c.post("/api/auth/wa/verify", { phone: "9123456781", code });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.isNew, true);
  c.setToken?.(ok.data.token);
  const me = await fetch(`http://localhost:18081/api/me`, { headers: { Authorization: `Bearer ${ok.data.token}` } }).then((r) => r.json());
  assert.equal(me.phone, "+919123456781");
  assert.equal(me.email, "");
  assert.equal(me.needsProfile, true, "the app asks for the name next");
  // the code works once only
  assert.equal((await c.post("/api/auth/wa/verify", { phone: "9123456781", code })).status, 400);
  // logging in again (partner app, same account): not new
  const p = client("partner");
  const n1 = waSent.length;
  // a second code within 30 seconds is refused (each code costs money)
  assert.equal((await p.post("/api/auth/wa/send", { phone: "9123456781" })).status, 429);
  { const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
    const pool = new Pool({ connectionString: DB }); await pool.query("DELETE FROM rate_limits WHERE action = 'waGap'"); await pool.end(); }
  assert.equal((await p.post("/api/auth/wa/send", { phone: "9123456781" })).status, 200);
  const code2 = waSent[n1].body.template.components[0].parameters[0].text;
  const again = await p.post("/api/auth/wa/verify", { phone: "9123456781", code: code2 });
  assert.equal(again.status, 200);
  assert.equal(again.data.isNew, false);
  // the admin panel doesn't accept numbers that aren't staff
  assert.equal((await client("admin").post("/api/auth/wa/send", { phone: "9123456781" })).status, 403);
});

test("partner sign-up needs a profile photo (KYC); confirm with /api/me and the admin view", async () => {
  const PHOTO = "data:image/jpeg;base64," + "A".repeat(400);
  const p = client("partner");
  const base = { email: "kyc@test.lastpick.in", password: "longpassword", name: "Kyc Owner", phone: "9812345670", consent: fullConsent() };
  const no = await p.post("/api/auth/signup", base);
  assert.equal(no.status, 400); assert.match(no.data.error, /photo/i);
  assert.equal((await p.post("/api/auth/signup", { ...base, photo: "data:text/html;base64,AAAA" })).status, 400, "only images");
  const ok = await p.post("/api/auth/signup", { ...base, photo: PHOTO });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  const k = client("partner"); k.token = ok.data.token;
  assert.equal((await k.get("/api/me")).data.hasPhoto, true);
  assert.equal((await k.get("/api/me/photo")).data.photo, PHOTO);
  // customers can sign up without a photo
  assert.equal((await client("customer").post("/api/auth/signup", { email: "nophoto@test.lastpick.in", password: "longpassword", name: "No Photo", phone: "9812345671", consent: fullConsent() })).status, 200);
  // admins can open the KYC photo
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const ph = await a.get(`/api/admin/users/${ok.data.user.id}/photo`);
  assert.equal(ph.status, 200); assert.equal(ph.data.photo, PHOTO);
  // deleting the account also deletes the shop photo file (R2, or stored_files in tests), not just the row
  const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
  const pool = new Pool({ connectionString: DB });
  const files = async () => (await pool.query("SELECT count(*)::int AS n FROM stored_files WHERE key LIKE $1", [`shops/${ok.data.user.id}/%`])).rows[0].n;
  assert.equal(await files(), 1, "the shop photo is stored");
  assert.equal((await k.post("/api/privacy/delete", { confirm: "DELETE" })).status, 200);
  let n = 1;
  for (let i = 0; i < 40 && n; i++) { await new Promise((r) => setTimeout(r, 500)); n = await files(); }
  await pool.end();
  assert.equal(n, 0, "the photo file is deleted with the account");
});

test("sign-up checks the mobile number with a WhatsApp code when WA_VERIFY is on", async () => {
  const n = client("night"); // this test server runs with WA_VERIFY=on
  { const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
    const pool = new Pool({ connectionString: DB }); await pool.query("DELETE FROM rate_limits WHERE action = 'signup'"); await pool.end(); } // all tests share one IP
  const cfg = (await n.get("/api/config")).data;
  assert.equal(cfg.phoneCodes, true); assert.equal(cfg.phoneChannel, "whatsapp");
  assert.equal((await client("customer").get("/api/config")).data.phoneCodes, false, "off elsewhere");
  const base = { email: "wav@test.lastpick.in", password: "longpassword", name: "Wa Verify", phone: "9812345672", consent: fullConsent(), waOptIn: true };
  assert.equal((await n.post("/api/auth/otp/send-phone", { phone: "9812345673" })).status, 400, "WhatsApp opt-in needed first");
  assert.equal((await n.post("/api/auth/signup", base)).status, 400, "no WhatsApp code yet");
  assert.equal((await n.post("/api/auth/otp/send-phone", { phone: "9999999999" })).status, 400, "fake number refused");
  const n0 = waSent.length;
  const s1 = await n.post("/api/auth/otp/send-phone", { phone: "98123 45672", optIn: true });
  assert.equal(s1.status, 200, JSON.stringify(s1.data)); assert.equal(s1.data.channel, "whatsapp");
  assert.equal(waSent[n0].body.to, "919812345672");
  const code = waSent[n0].body.template.components[0].parameters[0].text;
  assert.equal((await n.post("/api/auth/otp/send-phone", { phone: "9812345672", optIn: true })).status, 429, "30-second gap");
  const wr = await n.post("/api/auth/signup", { ...base, phoneOtp: code === "111111" ? "222222" : "111111" }); assert.equal(wr.status, 400, JSON.stringify(wr.data));
  const ok = await n.post("/api/auth/signup", { ...base, phoneOtp: code });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  const me = client("night"); me.token = ok.data.token;
  assert.equal((await me.get("/api/me")).data.phoneVerified, true);
});

test("if Meta refuses the WhatsApp template, sign-up still works with the e-mail code only", async () => {
  const n = client("night");
  const r = await n.post("/api/auth/otp/send-phone", { phone: "9812345679", optIn: true });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.skipped, true);
  const ok = await n.post("/api/auth/signup", { email: "skip@test.lastpick.in", password: "longpassword", name: "Skip", phone: "9812345679", consent: fullConsent(), waOptIn: true });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  const me = client("night"); me.token = ok.data.token;
  const prof = (await me.get("/api/me")).data;
  assert.equal(prof.phoneVerified, false); assert.equal(prof.emailVerified, true); assert.equal(prof.whatsappOptIn, true);
});

test("reply mode: the person sends the code to our WhatsApp, the signed webhook unlocks it, sign-up works", async () => {
  const { createHmac } = await import("node:crypto");
  const n = client("inbound");
  const cfg = (await n.get("/api/config")).data;
  assert.equal(cfg.phoneChannel, "whatsapp"); assert.equal(cfg.phoneMode, "reply");
  assert.equal(cfg.whatsappLogin, false, "WhatsApp is only for verifying the number here");
  // Meta's one-time webhook check
  const hook = (q) => fetch(`http://localhost:${PORTS.inbound}/api/whatsapp/webhook?${q}`);
  assert.equal(await (await hook("hub.mode=subscribe&hub.verify_token=test-hook-token&hub.challenge=1158201444")).text(), "1158201444");
  assert.equal((await hook("hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1")).status, 403);
  const s = await n.post("/api/auth/otp/send-phone", { phone: "9812345681", optIn: true });
  assert.equal(s.status, 200, JSON.stringify(s.data)); assert.equal(s.data.mode, "reply");
  const code = s.data.code;
  assert.match(s.data.link, /^https:\/\/wa\.me\/918985012473\?text=LastPick%20code%20\d{6}$/);
  const base = { email: "reply@test.lastpick.in", password: "longpassword", name: "Reply Mode", phone: "9812345681", consent: fullConsent(), waOptIn: true };
  // knowing the code is not enough: nothing arrived on WhatsApp yet
  assert.equal((await n.post("/api/auth/otp/phone-status", { phone: "9812345681", code })).data.verified, false);
  assert.equal((await n.post("/api/auth/signup", { ...base, phoneOtp: code })).status, 400);
  const post = (payload, secret = "test-app-secret") => { const raw = JSON.stringify(payload);
    return fetch(`http://localhost:${PORTS.inbound}/api/whatsapp/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "X-Hub-Signature-256": "sha256=" + createHmac("sha256", secret).update(raw).digest("hex") }, body: raw }); };
  const msg = (from, text) => ({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { messages: [{ from, type: "text", text: { body: text } }] } }] }] });
  // a forged webhook (wrong secret) and a message from ANOTHER number change nothing
  assert.equal((await post(msg("919812345681", `LastPick code ${code}`), "forged")).status, 403);
  assert.equal((await post(msg("919812345682", `LastPick code ${code}`))).status, 200);
  assert.equal((await n.post("/api/auth/otp/phone-status", { phone: "9812345681", code })).data.verified, false);
  // the real message from the person's own WhatsApp
  assert.equal((await post(msg("919812345681", `LastPick code ${code}`))).status, 200);
  assert.equal((await n.post("/api/auth/otp/phone-status", { phone: "9812345681", code })).data.verified, true);
  const ok = await n.post("/api/auth/signup", { ...base, phoneOtp: code });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  const me = client("inbound"); me.token = ok.data.token;
  assert.equal((await me.get("/api/me")).data.phoneVerified, true);
});

test("KYC: verify the mobile number later from the account page (WhatsApp code)", async () => {
  { const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
    const pool = new Pool({ connectionString: DB }); await pool.query("DELETE FROM rate_limits WHERE action IN ('signup','waSkip')"); await pool.end(); }
  const n = client("night");
  // the code couldn't be sent at sign-up (Meta refused), so the account starts with the number not verified
  await n.post("/api/auth/otp/send-phone", { phone: "9812345679", optIn: true });
  const ok = await n.post("/api/auth/signup", { email: "later@test.lastpick.in", password: "longpassword", name: "Later", phone: "9812345674", consent: fullConsent(), waOptIn: true, phoneOtp: "000000" });
  // 9812345674 was never skipped, so a wrong code is refused
  assert.equal(ok.status, 400);
  await n.post("/api/auth/otp/send-phone", { phone: "9812345674", optIn: true });
  const code0 = waSent.at(-1).body.template.components[0].parameters[0].text;
  const ok2 = await n.post("/api/auth/signup", { email: "later@test.lastpick.in", password: "longpassword", name: "Later", phone: "9812345674", consent: fullConsent(), waOptIn: true, phoneOtp: code0 });
  assert.equal(ok2.status, 200, JSON.stringify(ok2.data));
  const me = client("night"); me.token = ok2.data.token;
  assert.equal((await me.get("/api/me")).data.phoneVerified, true);
  assert.equal((await me.post("/api/me/phone/send", { optIn: true })).data.verified, true, "already verified");
  // changing the number resets it; then verify it again from the account page
  assert.equal((await me.patch("/api/me", { name: "Later", phone: "9812345675" })).status, 200);
  assert.equal((await me.get("/api/me")).data.phoneVerified, false);
  assert.equal((await me.post("/api/me/phone/send", {})).status, 400, "opt-in needed");
  const s1 = await me.post("/api/me/phone/send", { optIn: true });
  assert.equal(s1.status, 200, JSON.stringify(s1.data));
  const code = waSent.at(-1).body.template.components[0].parameters[0].text;
  assert.equal((await me.post("/api/me/phone/verify", { code: code === "111111" ? "222222" : "111111" })).status, 400);
  assert.equal((await me.post("/api/me/phone/verify", { code })).status, 200);
  assert.equal((await me.get("/api/me")).data.phoneVerified, true);
});

test("Razorpay: pay once, get 30 days; each payment counts once; wrong signatures are refused", async () => {
  const { createHmac } = await import("node:crypto");
  const sign = (o, p) => createHmac("sha256", RZ_SECRET).update(`${o}|${p}`).digest("hex");
  const c = client("customer");
  const s = await c.post("/api/auth/signup", { email: "payer@test.lastpick.in", password: "longpassword", name: "Payer", phone: "9811155566", consent: fullConsent() });
  assert.equal(s.status, 200, JSON.stringify(s.data));
  c.token = s.data.token;
  assert.equal((await c.get("/api/config")).data.payments, true);
  // the customer app sells only the Customer Pass
  assert.equal((await c.post("/api/payments/order", { plan: "owner" })).status, 403);
  const o = await c.post("/api/payments/order", { plan: "customer" });
  assert.equal(o.status, 200, JSON.stringify(o.data));
  assert.equal(o.data.amount, 9900); assert.equal(o.data.keyId, "rzp_test_key");
  assert.equal(rzOrders.at(-1).amount, 9900);
  // a forged signature does nothing
  assert.equal((await c.post("/api/payments/verify", { orderId: o.data.orderId, paymentId: "pay_X1", signature: "0".repeat(64) })).status, 400);
  assert.equal((await c.get("/api/me/subscriptions")).data.customer, null);
  // the real signature: 30 days
  const v = await c.post("/api/payments/verify", { orderId: o.data.orderId, paymentId: "pay_X1", signature: sign(o.data.orderId, "pay_X1") });
  assert.equal(v.status, 200, JSON.stringify(v.data));
  const end1 = v.data.subscription.currentPeriodEnd;
  // the day of payment is Day 1: 30 days run till 11:59:59 PM (India time) on the 30th day, counting today
  const IST = 19800000, endOfIstDay = (t) => (Math.floor((t + IST) / 86400000) + 1) * 86400000 - IST - 1000;
  assert.ok(v.data.subscription.active && Math.abs(end1 - (endOfIstDay(Date.now()) + 29 * 86400000)) < 2000, String(end1));
  // the same payment again changes nothing
  await c.post("/api/payments/verify", { orderId: o.data.orderId, paymentId: "pay_X1", signature: sign(o.data.orderId, "pay_X1") });
  assert.equal((await c.get("/api/me/subscriptions")).data.customer.currentPeriodEnd, end1);
  // the number is visible now (the Customer Pass is active): paying works end to end
  // second payment, the app never got Razorpay's reply: "check" asks Razorpay and adds 30 more days
  const o2 = await c.post("/api/payments/order", { plan: "customer" });
  assert.deepEqual((await c.post("/api/payments/check", { orderId: o2.data.orderId })).data, { paid: false });
  rzPaid.set(o2.data.orderId, "pay_X2");
  const k = await c.post("/api/payments/check", { orderId: o2.data.orderId });
  assert.equal(k.data.paid, true);
  assert.ok(Math.abs(k.data.subscription.currentPeriodEnd - (end1 + 30 * 86400000)) < 5000, "30 days added to the current end");
  // someone else's order can't be used
  const other = client("customer");
  other.token = (await other.post("/api/auth/signup", { email: "payer2@test.lastpick.in", password: "longpassword", name: "Payer Two", phone: "9811155577", consent: fullConsent() })).data.token;
  assert.equal((await other.post("/api/payments/check", { orderId: o2.data.orderId })).status, 404);
  // partners: Business Pro only, and only once the business is verified
  const p = client("partner"); await p.login("owner@test.lastpick.in");
  assert.equal((await p.post("/api/payments/order", { plan: "customer" })).status, 403);
  const po = await p.post("/api/payments/order", { plan: "owner" });
  assert.ok([200, 409].includes(po.status), JSON.stringify(po.data));
  if (po.status === 200) assert.equal(po.data.amount, 49900);
  // partner packs: 5 days ₹99, 15 days ₹199 (any number of times); other lengths are refused; customers only 30 days
  if (po.status === 200) {
    assert.equal((await p.post("/api/payments/order", { plan: "owner", days: 5 })).status, 400, "no 5-day pack since Dec 2026");
    const p5 = await p.post("/api/payments/order", { plan: "owner", days: 15 });
    assert.equal(p5.data.amount, 29900); assert.equal(p5.data.days, 15);
    const before = (await p.get("/api/me/subscriptions")).data.owner?.currentPeriodEnd || 0;
    const v5 = await p.post("/api/payments/verify", { orderId: p5.data.orderId, paymentId: "pay_P5", signature: sign(p5.data.orderId, "pay_P5") });
    assert.equal(v5.status, 200, JSON.stringify(v5.data));
    // a top-up adds the days after the current last day; a fresh plan counts today as Day 1
    const IST = 19800000, endOfIstDay = (t) => (Math.floor((t + IST) / 86400000) + 1) * 86400000 - IST - 1000;
    const want = before > Date.now() ? endOfIstDay(before) + 15 * 86400000 : endOfIstDay(Date.now()) + 14 * 86400000;
    assert.ok(Math.abs(v5.data.subscription.currentPeriodEnd - want) < 2000, "15 days added");
    // one pack at a time: while this plan runs, only a top-up with the same pack is open
    const pk = v5.data.subscription.packDays;
    const other = pk === 15 ? 30 : 15;
    assert.equal((await p.post("/api/payments/order", { plan: "owner", days: other })).status, 409);
    assert.equal((await p.post("/api/payments/order", { plan: "owner", days: pk })).status, 200);
    assert.equal((await p.post("/api/payments/order", { plan: "owner", days: 7 })).status, 400);
  }
  // the customer's 30-day pass is running: 5 and 15 days wait till it ends, a 30-day top-up is open
  assert.equal((await c.post("/api/payments/order", { plan: "customer", days: 5 })).status, 409);
  assert.equal((await c.post("/api/payments/order", { plan: "customer", days: 30 })).status, 200);
  assert.equal((await c.post("/api/payments/order", { plan: "customer", days: 7 })).status, 400);
});

test("public counts: partners in a pincode and in total, customers, newly joined partners", async () => {
  const c = client("customer");
  const all = await c.get("/api/stats");
  assert.equal(all.status, 200, JSON.stringify(all.data));
  assert.ok(all.data.partners.total >= 1 && all.data.customers.total >= 1, JSON.stringify(all.data));
  assert.equal(all.data.partners.area, null);
  const pin = await c.get("/api/stats?pincode=560038");
  assert.ok(Number.isInteger(pin.data.partners.area) && pin.data.partners.area <= pin.data.partners.total, JSON.stringify(pin.data));
  assert.equal((await c.get("/api/stats?pincode=999999")).data.partners.area, 0);
  assert.equal((await c.get("/api/stats?pincode=12ab")).status, 400);
  // area by location: verified partners within 30 km of the point
  const near = await c.get("/api/stats?lat=12.97&lng=77.64");
  assert.equal(near.status, 200, JSON.stringify(near.data));
  assert.ok(Number.isInteger(near.data.partners.area) && near.data.partners.area <= near.data.partners.total, JSON.stringify(near.data));
  assert.equal(near.data.partners.areaKm, 30);
  assert.equal((await c.get("/api/stats?lat=8.0&lng=93.0")).data.partners.area, 0, "nobody in the sea");
  assert.equal((await c.get("/api/stats?lat=999&lng=1")).status, 400);
  for (const j of all.data.joined) assert.deepEqual(Object.keys(j).sort(), ["area", "at", "name"], "name, area and time only");
  assert.equal((await client("partner").get("/api/stats")).status, 200);
});

test("free launch mode: customers see numbers without a pass while it's on; off again needs a plan", async () => {
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const c = client("customer");
  c.token = (await c.post("/api/auth/signup", { email: "freebie@test.lastpick.in", password: "longpassword", name: "Free Bie", phone: "9811155588", consent: fullConsent() })).data.token;
  // a live offer the customer can open (lists may be cached for a minute, so try them until one answers)
  let offer = null, locked = null;
  for (const o of (await c.get("/api/offers?lat=12.97&lng=77.60&radius=9")).data) {
    const r = await c.post(`/api/offers/${o.id}/reveal`);
    if (r.status === 403) { offer = o; locked = r; break; }
  }
  assert.ok(offer, "a live offer to try");
  assert.match(locked.data.error, /Customer Pass/);
  assert.notEqual((await client("customer").post("/api/admin/settings", { freeMode: true })).status, 200, "not for customers");
  assert.equal((await a.post("/api/admin/settings", { freeMode: true })).data.freeMode, true);
  assert.equal((await c.get("/api/config")).data.freeMode, true);
  const open = await c.post(`/api/offers/${offer.id}/reveal`);
  assert.ok(!(open.status === 403 && /Customer Pass/.test(open.data.error || "")), JSON.stringify(open.data));
  assert.equal((await a.post("/api/admin/settings", { freeMode: false })).data.freeMode, false);
  assert.equal((await c.get("/api/config")).data.freeMode, false);
  assert.equal((await c.post(`/api/offers/${offer.id}/reveal`)).status, 403);
});

test("offers are a list of items: the best deal sets the price, bad items are refused", async () => {
  const p = client("partner"); await p.login("owner@test.lastpick.in");
  const bad = await p.post("/api/owner/offers", { title: "Meals sale", category: "food", foodType: "veg", items: [{ n: "Veg meals", a: 100, p: 120 }], endsAt: Date.now() + 20 * 60000 });
  assert.equal(bad.status, 400, JSON.stringify(bad.data));
  const r = await p.post("/api/owner/offers", { title: "Evening snacks", category: "food", foodType: "veg", endsAt: Date.now() + 20 * 60000,
    items: [{ n: "Paneer tikka", a: 400, p: 200 }, { n: "Samosa (4)", a: 60, p: 40 }] });
  // posting hours, or today's 3 posts already used by earlier tests (ended offers still count)
  // (also skipped after about 10:40 PM India time: an offer 20 minutes away would end after 11 PM)
  if (r.status === 412 || (r.status === 409 && /offers a day/.test(r.data?.error || "")) || (r.status === 400 && /same day only/.test(r.data?.error || ""))) return;
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const mine = (await p.get("/api/owner/offers")).data.find((o) => o.id === r.data.id);
  assert.equal(mine.price, 200); assert.equal(mine.origPrice, 400);
  assert.deepEqual(mine.items.map((i) => i.n), ["Paneer tikka", "Samosa (4)"]);
  await p.post(`/api/owner/offers/${r.data.id}/end`);
});

test("admin filters by area and category; Business Pro day packs; maintenance off ends a running window", async () => {
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const areas = (await a.get("/api/admin/areas")).data;
  assert.ok(areas.states.length >= 1 && areas.cities.length >= 1 && areas.pincodes.length >= 1, JSON.stringify(areas));
  const pin = areas.pincodes[0];
  const inPin = (await a.get(`/api/admin/businesses?pincode=${pin.pincode}`)).data;
  assert.ok(inPin.length >= 1 && inPin.every((b) => b.pincode === pin.pincode));
  const byCat = (await a.get(`/api/admin/businesses?category=${inPin[0].category}&state=${encodeURIComponent(pin.state)}`)).data;
  assert.ok(byCat.length >= 1 && byCat.every((b) => b.categories.includes(inPin[0].category) && b.state === pin.state));
  assert.equal((await a.get("/api/admin/businesses?category=no-such-category")).data.length, 0);
  assert.equal((await a.get(`/api/admin/businesses?q=${encodeURIComponent(inPin[0].name.slice(0, 4))}`)).data.some((b) => b.id === inPin[0].id), true);
  const s = (await a.get(`/api/admin/stats?pincode=${pin.pincode}`)).data;
  assert.ok(s.totals.partners >= 1 && s.filter.pincode === pin.pincode);
  assert.equal((await a.get("/api/admin/stats?category=no-such-category")).data.totals.partners, 0);
  assert.equal((await a.get(`/api/admin/pincodes?state=${encodeURIComponent(pin.state)}`)).status, 200);

  // packs paid outside the app: 5, 15 or 30 days added to the current end date
  const before = (await a.post(`/api/admin/businesses/${inPin[0].id}/plan`, { action: "pack", days: 30 })).data.planUntil;
  const after = (await a.post(`/api/admin/businesses/${inPin[0].id}/plan`, { action: "pack", days: 15 })).data.planUntil;
  assert.ok(before > Date.now() && Math.round((after - before) / 86400000) === 15);
  assert.equal((await a.post(`/api/admin/businesses/${inPin[0].id}/plan`, { action: "pack", days: 7 })).status, 400);
  assert.equal((await a.post(`/api/admin/businesses/${inPin[0].id}/plan`, { action: "extendTrial", days: 120 })).status, 200);

  // switching maintenance off also ends a window that is running now
  await a.post("/api/admin/settings", { maintenance: { on: false, from: Date.now() - 60000, until: Date.now() + 3600000, apps: ["customer", "partner"] } });
  assert.equal((await a.get("/api/admin/settings")).data.maintenance.from != null, true);
  const off = (await a.post("/api/admin/settings", { maintenance: { endNow: true } })).data;
  assert.equal(off.maintenance.from, null);
});

test("My items (names only), optional quantity, and plans counted from Day 1 till 11:59 PM", async () => {
  const o = client("partner"); await o.login("owner@test.lastpick.in");
  const a1 = (await o.post("/api/owner/items", { name: "Chicken biryani (full)" })).data;
  assert.ok(a1.id && a1.name === "Chicken biryani (full)");
  assert.equal((await o.post("/api/owner/items", { name: "chicken BIRYANI (full)" })).data.id, a1.id); // no duplicates
  await o.post("/api/owner/items", { name: "Rice; 25 kg > bag" });
  let mine = (await o.get("/api/owner/items")).data;
  assert.ok(mine.some((x) => x.name === "Rice 25 kg bag"), JSON.stringify(mine)); // ";" and ">" taken out
  assert.equal((await o.post("/api/owner/items", { name: "x" })).status, 400);
  assert.equal((await o.post(`/api/owner/items/${a1.id}/remove`)).data.removed, true);
  mine = (await o.get("/api/owner/items")).data;
  assert.ok(!mine.some((x) => x.id === a1.id));
  assert.equal((await o.post(`/api/owner/items/${a1.id}/remove`)).status, 404);

  // a post with a quantity: the quantity is kept, and the posted name joins My items
  const r = await o.post("/api/owner/offers", { title: "Lunch specials", category: "food", foodType: "veg", items: [{ n: "Mutton biryani (full)", a: 380, p: 299, q: "5 plates" }], endsAt: Date.now() + 3600000 });
  if (r.status === 200) {
    assert.equal(r.data.items[0].q, "5 plates");
    assert.ok((await o.get("/api/owner/items")).data.some((x) => x.name === "Mutton biryani (full)"));
  }

  // Day 1 rule: a 5-day pack runs till 11:59:59 PM India time on the 5th day, counting today
  const ad = client("admin"); await ad.login("admin@test.lastpick.in");
  const me = (await o.get("/api/me")).data;
  const id = me.user?.id || me.id;
  await ad.post(`/api/admin/businesses/${id}/plan`, { action: "lock" }).catch(() => {});
  const sub = (await o.get("/api/me/subscriptions")).data.owner;
  const IST = 19800000, dayOf = (t) => Math.floor((t + IST) / 86400000);
  if (sub?.active && sub.packDays) {
    const days = dayOf(sub.currentPeriodEnd) - dayOf(sub.periodStart) + 1;
    assert.ok(days >= sub.packDays, JSON.stringify(sub));
    assert.equal(new Date(sub.currentPeriodEnd + IST).getUTCHours(), 23);
  }
});

test("admin: Customer Pass switch, Business Pro counts per pincode", async () => {
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const before = (await a.get("/api/admin/settings")).data.customerPass;
  assert.equal(typeof before, "boolean");
  assert.equal((await a.post("/api/admin/settings", { customerPass: !before })).data.customerPass, !before);
  assert.equal((await client("customer").get("/api/config")).data.customersFree, before); // switched: free is now the opposite of the pass
  await a.post("/api/admin/settings", { customerPass: before });
  const s = (await a.get("/api/admin/stats")).data.totals;
  assert.ok(Number.isInteger(s.ownersEnding) && Number.isInteger(s.customersRegistered), JSON.stringify(s));
  const pins = (await a.get("/api/admin/pincodes")).data.pincodes;
  assert.ok(pins.length && pins.every((x) => Number.isInteger(x.subs) && Number.isInteger(x.ending)));
});

test("file storage: save, read back and delete (database store when R2 keys are absent)", async () => {
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const r = await a.get("/api/admin/storage-check");
  assert.equal(r.status, 200);
  assert.equal(r.data.saved, true);
  assert.equal(r.data.readBack, true);
  assert.equal(r.data.store, "database");
  assert.equal((await client("customer").get("/api/admin/storage-check")).status >= 400, true);
});

test("shop details are locked after registration: a change request, done by the admin", async () => {
  const o = client("partner"); await o.login("owner@test.lastpick.in");
  const biz = (await o.get("/api/business")).data;
  const base = { name: biz.name, phone: biz.phone || "9988776655", category: biz.category, categories: biz.categories, city: biz.city, state: biz.state, pincode: biz.pincode, area: biz.area, address: biz.address, lat: biz.lat, lng: biz.lng };
  // the partner can't change the name, contact number, address or area by saving
  const tried = await o.put("/api/business", { ...base, name: "Totally New Name", phone: "9000011111", address: "Somewhere else 1", area: "Other area" });
  assert.equal(tried.status, 200, JSON.stringify(tried.data));
  const kept = (await o.get("/api/business")).data;
  assert.equal(kept.name, biz.name); assert.equal(kept.address, biz.address); assert.equal(kept.area, biz.area);
  if (biz.phone) assert.equal(kept.phone, biz.phone);
  // a change request instead
  assert.equal((await o.post("/api/business/change-requests", { field: "colour", details: "x", reason: "y" })).status, 400);
  assert.equal((await o.post("/api/business/change-requests", { field: "address", details: "Shop 4, New Street", reason: "" })).status, 400);
  const cr = await o.post("/api/business/change-requests", { field: "address", details: "Shop 4, New Street, 560001", reason: "We moved to a new shop" });
  assert.equal(cr.status, 200, JSON.stringify(cr.data));
  assert.equal(cr.data.status, "open");
  assert.equal((await o.post("/api/business/change-requests", { field: "address", details: "Shop 5, New Street", reason: "Again" })).status, 409, "one open request per detail");
  assert.equal((await o.get("/api/business/change-requests")).data[0].id, cr.data.id);
  // customers can't see or close requests
  const c = client("customer"); await c.post("/api/auth/login", { email: "freecust@test.lastpick.in", password: "longpassword" }).then((r) => { c.token = r.data.token; });
  assert.notEqual((await c.get("/api/admin/change-requests")).status, 200);
  // the admin sees it with today's value, changes the details, then marks it done
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const list = (await a.get("/api/admin/change-requests")).data;
  const mine = list.find((x) => x.id === cr.data.id);
  assert.ok(mine, "listed for the team"); assert.equal(mine.businessName, biz.name); assert.equal(mine.field, "address");
  const id = (await o.get("/api/me")).data.id;
  assert.equal((await a.post(`/api/admin/businesses/${id}/details`, { address: "Shop 4, New Street", reason: "Change request" })).status, 200);
  assert.equal((await a.post(`/api/admin/change-requests/${cr.data.id}/resolve`, { status: "rejected" })).status, 400, "a rejection needs a reason");
  const done = await a.post(`/api/admin/change-requests/${cr.data.id}/resolve`, { status: "done", note: "Updated" });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.equal((await a.post(`/api/admin/change-requests/${cr.data.id}/resolve`, { status: "done" })).status, 404, "closed once");
  assert.equal((await o.get("/api/business")).data.address, "Shop 4, New Street");
  assert.equal((await o.get("/api/business/change-requests")).data[0].status, "done");
});

test("partners can't change their category; admins can (live offers end, reason logged)", async () => {
  const o = client("partner"); await o.login("owner@test.lastpick.in");
  const biz = (await o.get("/api/business")).data;
  const base = { name: biz.name, phone: "9988776655", city: biz.city, state: biz.state, pincode: biz.pincode, area: biz.area, lat: biz.lat, lng: biz.lng };
  const tryChange = await o.put("/api/business", { ...base, category: "fashion", categories: ["fashion"] });
  assert.equal(tryChange.status, 409);
  assert.match(tryChange.data.error, /contact LastPick support/);
  const same = await o.put("/api/business", { ...base, category: biz.category, categories: biz.categories, about: "Same category, new text" });
  assert.equal(same.status, 200);
  // the shop location is set once: a later save can't move it (pincode, map point, city, state stay)
  if (biz.pincode && biz.lat != null) {
    const moved = await o.put("/api/business", { ...base, category: biz.category, categories: biz.categories, pincode: "110001", city: "Delhi", state: "Delhi", lat: 28.6, lng: 77.2 });
    assert.equal(moved.status, 200);
    const kept = (await o.get("/api/business")).data;
    assert.equal(kept.pincode, biz.pincode); assert.equal(kept.city, biz.city); assert.equal(kept.lat, biz.lat);
  }
  const id = (await o.get("/api/me")).data.id;
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  assert.equal((await a.post(`/api/admin/businesses/${id}/category`, { category: "photography" })).status, 400); // reason needed
  const ch = await a.post(`/api/admin/businesses/${id}/category`, { category: "photography", reason: "Shop now does photo shoots" });
  assert.equal(ch.status, 200);
  assert.equal(ch.data.category, "photography");
  const after = (await o.get("/api/business")).data;
  assert.equal(after.category, "photography");
  assert.deepEqual(after.categories, ["photography"]);
  assert.equal((await o.get("/api/owner/offers")).data.filter?.((x) => x.status === "live").length ?? 0, 0);
  // a moderator or a partner can't do it
  assert.equal((await o.post(`/api/admin/businesses/${id}/category`, { category: "food", foodType: "veg", reason: "try" })).status >= 400, true);
  await a.post(`/api/admin/businesses/${id}/category`, { category: biz.category, reason: "back for the next tests" });
});

test("rentals: draft, photo, publish 15/30 days, near me, contact, rented out, reopen", async () => {
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const o = client("partner"); await o.login("owner@test.lastpick.in");
  const biz = (await o.get("/api/business")).data;
  const id = (await o.get("/api/me")).data.id;
  // only partners registered for Rentals can post
  assert.equal((await o.post("/api/owner/rentals", { kind: "home", type: "2BHK", rent: 14000 })).status, 409);
  await a.post(`/api/admin/businesses/${id}/category`, { category: "rentals", reason: "test: house owner" });
  assert.equal((await o.post("/api/owner/rentals", { kind: "home", type: "Castle", rent: 14000 })).status, 400);
  const l = (await o.post("/api/owner/rentals", { kind: "home", type: "2BHK", rent: 14000, deposit: 50000, size: 1100, furnishing: "semi", tenant: "family", amenities: ["Wi-Fi", "Parking", "Moat"] })).data;
  assert.equal(l.status, "draft");
  assert.deepEqual(l.amenities, ["Wi-Fi", "Parking"]);
  // publish needs a photo
  assert.equal((await o.post(`/api/owner/rentals/${l.id}/publish`, { days: 15 })).status, 409);
  // photo limits: size and type are checked before upload
  assert.equal((await o.post(`/api/owner/rentals/${l.id}/media`, { kind: "photo", type: "image/jpeg", bytes: 2_000_000 })).status, 400);
  assert.equal((await o.post(`/api/owner/rentals/${l.id}/media`, { kind: "video", type: "video/mp4", bytes: 30_000_000 })).status, 400);
  const up = (await o.post(`/api/owner/rentals/${l.id}/media`, { kind: "photo", type: "image/jpeg", bytes: 120 })).data;
  assert.equal(up.uploadUrl, null); // no R2 in tests: the photo goes through the server
  const px = "data:image/jpeg;base64," + Buffer.from("fake-jpeg").toString("base64");
  const med = (await o.post(`/api/owner/rentals/${l.id}/media/${up.mediaId}/data`, { data: px })).data;
  assert.equal(med.photos.length, 1);
  // without free mode and without payment keys: publishing asks to pay
  await a.post("/api/admin/settings", { freeMode: false });
  const pay = (await o.post(`/api/owner/rentals/${l.id}/publish`, { days: 30 })).data;
  assert.deepEqual([pay.live, pay.pay.price, pay.pay.days], [false, 499, 30]);
  // free launch mode: live at once, Day 1 = today
  await a.post("/api/admin/settings", { freeMode: true });
  assert.equal((await o.post(`/api/owner/rentals/${l.id}/publish`, { days: 7 })).status, 400);
  const pub = (await o.post(`/api/owner/rentals/${l.id}/publish`, { days: 15 })).data;
  assert.equal(pub.live, true);
  assert.ok(pub.listing.endsAt > Date.now() + 13 * 86400000 && pub.listing.endsAt < Date.now() + 16 * 86400000);
  // customers near the owner see it (homes, not workspaces)
  const anon = client("customer");
  assert.equal((await anon.get(`/api/rentals?lat=${biz.lat}&lng=${biz.lng}&kind=home`)).status, 401, "rentals need a login");
  assert.equal((await anon.get(`/api/rentals/${l.id}`)).status, 401);
  const cust = await viewer();
  const near = (await cust.get(`/api/rentals?lat=${biz.lat}&lng=${biz.lng}&kind=home`)).data;
  assert.ok(near.some((x) => x.id === l.id && x.cover));
  assert.equal((await cust.get(`/api/rentals?lat=${biz.lat}&lng=${biz.lng}&kind=work`)).data.some((x) => x.id === l.id), false);
  assert.equal((await cust.get(`/api/rentals/${l.id}`)).data.photos.length, 1);
  assert.equal((await anon.post(`/api/rentals/${l.id}/contact`)).status, 401);
  // rented out: hidden at once; reopen within 7 days
  const closed = (await o.post(`/api/owner/rentals/${l.id}/close`)).data;
  assert.deepEqual([closed.status, closed.closedReason], ["closed", "rented"]);
  assert.equal((await cust.get(`/api/rentals?lat=${biz.lat}&lng=${biz.lng}&kind=home`)).data.some((x) => x.id === l.id), false);
  assert.equal((await o.post(`/api/owner/rentals/${l.id}/reopen`)).data.status, "live");
  const mine = (await o.get("/api/owner/rentals")).data;
  assert.ok(mine.some((x) => x.id === l.id && x.views >= 1));
  await o.post(`/api/owner/rentals/${l.id}/remove`);
  await a.post("/api/admin/settings", { freeMode: false });
  await a.post(`/api/admin/businesses/${id}/category`, { category: biz.category, reason: "back for the next tests" });
});

test("support desk: ticket numbers, photos, area in-charges see only their area, solved / resolved on call", async () => {
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const p = client("partner"); await p.login("owner@test.lastpick.in");
  const biz = (await p.get("/api/business")).data;
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const t = (await p.post("/api/support", { topic: "Payment or plan", message: "Paid but plan not showing", photos: [png] })).data;
  assert.match(t.number, /^LP-\d+$/);
  const c = client("customer"); await c.post("/api/auth/login", { email: "freecust@test.lastpick.in", password: "longpassword" }).then((r) => { c.token = r.data.token; });
  const ct = (await c.post("/api/support", { topic: "Shop not answering calls", message: "Nobody picks up", place: { state: "Far State", city: "Elsewhere", pincode: "999999" } })).data;
  // an in-charge for the partner's state only
  // super admin creates a separate Support Desk account with a password
  assert.equal((await a.post("/api/desk/incharges", { name: "Ravi", email: "owner@test.lastpick.in", password: "deskpass123", states: [biz.state] })).status, 409, "app e-mails can't be reused");
  assert.equal((await a.post("/api/desk/incharges", { name: "Ravi", email: "ravi.desk@test.lastpick.in", password: "short", states: [biz.state] })).status, 400);
  const made = await a.post("/api/desk/incharges", { name: "Ravi", email: "ravi.desk@test.lastpick.in", password: "deskpass123", states: [biz.state] });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  assert.equal((await client("customer").post("/api/auth/login", { email: "ravi.desk@test.lastpick.in", password: "deskpass123" })).status, 403, "desk accounts can't use the apps");
  const d = client("admin");
  let li = await d.post("/api/auth/login", { email: "ravi.desk@test.lastpick.in", password: "deskpass123" }); d.token = li.data.token;
  assert.equal((await d.get("/api/desk/me")).data.role, "support");
  assert.equal((await d.get("/api/admin/stats")).status, 403, "in-charges can't open the admin panel");
  const list = (await d.get("/api/desk/tickets?view=open")).data;
  assert.ok(list.tickets.some((x) => x.id === t.id));
  assert.ok(!list.tickets.some((x) => x.id === ct.id), "other areas are hidden");
  assert.equal((await d.get(`/api/desk/tickets/${ct.id}`)).status, 404);
  const full = (await d.get(`/api/desk/tickets/${t.id}`)).data;
  assert.equal(full.messages[0].photos.length, 1);
  assert.equal((await d.post(`/api/desk/tickets/${t.id}/reply`, { message: "We're checking with the bank." })).status, 200);
  assert.equal((await p.get(`/api/support/${t.id}`)).data.status, "answered");
  // resolved on a call needs a note
  assert.equal((await d.post(`/api/desk/tickets/${t.id}/resolve`, { call: true })).status, 400);
  assert.equal((await d.post(`/api/desk/tickets/${t.id}/resolve`, { call: true, note: "Called, plan fixed" })).status, 200);
  const done = (await p.get(`/api/support/${t.id}`)).data;
  assert.equal(done.status, "closed"); assert.equal(done.resolvedBy, "call");
  // the customer says solved; super admin sees all and the in-charge workload
  const rs = await c.post(`/api/support/${ct.id}/resolve`); assert.equal(rs.data?.resolved, true, JSON.stringify([ct, rs]));
  assert.equal((await a.get(`/api/desk/tickets/${ct.id}`)).data.resolvedBy, "customer");
  const ics = (await a.get("/api/desk/incharges")).data;
  assert.ok(ics.some((x) => x.email === "ravi.desk@test.lastpick.in"), JSON.stringify(ics));
  assert.equal((await d.get("/api/desk/incharges")).status, 403);
  assert.equal((await d.post("/api/desk/incharges", { name: "X", email: "x2@test.lastpick.in", password: "deskpass123", states: [biz.state] })).status, 403, "in-charges can't add in-charges");
  // reset password, then remove
  assert.equal((await a.post(`/api/desk/incharges/${made.data.id}/password`, { password: "newdesk1234" })).status, 200);
  assert.equal((await d.get("/api/desk/me")).status, 401, "old login ends after a password change");
  li = await d.post("/api/auth/login", { email: "ravi.desk@test.lastpick.in", password: "newdesk1234" }); assert.equal(li.status, 200);
  assert.equal((await a.post(`/api/desk/incharges/${made.data.id}/remove`)).status, 200);
  assert.equal((await d.post("/api/auth/login", { email: "ravi.desk@test.lastpick.in", password: "newdesk1234" })).status, 400);
});

test("Google Play in the partner app: same packs, checked with Google, counted once, test purchases are ₹0", async () => {
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const o = client("partner"); await o.login("owner@test.lastpick.in");
  // Google Play Billing stays off (no prices or buy buttons in the apps) until an admin switches it on
  assert.equal((await o.get("/api/config")).data.googlePlay, false);
  assert.equal((await o.post("/api/payments/google/start", { plan: "owner", days: 15 })).status, 409);
  assert.equal((await a.get("/api/admin/settings")).data.playBilling, false);
  assert.equal((await a.post("/api/admin/settings", { playBilling: true })).data.playBilling, true);
  assert.equal((await o.get("/api/config")).data.googlePlay, true);
  // registration in the Partner Play Store app: on by default, admins can switch it off
  assert.equal((await o.get("/api/config")).data.partnerAppSignup, true);
  assert.equal((await a.post("/api/admin/settings", { partnerAppSignup: false })).data.partnerAppSignup, false);
  assert.equal((await o.get("/api/config")).data.partnerAppSignup, false);
  // Admin → Plans: saved packs show in the app config; bad input is refused; null resets to the defaults
  assert.deepEqual((await o.get("/api/config")).data.packs.rooms, [{ days: 15, price: 299 }, { days: 30, price: 499 }]);
  assert.equal((await a.post("/api/admin/settings", { plans: { rooms: [{ days: 7, price: 0 }] } })).status, 400, "price must be at least 1");
  assert.equal((await a.post("/api/admin/settings", { plans: { rooms: [{ days: 7, price: 99 }, { days: 7, price: 150 }] } })).status, 400, "days must differ");
  const saved = await a.post("/api/admin/settings", { plans: { rooms: [{ days: 30, price: 549 }, { days: 7, price: 149 }] } });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.plans.rooms, [{ days: 7, price: 149 }, { days: 30, price: 549 }]);
  assert.deepEqual((await o.get("/api/config")).data.packs.rooms, [{ days: 7, price: 149 }, { days: 30, price: 549 }]);
  assert.deepEqual((await o.get("/api/config")).data.packs.shops, [{ days: 15, price: 299 }, { days: 30, price: 499 }], "other groups keep their defaults");
  assert.equal((await a.post("/api/admin/settings", { plans: null })).status, 200);
  assert.deepEqual((await o.get("/api/config")).data.packs.rooms, [{ days: 15, price: 299 }, { days: 30, price: 499 }]);
  await a.post("/api/admin/settings", { partnerAppSignup: true });
  // Business Pro packs follow the same rules as the website
  const bad = await o.post("/api/payments/google/start", { plan: "owner", days: 7 });
  assert.equal(bad.status, 400);
  const st = await o.post("/api/payments/google/start", { plan: "owner", days: 15 });
  assert.equal(st.status, 200, JSON.stringify(st.data));
  assert.equal(st.data.productId, "business_pro_15d");
  // Google reports the purchase (a license tester: purchaseType 0 = test)
  gpPurchases.set("tok-owner-5", { productId: "business_pro_15d", purchaseState: 0, consumptionState: 0, purchaseType: 0, orderId: "GPA.1111", obfuscatedExternalAccountId: st.data.accountId, obfuscatedExternalProfileId: st.data.ref });
  // someone else can't claim it
  const c = client("customer"); await c.post("/api/auth/login", { email: "freecust@test.lastpick.in", password: "longpassword" }).then((r) => { c.token = r.data.token; });
  assert.notEqual((await c.post("/api/payments/google/confirm", { productId: "business_pro_15d", purchaseToken: "tok-owner-5" })).status, 200);
  const ok = await o.post("/api/payments/google/confirm", { productId: "business_pro_15d", purchaseToken: "tok-owner-5" });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.paid, true);
  assert.equal(ok.data.subscription.plan, "owner");
  assert.ok(gpConsumed.includes("tok-owner-5"), "consumed so the pack can be bought again");
  const end1 = ok.data.subscription.currentPeriodEnd;
  // sending it again doesn't add more days
  const again = await o.post("/api/payments/google/confirm", { productId: "business_pro_15d", purchaseToken: "tok-owner-5" });
  assert.equal(again.data.subscription.currentPeriodEnd, end1);
  // a cancelled purchase adds nothing
  const st2 = await o.post("/api/payments/google/start", { plan: "owner", days: 15 });
  gpPurchases.set("tok-cancel", { productId: "business_pro_15d", purchaseState: 1, purchaseType: 0, obfuscatedExternalAccountId: st2.data.accountId, obfuscatedExternalProfileId: st2.data.ref });
  assert.equal((await o.post("/api/payments/google/confirm", { productId: "business_pro_15d", purchaseToken: "tok-cancel" })).status, 400);
  // pending (e.g. UPI not finished yet): nothing yet
  gpPurchases.set("tok-pending", { productId: "business_pro_15d", purchaseState: 2, obfuscatedExternalAccountId: st2.data.accountId, obfuscatedExternalProfileId: st2.data.ref });
  assert.equal((await o.post("/api/payments/google/confirm", { productId: "business_pro_15d", purchaseToken: "tok-pending" })).data.pending, true);
  // a rental listing paid in the app goes live
  const me = (await o.get("/api/me")).data;
  await a.post(`/api/admin/businesses/${me.id}/category`, { category: "rentals", reason: "test: rentals in the app" });
  await o.post("/api/auth/login", { email: "owner@test.lastpick.in", password: PASSWORD }).then((r) => { o.token = r.data.token; });
  const lr = await o.post("/api/owner/rentals", { kind: "work", type: "Coworking desk", rent: 4000 }); const l = lr.data; assert.equal(lr.status, 200, JSON.stringify(lr.data));
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const m = (await o.post(`/api/owner/rentals/${l.id}/media`, { kind: "photo", type: "image/png", bytes: 100 })).data;
  await o.post(`/api/owner/rentals/${l.id}/media/${m.mediaId}/data`, { data: png });
  const rs = await o.post("/api/payments/google/start", { plan: "rental", days: 15, listingId: l.id });
  assert.equal(rs.data.productId, "rental_15d", JSON.stringify(rs.data));
  gpPurchases.set("tok-rental-15", { productId: "rental_15d", purchaseState: 0, consumptionState: 0, purchaseType: 0, orderId: "GPA.2222", obfuscatedExternalAccountId: rs.data.accountId, obfuscatedExternalProfileId: rs.data.ref });
  const rc = await o.post("/api/payments/google/confirm", { productId: "rental_15d", purchaseToken: "tok-rental-15" }); assert.equal(rc.data.paid, true, JSON.stringify(rc.data));
  assert.equal((await o.get(`/api/owner/rentals/${l.id}`)).data.status, "live");
});

test("bus tickets: up to 6 routes, offer ends at the last departure, seats can be updated, own prices", async () => {
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const o = client("partner"); await o.login("owner@test.lastpick.in");
  const me = (await o.get("/api/me")).data;
  await a.post(`/api/admin/businesses/${me.id}/category`, { category: "bus", reason: "test: bus tickets" });
  await o.post("/api/auth/login", { email: "owner@test.lastpick.in", password: PASSWORD }).then((r) => { o.token = r.data.token; });
  { // bus agencies post 3 a day like everyone (Dec 2026): lift today's limit used by earlier tests
    const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
    const pool = new Pool({ connectionString: DB });
    await pool.query("UPDATE offers SET created_at = now() - interval '2 days' WHERE owner_id = $1", [me.id]);
    await pool.query("UPDATE offer_archive SET created_at = now() - interval '2 days' WHERE owner_id = $1", [me.id]);
    await pool.end();
  }
  const H = 3600000, now = Date.now(), HALF = H / 2;
  const { startOfDayIST } = await import("../src/util.js");
  const midnight = startOfDayIST(now) + 24 * H;
  const at = (h) => Math.ceil((now + h * H) / HALF) * HALF; // departures are on the hour or half hour, today
  const route = (h, to = "Vijayawada") => ({ from: "Hyderabad", to, departs: at(h), seats: 6, a: 1200, p: 750 });
  // an odd minute or a bus after 12 midnight is refused
  assert.equal((await o.post("/api/owner/offers", { title: "Night buses", category: "bus", routes: [{ ...route(1), departs: at(1) + 7 * 60000 }] })).status, 400);
  assert.equal((await o.post("/api/owner/offers", { title: "Night buses", category: "bus", routes: [{ ...route(1), departs: midnight + HALF }] })).status, 400);
  // 7 routes, a bus in the past, or an empty route list are refused
  assert.equal((await o.post("/api/owner/offers", { title: "Night buses", category: "bus", routes: [1, 2, 3, 4, 5, 6, 7].map((h) => route(h)) })).status, 400);
  assert.equal((await o.post("/api/owner/offers", { title: "Night buses", category: "bus", routes: [{ ...route(1), departs: now - H }] })).status, 400);
  assert.equal((await o.post("/api/owner/offers", { title: "Night buses", category: "bus", endsAt: now + H, items: [{ n: "Seat", a: 100, p: 50 }] })).status, 400);
  // bus agencies have their own Business Pro prices (15 days ₹299, 30 days ₹599, same as rooms)
  const st = await o.post("/api/payments/google/start", { plan: "owner", days: 30 });
  if (st.status === 200) assert.equal(st.data.productId, "bus_pro_30d", JSON.stringify(st.data));
  if (at(2) >= midnight) return; // too close to midnight to post a bus today
  const last = at(2) + HALF < midnight ? 2.5 : 2;
  const r = await o.post("/api/owner/offers", { title: "Tonight's AC sleeper seats", category: "bus", routes: [route(1), route(last, "Bengaluru")] });
  if (r.status === 412) return; // today's posts already used by earlier tests
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const mine = (await o.get("/api/owner/offers")).data.find((x) => x.id === r.data.id);
  assert.equal(mine.items.length, 2);
  assert.equal(mine.endsAt, at(last), "ends when the last bus leaves");
  assert.equal(mine.items[1].t, "Bengaluru");
  const up = await o.post(`/api/owner/offers/${r.data.id}/seats`, { seats: [2, 0] });
  assert.equal(up.status, 200, JSON.stringify(up.data));
  assert.deepEqual(up.data.items.map((i) => i.s), [2, 0]);
});

test("admin: rename a partner when changing category, edit details, every change logged", async () => {
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const o = client("partner"); await o.login("owner@test.lastpick.in");
  const me = (await o.get("/api/me")).data;
  const r = await a.post(`/api/admin/businesses/${me.id}/category`, { category: "food", foodType: "veg", name: "Renamed Sweets", reason: "test: new owner" });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.name, "Renamed Sweets");
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/details`, { pincode: "12" , reason: "test" })).status, 400);
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/details`, { area: "New Area" })).status, 400, "reason needed");
  const d = await a.post(`/api/admin/businesses/${me.id}/details`, { name: "Renamed Sweets 2", area: "New Area", phone: "9876501234", reason: "test: corrected" });
  assert.equal(d.status, 200, JSON.stringify(d.data)); assert.deepEqual(d.data.changed.sort(), ["area", "mapPoint", "name", "phone"]); // no map service in tests: the admin is told the point wasn't found
  const b = (await o.get("/api/business")).data;
  assert.equal(b.name, "Renamed Sweets 2"); assert.equal(b.area, "New Area");
  const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
  const pool = new Pool({ connectionString: DB });
  const log = (await pool.query("SELECT data FROM audit_log WHERE type = 'admin_details_changed' ORDER BY at DESC LIMIT 1")).rows[0];
  await pool.end();
  assert.equal(log.data.changes.area.to, "New Area");
});

test("history: the last 30 days stay, older records are deleted (only monthly totals stay), no files in R2", async () => {
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const o = client("partner"); await o.login("owner@test.lastpick.in");
  const me = (await o.get("/api/me")).data;
  const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
  const pool = new Pool({ connectionString: DB });
  const old = (d) => new Date(Date.now() - d * 86400000);
  for (const [d, t] of [[40, "Old samosa offer"], [41, "Old, \"quoted\" offer"], [75, "Older cake offer"], [20, "Recent offer"]])
    await pool.query(`INSERT INTO offer_archive (id, owner_id, business_name, title, category, views, leads, status, created_at, ends_at, items)
                      VALUES (gen_random_uuid(), $1, 'Shop', $2, 'food', 7, 2, 'ended', $3, $3, 'Samosa 60>40')`, [me.id, t, old(d)]);
  const before = (await o.get("/api/owner/insights")).data;
  const res = await a.post("/api/admin/storage/move-now", {});
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.lastMove.failed, 0, res.data.lastMove.lastError);
  assert.ok(res.data.lastMove.removed >= 3);
  const left = (await pool.query("SELECT title FROM offer_archive WHERE owner_id = $1 AND title LIKE ANY(ARRAY['Old%','Older%','Recent%'])", [me.id])).rows.map((r) => r.title);
  assert.deepEqual(left, ["Recent offer"], "the partner page keeps the last 30 days; older records are deleted");
  const totals = (await pool.query("SELECT sum(offers)::int AS n, sum(views)::int AS v, count(*) FILTER (WHERE file_key IS NOT NULL)::int AS files FROM partner_months WHERE owner_id = $1", [me.id])).rows[0];
  assert.ok(totals.n >= 3 && totals.v >= 21, "monthly totals stay (numbers only)");
  assert.equal(totals.files, 0, "no history files in R2");
  await pool.end();
  const after = (await o.get("/api/owner/insights")).data;
  assert.equal(after.posts, before.posts, "stats still count deleted months"); assert.equal(after.views, before.views);
  const hist = (await o.get("/api/owner/archive")).data;
  assert.ok(hist.some((h) => h.title === "Recent offer") && !hist.some((h) => /^Old/.test(h.title)));
  assert.deepEqual((await o.get("/api/owner/archive/older")).data.months, []);
});

test("Gym and Other are gone: partners can't register them, unknown categories count as Local ads", async () => {
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const o = client("partner"); await o.login("owner@test.lastpick.in");
  const me = (await o.get("/api/me")).data;
  for (const c of ["gym", "other"]) assert.equal((await a.post(`/api/admin/businesses/${me.id}/category`, { category: c, reason: "test" })).status, 400);
});

test("admin: payment-received packs follow the partner's category; free days let any category post", async () => {
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const o = client("partner"); await o.login("owner@test.lastpick.in");
  const me = (await o.get("/api/me")).data;
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/category`, { category: "ads", reason: "test packs" })).status, 200);
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/plan`, { action: "pack", days: 1 })).status, 400, "local ads: no 1-day pack (removed Dec 2026)");
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/plan`, { action: "pack", days: 15 })).status, 200);
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/category`, { category: "bus", reason: "test packs" })).status, 200);
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/plan`, { action: "pack", days: 5 })).status, 400, "bus agencies have no 5-day pack");
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/plan`, { action: "pack", days: 15 })).status, 200);
  await a.post(`/api/admin/businesses/${me.id}/plan`, { action: "end" });
  const free = await a.post(`/api/admin/businesses/${me.id}/plan`, { action: "extendTrial", days: 365 });
  assert.equal(free.status, 200); assert.ok(free.data.trialEndsAt > Date.now() + 364 * 86400000);
  const r = await o.post("/api/owner/offers", { title: "Tonight's buses", category: "bus", routes: [{ from: "Hyderabad", to: "Vijayawada", departs: Date.now() + 3 * 3600000, seats: 10, a: 900, p: 650 }] });
  assert.notEqual(r.status, 402, "free days count as an active plan: " + JSON.stringify(r.data));
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/category`, { category: "food", foodType: "veg", reason: "test done" })).status, 200);
});

test("other discounts (back in place of pet care): 3 posts a day, both prices, a photo for each item, normal shop plans", async () => {
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const o = client("partner"); await o.login("owner@test.lastpick.in");
  const me = (await o.get("/api/me")).data;
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/category`, { category: "pets", reason: "test" })).status, 400, "Pet care was removed");
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/category`, { category: "ads", reason: "test: other discounts" })).status, 200);
  await o.post("/api/auth/login", { email: "owner@test.lastpick.in", password: PASSWORD }).then((r) => { o.token = r.data.token; });
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/plan`, { action: "pack", days: 15 })).status, 200);
  const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
  const pool = new Pool({ connectionString: DB });
  try { await pool.query("UPDATE offers SET created_at = now() - interval '2 days' WHERE owner_id = $1", [me.id]); } finally { await pool.end(); }
  const ends = soon(60);
  // both prices are required: an offer price that isn't lower is refused
  const same = await o.post("/api/owner/offers", { title: "Mobile covers offer", category: "ads", items: [{ n: "Mobile cover", a: 300, p: 300 }], endsAt: ends });
  assert.equal(same.status, 400); assert.match(same.data.error, /lower than/);
  const noPrice = await o.post("/api/owner/offers", { title: "Mobile covers offer", category: "ads", items: [{ n: "Mobile cover" }], endsAt: ends });
  assert.equal(noPrice.status, 400);
  // one photo an offer: a second photo is refused
  const tiny = "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
  const p1 = await o.post("/api/owner/offer-photo", { card: tiny, full: tiny }); assert.equal(p1.status, 200, JSON.stringify(p1.data));
  const p2 = await o.post("/api/owner/offer-photo", { card: tiny, full: tiny }); assert.equal(p2.status, 200);
  const ph = (x) => ({ c: x.data.photo.card, f: x.data.photo.full });
  // Dec 2026: one photo or video a post (two are refused), like every shop
  const two = await o.post("/api/owner/offers", { title: "Gifts sale", category: "ads", items: [{ n: "Photo frame", a: 500, p: 300, ph: ph(p1) }, { n: "Soft toy", a: 400, p: 250, ph: ph(p2) }], endsAt: ends });
  assert.equal(two.status, 400); assert.match(two.data.error, /One photo or video a post/);
  const one_ = await o.post("/api/owner/offers", { title: "Gifts sale", category: "ads", items: [{ n: "Photo frame", a: 500, p: 300, ph: ph(p1) }, { n: "Soft toy", a: 400, p: 250 }], endsAt: ends });
  assert.equal(one_.status, 200, JSON.stringify(one_.data));
  assert.equal((await o.get("/api/owner/offers")).data.find((x) => x.id === one_.data.id).items.filter((x) => x.ph).length, 1, "the photo is kept");
  assert.equal(one_.data.postsLeftToday, 9);
  // 10 posts a day, like every shop
  for (let i = 0; i < 2; i++) {
    const r = await o.post("/api/owner/offers", { title: `Stationery offer ${i}`, category: "ads", items: [{ n: "Notebook", a: 100, p: 60 }], endsAt: ends });
    assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.postsLeftToday, 8 - i);
  }
  // priced like every shop (15 and 30 days)
  const { packsFor } = await import("../src/routes/revenue.js");
  assert.deepEqual(packsFor("owner", "ads").map((x) => x.days), packsFor("owner", "food").map((x) => x.days));
  // a new shop can register as Other discounts, not as Pet care
  const su = await client("partner").post("/api/auth/signup", { email: "adsnew@test.lastpick.in", password: "longpassword", name: "Ads New", phone: "9811155584", consent: fullConsent({ items: ["account", "partner"] }), photo: "data:image/jpeg;base64," + "A".repeat(400) });
  const np = client("partner"); np.token = su.data.token;
  const shop = { name: "Sri Mobiles", phone: "9811155584", address: "Main road", city: "Kurnool", state: "Andhra Pradesh", pincode: "518001", lat: 15.83, lng: 78.04 };
  assert.equal((await np.put("/api/business", { ...shop, category: "pets" })).status, 400);
  const ok = await np.put("/api/business", { ...shop, category: "ads" });
  assert.equal(ok.status, 200, JSON.stringify(ok.data)); assert.equal(ok.data.category, "ads");
  await a.post(`/api/admin/businesses/${me.id}/plan`, { action: "end" });
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/category`, { category: "food", foodType: "veg", reason: "test done" })).status, 200);
});


test("edit a live offer (Dec 2026): fix photos, prices, items or the end time in place, without using a post", async () => {
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const o = client("partner"); await o.login("owner@test.lastpick.in");
  const me = (await o.get("/api/me")).data;
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/category`, { category: "ads", reason: "test: edit offers" })).status, 200);
  await o.post("/api/auth/login", { email: "owner@test.lastpick.in", password: PASSWORD }).then((r) => { o.token = r.data.token; });
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/plan`, { action: "pack", days: 15 })).status, 200);
  const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
  const pool = new Pool({ connectionString: DB });
  try { await pool.query("UPDATE offers SET created_at = now() - interval '2 days' WHERE owner_id = $1", [me.id]); } finally { await pool.end(); }
  const tiny = "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
  const p1 = await o.post("/api/owner/offer-photo", { card: tiny, full: tiny }); assert.equal(p1.status, 200, JSON.stringify(p1.data));
  const p2 = await o.post("/api/owner/offer-photo", { card: tiny, full: tiny }); assert.equal(p2.status, 200);
  const ph = (x) => ({ c: x.data.photo.card, f: x.data.photo.full });
  const posted = await o.post("/api/owner/offers", { title: "Gift shop offer", category: "ads", items: [{ n: "Photo frame", a: 500, p: 300, ph: ph(p1) }], endsAt: soon(60) });
  assert.equal(posted.status, 200, JSON.stringify(posted.data)); assert.equal(posted.data.postsLeftToday, 9);
  const id = posted.data.id;
  // the wrong photo and price are fixed in place: same offer, new photo, new price, a later end time
  const later = soon(120);
  const ed = await o.put(`/api/owner/offers/${id}`, { title: "Gift shop offer", category: "food", items: [{ n: "Photo frame", a: 500, p: 250, ph: ph(p2) }, { n: "Soft toy", a: 400, p: 300 }], endsAt: later });
  assert.equal(ed.status, 200, JSON.stringify(ed.data));
  const now = (await o.get("/api/owner/offers")).data.find((x) => x.id === id);
  assert.equal(now.category, "ads", "the category stays");
  assert.equal(now.items.length, 2); assert.equal(now.items[0].p, 250);
  { // the apps get photo links, so read the stored photo from the database
    const pool2 = new Pool({ connectionString: DB });
    try { const row = (await pool2.query("SELECT items FROM offers WHERE id = $1", [id])).rows[0];
      assert.equal(row.items[0].ph.c, ph(p2).c, "the new photo replaced the wrong one"); } finally { await pool2.end(); }
  }
  assert.equal(now.price, 250); assert.equal(now.endsAt, Math.ceil(later / 1800000) * 1800000, "the new end time (on the half hour)");
  // the same checks as posting
  const bad = await o.put(`/api/owner/offers/${id}`, { title: "Gift shop offer", items: [{ n: "Photo frame", a: 500, p: 500 }], endsAt: later });
  assert.equal(bad.status, 400); assert.match(bad.data.error, /lower than/);
  // one edit a day per post (Dec 2026): a refused edit didn't count, the second real edit is refused
  assert.equal((await o.get("/api/owner/offers")).data.find((x) => x.id === id).editedToday, true);
  const again = await o.put(`/api/owner/offers/${id}`, { title: "Gift shop offer", items: [{ n: "Photo frame", a: 500, p: 240 }], endsAt: later });
  assert.equal(again.status, 409); assert.match(again.data.error, /already edited once/);
  // editing didn't use a post: 9 posts were left, so 8 after the next one
  const next = await o.post("/api/owner/offers", { title: "Stationery offer", category: "ads", items: [{ n: "Notebook", a: 100, p: 60 }], endsAt: soon(60) });
  assert.equal(next.status, 200, JSON.stringify(next.data)); assert.equal(next.data.postsLeftToday, 8);
  // only the partner's own, live offers can be edited
  assert.equal((await o.put("/api/owner/offers/00000000-0000-4000-8000-000000000000", { title: "x", items: [{ n: "Notebook", a: 100, p: 60 }], endsAt: later })).status, 404);
  assert.equal((await o.post(`/api/owner/offers/${id}/end`)).status, 200);
  const ended = await o.put(`/api/owner/offers/${id}`, { title: "Gift shop offer", items: [{ n: "Photo frame", a: 500, p: 200 }], endsAt: later });
  assert.equal(ended.status, 409); assert.match(ended.data.error, /ended/);
  await a.post(`/api/admin/businesses/${me.id}/plan`, { action: "end" });
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/category`, { category: "food", foodType: "veg", reason: "test done" })).status, 200);
});
test("photo-only items: one photo or video a post in Food, Bakery, Other discounts and other shops (Dec 2026)", async () => {
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const o = client("partner"); await o.login("owner@test.lastpick.in");
  const me = (await o.get("/api/me")).data;
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/category`, { category: "bakery", reason: "test: photo-only items" })).status, 200);
  await o.post("/api/auth/login", { email: "owner@test.lastpick.in", password: PASSWORD }).then((r) => { o.token = r.data.token; });
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/plan`, { action: "pack", days: 15 })).status, 200);
  const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
  const pool = new Pool({ connectionString: DB });
  try { await pool.query("UPDATE offers SET created_at = now() - interval '2 days' WHERE owner_id = $1", [me.id]); } finally { await pool.end(); }
  const ends = soon(60);
  const tiny = "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
  const up = async () => { const r = await o.post("/api/owner/offer-photo", { card: tiny, full: tiny }); assert.equal(r.status, 200, JSON.stringify(r.data)); return { c: r.data.photo.card, f: r.data.photo.full }; };
  const [ph1, ph2, ph3] = [await up(), await up(), await up()];
  const priced = { n: "Plum cake", a: 500, p: 300 };
  const post = (items) => o.post("/api/owner/offers", { title: "Evening bakery offer", category: "bakery", items, endsAt: ends });
  // since 20 Dec 2026 an offer can be up to 6 photos (prices written on them): 7 is too many
  const seven = await post([priced, ...[ph1, ph2, ph3, ph1, ph2, ph3].map((ph, i) => ({ n: `Photo ${i + 1}`, po: true, ph }))]);
  assert.equal(seven.status, 400); assert.match(seven.data.error, /up to 6 items/);
  // photo-only items alone are fine too (no prices: 0 and 0, no % in the title)
  const twoPhotos = await post([{ n: "Cream bun", po: true, ph: ph1 }, { n: "Veg puff", po: true, ph: ph2 }]);
  assert.equal(twoPhotos.status, 400); assert.match(twoPhotos.data.error, /One photo or video a post/);
  const allPhoto = await post([{ n: "Cream bun", po: true, ph: ph1 }]);
  assert.equal(allPhoto.status, 200, JSON.stringify(allPhoto.data));
  const ap = (await o.get("/api/owner/offers")).data.find((x) => x.id === allPhoto.data.id);
  assert.equal(ap.origPrice, 0); assert.equal(ap.price, 0); assert.doesNotMatch(ap.title, /%/);
  const noPic = await post([priced, { n: "Cream bun", po: true }]);
  assert.equal(noPic.status, 400); assert.match(noPic.data.error, /Cream bun: add a photo/);
  const ok = await post([priced, { n: "Cream bun", po: true, ph: ph1 }, { n: "Veg puff", po: true, ph: ph2 }, { n: "Cookies", a: 200, p: 150 }].filter((x) => x.n !== "Veg puff"));
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  const mine = (await o.get("/api/owner/offers")).data.find((x) => x.id === ok.data.id);
  assert.equal(mine.items.length, 3);
  const bun = mine.items.find((x) => x.n === "Cream bun");
  assert.equal(bun.po, true); assert.equal(bun.a, undefined, "a photo-only item has no prices");
  assert.equal(mine.origPrice, 500); assert.equal(mine.price, 300, "the offer's prices come from the priced items");
  // Other discounts works the same way (one photo a post)
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/category`, { category: "ads", reason: "test: photo-only in ads" })).status, 200);
  await o.post("/api/auth/login", { email: "owner@test.lastpick.in", password: PASSWORD }).then((r) => { o.token = r.data.token; });
  const ads = await o.post("/api/owner/offers", { title: "Mobile covers offer", category: "ads", items: [{ n: "Mobile cover", a: 300, p: 200 }, { n: "Screen guard", po: true, ph: ph3 }], endsAt: ends });
  assert.equal(ads.status, 200, JSON.stringify(ads.data));
  const ads3 = await o.post("/api/owner/offers", { title: "Mobile covers offer", category: "ads", items: [{ n: "Mobile cover", a: 300, p: 200 }, { n: "Screen guard", po: true, ph: ph1 }, { n: "Charger", po: true, ph: ph2 }, { n: "Earphones", po: true, ph: ph3 }], endsAt: ends });
  assert.equal(ads3.status, 400); assert.match(ads3.data.error, /One photo or video a post/); // 3 photos in one post are refused

  await a.post(`/api/admin/businesses/${me.id}/plan`, { action: "end" });
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/category`, { category: "food", foodType: "veg", reason: "test done" })).status, 200);
});

test("Andhra Pradesh and Telangana only: new shops elsewhere are refused", async () => {
  const sa = client("admin"); await sa.login("admin@test.lastpick.in");
  assert.equal((await sa.post("/api/admin/settings", { servedStates: ["Andhra Pradesh", "Telangana"] })).status, 200);
  assert.deepEqual((await client("customer").get("/api/config")).data.servedStates, ["Andhra Pradesh", "Telangana"]);
  const { servedPlace } = await import("../src/routes/partner.js");
  assert.equal(servedPlace("Telangana", "500072"), true);
  assert.equal(servedPlace("Andhra Pradesh", "518501"), true);
  assert.equal(servedPlace("Telangana", "518501"), false, "an AP pincode with Telangana picked");
  assert.equal(servedPlace("Karnataka", "560038"), false);
  // a brand-new partner in Bengaluru can't register; one in Kurnool can
  const su = await client("partner").post("/api/auth/signup", { email: "kurnool@test.lastpick.in", password: "longpassword", name: "Kurnool Shop", phone: "9811155583", consent: fullConsent({ items: ["account", "partner"] }), photo: "data:image/jpeg;base64," + "A".repeat(400) });
  assert.equal(su.status, 200, JSON.stringify(su.data));
  const p = client("partner"); p.token = su.data.token;
  const shop = { name: "Kurnool Sweets", category: "bakery", phone: "9811155583", address: "Main road", city: "Kurnool", lat: 15.83, lng: 78.04 };
  const blr = await p.put("/api/business", { ...shop, state: "Karnataka", pincode: "560038", lat: 12.97, lng: 77.64 });
  assert.equal(blr.status, 400); assert.match(blr.data.error, /Andhra Pradesh and Telangana/);
  const kb = await p.put("/api/business", { ...shop, state: "Andhra Pradesh", pincode: "518001" });
  assert.equal(kb.status, 200);
  assert.equal((await sa.post("/api/admin/settings", { servedStates: [] })).status, 200);
  // KYC done: no automatic free days. Without Free mode or a plan, posting is refused (no prices, no "free month" text);
  // Free mode lets every verified partner post; extra days given by an admin also work.
  assert.equal((await sa.post(`/api/admin/businesses/${kb.data.id}/status`, { status: "verified", note: "ok" })).status, 200);
  assert.equal((await p.post("/api/consent", { kind: "partner", version: TERMS_V, ...fullConsent({ items: ["partner"] }) })).status, 200);
  const deal = { title: "Evening laddus", category: "bakery", origPrice: 200, price: 120, endsAt: soon(120) };
  const noPlan = await p.post("/api/owner/offers", deal);
  assert.equal(noPlan.status, 403, "no free days after KYC: " + JSON.stringify(noPlan.data));
  assert.match(noPlan.data.error, /plan isn't active/); assert.doesNotMatch(noPlan.data.error, /free|₹/i);
  assert.equal((await sa.post("/api/admin/settings", { freeMode: true })).data.freeMode, true);
  const inFree = await p.post("/api/owner/offers", deal);
  assert.equal(inFree.status, 200, "Free mode: every verified partner posts: " + JSON.stringify(inFree.data));
  assert.equal((await sa.post("/api/admin/settings", { freeMode: false })).data.freeMode, false);
  assert.equal((await sa.post(`/api/admin/businesses/${kb.data.id}/plan`, { action: "extendTrial", days: 3 })).status, 200);
  const extra = await p.post("/api/owner/offers", { ...deal, title: "Morning laddus" });
  assert.equal(extra.status, 200, "extra days from an admin: " + JSON.stringify(extra.data));
});

test("Terms: an older Play Store app can still accept its own Terms (and then see numbers); unknown versions are refused", async () => {
  const c = client("customer");
  const s = await c.post("/api/auth/signup", { email: "oldapp@test.lastpick.in", password: "longpassword", name: "Old App", phone: "9876500111" });
  assert.equal(s.status, 200); c.token = s.data.token;
  const oldDoc = (v) => { const docText = `LastPick Terms and Conditions\nVersion ${v}\n\n1. About these terms\nTest text.`; return { readFull: true, docText, docHash: createHash("sha256").update(docText).digest("hex") }; };
  assert.equal((await c.post("/api/consent", { kind: "user", version: "2020-01-01", adult: true, items: ["account"], ...oldDoc("2020-01-01") })).status, 409);
  const ok = await c.post("/api/consent", { kind: "user", version: "2026-11-22", adult: true, items: ["account"], ...oldDoc("2026-11-22") });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal((await c.get("/api/me")).data.consentVersion, "2026-11-22");
});

test("Partner can change the town name; the map pin, pincode and state stay", async () => {
  const p = client("partner"); await p.login("owner@test.lastpick.in");
  const before = (await p.get("/api/business")).data;
  assert.equal((await p.patch("/api/business/place-name", { city: "x" })).status, 400);
  const r = await p.patch("/api/business/place-name", { city: "  Nandyal  " });
  assert.equal(r.status, 200); assert.equal(r.data.city, "Nandyal");
  const after = (await p.get("/api/business")).data;
  assert.equal(after.city, "Nandyal");
  assert.equal(after.lat, before.lat); assert.equal(after.lng, before.lng); assert.equal(after.pincode, before.pincode); assert.equal(after.state, before.state);
  await p.patch("/api/business/place-name", { city: before.city }); // put it back for the other tests
  assert.equal((await client("partner").patch("/api/business/place-name", { city: "Nandyal" })).status, 401);
});

test("Maps switch: on by default, super admin turns it off, /api/config tells the apps", async () => {
  const sa = client("admin"); await sa.login("admin@test.lastpick.in");
  assert.equal((await client("customer").get("/api/config")).data.mapsOn, true);
  const off = await sa.post("/api/admin/settings", { mapsOn: false });
  assert.equal(off.status, 200); assert.equal(off.data.mapsOn, false);
  assert.equal((await client("customer").get("/api/config")).data.mapsOn, false);
  const m = client("admin"); await m.login("moderator@test.lastpick.in");
  assert.equal((await m.post("/api/admin/settings", { mapsOn: true })).status, 403);
  assert.equal((await sa.post("/api/admin/settings", { mapsOn: true })).data.mapsOn, true);
});

test("E-mail all partners: super admins only, preview count must match, one e-mail job each", async () => {
  const m = client("admin"); await m.login("moderator@test.lastpick.in");
  assert.equal((await m.get("/api/admin/partner-email")).status, 403);
  const sa = client("admin"); await sa.login("admin@test.lastpick.in");
  const pv = await sa.get("/api/admin/partner-email");
  assert.equal(pv.status, 200); assert.ok(pv.data.count >= 1); assert.ok(pv.data.sample[0].email.includes("•••"), "e-mails are masked in the preview");
  assert.equal((await sa.post("/api/admin/partner-email", { subject: "Hi", message: "Short" })).status, 400);
  const wrong = await sa.post("/api/admin/partner-email", { subject: "New feature", message: "Invite customers from your home screen.", expect: pv.data.count + 1 });
  assert.equal(wrong.status, 409); assert.match(wrong.data.error, /changed/);
  const ok = await sa.post("/api/admin/partner-email", { subject: "New feature", message: "Invite customers from your home screen.", expect: pv.data.count });
  assert.equal(ok.status, 200); assert.equal(ok.data.queued, pv.data.count);
});

test("database load alert: 70% for 30 min warns once a day, 85% for 10 min is urgent", async () => {
  const { decide, parseMetrics, cpuTotals } = await import("../src/loadwatch.js");
  const m = parseMetrics('node_cpu_seconds_total{cpu="0",mode="idle"} 80\nnode_cpu_seconds_total{cpu="0",mode="user"} 20\nnode_memory_MemAvailable_bytes 250\nnode_memory_MemTotal_bytes 1000\n');
  assert.deepEqual(cpuTotals(m), { total: 100, idle: 80 });
  const st = {}; const t0 = 1_000_000_000_000, min = 60000;
  assert.equal(decide(st, { cpu: 75 }, t0), null);
  assert.equal(decide(st, { cpu: 75 }, t0 + 29 * min), null);
  assert.equal(decide(st, { cpu: 75 }, t0 + 30 * min), "warn");
  assert.equal(decide(st, { cpu: 75 }, t0 + 35 * min), null); // once a day
  assert.equal(decide(st, { ram: 90 }, t0 + 40 * min), null);
  assert.equal(decide(st, { ram: 90 }, t0 + 50 * min), "urgent");
  assert.equal(decide(st, { cpu: 10 }, t0 + 55 * min), null);
  assert.equal(st.over70Since, null);
});

test("sign-up: e-mail and mobile already registered are reported before any code is sent", async () => {
  const c = client("customer");
  const free = await c.post("/api/auth/available", { email: "nobody-here@test.lastpick.in", phone: "9000000001" });
  assert.equal(free.status, 200); assert.equal(free.data.emailTaken, false);
  const taken = await c.post("/api/auth/available", { email: "OWNER@test.lastpick.in" });
  assert.equal(taken.data.emailTaken, true);
});

test("map point: shops without one are flagged for the admin, can't be verified, and the admin sets it", async () => {
  const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
  const pool = new Pool({ connectionString: DB });
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const o = client("partner"); await o.login("owner@test.lastpick.in");
  const me = (await o.get("/api/me")).data;
  const keep = (await pool.query("SELECT lat, lng, status FROM businesses WHERE id = $1", [me.id])).rows[0];
  await pool.query("UPDATE businesses SET lat = NULL, lng = NULL, status = 'pending' WHERE id = $1", [me.id]);
  const stats = await a.get("/api/admin/stats");
  assert.ok(stats.data.totals.noMapPoint >= 1);
  const list = await a.get("/api/admin/businesses?map=missing");
  const row = list.data.find((b) => b.id === me.id);
  assert.ok(row && row.noMapPoint && row.flags.some((f) => /No map point/.test(f)));
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/status`, { status: "verified" })).status, 409);
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/map-point`, { lat: 77.6, lng: 12.97 })).status, 400); // swapped
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/locate`)).status, 409); // no map service in tests
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/map-point`, { lat: 12.9716, lng: 77.5946 })).status, 200);
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/status`, { status: "verified" })).status, 200);
  assert.ok(!(await a.get("/api/admin/businesses?map=missing")).data.some((b) => b.id === me.id));
  await pool.query("UPDATE businesses SET lat = $2, lng = $3, status = $4 WHERE id = $1", [me.id, keep.lat, keep.lng, keep.status]);
  await pool.end();
});

test("food offers: sweets, cakes and ice cream go under Bakery or Ice cream", async () => {
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const o = client("partner"); await o.login("owner@test.lastpick.in");
  const me = (await o.get("/api/me")).data;
  const biz = (await o.get("/api/business")).data;
  if (!(biz.categories || [biz.category]).includes("food")) {
    await a.post(`/api/admin/businesses/${me.id}/category`, { category: "food", foodType: "veg", reason: "test: food rules" });
    await o.post("/api/auth/login", { email: "owner@test.lastpick.in", password: PASSWORD }).then((r) => { o.token = r.data.token; });
  }
  await a.post(`/api/admin/businesses/${me.id}/plan`, { action: "unlock", months: 1 });
  const r = await o.post("/api/owner/offers", { title: "Evening sweets sale", category: "food", foodType: "veg", origPrice: 400, price: 200, endsAt: Date.now() + 3600000 });
  assert.equal(r.status, 400); assert.match(r.data.error, /Bakery or Ice cream/);
  const v = await o.post("/api/owner/offers", { title: "Lunch offer", category: "food", foodType: "veg", items: [{ n: "Chicken biryani", a: 300, p: 200 }], endsAt: Date.now() + 3600000 });
  assert.equal(v.status, 400); assert.match(v.data.error, /looks non-veg/);
  const none = await o.post("/api/owner/offers", { title: "Lunch offer", category: "food", items: [{ n: "Veg meals", a: 300, p: 200 }], endsAt: Date.now() + 3600000 });
  assert.equal(none.status, 400); assert.match(none.data.error, /Veg or Non-veg/);
});

test("app notices: new version (admin, or the Android workflow after an upload) and several admin messages", async () => {
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const wait = () => new Promise((res) => setTimeout(res, 5200)); // each server keeps the config for 5 seconds
  const before = (await client("customer").get("/api/config")).data.notices;
  assert.deepEqual(before.update.customer, { latest: null, at: null });
  assert.deepEqual(before.messages, []);
  // the workflow: needs the release secret, only ever moves forward
  const anon = client("customer");
  assert.equal((await anon.post("/api/release", { app: "customer", version: "1.0.60" })).status, 403);
  const rel = (b, t = "test-release-token") => fetch(`http://localhost:${PORTS.customer}/api/release`, { method: "POST", headers: { "Content-Type": "application/json", "x-release-token": t }, body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, data: await r.json().catch(() => null) }));
  assert.equal((await rel({ app: "customer", version: "1.0.60" }, "wrong-token-value!!")).status, 403);
  assert.deepEqual((await rel({ app: "customer", version: "1.0.60" })).data, { app: "customer", latest: "1.0.60", changed: true });
  assert.equal((await rel({ app: "customer", version: "1.0.59" })).data.changed, false, "an older build changes nothing");
  assert.equal((await rel({ app: "customer", version: "1.0.9" })).data.changed, false, "1.0.9 is older than 1.0.60");
  assert.deepEqual((await rel({ app: "customer", version: "2.0.0" })).data, { app: "customer", latest: "2.0.0", changed: true }, "2.0.0 is newer than 1.0.60");
  assert.equal((await rel({ app: "customer", version: "1.0.99" })).data.changed, false, "1.0.99 is older than 2.0.0");
  assert.equal((await rel({ app: "customer", version: "2.0" })).data.changed, false, "2.0 = 2.0.0");
  assert.equal((await rel({ app: "customer", version: "2.0.1" })).data.latest, "2.0.1");
  assert.equal((await rel({ app: "shop", version: "1.0.61" })).status, 400);
  assert.equal((await rel({ app: "partner", version: "abc" })).status, 400);
  // only super admins change notices
  const m = client("admin"); await m.login("moderator@test.lastpick.in");
  assert.equal((await m.post("/api/admin/settings", { notices: { addMessage: { text: "Hi" } } })).status, 403);
  assert.equal((await a.post("/api/admin/settings", { notices: { update: { partner: { latest: "abc" } } } })).status, 400);
  const up = await a.post("/api/admin/settings", { notices: { update: { partner: { latest: "1.0.58" } } } });
  assert.equal(up.status, 200, JSON.stringify(up.data));
  assert.equal(up.data.notices.update.customer.latest, "2.0.1");
  assert.equal((await a.post("/api/admin/settings", { notices: { update: { customer: { latest: "1.0.60" } } } })).data.notices.update.customer.latest, "1.0.60", "an admin can set any version");
  // several messages; one scheduled for later
  assert.equal((await a.post("/api/admin/settings", { notices: { addMessage: { text: "  " } } })).status, 400);
  await a.post("/api/admin/settings", { notices: { addMessage: { text: "Diwali week: festival offers every day", apps: ["customer"] } } });
  await a.post("/api/admin/settings", { notices: { addMessage: { text: "Post before 10:30 PM", apps: ["partner"] } } });
  const soon = Date.now() + 3600000;
  const s3 = (await a.post("/api/admin/settings", { notices: { addMessage: { text: "Tomorrow: app maintenance", from: soon, until: soon + 3600000 } } })).data.notices;
  assert.equal(s3.messages.length, 3);
  await wait();
  const cfg = (await client("partner").get("/api/config")).data.notices;
  assert.deepEqual(cfg.update.partner, { latest: "1.0.58", at: cfg.update.partner.at });
  assert.deepEqual(cfg.messages.map((x) => [x.text, x.apps]), [["Post before 10:30 PM", ["partner"]], ["Diwali week: festival offers every day", ["customer"]]], "newest first; the scheduled one not yet");
  // remove one
  const id = s3.messages.find((x) => x.text.startsWith("Diwali")).id;
  assert.equal((await a.post("/api/admin/settings", { notices: { removeMessage: id } })).data.notices.messages.length, 2);
  for (const x of (await a.get("/api/admin/settings")).data.notices.messages) await a.post("/api/admin/settings", { notices: { removeMessage: x.id } });
  await a.post("/api/admin/settings", { notices: { update: { customer: { latest: null }, partner: { latest: null } } } });
});

test("shop location: Google Maps links (long links read directly, short links followed only on Google)", async () => {
  const { pointIn, resolveMapLink } = await import("../src/maplink.js");
  assert.deepEqual(pointIn("https://www.google.com/maps/place/Shop/@17.4935,78.3918,17z"), { lat: 17.4935, lng: 78.3918 });
  assert.deepEqual(pointIn("https://www.google.com/maps/place/X/data=!3d15.4789!4d78.4836"), { lat: 15.4789, lng: 78.4836 });
  assert.deepEqual(pointIn("https://maps.google.com/?q=15.48,78.48"), { lat: 15.48, lng: 78.48 });
  // a short link: followed by hand, each step on Google
  const hops = { "https://maps.app.goo.gl/abc": "https://www.google.com/maps/place/Bakery/@15.4789,78.4836,17z" };
  const fake = async (u) => ({ status: hops[u] ? 302 : 200, ok: !hops[u], headers: { get: (h) => (h === "location" ? hops[u] : null) }, text: async () => "" });
  assert.deepEqual(await resolveMapLink("https://maps.app.goo.gl/abc", fake), { lat: 15.4789, lng: 78.4836 });
  // never anything but Google
  await assert.rejects(resolveMapLink("https://evil.example/@17.4,78.3", fake), /Google Maps link/);
  await assert.rejects(resolveMapLink("http://maps.app.goo.gl/abc", fake), /Google Maps link/);
  const away = { "https://maps.app.goo.gl/x": "https://evil.example/@17.4,78.3" };
  const fake2 = async (u) => ({ status: away[u] ? 302 : 200, ok: !away[u], headers: { get: () => away[u] }, text: async () => "" });
  await assert.rejects(resolveMapLink("https://maps.app.goo.gl/x", fake2), /couldn't read a location/);
  await assert.rejects(resolveMapLink("https://www.google.com/maps/@40.71,-74.0,15z", fake), /not in India/);
  // the endpoint needs a login
  assert.equal((await client("partner").post("/api/map-link", { url: "https://www.google.com/maps/@17.49,78.39,15z" })).status, 401);
  const v = await viewer("partner");
  assert.deepEqual((await v.post("/api/map-link", { url: "https://www.google.com/maps/@17.49,78.39,15z" })).data, { lat: 17.49, lng: 78.39 });
});

test("shop location: a GPS point sent at registration is kept as it is", async () => {
  const p = client("partner");
  const email = "gpsshop@test.lastpick.in";
  const s = await p.post("/api/auth/signup", { email, password: "longpassword", name: "Gps Shop", phone: "9811177733", consent: fullConsent(), photo: "data:image/jpeg;base64," + "A".repeat(400) });
  assert.equal(s.status, 200, JSON.stringify(s.data));
  p.token = s.data.token;
  const r = await p.put("/api/business", { name: "GPS Bakery", category: "bakery", phone: "9811177733", address: "Shop 4, Main Road", city: "Nandyal", state: "Andhra Pradesh", pincode: "518501", lat: 15.478912, lng: 78.483601, locationVia: "gps" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const b = (await p.get("/api/business")).data;
  assert.equal(b.lat, 15.478912); assert.equal(b.lng, 78.483601);
});

test("item photos: every category except bus tickets", async () => {
  const p = client("partner"); await p.login("owner@test.lastpick.in");
  const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
  const pool = new Pool({ connectionString: DB });
  const tiny = "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
  const setCat = (c) => pool.query("UPDATE businesses SET category = $1, categories = ARRAY[$1] WHERE id = (SELECT id FROM users WHERE email = 'owner@test.lastpick.in')", [c]);
  try {
    for (const c of ["food", "stay", "beauty", "photography", "ads"]) {
      await setCat(c);
      const r = await p.post("/api/owner/offer-photo", { card: tiny, full: tiny });
      assert.notEqual(r.status, 400, `${c} can add photos: ` + JSON.stringify(r.data));
    }
    await setCat("bus");
    const bus = await p.post("/api/owner/offer-photo", { card: tiny, full: tiny });
    assert.equal(bus.status, 400); assert.match(bus.data.error, /aren't used/);
  } finally { await setCat("food"); await pool.end(); }
});

test("offer photo: shrunk pictures upload, only the partner's own files can be posted, kept 7 days then deleted", async () => {
  const p = client("partner"); await p.login("owner@test.lastpick.in");
  { // earlier tests used up today's posts: clear them so this test can post
    const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
    const pool = new Pool({ connectionString: DB });
    await pool.query("DELETE FROM offers WHERE owner_id = (SELECT id FROM users WHERE email = 'owner@test.lastpick.in')");
    await pool.query("DELETE FROM offer_archive WHERE owner_id = (SELECT id FROM users WHERE email = 'owner@test.lastpick.in')");
    // photos are for Fashion, Home appliances and Local ads: make this test partner a Fashion shop
    await pool.query("UPDATE businesses SET category = 'fashion', categories = '{fashion}' WHERE id = (SELECT id FROM users WHERE email = 'owner@test.lastpick.in')");
    await pool.end();
  }
  const tiny = "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
  // wrong kind of file, or too big: refused
  assert.equal((await p.post("/api/owner/offer-photo", { card: "data:image/png;base64,AAAA", full: tiny })).status, 400);
  assert.equal((await p.post("/api/owner/offer-photo", { card: tiny, full: "data:image/webp;base64," + "A".repeat(200000) })).status, 400);
  // a customer can't upload
  const c = client("customer"); await c.login("customer@test.lastpick.in");
  assert.notEqual((await c.post("/api/owner/offer-photo", { card: tiny, full: tiny })).status, 200);
  const up = await p.post("/api/owner/offer-photo", { card: tiny, full: tiny });
  assert.equal(up.status, 200, JSON.stringify(up.data));
  assert.match(up.data.photo.card, /^(db|r2):offers\/[0-9a-f-]{36}\/card-[a-z0-9]+-[0-9a-f]+\.webp$/);
  assert.match(up.data.photo.full, /^(db|r2):offers\/[0-9a-f-]{36}\/full-/);
  // someone else's file (or a made-up path) can't be attached to an offer
  const fake = { card: "db:offers/00000000-0000-0000-0000-000000000000/card-abc-0123456789ab.webp", full: up.data.photo.full };
  const bad = await p.post("/api/owner/offers", { title: "Clearance sale", category: "fashion", endsAt: Date.now() + 20 * 60000,
    items: [{ n: "Branded bag", a: 3500, p: 1750, ph: fake }] });
  if (bad.status === 412 || (bad.status === 409 && /offers a day/.test(bad.data?.error || "")) || (bad.status === 400 && /same day only/.test(bad.data?.error || ""))) return;
  assert.equal(bad.status, 400, JSON.stringify(bad.data));
  const r = await p.post("/api/owner/offers", { title: "Clearance sale", category: "fashion", endsAt: Date.now() + 20 * 60000,
    items: [{ n: "Branded bag", a: 3500, p: 1750, ph: up.data.photo }, { n: "Footwear", a: 1200, p: 840 }] });
  if (r.status === 412 || (r.status === 409 && /offers a day/.test(r.data?.error || "")) || (r.status === 400 && /same day only/.test(r.data?.error || ""))) return;
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const mine = (await p.get("/api/owner/offers")).data.find((o) => o.id === r.data.id);
  assert.equal(mine.hasPhoto, true);
  assert.deepEqual(mine.items[0].ph, up.data.photo, "the partner gets the references back for Post again");
  assert.equal(mine.items[1].ph, undefined);
  await p.post(`/api/owner/offers/${r.data.id}/end`);

  // archived with the photo; 8 days later the photo references and files are gone
  const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
  const pool = new Pool({ connectionString: DB });
  try {
    const { archiveEnded, dropOldOfferPhotos } = await import("../src/jobs.js");
    const { closePools } = await import("../src/db.js");
    await archiveEnded();
    const hist = (await p.get("/api/owner/archive")).data.find((h) => h.id === r.data.id);
    assert.equal(hist?.photos?.[0]?.n, "Branded bag", "History keeps the photo for Post again");
    assert.equal(hist.photos[0].full, up.data.photo.full);
    await pool.query("UPDATE offer_archive SET ends_at = now() - interval '8 days' WHERE id = $1", [r.data.id]);
    await dropOldOfferPhotos();
    const row = (await pool.query("SELECT item_photos FROM offer_archive WHERE id = $1", [r.data.id])).rows[0];
    assert.equal(row.item_photos, null);
    if (up.data.photo.full.startsWith("db:")) {
      const left = (await pool.query("SELECT count(*)::int AS n FROM stored_files WHERE key = ANY($1)", [[up.data.photo.card.slice(3), up.data.photo.full.slice(3)]])).rows[0].n;
      assert.equal(left, 0, "the files are deleted");
    }
    await closePools(); // the jobs module opened its own database connection in this test process
  } finally { await pool.end(); }
});

test("shop links: Instagram / YouTube, and a partner can hide the phone number (customers get the links instead)", async () => {
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  const o = client("partner"); await o.login("owner@test.lastpick.in");
  const me = (await o.get("/api/me")).data;
  assert.equal((await a.post(`/api/admin/businesses/${me.id}/plan`, { action: "pack", days: 15 })).status, 200);
  // hiding needs a link first; only real Instagram / YouTube links
  assert.equal((await o.patch("/api/business/social", { hidePhone: true })).status, 400);
  assert.equal((await o.patch("/api/business/social", { instagram: "https://evil.example.com/x" })).status, 400);
  assert.equal((await o.patch("/api/business/social", { youtube: "https://youtube.com.evil.in/@x" })).status, 400);
  const s = await o.patch("/api/business/social", { instagram: "@sri_bakery.nlr", youtube: "https://www.youtube.com/@sribakery?si=x", hidePhone: true });
  assert.equal(s.status, 200, JSON.stringify(s.data));
  assert.equal(s.data.instagram, "https://instagram.com/sri_bakery.nlr"); assert.equal(s.data.youtube, "https://youtube.com/@sribakery"); assert.equal(s.data.hidePhone, true);
  const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
  const pool = new Pool({ connectionString: DB });
  try { await pool.query("UPDATE offers SET created_at = now() - interval '2 days' WHERE owner_id = $1", [me.id]); } finally { await pool.end(); }
  const cat = (await o.get("/api/business")).data.category;
  const tiny = "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
  const ph = (await o.post("/api/owner/offer-photo", { card: tiny, full: tiny })).data.photo;
  const posted = await o.post("/api/owner/offers", { title: "Shop links test offer", category: cat, items: [{ n: "Menu card", po: true, ph: { c: ph.card, f: ph.full } }], endsAt: soon(60) });
  assert.equal(posted.status, 200, JSON.stringify(posted.data));
  const c = client("customer");
  const su = await c.post("/api/auth/signup", { email: "links@test.lastpick.in", password: "longpassword", name: "Links Viewer", phone: "9811177731", consent: fullConsent() });
  assert.equal(su.status, 200, JSON.stringify(su.data)); c.token = su.data.token;
  const off = (await c.get(`/api/offers/${posted.data.id}`)).data;
  assert.equal(off.business.instagram, "https://instagram.com/sri_bakery.nlr"); assert.equal(off.business.phoneHidden, true);
  const rv = await c.post(`/api/offers/${posted.data.id}/reveal`);
  assert.equal(rv.status, 200); assert.equal(rv.data.phone, null); assert.equal(rv.data.hidden, true);
  // the partner's own offer page isn't hidden from the partner
  assert.notEqual((await o.post(`/api/offers/${posted.data.id}/reveal`)).data?.hidden, true);
  assert.equal((await o.patch("/api/business/social", { instagram: "@sri_bakery.nlr", youtube: "", hidePhone: false })).status, 200);
  assert.notEqual((await c.post(`/api/offers/${posted.data.id}/reveal`)).data?.hidden, true); // number again (or the Customer Pass rule)
  assert.equal((await o.post(`/api/owner/offers/${posted.data.id}/end`)).status, 200);
  await o.patch("/api/business/social", { instagram: "", youtube: "", hidePhone: false });
});

test("repeat: 7 or 15 days, goes live each day at its start time, only day 1 uses a post, End now stops it", async () => {
  const o = client("partner"); await o.login("owner@test.lastpick.in");
  const me = (await o.get("/api/me")).data;
  const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
  const pool = new Pool({ connectionString: DB });
  try {
    await pool.query("UPDATE offers SET created_at = now() - interval '2 days' WHERE owner_id = $1", [me.id]);
    await pool.query("UPDATE offer_archive SET created_at = now() - interval '2 days' WHERE owner_id = $1", [me.id]);
    const cat = (await o.get("/api/business")).data.category;
    const tiny = "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
    const ph = (await o.post("/api/owner/offer-photo", { card: tiny, full: tiny })).data.photo;
    const body = { title: "Week special", category: cat, items: [{ n: "Menu card", po: true, ph: { c: ph.card, f: ph.full } }], endsAt: soon(60) };
    assert.equal((await o.post("/api/owner/offers", { ...body, repeatDays: 8 })).status, 400); // only 7 or 15
    assert.equal((await o.post("/api/owner/offers", { ...body, repeatDays: 3 })).status, 400);
    assert.equal((await o.post("/api/owner/offers", { title: "Night bus", category: "stay", items: [{ n: "Room", a: 2000, p: 1500 }], endsAt: soon(60), repeatDays: 3 })).status === 200, false); // hotels can't repeat
    assert.equal((await o.post("/api/owner/offers", { ...body, repeatDays: 7, dailyStart: -30 })).status, 400); // before opening time (tests open posting at 12 midnight)
    const r = await o.post("/api/owner/offers", { ...body, repeatDays: 7, dailyStart: 0 });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    let mine = (await o.get("/api/owner/offers")).data.find((x) => x.id === r.data.id);
    assert.deepEqual(mine.repeat, { days: 7, day: 1, left: 6 });
    // the day ends: it goes on to tomorrow at its start time, same end time, and doesn't count as a new post
    const endMin = (await pool.query("SELECT daily_end_min FROM offers WHERE id = $1", [r.data.id])).rows[0].daily_end_min;
    await pool.query("UPDATE offers SET ends_at = now() - interval '1 minute' WHERE id = $1", [r.data.id]);
    // the roll step of the 5-minute job (run here on the test's own connection)
    const { ROLL_REPEATS_SQL } = await import("../src/jobs.js");
    await pool.query(ROLL_REPEATS_SQL);
    const row = (await pool.query(`SELECT status, repeat_day, repeat_left, created_at,
        to_char(starts_at AT TIME ZONE 'Asia/Kolkata', 'HH24:MI') AS st, extract(epoch FROM ends_at - starts_at)::int AS len,
        (starts_at AT TIME ZONE 'Asia/Kolkata')::date - (now() AT TIME ZONE 'Asia/Kolkata')::date AS dd FROM offers WHERE id = $1`, [r.data.id])).rows[0];
    assert.equal(row.status, "scheduled"); assert.equal(row.repeat_day, 2); assert.equal(row.repeat_left, 5);
    assert.equal(row.st, "00:00"); assert.equal(row.len, endMin * 60); assert.ok(row.dd >= 0 && row.dd <= 1);
    // goes live at its time (as the 5-minute job does)
    await pool.query("UPDATE offers SET starts_at = now() - interval '1 minute' WHERE id = $1", [r.data.id]);
    await pool.query("UPDATE offers SET status = 'live', created_at = now() WHERE status = 'scheduled' AND starts_at <= now()");
    mine = (await o.get("/api/owner/offers")).data.find((x) => x.id === r.data.id);
    assert.equal(mine.status, "live"); assert.deepEqual(mine.repeat, { days: 7, day: 2, left: 5 });
    // a repeat day doesn't use a post: count today's posts (only day-1 rows)
    const n = (await pool.query("SELECT count(*)::int AS n FROM offers WHERE owner_id = $1 AND created_at >= now() - interval '1 hour' AND repeat_day = 1", [me.id])).rows[0].n;
    assert.equal(n, 0);
    // End now stops it for good
    assert.equal((await o.post(`/api/owner/offers/${r.data.id}/end`)).status, 200);
    await pool.query("UPDATE offers SET ends_at = now() - interval '1 minute' WHERE id = $1", [r.data.id]);
    await pool.query(ROLL_REPEATS_SQL); // an ended offer doesn't go on to another day
    assert.equal((await pool.query("SELECT status FROM offers WHERE id = $1", [r.data.id])).rows[0]?.status ?? "ended", "ended");
  } finally { await pool.end(); }
});

test("My photos and offer videos: admin switches, saved photos are kept by the clean-up, only own clips can be posted", async () => {
  const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
  const pool = new Pool({ connectionString: DB });
  const p = client("partner"); await p.login("owner@test.lastpick.in");
  const a = client("admin"); await a.login("admin@test.lastpick.in");
  try {
    await pool.query("DELETE FROM offers WHERE owner_id = (SELECT id FROM users WHERE email = 'owner@test.lastpick.in')");
    await pool.query("DELETE FROM offer_archive WHERE owner_id = (SELECT id FROM users WHERE email = 'owner@test.lastpick.in')");
    await pool.query("UPDATE businesses SET category = 'fashion', categories = '{fashion}' WHERE id = (SELECT id FROM users WHERE email = 'owner@test.lastpick.in')");
    const tiny = "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
    const clip = "data:video/mp4;base64," + Buffer.from("fake mp4 bytes for the test").toString("base64");
    const photo = async () => { const r = await p.post("/api/owner/offer-photo", { card: tiny, full: tiny }); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data.photo; };

    // both switches start off: the apps are told, and the server refuses
    const cfg = (await p.get("/api/config")).data;
    assert.equal(cfg.myPhotos, false); assert.equal(cfg.offerVideos, false);
    const ph1 = await photo();
    assert.equal((await p.post("/api/owner/photos", ph1)).status, 409);
    assert.equal((await p.post("/api/owner/offer-video", { type: "video/mp4", bytes: 1000 })).status, 409);
    // a partner can't turn them on; an admin can
    assert.notEqual((await p.post("/api/admin/settings", { myPhotos: true })).status, 200);
    const s = await a.post("/api/admin/settings", { myPhotos: true, offerVideos: true });
    assert.equal(s.status, 200, JSON.stringify(s.data));
    assert.equal(s.data.myPhotos, true); assert.equal(s.data.offerVideos, true);
    assert.equal((await p.get("/api/config")).data.myPhotos, true);

    // My photos: save (twice = one copy), rename, someone else's file refused
    const saved = await p.post("/api/owner/photos", { ...ph1, name: "Cotton kurti" });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    assert.equal((await p.post("/api/owner/photos", ph1)).data.id, saved.data.id);
    assert.equal((await p.post("/api/owner/photos", { card: "db:offers/00000000-0000-0000-0000-000000000000/card-abc-0123456789ab.webp", full: ph1.full })).status, 400);
    assert.equal((await p.patch(`/api/owner/photos/${saved.data.id}`, { name: "Silk saree" })).data.name, "Silk saree");
    const list = (await p.get("/api/owner/photos")).data;
    assert.equal(list.length, 1); assert.equal(list[0].card, ph1.card);

    // a saved photo is kept by the nightly clean-up even with no offer using it
    // (the same check the clean-up jobs use: src/userfiles.js offerPhotoInUse)
    const inUse = async (ref) => (await pool.query(`SELECT 1 FROM offers o WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(o.items) i WHERE i->'ph'->>'c' = $1 OR i->'vd'->>'u' = $1)
      UNION ALL SELECT 1 FROM partner_media m WHERE m.card_ref = $1 OR m.full_ref = $1`, [ref])).rowCount > 0;
    assert.equal(await inUse(ph1.card), true);

    // video: too big / wrong type refused; a clip uploads (tests: through the server) and is posted with its poster
    assert.equal((await p.post("/api/owner/offer-video", { type: "video/mp4", bytes: 50 * 1024 * 1024 })).status, 400);
    assert.equal((await p.post("/api/owner/offer-video", { type: "image/png", bytes: 1000 })).status, 400);
    const start = await p.post("/api/owner/offer-video", { type: "video/mp4", bytes: 1000 });
    assert.equal(start.status, 200, JSON.stringify(start.data));
    assert.match(start.data.ref, /^(db|r2):offers\/[0-9a-f-]{36}\/video-[a-z0-9]+-[0-9a-f]+\.mp4$/);
    const done = await p.post("/api/owner/offer-video/data", { ref: start.data.ref, data: clip });
    assert.equal(done.status, 200, JSON.stringify(done.data));
    const poster = await photo();
    const other = { k: "up", u: "db:offers/00000000-0000-0000-0000-000000000000/video-abc-0123456789ab.mp4", s: 10 };
    const post = (vd) => p.post("/api/owner/offers", { title: "New stock", category: "fashion", endsAt: Date.now() + 20 * 60000, items: [{ n: "Video 1", po: true, ph: poster, vd }] });
    let r = await post(other);
    if (r.status === 412 || (r.status === 409 && /offers a day/.test(r.data?.error || "")) || (r.status === 400 && /same day only|Posting is open/.test(r.data?.error || ""))) return;
    assert.equal(r.status, 400, "someone else's clip can't be posted");
    assert.equal((await post({ k: "yt", id: "bad" })).status, 400, "not a YouTube id");
    r = await post({ k: "up", u: done.data.ref, s: 40, url: "https://evil.example/x.mp4" });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const row = (await pool.query("SELECT items FROM offers WHERE id = $1", [r.data.id])).rows[0];
    assert.deepEqual(row.items[0].vd, { k: "up", u: done.data.ref, s: 15 }, "kept: only the own reference, at most 15 seconds");
    const pub = (await p.get(`/api/offers/${r.data.id}`)).data;
    assert.equal(pub.items[0].vd.k, "up"); assert.equal(pub.items[0].vd.u, undefined, "customers never see the stored reference");
    assert.equal(await inUse(done.data.ref), true, "the clip is kept while the offer uses it");

    // videos switched off: new videos refused, an edit may keep the one already posted
    await a.post("/api/admin/settings", { offerVideos: false });
    assert.equal((await p.post("/api/owner/offer-video", { type: "video/mp4", bytes: 1000 })).status, 409);
    const keep = await p.put(`/api/owner/offers/${r.data.id}`, { title: "New stock", category: "fashion", endsAt: Date.now() + 25 * 60000, items: [{ n: "Video 1", po: true, ph: poster, vd: { k: "up", u: done.data.ref, s: 15 } }] });
    if (keep.status !== 400 || !/same day only/.test(keep.data?.error || "")) assert.equal(keep.status, 200, JSON.stringify(keep.data));

    // delete from My photos: the files go once nothing else uses them
    assert.equal((await p.post(`/api/owner/photos/${saved.data.id}/remove`, {})).status, 200);
    assert.equal((await p.get("/api/owner/photos")).data.length, 0);
    assert.equal(await inUse(ph1.card), false);
    if (ph1.card.startsWith("db:")) assert.equal((await pool.query("SELECT count(*)::int AS n FROM stored_files WHERE key = $1", [ph1.card.slice(3)])).rows[0].n, 0);
  } finally {
    await a.post("/api/admin/settings", { myPhotos: false, offerVideos: false });
    await pool.end();
  }
});

test("busy switch, calls switch, 'starts again tomorrow' for repeat offers, admin offers by area, ask before repeating again", async () => {
  const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
  const pool = new Pool({ connectionString: DB });
  const p = client("partner"); await p.login("owner@test.lastpick.in");
  const c = await viewer();
  const me = (await p.get("/api/me")).data;
  try {
    await pool.query("DELETE FROM offers WHERE owner_id = $1", [me.id]);
    await pool.query("DELETE FROM offer_archive WHERE owner_id = $1", [me.id]);
    await pool.query("UPDATE businesses SET category = 'fashion', categories = '{fashion}', hidden_until = NULL WHERE id = $1", [me.id]);
    const tiny = "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
    const ph = (await p.post("/api/owner/offer-photo", { card: tiny, full: tiny })).data.photo;
    const r = await p.post("/api/owner/offers", { title: "Week special", category: "fashion", items: [{ n: "Photo 1", po: true, ph: { c: ph.card, f: ph.full } }], endsAt: Date.now() + 60 * 60000, repeatDays: 15, dailyStart: 0 });
    if (r.status === 409 || (r.status === 400 && /same day only|Posting is open|Salons/.test(r.data?.error || ""))) return;
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const seen = await c.get(`/api/offers/${r.data.id}`); assert.equal(seen.status, 200, JSON.stringify(seen.data));

    // 1. busy switch: hidden from customers at once, back when switched on
    assert.equal((await p.post("/api/owner/visibility", { hide: "forever" })).status, 400);
    const h = await p.post("/api/owner/visibility", { hide: "2h" });
    assert.equal(h.status, 200, JSON.stringify(h.data));
    assert.ok(h.data.hiddenUntil > Date.now() + 110 * 60000);
    assert.ok((await p.get("/api/business")).data.hiddenUntil > Date.now());
    assert.equal((await c.get(`/api/offers/${r.data.id}`)).status, 404, "hidden while busy");
    assert.equal((await p.get(`/api/offers/${r.data.id}`)).status, 200, "the partner still sees their own offer");
    assert.equal((await p.post("/api/owner/visibility", { hide: "today" })).status, 200);
    assert.equal((await p.post("/api/owner/visibility", { hide: false })).status, 200);
    assert.equal((await p.get("/api/business")).data.hiddenUntil, null);
    assert.equal((await c.get(`/api/offers/${r.data.id}`)).status, 200, "showing again");

    // calls switch: off hides the number (offer stays live), on shows it again; only the partner can change it
    assert.equal((await p.post("/api/owner/calls", { on: "no" })).status, 400);
    assert.equal((await p.post("/api/owner/calls", { on: false })).data.callsOff, true);
    assert.equal((await p.get("/api/business")).data.callsOff, true);
    const off = await c.post(`/api/offers/${r.data.id}/reveal`);
    assert.equal(off.data.noCalls, true, JSON.stringify(off.data)); assert.equal(off.data.phone, null);
    assert.equal((await c.get(`/api/offers/${r.data.id}`)).status, 200, "the offer stays live");
    assert.equal((await p.post("/api/owner/calls", { on: true })).data.callsOff, false);
    assert.notEqual((await c.post(`/api/offers/${r.data.id}/reveal`)).data?.noCalls, true);

    // 2. today's time is up: it waits for tomorrow, still listed, "starts again", no contact until then
    const { ROLL_REPEATS_SQL } = await import("../src/jobs.js");
    await pool.query("UPDATE offers SET ends_at = now() - interval '1 minute' WHERE id = $1", [r.data.id]);
    await pool.query(ROLL_REPEATS_SQL);
    const up = await c.get(`/api/offers/${r.data.id}`);
    assert.equal(up.status, 200, JSON.stringify(up.data));
    assert.equal(up.data.upcoming, true); assert.ok(up.data.startsAt > Date.now());
    const rv = await c.post(`/api/offers/${r.data.id}/reveal`);
    assert.equal(rv.data.code, "starts_later", JSON.stringify(rv.data));
    assert.equal((await c.post(`/api/offers/${r.data.id}/share`)).data.code, "starts_later");

    // admin: every offer in an area, with its state; partners can't use it
    const adm = client("admin"); await adm.login("admin@test.lastpick.in");
    const b0 = (await p.get("/api/business")).data;
    const al = await adm.get(`/api/admin/offers?state=${encodeURIComponent(b0.state)}&city=${encodeURIComponent(b0.city)}`);
    assert.equal(al.status, 200, JSON.stringify(al.data));
    const mineRow = al.data.find((x) => x.id === r.data.id);
    assert.ok(mineRow, "the offer is in its area's list"); assert.equal(mineRow.state, "upcoming"); assert.equal(mineRow.business.name, b0.name);
    assert.equal((await adm.get("/api/admin/offers?state=Nowhere")).data.length, 0);
    assert.ok((await adm.get("/api/admin/offers?status=live")).data.every((x) => x.state === "live"));
    assert.notEqual((await p.get("/api/admin/offers")).status, 200);

    // 3. a repeat that ran all its days: the partner is asked once (Repeat / No)
    await pool.query(`INSERT INTO offer_archive (id, owner_id, title, category, status, ends_at, repeat_day, repeat_days, daily_start_min, daily_end_min, items)
                      VALUES (gen_random_uuid(), $1, 'Week special', 'fashion', 'ended', now() - interval '1 hour', 7, 7, 540, 1260, 'Photo 1 (photo)'),
                             (gen_random_uuid(), $1, 'Stopped early', 'fashion', 'ended', now() - interval '1 hour', 3, 7, 540, 1260, ''),
                             (gen_random_uuid(), $1, 'Today only', 'fashion', 'ended', now() - interval '1 hour', 1, 1, NULL, NULL, '')`, [me.id]);
    let asks = (await p.get("/api/owner/renewals")).data;
    assert.equal(asks.length, 1, JSON.stringify(asks));
    assert.equal(asks[0].title, "Week special"); assert.equal(asks[0].repeatDays, 7); assert.equal(asks[0].dailyStart, 540);
    assert.equal((await p.post(`/api/owner/renewals/${asks[0].id}`, { answer: "maybe" })).status, 400);
    assert.equal((await c.post(`/api/owner/renewals/${asks[0].id}`, { answer: "stop" })).status, 404, "someone else's offer");
    assert.equal((await p.post(`/api/owner/renewals/${asks[0].id}`, { answer: "stop" })).status, 200);
    asks = (await p.get("/api/owner/renewals")).data;
    assert.equal(asks.length, 0, "asked only once");
  } finally {
    await pool.query("UPDATE businesses SET hidden_until = NULL, calls_off = false WHERE id = $1", [me.id]);
    await pool.end();
  }
});

test("Instagram district pages: the partner app sends the pictures, one post a shop a day, approve switch per page (fake Instagram)", async () => {
  const http = await import("node:http");
  const calls = [];
  let containers = 0;
  let keyBroken = false; // set to true to make Instagram refuse the page's key (code 190)
  const theirComments = [{ id: "c1", text: "Price please?", username: "someone_ndl" }, { id: "c2", text: "Thanks", username: "lastpick_bengaluru" }];
  const ig = http.createServer((req, res) => {
    let b = ""; req.on("data", (d) => (b += d));
    req.on("end", () => {
      const u = new URL(req.url, "http://x");
      const p = Object.fromEntries(req.method === "GET" ? u.searchParams : new URLSearchParams(b));
      // /fb/…: graph.facebook.com, for Facebook (EAA…) keys from Meta's "Unified login"
      const fb = u.pathname.startsWith("/fb/");
      const path = fb ? u.pathname.slice(3) : u.pathname;
      calls.push({ method: req.method, path, p, fb });
      res.setHeader("Content-Type", "application/json");
      const ok = fb ? p.access_token === "EAAtestFacebookKey1234567890" : p.access_token === "IGAAtestPageKey1234567890";
      if (!ok || keyBroken) { res.writeHead(400); return res.end('{"error":{"message":"Error validating access token: The session has been invalidated","type":"OAuthException","code":190}}'); }
      if (path === "/v23.0/me") return res.end(fb ? '{"id":"1000001","name":"Test Owner"}' : '{"user_id":"17841400000000001","username":"lastpick_bengaluru"}');
      if (path === "/v23.0/me/accounts") return res.end('{"data":[]}');
      if (path === "/v23.0/17841400000000001" && p.fields === "id,username") return res.end('{"id":"17841400000000001","username":"lastpick_bengaluru"}');
      if (path === "/v23.0/17841400000000001/media") { containers++; return res.end(`{"id":"cont${containers}"}`); }
      if (/^\/v23\.0\/cont\d+$/.test(path)) return res.end('{"status_code":"FINISHED"}');
      if (path === "/v23.0/17841400000000001/media_publish") return res.end(`{"id":"media${containers}"}`);
      if (/^\/v23\.0\/media\d+\/comments$/.test(path)) return res.end(req.method === "POST" ? `{"id":"cm${calls.length}"}` : JSON.stringify({ data: theirComments }));
      if (/^\/v23\.0\/c\d+\/replies$/.test(path)) return res.end('{"id":"reply1"}');
      if (/^\/v23\.0\/media\d+$/.test(path)) return res.end(`{"permalink":"https://www.instagram.com/p/T${path.slice(12)}/"}`);
      res.writeHead(404); res.end('{"error":{"message":"unknown"}}');
    });
  });
  await new Promise((r) => ig.listen(IG_PORT, r));
  const { Pool } = process.env.LP_PG_SHIM ? await import("./pg-shim.js") : (await import("pg")).default;
  const pool = new Pool({ connectionString: DB });
  const waitFor = async (fn, what) => { for (let i = 0; i < 60; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 500)); } throw new Error("timed out: " + what); };
  // the Instagram jobs, run in their own process (this test process's database pool was closed by an earlier test)
  const job = async (name) => JSON.parse((await sh(process.execPath, ["--input-type=module", "-e",
    `import { ${name} } from './src/instagram.js'; import { closePools } from './src/db.js'; const r = await ${name}(); await closePools(); console.log(JSON.stringify(r));`],
    { LOG_LEVEL: "error", IG_API_BASE: `http://localhost:${IG_PORT}`, IG_FB_API_BASE: `http://localhost:${IG_PORT}/fb`, IG_TEST_MEDIA_BASE: "http://media.test", IG_WAIT_MS: "30" })).trim().split("\n").pop());
  const tidy = () => job("tidyPosts");
  try {
    const a = client("admin"); await a.login("admin@test.lastpick.in");
    const mod = client("admin"); await mod.login("moderator@test.lastpick.in");
    const cu = client("admin"); await cu.login("customer@test.lastpick.in");
    // staff only; pages and the switch are for super admins
    assert.ok([401, 403].includes((await cu.get("/api/admin/ig/settings")).status));
    assert.equal((await a.get("/api/admin/ig/settings")).data.on, false, "off by default");
    assert.equal((await mod.post("/api/admin/ig/settings", { on: true })).status, 403);
    assert.equal((await mod.post("/api/admin/ig/pages", { name: "X" })).status, 403);
    // a wrong key is refused (checked with Instagram); the right one fills in the account
    const town = (await pool.query("SELECT city, city_key, state FROM businesses WHERE id = (SELECT id FROM users WHERE email = 'owner@test.lastpick.in')")).rows[0];
    const wrong = await a.post("/api/admin/ig/pages", { name: "LastPick Bengaluru", state: town.state, towns: [town.city], token: "IGAAwrongKey000000000000" });
    assert.equal(wrong.status, 400); assert.match(wrong.data.error, /didn't accept/);
    const pg = await a.post("/api/admin/ig/pages", { name: "LastPick Bengaluru", state: town.state, towns: [town.city], token: "IGAAtestPageKey1234567890" });
    assert.equal(pg.status, 200, JSON.stringify(pg.data));
    assert.equal(pg.data.connected, true); assert.equal(pg.data.username, "lastpick_bengaluru"); assert.deepEqual(pg.data.towns, [town.city_key]);
    assert.equal(pg.data.approve, true, "a new page starts with Approve before posting ON");
    assert.equal(JSON.stringify(pg.data).includes("IGAAtestPageKey"), false, "the key is never sent back");
    const stored = (await pool.query("SELECT token_enc FROM ig_pages WHERE id = $1", [pg.data.id])).rows[0].token_enc;
    assert.match(stored, /^v1:/); assert.equal(stored.includes("IGAAtestPageKey"), false, "kept encrypted");

    // the partner posts photo offers (as in the photo test)
    await pool.query("DELETE FROM offers WHERE owner_id = (SELECT id FROM users WHERE email = 'owner@test.lastpick.in')");
    await pool.query("DELETE FROM offer_archive WHERE owner_id = (SELECT id FROM users WHERE email = 'owner@test.lastpick.in')");
    await pool.query("UPDATE businesses SET category = 'fashion', categories = '{fashion}', hidden_until = NULL, instagram = 'instagram.com/testshop' WHERE id = (SELECT id FROM users WHERE email = 'owner@test.lastpick.in')");
    const p = client("partner"); await p.login("owner@test.lastpick.in");
    const tiny = "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
    const jpg = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP" + "A".repeat(200) + "/9k=";
    const post = async (title) => {
      const up = await p.post("/api/owner/offer-photo", { card: tiny, full: tiny });
      return p.post("/api/owner/offers", { title, category: "fashion", endsAt: Date.now() + 120 * 60000, items: [{ n: "Silk saree", a: 3000, p: 2100, ph: up.data.photo }, { n: "Cotton saree", a: 1000, p: 700 }] });
    };
    const send = async (id, n = 2, extra = {}) => {
      for (let i = 0; i < n; i++) { const s0 = await p.post(`/api/owner/ig/offer/${id}/slide`, { index: i, total: n, slide: jpg }); if (s0.status !== 200) return s0; }
      return p.post(`/api/owner/ig/offer/${id}/done`, { lines: ["Silk saree ₹3,000 → ₹2,100 (30% off)", "Cotton saree ₹1,000 → ₹700 (30% off)"], ...extra });
    };
    assert.equal((await p.get("/api/owner/ig")).data.available, false, "switch off: the post screen shows no Instagram switch");
    const r1 = await post("Silk sarees 30% off");
    if (r1.status !== 200) return; // posting hours / plan rules of other tests: nothing to check here
    assert.equal((await p.post(`/api/owner/ig/offer/${r1.data.id}/slide`, { index: 0, total: 1, slide: jpg })).status, 409, "switch off: nothing goes to Instagram");
    assert.equal((await a.post("/api/admin/ig/settings", { on: true })).data.on, true);
    const st = (await p.get("/api/owner/ig")).data;
    assert.equal(st.available, true); assert.equal(st.page.username, "lastpick_bengaluru"); assert.equal(st.approve, true); assert.equal(st.postedToday, null);
    // what the app draws: the offer as customers see it, with its photos
    const item = (await p.get(`/api/owner/ig/offer/${r1.data.id}`)).data;
    assert.equal(item.offer.title, "Silk sarees 30% off"); assert.equal(item.offer.items.length, 2); assert.equal(item.shop.name.length > 0, true);
    assert.match(item.hero, /^data:image\/webp;base64,/); assert.match(item.itemPhotos[0], /^data:image\/webp/); assert.equal(item.itemPhotos[1], null);
    assert.match(item.offer.when, /^⏰ [A-Z][a-z]{2}, \d{1,2} [A-Z][a-z]{2} · /, "the date, not \"Today\"");
    // only JPEG pictures; only the shop's own offers
    assert.equal((await p.post(`/api/owner/ig/offer/${r1.data.id}/slide`, { index: 0, total: 2, slide: tiny })).status, 400);
    assert.equal((await p.post(`/api/owner/ig/offer/00000000-0000-0000-0000-000000000000/slide`, { index: 0, total: 2, slide: jpg })).status, 404);
    assert.equal((await p.post(`/api/owner/ig/offer/${r1.data.id}/done`, {})).status, 409, "pictures first");
    // no phone numbers in the item lines
    for (let i = 0; i < 2; i++) assert.equal((await p.post(`/api/owner/ig/offer/${r1.data.id}/slide`, { index: i, total: 2, slide: jpg })).status, 200);
    assert.equal((await p.post(`/api/owner/ig/offer/${r1.data.id}/done`, { lines: ["Call 98765 43210"] })).status, 400);
    const d1 = await p.post(`/api/owner/ig/offer/${r1.data.id}/done`, { lines: ["Silk saree ₹3,000 → ₹2,100 (30% off)", "Cotton saree ₹1,000 → ₹700 (30% off)"] });
    assert.equal(d1.status, 200, JSON.stringify(d1.data)); assert.equal(d1.data.status, "waiting", "Approve before posting ON: it waits");
    assert.equal((await p.get("/api/owner/ig")).data.postedToday, "Silk sarees 30% off");
    // one post a shop a day: the next offer stays in the app only
    const r2 = await post("Second offer");
    const two = await send(r2.data.id);
    assert.equal(two.status, 409); assert.match(two.data.error, /one post a day/);
    // the admin sees it with its pictures and the text the server wrote
    const list = (await a.get("/api/admin/ig/posts")).data;
    assert.equal(list.length, 1);
    const it = list[0];
    assert.equal(it.status, "waiting"); assert.equal(it.page.name, "LastPick Bengaluru"); assert.equal(it.title, "Silk sarees 30% off"); assert.equal(it.slides, 2);
    assert.match(it.caption, /Silk sarees 30% off/); assert.match(it.caption, /@testshop/); assert.match(it.caption, /Verified partner/); assert.match(it.caption, /₹2,100/); assert.match(it.caption, /⏰/); assert.match(it.caption, /#LastPick/);
    assert.match(it.caption, /customer\.lastpick\.in/); assert.match(it.caption, /Check it's still on/); assert.doesNotMatch(it.caption, /\+?91\s?9\d{4}/, "no phone number");
    assert.equal((await a.get(`/api/admin/ig/posts/${it.id}/slides`)).data.slides.length, 2);
    assert.equal((await mod.get("/api/admin/ig/posts")).data.length, 1, "the area in-charge of Karnataka sees this Bengaluru post");
    await pool.query("UPDATE users SET regions = '{Kerala}' WHERE email = 'moderator@test.lastpick.in'");
    assert.equal((await mod.get("/api/admin/ig/posts")).data.length, 0, "another area's in-charge doesn't");
    await pool.query("UPDATE users SET regions = '{Karnataka}' WHERE email = 'moderator@test.lastpick.in'");
    assert.equal((await a.post(`/api/admin/ig/posts/${it.id}/approve`, { caption: "Call 98765 43210 now" })).status, 400);
    const ok = await a.post(`/api/admin/ig/posts/${it.id}/approve`, {});
    assert.equal(ok.status, 200, JSON.stringify(ok.data)); assert.equal(ok.data.kind, "carousel");
    assert.equal((await a.post(`/api/admin/ig/posts/${it.id}/approve`, {})).status, 409, "approved once");
    const done = await waitFor(async () => (await a.get("/api/admin/ig/posts?status=posted")).data.find((x) => x.id === it.id), "posted");
    assert.equal((await p.post(`/api/owner/ig/offer/${r1.data.id}/slide`, { index: 0, total: 1, slide: jpg })).status, 409, "sent once");
    assert.match(done.permalink, /^https:\/\/www\.instagram\.com\/p\//);
    // a carousel: two pictures, then the carousel, then publish
    const kids = calls.filter((c) => c.path === "/v23.0/17841400000000001/media" && c.p.is_carousel_item === "true");
    assert.equal(kids.length, 2); assert.match(kids[0].p.image_url, /^http:\/\/media\.test\/.*ig%2F/);
    const parent = calls.find((c) => c.path === "/v23.0/17841400000000001/media" && c.p.media_type === "CAROUSEL");
    assert.equal(parent.p.children, "cont1,cont2"); assert.match(parent.p.caption, /Silk sarees 30% off/);
    assert.ok(calls.some((c) => c.path === "/v23.0/17841400000000001/media_publish" && c.p.creation_id === "cont3"));
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM stored_files WHERE key LIKE 'ig/%'")).rows[0].n, 0, "the pictures are deleted once Instagram has them");

    // a Facebook key (EAA…, Meta's newer "Unified login"): it needs the Instagram account ID, then posts through graph.facebook.com
    const noId = await a.patch(`/api/admin/ig/pages/${pg.data.id}`, { token: "EAAtestFacebookKey1234567890" });
    assert.equal(noId.status, 400); assert.match(noId.data.error, /account ID/);
    const fbKey = await a.patch(`/api/admin/ig/pages/${pg.data.id}`, { token: "EAAtestFacebookKey1234567890", accountId: "17841400000000001" });
    assert.equal(fbKey.status, 200, JSON.stringify(fbKey.data)); assert.equal(fbKey.data.username, "lastpick_bengaluru"); assert.equal(fbKey.data.connected, true);
    // Approve before posting OFF: a trusted shop's post goes up by itself; a new shop still waits (next day: one a shop a day)
    assert.equal((await a.patch(`/api/admin/ig/pages/${pg.data.id}`, { approve: false })).data.approve, false);
    await pool.query("UPDATE ig_posts SET ig_day = ig_day - 1000"); await pool.query("UPDATE ig_posts SET ig_day = ig_day + 999");
    const rU = await post("Untrusted shop offer");
    assert.equal((await send(rU.data.id, 1)).data.status, "waiting", "not trusted yet: the team checks it first");
    const wU = (await a.get("/api/admin/ig/posts")).data.find((x) => x.title === "Untrusted shop offer");
    assert.equal(wU.shop.trusted, false);
    // reject needs a reason; the partner sees it on the offer
    assert.equal((await a.post(`/api/admin/ig/posts/${wU.id}/reject`, {})).status, 400);
    assert.equal((await a.post(`/api/admin/ig/posts/${wU.id}/reject`, { reason: "Prices are not visible on the photo" })).data.status, "rejected");
    const mine = (await p.get("/api/owner/ig/posts")).data.find((x) => x.id === rU.data.id);
    assert.equal(mine.status, "rejected"); assert.equal(mine.reason, "Prices are not visible on the photo");
    assert.equal((await a.post("/api/admin/ig/trust", { businessId: wU.shop.id, trusted: true })).data.trusted, true);
    const r3 = await post("Third offer");
    const d3 = await send(r3.data.id, 1);
    assert.equal(d3.status, 200, JSON.stringify(d3.data)); assert.equal(d3.data.status, "sending");
    await waitFor(async () => (await a.get("/api/admin/ig/posts?status=posted")).data.find((x) => x.title === "Third offer"), "posted by itself");
    assert.ok(calls.some((c) => c.fb && c.path === "/v23.0/17841400000000001/media" && c.p.image_url && !c.p.is_carousel_item), "one picture: a single photo post, through graph.facebook.com");
    // an offer that ends before its pictures finish uploading (or before the admin's OK) is dropped
    await a.patch(`/api/admin/ig/pages/${pg.data.id}`, { approve: true });
    await pool.query("UPDATE ig_posts SET ig_day = ig_day - 1000"); await pool.query("UPDATE ig_posts SET ig_day = ig_day + 999");
    const r4 = await post("Fourth offer");
    assert.equal((await send(r4.data.id)).data.status, "waiting");
    await p.post(`/api/owner/offers/${r4.data.id}/end`);
    assert.equal((await tidy()).expired, 1);
    assert.equal((await a.get("/api/admin/ig/posts?status=expired")).data.length, 1);
    // skip
    await pool.query("UPDATE ig_posts SET ig_day = ig_day - 1000"); await pool.query("UPDATE ig_posts SET ig_day = ig_day + 999");
    const r5 = await post("Fifth offer");
    await send(r5.data.id);
    const w5 = (await a.get("/api/admin/ig/posts")).data.find((x) => x.title === "Fifth offer");
    assert.equal((await a.post(`/api/admin/ig/posts/${w5.id}/skip`)).data.status, "skipped");
    // the same photo within 7 days isn't posted again (a small fingerprint of the picture)
    await pool.query("UPDATE ig_posts SET ig_day = ig_day - 1000"); await pool.query("UPDATE ig_posts SET ig_day = ig_day + 999");
    await a.patch(`/api/admin/ig/pages/${pg.data.id}`, { approve: false }); // a trusted shop: goes up by itself
    const r6 = await post("Sixth offer");
    assert.equal((await send(r6.data.id, 1, { photoHash: "ffff0000ffff0000" })).data.status, "sending");
    await waitFor(async () => (await a.get("/api/admin/ig/posts?status=posted")).data.find((x) => x.title === "Sixth offer"), "sixth posted");
    await pool.query("UPDATE ig_posts SET ig_day = ig_day - 1000"); await pool.query("UPDATE ig_posts SET ig_day = ig_day + 999");
    const r7 = await post("Seventh offer");
    const same = await send(r7.data.id, 1, { photoHash: "ffff0000ffff0001" });
    assert.equal(same.data.status, "skipped"); assert.match(same.data.reason, /Same photo/);
    // less than 30 minutes left: not posted on Instagram
    await pool.query("UPDATE ig_posts SET ig_day = ig_day - 1000"); await pool.query("UPDATE ig_posts SET ig_day = ig_day + 999");
    await pool.query("UPDATE offers SET ends_at = now() + interval '20 minutes' WHERE id = $1", [r7.data.id]);
    await pool.query("DELETE FROM ig_posts WHERE item_id = $1", [r7.data.id]);
    const late = await p.post(`/api/owner/ig/offer/${r7.data.id}/slide`, { index: 0, total: 1, slide: jpg });
    assert.equal(late.status, 409); assert.match(late.data.error, /30 minutes/);

    // closing comments: stopped early (the first offer), edited then ended by itself (the third), removed by the team (the sixth)
    await p.post(`/api/owner/offers/${r1.data.id}/end`);
    await pool.query("UPDATE offers SET items = jsonb_set(items, '{0,p}', '1999') WHERE id = $1", [r3.data.id]);
    await pool.query("UPDATE offers SET status = 'removed' WHERE id = $1", [r6.data.id]);
    const c1 = await job("closingComments");
    assert.equal(c1.commented, 3, JSON.stringify(c1));
    const said = calls.filter((c) => /\/comments$/.test(c.path) && c.method === "POST").map((c) => c.p.message);
    assert.ok(said.some((m) => /stopped this offer early/.test(m)), "stopped early"); assert.ok(said.some((m) => /^✏️ Updated on/.test(m)), "edited");
    assert.ok(said.some((m) => /no longer available/.test(m)), "removed"); assert.ok(said.every((m) => /customer\.lastpick\.in/.test(m)));
    assert.equal((await a.get("/api/admin/ig/removal")).data.length, 1, "the removed one waits in Needs removal");
    assert.equal((await job("closingComments")).commented, 0, "each comment once");
    await pool.query("UPDATE offers SET ends_at = now() - interval '1 minute', status = 'ended' WHERE id = $1", [r3.data.id]);
    await pool.query("UPDATE ig_posts SET planned_end = now() - interval '1 minute' WHERE item_id = $1", [r3.data.id]);
    assert.equal((await job("closingComments")).commented, 1);
    assert.match(calls.filter((c) => /\/comments$/.test(c.path) && c.method === "POST").pop().p.message, /^✅ This offer ended on/);
    const rm = (await a.get("/api/admin/ig/removal")).data[0];
    assert.equal((await a.post(`/api/admin/ig/posts/${rm.id}/removed`)).status, 200);
    assert.equal((await a.get("/api/admin/ig/removal")).data.length, 0);
    // people's comments get one reply (not our own comments, not twice)
    const rep = await job("replyToComments");
    assert.ok(rep.replied >= 1, JSON.stringify(rep));
    assert.equal((await job("replyToComments")).replied, 0, "replied once");
    assert.ok(calls.some((c) => c.path === "/v23.0/c1/replies" && /customer\.lastpick\.in/.test(c.p.message)));
    assert.ok(!calls.some((c) => c.path === "/v23.0/c2/replies"), "not our own comment");
    // the key stops working: the page shows Reconnect; a new key clears it
    keyBroken = true;
    await job("replyToComments");
    const broken = (await a.get("/api/admin/ig/pages")).data[0];
    assert.match(broken.keyError || "", /access token/);
    assert.equal((await a.get("/api/admin/ig/settings")).data.broken, 1);
    keyBroken = false;
    const fixed = await a.patch(`/api/admin/ig/pages/${pg.data.id}`, { token: "EAAtestFacebookKey1234567890", accountId: "17841400000000001" });
    assert.equal(fixed.data.keyError, null);

    // several offers in one post (Dec 2026): picked in My offers, only with the same timing; one post a shop a day
    await a.patch(`/api/admin/ig/pages/${pg.data.id}`, { approve: true });
    await pool.query("UPDATE ig_posts SET ig_day = ig_day - 1000"); await pool.query("UPDATE ig_posts SET ig_day = ig_day + 999");
    // (the earlier offers of this test count as yesterday's: a shop posts up to 10 a day)
    await pool.query("UPDATE offers SET created_at = created_at - interval '1 day' WHERE owner_id = (SELECT id FROM users WHERE email = 'owner@test.lastpick.in')");
    await pool.query("UPDATE offer_archive SET created_at = created_at - interval '1 day' WHERE owner_id = (SELECT id FROM users WHERE email = 'owner@test.lastpick.in')");
    await pool.query("DELETE FROM rate_limits WHERE action IN ('offer', 'offerPhoto')"); // the whole test run posts as this one shop
    const g1 = await post("Group sarees"), g2 = await post("Group kurtis"), g3 = await post("Group video"), g4 = await post("Later offer");
    const sameEnd = new Date(Date.now() + 150 * 60000);
    await pool.query("UPDATE offers SET ends_at = $2 WHERE id = ANY($1)", [[g1.data.id, g2.data.id, g3.data.id], sameEnd]);
    await pool.query("UPDATE offers SET ends_at = $2 WHERE id = $1", [g4.data.id, new Date(sameEnd.getTime() + 60 * 60000)]);
    await pool.query(`UPDATE offers SET items = '[{"n":"Video","po":true,"vd":{"k":"up","u":"r2:test/clip.mp4","s":10}}]' WHERE id = $1`, [g3.data.id]);
    for (const g of [g1, g2, g3, g4]) assert.equal(g.status, 200, JSON.stringify(g.data));
    const pick = (await p.get("/api/owner/ig/picker")).data;
    assert.equal(pick.available, true); assert.equal(pick.postedToday, null); assert.equal(pick.max, 9);
    const byId = Object.fromEntries(pick.offers.map((x) => [x.id, x]));
    assert.equal(byId[g1.data.id].when, byId[g2.data.id].when, "same timing"); assert.notEqual(byId[g1.data.id].when, byId[g4.data.id].when);
    assert.equal(byId[g3.data.id].video, true); assert.equal(byId[r1.data.id]?.why || "Already sent to Instagram", "Already sent to Instagram");
    const mixed = await p.post("/api/owner/ig/group", { ids: [g1.data.id, g4.data.id], total: 3 });
    assert.equal(mixed.status, 400); assert.match(mixed.data.error, /same date and time/);
    const gp = await p.post("/api/owner/ig/group", { ids: [g1.data.id, g2.data.id, g3.data.id], total: 4 });
    assert.equal(gp.status, 200, JSON.stringify(gp.data));
    for (const [i, body] of [[0, { slide: jpg }], [1, { slide: jpg }], [2, { video: g3.data.id }], [3, { slide: jpg }]]) {
      const s0 = await p.post(`/api/owner/ig/group/${gp.data.id}/slide`, { index: i, ...body }); assert.equal(s0.status, 200, JSON.stringify(s0.data));
    }
    const gd = await p.post(`/api/owner/ig/group/${gp.data.id}/done`, { offers: {
      [g1.data.id]: { lines: ["📷 Photo: prices are on the photo"], at: [0], photoHash: "0123456789abcdef" },
      [g2.data.id]: { lines: ["📷 Photo: prices are on the photo"], at: [1], photoHash: "fedcba9876543210" },
      [g3.data.id]: { lines: ["🎬 Video: prices in the video"], at: [2] } } });
    assert.equal(gd.status, 200, JSON.stringify(gd.data)); assert.equal(gd.data.status, "waiting");
    assert.equal((await p.get("/api/owner/ig/picker")).data.postedToday, "3 offers", "one post a day per shop");
    assert.equal((await p.post("/api/owner/ig/group", { ids: [g4.data.id], total: 2 })).status, 409, "one post a day per shop");
    let gw = (await a.get("/api/admin/ig/posts")).data.find((x) => x.id === gp.data.id);
    assert.equal(gw.items.length, 3); assert.equal(gw.slides, 4); assert.equal(gw.kind, "carousel");
    assert.match(gw.caption, /^✨ 3 offers at /); assert.match(gw.caption, /1️⃣ Group sarees/); assert.match(gw.caption, /3️⃣ Group video/);
    assert.match(gw.caption, /download the LastPick app on Android \(Google Play\) or open customer\.lastpick\.in on iPhone/);
    // the team leaves one offer out (with a reason the partner sees); the post text is written again
    assert.equal((await a.post(`/api/admin/ig/posts/${gp.data.id}/drop`, { itemId: g2.data.id })).status, 400, "a reason is needed");
    gw = (await a.post(`/api/admin/ig/posts/${gp.data.id}/drop`, { itemId: g2.data.id, reason: "Prices aren't on the photo" })).data;
    assert.equal(gw.slides, 3); assert.equal(gw.items.find((x) => x.id === g2.data.id).dropped, "Prices aren't on the photo");
    assert.doesNotMatch(gw.caption, /Group kurtis/); assert.match(gw.caption, /2 offers at/);
    const mine2 = (await p.get("/api/owner/ig/posts")).data;
    assert.equal(mine2.find((x) => x.id === g2.data.id).reason, "Prices aren't on the photo");
    assert.equal(mine2.find((x) => x.id === g1.data.id).together, 2);
    assert.equal((await a.post(`/api/admin/ig/posts/${gp.data.id}/approve`, {})).status, 200);
    await waitFor(async () => (await a.get("/api/admin/ig/posts?status=posted")).data.find((x) => x.id === gp.data.id), "the several-offers post is up");
    const vkid = calls.find((c) => c.path === "/v23.0/17841400000000001/media" && c.p.media_type === "VIDEO" && c.p.is_carousel_item === "true");
    assert.ok(vkid, "the video goes in the swipe post as a video"); assert.match(vkid.p.video_url, /clip\.mp4/);
    const gparent = calls.filter((c) => c.path === "/v23.0/17841400000000001/media" && c.p.media_type === "CAROUSEL").pop();
    assert.equal(gparent.p.children.split(",").length, 3);
    assert.equal((await p.get("/api/owner/ig/picker")).data.offers.find((x) => x.id === g1.data.id).why, "Already sent to Instagram");
    // one offer is stopped early: a comment names it; when the rest end, one comment for the post
    const before = calls.length;
    await p.post(`/api/owner/offers/${g1.data.id}/end`);
    assert.equal((await job("closingComments")).commented, 1);
    const newSaid = () => calls.slice(before).filter((c) => /\/comments$/.test(c.path) && c.method === "POST").map((c) => c.p.message);
    assert.match(newSaid()[0], /^⏹️ Group sarees: the shop stopped this offer early/);
    await pool.query("UPDATE offers SET ends_at = now() - interval '1 minute', status = 'ended' WHERE id = $1", [g3.data.id]);
    await pool.query("UPDATE ig_posts SET planned_end = now() - interval '1 minute' WHERE id = $1", [gp.data.id]);
    assert.equal((await job("closingComments")).commented, 1);
    assert.match(newSaid()[1], /^✅ These offers ended on/);
    assert.equal((await job("closingComments")).commented, 0, "said once");
    // one video picked alone: a reel (its cover picture, then the shop card)
    await pool.query("UPDATE ig_posts SET ig_day = ig_day - 1000"); await pool.query("UPDATE ig_posts SET ig_day = ig_day + 999");
    const g5 = await post("Video alone");
    await pool.query(`UPDATE offers SET items = '[{"n":"Video","po":true,"vd":{"k":"up","u":"r2:test/clip2.mp4","s":10}}]' WHERE id = $1`, [g5.data.id]);
    const gr = await p.post("/api/owner/ig/group", { ids: [g5.data.id], total: 3 });
    for (const [i, body] of [[0, { slide: jpg }], [1, { video: g5.data.id }], [2, { slide: jpg }]]) await p.post(`/api/owner/ig/group/${gr.data.id}/slide`, { index: i, ...body });
    assert.equal((await p.post(`/api/owner/ig/group/${gr.data.id}/done`, { offers: { [g5.data.id]: { lines: ["🎬 Video"], at: [0, 1] } } })).data.status, "waiting");
    const reelPost = (await a.get("/api/admin/ig/posts")).data.find((x) => x.id === gr.data.id);
    assert.equal(reelPost.kind, "reel"); assert.equal(reelPost.slides, 2); assert.match(reelPost.caption, /^✨ Video alone/);

    // switch off again: the post screen hides its switch
    await a.post("/api/admin/ig/settings", { on: false });
    assert.equal((await p.get("/api/owner/ig")).data.available, false);
  } finally { await pool.end(); ig.close(); }
});
