// Online payments with Razorpay: pay once for a pack of days. No auto-renewal; the person pays again to renew.
//   Customer app: Customer Pass ₹29 / 5 days, ₹59 / 15 days or ₹99 / 30 days.
//   Partner app (verified businesses only): Business Pro ₹119 / 5 days, ₹299 / 15 days or ₹499 / 30 days.
//   Any pack, any number of times (packs: PAY_PACKS in revenue.js).
// Flow: the app asks for an order (POST /api/payments/order) → opens Razorpay Checkout → sends Razorpay's reply to
// POST /api/payments/verify, which checks the signature and extends the plan. If the app never gets that reply (closed
// tab, lost network), POST /api/payments/check asks Razorpay whether the order was paid. Each order counts only once.
import { customersFree } from "../plans.js";
import { Buffer } from "node:buffer";
import crypto from "node:crypto";
import { needUser } from "../auth.js";
import { RAZORPAY_API_BASE, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, SERVICE } from "../config.js";
import { one, q, tx } from "../db.js";
import { log } from "../log.js";
import { notify, PLAN_NAMES } from "../notify.js";
import { limit } from "../ratelimit.js";
import { addPlanDays, audit, mapSub } from "../shared.js";
import { bad, denied, needUuid, notFound, precondition, str } from "../util.js";
import { RENTAL_PACKS, activateListing } from "./rentals.js";
import { clearCache } from "../cache.js";
import { PAY_PACKS, loadPacks, packsFor, rentalPacks } from "./revenue.js";
import { playBillingOn } from "../settings.js";
import { GOOGLE_PRODUCTS, accountTag, consumePurchase, getPurchase, googlePlayOn, productFor } from "../googleplay.js";

export const paymentsOn = () => !!(RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET);
const MONTHS = 1; // kept in the months column for reports; the real length is "days"

