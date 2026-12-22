// Passwords (scrypt) and sign-in tokens (JWT, HS256). Built on node:crypto, no extra packages.
import { Buffer } from "node:buffer";
import crypto from "node:crypto";
import { JWT_SECRET, PRODUCTION, SERVICE, TOKEN_DAYS } from "./config.js";
import { one } from "./db.js";
import { unauth } from "./util.js";

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
const scrypt = (pw, salt) => new Promise((res, rej) =>
  crypto.scrypt(pw, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k))));

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(pw), salt);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${key.toString("base64")}`;
}
export async function checkPassword(pw, stored) {
  if (!stored || !stored.startsWith("scrypt$")) {
    await scrypt("x", "timing-equaliser"); // same work whether or not the account exists
    return false;
  }
  const [, , , , salt, key] = stored.split("$");
  const got = await scrypt(String(pw), Buffer.from(salt, "base64"));
  const want = Buffer.from(key, "base64");
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// base64url by hand: Supabase's edge runtime doesn't support the "base64url" encoding name in node:crypto / Buffer
const toB64u = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64u = (s) => Buffer.from(String(s).replace(/-/g, "+").replace(/_/g, "/"), "base64");
const b64u = (b) => toB64u(Buffer.from(b));
const sign = (data) => {
  if (!JWT_SECRET || (PRODUCTION && JWT_SECRET.length < 32)) throw new Error("JWT_SECRET is not set"); // never sign with a weak or empty secret
  return toB64u(crypto.createHmac("sha256", JWT_SECRET).update(data).digest());
};

// The device counter a login uses (Dec 2026): one phone app AND one browser per app, so the Android app and the website
// no longer log each other out. The phone app keeps the old counter name (logins made before stay valid).
export const deviceKey = (kind) => (kind === "web" ? `${SERVICE}:web` : SERVICE);
export function issueToken(user, kind) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  // svc/dv/dk: which app this login is for, phone app or browser (dk), and that counter's value
  const dv = Number((user.device_versions || {})[deviceKey(kind)] || 0);
  const body = b64u(JSON.stringify({ sub: user.id, tv: user.token_version || 0, svc: SERVICE, ...(kind === "web" ? { dk: "web" } : {}), dv, iat: now, exp: now + TOKEN_DAYS * 86400 }));
  return `${head}.${body}.${sign(`${head}.${body}`)}`;
}
function verifyToken(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  const want = Buffer.from(sign(`${parts[0]}.${parts[1]}`));
  const got = Buffer.from(parts[2]);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  try {
    const p = JSON.parse(fromB64u(parts[1]).toString());
    return p.exp > Date.now() / 1000 ? p : null;
  } catch { return null; }
}

// Returns { user } for a valid login, or { reason } saying why the token no longer works.
// One device per app: each new login to an app bumps that app's counter (device_versions[app]), so an older login to the
// SAME app ends with "signed_in_elsewhere". The customer app and the partner app have separate counters, so one phone can
// stay logged into both. token_version still ends every login (password change, role change, account deleted).
export async function userFromRequest(req) {
  const h = req.headers.authorization || "";
  if (!h.startsWith("Bearer ")) return {};
  const p = verifyToken(h.slice(7));
  if (!p) return { reason: "expired" };
  const u = await one("SELECT id, email, name, phone, role, regions, area_cities, area_pincodes, token_version, device_versions, consent, partner_consent FROM users WHERE id = $1", [p.sub]);
  if (!u) return { reason: "expired" };
  if (u.token_version !== p.tv) return { reason: "signed_in_elsewhere" };
  if (p.svc && Number((u.device_versions || {})[p.dk === "web" ? `${p.svc}:web` : p.svc] || 0) !== Number(p.dv || 0)) return { reason: "signed_in_elsewhere" };
  delete u.device_versions;
  return { user: u };
}
const REASONS = {
  signed_in_elsewhere: "You were logged out because your account was logged in on another device. You can stay logged in on one phone app and one browser at a time.",
  expired: "Your login has expired. Please log in again.",
};
export function needUser(ctx) {
  if (ctx.user) return ctx.user;
  const e = unauth(REASONS[ctx.authReason] || "Please log in");
  if (ctx.authReason) e.code = ctx.authReason;
  throw e;
}
