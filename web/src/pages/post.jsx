// Instagram-style posts (31 Dec 2026). One upload = one post: the shop at the top, up to 10 photos or videos to swipe
// (1/4 and dots), Call · Directions · Share, then the title and Every day / Ends at. Tapping the shop opens its page:
// details, links and a grid of every live post (a ❐ mark = several photos).
import { useEffect, useRef, useState } from "react";
import { api } from "../api/index.js";
import { Empty, Spinner } from "../components.jsx";
import { APP_NAME, categoryOf } from "../lib/config.js";
import { errText, rupee } from "../lib/format.js";
import { Icon, catStyle } from "../lib/icons.jsx";
import { navigate, useApp } from "../state.jsx";

// drawn line icons (same look on every phone)
const SVG = {
  phone: <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />,
  nav: <path d="M3 11l19-9-9 19-2-8-8-2z" />,
  share: <><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" /></>,
  ig: <><rect x="2.5" y="2.5" width="19" height="19" rx="5.5" /><circle cx="12" cy="12" r="4.2" /><circle cx="17.4" cy="6.6" r="1" fill="currentColor" stroke="none" /></>,
  yt: <><rect x="2" y="5" width="20" height="14" rx="4.5" /><path d="M10 9.2v5.6l4.8-2.8z" fill="currentColor" stroke="none" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  multi: <><rect x="7" y="7" width="13" height="13" rx="2.5" /><path d="M4 16V6a2 2 0 0 1 2-2h10" /></>,
  play: <path d="M8 5v14l11-7z" fill="currentColor" stroke="none" />,
};
export const Ico = ({ n, size = 18, className = "" }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={"pic " + className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{SVG[n]}</svg>
);

export { openText } from "../lib/hours.js";
import { openText } from "../lib/hours.js";

const clock = (t) => {
  const s = new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).replace(":00", "");
  const day = (x) => new Date(x + 19800000).getUTCDate();
  return day(t) !== day(Date.now()) ? `${s} tomorrow` : s;
};
const mapsLink = (b) => (b?.lat != null ? `https://www.google.com/maps/search/?api=1&query=${b.lat},${b.lng}` : b?.mapsUrl || null);
// the post's slides: its photos and videos (a priced item without a photo shows as a price slide)
const slidesOf = (o) => {
  const media = (o.items || []).filter((x) => x.img || x.vd);
  if (media.length) return media.map((x) => ({ img: x.imgFull || x.img, thumb: x.img, vd: x.vd || null, a: x.a, p: x.p, po: x.po, n: x.n }));
  if (o.photoUrl) return [{ img: o.photoUrl, thumb: o.photoUrl }];
  return [{ priceCard: true }];
};

function Slide({ s, offer }) {
  const st = catStyle(offer.category);
  if (s.priceCard) {
    const priced = (offer.items || []).filter((x) => !x.po && x.a > 0).slice(0, 4);
    return (
      <div className="pslide price" style={{ background: st.tint, color: st.ink }}>
        <Icon d={st.icon} size={40} stroke={1.8} />
        {priced.length ? priced.map((x) => <div key={x.n} className="pl"><span>{x.n}</span><span><s>{rupee(x.a)}</s> <b>{rupee(x.p)}</b></span></div>)
          : offer.origPrice > 0 && <div className="pl"><span>{offer.title}</span><span><s>{rupee(offer.origPrice)}</s> <b>{rupee(offer.price)}</b></span></div>}
      </div>
    );
  }
  if (s.vd?.k === "up") return <div className="pslide"><video src={s.vd.url} poster={s.img} controls playsInline preload="none" /></div>;
  if (s.vd) return <a className="pslide" href={"#/offer/" + offer.id}><img src={s.img} alt="" loading="lazy" /><span className="pplay"><Ico n="play" size={30} /></span></a>;
  return <a className="pslide" href={"#/offer/" + offer.id}><img src={s.img} alt={s.n || offer.title} loading="lazy" />{s.a > 0 && !s.po && <span className="pprice"><s>{rupee(s.a)}</s> {rupee(s.p)}</span>}</a>;
}

// Call: shows the number to a logged-in customer (the same check as the offer page), then dials it
function useCall(offer) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  return [busy, async () => {
    if (offer.business?.phoneHidden) { navigate("/offer/" + offer.id); return; }
    setBusy(true);
    try {
      const c = await api.revealContact(offer.id);
      if (c?.phone) { api.logContact?.(offer.id, "call"); window.location.href = "tel:" + c.phone.replace(/[^\d+]/g, ""); } else navigate("/offer/" + offer.id);
    } catch (e) { toast({ fail: errText(e) }); navigate("/offer/" + offer.id); }
    setBusy(false);
  }];
}
async function share(offer, toast) {
  const url = `${window.location.origin}/#/offer/${offer.id}`;
  const text = `${offer.business?.name || APP_NAME}: ${offer.title}`;
  try {
    if (navigator.share) await navigator.share({ title: text, text, url });
    else { await navigator.clipboard.writeText(`${text} ${url}`); toast("Link copied. Paste it on WhatsApp."); }
  } catch { /* closed */ }
}

