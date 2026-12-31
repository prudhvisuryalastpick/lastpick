// "Why LastPick" for partners (Dec 2026): a 45-second animated story (no video file to download, works offline),
// with a Shops, Hotels or Travel version picked from the partner's category, plus the "How to invite your customers"
// and benefits cards. Shown on the partner's Home screen only (benefits and invite cards while KYC is checked), and a
// customer version on the customer app's Home screen.
import { useEffect, useRef, useState } from "react";
import { ShareCustomerApp } from "../components.jsx";

export const WHY_SEEN_KEY = "lp-why-seen";
export const WHY_LANG_KEY = "lp-why-lang";
export const whyKind = (cat) => (cat === "stay" ? "hotel" : cat === "bus" ? "travel" : cat ? "shop" : "all");
export const whySeen = () => { try { return localStorage.getItem(WHY_SEEN_KEY) === "1"; } catch { return true; } };

// Dec 2026, 45 seconds: every category on screen at once (nothing flashes past), always positive, no prices of
// LastPick itself. Partners: what owners want to tell customers, then how LastPick does it. Customers: why use it.
// What owners are thinking: [emoji, business, thought]
const THOUGHTS = {
  en: [["🍛", "Restaurant", "I want to tell customers about today's offers"], ["🏨", "Hotel", "Vacant rooms today, at an offer price"],
    ["💇", "Salon", "Haircut and facial offer this Sunday"], ["🎂", "Bakery", "Fresh cakes, evening discount"],
    ["🚌", "Travels", "Seats left on today's bus"], ["👗", "Fashion", "Festival sale on sarees"],
    ["📸", "Photo studio", "Birthday shoot offer this week"], ["🍦", "Ice cream", "Family pack offer today"],
    ["📱", "Mobiles", "Exchange offer on new phones"], ["📺", "Appliances", "Festival offer on fridges and TVs"],
    ["💄", "Makeup", "Bridal makeup package offer"], ["🏷️", "Other discounts", "Classes, gifts, repairs: offers today"]],
  te: [["🍛", "రెస్టారెంట్", "ఈరోజు నా ఆఫర్ల గురించి కస్టమర్లకు చెప్పాలి"], ["🏨", "హోటల్", "ఈరోజు ఖాళీ రూమ్స్, ఆఫర్ ధరకు"],
    ["💇", "సెలూన్", "ఈ ఆదివారం హెయిర్ కట్, ఫేషియల్ ఆఫర్"], ["🎂", "బేకరీ", "తాజా కేకులు, సాయంత్రం డిస్కౌంట్"],
    ["🚌", "ట్రావెల్స్", "ఈరోజు బస్సులో సీట్లు ఉన్నాయి"], ["👗", "ఫ్యాషన్", "పండుగ చీరల సేల్"],
    ["📸", "ఫోటో స్టూడియో", "ఈ వారం బర్త్‌డే షూట్ ఆఫర్"], ["🍦", "ఐస్ క్రీమ్", "ఈరోజు ఫ్యామిలీ ప్యాక్ ఆఫర్"],
    ["📱", "మొబైల్స్", "కొత్త ఫోన్లపై ఎక్స్‌ఛేంజ్ ఆఫర్"], ["📺", "అప్లయెన్సెస్", "ఫ్రిజ్, టీవీలపై పండుగ ఆఫర్"],
    ["💄", "మేకప్", "పెళ్లి మేకప్ ప్యాకేజ్ ఆఫర్"], ["🏷️", "ఇతర డిస్కౌంట్లు", "క్లాసులు, గిఫ్ట్‌లు, రిపేర్లపై ఈరోజు ఆఫర్"]],
};
// offers as customers see them: [emoji, name, old price, offer price]
const OFFERS = {
  en: [["🍛", "Veg biryani", "₹180", "₹120"], ["🛏️", "Deluxe AC room", "₹2000", "₹1400"], ["💇", "Haircut", "₹200", "₹150"],
    ["🎂", "Birthday cake", "₹600", "₹450"], ["🚌", "Hyderabad → Vijayawada", "₹1200", "₹900"], ["👗", "Silk saree", "₹1500", "₹1100"],
    ["📱", "Smartphone", "₹15000", "₹12999"], ["📺", "32-inch LED TV", "₹18000", "₹14500"], ["🎓", "Spoken English class", "₹3000", "₹2000"]],
  te: [["🍛", "వెజ్ బిర్యానీ", "₹180", "₹120"], ["🛏️", "డీలక్స్ AC రూమ్", "₹2000", "₹1400"], ["💇", "హెయిర్ కట్", "₹200", "₹150"],
    ["🎂", "బర్త్‌డే కేక్", "₹600", "₹450"], ["🚌", "హైదరాబాద్ → విజయవాడ", "₹1200", "₹900"], ["👗", "సిల్క్ చీర", "₹1500", "₹1100"],
    ["📱", "స్మార్ట్‌ఫోన్", "₹15000", "₹12999"], ["📺", "32 ఇంచ్ LED టీవీ", "₹18000", "₹14500"], ["🎓", "స్పోకెన్ ఇంగ్లీష్ క్లాస్", "₹3000", "₹2000"]],
};
const ENDLINE = {
  en: "Any business can post live discounts. Customers within 30 km of you get to know your offers.",
  te: "ఏ బిజినెస్ అయినా లైవ్ డిస్కౌంట్లు పోస్ట్ చేయొచ్చు. మీ చుట్టూ 30 కి.మీ లోపల కస్టమర్లు మీ ఆఫర్లు తెలుసుకుంటారు.",
};
const STORIES = {
  partner: {
    en: [
      { k: "intro", ms: 4000, art: ["🏪", "🏨", "💇", "🚌"], t: "Every business has an offer to share", s: "Food, hotels, salons, mobiles, appliances, travel and more." },
      { k: "thoughts", ms: 9000, t: "What owners are thinking today", s: "" },
      { k: "offers", ms: 7000, t: "Post it on LastPick in 1 minute", s: "A photo with the old price and the offer price." },
      { k: "reach", ms: 5000, t: "Customers within 30 km see it", s: "On their phone, the moment you post." },
      { k: "icons", ms: 5000, art: ["📞", "💬", "🤝"], t: "They call or WhatsApp you directly", s: "No middleman and no commission on your sales." },
      { k: "icons", ms: 5000, art: ["✅", "🛡️", "⭐"], t: "Only verified businesses", s: "LastPick checks every business, so customers trust your offers." },
      { k: "icons", ms: 5000, art: ["📲", "🖨️", "🗣️"], t: "Invite your own customers", s: "Share on WhatsApp and keep the QR at your counter. They see your offers every day." },
      { k: "end", ms: 5000, t: "Any business you have. Attract your customers with the LastPick customer app.", s: ENDLINE.en },
    ],
    te: [
      { k: "intro", ms: 4000, art: ["🏪", "🏨", "💇", "🚌"], t: "ప్రతి బిజినెస్‌కు చెప్పాల్సిన ఆఫర్ ఉంటుంది", s: "ఫుడ్, హోటళ్లు, సెలూన్లు, మొబైల్స్, అప్లయెన్సెస్, ట్రావెల్స్ ఇంకా మరెన్నో." },
      { k: "thoughts", ms: 9000, t: "ఈరోజు ఓనర్లు ఏమనుకుంటున్నారు", s: "" },
      { k: "offers", ms: 7000, t: "1 నిమిషంలో LastPick లో పోస్ట్ చేయండి", s: "పాత ధర, ఆఫర్ ధరతో ఒక ఫోటో." },
      { k: "reach", ms: 5000, t: "30 కి.మీ లోపల కస్టమర్లు చూస్తారు", s: "మీరు పోస్ట్ చేసిన వెంటనే, వాళ్ల ఫోన్‌లో." },
      { k: "icons", ms: 5000, art: ["📞", "💬", "🤝"], t: "వాళ్లు మీకే నేరుగా కాల్ లేదా WhatsApp చేస్తారు", s: "మధ్యవర్తి లేడు, మీ అమ్మకాలపై కమీషన్ లేదు." },
      { k: "icons", ms: 5000, art: ["✅", "🛡️", "⭐"], t: "వెరిఫై చేసిన బిజినెస్‌లు మాత్రమే", s: "LastPick ప్రతి బిజినెస్‌ను చెక్ చేస్తుంది, అందుకే కస్టమర్లు మీ ఆఫర్లను నమ్ముతారు." },
      { k: "icons", ms: 5000, art: ["📲", "🖨️", "🗣️"], t: "మీ కస్టమర్లను మీరే ఆహ్వానించండి", s: "WhatsApp లో షేర్ చేయండి, QR ని మీ కౌంటర్ దగ్గర పెట్టండి. వాళ్లు రోజూ మీ ఆఫర్లు చూస్తారు." },
      { k: "end", ms: 5000, t: "మీకు ఏ బిజినెస్ ఉన్నా సరే. LastPick కస్టమర్ యాప్ ద్వారా మీ కస్టమర్లను ఆకర్షించండి.", s: ENDLINE.te },
    ],
  },
  customer: {
    en: [
      { k: "intro", ms: 5000, art: ["🍛", "🏨", "💇", "🚌"], t: "Today's best deals near you", s: "Every kind of business within 30 km, in one app." },
      { k: "offers", ms: 10000, t: "Food, hotels, salons, mobiles and more", s: "Every offer shows the old price and today's price." },
      { k: "icons", ms: 6000, art: ["✅", "🛡️", "⭐"], t: "Only verified businesses", s: "LastPick checks every business before its offers go live." },
      { k: "icons", ms: 6000, art: ["📞", "💬", "🤝"], t: "Call the business directly", s: "No middleman. You talk to them and pay them directly." },
      { k: "icons", ms: 6000, art: ["⏰", "🏷️", "📍"], t: "Live offers, day and night", s: "Fresh offers every day, from businesses near you." },
      { k: "icons", ms: 6000, art: ["👨‍👩‍👧", "📲", "❤️"], t: "Share with family and friends", s: "Send them the app on WhatsApp so they save too." },
      { k: "end", ms: 6000, t: "Save more in your own town.", s: "Open LastPick every day and see what's live near you." },
    ],
    te: [
      { k: "intro", ms: 5000, art: ["🍛", "🏨", "💇", "🚌"], t: "మీ దగ్గర్లో ఈరోజు బెస్ట్ ఆఫర్లు", s: "30 కి.మీ లోపల ప్రతి రకమైన బిజినెస్, ఒకే యాప్‌లో." },
      { k: "offers", ms: 10000, t: "ఫుడ్, హోటళ్లు, సెలూన్లు, మొబైల్స్ ఇంకా మరెన్నో", s: "ప్రతి ఆఫర్‌లో పాత ధర, ఈరోజు ధర కనిపిస్తాయి." },
      { k: "icons", ms: 6000, art: ["✅", "🛡️", "⭐"], t: "వెరిఫై చేసిన బిజినెస్‌లు మాత్రమే", s: "ఆఫర్లు లైవ్ అయ్యే ముందు LastPick ప్రతి బిజినెస్‌ను చెక్ చేస్తుంది." },
      { k: "icons", ms: 6000, art: ["📞", "💬", "🤝"], t: "నేరుగా కాల్ చేయండి", s: "మధ్యవర్తి లేడు. వాళ్లతో మాట్లాడి, నేరుగా వాళ్లకే డబ్బు ఇవ్వండి." },
      { k: "icons", ms: 6000, art: ["⏰", "🏷️", "📍"], t: "లైవ్ ఆఫర్లు, ఈరోజు మాత్రమే", s: "ప్రతిరోజూ మీ దగ్గర్లోని బిజినెస్‌ల నుంచి కొత్త ఆఫర్లు." },
      { k: "icons", ms: 6000, art: ["👨‍👩‍👧", "📲", "❤️"], t: "కుటుంబం, స్నేహితులతో షేర్ చేయండి", s: "WhatsApp లో యాప్ పంపండి, వాళ్లు కూడా ఆదా చేస్తారు." },
      { k: "end", ms: 6000, t: "మీ ఊరిలోనే ఎక్కువ ఆదా చేయండి.", s: "రోజూ LastPick ఓపెన్ చేసి, మీ దగ్గర్లో ఏమి లైవ్‌లో ఉందో చూడండి." },
    ],
  },
};
const UI = {
  en: { live: "🟢 Live now", km: "30 km", got: "👍 Got it" },
  te: { live: "🟢 ఇప్పుడు లైవ్", km: "30 కి.మీ", got: "👍 అర్థమైంది" },
};

