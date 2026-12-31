// Welcome, sign-in with a one-time code (mobile SMS or e-mail), password login for older accounts,
// and the one-time "complete your profile" step with consent for new accounts.
import { Brand } from "../lib/brand.jsx";
import { useEffect, useRef, useState } from "react";
import { api, isLive } from "../api/index.js";
import { DEMO_ACCOUNTS } from "../api/index.js";
import { GuideBox, Sheet, SocialLinks, Spinner, signupGuide } from "../components.jsx";
import { Eye, SignUp } from "./signup.jsx";
import { CATEGORIES, APP_NAME, IS_ADMIN_APP, IS_NATIVE, IS_OWNER_APP, IS_SUPPORT_APP, OTP_LOGIN, PLANS, SUPPORT_EMAIL } from "../lib/config.js";
import { errText, indianPhone, mobileProblem, prettyPhone, rupee, typePhone, validPhone } from "../lib/format.js";
import { goBack, navigate, useApp } from "../state.jsx";
import { ConsentBoxes, NOTICE_ITEMS, consentPayload } from "./privacy.jsx";
import { Icon, catStyle } from "../lib/icons.jsx";

export const markWelcomed = () => { try { localStorage.setItem("lastpick-welcomed", "1"); } catch { /* ignore */ } };
// partner sign-up: the business type chosen on the form, used to fill in the business details next
export const BIZ_TYPE_KEY = "lastpick-signup-biztype";
export const welcomed = () => { try { return localStorage.getItem("lastpick-welcomed") === "1"; } catch { return true; } };

// Opening animation for the customer app: radar rings, deal cards floating in, the categories locals post in.
const CFLOAT = [
  { cat: "stay", t: "Room for tonight", s: "Ends in 5 h · 3.4 km", o: "-47%", style: { left: 0, top: 10 } },
  { cat: "food", t: "Cakes at closing", s: "1.2 km · 7 left", o: "-50%", style: { right: 0, top: 36, animationDelay: ".8s" } },
  { cat: "beauty", t: "Salon slots today", s: "4 – 8 PM · 0.8 km", o: "-50%", style: { left: 0, bottom: 0, animationDelay: "1.6s" } },
  { cat: "photography", t: "Birthday photo shoot", s: "Studio · 2 km", o: "-30%", style: { right: 0, bottom: -14, animationDelay: ".4s" } },
];
const TRAIL = ["food", "stay", "beauty", "makeup", "photography", "fashion", "appliances", "ads"];

export function Welcome() {
  const { customersFree, signInOff } = useApp();
  const go = (to) => { markWelcomed(); navigate(to, { replace: true }); };
  if (IS_OWNER_APP) return <OwnerWelcome go={go} />;
  return (
    <div className="welcome cwel">
      <Brand light style={{ animation: "fadeUp .5s ease both" }} />
      <div className="radar" aria-hidden="true">
        <span className="ring" /><span className="ring r2" /><span className="core"><Icon d="place" size={40} stroke={1.8} /></span>
        {CFLOAT.map((f) => {
          const st = catStyle(f.cat);
          return <div key={f.t} className="floatcard" style={f.style}><span className="fi" style={{ background: st.tint, color: st.ink }}><Icon d={st.icon} size={20} stroke={2} /></span><i>{f.o}</i><b>{f.t}</b><span>{f.s}</span></div>;
        })}
      </div>
      <div style={{ marginTop: "auto", animation: "fadeUp .6s ease .2s both" }}>
        <span className="giftpill"><Icon d="clock" size={14} stroke={2.2} />Live offers, day and night</span>
        <h1>Deals from local businesses, near you.</h1>
        <p className="lead2">Discounts from local food places, hotels, salons, photographers, travel agencies and more, in all 59 districts of Andhra Pradesh and Telangana. Call the owner directly; every rupee stays local.</p>
        <div className="cattrail">{TRAIL.map((c, i) => <span key={c} style={{ animationDelay: `${0.5 + i * 0.08}s` }}><Icon d={catStyle(c).icon} size={14} stroke={2.2} />{catStyle(c).short}</span>)}</div>
        <p className="fine">{customersFree ? "Free for customers. No pass, nothing to pay." : `${PLANS.customer.name}: ${rupee(PLANS.customer.price)} for 30 days, or less on longer plans.`}</p>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 20, animation: "fadeUp .6s ease .35s both" }}>
        {signInOff ? <button className="btn main" onClick={() => go("/")}>See offers</button> : <>
        <button className="btn main" onClick={() => go("/login")}>Get started</button>
        <button className="btn line" onClick={() => go("/")}>Look around first</button></>}
      </div>
    </div>
  );
}