export function PostCard({ offer, ownerActions }) {
  const { toast } = useApp();
  const slides = slidesOf(offer);
  const [i, setI] = useState(0);
  const track = useRef(null);
  const [calling, call] = useCall(offer);
  const b = offer.business || {};
  const oh = openText(b.hours);
  const dir = mapsLink(b);
  const onScroll = () => { const el = track.current; if (el) setI(Math.round(el.scrollLeft / Math.max(1, el.clientWidth))); };
  return (
    <article className="post">
      <a className="phead" href={"#/shop/" + offer.businessId}>
        <span className="pav" style={{ background: catStyle(offer.category).ink }}>{(b.name || "?").slice(0, 1).toUpperCase()}</span>
        <span className="pwho"><b>{b.name}</b><small>{[b.area, b.city].filter(Boolean).join(", ")}{oh ? <> · <span className={oh.open ? "pok" : "pno"}>{oh.text}</span></> : null}</small></span>
      </a>
      <div className="pmedia">
        <div className="ptrack" ref={track} onScroll={onScroll}>{slides.map((s, k) => <Slide key={k} s={s} offer={offer} />)}</div>
        {slides.length > 1 && <span className="pcount">{i + 1}/{slides.length}</span>}
      </div>
      {slides.length > 1 && <div className="pdots">{slides.map((_, k) => <i key={k} className={k === i ? "on" : ""} />)}</div>}
      {ownerActions ? <div className="pacts">{ownerActions}</div> : <div className="pacts">
        <button type="button" className="call" disabled={calling} onClick={call}><Ico n="phone" />{calling ? "…" : "Call"}</button>
        {dir && <a className="dir" href={dir} target="_blank" rel="noreferrer"><Ico n="nav" />Directions</a>}
        <button type="button" onClick={() => share(offer, toast)}><Ico n="share" />Share</button>
      </div>}
      <a className="pcap" href={"#/offer/" + offer.id}>
        <b>{b.name}</b> {offer.title}
        <span className="pwhen"><span className={offer.alwaysOn ? "every" : "timed"}>{offer.alwaysOn ? "Every day" : `Ends ${clock(offer.endsAt)}`}</span>
          {slides.length > 1 && !slides[0].priceCard ? <span className="muted"> · {slides.length} {slides.some((s) => s.vd) ? "photos & videos" : "photos"}</span> : null}</span>
      </a>
    </article>
  );
}

// A shop's page: details, Call · Directions · Instagram · YouTube, and a grid of its posts (tap one to open it)
// 31 Dec 2026 → 1 Jan 2027: the partner's own shop, as customers see it: details, counts and a grid of live posts.
// Tapping a post opens it with the partner's actions (passed in) instead of Call · Directions.
export function OwnShopGrid({ business: s, posts, actionsFor }) {
  const [open, setOpen] = useState(null);
  const oh = openText(s.hours);
  const photos = posts.reduce((n, o) => n + slidesOf(o).filter((x) => !x.priceCard && !x.vd).length, 0);
  const videos = posts.reduce((n, o) => n + slidesOf(o).filter((x) => x.vd).length, 0);
  const cur = open && posts.find((o) => o.id === open);
  return (
    <div className="shoppage own">
      <div className="shoptop">
        <span className="pav big" style={{ background: catStyle(s.category).ink }}>{(s.name || "?").slice(0, 1).toUpperCase()}</span>
        <div className="sstats"><div><b>{posts.length}</b>posts</div><div><b>{photos}</b>photos</div><div><b>{videos}</b>videos</div></div>
      </div>
      <h2 className="sname">{s.name}</h2>
      <div className="sline">{categoryOf(s.category)?.label}{[s.area, s.city].filter(Boolean).length ? " · " + [s.area, s.city].filter(Boolean).join(", ") : ""}</div>
      {oh && <div className={"sline " + (oh.open ? "pok" : "pno")}><Ico n="clock" size={14} /> {oh.text}</div>}
      <div className="sline muted">This is how customers see your shop. Tap a post to edit or end it.</div>
      <div className="sgrid" style={{ marginTop: 10 }}>{posts.map((o) => { const sl = slidesOf(o); const c = sl[0]; return (
        <button type="button" key={o.id} className="scell" onClick={() => setOpen(o.id)} aria-label={o.title}>
          {c.priceCard ? <span className="scprice" style={{ background: catStyle(o.category).tint, color: catStyle(o.category).ink }}><Icon d={catStyle(o.category).icon} size={26} /></span> : <img src={c.thumb || c.img} alt="" loading="lazy" />}
          {sl.length > 1 ? <span className="smark"><Ico n="multi" size={15} /></span> : c.vd ? <span className="smark"><Ico n="play" size={15} /></span> : null}
          <span className="sviews">👀 {o.views || 0}</span>
        </button>); })}</div>
      {cur && <div className="postsheet" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setOpen(null); }}>
        <div className="postsheet-in"><button type="button" className="psclose" aria-label="Close" onClick={() => setOpen(null)}>✕</button>
          <PostCard offer={{ ...cur, businessId: s.id, business: { ...s, ...(cur.business || {}) } }} ownerActions={actionsFor(cur, () => setOpen(null))} /></div>
      </div>}
    </div>
  );
}

