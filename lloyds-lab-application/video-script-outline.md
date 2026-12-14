# Precedent — Lloyd's Lab application video script outline (target: under 5 minutes)

Not part of the public website — a working outline for the actual narrated video Lloyd's Lab asks for in the Phase 1 application packet. This is a script and shot list to record against, not a recording itself; actually filming/narrating it is a separate step for the user.

**Rule for whoever records this**: narrate only what's on screen and real. Don't describe a number or feature that isn't visibly happening in the capture.

---

### 0:00–0:20 — Cold open, the real problem
*Visual: a plain title card, no animation needed.*
Narration: "A Lloyd's syndicate writing US E&S casualty finds its biggest accumulation by accident — after a clash event, when it's too late to reprice. Precedent finds it at renewal." (Say "US E&S casualty" here, not just "Lloyd's" — the pilot ask later in the video is scoped to that specifically, and this line sets up why.)

### 0:20–1:00 — Live demo: upload to finding
*Visual: screen capture of [portfolio-accumulation/](https://bruk0721.github.io/precedent/portfolio-accumulation/) — upload the real sample bordereau, let the real engine run on camera.*
Narration: walk through what's actually happening — entity resolution via GLEIF/EPA FRS, automated peril matching across the whole uploaded book, the real accumulation cluster appearing with its real dollar total.

### 1:00–1:40 — The honesty discipline
*Visual: screen capture of [methodology/](https://bruk0721.github.io/precedent/methodology/) scrolling to the real precision/recall table.*
Narration: "100% recall on our real 6-category backtest — we show this number because hiding it would be the real risk. Two of our six tracked categories came back as a real lag, not a lead, and we report that too. 13 of 18 negative controls haven't formed a federal MDL as of this snapshot — not a closed false-positive rate, a point-in-time status that can only improve for us over time, never worsen. That belongs to our upstream scientific watchlist — a deliberately wide net. What actually reaches an underwriter has already been narrowed by entity resolution, wording checks, and limit stacking first." (Visual, if time allows: a quick cut showing the watchlist's wide hit list narrowing down to the one verified cluster on portfolio-accumulation/ — the funnel, not just the number.)

### 1:40–2:20 — From flag to underwriting action
*Visual: screen capture of the Green Light card and (once shipped) the Clash XoL net-retention output.*
Narration: "This isn't just a red flag. It finds where you can confidently deploy more capacity, and it tells you what's actually left on your book after your own reinsurance — not before it."

### 2:20–2:50 — Why this is hard to copy
*Visual: the caveat list at the bottom of portfolio-accumulation/, scrolled briefly.*
Narration: "Free government data isn't the moat. The cross-agency mapping and the point-in-time backtest archive are — and every report we generate is stamped with a real content hash, so it's reproducible months later under model-governance review."

### 2:50–3:20 — The cohort ask
*Visual: title card.*
Narration: state the real 10-week plan, scoped explicitly — a zero-exfiltration pilot where a design-partner syndicate runs its own anonymized **US E&S casualty binder** client-side, nothing leaving the browser. Name the one concrete test: does Precedent surface a real accumulation cluster in that binder their own process hadn't already caught.

### 3:20–3:40 — Close
*Visual: homepage hero.*
Narration: restate the one-line positioning and the ask (1–2 US E&S casualty design-partner syndicates for the cohort).

---

**Before recording (updated 2026-12-15)**: re-checked against the live site. Clash XoL net-retention is confirmed shipped and live — safe to capture on screen as written in the 1:40–2:20 segment. The broker-facing one-pager referenced nowhere explicitly in this script is still not built; if added later, verify it is live before recording over it. Still re-check every screen capture again at actual recording time in case anything drifted since this note.

**Also not in this script, by design**: three other real tools shipped since this outline was drafted (a mechanistic look-alike graph on `mechanism-lookup/`, a Claims Triage verdict on `claim-watchlist/`, and a Cross-Syndicate Market Saturation Radar) are deliberately left out of this under-5-minute video for the same single-wedge reason given in `pitch-deck-outline.md`'s matching note — not because they're unfinished.