// Partner app opening animation: the same style as the customer app's, in the partner colours, with what a partner gets.
const PFLOAT = [
  { icon: "user", tint: "#FFEAD5", ink: "#9A3412", t: "3 customers interested", s: "Cakes at closing · today", o: "New", style: { left: 0, top: 10 } },
  { icon: "stay", tint: "#E0F2FE", ink: "#075985", t: "Room filled tonight", s: "Posted at 6 PM", o: "Sold", style: { right: 0, top: 36, animationDelay: ".8s" } },
  { icon: "eye", tint: "#EDE9FE", ink: "#5B21B6", t: "146 views today", s: "Customers within 30 km", o: "+38", style: { left: 0, bottom: 0, animationDelay: "1.6s" } },
  { icon: "shield", tint: "#DCFCE7", ink: "#166534", t: "Verified partner", s: "Checked by LastPick", o: "✔", style: { right: 0, bottom: -14, animationDelay: ".4s" } },
];
function OwnerWelcome({ go }) {
  const { freeMode } = useApp(); // free mode: nothing about plans or prices (Dec 2026)
  return (
    <div className="welcome cwel pwel">
      <Brand light style={{ animation: "fadeUp .5s ease both" }} />
      <div className="radar" aria-hidden="true">
        <span className="ring" /><span className="ring r2" /><span className="core"><Icon d="store" size={40} stroke={1.8} /></span>
        {PFLOAT.map((f) => <div key={f.t} className="floatcard" style={f.style}><span className="fi" style={{ background: f.tint, color: f.ink }}><Icon d={f.icon} size={20} stroke={2} /></span><i>{f.o}</i><b>{f.t}</b><span>{f.s}</span></div>)}
      </div>
      <div style={{ marginTop: "auto", animation: "fadeUp .6s ease .2s both" }}>
        <span className="giftpill"><Icon d="shield" size={14} stroke={2.2} />Verified local partners only</span>
        <h1>Fill today's empty slots, today.</h1>
        <p className="lead2">Post what's left today: rooms, tables, seats, salon chairs, closing-time stock. Customers within 30 km see it and call you directly. No commission on your sales.</p>
        <div className="cattrail">{TRAIL.map((c, i) => <span key={c} style={{ animationDelay: `${0.5 + i * 0.08}s` }}><Icon d={catStyle(c).icon} size={14} stroke={2.2} />{catStyle(c).short}</span>)}</div>
        {!freeMode && <p className="fine">{PLANS.owner.name}: from {rupee(PLANS.owner.packs[0].price)} for {PLANS.owner.packs[0].days} days.</p>}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 20, animation: "fadeUp .6s ease .35s both" }}>
        <button className="btn main" onClick={() => go("/login?start=signup")}>Register your business</button>
        <button className="btn line" onClick={() => go("/login")}>I have an account · Log in</button>
      </div>
    </div>
  );
}
// ------------------------------------------------------------------ Sign in
// "Continue with Google" (31 Dec 2026): customers and partners, website only (Google doesn't allow its sign-in inside app web views;
// the Play Store app gets it with its own Google sign-in later). Shown once Admin has set the Google client ID.
// A partner who signed up with Google (31 Dec 2026) gives the shop's mobile number first: customers call it.
export function ShopNumber() {
  const { profile, refresh, toast } = useApp();
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async (e) => {
    e?.preventDefault();
    if (mobileProblem(phone)) return setErr(mobileProblem(phone));
    setBusy(true); setErr("");
    try { await api.completeProfile({ name: profile?.name || "Partner", phone: phone.trim() }); await refresh(); toast("Saved"); } catch (x) { setErr(errText(x)); }
    setBusy(false);
  };
  return (
    <div className="auth">
      <Brand style={{ marginTop: 16 }} />
      <h1 style={{ marginTop: 20 }}>Your shop's mobile number</h1>
      <p className="lead">Customers call you on this number about your offers. One number per shop account.</p>
      <form onSubmit={save} style={{ marginTop: 18 }}>
        <div className="bigfield"><b style={{ fontSize: 17 }}>+91</b><span style={{ width: 1, height: 26, background: "var(--line)" }} />
          <input inputMode="numeric" autoComplete="tel-national" maxLength={14} value={typePhone(phone)} onChange={(e) => setPhone(typePhone(e.target.value))} placeholder="98765 43210" aria-label="Shop's mobile number" autoFocus /></div>
        {err && <div className="error" role="alert" style={{ marginTop: 10 }}>{err}</div>}
        <button className="btn main" style={{ marginTop: 18 }} disabled={busy}>{busy ? "Saving…" : "Continue"}</button>
      </form>
    </div>
  );
}

export function GoogleButton({ onError, divider = "or log in with your e-mail or mobile number" }) {
  const { config, toast } = useApp();
  const box = useRef(null);
  const clientId = config?.googleClientId;
  const native = typeof window !== "undefined" && !!window.Capacitor?.isNativePlatform?.();
  useEffect(() => {
    if (!clientId || native || IS_ADMIN_APP) return undefined;
    let gone = false;
    const draw = () => {
      if (gone || !window.google?.accounts?.id || !box.current) return;
      window.google.accounts.id.initialize({ client_id: clientId, ux_mode: "popup", callback: async ({ credential }) => {
        try { const r = await api.googleSignIn(credential); markWelcomed(); toast(r?.isNew ? "Welcome to LastPick!" : "Welcome back!"); }
        catch (e) { onError?.(errText(e)); }
      } });
      window.google.accounts.id.renderButton(box.current, { theme: "outline", size: "large", shape: "pill", text: "continue_with", width: Math.min(box.current.offsetWidth || 320, 400) });
    };
    if (window.google?.accounts?.id) draw();
    else {
      let s = document.getElementById("gsi-script");
      if (!s) { s = document.createElement("script"); s.id = "gsi-script"; s.src = "https://accounts.google.com/gsi/client"; s.async = true; document.head.appendChild(s); }
      s.addEventListener("load", draw);
    }
    return () => { gone = true; };
  }, [clientId, native]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!clientId || native || IS_ADMIN_APP) return null;
  return (
    <div className="gsignin">
      <div ref={box} className="gbtn" />
      <div className="ordiv"><span>{divider}</span></div>
    </div>
  );
}

