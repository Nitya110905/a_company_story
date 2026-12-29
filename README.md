# A company's story — FileSure

A single page that turns a company's raw regulatory filings into a story that a CA, lawyer or business owner can read in about 60 seconds. It shows revenue and profit by year, a year-by-year timeline, every data problem we found and how we handled it, and the full filing list.

The sample data is a fictional company, **Tarangini Packaging Private Limited** ([filings.json](filings.json)). Visitors can also paste or upload their own JSON, which is read in the browser and never uploaded.

**Live demo:** 

## Architecture

```
filings.json
   │
   ▼
src/lib/  ── pure TypeScript, no React, never throws
   parse → validate → dedupe → fyMapping → revisions → units → coverage → chronology → story
   │        each step: (filings) → { filings, issues }
   ▼
runPipeline(input, { asOf }) → { ok: true, story } | { ok: false, error }
   │
   ▼
src/hooks/useCompanyStory.ts  ── holds the current story, loads new input, keeps the last good data on error
   │
   ▼
src/components/  ── React UI, imports only from src/lib/index.ts
   Header · Summary (60-second story + KPIs) · FinancialsChart (lazy-loaded Recharts)
   Timeline · IssuesPanel (data quality) · RawFilings · DataSourceDrawer (paste/upload)
```

- **Money** is stored as whole rupees, using exact decimal arithmetic. It is displayed in Indian lakh/crore format (₹18.4 L, ₹11.25 Cr).
- **Financial years** run April–March. If a filing has no year, it is placed in the year its filing date falls in.
- **`asOf`** is today's date, passed in by the UI. It decides whether a missing filing is overdue or not yet due.
- **Every problem becomes an `Issue`** carrying a plain-English explanation, why it matters and what the page did about it. The UI shows these without changing them.
- One **"Show as filed"** setting controls the chart, the timeline and the issue card together.

## Data anomalies in filings.json

| # | Records | What we found | How the page handles it |
|---|---|---|---|
| 1 | S1081 ×2 | The same filing appears twice. The only difference is the date format (`29/10/2019` and `2019-10-29`). | Merged into one record. The extra copy is hidden behind "Show merged and replaced records" and labelled. |
| 2 | S1081 | A date is written `DD/MM/YYYY` instead of ISO. | Read as 29 Oct 2019. The filings table shows how it was originally written. |
| 3 | All accounts | Amounts are in mixed units: rupees (FY 2016-17), lakhs, and crores (FY 2022-23). | Everything is converted to whole rupees and then shown in lakh/crore format. |
| 4 | S1239 | FY 2023-24 is labelled "lakhs" but is almost certainly crores. Taken literally, revenue drops 99% and then jumps 126×. | Shown corrected (₹8.91 Cr) with an amber flag. "Show as filed" shows ₹8.91 L, and the chart's scale stays fixed so the jump is visible. |
| 5 | S1166 → S1171 | FY 2021-22 accounts were revised: revenue +₹10 L, profit −₹1.7 L. | The revised figures are used and the change is shown. The original is marked "Replaced by S1171". |
| 6 | — | No accounts for FY 2020-21, although the company changed directors that year. | Shown as a hatched gap, never as zero. FY 2021-22 growth is measured against FY 2019-20. |
| 7 | — | Annual returns missing for 6 years (FY 2018-19 to 2021-22, 2023-24, 2024-25). | Marked "not found" in the filing checklist, with a note to check the MCA portal. |
| 8 | — | Nothing yet for FY 2025-26 (accounts were due 30 Oct 2026, annual return 29 Nov 2026). | Shown as "due, not yet seen", not as missing. |
| 9 | S1102, S1190 | Loan repayment (30 Jun 2019) is dated before the loan was registered (20 Jan 2020). | Flagged as records that disagree. Loan status is "unclear", and the repayment is shown under the loan. |
| 10 | S1001, S1077, S1102, S1130, S1131, S1190 | `financial_year` is null. | Year worked out from the filing date. In the table it is shown in italics with †. |
| 11 | S1014 | FY 2016-17 covers only about 8½ months (incorporated 11 Jul 2016). | Marked as a part year, so growth from that year isn't read as like-for-like. |
| 12 | S1190, S1129–S1131 | Records are not in date order in the file. | Sorted by date before anything is built. |
| 13 | S1129 | FY 2019-20 accounts were filed on 12 Jan 2021. | Deliberately **not** called late: filing deadlines were extended during COVID. |
| 14 | S1001 | `capital_inr` is the only capital figure. | Shown neutrally ("Capital recorded"), with no conclusions drawn from it. |

The data layer also handles invalid JSON, empty files, missing fields, unknown form types and ambiguous dates. These cases are covered in [src/lib/\_\_tests\_\_/](src/lib/__tests__/).

## Local setup

Requires Node 22.12 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # Vitest: data-layer tests
npm run build      # type-check + production build into dist/
npm run preview    # serve the built site locally
```

## Deployment

The build is a static site in `dist/`. `vite.config.ts` sets `base: './'`, so the same build works at a domain root or in a sub-folder.

**Vercel:** import the repository. Vercel detects Vite automatically (build command `npm run build`, output directory `dist`).

**Netlify:** import the repository and set the build command to `npm run build` and the publish directory to `dist`. With the CLI: `npx netlify deploy --prod --dir=dist` after building.

**GitHub Pages:** in *Settings → Pages*, set the source to **GitHub Actions**, then add `.github/workflows/deploy.yml`:

```yaml
name: Deploy
on: { push: { branches: [main] } }
permissions: { contents: read, pages: write, id-token: write }
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: github-pages
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: npm }
      - run: npm ci && npm run build
      - uses: actions/upload-pages-artifact@v3
        with: { path: dist }
      - uses: actions/deploy-pages@v4
```

## AI chats

The full AI conversation history used to build this project is in [`ai-chats/`](ai-chats/):
- [`ai-chats/session-prompts.md`](ai-chats/session-prompts.md) — all prompts in order with IST timestamps
- [`ai-chats/claude-code-session.md`](ai-chats/claude-code-session.md) — raw Claude Code session export
