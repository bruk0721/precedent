"""
Generates the synthetic 25,000-row demo bordereau for the Lloyd's 2027
Emerging Liability Clash Report.

Tier A rows: REAL companies pulled directly from this repo's own real,
already-verified datasets (shared/moat_export.json, shared/
supply_chain_accumulation.json, shared/silent_ai_exposure.json). Their
EXPOSURE FLAG (the fact that they show up in one of these real, sourced
datasets) is real. Every POLICY-LEVEL number attached to them here --
limit, attachment point, state, revenue (unless the real dataset itself
carried a number, which none of these do), line of business -- is
invented for this demo and is marked policy_terms_synthetic: true.

Tier B rows: FULLY FICTIONAL companies with invented names, never reusing
a real company name. Checked programmatically against every real company/
defendant/manufacturer name in the three source datasets above to make
sure no fictional name collides (by the same substring-matching rules the
real engine uses) with a real one. NAICS codes are drawn from an
ILLUSTRATIVE sector-weighted distribution -- these percentages were not
independently re-fetched from Census/SBA for this demo, and the output
file says so plainly rather than claiming a verified distribution.

Run: the real python.exe (not the Store alias), e.g.
  C:\\Users\\brukf\\AppData\\Local\\Programs\\Python\\Python312\\python.exe generate_bordereau.py
"""
import json
import random
import re

random.seed(20271201)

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
    # Same convention the live engine's own matching functions use
    # (c.company.split("(")[0]) to get a bordereau-realistic display name
    # out of the "NAME  (TICKER)  (CIK ...)" strings these real JSON files
    # store.
    return raw.split("(")[0].strip().rstrip(",").strip()

def normalize_strict(s):
    # Mirrors moat-engine.js normalizeForMatch(): used by checkSubmission()
    # and checkClaimWatchlist() -- one-directional substring containment.
    return re.sub(r"[^A-Z0-9]", "", str(s).upper())

def normalize_loose(s):
    # Mirrors the page-local normalize() in portfolio-accumulation/index.html,
    # used by findVendorMatch()/findAiMatch() -- bidirectional containment.
    n = str(s).lower()
    n = n.replace(",", " ").replace(".", "")
    for suf in ("inc", "corp", "co", "llc", "ltd", "group", "plc"):
        n = re.sub(r"\b" + suf + r"\b", "", n)
    n = re.sub(r"[^a-z0-9 ]", "", n)
    n = re.sub(r"\s+", " ", n).strip()
    return n

# ---------------------------------------------------------------------------
# 1. Collect every REAL company/defendant/manufacturer name anywhere in the
#    three source datasets, for two purposes: (a) building Tier A rows for
#    the three perils, (b) a collision blocklist so no Tier B fictional name
#    can ever substring-match a real one.
# ---------------------------------------------------------------------------
real_name_pool_strict = set()   # normalize_strict() forms, for checkSubmission/checkClaimWatchlist collision-checking
real_name_pool_loose = set()    # normalize_loose() forms, for findVendorMatch/findAiMatch collision-checking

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
        # findVendorMatch() in the live engine compares against
        # c.company.split("(")[0] -- NOT the raw "(TICKER) (CIK ...)"
        # string -- so the collision check has to normalize the same
        # cleaned form, or it silently under-detects collisions.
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
# 2. Tier A -- PFAS / Microplastics peril: union of severity_anchors (6),
#    plaintiff_network defendants (same 6, differently worded), and
#    sec_10k_risk_factor_matches rows tagged pfas/talc (14 more).
# ---------------------------------------------------------------------------
pfas_companies = {}  # clean_name -> {naics, risk_category, source}
for r in MOAT.get("severity_anchors", []):
    if r.get("risk_category") in ("pfas", "talc"):
        n = clean_name(r["company_name"])
        pfas_companies[n] = {"naics": r.get("naics_code"), "risk_category": r["risk_category"],
                              "source": "moat_export.json:severity_anchors"}
