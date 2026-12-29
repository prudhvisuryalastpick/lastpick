// LastPick Terms and Conditions: ONE document for customers and partners.
// Shown in full before anyone can agree (they must scroll to the end). The exact text they saw is stored with their
// acceptance (server: consent_documents + consent_log), so it can be shown later if there is ever a dispute.
// Changing anything here: bump CONSENT_VERSION in lib/config.js AND server/src/util.js, so everyone accepts again.
// Template wording written for an Indian intermediary platform. Have a lawyer review it before launch.
import { APP_NAME, CONSENT_VERSION, LEGAL, RETENTION, SUPPORT_EMAIL, WEBSITE_URL } from "./config.js";

const operator = LEGAL.operator || `the operator of ${APP_NAME}`;
const courts = LEGAL.jurisdiction || "Hyderabad, Telangana";
const rupee = (n) => "₹" + Number(n).toLocaleString("en-IN");

// [heading, [paragraphs or bullet lists]]; a bullet list is an array of strings.
export const TERMS_SECTIONS = [
  ["1. About these terms", [
    `These Terms and Conditions ("Terms") are a binding agreement between you and ${operator} ("${APP_NAME}", "we", "us"). They apply to the ${APP_NAME} website, web apps and mobile apps for customers, business partners and the ${APP_NAME} team (together, the "Platform").`,
    `By tapping "I agree" you confirm that you have read these Terms in full and accept them. Your acceptance is an electronic contract under the Information Technology Act, 2000. We keep a record of it: the version and exact text of these Terms you accepted, the date and time, your account, and the device and network address used. We may use this record to show what you agreed to if there is ever a question or dispute.`,
    `If you do not agree, do not use the Platform.`,
  ]],
  ["2. What LastPick is (and is not)", [
    `${APP_NAME} is an online platform and an "intermediary" under the Information Technology Act, 2000. Verified local businesses ("Partners") post same-day offers; people nearby ("Customers") see them and contact the Partner directly.`,
    [
      `${APP_NAME} does not sell, book, deliver, cook, treat, transport, employ, collect payment for, or guarantee anything posted on the Platform.`,
      `Every deal, payment, service and job is directly between the Customer and the Partner. ${APP_NAME} is not a party to it and is not the agent of either side.`,
      `${APP_NAME} only shows offers and connects people. We do not control, and are not responsible for, the quality, safety, legality, price, availability or delivery of any offer.`,
    ],
  ]],
  ["3. Who can use the Platform", [
    [
      `You must be at least 18 years old, able to enter a contract under Indian law, and in India.`,
      `You must give true, current details (name, e-mail, mobile number, and for Partners, a profile photo and business details) and keep them up to date.`,
      `One account per person. A Partner may have one business profile per account.`,
      `The same account works in the customer app and the partner app.`,
    ],
  ]],
  ["4. Your account and security", [
    [
      `You log in with your e-mail or mobile number and a password. Your e-mail is checked with a one-time code when you sign up. Keep your password secret and never share a code with anyone, including people who say they are from ${APP_NAME} or a business. Each app can be logged in on one device at a time. You must be logged in to see offers and rentals; without logging in you only see how many offers are live near you. You are responsible for everything done through your account.`,
      `For security, each app (customer and partner) may be logged in on only one device at a time: logging in to the same app on a new device logs out the old one. The same account can stay logged into the customer app and the partner app on one phone. Admin accounts are limited to one device.`,
      `You stay logged in on your phone for up to 30 days. Each app (customer and partner) can be logged in on one device at a time.`,
      `If you think someone else used your account, tell us at once at ${SUPPORT_EMAIL}; we will log out every device on the account.`,
    ],
  ]],
  ["5. Location", [
    `The Platform works on your location. Customers see offers from Partners within 30 km of where they are; a Partner's shop location comes from the shop pincode and address the Partner gives at registration (placed on the map with OpenStreetMap), is checked by our team, and can then be changed only by LastPick support. The Partner app does not track a Partner's live location. A "Directions" or "Open in Google Maps" link opens the shop in Google Maps, a separate service with its own terms.`,
    `You must allow location for the Platform to work. Your location is used to find offers near you and to show your area name; it is sent to our servers only rounded to about 1 km and is not stored. See the Privacy notice.`,
  ]],
  ["6. Rules for Customers", [
    [
      `Check the offer and the Partner yourself before you pay, travel or share anything. Never pay an advance to someone you have not verified.`,
      `When you tap "I'm interested", the Partner sees your first name only, never your mobile number. You can see the Partner's contact number and decide when to contact them.`,
      `Use a Partner's number only to ask about their offer. No spam, abuse or harassment.`,
      `Reviews must be about your own real experience with a Partner you contacted through ${APP_NAME}. No fake, paid or abusive reviews.`,
    ],
  ]],
  ["7. Rules for Partners (businesses)", [
    [
      `Only businesses verified by ${APP_NAME} with an active Business Pro plan can post. Verification is a basic check, not a guarantee of your business.`,
      `You may post only in the one category you picked when you registered (for example, a bakery posts only bakery offers), up to 10 posts a day with one photo or video each (hotels and bus agencies: up to 3 posts a day; posts reset at 12 midnight). Your category is picked once; to change it, write to or call LastPick support. Your shop name, contact number, address and area are locked once you register, to protect Customers; to change them, send a change request from your Business profile, and our team checks it and makes the change. Video KYC will be done by the LastPick team for the trust of Customers. Before posting you see the offer exactly as Customers will, and can edit it or confirm. After posting, you can edit a live offer once (its photos, prices, items or end time) without using a post; a repeat offer can be edited once on each of its days, keeps its days, and the change carries on to the days after. Edits follow the same rules as a new post. You may tag an offer with a festival. Salons can't post on Tuesday, and a salon's repeat offer skips Tuesday. An offer goes live as soon as you post it (there is no scheduling) and ends at the time you pick, on the hour or half hour. Every post form shows today's date, filled in automatically; it can't be changed. Other discounts post like every shop: up to 10 posts a day, each with the actual price and the offer price, and one photo or video a post.`,
      `Offers are for the same day only. You can post between 4 AM and 11 PM (India time). Every offer (hotel rooms and bus tickets too) ends by 11 PM and is closed automatically, even if you forget to end it, and is removed at 12 midnight. A bus offer ends when its last bus leaves, by 11 PM. Hotels can list up to 6 rooms an offer and bus agencies up to 6 routes.`,
      `Post only genuine offers you can honour. The "normal price" must be the price you really charge; the offer price is the final price with no hidden charges. The discount shown is worked out from these two prices.`,
      `Hold every licence and registration your business needs (for example FSSAI for food, permits for travel operators, GST where it applies) and follow all laws, including consumer protection, weights and measures, and labour laws.`,
      `Use a customer's details only to reply about the offer they showed interest in. No marketing lists, spam, resale or sharing with anyone else.`,
      `Do not post, buy or arrange fake reviews, and do not reward customers for reviews or ratings on LastPick, Google Maps or anywhere else: offers must not ask for a review or rating in return for a discount, gift or payment. If an offer is fake or misleading and Customers complain, and our team finds it was false, we may remove it, warn you, suspend your account or cancel your membership (Business Pro or pack) without a refund, depending on how serious it is; serious cases may be reported to the authorities. You may reply to reviews but cannot remove them.`,
      `Shop offers are photos (up to 6 an offer): write the normal price and the offer price clearly on each photo, or show your menu card or price list. Photos must be real and your own, with no misleading prices.`,
      `An offer you set to repeat (up to 7 days) runs as the same offer each day at the times you picked; you must still honour it every day it is live, and end it as soon as you can't.`,
      `You may hide your phone number and take enquiries on your own Instagram page or YouTube channel instead; those links must be your business's own.`,
      `Where ${APP_NAME} runs an Instagram page for your town, an offer or rental listing you post may also be posted there, looking as it does in the app: its photos or video, prices, times, your shop name, area, rating and your own Instagram page, never your phone number. One Instagram post a day per shop: either the offer you post with "Also post on LastPick Instagram" on, or the offers you pick in My offers (several only when they have the same date and time). You can turn this off for any post on the post screen. A post stays on Instagram after the offer ends, with a comment saying it ended, was stopped or was updated; ask ${APP_NAME} support to remove one. The ${APP_NAME} team may decline to post an offer on Instagram, or leave one offer out of a post with several (you see the reason on the offer), and the same photo isn't posted again within 7 days.`,
      `You are fully responsible for your offers, your service and your dealings with customers.`,
    ],
  ]],
  ["8. Things nobody may post or do", [
    [
      `Alcohol, tobacco or vapes, drugs, prescription medicines, weapons, explosives, gambling or lotteries, adult content, wildlife products, counterfeit or stolen goods, financial or investment schemes, or anything illegal, unsafe or misleading.`,
      `Movie tickets, hall bookings, and selling personal used items.`,
      `False, misleading or bait offers; prices that are not real; offers in a category you are not registered in.`,
      `Impersonating anyone, using someone else's account, creating many accounts, or trying to get around a suspension.`,
      `Hacking, scraping, overloading or interfering with the Platform, or using it to send spam or malware.`,
    ],
  ]],
  ["9. Plans and payments", [
    `Customers use the Platform free of charge: logged-in Customers can see the contact numbers Partners choose to share. Verified Partners can post offers. ${APP_NAME} may offer paid plans for Partners (Business Pro, sold as packs of days); when it does, the prices are shown in the app and on the Plans page before anything is charged, they include any taxes that apply, and nothing is charged without the Partner choosing to pay. If ${APP_NAME} ever introduces a paid plan for Customers, it will be announced in the app beforehand and never charged without the Customer choosing to pay.`,
    `Paid plans, when offered, are paid online through Razorpay (UPI, card or netbanking) and a receipt is e-mailed to you. Each payment gives the days of the pack you chose, counted from the day of payment and ending at 11:59 PM on the last day. Plans never renew automatically: a plan runs for the period paid and is not renewed without a new payment from you. Fees are for access to the Platform and are not linked to any deal. See the Refund policy for when a refund is possible.`,
  ]],
  ["10. Reviews, reports and action we may take", [
    `LastPick gives priority to Partners with good Customer reviews. A Partner whose reviews stay poor may be removed from the Platform after our team looks into it.`,
    `Reviews belong to the Partner's shop and the category they were given in; if a shop's category is changed, reviews from its old category stop counting in its rating.`,
    `Anyone can report an offer, a review or a user. We review reports, reviews and ratings. If a Partner or Customer breaks these Terms or the law, misleads others or behaves badly, we may, with or without notice: warn them, hide or remove their posts or reviews, pause or remove their business, suspend or close their account, and keep records needed by law. We also act on valid orders from courts and government agencies.`,
  ]],
  ["11. Your content", [
    `You own what you post (offer text, reviews, replies). You allow ${APP_NAME} to show, store, copy and format it on the Platform for as long as needed to run the service. You confirm you have the right to post it and that it is true and lawful.`,
  ]],
  ["12. Privacy and your data", [
    `We handle personal data under the Digital Personal Data Protection Act, 2023 and the DPDP Rules, as explained in the Privacy notice, which is part of these Terms. You can see, download and delete your data from Account → Privacy. Deleting your account withdraws your consent; some records (for example payment and consent records, and activity logs for up to ${Math.round(RETENTION.auditDays / 30)} months) are kept only as long as the law requires.`,
  ]],
  ["13. No guarantee", [
    `The Platform is provided "as is" and "as available". We try to keep it working and accurate, but we do not promise it will always be available, error-free or that any offer is accurate, available or suitable for you.`,
  ]],
  ["14. Limit of our responsibility", [
    `To the fullest extent the law allows, ${APP_NAME} is not responsible for any loss, damage, injury, cost or dispute arising from any offer, deal, service, job, payment, or the conduct of any Customer or Partner, or from use of or inability to use the Platform. Where we are found responsible, our total responsibility is limited to the plan fees you paid us in the 3 months before the claim. Nothing in these Terms takes away any right you have under Indian consumer law that cannot be excluded.`,
  ]],
  ["15. You will cover our losses caused by you", [
    `If you break these Terms or the law, or your offer or conduct harms someone, you will cover ${APP_NAME}'s reasonable losses, costs and legal fees arising from it.`,
  ]],
  ["16. Ending your use", [
    `You can stop using the Platform and delete your account at any time (Account → Privacy → Delete account). We may suspend or close an account under section 10. Sections that by their nature should continue (for example 2, 11, 12, 14, 15 and 18) continue after an account is closed.`,
  ]],
  ["17. Changes to these Terms", [
    `We may change these Terms. When we do, we change the version number and ask everyone to read and accept the new version before continuing. If you do not accept it, you can stop using the Platform and delete your account.`,
  ]],
  ["18. Law, disputes and complaints", [
    `These Terms are governed by the laws of India. Please first raise any complaint with us at Account → Complaints or with our Grievance Officer at ${LEGAL.grievanceEmail}${LEGAL.grievanceOfficer ? ` (${LEGAL.grievanceOfficer})` : ""}. We acknowledge complaints within 24 hours and aim to resolve them within 15 days, as required by the IT Rules, 2021. Subject to that, the courts at ${courts} have jurisdiction.`,
  ]],
  ["19. Contact", [
    `${operator}${LEGAL.address ? `, ${LEGAL.address}` : ""}. Website: ${WEBSITE_URL}. E-mail: ${SUPPORT_EMAIL}.`,
    `LastPick™ and the LP logo are trademarks of Puluri Prudhvi Surya (Indian trademark application no. 8157129).`,
  ]],
];