export function ShopPage({ id }) {
  const [data, setData] = useState(undefined);
  const [open, setOpen] = useState(null);
  const { toast } = useApp();
  useEffect(() => { api.shop(id).then(setData).catch((e) => { toast({ fail: errText(e) }); setData(null); }); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (data === undefined) return <Spinner />;
  if (!data) return <Empty icon="🏪" title="Shop not found" action={<a className="btn main" href="#/">See offers</a>}>It may have moved or closed.</Empty>;
  const { shop: s, posts, counts } = data;
  const oh = openText(s.hours);
  const dir = mapsLink(s);
  const first = posts[0];
  return (
    <div className="shoppage">
      <div className="phead2"><button type="button" className="cround" aria-label="Back" onClick={() => window.history.length > 1 ? window.history.back() : navigate("/")}><Icon d="M15 5l-7 7 7 7" size={20} stroke={2.2} /></button><b>{s.name}</b></div>
      <div className="shoptop">
        <span className="pav big" style={{ background: catStyle(s.category).ink }}>{s.name.slice(0, 1).toUpperCase()}</span>
        <div className="sstats"><div><b>{counts.posts}</b>posts</div><div><b>{counts.photos}</b>photos</div><div><b>{counts.videos}</b>videos</div></div>
      </div>
      <h1 className="sname">{s.name}</h1>
      <div className="sline">{categoryOf(s.category)?.label} · {[s.address, s.area, s.city].filter(Boolean).join(", ")}</div>
      {oh && <div className={"sline " + (oh.open ? "pok" : "pno")}><Ico n="clock" size={14} /> {oh.text}</div>}
      <div className="slinks">
        {first && !s.phoneHidden && <ShopCall offer={first} />}
        {dir && <a className="lk dir" href={dir} target="_blank" rel="noreferrer"><Ico n="nav" size={16} />Directions</a>}
        {s.instagram && <a className="lk ig" href={s.instagram} target="_blank" rel="noreferrer"><Ico n="ig" size={16} />Instagram</a>}
        {s.youtube && <a className="lk yt" href={s.youtube} target="_blank" rel="noreferrer"><Ico n="yt" size={16} />YouTube</a>}
      </div>
      {posts.length === 0 ? <Empty icon="📷" title="No posts right now">New offers from this shop show here.</Empty> : (
        <div className="sgrid">{posts.map((o) => { const sl = slidesOf(o); const c = sl[0]; return (
          <button type="button" key={o.id} className="scell" onClick={() => setOpen(o)} aria-label={o.title}>
            {c.priceCard ? <span className="scprice" style={{ background: catStyle(o.category).tint, color: catStyle(o.category).ink }}><Icon d={catStyle(o.category).icon} size={26} /></span> : <img src={c.thumb || c.img} alt="" loading="lazy" />}
            {sl.length > 1 ? <span className="smark"><Ico n="multi" size={15} /></span> : c.vd ? <span className="smark"><Ico n="play" size={15} /></span> : null}
          </button>); })}</div>
      )}
      {open && <div className="postsheet" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setOpen(null); }}>
        <div className="postsheet-in"><button type="button" className="psclose" aria-label="Close" onClick={() => setOpen(null)}>✕</button><PostCard offer={open} /></div>
      </div>}
    </div>
  );
}
function ShopCall({ offer }) {
  const [busy, call] = useCall(offer);
  return <button type="button" className="lk call" disabled={busy} onClick={call}><Ico n="phone" size={16} />{busy ? "…" : "Call"}</button>;
}
