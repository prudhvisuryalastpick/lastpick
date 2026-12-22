// Dropdown lists for posting an offer: offer names, items, brands (shops) and festivals.
// These are the defaults built into the app. Admins can change them in Admin → Offer lists (saved in the
// database as app_settings "offer_lists" and sent in /api/config); the apps then use the saved lists.
import { useApp } from "../state.jsx";

// categories that post "sale lines" (what's on sale, type of offer, discount %, brands) instead of item prices
export const SALE_CATEGORIES = ["fashion", "appliances"];
// categories where everything is typed freely (no dropdowns)
export const FREE_TEXT_CATEGORIES = ["ads"];

export const SALE_TYPES = [
  { id: "flat", label: "Flat % off", text: (d) => `Flat ${d}% off` },
  { id: "upto", label: "Up to % off", text: (d) => `Up to ${d}% off` },
  { id: "b1g1", label: "Buy 1 Get 1", text: () => "Buy 1 Get 1", fixed: 50 },
  { id: "b2g1", label: "Buy 2 Get 1", text: () => "Buy 2 Get 1", fixed: 33 },
  { id: "exchange", label: "Exchange offer + % off", text: (d) => `Exchange offer + ${d}% off`, only: ["appliances"] },
  { id: "emi", label: "No-cost EMI + % off", text: (d) => `No-cost EMI + ${d}% off`, only: ["appliances"] },
];
export const saleTypeOf = (id) => SALE_TYPES.find((t) => t.id === id) || SALE_TYPES[0];
export const saleLineText = (it) => `${it.n}${it.b ? ` · ${it.b}` : ""}: ${saleTypeOf(it.t).text(it.d)}`;