export const TERMS_TITLE = `${APP_NAME} Terms and Conditions`;

// The exact plain text that is stored with each acceptance.
export function termsText() {
  const lines = [`${TERMS_TITLE}`, `Version ${CONSENT_VERSION}`, ""];
  for (const [h, parts] of TERMS_SECTIONS) {
    lines.push(h);
    for (const p of parts) {
      if (Array.isArray(p)) p.forEach((b) => lines.push(`  • ${b}`));
      else lines.push(p);
    }
    lines.push("");
  }
  return lines.join("\n");
}

// SHA-256 fingerprint of the text (proves later that the stored text is exactly what was shown).
export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------------------------------------------------------------------------------------------------------
// Partner agreement: the general Terms PLUS rules for the partner's kind of business. Shown in full on the business
// registration screen; the partner must scroll to the end and agree. The exact text (with the category) is stored.
const COMMON_PARTNER = [
  `I am the owner of this business, or authorised by the owner, and the details I give (name, address, shop location, contact number) are true. ${APP_NAME} may verify them and may refuse or remove my business.`,
  `I will post only genuine same-day offers in my registered category, at real prices, with no hidden charges, and I will honour every offer I post.`,
  `I can post between 4 AM and 11 PM (India time), up to 10 posts a day with one photo or video each (hotels and travel: up to 3 posts a day). Every offer (hotel rooms and bus tickets too) ends by 11 PM and is closed automatically.`,
  `Customers' names and details shared with me are only for replying about my offer. I will not misuse, sell or share them.`,
  `I am solely responsible for my goods, services, staff, premises, licences, taxes and my dealings with customers. ${APP_NAME} is only a platform and is not liable for them.`,
  `${APP_NAME} may pause or remove my business for breaking these rules, without refund for any paid period lost.`,
];

