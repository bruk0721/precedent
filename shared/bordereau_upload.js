// Nubuye -- Shared bordereau/loss-run upload & column-alias normalizer.
//
// Extracted from the PFAS Exposure X-Ray (the first page this was built
// for) so every upload point on the site shares one real column-name
// matching implementation instead of each page hand-rolling its own --
// directly answering the "carriers getting inconsistent loss runs & data"
// / "underwriters spending excessive time on manual data gathering" gap
// (items #66/#67 on the Afridi/Equal Ventures "99 Problems" list), not
// just for one tool but as a reusable capability.
//
// A real bordereau's columns won't necessarily be named or ordered the
// way any one page's plain-text fallback format assumes -- this matches
// by column HEADER NAME (case-insensitive, trimmed) against a caller-
// supplied alias list per field, and only falls back to fixed position-
// based parsing when no recognizable header row is found at all.
//
// Usage:
//   BordereauUpload.wireFileInput({
//     fileInputId: "file-input", uploadBtnId: "upload-btn", statusId: "upload-status",
//     schema: { claimId: ["claim id","claim_id","claim number"], manufacturer: ["manufacturer","mfr"], ... },
//     fieldOrder: ["claimId", "manufacturer", "modelOrIdentifier"], // fallback position order
//     onParsed: (rows) => { ... },
//   });

(function (global) {
  function findColumn(headerRow, aliases) {
    const normalized = headerRow.map(h => String(h || "").trim().toLowerCase());
    for (const alias of aliases) {
      const idx = normalized.indexOf(alias);
      if (idx !== -1) return idx;
    }
    return -1;
  }

  // schema: {fieldName: [alias, ...]}. fieldOrder: fallback position order
  // (used only when no header row matches enough of the schema to be
  // confident it's a real header, not a data row).
  // requiredFields: fields that must be found by name (or present at their
  // fallback position) for a row to count -- same role as X-Ray's
  // state/naics requirement, generalized to any schema.
  function parseRows(rows, schema, fieldOrder, requiredFields) {
    if (!rows.length) return [];
    const header = rows[0];
    const idxByField = {};
    for (const field of Object.keys(schema)) {
      idxByField[field] = findColumn(header, schema[field]);
    }
    const headerMatched = requiredFields.every(f => idxByField[f] !== -1);

    if (!headerMatched) {
      // No recognizable header -- treat every row (including the first)
      // as data, in the caller's fixed fallback column order.
      return rows.map(r => {
        const row = {};
        fieldOrder.forEach((field, i) => { row[field] = r[i] != null ? String(r[i]).trim() : ""; });
        return row;
      }).filter(r => requiredFields.every(f => r[f]));
    }

    return rows.slice(1).map(r => {
      const row = {};
      for (const field of Object.keys(schema)) {
        const idx = idxByField[field];
        row[field] = idx !== -1 && r[idx] != null ? String(r[idx]).trim() : "";
      }
      return row;
    }).filter(r => requiredFields.every(f => r[f]));
  }

  // A real RFC4180-style CSV parser: handles quoted fields, commas and
  // newlines embedded inside a quoted field, and doubled "" as an escaped
  // quote. Replaces a earlier naive comma-split that broke on any company
  // name containing a comma (e.g. "Acme, Inc."). Still line/field based,
  // not a full dialect-detector -- a real bordereau with unusual
  // delimiters should still go through the .xlsx path, which uses the
  // real XLSX library's own parsing.
  function parseDelimited(text) {
    const rows = [];
    let field = "", row = [], inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else { inQuotes = false; }
        } else {
          field += c;
        }
        continue;
      }
      if (c === '"') { inQuotes = true; }
      else if (c === ',') { row.push(field.trim()); field = ""; }
      else if (c === '\r') { /* ignore -- \n below ends the row */ }
      else if (c === '\n') { row.push(field.trim()); field = ""; rows.push(row); row = []; }
      else { field += c; }
    }
    if (field.length || row.length) { row.push(field.trim()); rows.push(row); }
    return rows.filter(r => r.some(cell => cell !== ""));
  }

  function wireFileInput(opts) {
    const { fileInputId, uploadBtnId, statusId, schema, fieldOrder, requiredFields, onParsed, formatHint } = opts;
    const fileInput = document.getElementById(fileInputId);
    const status = statusId ? document.getElementById(statusId) : null;
    if (!fileInput) return;

    // uploadBtnId is optional: pass it only when the real <input type=file>
    // is hidden behind a styled trigger button (the X-Ray page's pattern).
    // When the file input is itself visible and clickable (Book Monitor's
    // pattern), omit it -- wiring a click-to-open handler onto an unrelated
    // button (e.g. a page's own "Run" button) would hijack that button's
    // existing behavior, which is exactly the bug this guard avoids.
    if (uploadBtnId) {
      const uploadBtn = document.getElementById(uploadBtnId);
      if (uploadBtn) uploadBtn.addEventListener("click", () => fileInput.click());
    }
    fileInput.addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          let rows;
          if (file.name.toLowerCase().endsWith(".csv") || file.name.toLowerCase().endsWith(".txt")) {
            rows = parseDelimited(ev.target.result);
          } else {
            if (typeof XLSX === "undefined") {
              throw new Error("The XLSX library didn't load -- try a .csv file instead, or reload the page.");
            }
            const wb = XLSX.read(ev.target.result, { type: "array" });
            const sheet = wb.Sheets[wb.SheetNames[0]];
            rows = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });
          }
          const parsed = parseRows(rows, schema, fieldOrder, requiredFields || fieldOrder);
          if (status) status.textContent = `Loaded ${parsed.length} row(s) from ${file.name}.`;
          onParsed(parsed, file);
        } catch (err) {
          if (status) status.textContent = `Could not parse ${file.name}: ${err.message}${formatHint ? " " + formatHint : ""}`;
        }
      };
      if (file.name.toLowerCase().endsWith(".csv") || file.name.toLowerCase().endsWith(".txt")) {
        reader.readAsText(file);
      } else {
        reader.readAsArrayBuffer(file);
      }
    });
  }

  global.BordereauUpload = { findColumn, parseRows, parseDelimited, wireFileInput };
})(window);
