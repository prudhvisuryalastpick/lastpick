// sendEmail: Zoho ZeptoMail first, Brevo as the backup when ZeptoMail fails (owner's choice, Dec 2026).
import test from "node:test";
import assert from "node:assert/strict";

process.env.MAIL_FROM = "LastPick <support@lastpick.in>";
process.env.BREVO_API_KEY = "test-key";
process.env.ZEPTOMAIL_TOKEN = "Zoho-enczapikey zepto-test";
const { sendEmail, mailProvider } = await import("../src/mail.js");

// answers per sender: a list of statuses, the last one repeats; "drop" = connection reset
function fakeSenders({ brevo = [201], zepto = [201] }) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const who = String(url).includes("brevo") ? "brevo" : "zepto";
    calls.push({ who, init });
    const list = who === "brevo" ? brevo : zepto;
    const s = list[Math.min(calls.filter((c) => c.who === who).length - 1, list.length - 1)];
    if (s === "drop") throw new Error("connection reset");
    return new Response(s === 201 ? "{}" : "upstream connect error. reset reason: overflow", { status: s });
  };
  return calls;
}
const fast = { delays: [1, 1] };
const who = (calls) => calls.map((c) => c.who).join(",");

test("both senders set up, ZeptoMail first", () => assert.equal(mailProvider(), "zeptomail+brevo"));

test("ZeptoMail fine: only ZeptoMail is used, with the right sender, address and token", async () => {
  const calls = fakeSenders({});
  await sendEmail("a@b.in", "123456 is your LastPick code", "Your code", fast);
  assert.equal(who(calls), "zepto");
  const z = calls[0].init;
  assert.equal(z.headers.Authorization, "Zoho-enczapikey zepto-test");
  const body = JSON.parse(z.body);
  assert.deepEqual(body.from, { address: "support@lastpick.in", name: "LastPick" });
  assert.equal(body.to[0].email_address.address, "a@b.in");
  assert.equal(body.subject, "123456 is your LastPick code");
  assert.equal(body.textbody, "Your code");
});

test("a short ZeptoMail blip is retried once and goes out through ZeptoMail", async () => {
  const calls = fakeSenders({ zepto: [503, 201] });
  await sendEmail("a@b.in", "s", "t", fast);
  assert.equal(who(calls), "zepto,zepto");
});

test("ZeptoMail down: Brevo sends it", async () => {
  const calls = fakeSenders({ zepto: [503] });
  await sendEmail("a@b.in", "s", "t", fast);
  assert.equal(who(calls), "zepto,zepto,brevo");
});

test("ZeptoMail refuses outright (sender not verified, 401): Brevo sends it straight away", async () => {
  const calls = fakeSenders({ zepto: [401] });
  await sendEmail("a@b.in", "s", "t", fast);
  assert.equal(who(calls), "zepto,brevo");
});

test("both busy: fails marked busy, after ZeptoMail 2 tries and Brevo 3 tries", async () => {
  const calls = fakeSenders({ zepto: [503], brevo: ["drop"] });
  await assert.rejects(sendEmail("a@b.in", "s", "t", fast), (e) => e.busy === true && /Brevo/.test(e.message) && /ZeptoMail/.test(e.message));
  assert.equal(who(calls), "zepto,zepto,brevo,brevo,brevo");
});

test("both refuse for real: fails, not marked busy", async () => {
  fakeSenders({ brevo: [400], zepto: [400] });
  await assert.rejects(sendEmail("a@b.in", "s", "t", fast), (e) => e.busy === false);
});

test("only: tests one sender alone (the mail_test job)", async () => {
  const calls = fakeSenders({});
  await sendEmail("a@b.in", "s", "t", { ...fast, only: "brevo" });
  assert.equal(who(calls), "brevo");
});
