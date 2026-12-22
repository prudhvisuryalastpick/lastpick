// Customer reviews. Only customers who contacted a business through LastPick can review it (checked on the server);
// businesses can reply but not delete; anyone can report a review and moderators hide ones that break the rules.
import { useEffect, useState } from "react";
import { Icon } from "../lib/icons.jsx";
import { api } from "../api/index.js";
import { BackButton, TicketHint, Empty, Sheet, Spinner } from "../components.jsx";
import { APP_NAME, REVIEW_REPORT_REASONS } from "../lib/config.js";
import { ago, errText } from "../lib/format.js";
import { useApp } from "../state.jsx";

export function Stars({ value = 0, size = 14 }) {
  const full = Math.round(value);
  return <span aria-label={`${value} out of 5 stars`} style={{ color: "#f5a524", fontSize: size, letterSpacing: 1 }}>{"★".repeat(full)}<span style={{ color: "#d9dbe3" }}>{"★".repeat(5 - full)}</span></span>;
}

export function RatingBadge({ rating }) {
  if (!rating?.count) return null;
  return <span className="small" style={{ fontWeight: 600 }}><span style={{ color: "#f5a524" }}>★</span> {Number(rating.avg).toFixed(1)} <span className="muted">({rating.count})</span></span>;
}

const RATING_WORDS = ["", "Poor", "Not great", "Okay", "Good", "Excellent"];
const REVIEW_TAGS = ["Genuine offer", "Picked up the call", "Same price as shown", "Polite", "Clean place", "Quick service"];
const initials = (n) => String(n || "?").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

function ReviewItem({ r, onReport }) {
  return (
    <div className="rv">
      <div className="rv-av" aria-hidden="true">{initials(r.name)}</div>
      <div className="grow">
        <div className="row"><b className="small">{r.name}</b><span className="muted small">{ago(r.createdAt)}{r.edited ? " · edited" : ""}</span></div>
        <div className="gap" style={{ gap: 6, margin: "2px 0 4px", flexWrap: "wrap" }}><Stars value={r.rating} size={13} /><span className="rv-ok">✔ Contacted via {APP_NAME}</span></div>
        {r.tags?.length > 0 && <div className="rv-tags">{r.tags.map((t) => <span key={t}>{t}</span>)}</div>}
        {r.text && <div className="small" style={{ marginTop: 4, whiteSpace: "pre-line", lineHeight: 1.5 }}>{r.text}</div>}
        {r.offerTitle && <div className="muted small" style={{ marginTop: 4 }}>For: {r.offerTitle}</div>}
        {r.reply && <div className="rv-reply"><b>Reply from the business</b><div>{r.reply.text}</div></div>}
        {onReport && <button className="link small" style={{ marginTop: 4 }} onClick={() => onReport(r)}>Report</button>}
      </div>
    </div>
  );
}

// average, 5★…1★ bars and the most-tapped tags
function ReviewSummary({ sum }) {
  const max = Math.max(1, ...sum.dist);
  return (
    <div className="rv-sum">
      <div className="rv-big"><div className="n">{sum.avg.toFixed(1)}</div><Stars value={sum.avg} size={15} /><div className="muted small">{sum.count} review{sum.count > 1 ? "s" : ""}</div></div>
      <div className="grow">{sum.dist.map((n, i) => (
        <div key={i} className="rv-bar"><span>{5 - i}</span><div aria-hidden="true"><i style={{ width: (n / max) * 100 + "%" }} /></div><span className="muted">{n}</span></div>))}</div>
      {sum.tags?.length > 0 && <div className="rv-tags" style={{ flexBasis: "100%" }}>{sum.tags.map((t) => <span key={t.tag}>{t.tag} · {t.n}</span>)}</div>}
    </div>
  );
}

