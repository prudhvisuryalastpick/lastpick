// Login (test accounts for now), profile, plans, consent, privacy rights and complaints. Served by every server.
import { loadPacks, packGroups } from "./revenue.js";
import { Buffer } from "node:buffer";
import { categoriesOff, customerLoginOn, googleClientId, mapsOn, myPhotosOn, offerVideosOn, partnerAppSignupOn, playBillingOn, singleDeviceOn } from "../settings.js";
import { notify } from "../notify.js";
import crypto from "node:crypto";
import { checkPassword, deviceKey, hashPassword, issueToken, needUser } from "../auth.js";
import { MAIL_FROM, SERVICE, SIGNUP, SMS_SENDER, WA_BUSINESS_NUMBER, WA_DAILY_CAP, WA_LOGIN, WA_VERIFY, WA_WEBHOOK_TOKEN } from "../config.js";
import { mailProvider, sendEmail, sendSms } from "../mail.js";
import { appUrl, inboundLink, inboundOn, inboundText, replyText, sendWhatsAppCode, webhookSignatureOk, whatsappOn } from "../whatsapp.js";
// WhatsApp login is kept but only used when WA_LOGIN=on (and the WhatsApp keys are set)
// while "send us the code on WhatsApp" is on, WhatsApp is used ONLY to verify mobile numbers (no WhatsApp login, no updates)
const waLogin = () => WA_LOGIN && whatsappOn() && !inboundOn();
// how the mobile number is checked at sign-up: a WhatsApp code (WA_VERIFY=on), or not at all
const phoneChannel = () => (WA_VERIFY && (inboundOn() || whatsappOn()) ? "whatsapp" : "");
// "reply": the customer sends the code to our WhatsApp number (works without Meta's template approval); "send": we send it
const phoneMode = () => (phoneChannel() === "whatsapp" && inboundOn() ? "reply" : phoneChannel() ? "send" : "");
const PHOTO_MAX = 1_400_000; // data URL characters (~1 MB); the apps shrink photos to about 200 KB first
import { many, one, q, tx } from "../db.js";
import { log } from "../log.js";
import { freeMode, customersFree } from "../plans.js";
import { maintenanceNow } from "../maintenance.js";
import { noticesNow, releaseUploaded } from "../notices.js";
import { servedStatesNow } from "./partner.js";
import { resolveMapLink } from "../maplink.js";
import { GOOGLE_TOKENINFO_URL, RELEASE_TOKEN } from "../config.js";
import { paymentsOn } from "./payments.js";
import { googlePlayOn } from "../googleplay.js";
import { enqueue } from "../queue.js";
import { limit, overLimit } from "../ratelimit.js";
import { audit, mapSub } from "../shared.js";
import { getSetting } from "../settings.js";
import { categoryPhotoUrls, offerPhotoUrls, deleteFile, fileUrl, newKey, saveFile } from "../storage.js";
import {
  ALWAYS_OPEN, BUSINESS_HOURS, CONSENT_ACCEPTED, CONSENT_VERSION, GRIEVANCE_TYPES, TRIAL_DAYS, bad, isNight, tooMany, denied, indianPhone, maskEmail, maskPhone, mobileProblem, ms, normEmail, notFound, precondition, str, validEmail, isDataImage,
} from "../util.js";

const isStaff = (u) => u && ["admin", "moderator", "support"].includes(u.role);
// "Android phone", "iPhone", "Windows computer"… shown to the user, never the full user-agent
function deviceName(ua = "") {
  const os = /Android/i.test(ua) ? "Android phone" : /iPhone|iPad/i.test(ua) ? "iPhone" : /Windows/i.test(ua) ? "Windows computer"
    : /Macintosh/i.test(ua) ? "Mac" : /Linux/i.test(ua) ? "Linux computer" : "device";
  const app = deviceKind(ua) === "app" ? "app" : "browser";
  return `${os} (${app})`;
}
// the Android apps (their WebView says "wv)" or LastPick) or a browser: each has its own one-device counter
const deviceKind = (ua = "") => (/LastPick|wv\)/i.test(ua) ? "app" : "web");

async function profile(id) {
  const u = await one("SELECT * FROM users WHERE id = $1", [id]);
  if (!u) throw notFound("Account not found");
  return {
    id: u.id, name: u.name, phone: u.phone, email: u.email || "", role: u.role, regions: u.regions || [], areaCities: u.area_cities || [], areaPincodes: u.area_pincodes || [],
    trialEndsAt: ms(u.trial_ends_at), consentVersion: u.consent?.version || null, partnerConsentVersion: u.partner_consent?.version || null,
    phoneVerified: !!u.phone_verified_at, emailVerified: !!u.email, whatsappOptIn: !!u.whatsapp_optin_at, phoneCheck: phoneChannel(), phoneMode: phoneMode(), needsProfile: !u.name, lastLoginAt: ms(u.last_login_at), lastLoginDevice: u.last_login_device || "",
    hasPhoto: !!(await one("SELECT 1 FROM user_photos WHERE user_id = $1", [id])),
  };
}

// Records an acceptance of the Terms. The person must have scrolled through the whole document (readFull), and the
// exact text they saw is stored (once per text, by its SHA-256 fingerprint) with time, device and network address.
async function recordConsent(client, uid, body, userAgent, ip = "") {
  const kind = body?.kind === "partner" ? "partner" : "user";
  if (!CONSENT_ACCEPTED.includes(body?.version)) throw precondition("Please update the app to see the latest Terms and Conditions");
  const version = body.version;
  if (kind === "user" && body?.adult !== true) throw bad("You must be 18 or older to use LastPick");
  if (body?.readFull !== true) throw bad("Please read the whole Terms and Conditions (scroll to the end) before agreeing");
  const text = typeof body?.docText === "string" ? body.docText : "";
  if (!text || text.length > 200000 || !text.includes(`Version ${version}`)) throw bad("Please update the app to see the latest Terms and Conditions");
  const hash = crypto.createHash("sha256").update(text, "utf8").digest("hex");
  if (body?.docHash && body.docHash !== hash) throw bad("The Terms didn't arrive complete. Please try again.");
  const items = Array.isArray(body?.items) ? body.items.map((x) => str(x, 60)).filter(Boolean).slice(0, 10) : [];
  await client.query("INSERT INTO consent_documents (hash, version, text) VALUES ($1, $2, $3) ON CONFLICT (hash) DO NOTHING", [hash, version, text]);
  await client.query("INSERT INTO consent_log (user_id, kind, version, items, user_agent, doc_hash, read_full, ip) VALUES ($1, $2, $3, $4, $5, $6, true, $7)",
    [uid, kind, version, items, userAgent, hash, String(ip || "").slice(0, 64)]);
  await client.query(`UPDATE users SET ${kind === "partner" ? "partner_consent" : "consent"} = $2, updated_at = now() WHERE id = $1`,
    [uid, { version, at: new Date().toISOString() }]);
}