// the story, full screen: tap the right side for next, the left side for back; it moves on by itself
export function WhyStory({ kind = "shop", onClose }) {
  const who = kind === "customer" ? "customer" : "partner";
  const [lang, setLang] = useState(() => { try { return localStorage.getItem(WHY_LANG_KEY) || "en"; } catch { return "en"; } });
  const [i, setI] = useState(0);
  const pickLang = (l) => { setLang(l); setI(0); try { localStorage.setItem(WHY_LANG_KEY, l); } catch { /* ignore */ } };
  const list = STORIES[who][lang] || STORIES[who].en, ui = UI[lang] || UI.en;
  const [t0, setT0] = useState(() => Date.now());
  const [, tick] = useState(0);
  const done = useRef(false);
  const finish = () => { if (!done.current) { done.current = true; try { localStorage.setItem(WHY_SEEN_KEY, "1"); } catch { /* ignore */ } } onClose?.(); };
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 100); return () => clearInterval(t); }, []);
  useEffect(() => { setT0(Date.now()); }, [i, lang]);
  const sc = list[i];
  const part = Math.min(1, (Date.now() - t0) / sc.ms);
  useEffect(() => { if (part >= 1 && i < list.length - 1) setI(i + 1); }, [part, i, list.length]);
  useEffect(() => { const esc = (e) => { if (e.key === "Escape") onClose?.(); }; addEventListener("keydown", esc); return () => removeEventListener("keydown", esc); }, [onClose]);
  return (
    <div className={"why " + who} role="dialog" aria-modal="true" aria-label="Why LastPick">
      <div className="why-bars">{list.map((_, k) => <i key={k}><b style={{ width: `${k < i ? 100 : k === i ? part * 100 : 0}%` }} /></i>)}</div>
      <div className="why-lang" role="group" aria-label="Language">
        <button type="button" className={lang === "en" ? "on" : ""} onClick={() => pickLang("en")}>English</button>
        <button type="button" className={lang === "te" ? "on" : ""} onClick={() => pickLang("te")} lang="te">తెలుగు</button></div>
      <button type="button" className="why-x" aria-label="Close" onClick={onClose}>✕</button>
      <div className="why-tap l" onClick={() => setI(Math.max(0, i - 1))} />
      <div className="why-tap r" onClick={() => (i < list.length - 1 ? setI(i + 1) : finish())} />
      <div className={"why-sc " + sc.k} key={lang + i} lang={lang}>
        {(sc.k === "thoughts" || sc.k === "offers") && <><h2>{sc.t}</h2>{sc.s && <p>{sc.s}</p>}</>}
        {sc.art && <div className="why-art">{sc.art.map((a, k) => <span key={k} style={{ animationDelay: `${0.15 + k * 0.2}s` }}>{a}</span>)}</div>}
        {sc.k === "thoughts" && <div className="why-thoughts">{THOUGHTS[lang].map(([e, b, t], k) => (
          <div className="th" key={b} style={{ animationDelay: `${0.3 + k * 0.45}s` }}><span className="th-e" aria-hidden="true">{e}</span><div><b>{b}</b><p>“{t}”</p></div></div>))}</div>}
        {sc.k === "offers" && <div className="why-offers">{OFFERS[lang].map(([e, n, o, p], k) => (
          <div className="of" key={n} style={{ animationDelay: `${0.3 + k * 0.35}s` }}><span className="of-e" aria-hidden="true">{e}</span><b>{n}</b>
            <div className="of-p"><s>{o}</s> <em>{p}</em></div><small>{ui.live}</small></div>))}</div>}
        {sc.k === "reach" && <div className="why-ring" aria-hidden="true"><i /><i /><i /><span>{ui.km}</span></div>}
        {sc.k === "end" && <div className="why-logo">LP</div>}
        {sc.k !== "thoughts" && sc.k !== "offers" && <><h2>{sc.t}</h2><p>{sc.s}</p></>}
        {sc.k === "end" && <button type="button" className="why-go" onClick={finish}>{ui.got}</button>}
      </div>
      <div className="why-n">{i + 1} / {list.length}</div>
    </div>
  );
}