export function Login({ next = "/", start }) {
  const { session, profile, toast, refresh, config, customersFree } = useApp();
  // Log in: e-mail or mobile + password; sign up with an e-mail code (Amazon SES).
  // WhatsApp login (mobile + WhatsApp code) is kept and used only when the server switches it on.
  const WA = !IS_ADMIN_APP && !!config?.whatsappLogin;
  // Partner app on Google Play: an admin can switch registration in the app off (the website always allows it)
  const signupClosed = IS_OWNER_APP && IS_NATIVE && config?.partnerAppSignup === false;
  const [step, setStep] = useState(start === "signup" && !IS_ADMIN_APP && !signupClosed ? "signup" : WA || OTP_LOGIN ? "enter" : "password"); // enter | code | password | reset | signup
  useEffect(() => { if (WA && step === "password") setStep("enter"); }, [WA]); // eslint-disable-line react-hooks/exhaustive-deps
  // Back: from a later step to the first step of this screen; from the first step to the previous page (or home)
  const firstStep = WA || OTP_LOGIN ? "enter" : "password";
  const back = () => {
    if (step !== firstStep && !(step === "signup" && start === "signup")) { setStep(firstStep); return; }
    if (IS_ADMIN_APP) return;
    goBack({ fallback: IS_OWNER_APP ? "/owner" : "/" });
  };
  const [method, setMethod] = useState("phone");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [showLoginPw, setShowLoginPw] = useState(false); // eye button on the password boxes
  const [resetPw2, setResetPw2] = useState(""); // reset password: type it twice
  const [showPw2R, setShowPw2R] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [wait, setWait] = useState(0);
  const [sentTo, setSentTo] = useState("");
  const [resetSent, setResetSent] = useState(false);
  const [resetSentAt, setResetSentAt] = useState(0); // forgot password: code e-mailed, now enter code + new password
  const codeRef = useRef();
  // why the user was logged out (e.g. logged in on another device): shown once
  const [reason] = useState(() => { try { const r = localStorage.getItem("lastpick-logout-reason"); localStorage.removeItem("lastpick-logout-reason"); return r || ""; } catch { return ""; } });
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);
  useEffect(() => { if (step === "code") setTimeout(() => codeRef.current?.focus(), 50); }, [step]);

  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [consent, setConsent] = useState({ adult: false, agree: false });
  const [bizType, setBizType] = useState(() => { try { return localStorage.getItem(BIZ_TYPE_KEY) || ""; } catch { return ""; } });
  const [otp, setOtp] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  // the e-mail code at sign-up has a 10-minute expiry and a 30-second resend wait
  const [emailSentAt, setEmailSentAt] = useState(0);
  // mobile check at sign-up with a code on WhatsApp (or SMS): only when the server says it's switched on
  const [phoneSkipped, setPhoneSkipped] = useState(false); // server couldn't send the WhatsApp code: e-mail code only
  const phoneWanted = !!config?.phoneCodes; // mobile must be checked too (WhatsApp/SMS code)
  const phoneOn = phoneWanted && !phoneSkipped;
  const viaWa = config?.phoneChannel === "whatsapp";
  const phoneWord = viaWa ? "WhatsApp" : "SMS";
  const [phoneCode, setPhoneCode] = useState("");
  const [phoneSentAt, setPhoneSentAt] = useState(0);
  // reply mode: the person sends the code to our WhatsApp (works while Meta hasn't approved our code template)
  const replyMode = config?.phoneMode === "reply";
  const [waStart, setWaStart] = useState(null);
  const [waDone, setWaDone] = useState(false);
  // verify first: mobile + e-mail are checked before the rest of the sign-up details are asked
  const verifyFirst = phoneOn && replyMode;
  const [details, setDetails] = useState(false);
  const [emailOk, setEmailOk] = useState(""); // "ok" | "bad" | "" : result of the Check button beside the e-mail code
  const [emailChecking, setEmailChecking] = useState(false);
  const checkEmail = async (code = otp) => {
    if (!/^\d{6}$/.test(String(code).trim())) return setErr("Enter the 6-digit code from the e-mail");
    setEmailChecking(true); setErr("");
    try { await api.checkEmailCode(email, code); setEmailOk("ok"); } catch (x) { setEmailOk("bad"); setErr(errText(x)); }
    setEmailChecking(false);
  };
  const [password2, setPassword2] = useState("");
  const [waOk, setWaOk] = useState(false); // agreed to get codes and account messages on WhatsApp
  // "Are these correct?" (mobile + e-mail) asked once before the codes are sent
  const [askMobile, setAskMobile] = useState(false);
  const mobileOk = useRef("");
  // partner app: a photo of the shop is required (KYC)
  const [photo, setPhoto] = useState("");
  const pickPhoto = async (file) => {
    if (!file) return;
    if (!/^image\//.test(file.type)) return setErr("Please choose a photo");
    try { setPhoto(await api.profilePhotoFrom(file)); setErr(""); } catch { setErr("Couldn't read that photo. Try another one."); }
  };
  if (session && profile && !profile.needsProfile) { setTimeout(() => navigate(next || "/", { replace: true }), 0); return <Spinner />; }

  const target = method === "phone" ? prettyPhone(indianPhone(phone) || phone) : email.trim();
  const send = async (e) => {
    e?.preventDefault(); setErr("");
    if (method === "phone" && !validPhone(phone)) return setErr("Please enter a valid Indian mobile number");
    if (method === "email" && !/^\S+@\S+\.\S+$/.test(email)) return setErr("Please enter a valid e-mail address");
    setBusy(true);
    try {
      const r = method === "phone" ? await api.sendPhoneOtp(phone) : await api.sendEmailOtp(email.trim());
      setSentTo(r?.to || ""); setCode(""); setStep("code"); setWait(30);
    } catch (x) { setErr(errText(x)); }
    setBusy(false);
  };
  const verify = async (c = code) => {
    if (c.length !== 6 || busy) return;
    setBusy(true); setErr("");
    try {
      const r = method === "phone" ? await api.verifyPhoneOtp(phone, c) : await api.verifyEmailOtp(email.trim(), c);
      await refresh();
      markWelcomed();
      toast(r.isNew ? "Verified. Just a few details and you're in." : "Welcome back!");
    } catch (x) { setErr(errText(x)); setCode(""); }
    setBusy(false);
  };
  const passwordLogin = async (e) => {
    e.preventDefault(); setErr("");
    // e-mail OR 10-digit Indian mobile number
    const id = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(id) && !validPhone(id)) return setErr("Enter your e-mail or 10-digit mobile number");
    setBusy(true);
    try {
      if (step === "reset" && !resetSent) {
        // forgot password, step 1: a 6-digit code to the e-mail (for a mobile number: to the e-mail on that account)
        const r = await api.sendResetCode(id); setResetSent(true); setResetSentAt(Date.now()); setCode(""); setPassword("");
        setSentTo(r?.to || id);
        toast(`We sent a 6-digit code to ${r?.to || id}`);
      } else if (step === "reset") {
        // step 2: code + new password -> password changed, other devices logged out, logged in here
        if (!/^\d{6}$/.test(code.trim())) { setBusy(false); return setErr("Enter the 6-digit code from the e-mail"); }
        if (password.length < 8) { setBusy(false); return setErr("New password must be at least 8 characters"); }
        if (resetPw2 !== password) { setBusy(false); return setErr("Passwords don't match. Type the same password in both boxes."); }
        await api.resetPassword(id, code.trim(), password);
        markWelcomed(); setResetSent(false); toast("Password changed. You're logged in.");
      } else { await api.signIn(id, password); markWelcomed(); toast("Welcome back!"); }
    } catch (x) { setErr(errText(x)); }
    setBusy(false);
  };
  const signUp = async (e) => {
    e?.preventDefault(); setErr(""); let skippedNow = false;
    const detailsNow = !verifyFirst || details;
    if (verifyFirst && codeSent && !details) {
      if (emailSentAt && emailOk !== "ok") return setErr("Enter the 6-digit code from the e-mail first");
      if (!waDone) return setErr("Send the WhatsApp message first (tap \"Open WhatsApp and send\"), then come back here.");
      setDetails(true); window.scrollTo({ top: 0, behavior: "smooth" }); return;
    }
    if (detailsNow && name.trim().length < 2) return setErr("Enter your name");
    if (mobileProblem(mobile)) return setErr(mobileProblem(mobile));
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setErr("Enter a valid e-mail");
    if (detailsNow && password.length < 8) return setErr("Password must be at least 8 characters");
    if (detailsNow && password2 !== password) return setErr("Passwords don't match. Type the same password in both boxes.");
    if (detailsNow && IS_OWNER_APP && !photo) return setErr("Please add a photo of your shop");
    if (phoneWanted && viaWa && !waOk) return setErr(replyMode ? "Please tick the WhatsApp box to verify your mobile number" : "Please tick the WhatsApp box to get your code on WhatsApp");
    if (detailsNow && IS_OWNER_APP && !bizType) return setErr("Choose your business type");
    if (detailsNow && (!consent.adult || !consent.agree || !consent.platform)) return setErr("Please tick the box to agree and continue");
    try { if (IS_OWNER_APP) localStorage.setItem(BIZ_TYPE_KEY, bizType); } catch { /* ignore */ }
    if (!codeSent && mobileOk.current !== mobile.replace(/\D/g, "") + "|" + email.trim().toLowerCase()) { setAskMobile(true); return; }
    setBusy(true);
    try {
      if (!codeSent) {
        // step 1: a 6-digit code to the e-mail (if e-mail codes aren't switched on, the account is created straight away).
        // A mobile number already registered is refused before any code is sent.
        const sent = await api.sendEmailOtp(email).then(() => true).catch((x) => { if (/switched on/i.test(errText(x))) return false; throw x; });
        if (sent) setEmailSentAt(Date.now());
        // and an SMS code to the mobile (when switched on)
        if (phoneOn) {
          try { const r = await api.sendSmsOtp(mobile, waOk); if (r?.skipped) { setPhoneSkipped(true); skippedNow = true; } else { setPhoneSentAt(Date.now()); if (r?.mode === "reply") { setWaStart(r); setWaDone(false); setPhoneCode(""); } } }
          catch (x) { setBusy(false); return setErr(errText(x)); }
        }
        if (sent || phoneOn) {
          setCodeSent(true);
          toast(sent && phoneOn && !skippedNow && replyMode ? "We sent a code to your e-mail. Now verify your mobile on WhatsApp." : sent && phoneOn && !skippedNow ? `We sent a code to your e-mail and a ${phoneWord} code to your mobile` : sent ? `We sent a 6-digit code to ${email.trim()}` : replyMode ? "Now verify your mobile on WhatsApp" : `We sent a ${phoneWord} code to your mobile`);
          setBusy(false); return;
        }
      } else {
        if (emailSentAt && !/^\d{6}$/.test(otp.trim())) { setBusy(false); return setErr("Enter the 6-digit code from the e-mail"); }
        if (phoneOn && replyMode && !waDone) { setBusy(false); return setErr("Send the WhatsApp message first (tap \"Open WhatsApp and send\"), then come back here."); }
        if (phoneOn && !/^\d{6}$/.test(phoneCode.trim())) { setBusy(false); return setErr(`Enter the 6-digit code from ${viaWa ? "WhatsApp" : "the SMS"}`); }
      }
      await api.signUp({ email, password, name: name.trim(), phone: mobile, consent: consentPayload(consent), otp: otp.trim(), phoneOtp: phoneOn ? phoneCode.trim() : undefined, photo: IS_OWNER_APP ? photo : undefined, waOptIn: phoneWanted && viaWa ? waOk : undefined });
      markWelcomed(); toast(IS_OWNER_APP ? "Account created. Now register your business." : "Account created. Welcome!");
      await refresh();
      if (IS_OWNER_APP) navigate("/owner/business");
    } catch (x) { setErr(errText(x)); }
    setBusy(false);
  };
  const demoLogin = async (a) => { setBusy(true); try { await api.signIn(a.email, a.password); markWelcomed(); } catch (x) { setErr(errText(x)); } setBusy(false); };

  return (
    <div className="auth">
      <div id="otp-captcha" />
      <div className="row">
        <button className="back" style={{ position: "static" }} aria-label="Back" onClick={back}>‹</button>
        {!IS_ADMIN_APP && <span className="gap" style={{ gap: 8, alignItems: "center" }}>
          <SocialLinks className="pill-icons" />
          <span className="trialpill">{IS_OWNER_APP ? "🛡️ Verified partners only" : "⏱️ Live deals, day and night"}</span>
        </span>}
      </div>
      <Brand style={{ marginTop: 16 }} />
      {step !== "signup" && <div style={{ marginTop: 14 }}><GuideBox guide={signupGuide(err)} /></div>}

      {step === "enter" && <>
        <h1>{IS_OWNER_APP ? "LastPick Partner" : `Welcome to ${APP_NAME}`}</h1>
        <p className="lead">{IS_OWNER_APP ? "Turn empty rooms, halls, seats, slots and leftover stock into sales. Log in or sign up with your mobile number." : "Log in or create an account with your mobile number. We send a 6-digit code on WhatsApp. No password to remember."}</p>
        <GoogleButton onError={setErr} />
        {!WA && <div className="tabs" role="tablist" aria-label="Sign in with" style={{ margin: "24px 0 0" }}>
          <button role="tab" aria-selected={method === "phone"} className={method === "phone" ? "on" : ""} onClick={() => { setMethod("phone"); setErr(""); }}>Mobile number</button>
          <button role="tab" aria-selected={method === "email"} className={method === "email" ? "on" : ""} onClick={() => { setMethod("email"); setErr(""); }}>E-mail</button>
        </div>}
        <form onSubmit={send} style={{ marginTop: 18, animation: "fadeUp .35s ease both" }} key={method}>
          {method === "phone" ? <>
            <label htmlFor="otp-phone" className="small" style={{ fontWeight: 600, color: "var(--muted)" }}>Mobile number</label>
            <div className="bigfield"><b style={{ fontSize: 17 }}>+91</b><span style={{ width: 1, height: 26, background: "var(--line)" }} />
              <input id="otp-phone" inputMode="numeric" autoComplete="tel-national" maxLength={14} value={typePhone(phone)} onChange={(e) => setPhone(typePhone(e.target.value))} placeholder="98765 43210" /></div>
            <div className="note">{WA ? "We'll send a 6-digit code to this number on WhatsApp. New here? Your account is created when you enter the code." : "We'll e-mail a 6-digit code to the address on your account."}</div>
          </> : <>
            <label htmlFor="otp-email" className="small" style={{ fontWeight: 600, color: "var(--muted)" }}>E-mail address</label>
            <div className="bigfield"><span aria-hidden="true">✉️</span>
              <input id="otp-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></div>
            <div className="note">We'll e-mail you a 6-digit code.</div>
          </>}
          <button className="btn main" style={{ marginTop: 18 }} disabled={busy}>{busy ? "Sending…" : "Send code →"}</button>
        </form>
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 24 }}>
          <div className="trust"><span className="ti" style={{ background: "var(--ok-soft)" }}>🛡️</span><div><b style={{ fontSize: 14 }}>Your number stays private</b><div className="muted small">A business sees it only when you tap "Share my number".</div></div></div>
          <div className="trust"><span className="ti" style={{ background: "var(--brand-soft)" }}>💳</span><div><b style={{ fontSize: 14 }}>{IS_OWNER_APP ? (config?.freeMode ? "Post today's offers for customers within 30 km" : `${PLANS.owner.tagline} · just ${PLANS.owner.perPost}`) : customersFree ? "Free for customers" : `${PLANS.customer.tagline} · just ${PLANS.customer.perDay}`}</b><div className="muted small">{IS_OWNER_APP ? "After we verify your business. Post up to 3 offers a day in your own category." : customersFree ? "No pass and nothing to pay. Just log in and call." : "Nothing is charged without asking you."}</div></div></div>
        </div>
        {!WA && <button className="link small" style={{ marginTop: 22, alignSelf: "center" }} onClick={() => { setStep("password"); setErr(""); }}>Have a password? Log in with e-mail and password</button>}
        {!isLive && <div style={{ marginTop: 18 }}>
          <div className="label-up" style={{ padding: "0 0 8px" }}>Demo accounts (demo mode only)</div>
          {DEMO_ACCOUNTS.map((a) => <button key={a.email} className="btn ghost" style={{ marginBottom: 8, justifyContent: "space-between" }} disabled={busy} onClick={() => demoLogin(a)}><span>{a.label}</span><span className="muted small">{a.email}</span></button>)}
        </div>}
      </>}

      {step === "code" && <>
        <div style={{ width: 64, height: 64, borderRadius: 20, background: WA ? "#25D366" : "var(--deep)", display: "grid", placeItems: "center", fontSize: 30, marginTop: 24 }}>{method === "phone" ? "💬" : "✉️"}</div>
        <h1>Enter the code</h1>
        <p className="lead">{WA ? <>Sent on <b style={{ color: "var(--ink)" }}>WhatsApp</b> to <b style={{ color: "var(--ink)" }}>{target}</b>. Open WhatsApp and tap "Copy code", or type it below.</> : method === "phone" ? <>For <b style={{ color: "var(--ink)" }}>{target}</b>, we e-mailed the code to <b style={{ color: "var(--ink)" }}>{sentTo || "the e-mail on your account"}</b>. Check spam if you don't see it.</> : <>Sent by e-mail to <b style={{ color: "var(--ink)" }}>{target}</b>. Check spam if you don't see it.</>} <button className="link" onClick={() => setStep("enter")}>Change</button></p>
        {!isLive && <div className="banner ok" style={{ margin: "14px 0 0" }}>Demo mode: the code is 123456</div>}
        <div className="otpboxes">
          {[0, 1, 2, 3, 4, 5].map((i) => <span key={i} aria-hidden="true" className={i < code.length ? "f" : i === code.length ? "c" : ""}>{code[i] || ""}</span>)}
          <input ref={codeRef} aria-label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
            onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 6); setCode(v); if (v.length === 6) verify(v); }} />
        </div>
        <div className="row" style={{ marginTop: 14, fontSize: 13.5 }}>
          {wait > 0 ? <span className="muted">Resend in <b style={{ color: "var(--ink)" }}>0:{String(wait).padStart(2, "0")}</b></span>
            : <button className="link" onClick={send}>Resend code</button>}
          {!WA && <button className="link" style={{ color: "var(--muted)" }} onClick={() => { setMethod(method === "phone" ? "email" : "phone"); setStep("enter"); setErr(""); }}>Use {method === "phone" ? "e-mail" : "mobile"} instead</button>}
        </div>
        <div className="box small" style={{ marginTop: 20 }}>🔒 Never share this code. {APP_NAME} and businesses will never ask for it.{WA ? " The code expires in 10 minutes." : ""}</div>
        <button className="btn main" style={{ marginTop: "auto" }} disabled={busy || code.length !== 6} onClick={() => verify()}>{busy ? "Checking…" : "Verify and continue"}</button>
      </>}

      {reason && <div className="banner warn" role="status" style={{ margin: "16px 0 0" }}>🔒<span>{reason}</span></div>}
      {step === "signup" && <SignUp onLogin={() => { setStep("password"); setErr(""); }} />}

      {(step === "password" || step === "reset") && <>
        {IS_OWNER_APP && step === "password" ? <div className="plogin-hero">
          <h1>Welcome back</h1>
          <p>Post today's offers and reach customers near your shop.</p>
          <div className="chips"><span>No commission</span><span>Verified shops only</span></div>
        </div> : <><h1>{step === "reset" ? "Reset password" : IS_SUPPORT_APP ? "Support Desk" : IS_ADMIN_APP ? "LastPick Admin" : OTP_LOGIN ? "Log in with password" : IS_OWNER_APP ? "LastPick Partner" : `Welcome to ${APP_NAME}`}</h1>
        <p className="lead">{step === "reset" ? (resetSent ? `Enter the 6-digit code we e-mailed to ${sentTo || email.trim()} and choose a new password.` : "Enter your e-mail or mobile number. We'll e-mail a 6-digit code to the address on your account.") : IS_SUPPORT_APP ? "For the LastPick support team and area in-charges." : IS_ADMIN_APP ? "For admins and moderators only." : OTP_LOGIN ? "For accounts made with an e-mail and password." : IS_OWNER_APP ? "Log in with Google, or your e-mail or mobile number and password." : "Log in with Google, or your e-mail and password."}</p></>}
        {step === "password" && <GoogleButton onError={setErr} divider={IS_OWNER_APP ? "or log in with your e-mail or mobile number" : "or log in with your e-mail"} />}
        <form className={"form" + (IS_OWNER_APP && step === "password" ? " plogin-card" : "")} style={{ padding: "20px 0 0" }} onSubmit={passwordLogin}>
          <div className="fld"><label htmlFor="pw-email">{IS_OWNER_APP || IS_ADMIN_APP ? "E-mail or mobile number" : "E-mail"}</label><input id="pw-email" type="text" inputMode="email" autoComplete="username" placeholder={IS_OWNER_APP || IS_ADMIN_APP ? "you@example.com or 98765 43210" : "you@example.com"} value={email} disabled={step === "reset" && resetSent} onChange={(e) => setEmail(e.target.value)} /></div>
          {step === "password" && <div className="fld"><label htmlFor="pw-pass">Password</label><div className="su-pfx"><input id="pw-pass" type={showLoginPw ? "text" : "password"} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} style={{ border: 0, flex: 1, minWidth: 0, background: "transparent", outline: "none", font: "inherit", height: "100%" }} /><button type="button" className="eye" aria-label={showLoginPw ? "Hide password" : "Show password"} onClick={() => setShowLoginPw(!showLoginPw)}><Eye off={!showLoginPw} /></button></div></div>}
          {step === "reset" && resetSent && <>
            <div className="fld"><label htmlFor="rs-code">6-digit code</label><input id="rs-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="123456" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
              <CodeTimer sentAt={resetSentAt} hint="Didn't get it? Check spam." onResend={async () => { try { await api.sendResetCode(email.trim()); setCode(""); setResetSentAt(Date.now()); toast("New code sent"); } catch (x) { setErr(errText(x)); } }} /></div>
            <div className="fld"><label htmlFor="rs-pass">New password (8+ characters)</label><div className="su-pfx"><input id="rs-pass" type={showLoginPw ? "text" : "password"} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} style={{ border: 0, flex: 1, minWidth: 0, background: "transparent", outline: "none", font: "inherit", height: "100%" }} /><button type="button" className="eye" aria-label={showLoginPw ? "Hide password" : "Show password"} onClick={() => setShowLoginPw(!showLoginPw)}><Eye off={!showLoginPw} /></button></div></div>
            <div className="fld"><label htmlFor="rs-pass2">Confirm new password</label><div className="su-pfx"><input id="rs-pass2" type={showPw2R ? "text" : "password"} autoComplete="new-password" value={resetPw2} onChange={(e) => setResetPw2(e.target.value)} style={{ border: 0, flex: 1, minWidth: 0, background: "transparent", outline: "none", font: "inherit", height: "100%" }} /><button type="button" className="eye" aria-label={showPw2R ? "Hide password" : "Show password"} onClick={() => setShowPw2R(!showPw2R)}><Eye off={!showPw2R} /></button></div>
              {resetPw2 && <span className="small" role="status" style={{ fontWeight: 600, color: resetPw2 === password ? "var(--ok)" : "var(--bad)" }}>{resetPw2 === password ? "✓ Passwords match" : "Passwords don't match yet"}</span>}</div>
          </>}
          <button className="btn main" disabled={busy}>{busy ? "Please wait…" : step === "reset" ? (resetSent ? "Set new password" : "Send code") : "Log in"}</button>
          {step === "password" ? <button type="button" className="link" onClick={() => { setStep("reset"); setResetSent(false); setErr(""); }}>Forgot password?</button>
            : <button type="button" className="link" onClick={() => { setStep("password"); setResetSent(false); setErr(""); }}>Back to log in</button>}
          {OTP_LOGIN && <button type="button" className="link" style={{ color: "var(--muted)" }} onClick={() => setStep("enter")}>Use a one-time code instead</button>}
        </form>
        {step === "password" && !IS_ADMIN_APP && <div className="box small" style={{ marginTop: 16, background: "var(--brand-soft)" }}><b>One phone app and one browser.</b> You can stay logged in on your phone app and one browser. Logging in on another phone (or another browser) logs out the old one.</div>}
        {step === "password" && !IS_ADMIN_APP && !signupClosed && <button className="btn ghost" style={{ marginTop: 14 }} onClick={() => { setStep("signup"); setErr(""); }}>
          {IS_OWNER_APP ? "Register your shop" : "New here? Create an account"}</button>}
        {step === "password" && signupClosed && <div className="muted small center" style={{ marginTop: 14 }}>New registrations aren't open in the app right now. To join, write to <a className="link" href={"mailto:" + SUPPORT_EMAIL}>{SUPPORT_EMAIL}</a>.</div>}
        {step === "password" && IS_OWNER_APP && <div className="su-note" style={{ marginTop: 8 }}>Free to join · takes about 3 minutes</div>}
        {!isLive && !OTP_LOGIN && <div style={{ marginTop: 18 }}>
          <div className="label-up" style={{ padding: "0 0 8px" }}>Demo accounts (one tap)</div>
          {DEMO_ACCOUNTS.filter((a) => (IS_ADMIN_APP ? /admin|moderator/i.test(a.email) : true)).map((a) => <button key={a.email} className="btn ghost" style={{ marginBottom: 8, justifyContent: "space-between" }} disabled={busy} onClick={() => demoLogin(a)}><span>{a.label}</span><span className="muted small">{a.email}</span></button>)}
        </div>}
      </>}

      <div className="center small muted" style={{ paddingTop: 24 }}>
        India only · 18+ · <a href="#/privacy">Privacy</a> · <a href="#/terms">Terms</a> · {!(IS_NATIVE && !config?.googlePlay) && !config?.freeMode && <><a href="#/plans">Plans</a> · </>}<a href="#/contact">Contact</a>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Complete profile (new one-time-code accounts)