// A new login. One device at a time: this login signs out every other device.
// Admins can let customers stay logged in on several devices (partner and admin logins stay one device).
async function startSession(u, userAgent, how) {
  // Support Desk accounts (created by a super admin) work only at support.lastpick.in, never in the customer or partner apps
  if (u.role === "support" && SERVICE !== "admin") throw denied("This is a Support Desk account. Log in at support.lastpick.in");
  const oneDevice = SERVICE !== "customer" || await singleDeviceOn();
  const device = deviceName(userAgent);
  const kind = deviceKind(userAgent);
  // one phone app + one browser per app: bump only that counter (the other app on the same phone, and the website in a
  // browser, stay logged in)
  const fresh = await one(`UPDATE users SET device_versions = jsonb_set(coalesce(device_versions, '{}'::jsonb), ARRAY[$4::text],
                             to_jsonb(coalesce((device_versions->>$4)::int, 0) + $3)),
                           last_login_at = now(), last_login_device = $2
                           WHERE id = $1 RETURNING id, token_version, device_versions`, [u.id, device, oneDevice ? 1 : 0, deviceKey(kind)]);
  audit("login", u.id, { service: SERVICE, device, how });
  return issueToken(fresh, kind);
}

export function accountRoutes(r) {
  // ---------- login ----------
  // Log in with e-mail OR mobile number, plus password (same account in the customer and partner apps).
  r.post("/api/auth/login", async ({ body, ip, userAgent }) => {
    const id = String(body.login ?? body.email ?? "").trim();
    const byEmail = id.includes("@");
    const email = byEmail ? normEmail(id) : "";
    const phone = byEmail ? "" : indianPhone(id);
    const wrong = "Wrong e-mail / mobile number or password";
    if ((byEmail ? !validEmail(email) : !phone) || typeof body.password !== "string") throw bad(wrong);
    const key = byEmail ? "email:" + email : "phone:" + phone;
    // only wrong passwords count: 10 per account or 30 per network in 15 minutes, then a 15-minute lockout
    const busy = "Too many wrong attempts. Try again in 15 minutes";
    if ((await overLimit(key, "loginFail", 10, 900)) || (await overLimit("ip:" + ip, "loginFail", 30, 900))) throw tooMany(busy);
    const u = byEmail
      ? await one("SELECT id, email, role, password_hash, token_version FROM users WHERE lower(email) = $1", [email])
      : await one("SELECT id, email, role, password_hash, token_version FROM users WHERE phone = $1 ORDER BY created_at LIMIT 1", [phone]);
    const ok = await checkPassword(body.password, u?.password_hash);
    if (!u || !ok) {
      await limit(key, "loginFail", 10, 900, busy);
      await limit("ip:" + ip, "loginFail", 30, 900, busy);
      throw bad(wrong);
    }
    // the admin server lets only admins and moderators in
    if (SERVICE === "admin" && !isStaff(u)) throw denied("This account has no admin access");
    return { token: await startSession(u, userAgent, "password"), user: { id: u.id, email: u.email } };
  }, { limit: "auth" });

  // ---------- Sign in with Google (31 Dec 2026): customers, one tap, no password ----------
  // The app gets a sign-in token from Google's button; Google itself checks it here. The same Google account always
  // opens the same LastPick account; an existing account with that (Google-verified) e-mail is joined to it.
  r.post("/api/auth/google", async ({ body, ip, userAgent }) => {
    // customers and partners (31 Dec 2026); a partner who signs up with Google is asked for the shop's number next
    if (SERVICE === "admin") throw denied("Use your e-mail or mobile number and password here");
    const clientId = await googleClientId();
    if (!clientId) throw precondition("Google sign-in isn't set up yet. Please use your e-mail.");
    const credential = String(body.credential || "");
    if (credential.length < 20 || credential.length > 4096) throw bad("Google sign-in didn't work. Please try again.");
    await limit("ip:" + ip, "googleLogin", 30, 900);
    let g = null;
    try {
      const res = await fetch(`${GOOGLE_TOKENINFO_URL}?id_token=${encodeURIComponent(credential)}`, { signal: AbortSignal.timeout(8000) });
      g = res.ok ? await res.json() : null;
    } catch { throw precondition("Couldn't reach Google. Please try again."); }
    const now = Date.now() / 1000;
    if (!g || g.aud !== clientId || !["accounts.google.com", "https://accounts.google.com"].includes(g.iss) || !(Number(g.exp) > now)
      || !g.sub || !(g.email_verified === true || g.email_verified === "true") || !validEmail(normEmail(g.email))) throw bad("Google sign-in didn't work. Please try again.");
    const email = normEmail(g.email), sub = String(g.sub), name = str(g.name || email.split("@")[0], 80);
    const cols = "id, email, role, token_version, device_versions";
    let u = await one(`SELECT ${cols} FROM users WHERE google_sub = $1`, [sub]);
    let isNew = false;
    if (!u) {
      u = await tx(async (c) => {
        const known = (await c.query(`UPDATE users SET google_sub = $2 WHERE lower(email) = $1 AND google_sub IS NULL RETURNING ${cols}`, [email, sub])).rows[0];
        if (known) return known;
        if (SIGNUP === "closed") throw denied("Sign-up opens soon. Please use a test account.");
        const { rows } = await c.query(`INSERT INTO users (email, name, phone, google_sub, trial_ends_at) VALUES ($1, $2, '', $3, now() + make_interval(days => $4)) RETURNING ${cols}`, [email, name, sub, TRIAL_DAYS]);
        if (body.consent) await recordConsent(c, rows[0].id, { kind: "user", version: CONSENT_VERSION, ...body.consent }, userAgent, ip);
        isNew = true;
        return rows[0];
      });
    }
    if (SERVICE === "admin" && !isStaff(u)) throw denied("This account has no admin access");
    audit(isNew ? "signup" : "login_google", u.id, { service: SERVICE, via: "google" });
    if (isNew && SERVICE === "customer") await notify(u.id, "welcome");
    return { token: await startSession(u, userAgent, "google"), user: { id: u.id, email: u.email }, isNew };
  }, { limit: "auth" });

  // ---------- e-mail one-time codes (sign-up verification) ----------
  const codeHash = (email, code) => crypto.createHash("sha256").update(`${email}:${code}`).digest("hex");
  // keep=true: check only; the caller deletes the code after everything else succeeded (sign-up checks two codes)
  const checkCode = async (email, code, keep = false) => {
    const sms = String(email).startsWith("sms:"), wa = /^wav?:/.test(String(email));
    const what = wa ? "WhatsApp" : sms ? "mobile (SMS)" : "e-mail";
    const row = await one("UPDATE otp_codes SET attempts = attempts + 1 WHERE email = $1 RETURNING code_hash, expires_at, attempts", [email]);
    if (!row || new Date(row.expires_at) < new Date()) throw bad(`The ${what} code has expired. Ask for a new one.`);
    if (row.attempts > 5) throw bad(`Too many wrong tries for the ${what} code. Ask for a new one.`);
    const ok = crypto.timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(codeHash(email, String(code || "").trim())));
    if (!ok) throw bad(wa ? "That WhatsApp code is not right. Please check the message and try again." : sms ? "The mobile (SMS) code is not right. Please check the SMS and try again." : "The e-mail code is not right. Please check the e-mail and try again.");
    if (!keep) await q("DELETE FROM otp_codes WHERE email = $1", [email]);
  };
  // which e-mail a code goes to: the one typed, or for a mobile number the e-mail on that account (no SMS yet)
  const codeEmail = async (body) => {
    if (body.login !== undefined) { const id = String(body.login).trim(); body = id.includes("@") ? { email: id } : { phone: id }; }
    if (body.phone !== undefined && body.phone !== null && body.phone !== "") {
      const p = indianPhone(body.phone);
      if (!p) throw bad("Please enter a valid Indian mobile number");
      const u = await one("SELECT email FROM users WHERE phone = $1 AND email IS NOT NULL ORDER BY created_at LIMIT 1", [p]);
      if (!u) throw notFound("No account with this mobile number yet. Log in with your e-mail, or sign up.");
      return normEmail(u.email);
    }
    const email = normEmail(body.email);
    if (!validEmail(email)) throw bad("Please enter a valid email");
    return email;
  };
  // "Check" button beside the e-mail code at sign-up: says right away if the code is right (it isn't used up)
  r.post("/api/auth/otp/check", async ({ body }) => {
    const email = normEmail(body?.email);
    if (!validEmail(email)) throw bad("Please enter a valid email");
    await checkCode(email, body?.code, true);
    // checked codes stay usable for 30 minutes, so there's time to fill in the rest of the sign-up form
    await q("UPDATE otp_codes SET expires_at = greatest(expires_at, now() + interval '30 minutes') WHERE email = $1", [email]);
    return { ok: true };
  }, { limit: "auth" });
  // Sign-up, first screen: is this e-mail or mobile number already registered? Answered before any code is sent,
  // so the person hears it straight away (rate-limited, like the code routes).
  r.post("/api/auth/available", async ({ body, ip }) => {
    await limit("ip:" + ip, "available", 30, 3600);
    const email = String(body?.email || "").trim().toLowerCase();
    const phone = body?.phone && !mobileProblem(body.phone) ? indianPhone(body.phone) : null;
    return {
      emailTaken: !!(email && await one("SELECT 1 FROM users WHERE lower(email) = $1", [email])),
      phoneTaken: !!(phone && await one("SELECT 1 FROM users WHERE phone = $1", [phone])),
    };
  });

  r.post("/api/auth/otp/send", async ({ body, ip }) => {
    if (!MAIL_FROM) throw precondition("E-mail codes aren't switched on yet.");
    await limit("ip:" + ip, "otp", 10, 3600);
    const email = await codeEmail(body || {});
    await limit("email:" + email, "otp", 5, 3600, "Too many codes for this e-mail. Try again in an hour.");
    const code = String(crypto.randomInt(100000, 1000000));
    await q(`INSERT INTO otp_codes (email, code_hash, expires_at) VALUES ($1, $2, now() + interval '10 minutes')
             ON CONFLICT (email) DO UPDATE SET code_hash = $2, expires_at = now() + interval '10 minutes', attempts = 0, created_at = now()`,
      [email, codeHash(email, code)]);
    try {
      await sendEmail(email, `${code} is your LastPick code`,
        `Your LastPick code is ${code}\n\nIt expires in 10 minutes. Never share it with anyone: LastPick and businesses will never ask for it.\nIf you didn't ask for it, ignore this e-mail.`);
    } catch (e) {
      if (!e.busy) throw e;
      // Brevo stayed busy after the retries: say so plainly instead of "Something went wrong".
      log.error("code e-mail failed, e-mail service busy", { error: e.message });
      throw tooMany("Our e-mail service is busy right now. Please try again in a minute.");
    }
    return { sent: true, to: maskEmail(email), expiresIn: 600 };
  }, { limit: "auth" });

  // ---------- "send us the code on WhatsApp" (reply mode) ----------
  // 1. the app gets a code and a wa.me link; the person sends "LastPick code 123456" from THEIR WhatsApp to ours.
  //    The code waits as "wain:+91…" (not usable yet).
  // 2. Meta posts the message to /api/whatsapp/webhook. If it came from that same number with that code, the code
  //    becomes a normal "wav:+91…" code, exactly as if we had sent it, and sign-up / KYC check it as before.
  //    Knowing the code alone is useless: only a message from the number's own WhatsApp unlocks it.
  const startInbound = async (phone) => {
    const code = String(crypto.randomInt(100000, 1000000));
    const key = "wain:" + phone;
    await q("DELETE FROM otp_codes WHERE email = $1", ["wav:" + phone]);
    await q(`INSERT INTO otp_codes (email, code_hash, expires_at) VALUES ($1, $2, now() + interval '10 minutes')
             ON CONFLICT (email) DO UPDATE SET code_hash = $2, expires_at = now() + interval '10 minutes', attempts = 0, created_at = now()`,
      [key, codeHash(key, code)]);
    return { sent: true, channel: "whatsapp", mode: "reply", code, text: inboundText(code, SERVICE), link: inboundLink(code, SERVICE), number: "+" + WA_BUSINESS_NUMBER, to: maskPhone(phone), expiresIn: 600 };
  };
  // the app asks every few seconds: has the WhatsApp message arrived?
  r.post("/api/auth/otp/phone-status", async ({ body }) => {
    const phone = indianPhone(body?.phone);
    const code = String(body?.code || "").trim();
    if (!phone || !/^\d{6}$/.test(code)) throw bad("Bad request");
    const key = "wav:" + phone;
    const row = await one("SELECT code_hash FROM otp_codes WHERE email = $1 AND expires_at > now()", [key]);
    return { verified: !!row && row.code_hash === codeHash(key, code) };
  }, { limit: "default" });
  // Meta checks the webhook once when it's set up (GET with hub.challenge)
  r.get("/api/whatsapp/webhook", async ({ query }) => {
    if (!WA_WEBHOOK_TOKEN || query["hub.mode"] !== "subscribe" || query["hub.verify_token"] !== WA_WEBHOOK_TOKEN) throw denied("Forbidden");
    const ch = String(query["hub.challenge"] || "");
    return /^\d{1,15}$/.test(ch) ? Number(ch) : ch;
  });
  // Meta delivers incoming WhatsApp messages here (signed with the app secret)
  r.post("/api/whatsapp/webhook", async ({ req, raw, body }) => {
    if (!webhookSignatureOk(raw, req.headers["x-hub-signature-256"])) { log.warn("whatsapp webhook bad signature"); throw denied("Forbidden"); }
    for (const entry of body?.entry || []) for (const ch of entry?.changes || []) for (const m of ch?.value?.messages || []) {
      try {
        const phone = indianPhone(m.from);
        const code = String(m?.text?.body || m?.button?.text || "").match(/\b(\d{6})\b/)?.[1];
        if (!phone || !code) continue;
        const inKey = "wain:" + phone;
        const row = await one("SELECT code_hash FROM otp_codes WHERE email = $1 AND expires_at > now()", [inKey]);
        if (!row || row.code_hash !== codeHash(inKey, code)) {
          if (row) await replyText(m.from, `❌ That code doesn't match.\n\n👉 Go back to the LastPick sign-up page and tap "Open WhatsApp and send" again:\n${appUrl(m?.text?.body)}\n\nNeed help? support@lastpick.in`);
          continue;
        }
        const key = "wav:" + phone;
        await q(`INSERT INTO otp_codes (email, code_hash, expires_at) VALUES ($1, $2, now() + interval '30 minutes')
                 ON CONFLICT (email) DO UPDATE SET code_hash = $2, expires_at = now() + interval '30 minutes', attempts = 0, created_at = now()`,
          [key, codeHash(key, code)]);
        await q("DELETE FROM otp_codes WHERE email = $1", [inKey]);
        await replyText(m.from, `✅ Your mobile number is verified.\n\n👉 Now go back to the LastPick sign-up page and tap "Create account" to finish:\n${appUrl(m?.text?.body)}\n\nNeed help? support@lastpick.in`);
      } catch (e) { log.error("whatsapp webhook message failed", { error: e.message }); }
    }
    return { ok: true };
  }, { limit: "default" });

  // Mobile number check at sign-up: a random 6-digit code on WhatsApp ("wav:+91…") or by SMS ("sms:+91…"),
  // stored like the e-mail codes. The app calls /api/auth/otp/send-phone; send-sms is the older name.
  const sendPhoneCode = async ({ body, ip }) => {
    const channel = phoneChannel();
    if (!channel) throw precondition("Mobile codes aren't switched on yet.");
    if (channel === "whatsapp" && body?.optIn !== true) throw bad("Please agree to get your code on WhatsApp");
    const bad1 = mobileProblem(body?.phone);
    if (bad1) throw bad(bad1);
    const phone = indianPhone(body.phone);
    if (await one("SELECT 1 FROM users WHERE phone = $1", [phone])) throw precondition("You already have a LastPick account with this mobile number. Log in with the same number and password (one account works in both the customer and partner apps).");
    await limit("ip:" + ip, "sms", 10, 3600);
    await limit("phone:" + phone, "sms", 4, 3600, "Too many codes for this number. Try again in an hour.");
    await limit("phone:" + phone, "smsGap", 1, 30, "Please wait 30 seconds before asking for another code.");
    if (channel === "whatsapp") await limit("all", "waDay", WA_DAILY_CAP, 86400, "Codes are busy right now. Please try again in a little while.");
    if (phoneMode() === "reply") return startInbound(phone);
    const code = String(crypto.randomInt(100000, 1000000));
    const key = (channel === "whatsapp" ? "wav:" : "sms:") + phone;
    await q(`INSERT INTO otp_codes (email, code_hash, expires_at) VALUES ($1, $2, now() + interval '10 minutes')
             ON CONFLICT (email) DO UPDATE SET code_hash = $2, expires_at = now() + interval '10 minutes', attempts = 0, created_at = now()`,
      [key, codeHash(key, code)]);
    if (channel === "whatsapp") {
      try { await sendWhatsAppCode(phone, code); }
      catch (e) {
        log.error("whatsapp verify code failed", { error: e.message });
        // Our side isn't ready (template missing or not approved, account not allowed yet): don't block sign-ups.
        // The number is saved without a code for this sign-up (30 minutes), and the admin sees it in the logs.
        if (/\((?:132000|132001|132005|132007|132012|132015|132016|131031|131042|131047|10|100|190|200)\)|template|permission|OAuthException/i.test(e.message)) {
          await q(`INSERT INTO rate_limits (key, action, window_start, n) VALUES ($1, 'waSkip', now(), 1)
                   ON CONFLICT (key, action) DO UPDATE SET window_start = now(), n = 1`, ["phone:" + phone]);
          return { sent: false, skipped: true, channel, expiresIn: 0 };
        }
        throw precondition("We couldn't send the WhatsApp code. Check this number has WhatsApp, and try again in a minute.");
      }
    } else {
      try { await sendSms(phone, `${code} is your LastPick code to verify your mobile number. It expires in 10 minutes. Never share it with anyone.`); }
      catch (e) { log.error("sms failed", { error: e.message }); throw precondition("We couldn't send the SMS right now. Please try again in a few minutes."); }
    }
    return { sent: true, channel, to: maskPhone(phone), expiresIn: 600 };
  };
  r.post("/api/auth/otp/send-phone", sendPhoneCode, { limit: "auth" });
  r.post("/api/auth/otp/send-sms", sendPhoneCode, { limit: "auth" });

  r.post("/api/auth/signup", async ({ body, ip, userAgent }) => {
    if (SERVICE === "admin") throw denied("Admin accounts are created by another admin");
    if (SIGNUP === "closed") throw denied("Sign-up opens soon. Please use a test account.");
    const email = normEmail(body.email);
    const name = str(body.name, 80);
    // 31 Dec 2026: customers sign up without a mobile number; partners still give one (customers call them on it)
    const noPhone = SERVICE === "customer" && (body.phone == null || String(body.phone).trim() === "");
    const phone = noPhone ? "" : indianPhone(body.phone);
    if (!validEmail(email)) throw bad("Please enter a valid email");
    if (typeof body.password !== "string" || body.password.length < 8) throw bad("Password must be at least 8 characters");
    if (name.length < 2) throw bad("Please enter your name");
    if (!noPhone && mobileProblem(body.phone)) throw bad(mobileProblem(body.phone));
    await limit("ip:" + ip, "signup", 10, 3600);
    // say "already registered" BEFORE using up the e-mail code, so a mistake doesn't waste the code
    if (await one("SELECT 1 FROM users WHERE lower(email) = $1", [email])) throw precondition("An account with this e-mail already exists. Log in instead (the same account works in the customer and partner apps).");
    if (phone && await one("SELECT 1 FROM users WHERE phone = $1", [phone])) throw precondition("You already have a LastPick account with this mobile number. Log in with the same number and password (one account works in both the customer and partner apps).");
    if (!phone && !noPhone) throw bad("Please enter your mobile number");
    // partner app: a photo of the shop is required (stored in R2, private to the partner and admins)
    const photo = body.photo == null || body.photo === "" ? null : body.photo;
    if (photo !== null && !isDataImage(photo, PHOTO_MAX)) throw bad("Please add a clear JPEG or PNG photo of your shop (under 1 MB)");
    if (SERVICE === "partner" && !photo) throw bad("Please add a photo of your shop");
    const channel = noPhone ? null : phoneChannel(); // the mobile number is checked with a WhatsApp or SMS code, when switched on
    if (channel === "whatsapp" && body.waOptIn !== true) throw bad("Please tick the WhatsApp box to verify your mobile number on WhatsApp");
    // WhatsApp sending was skipped for this number (our side not ready): sign up without the mobile code
    const waSkipped = channel === "whatsapp" && !!(await one(
      "SELECT 1 FROM rate_limits WHERE key = $1 AND action = 'waSkip' AND window_start > now() - interval '30 minutes'", ["phone:" + phone]));
    const phoneKey = channel && !waSkipped ? (channel === "whatsapp" ? "wav:" : "sms:") + phone : null;
    // check BOTH codes first; a wrong code never uses up the other one
    if (MAIL_FROM) await checkCode(email, body.otp, true); // e-mail must be verified with a one-time code
    if (phoneKey) await checkCode(phoneKey, body.phoneOtp, true);
    const hash = await hashPassword(body.password);
    const u = await tx(async (c) => {
      const dup = await c.query("SELECT 1 FROM users WHERE lower(email) = $1", [email]);
      if (dup.rows.length) throw precondition("An account with this email already exists");
      if (phone) {
        const dupPhone = await c.query("SELECT 1 FROM users WHERE phone = $1", [phone]);
        if (dupPhone.rows.length) throw precondition("This mobile number is already registered. Log in instead.");
      }
      const { rows } = await c.query(
        `INSERT INTO users (email, password_hash, name, phone, trial_ends_at) VALUES ($1, $2, $3, $4, now() + make_interval(days => $5))
         RETURNING id, email, token_version, device_versions`, [email, hash, name, phone || "", TRIAL_DAYS]);
      if (body.consent) await recordConsent(c, rows[0].id, { kind: "user", version: CONSENT_VERSION, ...body.consent }, userAgent, ip);
      if (photo) await c.query("INSERT INTO user_photos (user_id, data) VALUES ($1, $2)", [rows[0].id, await saveFile(`shops/${rows[0].id}/${newKey("shop")}`, photo)]);
      if (channel && !waSkipped) await c.query("UPDATE users SET phone_verified_at = now() WHERE id = $1", [rows[0].id]);
      if (body.waOptIn === true) await c.query("UPDATE users SET whatsapp_optin_at = now() WHERE id = $1", [rows[0].id]);
      return rows[0];
    });
    await q("DELETE FROM otp_codes WHERE email = ANY($1)", [[email, phoneKey].filter(Boolean)]);
    audit("signup", u.id, { service: SERVICE });
    if (SERVICE === "customer") await notify(u.id, "welcome");
    return { token: issueToken(u, deviceKind(userAgent)), user: { id: u.id, email: u.email } };
  }, { limit: "auth" });

  // log out on every device (the app forgets its own token on normal log out)
  r.post("/api/auth/logout-all", async (ctx) => {
    const u = needUser(ctx);
    await q("UPDATE users SET token_version = token_version + 1 WHERE id = $1", [u.id]);
  });

  // SMS codes and password reset come later.
  r.post("/api/auth/otp/verify", async ({ body, ip, userAgent }) => {
    if (!MAIL_FROM) throw precondition("E-mail codes aren't switched on yet.");
    await limit("ip:" + ip, "otpVerify", 30, 900);
    const email = await codeEmail(body || {});
    await checkCode(email, body.code);
    let u = await one("SELECT id, email, role, token_version FROM users WHERE lower(email) = $1", [email]);
    let isNew = false;
    if (!u) {
      // a new e-mail: create the account; the app then asks for name, mobile and consent
      if (SERVICE === "admin") throw denied("This account has no admin access");
      if (SIGNUP === "closed") throw denied("Sign-up opens soon. Please use a test account.");
      u = await one(`INSERT INTO users (email, name, phone, trial_ends_at) VALUES ($1, '', '', now() + make_interval(days => $2))
                     RETURNING id, email, role, token_version`, [email, TRIAL_DAYS]);
      isNew = true;
      audit("signup", u.id, { service: SERVICE, how: "code" });
    }
    if (SERVICE === "admin" && !isStaff(u)) throw denied("This account has no admin access");
    const token = await startSession(u, userAgent, "code");
    if (isNew && SERVICE === "customer") await notify(u.id, "welcome");
    return { token, isNew, user: { id: u.id, email: u.email } };
  }, { limit: "auth" });
  // ---------- log in with mobile number + WhatsApp code (customers and partners; no password, no e-mail) ----------
  // Step 1: a random 6-digit code to the number on WhatsApp. Works for new and existing accounts.
  r.post("/api/auth/wa/send", async ({ body, ip }) => {
    if (!waLogin()) throw precondition("WhatsApp login isn't switched on yet.");
    const problem = mobileProblem(body?.phone);
    if (problem) throw bad(problem);
    const phone = indianPhone(body.phone);
    if (SERVICE === "admin") {
      const staffUser = await one("SELECT role FROM users WHERE phone = $1", [phone]);
      if (!isStaff(staffUser)) throw denied("This number has no admin access");
    }
    await limit("ip:" + ip, "wa", 20, 3600);
    await limit("phone:" + phone, "wa", 5, 3600, "Too many codes for this number. Try again in an hour.");
    await limit("phone:" + phone, "waGap", 1, 30, "Please wait 30 seconds before asking for another code.");
    // money guard: at most WA_DAILY_CAP WhatsApp codes a day for the whole app (each one is billed by Meta)
    await limit("all", "waDay", WA_DAILY_CAP, 86400, "Login codes are busy right now. Please try again in a little while.");
    const code = String(crypto.randomInt(100000, 1000000));
    const key = "wa:" + phone;
    await q(`INSERT INTO otp_codes (email, code_hash, expires_at) VALUES ($1, $2, now() + interval '10 minutes')
             ON CONFLICT (email) DO UPDATE SET code_hash = $2, expires_at = now() + interval '10 minutes', attempts = 0, created_at = now()`,
      [key, codeHash(key, code)]);
    try { await sendWhatsAppCode(phone, code); }
    catch (e) { log.error("whatsapp code failed", { error: e.message }); throw precondition("We couldn't send the WhatsApp code right now. Check the number has WhatsApp, and try again in a minute."); }
    return { sent: true, to: maskPhone(phone), expiresIn: 600 };
  }, { limit: "auth" });

  // Step 2: the code is right -> logged in. A new number creates the account (the app then asks for name + Terms).
  r.post("/api/auth/wa/verify", async ({ body, ip, userAgent }) => {
    if (!waLogin()) throw precondition("WhatsApp login isn't switched on yet.");
    const phone = indianPhone(body?.phone);
    if (!phone || mobileProblem(body.phone)) throw bad("Enter a valid 10-digit Indian mobile number");
    await limit("ip:" + ip, "waVerify", 40, 900);
    await checkCode("wa:" + phone, body.code);
    let u = await one("SELECT id, email, role, token_version FROM users WHERE phone = $1", [phone]);
    let isNew = false;
    if (!u) {
      if (SERVICE === "admin") throw denied("This number has no admin access");
      if (SIGNUP === "closed") throw denied("Sign-up opens soon.");
      u = await one(`INSERT INTO users (phone, name, trial_ends_at) VALUES ($1, '', now() + make_interval(days => $2))
                     ON CONFLICT (phone) WHERE phone <> '' DO NOTHING RETURNING id, email, role, token_version`, [phone, TRIAL_DAYS])
        || await one("SELECT id, email, role, token_version FROM users WHERE phone = $1", [phone]);
      isNew = true;
      audit("signup", u.id, { service: SERVICE, how: "whatsapp" });
    }
    if (SERVICE === "admin" && !isStaff(u)) throw denied("This number has no admin access");
    const token = await startSession(u, userAgent, "whatsapp");
    return { token, isNew, user: { id: u.id, phone } };
  }, { limit: "auth" });

  // Forgot password: step 1 = /api/auth/otp/send with the e-mail; step 2 = this, with the code and a new password.
  // Logs out every other device and logs in here.
  r.post("/api/auth/reset", async ({ body, ip, userAgent }) => {
    if (!MAIL_FROM) throw precondition("Password reset needs e-mail, which isn't switched on yet. Please contact support.");
    const id = String(body.login ?? body.email ?? "").trim();
    const email = await codeEmail(id.includes("@") ? { email: id } : { phone: id });
    if (typeof body.password !== "string" || body.password.length < 8) throw bad("Password must be at least 8 characters");
    await limit("ip:" + ip, "reset", 10, 3600);
    const u = await one("SELECT id, email, role, token_version FROM users WHERE lower(email) = $1", [email]);
    if (!u) throw notFound("No account with this e-mail or mobile number. Please sign up.");
    if (SERVICE === "admin" && !isStaff(u)) throw denied("This account has no admin access");
    await checkCode(email, body.code);
    // a new password always ends every other login (even when customers may use several devices)
    await q("UPDATE users SET password_hash = $2, token_version = token_version + 1, updated_at = now() WHERE id = $1", [u.id, await hashPassword(body.password)]);
    audit("password_reset", u.id, { service: SERVICE });
    const token = await startSession({ ...u }, userAgent, "reset");
    return { token, user: { id: u.id, email: u.email } };
  }, { limit: "auth" });

  // ---------- profile ----------
  r.get("/api/me", async (ctx) => profile(needUser(ctx).id));
  // KYC: verify the saved mobile number later (WhatsApp or SMS code), e.g. when it couldn't be checked at sign-up
  r.post("/api/me/phone/send", async (ctx) => {
    const me = needUser(ctx);
    const u = await one("SELECT phone, phone_verified_at FROM users WHERE id = $1", [me.id]);
    const channel = phoneChannel();
    if (!channel) throw precondition("Mobile codes aren't switched on yet.");
    if (!u?.phone) throw bad("Add your mobile number first");
    if (u.phone_verified_at) return { verified: true };
    if (channel === "whatsapp" && ctx.body?.optIn !== true) throw bad("Please agree to get your code on WhatsApp");
    await limit("phone:" + u.phone, "sms", 4, 3600, "Too many codes for this number. Try again in an hour.");
    await limit("phone:" + u.phone, "smsGap", 1, 30, "Please wait 30 seconds before asking for another code.");
    if (phoneMode() === "reply") { await q("UPDATE users SET whatsapp_optin_at = COALESCE(whatsapp_optin_at, now()) WHERE id = $1", [me.id]); return startInbound(u.phone); }
    if (channel === "whatsapp") await limit("all", "waDay", WA_DAILY_CAP, 86400, "Codes are busy right now. Please try again in a little while.");
    const code = String(crypto.randomInt(100000, 1000000));
    const key = (channel === "whatsapp" ? "wav:" : "sms:") + u.phone;
    await q(`INSERT INTO otp_codes (email, code_hash, expires_at) VALUES ($1, $2, now() + interval '10 minutes')
             ON CONFLICT (email) DO UPDATE SET code_hash = $2, expires_at = now() + interval '10 minutes', attempts = 0, created_at = now()`,
      [key, codeHash(key, code)]);
    try {
      if (channel === "whatsapp") await sendWhatsAppCode(u.phone, code);
      else await sendSms(u.phone, `${code} is your LastPick code to verify your mobile number. It expires in 10 minutes. Never share it with anyone.`);
    } catch (e) { log.error("verify-later code failed", { error: e.message }); throw precondition("We couldn't send the code right now. Please try again in a few minutes."); }
    if (channel === "whatsapp") await q("UPDATE users SET whatsapp_optin_at = COALESCE(whatsapp_optin_at, now()) WHERE id = $1", [me.id]);
    return { sent: true, channel, to: maskPhone(u.phone), expiresIn: 600 };
  }, { limit: "auth" });
  r.post("/api/me/phone/verify", async (ctx) => {
    const me = needUser(ctx);
    const u = await one("SELECT phone FROM users WHERE id = $1", [me.id]);
    const channel = phoneChannel();
    if (!channel || !u?.phone) throw bad("Nothing to verify");
    await checkCode((channel === "whatsapp" ? "wav:" : "sms:") + u.phone, ctx.body?.code);
    await q("UPDATE users SET phone_verified_at = now() WHERE id = $1", [me.id]);
    audit("phone_verified", me.id);
    return { verified: true };
  }, { limit: "auth" });

  // the partner's shop photo: view and change it (the file is in R2; the database keeps its reference)
  r.get("/api/me/photo", async (ctx) => {
    const row = await one("SELECT data FROM user_photos WHERE user_id = $1", [needUser(ctx).id]);
    return { photo: await fileUrl(row?.data) };
  });
  r.put("/api/me/photo", async (ctx) => {
    const u = needUser(ctx);
    if (!isDataImage(ctx.body?.photo, PHOTO_MAX)) throw bad("Please add a clear JPEG or PNG photo of your shop (under 1 MB)");
    const old = await one("SELECT data FROM user_photos WHERE user_id = $1", [u.id]);
    const ref = await saveFile(`shops/${u.id}/${newKey("shop")}`, ctx.body.photo);
    await q(`INSERT INTO user_photos (user_id, data) VALUES ($1, $2)
             ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`, [u.id, ref]);
    if (old?.data && old.data !== ref) await deleteFile(old.data).catch(() => {});
    audit("photo_set", u.id);
    return { ok: true };
  });
  r.patch("/api/me", async (ctx) => {
    const u = needUser(ctx);
    const name = str(ctx.body.name, 80);
    const phone = indianPhone(ctx.body.phone);
    if (name.length < 2) throw bad("Please enter your name");
    if (ctx.body.phone && !phone) throw bad("Please enter a valid Indian mobile number");
    // no phone sent (customer app, 31 Dec 2026: it doesn't ask for one): the saved number stays as it is
    const keep = ctx.body.phone === undefined;
    await q(`UPDATE users SET name = $2, phone = CASE WHEN $4 THEN phone ELSE $3 END, updated_at = now(),
               phone_verified_at = CASE WHEN $4 OR phone = $3 THEN phone_verified_at ELSE NULL END WHERE id = $1`, [u.id, name, phone || "", keep]);
    return profile(u.id);
  });
  r.post("/api/me/complete-profile", async (ctx) => {
    const u = needUser(ctx);
    const name = str(ctx.body.name, 80);
    if (name.length < 2) throw bad("Please enter your name");
    const phone = indianPhone(ctx.body.phone) || "";
    if (ctx.body.phone && mobileProblem(ctx.body.phone)) throw bad(mobileProblem(ctx.body.phone));
    const before = await one("SELECT name FROM users WHERE id = $1", [u.id]);
    await tx(async (c) => {
      // one account per mobile number (mobile login sends the code to that account's e-mail)
      if (phone && (await c.query("SELECT 1 FROM users WHERE phone = $1 AND id <> $2", [phone, u.id])).rows.length) throw precondition("This mobile number is already registered. Log in with it instead.");
      // the verified login number stays; a number is only added when the account has none (older e-mail accounts)
      await c.query("UPDATE users SET name = $2, phone = CASE WHEN phone = '' THEN COALESCE(NULLIF($3, ''), phone) ELSE phone END, updated_at = now() WHERE id = $1", [u.id, name, phone]);
      if (ctx.body.consent) await recordConsent(c, u.id, { kind: "user", version: CONSENT_VERSION, ...ctx.body.consent }, ctx.userAgent, ctx.ip);
    });
    if (!before?.name && SERVICE === "customer") await notify(u.id, "welcome"); // first time the account gets a name
    return profile(u.id);
  });

  // ---------- plans ----------
  r.get("/api/me/subscriptions", async (ctx) => {
    const u = needUser(ctx);
    const rows = await many("SELECT * FROM subscriptions WHERE user_id = $1", [u.id]);
    return { customer: mapSub(rows.find((s) => s.plan === "customer")) || null, owner: mapSub(rows.find((s) => s.plan === "owner")) || null };
  });
  // older app versions: online payment now goes through /api/payments (Razorpay)
  r.post("/api/billing", async (ctx) => {
    needUser(ctx);
    throw precondition("Please update the app to pay online.");
  });
  // The Android workflow calls this right after uploading a new AAB to the Play Store, with the RELEASE_TOKEN secret:
  // the bell then shows "New version available" on phones with an older version.
  r.post("/api/release", async (ctx) => {
    const got = Buffer.from(String(ctx.req?.headers?.["x-release-token"] || ""));
    const want = Buffer.from(RELEASE_TOKEN);
    if (!RELEASE_TOKEN || got.length !== want.length || !crypto.timingSafeEqual(got, want)) throw denied("Not allowed");
    return releaseUploaded(String(ctx.body?.app || ""), ctx.body?.version);
  });
  r.get("/api/config", async () => ({
    freeMode: await freeMode(), customersFree: await customersFree(), customerLogin: await customerLoginOn(), categoriesOff: await categoriesOff(), googleClientId: SERVICE === "admin" ? "" : await googleClientId(), mapsOn: await mapsOn(), myPhotos: await myPhotosOn(), offerVideos: await offerVideosOn(), maintenance: await maintenanceNow(), notices: await noticesNow(), servedStates: await servedStatesNow(),
    categoryPhotos: categoryPhotoUrls(await getSetting("category_photos", {})), offerPhotos: offerPhotoUrls(await getSetting("category_photos", {})), offerLists: await getSetting("offer_lists", null), night: isNight(), hours: BUSINESS_HOURS, alwaysOpen: ALWAYS_OPEN, emailCodes: !!(MAIL_FROM && mailProvider()), phoneCodes: !!phoneChannel(), phoneChannel: phoneChannel(), phoneMode: phoneMode(), whatsappLogin: waLogin(), payments: paymentsOn(), googlePlay: googlePlayOn() && await playBillingOn(), partnerAppSignup: await partnerAppSignupOn(), packs: (await loadPacks(), packGroups()),
  }), { cache: "public, max-age=5" }); // short: a maintenance switch must reach the apps quickly

  // ---------- consent ----------
  r.post("/api/consent", async (ctx) => {
    const u = needUser(ctx);
    await tx((c) => recordConsent(c, u.id, ctx.body, ctx.userAgent, ctx.ip));
    return { ok: true, version: CONSENT_VERSION };
  });

  // ---------- privacy rights (DPDP Act 2023) ----------
  r.get("/api/privacy/export", async (ctx) => {
    const u = needUser(ctx);
    await limit(u.id, "export", 5, 86400);
    const id = u.id;
    const [profileRow, business, contact, subscriptions, offers, offerHistory, contacts, numbersShared, leadsReceived, reviewsWritten, reviewsOfMyBusiness, grievances, consents, myItems] = await Promise.all([
      one("SELECT id, email, name, phone, role, regions, area_cities, area_pincodes, trial_ends_at, consent, partner_consent, created_at FROM users WHERE id = $1", [id]),
      one("SELECT * FROM businesses WHERE id = $1", [id]),
      one("SELECT phone, whatsapp, updated_at FROM business_contacts WHERE business_id = $1", [id]),
      many("SELECT plan, status, current_period_end, provider, updated_at FROM subscriptions WHERE user_id = $1", [id]),
      many("SELECT id, title, description, category, orig_price, price, quantity, ends_at, status, views, created_at FROM offers WHERE owner_id = $1", [id]),
      many("SELECT * FROM offer_archive WHERE owner_id = $1", [id]),
      many("SELECT offer_id, business_id, how, at, offer - 'photoThumb' AS offer FROM customer_contacts WHERE customer_id = $1", [id]),
      many("SELECT offer_id, owner_id, name, phone, offer_title, status, created_at FROM leads WHERE customer_id = $1", [id]),
      many("SELECT offer_id, customer_id, name, phone, offer_title, status, created_at FROM leads WHERE owner_id = $1", [id]),
      many("SELECT business_id, rating, text, offer_title, status, reply_text, created_at, updated_at FROM reviews WHERE customer_id = $1", [id]),
      many("SELECT customer_id, name, rating, text, status, reply_text, created_at FROM reviews WHERE business_id = $1", [id]),
      many("SELECT ticket, type, subject, details, status, reply, created_at, updated_at FROM grievances WHERE user_id = $1", [id]),
      many("SELECT kind, version, items, at FROM consent_log WHERE user_id = $1", [id]),
      many("SELECT name, created_at FROM partner_items WHERE owner_id = $1 ORDER BY created_at", [id]),
    ]);
    audit("data_export", id);
    return {
      exportedAt: new Date().toISOString(), app: "LastPick", account: { uid: id, email: profileRow?.email || "" },
      profile: profileRow, business, businessContact: contact, subscriptions, offers, offerHistory, myItems, contacts, numbersShared,
      leadsReceived, reviewsWritten, reviewsOfMyBusiness, grievances, consents,
    };
  });

  // Delete my account. The login stops working at once; the queue removes everything else.
  r.post("/api/privacy/delete", async (ctx) => {
    const u = needUser(ctx);
    if (ctx.body.confirm !== "DELETE") throw bad("Type DELETE to confirm");
    if (isStaff(u)) throw precondition("Staff accounts must have their admin role removed by another admin before they can be deleted");
    await tx(async (c) => {
      const biz = await c.query("SELECT 1 FROM businesses WHERE id = $1", [u.id]);
      await c.query("INSERT INTO deleted_accounts (user_id, email_hash, had_business) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO NOTHING",
        [u.id, crypto.createHash("sha256").update(String(u.email || "").toLowerCase()).digest("hex"), biz.rows.length > 0]);
      await c.query("UPDATE businesses SET status = 'suspended', status_note = 'Account deleted' WHERE id = $1", [u.id]);
      await c.query("UPDATE users SET token_version = token_version + 1, email = NULL, password_hash = NULL WHERE id = $1", [u.id]);
      await enqueue("purge_user", { uid: u.id }, { client: c, delaySec: 5 });
    });
    audit("account_deleted", u.id);
    return { ok: true };
  });

  // ---------- complaints (IT Rules 2021, Consumer Protection (E-Commerce) Rules 2020) ----------
  r.post("/api/grievances", async (ctx) => {
    const u = needUser(ctx);
    await limit(u.id, "grievance", 5, 86400);
    const subject = str(ctx.body.subject, 120), details = str(ctx.body.details, 2000);
    const type = GRIEVANCE_TYPES.includes(ctx.body.type) ? ctx.body.type : "Something else";
    if (subject.length < 3 || details.length < 10) throw bad("Please add a subject and some details");
    const ticket = "LP" + Date.now().toString(36).toUpperCase().slice(-6) + crypto.randomInt(10, 99);
    await q(`INSERT INTO grievances (ticket, user_id, email, type, subject, details, ack_due, resolve_due)
             VALUES ($1, $2, $3, $4, $5, $6, now() + interval '1 day', now() + interval '15 days')`, [ticket, u.id, u.email || "", type, subject, details]);
    audit("grievance", u.id, { ticket });
    return { ticket };
  });
  r.get("/api/grievances/mine", async (ctx) => {
    const u = needUser(ctx);
    const rows = await many("SELECT * FROM grievances WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50", [u.id]);
    return rows.map((g) => ({ ticket: g.ticket, type: g.type, subject: g.subject, details: g.details, status: g.status, reply: g.reply, createdAt: ms(g.created_at), updatedAt: ms(g.updated_at) }));
  });

  // A short Google Maps link → { lat, lng } (partners setting their shop's location; admins fixing one)
  r.post("/api/map-link", async (ctx) => {
    const u = needUser(ctx);
    await limit("user:" + u.id, "mapLink", 30, 3600);
    return resolveMapLink(ctx.body?.url);
  });

  // ---------- crash reports from the apps ----------
  r.post("/api/client-error", async (ctx) => {
    await limit("ip:" + ctx.ip, "clientError", 20, 3600);
    const d = ctx.body || {};
    log.error("client error", { source: "client", message: str(d.message, 500), stack: str(d.stack, 3000), url: str(d.url, 300), app: str(d.app, 20), version: str(d.version, 20), uid: ctx.user?.id || null });
  });
}
