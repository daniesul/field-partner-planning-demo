# Fieldplan — Global Field & Partner Marketing Planning (Portfolio Demo)

> **PORTFOLIO DEMONSTRATION — SYNTHETIC DATA.** Every initiative, partner, person, budget, target and pipeline figure in this app is fictional.

An interactive recreation of a global field & partner marketing planning framework, originally built as a connected Google Sheets workbook and used across North America, EMEA and APJ. The app shows how strategic planning, investment governance, budget reconciliation, demand forecasting and leadership reporting work together as one operating model.

| # | View | What it demonstrates |
|---|------|----------------------|
| 01 | **Global Investment & Pipeline Overview** | Executive KPIs (initiatives, pending approvals, approved / executed / remaining investment, forecast MQLs and pipeline, target, coverage, gap) with filters for quarter, region, budget source, category and solution. Regional segmentation, investment mix by category × region, and pipeline vs. target by quarter. |
| 02 | **Global Initiative Plan** | The master register: search, filter, sort, four column sets (status & investment · classification · ownership & funding · expected outcomes) and a detail panel with rationale, audience, funding split, finance commitments and projected vs. actual performance. |
| 03 | **Investment Approval Workflow** | Draft → Submitted → Under Review → Approved / Rejected → Scheduled → Executed. A review queue showing each request's strategic case, funding source, expected outcomes, pipeline-to-investment ratio, and the effect of approval on coverage and on the budget pool. Live impact panel and decision log. |
| 04 | **Regional Budget Allocation** | Budget vs. proposed / approved / committed / actual by region, budget source, quarter and category; the $25,000 → $21,000 reconciliation example (+$4,000 released); an editable finance tracker (status, PO #, PO amount, actual spend, variance). |
| 05 | **Investment to Pipeline Planning** | Region × quarter coverage matrix (under-covered cells highlighted), MQL and pipeline coverage, approved vs. proposed contribution, separately reported influenced pipeline and deal registrations, and approve/reject decisions that update coverage instantly. Guided example: NA Q3 $10M target, $8.2M forecast → approve a $500K proposal → $8.7M, gap $1.3M. |

All five views read from one shared dataset held in React state. Approving, rejecting or reconciling anything recalculates every screen. **Reset demo** (top right) restores the original data. Nothing is saved; reloading the page also resets.

---

## Quick start

Requires **Node.js 20+** (`.nvmrc` included).

```bash
npm install          # install dependencies
npm run dev          # local dev server → http://localhost:5173
npm test             # run the calculation & workflow test suite (Vitest)
npm run build        # type-check + production build → dist/
npm run preview      # serve the production build locally
```

Other scripts:

```bash
npm run typecheck      # TypeScript only
npm run generate:data  # regenerate src/data/dataset.json from the seeded generator
```

## Deploy

The build is a static site in `dist/`. Routing is hash-based (`#budget`), so no server rewrites are needed.

**Vercel:** push the repo to GitHub → *Add New Project* → import it. `vercel.json` sets the framework (Vite), build command (`npm run build`) and output (`dist`). Or from the CLI: `npx vercel --prod`.

**Netlify:** push to GitHub → *Add new site → Import an existing project*. `netlify.toml` sets `npm run build` / `dist` and Node 20. Or drag the `dist/` folder onto app.netlify.com/drop after `npm run build`.

---

## Project structure

```
src/
  types/models.ts          Data model (Initiative, BudgetAllocation, RegionalTarget, Filters…)
  data/dataset.json        Synthetic dataset — the single source of truth
  data/index.ts            Loads the dataset; deep-copies it for reset
  lib/calculations.ts      All business logic: filters, spend states, allocation, budget
                           breakdowns, pipeline coverage, approval workflow, finance validation
  lib/calculations.test.ts Vitest suite (26 tests)
  lib/format.ts            Display formatting only
  state/store.tsx          React context: dataset, filters, decisions, finance updates, reset
  components/              Shell, filters, KPI tiles, chips, chart primitives, detail panel
  views/                   One file per view
  tour/                    Optional guided tour: steps.ts (the script), Tour.tsx (invite + spotlight), analytics.ts
  styles/index.css         Tailwind v4 theme tokens and component utilities
scripts/generate-data.ts   Seeded synthetic data generator
```

### Guided tour

A short, skippable walkthrough: a card invites first-time visitors (once per session) and a **Guided tour** button in the header restarts it. Each step switches to its view, spotlights one element and explains it; the Approvals step waits for the visitor to make a real decision.

- **Edit the wording or order** in `src/tour/steps.ts`. Each step has a stable `id`, a `route`, a CSS `target`, a `title` and a `body`.
- **Targets** are `data-tour="…"` attributes on the highlighted elements (`nav`, `filters`, `hero`, `kpis`, `view-header`, `approve-featured`, `reconcile`, `coverage-matrix`). Add the attribute to a new element, then point a step at it. A step whose target can't be found falls back to a centred card.
- **Analytics** (GA4, when the gtag snippet is present): `tour_invite_shown`, `tour_start` (`tour_source`: invite or button), `tour_step` (`step_index`, `step_id`), `tour_skip`, `tour_complete`, `tour_decline`. Register `step_id`, `step_index` and `tour_source` as event-scoped custom dimensions to report on them.
- Starting the tour resets the demo data and filters so the Approvals step always has a request to approve.

### How the model maps to the original workbook

| Workbook tab | App equivalent |
|---|---|
| Global Initiative Entry (request ID, approval & execution status, category, tier, solution, audience, segment, region/subregion, requestor, partner, budget name/source, AWS / marketing / other budget, finance tracker, PO #, goals & actuals, expected / influenced pipeline, deal regs) | `Initiative` |
| Budget Data (region × budget type × quarter) | `BudgetAllocation` (region × source × quarter) |
| Spend & In-Planning Summary, regional reporting tabs (budget / executed / approved / in-planning / remaining) | `budgetBreakdown()`, `overviewMetrics()` |
| Investment to Pipeline Planning (MQL & pipeline goal vs. forecast by region and quarter) | `RegionalTarget`, `pipelineCell()`, `pipelineMatrix()` |

## Calculation rules

Defined once in `src/lib/calculations.ts` and covered by tests.

| Term | Rule |
|---|---|
| **Proposed** | Requested amount on Draft / Submitted / Under Review requests. Shown as "in planning"; never deducted from budget. |
| **Approved** | Amount authorised at approval. Rejected requests are always $0. |
| **Committed** | PO amount raised with finance (PO Issued, Invoiced or Closed). |
| **Actual** | Final reconciled spend after execution. |
| **Draw on budget** | The most mature figure: actual → else PO → else approved. Cancelled with no actual = $0. |
| **Remaining** | Budget − draw. |
| **Variance** | Approved − actual (positive = funding released back to the pool). |
| **Forecast pipeline** | Expected *new* pipeline of approved, non-cancelled initiatives. |
| **Proposed pipeline** | Expected new pipeline of pending requests, shown separately. |
| **Influenced pipeline / deal-reg value** | Always reported separately and never added to new pipeline. |

**No double counting.** Each initiative's funding shares sum to 1. Dollar amounts are split across sources with integer rounding and the remainder goes to the largest share, so source-level totals always add back to the overall total. With a budget-source filter active, every measure shows only that source's share.

**Validation.** Finance updates are rejected if amounts are negative, non-numeric or above $5M, if a PO amount has no PO number, or if the initiative isn't approved. Over-commitment and overspend give a warning but are allowed. Ratios return "—" rather than NaN/∞ when the denominator is zero. Invalid workflow transitions (e.g. approving a draft) throw.

## Replacing the synthetic data

Everything is computed from `src/data/dataset.json`, so you replace one file:

1. Export your register, budgets and targets (e.g. from Google Sheets as CSV).
2. Transform them into the `Dataset` shape in `src/types/models.ts`:
   - `initiatives[]`: one per row. Map approval and execution statuses to the allowed values. `funding` is a list of `{ source, share }` whose shares sum to 1 (e.g. AWS budget $15K + marketing $5K → `AWS MDF 0.75`, `Regional Marketing 0.25`). `approvedInvestment` must be 0 unless approved.
   - `budgets[]`: one per region × source × quarter.
   - `targets[]`: MQL and new-pipeline targets per region × quarter.
   - `asOf`, `fiscalYear`, and `featured` (IDs of the reconciliation and pipeline examples shown in the guided callouts).
3. Run `npm test`. The integrity tests catch shares that don't sum to 1, approved amounts on unapproved records, missing budgets or targets, and similar issues.

To change region, source or category names, edit the unions and arrays in `src/types/models.ts`. TypeScript will flag every place that needs to follow.

To adjust the fictional scenario instead, edit `scripts/generate-data.ts` (envelopes, targets, coverage levels, featured examples) and run `npm run generate:data`. It is seeded, so the output is deterministic.

## Tech

React 19 · TypeScript (strict) · Vite · Tailwind CSS v4 · Lucide icons (via `react-icons/lu`) · Vitest. Charts are small dependency-free HTML/CSS components (`src/components/charts.tsx`) built for this monochrome-plus-lime design. They are scaled by value, so high-value, low-volume programs like executive dinners aren't dwarfed by lead counts. No backend, authentication, database or paid APIs.

Fonts: Archivo, Inter and IBM Plex Mono (Google Fonts, SIL OFL). The visual identity is original and only inspired by editorial sportswear sites. It uses no third-party brand assets.

## Outreach engagement measurement (Phase 3)

After the page view, the outreach tracker (`public/outreach.js`) also sends `engagement` messages for the same visit: cumulative measures for the current page load, so the Apps Script can tell a person reading from a link scanner. The Apps Script records and classifies them (Phase 2) but they never send an email by themselves, and the action-based notifications are unchanged. Only visitors who arrived on an outreach link are measured.

| Field | Meaning |
| --- | --- |
| `page_id`, `seq` | Random id for this page load; `seq` goes up with every message that carries a change. Duplicates are never sent. |
| `active_s` | Seconds the page was visible and the window focused. Hidden tabs, blurred windows, frozen or sleeping pages add nothing (gaps over 3 s are clipped). |
| `engaged_s` | The part of `active_s` within 10 s of a trusted input. Never more than `active_s`. |
| `trusted` | Count of trusted (`isTrusted`) pointer, touch, keyboard, wheel and assistive-technology click inputs, at most one per 250 ms (wheel: one per second), capped at 1000. Script-dispatched events are not trusted and never count. |
| `scroll` | Furthest scroll position reached, 0-100, as the share of the scrollable distance travelled. Counts only while trusted input is in progress or ended under 3 s ago, so a script calling `scrollTo()` does not count. |
| `auto` | Only when found: `webdriver`, `headless`, `bot_ua` or `other`. The user agent is tested in the browser and never sent. |

Messages go out at 5, 15, 30 and 60 active seconds, then every minute, and when the tab is hidden or the page is left (`sendBeacon`), at most 40 per page load. Nothing is collected about what was typed or where the pointer was.

**Rollback switch.** In `makeOutreach`, set `ENGAGEMENT_ON = false` (in `assets/site.js` of the portfolio and in `public/outreach.js` of both demos) to stop all engagement measurement and send exactly what was sent before Phase 3. A page can also set `window.DS_ENGAGEMENT_OFF = true` before the script loads. Measurement is also skipped, with no listeners attached, when the visitor has opted out of outreach tracking or engagement measurement, or the browser sends Global Privacy Control or Do Not Track.

**Privacy choices (notice-and-opt-out).** A script in the page head, `privacy-gate.js`, decides which of GA4, Microsoft Clarity, outreach tracking and engagement measurement may run. All four are on by default and there is no banner or prompt; the footer link "Privacy & Tracking Choices" opens `/privacy`, where a visitor can turn each off. Global Privacy Control and Do Not Track turn all four off automatically. The choice is kept for 12 months in the `ds_privacy` cookie, set by `/api/privacy` on the portfolio and shared with both demo sites. On `utm_campaign=outreach` links the recipient number is removed from the address bar before GA4 and Clarity load and is passed only to the outreach tracker. See `docs/privacy-and-tracking.md` in the portfolio repository for details and the remaining compliance risks. Configured retention: GA4 event and user data 2 months; Clarity strict masking with `utm_content` masked, 30 days for regular recordings, up to 9 months for selected recordings and 9 months for heatmaps. The 12-month limit on the outreach Google Sheet is a proposal only and is not enforced; the privacy notice says so.

**Tests.** ``npm test` runs the Vitest suite and then `npm run test:outreach` (`node --test tests/outreach-engagement.node-test.mjs tests/privacy-gate.node-test.mjs`)`. The suite includes a sync test: it fingerprints `makeOutreach` and fails when the three copies (portfolio `assets/site.js`, planning demo and estimator `public/outreach.js`) differ. If you change one on purpose, change all three and update `SYNC_FINGERPRINT` in all three tests.
