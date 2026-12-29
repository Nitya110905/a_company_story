# Session prompts

Every prompt sent to Claude Code (Opus 5.5) while building the FileSure "A company's story" page, in order and unedited. Times are IST.

## 1. Data audit of filings.json

_2026-12-29 18:47 IST_

I am building the "A company's story" page for FileSure (filesure.in), designed for CAs, lawyers, and business owners. Before writing any code, inspect the attached filings.json file for Tarangini Packaging Private Limited carefully.
List every single anomaly, inconsistency, missing record, or data quality issue you find—including:

1. Duplicate entries and inconsistent date formats
2. Mixed currency units (rupees, lakhs, crores) and any suspected unit mislabels
3. Missing financial years or missing annual returns
4. Revised/amended filings superseding original ones
5. Chronologically impossible event dates (e.g., repayments before loans, late filings)
6. Null financial_year fields

For each issue, propose a clear handling rule and a plain-English explanation we can show a business owner on the page. Do not write application code yet.

---

## 2. Architecture and UX plan

_2026-12-29 18:56 IST_

Based on our verified data audit above, propose a clean, minimal architecture and UX plan so this page feels ready to go live on filesure.in tomorrow.
Requirements are :
1. Tech stack: React + Vite + Tailwind CSS + Recharts (easy to deploy on Vercel/Netlify/GitHub Pages).
2. Clean separation of concerns: put all JSON parsing, validation, unit normalization, FY mapping, and anomaly detection inside pure functions under src/lib/, completely decoupled from UI components.
3. First-time-user clarity: a business owner should understand Tarangini Packaging's story in 60 seconds with zero instructions.
4. Visual style: clean, trustworthy fintech/regulatory design with generous spacing, clear typography, and restrained colors. Fully responsive (375px mobile to 1440px desktop, no horizontal scrolling).
5. Edge-case handling: include a small "Load / Paste Custom JSON" control so a user can test empty input, invalid/malformed JSON, and very long company names/descriptions gracefully without crashing.

Outline:
1. Folder structure and data flow (filings.json -> validator/normalizer -> anomaly engine -> UI).
2. Page sections in order (60-second summary/KPIs, Revenue & Profit chart, Year-by-Year story timeline, Data Quality & Issues Found panel, and Filterable Raw Filings).
3. How each anomaly (duplicate S1081, revised S1171 vs S1166, missing FY 2020-21, suspected unit error S1239, impossible loan date S1190, null financial_year events) will appear visually.

Wait for my approval before writing code.

---

## 3. Plan approval and decisions

_2026-12-29 19:02 IST_

Approved, this architecture is clean and well-structured. Here are my decisions:
TypeScript : Yes, use TypeScript. It will keep the pipeline step contracts explicit and easier to verify.
Timeline order: Oldest first - Reads best as a chronological company story.

FY 2023-24 (S1239) default: Show corrected (₹8.91 Cr) by default with a visible amber flag, plus a toggle to view the raw reported figure (₹8.91 L).

Agreed on keeping capital_inr neutral and not labeling FY 2019-20 as "late" due to COVID-era extensions. Hold off on writing code until I send the build requirements next.

---

## 4. Build the data layer (src/lib/)

_2026-12-29 19:08 IST_

That toggle behavior looks great. One tiny detail: make sure the "profitable in 6 of 8 years" copy explicitly says "6 of 8 reported years" so it doesn't hide the missing FY 2020-21.
Now go ahead and build the data layer in src/lib/ first—do not build the UI yet. Write pure, modular TypeScript functions matching the plan above that:

1. Safely parse and validate any input JSON, returning friendly structured errors for empty input, invalid JSON, or missing required fields.

2. Normalize all dates to ISO (YYYY-MM-DD) and handle DD/MM/YYYY strings like S1081's "29/10/2019".

3. Deduplicate exact duplicate IDs (S1081) while logging a data note.

4. Convert all revenue and profit figures into a single base unit (whole INR) internally, with a clean formatter for Indian Lakhs/Crores in the UI.

5. Handle S1166 vs S1171 (FY 2021-22) by using the revised filing (S1171) as official while keeping S1166 attached as a superseded revision with the exact delta (+₹10L revenue, −₹1.7L profit).

6. Flag S1239 (FY 2023-24) as a suspected unit mislabel (lakhs instead of crores), providing both the corrected value (₹8.91 Cr revenue / ₹77L profit) and the raw reported value so the UI can toggle between them without silently altering data.

