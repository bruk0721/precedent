"""
Generates the 600-row synthetic E&S benchmark bordereau for the
Accumulation Engine's sample-bordereau picker (A2: proves "no row cap",
real batch runtime, and a real GLEIF/EPA FRS resolution-rate breakdown
at a scale the 12-row sample can't exercise).

Same tiered approach as clash-report-2027/generate_bordereau.py, scaled
down and shaped to this page's actual CSV schema (insured_name, naics,
revenue, state, limit, attachment_point, line_of_business, trigger_basis,
signed_line_pct, exclusion_wording):

- Tier A (~120 rows): REAL company names already present in this repo's
  own sourced datasets (moat_export.json, supply_chain_accumulation.json,
  silent_ai_exposure.json) -- a real, verified exposure flag AND, for most
  of these, a real GLEIF LEI record the live hygiene check can actually
  resolve. Every policy-level number attached to them here is invented.
- Tier B (~480 rows): fully fictional companies, checked programmatically
  so no name collides with a real company/defendant/manufacturer name in
  this repo's datasets. These are expected to come back "Unresolved" on
  the GLEIF + EPA FRS check -- a real, honest result, not a gap to hide.

Run with the real python.exe (not the Store alias):
  C:\\Users\\brukf\\AppData\\Local\\Programs\\Python\\Python312\\python.exe generate_benchmark_bordereau.py
"""
import json
import random
import re

random.seed(20270601)

REPO = r"C:\Users\brukf\Downloads\precedent-site"
MOAT = json.load(open(REPO + r"\shared\moat_export.json", encoding="utf-8"))
VENDOR = json.load(open(REPO + r"\shared\supply_chain_accumulation.json", encoding="utf-8"))
AI = json.load(open(REPO + r"\shared\silent_ai_exposure.json", encoding="utf-8"))

HELLHOLE_STATES = set()
for r in MOAT.get("judicial_hellholes", []):
    for s in re.split(r"[,/]", str(r.get("states", ""))):
        s = s.strip().upper()
        if s:
            HELLHOLE_STATES.add(s)

ALL_STATES = ["AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA",
    "KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY",
    "NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY"]

def clean_name(raw):
    return raw.split("(")[0].strip().rstrip(",").strip()

def normalize_strict(s):
    return re.sub(r"[^A-Z0-9]", "", str(s).upper())

def normalize_loose(s):
    n = str(s).lower()
    n = n.replace(",", " ").replace(".", "")
    for suf in ("inc", "corp", "co", "llc", "ltd", "group", "plc"):
        n = re.sub(r"\b" + suf + r"\b", "", n)
    n = re.sub(r"[^a-z0-9 ]", "", n)
    n = re.sub(r"\s+", " ", n).strip()
    return n

real_name_pool_strict = set()
real_name_pool_loose = set()

def register_real(name):
    if not name:
        return
    real_name_pool_strict.add(normalize_strict(name))
    real_name_pool_loose.add(normalize_loose(name))

for c in MOAT.get("ai_agent_liability_cases", []):
    register_real(c.get("plaintiff")); register_real(c.get("defendant"))
for r in MOAT.get("sec_10k_risk_factor_matches", []):
    register_real(r.get("company_name"))
for r in MOAT.get("cyber_incident_filings", []):
    register_real(r.get("company_name"))
for r in MOAT.get("severity_anchors", []):
    register_real(r.get("company_name"))
for r in MOAT.get("plaintiff_network", []):
    register_real(r.get("defendant"))
for r in MOAT.get("material_event_filings", []):
    register_real(r.get("company_name"))
for r in MOAT.get("defect_velocity_clusters", []):
    register_real(r.get("manufacturer"))
for vendor, d in VENDOR.get("disclosed_dependencies", {}).items():
    for c in d.get("companies", []):
        register_real(clean_name(c.get("company", "")))
for c in AI.get("ai_dependency_disclosures", {}).get("companies", []):
    register_real(clean_name(c.get("company", "")))

def collides_with_real(name):
    s = normalize_strict(name)
    l = normalize_loose(name)
    for r in real_name_pool_strict:
        if r and (s in r or r in s):
            return True
    for r in real_name_pool_loose:
        if r and (l in r or r in l):
            return True
    return False