// Shown on an offer page: rating summary, latest reviews, "Rate this business".
export function ReviewsBlock({ business, own }) {
  const { session } = useApp();
  const [list, setList] = useState(null);
  const [sum, setSum] = useState(null);
  const [mine, setMine] = useState(null);
  const [all, setAll] = useState(false);
  const [writing, setWriting] = useState(false);
  const [reporting, setReporting] = useState(null);
  const load = () => {
    api.listReviews(business.id).then(setList).catch(() => setList([]));
    api.reviewSummary?.(business.id).then(setSum).catch(() => setSum(null));
    if (session && !own) api.myReview(business.id).then(setMine).catch(() => {});
  };
  useEffect(() => { if (business?.id) load(); }, [business?.id, session]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!business?.id) return null;
  const count = list?.length || 0;
  const shown = all ? list : (list || []).slice(0, 3);
  return (
    <div className="panel" style={{ margin: "14px 0 0" }}>
      <b>Reviews</b>
      {sum?.count > 0 && <ReviewSummary sum={sum} />}
      {!list ? <Spinner /> : count === 0 ? <div className="muted small" style={{ paddingTop: 6 }}>No reviews yet. Customers who contact this business through {APP_NAME} can rate it.</div>
        : shown.map((r) => <ReviewItem key={r.id} r={r} onReport={session && !own && r.id !== mine?.id ? setReporting : null} />)}
      {count > 3 && !all && <button className="link small" onClick={() => setAll(true)}>Show all {count} reviews</button>}
      {session && !own && <button className="btn ghost sm" style={{ marginTop: 10 }} onClick={() => setWriting(true)}><Icon d="star" size={16} stroke={2.2} />{mine ? "Edit your review" : "Rate this business"}</button>}
      {writing && <ReviewSheet businessId={business.id} businessName={business.name} existing={mine} onClose={() => setWriting(false)} onDone={() => { setWriting(false); load(); }} />}
      {reporting && <ReportReviewSheet review={reporting} onClose={() => setReporting(null)} />}
    </div>
  );
}

export function ReviewSheet({ businessId, businessName, existing, onClose, onDone }) {
  const { toast } = useApp();
  const [rating, setRating] = useState(existing?.rating || 0);
  const [tags, setTags] = useState(existing?.tags || []);
  const [text, setText] = useState(existing?.text || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const flip = (t) => setTags((l) => (l.includes(t) ? l.filter((x) => x !== t) : [...l, t]));
  const send = async () => {
    setBusy(true); setErr("");
    try {
      const r = await api.submitReview(businessId, rating, text.trim(), tags);
      toast(r?.hidden ? "Saved. This review was hidden by our team, so it isn't public." : "Thanks for your review!");
      onDone?.();
    } catch (e) { setErr(errText(e)); setBusy(false); }
  };
  return (
    <Sheet onClose={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="rv-h">
        <h2 id="rv-h" className="title" style={{ fontSize: 19, textAlign: "center" }}>How was {businessName || "this business"}?</h2>
        <div className="gap" style={{ margin: "12px 0 2px", gap: 6, justifyContent: "center" }} role="radiogroup" aria-label="Your rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? "s" : ""}, ${RATING_WORDS[n]}`} onClick={() => setRating(n)}
              style={{ fontSize: 38, lineHeight: 1, background: "none", border: 0, padding: 2, cursor: "pointer", color: n <= rating ? "#f5a524" : "#d9dbe3", minWidth: 44, minHeight: 44 }}>★</button>
          ))}
        </div>
        <div style={{ textAlign: "center", fontWeight: 700, minHeight: 22, marginBottom: 10 }}>{RATING_WORDS[rating] || "Tap a star"}</div>
        <div className="small" style={{ fontWeight: 700, marginBottom: 6 }}>What went well? <span className="muted" style={{ fontWeight: 400 }}>(tap any)</span></div>
        <div className="rv-pick">{REVIEW_TAGS.map((t) => <button key={t} type="button" className={"chip small" + (tags.includes(t) ? " on" : "")} aria-pressed={tags.includes(t)} onClick={() => flip(t)}>{t}</button>)}</div>
        <div className="fld" style={{ marginTop: 10 }}><label className="small" htmlFor="rv-text">Tell others about it (optional)</label>
          <textarea id="rv-text" rows="3" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="Did they honour the offer? How was it?" /></div>
        <div className="muted small" style={{ marginTop: 6 }}>Shown with your first name. No phone numbers, e-mails or links. Write only about your own experience.</div>
        {err && <><div className="error" style={{ marginTop: 8 }}>{err}</div><TicketHint /></>}
        <button className="btn main" style={{ marginTop: 12, width: "100%" }} disabled={busy || !rating} onClick={send}>{busy ? "Saving…" : existing ? "Update review" : "Post review"}</button>
      </div>
    </Sheet>
  );
}

