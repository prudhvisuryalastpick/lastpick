import { Plans } from "./account.jsx";
import { VIDEO_MAX_SECONDS, linkPoster, parseVideoLink, shrinkVideo } from "../lib/video.js";
import { NoticeBell } from "./notices.jsx";
import { BIZ_TYPE_KEY } from "./auth.jsx";
import { TermsBox } from "./privacy.jsx";
import { POSTING_RULES, POSTING_RULES_VERSION, partnerTermsSections, partnerTermsText, partnerTermsTitle } from "../lib/terms.js";
import { useEffect, useRef, useState } from "react";
import { api } from "../api/index.js";
import { OwnerRentals } from "./rentals.jsx";
import { ServedStates, BackButton, ShareCustomerApp, JoinedTicker, useLive, useStats, TicketHint, Empty, NeedLogin, OfferCard, OfferImage, AllDayNote, PlanBar, PlanCard, Sheet, daysAfterToday, Spinner, TeamWillContact, Toggle, useNoPayApp, VegMark, isNonVeg } from "../components.jsx";
import { INDIAN_STATES, SERVED_STATES, servedPincode, onePhotoPost, postsPerDayFor, ADS_POSTS_PER_DAY, BUS_MAX_ROUTES, STAY_MAX_ITEMS, PETS_MAX_ITEMS, MAX_ITEMS, PHOTO_ONLY_MAX, BUS_POSTS_PER_DAY, HOURS, fixTitlePercent, runs24x7, APP_NAME, CATEGORIES, LEGAL, SUPPORT_EMAIL, CONSENT_VERSION, DURATIONS, EMOJIS, IS_NATIVE, IS_OWNER_APP, MAJOR_CITIES, MAX_CATEGORIES, PLANS, POSTS_PER_DAY, RETENTION, categoryOf, itemOptions } from "../lib/config.js";
import { OTHER_TOWN, TOWNS } from "../lib/districts.js";
import { RatingBadge } from "./reviews.jsx";
import { Icon } from "../lib/icons.jsx";
import { makeOfferPhoto, sizeText } from "../lib/image.js";
import { useCoverChoice } from "./cover.jsx";
import { ago, allPhoto, clockIST, day, daysLeft, errText, itemsSummary, multiItem, hoursText, istDayStart, prettyPhone, rupee, telLink, timeLeft, typePhone, validPhone, waLink } from "../lib/format.js";
import { navigate, useApp, useNow } from "../state.jsx";
import { validPincode } from "../lib/geo.js";
import { lookupPincode } from "../lib/address.js";
import { MiniMap, PinPlace } from "./shoplocation.jsx";
import { Benefits, InviteSteps, whyKind } from "./whylp.jsx";
import { FREE_TEXT_CATEGORIES, GENERIC_NAMES, SALE_CATEGORIES, SALE_TYPES, festivalName, festivalsNow, saleTypeOf, useOfferLists } from "../lib/offerlists.js";
import { OwnShopGrid } from "./post.jsx";

// Every owner page goes through this gate: login -> business profile -> Owner Pro -> page.
export function OwnerGate({ children, allowWithoutPlan = false }) {
  return <NeedLogin why="Log in to post offers"><Gate allowWithoutPlan={allowWithoutPlan}>{children}</Gate></NeedLogin>;
}
function Gate({ children, allowWithoutPlan }) {
  const { business, isOwner, loading } = useApp();
  const noPay = useNoPayApp();
  if (loading) return <Spinner />;
  if (!business) return <BusinessForm first />;
  // rentals owners pay per listing (₹249 / ₹499), not for Business Pro
  // Play Store app with no payments: no plans or prices; the team completes the registration
  if (!isOwner && !allowWithoutPlan && business.category !== "rentals") return noPay ? <><PlanBar topUp={false} /><TeamWillContact kind="plan" /></> : <Plans plan="owner" />; // website: the plans page with packs and Pay (the Play app shows "team will contact you")
  return children;
}

// the business type picked on the sign-up form (first time only)
const signupBizType = () => { try { const c = localStorage.getItem(BIZ_TYPE_KEY); return CATEGORIES.some((x) => x.id === c) ? c : ""; } catch { return ""; } };

// the shop photo (partner KYC), loaded once
function useMyPhoto() {
  const { profile } = useApp();
  const [photo, setPhoto] = useState(null);
  useEffect(() => { if (profile?.hasPhoto) api.myPhoto().then(setPhoto); }, [profile?.hasPhoto]);
  return [photo, setPhoto];
}