# ---------------------------------------------------------------------------
# Tier A: real companies, drawn across the three perils already tracked
# elsewhere (PFAS/talc, AI/vendor dependency, device/auto/CPSC recall) --
# same sourcing as clash-report-2027, capped lower here (~120) since this
# is a GLEIF-resolution demo, not a peril-cluster demo.
# ---------------------------------------------------------------------------
pfas_companies = {}
for r in MOAT.get("severity_anchors", []):
    if r.get("risk_category") in ("pfas", "talc"):
        pfas_companies[clean_name(r["company_name"])] = r.get("naics_code")
for r in MOAT.get("sec_10k_risk_factor_matches", []):
    if r.get("risk_category") in ("pfas", "talc"):
        pfas_companies.setdefault(clean_name(r["company_name"]), None)

ai_companies = {}
for c in AI.get("ai_dependency_disclosures", {}).get("companies", []):
    ai_companies[clean_name(c["company"])] = None
for vendor, d in VENDOR.get("disclosed_dependencies", {}).items():
    for c in d.get("companies", []):
        ai_companies.setdefault(clean_name(c["company"]), None)
count = 0
for r in MOAT.get("sec_10k_risk_factor_matches", []):
    if r.get("risk_category") == "ai_agent_liability" and count < 60:
        ai_companies.setdefault(clean_name(r["company_name"]), None)
        count += 1

recall_companies = {}
for r in MOAT.get("defect_velocity_clusters", []):
    recall_companies.setdefault(clean_name(r["manufacturer"]).upper(), clean_name(r["manufacturer"]))

NAICS_GUESS = {
    "pfas": ["325199", "325998", "325620"],
    "ai": ["511210", "541511", "518210"],
    "recall": ["339112", "336111", "334510"],
}
LOB = ["General Liability", "Product Liability", "General Liability; Product Liability"]
TRIGGER = ["Occurrence", "Claims-Made"]
EXCLUSIONS = [
    "", "", "", "",
    "This policy excludes any claim arising from PFAS, perfluoroalkyl, or polyfluoroalkyl substances.",
    "This policy excludes claims arising from the use of artificial intelligence or machine learning systems.",
    "Coverage is affirmatively extended to PFAS-related claims up to the sublimit of $5,000,000.",
]

def synth_terms(naics_pool):
    state = random.choice(list(HELLHOLE_STATES) if random.random() < 0.25 else ALL_STATES)
    limit = random.choice([2_000_000, 5_000_000, 10_000_000, 15_000_000, 20_000_000, 25_000_000, 50_000_000])
    attach = random.choice([0, 0, 5_000_000, 10_000_000, 25_000_000])
    lob = random.choice(LOB)
    trigger = random.choice(TRIGGER)
    revenue = round(random.uniform(0.05, 40) * 1_000_000_000, -5)
    naics = random.choice(naics_pool)
    signed = "" if random.random() < 0.3 else str(random.choice([5, 10, 15, 20, 25, 30, 50, 0.1, 0.2, 0.25]))
    excl = random.choice(EXCLUSIONS)
    return naics, revenue, state, limit, attach, lob, trigger, signed, excl

tier_a_rows = []
for name in pfas_companies:
    naics, revenue, state, limit, attach, lob, trigger, signed, excl = synth_terms(NAICS_GUESS["pfas"])
    tier_a_rows.append((name, naics, revenue, state, limit, attach, lob, trigger, signed, excl))
for name in ai_companies:
    naics, revenue, state, limit, attach, lob, trigger, signed, excl = synth_terms(NAICS_GUESS["ai"])
    tier_a_rows.append((name, naics, revenue, state, limit, attach, lob, trigger, signed, excl))
for key, display in recall_companies.items():
    naics, revenue, state, limit, attach, lob, trigger, signed, excl = synth_terms(NAICS_GUESS["recall"])
    tier_a_rows.append((display, naics, revenue, state, limit, attach, lob, trigger, signed, excl))

# De-dupe by normalized name, then cap Tier A at 120 (random sample, fixed seed).
seen = set()
deduped = []
for row in tier_a_rows:
    key = normalize_strict(row[0])
    if key in seen:
        continue
    seen.add(key)
    deduped.append(row)
random.shuffle(deduped)
TIER_A_TARGET = 120
tier_a_rows = deduped[:TIER_A_TARGET]

print(f"Tier A real companies: {len(tier_a_rows)}")

