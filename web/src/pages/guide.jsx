// Guide tab: the 1-minute how-to video (English) for this app. Loads only when played.
import { IS_NATIVE, IS_OWNER_APP } from "../lib/config.js";
// The Play Store apps don't carry the videos (keeps the apps ~4.5 MB smaller): they stream them from the website.
const MEDIA = IS_NATIVE ? (IS_OWNER_APP ? "https://partner.lastpick.in" : "https://customer.lastpick.in") : "";
import { BackButton, useNoPayApp } from "../components.jsx";

export function Guide() {
  const noPay = useNoPayApp();
  // the Play Store partner app takes no payments, so its video skips the "choose a pack and pay" step:
  // Step 4 there says our team will contact you to complete registration
  const who = IS_OWNER_APP ? (noPay ? "partner-app" : "partner") : "customer";
  return (
    <div className="page guide" style={{ padding: "8px 16px 120px" }}>
      <div style={{ position: "relative", height: 54, margin: "0 -16px" }}><BackButton to={IS_OWNER_APP ? "/owner" : "/"} /></div>
      <h1 className="title" style={{ margin: "8px 0 0", fontSize: 22 }}>{IS_OWNER_APP ? "How to post on LastPick" : "How LastPick works"}</h1>
      <p className="muted" style={{ margin: "4px 0 0", fontSize: 13 }}>1-minute guide · English</p>
      <video src={`${MEDIA}/guide-${who}.mp4`} poster={`/guide-${who === "partner-app" ? "partner" : who}.jpg`} controls playsInline preload="none" />
    </div>
  );
}