for r in MOAT.get("sec_10k_risk_factor_matches", []):
    if r.get("risk_category") in ("pfas", "talc"):
        n = clean_name(r["company_name"])
        pfas_companies.setdefault(n, {"naics": None, "risk_category": r["risk_category"],
                                       "source": "moat_export.json:sec_10k_risk_factor_matches"})

# ---------------------------------------------------------------------------
# 3. Tier A -- Silent AI / vendor-dependency peril: silent_ai_exposure.json
#    (138), supply_chain_accumulation.json (~96 unique), and
#    sec_10k_risk_factor_matches rows tagged ai_agent_liability (146).
# ---------------------------------------------------------------------------
ai_companies = {}  # clean_name -> {source}
for c in AI.get("ai_dependency_disclosures", {}).get("companies", []):
    n = clean_name(c["company"])
    ai_companies[n] = {"source": "silent_ai_exposure.json"}
vendor_companies = {}
for vendor, d in VENDOR.get("disclosed_dependencies", {}).items():
    for c in d.get("companies", []):
        n = clean_name(c["company"])
        vendor_companies.setdefault(n, {"source": "supply_chain_accumulation.json", "vendors": set()})
        vendor_companies[n]["vendors"].add(vendor)
sec_ai_companies = {}
for r in MOAT.get("sec_10k_risk_factor_matches", []):
    if r.get("risk_category") == "ai_agent_liability":
        n = clean_name(r["company_name"])
        sec_ai_companies.setdefault(n, {"source": "moat_export.json:sec_10k_risk_factor_matches"})

silent_ai_peril_companies = {}
for n, v in ai_companies.items():
    silent_ai_peril_companies[n] = v
for n, v in vendor_companies.items():
    silent_ai_peril_companies.setdefault(n, {"source": v["source"]})
for n, v in sec_ai_companies.items():
    silent_ai_peril_companies.setdefault(n, v)

# ---------------------------------------------------------------------------
# 4. Tier A -- Medical device / consumer recall peril: defect_velocity_
#    clusters manufacturers (MAUDE device, NHTSA auto-recall, CPSC rows).
# ---------------------------------------------------------------------------
recall_companies = {}
for r in MOAT.get("defect_velocity_clusters", []):
    n = clean_name(r["manufacturer"])
    key = n.upper()
    recall_companies.setdefault(key, {"display": n, "source": r.get("source"),
                                       "moat_source": "moat_export.json:defect_velocity_clusters"})

# ---------------------------------------------------------------------------
# Assemble Tier A rows with synthetic policy terms.
# ---------------------------------------------------------------------------
LOB_BY_PERIL = {
    "pfas_microplastics": ["Product Liability", "General Liability"],
    "silent_ai": ["Technology E&O", "Cyber", "Professional Liability"],
    "medical_device_recall": ["Product Liability", "General Liability"],
}
NAICS_GUESS_BY_PERIL = {
    "pfas_microplastics": ["325199", "325998", "325620", "221310", "314110"],
    "silent_ai": ["511210", "541511", "518210", "541512"],
    "medical_device_recall_device": ["339112", "334510"],
    "medical_device_recall_auto": ["336111", "336120"],
    "medical_device_recall_cpsc": ["339930", "339900"],
}

tier_a_rows = []

def make_tier_a_row(name, peril, naics, real_source, extra_note):
    state = random.choice(list(HELLHOLE_STATES) if random.random() < 0.3 else ALL_STATES)
    limit = random.choice([2_000_000, 5_000_000, 10_000_000, 15_000_000, 20_000_000, 25_000_000, 50_000_000])
    attach = random.choice([0, 0, 5_000_000, 10_000_000, 25_000_000])
    lob = random.choice(LOB_BY_PERIL.get(peril, ["General Liability"]))
    trigger = random.choice(["Occurrence", "Claims-Made"])
    revenue = round(random.uniform(0.05, 40) * 1_000_000_000, -5)
    return {
        "insuredName": name,
        "naics": naics,
        "revenue": revenue,
        "state": state,
        "limit": limit,
        "attachmentPoint": attach,
        "lineOfBusiness": lob,
        "policyInception": "2027-01-01",
        "triggerBasis": trigger,
        "tier": "A",
        "policy_terms_synthetic": True,
        "real_exposure_peril": peril,
        "real_exposure_source": real_source,
        "real_exposure_note": extra_note,
    }