// "KYC in progress": shown to a partner whose business is waiting for verification
function KycCard() {
  const { profile, refresh, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const addPhoto = async (file) => {
    if (!file) return;
    setBusy(true);
    try { await api.setMyPhoto(await api.profilePhotoFrom(file)); await refresh(); toast("Photo added"); } catch (x) { toast({ fail: errText(x) }); }
    setBusy(false);
  };
  const rows = [
    ["Shop photo", profile?.hasPhoto ? "✓ Added" : "Needed", profile?.hasPhoto ? "var(--ok)" : "var(--bad)"],
    ["E-mail", profile?.emailVerified ? "✓ Verified" : "Not verified", profile?.emailVerified ? "var(--ok)" : "var(--warn)"],
    profile?.phoneCheck
      ? ["Mobile number", profile?.phoneVerified ? "✓ Verified" : "⚠️ Mobile number is not verified (verify in Account)", profile?.phoneVerified ? "var(--ok)" : "var(--warn)"]
      : ["Mobile number", profile?.phone ? "✓ Added" : "Not added", profile?.phone ? "var(--ok)" : "var(--warn)"],
    ["Business details & location", "✓ Sent", "var(--ok)"],
    ["Video KYC by LastPick team", "We'll call you", "var(--warn)"],
    ["KYC check by LastPick", "In progress", "var(--warn)"],
  ];
  return (
    <div style={{ margin: "0 16px 12px", display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ background: "#F8F0F5", border: "1px solid #E7D3E1", borderRadius: 16, padding: 14, color: "#4A0C2F" }}>
        <b style={{ fontSize: 15 }}>We're checking your business</b>
        <div className="small" style={{ marginTop: 6, lineHeight: 1.5 }}>Your KYC is in progress. You can finish your shop profile now. Your offers go live for customers once we verify you. We'll e-mail you as soon as it's done.</div>
        <div className="small" style={{ marginTop: 6, lineHeight: 1.5, fontWeight: 600 }}>🎥 {VIDEO_KYC_TEXT}</div>
      </div>
      <div style={{ background: "#fff", borderRadius: 16, padding: "4px 14px" }}>
        {rows.map(([a, b, c]) => <div key={a} className="row" style={{ padding: "11px 0", borderBottom: "1px solid var(--soft)", fontSize: 13.5 }}><span>{a}</span><b style={{ color: c }}>{b}</b></div>)}
      </div>
      {!profile?.hasPhoto && <div className="muted small" style={{ lineHeight: 1.5 }}>Upload a clear photo of your shop from the front, showing your name board.</div>}
      {!profile?.hasPhoto && <label className={"btn dark" + (busy ? " is-busy" : "")} style={{ cursor: "pointer" }}>{busy ? "Uploading shop photo…" : "Upload shop photo"}
        <input type="file" accept="image/*" style={{ display: "none" }} disabled={busy} onChange={(e) => addPhoto(e.target.files?.[0])} /></label>}
    </div>
  );
}

function StatusBanner() {
  const { business } = useApp();
  const noPay = useNoPayApp();
  if (!business || business.status === "verified") return null;
  if (business.status === "pending") return <>{noPay && <TeamWillContact />}<KycCard /></>;
  const msg = {
    rejected: ["bad", `✖ Verification was rejected${business.statusNote ? ": " + business.statusNote : ""}. Update your business details or contact support.`],
    suspended: ["bad", `⛔ Your business is suspended${business.statusNote ? ": " + business.statusNote : ""}. Your offers are hidden. Contact support.`],
  }[business.status];
  return msg ? <div className={"banner " + msg[0]}>{msg[1]}</div> : null;
}

// ------------------------------------------------------------------ Dashboard
export function OwnerDashboard() {
  const { business } = useApp();
  // house and workspace owners: their listings are their home screen
  if (business?.category === "rentals") return <><StatusBanner /><OwnerRentals /></>;
  return <OfferDashboard />;
}
function OfferDashboard() {
  const { business, subs, setMode, trial, freeMode: freeLaunch } = useApp();
  const noPay = useNoPayApp();
  const [offers, setOffers] = useState(null);
  const [leads, setLeads] = useState(null);
  const now = useNow(30000);
  const load = () => { api.myOffers().then(setOffers).catch(() => setOffers([])); api.ownerLeads().then(setLeads).catch(() => setLeads([])); };
  useLive(load, [], 30000); // every 30 s, on coming back to the screen, and on pull to refresh

  const live = (offers || []).filter((o) => o.status === "live" && o.endsAt > now);
  const monthLeads = (leads || []).filter((l) => l.createdAt > now - 30 * 86400000).length;
  const newLeads = (leads || []).filter((l) => l.status === "new");
  const views = (offers || []).reduce((s, o) => s + (o.views || 0), 0);

  const week = (leads || []).filter((l) => l.createdAt > now - 7 * 86400000);
  const perDay = [6, 5, 4, 3, 2, 1, 0].map((d) => week.filter((l) => Math.floor((now - l.createdAt) / 86400000) === d).length);
  const maxDay = Math.max(1, ...perDay);
  const left = daysLeft(trial?.owner);
  // the plan (days left) is shown in one bar: <PlanBar />
  const cheapest = PLANS.owner.packs[0];
  const hour = new Date().getHours();
  const [photo] = useMyPhoto();
  const stats = useStats(""); // newly joined partners ticker

  return (
    <>
      <div className="bizhero">
        <div className="row">
          <div className="owner-row">
            <div className="avatar">{business.name[0]}</div>
            <div><div className="small" style={{ color: "var(--hero-muted)", fontWeight: 600 }}>{hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"}</div>
              <div style={{ fontWeight: 800, fontSize: 18 }}>{business.name}</div></div>
          </div>
          <div className="gap" style={{ flexWrap: "wrap", justifyContent: "flex-end", alignItems: "center" }}>
            <NoticeBell />
            <a className="pill" style={{ background: "rgba(255,255,255,.16)", color: "#fff" }} href="#/owner/business">{business.status === "verified" ? "✔ Verified" : business.status === "pending" ? "● KYC in progress" : "Profile"}</a>
          </div>
        </div>
        <div className="row" style={{ alignItems: "flex-end", marginTop: 22 }}>
          <div>
            <div className="small" style={{ color: "var(--hero-muted)", fontWeight: 600 }}>Customers interested this week</div>
            <div className="gap" style={{ alignItems: "baseline", marginTop: 4 }}><span className="big">{leads ? week.length : "…"}</span>
              <span className="pill" style={{ background: "var(--hi)", color: "var(--hi-ink)" }}>{monthLeads} in 30 days</span></div>
          </div>
          {week.length > 0 && <div className="hbars"><div className="bars" aria-hidden="true">{perDay.map((n, k) => <span key={k} style={{ height: 8 + (n / maxDay) * 48, animationDelay: `${0.1 + k * 0.07}s` }} />)}</div><small>Last 7 days</small></div>}
        </div>
      </div>
      <div className="kpis three lift">
        <div className="kpi"><div className="n">{offers ? live.length : "…"}</div><div className="l">Live offers</div></div>
        <div className="kpi"><div className="n">{views}</div><div className="l">Views</div></div>
        <div className="kpi"><div className="n">{business.rating?.count ? <>{Number(business.rating.avg).toFixed(1)}<span style={{ color: "#E0A800" }}>★</span></> : "–"}</div><div className="l">{business.rating?.count ? `${business.rating.count} reviews` : "No reviews yet"}</div></div>
      </div>
      {business.status === "verified" && <BusySwitch />}
      {business.status === "verified" && <CallsSwitch />}
      {business.status === "verified" && <RenewCards />}
      <QuickActions />
      {business.status === "verified" && <PlanBar />}
      <StatusBanner />
      {business.status === "pending" ? <div className="whyblock">
          <div className="wb-h">While our team checks your shop, see how LastPick works for you:</div>
          <Benefits kind={whyKind(business.category)} /><InviteSteps kind={whyKind(business.category)} /></div>
        : null /* "Why LastPick" video hidden (31 Dec 2026) until its wording is updated */}
      {stats && <>
        <JoinedTicker joined={stats.joined} />
      </>}
      {business.status === "verified" && offers && !["rentals"].includes(business.category) && (() => {
        const cat = business.category, pd = postsPerDayFor(cat), d0 = istDayStart(Date.now());
        const used = offers.filter((o) => o.createdAt >= d0).length;
        return <PostsLeft left={Math.max(0, pd - used)} perDay={pd} allDay={runs24x7(cat)} style={{ margin: "12px 16px 0" }} />;
      })()}
      {/* Post an offer and Help are in the icon row above (and Post in the bottom bar); Invite is one slim line */}
      <ShareCustomerApp compact />
      {business.status !== "verified" && !noPay && !freeLaunch && <a className="banner" style={{ background: "var(--warn-soft)", color: "var(--warn)" }} href="#/plans"><span>After verification, {PLANS.owner.name} from {rupee(cheapest.price)} for {cheapest.days} days.</span></a>}
      {live.length > 0 && <>
        <div className="sect"><h3>Live now</h3><a className="link small" href="#/owner/offers">All offers</a></div>
        {live.slice(0, 3).map((o) => (
          <a className="item" key={o.id} href={"#/offer/" + o.id}>
            <OfferImage offer={o} className="ic" />
            <div className="grow"><b className="ellipsis" style={{ display: "block", fontSize: 14 }}>{o.title}</b><div className="muted small">{o.views} views · ends in {timeLeft(o.endsAt - now)}</div></div>
            <span className={"tm " + (o.endsAt - now < 3600000 ? "hot" : "")}>{timeLeft(o.endsAt - now)}</span>
          </a>))}
      </>}
      <a className="menu-item" style={{ marginTop: 10 }} href="#/owner/reviews">⭐ Reviews {business.rating?.count ? <RatingBadge rating={business.rating} /> : <span className="muted small">none yet</span>}<span className="chev">›</span></a>
      <div className="sect"><h3>Interest in your offers</h3><a className="link small" href="#/owner/leads">See all</a></div>
      {!leads || !offers ? <Spinner /> : (() => { const c = leadCounts(leads, offers); return c.rows.length === 0
        ? <div className="muted pad" style={{ paddingTop: 0 }}>When customers see your offer or tap "I'm interested", the counts show here. Customers contact you on your number.</div>
        : <div className="leadlist">{c.rows.slice(0, 3).map((r) => (
          <div key={r.id} className="leadrow">
            <div className="grow"><b className="ellipsis">{r.title}</b><span className="muted small">{r.live ? <><span className="lr-live">Live</span> · ends {timeLeftShort(r.endsAt)}</> : <>Ended · {ago(r.createdAt)}</>}</span></div>
            <span className="lc">👁 {fmtN(r.views)}</span>
            <span className={"lc in" + (r.fresh ? " fresh" : "")}>🙋 {fmtN(r.interested)}{r.fresh ? <em>+{r.fresh} new</em> : null}</span>
          </div>))}</div>; })()}
      {!IS_OWNER_APP && <div className="pad"><button className="btn ghost" onClick={() => { setMode("customer"); navigate("/"); }}>👤 Switch to customer view</button></div>}
    </>
  );
}

// "Busy" switch (Dec 2026): hide every offer from customers for a while. Offers stay in My offers, timers keep running,
// and they come back by themselves when the time is up (or when the partner switches back on).
function BusySwitch() {
  const { business, refresh, toast } = useApp();
  const now = useNow(30000);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const hidden = business?.hiddenUntil && business.hiddenUntil > now ? business.hiddenUntil : null;
  const forever = hidden && hidden > now + 400 * 86400000;
  const go = async (hide) => {
    setBusy(true);
    try { await api.setVisibility(hide); await refresh(); toast(hide ? "Your offers are hidden from customers" : "Your offers are showing again 🎉"); }
    catch (e) { toast({ fail: errText(e) }); }
    setBusy(false); setAsk(false);
  };
  return (
    <>
      <div className={"busycard" + (hidden ? " hid" : "")}>
        <div className="bc-t">
          <b>{hidden ? "🟠 Offers hidden" : "🟢 Showing my offers"}</b>
          <span>{hidden ? (forever ? "Hidden until you switch it on" : `Back by themselves at ${clockIST(hidden)}${daysAfterToday(hidden, now) >= 1 ? " tomorrow" : ""}`) : "Busy? Switch off to hide all your offers for a while."}</span>
        </div>
        <button type="button" className={"sw " + (hidden ? "" : "on")} aria-label={hidden ? "Show my offers" : "Hide my offers"} aria-pressed={!hidden} disabled={busy}
          onClick={() => (hidden ? go(false) : setAsk(true))} />
      </div>
      {ask && <Sheet onClose={() => setAsk(false)}>
        <div className="busysheet">
          <h2 className="title" style={{ fontSize: 19 }}>Hide your offers for how long?</h2>
          <p className="muted small">Customers won't see your offers. They stay in My offers and their end times don't change.</p>
          {[["1h", "1 hour", "Back in an hour"], ["2h", "2 hours", "Back in 2 hours"], ["today", "Rest of today", "Back tomorrow at 4 AM. Today's repeat is skipped"], ["manual", "Until I switch it on", "Stays hidden till you turn it back on"]].map(([k, t, s]) => (
            <button key={k} type="button" className="bs-opt" disabled={busy} onClick={() => go(k)}>{t}<small>{s}</small></button>))}
          <button type="button" className="btn ghost" style={{ marginTop: 12 }} onClick={() => setAsk(false)}>Cancel</button>
        </div>
      </Sheet>}
    </>
  );
}

// "Customers can call me" (Dec 2026): hide the number any time (offers stay live). Switching it back on asks first,
// because customers may call at any time while an offer is live.
function CallsSwitch() {
  const { business, refresh, toast } = useApp();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const on = !business?.callsOff;
  const go = async (v) => {
    setBusy(true);
    try { await api.setCalls(v); await refresh(); toast(v ? "Customers can see your number again" : "Your number is hidden. Customers can still visit you."); }
    catch (e) { toast({ fail: errText(e) }); }
    setBusy(false); setAsk(false);
  };
  return (
    <>
      <div className={"busycard" + (on ? "" : " hid")}>
        <div className="bc-t">
          <b>{on ? "📞 Customers can call me" : "📵 Number hidden"}</b>
          <span>{on ? "Want rest? Switch off to hide your number." : "Customers can't see your number. They can still visit your shop."}</span>
        </div>
        <button type="button" className={"sw " + (on ? "on" : "")} aria-label={on ? "Hide my number" : "Show my number"} aria-pressed={on} disabled={busy}
          onClick={() => (on ? go(false) : setAsk(true))} />
      </div>
      {ask && <Sheet onClose={() => setAsk(false)}>
        <div className="busysheet">
          <h2 className="title" style={{ fontSize: 19 }}>📞 Show your number to customers?</h2>
          <p className="muted">Customers may call you <b>any time your offers are live</b>, even early in the morning. Are you sure you want to show your number?</p>
          <button type="button" className="btn main" style={{ marginTop: 12 }} disabled={busy} onClick={() => go(true)}>Yes, show my number</button>
          <button type="button" className="btn ghost" style={{ marginTop: 10 }} onClick={() => setAsk(false)}>No, keep it hidden</button>
        </div>
      </Sheet>}
    </>
  );
}

// "Repeat again?" (Dec 2026): a repeat offer that ran all its days. Repeat opens the post form filled in (the same
// days and daily start); one tap on Post sends it. No hides the question.
function RenewCards() {
  const { toast } = useApp();
  const [list, setList] = useState([]);
  useEffect(() => { api.myRenewals().then(setList).catch(() => {}); }, []);
  const answer = async (r, a) => {
    try { await api.answerRenewal(r.id, a); } catch (e) { toast({ fail: errText(e) }); return; }
    setList((l) => l.filter((x) => x.id !== r.id));
    if (a === "repeat") { try { sessionStorage.setItem("lp-post-again", JSON.stringify({ ...againFrom(r), repeatDays: r.repeatDays, dailyStart: r.dailyStart })); } catch { /* ignore */ } navigate("/owner/post"); }
    else toast("OK, it won't repeat");
  };
  return list.map((r) => (
    <div className="renewcard" key={r.id}>
      <div className="rn-h">{r.photos?.[0]?.cardUrl ? <img src={r.photos[0].cardUrl} alt="" /> : <span className="rn-ic">{r.emoji || "🔁"}</span>}
        <div className="grow"><b className="ellipsis" style={{ display: "block" }}>{r.title}</b><span className="muted small">Your {r.repeatDays}-day offer ended · {r.views} views</span></div></div>
      <div className="rn-q">Repeat it for {r.repeatDays} more days?</div>
      <div className="rn-b"><button className="btn ghost" onClick={() => answer(r, "stop")}>No, stop</button><button className="btn main" onClick={() => answer(r, "repeat")}>🔁 Repeat</button></div>
    </div>));
}

function LeadRow({ lead, onChange }) {
  const { business } = useApp();
  const mark = async () => { if (lead.status === "new") { await api.setLeadStatus(lead.id, "contacted").catch(() => {}); onChange?.(); } };
  return (
    <div className="item">
      <div className="avatar" style={{ width: 40, height: 40, fontSize: 16 }}>{(lead.name || "?")[0]}</div>
      <div className="grow">
        <div className="gap" style={{ alignItems: "center", gap: 6 }}><b style={{ fontSize: 14 }}>{lead.name}</b>
          {lead.status === "new" ? <span className="pill p-new">New</span> : lead.status === "contacted" ? <span className="pill p-mute">Contacted</span> : <span className="pill p-ok">Closed</span>}</div>
        <div className="muted small ellipsis">{lead.offerTitle} · {ago(lead.createdAt)}</div>
      </div>
      {lead.status === "new" && <button className="btn ghost sm" onClick={mark}>Seen</button>}
    </div>
  );
}

// ------------------------------------------------------------------ Leads
// Leads as counters: how many customers saw each offer and how many tapped "I'm interested". No names listed,
// so 100 interested customers stay one short line per offer. Works the same for every category.
const todayStartIST = () => Math.floor((Date.now() + 19800000) / 86400000) * 86400000 - 19800000;
export function leadCounts(leads, offers) {
  const t0 = todayStartIST(), w0 = Date.now() - 7 * 86400000;
  const by = new Map();
  const w0Rows = Date.now() - 30 * 86400000; // offers from the last 30 days
  for (const o of (offers || []).filter((x) => x.createdAt >= w0Rows || (x.status === "live" && x.endsAt > Date.now()))) by.set(o.id, { id: o.id, title: o.title, category: o.category, emoji: o.emoji, live: o.status === "live" && o.endsAt > Date.now(), endsAt: o.endsAt, createdAt: o.createdAt, views: o.views || 0, interested: 0, fresh: 0, saved: o.leads || 0 });
  for (const l of leads || []) {
    const r = by.get(l.offerId) || by.set(l.offerId, { id: l.offerId, title: l.offerTitle, emoji: l.offerEmoji, live: false, createdAt: l.createdAt, views: 0, interested: 0, fresh: 0 }).get(l.offerId);
    r.interested += 1; if (l.status === "new") r.fresh += 1;
  }
  for (const r of by.values()) r.interested = Math.max(r.interested, r.saved || 0); // History keeps the count
  const rows = [...by.values()].sort((a, b) => (b.live - a.live) || (b.createdAt - a.createdAt));
  return {
    rows,
    seenToday: rows.filter((r) => r.createdAt >= t0 || r.live).reduce((n, r) => n + r.views, 0),
    todayIn: (leads || []).filter((l) => l.createdAt >= t0).length,
    weekIn: (leads || []).filter((l) => l.createdAt >= w0).length,
  };
}
const timeLeftShort = (t) => { const m = Math.max(0, Math.round((t - Date.now()) / 60000)); return m >= 60 ? `in ${Math.floor(m / 60)}h ${m % 60}m` : `in ${m} min`; };
const fmtN = (n) => (n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(n));
export function OwnerLeads() {
  const [leads, setLeads] = useState(null);
  const [offers, setOffers] = useState(null);
  useLive(() => {
    api.ownerLeads().then(setLeads).catch(() => setLeads((l) => l || []));
    // live offers plus ended ones from History, so an ended offer keeps its views
    Promise.all([api.myOffers().catch(() => []), api.myArchive().catch(() => [])]).then(([a, b]) => setOffers([...a, ...b.filter((x) => !a.some((y) => y.id === x.id))]));
  }, [], 300000); // every 5 minutes, on coming back to the app, and on pull to refresh
  const c = leads && offers ? leadCounts(leads, offers) : null;
  return (
    <>
      <div className="page-h"><h1 className="title">Leads</h1><div className="muted">How many customers saw your offers and are interested</div></div>
      {!c ? <Spinner /> : <>
        <div className="leadsum">
          <div><span>👁</span><b>{fmtN(c.seenToday)}</b><small>seen today</small></div>
          <div><span>🙋</span><b>{fmtN(c.todayIn)}</b><small>interested today</small></div>
          <div><span>📅</span><b>{fmtN(c.weekIn)}</b><small>last 7 days</small></div>
        </div>
        <div className="muted small" style={{ padding: "0 16px 10px" }}>Interested customers call you on your number. Their names are never listed here.</div>
        {c.rows.length === 0
          ? <Empty icon="📭" title="No offers yet">Post an offer. You'll see how many customers saw it and how many are interested.</Empty>
          : <div className="leadlist">{c.rows.map((r) => (
            <div key={r.id} className="leadrow">
              <div className="grow"><b className="ellipsis">{r.title}</b>
                <span className="muted small">{r.live ? <><span className="lr-live">Live</span> · ends {timeLeftShort(r.endsAt)}</> : <>Ended · {ago(r.createdAt)}</>}</span></div>
              <span className="lc" title="Customers who saw it">👁 {fmtN(r.views)}</span>
              <span className={"lc in" + (r.fresh ? " fresh" : "")} title="Customers interested">🙋 {fmtN(r.interested)}{r.fresh ? <em>+{r.fresh} new</em> : null}</span>
            </div>))}</div>}
      </>}
    </>
  );
}

// ------------------------------------------------------------------ My offers
// live, or scheduled to go live later
const isCurrent = (o, now) => (o.status === "live" || o.status === "scheduled") && o.endsAt > now;
// A past offer (live/ended offer, or a one-line archive record) as a draft for the post form.
const istHHMM = (t) => { const d = new Date(t + 19800000); return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };
export function againFrom(o) {
  const base = { category: o.category, title: o.title || "", festival: o.festival || "", foodType: o.foodType || "" };
  // item photos: live offers carry them on each item; History lists them by item name (photos kept 7 days, records 30 days)
  const photoOf = (x) => x.ph ? { ...x.ph, cardUrl: x.img || x.ph.cardUrl } : (o.photos || []).find((y) => y.n === x.n) || null;
  const list = typeof o.items === "string"
    ? o.items.split("; ").map((t) => { const m = t.match(/^(.*) (\d+(?:\.\d+)?)>(\d+(?:\.\d+)?)$/); return m ? { n: m[1], a: m[2], p: m[3] } : null; }).filter(Boolean)
    : (o.items || []);
  if (o.category === "bus" && list.some((x) => x.k)) return { ...base, tmode: list.some((x) => x.k === "self") ? "selfdrive" : "carhire", cars: list.filter((x) => x.k).map((x) => ({ m: x.cm || "", u: x.u || "per day", a: String(x.a ?? ""), p: String(x.p ?? ""), note: x.nt || "" })) };
  if (o.category === "bus") return { ...base, tmode: list.some((x) => x.v === "car") ? "cartrip" : "bus", routes: list.filter((x) => x.f && x.t).map((x) => ({ f: x.f, t: x.t, time: x.d ? istHHMM(x.d) : "", s: x.s ? String(x.s) : "", a: String(x.a ?? ""), p: String(x.p ?? ""), car: x.cm || "", whole: !!x.wc })) };
  const lines = list.filter((x) => x.t && x.d != null && !x.f).map((x) => ({ n: x.n, b: x.b || "", t: x.t, d: String(x.d ?? "") }));
  if (lines.length) return { ...base, lines };
  const items = list.map((x) => { const q = /^(\d+)\s+(.+)$/.exec(x.q || ""); const ph = photoOf(x); return { n: x.n, ...(x.po ? { po: true } : {}), a: String(x.a ?? ""), p: String(x.p ?? ""), ...(q ? { qn: q[1], qu: q[2] } : {}), ...(ph ? { ph: { card: ph.card, full: ph.full, cardUrl: ph.cardUrl } } : {}), ...(x.vd ? { vd: x.vd } : {}) }; });
  return { ...base, items: items.length ? items : [{ n: o.title, a: String(o.origPrice ?? ""), p: String(o.price ?? "") }] };
}

export function OwnerOffers() {
  const { toast, business } = useApp();

  const [offers, setOffers] = useState(null);
  const [history, setHistory] = useState(null);
  const [tab, setTab] = useState("current");
  const [view, setView] = useState(() => { try { return localStorage.getItem("lp-myoffers-view") || "grid"; } catch { return "grid"; } }); // 1 Jan 2027: shop grid or list
  const pickView = (v) => { setView(v); try { localStorage.setItem("lp-myoffers-view", v); } catch { /* ignore */ } };
  // "Post again": copy a past offer into today's post form. The partner checks it (prices, end time), sees the usual
  // check before posting, and posts; nothing goes live without that. Offers from the last days have every detail
  // (items with quantity, shop sale lines, bus routes, festival); older one-line records have names and prices.
  const postAgain = (o) => { try { sessionStorage.setItem("lp-post-again", JSON.stringify(againFrom(o))); } catch { /* ignore */ } navigate("/owner/post"); };
  // "Edit": the same form, filled with this live offer; saving changes it in place (doesn't use a post). A repeat offer
  // can be edited on any of its days; the change carries on to the days after.
  const editOffer = (o) => { try { sessionStorage.setItem("lp-post-again", JSON.stringify({ ...againFrom(o), edit: { id: o.id, status: o.status, endsAt: o.endsAt, repeat: o.repeat || null } })); } catch { /* ignore */ } navigate("/owner/post"); };
  const [ending, setEnding] = useState(null);
  const now = useNow(30000);
  const load = () => api.myOffers().then(setOffers).catch(() => setOffers((o) => o || []));
  useLive(load, [], 300000);
  useEffect(() => { if (tab === "history" && !history) api.myArchive().then(setHistory).catch(() => setHistory([])); }, [tab, history]);
  const end = async () => {
    try { await api.endOffer(ending.id); toast("Offer ended"); load(); } catch (e) { toast({ fail: errText(e) }); }
    setEnding(null);
  };
  return (
    <>
      <div className="page-h row"><div><h1 className="title">My offers</h1><div className="muted">Views and status of everything you posted</div></div><a className="btn main sm" href="#/owner/post">＋ New</a></div>
      <StatusBanner />
      <div className="muted small pad" style={{ paddingTop: 0 }}>See below how many customers have seen each offer.</div>
      <a className="menu-item" href="#/owner/reviews">⭐ Your reviews {business?.rating?.count ? <RatingBadge rating={business.rating} /> : <span className="muted small">none yet</span>}<span className="chev">›</span></a>
      <div className="tabs"><button className={tab === "current" ? "on" : ""} onClick={() => setTab("current")}>Current</button><button className={tab === "history" ? "on" : ""} onClick={() => setTab("history")}>History</button></div>
      {tab === "history" ? (
        <>
          <div className="banner ok" style={{ margin: "0 16px 10px" }}>Offers end the same day. The last 30 days show here as short one-line records (photos for the last 7 days). Older records are deleted. "Post again" copies one into today's form: check the prices and time, then post ({business?.category === "ads" ? `it counts as your ${ADS_POSTS_PER_DAY} ad today` : `it counts as one of your ${postsPerDayFor(business?.category)} posts today`}).</div>
          {(offers || []).filter((o) => !(isCurrent(o, now))).map((o) => (
            <div className="item" key={o.id}>
              <OfferImage offer={o} className="ic" />
              <div className="grow"><b style={{ fontSize: 14 }}>{o.title}</b>
                <div className="muted small oneline">{o.items?.length ? o.items.map((it) => (it.po ? `${it.n} (photo)` : `${it.n} ${it.a}>${it.p}`)).join("; ") : `${rupee(o.price)} (was ${rupee(o.origPrice)})`} · seen by {o.views || 0}</div>
                <div className="muted small">{o.status === "removed" ? "Removed by LastPick for breaking the rules" : `Ended ${day(Math.min(o.endsAt, now))}`}</div></div>
              {o.status === "removed" ? <span className="pill p-mute">Removed</span> : <button className="btn sm line" onClick={() => postAgain(o)}>Post again</button>}
            </div>
          ))}
          {!history ? <Spinner /> : history.length === 0 && !(offers || []).some((o) => !(isCurrent(o, now))) ? <Empty icon="🗄️" title="No history yet">Ended offers appear here.</Empty> : history.map((h) => (
            <div className="item" key={h.id}>
              <OfferImage offer={{ ...h, photoUrl: h.photos?.[0]?.cardUrl || null }} className="ic" />
              <div className="grow"><b style={{ fontSize: 14 }}>{h.title}</b>
                <div className="muted small oneline">{h.items || `${rupee(h.price)} (was ${rupee(h.origPrice)})`}</div>
                <div className="muted small">Ended {day(h.endsAt)} · {h.views} views · {h.leads} leads</div></div>
              <button className="btn sm line" onClick={() => postAgain(h)}>Post again</button>
            </div>
          ))}
          
        </>
      ) : !offers ? <Spinner /> : !offers.some((o) => isCurrent(o, now)) ? <Empty icon="🗂️" title="No live offers" action={<a className="btn main" href="#/owner/post">Post an offer</a>}>Ended offers are in History. Anything you need to move: rooms, seats, halls, slots, stock…</Empty>
        : <>
        <div className="viewpick" role="group" aria-label="Show as"><button type="button" className={view === "grid" ? "on" : ""} onClick={() => pickView("grid")}>▦ My shop</button><button type="button" className={view === "list" ? "on" : ""} onClick={() => pickView("list")}>☰ List</button></div>
        {view === "grid" && business ? <OwnShopGrid business={business} posts={offers.filter((o) => isCurrent(o, now)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))}
          actionsFor={(o, close) => <>
            <span className="pseen">👀 {o.views || 0} seen</span>
            {o.status !== "removed" && (o.editedToday ? <button type="button" disabled title="One edit a day per post">✓ Edited</button> : <button type="button" onClick={() => editOffer(o)}>✏️ Edit</button>)}
            <button type="button" onClick={() => { close(); setEnding(o); }}>End now</button>
          </>} />
        : offers.filter((o) => isCurrent(o, now)).map((o) => {
          const live = isCurrent(o, now);
          const label = o.status === "scheduled" ? "Scheduled" : live ? (o.visible === false ? "Waiting" : "Live") : o.status === "removed" ? "Removed" : "Ended";
          return (
            <div className="item" key={o.id} style={{ alignItems: "flex-start" }}>
              <OfferImage offer={o} className="ic" />
              <div className="grow">
                <b style={{ fontSize: 14 }}>{o.title}</b>
                <div className="muted small">{multiItem(o) || allPhoto(o) ? itemsSummary(o) : <>{rupee(o.price)} <s>{rupee(o.origPrice)}</s>{o.origPrice > o.price ? ` · ${Math.round((1 - o.price / o.origPrice) * 100)}% off` : ""}</>}</div>
                <div className="small" style={{ fontWeight: 700, color: "var(--ink)", margin: "2px 0" }}>👀 Seen by {o.views || 0} customer{o.views === 1 ? "" : "s"}</div>
                <div className="muted small">{o.repeat ? <span className="rptag">🔁 Day {o.repeat.day} of {o.repeat.days}<span className="rpdots" aria-hidden="true">{Array.from({ length: o.repeat.days }, (_, k) => <i key={k} className={k < o.repeat.day ? "on" : ""} />)}</span></span> : null}{o.status === "scheduled" ? `${o.repeat ? "Next day: goes live" : "Goes live"} at ${clockIST(o.startsAt)}${o.startsAt - Date.now() > 12 * 3600000 || new Date(o.startsAt + 19800000).getUTCDate() !== new Date(Date.now() + 19800000).getUTCDate() ? " tomorrow" : ""} · ends at ${clockIST(o.endsAt)}` : live && o.alwaysOn ? "No end time · live until you end it" : live ? `Offer ends in ${hoursText(o.endsAt - now)} (at ${clockIST(o.endsAt)})` : o.status === "removed" ? "Removed by LastPick for breaking the rules" : "Ended"}</div>
                {live && o.category === "bus" && o.items?.some((x) => x.d) && <SeatsEditor offer={o} />}
                {live && o.askStillOn && <StillOnAsk offer={o} onDone={load} />}
                {live && (() => {
                  return <div className="gap" style={{ marginTop: 8, flexWrap: "wrap" }}><a className="chip" href={"#/offer/" + o.id}>View</a>
                    {o.status !== "removed" && (o.editedToday ? <span className="chip" aria-disabled="true" title="One edit a day per post">✓ Edited</span> : <button className="chip" onClick={() => editOffer(o)}>✏️ Edit</button>)}
                    <button className="chip" onClick={() => setEnding(o)}>End now</button></div>;
                })()}
              </div>
              <span className={"pill " + (label === "Live" ? "p-ok" : label === "Waiting" ? "p-warn" : label === "Removed" ? "p-bad" : "p-mute")}>{label}</span>
            </div>
          );
        })}
        </>}
      {ending && (
        <Sheet onClose={() => setEnding(null)}>
          <h2 className="title" style={{ fontSize: 19 }}>{ending.category === "ads" ? "End your ad early?" : "End this offer?"}</h2>
          <p className="muted">"{ending.title}" will disappear from customers' feeds right away.</p>
          {ending.category === "ads" && <div className="banner warn" style={{ margin: "0 0 12px" }}>⚠️<span>Your ad was set to run till <b>{dateLabel(ending.endsAt, true)}</b>. If you end it now, the remaining days are lost and you can't post another ad on this plan.</span></div>}
          <div className="gap"><button className="btn ghost" onClick={() => setEnding(null)}>Keep it live</button><button className="btn danger" onClick={end}>{ending.category === "ads" ? "End ad" : "End offer"}</button></div>
        </Sheet>
      )}
    </>
  );
}

// Bus tickets: change seats left on a live offer as tickets sell (0 = sold out). Free, doesn't use a post.
function SeatsEditor({ offer }) {
  const { toast } = useApp();
  const [seats, setSeats] = useState(() => offer.items.map((x) => String(x.s ?? "")));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api.updateSeats(offer.id, seats.map((x) => Math.max(0, Math.min(99, Math.round(Number(x) || 0))))); toast("Seats updated"); }
    catch (e) { toast({ fail: errText(e) }); }
    setBusy(false);
  };
  return (
    <div className="seatsed">
      {offer.items.map((it, i) => (
        <label key={i}><span>{it.f} → {it.t} · {clockIST(it.d)}</span>
          <input type="number" min="0" max="99" inputMode="numeric" value={seats[i]} onChange={(e) => setSeats((l) => l.map((x, j) => (j === i ? e.target.value : x)))} aria-label={`Seats left, ${it.f} to ${it.t}`} /></label>
      ))}
      <button className="chip on" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save seats left"}</button>
      <span className="hint">0 = sold out. Free: doesn't use a post.</span>
    </div>
  );
}

// ------------------------------------------------------------------ Post an offer
// item photos: Fashion, Home appliances and Local ads only (same rule as the server), up to 6 an offer
// Dec 2026: every category can add item photos except bus tickets (rentals have their own photos and video)
export const offerPhotoAllowed = (cat) => !!cat && cat !== "rentals"; // Travel too since 31 Dec 2026
// shop categories post photos only (up to 6, prices written on them) since 20 Dec 2026; Hotels keep room types with
// prices (and up to 2 photos), Travel keeps its routes
export const photoCat = offerPhotoAllowed;
// items in one offer: hotels 6 rooms, Pet care 3 services, everyone else 10
// what partners can type themselves (same limits on the server): offer name 60 letters, item name 40
const TITLE_MAX = 60, ITEM_MAX = 40;
const Counter = ({ n, max }) => <div className={"small " + (n >= max ? "" : "muted")} style={{ textAlign: "right", marginTop: 2, color: n >= max ? "var(--warn)" : undefined }}>{n}/{max}{n >= max ? " · that's the limit" : ""}</div>;
export const maxItemsFor = (cat) => (cat === "pets" ? PETS_MAX_ITEMS : MAX_ITEMS); // 6 items an offer (hotels 6 rooms, Pet care 3)
export const photosMaxFor = () => OFFER_PHOTOS_MAX; // a photo for each item, up to 6 (Other discounts too); Pet care 3
export const OFFER_PHOTOS_MAX = 10; // 31 Dec 2026