// the card that opens the story
export function WhyCard({ kind = "shop", dark = false, note }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={"whycard" + (dark ? " dark" : "") + (kind === "customer" ? " cust" : "")} onClick={() => setOpen(true)}>
        <span className="wy-play" aria-hidden="true">▶</span>
        <span className="wy-t"><b>Why LastPick? Watch 45 seconds</b><em className="wy-lang">English · తెలుగు</em><small>{note || (kind === "customer" ? "How you save money near you" : kind === "hotel" ? "Attract guests with the LastPick customer app" : kind === "travel" ? "Attract passengers with the LastPick customer app" : "Attract customers with the LastPick customer app")}</small></span>
      </button>
      {open && <WhyStory kind={kind} onClose={() => setOpen(false)} />}
    </>
  );
}

const INVITE = {
  shop: [["📲", "WhatsApp", "One tap sends your offers link to your customers and groups."], ["🖨️", "QR at your counter", "Print it. Customers scan it with their phone camera."], ["🗣️", "Tell them", "“Download LastPick, you'll see my offers every day.”"]],
  hotel: [["📲", "WhatsApp", "Send it to past guests and local travel agents."], ["🖨️", "QR at reception", "Guests scan it and book with you directly next time."], ["🗣️", "Tell them", "“Book direct on LastPick next time, for a lower price.”"]],
  travel: [["📲", "WhatsApp", "Send it to town groups and your regular passengers."], ["🖨️", "QR at your office and in the bus", "Passengers scan it with their phone camera."], ["🗣️", "Tell them", "“Last-minute seats at lower prices, on LastPick.”"]],
};
INVITE.all = INVITE.shop;
export function InviteSteps({ kind = "shop", title = "How to invite your customers" }) {
  return (
    <div className="invsteps"><h3>{title}</h3>
      <div className="iv-list">{INVITE[kind].map(([ic, t, s], k) => (
        <div className="iv" key={t}><span className="iv-n">{k + 1}</span><span className="iv-ic" aria-hidden="true">{ic}</span><div><b>{t}</b><small>{s}</small></div></div>))}</div>
      <ShareCustomerApp />
    </div>
  );
}

const BENEFITS = {
  shop: ["Share today's offers with people near you", "Customers across Andhra Pradesh and Telangana see your offers", "They call or WhatsApp you directly", "No commission on your sales", "Up to 10 posts a day, each with a photo or video", "Verified badge: customers trust you"],
  hotel: ["Share room offers the same day", "Travellers across Andhra Pradesh and Telangana see your rooms", "Guests book with you directly", "No booking-site commission", "Room photos with today's price", "Verified badge: guests trust you"],
  travel: ["Share seat and trip offers any time", "Post photos or videos with the prices", "A timer or no end time: your choice", "Passengers call you directly", "No commission on your tickets", "Verified badge: passengers trust you"],
};
BENEFITS.all = BENEFITS.shop;
export function Benefits({ kind = "shop" }) {
  return (
    <div className="benefits"><h3>What you get</h3>
      <ul>{BENEFITS[kind].map((b) => <li key={b}><span aria-hidden="true">✅</span>{b}</li>)}</ul>
    </div>
  );
}