for name, v in pfas_companies.items():
    naics = v["naics"] or random.choice(NAICS_GUESS_BY_PERIL["pfas_microplastics"])
    tier_a_rows.append(make_tier_a_row(
        name, "pfas_microplastics", naics, v["source"],
        f"Real {v['risk_category']} exposure signal ({v['source']})."
    ))

for name, v in silent_ai_peril_companies.items():
    naics = random.choice(NAICS_GUESS_BY_PERIL["silent_ai"])
    tier_a_rows.append(make_tier_a_row(
        name, "silent_ai", naics, v["source"],
        f"Real SEC-disclosed AI-dependency / cloud-vendor-dependency signal ({v['source']})."
    ))

for key, v in recall_companies.items():
    if v["source"] == "nhtsa_odi":
        naics = random.choice(NAICS_GUESS_BY_PERIL["medical_device_recall_auto"])
    elif v["source"] == "cpsc":
        naics = random.choice(NAICS_GUESS_BY_PERIL["medical_device_recall_cpsc"])
    else:
        naics = random.choice(NAICS_GUESS_BY_PERIL["medical_device_recall_device"])
    tier_a_rows.append(make_tier_a_row(
        v["display"], "medical_device_recall", naics, v["moat_source"],
        f"Real CPSC/openFDA-MAUDE/NHTSA-ODI complaint-velocity cluster ({v['source']})."
    ))

# De-dupe Tier A by normalized insured name (a company can legitimately show
# up in more than one source list -- keep the first assignment only, one row
# per real company, same as a real bordereau would carry one policy per
# insured).
seen = set()
deduped_tier_a = []
for row in tier_a_rows:
    key = normalize_strict(row["insuredName"])
    if key in seen:
        continue
    seen.add(key)
    deduped_tier_a.append(row)
tier_a_rows = deduped_tier_a

print(f"Tier A real companies: {len(tier_a_rows)}")
print(f"  pfas_microplastics: {sum(1 for r in tier_a_rows if r['real_exposure_peril']=='pfas_microplastics')}")
print(f"  silent_ai: {sum(1 for r in tier_a_rows if r['real_exposure_peril']=='silent_ai')}")
print(f"  medical_device_recall: {sum(1 for r in tier_a_rows if r['real_exposure_peril']=='medical_device_recall')}")

