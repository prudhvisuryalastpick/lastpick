// All settings come from environment variables (on Supabase: function secrets; locally: your shell or docker-compose).
// Settings: environment variables, plus fixed values a launcher may provide (Supabase functions can't change their env).
const env = { ...process.env, ...(globalThis.__LP_ENV || {}) };
const list = (v) => String(v || "").split(",").map((s) => s.trim()).filter(Boolean);

export const PRODUCTION = env.NODE_ENV === "production";
// Customers use LastPick for free (launch decision). CUSTOMER_PASS=on brings the paid Customer Pass back
// (the web apps read it from /api/config, so nothing else needs to change).
export const CUSTOMER_PASS = env.CUSTOMER_PASS === "on";
// Which server this is. "all" runs every route in one process (local development only).
export const SERVICE = ["customer", "partner", "admin", "all"].includes(env.SERVICE) ? env.SERVICE : "all";
export const PORT = Number(env.PORT || 8080);
// unique per container (every container is process 1, so the host name tells them apart)
export const INSTANCE_ID = env.INSTANCE_ID || `${SERVICE}-${env.HOSTNAME || "worker"}-${process.pid || 0}`;

// Database: DATABASE_URL, or the standard PGHOST / PGUSER / PGPASSWORD / PGDATABASE variables.
export const DATABASE_URL = env.DATABASE_URL || "";
export const DB_SSL = env.DB_SSL || "off"; // off | require | verify
export const DB_CA_FILE = env.DB_CA_FILE || ""; // certificate file, only for DB_SSL=verify
export const DB_POOL_MAX = Number(env.DB_POOL_MAX || 10);
// Optional read replica: feeds, offer pages, dashboards and admin stats read from it, so they never slow down writes.
// Empty = everything uses the main database.
export const DB_READ_HOST = env.PGHOST_READ || "";

export const JWT_SECRET = env.JWT_SECRET || (PRODUCTION ? "" : "dev-only-secret-change-me");
// On Cloudflare Workers the secret is added right after the first upload, so a missing secret there blocks sign-ins
// (auth.js) instead of stopping the Worker from starting.
export const ON_WORKERS = globalThis.navigator?.userAgent === "Cloudflare-Workers";
if (PRODUCTION && JWT_SECRET.length < 32 && !ON_WORKERS) throw new Error("JWT_SECRET must be set (32+ characters) in production");
export const TOKEN_DAYS = Number(env.TOKEN_DAYS || 30);

// Built web app served by this server (web/dist-<variant>).
export const WEB_DIR = env.WEB_DIR || "";

// Background jobs and scheduled tasks. Safe to run on every server: jobs are claimed with SKIP LOCKED.
export const RUN_WORKER = env.RUN_WORKER !== "0";

// Optional: a proxy in front of the server adds this header to every request. When set, requests without it are refused.
export const ORIGIN_SECRET = env.ORIGIN_SECRET || "";
// Proxies in front of the Node server that each add one X-Forwarded-For entry.
export const PROXY_HOPS = Math.max(1, Number(env.PROXY_HOPS || 1));
// The admin server can additionally be limited to some IP addresses (comma separated). Empty = anyone may try to log in.
export const ADMIN_ALLOWED_IPS = list(env.ADMIN_ALLOWED_IPS);
// Browser origins allowed to call the API from another site (the Android apps use https://localhost).
export const ALLOWED_ORIGINS = list(env.ALLOWED_ORIGINS || "https://localhost,capacitor://localhost,http://localhost:5173");

