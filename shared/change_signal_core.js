// Nubuye ChangeSignal -- Claim Evidence Change Detection & Action Engine.
//
// A faithful JS port of change_signal_engine.py + change_signal_memo_generator.py
// (same two files in precedent-prototypes/data-pipelines), kept deliberately
// identical in logic rather than reimplemented from scratch, so the two
// never drift. Ported so a real claims export can be compared ENTIRELY IN
// THE BROWSER -- same "nothing you paste here leaves your browser" promise
// the PFAS Exposure X-Ray already makes -- rather than requiring a human to
// run the Python version locally first. See claims_ingest.js for the real-
// world-file-to-claim-object step this engine consumes.

(function (global) {
  const WORK_CAPACITY_SEVERITY = {
    "Full duty": 0,
    "Modified duty": 1,
    "Unable to return to previous occupation": 2,
    "Unable to work": 3,
  };

  const ACTIONS_BY_FLAG = {
    diagnosis_changed: "Prepare clinical expert referral",
    treatment_escalated: "Create reserve-review task",
    prognosis_worsened: "Generate updated claims assessment",
    work_capacity_changed: "Notify relevant claims stakeholders",
  };

  function workCapacityRank(label) {
    return Object.prototype.hasOwnProperty.call(WORK_CAPACITY_SEVERITY, label) ? WORK_CAPACITY_SEVERITY[label] : 0;
  }

  // Mirrors compare_assessments() in change_signal_engine.py exactly --
  // same false-positive guards (diagnosis-text-only is informational,
  // surgery_recommended must transition false->true, not just differ).
  function compareAssessments(baseline, updated) {
    const diagnosisTextChanged = baseline.diagnosis !== updated.diagnosis;
    const changes = [];

    const surgeryEscalated = !baseline.surgery_recommended && updated.surgery_recommended;
    if (surgeryEscalated) {
      changes.push({ flag: "treatment_escalated", field: "treatment_plan", from: baseline.treatment_plan, to: updated.treatment_plan });
    }

    const recoveryWorsened = (
      baseline.recovery_estimate_weeks != null && updated.recovery_estimate_weeks != null &&
      updated.recovery_estimate_weeks > baseline.recovery_estimate_weeks * 1.5
    );
    const impairmentNewlyIndicated = !baseline.permanent_impairment && updated.permanent_impairment;
    if (recoveryWorsened || impairmentNewlyIndicated) {
      changes.push({
        flag: "prognosis_worsened", field: "prognosis", from: baseline.prognosis, to: updated.prognosis,
        recovery_estimate_weeks_from: baseline.recovery_estimate_weeks, recovery_estimate_weeks_to: updated.recovery_estimate_weeks,
      });
    }

    if (workCapacityRank(updated.work_capacity) > workCapacityRank(baseline.work_capacity)) {
      changes.push({ flag: "work_capacity_changed", field: "work_capacity", from: baseline.work_capacity, to: updated.work_capacity });
    }

    if (diagnosisTextChanged && changes.length) {
      changes.unshift({ flag: "diagnosis_changed", field: "diagnosis", from: baseline.diagnosis, to: updated.diagnosis });
    }
    const diagnosisNote = diagnosisTextChanged ? { from: baseline.diagnosis, to: updated.diagnosis } : null;

    const actions = changes.map(c => ({ flag: c.flag, action: ACTIONS_BY_FLAG[c.flag] }));
    return { material: changes.length > 0, changes, actions, diagnosis_text_changed_informational: diagnosisNote };
  }

  function runClaim(claim) {
    const assessments = claim.assessments;
    const transitions = [];
    for (let i = 1; i < assessments.length; i++) {
      const result = compareAssessments(assessments[i - 1], assessments[i]);
      transitions.push({ from_report: assessments[i - 1].report_label, to_report: assessments[i].report_label, ...result });
    }
    const anyMaterial = transitions.some(t => t.material);
    const allActions = transitions.flatMap(t => t.actions);
    return {
      claim_id: claim.claim_id, claim_label: claim.claim_label, transitions,
      any_material_change_detected: anyMaterial, total_actions_generated: allActions.length,
    };
  }

  // --- Memo generator: mirrors change_signal_memo_generator.py exactly ---
  const FLAG_NARRATIVE = {
    diagnosis_changed: "The diagnosis on file has changed.",
    treatment_escalated: "Treatment has escalated to surgical intervention, where none was previously recommended.",
    prognosis_worsened: "The prognosis has materially worsened -- either the expected recovery window lengthened or permanent impairment was newly indicated.",
    work_capacity_changed: "The claimant's work capacity has been downgraded from the prior assessment.",
  };
  const FLAG_RESERVE_DIRECTION = {
    diagnosis_changed: "Informational -- confirm this reflects a genuine clinical change, not a restatement, before acting on it alone.",
    treatment_escalated: "Likely upward reserve pressure -- surgical intervention materially changes the expected cost and duration of this claim.",
    prognosis_worsened: "Likely upward reserve pressure -- a longer or less certain recovery window, or newly indicated permanent impairment, both increase expected claim value.",
    work_capacity_changed: "Likely upward reserve and duration pressure -- a downgraded work capacity extends indemnity exposure.",
  };

  function titleCase(field) {
    return field.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());
  }

  function fmtChange(c, flagNarrative) {
    const lines = [
      `- **${titleCase(c.field)}**: ${flagNarrative[c.flag] || c.flag}`,
      `  - Prior: "${c.from}"`, `  - Current: "${c.to}"`,
    ];
    if (c.recovery_estimate_weeks_from !== undefined) {
      lines.push(`  - Recovery estimate: ${c.recovery_estimate_weeks_from} weeks -> ${c.recovery_estimate_weeks_to} weeks`);
    }
    return lines.join("\n");
  }

  function generateReserveReviewMemo(claimId, claimLabel, runClaimResult, sourcePdfUrl, extraFlagNarrative, extraFlagReserveDirection) {
    const flagNarrative = { ...FLAG_NARRATIVE, ...(extraFlagNarrative || {}) };
    const flagReserveDirection = { ...FLAG_RESERVE_DIRECTION, ...(extraFlagReserveDirection || {}) };
    const materialTransitions = runClaimResult.transitions.filter(t => t.material);
    const now = new Date().toISOString().slice(0, 10);

    let lines = [
      `# Reserve Review Memo -- ${claimLabel}`,
      `**Claim ID:** ${claimId}  |  **Generated:** ${now} (ChangeSignal, draft -- requires human sign-off before filing)`,
      "",
    ];

    if (!materialTransitions.length) {
      lines.push(
        "## Summary",
        "No material change detected across the assessments reviewed. All comparisons were either stable " +
        "(same clinical picture) or improving. No reserve-review action is indicated on the evidence checked.",
        "", "## Assessments reviewed",
      );
      for (const t of runClaimResult.transitions) lines.push(`- ${t.from_report} -> ${t.to_report}: no material change.`);
      lines.push("", "*This memo is a draft produced by ChangeSignal's rule-based comparison engine. A human claims handler should confirm before relying on it.*");
      return lines.join("\n");
    }

    const flagsSeen = [...new Set(materialTransitions.flatMap(t => t.changes.map(c => c.flag)))].sort();
    lines.push(
      "## Summary",
      `${materialTransitions.length} of ${runClaimResult.transitions.length} reviewed transition(s) show a material change: ${flagsSeen.map(f => f.replace(/_/g, " ")).join(", ")}. See evidence below.`,
      "", "## What changed, and the evidence for it",
    );
    for (const t of materialTransitions) {
      lines.push(`### ${t.from_report} -> ${t.to_report}`);
      for (const c of t.changes) lines.push(fmtChange(c, flagNarrative));
      lines.push("");
    }

    lines.push("## Reserve-impact direction (not a dollar recommendation -- that decision belongs to the reviewing handler)");
    for (const f of flagsSeen) lines.push(`- **${titleCase(f)}**: ${flagReserveDirection[f] || "Review required."}`);
    lines.push("");

    lines.push("## Recommended next actions");
    const allActions = [...new Set(materialTransitions.flatMap(t => t.actions.map(a => a.action)))].sort();
    for (const a of allActions) lines.push(`- ${a}`);
    lines.push("");

    if (sourcePdfUrl) lines.push(`*Source evidence: [${claimLabel}](${sourcePdfUrl})*`);
    lines.push("*This memo is a draft produced by ChangeSignal's rule-based comparison engine, not a clinical, legal, or actuarial determination. A human claims handler must review and approve before this memo or any reserve change is finalized.*");
    return lines.join("\n");
  }

  function runAll(claims) {
    const results = claims.map(runClaim);
    claims.forEach((claim, i) => {
      results[i].reserve_review_memo = generateReserveReviewMemo(claim.claim_id, claim.claim_label, results[i], claim.source_pdf_url);
    });
    return {
      claims_processed: results.length,
      claims_with_material_change: results.filter(r => r.any_material_change_detected).length,
      total_actions_generated: results.reduce((n, r) => n + r.total_actions_generated, 0),
      results,
    };
  }

  global.ChangeSignalCore = { compareAssessments, runClaim, runAll, generateReserveReviewMemo };
})(window);