// One optional photo per offer. The phone shrinks it first (a 4 MB photo becomes about 60 KB), then uploads the two
// small pictures; the form keeps their references. Kept 7 days after the offer ends, so "Post again" reuses it.
export function OfferPhotoPicker({ value, onChange, full: noMore, max = OFFER_PHOTOS_MAX, emptyLabel, emptyClass, upload }) {
  const [step, setStep] = useState(null); // null | "shrinking" | "uploading"
  const [info, setInfo] = useState(null); // { original, saved }
  const [err, setErr] = useState("");
  const pick = async (file) => {
    if (!file) return;
    setErr(""); setInfo(null); setStep("shrinking");
    try {
      const small = await makeOfferPhoto(file);
      setInfo({ original: small.original, saved: small.saved });
      setStep("uploading");
      const r = await (upload ? upload(small) : api.uploadOfferPhoto(small)); // Admin → Add shop uploads for the shop
      onChange({ ...r.photo, cardUrl: r.cardUrl || small.card });
    } catch (e) { setErr(e?.message || "Couldn't add the photo. Please try again."); }
    setStep(null);
  };
  const input = (label, cls) => (
    <label className={cls}>{label}
      <input type="file" accept="image/*" style={{ display: "none" }} disabled={!!step} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
    </label>
  );
  return (
    <div className="iphoto">
      {step ? (
        <div className="ophoto busy" role="status">
          <span className="spin-sm" aria-hidden="true" />
          <div><b>{step === "shrinking" ? "Making your photo small…" : "Uploading…"}</b>
            {info && <div className="small muted">{sizeText(info.original)} → {sizeText(info.saved)} · {Math.min(99, Math.max(1, Math.round((1 - info.saved / info.original) * 100)))}% smaller</div>}
            <div className="ophoto-bar"><i className={step} /></div></div>
        </div>
      ) : value ? (
        <div className="ophoto done">
          <img src={value.cardUrl} alt="Your offer photo" />
          <div><b>✓ Photo added</b>
            {info && <div className="small muted">{info.saved < info.original * 0.95
              ? `${sizeText(info.original)} → ${sizeText(info.saved)} (${Math.min(99, Math.round((1 - info.saved / info.original) * 100))}% smaller)`
              : `Ready to upload · ${sizeText(info.saved)}`}</div>}
            <div className="ophoto-acts">{input("Change", "link small")}<button type="button" className="link small bad" onClick={() => { onChange(null); setInfo(null); }}>Remove</button></div></div>
        </div>
      ) : (
        noMore ? <span className="hint">{max === 1 ? "One photo per offer." : `Up to ${max} photos in one offer.`}</span>
          : emptyLabel ? input(emptyLabel, emptyClass)
          : <div className="ophoto empty">{input(<><Icon d="camera" size={16} /> Add photo <span className="muted small">(optional)</span></>, "btn sm line")}</div>
      )}
      {err && <div className="err small" role="alert">{err}</div>}
    </div>
  );
}

// The copy made by "Post again". The form can be built more than once while the page loads (React checks,
// shop details refreshing), so the copy is kept for a few seconds after it is first read.
let againHeld = null;
function takeAgain() {
  try {
    const raw = sessionStorage.getItem("lp-post-again");
    if (raw) { sessionStorage.removeItem("lp-post-again"); againHeld = { v: JSON.parse(raw), at: Date.now() }; }
  } catch { /* ignore */ }
  return againHeld && Date.now() - againHeld.at < 5000 ? againHeld.v : null;
}
// dates in India time: "Sat, 5 Dec 2026" / "19 Dec"
export const dateLabel = (ms, short = false, year = false) => new Date(ms).toLocaleDateString("en-IN", short ? { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }
  : { weekday: "short", day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "Asia/Kolkata" });
// the locked date line on every post form: filled in automatically, can't be changed
export function DateLine({ label, text, hint }) {
  return (
    <div className="fld" style={{ margin: "0 0 10px" }}><label>{label}</label>
      <div className="locked-field" aria-label={`${label}: ${text} (locked)`}><span>📅 {text}</span><span aria-hidden="true">🔒</span></div>
      {hint && <span className="hint">{hint}</span>}</div>
  );
}
// local ads: "Your ad is live till 19 Dec" or "1 ad for this plan · runs till 19 Dec"
export function AdPlanStatus({ liveAd, adEnd, style }) {
  if (liveAd) return <div className="banner warn" role="status" style={{ display: "block", ...style }}><b>📣 Your ad is live till {dateLabel(liveAd.endsAt, true)}</b>
    <div className="small" style={{ marginTop: 2 }}>One ad per plan. You can post a new ad when your plan ends.</div></div>;
  if (!adEnd) return <div className="banner warn" role="status" style={{ display: "block", ...style }}><b>📣 Pick a local ads pack to post your ad</b>
    <div className="small" style={{ marginTop: 2 }}>5, 15 or 30 days. Your one ad stays live for the whole plan.</div></div>;
  return <div className="banner ok" role="status" style={{ display: "block", ...style }}><b>📣 1 ad for this plan · runs till {dateLabel(adEnd, true)}</b>
    <div className="small" style={{ marginTop: 2 }}>Post it once; it stays live every day till 11:59 PM on {dateLabel(adEnd, true)}.</div></div>;
}
// "3 of 5 posts left today · Resets at 12 midnight", with one dot per post
export function PostsLeft({ left, perDay, allDay, style }) {
  const word = perDay === 1 ? "ad" : "post";
  const tone = left === 0 ? "warn" : left === 1 && perDay > 1 ? "warn" : "ok";
  return (
    <div className={"banner " + tone} style={{ display: "block", ...style }} role="status">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <b>📅 {left === 0 ? `No ${word}s left today` : `${left} of ${perDay} ${word}${perDay > 1 ? "s" : ""} left today`}</b>
        {perDay > 1 && <span aria-hidden="true" style={{ display: "flex", gap: 4 }}>{Array.from({ length: perDay }, (_, i) => (
          <span key={i} style={{ width: 10, height: 10, borderRadius: 5, background: i < left ? "currentColor" : "transparent", border: "1.5px solid currentColor" }} />))}</span>}
      </div>
      <div className="small" style={{ marginTop: 2, opacity: 0.85 }}>{left === 0 ? "You can post again after 12 midnight." : "Resets at 12 midnight · post any time, day or night"}</div>
    </div>
  );
}
// Food offers: the partner says Veg or Non-veg. Customers see the green / red mark, and the offer's picture comes
// from that set (5 veg combo pictures, 5 non-veg), taking turns so neighbouring offers look different.
function FoodTypePick({ value, onChange }) {
  return (
    <div className="fld">
      <label>Veg or Non-veg?</label>
      <div className="foodtype" role="radiogroup" aria-label="Veg or Non-veg">
        {[["veg", "Veg", "No meat, fish or egg"], ["nonveg", "Non-veg", "Has chicken, mutton, fish, prawns or egg"]].map(([k, name, sub]) => (
          <button key={k} type="button" role="radio" aria-checked={value === k} className={"foodtype-opt" + (value === k ? " on" : "") + (k === "nonveg" ? " nv" : "")} onClick={() => onChange(k)}>
            <VegMark type={k} /><b>{name}</b><small>{sub}</small>
          </button>))}
      </div>
      <span className="hint">Customers see a green (Veg) or red (Non-veg) mark on your offer.</span>
    </div>
  );
}