# ---------------------------------------------------------------------------
# 5. Tier B -- fictional companies, NAICS drawn from an ILLUSTRATIVE
#    sector-weighted distribution (NOT independently re-fetched from Census/
#    SBA for this demo -- see the disclaimer this script writes into the
#    output file's own metadata).
# ---------------------------------------------------------------------------
ILLUSTRATIVE_SECTORS = [
    # (weight, naics_code, sector_label)
    (13.0, "541511", "Professional/Scientific/Technical Services (software)"),
    (11.5, "236220", "Construction (commercial building)"),
    (11.0, "445110", "Retail Trade (grocery/general)"),
    (9.5,  "621111", "Health Care & Social Assistance (outpatient care)"),
    (8.5,  "811111", "Other Services (repair & maintenance)"),
    (7.0,  "722511", "Accommodation & Food Services (restaurants)"),
    (6.5,  "484110", "Transportation & Warehousing (local trucking)"),
    (5.5,  "423430", "Wholesale Trade (computer equipment)"),
    (5.0,  "332710", "Manufacturing (machine shops)"),
    (4.0,  "531210", "Real Estate (offices of real estate agents)"),
    (3.5,  "522110", "Finance & Insurance (commercial banking)"),
    (3.0,  "325180", "Manufacturing (industrial/chemical, general -- not PFAS-tracked)"),
    (2.5,  "339112", "Manufacturing (surgical & medical instruments)"),
    (2.5,  "336111", "Manufacturing (automobile)"),
    (2.0,  "221310", "Utilities (water supply)"),
    (1.5,  "339930", "Manufacturing (dolls, toys & games)"),
    (1.0,  "511210", "Information (software publishers)"),
    # PFAS/talc-TRACKED NAICS codes get a deliberately small illustrative
    # weight (real chemical-manufacturing NAICS subcodes are a thin sliver
    # of the whole US economy) -- NOT inflated to manufacture a bigger
    # cluster story than a real book would show.
    (0.18, "325998", "Manufacturing (specialty chemicals, PFAS-tracked NAICS)"),
    (0.12, "325199", "Manufacturing (other basic organic chemicals, PFAS-tracked NAICS)"),
    (0.10, "325620", "Manufacturing (toiletry preparations, talc-tracked NAICS)"),
]
weights = [w for w, _, _ in ILLUSTRATIVE_SECTORS]
naics_choices = [n for _, n, _ in ILLUSTRATIVE_SECTORS]

ADJ = ["Northgate","Cascade","Summit","Harborview","Meadowbrook","Ridgeline","Cedarbrook","Stonebridge",
    "Fairwind","Bluecrest","Ironvale","Copperfield","Silverlake","Goldenrod","Timberline","Westfield",
    "Eastbrook","Prairiewood","Rockport","Cliffside","Brightwater","Clearview","Oakmont","Pinehollow",
    "Riverside","Lakecrest","Valleyforge","Sunridge","Greenfield","Hillcrest","Amberwood","Crestline",
    "Falconwood","Granite","Hartland","Juniper","Kingsbridge","Larkspur","Marrow","Northstar","Orchard",
    "Palisade","Quarryview","Redstone","Saddleback","Thornfield","Underwood","Vantage","Wildflower",
    "Yellowstone","Zephyrgate","Ashgrove","Bellcourt","Carrington","Dunwoody","Elmridge","Foxglen",
    "Glenhaven","Hawthorne","Ivywood","Jasperfield","Kestrel","Loganview","Mapleton","Nighthawk",
    "Obsidian","Primrose","Quail","Rosewood","Shadowbrook","Thistledown","Umberfield","Vesper","Winslow",
]
NOUN = ["Manufacturing","Logistics","Holdings","Industries","Materials","Systems","Fabricators","Partners",
    "Supply","Distribution","Equipment","Components","Technologies","Chemical","Instruments","Devices",
    "Dynamics","Resources","Enterprises","Products","Solutions","Works","Group","Textiles","Foods",
    "Packaging","Plastics","Electronics","Automotive","Pharma",
]
SUFFIX = ["Inc.", "LLC", "Co.", "Corp.", "Ltd.", "Group"]

def fictional_name(idx):
    a = random.choice(ADJ)
    n = random.choice(NOUN)
    s = random.choice(SUFFIX)
    base = f"{a} {n} {s}"
    return base, idx

# findVendorMatch()/findAiMatch() in the live engine have NO minimum query
# length (unlike checkSubmission()/checkClaimWatchlist()), and several real
# vendor/AI-dependency company names normalize to very short strings once
# "inc/corp/co/llc/ltd/group/plc" and punctuation are stripped -- e.g.
# "STEM, INC." -> "stem", "DOW INC." -> "dow", "Olo Inc." -> "olo". A short
# real name like that is a substring of plenty of ordinary English words
# regardless of what else surrounds it ("Systems" contains "stem",
# "Meadowbrook" contains "dow") -- so ANY word bank entry containing one of
# those SHORT real tokens would make huge numbers of unrelated fictional
# names falsely "match" a real vendor, no matter what else got combined
# with it. A longer real name (e.g. "Booking Holdings Inc.") does NOT have
# this problem -- testing the bare word "Holdings" against it looks like a
# collision, but the actual generated name ("Northgate Holdings Inc.")
# normalizes to a string that is neither a substring of, nor contains,
# "booking holdings", so it is safe; that real per-candidate check runs
# below on every generated name anyway. Only pre-filter against SHORT real
# names here, where the word-level test is actually predictive.
SHORT_REAL_MAX_LEN = 6
short_real_pool_loose = {r for r in real_name_pool_loose if r and len(r) <= SHORT_REAL_MAX_LEN}
short_real_pool_strict = {r for r in real_name_pool_strict if r and len(r) <= SHORT_REAL_MAX_LEN}

