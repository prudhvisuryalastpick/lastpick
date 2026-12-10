// sendEmail retries when Brevo is briefly busy (503 "overflow", Dec 2026) and gives up at once on a real refusal.
import test from "node:test";
import assert from "node:assert/strict";

process.env.MAIL_FROM = "LastPick <support@lastpick.in>";
process.env.BREVO_API_KEY = "test-key";
const { sendEmail } = await import("../src/mail.js");

function fakeBrevo(statuses) {
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    const s = statuses[Math.min(calls.length - 1, statuses.length - 1)];
    if (s === "drop") throw new Error("connection reset");
    return new Response(s === 201 ? "{}" : "upstream connect error. reset reason: overflow", { status: s });
  };
  return calls;
}
const fast = { delays: [1, 1] };

test("a short Brevo blip is retried and the e-mail goes out", async () => {
  const calls = fakeBrevo([503, "drop", 201]);
  await sendEmail("a@b.in", "s", "t", fast);
  assert.equal(calls.length, 3);
});

test("Brevo busy on every try: gives up after 3 tries, marked busy", async () => {
  const calls = fakeBrevo([503]);
  await assert.rejects(sendEmail("a@b.in", "s", "t", fast), (e) => e.busy === true && /503/.test(e.message));
  assert.equal(calls.length, 3);
});

test("a real refusal (bad address) is not retried and not marked busy", async () => {
  const calls = fakeBrevo([400]);
  await assert.rejects(sendEmail("a@b.in", "s", "t", fast), (e) => e.busy === false && /400/.test(e.message));
  assert.equal(calls.length, 1);
});
