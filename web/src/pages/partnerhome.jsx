import { useState } from "react";
// Partner app home for visitors who aren't logged in: built like the customer home (same sticker hero, glass card,
// live counts, category tiles, banners and "how it works"), in partner colours. Log in and Create account sit top right.
import { BIZ_TYPE_KEY } from "./auth.jsx";
import { ContactCard } from "./contactus.jsx";
import { SectionHead } from "./customer.jsx";
import { IconSticker, PhotoSticker, StickerHero } from "./hero.jsx";
import { ServedStates, InstallTopButton, JoinedTicker, PlayCard, PRICE_GROUPS, QuoteStrip, Sheet, SocialLinks, useStats, priceGroupOf } from "../components.jsx";
import { IS_NATIVE, PLANS, PLAY_URLS, packCompare, perDay } from "../lib/config.js";
import { rupee } from "../lib/format.js";
import { HOME_TILES, Icon, catStyle } from "../lib/icons.jsx";
import { navigate, useApp } from "../state.jsx";
import { Logo } from "../lib/brand.jsx";

const signup = (type) => {
  try { if (type) localStorage.setItem(BIZ_TYPE_KEY, type); } catch { /* ignore */ }
  navigate("/login?start=signup");
};

// Banner lines: one per kind of business plus a few for everyone. The banner moves to the next every few
// seconds, in a new random order for each visitor; "Create account" starts sign-up for that business type.
const SLIDES = [
  { tag: "No commission · verified shops only", title: "Fill today's\nempty slots", sub: "Post leftover stock, empty rooms and free chairs. Customers within 30 km call you directly.",
    art: [["store", "#FFEDD5", "#9A3412"], ["bed", "#DBEAFE", "#1D4ED8"], ["scissors", "#FCE7F3", "#BE185D"], ["rupeeSave", "#DCFCE7", "#15803D"]] },
  { cat: "food", tag: "For food shops", title: "Sell out before\nyou close", sub: "Cakes and meals left at 8 PM? Post them at half price.",
    art: [["food", "#FFEDD5", "#9A3412"], ["pot", "#FEF3C7", "#92400E"], ["clock", "#FFE4E6", "#BE123C"], ["rupeeSave", "#DCFCE7", "#15803D"]] },
  { cat: "stay", tag: "For hotels", title: "No empty room\ntonight", sub: "Post tonight's free rooms and let nearby guests call you.",
    art: [["bed", "#DBEAFE", "#1D4ED8"], ["stay", "#E0E7FF", "#4338CA"], ["moon", "#FEF3C7", "#92400E"], ["phone", "#DCFCE7", "#15803D"]] },
  { cat: "beauty", tag: "For salons", title: "Fill every free\nchair today", sub: "Quiet afternoon? Post a slot deal in one minute.",
    art: [["scissors", "#FCE7F3", "#BE185D"], ["brush", "#FDE7F3", "#A3245E"], ["clock", "#FEF3C7", "#92400E"], ["star", "#DCFCE7", "#15803D"]] },
  { cat: "makeup", tag: "For makeup artists", title: "Turn free hours\ninto bookings", sub: "Post a same-day offer. Customers call you directly.",
    art: [["brush", "#FDE7F3", "#A3245E"], ["star", "#FCE7F3", "#BE185D"], ["spark", "#FFE4E6", "#BE123C"], ["phone", "#DCFCE7", "#15803D"]] },
  { cat: "photography", tag: "For photographers", title: "Fill your free\nshoot dates", sub: "Post a photo or video shoot offer. Families and shops nearby call you.",
    art: [["camera", "#EDE9FE", "#5B21B6"], ["heart", "#FCE7F3", "#BE185D"], ["star", "#FEF3C7", "#92400E"], ["phone", "#DCFCE7", "#15803D"]] },
  { cat: "ads", tag: "Other discounts", title: "Any shop,\nany discount", sub: "Mobiles, gifts, stationery, hardware, classes: post today's discount with one photo. People within 30 km see it.",
    art: [["megaphone", "#FFEDD5", "#9A3412"], ["store", "#FEF3C7", "#92400E"], ["place", "#CCFBF1", "#0F766E"], ["heart", "#FCE7F3", "#BE185D"]] },
].map((x) => ({ ...x, cta: "Create account" }));


