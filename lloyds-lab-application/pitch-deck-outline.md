# Precedent — Lloyd's Lab Cohort 18 pitch deck outline (≤10 slides)

Not part of the public website. A working outline for the actual application packet (deck + video), built from facts already verified live on the site — nothing here should state a number that isn't independently checkable at the linked page.

**Wedge decision (resolved 2026-12-12):** This deck leads with **Theme 1, Casualty Accumulation Intelligence** — the Accumulation Engine / Binder Drift & Clash XoL framing already throughout this outline — not Theme 3 (Emerging Liability & Frontier Risk / Silent AI) as the primary ask. This deck never mentioned Silent AI as a lead pitch in the first place; this note makes that choice explicit rather than leaving it implicit. Silent AI stays a real, tracked accumulation category *inside* the Engine (see `silent-ai-exposure/` on the live site) — a supporting signal, not a second, competing pitch that would dilute the Theme 1 ask. Rationale: the Engine, the backtest, and the Clash XoL math this deck leans on are all built for casualty accumulation specifically; Silent AI has real tracked data (SEC 10-K AI-dependency, AI-agent docket tracker) but no comparable backtest or treaty-math depth yet, so leading with it here would overstate how far that side is built.

---

## Slide 1 — Title
**Precedent** — the peril-intelligence layer that sits downstream of your binder and bordereaux tools.
*Casualty Accumulation & Emerging Liability Engine, for Lloyd's **US** E&S Casualty syndicates.*
*The one test this pilot runs: find a real, verified accumulation cluster inside a design-partner's own US E&S casualty binder — one their own exposure-management process hadn't already caught — before it becomes a renewal-season clash.*

## Slide 2 — The 2027 problem (not a 2030 one)
- Rates softening, social-inflation verdicts climbing, PFAS/AI exclusions leaking silently into active renewals.
- An Exposure Manager finds a correlated accumulation across insureds only after a clash event, by accident.
- **Delegated Authority makes this worse, not just slower**: a large share of US E&S casualty runs through coverholders, whose bordereaux arrive monthly, in arrears, as inconsistent spreadsheets. Whether two different coverholders just stacked $30M of limit on the same corporate parent, or the same emerging peril, across separate binders, is genuinely manual and broken today — exactly the oversight gap Lloyd's uplifted managing-agent oversight and the Claims Hurdle Principle now hold managing agents accountable for.
- Precedent finds it at renewal, before the clash — same real data, read automatically across a whole book instead of one file at a time.

## Slide 3 — What it actually is (not another bordereaux tracker)
- Mastery AI / PolicyCheck structure *what's inside* your binders and wordings.
- Precedent tells you which *external* scientific, regulatory, and litigation forces are about to hit those same policies — composable downstream of those tools, not competing with them.

