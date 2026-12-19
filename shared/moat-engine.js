/* Nubuye -- shared query engine for the Underwriter Console and the
   PFAS Exposure X-Ray. Single source of truth for the actual threat-
   assessment logic, mirroring underwriter-dashboard/app.py, so the two
   tools can never silently drift into different answers for the same
   NAICS/state. Loads moat_export.json (a static snapshot of the real
   precedent_moat.db, exported via export_moat_data.py) once, then queries
   it entirely client-side. */

const MoatEngine = (() => {
  const US_BORDERS = {
    AL:["FL","GA","MS","TN"],AZ:["CA","NV","NM","UT"],AR:["LA","MS","MO","OK","TN","TX"],CA:["AZ","NV","OR"],
    CO:["AZ","KS","NE","NM","OK","UT","WY"],CT:["MA","NY","RI"],DE:["MD","NJ","PA"],FL:["AL","GA"],GA:["AL","FL","NC","SC","TN"],
    ID:["MT","NV","OR","UT","WA","WY"],IL:["IN","IA","KY","MO","WI"],IN:["IL","KY","MI","OH"],IA:["IL","MN","MO","NE","SD","WI"],
    KS:["CO","MO","NE","OK"],KY:["IL","IN","MO","OH","TN","VA","WV"],LA:["AR","MS","TX"],ME:["NH"],MD:["DE","PA","VA","WV"],
    MA:["CT","NH","NY","RI","VT"],MI:["IN","OH","WI"],MN:["IA","ND","SD","WI"],MS:["AL","AR","LA","TN"],
    MO:["AR","IL","IA","KS","KY","NE","OK","TN"],MT:["ID","ND","SD","WY"],NE:["CO","IA","KS","MO","SD","WY"],
    NV:["AZ","CA","ID","OR","UT"],NH:["ME","MA","VT"],NJ:["DE","NY","PA"],NM:["AZ","CO","OK","TX","UT"],
    NY:["CT","MA","NJ","PA","VT"],NC:["GA","SC","TN","VA"],ND:["MN","MT","SD"],OH:["IN","KY","MI","PA","WV"],
    OK:["AR","CO","KS","MO","NM","TX"],OR:["CA","ID","NV","WA"],PA:["DE","MD","NJ","NY","OH","WV"],RI:["CT","MA"],
    SC:["GA","NC"],SD:["IA","MN","MT","NE","ND","WY"],TN:["AL","AR","GA","KY","MS","MO","NC","VA"],
    TX:["AR","LA","NM","OK"],UT:["AZ","CO","ID","NV","NM","WY"],VT:["MA","NH","NY"],VA:["KY","MD","NC","TN","WV"],
    WA:["ID","OR"],WV:["KY","MD","OH","PA","VA"],WI:["IL","IA","MI","MN"],WY:["CO","ID","MT","NE","SD","UT"],
    AK:[],HI:[],DC:["MD","VA"],
  };
  const STATE_NAMES = {AL:"Alabama",AK:"Alaska",AZ:"Arizona",AR:"Arkansas",CA:"California",CO:"Colorado",CT:"Connecticut",DE:"Delaware",DC:"D.C.",FL:"Florida",GA:"Georgia",HI:"Hawaii",ID:"Idaho",IL:"Illinois",IN:"Indiana",IA:"Iowa",KS:"Kansas",KY:"Kentucky",LA:"Louisiana",ME:"Maine",MD:"Maryland",MA:"Massachusetts",MI:"Michigan",MN:"Minnesota",MS:"Mississippi",MO:"Missouri",MT:"Montana",NE:"Nebraska",NV:"Nevada",NH:"New Hampshire",NJ:"New Jersey",NM:"New Mexico",NY:"New York",NC:"North Carolina",ND:"North Dakota",OH:"Ohio",OK:"Oklahoma",OR:"Oregon",PA:"Pennsylvania",RI:"Rhode Island",SC:"South Carolina",SD:"South Dakota",TN:"Tennessee",TX:"Texas",UT:"Utah",VT:"Vermont",VA:"Virginia",WA:"Washington",WV:"West Virginia",WI:"Wisconsin",WY:"Wyoming"};

  let DB = null;

  function normalizeForMatch(s) { return String(s).toUpperCase().replace(/[^A-Z0-9]/g, ""); }

  function getDefendantsForNaics(naics) {
    const names = new Set();
    for (const r of DB.severity_anchors) if (r.naics_code === naics) names.add(r.company_name);
    return [...names];
  }

  function queryPlaintiffRadar(defendants) {
    if (!defendants.length) return [];
    const tokens = defendants.map(d => normalizeForMatch(d.split(" ")[0]));
    return DB.plaintiff_network.filter(r => tokens.some(t => normalizeForMatch(r.defendant).includes(t)));
  }

  // Legislative tracks are kept separate by `category` -- firefighter
  // presumption laws and PFAS regulation bills are two different litigation
  // tracks this project deliberately does not conflate.
  function queryLegislativeContagion(state) {
    const neighbors = US_BORDERS[state] || [];
    const byCategory = {};
    for (const row of DB.legislative_timeline) {
      const cat = row.category || "uncategorized";
      if (row.state === state) {
        (byCategory[cat] = byCategory[cat] || { own: [], neighbor: [] }).own.push(row);
      } else if (neighbors.includes(row.state)) {
        (byCategory[cat] = byCategory[cat] || { own: [], neighbor: [] }).neighbor.push(row);
      }
    }
    return { byCategory, neighbors };
  }

  function querySeverityAnchor(naics) {
    return DB.severity_anchors.filter(r => r.naics_code === naics);
  }

  function parseDollarToMillions(raw) {
    const m = /\$\s?([\d,.]+)\s?(million|billion)?/i.exec(raw);
    if (!m) return null;
    const amount = parseFloat(m[1].replace(/,/g, ""));
    const unit = (m[2] || "").toLowerCase();
    return unit === "billion" ? amount * 1000 : amount;
  }

  // naicsIsRelevant -- found live via the X-Ray's own test data: an
  // unrelated account (a bakery) was coming back AMBER purely because its
  // STATE had some unrelated bill on record, with zero check that the
  // account's own NAICS has anything to do with PFAS/presumption litigation
  // at all. query_legislative_contagion is intentionally state-only (a law
  // is a jurisdiction fact), but letting that alone drive the threat level
  // for an industry with no plausible exposure path is exactly the kind of
  // false-elevated signal this project's hard rules exist to prevent. Gate
  // the legislative signal's effect on the VERDICT (not its visibility --
  // the Legislative Contagion panel itself still shows real data honestly)
  // on the account's NAICS being a known Tier-1 defendant/manufacturer OR a
  // curated Tier-2 downstream-adjacent industry.
  //
  // Second, more subtle version of the same bug, also found live: a carpet
  // mill (a real PFAS-regulation downstream target) was still getting
  // elevated by a FIREFIGHTER_PRESUMPTION bill hit on its state -- but
  // firefighter presumption laws are workers'-comp law for public fire
  // departments/municipalities, a completely different insured category
  // than any NAICS this project curates. Every NAICS-based commercial
  // account in this engine's current scope is only ever plausibly exposed
  // to the pfas_regulation track, never firefighter_presumption -- so only
  // that category counts toward the verdict, even once naicsIsRelevant.
  const LEGISLATIVE_CATEGORIES_RELEVANT_TO_NAICS = ["pfas_regulation"];
  const RISK_CATEGORY_LABELS = { pfas: "PFAS/chemical", talc: "talc litigation" };

  // Signal Value Score (2026-12-20) -- "weigh the value of the data, don't
  // just gather it." This invents no new classification and runs no new
  // model: it is the real, already-published per-category verdict from
  // this project's own 6-category momentum backtest (see /methodology/'s
  // "Case 1 of 6" through "Case 6 of 6"), surfaced at the point a live
  // momentum score actually renders instead of staying buried in a
  // separate whitepaper page. Every detail string below is a restatement
  // of what /methodology/ already discloses, not a new claim -- tier is
  // "green" only for the 2 of 6 cases with a real, clean pre-formation
  // lead time; "amber" for a real but noisy/diverged result; "red" for a
  // real backtest miss (no pre-formation lead at all); a category absent
  // from this table has never been run through the backtest and says so,
  // rather than defaulting to any tier.
  const SIGNAL_BACKTEST_VALUE = {
    pfas: { tier: "green", label: "Backtested: real lead time", detail: "Crossed threshold ~1yr before AFFF MDL-2873 (2018) and ~6yr before 3M's $10.3B settlement (2023).", sourceCompare: "Science led disclosure here: PubMed crossed 2017, real SEC \"AFFF litigation\" 10-K/8-K mentions only start 2018." },
    talc: { tier: "amber", label: "Backtested: diverged (disclosed miss)", detail: "Momentum score declined 2019\u2192today while real settlement magnitude kept rising ($2B\u2192$9B) -- shown as-is, not smoothed.", sourceCompare: "Opposite direction from PFAS: real SEC \"talcum powder litigation\" mentions start 2017, a year before PubMed crossed (2018)." },
    social_media_mental_health: { tier: "green", label: "Backtested: real lead time", detail: "Above threshold at every as-of-year this backtest covers, at least 7yr before MDL-3047 formed (Oct 2022)." },
    hair_relaxer: { tier: "amber", label: "Backtested: noisy result", detail: "Score spiked to 100 (2015), fell to 27.8 (2016-18), re-crossed in 2020, stayed elevated through MDL-3060's 2023 formation -- real but not clean." },
    glyphosate: { tier: "red", label: "Backtested: no pre-formation lead", detail: "As-of-2015 score (62.6) was still below threshold; first crossing (2016) is the same year MDL-2741 formed -- this backtest shows no real lead time on glyphosate." },
    opioid: { tier: "red", label: "Backtested: signal lagged, not led", detail: "Checked against its real MDL-2804 formation milestone, the real backtest shows this score followed the litigation rather than preceding it.", sourceCompare: "But real SEC \"opioid litigation\" mentions start 2016 -- 2yr before PubMed crossed and ~1yr before the real MDL formed. SEC disclosure alone would have caught this where PubMed-only momentum missed it." },
  };
  function getSignalBacktestValue(riskCategory) {
    return SIGNAL_BACKTEST_VALUE[riskCategory] || { tier: "gray", label: "Not yet backtested", detail: "This category has not been run through this project's own 6-category momentum backtest against a real litigation-formation milestone -- its live momentum score carries no disclosed lead-time track record yet." };
  }

  // Historical Severity Benchmark (2026-12-18) -- client-side parity with
  // the backend's historical_severity_benchmark.py, reusing the SAME
  // parseDollarToMillions() above on the SAME severity_anchors rows, so
  // this never silently computes a different percentile than the API
  // does for the same risk_category. See that Python module's own
  // docstring for why this is a real percentile spread of ACTUAL
  // disclosed SEC 10-K/8-K figures -- a scale comparison, never a fitted
  // loss-severity curve or a probability estimate -- and why only 'pfas'
  // and 'talc' have real data today.
  function percentileOf(sortedValues, pct) {
    if (sortedValues.length === 1) return sortedValues[0];
    const k = (sortedValues.length - 1) * pct;
    const f = Math.floor(k);
    const c = Math.min(f + 1, sortedValues.length - 1);
    if (f === c) return sortedValues[f];
    return sortedValues[f] + (sortedValues[c] - sortedValues[f]) * (k - f);
  }

  function getHistoricalSeverityBenchmark(riskCategory, comparisonUsdMillions) {
    const rows = (DB.severity_anchors || []).filter(r => r.risk_category === riskCategory);
    if (!rows.length) {
      return {
        found: false, riskCategory,
        reason: `No historical disclosure data exists for risk_category='${riskCategory}' yet -- severity_anchors currently only has real data for ${Object.keys(RISK_CATEGORY_LABELS).sort()}. Nothing is estimated or guessed for any other category.`,
      };
    }
    const parsed = rows
      .map(r => ({ valueUsdMillions: parseDollarToMillions(r.dollar_amount), ...r }))
      .filter(p => p.valueUsdMillions !== null);
    if (!parsed.length) {
      return { found: false, riskCategory, reason: "Rows exist for this category but none had a dollar_amount this parser could read." };
    }
    const values = parsed.map(p => p.valueUsdMillions).sort((a, b) => a - b);
    const percentiles = {
      min: values[0],
      p25: percentileOf(values, 0.25),
      median: percentileOf(values, 0.5),
      p75: percentileOf(values, 0.75),
      max: values[values.length - 1],
    };
    const minRow = parsed.find(p => p.valueUsdMillions === values[0]);
    const maxRow = parsed.find(p => p.valueUsdMillions === values[values.length - 1]);
    const result = {
      found: true, riskCategory,
      categoryLabel: RISK_CATEGORY_LABELS[riskCategory] || riskCategory,
      nAnchorsTotal: rows.length, nParseable: parsed.length,
      percentilesUsdMillions: percentiles,
      minSource: { companyName: minRow.company_name, dollarAmount: minRow.dollar_amount, liabilityTerm: minRow.liability_term, sourceUrl: minRow.source_url },
      maxSource: { companyName: maxRow.company_name, dollarAmount: maxRow.dollar_amount, liabilityTerm: maxRow.liability_term, sourceUrl: maxRow.source_url },
      note: "This is a real spread of ACTUAL disclosed SEC 10-K/8-K dollar figures for this peril category -- not a fitted loss-severity curve, not an OEP/AEP distribution, and not a probability estimate. These are corporate-wide aggregate liabilities across different companies at very different scales, not per-claim severities for any one binder. Use this only as a scale reference (is my binder's flagged exposure inside or outside the real range other companies have disclosed), never as a predicted loss.",
    };
    if (comparisonUsdMillions !== undefined && comparisonUsdMillions !== null) {
      let position;
      if (comparisonUsdMillions < percentiles.min) position = "below the full historical range";
      else if (comparisonUsdMillions > percentiles.max) position = "above the full historical range";
      else if (comparisonUsdMillions <= percentiles.median) position = "in the lower half of the historical range";
      else position = "in the upper half of the historical range";
      result.comparison = {
        comparisonUsdMillions, position,
        note: "A scale comparison only -- where your own figure sits relative to REAL disclosed amounts for this peril, not a statement about how likely any particular outcome is.",
      };
    }
    return result;
  }

  function computeThreatLevel(plaintiffRows, legResult, severityRows, naicsIsRelevant) {
    const hasPlaintiff = plaintiffRows.length > 0;
    const hasLegislative = naicsIsRelevant && Object.keys(legResult.byCategory)
      .some(cat => LEGISLATIVE_CATEGORIES_RELEVANT_TO_NAICS.includes(cat));
    const severityValues = severityRows.map(r => parseDollarToMillions(r.dollar_amount)).filter(v => v !== null);
    const maxSeverity = severityValues.length ? Math.max(...severityValues) : null;
    // Which category actually drove the max severity figure -- so the RED
    // recommendation never says "PFAS exclusion" for a talc finding or vice
    // versa. Found live while adding talc as a second category: the
    // recommendation text was hardcoded to "PFAS/chemical exclusion"
    // regardless of which category's data actually triggered it.
    const maxRow = severityRows.find(r => parseDollarToMillions(r.dollar_amount) === maxSeverity);
    const categoryLabel = RISK_CATEGORY_LABELS[maxRow && maxRow.risk_category] || "this category's";

    if (!hasPlaintiff && !hasLegislative && maxSeverity === null) {
      return { color: "gray", label: "INSUFFICIENT DATA",
        rec: "No plaintiff, legislative, or severity signal has been collected for this NAICS/state combination yet. This is not a clean bill of health — it means nothing has been found yet, not that nothing exists. Route to manual underwriting review; do not treat the absence of a flag as the presence of safety." };
    }
    if (maxSeverity !== null && maxSeverity >= 1000 && (hasPlaintiff || hasLegislative)) {
      return { color: "red", label: "HIGH THREAT",
        rec: `Recommend: attach an absolute ${categoryLabel} exclusion endorsement. Refer to the exposure team for a portfolio accumulation check given an active policy-trigger signal and a severity anchor above $1B.` };
    }
    if (maxSeverity !== null || hasPlaintiff || hasLegislative) {
      return { color: "amber", label: "ELEVATED — REVIEW",
        rec: "Recommend: flag for underwriter review. Consider a sublimit, monitoring endorsement, or additional loss-cost loading pending next renewal cycle rather than a full exclusion." };
    }
    return { color: "amber", label: "LOW SIGNAL (data-backed)",
      rec: "No material signal found despite data being present for this query. Standard terms." };
  }

  function getFilingVelocity(defendants) {
    if (!defendants.length) return { velocity: null, count: 0, span: 0 };
    const tokens = defendants.map(d => normalizeForMatch(d.split(" ")[0]));
    const rows = DB.plaintiff_network.filter(r => r.date_filed && tokens.some(t => normalizeForMatch(r.defendant).includes(t)));
    const seen = new Set(); const uniqueRows = [];
    for (const r of rows) { const k = r.docket_id + "|" + r.date_filed; if (!seen.has(k)) { seen.add(k); uniqueRows.push(r); } }
    if (uniqueRows.length < 2) return { velocity: null, count: uniqueRows.length, span: 0 };
    const dates = uniqueRows.map(r => new Date(r.date_filed)).sort((a, b) => a - b);
    const spanMonths = Math.max((dates[dates.length - 1] - dates[0]) / (1000 * 60 * 60 * 24 * 30.44), 1.0);
    return { velocity: uniqueRows.length / spanMonths, count: uniqueRows.length, span: spanMonths };
  }

  // EPA TRI facility-level PFAS reports -- real, EPA-standardized parent-
  // company names (facility_pfas_reports.company_name uses the exact same
  // strings as severity_anchors.company_name, matched at load time in
  // epa_tri_pipeline.py), so this is a direct equality match, not a fuzzy
  // substring one.
  function getFacilityReports(defendants) {
    if (!defendants.length) return [];
    return (DB.facility_pfas_reports || []).filter(r => defendants.includes(r.company_name));
  }

  function getDownstreamAdjacency(naics) {
    return (DB.downstream_adjacency || {})[naics] || [];
  }

  // Entity Traversal / veil-piercing -- ported from
  // entity_traversal_pipeline.py's detect_veil_piercing(). For every docket,
  // flag it when BOTH a known subsidiary AND its parent company appear as
  // defendants in that same docket -- that co-occurrence is the real signal
  // a complaint reached past the subsidiary up to the parent's much larger
  // corporate insurance tower, not just a naming coincidence. Scoped to the
  // CURRENT account's own defendants (parents it's actually exposed to),
  // not run globally, so the console only ever shows a signal relevant to
  // the NAICS being assessed.
  function detectVeilPiercing(defendants) {
    if (!defendants.length) return [];
    const defTokens = defendants.map(d => normalizeForMatch(d));
    const subsidiaryRows = (DB.corporate_subsidiaries || []).filter(
      s => defTokens.some(t => t.includes(normalizeForMatch(s.parent_company)) || normalizeForMatch(s.parent_company).includes(t))
    );
    if (!subsidiaryRows.length) return [];

    const docketDefendants = {};
    for (const r of DB.plaintiff_network) {
      const key = r.docket_id;
      (docketDefendants[key] = docketDefendants[key] || new Set()).add(normalizeForMatch(r.defendant));
    }

    const flags = [];
    for (const { parent_company, subsidiary_name } of subsidiaryRows) {
      const p = normalizeForMatch(parent_company);
      const s = normalizeForMatch(subsidiary_name);
      for (const [docketId, defs] of Object.entries(docketDefendants)) {
        const parentHit = [...defs].some(d => d.includes(p) || p.includes(d));
        const subHit = [...defs].some(d => d.includes(s) || s.includes(d));
        if (parentHit && subHit) {
          const sampleRow = DB.plaintiff_network.find(r => r.docket_id === docketId);
          flags.push({ docketId, parent: parent_company, subsidiary: subsidiary_name, caseName: sampleRow && sampleRow.case_name, sourceUrl: sampleRow && sampleRow.source_url });
        }
      }
    }
    return flags;
  }

  function isDownstreamTarget(naics) {
    const adj = DB.downstream_adjacency || {};
    return Object.values(adj).some(list => list.some(a => a.naics === naics));
  }

  // Defense & Cost Containment (DCC) proxy -- checked live whether any of
  // the 5 curated companies' real 10-Ks disclose a standalone defense/legal
  // cost figure for PFAS litigation (a dedicated pipeline, dcc_cost_
  // pipeline.py, searched all 5): zero clean hits. Companies bundle legal
  // fees into aggregate settlement charges, never break them out. Rather
  // than invent a plausible-sounding range (the exact mistake a pasted
  // strategy doc made, quoting an uncited "$350k-$1.2M per co-defendant"
  // figure), this uses the one real, sourced number found: RAND's 2005
  // asbestos-litigation study (RAND MG162, data through 2002) found 31
  // cents of every dollar spent on that litigation went to defense costs.
  // This is a DIFFERENT, OLDER mass tort, not a PFAS-specific disclosure --
  // used here only as an order-of-magnitude historical analog, exactly the
  // same "not an actuarial estimate" framing Zero-Day IBNR already uses.
  const DCC_ASBESTOS_ANALOG_RATIO = 0.31;

  function getDccProxy(maxSeverity) {
    if (maxSeverity === null) return null;
    return maxSeverity * DCC_ASBESTOS_ANALOG_RATIO;
  }

  // Entity Resolution Crosswalk -- search any name against the real,
  // SEC-Exhibit-21-sourced corporate_subsidiaries table and surface its
  // parent's own real severity anchor, so a search for a benign-sounding
  // subsidiary ("Tyco Fire Products") surfaces its parent's $7.7B PFAS
  // liability instead of coming back empty. Honestly scoped: this only
  // covers subsidiaries of companies whose Exhibit 21 has actually been
  // pulled (3M, Johnson Controls as of this build) -- NOT a general
  // web-scale company crosswalk. A broader version pitched alongside this
  // (cross-referencing EPA's Chemical Data Reporting and 50 states' business
  // registries) was checked and rejected: CDR manufacturer identity is
  // routinely withheld as confidential business information per EPA's own
  // CDR documentation, and bulk state-registry scraping across 50
  // non-uniform systems is a real infrastructure project, not a feature --
  // see precedent_project_archive.md for the full feasibility note.
  function searchEntity(query) {
    const q = normalizeForMatch(query);
    if (!q) return [];
    const subs = (DB.corporate_subsidiaries || []).filter(
      s => normalizeForMatch(s.subsidiary_name).includes(q) || normalizeForMatch(s.parent_company).includes(q)
    );
    const seen = new Set();
    const results = [];
    for (const s of subs) {
      const key = s.parent_company + "|" + s.subsidiary_name;
      if (seen.has(key)) continue;
      seen.add(key);
      const parentSeverity = (DB.severity_anchors || []).filter(r => r.company_name === s.parent_company);
      const values = parentSeverity.map(r => parseDollarToMillions(r.dollar_amount)).filter(v => v !== null);
      const maxSeverity = values.length ? Math.max(...values) : null;
      results.push({ subsidiary: s.subsidiary_name, parent: s.parent_company, maxSeverityMillions: maxSeverity, severityRows: parentSeverity });
    }
    return results;
  }

  function getCrosswalkCoverage() {
    return [...new Set((DB.corporate_subsidiaries || []).map(s => s.parent_company))];
  }

  // Submission DOCUMENT scanner -- the "ImageFast for Nubuye" move,
  // researched directly from how real Lloyd's Lab alumni succeeded: each
  // one replaced a manual human-verification step with an automated one
  // that reads a REAL primary document (a contract, a sensor reading),
  // not a public administrative record everyone already has API access
  // to. checkSubmission() above matches a company NAME against public
  // filings; this instead reads the actual text of a submitted contract,
  // SOV, or policy schedule and flags real risk-category language in it
  // directly -- a signal nobody else creates, because it requires
  // actually reading THIS underwriter's own document.
  //
  // Deliberately rule-based (same sentence-level keyword-matching
  // discipline as every pipeline in this project), not an LLM call --
  // no API key is assumed available, and this project's own standing
  // rule is to never claim an extraction capability that hasn't been
  // run and checked. Runs entirely in the browser -- the real privacy
  // story matters MORE here than for the X-Ray, since a submission
  // document is the underwriter's own confidential text, not a public
  // bordereau row.
  const DOCUMENT_SCAN_CATEGORIES = {
    pfas: { label: "PFAS / AFFF", keywords: ["PFAS", "AFFF", "per- and polyfluoroalkyl", "forever chemical", "perfluoro"] },
    talc: { label: "Talc", keywords: ["talc", "talcum"] },
    ai_agent_liability: { label: "AI-agent liability", keywords: ["AI agent", "autonomous agent", "agentic AI", "artificial intelligence agent", "automated decision", "AI-driven decision"] },
    climate_litigation: { label: "Climate-attribution litigation", keywords: ["climate change", "greenhouse gas", "carbon emissions", "climate-related"] },
    glp1_weight_loss: { label: "GLP-1 weight-loss drugs", keywords: ["GLP-1", "semaglutide", "Ozempic", "Wegovy", "tirzepatide", "Mounjaro"] },
    paraquat: { label: "Paraquat", keywords: ["paraquat"] },
    cpap: { label: "Philips CPAP", keywords: ["CPAP", "PE-PUR", "polyester-based polyurethane"] },
    earplugs: { label: "Combat Arms earplugs", keywords: ["combat arms earplug", "dual-ended earplug", "hearing protection device"] },
    opioid: { label: "Opioid", keywords: ["opioid", "opiate"] },
    insulin_pbm: { label: "Insulin / PBM pricing", keywords: ["insulin pricing", "pharmacy benefit manager", "PBM rebate"] },
    hair_relaxer: { label: "Hair relaxer chemicals", keywords: ["hair relaxer", "chemical relaxer", "hair straightener"] },
    social_media_mental_health: { label: "Social media / mental health", keywords: ["social media", "algorithmic feed", "addictive design", "adolescent mental health"] },
    glyphosate: { label: "Glyphosate / Roundup", keywords: ["glyphosate", "roundup"] },
    turnout_gear: { label: "Turnout gear", keywords: ["turnout gear", "firefighter protective equipment"] },
    // 2026-12-18: promoted from the Emergence Signal single-query
    // watchlist (see microplastics_emergence.json etc.) into the main
    // bordereau scanner. Honest limit, same as every category above that
    // lacks its own plaintiff_network/severity_anchors rows: there is no
    // company-level litigation dataset for these 4 yet, so a match here
    // comes ONLY from the insured's own Risk Description text, never from
    // a company-name match -- DB.emergence_signal has no row for these 4
    // (confirmed: only pfas/talc/turnout_gear are in it), so jpmlScale and
    // emergenceMomentum below will be null for them, same as any other
    // category with no backtest data on file. That gap is real and
    // disclosed, not hidden.
    microplastics: { label: "Microplastics", keywords: ["microplastic", "microplastics", "nanoplastic", "plastic particle contamination"] },
    ultra_processed_foods: { label: "Ultra-processed foods", keywords: ["ultra-processed food", "ultra processed food", "ultra-processed", "processed food addiction"] },
    biometric_privacy: { label: "Biometric privacy (BIPA)", keywords: ["biometric identifier", "biometric data", "BIPA", "facial recognition", "fingerprint scan", "voiceprint"] },
    ai_chatbot_harm: { label: "AI chatbot / companion-AI harm", keywords: ["companion ai", "ai chatbot", "companion chatbot", "ai companion app", "chatbot companion"] },
    // 2026-12-18: 3 brand-new categories, researched live this round (web
    // search, not assumed), added with the SAME honest limit as the 4
    // above -- real litigation exists, but there is no per-company
    // plaintiff_network/severity_anchors dataset built for any of them
    // yet, so each is keyword-match-only against Risk Description text.
    // Real, sourced context, not fabricated figures:
    //   nec_infant_formula: In re Abbott Labs Preterm Infant Nutrition
    //     Products Liability Litigation, MDL No. 3026 (N.D. Ill.).
    //     ~800-900 pending federal cases as of late 2026 (sources
    //     disagree on the exact count: 797-847); the first 3 federal
    //     bellwethers were defense wins (causation), but STATE court has
    //     produced large verdicts, incl. a $495M verdict against Abbott
    //     (Gill case, upheld on appeal) and a $70M Cook County verdict.
    //     Real defendants: Abbott Laboratories (Similac), Mead Johnson/
    //     Reckitt (Enfamil). Source: topclassactions.com, drugwatch.com,
    //     natlawreview.com (checked live 2026-12-18).
    //   ecigarette_vaping: Juul's mass tort wave is LARGELY SETTLED, not
    //     a growing/emerging risk -- settlements reported covering 8,500+
    //     personal injury cases, 1,400+ government-entity cases, and 32
    //     tribal cases (reported mid-2026, terms undisclosed). Included
    //     here as a closed/closing-stage category (same idea as this
    //     project's own settlement-stage classification for opioid/talc),
    //     not as a frontier risk. Source: AP/local-affiliate wire copy,
    //     Minnesota and Alaska AG settlement releases (checked live
    //     2026-12-18).
    //   lithium_battery_fire: genuinely early-stage, NOT yet consolidated
    //     into an MDL -- individual suits only so far (e.g. a Rad Power
    //     Bikes wrongful-death suit, May 2026; an Amazon/Bigniu e-bike
    //     battery suit, FL, June 2026; an insurer subrogation suit
    //     against an e-bike maker and Amazon over a $1.6M fire, NJ, June
    //     2026), alongside real CPSC recalls (Ridstar, ~24,000-unit VIVI
    //     recall). The most genuinely "frontier" of these 3, and the
    //     closest fit to Lloyd's own casualty/product-liability interest.
    //     Source: bicycleretailer.com, aboutlawsuits.com, CPSC recall
    //     notices (checked live 2026-12-18).
    nec_infant_formula: { label: "Infant Formula (NEC)", keywords: ["necrotizing enterocolitis", "preterm infant formula", "infant formula", "nec lawsuit"] },
    ecigarette_vaping: { label: "E-Cigarette / Vaping", keywords: ["e-cigarette", "electronic cigarette", "vaping", "vape pod", "nicotine vapor"] },
    lithium_battery_fire: { label: "Lithium-Ion Battery Fire", keywords: ["lithium-ion battery", "lithium ion battery", "thermal runaway", "e-bike battery", "battery fire"] },
    // 2026-12-18, round 2: 2 more categories, checked directly against
    // the JPML's OWN live PDFs (Pending_MDL_Dockets_By_MDL_Number and
    // Pending_MDL_Dockets_By_District, both "As of December 1, 2026",
    // fetched from jpml.uscourts.gov and parsed locally with pdfplumber
    // -- not a secondary source, not assumed):
    //   suboxone_dental: REAL, confirmed MDL-3092, "In re: Suboxone
    //     (Buprenorphine/Naloxone) Film Products Liability Litigation,"
    //     N.D. Ohio, Judge J. Philip Calabrese, case 1:24-md-3092. The
    //     JPML's own by-district report lists two action-count figures
    //     for it (2,016 / 2,129 as of 2026-12-01) -- disclosed as-is,
    //     not resolved into one number, since the report doesn't itself
    //     label which column is which. Real defendants per secondary
    //     reporting: Indivior Inc. and Aquestive Therapeutics (Indivior
    //     PLC and Reckitt Benckiser entities were dismissed without
    //     prejudice in Sept 2024). This is already a large, growing MDL
    //     (thousands of actions) -- NOT a frontier example, closer to
    //     opioid/talc maturity. Included for real coverage, not staged
    //     as "before it's in claims data."
    //   silica_engineered_stone: checked and NOT found in either JPML
    //     PDF -- zero SILICA/SILICOSIS/STONE matches in the full text of
    //     both reports, confirming no federal MDL exists yet for
    //     engineered-stone/artificial-stone silicosis as of 2026-12-01.
    //     This is the real "before it's in claims data" profile Lloyd's
    //     Lab names as its own example: real state-court verdicts already
    //     exist (a $52M+ Los Angeles jury verdict, Aug 2024; a Colorado
    //     trial finding Cambria ~30% at fault, ~$5M), real named
    //     defendants (Caesarstone USA, Cambria Company, Architectural
    //     Surfaces Group, Dal-Tile, LX Hausys US units), and insurers are
    //     already filing declaratory-judgment actions over coverage --
    //     but zero federal MDL actions yet. A secondary-source case-count
    //     figure ("~500 cases, 25 deaths") was explicitly flagged by that
    //     source itself as plaintiff-side and unverified, so it is
    //     deliberately NOT used here. Source: bloomberglaw.com/bgov.com
    //     reporting (checked live 2026-12-18); JPML PDFs (checked live
    //     2026-12-18, direct text extraction, not a secondary claim).
    suboxone_dental: { label: "Suboxone Dental Injury", keywords: ["suboxone", "buprenorphine film", "suboxone film", "buprenorphine/naloxone film"] },
    silica_engineered_stone: { label: "Engineered Stone Silicosis", keywords: ["engineered stone", "artificial stone", "quartz countertop", "silicosis", "respirable crystalline silica"] },
  };
  // Contract-specific liability language -- deliberately different from
  // the 10-K-style ("charge", "reserve", "settlement") list used
  // elsewhere, since a submission document is a CONTRACT, not a
  // financial filing. A category keyword alone (e.g. "talc" appearing in
  // an ingredient list) isn't actionable; paired with contract language
  // like "indemnify" or "exclusion," it is.
  const CONTRACT_LIABILITY_TERMS = ["indemnif", "hold harmless", "exclusion", "exclude", "warrant", "represents and warrants", "limitation of liability", "defend", "liability", "indemnitee"];
  const DOC_SENTENCE_SPLIT_RE = /(?<=[.!?])\s+(?=[A-Z])/;

  function scanSubmissionDocument(text) {
    const sentences = String(text || "").split(DOC_SENTENCE_SPLIT_RE);
    const findingsByCategory = {};

    for (const sentence of sentences) {
      const lower = sentence.toLowerCase();
      for (const [key, cat] of Object.entries(DOCUMENT_SCAN_CATEGORIES)) {
        const matchedKeyword = cat.keywords.find(kw => lower.includes(kw.toLowerCase()));
        if (!matchedKeyword) continue;
        const hasContractTerm = CONTRACT_LIABILITY_TERMS.some(term => lower.includes(term));
        (findingsByCategory[key] = findingsByCategory[key] || []).push({
          sentence: sentence.trim().slice(0, 300),
          matchedKeyword, highRelevance: hasContractTerm,
        });
      }
    }

    const results = Object.entries(findingsByCategory).map(([key, hits]) => {
      const stage = getSettlementStage(key);
      const jpml = getJpmlStats(key);
      const emergence = (DB.emergence_signal || []).find(e => e.risk_category === key);
      return {
        category: key,
        label: DOCUMENT_SCAN_CATEGORIES[key].label,
        hits,
        highRelevanceCount: hits.filter(h => h.highRelevance).length,
        realContext: {
          jpmlScale: jpml.length ? jpml[0] : null,
          settlementStage: stage || null,
          emergenceMomentum: emergence ? emergence.momentum_score : null,
        },
      };
    });

    return {
      totalCategories: results.length,
      flagged: results.length > 0,
      results: results.sort((a, b) => b.highRelevanceCount - a.highRelevanceCount),
      note: "Rule-based sentence-level keyword matching (same discipline as every other pipeline in this project), not an LLM read -- a differently-worded clause may not match. Runs entirely in this browser; the document text is never sent anywhere.",
    };
  }

  // Submission-intake auto-check -- "drop this into your submission-intake
  // or underwriting workflow, and every new account gets auto-checked
  // against real litigation/regulatory signal with zero manual step."
  // Mirrors check_submission() in api-backend/main.py exactly (same "two
  // implementations, one data source" discipline used everywhere else in
  // this project) so the client-side demo here and the real API give
  // byte-equivalent results for the same name. Company-name lookup, not
  // NAICS -- works for a software/AI company exactly as it does for a
  // chemical manufacturer, which is the whole point of adding it for the
  // ai_agent_liability category.
  const SUBMISSION_CHECK_MIN_QUERY_LEN = 3;

  function checkSubmission(companyName) {
    const q = normalizeForMatch(companyName);
    if (q.length < SUBMISSION_CHECK_MIN_QUERY_LEN) {
      return {
        companyName, flagged: false, totalRealMatches: 0, findings: [],
        note: `Name too short to check reliably (${q.length} significant characters) -- provide a fuller legal name.`,
      };
    }
    const findings = [];

    for (const c of (DB.ai_agent_liability_cases || [])) {
      for (const role of ["plaintiff", "defendant"]) {
        const name = c[role] || "";
        if (name && normalizeForMatch(name).includes(q)) {
          findings.push({
            source: "ai_agent_liability_cases", evidenceTier: "REPORTED", role,
            caseName: c.case_name, court: c.court, courtType: c.court_type,
            date: c.date, summary: c.outcome_summary,
          });
        }
      }
    }
    for (const r of (DB.sec_10k_risk_factor_matches || [])) {
      if (normalizeForMatch(r.company_name || "").includes(q)) {
        findings.push({
          source: "sec_10k_risk_factor_matches", evidenceTier: "VERIFIED",
          riskCategory: r.risk_category, phrase: r.phrase,
          filingDate: r.filing_date, sourceUrl: r.source_url,
        });
      }
    }
    for (const r of (DB.cyber_incident_filings || [])) {
      if (normalizeForMatch(r.company_name || "").includes(q)) {
        findings.push({ source: "cyber_incident_filings", evidenceTier: "VERIFIED", filingDate: r.filing_date, sourceUrl: r.source_url });
      }
    }
    for (const r of (DB.severity_anchors || [])) {
      if (normalizeForMatch(r.company_name || "").includes(q)) {
        findings.push({
          source: "severity_anchors", evidenceTier: "VERIFIED", riskCategory: r.risk_category,
          dollarAmount: r.dollar_amount, filingDate: r.filing_date, sourceUrl: r.source_url,
        });
      }
    }
    for (const r of (DB.plaintiff_network || [])) {
      if (normalizeForMatch(r.defendant || "").includes(q)) {
        findings.push({
          source: "plaintiff_network", evidenceTier: "VERIFIED", riskCategory: r.risk_category,
          caseName: r.case_name, plaintiffFirm: r.plaintiff_firm, sourceUrl: r.source_url,
        });
      }
    }
    for (const r of (DB.material_event_filings || [])) {
      if (normalizeForMatch(r.company_name || "").includes(q)) {
        findings.push({ source: "material_event_filings", evidenceTier: "VERIFIED", riskCategory: r.risk_category, filingDate: r.filing_date, sourceUrl: r.source_url });
      }
    }

    return {
      companyName, flagged: findings.length > 0, totalRealMatches: findings.length, findings,
      checkedSources: [
        "ai_agent_liability_cases (curated, REPORTED tier)",
        "sec_10k_risk_factor_matches (SEC EDGAR full-text search, all filers)",
        "cyber_incident_filings (SEC 8-K Item 1.05, all filers)",
        "severity_anchors (curated defendant 10-Ks)",
        "plaintiff_network (CourtListener-sourced dockets)",
        "material_event_filings (SEC 8-K, curated defendants)",
      ],
      note: "Zero matches means nothing was found under this exact name across these real sources -- NOT the same as 'cleared' or 'no risk.' Matching is substring-based on a normalized legal name; a materially different name, alias, or unlisted subsidiary will not match.",
    };
  }

  // Early-Lifecycle Casualty FNOL & Claim Watchlist Clash Triage -- the
  // Lloyd's Lab Cohort 17 build (see cpsc_defect_velocity_pipeline.py /
  // maude_defect_velocity_pipeline.py / nhtsa_odi_defect_velocity_pipeline.py
  // for exactly how each real cluster below was computed and verified
  // live, including each feed's disclosed limitations). A syndicate's own
  // routine, $N=1$ casualty claim -- just a product manufacturer + model --
  // gets cross-matched against defect_velocity_clusters: CPSC, openFDA
  // MAUDE, and NHTSA ODI. A match means this exact manufacturer+model is
  // ALSO sitting on a real, currently-tracked federal pre-litigation
  // complaint-velocity spike, months before a plaintiff firm would
  // aggregate it into a mass tort.
  // Same fix applied across every Nubuye product -- see
  // change_signal_memo_generator.py's module docstring (data-pipelines)
  // for the full reasoning: stop returning a flag a claims handler still
  // has to act on, and draft the actual FNOL triage note for the claim
  // file instead. Mirrors api-backend/main.py's
  // _generate_fnol_escalation_brief() exactly -- same source, two
  // implementations.
  function generateFnolEscalationBrief(result) {
    const now = new Date().toISOString().slice(0, 10);
    const mfr = result.manufacturer, model = result.modelOrIdentifier;
    let lines = [
      `# FNOL Escalation Brief -- ${mfr}${model ? " / " + model : ""}`,
      `**Generated:** ${now} (Claim Watchlist, draft -- requires human sign-off before filing)`,
      "",
      "## Summary",
    ];
    if (!result.flagged) {
      lines.push("No active federal complaint-velocity cluster was found under this exact manufacturer/model name. Routine handling is appropriate absent other red flags in the file. Note: zero matches means nothing was found under this exact name, not that the product has been cleared.");
      lines.push("");
      lines.push("*This brief is a draft produced by Claim Watchlist's real-time cross-match. A human claims handler should confirm before relying on it.*");
      return lines.join("\n");
    }
    const srcLabel = { cpsc: "CPSC", maude: "openFDA MAUDE", nhtsa_odi: "NHTSA ODI" };
    lines.push(`This manufacturer/model is sitting on ${result.matches.length} real, currently-tracked federal complaint-velocity cluster(s). Recommend escalating this claim beyond routine handling -- the pattern below is not a legal conclusion that this specific claim is part of it, but it is a real, active signal.`);
    lines.push("");
    lines.push("## Evidence");
    for (const m of result.matches) {
      lines.push(`- **${srcLabel[m.source] || m.source}**: ${m.countInWindow} report(s) in ${m.windowDays} days (lifetime: ${m.lifetimeCount ?? "n/a"}), most recent ${m.mostRecentDate}. [Source](${m.sourceUrl})`);
    }
    lines.push("");
    lines.push("## Recommended handling");
    lines.push("- Escalate to senior claims handler / SIU for review given the active federal signal");
    lines.push("- Flag this claim's reserve for review in light of the broader complaint-velocity pattern");
    lines.push("- Document the cited federal records in the claim file");
    lines.push("- Re-check this manufacturer/model at the next data refresh for new developments");
    lines.push("");
    lines.push(`*${result.note}*`);
    lines.push("*This brief is a draft produced by Claim Watchlist's real-time cross-match, not a legal or medical determination. A human claims handler must review and approve before any escalation is finalized.*");
    return lines.join("\n");
  }

  function checkClaimWatchlist(manufacturer, modelOrIdentifier) {
    const normMfr = normalizeForMatch(manufacturer);
    const normModel = modelOrIdentifier ? normalizeForMatch(modelOrIdentifier) : "";
    if (normMfr.length < SUBMISSION_CHECK_MIN_QUERY_LEN) {
      return {
        manufacturer, modelOrIdentifier, flagged: false, matches: [],
        note: "Manufacturer name too short to check reliably -- provide a fuller legal name.",
      };
    }
    const matches = [];
    for (const r of (DB.defect_velocity_clusters || [])) {
      const rowMfr = normalizeForMatch(r.manufacturer || "");
      const rowModel = normalizeForMatch(r.model_or_identifier || "");
      const mfrHit = normMfr && (rowMfr.includes(normMfr) || normMfr.includes(rowMfr));
      if (!mfrHit) continue;
      const modelHit = !normModel || rowModel.includes(normModel) || normModel.includes(rowModel);
      if (modelHit) {
        matches.push({
          source: r.source, manufacturer: r.manufacturer, modelOrIdentifier: r.model_or_identifier,
          countInWindow: r.count_in_window, windowDays: r.window_days, lifetimeCount: r.lifetime_count,
          mostRecentDate: r.most_recent_date, sourceUrl: r.source_url,
        });
      }
    }
    const cwResult = {
      manufacturer, modelOrIdentifier, flagged: matches.length > 0, matches,
      checkedSources: [
        "cpsc (SaferProducts.gov bulk incident export)",
        "maude (openFDA device adverse-event Death reports)",
        "nhtsa_odi (NHTSA complaint database, crash/injury/death-flagged)",
      ],
      note: "A match means this manufacturer+model is sitting on a real, currently-tracked federal complaint-velocity cluster -- not a legal conclusion that this specific claim is part of it. Zero matches means nothing was found under this exact name/model, not 'cleared.'",
    };
    cwResult.fnolEscalationBrief = generateFnolEscalationBrief(cwResult);
    return cwResult;
  }

  // "Settle-Before-the-Nuclear-Verdict" Claims Triage (2026-12-15 critique,
  // item #3) -- client-side port of api-backend's claims_triage.py.
  // Combines the real defect-velocity match above with a state match
  // against the REAL, already-tracked judicial_hellholes list (same data
  // venue-risk/ itself renders -- never a second, invented list) into one
  // FAST_TRACK_SETTLE_NOW / STANDARD_DEFENSE / INSUFFICIENT_INFO verdict.
  // Never recommends a settlement amount or admits liability -- a triage
  // queue position only, always reviewed by a human claims handler.
  function triageClaim(manufacturer, modelOrIdentifier, state) {
    const watchlistResult = checkClaimWatchlist(manufacturer, modelOrIdentifier);
    const defectFlagged = watchlistResult.flagged;
    const normState = (state || "").trim().toUpperCase();
    const hellholeMatches = normState
      ? (DB.judicial_hellholes || []).filter(h => (h.states || "").toUpperCase().split(/[,/]/).map(s => s.trim()).includes(normState))
      : [];
    const isHellholeVenue = hellholeMatches.length > 0;

    const reasons = [];
    if (defectFlagged) {
      reasons.push({ signal: "defect_velocity_match", detail: `${watchlistResult.matches.length} real CPSC/MAUDE/NHTSA defect-velocity cluster match(es) found for this manufacturer+model.` });
    }
    if (isHellholeVenue) {
      reasons.push({ signal: "high_litigation_venue", detail: `${state} matches ${hellholeMatches.length} real ATRA Judicial Hellholes entr${hellholeMatches.length === 1 ? "y" : "ies"} (e.g. "${hellholeMatches[0].jurisdiction}").` });
    }

    const tooShort = watchlistResult.note === "Manufacturer name too short to check reliably -- provide a fuller legal name.";
    let verdict;
    if (tooShort) verdict = "INSUFFICIENT_INFO";
    else if (defectFlagged && isHellholeVenue) verdict = "FAST_TRACK_SETTLE_NOW";
    else if (defectFlagged || isHellholeVenue) verdict = "STANDARD_DEFENSE";
    else verdict = "INSUFFICIENT_INFO";

    return {
      manufacturer, modelOrIdentifier, state, verdict, reasons, watchlistResult, hellholeMatches,
      note: "A triage queue position, not a settlement amount or an admission of liability -- always reviewed by a " +
            "human claims handler. FAST_TRACK_SETTLE_NOW means both a real defect-velocity signal AND a real " +
            "high-litigation-venue match are present together -- the specific combination this exists to surface " +
            "early, before an MDL forms and the claim's value multiplies.",
    };
  }

  // Plaintiff Firm Tracker -- a ranked, real view of which firms are filing
  // against which defendants, in which courts, across every docket this
  // project has actually pulled. Deliberately NOT called a "venue matrix":
  // checked live against the real plaintiff_network data before building
  // this, and as of this build every row resolves to just 3 distinct
  // dockets and effectively ONE real venue (the MDL 2873 leadership docket
  // sits with the national JPML; the other two member dockets are both in
  // "scd", D. South Carolina, where MDL 2873 is centralized) -- there is no
  // real cross-state venue-shopping signal in the data yet to show a
  // multi-jurisdiction matrix. Excludes PRO SE and UNKNOWN rows (no real
  // firm name) since this tracker is specifically about firm behavior.
  function getPlaintiffFirmTracker() {
    const byFirm = {};
    for (const r of DB.plaintiff_network) {
      if (/^PRO SE|^UNKNOWN/i.test(r.plaintiff_firm)) continue;
      const entry = byFirm[r.plaintiff_firm] || { firm: r.plaintiff_firm, defendants: new Set(), courts: new Set(), dockets: new Set(), caseNames: new Set() };
      entry.defendants.add(r.defendant);
      entry.courts.add(r.court);
      entry.dockets.add(r.docket_id);
      entry.caseNames.add(r.case_name);
      byFirm[r.plaintiff_firm] = entry;
    }
    const rows = Object.values(byFirm).map(f => ({
      firm: f.firm,
      defendantCount: f.defendants.size,
      defendants: [...f.defendants],
      courts: [...f.courts],
      docketCount: f.dockets.size,
      caseNames: [...f.caseNames],
    })).sort((a, b) => b.docketCount - a.docketCount || a.firm.localeCompare(b.firm));
    const distinctCourts = new Set(DB.plaintiff_network.map(r => r.court));
    const distinctDockets = new Set(DB.plaintiff_network.map(r => r.docket_id));
    // "United States Judicial Panel on Multidistrict Litigation" is the
    // national panel that assigns where an MDL sits, not a filing venue
    // itself -- excluded here so a real cross-state venue-shopping signal
    // isn't confused with the MDL-leadership docket's procedural label.
    const realVenues = new Set([...distinctCourts].filter(c => c !== "United States Judicial Panel on Multidistrict Litigation"));
    // Plaintiff-firm concentration -- a real, buildable signal from
    // research (precedent_project_archive.md item 78): legal trade press
    // documents that a small number of firms tend to lead MDL after MDL,
    // but no external study quantifies "how concentrated is normal" to
    // compare against. This computes OUR OWN real concentration (top
    // firm's and top-3 firms' share of all real, named-firm filing rows)
    // as an honest internal metric -- not benchmarked against an
    // external number that doesn't exist, just reported as what it is.
    const namedFirmRows = DB.plaintiff_network.filter(r => !/^PRO SE|^UNKNOWN/i.test(r.plaintiff_firm));
    const totalNamedRows = namedFirmRows.length;
    const byFirmRowCount = {};
    for (const r of namedFirmRows) byFirmRowCount[r.plaintiff_firm] = (byFirmRowCount[r.plaintiff_firm] || 0) + 1;
    const sortedCounts = Object.values(byFirmRowCount).sort((a, b) => b - a);
    const topFirmShare = totalNamedRows ? sortedCounts[0] / totalNamedRows : null;
    const top3Share = totalNamedRows ? sortedCounts.slice(0, 3).reduce((s, v) => s + v, 0) / totalNamedRows : null;

    return {
      rows,
      distinctCourtCount: distinctCourts.size,
      distinctDocketCount: distinctDockets.size,
      venueConcentrationNote: realVenues.size <= 1
        ? "All real filings on record currently resolve to a single venue (D. South Carolina, where MDL 2873 is centralized) -- no cross-state venue-shopping signal exists in the data yet."
        : null,
      concentration: {
        totalNamedFirmRows: totalNamedRows,
        distinctFirmCount: rows.length,
        topFirmShare, top3Share,
      },
    };
  }

  // Renewal Window Monitor -- filters legislative_timeline to bills whose
  // RECORDED date falls in a given quarter. Important, honest limitation:
  // the date we store (enactment_date) is the bill's SIGNING/history-action
  // date pulled from LegiScan's history array (see time_resolution_pipeline.
  // py's extract_enactment_date) -- it is NOT a verified statutory EFFECTIVE
  // date. Many statutes take effect on a later date than signing (e.g. "90
  // days after adjournment" or an explicit later date written into the
  // bill), and this project has not yet verified, against real bill text,
  // whether LegiScan exposes that separately or how often it actually
  // differs from the signing date for the bills already on file -- that
  // check needs a live LegiScan API call this build didn't have the key to
  // run. Ships with that gap stated up front rather than silently treated
  // as resolved.
  // Real EPA ECHO compliance/enforcement data for the SAME facilities
  // already on file via facility_pfas_reports -- joined through
  // facility_name, not a separate company crosswalk. Deliberately returns
  // EVERY real registry record found for those facility names (see
  // echo_compliance_pipeline.py's own comment on why picking a single
  // "best match" silently discarded a real $79,500-penalty violation
  // record at one site) -- never collapsed into one summary number.
  function getComplianceRecords(defendants) {
    if (!defendants.length) return [];
    const facilityNames = new Set(
      (DB.facility_pfas_reports || []).filter(r => defendants.includes(r.company_name)).map(r => r.facility_name)
    );
    if (!facilityNames.size) return [];
    return (DB.facility_compliance_echo || []).filter(r => facilityNames.has(r.facility_name));
  }

  // State insurance rate/form filings (SERFF, via Texas TDI's real public
  // filing list) -- a genuinely different signal type from everything else
  // here: not "is there liability," but "has the insurance market itself
  // already started pricing/excluding this risk." Global, not NAICS/state
  // scoped, same as the Plaintiff Firm Tracker -- honestly labeled as
  // Texas-only (the one state this project has actually pulled), never
  // implied to be nationwide.
  function getRegulatoryFilings() {
    return DB.regulatory_filings || [];
  }

  // Scientific literature momentum (PubMed) -- a genuinely different axis
  // from everything else here: not legal or financial, but how fast the
  // underlying peer-reviewed science is accumulating. Returns the real
  // per-year counts for a risk category, sorted by year.
  function getScientificMomentum(riskCategory) {
    return (DB.scientific_literature_momentum || [])
      .filter(r => r.risk_category === riskCategory)
      .sort((a, b) => a.year - b.year);
  }

  // Clinical trial momentum -- real registered-trial COUNT by start
  // year, per risk category (ClinicalTrials.gov v2, same scoped queries
  // as clinical_trials_pipeline.py's safety-signal pipeline). This is a
  // volume/activity signal (is the treatment/research side of this
  // category still active), not a safety signal -- that's what
  // clinical_trials_pipeline.py's TERMINATED/WITHDRAWN tracking is for.
  // Study-level registry metadata only, never patient-level data.
  function getClinicalTrialMomentum(riskCategory) {
    return (DB.clinical_trial_momentum || [])
      .filter(r => r.risk_category === riskCategory)
      .sort((a, b) => a.year - b.year);
  }

  // Real state contamination-site geodata (Michigan EGLE) -- the
  // contamination-OUTCOME counterpart to TRI (what was released) and ECHO
  // (was the facility cited). Global, not NAICS/state scoped, and
  // honestly limited to Michigan (the one state this project has pulled).
  function getStateContaminationSites() {
    return DB.state_contamination_sites || [];
  }

  // Real-time material events (SEC 8-Ks) -- closes a real gap: this
  // project previously only pulled annual 10-Ks, so a settlement or
  // material charge could sit unseen for up to a year. Joined by CIK
  // against the account's own curated defendants, same join pattern as
  // severity_anchors.
  function getMaterialEvents(defendants) {
    if (!defendants.length) return [];
    const ciks = new Set((DB.severity_anchors || []).filter(r => defendants.includes(r.company_name)).map(r => r.cik));
    return (DB.material_event_filings || []).filter(r => ciks.has(r.cik))
      .sort((a, b) => new Date(b.filing_date) - new Date(a.filing_date));
  }

  // Real FDA FAERS adverse-event report counts (talc only -- PFAS isn't a
  // drug and has no equivalent FAERS presence, not forced into this).
  function getAdverseEvents(riskCategory) {
    return (DB.fda_adverse_events || []).filter(r => r.risk_category === riskCategory).sort((a, b) => a.year - b.year);
  }

  // Real, official JPML pending-MDL case counts -- straight from the
  // court system, not a news estimate or a single company's own
  // disclosure. Most recent report only (one row per MDL per report
  // date currently on file).
  function getJpmlStats(riskCategory) {
    return (DB.jpml_mdl_statistics || []).filter(r => r.risk_category === riskCategory);
  }

  // Real federal PFAS/AFFF remediation contract awards (USASpending.gov)
  // -- where federal remediation money is actually flowing right now.
  // Global, not NAICS/state scoped, same as the Plaintiff Firm Tracker.
  function getFederalRemediationContracts() {
    return DB.federal_remediation_contracts || [];
  }

  // Real SEC 8-K Item 1.05 (material cybersecurity incident) filings,
  // across ALL real SEC filers -- not tied to a litigation category or a
  // curated defendant list. See cyber_incident_pipeline.py. Global, same
  // role as getFederalRemediationContracts: a real roster to cross-
  // reference against a book of business, not a per-account finding this
  // engine computes on its own.
  function getCyberIncidentFilings() {
    return DB.cyber_incident_filings || [];
  }

  // Settlement-Stage classification -- curated, not computed (see
  // settlement_stage_classification.py for the real, cited reasoning per
  // category). Never an algorithmic score.
  function getSettlementStage(riskCategory) {
    return (DB.settlement_stage_classification || {})[riskCategory] || null;
  }

  // Historical Scale Comparison -- curated, real, cited external
  // benchmark totals (asbestos/PFAS/talc), same role as the RAND DCC
  // proxy and the CAS reserving benchmark: context, never a legal or
  // actuarial fact about any specific curated defendant.
  function getHistoricalScaleComparison() {
    return DB.historical_scale_comparison || {};
  }

  // RDS Liability Scenario generator -- built directly from Lloyd's own
  // real RDS Scenario Specification (fetched and read live, not guessed
  // at): unlike windstorm/earthquake/terrorism, which come with Lloyd's
  // own pre-built industry loss figures, Liability RDS requires every
  // managing agent to submit TWO INTERNALLY MODELLED scenarios -- Lloyd's
  // gives example categories only, no number. The real example category
  // that matches this project's own data almost exactly is "Multiple
  // Public/Products Losses" (non-professional lines, section 22.2.2):
  // "An agent managing a syndicate with multiple peak exposures... would
  // capture the cumulative effect of a number of vertical spikes." That
  // is precisely what the Aggregation Map + severity-anchor bootstrap
  // already compute -- this just labels and packages the existing real
  // Monte Carlo simulation (same logic as the Validation page's own
  // runLossSimulation()) explicitly as RDS submission support, with
  // Lloyd's own category language, not a generic "risk score."
  const RDS_CATEGORY_LABEL = "Multiple Public/Products Losses (RDS Liability, non-professional lines, Lloyd's RDS Scenario Specification s.22.2.2)";

  function generateRdsLiabilityScenario(riskCategory, claims, trials) {
    trials = trials || 5000;
    claims = Math.max(1, Math.min(50, claims || 1));
    const rows = (DB.severity_anchors || []).filter(r => r.risk_category === riskCategory);
    const pool = rows.map(r => parseDollarToMillions(r.dollar_amount)).filter(v => v !== null && v > 0);

    if (pool.length < 3) {
      return {
        riskCategory, flagged: false,
        note: `Not enough real severity data on file for ${riskCategory} to bootstrap a defensible distribution (need at least 3 real figures, found ${pool.length}).`,
      };
    }

    const totals = [];
    for (let t = 0; t < trials; t++) {
      let sum = 0;
      for (let c = 0; c < claims; c++) sum += pool[Math.floor(Math.random() * pool.length)];
      totals.push(sum);
    }
    totals.sort((a, b) => a - b);
    const pct = (p) => totals[Math.min(totals.length - 1, Math.floor((p / 100) * totals.length))];

    return {
      riskCategory,
      rdsCategoryLabel: RDS_CATEGORY_LABEL,
      flagged: true,
      trials, claims,
      realSeverityFigureCount: pool.length,
      p50: pct(50), p90: pct(90), p95: pct(95), p99: pct(99),
      min: totals[0], max: totals[totals.length - 1],
      scenarioNarrative: (
        `Internally modelled liability RDS scenario: ${riskCategory.toUpperCase()} litigation produces a cumulative loss across ` +
        `${claims} assumed claim(s) against this syndicate's book, bootstrapped from ${pool.length} real, sourced severity-anchor ` +
        `figures already on file (not invented). Frequency and claim count remain an explicit underwriting assumption, same as every ` +
        `other scenario tool on this site -- the severity side is real, the frequency side is a scenario you choose.`
      ),
      note: "This supports an internally modelled RDS Liability submission -- it is not itself a regulatory filing, and the claim-count assumption must be set and owned by the managing agent, not treated as a Nubuye prediction.",
    };
  }

  // Reserve Development Anomaly -- built directly from a real mentor
  // Q&A about what would actually prove this project's signal is useful
  // for NM General Liability reserving, not just noise: "does the real
  // claims-resolution rate for a category match what a GENERIC liability
  // development curve would assume by now, or is it developing slower
  // than standard reserving patterns expect?" Real, dated MDL formation
  // dates (verified live: MDL-2873/AFFF, Dec 7 2018; MDL-2738/talc, Oct
  // 4 2016) give a real "age," compared against the real CAS Schedule P
  // benchmark curve (reserve_development_benchmark.json) and the real
  // current JPML pending/total ratio -- no invented numbers on either
  // side. Honest limitation stated directly in the output: the CAS
  // benchmark only observes maturity lags 1-10, so talc (age ~10) sits
  // right at the edge of that window -- a less clean comparison than
  // PFAS (age ~8, safely inside it), and that distinction is reported,
  // not smoothed over.
  const MDL_FORMATION_DATES = {
    pfas: { date: "2018-12-07", mdl: "2873", benchmarkLine: "products_liability_occurrence" },
    talc: { date: "2016-10-04", mdl: "2738", benchmarkLine: "other_liability_occurrence" },
  };

  function getReserveDevelopmentAnomaly(riskCategory) {
    const info = MDL_FORMATION_DATES[riskCategory];
    if (!info) return null;
    const jpml = (DB.jpml_mdl_statistics || []).find(r => r.risk_category === riskCategory);
    const benchmark = DB.reserve_development_benchmark;
    if (!jpml || !benchmark) return null;

    const ageYears = Math.floor((new Date() - new Date(info.date)) / (365.25 * 24 * 3600 * 1000));
    const lag = Math.min(10, Math.max(1, ageYears));
    const curve = benchmark.lines[info.benchmarkLine] || {};
    const genericExpectedPctPaid = (curve[String(lag)] || 0) * 100;
    const realPctResolved = 100 - (jpml.actions_pending / jpml.total_actions_historical * 100);
    const anomalyPoints = genericExpectedPctPaid - realPctResolved;

    return {
      riskCategory, mdlNumber: info.mdl, ageYears, lagUsed: lag,
      benchmarkLine: info.benchmarkLine,
      genericExpectedPctPaid: Math.round(genericExpectedPctPaid * 10) / 10,
      realPctResolved: Math.round(realPctResolved * 10) / 10,
      anomalyPoints: Math.round(anomalyPoints * 10) / 10,
      atBenchmarkEdge: lag >= 10,
      note: lag >= 10
        ? "This category's real age is at or beyond the CAS benchmark's own observed maturity window (lags 1-10) -- the generic curve's '100% by lag 10' figure is that dataset's own definition of ultimate, not an independent prediction, so this specific comparison is less informative than a mid-window one. Reported anyway, flagged honestly, not hidden."
        : "This category's real age sits safely inside the CAS benchmark's observed window -- a cleaner comparison than one at the edge.",
    };
  }

  // Statutory-to-Tort Leakage model -- the real first cross-tracker join
  // between the presumption tracker's own state/disease data and this
  // project's PFAS regulatory/exposure signal, built directly from a real
  // mentor review (not an internal idea) asking whether the two trackers
  // this project has always kept separate actually connect. See
  // leakage_model.py for the real scope note: this tests correlation
  // between presumption-law status and PFAS signal, NOT litigation
  // substitution (that needs AFFF MDL plaintiff fact sheets, a real
  // PACER-gated document type not pulled here).
  function getLeakageModel() {
    return DB.leakage_model || null;
  }

  // The "time-compounding moat" and "breadth moat" made visible, honestly
  // -- see outcomes_ledger.py and coverage_registry.py for how each is
  // actually computed. Shown openly including when there's nothing to
  // brag about yet (0 resolved cases as of this build) -- the point is
  // that the ledger keeps checking, not that it already has a win.
  function getOutcomesLedgerSummary() {
    return DB.outcomes_ledger_summary || null;
  }

  function getCoverageRegistry() {
    return DB.coverage_registry || [];
  }

  function getHistoricalBacktest() {
    return DB.historical_backtest || [];
  }

  function getEntityResolutionExamples() {
    return DB.entity_resolution_examples || [];
  }

  // UK Fire & Rescue Authority Risk Profile -- real MHCLG data (FIRE0508 +
  // FIRE0102), NOT a presumption-pricing engine: the UK has no statutory
  // firefighter cancer presumption law, so this is a descriptive injury-rate
  // benchmark per authority instead. See uk_fire_authority_risk_profile.py.
  function getUkFireAuthorityRiskProfile() {
    return DB.uk_fire_authority_risk_profile || null;
  }

  // Firefighter Presumption Statutory-Exposure Pricing Engine -- JS
  // mirror of check_firefighter_presumption() in api-backend/main.py.
  // Reads a pre-computed snapshot (firefighter_presumption_pricing_
  // engine.py), not a live external query -- see that pipeline's
  // docstring for exactly how each department's score was computed from
  // real NFIRS 2020-2024 data and its disclosed scope limitations.
  // Mirrors api-backend/main.py's _generate_exposure_summary_memo() --
  // same fix as every other product, see change_signal_memo_generator.py.
  // The real finished artifact here is a book/treaty exposure summary an
  // actuary or underwriter can act on directly, not a raw department list
  // they'd otherwise have to scan and rank by hand.
  function generateExposureSummaryMemo(result) {
    const now = new Date().toISOString().slice(0, 10);
    let lines = [`# Firefighter Presumption Exposure Summary -- ${result.state}`,
      `**Generated:** ${now} (Firefighter Pricing, draft -- requires human sign-off before filing)`, ""];
    if (!result.flagged) {
      lines.push("## Summary");
      lines.push(`No departments matched for ${result.state} under the given search. Broaden the department name/FDID or confirm the state code.`);
      lines.push("");
      lines.push("*This summary is a draft produced from a pre-computed NFIRS-based snapshot. A human underwriter should confirm before relying on it.*");
      return lines.join("\n");
    }
    const matches = result.matches;
    const presumptionCount = matches.filter(m => m.presumptionState).length;
    const topDecile = matches.filter(m => (m.nationalPercentile || 0) >= 90);
    lines.push("## Summary");
    lines.push(`${result.totalMatches} department(s) scored in ${result.state}. ${presumptionCount} sit in a state with an active, statutory firefighter cancer presumption law. ${topDecile.length} show toxic-fire-hour exposure in the top decile nationally (90th percentile or above).`);
    lines.push("");
    lines.push("## Highest-exposure departments");
    for (const m of matches.slice(0, 10)) {
      lines.push(`- **${m.deptName || m.fdid}** (FDID ${m.fdid}): ${(m.toxicHoursPerFirefighter || 0).toFixed(1)} toxic fire-hours/firefighter/yr, ${m.nationalPercentile}th percentile nationally${m.presumptionState ? ", presumption state" : ""}, segment: ${m.exposureSegment || "n/a"}`);
    }
    lines.push("");
    lines.push("## Recommended underwriting approach");
    lines.push("- Departments in the top decile nationally AND in a presumption state represent the highest real exposure combination in this book -- prioritize for detailed underwriting review");
    lines.push("- Presumption-state status is a real statutory fact as of the data's own reference year, not a prediction -- confirm current effective dates per department before pricing");
    lines.push("- Toxic-fire-hour percentile is a real, computed exposure-intensity ranking, not a legal or medical causation finding for any individual claim");
    lines.push("");
    lines.push(`*${result.note}*`);
    lines.push("*This summary is a draft produced from a pre-computed NFIRS-based snapshot. A human underwriter or actuary must review and approve before it informs any pricing decision.*");
    return lines.join("\n");
  }

  function checkFirefighterPresumption(state, fdid, deptName) {
    const normState = (state || "").trim().toUpperCase();
    const normFdid = (fdid || "").trim();
    const normName = deptName ? normalizeForMatch(deptName) : "";
    const matches = (DB.firefighter_presumption_pricing || [])
      .filter(r => r.state === normState)
      .filter(r => !normFdid || r.fdid === normFdid)
      .filter(r => !normName || normalizeForMatch(r.dept_name || "").includes(normName))
      .map(r => ({
        state: r.state, fdid: r.fdid, deptName: r.dept_name, yearsCovered: r.years_covered,
        toxicHoursPerFirefighter: r.toxic_hours_per_firefighter, nationalPercentile: r.national_percentile,
        presumptionState: !!r.presumption_state, exposureSegment: r.exposure_segment,
      }))
      .sort((a, b) => (b.nationalPercentile || 0) - (a.nationalPercentile || 0));
    const ffResult = {
      state: normState, fdid, deptName, flagged: matches.length > 0,
      matches: matches.slice(0, 50), totalMatches: matches.length,
      note: "Scores are computed from real NFIRS 2020-2024 Fire/HazMat incident data and the real 2023 cancer-presumption state list. nationalPercentile is this department's toxic-fire-hours-per-firefighter rank among all real departments with usable data, not a legal or medical causation finding.",
    };
    ffResult.exposureSummaryMemo = generateExposureSummaryMemo(ffResult);
    return ffResult;
  }

  // Aggregation Map -- the real "common shock" correlation structure this
  // project already has the raw data for, surfaced explicitly: how ONE
  // litigation event against a single curated parent touches many
  // seemingly-unrelated accounts, through real subsidiary entities (SEC
  // Exhibit 21), real facility locations (EPA TRI), and real documented
  // downstream NAICS use-cases -- the actual hard problem that separates
  // casualty aggregation risk from property catastrophe risk. Every count
  // below is real; the NAICS-mapping judgment calls mirror the same
  // curated, cited decisions already made in severity_dollar_pipeline.py's
  // CURATED_LIABILITY_NAICS, not re-derived or guessed here.
  const PARENT_TIER1_NAICS = {
    "3M CO": "325998",
    "JOHNSON CONTROLS INTERNATIONAL PLC": "325998",
    "CHEMOURS CO": "325199",
    "DUPONT DE NEMOURS, INC.": "325199",
  };

  function getAggregationMap() {
    const parents = new Set([
      ...(DB.corporate_subsidiaries || []).map(s => s.parent_company),
      ...(DB.facility_pfas_reports || []).map(f => f.company_name),
    ]);
    return [...parents].map(parent => {
      const subsidiaries = (DB.corporate_subsidiaries || []).filter(s => s.parent_company === parent);
      const facilities = (DB.facility_pfas_reports || []).filter(f => f.company_name === parent);
      const states = [...new Set(facilities.map(f => f.state).filter(Boolean))];
      const naics = PARENT_TIER1_NAICS[parent.toUpperCase()];
      const downstream = naics ? getDownstreamAdjacency(naics) : [];
      const severityRows = (DB.severity_anchors || []).filter(r => r.company_name === parent);
      const severityValues = severityRows.map(r => parseDollarToMillions(r.dollar_amount)).filter(v => v !== null);
      const maxSeverityMillions = severityValues.length ? Math.max(...severityValues) : null;
      return {
        parent, naics, maxSeverityMillions,
        subsidiaryCount: subsidiaries.length,
        facilityCount: facilities.length,
        facilityStates: states,
        downstreamCount: downstream.length,
        downstream,
      };
    }).filter(r => r.subsidiaryCount > 0 || r.facilityCount > 0)
      .sort((a, b) => (b.subsidiaryCount + b.facilityCount) - (a.subsidiaryCount + a.facilityCount));
  }

  // Emergence Signal -- real JPML scale + real leading-indicator momentum,
  // reported separately per risk category (never blended into one score).
  // See emergence_signal_pipeline.py for the full methodology and why a
  // category's missing components are reported as "not tracked," never
  // silently scored as zero.
  function getEmergenceSignal(riskCategory) {
    const rows = DB.emergence_signal || [];
    return riskCategory ? (rows.find(r => r.risk_category === riskCategory) || null) : rows;
  }

  // Momentum Backtest -- the same emergence-signal formula recomputed "as
  // of" each historical year using only data that existed through that
  // year. See momentum_backtest_pipeline.py.
  function getMomentumBacktest(riskCategory) {
    const rows = DB.momentum_backtest || [];
    const filtered = riskCategory ? rows.filter(r => r.risk_category === riskCategory) : rows;
    return [...filtered].sort((a, b) => a.as_of_year - b.as_of_year);
  }

  // Severity x Momentum comparison -- does the backtest's momentum
  // score trajectory actually track real settlement MAGNITUDE, not just
  // timing? Joins the real backtest scores against this project's own
  // real, dated timeline milestones that carry a real dollar magnitude.
  // Stated honestly: this is NOT guaranteed to show a clean correlation,
  // and for talc it visibly does not (scientific-literature momentum
  // drops in the project's own real later years while the real
  // settlement size kept rising) -- shown as-is, not cherry-picked.
  function getSeverityMomentumComparison(riskCategory) {
    const backtest = getMomentumBacktest(riskCategory);
    const milestones = (DB.timeline_milestones || []).filter(m =>
      m.category === riskCategory && m.magnitude_usd_millions != null
    );
    const byYear = {};
    milestones.forEach(m => {
      const year = parseInt(String(m.date).slice(0, 4), 10);
      if (!byYear[year]) byYear[year] = { year, totalMagnitude: 0, titles: [] };
      byYear[year].totalMagnitude += m.magnitude_usd_millions;
      byYear[year].titles.push(m.title);
    });
    return backtest.map(b => ({
      year: b.as_of_year,
      momentumScore: b.score,
      realMagnitudeMillions: byYear[b.as_of_year] ? byYear[b.as_of_year].totalMagnitude : null,
      realEventTitles: byYear[b.as_of_year] ? byYear[b.as_of_year].titles : [],
    }));
  }

  // Discovery Scan -- the same leading-indicator methodology pointed at
  // real, named candidates this project does not yet track. See
  // discovery_scan_pipeline.py.
  function getDiscoveryCandidates() {
    return DB.discovery_candidates || [];
  }

  // Clinical trials -- real terminated/withdrawn trials for a candidate,
  // each classified SAFETY_FLAGGED (the stated reason mentions an adverse
  // event/safety/toxicity finding) or NON_SAFETY (enrollment, funding, a
  // sponsor decision, or no reason given) -- never counted as a danger
  // signal just because a trial stopped. See clinical_trials_pipeline.py.
  function getClinicalTrials(candidate) {
    const rows = DB.clinical_trials || [];
    return candidate ? rows.filter(r => r.candidate === candidate) : rows;
  }

  // Pharma recalls -- real FDA drug/enforcement recalls. Most tracked
  // candidates here are not FDA-regulated drugs, so an empty result for
  // a given candidate is expected, not a gap. See pharma_recall_pipeline.py.
  function getPharmaRecalls(candidate) {
    const rows = DB.pharma_recalls || [];
    return candidate ? rows.filter(r => r.candidate === candidate) : rows;
  }

  // Cancer incidence x contamination-site correlation -- a real, honest
  // CORRELATION, never presented as causation, and deliberately NOT a
  // "trend" claim: these are raw case COUNTS, not age-adjusted rates, so
  // comparing an early year's count to a recent year's count would mostly
  // just measure population growth over that period, not any real change
  // in cancer risk -- that comparison is left out on purpose. This only
  // reports each state's most recent real case count alongside its real
  // tracked contamination-site count; the viewer draws their own
  // conclusion from the two real, independent numbers, not from a
  // computed trend this pipeline isn't equipped to state honestly.
  // See cancer_incidence_pipeline.py and state_contamination_sites.
  // Coverage matrix -- the real answer to "what does Nubuye actually track."
  // Different real pipelines name the same category differently (JPML
  // calls it "hair_relaxer", the discovery-scan/clinical-trials/pharma
  // pipelines call the same thing "hair_relaxer_chemicals"; JPML's
  // "social_media_mental_health" vs discovery-scan's
  // "social_media_adolescent_mental_health"). This alias map exists
  // ONLY to let one canonical row represent the same real category
  // across tables that independently named it differently -- it does
  // not invent coverage; a category with zero real rows in a table
  // still shows as not-tracked for that signal.
  const CATEGORY_ALIASES = {
    pfas: ["pfas"],
    talc: ["talc"],
    turnout_gear: ["turnout_gear"],
    hair_relaxer: ["hair_relaxer", "hair_relaxer_chemicals"],
    social_media_mental_health: ["social_media_mental_health", "social_media_adolescent_mental_health"],
    glyphosate: ["glyphosate"],
    // Added after direct follow-up requests covering other emerging/
    // unknown casualty risk -- this matrix is the real, comprehensive
    // "what does Nubuye actually track" answer, so every real category
    // added anywhere else on the site belongs here too, not just the
    // original 6. Each key below is a real, live-verified category (see
    // jpml_mdl_pipeline.py / discovery_scan_pipeline.py / settlement_
    // stage_classification.py), not a placeholder.
    glp1_weight_loss: ["glp1_weight_loss"],
    paraquat: ["paraquat"],
    cpap: ["cpap"],
    earplugs: ["earplugs"],
    opioid: ["opioid"],
    insulin_pbm: ["insulin_pbm"],
    // Climate-attribution litigation is real and growing but genuinely
    // has NO federal MDL (confirmed live, state-court litigation only)
    // and its sec_10k_risk_factor_matches rows use a different category
    // key ("climate_litigation") than its discovery_candidates rows
    // ("climate_attribution_litigation") -- both aliased together here,
    // same purpose as the hair_relaxer/social_media aliasing above.
    climate_litigation: ["climate_litigation", "climate_attribution_litigation"],
  };
  const CATEGORY_LABELS = {
    pfas: "PFAS / AFFF", talc: "Talc", turnout_gear: "Turnout Gear",
    hair_relaxer: "Hair Relaxer", social_media_mental_health: "Social Media / Mental Health", glyphosate: "Glyphosate / Roundup",
    glp1_weight_loss: "GLP-1 Weight-Loss Drugs", paraquat: "Paraquat", cpap: "Philips CPAP", earplugs: "3M Combat Arms Earplugs",
    opioid: "Opioid", insulin_pbm: "Insulin / PBM Pricing", climate_litigation: "Climate-Attribution Litigation*",
  };

  function _hasAny(rows, field, aliases) {
    return rows.some(r => aliases.includes(r[field]));
  }

  function getCoverageMatrix() {
    const db = DB || {};
    const sciMomentum = db.scientific_literature_momentum || [];
    const legislative = db.legislative_timeline || [];
    const materialEvents = db.material_event_filings || [];
    const fdaEvents = db.fda_adverse_events || [];
    const clinicalTrials = db.clinical_trials || [];
    const pharmaRecalls = db.pharma_recalls || [];
    const jpml = db.jpml_mdl_statistics || [];
    const discovery = db.discovery_candidates || [];
    const osha = db.osha_inspections || [];
    const tenKs = db.sec_10k_risk_factor_matches || [];

    const SIGNALS = [
      { key: "jpml", label: "Real MDL / JPML scale", check: (al) => _hasAny(jpml, "risk_category", al) },
      { key: "sci", label: "Scientific literature (PubMed)", check: (al) => _hasAny(sciMomentum, "risk_category", al) || _hasAny(discovery, "candidate", al) },
      { key: "leg", label: "State legislation", check: (al) => al.some(a => legislative.some(r => r.category && r.category.includes(a))) },
      { key: "sec8k", label: "SEC 8-K filings", check: (al) => _hasAny(materialEvents, "risk_category", al) },
      { key: "ftf", label: "SEC 10-K risk factors", check: (al) => _hasAny(tenKs, "risk_category", al) },
      { key: "fda", label: "FDA adverse events", check: (al) => _hasAny(fdaEvents, "risk_category", al) },
      { key: "trials", label: "Clinical trials (terminated/withdrawn)", check: (al) => _hasAny(clinicalTrials, "candidate", al) },
      { key: "recalls", label: "FDA drug recalls", check: (al) => _hasAny(pharmaRecalls, "candidate", al) },
      { key: "osha", label: "OSHA inspections", check: (al) => _hasAny(osha, "risk_category", al) },
    ];

    return Object.entries(CATEGORY_ALIASES).map(([key, aliases]) => ({
      key, label: CATEGORY_LABELS[key],
      signals: SIGNALS.map(s => ({ key: s.key, label: s.label, tracked: s.check(aliases) })),
    }));
  }

  // SAMHSA treatment facilities -- real per-state count of licensed
  // mental-health/substance-use treatment facilities, from SAMHSA's own
  // FindTreatment.gov API. A real proxy for existing behavioral-health
  // infrastructure, NOT an incidence or litigation signal on its own.
  // See samhsa_treatment_locator_pipeline.py.
  // OSHA inspections -- real inspection records matched against this
  // project's own already-sourced real defendant names (Fire-Dex, Globe
  // Manufacturing, 3M, DuPont, Johnson, etc.), not a loose category
  // keyword. See osha_inspection_pipeline.py.
  // EPA TSCA new-chemical notices -- real, dated monthly Federal Register
  // notices of new substances entering EPA's TSCA review pipeline. Not a
  // claim any one substance is dangerous -- a real "regrettable
  // substitution" leading indicator: a replacement chemical for an
  // already-litigated category often shows up here years before any
  // litigation could exist around it. See epa_tsca_new_chemicals_pipeline.py.
  function getEpaTscaNotices() {
    return DB.epa_tsca_new_chemical_notices || [];
  }

  // SEC 10-K risk-factor language -- real, dated detection of which real
  // companies have started naming a tracked category in their own 10-K
  // risk factors, across ALL real SEC filers, not just this project's
  // curated defendant list. See sec_10k_risk_factor_pipeline.py.
  function getSec10kRiskFactorMatches(riskCategory) {
    const rows = DB.sec_10k_risk_factor_matches || [];
    return riskCategory ? rows.filter(r => r.risk_category === riskCategory) : rows;
  }

  function getOshaInspections(riskCategory) {
    const rows = DB.osha_inspections || [];
    return riskCategory ? rows.filter(r => r.risk_category === riskCategory) : rows;
  }

  function getSamhsaTreatmentFacilities(stateCode) {
    const rows = DB.samhsa_treatment_facilities || [];
    return stateCode ? (rows.find(r => r.state_code === stateCode) || null) : rows;
  }

  // Composition-skew flag -- an honest, computed-from-real-data substitute
  // for a proper race-adjusted rate. We tried to pull CDC WONDER's own
  // age-adjusted rate measure (D205.M30) to do real indirect
  // standardization, live, four separate ways (including finding and
  // fixing a real bug: this dataset's valid O_stdpop codes are only
  // 141/171/201/006, not 200) -- every attempt returned the same
  // server-side "Invalid length parameter passed to the LEFT or
  // SUBSTRING function" error, so CDC WONDER does not support a
  // race-stratified rate at this state x year x race granularity via
  // this API, full stop. Rather than fabricate an "adjusted score" from
  // data we don't have (population denominators by state x race are not
  // published here either), this computes something real and much more
  // modest: how far a state's own racial composition of cancer CASES
  // deviates from the national average composition, as a total-
  // variation-distance style number in [0, 1]. It is a caution flag for
  // reading the raw correlation, not a corrected score, and is labeled
  // as such everywhere it's shown.
  function getCompositionSkewByState() {
    const raceRows = DB.cancer_incidence_by_race || [];
    if (!raceRows.length) return {};
    const byState = {};
    raceRows.forEach(r => {
      if (!r.state_code) return;
      (byState[r.state_code] = byState[r.state_code] || []).push(r);
    });
    const latestRowsByState = {};
    Object.entries(byState).forEach(([state, rows]) => {
      const latestYear = Math.max(...rows.map(r => r.year));
      latestRowsByState[state] = rows.filter(r => r.year === latestYear);
    });
    // National baseline: sum every state's latest-year race counts together.
    const nationalByRace = {};
    let nationalTotal = 0;
    Object.values(latestRowsByState).forEach(rows => rows.forEach(r => {
      nationalByRace[r.race_label] = (nationalByRace[r.race_label] || 0) + r.case_count;
      nationalTotal += r.case_count;
    }));
    if (!nationalTotal) return {};
    const nationalShare = {};
    Object.entries(nationalByRace).forEach(([race, count]) => { nationalShare[race] = count / nationalTotal; });

    const result = {};
    Object.entries(latestRowsByState).forEach(([state, rows]) => {
      const stateTotal = rows.reduce((sum, r) => sum + r.case_count, 0);
      if (!stateTotal) return;
      const races = new Set([...rows.map(r => r.race_label), ...Object.keys(nationalShare)]);
      let totalVariation = 0;
      races.forEach(race => {
        const stateShare = (rows.find(r => r.race_label === race)?.case_count || 0) / stateTotal;
        totalVariation += Math.abs(stateShare - (nationalShare[race] || 0));
      });
      result[state] = totalVariation / 2; // 0 = identical to national composition, 1 = fully disjoint
    });
    return result;
  }

  function getContaminationCancerCorrelation() {
    const incidence = DB.cancer_incidence || [];
    // Two real, independent site sources, combined: Michigan's own EGLE
    // sites (state-reported, "state_contamination_sites") and EPA's own
    // national PFAS Analytic Tools Superfund-sites-with-detections layer
    // ("national_pfas_superfund_sites", 45 states/territories) -- fixes
    // the earlier n=1-state limitation. Both are real tracked-site
    // counts from different real sources, summed per state, not
    // deduplicated against each other (they're structurally different:
    // state-reported investigation sites vs. federal Superfund sites),
    // which is stated here rather than silently assumed away.
    const mi = DB.state_contamination_sites || [];
    const national = DB.national_pfas_superfund_sites || [];
    if (!incidence.length || (!mi.length && !national.length)) return [];

    const siteCountByState = {};
    mi.forEach(s => { siteCountByState[s.state] = (siteCountByState[s.state] || 0) + 1; });
    national.forEach(s => { siteCountByState[s.state] = (siteCountByState[s.state] || 0) + 1; });

    const byState = {};
    incidence.forEach(r => {
      if (!r.state_code) return;
      (byState[r.state_code] = byState[r.state_code] || []).push(r);
    });

    const skewByState = getCompositionSkewByState();

    return Object.entries(siteCountByState).map(([state, siteCount]) => {
      const rows = (byState[state] || []).slice().sort((a, b) => b.year - a.year);
      const latest = rows[0] || null;
      return {
        state, siteCount,
        latestYear: latest ? latest.year : null,
        latestCount: latest ? latest.case_count : null,
        compositionSkew: skewByState[state] != null ? skewByState[state] : null,
      };
    }).sort((a, b) => b.siteCount - a.siteCount);
  }

  // Real per-state PFAS-tracked-site count only (no cancer-incidence
  // join) -- same two real sources as getContaminationCancerCorrelation
  // (Michigan EGLE sites + EPA's national PFAS Superfund-sites layer),
  // exposed standalone for cross-referencing against other state-level
  // datasets (e.g. firefighter presumption-law coverage) that don't
  // need the cancer-incidence join.
  function getPfasSiteCountByState() {
    const mi = DB.state_contamination_sites || [];
    const national = DB.national_pfas_superfund_sites || [];
    const siteCountByState = {};
    mi.forEach(s => { siteCountByState[s.state] = (siteCountByState[s.state] || 0) + 1; });
    national.forEach(s => { siteCountByState[s.state] = (siteCountByState[s.state] || 0) + 1; });
    return siteCountByState;
  }

  // Race-stratified cancer incidence (CDC WONDER D205, Group By: State x
  // Year x Race) -- a real, population-level confound-control layer for
  // the correlation table above, NOT individual genetic/health data and
  // NOT a risk score. Population groups have well-documented, publicly
  // reported differences in baseline cancer incidence for reasons that
  // have nothing to do with any tracked contamination site (age
  // structure, screening access, and real population-level ancestry-
  // linked cancer-incidence variance -- the same reason CDC/NCI publish
  // this breakdown officially). Without this, a state whose population
  // composition alone predicts a different baseline cancer count could
  // be misread as "exposure-driven." This function only surfaces the
  // real published breakdown for one state's most recent year on file;
  // it draws no conclusion about any site from it. See
  // cancer_incidence_by_race_pipeline.py for the real CDC WONDER D205.V4
  // Race-code discovery process.
  function getCancerIncidenceByRaceForState(stateCode) {
    const rows = (DB.cancer_incidence_by_race || []).filter(r => r.state_code === stateCode);
    if (!rows.length) return null;
    const latestYear = Math.max(...rows.map(r => r.year));
    const latestRows = rows.filter(r => r.year === latestYear).sort((a, b) => b.case_count - a.case_count);
    const total = latestRows.reduce((sum, r) => sum + r.case_count, 0);
    return {
      stateCode, year: latestYear, total,
      byRace: latestRows.map(r => ({ raceLabel: r.race_label, caseCount: r.case_count, share: total ? r.case_count / total : null })),
    };
  }

  // Hereditary cancer founder-variant population frequencies (gnomAD) --
  // a sharper, more specific confound-control layer than the race
  // breakdown above. CDC's "White" race category does not separate out
  // Ashkenazi Jewish ancestry, which carries a real, dramatically
  // elevated population frequency of specific BRCA1/BRCA2 founder
  // mutations -- this surfaces the real, documented genetic mechanism
  // the race breakdown structurally cannot show. Real, public,
  // population-level reference-database allele frequencies (gnomAD),
  // never individual genotype data, never a risk score for any person.
  // Only 3 hand-curated, extremely well-documented variants -- see
  // hereditary_cancer_variant_pipeline.py for why this is intentionally
  // narrow (no Lynch-syndrome equivalent exists; it isn't driven by a
  // small set of founder mutations the way these BRCA variants are).
  function getHereditaryCancerVariantFrequencies() {
    const rows = DB.hereditary_cancer_variant_frequencies || [];
    const byVariant = {};
    rows.forEach(r => {
      const key = r.rsid;
      if (!byVariant[key]) byVariant[key] = { gene: r.gene, label: r.variant_label, rsid: r.rsid, cohort: r.cohort, populations: [] };
      byVariant[key].populations.push({ id: r.population_id, label: r.population_label, alleleCount: r.allele_count, alleleNumber: r.allele_number, alleleFrequency: r.allele_frequency });
    });
    return Object.values(byVariant).map(v => ({
      ...v,
      populations: v.populations.sort((a, b) => (b.alleleFrequency || 0) - (a.alleleFrequency || 0)),
    }));
  }

  // Pharmacogenomic poor-metabolizer allele frequencies (gnomAD) -- a
  // confound-control candidate for drug-metabolism-sensitive adverse-
  // event signals (fda_adverse_events), not currently joined against
  // that table automatically. Same population-level-only boundary:
  // real, public allele frequencies, never an individual's genotype,
  // never used to score any person. See pharmacogenomic_variant_
  // pipeline.py for the real variant-disambiguation process.
  function getPharmacogenomicVariantFrequencies() {
    const rows = DB.pharmacogenomic_variant_frequencies || [];
    const byVariant = {};
    rows.forEach(r => {
      const key = r.rsid;
      if (!byVariant[key]) byVariant[key] = { gene: r.gene, starAllele: r.star_allele, phenotypeEffect: r.phenotype_effect, rsid: r.rsid, cohort: r.cohort, populations: [] };
      byVariant[key].populations.push({ id: r.population_id, label: r.population_label, alleleCount: r.allele_count, alleleNumber: r.allele_number, alleleFrequency: r.allele_frequency });
    });
    return Object.values(byVariant).map(v => ({
      ...v,
      populations: v.populations.sort((a, b) => (b.alleleFrequency || 0) - (a.alleleFrequency || 0)),
    }));
  }

  // Concept 3 (held for explicit legal review -- see the product page's
  // own prominent disclaimer): a portfolio-level exposure multiplier
  // from the SAME real gnomAD pharmacogenomic data above. Deliberately
  // does NOT ask for or infer any portfolio's real geographic/ancestry
  // composition (that would require Census-level demographic data this
  // project has not vetted for this purpose) -- it only computes a
  // real, disclosed multiplier: each real ancestry group's allele
  // frequency vs. a real AN-weighted blended average across every
  // sampled group in gnomAD. The underwriter supplies their own actual
  // book-composition judgment; this tool supplies only the real
  // population-genetics input, never a finished portfolio score.
  function getPharmacogenomicPortfolioMultiplier(rsid) {
    const variant = getPharmacogenomicVariantFrequencies().find(v => v.rsid === rsid);
    if (!variant) return null;
    const totalAN = variant.populations.reduce((s, p) => s + p.alleleNumber, 0);
    const totalAC = variant.populations.reduce((s, p) => s + p.alleleCount, 0);
    const blendedFrequency = totalAN ? totalAC / totalAN : null;
    return {
      ...variant,
      blendedFrequency,
      populations: variant.populations.map(p => ({
        ...p,
        multiplierVsBlended: (blendedFrequency && p.alleleFrequency != null) ? (p.alleleFrequency / blendedFrequency) : null,
      })),
    };
  }

  // Groundwater monitoring context (USGS NWIS) -- real nearby USGS
  // groundwater monitoring wells per tracked Michigan contamination
  // site, and the real watershed (HUC code) of the nearest one. NOT an
  // exposure-pathway or plume model -- just reports whether real
  // monitoring infrastructure exists nearby, honestly including sites
  // with zero nearby wells. See groundwater_monitoring_context_
  // pipeline.py for why this is scoped to Michigan only (a national
  // aquifer-polygon approach was tried and found unreliable).
  function getGroundwaterMonitoringContext() {
    return DB.groundwater_monitoring_context || [];
  }

  // Adverse outcome pathways (AOP-Wiki) -- the real, documented
  // molecular mechanism behind 3 tracked categories (paraquat, PFAS,
  // talc via its asbestos causation theory), as an ordered real causal
  // chain (Molecular Initiating Event -> Key Event(s) -> Adverse
  // Outcome). See adverse_outcome_pathway_pipeline.py for why only
  // these 3 categories have a real, precise match.
  function getAdverseOutcomePathway(riskCategory) {
    const rows = (DB.adverse_outcome_pathways || []).filter(r => r.risk_category === riskCategory);
    if (!rows.length) return null;
    const sorted = rows.slice().sort((a, b) => a.event_order - b.event_order);
    return {
      aopId: sorted[0].aop_id, aopTitle: sorted[0].aop_title, stressorMatched: sorted[0].stressor_matched,
      events: sorted.map(r => ({ order: r.event_order, type: r.event_type, name: r.event_name })),
    };
  }

  // ===== Mass-tort reserving signal products (research-driven, see
  // "Disease genetics casualty insurance gaps" report) -- each combines
  // only ALREADY-real, already-sourced tables into a new honest view.
  // None of these compute a single fabricated score -- same discipline
  // as the rest of this project ("no sibyl_score anywhere on purpose").

  // Concept 1: Mechanism Strength Dashboard. For one of this project's
  // tracked risk categories, surfaces every real signal this project has
  // about the strength of its causal/biological evidence side by side:
  // a documented AOP (if one exists -- only 3 of 11 categories have one,
  // a real, disclosed gap in AOP-Wiki's own coverage), real registered-
  // trial momentum, real FDA adverse-event report counts, and real
  // PubMed publication momentum. Deliberately returns the raw signals,
  // not a single composite number -- the reader judges "established vs.
  // plausible vs. insufficient" themselves from real evidence.
  function getMechanismStrengthDashboard(riskCategory) {
    const aop = getAdverseOutcomePathway(riskCategory);
    const trials = (DB.clinical_trial_momentum || []).filter(r => r.risk_category === riskCategory);
    const adverseEvents = (DB.fda_adverse_events || []).filter(r => r.risk_category === riskCategory);
    const pubs = (DB.scientific_literature_momentum || []).filter(r => r.risk_category === riskCategory);
    const totalTrials = trials.reduce((s, r) => s + r.trial_count, 0);
    const totalAdverseEvents = adverseEvents.reduce((s, r) => s + r.report_count, 0);
    const totalPubs = pubs.reduce((s, r) => s + r.publication_count, 0);
    return {
      riskCategory,
      hasDocumentedMechanism: !!aop,
      aop,
      totalRegisteredTrials: totalTrials,
      totalFdaAdverseEventReports: totalAdverseEvents,
      totalPubmedPublications: totalPubs,
    };
  }

  // Concept 2: Population Context Check. For a litigation venue (US
  // state) and year, surfaces the real CDC WONDER baseline cancer case
  // count and, where on file, the real racial composition -- context
  // for a causation dispute, NOT a statistical "expected vs. observed"
  // adjustment (CDC WONDER's own age-adjusted rate measure proved
  // unsupported at this granularity after 4 confirmed-live attempts --
  // see cancer_incidence_by_race_pipeline.py -- so this deliberately
  // does not claim more statistical rigor than raw counts support).
  function getPopulationContextCheck(stateCode, year) {
    const overall = (DB.cancer_incidence || []).filter(r => r.state_code === stateCode);
    if (!overall.length) return null;
    const sorted = overall.slice().sort((a, b) => a.year - b.year);
    const atYear = sorted.find(r => r.year === year) || sorted[sorted.length - 1];
    const idx = sorted.indexOf(atYear);
    const priorYear = idx > 0 ? sorted[idx - 1] : null;
    const raceBreakdown = getCancerIncidenceByRaceForState(stateCode);
    return {
      stateCode, year: atYear.year, caseCount: atYear.case_count,
      priorYear: priorYear ? priorYear.year : null, priorCaseCount: priorYear ? priorYear.case_count : null,
      yearOverYearChangePct: priorYear && priorYear.case_count ? ((atYear.case_count / priorYear.case_count - 1) * 100) : null,
      raceBreakdown,
      allYears: sorted.map(r => ({ year: r.year, caseCount: r.case_count })),
    };
  }

  // Concept 4: Systemic Clash Exposure Index. Flags real states where
  // tracked contamination-site density AND cancer-incidence growth are
  // BOTH elevated -- a real, honest early-warning overlap, not a
  // predictive model. Reuses getContaminationCancerCorrelation's real
  // site counts and cancer_incidence's own real year-over-year growth,
  // no new data pull.
  function getSystemicClashIndex() {
    const correlation = getContaminationCancerCorrelation();
    const byState = {};
    (DB.cancer_incidence || []).forEach(r => {
      if (!r.state_code) return;
      (byState[r.state_code] = byState[r.state_code] || []).push(r);
    });
    return correlation.map(row => {
      const rows = (byState[row.state] || []).slice().sort((a, b) => a.year - b.year);
      const recent = rows.slice(-3);
      const prior = rows.slice(-6, -3);
      const recentAvg = recent.length ? recent.reduce((s, r) => s + r.case_count, 0) / recent.length : null;
      const priorAvg = prior.length ? prior.reduce((s, r) => s + r.case_count, 0) / prior.length : null;
      const growthPct = (recentAvg != null && priorAvg) ? ((recentAvg / priorAvg - 1) * 100) : null;
      return {
        state: row.state, siteCount: row.siteCount, latestCaseCount: row.latestCount,
        recentCaseGrowthPct: growthPct,
        elevated: row.siteCount >= 10 && growthPct != null && growthPct > 0,
      };
    }).sort((a, b) => (b.elevated - a.elevated) || (b.siteCount - a.siteCount));
  }

  // Concept 5: Claims-Plausibility Maturity Check. For each tracked risk
  // category, compares real PubMed publication growth against real
  // clinical-trial-registration growth (recent vs. prior window) to
  // give an honest, rule-based read on whether the underlying science
  // looks like it's still accelerating (unresolved) or flattening
  // (maturing toward consensus or resolution) -- never a single
  // fabricated "maturity score".
  function _recentVsPriorGrowth(rows, countField) {
    const sorted = rows.slice().sort((a, b) => a.year - b.year);
    const recent = sorted.slice(-3);
    const prior = sorted.slice(-6, -3);
    const recentAvg = recent.length ? recent.reduce((s, r) => s + r[countField], 0) / recent.length : null;
    const priorAvg = prior.length ? prior.reduce((s, r) => s + r[countField], 0) / prior.length : null;
    return { recentAvg, priorAvg, growthPct: (recentAvg != null && priorAvg) ? ((recentAvg / priorAvg - 1) * 100) : null };
  }
  function getClaimsMaturityCheck(riskCategory) {
    const pubs = (DB.scientific_literature_momentum || []).filter(r => r.risk_category === riskCategory);
    const trials = (DB.clinical_trial_momentum || []).filter(r => r.risk_category === riskCategory);
    const pubGrowth = _recentVsPriorGrowth(pubs, "publication_count");
    const trialGrowth = _recentVsPriorGrowth(trials, "trial_count");
    let label = "Insufficient real data on file to characterize";
    if (pubGrowth.growthPct != null && trialGrowth.growthPct != null) {
      const pubUp = pubGrowth.growthPct > 20, trialUp = trialGrowth.growthPct > 20;
      const pubDown = pubGrowth.growthPct < -10, trialDown = trialGrowth.growthPct < -10;
      if (pubGrowth.growthPct <= 5 && trialGrowth.growthPct <= 5) label = "Flattening -- science/trial activity not accelerating";
      else if (pubUp && trialUp) label = "Still accelerating -- real growth in both publications and trials";
      else if ((pubUp && trialDown) || (trialUp && pubDown)) label = "Diverging -- one real signal rising, the other declining";
      else if (pubUp || trialUp) label = "Still accelerating -- real growth in publications or trials";
      else label = "Mixed/moderate -- real growth present but not sharply rising";
    }
    return { riskCategory, pubGrowth, trialGrowth, label };
  }

  function getRenewalWindow(quarterStartISO, quarterEndISO) {
    const start = new Date(quarterStartISO);
    const end = new Date(quarterEndISO);
    const rows = DB.legislative_timeline.filter(r => {
      if (!r.enactment_date) return false;
      const d = new Date(r.enactment_date);
      return d >= start && d <= end;
    });
    return {
      rows,
      dateFieldCaveat: "Filtered on the bill's recorded SIGNING date, not a verified statutory effective date -- see getRenewalWindow's comment in moat-engine.js for why that distinction is still open.",
    };
  }

  function assess(naics, state) {
    const defendants = getDefendantsForNaics(naics);
    const plaintiffRows = queryPlaintiffRadar(defendants);
    const legResult = queryLegislativeContagion(state);
    const severityRows = querySeverityAnchor(naics);
    const naicsIsRelevant = defendants.length > 0 || isDownstreamTarget(naics);
    const threat = computeThreatLevel(plaintiffRows, legResult, severityRows, naicsIsRelevant);
    const velocity = getFilingVelocity(defendants);
    const severityValues = severityRows.map(r => parseDollarToMillions(r.dollar_amount)).filter(v => v !== null);
    const maxSeverity = severityValues.length ? Math.max(...severityValues) : null;
    const maxRow = severityRows.find(r => parseDollarToMillions(r.dollar_amount) === maxSeverity);
    const scientificMomentum = maxRow && maxRow.risk_category ? getScientificMomentum(maxRow.risk_category) : [];
    return {
      naics, state, defendants, plaintiffRows, legResult, severityRows, threat,
      maxSeverity, velocity, naicsIsRelevant, nextTarget: getDownstreamAdjacency(naics),
      veilPiercing: detectVeilPiercing(defendants), dccProxy: getDccProxy(maxSeverity),
      facilityReports: getFacilityReports(defendants),
      complianceRecords: getComplianceRecords(defendants),
      scientificMomentum,
      materialEvents: getMaterialEvents(defendants),
    };
  }

  async function load(jsonPath) {
    const resp = await fetch(jsonPath);
    DB = await resp.json();
    return DB;
  }

  // Shared private-entity resolution fallback chain, originally built
  // for portfolio-accumulation's data-hygiene check and extended here so
  // every page that only matches against SEC 10-K disclosure (which
  // structurally only covers public companies) can also check whether a
  // no-match insured is a real, independently-confirmed private entity
  // rather than reimplementing this per page. GLEIF (api.gleif.org,
  // confirmed CORS-open for direct browser fetch) covers entities that
  // registered for an LEI; EPA FRS (routed through the existing
  // precedent-demo-api Render backend, same as footprint_resolution.py)
  // covers any entity with a physical facility reported to an EPA
  // program, closing the "private US middle-market LLC with no LEI"
  // gap GLEIF alone cannot. Neither source finding a record is reported
  // honestly as unresolved, never as "clean" or "AI/vendor-exposure
  // confirmed absent" -- see each caller's own caveat text.
  async function gleifLookupEntity(name) {
    try {
      const url = `https://api.gleif.org/api/v1/lei-records?filter%5Bentity.legalName%5D=${encodeURIComponent(name)}&page%5Bsize%5D=1`;
      const resp = await fetch(url);
      if (!resp.ok) return { found: false, error: `HTTP ${resp.status}` };
      const json = await resp.json();
      const rec = (json.data || [])[0];
      if (!rec) return { found: false };
      const entity = rec.attributes.entity;
      return {
        found: true, lei: rec.id, legalName: entity.legalName.name,
        hqRegion: entity.headquartersAddress && entity.headquartersAddress.region || null,
        hqCountry: entity.headquartersAddress && entity.headquartersAddress.country || null,
        legalRegion: entity.legalAddress && entity.legalAddress.region || null,
        sourceUrl: `https://search.gleif.org/#/record/${rec.id}`,
      };
    } catch (e) {
      return { found: false, error: e.message };
    }
  }
  function usStateFromRegion(region) {
    if (!region) return null;
    const m = /^US-([A-Z]{2})$/.exec(region);
    return m ? m[1] : null;
  }
  async function epaFrsLookup(name, state) {
    try {
      const apiBase = window.PRECEDENT_API_BASE || "https://precedent-demo-api.onrender.com";
      const resp = await fetch(`${apiBase}/v1/bordereau-footprint-resolution`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: [{ insured_name: name, state: state || "" }] }),
      });
      if (!resp.ok) return { found: false, error: `HTTP ${resp.status}` };
      const json = await resp.json();
      const r = (json.results || [])[0];
      if (!r || !r.resolved || r.resolved_via === "gleif") return { found: false }; // gleif already failed client-side; only a non-GLEIF resolution is new information here
      return { found: true, resolvedVia: r.resolved_via, detail: r.detail };
    } catch (e) {
      return { found: false, error: e.message };
    }
  }
  // Combined resolver for callers that only need a yes/no "does a real
  // entity record exist anywhere" answer (not the GLEIF state-mismatch
  // comparison, which stays specific to portfolio-accumulation's own
  // hygiene check since it alone carries an uploaded State column).
  async function resolveEntityExistence(name, state) {
    const gleif = await gleifLookupEntity(name);
    if (gleif.found) return { found: true, via: "gleif", gleif };
    const frs = await epaFrsLookup(name, state);
    if (frs.found) return { found: true, via: "epa_frs", frs };
    return { found: false };
  }

  return {
    load, assess, getDefendantsForNaics, queryPlaintiffRadar, queryLegislativeContagion,
    querySeverityAnchor, parseDollarToMillions, computeThreatLevel, getFilingVelocity,
    getDownstreamAdjacency, detectVeilPiercing, getDccProxy, getFacilityReports, normalizeForMatch, US_BORDERS, STATE_NAMES, checkSubmission, scanSubmissionDocument, getLeakageModel, generateRdsLiabilityScenario, getReserveDevelopmentAnomaly, checkClaimWatchlist, triageClaim, getOutcomesLedgerSummary, getCoverageRegistry, checkFirefighterPresumption, getHistoricalBacktest, getEntityResolutionExamples, getUkFireAuthorityRiskProfile,
    searchEntity, getCrosswalkCoverage, getPlaintiffFirmTracker, getRenewalWindow,
    getComplianceRecords, getRegulatoryFilings, getScientificMomentum, getStateContaminationSites,
    getMaterialEvents, getAdverseEvents, getJpmlStats, getFederalRemediationContracts, getCyberIncidentFilings,
    getSettlementStage, getHistoricalScaleComparison, getHistoricalSeverityBenchmark, getEmergenceSignal, getSignalBacktestValue,
    getMomentumBacktest, getSeverityMomentumComparison, getDiscoveryCandidates, getAggregationMap,
    getClinicalTrials, getPharmaRecalls, getContaminationCancerCorrelation, getPfasSiteCountByState, getCancerIncidenceByRaceForState, getCompositionSkewByState, getClinicalTrialMomentum, getHereditaryCancerVariantFrequencies, getPharmacogenomicVariantFrequencies, getGroundwaterMonitoringContext, getAdverseOutcomePathway, getMechanismStrengthDashboard, getPopulationContextCheck, getSystemicClashIndex, getClaimsMaturityCheck, getPharmacogenomicPortfolioMultiplier, getCoverageMatrix,
    getSamhsaTreatmentFacilities, getOshaInspections, getEpaTscaNotices, getSec10kRiskFactorMatches,
    gleifLookupEntity, usStateFromRegion, epaFrsLookup, resolveEntityExistence,
    get db() { return DB; },
  };
})();
