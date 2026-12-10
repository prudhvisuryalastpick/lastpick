// Sends e-mail (sign-up codes, password resets, approvals, payment receipts) through Brevo only.
// BREVO_API_KEY is the Brevo API key; MAIL_FROM is the sender, e.g. "LastPick <support@lastpick.in>"
// (a sender or domain verified in Brevo).
import { BREVO_API_KEY, MAIL_FROM, MAIL_REPLY_TO } from "./config.js";

function parseFrom(from) {
  const m = String(from).match(/^\s*(.*?)\s*<\s*([^>]+)\s*>\s*$/);
  return m ? { name: m[1] || "LastPick", email: m[2] } : { name: "LastPick", email: String(from).trim() };
}

export const mailProvider = () => (MAIL_FROM && BREVO_API_KEY ? "brevo" : "");

// SMS codes are not used. Kept so older callers fail clearly.
export async function sendSms() { throw new Error("SMS is not set up"); }

// Brevo sometimes refuses for a moment when its own servers are overloaded (503 "overflow", Dec 2026).
// Those short blips, rate limits and network drops are tried again (3 tries, 1 s then 2 s apart);
// a real refusal (bad key, bad address: 4xx) is not. err.busy = true marks "Brevo was busy", so the
// code-sending screen can tell the person to try again or use WhatsApp.
export const MAIL_RETRY_DELAYS = [1000, 2000];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function sendEmail(to, subject, text, { delays = MAIL_RETRY_DELAYS } = {}) {
  if (!mailProvider()) throw new Error("E-mail is not set up (BREVO_API_KEY or MAIL_FROM missing)");
  const body = JSON.stringify({ sender: parseFrom(MAIL_FROM), replyTo: { email: MAIL_REPLY_TO }, to: [{ email: to }], subject, textContent: text });
  let last, retryable;
  for (let attempt = 0; ; attempt++) {
    retryable = true;
    try {
      const r = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": BREVO_API_KEY, "Content-Type": "application/json", Accept: "application/json" },
        body,
      });
      if (r.ok) return;
      retryable = r.status === 429 || r.status >= 500;
      last = new Error(`E-mail (Brevo) failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
    } catch (e) {
      last = new Error(`E-mail (Brevo) failed (network): ${e.message}`);
    }
    if (!retryable || attempt >= delays.length) break;
    await wait(delays[attempt]);
  }
  last.busy = retryable;
  throw last;
}