7. Insert an explicit missing-year gap for FY 2020-21 instead of coercing it to 0.

8. Map event filings with financial_year: null (S1001, S1077, S1102, S1130, S1131, S1190) to the Indian Financial Year (Apr–Mar) derived from their filed date, and flag S1190 as chronologically impossible (repaid 2019-06-30 before S1102 was registered 2020-01-20).

9. Output a structured dataQualityReport (or issues) array and a chronological yearlyStory array.

Also add Vitest unit tests under src/lib/__tests__/ covering filings.json plus empty, malformed, and long-string test cases, and run them to show me the output.

---

## 5. Build the frontend UI

_2026-12-29 19:33 IST_

Now build the frontend UI using React + Vite + Tailwind CSS + Recharts, importing only from src/lib/index.ts and passing today's date (new Date()) as asOf. 

1. Header & 60-Second Executive Summary: Company name ("Tarangini Packaging Private Limited"), a crisp one-line plain-English story headline, key KPI cards (Latest Revenue, Latest Profit, Profit Margin, Years Active, Data Issues Flagged), and a clean button/drawer to upload or paste custom JSON (or reset to the sample). Make sure the summary explicitly says "6 of 8 reported years" so it doesn't hide the missing FY 2020-21.

2. Interactive Revenue & Profit Chart: Built with Recharts, displaying values in Crores/Lakhs with clean tooltips. Visually distinguish:

-The missing gap for FY 2020-21 (no zero spike, broken line or hatched empty slot).

-The revised filing for FY 2021-22 (S1171).

-The suspected unit-error year FY 2023-24 (S1239) with a "Show as filed" toggle mirrored on the chart (keeping the chart scale fixed when toggled so the drop is clearly visible).

Wait for my review before building the timeline, issues panel, and raw filings table.

---

## 6. Complete the page

_2026-12-29 19:46 IST_

Great. Now build further to complete the page:

1. Year-by-Year Company Story (oldest first): A clean vertical timeline from incorporation through FY 2024-25 (plus the FY 2025-26 "awaited" note) turning filings into plain-English milestones. Clicking a year expands its underlying filings.

2. Data Quality & Transparency Panel: A dedicated section listing every problem we found in the data, why it matters, and exactly how the page handled it—written for a non-technical business owner. Mirror the "Show as filed" toggle for S1239 on its amber issue card so both toggles stay in sync.

3. Filterable Raw Filings: Desktop table and mobile card layout, with the merged duplicate (S1081) and replaced revision (S1166) clearly marked under a toggle.

4. Graceful Edge-Case States: Clean empty state, helpful error banner for invalid JSON, and proper wrapping/truncation for very long company names or filing descriptions.

5. Mobile Polish: Ensure everything stacks cleanly at 375px width with readable fonts, touch-friendly controls, and zero horizontal overflow.

---

## 7. Audit and fix the running app

_2026-12-29 20:25 IST_

Good. Now, audit the running app against these exact checks and fix anything you find:

1. Trace FY 2016-17, FY 2021-22, and FY 2023-24 from raw filings.json all the way to the UI cards and chart. Confirm the exact math and units match.
2. Verify that FY 2020-21 is never coerced to 0 in charts, KPIs, or growth percentages.
3. Test these three edge cases live: (a) empty JSON/file, (b) invalid JSON syntax, and (c) a 200-character company name and filing note.
4. Check the mobile layout (375px width) for any clipped chart labels, cramped KPI cards, or horizontal scrollbars.
5. Tighten any cluttered copy or technical jargon so a business owner understands it immediately.
6. Optionally lazy-load the Recharts component so npm run build completes without the chunk-size warning.

---

## 8. Write the README

_2026-12-29 21:41 IST_

Write a clean, concise README.md for this repository containing:

1. A short description of what the app does and a placeholder for the live link.
2. Architecture overview (data flow from filings.json → src/lib/ normalization & anomaly engine → React UI).
3. A clean summary table of every data anomaly found in filings.json and how we handled each one.
4. Local setup commands and deployment steps for Vercel/Netlify/GitHub Pages.
5. A reminder note about the ai-chats/ folder.

Run npm run build and confirm it succeeds with zero errors or warnings.

---

## 9. Collect the session prompts

_2026-12-29 21:59 IST_

I want the entire session prompts in one md file inside ai-chats

