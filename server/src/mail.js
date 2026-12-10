// Sends e-mail (sign-up codes, password resets, approvals, payment receipts).
// Zoho ZeptoMail first (ZEPTOMAIL_TOKEN: cheaper, pay per e-mail), Brevo (BREVO_API_KEY) as the backup, used
// automatically when ZeptoMail fails (owner's choice, 10 Dec 2026, after Brevo refused every e-mail for over
// half an hour with 503 "overflow" on launch day).
// MAIL_FROM is the sender, e.g. "LastPick <support@lastpick.in>": that domain must be verified in both.
import { BREVO_API_KEY, MAIL_FROM, MAIL_REPLY_TO, ZEPTOMAIL_TOKEN, ZEPTOMAIL_URL } from "./config.js";
import { log } from "./log.js";

function parseFrom(from) {
  const m = String(from).match(/^\s*(.*?)\s*<\s*([^>]+)\s*>\s*$/);
  return m ? { name: m[1] || "LastPick", email: m[2] } : { name: "LastPick", email: String(from).trim() };
}

// the senders that are set up, in the order they are tried
const providers = () => (MAIL_FROM ? [ZEPTOMAIL_TOKEN && "zeptomail", BREVO_API_KEY && "brevo"].filter(Boolean) : []);
export const mailProvider = () => providers().join("+");

// SMS codes are not used. Kept so older callers fail clearly.
export async function sendSms() { throw new Error("SMS is not set up"); }

const NAMES = { brevo: "Brevo", zeptomail: "ZeptoMail" };
function request(provider, to, subject, text) {
  const from = parseFrom(MAIL_FROM);
  if (provider === "brevo") {
    return fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": BREVO_API_KEY, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ sender: from, replyTo: { email: MAIL_REPLY_TO }, to: [{ email: to }], subject, textContent: text }),
    });
  }
  return fetch(ZEPTOMAIL_URL, {
    method: "POST",
    headers: { Authorization: `Zoho-enczapikey ${ZEPTOMAIL_TOKEN}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      from: { address: from.email, name: from.name }, reply_to: [{ address: MAIL_REPLY_TO }],
      to: [{ email_address: { address: to } }], subject, textbody: text,
    }),
  });
}

// Short blips, rate limits and network drops are tried again; a real refusal (bad key, bad address: 4xx) is not.
// With a backup set up, the first sender gets one quick second try and then the backup takes over, so the person waits
// a few seconds at most. err.busy = true when the failure looks temporary ("try again in a minute").
export const MAIL_RETRY_DELAYS = [1000, 2000];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function sendWith(provider, to, subject, text, delays) {
  let last, retryable;
  for (let attempt = 0; ; attempt++) {
    retryable = true;
    try {
      const r = await request(provider, to, subject, text);
      if (r.ok) return;
      retryable = r.status === 429 || r.status >= 500;
      last = new Error(`E-mail (${NAMES[provider]}) failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
    } catch (e) {
      last = new Error(`E-mail (${NAMES[provider]}) failed (network): ${e.message}`);
    }
    if (!retryable || attempt >= delays.length) break;
    await wait(delays[attempt]);
  }
  last.busy = retryable;
  throw last;
}

// only: "brevo" | "zeptomail" sends through that one sender (used by the "mail_test" job to test the backup)
export async function sendEmail(to, subject, text, { delays = MAIL_RETRY_DELAYS, only } = {}) {
  const list = only ? providers().filter((p) => p === only) : providers();
  if (!list.length) throw new Error("E-mail is not set up (MAIL_FROM and BREVO_API_KEY or ZEPTOMAIL_TOKEN missing)");
  const errors = [];
  for (let i = 0; i < list.length; i++) {
    const hasBackup = i < list.length - 1;
    try {
      await sendWith(list[i], to, subject, text, hasBackup ? delays.slice(0, 1) : delays);
      if (i > 0) log.warn("e-mail sent by the backup sender", { provider: list[i], primaryError: errors[0].message });
      return;
    } catch (e) { errors.push(e); }
  }
  const err = new Error(errors.map((e) => e.message).join(" | "));
  err.busy = errors.some((e) => e.busy);
  throw err;
}