function ReportReviewSheet({ review, onClose }) {
  const { toast } = useApp();
  const [reason, setReason] = useState(REVIEW_REPORT_REASONS[0]);
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try { await api.reportReview(review.id, reason, details.trim()); toast("Thanks. Our team will check this review."); onClose(); }
    catch (e) { toast({ fail: errText(e) }); setBusy(false); }
  };
  return (
    <Sheet onClose={onClose}>
      <h2 className="title" style={{ fontSize: 19 }}>Report this review</h2>
      <div className="form" style={{ padding: "12px 0 0" }}>
        <div className="fld"><label>What's wrong?</label><select value={reason} onChange={(e) => setReason(e.target.value)}>{REVIEW_REPORT_REASONS.map((r) => <option key={r}>{r}</option>)}</select></div>
        <div className="fld"><label>Details (optional)</label><textarea rows="2" maxLength={500} value={details} onChange={(e) => setDetails(e.target.value)} /></div>
        <button className="btn main" disabled={busy} onClick={send}>{busy ? "Sending…" : "Send report"}</button>
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------------ Owner: reviews of my business, with replies
export function OwnerReviews() {
  const { business, toast } = useApp();
  const [list, setList] = useState(null);
  const [draft, setDraft] = useState({});
  const load = () => api.ownerReviews().then(setList).catch(() => setList([]));
  useEffect(() => { load(); }, []);
  const reply = async (r) => {
    try { await api.replyReview(r.id, (draft[r.id] ?? "").trim()); toast("Reply saved"); setDraft({ ...draft, [r.id]: undefined }); load(); } catch (e) { toast({ fail: errText(e) }); }
  };
  const pub = (list || []).filter((r) => r.status === "published");
  const avg = pub.length ? pub.reduce((n, r) => n + r.rating, 0) / pub.length : 0;
  return (
    <>
      <div style={{ position: "relative", height: 54 }}><BackButton to="/owner" /></div>
      <div className="page-h" style={{ paddingTop: 0 }}><h1 className="title">Reviews</h1>
        <div className="muted">{pub.length ? <><Stars value={avg} /> <b style={{ color: "var(--ink)" }}>{avg.toFixed(1)}</b> from {pub.length} review{pub.length > 1 ? "s" : ""}{(() => { const w = pub.filter((r) => r.createdAt > Date.now() - 7 * 86400000).length; return w ? ` · ${w} new this week` : ""; })()}</> : `What customers say about ${business?.name || "your business"}`}</div></div>
      <div className="muted small pad" style={{ paddingTop: 0 }}>Only customers who contacted you through {APP_NAME} can review you. You can reply to any review. Think a review breaks the rules? Raise a <a className="link" href="#/grievance">complaint</a>.</div>
      {!list ? <Spinner /> : list.length === 0 ? <Empty icon="⭐" title="No reviews yet">When customers rate you, their reviews appear here.</Empty> : list.map((r) => (
        <div className="panel" key={r.id}>
          <ReviewItem r={r} />
          {r.status === "hidden" && <div className="pill p-mute">Hidden by {APP_NAME} moderators</div>}
          {draft[r.id] !== undefined ? <>
            <div className="fld" style={{ marginTop: 6 }}><textarea rows="2" maxLength={500} value={draft[r.id]} onChange={(e) => setDraft({ ...draft, [r.id]: e.target.value })} placeholder="Thank the customer or explain what happened" /></div>
            <div className="gap" style={{ marginTop: 8 }}><button className="btn main sm" onClick={() => reply(r)}>Save reply</button><button className="btn ghost sm" onClick={() => setDraft({ ...draft, [r.id]: undefined })}>Cancel</button></div>
          </> : <button className="btn ghost sm" style={{ marginTop: 6 }} onClick={() => setDraft({ ...draft, [r.id]: r.reply?.text || "" })}>{r.reply ? "Edit reply" : "Reply"}</button>}
        </div>
      ))}
    </>
  );
}