## Slide 4 — Live demo, in one screenshot sequence
Upload bordereau → entity resolution (GLEIF + EPA FRS) → automated peril match across the whole book → one real accumulation cluster found, dollar total shown gross AND net-of-signed-line.
*(Use real screenshots from [portfolio-accumulation/](https://bruk0721.github.io/precedent/portfolio-accumulation/) — do not restage with a different, cleaner-looking fake result.)*

## Slide 5 — The honesty discipline (this is the differentiator)
- 100.0% recall on the real 6-category backtest, stated plainly — stated plainly, not hidden. [methodology/](https://bruk0721.github.io/precedent/methodology/)
- 6 real tracked categories, 18 real negative controls.
- Two categories (glyphosate, opioid) show a real *lag*, not a lead — reported as a miss, not spun as a win.
- "Verified Clear" vs. "Unresolved Footprint" — never claims an unmatched entity is confirmed clean.
- **Important framing correction, made after a sharp catch on our own site: do not call the 13/18 figure a "false-positive rate."** Those 13 negative controls have not formed a federal MDL *as of this snapshot* — that is a point-in-time status, not a closed outcome, since an MDL can form years after a substance first crosses this threshold (talc's own MDL took years, PFAS took roughly two). Say it this way on the slide: "13 of 18 negative controls have not converted to an MDL yet — this can only improve for the signal's credit over time, never worsen, since none of the 6 real positives can un-happen." This is right-censoring, and naming it by its real term is itself part of the honesty pitch.
- Tried to narrow that still-open count with a real mechanism+citation-velocity combined signal; the real backtest result was a modest narrowing (12/18 still open) at best, and worse (16/18 still open) with a mechanism-match override added — reported honestly here rather than only mentioning the attempt that looked better. [data-pipelines/gate1_mechanism_citation_backtest_pipeline.py]
- **The 13/18 and 9/18 still-open counts belong to the upstream scientific watchlist (Emergence Signal), not to what an underwriter actually sees.** Say this explicitly, don't assume the reviewer infers it: Emergence Signal is a deliberately wide net — a shortlist of topics an Emerging Risks Committee should watch, nothing more — and it feeds *into* the Accumulation Engine, which then narrows it through real entity resolution, wording/exclusion checks, and limit stacking before anything reaches a renewal decision. The number a CUO acts on is the Engine's final cluster count, not the watchlist's own hit rate. One slide-4-style screenshot showing that narrowing step (wide watchlist in, one verified cluster out) does more here than any amount of restating the number.
- **US data only — said plainly, not left for a reviewer to discover.** Every live feed (CPSC, EPA, OSHA, SEC EDGAR) is a US federal source. One real UK layer exists (UK OPSS product-safety data); zero EU layers. A non-US insured in a bordereau resolves to "Unresolved Footprint," never a guessed match. This is exactly why the pilot ask (Slide 10) is scoped to US E&S casualty binders specifically, not "any Lloyd's book."

## Slide 6 — Underwriting action, not just a red flag
- Structure: targeted exclusion endorsement instead of walking from the account.
- Deploy: a real "Green Light" clean-account signal inside a noisy NAICS sector — the point isn't just catching bad risks, it's proving which accounts inside a "toxic" NAICS code are actually clean, so a syndicate can write that premium with confidence while competitors blanket-decline the whole code. Lloyd's Lab's own public alumni metric is new Gross Written Premium unlocked (a $626M+ figure has circulated in Lab materials) — frame this the same way: capacity unlock, not just a decline machine. *(Verify that exact figure against Lloyd's Lab's own current published materials before stating it on a slide — it was not independently re-checked against a live source while drafting this outline.)*
- Net Retained Tail Loss: your own Clash XoL treaty terms applied to the real clash total — what's actually left on your book after reinsurance, not before it. **Confirmed shipped and live** (`portfolio-accumulation/`'s Clash XoL / net-of-treaty retention calculator) — no longer a "may be mid-build" item.
- **Reinsurance & PMD capital-relief evidence addendum, confirmed shipped and live**: the same PMD & Board Evidence Brief export now closes with a one-page summary a reinsurer or PMD reviewer would actually ask for — % of insureds with zero overlap on any tracked pre-MDL cluster, % carrying a verified absolute exclusion, % with real unexcluded/silent exposure — all tied to the same SHA-256 index-version hash as the rest of the brief. Pure re-packaging of numbers the Engine already computes, not a new model.

## Slide 7 — Why free government data isn't the moat
- The moat is the cross-agency ontology (one chemical/peril mapped across EPA/FDA/CPSC/SEC/litigation codes) and the point-in-time backtest archive — not the raw feed itself.
- Every report stamps a real content hash + real data timestamp — reproducible months later under model-governance review (PRA SS1/23-relevant).

## Slide 8 — 10-week cohort plan
**Scope, stated up front: one or two US E&S casualty binders, from a mentor syndicate's own book — not a general-purpose, any-geography pilot.**
- Week 1–2: zero-exfiltration pilot — a mentor syndicate runs a real anonymized US E&S casualty binder client-side, nothing leaves their browser.
- Week 3–6: calibrate Clash XoL net-retention math against a real renewal slip from that same binder.
- Week 7–10: Demo Day output — one real, anonymized accumulation cluster found inside that design-partner syndicate's own US E&S casualty book, that their own process hadn't already flagged.

## Slide 9 — Who else it's for (not just Exposure Managers)
- Broker-facing: the real, live **client-facing risk-advisory summary** export (`portfolio-accumulation/`'s "Download client-facing summary" button) — re-renders one flagged insured's already-computed real finding in plain language for a broker to hand that client, never inventing a new reason or softening the real finding.
- Underwriter-facing: a real, live 10-second pre-quote check before binding a new account, combining this same engine's peril-match, GLEIF/EPA FRS entity resolution, and Claim Watchlist outputs into one PASS/FLAG/UNRESOLVED verdict.
- **The competitive white space, stated once, plainly**: Lloyd's Lab's marquee wins to date cluster in Property/Cat (Optalitix, FloodFlash), Marine/Cargo (Parsyl), Cloud/Cyber (Parametrix), and Carbon (Kita). US E&S Casualty Accumulation across messy, in-arrears delegated-authority binders has no dominant Lloyd's Lab champion yet — which is exactly why Lloyd's wrote Cohort 18's Theme 1 (Casualty Accumulation Intelligence) and Theme 3 (Silent AI) in the first place. Say this once, directly, rather than leaving a reviewer to infer it.

## Slide 10 — Ask
- One or two design-partner syndicates writing **US E&S casualty** business, willing to run a real, anonymized binder through the zero-exfiltration pilot during the cohort.
- One concrete, measurable test, not a product tour: does Precedent surface a real accumulation cluster in that binder that the syndicate's own exposure-management process hadn't already caught, before it becomes a renewal-season clash.

## Slide 11 — Phase 2 / Lab roadmap (one line, don't dwell)
*Visual: a single quiet bullet, not a feature wall — this slide exists so reviewers know range exists without diluting the Theme 1 ask above.*
"Already built in R&D for Lab expansion: AOP-Wiki pre-complaint mechanistic look-alikes, a Claims Triage verdict for FNOL/TPA teams, and a `k>=3` blinded cross-syndicate saturation radar." Say it once, move on — do not open a Q&A rabbit hole on any of the three here.

---

**Note on slides 4, 6, 9, and 11 (updated 2026-12-15, resolved)**: re-checked against the live site. Clash XoL net-retention and the Reinsurance/PMD evidence addendum (Slide 6) are both confirmed shipped and live. Slide 9's broker-facing line now correctly points at the real, live client-facing risk-advisory summary export instead of the never-built one-pager. Three other real, live, shipped tools (Mechanistic Lookalike Graph, Claims Triage, Market Saturation Radar) are deliberately kept OFF the main Theme 1 narrative — they target different buyers (Claims/TPA, not Exposure Management) or would invite unnecessary skepticism (Market Saturation has 0 live syndicates) or read as R&D depth rather than a Day-1 underwriting rule (Mechanistic Lookalike) — and are instead given exactly one line each on the new Slide 11, so the deck gets credit for technical range without breaking Theme 1 focus. Before finalizing, re-check the live site once more to confirm nothing has drifted since this note.

**Framing to use, phrased honestly (the Optalitix/InsurX angle)**: Lloyd's Lab's strongest operational alumni won by posting quantified, market-wide friction-removal numbers (Optalitix: a catastrophe-reporting tool now used across 81 syndicates; InsurX: smart-follow placement cut from two weeks to 15 minutes, across 17 managing agents). Precedent's honest equivalent claim, once the pilot has run, is a real before/after number from the design-partner syndicate itself — *"cut quarterly coverholder bordereau accumulation review from N hours of manual spreadsheet cross-referencing to under a minute, in-browser, with zero data leaving the syndicate"* — but that N must come from what the pilot syndicate itself reports, never an assumed or borrowed figure from another company's case study. Do not state a specific hours-saved number on a slide until a real design partner has given one.

**Self-check before Pitch Day (the "vitamin" traps to not fool ourselves on)**:
1. *Brokers won't adopt this voluntarily.* A broker's job is to get the deal bound fast; a tool that might surface a federal filing that kills their own placement is not something they'll run on their own clients unless a syndicate requires it, or it unlocks capacity on a risk that would otherwise be declined. Slide 9's broker one-pager is downstream of a syndicate adopting this first, not a path to adoption on its own.
2. *Nobody buys "a 2031 science alert."* If Precedent reads as "here's a PubMed spike that might become a lawsuit in 5 years, with 9-13 of 18 negative controls still open as of this snapshot," underwriters will ignore it — they're judged on this year's combined ratio. This is exactly why Slide 5's two-tier framing (wide scientific watchlist feeding a narrower, wording-aware Engine output) has to land clearly: the painkiller is "these accounts on your active binder already have accelerating real filings, and N of them have no exclusion," not the raw watchlist signal.
3. *It is still a hypothesis until a real syndicate runs a real book.* Everything here is tested against a benchmark and sample data. The 10-week pilot (Slide 8) is not a demo of a finished product — it is the actual test of which specific output a real Casualty CUO or Exposure Manager would pay for. Do not oversell Pitch Day readiness past what the benchmark honestly supports; the ask in Slide 10 is explicitly to go find that out with a real design partner, not a claim that it's already proven.