export function PartnerLanding() {
  const { config } = useApp();
  // Play Store app: no prices while Google Play Billing is off; sign-up can be switched off by an admin
  const noPay = (IS_NATIVE && !config?.googlePlay) || !!config?.freeMode; // free mode: no plan sheets or prices
  const closed = IS_NATIVE && config?.partnerAppSignup === false;
  const join = (type) => (closed ? navigate("/login") : signup(type));
  const stats = useStats("");
  const top = (
    <div className="shero-top">
      <span className="tleft"><span className="plogo"><Logo size={38} /></span></span>
      <span className="gap" style={{ gap: 6 }}>
        <InstallTopButton />
        <SocialLinks className="glassy-icons" />
        <a className="pill glassy sm" href="#/login">Log in</a>
      </span>
    </div>
  );
  const packs = PLANS.owner.packs;
  const [pick, setPick] = useState(null); // the category whose plan is open
  return (
    <>
      <StickerHero top={top} variant="partner" slides={closed ? SLIDES.map((x) => ({ ...x, cta: "Log in" })) : SLIDES} badge="NO · COMMISSION · VERIFIED · " badgeIcon="check" onOpen={(type) => join(type)} pill={false} />
      <ServedStates partner />
      <QuoteStrip variant="inline" partner />
      {stats?.joined?.length > 0 && <JoinedTicker joined={stats.joined} />}
      <SectionHead title={noPay ? "Who it's for" : "Who it's for · tap to see the plan"} />
      <div className="catgrid">
        {HOME_TILES.map((t, k) => { const st = catStyle(t.id); const g = groupFor(t.id); return (
          <button key={t.id} className="cattile" onClick={() => (noPay ? join(t.id) : setPick(t.id))}>
            {g.allDay && g.hours === "24×7" && <em className="ct247">24×7</em>}
            <PhotoSticker photos={config?.categoryPhotos?.[t.id]} icon={st.icon} bg={st.tint} fg={st.ink} size={54} rot={[-6, 4, -3, 6][k % 4]} offset={k} />
            <b>{st.short}</b>{noPay && <span>{closed ? "Log in" : config?.freeMode ? "Join" : "Join free"}</span>}
          </button>); })}
      </div>
      {pick && <PlanSheet id={pick} onClose={() => setPick(null)} onJoin={() => { const id = pick; setPick(null); join(id); }} closed={closed} />}
      <PlayCard />
      <div className="bigbanners">
        <button className="bigban dark" onClick={() => join()}><span><small>POST IN 1 MINUTE</small><b>Customers call you</b><em>Within 30 km, the same day</em></span><IconSticker icon="phone" bg="#FFEDD5" fg="#9A3412" size={58} rot={8} /></button>
        <button className="bigban light" onClick={() => join()}><span><small>0% COMMISSION</small><b>Keep every rupee</b><em>Customers pay you directly</em></span><IconSticker icon="rupeeSave" bg="#DCFCE7" fg="#15803D" size={58} rot={-6} /></button>
      </div>
      <SectionHead title="How it works" />
      <div className="howgrid">
        {[["1", "Register free", "Your name, mobile, shop and business type. Takes 2 minutes."], ["2", "Get verified", "LastPick checks your business (KYC) before offers go live."], ["3", "Post offers", "Up to 3 a day. Customers near you see them and call you."]].map(([n, t, d]) => (
          <div key={n} className="howcard"><span className="num">{n}</span><b>{t}</b><span>{d}</span></div>))}
      </div>
      <ContactCard style={{ margin: "14px 16px 16px" }} />
    </>
  );
}

// The plan for one category: when partners can post, how many posts a day, and the packs, in small separate boxes.
const dayRate = (o) => Math.round((o.price / o.days) * 10) / 10;
const cheapestDay = (packs) => Math.min(...packs.map(dayRate));
// the pack with the lowest price per day (the longer one when two are equal)
const lowestPack = (packs) => packs.reduce((m, o) => (dayRate(o) <= dayRate(m) ? o : m), packs[0]);
const groupFor = (id) => PRICE_GROUPS.find((g) => g.id === priceGroupOf(id));
function PlanSheet({ id, onClose, onJoin, closed }) {
  const { config } = useApp();
  const g = groupFor(id); const st = catStyle(id); const packs = g.packs();
  const hidePrices = !!config?.freeMode && g.id !== "rentals";
  return (
    <Sheet onClose={onClose}>
      <div className="plansheet">
        <div className="pshead">
          <PhotoSticker photos={config?.categoryPhotos?.[id]} icon={st.icon} bg={st.tint} fg={st.ink} size={56} rot={-5} />
          <div><h2>{st.short}</h2>
            <span className={"pshours" + (g.allDay && g.hours === "24×7" ? " allday" : "")}>{g.allDay && g.hours === "24×7" ? "🌙 Open 24×7 · day or night" : g.allDay ? g.hours : `🕓 Post ${g.hours}`}</span></div>
        </div>
        <ul className="psrules">{(id === "stay" ? ["3 offers a day, up to 6 rooms", "Ends by 11 PM the same day"] : id === "bus" ? ["3 offers a day, up to 6 routes", "Each route ends when its bus leaves"] : g.rules).map((r) => <li key={r}>{r}</li>)}</ul>
        {id === "pets" && <div className="banner warn" role="note" style={{ margin: "0 0 10px" }}>🚫<span>Pet services and products only. <b>Selling dogs, cats or any animal is not allowed</b> and can lead to your account being closed.</span></div>}
        {/* While Free mode is on (admin switch) no prices are shown at all; with payments on, the packs are shown. */}
        {!hidePrices && <>
          <div className="psfrom">From just <b>₹{cheapestDay(packs)}</b> a day</div>
          <div className="pspacks">{packs.map((o) => { const low = packs.length > 1 && o === lowestPack(packs); return (
            <div key={o.days} className={"pspack" + (low ? " best" : "")}>
              {low && <i>Lowest per day</i>}
              <span>{o.days === 1 ? "1 day" : `${o.days} days`}</span>
              <b>₹{dayRate(o)}<em>/day</em></b>
              <small>{rupee(o.price)} in total</small>
            </div>); })}</div>
        </>}
        <button className="btn main" style={{ width: "100%" }} onClick={onJoin}>{closed ? "Log in" : "Create account"}</button>
        <div className="muted small center" style={{ marginTop: 8 }}>{hidePrices ? "Free to register · only verified businesses can post." : g.id !== "rentals" ? "Free to register · pay only for the days you choose · no auto-renewal." : "Free to register. Pay once we verify your business · no auto-renewal."}</div>
      </div>
    </Sheet>
  );
}
