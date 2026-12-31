// The 59 districts customers can pick (Dec 2026): Andhra Pradesh's 26 and Telangana's 33.
// The same list is in web/src/lib/districts.js. "key" is stored on each shop (businesses.district).
// "towns": other spellings of the district's main town, so a shop's town fills in its district by itself.
export const DISTRICTS = [
  ...[
    ["srikakulam", "Srikakulam"], ["vizianagaram", "Vizianagaram"], ["parvathipuram-manyam", "Parvathipuram Manyam", ["parvathipuram"]],
    ["alluri-sitharama-raju", "Alluri Sitharama Raju", ["paderu"]], ["visakhapatnam", "Visakhapatnam", ["vizag", "vishakhapatnam"]],
    ["anakapalli", "Anakapalli"], ["kakinada", "Kakinada"], ["east-godavari", "East Godavari", ["rajahmundry", "rajamahendravaram"]],
    ["konaseema", "Dr. B.R. Ambedkar Konaseema", ["amalapuram"]], ["west-godavari", "West Godavari", ["bhimavaram"]], ["eluru", "Eluru"],
    ["krishna", "Krishna", ["machilipatnam"]], ["ntr", "NTR", ["vijayawada"]], ["guntur", "Guntur"], ["palnadu", "Palnadu", ["narasaraopet"]],
    ["bapatla", "Bapatla"], ["prakasam", "Prakasam", ["ongole"]], ["nellore", "Sri Potti Sriramulu Nellore", ["nellore"]],
    ["kurnool", "Kurnool"], ["nandyal", "Nandyal", ["nandyala"]], ["anantapur", "Anantapur", ["anantapuram", "ananthapur"]],
    ["sri-sathya-sai", "Sri Sathya Sai", ["puttaparthi"]], ["kadapa", "YSR Kadapa", ["kadapa", "cuddapah"]], ["annamayya", "Annamayya", ["rayachoti"]],
    ["chittoor", "Chittoor"], ["tirupati", "Tirupati"],
  ].map(([key, name, towns]) => ({ key, name, state: "Andhra Pradesh", towns: towns || [] })),
  ...[
    ["adilabad", "Adilabad"], ["bhadradri-kothagudem", "Bhadradri Kothagudem", ["kothagudem"]], ["hanumakonda", "Hanumakonda", ["hanamkonda"]],
    ["hyderabad", "Hyderabad", ["secunderabad"]], ["jagtial", "Jagtial", ["jagitial"]], ["jangaon", "Jangaon"], ["jayashankar-bhupalpally", "Jayashankar Bhupalpally", ["bhupalpally"]],
    ["jogulamba-gadwal", "Jogulamba Gadwal", ["gadwal"]], ["kamareddy", "Kamareddy"], ["karimnagar", "Karimnagar"], ["khammam", "Khammam"],
    ["komaram-bheem-asifabad", "Komaram Bheem Asifabad", ["asifabad"]], ["mahabubabad", "Mahabubabad"], ["mahabubnagar", "Mahabubnagar", ["mahbubnagar"]],
    ["mancherial", "Mancherial"], ["medak", "Medak"], ["medchal-malkajgiri", "Medchal–Malkajgiri", ["medchal", "malkajgiri"]], ["mulugu", "Mulugu"],
    ["nagarkurnool", "Nagarkurnool"], ["nalgonda", "Nalgonda"], ["narayanpet", "Narayanpet"], ["nirmal", "Nirmal"], ["nizamabad", "Nizamabad"],
    ["peddapalli", "Peddapalli"], ["rajanna-sircilla", "Rajanna Sircilla", ["sircilla"]], ["ranga-reddy", "Ranga Reddy", ["rangareddy"]],
    ["sangareddy", "Sangareddy"], ["siddipet", "Siddipet"], ["suryapet", "Suryapet"], ["vikarabad", "Vikarabad"], ["wanaparthy", "Wanaparthy"],
    ["warangal", "Warangal"], ["yadadri-bhuvanagiri", "Yadadri Bhuvanagiri", ["bhongir", "bhuvanagiri"]],
  ].map(([key, name, towns]) => ({ key, name, state: "Telangana", towns: towns || [] })),
];
export const DISTRICT_KEYS = new Set(DISTRICTS.map((d) => d.key));
const slug = (s) => String(s || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
// a shop's district from its town's name, when the town is a district's main town (else null: the team sets it)
export function districtOfTown(city) {
  const k = slug(city);
  if (!k) return null;
  const d = DISTRICTS.find((x) => x.key === k || slug(x.name) === k || x.towns.some((t) => slug(t) === k));
  return d ? d.key : null;
}