// Rules for each kind of business (category id -> [title, [rules]]).
export const PARTNER_RULES = {
  food: ["Food businesses (restaurants, cafés, mess and meals; sweets, cakes and ice cream go under Bakery or Ice cream)", [
    `I hold a valid FSSAI licence or registration and will show its number when asked.`,
    `Food I offer is safe, fresh and fit to eat, stored and handled hygienically. I will not sell food past its use-by date or that has been left unsafe.`,
    `I will clearly state quantity, and whether items are veg / non-veg / contain egg, and common allergens when asked.`,
    `Discounted food is the same quality as at full price; leftover or near-closing food is described honestly.`,
  ]],
  stay: ["Hotels, lodges and stays", [
    `My property has the licences and registrations required by local law (trade licence, police / tourism registration where needed, fire safety).`,
    `I will check every guest's government ID and keep guest records as the law requires, and I will not allow anything illegal on my premises.`,
    `The offer price is the full price for what is described (room type, number of guests, check-in / check-out time), with any taxes stated.`,
    `I will give guests the room as described, or a better one, and handle cancellations and refunds fairly and directly with them.`,
  ]],
  beauty: ["Salons and spas", [
    `My salon has the licences required locally, and staff are trained for the services offered.`,
    `Tools are cleaned and sterilised after every customer; I use genuine products within their expiry date.`,
    `The offer states the exact service, duration and final price; I will tell customers about any patch test or risk before treatments.`,
  ]],
  makeup: ["Makeup artists and studios", [
    `I use genuine, unexpired, hygienic products and clean brushes and tools for every client.`,
    `The offer states exactly what is included (look, duration, travel to the client if any) and the final price.`,
    `I will tell clients about products used, and do a patch test when the client asks or has sensitive skin.`,
  ]],
  fashion: ["Fashion and clothing", [
    `Products are genuine and as described (brand, fabric, size). No counterfeit or copied branded goods.`,
    `The normal price is the real price I sell at; the offer price is final. I will state my exchange / return policy clearly before sale.`,
  ]],
  appliances: ["Electronics & Home appliances", [
    `Products are genuine, new unless clearly marked otherwise, and carry the manufacturer's warranty where applicable; I will give a proper GST invoice.`,
    `I will not sell above MRP, and I follow the Legal Metrology rules for packaged goods.`,
    `Refurbished or open-box items are clearly labelled as such.`,
  ]],
  rentals: ["Rentals: homes and workspaces", [
    `I own the place or have the owner's written permission to rent or lease it out, and I will show proof when asked.`,
    `Photos, video, rent, deposit and details are true and of the actual place; I will not post a place that is already rented or that I can't rent out.`,
    `I will not refuse tenants on the basis of religion, caste, community or gender, and I follow local rent laws (rent agreement, police verification of tenants where required).`,
    `I will mark the listing "Rented out" or "Leased out" as soon as it is taken. LastPick takes no brokerage and is not a party to my rent agreement.`,
  ]],
  bakery: ["Bakeries (bread, cakes, puffs, biscuits)", [
    `I hold a valid FSSAI licence or registration and will show its number when asked.`,
    `What I sell is baked fresh, stored hygienically and safe to eat; I will not sell items past their use-by date, and I state egg / eggless and common allergens when asked.`,
    `Discounted items are the same quality as at full price; day-old items are described honestly.`,
  ]],
  icecream: ["Ice cream parlours and shops", [
    `I hold a valid FSSAI licence or registration and will show its number when asked.`,
    `Ice cream and frozen desserts are stored frozen at the right temperature and are safe to eat; nothing melted and re-frozen or past its date.`,
    `I state clearly whether a product is ice cream or a frozen dessert, and egg / eggless, as the law requires.`,
  ]],
  photography: ["Photography (photographers, videographers and photo studios)", [
    `I offer my own photography or video services (weddings, functions, portraits, products and more) at the price and terms I post, and I deliver the photos, videos or albums as promised.`,
    `Photos I post are my own work or my studio's, and I have the consent of the people in them; I never post anyone's private or intimate pictures.`,
  ]],
  bus: ["Travel (bus tickets from licensed bus operators and ticket agents)", [
    `I am a bus operator or a ticket agent holding a valid licence or permit from the transport authority for the routes I post, and I will show it to ${APP_NAME} on request.`,
    `I sell only real seats on real buses, at the price and departure time I post. I update or end an offer as soon as seats are sold out or a trip is cancelled.`,
    `I handle booking, payment, cancellation and refunds with the customer myself. ${APP_NAME} only shows my offer and does not sell tickets.`,
  ]],
  pets: ["Pet care (grooming, boarding, vet care, training, pet food)", [
    `I offer pet services or products from my own legal business. A vet service is given by a registered veterinarian.`,
    `I treat every animal with care, and I post only real prices and real free slots.`,
    `I will not sell or offer dogs, cats or any other animal on ${APP_NAME}. Doing so can lead to my offers being removed and my account being suspended or closed.`,
  ]],
  ads: ["Other discounts", [
    `My ad is for my own legal business, product or service, with the real price and conditions stated.`,
    `No misleading claims, no political, adult or illegal content, and no ads for other people's businesses.`,
  ]],
  other: ["Other businesses", [
    `I hold every licence and registration my type of business needs, and my service or product is legal and safe.`,
    `The offer clearly describes what the customer gets and the final price.`,
  ]],
};