async function razorpay(method, path, body) {
  const r = await fetch(`${RAZORPAY_API_BASE}/v1${path}`, {
    method,
    headers: { Authorization: "Basic " + Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString("base64"), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) {
    log.error("razorpay failed", { path, status: r.status, body: text.slice(0, 300) });
    throw precondition("The payment service is not answering. Please try again in a minute.");
  }
  return JSON.parse(text);
}

// The plan this app sells: customers buy the Customer Pass, partners buy Business Pro.
async function planFor(ctx) {
  const plan = ctx.body.plan;
  if (plan === "rental") { if (SERVICE !== "all" && SERVICE !== "partner") throw denied("This can't be bought in this app"); return plan; }
  if (plan !== "customer" && plan !== "owner") throw bad("Unknown plan");
  if (plan === "customer" && (await customersFree())) throw bad("LastPick is free for customers. There's nothing to pay.");
  if (SERVICE !== "all" && plan !== (SERVICE === "partner" ? "owner" : "customer")) throw denied("This plan can't be bought in this app");
  return plan;
}

const sigOk = (orderId, paymentId, signature) => {
  const want = crypto.createHmac("sha256", RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest("hex");
  const got = String(signature || "");
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
};

// Marks the order paid and adds 30 days to the plan. Runs once per order, however often it is called.
async function fulfil(order, paymentId) {
  const done = await tx(async (c) => {
    const r = await c.query("UPDATE payments SET status = 'paid', payment_id = $2, paid_at = now() WHERE order_id = $1 AND status = 'created' RETURNING *", [order.order_id, paymentId]);
    if (!r.rows.length) return false; // already counted
    const p = r.rows[0];
    // Google test purchases (license testers) switch the plan on but count as ₹0 in sales
    await c.query("INSERT INTO plan_sales (user_id, plan, months, amount, source) VALUES ($1, $2, $3, $4, 'gateway')", [p.user_id, p.plan, p.months, p.test ? 0 : p.amount]);
    if (p.plan === "rental") await activateListing((sql, params) => c.query(sql, params), p.listing_id, p.days);
    else await addPlanDays((sql, params) => c.query(sql, params), { userId: p.user_id, plan: p.plan, days: p.days, provider: p.provider || "razorpay", paymentId, months: p.months });
    return p;
  });
  if (done && done.plan === "rental") { audit("rental_paid", done.user_id, { listingId: done.listing_id, amount: done.amount, orderId: done.order_id, paymentId }); clearCache("rentals:"); return true; }
  if (done) {
    audit("plan_paid", done.user_id, { plan: done.plan, amount: done.amount, orderId: done.order_id, paymentId });
    const s = await one("SELECT current_period_end FROM subscriptions WHERE user_id = $1 AND plan = $2", [done.user_id, done.plan]);
    await notify(done.user_id, "plan_active", { planName: PLAN_NAMES[done.plan], months: done.months, days: done.days, amount: done.amount, until: s?.current_period_end });
  }
  return !!done;
}

async function mySub(uid, plan) {
  return mapSub(await one("SELECT * FROM subscriptions WHERE user_id = $1 AND plan = $2", [uid, plan])) || null;
}

async function myOrder(ctx) {
  const u = needUser(ctx);
  const orderId = str(ctx.body.orderId, 60);
  const order = orderId && (await one("SELECT * FROM payments WHERE order_id = $1", [orderId]));
  if (!order || order.user_id !== u.id) throw notFound("Payment not found");
  return { u, order };
}

// a 15- or 30-day rental listing (paid per listing; the listing goes live when the payment is confirmed)
async function rentalOrder(ctx, u) {
  const listingId = needUuid(ctx.body.listingId, "listing");
  const l = await one("SELECT id, owner_id, kind, type, status, media_deleted_at FROM rental_listings WHERE id = $1", [listingId]);
  if (!l || l.owner_id !== u.id) throw notFound("Listing not found");
  if (l.media_deleted_at || l.status === "removed") throw precondition("Post this listing again.");
  await loadPacks();
  const pack = rentalPacks().find((x) => x.days === Number(ctx.body.days));
  if (!pack) throw bad("Pick 15 or 30 days");
  await limit(u.id, "payOrder", 20, 3600);
  const ord = await razorpay("POST", "/orders", {
    amount: pack.price * 100, currency: "INR", receipt: `rental-${pack.days}d-${Date.now()}`.slice(0, 40),
    notes: { user_id: u.id, plan: "rental", listing_id: l.id, days: String(pack.days), app: "lastpick" },
  });
  await q("INSERT INTO payments (user_id, plan, months, days, amount, order_id, listing_id) VALUES ($1, 'rental', 1, $2, $3, $4, $5)", [u.id, pack.days, pack.price, ord.id, l.id]);
  const me = await one("SELECT name, email, phone FROM users WHERE id = $1", [u.id]);
  return {
    keyId: RAZORPAY_KEY_ID, orderId: ord.id, amount: pack.price * 100, currency: "INR",
    name: "LastPick", description: `${l.type} listing · ${pack.days} days`, days: pack.days,
    prefill: { name: me?.name || "", email: me?.email || "", contact: me?.phone || "" },
  };
}

// Checks before selling a pack (same rules for Razorpay and Google Play): returns { plan, days, price, listingId }
async function checkPack(ctx, u) {
  const plan = await planFor(ctx);
  const days = Number(ctx.body.days ?? 30);
  if (plan === "rental") {
    const listingId = needUuid(ctx.body.listingId, "listing");
    const l = await one("SELECT id, owner_id, status, media_deleted_at FROM rental_listings WHERE id = $1", [listingId]);
    if (!l || l.owner_id !== u.id) throw notFound("Listing not found");
    if (l.media_deleted_at || l.status === "removed") throw precondition("Post this listing again.");
    await loadPacks();
    const pack = rentalPacks().find((x) => x.days === days);
    if (!pack) throw bad("Pick 15 or 30 days");
    return { plan, days, price: pack.price, listingId };
  }
  let category = null;
  if (plan === "owner") {
    const b = await one("SELECT status, category FROM businesses WHERE id = $1", [u.id]);
    if (!b) throw precondition("Register your business first.");
    if (b.status !== "verified") throw precondition("You can buy Business Pro once we verify your business.");
    category = b.category;
  }
  await loadPacks();
  const packs = packsFor(plan, category);
  const pack = packs.find((x) => x.days === days);
  if (!pack) throw bad(`Pick one of: ${packs.map((x) => `${x.days} days`).join(", ")}`);
  const run = await one("SELECT pack_days FROM subscriptions WHERE user_id = $1 AND plan = $2 AND status IN ('active', 'cancelled') AND current_period_end > now()", [u.id, plan]);
  if (run?.pack_days && run.pack_days !== days) throw precondition(`Your ${run.pack_days}-day plan is running. Top up with ${run.pack_days} more days, or pick another pack after it ends.`);
  return { plan, days, price: pack.price, listingId: null, kind: category === "bus" ? category : null }; // other discounts: Business Pro
}
const result = async (u, plan) => ({ paid: true, subscription: plan === "rental" ? null : await mySub(u.id, plan) });

export function paymentRoutes(r) {
  // ---------- Google Play (partner app on Android) ----------
  // 1. before opening Google's payment sheet: same checks as the website, and a reference for this purchase
  r.post("/api/payments/google/start", async (ctx) => {
    const u = needUser(ctx);
    if (!googlePlayOn() || !(await playBillingOn())) throw precondition("Payments in the app aren't switched on yet. Please try again later.");
    const k = await checkPack(ctx, u);
    const productId = productFor(k.plan, k.days, k.kind);
    if (!productId) throw bad("This pack can't be bought in the app");
    await limit(u.id, "payOrder", 20, 3600);
    const ref = "gp_" + crypto.randomUUID().replace(/-/g, "");
    await q("INSERT INTO payments (user_id, plan, months, days, amount, order_id, listing_id, provider) VALUES ($1, $2, $3, $4, $5, $6, $7, 'google')",
      [u.id, k.plan, MONTHS, k.days, k.price, ref, k.listingId]);
    return { ref, productId, accountId: accountTag(u.id) };
  }, { limit: "write" });

  // 2. after Google says paid (or when the app finds an unfinished purchase): check it with Google, then switch on
  r.post("/api/payments/google/confirm", async (ctx) => {
    const u = needUser(ctx);
    const productId = str(ctx.body.productId, 60);
    const purchaseToken = str(ctx.body.purchaseToken, 1000);
    if (!GOOGLE_PRODUCTS[productId] || purchaseToken.length < 10) throw bad("Unknown purchase");
    await limit(u.id, "payConfirm", 60, 3600);
    const seen = await one("SELECT * FROM payments WHERE purchase_token = $1", [purchaseToken]);
    if (seen) {
      if (seen.user_id !== u.id) throw denied("This purchase belongs to another account");
      if (seen.status === "paid") { await consumePurchase(productId, purchaseToken); return result(u, seen.plan); }
    }
    const g = await getPurchase(productId, purchaseToken);
    if (!g) throw bad("Google Play doesn't know this purchase. If money was taken, contact support with the Google order number.");
    if (g.obfuscatedExternalAccountId !== accountTag(u.id)) { log.warn("google purchase other account", { userId: u.id, productId }); throw denied("This purchase belongs to another account"); }
    if (g.purchaseState === 2) return { paid: false, pending: true }; // e.g. paying by cash or UPI collect: finishes later
    if (g.purchaseState !== 0) throw bad("This payment was cancelled. No plan was added.");
    const ref = str(g.obfuscatedExternalProfileId || ctx.body.ref, 60);
    const order = seen || (ref && await one("SELECT * FROM payments WHERE order_id = $1 AND provider = 'google'", [ref]));
    if (!order || order.user_id !== u.id) throw notFound("Payment not found. Please contact support with the Google order number.");
    const want = GOOGLE_PRODUCTS[productId];
    if (order.plan !== want.plan || order.days !== want.days) throw bad("This purchase is for a different pack");
    // bus agencies and local-ads partners have their own products and prices: the product bought must match the shop's category
    if (want.plan === "owner") {
      const b = await one("SELECT category FROM businesses WHERE id = $1", [u.id]);
      const kind = b?.category === "bus" ? b.category : null; // other discounts (ads) buy Business Pro products
      if ((want.kind || null) !== kind) { log.warn("google purchase wrong kind", { userId: u.id, productId }); throw bad("This purchase is for a different pack"); }
    }
    if (order.status !== "paid") {
      await q("UPDATE payments SET purchase_token = $2, test = $3 WHERE id = $1 AND purchase_token IS NULL", [order.id, purchaseToken, g.purchaseType === 0]);
      await fulfil({ order_id: order.order_id }, g.orderId || purchaseToken.slice(0, 60));
    }
    await consumePurchase(productId, purchaseToken);
    return result(u, order.plan);
  }, { limit: "write" });


  // 1. create a Razorpay order for a pack of days (body: plan, days; days defaults to 30)
  r.post("/api/payments/order", async (ctx) => {
    const u = needUser(ctx);
    if (!paymentsOn()) throw precondition("Online payment is not set up yet. Please contact support.");
    const plan = await planFor(ctx);
    if (plan === "rental") return rentalOrder(ctx, u);
    let category = null;
    if (plan === "owner") {
      const b = await one("SELECT status, category FROM businesses WHERE id = $1", [u.id]);
      if (!b) throw precondition("Register your business first.");
      if (b.status !== "verified") throw precondition("You can buy Business Pro once we verify your business.");
      category = b.category;
    }
    await limit(u.id, "payOrder", 20, 3600);
    const days = Number(ctx.body.days ?? 30);
    await loadPacks();
    const packs = packsFor(plan, category);
    const pack = packs.find((x) => x.days === days);
    if (!pack) throw bad(`Pick one of: ${packs.map((x) => `${x.days} days`).join(", ")}`);
    // one pack at a time: while a plan runs, only a top-up with the same pack (5, 15 or 30 days) is open
    const run = await one("SELECT pack_days FROM subscriptions WHERE user_id = $1 AND plan = $2 AND status IN ('active', 'cancelled') AND current_period_end > now()", [u.id, plan]);
    if (run?.pack_days && run.pack_days !== days) throw precondition(`Your ${run.pack_days}-day plan is running. Top up with ${run.pack_days} more days, or pick another pack after it ends.`);
    const amount = pack.price;
    const ord = await razorpay("POST", "/orders", {
      amount: amount * 100, currency: "INR", receipt: `${plan}-${days}d-${Date.now()}`.slice(0, 40),
      notes: { user_id: u.id, plan, days: String(days), app: "lastpick" },
    });
    await q("INSERT INTO payments (user_id, plan, months, days, amount, order_id) VALUES ($1, $2, $3, $4, $5, $6)", [u.id, plan, MONTHS, days, amount, ord.id]);
    const me = await one("SELECT name, email, phone FROM users WHERE id = $1", [u.id]);
    return {
      keyId: RAZORPAY_KEY_ID, orderId: ord.id, amount: amount * 100, currency: "INR",
      name: "LastPick", description: `${PLAN_NAMES[plan]} · ${days} days`, days,
      prefill: { name: me?.name || "", email: me?.email || "", contact: me?.phone || "" },
    };
  });

  // 2. the app sends Razorpay's reply: check the signature, then add 30 days
  r.post("/api/payments/verify", async (ctx) => {
    const { u, order } = await myOrder(ctx);
    const paymentId = str(ctx.body.paymentId, 60);
    if (!paymentId || !sigOk(order.order_id, paymentId, ctx.body.signature)) {
      log.warn("payment bad signature", { userId: u.id, orderId: order.order_id });
      throw bad("We couldn't confirm this payment. If money was taken, it will be checked automatically; or contact support.");
    }
    await fulfil(order, paymentId);
    return { paid: true, subscription: order.plan === "rental" ? null : await mySub(u.id, order.plan) };
  });

  // 3. no reply from the app (tab closed etc.): ask Razorpay whether the order was paid
  r.post("/api/payments/check", async (ctx) => {
    const { u, order } = await myOrder(ctx);
    if (order.status === "paid") return { paid: true, subscription: order.plan === "rental" ? null : await mySub(u.id, order.plan) };
    const list = await razorpay("GET", `/orders/${encodeURIComponent(order.order_id)}/payments`);
    const ok = (list.items || []).find((p) => p.status === "captured" || p.status === "authorized");
    if (!ok) return { paid: false };
    await fulfil(order, ok.id);
    return { paid: true, subscription: order.plan === "rental" ? null : await mySub(u.id, order.plan) };
  });
}