export function CompleteProfile() {
  const { profile, refresh, toast, customersFree, config } = useApp();
  const noPay = (IS_NATIVE && !config?.googlePlay) || !!config?.freeMode; // no payments, or free mode: no prices
  const viaPhone = !!profile?.phone;
  const [name, setName] = useState("");
  const [other, setOther] = useState("");
  const [consent, setConsent] = useState({ adult: false, agree: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async (e) => {
    e.preventDefault(); setErr("");
    if (!name.trim()) return setErr("Please enter your name");
    if (!viaPhone && mobileProblem(other)) return setErr(mobileProblem(other));
    if (!consent.adult) return setErr("Please tick the box to agree and continue");
    if (!consent.agree) return setErr("Please read and agree to the privacy notice to continue");
    if (!consent.platform) return setErr(`Please confirm you understand ${APP_NAME} only connects you with businesses`);
    setBusy(true);
    try {
      await api.completeProfile({ name: name.trim(), phone: viaPhone ? profile.phone : other.trim(), email: viaPhone ? "" : profile.email, consent: consentPayload(consent) });
      await refresh();
      toast(`Welcome to ${APP_NAME} 🎉`);
    } catch (x) { setErr(errText(x)); setBusy(false); }
  };
  return (
    <form className="auth" onSubmit={save}>
      {!IS_OWNER_APP && customersFree ? (
      <div className="plan" style={{ margin: "8px 0 0" }}>
        <div className="row"><span className="small" style={{ fontWeight: 700, letterSpacing: .6, textTransform: "uppercase", color: "var(--hi)" }}>Your plan</span><span className="small" style={{ opacity: .75 }}>Customer</span></div>
        <div style={{ fontFamily: "var(--font-h)", fontWeight: 800, fontSize: 28, marginTop: 6 }}>Free</div>
        <div className="small" style={{ opacity: .8, marginTop: 2 }}>No pass and nothing to pay. See owners' numbers and call them.</div>
        <div style={{ height: 8, background: "rgba(255,255,255,.18)", borderRadius: 99, marginTop: 14, overflow: "hidden" }}><div style={{ height: "100%", background: "var(--hi)", borderRadius: 99, animation: "grow 1.4s ease .3s both", transformOrigin: "left" }} /></div>
      </div>
      ) : noPay ? null : (
      <div className="plan" style={{ margin: "8px 0 0" }}>
        <div className="row"><span className="small" style={{ fontWeight: 700, letterSpacing: .6, textTransform: "uppercase", color: "var(--hi)" }}>Your plan</span><span className="small" style={{ opacity: .75 }}>{IS_OWNER_APP ? PLANS.owner.name : PLANS.customer.name}</span></div>
        <div style={{ fontFamily: "var(--font-h)", fontWeight: 800, fontSize: 28, marginTop: 6 }}>{rupee(IS_OWNER_APP ? PLANS.owner.price : PLANS.customer.price)} / {PLANS.customer.period}</div>
        <div className="small" style={{ opacity: .8, marginTop: 2 }}>{IS_OWNER_APP ? `${PLANS.owner.tagline}: just ${PLANS.owner.perPost}. After we verify your business.` : `${PLANS.customer.tagline}: just ${PLANS.customer.perDay}. You pick a plan after this step.`}</div>
        <div style={{ height: 8, background: "rgba(255,255,255,.18)", borderRadius: 99, marginTop: 14, overflow: "hidden" }}><div style={{ height: "100%", background: "var(--hi)", borderRadius: 99, animation: "grow 1.4s ease .3s both", transformOrigin: "left" }} /></div>
      </div>
      )}
      <h1 style={{ fontSize: 26 }}>A few details</h1>
      <p className="lead">{viaPhone ? `Verified ${prettyPhone(profile.phone)}.` : `Verified ${profile?.email}.`} This is how businesses will know you.</p>
      <div className="form" style={{ padding: "16px 0 0" }}>
        <div className="fld"><label htmlFor="cp-name">Your name</label><input id="cp-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></div>
        {!viaPhone && <div className="fld"><label htmlFor="cp-phone">Mobile number (India)</label><div className="pfx"><span aria-hidden="true">+91</span><input id="cp-phone" inputMode="numeric" autoComplete="tel-national" maxLength={14} value={typePhone(other)} onChange={(e) => setOther(typePhone(e.target.value))} placeholder="98765 43210" /></div>
            <span className="hint">Never shown to businesses.</span></div>}
        <details className="box small"><summary style={{ cursor: "pointer", fontWeight: 600 }}>What we collect and why</summary>
          {NOTICE_ITEMS.map((n) => <div key={n.data} style={{ paddingTop: 6 }}><b>{n.data}</b><div className="muted">{n.why}</div></div>)}</details>
        <ConsentBoxes value={consent} onChange={setConsent} />
        {err && <div className="error">{err}</div>}
        <button className="btn main" disabled={busy}>{busy ? "Saving…" : "Agree and continue"}</button>
        <button type="button" className="link small" style={{ color: "var(--muted)" }} onClick={async () => { await api.signOut(); navigate("/"); }}>Log out</button>
      </div>
    </form>
  );
}

// Under a code box: "Code expires in 9:41" and "Resend in 0:28", then a "Resend code" link.
export const CODE_LIFE_S = 600, RESEND_WAIT_S = 30;
export function CodeTimer({ sentAt, onResend, hint, life = CODE_LIFE_S }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const gone = Math.floor((now - sentAt) / 1000);
  const left = Math.max(0, life - gone), wait = Math.max(0, RESEND_WAIT_S - gone);
  const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  return (
    <span className="hint codetimer">
      {left > 0 ? <>Code expires in <b>{mmss(left)}</b>. </> : <b style={{ color: "var(--bad)" }}>This code has expired. </b>}
      {hint} {wait > 0 ? <span>Resend in <b>{mmss(wait)}</b></span> : <button type="button" className="link small" onClick={onResend}>Resend code</button>}
    </span>
  );
}

