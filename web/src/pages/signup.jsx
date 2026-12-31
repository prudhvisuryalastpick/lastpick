// Sign-up (customer and partner apps).
// Customer: one short page (name, e-mail, password, one consent tick) -> verify (e-mail code) -> done. No mobile number
// (31 Dec 2026), and "Continue with Google" at the top.
// Partner: 1 Owner (same fields) -> 2 Verify -> 3 Shop (business type tiles, shop photo, consent) -> done.
// Before any code is sent, "Are these correct?" shows the mobile and e-mail together.
// The mobile is checked by the person sending "LastPick code 123456" to our WhatsApp (server "reply" mode);
// without it (mode off) only the e-mail code is asked. The Terms open in a reader that must be scrolled to the end.
import { useEffect, useState } from "react";
import { api } from "../api/index.js";
import { GuideBox, OtpBoxes, Sheet, WaReplyBox, signupGuide } from "../components.jsx";
import { APP_NAME, CATEGORIES, IS_OWNER_APP } from "../lib/config.js";
import { CatGlyph } from "../lib/icons.jsx";
import { errText, indianPhone, mobileProblem, prettyPhone, typePhone } from "../lib/format.js";
import { navigate, useApp } from "../state.jsx";
import { BIZ_TYPE_KEY, CodeTimer, GoogleButton, markWelcomed } from "./auth.jsx";
import { TermsBox, consentPayload } from "./privacy.jsx";
import { partnerTermsSections, partnerTermsText, partnerTermsTitle } from "../lib/terms.js";

export const Eye = ({ off }) => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{off
  ? <><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" /><path d="M9.4 5.2A9.8 9.8 0 0 1 12 5c4.5 0 8.3 3 9.5 7a10 10 0 0 1-2.4 3.9M6.6 6.6A10 10 0 0 0 2.5 12c1.2 4 5 7 9.5 7a9.9 9.9 0 0 0 5.4-1.6" /><path d="M3 3l18 18" /></>
  : <><path d="M2.5 12C3.7 8 7.5 5 12 5s8.3 3 9.5 7c-1.2 4-5 7-9.5 7s-8.3-3-9.5-7z" /><circle cx="12" cy="12" r="3" /></>}</svg>;