def word_collides_short(word):
    l = normalize_loose(word)
    s = normalize_strict(word)
    return any(r in l for r in short_real_pool_loose) or any(r in s for r in short_real_pool_strict)

_dropped_adj = [w for w in ADJ if word_collides_short(w)]
_dropped_noun = [w for w in NOUN if word_collides_short(w)]
if _dropped_adj or _dropped_noun:
    print(f"Dropping word-bank entries containing a short real company name: {_dropped_adj + _dropped_noun}")
ADJ = [w for w in ADJ if w not in _dropped_adj]
NOUN = [w for w in NOUN if w not in _dropped_noun]

TOTAL_ROWS = 25000
tier_b_count = TOTAL_ROWS - len(tier_a_rows)
print(f"Tier B fictional companies to generate: {tier_b_count}")

tier_b_rows = []
used_names = set()
collision_rejections = 0
attempt = 0
while len(tier_b_rows) < tier_b_count:
    attempt += 1
    a = random.choice(ADJ)
    n = random.choice(NOUN)
    s = random.choice(SUFFIX)
    name = f"{a} {n} {s}"
    if name in used_names:
        # disambiguate with a numeral suffix once the word-combination space is exhausted
        name = f"{a} {n} {s} {len(tier_b_rows) + 1}"
    if collides_with_real(name):
        collision_rejections += 1
        continue
    used_names.add(name)

    naics = random.choices(naics_choices, weights=weights, k=1)[0]
    state = random.choice(ALL_STATES)
    limit = random.choice([500_000, 1_000_000, 2_000_000, 3_000_000, 5_000_000, 7_500_000, 10_000_000, 15_000_000])
    attach = random.choice([0, 0, 0, 1_000_000, 5_000_000]) if random.random() < 0.4 else None
    lob = random.choice(["General Liability", "Product Liability", "General Liability; Product Liability"])
    trigger = random.choice(["Occurrence", "Claims-Made"])
    revenue = round(random.uniform(0.5, 500) * 1_000_000, -3)

    tier_b_rows.append({
        "insuredName": name,
        "naics": naics,
        "revenue": revenue,
        "state": state,
        "limit": limit,
        "attachmentPoint": attach,
        "lineOfBusiness": lob,
        "policyInception": "2027-01-01",
        "triggerBasis": trigger,
        "tier": "B",
        "policy_terms_synthetic": True,
        "fictional_company": True,
    })

print(f"Collision rejections during Tier B generation: {collision_rejections}")

all_rows = tier_a_rows + tier_b_rows
random.shuffle(all_rows)

SYNTHETIC_BANNER = (
    "SYNTHETIC DEMONSTRATION DATA -- NOT A REAL BOOK OF BUSINESS. "
    "Company names marked tier \"A\" (real_exposure_peril set) have a REAL, "
    "independently-verified exposure flag drawn from this project's own sourced "
    "public-data files (see real_exposure_source on each such row, and sources "
    "below). Every policy term on EVERY row in this file -- limit, attachment "
    "point, state, line of business, trigger basis, and (unless the real source "
    "file itself carried a number) revenue -- is INVENTED for this demonstration "
    "and does not describe any real insurance contract, real policy, or real "
    "financial exposure for any company named here, real or fictional. Tier \"B\" "
    "companies are entirely fictional and were checked to ensure their names do "
    "not collide with any real company name in this project's datasets."
)