export const DEFAULT_OFFER_LISTS = {
  names: {
    food: ["Meals combo offer", "Biryani offer", "Mandi offer", "Fish and prawns offer", "Non-veg special offer", "Fresh juice offer", "Tiffin / breakfast offer"],
    // Food posts say Veg or Non-veg first; each shows its own names and items (anything else: "Other (type your own)")
    "food-veg": ["Meals combo offer", "Veg biryani offer", "Tiffin / breakfast offer", "Fresh juice offer"],
    "food-nonveg": ["Biryani offer", "Mandi offer", "Fish and prawns offer", "Non-veg special offer", "Meals combo offer"],
    bakery: ["Fresh bakery items", "Evening bakery sale", "Cakes and pastries discount", "Birthday cake offer", "Puffs combo offer", "Buy 1 get 1 free"],
    icecream: ["Ice cream offer", "Ice cream combo", "Family pack offer", "Buy 1 get 1 free", "Summer special"],
    stay: ["Room discount today", "Last-minute room deal", "Weekend stay offer", "AC room offer", "Family room offer", "Early check-in free"],
    beauty: ["Haircut offer", "Hair spa offer", "Facial offer", "Beard trim and shave", "Hair colour offer", "Head massage offer", "Bridal package"],
    makeup: ["Party makeup offer", "Bridal makeup package", "Engagement makeup", "Saree draping offer", "Mehendi offer", "HD makeup offer"],
    photography: ["Wedding photography offer", "Pre-wedding shoot offer", "Birthday shoot discount", "Baby photo shoot offer", "Studio portrait offer", "Product photo shoot offer", "Passport photos offer"],
    fashion: ["Sarees sale", "Kurtis sale", "Men's shirts offer", "Kids wear offer", "Footwear sale", "Festival collection sale", "Clearance sale"],
    appliances: ["TV offer", "Fridge offer", "Washing machine offer", "AC offer", "Mixer grinder offer", "Fan and cooler offer", "Exchange offer"],
    pets: ["Dog grooming offer", "Cat grooming offer", "Pet bath offer", "Pet boarding offer", "Vet check-up offer", "Vaccination offer", "Pet food offer"],
    // Dec 2026: other discounts / local ads get ready names too (they used to type them)
    ads: ["Today's special discount", "Grand opening offer", "Limited time offer", "Service offer", "Classes / coaching offer", "Repair and service offer", "Gift shop offer", "Mobile shop offer"],
    bus: ["Last-minute seats offer", "Sleeper bus seats offer", "AC bus seats offer", "Night bus seats offer", "Weekend trip seats offer"],
  },
  items: {
    food: ["Chicken biryani", "Mutton biryani", "Veg biryani", "Chicken mandi", "Mutton mandi", "Fish mandi", "Fish fry", "Fish curry", "Prawns fry", "Prawns curry", "Chicken curry", "Mutton curry", "Chicken 65", "Tandoori chicken", "Kebabs", "Shawarma", "Fried rice", "Noodles", "Meals / thali", "Idli", "Dosa", "Puri", "Fresh juice"],
    "food-veg": ["Veg biryani", "Meals / thali", "Veg curry", "Paneer curry", "Paneer tikka", "Gobi Manchurian", "Veg fried rice", "Veg noodles", "Chole bhature", "Pav bhaji", "Idli", "Dosa", "Vada", "Upma", "Pongal", "Puri", "Curd rice", "Fresh juice"],
    "food-nonveg": ["Chicken biryani", "Mutton biryani", "Chicken mandi", "Mutton mandi", "Fish mandi", "Fish fry", "Fish curry", "Prawns fry", "Prawns curry", "Chicken curry", "Mutton curry", "Chicken 65", "Tandoori chicken", "Kebabs", "Shawarma", "Egg curry", "Egg fried rice", "Chicken fried rice", "Chicken noodles"],
    bakery: ["Bread", "Buns", "Veg puff", "Egg puff", "Chicken puff", "Cookies / biscuits", "Rusk", "Doughnuts", "Brownies", "Muffins", "Cupcakes", "Pastries", "Birthday cakes", "Cakes"],
    icecream: ["Vanilla", "Chocolate", "Strawberry", "Butterscotch", "Mango", "Pista", "Black currant", "Kesar badam", "Tutti frutti", "Cookies and cream", "Coffee", "Kulfi", "Sundaes", "Family packs", "Milkshakes", "Falooda"],
    stay: ["Standard room (AC)", "Standard room (Non-AC)", "Deluxe room (AC)", "Deluxe room (Non-AC)", "Suite (AC)", "Family room (AC)", "Family room (Non-AC)", "Dormitory bed (AC)", "Dormitory bed (Non-AC)"],
    beauty: ["Haircut", "Beard trim", "Shave", "Hair spa", "Hair colour", "Facial", "Head massage", "Threading", "Waxing", "Pedicure", "Manicure"],
    makeup: ["Party makeup", "Bridal makeup", "Engagement makeup", "HD makeup", "Saree draping", "Mehendi", "Hairstyling"],
    photography: ["Wedding photography", "Wedding video", "Pre-wedding shoot", "Engagement shoot", "Birthday shoot", "Baby / newborn shoot", "Maternity shoot", "Half saree / dhoti function", "Studio portraits", "Passport photos", "Product shoot", "Drone shoot", "Photo album", "Photo frames"],
    fashion: ["Sarees", "Kurtis", "Dress materials", "Lehengas", "Men's shirts", "T-shirts", "Jeans", "Kids wear", "Footwear", "Bags"],
    appliances: ["TVs", "Fridges", "Washing machines", "ACs", "Air coolers", "Fans", "Mixer grinders", "Microwaves", "Water purifiers", "Iron boxes"],
    pets: ["Full grooming", "Bath and blow dry", "Haircut and trim", "Nail clipping", "Ear cleaning", "Tick and flea treatment", "Boarding (per night)", "Day care", "Vet check-up", "Vaccination", "Deworming", "Training session", "Pet food", "Pet accessories"],
  },
  brands: {
    fashion: ["Allen Solly", "Peter England", "Van Heusen", "Louis Philippe", "Raymond", "Levi's", "Jockey", "Pepe Jeans", "Biba", "W", "Bata", "Puma", "Adidas", "Nike"],
    appliances: ["Samsung", "LG", "Sony", "Whirlpool", "Voltas", "Godrej", "Bajaj", "Philips", "Havells", "Panasonic", "Haier", "IFB"],
  },
  // shown to partners from 14 days before "date" until the day after; dates change every year (Admin → Offer lists)
  festivals: [
    { name: "Christmas", date: "2026-12-25", cats: ["food", "bakery", "icecream", "fashion", "appliances", "beauty", "makeup"] },
    { name: "New Year", date: "2027-01-01", cats: ["food", "bakery", "icecream", "fashion", "appliances", "beauty", "makeup", "stay"] },
    { name: "Sankranti / Pongal", date: "2027-01-14", cats: ["food", "bakery", "icecream", "fashion", "appliances", "photography", "beauty", "makeup"] },
    { name: "Republic Day", date: "2027-01-26", cats: ["fashion", "appliances"] },
    { name: "Ramzan / Eid", date: "2027-03-10", cats: ["food", "bakery", "icecream", "fashion", "makeup", "beauty"] },
    { name: "Holi", date: "2027-03-22", cats: ["food", "bakery", "icecream", "fashion"] },
    { name: "Ugadi / Gudi Padwa", date: "2027-04-07", cats: ["food", "bakery", "icecream", "fashion", "appliances", "photography"] },
    { name: "Bakrid", date: "2027-05-17", cats: ["food", "bakery", "icecream", "fashion"] },
    { name: "Independence Day", date: "2027-08-15", cats: ["fashion", "appliances"] },
    { name: "Raksha Bandhan", date: "2027-08-17", cats: ["food", "bakery", "icecream", "fashion", "makeup"] },
    { name: "Ganesh Chaturthi", date: "2027-09-04", cats: ["food", "bakery", "icecream", "fashion", "appliances", "photography"] },
    { name: "Onam", date: "2027-09-12", cats: ["food", "bakery", "icecream", "fashion", "appliances"] },
    { name: "Dasara / Navratri", date: "2027-10-09", cats: ["food", "bakery", "icecream", "fashion", "appliances", "beauty", "makeup", "photography"] },
    { name: "Diwali", date: "2027-10-29", cats: ["food", "bakery", "icecream", "fashion", "appliances", "beauty", "makeup", "photography"] },
  ],
};