export function SignUp({ onLogin }) {
  const { toast, refresh, config } = useApp();
  // 31 Dec 2026: customers sign up without a mobile number (name, e-mail, password, or Google); partners still give
  // and verify theirs, because customers call them on it
  const askPhone = IS_OWNER_APP;
  const replyMode = askPhone && !!config?.phoneCodes && config?.phoneMode === "reply";
  const emailCodes = !!config?.emailCodes;
  const [page, setPage] = useState("form"); // form | verify | shop (partner)
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [password2, setPassword2] = useState("");
  const [showPw2, setShowPw2] = useState(false);
  const [consent, setConsent] = useState({ adult: false, read: false, doc: null });
  const [reader, setReader] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // verification
  const [otp, setOtp] = useState("");
  const [emailOk, setEmailOk] = useState(emailCodes ? "" : "ok");
  const [emailSentAt, setEmailSentAt] = useState(0);
  const [waStart, setWaStart] = useState(null);
  const [waDone, setWaDone] = useState(!replyMode);
  const [phoneCode, setPhoneCode] = useState("");
  // partner shop
  const [bizType, setBizType] = useState(() => { try { return localStorage.getItem(BIZ_TYPE_KEY) || ""; } catch { return ""; } });
  const [photo, setPhoto] = useState("");

  const pickPhoto = async (file) => {
    if (!file) return;
    if (!/^image\//.test(file.type)) return setErr("Please choose a photo");
    try { setPhoto(await api.profilePhotoFrom(file)); setErr(""); } catch { setErr("Couldn't read that photo. Try another one."); }
  };
  const consentOk = consent.adult && consent.read;
  const formProblem = () => {
    if (name.trim().length < 2) return IS_OWNER_APP ? "Enter the owner's name" : "Enter your name";
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return "Enter a valid e-mail";
    if (askPhone && mobileProblem(mobile)) return mobileProblem(mobile);
    if (password.length < 8) return "Password must be at least 8 characters";
    if (password2 !== password) return "Passwords don't match. Type the same password in both boxes.";
    if (!IS_OWNER_APP && !consentOk) return consent.read ? "Tick the box to agree to the Terms" : "Open the Terms and read them to the end, then tick the box";
    return "";
  };
  const checkEmail = async (code) => {
    setErr("");
    try { await api.checkEmailCode(email, code); setEmailOk("ok"); } catch (x) { setEmailOk("bad"); setErr(errText(x)); }
  };
  // send both codes (after "Are these correct?")
  const sendCodes = async () => {
    setConfirm(false); setBusy(true); setErr("");
    try {
      if (emailCodes) { await api.sendEmailOtp(email); setEmailSentAt(Date.now()); setEmailOk(""); setOtp(""); }
      if (replyMode) { const r = await api.sendSmsOtp(mobile, true); setWaStart(r); setWaDone(false); setPhoneCode(""); }
      if (!emailCodes && !replyMode) { await finish(); return; }
      setPage("verify"); window.scrollTo({ top: 0 });
    } catch (x) { setErr(errText(x)); }
    setBusy(false);
  };
  const finish = async () => {
    setBusy(true); setErr("");
    try {
      try { if (IS_OWNER_APP) localStorage.setItem(BIZ_TYPE_KEY, bizType); } catch { /* ignore */ }
      await api.signUp({ email, password, name: name.trim(), phone: askPhone ? mobile : undefined, consent: consentPayload({ ...consent, agree: true }), otp: otp.trim(), phoneOtp: replyMode ? phoneCode : undefined, photo: IS_OWNER_APP ? photo : undefined, waOptIn: replyMode ? true : undefined });
      // partners read their category's Partner Agreement here (step 3), so it isn't asked again later
      if (IS_OWNER_APP && consent.doc) await api.recordConsent("partner", { items: ["genuine-offers", "categories", "licences", "number-visible", "customer-data-use"], readFull: true, docText: consent.doc.text, docHash: consent.doc.hash }).catch(() => {});
      markWelcomed(); toast(IS_OWNER_APP ? "Account created. Now add your shop's name and address." : "Account created. Welcome!");
      await refresh();
      if (IS_OWNER_APP) navigate("/owner/business");
    } catch (x) { setErr(errText(x)); }
    setBusy(false);
  };
  const onFormNext = async (e) => {
    e?.preventDefault();
    const p = formProblem(); if (p) return setErr(p);
    // already registered? say so on this screen, before any code is sent
    setBusy(true);
    try {
      const a = await api.signUpAvailable(email.trim(), askPhone ? mobile : "");
      if (a?.emailTaken || a?.phoneTaken) {
        setBusy(false);
        return setErr(`${a.emailTaken && a.phoneTaken ? "This e-mail and mobile number are" : a.emailTaken ? "This e-mail is" : "This mobile number is"} already registered. Log in instead (the same account works in the customer and partner apps).`);
      }
    } catch { /* if the check fails, the server still checks before creating the account */ }
    setBusy(false);
    setErr(""); setConfirm(true);
  };
  const onVerifyNext = () => {
    if (emailCodes && emailOk !== "ok") return setErr("Enter the 6-digit code from your e-mail first");
    if (!waDone) return setErr("Send the WhatsApp message first, then come back here");
    setErr("");
    if (IS_OWNER_APP) { setPage("shop"); window.scrollTo({ top: 0 }); } else finish();
  };
  const onShopNext = () => {
    if (!bizType) return setErr("Choose what you sell");
    if (!photo) return setErr("Add a photo of your shop");
    if (!consentOk) return setErr(consent.read ? "Tick the box to agree to the Terms" : "Open the Partner Terms and read them to the end, then tick the box");
    finish();
  };
  // Dec 2026: any problem shows as a guide box at the top of the step (what's wrong and what to do), and the box to
  // fix gets a red outline. The page scrolls up so the guide is seen.
  const guide = signupGuide(err);
  useEffect(() => { if (err) { try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch { /* ignore */ } } }, [err]);
  const need = (id) => (guide?.field === id ? " need" : "");
  const back = () => { setErr(""); setPage(page === "shop" ? "verify" : "form"); };
  const stepNo = page === "form" ? 1 : page === "verify" ? 2 : 3;

  const consentRow = (
    <label className={"su-consent" + need("su-consent")}>
      <input type="checkbox" checked={consentOk} onChange={(e) => { if (IS_OWNER_APP && !bizType) { setErr("Choose what you sell first"); return; } if (!consent.read) { setReader(true); return; } setConsent({ ...consent, adult: e.target.checked }); }} />
      <span>I'm 18+ and agree to the <button type="button" className="link" onClick={(e) => { e.preventDefault(); if (IS_OWNER_APP && !bizType) { setErr("Choose what you sell first"); return; } setReader(true); }}>{IS_OWNER_APP ? "Partner Agreement" : "Terms"}</button> and <a className="link" href="#/privacy" target="_blank" rel="noopener noreferrer">Privacy notice</a>{consent.read ? "" : " (tap Terms to read)"}</span>
    </label>
  );
  const field = (id, label, input, hint) => <div className={"su-fld" + need(id)}><label htmlFor={id}>{label}</label>{input}{hint && <span className="su-hint">{hint}</span>}</div>;

  return (
    <div className={"su" + (IS_OWNER_APP ? " partner" : "")}>
      {IS_OWNER_APP && <div className="su-steps">
        <div className="row" style={{ alignItems: "center", gap: 12 }}>
          {page !== "form" && <button type="button" className="link small" style={{ padding: 0 }} onClick={back}>‹ Back</button>}
          <b style={{ marginLeft: "auto" }}>Step {stepNo} of 3 · {page === "form" ? "Owner" : page === "verify" ? "Verify" : "Shop"}</b>
        </div>
        <div className="su-bars">{[1, 2, 3].map((i) => <i key={i} className={i <= stepNo ? "on" : ""} />)}</div>
      </div>}
      <GuideBox guide={guide} />

      {page === "form" && <form onSubmit={onFormNext} className="su-form">
        <h1>{IS_OWNER_APP ? "Your account" : "Create account"}</h1>
        <p className="lead">{IS_OWNER_APP ? (replyMode ? "You log in with these. We check the e-mail and WhatsApp next." : "You log in with these. We check the e-mail next.") : "Today's deals from shops near you. Free, always."}</p>
        <GoogleButton onError={setErr} divider="or sign up with your e-mail" />
        {field("su-name", IS_OWNER_APP ? "Owner name" : "Name", <input id="su-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Shanthan" />)}
        {field("su-email", "E-mail", <input id="su-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@gmail.com" />)}
        {askPhone && field("su-phone", replyMode ? "WhatsApp number" : "Shop's mobile number", <div className="su-pfx"><b>+91</b><span className="sep" /><input id="su-phone" inputMode="numeric" autoComplete="tel-national" maxLength={14} value={typePhone(mobile)} onChange={(e) => setMobile(typePhone(e.target.value))} placeholder="98765 43210" /><span className="wa" aria-hidden="true">●</span></div>,
          IS_OWNER_APP ? "Customers call you on this number about your offers." : "We'll check it with one WhatsApp message. Shops never see it.")}
        {field("su-pass", "Password (8+ characters)", <div className="su-pfx"><input id="su-pass" type={showPw ? "text" : "password"} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /><button type="button" className="eye" aria-label={showPw ? "Hide password" : "Show password"} onClick={() => setShowPw(!showPw)}><Eye off={!showPw} /></button></div>)}
        {field("su-pass2", "Confirm password", <div className="su-pfx"><input id="su-pass2" type={showPw2 ? "text" : "password"} autoComplete="new-password" value={password2} onChange={(e) => setPassword2(e.target.value)} aria-describedby="su-pass2-hint" /><button type="button" className="eye" aria-label={showPw2 ? "Hide password" : "Show password"} onClick={() => setShowPw2(!showPw2)}><Eye off={!showPw2} /></button></div>)}
        {password2 && <div id="su-pass2-hint" className="small" role="status" style={{ marginTop: -6, fontWeight: 600, color: password2 === password ? "var(--ok)" : "var(--bad)" }}>{password2 === password ? "✓ Passwords match" : "Passwords don't match yet"}</div>}
        {!IS_OWNER_APP && consentRow}
        <button className="btn main" disabled={busy}>{busy ? "Please wait…" : IS_OWNER_APP ? "Next: verify" : "Create account"}</button>
        {!IS_OWNER_APP && (emailCodes || replyMode) && <div className="su-note">Next: a quick e-mail code{replyMode ? " and WhatsApp check" : ""}</div>}
        <button type="button" className="link" onClick={onLogin}>Already have an account? Log in</button>
      </form>}

      {page === "verify" && <div className="su-form">
        <h1>{IS_OWNER_APP ? (replyMode ? "Verify e-mail and WhatsApp" : "Verify your e-mail") : "Verify it's you"}</h1>
        <p className="lead">{IS_OWNER_APP ? (replyMode ? "Two quick checks keep fake shops out of LastPick." : "A quick check keeps fake accounts out of LastPick.") : "Last step. It takes about 30 seconds."}</p>
        {emailCodes && <div className={"vbox" + need("su-otp")}>
          <div className="vh"><b>Code from your e-mail</b><span className={"vs " + (emailOk === "ok" ? "ok" : emailOk === "bad" ? "bad" : "wait")}>{emailOk === "ok" ? "✓ Correct" : emailOk === "bad" ? "✗ Not right" : "Enter code"}</span></div>
          <div className="vsub">Sent to {email.trim()}</div>
          <OtpBoxes id="su-otp" value={otp} state={emailOk} autoFocus onChange={(v) => { setOtp(v); setEmailOk(""); if (v.length === 6) checkEmail(v); }} />
          <CodeTimer sentAt={emailSentAt} hint="Didn't get it? Check spam." onResend={async () => { try { await api.sendEmailOtp(email); setOtp(""); setEmailOk(""); setEmailSentAt(Date.now()); toast("New e-mail code sent"); } catch (x) { setErr(errText(x)); } }} />
        </div>}
        {replyMode && waStart && <WaReplyBox compact={!IS_OWNER_APP} start={waStart} phone={mobile} verified={waDone}
          onVerified={(c) => { setPhoneCode(c); setWaDone(true); toast("Mobile number verified"); }}
          onNewCode={async () => { try { const r = await api.sendSmsOtp(mobile, true); setWaStart(r); setWaDone(false); setPhoneCode(""); toast("New code ready"); } catch (x) { setErr(errText(x)); } }} />}
        <button type="button" className="btn main" disabled={busy} onClick={onVerifyNext}>{busy ? "Please wait…" : IS_OWNER_APP ? "Next: your shop" : "Verify and finish"}</button>
        <button type="button" className="link small" onClick={back}>{askPhone ? "Change e-mail or mobile number" : "Change e-mail"}</button>
      </div>}

      {page === "shop" && <div className="su-form">
        <h1>Your shop</h1>
        <p className="lead">Our team checks these before your offers go live.</p>
        <div className={"su-fld" + need("su-tiles")}><label>What do you sell?</label>
          <div className="su-tiles" role="radiogroup" aria-label="Business type">
            {CATEGORIES.map((c) => <button type="button" key={c.id} role="radio" aria-checked={bizType === c.id} className={bizType === c.id ? "on" : ""} onClick={() => { if (bizType !== c.id) setConsent((x) => ({ ...x, read: false, adult: false, doc: null })); setBizType(c.id); }}>
              <CatGlyph category={c.id} size={22} stroke={1.9} /><span>{c.short || c.label.replace(/\s*\(.*\)$/, "")}</span></button>)}
          </div></div>
        <label className={"su-photo" + need("su-photo")}>
          {photo ? <img src={photo} alt="Your shop" /> : <span className="ph" aria-hidden="true">📷</span>}
          <span><b>Shop photo</b><small>From the front, with your name board. Only our team sees it.</small><em>{photo ? "Change photo" : "Take photo or upload"}</em></span>
          <input type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => pickPhoto(e.target.files?.[0])} />
        </label>
        {consentRow}
        <button type="button" className="btn main" disabled={busy} onClick={onShopNext}>{busy ? "Creating…" : "Create partner account"}</button>
      </div>}

      {confirm && <Sheet onClose={() => setConfirm(false)}>
        <div style={{ display: "flex", flexDirection: "column", gap: 14, padding: "6px 4px" }}>
          <h2 style={{ margin: 0, fontFamily: "var(--font-h)" }}>Are these correct?</h2>
          <p className="muted" style={{ margin: 0, lineHeight: 1.5 }}>{replyMode ? "We'll e-mail you a 6-digit code, and you'll verify your number with one WhatsApp message." : "We'll send your code here."} Please check {askPhone ? "both" : "it"}.</p>
          {askPhone && <div className="confirmrow"><span className="ci" aria-hidden="true">📱</span><div><small>{replyMode ? "WhatsApp number" : "Shop's mobile number"}</small><b>{prettyPhone(indianPhone(mobile) || mobile)}</b></div></div>}
          <div className="confirmrow"><span className="ci" aria-hidden="true">✉️</span><div><small>E-mail</small><b>{email.trim()}</b></div></div>
          <button className="btn main" disabled={busy} onClick={sendCodes}>{askPhone ? "Yes, both are correct" : "Yes, it's correct"}</button>
          <button className="btn ghost" onClick={() => { setConfirm(false); setTimeout(() => document.getElementById(askPhone ? "su-phone" : "su-email")?.focus(), 50); }}>{askPhone ? "No, edit them" : "No, edit it"}</button>
        </div>
      </Sheet>}
      {reader && <Sheet onClose={() => setReader(false)}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {IS_OWNER_APP && bizType
            ? <TermsBox key={bizType} title={partnerTermsTitle(bizType)} sections={partnerTermsSections(bizType)} getText={() => partnerTermsText(bizType)} read={consent.read} onRead={(doc) => setConsent((c) => ({ ...c, read: true, doc }))} />
            : <TermsBox read={consent.read} onRead={(doc) => setConsent((c) => ({ ...c, read: true, doc }))} />}
          <button className="btn main" disabled={!consent.read} onClick={() => { setConsent((c) => ({ ...c, adult: true })); setReader(false); }}>{consent.read ? "I'm 18+ and I agree" : "Scroll to the end to agree"}</button>
        </div>
      </Sheet>}
    </div>
  );
}