export const partnerTermsTitle = (category) => `${APP_NAME} Partner Agreement: ${(PARTNER_RULES[category] || PARTNER_RULES.other)[0]}`;
export function partnerTermsSections(category) {
  const [title, rules] = PARTNER_RULES[category] || PARTNER_RULES.other;
  return [
    ["A. Partner commitments", [COMMON_PARTNER]],
    [`B. Rules for ${title}`, [rules]],
    ["C. LastPick Terms and Conditions (apply to everyone)", ["The full Terms and Conditions below are part of this agreement."]],
    ...TERMS_SECTIONS,
  ];
}
export function partnerTermsText(category) {
  const lines = [partnerTermsTitle(category), `Version ${CONSENT_VERSION}`, `Business category: ${category}`, ""];
  for (const [h, parts] of partnerTermsSections(category)) {
    lines.push(h);
    for (const p of parts) {
      if (Array.isArray(p)) p.forEach((b) => lines.push(`  • ${b}`));
      else lines.push(p);
    }
    lines.push("");
  }
  return lines.join("\n");
}

// The pop-up a partner reads and accepts before every post (scroll to the end, then "I understand, post my offer").
// The acceptance is recorded with the offer (rulesVersion).
export const POSTING_RULES_VERSION = "2026-12-08";
export const POSTING_RULES = {
  // the "Before you post" pop-up: what the partner promises, then the warning (shown before every post)
  promises: [
    "The price, items and timings are true and you'll honour them today.",
    "You'll pick up customer calls while the offer is live.",
    "No fake offers, and no asking for reviews or ratings in return for a discount or gift.",
  ],
  warning: "Fake or misleading information: if customers complain and our team finds the offer was false, we may remove it, warn you, suspend your account or cancel your membership without a refund, depending on how serious it is. Serious cases may be reported to the authorities.",
  common: [
    "Post only genuine offers for your own business. Do not post anything that breaks Indian law, harms public order or national security, promotes hatred or violence, or is obscene, false or misleading.",
    "Do not ask for reviews or ratings (on LastPick, Google or anywhere else) in return for a discount, gift or payment.",
    "Give good service: LastPick gives priority to partners with good customer reviews, and partners whose reviews stay poor may be removed.",
    "If you do, we will remove the offer at once. Depending on how serious it is, we may suspend or cancel your partnership, and report it to the police or the right authority for legal action. Your account details and posts may be shared with them as the law requires.",
  ],
  byCategory: {
    food: "Food: no expired, stale or unhygienic food, and no food you aren't licensed (FSSAI) to sell.",
    stay: "Hotels: no rooms without guest ID checks, and nothing illegal on your premises.",
    beauty: "Salon: no fake or expired products, and no medical or treatment claims you can't back up.",
    makeup: "Makeup: no counterfeit or expired cosmetics, and no false \"guaranteed results\" claims.",
    bakery: "Bakery: no stale, expired or unhygienic items, and nothing you aren't licensed (FSSAI) to sell.",
    icecream: "Ice cream: nothing melted and re-frozen or past its date, and frozen desserts not sold as ice cream.",
    photography: "Photography: only your own work in your photos, consent from the people in them, and no hidden charges beyond the price you post.",
    fashion: "Fashion: no fake branded goods or copied labels. Item photos must be real photos of the item on offer, with no people's faces.",
    appliances: "Electronics & Home appliances: no stolen, smuggled or fake-warranty goods, and nothing sold above MRP. Item photos must be real photos of the item on offer, with no people's faces.",
    rentals: "Rentals: only places you own or may rent out, true photos and rent, no discrimination against tenants, and \"Rented out\" as soon as it's taken.",
    pets: "Pet care: services and products for pets only (grooming, boarding, vet care, training, food). Selling dogs, cats or any animal is prohibited and can lead to account suspension or closure. Item photos must be real photos of your service or shop, with no people's faces.",
    ads: "Other discounts: discount offers only, with real actual and offer prices. Item photos must be real photos of your product, shop board or discount poster, with no people's faces. No political, religious, adult, betting or gambling ads, and no ads for anyone else's business.",
    bus: "Bus tickets: only real seats on buses you are licensed to sell, with the real departure time and price; update seats left and end the offer if the trip is cancelled.",
    other: "Nothing that needs a licence you don't have.",
  },
};