export function PostOffer() {
  const { business, toast, config, subs, trial, videosOn } = useApp();
  // a partner posts ONLY in its own registered categories (a bakery posts bakery offers). No job openings.
  const own = business?.categories?.length ? business.categories : [business?.category || "ads"];
  const allowed = own;
  const [postedToday, setPostedToday] = useState(null);
  const [liveAd, setLiveAd] = useState(null);
  useEffect(() => {
    const dayStart = Math.floor((Date.now() + 5.5 * 3600000) / 86400000) * 86400000 - 5.5 * 3600000;
    api.myOffers().then((l) => {
      setPostedToday(l.filter((o) => o.createdAt >= dayStart).length);
      setLiveAd(l.find((o) => o.category === "ads" && o.status === "live" && o.endsAt > Date.now()) || null);
    }).catch(() => setPostedToday(0));
  }, []);
  // Other discounts (was Local ads, one ad per plan) post like every shop since Dec 2026
  const isAds = false;
  const adEnd = Math.max(subs?.owner?.active ? subs.owner.currentPeriodEnd || 0 : 0, trial?.owner > Date.now() ? trial.owner : 0);
  const isBusCat = (allowed[0] === "bus");
  const perDay = postsPerDayFor(allowed[0]);
  const postsLeft = postedToday == null ? perDay : Math.max(0, perDay - postedToday);
  // An offer is a list of items (up to 6; Pet care 3). Names come from My items (the partner's own list, names only);
  // each day the partner types the actual price, the offer price and, if they like, a quantity ("10 plates").
  const row = (n, unit) => ({ n, a: "", p: "", qn: "", qu: unit });
  const againRef = useRef(null); // the offer copied by "Post again", if any
  const [f, setF] = useState(() => {
    let again = takeAgain();
    const cat = again?.category && allowed.includes(again.category) ? again.category : allowed[0];
    if (again && again.category !== cat) again = null; // an old offer from another category: start clean
    const unit = itemOptions(cat).units[0];
    againRef.current = again;
    return { category: cat, emoji: "📦", title: again?.title || "", festival: again?.festival || "", start: "now", food: again?.foodType || "",
      // shop categories with photos (since 20 Dec 2026): only photos, prices written on them; no price boxes
      items: (photoCat(cat) ? [] : again?.items || (again?.lines || []).map((x) => ({ n: x.n }))).filter((x) => !x.po).map((x) => ({ ...row(x.n, x.qu || unit), a: String(x.a ?? ""), p: String(x.p ?? ""), qn: x.qn || "", ...(x.ph ? { ph: x.ph } : {}) })), hours: "none", repeat: 1, dailyStart: null, // no end time by default (Dec 2026); repeat offers are gone
      photos: (again?.items || []).filter((x) => x.ph).slice(0, PHOTO_ONLY_MAX).map((x) => ({ ph: x.ph, ...(x.vd ? { vd: x.vd } : {}) })),
      lines: (again?.lines || []).map((x) => ({ n: x.n, b: x.b || "", t: x.t, d: String(x.d ?? "") })) };
  });
  const editing = againRef.current?.edit || null; // "Edit" on a live offer: save changes in place, no post used
  const lockTime = editing?.status === "scheduled"; // a repeat offer waiting for its next day keeps its times
  const lists = useOfferLists();
  // Food: the Veg / Non-veg choice picks which names and items are offered (none until it's chosen)
  const listKey = f.category === "food" ? (f.food ? `food-${f.food}` : "") : f.category;
  const freeText = FREE_TEXT_CATEGORIES.includes(f.category);
  // Fashion and Home appliances post items with real prices, like every other shop (the old "Flat X% off" lines used a
  // pretend ₹100 price; offers already posted that way still show correctly to customers)
  const isSale = false;
  // shop sale lines (fashion, appliances): what's on sale, brands, type of offer, discount % (up to 6)
  const blankLine = () => ({ n: "", b: "", t: "flat", d: "" });
  const lines = f.lines?.length ? f.lines : [blankLine()];
  const setLine = (i, k, v) => setF((p) => { const l = p.lines?.length ? p.lines : [blankLine()]; return { ...p, lines: l.map((x, j) => (j === i ? { ...x, [k]: v } : x)) }; });
  const addLine = () => setF((p) => { const l = p.lines?.length ? p.lines : [blankLine()]; return l.length >= 6 ? p : { ...p, lines: [...l, blankLine()] }; });
  const removeLine = (i) => setF((p) => { const l = (p.lines || []).filter((_, j) => j !== i); return { ...p, lines: l.length ? l : [blankLine()] }; });
  const [myItems, setMyItems] = useState(null);
  useEffect(() => { api.myItems().then(setMyItems).catch(() => setMyItems([])); }, []);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [checkOpen, setCheckOpen] = useState(false);
  // Dec 2026: posting goes one step per screen (Back / Next), every time. Next on an unfinished step shows a guide
  // box at the top of the step saying exactly what to do.
  const guided = true;
  const [si, setSi] = useState(0);
  const [tried, setTried] = useState(false);
  useEffect(() => { setTried(false); try { window.scrollTo(0, 0); } catch { /* ignore */ } }, [si]);
  const units = itemOptions(f.category).units;
  const setItem = (i, k, v) => setF((p) => ({ ...p, items: p.items.map((x, j) => (j === i ? { ...x, [k]: v } : x)) }));
  // Bus tickets: routes instead of items (up to 6): from, to, departure time, seats left, actual and offer price
  const blankRoute = (from = "") => ({ f: from, t: "", time: "", s: "", a: "", p: "", car: "", whole: false });
  // Travel (20 Dec 2026): bus tickets, car trips on a route, cars with a driver, self-drive cars
  const [tmode, setTmode] = useState(() => againRef.current?.tmode || "bus");
  const carRoute = tmode === "cartrip", carList = tmode === "carhire" || tmode === "selfdrive";
  const blankCar = () => ({ m: "", u: "per day", a: "", p: "", note: "" });
  const [cars, setCars] = useState(() => (againRef.current?.cars?.length ? againRef.current.cars.slice(0, MAX_ITEMS) : [blankCar()]));
  const setCar = (i, k, v) => setCars((l) => l.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const [routes, setRoutes] = useState(() => (againRef.current?.routes?.length ? againRef.current.routes.slice(0, BUS_MAX_ROUTES) : [blankRoute()]));
  const setRoute = (i, k, v) => setRoutes((l) => l.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const addRoute = () => setRoutes((l) => (l.length >= BUS_MAX_ROUTES ? l : [...l, blankRoute(l[l.length - 1]?.f || "")]));
  const removeRoute = (i) => setRoutes((l) => (l.length > 1 ? l.filter((_, j) => j !== i) : [blankRoute()]));
  const picked = (name) => f.items.some((x) => x.n === name);
  const togglePick = (name) => setF((p) => (p.items.some((x) => x.n === name)
    ? { ...p, items: p.items.filter((x) => x.n !== name) }
    : p.items.length >= maxItemsFor(p.category) ? p : { ...p, items: [...p.items, row(name, units[0])] }));
  const removeItem = (i) => setF((p) => ({ ...p, items: p.items.filter((_, j) => j !== i) }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const now = useNow(60000);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const job = f.category === "jobs";
  // Everything ends the same day (India time) by 11 PM, hotels and bus tickets too.
  // Posting is open only from 4 AM to 11 PM.
  const allDay = runs24x7(f.category);
  const dayStart = istDayStart(now);
  // 24×7 (Food, Hotels, Travel): up to 24 hours from now, on the half hour; everything else 11 PM today
  // open all day (Dec 2026): a timer can be up to 24 hours ahead, past midnight
  const rolling = allDay || HOURS.close >= 24; // up to 24 hours ahead (Dec 2026: every category)
  const closing = rolling ? Math.floor((now + 24 * 3600000) / 1800000) * 1800000 : dayStart + HOURS.close * 3600000;
  const hourNow = (now - dayStart) / 3600000; // hours since midnight, India time
  // salons are closed on Tuesday (India time): no salon posts that day (Dec 2026)
  const salonTuesday = f.category === "beauty" && new Date(Date.now() + 5.5 * 3600000).getUTCDay() === 2;
  const postingOpen = hourNow >= HOURS.postFrom && hourNow < HOURS.postTill && !salonTuesday; // everyone, hotels too
  const hoursLeft = (closing - now) / 3600000;
  // No scheduling: every offer goes live when posted. It ends at a clock time today, on the hour or half hour,
  // at least 30 minutes away (or 11 PM): up to 11 PM for every category.
  const closeHour = rolling ? (closing - dayStart) / 3600000 : HOURS.close; // past 24 = tomorrow
  const firstSlot = Math.ceil((hourNow + 0.5) * 2) / 2;
  const clockChoices = []; for (let h = Math.max(firstSlot, HOURS.open + 0.5); h < closeHour; h += 0.5) clockChoices.push("h" + h);
  // "No end time" (Dec 2026): stays until the partner ends it; not for Travel (buses and trips leave at set times)
  const routesOffer = f.category === "bus" && !!editing && (editing.items || []).some((x) => x?.d || x?.f || x?.m || x?.car); // older bus offer with routes
  const noEndOk = !routesOffer && !isAds && f.category !== "jobs";
  const catPaused = !editing && (config?.categoriesOff || []).includes(f.category); // switched off in Admin (31 Dec 2026)
  const choices = [...(noEndOk ? ["none"] : []), ...clockChoices, "close"];
  const startsAt = 0;
  const endsAtOf = (h) => (h === "close" ? closing : typeof h === "string" && h[0] === "h" ? Math.min(dayStart + Number(h.slice(1)) * 3600000, closing) : closing);
  // Edit: start with the offer's own end time (if it is still one of today's choices)
  useEffect(() => {
    if (!editing || lockTime || !editing.endsAt) return;
    const h = editing.alwaysOn ? "none" : "h" + Math.round(((editing.endsAt - dayStart) / 3600000) * 2) / 2;
    if (choices.includes(h)) setF((p) => ({ ...p, hours: h }));
    else if (!editing.alwaysOn) setF((p) => ({ ...p, hours: "close" }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const hourLabel = (h) => { const x = h % 24; return (x === 0 ? "12 midnight" : `${((Math.floor(x) + 11) % 12) + 1}${x % 1 ? ":30" : ""} ${x < 12 ? "AM" : "PM"}`) + (h > 24 ? " tomorrow" : ""); };
  const whenText = (ts) => (ts - istDayStart(now) >= 86400000 ? `${clockIST(ts)} tomorrow` : clockIST(ts));
  const setCategory = (c) => setF((p) => ({ ...p, category: c }));
  // 31 Dec 2026: Travel posts like every shop (photos or videos, a title, an end time). The routes form stays only to
  // edit an older bus offer that was posted with routes or cars.
  const isBus = routesOffer;
  // a departure time "22:30" is today (buses leave by 11 PM; times on the hour or half hour)
  const departOf = (hhmm) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || ""); if (!m) return null;
    let t = dayStart + (Number(m[1]) * 60 + Number(m[2])) * 60000;
    if (rolling && t <= Date.now() + 5 * 60000) t += 86400000; // open 24×7: an earlier clock time is tomorrow morning
    return t > Date.now() + 5 * 60000 && t < (rolling ? Date.now() + 86400000 : dayStart + 86400000) ? t : null;
  };
  const departChoices = []; for (let h = Math.ceil(((Date.now() + 5 * 60000 - dayStart) / 3600000) * 2) / 2; h <= (rolling ? (Date.now() + 86400000 - dayStart) / 3600000 - 0.01 : HOURS.close); h += 0.5) departChoices.push(`${String(Math.floor(h % 24)).padStart(2, "0")}:${h % 1 ? "30" : "00"}`);
  // the offer price is always lower than the actual price: shown on the row as soon as it isn't
  const priceBad = (x) => x.p !== "" && x.a !== "" && Number(x.a) > 0 && Number(x.p) >= Number(x.a);
  const timeLabel = (t) => { const at = departOf(t); return at ? hourLabel((at - dayStart) / 3600000) : hourLabel(Number(t.slice(0, 2)) + (t.endsWith("30") ? 0.5 : 0)); };
  const [timeFor, setTimeFor] = useState(null); // which route's departure popup is open
  const busRoutes = routes.map((x) => ({ from: x.f.trim(), to: x.t.trim(), departs: departOf(x.time), seats: carRoute && x.whole ? 1 : Math.round(Number(x.s)), a: Number(x.a), p: Number(x.p), car: carRoute ? (x.car || "").trim() : "", whole: carRoute && !!x.whole, raw: x }));
  const carRows = cars.map((x) => ({ m: x.m.trim(), u: x.u, a: Number(x.a), p: Number(x.p), note: x.note.trim(), raw: x }));
  const carFilled = carRows.filter((x) => x.m || x.raw.a || x.raw.p);
  const busFilled = busRoutes.filter((x) => x.from || x.to || x.raw.time || x.raw.a || x.raw.p);
  const photoOnlyOk = offerPhotoAllowed(f.category) && !isBus && !isSale; // every category with photos
  const photoEntries = photoOnlyOk ? (f.photos || []).filter((x) => x.ph).map((x, i) => ({ n: x.vd ? `Video ${i + 1}` : `Photo ${i + 1}`, po: true, a: 0, p: 0, q: "", ph: x.ph, ...(x.vd ? { vd: x.vd } : {}), raw: { a: "", p: "" } })) : [];
  const items = f.items.map((x) => ({ n: x.n.trim(), po: false, a: Number(x.a), p: Number(x.p), q: Number(x.qn) > 0 ? `${Number(x.qn)} ${x.qu || units[0]}` : "", ph: offerPhotoAllowed(f.category) ? x.ph || null : null, raw: x }));
  const photoCount = items.filter((x) => x.ph).length + photoEntries.length;
  const filled = [...items.filter((x) => x.n || x.raw.a !== "" || x.raw.p !== ""), ...photoEntries];
  const problems = [];
  const onlyPhotos = !isBus && !isSale && photoEntries.length > 0 && !items.some((x) => x.n || x.raw.a !== "" || x.raw.p !== "");
  if (f.title.trim().length < 3 && !onlyPhotos && !isBus) problems.push("an offer name");
  if (f.category === "food" && !f.food) problems.push("Veg or Non-veg");
  if (isBus && carList) {
    if (!carFilled.length) problems.push("at least one car");
    carFilled.forEach((x, i) => {
      if (x.m.length < 2) problems.push(`a name for car ${i + 1}`);
      else if (!(x.a > 0) || x.raw.p === "" || !(x.p >= 0)) problems.push(`both prices for ${x.m}`);
      else if (x.p >= x.a) problems.push(`an offer price for ${x.m} lower than the actual price`);
    });
  } else if (isBus) {
    if (!busFilled.length) problems.push("at least one route");
    busFilled.forEach((x, i) => {
      const name = x.from && x.to ? `${x.from} → ${x.to}` : `route ${i + 1}`;
      if (x.from.length < 2 || x.to.length < 2) problems.push(`From and To for route ${i + 1}`);
      else if (carRoute && x.car.length < 2) problems.push(`which car for ${name}`);
      else if (!x.departs) problems.push(`a departure time for ${name}`);
      else if (!(x.seats >= 1 && x.seats <= 99)) problems.push(`seats left for ${name}`);
      else if (!(x.a > 0) || x.raw.p === "" || !(x.p >= 0)) problems.push(`both prices for ${name}`);
      else if (x.p >= x.a) problems.push(`an offer price for ${name} lower than the actual price`);
    });
  } else if (isSale) {
    const used = lines.filter((x) => x.n || x.d || x.b);
    if (!used.length) problems.push("what's on sale");
    used.forEach((x, i) => {
      const fixed = saleTypeOf(x.t).fixed;
      if (x.n.trim().length < 2) problems.push(`what's on sale in line ${i + 1}`);
      else if (!fixed && !(Number(x.d) >= 1 && Number(x.d) <= 95)) problems.push(`a discount (1 to 95%) for ${x.n}`);
    });
  } else if (photoOnlyOk && !photoEntries.length) problems.push("at least one photo or video showing the actual and offer price");
  else if (!filled.length) problems.push("at least one item");
  if (!isBus && !isSale) filled.forEach((x, i) => {
    if (x.n.length < 2) problems.push(`a name for item ${i + 1}`);
    else if (x.po) { /* a photo entry: its photo is all it needs */ }
    else if (!(x.a > 0) || x.raw.p === "" || !(x.p >= 0)) problems.push(`both prices for ${x.n}`);
    else if (x.p >= x.a) problems.push(`an offer price for ${x.n} lower than its actual price`);
  });
  const wiz = guided && (photoOnlyOk || isBus) && !job;
  // Dec 2026: no separate price check: step 2 shows the example and asks for both prices on the photo
  // Travel: 1 what you're offering, 2 routes or cars (with prices), 3 check and post
  const steps = isBus ? ["about", "routes", "post"] : ["about", "photos", ...(lockTime ? [] : ["time"]), "post"];
  const cur = wiz ? steps[Math.min(si, steps.length - 1)] : null;
  const show = (k) => !wiz || cur === k;
  const STEP = {
    about: [f.category === "food" ? "Veg or Non-veg?" : "What is your offer?", f.category === "food" ? "Tap one. You can also give your offer a name (or skip it)." : "Give your offer a short name, or skip it."],
    ...(isBus ? { about: ["What are you offering?", "Tap one: bus tickets, car trip, car with driver or self-drive."] } : {}),
    routes: carList ? ["Add your cars", "For each car: its name, the price for a day / km / trip, the old price and the offer price."]
      : ["Add your routes", "For each route: from, to, the time it leaves, seats left and both prices."],
    photos: [videosOn ? "Add a photo or video" : "Add a photo", "Take a photo of your offer with both prices written on it."],
    prices: ["Check the prices", "Look at your photo below."],
    time: ["When should it end?", "Your offer goes live as soon as you post it."],
    post: [editing ? "Check and save" : "Check and post", "This is how customers will see your offer."],
  };
  const stepNeed = cur === "about" ? (f.category === "food" && !f.food ? "Tap Veg or Non-veg first" : f.title.trim().length > 0 && f.title.trim().length < 3 ? "Make the name a little longer, or clear it" : "")
    : cur === "photos" ? (!photoEntries.length ? (videosOn ? "Add at least one photo or video first" : "Add a photo first") : "")
    : cur === "routes" ? (problems.filter((x) => x !== "an offer name").length ? `Add ${problems.filter((x) => x !== "an offer name")[0]}` : "")
    // a repeat needs the partner's own daily start time (no guess: biryani may be ready only at 1 PM)
    : cur === "time" && f.repeat > 1 && !isBus && f.category !== "stay" && !editing && f.dailyStart == null ? "Choose what time it starts every day"
    : cur === "time" && f.repeat > 1 && f.category === "food" && !editing && !f.endPicked ? "Choose what time it ends every day"
    : "";
  const HOW = {
    about: "Tap 🟩 Veg or 🟥 Non-veg below. The name is optional: pick one or leave it.",
    routes: carList ? "Fill each car's box: the car name, “Price for” (day / km / trip), Actual ₹ and Offer ₹ (the offer must be lower). Tap ➕ Add car for one more."
      : "Fill each route's box: From, To, tap “Departs” to pick the time, Seats, Actual ₹ and Offer ₹ (the offer must be lower). Tap ➕ Add route for one more.",
    photos: "Tap 📷 Add photo below. Take a photo of your offer with the old price and the offer price written on it.",
    prices: "Look at your photo. If you can see the old price and the offer price, tap 👍 Yes. If not, tap 👎 No prices and it shows you how to fix it.",
  };
  const guide = wiz && ((tried && stepNeed) ? { t: stepNeed, h: HOW[cur] } : cur === "post" && problems.length ? { t: "Something is missing", h: `Go ◀ Back and add ${problems.join(", ")}.` } : null);
  const busGood = busFilled.filter((x) => x.from.length >= 2 && x.to.length >= 2 && (!carRoute || x.car.length >= 2) && x.departs && x.seats >= 1 && x.a > 0 && x.p >= 0 && x.p < x.a);
  const carGood = carFilled.filter((x) => x.m.length >= 2 && x.a > 0 && x.p >= 0 && x.p < x.a);
  const lastBus = busGood.reduce((m, x) => Math.max(m, x.departs), 0);
  const saleGood = lines.filter((x) => x.n.trim().length >= 2 && (saleTypeOf(x.t).fixed || (Number(x.d) >= 1 && Number(x.d) <= 95)))
    .map((x) => { const d = saleTypeOf(x.t).fixed ?? Math.round(Number(x.d)); return { n: x.n.trim(), b: x.b.trim(), t: x.t, d, a: 100, p: 100 - d }; });
  const good = isSale ? saleGood : isBus
    ? (carList ? carGood.map((x) => ({ n: `${x.m} ${x.u}`, a: x.a, p: x.p, k: tmode === "selfdrive" ? "self" : "hire", cm: x.m, u: x.u, ...(x.note ? { nt: x.note } : {}) }))
      : busGood.map((x) => ({ n: `${x.from} to ${x.to} ${clockIST(x.departs)}`, a: x.a, p: x.p, q: `${x.seats} seats`, f: x.from, t: x.to, d: x.departs, s: x.seats, ...(x.car ? { v: "car", cm: x.car, ...(x.whole ? { wc: true } : {}) } : {}) })))
    : photoOnlyFirst(filled.filter((x) => x.n.length >= 2 && (x.po ? !!x.ph : x.a > 0 && x.p >= 0 && x.p < x.a)));
  const best = good.filter((x) => !x.po).reduce((m, x) => (!m || 1 - x.p / x.a > 1 - m.p / m.a ? x : m), null);
  const orig = best ? best.a : 0, price = best ? best.p : null;
  const realPct = best ? Math.round((1 - best.p / best.a) * 100) : null;

  const preview = {
    id: "preview", businessId: business.id, business: { name: business.name, city: business.city, lat: business.lat, lng: business.lng },
    title: f.title || (isBus ? TRAVEL_TITLES[tmode] : photoEntries.length ? "Today's offer" : "Your offer name"), description: "", category: f.category, emoji: f.emoji, photoUrl: good.find((x) => x.ph)?.ph.cardUrl || null, festival: f.festival || null,
    items: isBus || isSale ? good : good.map(({ n, a, p, q, ph, po, vd }) => ({ n, ...(po ? { po: true } : { a, p }), ...(q ? { q } : {}), ...(ph ? { img: ph.cardUrl, imgFull: ph.cardUrl } : {}), ...(vd ? { vd } : {}) })),
    origPrice: orig || 0, price, quantity: "", endsAt: isBus && !carList ? (lastBus || now + 3600000) : isAds && adEnd ? adEnd : endsAtOf(f.hours) - Date.now() + now, status: "live", ...(noEndOk && f.hours === "none" ? { alwaysOn: true } : {}),
  };

  // "Make offer live" first shows the offer to check (Edit or continue), then the posting rules; posting happens after "I understand, post my offer"
  const submit = () => { if (!problems.length) setCheckOpen(true); };
  const post = async () => {
    setRulesOpen(false);
    setBusy(true); setErr("");
    try {
      const offer = {
        title: f.title.trim().length >= 3 ? f.title.trim() : isBus ? TRAVEL_TITLES[tmode] : "Today's offer", category: f.category, emoji: f.emoji,
        ...(isBus
          ? (carList ? { cars: carGood.map(({ m, u, a, p, note }) => ({ k: tmode === "selfdrive" ? "self" : "hire", m, u, a, p, ...(note ? { note } : {}) })), endsAt: endsAtOf(f.hours) }
            : { routes: busGood.map(({ from, to, departs, seats, a, p, car, whole }) => ({ from, to, departs, seats, a, p, ...(car ? { v: "car", car, whole } : {}) })) })
          : { items: isSale ? good.map(({ n, b, t, d }) => ({ n, b, t, d })) : good.map(({ n, a, p, q, ph, po, vd }) => ({ n, ...(po ? { po: true } : { a, p }), ...(q ? { q } : {}), ...(ph ? { ph: { card: ph.card, full: ph.full } } : {}), ...(vd ? { vd: vd.k === "up" ? { k: "up", u: vd.u, s: vd.s } : { k: vd.k, id: vd.id } } : {}) })), endsAt: isAds ? adEnd : endsAtOf(f.hours),
            ...(startsAt ? { startsAt } : {}),
            ...(noEndOk && f.hours === "none" ? { alwaysOn: true } : editing?.alwaysOn ? { alwaysOn: false } : {}) }),
        ...(f.festival ? { festival: f.festival } : {}),
        ...(f.category === "food" ? { foodType: f.food } : {}),
        rulesAccepted: true, rulesVersion: POSTING_RULES_VERSION,
      };
      if (editing) {
        // Edit keeps the offer's repeat days and daily start (the server keeps them too)
        const { repeatDays, dailyStart, rulesAccepted, rulesVersion, ...changes } = offer; // eslint-disable-line no-unused-vars
        await api.updateOffer(editing.id, changes);
        toast("Offer updated ✅ Customers see the changes now");
        navigate("/owner/offers");
        return;
      }
      await api.createOffer(offer);
      toast(isAds ? `Your ad is live till ${dateLabel(adEnd, true)} 🎉` : f.repeat > 1 ? `Your offer is live 🎉 It repeats for ${f.repeat} days` : "Your offer is live 🎉");
      navigate("/owner/offers");
    } catch (e) { setErr(errText(e)); setBusy(false); }
  };

  // Outside posting hours (11 PM – 4 AM) nobody can post:
  // show a closed screen instead of a form they can't send.
  if (!postingOpen && !editing) return (
    <div className="page"><StatusBanner />
      <div className="card" style={{ display: "block", textAlign: "center", padding: 24, marginTop: 16 }}>
        <div style={{ fontSize: 40 }}>{salonTuesday ? "💇" : "🌙"}</div>
        <h2>{salonTuesday ? "Salons are closed on Tuesday" : "Posting opens soon"}</h2>
        <p className="muted">{salonTuesday ? "Salon offers can't be posted on Tuesday. Please post again tomorrow. Repeat offers skip Tuesday by themselves." : "You can post offers between 4 AM and 11 PM (India time), and every offer ends by 11 PM the same day."}</p>
        <a className="btn ghost" href="#/owner/offers">See my offers</a>
      </div>
    </div>
  );
  if (business && business.status !== "verified") return (
    <div className="page"><StatusBanner />
      <div className="card" style={{ textAlign: "center", padding: 24 }}>
        <div style={{ fontSize: 40 }}>🛡️</div>
        <h2>{business.status === "pending" ? "KYC in progress" : "Posting is for trusted partners"}</h2>
        <p className="muted">Once our team verifies your business (KYC) you can post same-day offers in your own category.</p>
        <a className="btn" href="#/owner/business">Check business profile</a>
      </div>
    </div>
  );
  return (
    <>
      {wiz ? <div className="wz-h">
        <div className="wz-top"><span>{editing ? "Edit your offer" : "Post an offer"}</span><b>Step {steps.indexOf(cur) + 1} of {steps.length}</b></div>
        <div className="wz-bar" aria-hidden="true">{steps.map((k, i) => <i key={k} className={i <= steps.indexOf(cur) ? "on" : ""} />)}</div>
        <h1 className="wz-t">{STEP[cur][0]}</h1><div className="wz-s">{STEP[cur][1]}</div>
        {guide && <div className="wz-guide" role="alert"><span aria-hidden="true">✋</span><div><b>{guide.t}</b><p>{guide.h}</p></div></div>}
      </div>
      : <div className="page-h"><h1 className="title">{editing ? "Edit your offer" : "Post an offer"}</h1><div className="muted">{editing ? "Fix a photo, price, item or the end time. Doesn't use a post." : "A real discount, live as soon as you post it"}</div></div>}
      <StatusBanner />
      {!job && show("about") && <div style={{ padding: "0 16px" }}><AllDayNote category={f.category} /></div>}
      {!wiz && <div style={{ padding: "0 16px" }}>{isAds ? <DateLine label="Ad runs" text={adEnd ? `${dateLabel(Date.now())} → ${dateLabel(adEnd, true)}, 11:59 PM` : "Needs a local ads pack"} hint={adEnd ? "One ad for your whole plan. The dates come from your plan." : ""} />
        : <DateLine label="Date" text={`Today, ${dateLabel(Date.now(), false, true)}`} hint="Filled in automatically." />}</div>}
      {(!business.state || !business.city || !business.pincode || business.lat == null) && <a className="banner warn" href="#/owner/business">📍 Add your pincode and shop location in Business profile before posting. Customers see offers near them.</a>}
      <div className="form">
        {isBus && show("about") && <div className="fld">{!wiz && <label>What are you offering?</label>}
          <div className="tmodes" role="radiogroup" aria-label="Travel offer type">
            {[["bus", "🚌", "Bus tickets"], ["cartrip", "🚗", "Car trip", "on a route"], ["carhire", "🧑‍✈️", "Car with driver", "per day / km / trip"], ["selfdrive", "🔑", "Self-drive car", "per day"]].map(([k, ic, t, sub]) => (
              <button key={k} type="button" role="radio" aria-checked={tmode === k} className={"tmode" + (tmode === k ? " on" : "")} onClick={() => setTmode(k)}>
                <span aria-hidden="true">{ic}</span><b>{t}</b>{sub && <small>{sub}</small>}</button>))}
          </div></div>}
        {show("about") && <>{!wiz && <div className="fld"><label>Category</label>
          {allowed.length > 1
            ? <select value={f.category} onChange={(e) => setCategory(e.target.value)}>{allowed.map((id) => <option key={id} value={id}>{categoryOf(id).label}</option>)}</select>
            : <div className="locked-field" aria-label="Category (locked)"><span>{categoryOf(f.category)?.label}</span><span aria-hidden="true">🔒</span></div>}
          <span className="hint">{job
            ? "Workers for your own shop only. Shown to customers within 10 km, like a local ad."
            : allDay
              ? "You can post only in your registered category."
              : "You can post only in your registered category. Post any time; pick an end time or no end time."}</span></div>}
        {f.category === "pets" && <div className="banner warn" role="note" style={{ margin: "0 0 12px" }}>🚫<span><b>Selling dogs, cats or any animal is not allowed.</b> Post only pet services and products (grooming, boarding, vet care, training, food). Posting animals for sale can lead to your account being suspended or closed.</span></div>}
        {f.category === "food" && <FoodTypePick value={f.food} onChange={(v) => setF((p) => (p.food === v ? p : { ...p, food: v, ...(p.food ? { title: "", items: [] } : {}) }))} />}
        {/* food: Veg or Non-veg comes first; the name and festival boxes show after one is tapped */}
        {(f.category !== "food" || f.food) && !isBus && <>
        <NamePick value={f.title} festival={f.festival} max={TITLE_MAX} optional={isBus || photoOnlyOk}
          festivals={festivalsNow(lists, f.category)} options={[...(lists.names[listKey] || lists.names[f.category] || []), ...GENERIC_NAMES]}
          onPick={(title, festival) => setF((p) => ({ ...p, title, festival }))} />
        </>}</>}
        {isBus && !show("routes") ? null : isBus && carList ? <>
          <div className="fld"><label>{tmode === "selfdrive" ? "Self-drive cars" : "Cars with driver"} <span className="muted small">({cars.length} of {MAX_ITEMS})</span></label>
            <datalist id="carmodels">{CAR_MODELS.map((m) => <option key={m} value={m} />)}</datalist>
            <div className="routesed">
              {cars.map((x, i) => (
                <div className="rte" key={i}>
                  <span className="rn">Car {i + 1}</span>
                  <button type="button" className="ix" onClick={() => setCars((l) => (l.length > 1 ? l.filter((_, j) => j !== i) : [blankCar()]))} aria-label={`Remove car ${i + 1}`}><Icon d="x" size={14} stroke={2.4} /></button>
                  <div className="rg2">
                    <label>Car<input list="carmodels" maxLength={40} value={x.m} onChange={(e) => setCar(i, "m", e.target.value)} placeholder="Swift Dzire" /></label>
                    <label>Price for<select value={CAR_UNITS[tmode === "selfdrive" ? "self" : "hire"].includes(x.u) ? x.u : "per day"} onChange={(e) => setCar(i, "u", e.target.value)}>
                      {CAR_UNITS[tmode === "selfdrive" ? "self" : "hire"].map((u) => <option key={u} value={u}>{u}</option>)}</select></label>
                  </div>
                  <div className="rg2">
                    <label>Actual ₹<input type="number" min="1" inputMode="numeric" value={x.a} onChange={(e) => setCar(i, "a", e.target.value)} placeholder="3000" /></label>
                    <label>Offer ₹<input className={"op" + (priceBad(x) ? " bad" : "")} type="number" min="0" inputMode="numeric" value={x.p} onChange={(e) => setCar(i, "p", e.target.value)} placeholder="2400" /></label>
                  </div>
                  <label className="rnote">Note <span className="muted small">(optional)</span><input maxLength={60} value={x.note} onChange={(e) => setCar(i, "note", e.target.value)} placeholder={tmode === "selfdrive" ? "Fuel extra, licence needed" : "Hyderabad local, toll extra"} /></label>
                  {priceBad(x) && <div className="pricebad" role="alert">Offer price must be lower than the actual price (₹{Number(x.a)}).</div>}
                </div>
              ))}
              {cars.length < MAX_ITEMS && <button type="button" className="iadd" onClick={() => setCars((l) => [...l, blankCar()])}><Icon d="plus" size={16} stroke={2.4} />Add car</button>}
            </div>
          </div>
          <div className="fld"><label>Offer ends at</label>
            <select value={choices.includes(f.hours) ? f.hours : "close"} onChange={(e) => set("hours", e.target.value)}>
              {choices.map((h) => <option key={h} value={h}>{h === "close" ? `${hourLabel(closeHour)} (closing time)` : hourLabel(Number(h.slice(1)))}</option>)}
            </select>
            <span className="hint">Your offer goes live as soon as you post it.</span></div>
        </> : isBus ? <>
          <div className="fld"><label>{carRoute ? "Car trips" : "Routes"} <span className="muted small">({routes.length} of {BUS_MAX_ROUTES})</span></label>
            {carRoute && <datalist id="carmodels">{CAR_MODELS.map((m) => <option key={m} value={m} />)}</datalist>}
            <div className="routesed">
              {routes.map((x, i) => {
                const dep = departOf(x.time);
                return (
                  <div className="rte" key={i}>
                    <span className="rn">{carRoute ? "Trip" : "Route"} {i + 1}</span>
                    <button type="button" className="ix" onClick={() => removeRoute(i)} aria-label={`Remove route ${i + 1}`}><Icon d="x" size={14} stroke={2.4} /></button>
                    <div className="rg2">
                      <label>From<input maxLength={40} value={x.f} onChange={(e) => setRoute(i, "f", e.target.value)} placeholder="Hyderabad" /></label>
                      <label>To<input maxLength={40} value={x.t} onChange={(e) => setRoute(i, "t", e.target.value)} placeholder="Vijayawada" /></label>
                    </div>
                    {carRoute && <div className="rg2">
                      <label>Car<input list="carmodels" maxLength={40} value={x.car || ""} onChange={(e) => setRoute(i, "car", e.target.value)} placeholder="Innova Crysta" /></label>
                      <div className="wholecar"><span>Booking</span><span className="wc-sw" role="group" aria-label="Seats or the whole car">
                        <button type="button" className={"chip small" + (!x.whole ? " on" : "")} onClick={() => setRoute(i, "whole", false)}>Seats</button>
                        <button type="button" className={"chip small" + (x.whole ? " on" : "")} onClick={() => setRoute(i, "whole", true)}>Whole car</button></span></div>
                    </div>}
                    <div className="rg4">
                      <label>Departs<button type="button" className="timepick" aria-haspopup="dialog" onClick={() => setTimeFor(i)}>
                        {departChoices.includes(x.time) ? timeLabel(x.time) : "Pick a time"}<span aria-hidden="true">▾</span></button></label>
                      {carRoute && x.whole ? <label>Seats<input disabled value="Whole car" readOnly /></label>
                        : <label>Seats<input type="number" min="1" max={carRoute ? 20 : 99} inputMode="numeric" value={x.s} onChange={(e) => setRoute(i, "s", e.target.value)} placeholder={carRoute ? "3" : "6"} /></label>}
                      <label>Actual ₹<input type="number" min="1" inputMode="numeric" value={x.a} onChange={(e) => setRoute(i, "a", e.target.value)} placeholder="1200" /></label>
                      <label>Offer ₹<input className={"op" + (priceBad(x) ? " bad" : "")} type="number" min="0" max={Number(x.a) > 0 ? Number(x.a) - 1 : undefined} inputMode="numeric" value={x.p} onChange={(e) => setRoute(i, "p", e.target.value)} placeholder="750" aria-invalid={priceBad(x) || undefined} /></label>
                    </div>
                    {priceBad(x) && <div className="pricebad" role="alert">Offer price must be lower than the actual price (₹{Number(x.a)}).</div>}
                    {dep && <div className="hint">Leaves {timeLabel(x.time)} today · shown until then (in {hoursText(dep - now)})</div>}
                  </div>
                );
              })}
              {routes.length < BUS_MAX_ROUTES && <button type="button" className="iadd" onClick={addRoute}><Icon d="plus" size={16} stroke={2.4} />{carRoute ? "Add trip" : "Add route"}</button>}
            </div>
          </div>
          {realPct != null && <div className="pctline">Best deal: <b>{realPct}% off</b> <span className="muted small">· customers see "Up to {realPct}% off"</span></div>}
          <div className="banner ok" style={{ margin: 0 }}>⏱️<span>{lastBus ? <>Your offer stays live until the last {carRoute ? "car" : "bus"} leaves: <b>{whenText(lastBus)}</b> (in {hoursText(lastBus - now)}). Each route disappears when its bus leaves.</> : "Each route disappears when its bus leaves. Seats left can be changed later from My offers, free."}</span></div>
        </> : <>
        {isSale ? <SaleLines category={f.category} lists={lists} lines={lines} setLine={setLine} addLine={addLine} removeLine={removeLine} />
          : photoOnlyOk ? (!show("photos") ? null : <PhotoGrid part={cur} photos={f.photos || []} max={onePhotoPost(f.category) ? 1 : Math.min(PHOTO_ONLY_MAX, maxItemsFor(f.category))} setPhotos={(fn) => setF((p) => ({ ...p, photos: fn(p.photos || []) }))} category={f.category} food={f.food} />)
          : <div className="fld"><label>{f.category === "stay" ? "Room types" : "Items"}</label>
          <ItemPicker options={f.category === "stay" ? (lists.items.stay || [])
              : [...(myItems || []).map((x) => x.name).filter((n) => !(lists.items[listKey] || []).includes(n) && !(f.food === "veg" && isNonVeg(n))), ...(lists.items[listKey] || [])]}
            allowOther={f.category !== "stay"} picked={f.items.map((x) => x.n)} full={f.items.length + photoEntries.length >= maxItemsFor(f.category)} max={maxItemsFor(f.category)} onAdd={(n) => { if (!picked(n)) togglePick(n); }} />
          <span className="hint">{f.category === "stay" ? "Pick each room type, then enter its prices and rooms left below." : `Pick each item, then enter its prices below. Up to ${maxItemsFor(f.category)} items.`}</span></div>}
        {!isSale && f.items.length > 0 && <div className="fld"><label>{f.category === "ads" ? "Actual price and discount price" : "Today's prices"}</label>
          {offerPhotoAllowed(f.category) && <div className="hint" style={{ margin: "-2px 0 8px" }}>{photosMaxFor(f.category) === 1 ? "📷 You can add one photo to this offer: your product, shop board or discount poster. No people's faces." : `📷 You can add a photo for each item (up to ${photosMaxFor(f.category)}). Real photos of the item only, no people's faces.`}</div>}
          <div className="pitems">
            {f.items.map((x, i) => (
              <div className="pitem" key={x.n}>
                <div className="pin"><b>{x.n}</b><button type="button" className="ix" onClick={() => removeItem(i)} aria-label={`Remove ${x.n} from this offer`}><Icon d="x" size={16} stroke={2.4} /></button></div>
                <div className="pgrid">
                  <label>Actual ₹<input type="number" min="1" inputMode="numeric" value={x.a} onChange={(e) => setItem(i, "a", e.target.value)} placeholder="400" /></label>
                  <label>Offer ₹<input className={"op" + (priceBad(x) ? " bad" : "")} type="number" min="0" max={Number(x.a) > 0 ? Number(x.a) - 1 : undefined} inputMode="numeric" value={x.p} onChange={(e) => setItem(i, "p", e.target.value)} placeholder="200" aria-invalid={priceBad(x) || undefined} /></label>
                  <label>Quantity<input type="number" min="1" inputMode="numeric" value={x.qn} onChange={(e) => setItem(i, "qn", e.target.value)} placeholder="Optional" /></label>
                </div>
                {priceBad(x) && <div className="pricebad" role="alert">Offer price must be lower than the actual price (₹{Number(x.a)}).</div>}
                {offerPhotoAllowed(f.category) && <OfferPhotoPicker value={x.ph || null} onChange={(v) => setItem(i, "ph", v)} full={!x.ph && photoCount >= photosMaxFor(f.category)} max={photosMaxFor(f.category)} />}
                {units.length > 1 && <div className="chips wrap" style={{ marginTop: 6 }}>{units.map((u) => (
                  <button key={u} type="button" className={"chip small " + ((x.qu || units[0]) === u ? "on" : "")} aria-pressed={(x.qu || units[0]) === u} onClick={() => setItem(i, "qu", u)}>{u}</button>))}</div>}
                {Number(x.qn) > 0 && <div className="hint">Customers see "{Number(x.qn)} {x.qu || units[0]} left"</div>}
              </div>
            ))}
          </div>
        </div>}
        {realPct != null && <div className="pctline">Best deal: <b>{realPct}% off</b> <span className="muted small">· customers see "Up to {realPct}% off"</span></div>}
        {/* Food: a repeat asks its own From / To times (in the repeat box), so this one hides then */}
        {!isAds && !lockTime && show("time") && !(f.category === "food" && f.repeat > 1 && !editing) && <div className="fld">{!wiz && <label>{job ? "Show till" : "Offer ends at"}</label>}
          <select value={choices.includes(f.hours) ? f.hours : noEndOk ? "none" : "close"} onChange={(e) => set("hours", e.target.value)}>
            {choices.map((h) => <option key={h} value={h}>{h === "none" ? "No end time · stays until you end it" : h === "close" ? `${hourLabel(closeHour)} (longest timer)` : hourLabel(Number(h.slice(1)))}</option>)}
          </select>
          <span className="hint">Your offer goes live as soon as you post it. {f.hours === "none" && noEndOk ? "It stays day and night until you end it. After 30 days we'll ask if it's still on." : "Or set a timer: every 30 minutes, up to 24 hours ahead."}</span></div>}
        </>}
        {show("post") && <div className="muted small">{business.hidePhone ? <>Customers will contact you on <b>{[business.instagram && "Instagram", business.youtube && "YouTube"].filter(Boolean).join(" / ")}</b> (your number is hidden).</> : <>Customers will contact you on <b>{prettyPhone(business.phone)}</b> ({business.city}).</>} <a className="link" href="#/owner/business">Change</a></div>}
      </div>
      {show("post") && <><div className="label-up">How customers see it</div>
      <div style={{ paddingTop: 8 }}><OfferCard offer={preview} preview /></div></>}
      {wiz && cur !== "post" ? <div className="pad wz-nav">
        <button type="button" className={"btn main wz-next" + (stepNeed ? " wait" : "")} onClick={() => { if (stepNeed) { setTried(true); try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch { /* ignore */ } } else setSi(steps.indexOf(cur) + 1); }}>Next ▶</button>
        {steps.indexOf(cur) > 0 && <button type="button" className="btn ghost" onClick={() => setSi(steps.indexOf(cur) - 1)}>◀ Back</button>}
      </div> :
      <div className="pad" style={{ paddingTop: 0 }}>
        {err && <><div className="error">{err}</div><TicketHint style={{ marginBottom: 10 }} /></>}
        {isAds ? <AdPlanStatus liveAd={liveAd} adEnd={adEnd} style={{ margin: "0 0 12px" }} />
          : editing ? <div className="banner ok" style={{ margin: "0 0 12px", display: "block" }}><b>✏️ Editing your {editing.status === "scheduled" ? "repeat offer" : "live offer"}</b>
              <div className="small" style={{ marginTop: 2 }}>{editing.repeat ? `It repeats for ${editing.repeat.days} days (today is day ${editing.repeat.day}). Your changes show now and on the days after. ` : "Your changes show to customers as soon as you save. "}{lockTime ? "Its times stay the same while it waits for its next day." : "This doesn't use a post."} <b>You can edit a post once{editing.repeat ? " a day" : ""}, so check everything before saving.</b></div></div>
          : <PostsLeft left={postsLeft} perDay={perDay} allDay={runs24x7(allowed[0])} style={{ margin: "0 0 12px" }} />}
        {againRef.current && !editing && <div className="banner ok" style={{ margin: "0 0 12px" }}>🔁<span>Copied from a past offer. Check today's prices{f.category === "bus" ? ", times and seats" : " and the end time"}, then post.</span></div>}
        {catPaused && <div className="banner warn" style={{ margin: "0 0 12px" }}>⏸️<span>Offers in {categoryOf(f.category)?.label || "this category"} are paused right now. Please check again later.</span></div>}
        {!postingOpen && !editing && <div className="banner warn" style={{ margin: "0 0 12px" }}>{salonTuesday ? <>💇<span>Salons are closed on Tuesday. Please post again tomorrow.</span></> : <>🌙<span>Posting is closed now. Partners can post from 4 AM to 11 PM (India time). Post again at 4 AM.</span></>}</div>}
        <button className="btn main" disabled={busy || catPaused || problems.length > 0 || (editing ? false : (isAds ? !adEnd || !!liveAd : postsLeft === 0) || !postingOpen)} onClick={submit}>{busy ? (editing ? "Saving…" : "Posting…") : editing ? "💾 Save changes" : job ? "📣 Post job opening" : "🚀 Make offer live"}</button>
        {problems.length > 0 && <div className="needs" role="status">⚠️ <span>To post, add {problems.join(", ")}.</span></div>}
        <div className="note">By posting, you confirm this offer is genuine and you will honour it. You are responsible for your offer; {APP_NAME} only connects you with customers.</div>
        {wiz && <button type="button" className="btn ghost" onClick={() => setSi(steps.indexOf(cur) - 1)}>◀ Back</button>}
      </div>}
      {checkOpen && (
        <Sheet onClose={() => setCheckOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="check-h">
            <h2 id="check-h" style={{ marginTop: 0 }}>Is everything correct?</h2>
            <div className="muted small" style={{ marginBottom: 10 }}>Check the name, prices and time. This is exactly what customers will see.</div>
            <OfferCard offer={preview} preview />
            {photoOnlyOk && photoEntries.length > 0 && <>
              <div className="small" style={{ fontWeight: 700, margin: "12px 0 6px" }}>Your {photoEntries.length} {photoEntries.some((x) => x.vd) ? (photoEntries.every((x) => x.vd) ? `video${photoEntries.length > 1 ? "s" : ""}` : "photos & videos") : `photo${photoEntries.length > 1 ? "s" : ""}`}: check the actual and offer price on each</div>
              <div className="og-grid">{photoEntries.map((x, i) => <span key={i} className="og-cell"><img src={x.ph.cardUrl} alt={`Photo ${i + 1}`} /></span>)}</div>
            </>}
            {realPct >= 70 && <div className="banner warn" style={{ margin: "12px 0 0" }}>⚠️<span>That's a very big discount ({realPct}% off). Please check the prices before posting.</span></div>}
            <div className="banner ok" style={{ margin: "12px 0 0" }}>⏰<span>{isAds && adEnd ? <>Goes live now and stays live till <b>{dateLabel(adEnd, true)}, 11:59 PM</b>.</> : lockTime ? <>Your changes show on its next day, at the same times as before.</> : noEndOk && f.hours === "none" ? <>{editing ? "Stays live" : "Goes live now"} with <b>no end time</b>: it stays until you end it.</> : <>{editing ? "Stays live and ends at" : "Goes live now and ends at"} <b>{hourLabel((endsAtOf(f.hours) - dayStart) / 3600000)}</b>.</>}</span></div>
            <button className="btn main" style={{ marginTop: 12 }} onClick={() => { setCheckOpen(false); if (editing) post(); else setRulesOpen(true); }}>{editing ? "Yes, save changes" : "Yes, post it"}</button>
            <button className="btn ghost" onClick={() => setCheckOpen(false)}>✏️ Edit</button>
          </div>
        </Sheet>
      )}
      {rulesOpen && <PostingRules category={f.category} onAgree={post} onClose={() => setRulesOpen(false)} />}
      {timeFor != null && (
        <Sheet onClose={() => setTimeFor(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="tp-h">
            <h2 id="tp-h" style={{ margin: "0 0 4px" }}>When does this bus leave?</h2>
            <div className="muted small" style={{ marginBottom: 12 }}>{(routes[timeFor]?.f || "From")} → {(routes[timeFor]?.t || "To")} · every 30 minutes, up to 24 hours ahead</div>
            {departChoices.length === 0 ? <div className="banner warn" style={{ margin: 0 }}>No departure times left to pick right now. Please try again in a few minutes.</div> : (
              <div className="timegrid">{departChoices.map((t) => (
                <button key={t} type="button" className={"chip" + (routes[timeFor]?.time === t ? " on" : "")} aria-pressed={routes[timeFor]?.time === t}
                  onClick={() => { setRoute(timeFor, "time", t); setTimeFor(null); }}>{timeLabel(t)}</button>))}</div>)}
            <button type="button" className="btn ghost" style={{ marginTop: 12, width: "100%" }} onClick={() => setTimeFor(null)}>Close</button>
          </div>
        </Sheet>)}
    </>
  );
}

// A dropdown of choices with "Other (type your own)" last; Other opens a box to type.
// Dec 2026: the offer name as big buttons to tap (festival names first, then the category's names, then general
// ones), and "Type my own" last. A festival name also sets the festival tag; any other name clears it.
function NamePick({ value, festival, options, festivals, onPick, max = 60, optional }) {
  const fests = festivals.map((x) => ({ n: festivalName(x), fest: x.name }));
  const names = [...new Set(options)].filter((n) => !fests.some((x) => x.n === n)).map((n) => ({ n, fest: "" }));
  const known = [...fests, ...names].some((x) => x.n === value);
  const [typing, setTyping] = useState(() => !!value && !known);
  const [more, setMore] = useState(() => names.findIndex((x) => x.n === value) >= 6);
  const shown = more ? names : names.slice(0, 6);
  const tile = (x) => (
    <button key={x.n} type="button" role="radio" aria-checked={value === x.n} className={"np" + (x.fest ? " fest" : "") + (value === x.n && !typing ? " on" : "")}
      onClick={() => { setTyping(false); onPick(value === x.n ? "" : x.n, value === x.n ? "" : x.fest); }}>
      <span className="np-ic" aria-hidden="true">{value === x.n && !typing ? "✓" : x.fest ? "🪔" : ""}</span><span className="np-t">{x.n}</span></button>);
  return (
    <div className="fld namepick"><label>Offer name {optional && <span className="muted small">(optional)</span>}</label>
      {fests.length > 0 && <><div className="np-g">🪔 Festival</div><div className="np-grid" role="radiogroup" aria-label="Festival offer names">{fests.map(tile)}</div></>}
      <div className="np-g">Popular names</div>
      <div className="np-grid" role="radiogroup" aria-label="Offer names">
        {shown.map(tile)}
        <button type="button" className={"np own" + (typing ? " on" : "")} onClick={() => { setTyping(true); if (known) onPick("", ""); }}>
          <span className="np-ic" aria-hidden="true">✏️</span><span className="np-t">Type my own</span></button>
      </div>
      {names.length > 6 && <button type="button" className="link np-more" onClick={() => setMore((v) => !v)}>{more ? "Show fewer names" : `Show ${names.length - 6} more names`}</button>}
      {typing && <input autoFocus maxLength={max} value={value} onChange={(e) => onPick(e.target.value, "")} placeholder="Type your offer name" style={{ marginTop: 8 }} />}
      {festival && <span className="hint">🪔 Customers see a {festival} tag on your offer.</span>}
    </div>
  );
}

function PickOrType({ value, options, onChange, max = 60, placeholder, pickLabel = "Pick one" }) {
  const [other, setOther] = useState(() => !!value && !options.includes(value));
  return (
    <>
      <select value={other ? "__other" : options.includes(value) ? value : ""} onChange={(e) => {
        if (e.target.value === "__other") { setOther(true); onChange(""); } else { setOther(false); onChange(e.target.value); }
      }}>
        <option value="" disabled>{pickLabel}</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
        <option value="__other">Other (type your own)</option>
      </select>
      {other && <input style={{ marginTop: 8 }} maxLength={max} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoFocus />}
      {other && <Counter n={value.length} max={max} />}
    </>
  );
}

// Items for an offer, picked from the category's list (your own earlier "Other" items first); Other adds a typed one.
// Photos with no prices (a menu card, price list or product photo): up to 2 an offer, in any category with photos.
// No caption: the offer name says what it is; customers see "Photo 1", "Photo 2" and "Call for price".

// Travel cars (20 Dec 2026): common cars to pick from (the partner can type any other), and what a price is for
// a Travel offer posted without a name gets one from its kind
export const TRAVEL_TITLES = { bus: "Bus tickets today", cartrip: "Car trips today", carhire: "Cars with driver today", selfdrive: "Self-drive cars today" };
export const CAR_MODELS = ["Swift Dzire", "Toyota Etios", "Honda Amaze", "Maruti Ertiga", "Toyota Innova", "Innova Crysta", "Kia Carens", "Mahindra XUV700", "Toyota Fortuner", "Tempo Traveller (12 seats)", "Hatchback", "Sedan", "SUV"];
export const CAR_UNITS = { hire: ["per day", "per km", "per trip", "8 hrs / 80 km", "airport drop"], self: ["per day", "per 12 hours", "per week"] };

// Repeat an offer for up to 7 days as one post (20 Dec 2026). Today it goes live at once; each next day it goes live
// by itself at the daily start time and ends at the same end time. Only today uses a post; "End now" stops it.
export const REPEAT_MAX_DAYS = 15;
// Dec 2026: repeat for 7 or 15 days only (when it ends, partner Home asks "Repeat again?")
export const REPEAT_CHOICES = [1, 7, 15];
// daily start time in minutes after midnight: the partner's pick, or now (rounded down to the half hour), kept between
// opening time and 30 minutes before the end time
// An offer with no end time, 30 days on (Dec 2026): "Is it still on?" Yes keeps it 37 more days; End now ends it.
function StillOnAsk({ offer, onDone }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const yes = async () => {
    setBusy(true);
    try { await api.ownerStillOn(offer.id); toast("Thanks. It stays live."); onDone?.(); } catch (e) { toast({ fail: e?.message || "Couldn't save. Please try again." }); }
    setBusy(false);
  };
  return (
    <div className="banner warn" style={{ margin: "8px 0 0", alignItems: "center" }}>❓<span style={{ flex: 1 }}><b>Still on?</b> Live for 30 days now.</span>
      <button type="button" className="btn main sm" disabled={busy} onClick={yes}>Still on</button></div>
  );
}

function repeatStartOf(pick, endH, openH) {
  const nowMin = Math.floor(((Date.now() + 19800000) % 86400000) / 60000 / 30) * 30;
  const v = pick == null ? nowMin : pick;
  return Math.max(openH * 60, Math.min(v, endH * 60 - 30));
}
function RepeatPicker({ f, set, endH, openH, hourLabel, endChoices = [] }) {
  const chosen = f.dailyStart != null; // the partner picks it; nothing is filled in for them
  const isFood = f.category === "food"; // Food chooses From and To for a repeat; other shops only the start (end = above)
  const start = chosen ? repeatStartOf(f.dailyStart, Math.min(endH, 24), openH) : null;
  const opts = []; for (let m = openH * 60; m <= Math.min(endH, 24) * 60 - 30; m += 30) opts.push(m);
  const at = (k) => new Date(Date.now() + 19800000 + k * 86400000);
  const dm = (k) => at(k).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
  const n = REPEAT_CHOICES.includes(f.repeat) ? f.repeat : 1;
  // salons are closed on Tuesday: those days are skipped, so the last day moves on
  const skip = (k) => f.category === "beauty" && at(k).getUTCDay() === 2;
  const lastIdx = (() => { let c = 0; for (let k = 0; k < 40; k++) { if (skip(k)) continue; c++; if (c === n) return k; } return 0; })();
  const pastMidnight = endH > 24; // a repeat runs the same hours each day, so it must end by 12 midnight
  const endsLabel = dm(lastIdx);
  return (
    <div className="fld repeatcard">
      <div className="rc-q">🔁 Show this offer again on the next days?</div>
      <div className="rc-choices" role="radiogroup" aria-label="Repeat for how many days">
        {REPEAT_CHOICES.map((d) => (
          <button key={d} type="button" role="radio" aria-checked={n === d} disabled={pastMidnight && d > 1} className={"rc-choice" + (n === d ? " on" : "")} onClick={() => set("repeat", d)}>
            <b>{d === 1 ? "No" : `${d} days`}</b><small>{d === 1 ? "Today only" : "Every day"}</small>
          </button>))}
      </div>
      {pastMidnight ? <div className="rc-say muted">To repeat, the offer must end by 12 midnight. Choose an earlier end time above.</div>
      : n > 1 ? (
        <>
          {isFood ? <>
          <div className="rc-times">
            <div className="rc-times-h">Every day, your offer is live:</div>
            <div className="rc-tt">
              <label className={chosen ? "" : "need"}><span>From</span>
                <select value={chosen ? start : ""} onChange={(e) => set("dailyStart", Number(e.target.value))} aria-label="Starts every day at">
                  {!chosen && <option value="" disabled>Choose time</option>}
                  {opts.map((m) => <option key={m} value={m}>{hourLabel(m / 60)}</option>)}
                </select></label>
              <label className={f.endPicked ? "" : "need"}><span>To</span>
                <select value={f.endPicked ? (endChoices.find(([, v]) => v === endH)?.[0] ?? "") : ""} onChange={(e) => { set("hours", e.target.value); set("endPicked", true); }} aria-label="Ends every day at">
                  {!f.endPicked && <option value="" disabled>Choose time</option>}
                  {endChoices.map(([h, v]) => <option key={h} value={h}>{hourLabel(v)}</option>)}
                </select></label>
            </div>
            <div className="rc-small">When is your food ready, and till when?</div>
          </div>
          </> : <>
          <div className={"rc-row" + (chosen ? "" : " need")}><span>From tomorrow, it starts every day at<small>When is your offer ready?</small></span>
            <select value={chosen ? start : ""} onChange={(e) => set("dailyStart", Number(e.target.value))} aria-label="Starts every day at">
              {!chosen && <option value="" disabled>Choose time</option>}
              {opts.map((m) => <option key={m} value={m}>{hourLabel(m / 60)}</option>)}
            </select></div>
          </>}
          {chosen && (!isFood || f.endPicked) && <div className="rc-say">
            <div><b>Today:</b> live now till {hourLabel(endH)}</div>
            <div><b>Then every day:</b> {hourLabel(start / 60)} to {hourLabel(endH)}, till {endsLabel}{f.category === "beauty" && Array.from({ length: lastIdx + 1 }, (_, j) => j).some(skip) ? " (closed Tuesdays)" : ""}</div>
            <div className="rc-small">Uses only 1 post. You can stop it any time.</div>
          </div>}
        </>
      ) : null}
    </div>
  );
}


// Shop offers since 20 Dec 2026: up to 6 photos and nothing else (no price boxes). The partner writes the actual price
// and the offer price on each photo, or shows a menu card or price list.
// an example photo for each category (web/public/price-examples/<category>.jpg): a price list with actual and offer prices
const PRICE_EXAMPLES = ["food", "food-nonveg", "bakery", "icecream", "stay", "beauty", "makeup", "photography", "fashion", "appliances", "ads"];
function PhotoGrid({ photos, setPhotos, max, category, food, part }) {
  const { myPhotosOn, videosOn } = useApp(); // admin switches (Admin → Settings)
  const exKey = category === "food" && food === "nonveg" ? "food-nonveg" : PRICE_EXAMPLES.includes(category) ? category : "ads";
  const shown = photos.filter((x) => x.ph);
  // Dec 2026: plain words and an example picture for partners who don't read much. New photos are always kept in
  // My photos (delete them there), so there's no extra choice to make.
  const what = shown.some((x) => x.vd) ? (shown.some((x) => !x.vd) ? "photo / video" : "video") : "photo";
  const exUrl = `${import.meta.env.BASE_URL || "/"}price-examples/${exKey}.jpg`;
  return (
    <div className="fld photogrid">
      {!part && <div className="gs-step"><span className="gs-n">1</span><b>Add a photo or video of your offer</b></div>}
      <div className="gs-ex">
        <img src={exUrl} alt="Example photo with prices written on it" />
        <div><b>Write both prices on it, like this:</b>
          <div className="gs-price"><s>₹80</s><span aria-hidden="true">➜</span><b>₹60</b></div>
          <small>Old price, then offer price. Use your menu board, a price list or paper. In a video, show or say the prices.</small></div>
      </div>
      <div className="pg-grid">
        {shown.map((x, i) => (
          <div className="pg-cell" key={x.ph.card || i}>
            <img src={x.ph.cardUrl} alt={x.vd ? `Video ${i + 1}` : `Photo ${i + 1}`} />
            <span className="pg-n">{i + 1}</span>
            {x.vd && <span className="pg-vid" aria-hidden="true">▶ {x.vd.k === "up" ? `${x.vd.s || ""}s` : x.vd.k === "yt" ? "YouTube" : "Instagram"}</span>}
            <button type="button" className="pg-x" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos((l) => l.filter((y) => y !== x))}><Icon d="x" size={14} stroke={2.6} /></button>
          </div>
        ))}
        {shown.length < max && <div className="pg-cell add"><OfferPhotoPicker value={null} onChange={(v) => { if (v) { setPhotos((l) => [...l.filter((y) => y.ph), { ph: v }]); if (myPhotosOn) api.addMyPhoto({ card: v.card, full: v.full, cardUrl: v.cardUrl }).catch(() => {}); } }}
          emptyClass="pg-add" emptyLabel={<><Icon d="camera" size={24} stroke={2} /><b>Add photo</b><small>{max === 1 ? "1 photo or video" : shown.length ? `${max - shown.length} more can be added` : `Up to ${max}`}</small></>} /></div>}
      </div>
      {shown.length < max && (videosOn || myPhotosOn) && <div className="pg-tools">
        {videosOn && <VideoAdd onAdd={(v) => setPhotos((l) => [...l.filter((y) => y.ph), v].slice(0, max))} />}
        {myPhotosOn && <MyPhotosPick room={max - shown.length} have={shown} onPick={(list) => { setPhotos((l) => [...l.filter((y) => y.ph), ...list.map((p) => ({ ph: { card: p.card, full: p.full, cardUrl: p.cardUrl } }))].slice(0, max)); }} />}
      </div>}
    </div>
  );
}

// Photo-only items go in the 1st and 3rd places (photo, priced, photo, then the other priced items), so the offer
// opens with a picture; the posted offer keeps this order everywhere customers see it.
export const photoOnlyFirst = (list) => {
  const po = list.filter((x) => x.po), priced = list.filter((x) => !x.po);
  if (!po.length) return list;
  return [po[0], ...(priced.length ? [priced[0]] : []), ...po.slice(1), ...priced.slice(1)];
};

// Other discounts: type an item name, tap Add (no list, nothing saved)
function TypeItem({ full, onAdd, max }) {
  const [text, setText] = useState("");
  if (full) return <div className="hint">You've added {max} items, the most for one offer.</div>;
  const add = () => { const n = text.trim().replace(/\s+/g, " "); if (n.length >= 2) { onAdd(n); setText(""); } };
  return (
    <>
      <div className="row" style={{ gap: 8 }}>
        <input maxLength={ITEM_MAX} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
          placeholder="e.g. Mobile cover, Spoken English class" aria-label="Item name" style={{ flex: 1 }} />
        <button type="button" className="btn sm" disabled={text.trim().length < 2} onClick={add}>+ Add</button>
      </div>
      <Counter n={text.length} max={ITEM_MAX} />
    </>
  );
}

function ItemPicker({ options, picked, full, onAdd, allowOther = true, max = 10 }) {
  const [other, setOther] = useState(false);
  const [text, setText] = useState("");
  const open = options.filter((o) => !picked.includes(o));
  if (full) return <div className="hint">You've added {max} items, the most for one offer.</div>;
  return (
    <>
      <select value="" onChange={(e) => { if (e.target.value === "__other") setOther(true); else if (e.target.value) onAdd(e.target.value); }}>
        <option value="">+ Add an item</option>
        {open.map((o) => <option key={o} value={o}>{o}</option>)}
        {allowOther && <option value="__other">Other (type your own)</option>}
      </select>
      {other && <div className="row" style={{ gap: 8, marginTop: 8 }}>
        <input maxLength={ITEM_MAX} value={text} onChange={(e) => setText(e.target.value)} placeholder="Item name" autoFocus style={{ flex: 1 }} />
        <button type="button" className="btn sm" disabled={text.trim().length < 2} onClick={() => { onAdd(text.trim().replace(/\s+/g, " ")); setText(""); setOther(false); }}>Add</button>
      </div>}
      {other && <Counter n={text.length} max={ITEM_MAX} />}
    </>
  );
}

// Shops (fashion, appliances): each line is what's on sale + brands + type of offer + discount %.
function SaleLines({ category, lists, lines, setLine, addLine, removeLine }) {
  const types = SALE_TYPES.filter((t) => !t.only || t.only.includes(category));
  const brandList = lists.brands[category] || [];
  return (
    <div className="fld"><label>What's on sale <span className="muted small">({lines.length} of 6)</span></label>
      <div className="routesed">
        {lines.map((x, i) => {
          const fixed = saleTypeOf(x.t).fixed;
          return (
            <div className="rte" key={i}>
              <span className="rn">Line {i + 1}</span>
              {lines.length > 1 && <button type="button" className="ix" onClick={() => removeLine(i)} aria-label={`Remove line ${i + 1}`}><Icon d="x" size={14} stroke={2.4} /></button>}
              <PickOrType value={x.n} options={lists.items[category] || []} onChange={(v) => setLine(i, "n", v)} placeholder="What's on sale" pickLabel="Pick what's on sale" />
              <div className="rg2" style={{ marginTop: 8 }}>
                <label>Type of offer<select value={x.t} onChange={(e) => setLine(i, "t", e.target.value)}>{types.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
                <label>Discount %<input type="number" min="1" max="95" inputMode="numeric" disabled={!!fixed} value={fixed ? fixed : x.d} onChange={(e) => setLine(i, "d", e.target.value)} placeholder="30" /></label>
              </div>
              <BrandPicker value={x.b} brands={brandList} onChange={(v) => setLine(i, "b", v)} />
            </div>
          );
        })}
        {lines.length < 6 && <button type="button" className="iadd" onClick={addLine}><Icon d="plus" size={16} stroke={2.4} />Add line</button>}
      </div>
      <span className="hint">Different brands with different discounts? Add a line for each.</span>
    </div>
  );
}

// Brands for a sale line: tap one or more; All / Branded / Local stand alone; Other opens a box to type.
const BRAND_GROUPS = ["All brands", "Branded", "Local / unbranded"];
function BrandPicker({ value, brands, onChange }) {
  const listed = [...BRAND_GROUPS, ...brands];
  const parts = value ? value.split(", ").filter(Boolean) : [];
  const chosen = parts.filter((b) => listed.includes(b));
  const typed = parts.filter((b) => !listed.includes(b)).join(", ");
  const [other, setOther] = useState(!!typed);
  const emit = (list, t = typed) => onChange([...list, ...(t.trim() ? [t.trim()] : [])].join(", ").slice(0, 120));
  const toggle = (b) => {
    if (BRAND_GROUPS.includes(b)) { setOther(false); return emit(chosen.includes(b) ? [] : [b], ""); }
    const base = chosen.filter((x) => !BRAND_GROUPS.includes(x));
    emit(base.includes(b) ? base.filter((x) => x !== b) : [...base, b]);
  };
  return (
    <div style={{ marginTop: 8 }}>
      <div className="muted small" style={{ marginBottom: 4 }}>Brands (optional)</div>
      <div className="chips wrap">
        {listed.map((b) => <button key={b} type="button" className={"chip small " + (chosen.includes(b) ? "on" : "")} aria-pressed={chosen.includes(b)} onClick={() => toggle(b)}>{chosen.includes(b) ? "✓ " : ""}{b}</button>)}
        <button type="button" className={"chip small " + (other ? "on" : "")} aria-pressed={other} onClick={() => { const next = !other; setOther(next); if (!next) emit(chosen, ""); }}>{other ? "✓ " : ""}Other</button>
      </div>
      {other && <input style={{ marginTop: 8 }} maxLength={60} value={typed} onChange={(e) => emit(chosen.filter((x) => !BRAND_GROUPS.includes(x)), e.target.value)} placeholder="Type the brand name" />}
    </div>
  );
}

// Shown before every post: what the partner promises, and what happens if an offer is fake. The box must be ticked;
// the acceptance (rules version) is saved with the offer.
function PostingRules({ category, onAgree, onClose }) {
  const [ok, setOk] = useState(false);
  return (
    <Sheet onClose={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="rules-h" className="rules">
        <div aria-hidden="true" style={{ textAlign: "center", fontSize: 34 }}>🛡️</div>
        <h2 id="rules-h" style={{ margin: "4px 0 2px", textAlign: "center" }}>Before you post</h2>
        <p className="muted small" style={{ textAlign: "center", margin: "0 0 12px" }}>Customers trust {APP_NAME} because every offer is real.</p>
        <div className="rulesbox" style={{ maxHeight: "none" }}>
          {POSTING_RULES.promises.map((t) => <p key={t} style={{ display: "flex", gap: 8, margin: "0 0 8px" }}><span aria-hidden="true" style={{ color: "var(--ok)" }}>✓</span><span>{t}</span></p>)}
          <p style={{ margin: 0 }}><b>{POSTING_RULES.byCategory[category] || POSTING_RULES.byCategory.other}</b></p>
        </div>
        <div className="banner warn" style={{ display: "block", margin: "10px 0", background: "#FDECEC", color: "#8A1C1C", borderColor: "#F3C2C2" }}>{POSTING_RULES.warning}</div>
        <label className="toggle" style={{ cursor: "pointer", justifyContent: "flex-start", alignItems: "flex-start", gap: 10 }}>
          <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} style={{ width: 20, height: 20, flex: "none", marginTop: 1 }} aria-label="I confirm this offer is genuine and I accept these rules" />
          <span className="small">I confirm this offer is genuine and I accept these rules.</span>
        </label>
        <button className="btn main" disabled={!ok} onClick={onAgree}>I agree, post my offer</button>
        <button className="btn ghost" onClick={onClose}>Go back and check</button>
      </div>
    </Sheet>
  );
}

// Adds one name to My items: the name, plus the category's optional choice ("Chicken biryani (full)", "Deluxe room (ac)").
function NewItemForm({ category, onAdded, onCancel }) {
  const io = itemOptions(category);
  const [name, setName] = useState("");
  const [opt, setOpt] = useState("");
  const [sizes, setSizes] = useState([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const toggleSize = (z) => setSizes((l) => (l.includes(z) ? l.filter((x) => x !== z) : [...l, z]));
  const add = async () => {
    const base = name.trim();
    if (base.length < 2) { setErr("Enter an item name first"); return; }
    // "Cotton kurta (men · M, L, XXL)"; sizes keep the shop's order of the list
    const picked = (io.sizes || []).filter((z) => sizes.includes(z));
    const extra = [opt && opt.toLowerCase(), picked.length && picked.join(", ")].filter(Boolean).join(" · ");
    setBusy(true); setErr("");
    try { const it = await api.addMyItem(extra ? `${base} (${extra})` : base); setName(""); setOpt(""); setSizes([]); onAdded?.(it); } catch (e) { setErr(errText(e)); }
    setBusy(false);
  };
  return (
    <div className="newitem">
      <input maxLength={ITEM_MAX} value={name} onChange={(e) => { setName(e.target.value); setErr(""); }} placeholder={io.example} aria-label="Item name" />
      {io.options && <div className="chips wrap" aria-label={io.label}><span className="muted small" style={{ alignSelf: "center" }}>{io.label}:</span>
        {io.options.map((o) => <button key={o} type="button" className={"chip small " + (opt === o ? "on" : "")} aria-pressed={opt === o} onClick={() => setOpt(opt === o ? "" : o)}>{o}</button>)}</div>}
      {io.sizes && <div className="chips wrap" aria-label={io.sizesLabel}><span className="muted small" style={{ alignSelf: "center" }}>{io.sizesLabel} (pick all you have):</span>
        {io.sizes.map((z) => <button key={z} type="button" className={"chip small " + (sizes.includes(z) ? "on" : "")} aria-pressed={sizes.includes(z)} onClick={() => toggleSize(z)}>{z}</button>)}</div>}
      {err && <div className="error small">{err}</div>}
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn" disabled={busy} aria-busy={busy} onClick={add}>{busy ? <><span className="spin" aria-hidden="true" /> Adding…</> : "+ Add to My items"}</button>
        {onCancel && <button type="button" className="btn ghost" disabled={busy} onClick={onCancel}>Cancel</button>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ My items: names only, added once, picked when posting
export function MyItems() {
  return <NeedLogin why="Log in to manage your items"><MyItemsInner /></NeedLogin>;
}
function MyItemsInner() {
  const { business, toast } = useApp();
  const [list, setList] = useState(null);
  const category = business?.category || "ads";
  useEffect(() => { api.myItems().then(setList).catch(() => setList([])); }, []);
  const remove = async (it) => {
    try { await api.removeMyItem(it.id); setList((l) => l.filter((x) => x.id !== it.id)); toast?.(`Removed ${it.name}`); } catch (e) { toast?.(errText(e)); }
  };
  return (
    <>
      <div style={{ position: "relative", height: 54 }}><BackButton to="/owner" /></div>
      <div className="page-h" style={{ paddingTop: 0 }}><h1 className="title">My items</h1>
        <div className="muted">Add your items once, names only. When you post, pick them and type that day's prices and quantity.</div></div>
      <div className="form">
        <div className="card myitems">
          {list == null ? <Spinner /> : list.length
            ? list.map((it) => (
              <div className="mi" key={it.id}><span>{it.name}</span>
                <button type="button" className="ix" aria-label={`Remove ${it.name}`} onClick={() => remove(it)}><Icon d="x" size={16} stroke={2.4} /></button></div>))
            : <div className="muted small">No items yet. Add your first one below.</div>}
        </div>
        <div className="fld"><label>Add an item</label>
          <NewItemForm category={category} onAdded={(it) => setList((l) => [it, ...(l || []).filter((x) => x.id !== it.id)])} /></div>
        <a className="btn main" href="#/owner/post">Post an offer</a>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ Quick actions (partner Home, Dec 2026)
// One row of round icons, like an app's home screen: the things a partner does every day, one tap away.
const QUICK = [
  ["#/owner/post", "plus", "Post offer", "qa-main"],
  ["#/owner/photos", "camera", "My photos", "", "myPhotos"], // shown only while the admin switch is on
  ["#/owner/offers", "receipt", "My offers", ""],
  ["#/owner/leads", "chart", "Leads", ""],
  ["#/owner/reviews", "star", "Reviews", ""],
  ["#/owner/items", "box", "My items", ""],
  ["#/owner/business", "store", "My shop", ""],
  ["#/get-help", "headset", "Help", ""],
];
// Hotels, Travel and Rentals still type item names (My items); every other shop posts photos and videos only, so it
// gets Insights in that place (My photos keeps their saved products, each with a name)
const ITEM_CATS = ["stay", "bus", "rentals"];
function QuickActions() {
  const { business, myPhotosOn } = useApp();
  // My photos: only while the admin switch is on, and not for bus tickets and rentals (they don't post photos)
  const quick = QUICK.filter((q) => q[4] !== "myPhotos" || (myPhotosOn && !["bus", "rentals"].includes(business?.category)));
  const list = ITEM_CATS.includes(business?.category) ? quick : quick.map((q) => (q[0] === "#/owner/items" ? ["#/owner/insights", "spark", "Insights", ""] : q));
  return (
    <nav className="qa-grid" aria-label="Quick actions">
      {list.map(([href, icon, label, cls]) => (
        <a key={href} className={"qa " + cls} href={href}><span className="qa-ic"><Icon d={icon} size={22} stroke={2} /></span><span className="qa-l">{label}</span></a>))}
    </nav>
  );
}

// ------------------------------------------------------------------ My photos (Dec 2026)
// The partner's saved product photos, like an Instagram grid: add once, rename, replace or delete any time, and pick
// them when posting or editing an offer (no uploading again). Up to 30. The prices must still show on each photo.
export const MY_PHOTOS_MAX = 30;
export function MyPhotos() {
  return <NeedLogin why="Log in to manage your photos"><MyPhotosInner /></NeedLogin>;
}
function MyPhotosInner() {
  const { toast } = useApp();
  const [list, setList] = useState(null);
  const [open, setOpen] = useState(null);      // the photo being viewed or edited
  const [name, setName] = useState("");
  const [askDelete, setAskDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = () => api.myPhotos().then(setList).catch(() => setList([]));
  useEffect(() => { load(); }, []);
  const n = list?.length || 0;
  const show = (p) => { setOpen(p); setName(p.name || ""); setAskDelete(false); };
  const add = async (v) => {
    if (!v) return;
    try { const p = await api.addMyPhoto({ card: v.card, full: v.full, cardUrl: v.cardUrl }); await load(); toast("Photo saved to My photos"); show({ ...p, cardUrl: p.cardUrl || v.cardUrl }); }
    catch (e) { toast({ fail: errText(e) }); }
  };
  const saveName = async () => {
    setBusy(true);
    try { await api.updateMyPhoto(open.id, { name: name.trim() }); await load(); toast("Saved"); setOpen(null); } catch (e) { toast({ fail: errText(e) }); }
    setBusy(false);
  };
  const replace = async (v) => {
    if (!v) return;
    try { const p = await api.updateMyPhoto(open.id, { card: v.card, full: v.full, cardUrl: v.cardUrl }); await load(); setOpen({ ...open, ...p, cardUrl: p.cardUrl || v.cardUrl }); toast("Photo replaced"); }
    catch (e) { toast({ fail: errText(e) }); }
  };
  const remove = async () => {
    setBusy(true);
    try { await api.removeMyPhoto(open.id); await load(); toast("Photo deleted"); setOpen(null); } catch (e) { toast({ fail: errText(e) }); }
    setBusy(false);
  };
  return (
    <>
      <div style={{ position: "relative", height: 54 }}><BackButton to="/owner" /></div>
      <div className="page-h" style={{ paddingTop: 0 }}><h1 className="title">My photos</h1>
        <div className="muted">Save your product photos once. Pick them when you post or edit an offer, no uploading again.</div></div>
      <div className="mp-head"><b>{n} of {MY_PHOTOS_MAX}</b> saved<span className="mp-tip">Tap a photo to rename, replace or delete it</span></div>
      {list == null ? <Spinner /> : (
        <div className="mp-grid">
          {n < MY_PHOTOS_MAX && <div className="mp-cell add"><OfferPhotoPicker value={null} onChange={add} emptyClass="mp-add"
            emptyLabel={<><span className="mp-plus"><Icon d="plus" size={26} stroke={2.4} /></span><b>Add photo</b></>} /></div>}
          {list.map((p) => (
            <button type="button" className="mp-cell" key={p.id} onClick={() => show(p)} aria-label={`Open ${p.name || "photo"}`}>
              <img src={p.cardUrl} alt={p.name || "Saved photo"} loading="lazy" />
              {p.name && <span className="mp-name">{p.name}</span>}
            </button>))}
        </div>)}
      {list && n === 0 && <div className="mp-empty">📸 <b>No photos yet.</b> Add your best-selling products, your menu card or price list. Every photo must show the actual and offer price.</div>}
      <div className="pad"><a className="btn main" href="#/owner/post">Post an offer</a></div>
      {open && (
        <Sheet onClose={() => setOpen(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="mp-h">
            <h2 id="mp-h" style={{ marginTop: 0 }}>{open.name || "Saved photo"}</h2>
            <img className="mp-big" src={open.cardUrl} alt={open.name || "Saved photo"} />
            <div className="fld"><label>Name <span className="muted small">(only you see it)</span></label>
              <input maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Veg biryani, Cotton kurti" /></div>
            <button type="button" className="btn main" disabled={busy || name.trim() === (open.name || "")} onClick={saveName}>Save name</button>
            <OfferPhotoPicker value={null} onChange={replace} emptyClass="btn line mp-replace" emptyLabel={<>🔄 Replace photo</>} />
            {!askDelete
              ? <button type="button" className="btn ghost bad" onClick={() => setAskDelete(true)}>🗑️ Delete photo</button>
              : <div className="banner warn" style={{ display: "block", margin: "8px 0 0" }}><b>Delete this photo from My photos?</b>
                  <div className="small" style={{ margin: "2px 0 8px" }}>Offers already posted with it don't change.</div>
                  <div className="gap"><button type="button" className="btn sm mp-del" disabled={busy} onClick={remove}>Yes, delete</button>
                    <button type="button" className="btn ghost sm" onClick={() => setAskDelete(false)}>Keep it</button></div></div>}
          </div>
        </Sheet>
      )}
    </>
  );
}
// In the post form: "🎬 Add video". Upload from the phone (up to 15 seconds, made small on the phone first) or paste
// a YouTube / Instagram link (plays inside LastPick, nothing stored). Each video takes one of the offer's 6 places.
function VideoAdd({ onAdd }) {
  const [coverUi, askCover] = useCoverChoice(); // 31 Dec 2026: pick the video's cover
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState("phone");
  const [link, setLink] = useState("");
  const [step, setStep] = useState(null); // null | { what, pct }
  const [err, setErr] = useState("");
  const abort = useRef(null); // Cancel: stops shrinking at once; an upload already sent is simply not used
  const cancel = () => { abort.current?.abort(); abort.current = null; setStep(null); setErr(""); };
  const posterPhoto = async (blob) => {
    const small = await makeOfferPhoto(new File([blob], "poster.jpg", { type: "image/jpeg" }));
    const r = await api.uploadOfferPhoto(small);
    return { ...r.photo, cardUrl: r.cardUrl || small.card };
  };
  const fromPhone = async (file) => {
    if (!file) return;
    const ac = new AbortController(); abort.current = ac;
    setErr(""); setStep({ what: "Making your video small…", pct: 0 });
    try {
      const v = await shrinkVideo(file, { signal: ac.signal, onProgress: (p) => !ac.signal.aborted && setStep({ what: "Making your video small…", pct: Math.round(p * 100) }) });
      if (ac.signal.aborted) return;
      setStep({ what: "Choose the cover…", pct: 100 });
      const cover = await askCover(v.blob, v.poster);
      setStep({ what: `Uploading · ${sizeText(v.original)} → ${sizeText(v.saved)}`, pct: 100 });
      const ph = await posterPhoto(cover);
      const up = await api.uploadOfferVideo(v.blob);
      if (ac.signal.aborted) return;
      onAdd({ ph, vd: { k: "up", u: up.ref, url: up.url, s: v.seconds } });
      setOpen(false);
    } catch (e) { if (!e?.cancelled && !ac.signal.aborted) setErr(e?.message || "Couldn't add the video. Please try again."); }
    if (abort.current === ac) { abort.current = null; setStep(null); }
  };
  const fromLink = async () => {
    const vd = parseVideoLink(link);
    if (!vd) { setErr("Paste a YouTube link (youtube.com or youtu.be, Shorts too) or an Instagram reel link."); return; }
    setErr(""); setStep({ what: "Adding your video…", pct: 100 });
    try { const ph = await posterPhoto(await linkPoster(vd)); onAdd({ ph, vd }); setLink(""); setOpen(false); }
    catch (e) { setErr(e?.message || "Couldn't add the video. Please try again."); }
    setStep(null);
  };
  return (
    <>
      {coverUi}
      <button type="button" className="pg-tool" onClick={() => { setErr(""); setOpen(true); }}><span className="pt-ic vid"><Icon d="play" size={20} stroke={2.2} /></span><span><b>Add video</b><small>15 sec · phone or link</small></span></button>
      {open && (
        <Sheet onClose={() => { cancel(); setOpen(false); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="va-h">
            <h2 id="va-h" style={{ marginTop: 0 }}>Add a video</h2>
            <div className="muted small" style={{ marginBottom: 10 }}>Up to {VIDEO_MAX_SECONDS} seconds. Show your product and its actual and offer price. No people's faces.</div>
            <div className="tabs" style={{ margin: "0 0 12px" }}><button type="button" className={tab === "phone" ? "on" : ""} onClick={() => setTab("phone")}>📱 From phone</button><button type="button" className={tab === "link" ? "on" : ""} onClick={() => setTab("link")}>🔗 YouTube / Instagram</button></div>
            {step ? (
              <div className="ophoto busy" role="status"><span className="spin-sm" aria-hidden="true" />
                <div className="grow"><b>{step.what}</b>{step.pct < 100 && <div className="small muted">{step.pct}% · keep this screen open</div>}<div className="ophoto-bar"><i className="uploading" style={{ width: `${step.pct}%` }} /></div></div>
                <button type="button" className="btn ghost sm va-cancel" onClick={cancel}>✕ Cancel</button></div>
            ) : tab === "phone" ? (
              <>
                <label className="va-pick">
                  <span className="va-ic"><Icon d="camera" size={26} stroke={2} /></span>
                  <b>Choose or record a video</b>
                  <small>The first {VIDEO_MAX_SECONDS} seconds are used. We make it small on your phone (about 1–2 MB) before sending.</small>
                  <input type="file" accept="video/*" style={{ display: "none" }} onChange={(e) => { fromPhone(e.target.files?.[0]); e.target.value = ""; }} />
                </label>
              </>
            ) : (
              <>
                <div className="fld"><label>Video link</label>
                  <input inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://youtube.com/shorts/… or instagram.com/reel/…" />
                  <span className="hint">It plays inside LastPick; customers stay in the app. Your Instagram account must be public.</span></div>
                <button type="button" className="btn main" disabled={!link.trim()} onClick={fromLink}>Add video</button>
              </>
            )}
            {err && <div className="err small" role="alert" style={{ marginTop: 8 }}>{err}</div>}
          </div>
        </Sheet>
      )}
    </>
  );
}
// In the post form: "From My photos" opens the saved photos; tap to choose (up to the room left in this offer).
function MyPhotosPick({ room, have, onPick }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(null);
  const [sel, setSel] = useState([]);
  useEffect(() => { if (open && !list) api.myPhotos().then(setList).catch(() => setList([])); }, [open, list]);
  const used = new Set(have.map((x) => x.ph.card));
  const toggle = (p) => setSel((s) => (s.includes(p) ? s.filter((x) => x !== p) : s.length >= room ? s : [...s, p]));
  return (
    <>
      <button type="button" className="pg-tool" onClick={() => { setSel([]); setList(null); setOpen(true); }}><span className="pt-ic"><Icon d="camera" size={20} stroke={2.2} /></span><span><b>My photos</b><small>Pick saved photos</small></span></button>
      {open && (
        <Sheet onClose={() => setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="mpp-h">
            <h2 id="mpp-h" style={{ marginTop: 0 }}>Pick from My photos</h2>
            <div className="muted small" style={{ marginBottom: 10 }}>Tap to choose up to {room}. <a className="link" href="#/owner/photos">Manage My photos</a></div>
            {list == null ? <Spinner /> : list.length === 0 ? <div className="mp-empty">No saved photos yet. New photos you add to an offer are saved here.</div> : (
              <div className="mp-grid pick">{list.map((p) => {
                const k = sel.indexOf(p), inOffer = used.has(p.card);
                return (
                  <button type="button" key={p.id} className={"mp-cell" + (k >= 0 ? " on" : "") + (inOffer ? " used" : "")} disabled={inOffer} onClick={() => toggle(p)}
                    aria-pressed={k >= 0} aria-label={(p.name || "Photo") + (inOffer ? " (already in this offer)" : "")}>
                    <img src={p.cardUrl} alt="" loading="lazy" />
                    {k >= 0 && <span className="mp-tick">{k + 1}</span>}
                    {inOffer && <span className="mp-name">Added</span>}
                    {!inOffer && p.name && <span className="mp-name">{p.name}</span>}
                  </button>);
              })}</div>)}
            <button type="button" className="btn main" style={{ marginTop: 12 }} disabled={!sel.length} onClick={() => { onPick(sel); setOpen(false); }}>{sel.length ? `Add ${sel.length} photo${sel.length > 1 ? "s" : ""}` : "Choose photos"}</button>
          </div>
        </Sheet>
      )}
    </>
  );
}

// ------------------------------------------------------------------ Business profile
export function BusinessPage() {
  return <NeedLogin why="Log in to manage your business"><BusinessForm /></NeedLogin>;
}

// ------------------------------------------------------------------ Locked shop details + change request
export const VIDEO_KYC_TEXT = "Video KYC will be done by the LastPick team for the trust of customers.";
const CHANGE_OPTIONS = [["address", "Shop address"], ["name", "Business name"], ["phone", "Contact number for customers"], ["area", "Area"], ["other", "Something else"]];
const CHANGE_HINTS = { address: "New shop number, street, area, city, pincode", name: "New business name, as on your name board", phone: "New contact number for customers", area: "New area or locality", other: "What should change?" };
// Town / city name: the partner can correct it (the pincode list sometimes gives an old district, e.g. Kurnool for a
// shop in Nandyal). Only the name changes: the map pin, pincode and state stay as registered.
function PlaceNameRow({ business }) {
  const { refresh, toast } = useApp();
  const [edit, setEdit] = useState(false); const [v, setV] = useState(business.city || ""); const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api.setPlaceName(v.trim()); await refresh(); toast("Town name saved"); setEdit(false); } catch (e) { toast({ fail: errText(e) }); }
    setBusy(false);
  };
  if (!edit) return (
    <div className="fld"><label>Town / city</label>
      <div className="locked-field placename"><span>{business.city || "–"}</span><button type="button" className="link" onClick={() => { setV(business.city || ""); setEdit(true); }}>✎ Change</button></div></div>
  );
  return (
    <div className="fld"><label>Town / city</label>
      <input autoFocus maxLength={80} value={v} onChange={(e) => setV(e.target.value)} placeholder="e.g. Nandyal" />
      <span className="hint">Shown to customers on your offers. Your shop's pin on the map stays the same.</span>
      <div className="gap" style={{ marginTop: 6 }}>
        <button type="button" className="btn main sm" disabled={busy || v.trim().length < 2 || v.trim() === business.city} onClick={save}>Save</button>
        <button type="button" className="btn ghost sm" disabled={busy} onClick={() => setEdit(false)}>Cancel</button>
      </div></div>
  );
}
// Instagram page and YouTube channel, and a switch to show or hide the phone number on offers (20 Dec 2026).
// The number can be hidden only when a link is there, so customers always have a way to reach the shop.
function SocialRow({ business }) {
  const { refresh, toast } = useApp();
  const [ig, setIg] = useState(business.instagram || ""); const [yt, setYt] = useState(business.youtube || "");
  const [hide, setHide] = useState(!!business.hidePhone); const [busy, setBusy] = useState(false);
  const changed = ig.trim() !== (business.instagram || "") || yt.trim() !== (business.youtube || "") || hide !== !!business.hidePhone;
  const save = async (h = hide) => {
    setBusy(true);
    try { const b = await api.setSocial({ instagram: ig.trim(), youtube: yt.trim(), hidePhone: h }); setIg(b.instagram || ""); setYt(b.youtube || ""); setHide(!!b.hidePhone); await refresh(); toast("Saved"); }
    catch (e) { toast({ fail: errText(e) }); setHide(!!business.hidePhone); }
    setBusy(false);
  };
  const hasLink = !!(ig.trim() || yt.trim());
  return (
    <div className="socialrow">
      <div className="fld"><label>Instagram page <span className="muted small">(optional)</span></label>
        <input value={ig} onChange={(e) => setIg(e.target.value)} placeholder="instagram.com/yourshop or @yourshop" inputMode="url" autoCapitalize="off" maxLength={200} /></div>
      <div className="fld"><label>YouTube channel <span className="muted small">(optional)</span></label>
        <input value={yt} onChange={(e) => setYt(e.target.value)} placeholder="youtube.com/@yourshop" inputMode="url" autoCapitalize="off" maxLength={200} /></div>
      <div className="fld"><label>Phone number on your offers</label>
        <div className="seg" role="radiogroup" aria-label="Phone number on your offers">
          <button type="button" role="radio" aria-checked={!hide} className={"chip" + (!hide ? " on" : "")} onClick={() => setHide(false)}>📞 Show my number</button>
          <button type="button" role="radio" aria-checked={hide} className={"chip" + (hide ? " on" : "")} disabled={!hasLink} onClick={() => setHide(true)}>🙈 Hide my number</button>
        </div>
        <span className="hint">{hide ? "Customers won't see your number. They contact you on Instagram / YouTube." : hasLink ? "Customers see your number and your Instagram / YouTube buttons." : "To hide your number, add your Instagram or YouTube link first."}</span></div>
      {changed && <button type="button" className="btn main" disabled={busy} onClick={() => save()}>{busy ? "Saving…" : "Save"}</button>}
    </div>
  );
}
function LockedRow({ label, value }) {
  return <div className="fld"><label>{label}</label><div className="locked-field" aria-label={`${label} (locked)`}><span>{value || "–"}</span><span aria-hidden="true">🔒</span></div></div>;
}
function LockedProfile({ business, needsConsent, termsDoc, setTermsDoc, agree, setAgree }) {
  const { profile, refresh, toast } = useApp();
  const [asking, setAsking] = useState(false);
  const [mine, setMine] = useState([]);
  const [busy, setBusy] = useState(false);
  const loadMine = () => api.myChangeRequests().then(setMine).catch(() => {});
  useEffect(() => { loadMine(); }, []);
  const phone = business.phone || profile?.phone || "";
  const agreeNow = async () => {
    setBusy(true);
    try { await api.recordConsent("partner", { items: ["genuine-offers", "categories", "licences", "number-visible", "customer-data-use"], readFull: !!termsDoc.scrolled, docText: termsDoc.text, docHash: termsDoc.hash }); await refresh(); toast("Thank you. Agreement saved."); } catch (e) { toast({ fail: errText(e) }); }
    setBusy(false);
  };
  const label = Object.fromEntries(CHANGE_OPTIONS);
  return (
    <>
      <div style={{ position: "relative", height: 54 }}><BackButton to="/account" /></div>
      <div className="page-h" style={{ paddingTop: 0 }}><h1 className="title">Business profile</h1>
        <div className="muted">Customers see these details on your offers</div></div>
      <StatusBanner />
      <div className="form" style={{ paddingTop: 12 }}>
        <div className="banner" style={{ margin: 0, alignItems: "flex-start" }}><span aria-hidden="true">🔒</span><span>
          <b>Your shop details are locked to protect customers.</b> To change them, send a change request.<br />
          <span className="small">🎥 {VIDEO_KYC_TEXT}</span></span></div>
        <LockedRow label="Business name" value={business.name} />
        <div className="fld"><label>Main category</label><div className="locked-field" aria-label="Category (locked)"><span>{categoryOf(business.category)?.label}</span><span aria-hidden="true">🔒</span></div>
          <span className="hint">Picked once when you joined. To change it, e-mail <a className="link" href={"mailto:" + SUPPORT_EMAIL}>{SUPPORT_EMAIL}</a>.</span></div>
        <LockedRow label="Contact number for customers" value={phone ? prettyPhone(phone) : ""} />
        <SocialRow business={business} />
        <LockedRow label="Shop address" value={business.address} />
        <div className="two">
          <PlaceNameRow business={business} />
          <LockedRow label="State" value={business.state} />
        </div>
        <LockedRow label="Pincode" value={business.pincode} />
        {business.lat != null && <div className="shoploc"><b className="sl-h">Your shop on the map 🔒</b><MiniMap lat={business.lat} lng={business.lng} /><PinPlace lat={business.lat} lng={business.lng} />
          <span className="small muted" style={{ marginTop: 6 }}>Customers within 30 km of this pin see your offers. If the pin is wrong, send a change request.</span></div>}
        {business.lat == null && <div className="banner warn" style={{ margin: 0, alignItems: "flex-start" }}><span aria-hidden="true">📍</span><span><b>Your shop isn't on the map yet.</b> The LastPick team will set it and let you know. Until then, customers searching your pincode can still find your offers.</span></div>}
        <button type="button" className="btn main" onClick={() => setAsking(true)}>Request a change</button>
        {mine.length > 0 && (
          <div style={{ background: "#fff", borderRadius: 16, padding: "4px 14px" }}>
            <div className="small" style={{ fontWeight: 700, padding: "10px 0 4px" }}>Your change requests</div>
            {mine.slice(0, 5).map((r) => (
              <div key={r.id} className="row" style={{ padding: "10px 0", borderTop: "1px solid var(--soft)", fontSize: 13.5, alignItems: "flex-start", gap: 10 }}>
                <span>{label[r.field] || r.field}<div className="muted small">{r.details}</div>{r.note ? <div className="muted small">Team: {r.note}</div> : null}</span>
                <b style={{ color: r.status === "done" ? "var(--ok)" : r.status === "rejected" ? "var(--bad)" : "var(--warn)", flex: "none" }}>{r.status === "done" ? "✓ Done" : r.status === "rejected" ? "Not changed" : "Waiting"}</b>
              </div>))}
          </div>)}
        {needsConsent && <>
          <div className="muted small" style={{ marginTop: 4 }}>Our Partner Agreement was updated.</div>
          <TermsBox key={business.category} title={partnerTermsTitle(business.category)} sections={partnerTermsSections(business.category)} getText={() => partnerTermsText(business.category)} onRead={(doc) => setTermsDoc({ ...doc, category: business.category })} />
          <label className="toggle" style={{ cursor: "pointer", justifyContent: "flex-start", alignItems: "flex-start" }}>
            <input type="checkbox" aria-label="I agree to the business terms" checked={!!agree} onChange={(e) => setAgree(e.target.checked)} style={{ width: 20, height: 20, flex: "none" }} />
            <span className="small">I agree to the updated {APP_NAME} Partner Agreement.</span>
          </label>
          <button type="button" className="btn dark" disabled={busy || !termsDoc || !agree} onClick={agreeNow}>{busy ? "Saving…" : "Save agreement"}</button>
        </>}
      </div>
      {asking && <ChangeRequestSheet onClose={() => setAsking(false)} onSent={() => { setAsking(false); loadMine(); }} />}
    </>
  );
}
function ChangeRequestSheet({ onClose, onSent }) {
  const { toast } = useApp();
  const [field, setField] = useState("address");
  const [details, setDetails] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const ok = details.trim().length >= 3 && reason.trim().length >= 3;
  const send = async () => {
    setBusy(true);
    try { await api.requestChange(field, details.trim(), reason.trim()); toast("Request sent. Our team will check it and get back to you."); onSent(); } catch (e) { toast({ fail: errText(e) }); setBusy(false); }
  };
  return (
    <Sheet onClose={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="lock-h">
      <div style={{ textAlign: "center" }}>
        <div aria-hidden="true" style={{ fontSize: 34 }}>🔒</div>
        <h2 id="lock-h" style={{ margin: "4px 0 8px" }}>Your shop details are locked</h2>
        <p className="small" style={{ margin: "0 0 6px", lineHeight: 1.5 }}>To protect customers, your shop name, address and contact number can't be changed after you register. Customers find and trust your shop by these details.</p>
        <p className="small muted" style={{ margin: "0 0 12px" }}>🎥 {VIDEO_KYC_TEXT}</p>
      </div>
      <div className="form" style={{ padding: 0 }}>
        <div className="fld"><label htmlFor="cr-field">What do you want to change?</label>
          <select id="cr-field" value={field} onChange={(e) => setField(e.target.value)}>{CHANGE_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <div className="fld"><label htmlFor="cr-details">New details</label>
          <textarea id="cr-details" rows={2} maxLength={500} value={details} onChange={(e) => setDetails(e.target.value)} placeholder={CHANGE_HINTS[field]} /></div>
        <div className="fld"><label htmlFor="cr-reason">Reason</label>
          <input id="cr-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. we moved to a new shop" /></div>
        <button type="button" className="btn main" disabled={busy || !ok} onClick={send}>{busy ? "Sending…" : "Send change request"}</button>
        <button type="button" className="btn ghost" onClick={onClose}>Close</button>
      </div>
      </div>
    </Sheet>
  );
}

function BusinessForm({ first = false }) {
  const { business, profile, refresh, toast } = useApp();
  const noPay = useNoPayApp();
  const needsConsent = profile?.partnerConsentVersion !== CONSENT_VERSION;
  const [f, setF] = useState(() => ({
    name: business?.name || "", category: business?.category || signupBizType() || "food", about: business?.about || "", address: business?.address || "",
    area: business?.area || "", city: business?.city || "", state: business?.state || "", pincode: business?.pincode || "", lat: business?.lat ?? null, lng: business?.lng ?? null,
    phone: business?.phone || profile?.phone || "", agree: false,
  }));
  const [busy, setBusy] = useState(false);
  const [termsDoc, setTermsDoc] = useState(null); // the agreement text shown (scrolled = read to the end)
  // 31 Dec 2026: Town / city drop-down; a town not in the list is typed ("Other town")
  const [otherTown, setOtherTown] = useState(() => !!business?.city && !TOWNS.some((t) => t.city.toLowerCase() === business.city.trim().toLowerCase()));
  // 31 Dec 2026: address in parts (an older one-line address starts in the first box)
  const [addr, setAddr] = useState({ door: business?.address || "", street: "", landmark: "" });
  const setAddrPart = (k, v) => setAddr((x) => {
    const n = { ...x, [k]: v };
    const line = [n.door.trim(), n.street.trim(), n.landmark.trim() ? (/^(near|opp|opposite|beside|behind|next to|in front of)\b/i.test(n.landmark.trim()) ? n.landmark.trim() : `Near ${n.landmark.trim()}`) : ""].filter(Boolean).join(", ").slice(0, 150);
    setF((y) => ({ ...y, address: line }));
    return n;
  });
  // the shop location (pincode, map point, state, city) is typed once at registration; after that only LastPick support changes it
  const placeLocked = !first && validPincode(business?.pincode || "") && business?.lat != null;
  const pinEditable = !placeLocked;
  // the shop's map point: from the partner's phone GPS at the shop (or its Google Maps link), never from the address
  const [spot, setSpot] = useState(null);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));

  // Pincode first: a valid pincode fills state, city and the list of areas (post offices) for that pincode.
  const [areas, setAreas] = useState([]);
  const [pinState, setPinState] = useState(""); // "", "looking", "found", "unknown", "offline"
  const [pinStateName, setPinStateName] = useState(""); // the state the pincode belongs to (India Post)
  // LastPick runs only in Andhra Pradesh and Telangana for now: new shops pick one of them, and the pincode must be there
  const servedState = SERVED_STATES.includes(f.state);
  const pinMatchesState = !validPincode(f.pincode) || (servedPincode(f.pincode)
    && (f.state === "Telangana" ? /^50/.test(f.pincode) : /^5[1-3]/.test(f.pincode))
    && (!pinStateName || pinStateName.toLowerCase() === f.state.toLowerCase()));
  const fillFromPincode = async (pin, keep = {}) => {
    if (!validPincode(pin)) { setAreas([]); setPinState(""); return; }
    setPinState("looking");
    try {
      const r = await lookupPincode(pin);
      if (!r) { setAreas([]); setPinState("unknown"); return; }
      setAreas(r.areas);
      setPinStateName(r.state || "");
      setF((p) => ({ ...p, state: p.state || r.state || "", city: keep.city || p.city || r.city || "",
        area: "" })); // no Area: a pincode's post office names can be far from the shop
      setPinState("found");
    } catch { setPinState("offline"); }
  };
  useEffect(() => { if (validPincode(f.pincode)) fillFromPincode(f.pincode, { city: f.city }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const missing = [];
  if (f.name.trim().length < 2) missing.push("business name");
  if (!f.city.trim()) missing.push("city");
  if (!f.state) missing.push("state");
  else if (!placeLocked && !servedState) missing.push("a shop in Andhra Pradesh or Telangana");
  if (!validPincode(f.pincode)) missing.push("your shop's 6-digit pincode");
  else if (!placeLocked && servedState && !pinMatchesState) missing.push(`a pincode in ${f.state}`);
  if (!validPhone(f.phone)) missing.push("a valid Indian contact number");
  if (needsConsent && !f.agree) missing.push("a tick to agree to the Partner Agreement");
  else if (needsConsent && (!termsDoc || termsDoc.category !== f.category)) missing.push("a moment while the Partner Agreement loads");

  const save = async () => {
    if (missing.length) return;
    setBusy(true);
    try {
      const city = f.city.trim().replace(/\s+/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
      // the category is fixed after registration (only the LastPick team can change it)
      const categories = business ? (business.categories?.length ? business.categories : [business.category]) : [f.category];
      await api.saveBusiness({ ...business, ...f, ...(spot ? { lat: spot.lat, lng: spot.lng, locationVia: spot.via, locationAccuracy: spot.accuracy ?? null } : {}), category: business ? business.category : f.category, whatsapp: false, categories, name: f.name.trim(), area: "", city, phone: f.phone.trim(), ...(first && IS_NATIVE ? { viaApp: true } : {}) });
      if (needsConsent) await api.recordConsent("partner", { items: ["genuine-offers", "categories", "licences", "number-visible", "customer-data-use"], readFull: !!termsDoc.scrolled, docText: termsDoc.text, docHash: termsDoc.hash });
      await refresh();
      toast(first ? (noPay ? "Thank you for registering! Our team will contact you soon." : "Business created. Next: choose your plan.") : "Business details saved");
      if (!first) navigate("/owner");
    } catch (e) { toast({ fail: errText(e) }); }
    setBusy(false);
  };

  // after registration the shop details are locked (customers trust them): changes go to the LastPick team as a request
  if (!first && business && business.status !== "rejected") {
    return <LockedProfile business={business} needsConsent={needsConsent} termsDoc={termsDoc} setTermsDoc={setTermsDoc} agree={f.agree} setAgree={(v) => set("agree", v)} />;
  }

  return (
    <>
      {!first && <div style={{ position: "relative", height: 54 }}><BackButton to="/account" /></div>}
      <div className="page-h" style={first ? undefined : { paddingTop: 0 }}><h1 className="title">{first ? "Set up your business" : "Business profile"}</h1>
        <div className="muted">{first ? "Tell customers who you are. We verify every business before its offers go live." : "Customers see these details on your offers"}</div></div>
      {!first && <StatusBanner />}
      <div className="form" style={{ paddingTop: 12 }}>
        <div className="fld"><label>Business name</label><input maxLength={120} value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Sunrise Bakery" /></div>
        <div className="fld"><label>Main category</label>
          {(business || signupBizType())
            ? <><div className="locked-field" aria-label="Category (locked)"><span>{categoryOf(business ? business.category : f.category)?.label}</span><span aria-hidden="true">🔒</span></div>
              <span className="hint">Picked once when you joined. To change it, e-mail <a className="link" href={"mailto:" + SUPPORT_EMAIL}>{SUPPORT_EMAIL}</a>{LEGAL.grievancePhone ? <> or call <a className="link" href={"tel:" + LEGAL.grievancePhone.replace(/\s/g, "")}>{LEGAL.grievancePhone}</a></> : null}.</span></>
            : <><select value={f.category} onChange={(e) => set("category", e.target.value)}>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
              <span className="hint">Choose carefully: you post offers only in this category. To change it later, contact LastPick support.</span></>}</div>
        <div className="fld"><label>Contact number for customers</label><div className="pfx"><span aria-hidden="true">+91</span><input inputMode="numeric" maxLength={14} value={typePhone(f.phone, { landline: true })} onChange={(e) => set("phone", typePhone(e.target.value, { landline: true }))} placeholder="Mobile, or landline with STD code" /></div>
          <span className="hint">Shown to logged-in customers on your offers.</span></div>
        {/* 31 Dec 2026: the address in parts, like a postal address; joined into one line for the shop page */}
        <div className="addr-h">Shop address</div>
        <div className="fld"><label>Shop / door no. and building</label><input maxLength={60} value={addr.door} onChange={(e) => setAddrPart("door", e.target.value)} placeholder="e.g. Shop 12, Sai Complex" /></div>
        <div className="fld"><label>Street and area</label><input maxLength={60} value={addr.street} onChange={(e) => setAddrPart("street", e.target.value)} placeholder="e.g. Main Road, Ameerpet" /></div>
        <div className="fld"><label>Landmark <span className="muted">(optional)</span></label><input maxLength={40} value={addr.landmark} onChange={(e) => setAddrPart("landmark", e.target.value)} placeholder="e.g. Opp. Metro station" /></div>
        {/* 31 Dec 2026: Town / city from a drop-down (Andhra Pradesh and Telangana apart), then pincode, then state at the end */}
        <div className="fld"><label>Town / city</label>
          {placeLocked
            ? <input value={f.city} readOnly style={{ background: "var(--soft)" }} />
            : <>
              <select value={otherTown ? OTHER_TOWN : (TOWNS.find((t) => t.city.toLowerCase() === f.city.trim().toLowerCase())?.city || "")} aria-label="Town or city"
                onChange={(e) => { const v = e.target.value; if (v === OTHER_TOWN) { setOtherTown(true); setF((x) => ({ ...x, city: "" })); return; }
                  setOtherTown(false); const t = TOWNS.find((x) => x.city === v); setF((x) => ({ ...x, city: v, ...(t ? { state: t.state } : {}) })); }}>
                <option value="">Choose your town</option>
                {SERVED_STATES.map((st) => <optgroup key={st} label={st}>{TOWNS.filter((t) => t.state === st).map((t) => <option key={t.city} value={t.city}>{t.label}</option>)}</optgroup>)}
                <option value={OTHER_TOWN}>Other town (type it)</option>
              </select>
              {otherTown && <input style={{ marginTop: 8 }} maxLength={60} value={f.city} onChange={(e) => set("city", e.target.value)} placeholder="Type your town, e.g. Adoni" autoFocus />}
            </>}</div>
        <div className="fld"><label>Shop pincode</label>
          {pinEditable
            ? <input inputMode="numeric" maxLength={6} value={f.pincode} placeholder="6-digit pincode of your shop"
                onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 6); setF((x) => ({ ...x, pincode: v, lat: null, lng: null, area: "" })); setSpot(null); if (v.length === 6) fillFromPincode(v); else { setAreas([]); setPinState(""); } }} />
            : <input inputMode="numeric" value={f.pincode} readOnly style={{ background: "var(--soft)" }} />}
          <span className="hint">{pinState === "looking" ? "Checking the pincode…"
            : pinEditable && pinState === "unknown" ? "We couldn't find this pincode. Please check the 6 digits."
            : pinEditable && pinState === "found" && !pinMatchesState ? `⚠️ This pincode is in ${pinStateName || "another state"}. Pick a pincode in ${f.state || "Andhra Pradesh or Telangana"}.`
            : pinEditable && pinState === "found" ? `✓ Pincode in ${pinStateName || f.state}`
            : pinEditable ? "Customers within 30 km of your shop see your offers."
            : "Set at registration. To move your shop, contact LastPick support."}</span></div>
        <div className="fld"><label>State</label>
          {pinEditable
            ? <><select value={f.state} onChange={(e) => set("state", e.target.value)} aria-label="State">
                <option value="">Choose your state</option>
                {[...SERVED_STATES, ...INDIAN_STATES.filter((x) => !SERVED_STATES.includes(x))].map((st) => <option key={st} value={st} disabled={!SERVED_STATES.includes(st)}>{st}{SERVED_STATES.includes(st) ? "" : " (coming soon)"}</option>)}
              </select>{!otherTown && f.state && <span className="hint">Filled from your town.</span>}</>
            : <input value={f.state} readOnly style={{ background: "var(--soft)" }} />}
          {pinEditable && <ServedStates compact />}</div>
        {/* 31 Dec 2026: partners don't set the map location; the LastPick team sets it in Admin (Partners → 📍 No map point) */}
        <div className="muted small" style={{ margin: "-4px 0 12px" }}>📍 Our team adds your shop to the map. Nothing to do here.</div>
        {needsConsent && <TermsBox key={f.category} title={partnerTermsTitle(f.category)} sections={partnerTermsSections(f.category)} getText={() => partnerTermsText(f.category)} onRead={(doc) => setTermsDoc({ ...doc, category: f.category })} />}
        {needsConsent && (
          <label className="toggle" style={{ cursor: "pointer", justifyContent: "flex-start", alignItems: "flex-start" }}>
            <input type="checkbox" aria-label="I agree to the business terms" checked={!!f.agree} onChange={(e) => set("agree", e.target.checked)} style={{ width: 20, height: 20, flex: "none" }} />
            <span className="small">I agree to the {APP_NAME} Partner Agreement. My details are true and customers can see my shop number.</span>
          </label>
        )}
        <button className="btn main" disabled={busy || missing.length > 0} onClick={save}>{busy ? "Saving…" : first ? "Create business" : "Save details"}</button>
        {missing.length > 0 && <div className="note" style={{ marginTop: 0 }}>Add {missing.join(", ")}.</div>}
      </div>
    </>
  );
}