// Sign-up through the API. "closed" (default) = test accounts only, until the real login/registration is built.
export const SIGNUP = env.SIGNUP === "open" ? "open" : "closed";
export const LOG_LEVEL = env.LOG_LEVEL || "info";
// E-mail one-time codes (Brevo). When MAIL_FROM is set, new accounts must verify their e-mail with a code.
export const MAIL_FROM = env.MAIL_FROM || "";
// Supabase: pg_cron calls the customer function's /cron address with this secret every 5 minutes (background jobs).
export const CRON_SECRET = env.CRON_SECRET || "";
// Brevo: the e-mail provider (sign-up codes, password resets, receipts, account e-mails).
export const BREVO_API_KEY = env.BREVO_API_KEY || "";
// Zoho ZeptoMail: backup e-mail sender, used automatically when Brevo is busy or down. The token may be pasted
// with or without its "Zoho-enczapikey " prefix. India accounts use api.zeptomail.in, zoho.com accounts api.zeptomail.com.
export const ZEPTOMAIL_TOKEN = String(env.ZEPTOMAIL_TOKEN || "").trim().replace(/^zoho-enczapikey\s+/i, "");
export const ZEPTOMAIL_URL = env.ZEPTOMAIL_URL || "https://api.zeptomail.in/v1.1/email";
// WhatsApp login for customer/partner apps: built and kept, switched on only when WA_LOGIN=on
export const WA_LOGIN = /^(on|true|yes|1)$/i.test(String(env.WA_LOGIN || "").trim());
// Mobile number check at sign-up with a WhatsApp code (WhatsApp keys needed), switched on with WA_VERIFY=on
export const WA_VERIFY = /^(on|true|yes|1)$/i.test(String(env.WA_VERIFY || "").trim());
// SMS codes are not used (no SMS provider); mobile numbers are checked with a WhatsApp code.
export const SMS_SENDER = "";
// WhatsApp Cloud API (Meta): login codes and account updates for customers and partners. See src/whatsapp.js.
export const WA_PHONE_NUMBER_ID = env.WA_PHONE_NUMBER_ID || "";
export const WA_ACCESS_TOKEN = env.WA_ACCESS_TOKEN || "";
export const WA_OTP_TEMPLATE = env.WA_OTP_TEMPLATE || "lastpick_otp";
export const WA_UPDATE_TEMPLATE = env.WA_UPDATE_TEMPLATE || "";
export const WA_LANG = env.WA_LANG || "en";
export const WA_API_VERSION = env.WA_API_VERSION || "v23.0";
// Most WhatsApp login codes the whole app may send in 24 hours (Meta bills each one, about Rs 0.12). Raise as you grow.
export const WA_DAILY_CAP = Number(env.WA_DAILY_CAP || 1000);
export const WA_API_BASE = env.WA_API_BASE || "https://graph.facebook.com"; // tests point this at a fake server
// "Verify by sending us a WhatsApp message": the customer sends the code TO LastPick's WhatsApp number (no template,
// no Meta approval, free). Meta tells us through the webhook /api/whatsapp/webhook; WA_APP_SECRET checks it's really Meta.
export const WA_BUSINESS_NUMBER = String(env.WA_BUSINESS_NUMBER || "").replace(/\D/g, ""); // e.g. 918985012473
export const WA_APP_SECRET = env.WA_APP_SECRET || "";
export const WA_WEBHOOK_TOKEN = env.WA_WEBHOOK_TOKEN || "";
// Razorpay (online payments for Customer Pass and Business Pro). Test keys (rzp_test_…) take no real money.
export const RAZORPAY_KEY_ID = env.RAZORPAY_KEY_ID || "";
export const RAZORPAY_KEY_SECRET = env.RAZORPAY_KEY_SECRET || "";
export const RAZORPAY_API_BASE = env.RAZORPAY_API_BASE || "https://api.razorpay.com"; // tests point this at a fake server
// Google Play payments in the partner app: a service account (JSON key, plain or base64) that may read and consume
// the app's purchases (Play Console → Users and permissions). Tests point the two URLs at a fake server.
export const GOOGLE_PLAY_SERVICE_ACCOUNT = env.GOOGLE_PLAY_SERVICE_ACCOUNT || "";
// shared secret the Android workflow sends after uploading a new AAB (POST /api/release): turns on "New version available"
export const RELEASE_TOKEN = env.RELEASE_TOKEN || "";
export const GOOGLE_PLAY_PACKAGE = env.GOOGLE_PLAY_PACKAGE || "in.lastpick.partner";
export const GOOGLE_PLAY_API_BASE = env.GOOGLE_PLAY_API_BASE || "https://androidpublisher.googleapis.com";
export const GOOGLE_OAUTH_URL = env.GOOGLE_OAUTH_URL || "https://oauth2.googleapis.com/token";
// Sign in with Google (31 Dec 2026): Google checks the sign-in token here. The web client ID is set in Admin → Settings
// (it isn't secret); GOOGLE_CLIENT_ID is used when Admin hasn't set one.
export const GOOGLE_TOKENINFO_URL = env.GOOGLE_TOKENINFO_URL || "https://oauth2.googleapis.com/tokeninfo";
export const GOOGLE_CLIENT_ID = env.GOOGLE_CLIENT_ID || "";
// Replies to LastPick e-mails go here.
export const MAIL_REPLY_TO = env.MAIL_REPLY_TO || "support@lastpick.in";

// Cloudflare R2 (photos, videos, files). Without these, files are kept in the database (tests, local runs).
export const R2_ACCOUNT_ID = env.R2_ACCOUNT_ID || env.CLOUDFLARE_ACCOUNT_ID || "";
export const R2_ACCESS_KEY_ID = env.R2_ACCESS_KEY_ID || "";
export const R2_SECRET_ACCESS_KEY = env.R2_SECRET_ACCESS_KEY || "";
export const R2_BUCKET = env.R2_BUCKET || "lastpick-photos";
export const R2_ENDPOINT = env.R2_ENDPOINT || (R2_ACCOUNT_ID ? `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : "");