# ---------------------------------------------------------------------------
# Tier B: fictional companies, collision-checked against every real name.
# Word bank pre-filtered against SHORT real names the same way
# clash-report-2027 is, to avoid the same false-positive-match failure
# mode discovered there.
# ---------------------------------------------------------------------------
ADJ = ["Northgate","Cascade","Summit","Harborview","Cedarbrook","Stonebridge",
    "Fairwind","Bluecrest","Ironvale","Copperfield","Silverlake","Goldenrod","Timberline","Westfield",
    "Eastbrook","Prairiewood","Rockport","Cliffside","Brightwater","Clearview","Oakmont","Pinehollow",
    "Riverside","Lakecrest","Valleyforge","Sunridge","Greenfield","Hillcrest","Amberwood","Crestline",
    "Falconwood","Granite","Hartland","Juniper","Kingsbridge","Larkspur","Marrow","Northstar","Orchard",
    "Palisade","Quarryview","Redstone","Saddleback","Thornfield","Underwood","Vantage","Wildflower",
    "Yellowstone","Zephyrgate","Ashgrove","Bellcourt","Carrington","Dunwoody","Elmridge","Foxglen",
    "Glenhaven","Hawthorne","Ivywood","Jasperfield","Kestrel","Loganview","Mapleton","Nighthawk",
    "Obsidian","Primrose","Quail","Rosewood","Umberfield","Vesper","Winslow",
]
NOUN = ["Fabricators","Supply","Distribution","Equipment","Components","Chemical","Instruments",
    "Packaging","Plastics","Electronics","Textiles","Foundry","Machining","Coatings","Hardware",
]
SUFFIX = ["Inc.", "LLC", "Co.", "Corp.", "Ltd."]

short_real_pool_loose = {r for r in real_name_pool_loose if r and len(r) <= 6}
short_real_pool_strict = {r for r in real_name_pool_strict if r and len(r) <= 6}

def word_collides_short(word):
    l = normalize_loose(word); s = normalize_strict(word)
    return any(r in l for r in short_real_pool_loose) or any(r in s for r in short_real_pool_strict)

_dropped = [w for w in ADJ + NOUN if word_collides_short(w)]
if _dropped:
    print(f"Dropping word-bank entries containing a short real company name: {_dropped}")
ADJ = [w for w in ADJ if w not in _dropped]
NOUN = [w for w in NOUN if w not in _dropped]

TOTAL_ROWS = 600
tier_b_count = TOTAL_ROWS - len(tier_a_rows)
print(f"Tier B fictional companies to generate: {tier_b_count}")

tier_b_rows = []
used_names = set()
rejections = 0
while len(tier_b_rows) < tier_b_count:
    a = random.choice(ADJ); n = random.choice(NOUN); s = random.choice(SUFFIX)
    name = f"{a} {n} {s}"
    if name in used_names:
        name = f"{a} {n} {s} {len(tier_b_rows) + 1}"
    if collides_with_real(name):
        rejections += 1
        continue
    used_names.add(name)
    state = random.choice(ALL_STATES)
    limit = random.choice([500_000, 1_000_000, 2_000_000, 3_000_000, 5_000_000, 7_500_000, 10_000_000])
    attach = random.choice(["", "", "", "1000000", "5000000"])
    lob = random.choice(["General Liability", "Product Liability"])
    trigger = random.choice(TRIGGER)
    revenue = round(random.uniform(0.5, 300) * 1_000_000, -3)
    naics = random.choice(["325180", "339930", "332710", "423430", "336310", "332999", "326199"])
    signed = "" if random.random() < 0.5 else str(random.choice([10, 20, 25, 40, 50, 75]))
    tier_b_rows.append((name, naics, revenue, state, limit, attach, lob, trigger, signed, ""))

print(f"Collision rejections during Tier B generation: {rejections}")

all_rows = tier_a_rows + tier_b_rows
random.shuffle(all_rows)

def csv_field(v):
    s = str(v)
    if any(c in s for c in [',', '"', '\n']):
        return '"' + s.replace('"', '""') + '"'
    return s

lines = ["insured_name,naics,revenue,state,limit,attachment_point,line_of_business,trigger_basis,signed_line_pct,exclusion_wording"]
for row in all_rows:
    lines.append(",".join(csv_field(v) for v in row))

out_path = REPO + r"\portfolio-accumulation\benchmark_bordereau_600.csv"
with open(out_path, "w", encoding="utf-8", newline="\n") as f:
    f.write("\n".join(lines) + "\n")

print(f"Wrote {out_path}")
print(f"Total rows: {len(all_rows)} (Tier A {len(tier_a_rows)} / Tier B {len(tier_b_rows)})")