output = {
    "report_title": "Lloyd's 2027 Emerging Liability Clash Report -- Synthetic Demonstration Bordereau",
    "synthetic_data_disclaimer": SYNTHETIC_BANNER,
    "generated_at": "2027-01-01",
    "generator": "clash-report-2027/generate_bordereau.py",
    "row_count": len(all_rows),
    "tier_a_count": len(tier_a_rows),
    "tier_b_count": len(tier_b_rows),
    "methodology": {
        "tier_a": (
            "Tier A rows reuse REAL company names already present in this repo's "
            "own sourced datasets (moat_export.json's severity_anchors / "
            "plaintiff_network / sec_10k_risk_factor_matches / defect_velocity_clusters, "
            "supply_chain_accumulation.json, and silent_ai_exposure.json). The exposure "
            "FLAG for each is real. The NAICS code, revenue, state, limit, attachment "
            "point, line of business, policy inception, and trigger basis attached to it "
            "HERE are invented for this demo (see policy_terms_synthetic: true on every row)."
        ),
        "tier_b": (
            "Tier B rows are entirely fictional companies with invented names, generated "
            "from a name template and checked programmatically so no fictional name "
            "substring-collides (by the same rules the live engine's own matching "
            "functions use) with any real company/defendant/manufacturer name in the "
            "three source datasets above. Their NAICS codes are drawn from an "
            "ILLUSTRATIVE sector-weighted distribution (see naics_distribution_caveat) -- "
            "NOT an independently re-fetched Census/SBA Statistics-of-US-Businesses table. "
            "A small deliberately-thin slice of Tier B rows (~0.4% combined, matching how "
            "small real PFAS/talc-specific chemical-manufacturing NAICS subcodes are as a "
            "share of the whole US economy) is randomly assigned a PFAS/talc-tracked NAICS "
            "code (325199/325998/325620), which is why a handful of fictional companies will "
            "still show a real NAICS-level PFAS signal in the report -- that mirrors how the "
            "live, real Accumulation Engine already treats ANY insured's NAICS code, real "
            "bordereau or not, and this demo deliberately did not inflate that share to "
            "manufacture a bigger cluster story than a real book would show."
        ),
        "naics_distribution_caveat": (
            "The Tier B sector-weight percentages in this script's ILLUSTRATIVE_SECTORS "
            "table approximate commonly-published US business-count patterns by sector "
            "from memory. They were NOT independently re-fetched from Census Statistics of "
            "US Businesses or SBA Office of Advocacy data for this demo, and should be read "
            "as illustrative only, not as a verified real distribution."
        ),
    },
    "perils_covered": [
        {"key": "pfas_microplastics", "label": "PFAS / Microplastics Product & Pollution Clash",
         "tier_a_real_company_count": sum(1 for r in tier_a_rows if r["real_exposure_peril"] == "pfas_microplastics")},
        {"key": "silent_ai", "label": "Silent AI / Embedded Autonomous Vendor Liability",
         "tier_a_real_company_count": sum(1 for r in tier_a_rows if r["real_exposure_peril"] == "silent_ai")},
        {"key": "medical_device_recall", "label": "Medical Device / Consumer Recall Mass Tort",
         "tier_a_real_company_count": sum(1 for r in tier_a_rows if r["real_exposure_peril"] == "medical_device_recall")},
    ],
    "rows": all_rows,
}

out_path = REPO + r"\clash-report-2027\synthetic_bordereau_2027.json"
with open(out_path, "w", encoding="utf-8") as f:
    json.dump(output, f, ensure_ascii=False, separators=(",", ":"))

print(f"Wrote {out_path}")
print(f"Total rows: {len(all_rows)} (Tier A {len(tier_a_rows)} / Tier B {len(tier_b_rows)})")
