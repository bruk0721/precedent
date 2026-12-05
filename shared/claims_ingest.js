// Nubuye ChangeSignal -- Real Claims Export Ingestion.
//
// Answers a specific gap: ChangeSignal's demo and its 7 real WCAB cases
// both use this project's own exact structured-field names. A real TPA
// or managing-agent claims export won't -- different column names,
// different order, one row per (claim, report-date) instead of a
// pre-grouped claim object, booleans as "Yes"/"No" or "Y"/"N" instead of
// true/false, work capacity as free text instead of the 4 canonical
// labels this engine's severity ranking depends on.
//
// Reuses BordereauUpload's column-alias matching (shared/bordereau_upload.js)
// for the "which column is which" problem -- not duplicated here -- and
// adds what that module doesn't do: grouping many rows into one claim's
// ordered assessment list, boolean/enum normalization, and honest
// disclosure of anything it had to guess rather than silently guessing.

(function (global) {
  const SCHEMA = {
    claim_id: ["claim id", "claim_id", "claim number", "claim no", "claim no.", "file number", "file no", "file no."],
    claim_label: ["claimant name", "claimant", "employee name", "insured name", "claim description", "claim label", "description"],
    report_date: ["report date", "assessment date", "exam date", "date of report", "visit date", "date"],
    report_label: ["report label", "report name", "assessment label", "assessment"],
    diagnosis: ["diagnosis", "dx", "diagnosis description"],
    treatment_plan: ["treatment plan", "treatment", "plan of care", "tx plan"],
    surgery_recommended: ["surgery recommended", "surgery?", "surgery indicated", "recommend surgery", "surgery"],
    prognosis: ["prognosis", "expected outcome"],
    recovery_estimate_weeks: ["recovery estimate (weeks)", "recovery weeks", "recovery estimate weeks", "expected recovery (wks)", "rtw estimate weeks", "recovery estimate"],
    permanent_impairment: ["permanent impairment", "pi indicated", "permanent disability", "permanent impairment indicated"],
    work_capacity: ["work capacity", "work status", "return to work status", "rtw status"],
    source_pdf_url: ["source", "source url", "document link", "report link", "source_pdf_url"],
  };
  const REQUIRED = ["claim_id", "diagnosis"];

  const TRUE_VALUES = new Set(["yes", "y", "true", "1", "x", "surgery recommended"]);
  const FALSE_VALUES = new Set(["no", "n", "false", "0", "", "none"]);

  function parseBool(raw) {
    const v = String(raw || "").trim().toLowerCase();
    if (TRUE_VALUES.has(v)) return true;
    if (FALSE_VALUES.has(v)) return false;
    return null; // genuinely ambiguous -- caller decides how to disclose this, never silently guessed
  }

  // Ordered worst-to-first so a value matching multiple keyword sets
  // (unlikely, but possible) resolves to the more severe bucket --
  // same ranking change_signal_engine.js already uses downstream.
  const WORK_CAPACITY_KEYWORDS = [
    { label: "Unable to work", keywords: ["unable to work", "total disability", "off work", "no work capacity", "totally disabled"] },
    { label: "Unable to return to previous occupation", keywords: ["unable to return to previous", "not same job", "unable to return to prior", "cannot return to previous", "alternative work only"] },
    { label: "Modified duty", keywords: ["modified", "light duty", "restricted", "limited duty", "modified duty"] },
    { label: "Full duty", keywords: ["full duty", "no restrictions", "regular duty", "unrestricted", "full capacity"] },
  ];

  function normalizeWorkCapacity(raw, warnings, rowRef) {
    const v = String(raw || "").trim().toLowerCase();
    if (!v) return { label: "Full duty", guessed: false, empty: true };
    for (const { label, keywords } of WORK_CAPACITY_KEYWORDS) {
      if (keywords.some(k => v.includes(k))) return { label, guessed: false };
    }
    warnings.push(`${rowRef}: work capacity value "${raw}" didn't match a known category -- defaulted to "Full duty" (lowest severity) rather than silently guessing higher. Check this row.`);
    return { label: "Full duty", guessed: true };
  }

  function parseWeeks(raw) {
    if (raw == null || raw === "") return null;
    const n = parseFloat(String(raw).replace(/[^0-9.]/g, ""));
    return isNaN(n) ? null : n;
  }

  function parseDate(raw) {
    if (!raw) return null;
    const d = new Date(raw);
    return isNaN(d.getTime()) ? null : d;
  }

  // rows: array of arrays (header row first), as from XLSX.utils.sheet_to_json(..., {header:1})
  // or a plain CSV split. Returns {claims, warnings} -- claims in the exact
  // shape change_signal_core.js's runAll() expects.
  function ingest(rows) {
    const flat = global.BordereauUpload.parseRows(rows, SCHEMA, Object.keys(SCHEMA), REQUIRED);
    const warnings = [];
    const byClaimId = new Map();

    flat.forEach((row, idx) => {
      const rowRef = `Row ${idx + 2}`; // +1 for header, +1 for 1-indexing
      if (!byClaimId.has(row.claim_id)) byClaimId.set(row.claim_id, []);
      const surgery = parseBool(row.surgery_recommended);
      const impairment = parseBool(row.permanent_impairment);
      if (row.surgery_recommended && surgery === null) warnings.push(`${rowRef} (claim ${row.claim_id}): surgery_recommended value "${row.surgery_recommended}" wasn't recognized as yes/no -- treated as not recommended. Check this row.`);
      if (row.permanent_impairment && impairment === null) warnings.push(`${rowRef} (claim ${row.claim_id}): permanent_impairment value "${row.permanent_impairment}" wasn't recognized as yes/no -- treated as not indicated. Check this row.`);
      const wc = normalizeWorkCapacity(row.work_capacity, warnings, `${rowRef} (claim ${row.claim_id})`);

      byClaimId.get(row.claim_id).push({
        _date: parseDate(row.report_date),
        report_label: row.report_label || (row.report_date ? row.report_date : `Report ${byClaimId.get(row.claim_id).length + 1}`),
        diagnosis: row.diagnosis || "(not stated)",
        treatment_plan: row.treatment_plan || "(not stated)",
        surgery_recommended: !!surgery,
        prognosis: row.prognosis || "(not stated)",
        recovery_estimate_weeks: parseWeeks(row.recovery_estimate_weeks),
        permanent_impairment: !!impairment,
        work_capacity: wc.label,
        _claim_label: row.claim_label, _source_pdf_url: row.source_pdf_url,
      });
    });

    const claims = [];
    for (const [claimId, assessments] of byClaimId.entries()) {
      if (assessments.length < 2) {
        warnings.push(`Claim ${claimId}: only ${assessments.length} assessment row found -- need at least 2 successive reports to detect a change. Skipped.`);
        continue;
      }
      const sortable = assessments.every(a => a._date);
      const ordered = sortable ? [...assessments].sort((a, b) => a._date - b._date) : assessments;
      if (!sortable) warnings.push(`Claim ${claimId}: no usable report date on every row -- assessments compared in the order they appeared in the file, not re-sorted by date. Add a report date column to be sure of chronological order.`);
      claims.push({
        claim_id: claimId,
        claim_label: ordered[0]._claim_label || `Claim ${claimId}`,
        source_pdf_url: ordered[0]._source_pdf_url || null,
        assessments: ordered.map(({ _date, _claim_label, _source_pdf_url, ...rest }) => rest),
      });
    }
    return { claims, warnings };
  }

  global.ClaimsIngest = { ingest, SCHEMA };
})(window);