// Dec 2026: names every category can tap (after its own names), so no partner has to type one
export const GENERIC_NAMES = ["Today's special offer", "Evening discount", "Weekend offer", "Limited stock offer", "Grand opening offer"];
// a festival as a ready offer name: "Sankranti / Pongal" → "Sankranti special offer"
export const festivalName = (x) => `${String(x.name).split("/")[0].trim()} special offer`;

// the lists in use: an admin's saved lists (from /api/config) over the defaults, part by part
export function useOfferLists() {
  const { config } = useApp();
  const saved = config?.offerLists;
  if (!saved || typeof saved !== "object") return DEFAULT_OFFER_LISTS;
  return {
    names: { ...DEFAULT_OFFER_LISTS.names, ...(saved.names || {}) },
    items: { ...DEFAULT_OFFER_LISTS.items, ...(saved.items || {}) },
    brands: { ...DEFAULT_OFFER_LISTS.brands, ...(saved.brands || {}) },
    festivals: Array.isArray(saved.festivals) ? saved.festivals : DEFAULT_OFFER_LISTS.festivals,
  };
}

// festivals open for a category right now: from 14 days before the day until the day after (India time)
export function festivalsNow(lists, category, now = Date.now()) {
  return (lists.festivals || []).filter((f) => {
    // Dec 2026: every category can tag every festival (the list's "cats" are no longer a limit)
    const day = Date.parse(`${f.date}T00:00:00+05:30`);
    return Number.isFinite(day) && now >= day - 14 * 86400000 && now < day + 2 * 86400000;
  });
}
