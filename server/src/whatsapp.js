// WhatsApp messages through Meta's WhatsApp Cloud API (graph.facebook.com), with approved message templates.
//  - Login codes: an "Authentication" template (Meta's standard one-time-code template with a "Copy code" button).
//  - Account updates (approved, receipt, …): an optional "Utility" template with two variables: name and the update.
// Settings (Supabase function secrets, set by the deploy from GitHub):
//   WA_PHONE_NUMBER_ID  the phone number ID from Meta (WhatsApp -> API setup)
//   WA_ACCESS_TOKEN     a permanent System User token with the whatsapp_business_messaging permission
//   WA_OTP_TEMPLATE     name of the approved authentication template (default lastpick_otp), language WA_LANG (default en)
//   WA_UPDATE_TEMPLATE  name of the approved utility template for updates (optional; empty = no update messages)
import crypto from "node:crypto";
import { Buffer } from "node:buffer";
import { WA_ACCESS_TOKEN, WA_API_BASE, WA_API_VERSION, WA_APP_SECRET, WA_BUSINESS_NUMBER, WA_LANG, WA_OTP_TEMPLATE, WA_PHONE_NUMBER_ID, WA_UPDATE_TEMPLATE, WA_WEBHOOK_TOKEN } from "./config.js";

export const whatsappOn = () => !!(WA_PHONE_NUMBER_ID && WA_ACCESS_TOKEN);
// "Send us the code on WhatsApp": needs our number, the app secret (to trust the webhook) and the webhook token
export const inboundOn = () => !!(WA_BUSINESS_NUMBER && WA_APP_SECRET && WA_WEBHOOK_TOKEN);
// the message the customer sends us, and the wa.me link that opens WhatsApp with it typed in
// The partner app's message says "partner", so our WhatsApp reply can link back to the right app.
export const inboundText = (code, app = "customer") => `LastPick ${app === "partner" ? "partner " : ""}code ${code}`;
export const appUrl = (text) => (/partner\s+code/i.test(String(text || "")) ? "https://partner.lastpick.in" : "https://customer.lastpick.in");
export const inboundLink = (code, app = "customer") => `https://wa.me/${WA_BUSINESS_NUMBER}?text=${encodeURIComponent(inboundText(code, app))}`;
// Meta signs every webhook with the app secret (header X-Hub-Signature-256: sha256=<hex of the raw body>)
export function webhookSignatureOk(raw, header) {
  if (!WA_APP_SECRET) return false;
  const want = "sha256=" + crypto.createHmac("sha256", WA_APP_SECRET).update(raw || "").digest("hex");
  const got = String(header || "");
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
// a plain text reply; allowed (and free) within 24 hours of the customer messaging us
export async function replyText(to, text) {
  if (!whatsappOn()) return;
  try {
    await fetch(`${WA_API_BASE}/${WA_API_VERSION}/${WA_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${WA_ACCESS_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: String(to).replace(/\D/g, ""), type: "text", text: { body: text } }),
    });
  } catch { /* the reply is only a courtesy */ }
}

async function send(to, template) {
  if (!whatsappOn()) throw new Error("WhatsApp is not set up");
  const r = await fetch(`${WA_API_BASE}/${WA_API_VERSION}/${WA_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${WA_ACCESS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: String(to).replace(/\D/g, ""), type: "template", template }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`WhatsApp failed (${r.status}): ${JSON.stringify(j?.error || j).slice(0, 300)}`);
  return j;
}

// The 6-digit login code. Authentication templates take the code in the body and in the "Copy code" button.
export function sendWhatsAppCode(to, code) {
  return send(to, {
    name: WA_OTP_TEMPLATE, language: { code: WA_LANG },
    components: [
      { type: "body", parameters: [{ type: "text", text: code }] },
      { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
    ],
  });
}

// An account update (business approved, payment received, …): "Hi {{1}}, … {{2}}".
// WhatsApp is used ONLY to verify mobile numbers while reply mode is on: every other message goes by e-mail (Brevo)
export const updatesOn = () => whatsappOn() && !!WA_UPDATE_TEMPLATE && !inboundOn();
export function sendWhatsAppUpdate(to, name, text) {
  if (!updatesOn()) throw new Error("WhatsApp updates are not set up");
  // WhatsApp template variables can't contain new lines or many spaces in a row
  const clean = (s, n) => String(s || "").replace(/\s*\n+\s*/g, " · ").replace(/ {4,}/g, "   ").trim().slice(0, n);
  return send(to, {
    name: WA_UPDATE_TEMPLATE, language: { code: WA_LANG },
    components: [{ type: "body", parameters: [{ type: "text", text: clean(name, 60) || "there" }, { type: "text", text: clean(text, 900) }] }],
  });
}
