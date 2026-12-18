# Build prompt: Housing Units master data · Support Services rebuild · English/Arabic

Status per item: **Done**, **Partial** (works, with gaps listed) or **Deferred** (not built yet).
All data is synthetic. Values KFMC has not confirmed are labelled "Pending KFMC confirmation" and are never applied to money.

## Part 0: rules for every change

| Rule | Status | Notes |
|---|---|---|
| No dead screens | Done | Every Support role's menu was crawled (8 roles, every item), with no runtime errors. Old screen names (Approvals Inbox, Compliance & NCs, Corrective Actions) open their new home. |
| Master data CRUD with soft deactivate | Done | Housing hierarchy: `src/housing-master.ts`. Support master data: `src/ss-master.ts`. There is no hard delete. |
| Audit (who, when, old → new, reason) | Done | Housing master changes go to the housing audit (entity `master`). Support master data, penalty lines, waivers, work-order cost and rating go to the engine audit. |
| One source of truth for numbers | Done | `hkFigures(month)` and `closedMonth()` in `src/ss-data.ts`. Scorecards, Penalties, HK Extract, Management Pack and the Director's contractor strip all open on the last closed month and read the same score, deduction and checklist count. The scorecard says whether the score is frozen (extract signed) or live. |
| One role × action permission matrix | Done | `src/permissions.ts`. The Support sidebar and the master-data buttons are built from `can(role, action, resource)`. |
| Demo shortcuts only in DEMO_MODE | Done (unchanged) | "Switch to … & sign" shortcuts appear only when DEMO_MODE is on. |

## Part 1: no Arabic in English mode

| Item | Status | Notes |
|---|---|---|
| Bilingual literals removed from English screens | Done | Extract panels, housing forms 8.3 / 8.5, entry and department cards, sidebar footer, forms list and form admin, payment certificates. |
| `name_en` / `name_ar` fields and a record-name helper | Done | Every housing record has English and Arabic names. Sites, groups, buildings, floors and flats store both. The housing data version moved to 3, and the migration can run more than once safely. To keep the demo data under the storage limit, units and rooms store a name only after someone edits it. Until then `unitNamed` / `roomNamed` work it out ("Flat 101" / "شقة 101", "Bedroom 2" / "غرفة نوم 2"). Housing screens show names with `nameIn` (via `NameText` in `src/housing-r4-names.tsx`). Floor and unit edit forms have both name fields. |
| Missing Arabic shows the English name in grey with "translation missing" | Done | Housing master screens. Support master tables show Recorded / Missing for the `_ar` fields. |
| Print / PDF stays bilingual | Done | Certificates and Excel exports keep both languages. The language switch and the Arabic translation table are marked `data-bilingual`, which exempts them from the check. |
| Automated English crawl (`/[؀-ۿ]/` outside print views) | Done | Script: `encrawl.cjs`, covering 65 role/mode entries. See the test run section. |

## Part 2: Housing hierarchy (Site → Group → Building → Floor → Unit → Room → Bed)

| Item | Status | Notes |
|---|---|---|
| Six-level model, migration of existing data | Done | `normalizeMaster` runs once on load (masterVersion 2): 8 sites, buildings with designation, floors, and bed-space flats with their beds. |
| Merge the two Group 38 records | Done | G38F and G38S become one G38 with Families buildings (G38-A/B/C) and Single Female buildings (G38-SA/SB/SC). Request group references are remapped. |
| Codes generated from the parent and unique; code edits restricted | Done | Only the Planning Unit Head and the Housing Admin. Chairperson can edit codes. |
| Occupancy roll-up at every level | Done | |
| Tree navigator, breadcrumb, summary cards, children, Add / Edit / Deactivate | Done | |
| Unit detail tabs | Done | Details: edit with a reason, including names and meters. Rooms & beds: add, edit or deactivate a room with a reason. The bedroom count follows the active bedrooms. Maintenance: set Under maintenance / Blocked / Back in service with a reason, raise a request for the unit (it goes to the Maintenance Supervisor and the work-order engine), and the Maintenance Supervisor assigns and fixes. A request for an empty unit is closed by staff. Requests: the Coordinator starts a relocation or evacuation through the normal form. Utilities: add a reading or charge with `saveBill`. Inventory stays editable. Resident(s), Inspections and History are read-only. Master-data actions follow `canMaster`, so the Coordinator is view-only there. Workflow actions follow the housing matrix (`can`). Every change is written to the housing audit. |
| Grid and table views, filters, Excel export | Done | |
| Bulk import with error preview | Done | The template downloads; bad rows are listed and skipped. |
| Bulk edit with a reason | Done | |
| Role permissions | Done | Planning Unit Head and Admin. Chairperson: everything. Supervisor: units, rooms and beds. Maintenance Supervisor: Under maintenance / Blocked with a reason. Coordinator: view only. |
| Deactivation blocked by occupied units, open requests or make-ready | Done | The blockers are listed. |
| Allocation picker filters by designation, type, max occupants and active status | Done | `housing-rules.ts` eligibility uses the building's designation. |
| Bed-space allocation per bed: "Partially occupied (n/N)" | Done | |
| Daily Report and dashboards read the hierarchy | Done | Daily Report: groups are picked by site, then group code. It adds a By building table (code, name, designation) and sorts the Masterlist by building code → floor → unit code. The export uses group and building codes and adds site code, building name and unit code. Dashboard: one table goes Site → Group → Building (code and name), and groups expand to show their buildings. Charts and group tiles use group codes. Reports: tables are by site, group and building code. Inactive units and records are left out everywhere. |

## Part 3: Support Services rebuild

| Item | Status | Notes |
|---|---|---|
| One sidebar for every Support role | Done | OVERVIEW · OPERATIONS · CONTRACTORS · FINANCE · DEPARTMENTS · REPORTS · ADMIN, filtered by the matrix (`supportNav`). Contractor accounts see My Work, Service Desk, Findings and their extract. |
| Master data | Done | Contractors, contracts (versioned on renewal), price lists, manpower plan, penalty tables (Confirmed / Pending), KPI definitions (weights must total 100%), SLA targets, documents, service catalogue and teams. |
| Contractor documents | Done | Alerts at 30, 14 and 7 days. An expired document blocks the catering and housekeeping extract submission. |
| Service Desk as single intake | Done | Lifecycle New → Assigned → In progress → Done (evidence) → Verified → Closed, with Reopen. Added in this build:<br>• repair cost; above the threshold the Director must approve before verification<br>• resident 1–5 rating on close, which feeds the maintenance KPI<br>• closing writes back to the Housing maintenance record<br>• unassigned past the response target goes on the red list<br>• a new request takes its response and resolution targets from the service catalogue (active category, exact or "Pest control" → "Pest") and the SLA targets row for that category and priority; without a match the fixed hours apply (Urgent 2 h, High 8 h, Normal 48 h). Older requests keep their targets. The red list, the domain helper and the demo checks use the same response-target helper. |
| Catering PPM work orders | Done (existing) | One work order per area per month. |
| Inspections & Findings | Done | One list across departments with the NCR lifecycle (correction → KFMC verification → closed or reopened). A finding creates one draft penalty line on the contract's next open extract. |
| Departments: read-only with "Raise finding" / "Create work order" | Done | An action bar appears on every department view. |
| Monthly Extracts | Done | The existing per-step chain (role buttons, return with a reason, disputes on catering, final approval locks the month and produces the certificate) is unchanged. Confirmed penalty lines now deduct on both the housekeeping and the catering extract (a line confirmed after its month was approved moves to the next open extract). Adjustment lines (+ or −, with a reason) are added or removed by the Accountant or the Director before final approval, audited, change the amount before VAT and appear on the extract and the payment certificate. The Penalties screen opens on the newest month with draft lines, otherwise the last closed month. |
| Penalties & Waivers | Done | Penalty lines can come from a rule, a finding or manual entry, and are confirmed by the Accountant or Director. A waiver can be requested on any confirmed line. Bulk approve covers low-risk waivers. Waivers above SAR 10,000 (Pending KFMC confirmation) add an Executive Director step. An approved waiver marks the line Waived, or zeroes the damage on the HR clearance. |
| Director dashboard | Done | Tiles and the red list open filtered lists. New per-contractor strip: score, open findings, documents, extract status and penalty lines, each a link. "Waiting for you" is on the dashboard. |
| My Work | Done | Approvals waiting for the role, service desk items, findings and draft penalty lines. |
| Settings with an effective date, logged | Done | VAT base, red-list days, maintenance threshold, low-risk waiver amount and the Executive Director waiver threshold are versioned with an effective-from date; the value in force on a date is the latest version on or before it. Each new version and each KFMC confirmation is written to the audit (who, when, old → new, reason); the switches are audited too. History per setting on the Settings screen. Versions stay Pending until the Director marks them confirmed by KFMC; a pending VAT base is never applied to an extract. |

## Part 4: acceptance tests

Automated in `accept.cjs` (scratchpad). It calls the app's own modules through the dev server and also checks the screens.

| # | Test | Result |
|---|---|---|
| 1 | No Arabic in English mode | See the English crawl result |
| 2 | Units: site, group, Single Female building, floor, unit with 2 rooms / 4 beds; one bed allocated → Partially occupied (1/4); deactivation blocked; import 10 rows with 1 bad → 9 imported | Pass |
| 3 | Leaking tap: resident → work order → assign → work → cost → verify → rate & close → housing record closed, rating in KPI; unassigned past SLA on the red list | Pass |
| 4 | Catering PPM work orders | Pass |
| 5 | Finding → one draft penalty line; once confirmed, it deducts on the HK extract | Pass |
| 6 | November catering extract full chain with a return and the Executive Director step | Covered by the existing extract suites, not by the new script |
| 7 | SAR 520 damage waiver: only the Director decides, damage goes to 0; above the threshold, the Executive Director is added | Pass |
| 8 | GOSI expiring in 10 days → 14-day alert; once expired → extract submission blocked | Pass |
| 9 | HK score, deduction and checklists identical on Penalties, Scorecards, HK Extract and the Management Pack | Pass |
| 10 | Audit for penalty lines, waivers and service desk | Pass |

## Test run (2026-12-10)

| Suite | Result |
|---|---|
| Acceptance (`accept.cjs`, Part 4) | 27 / 27 pass |
| Regression: food · p2 · fdemo · sm · housing · ut · dm | 31 · 52 · 8 · 26 · 44 · 11 · 6 pass, 0 fail, no page errors |
| Support menus, 8 roles, every screen | No runtime errors |
| English crawl, 65 role/mode entries | 0 Arabic strings on screen. The one hit found ("Certificate letter (مشهد)") was fixed. Long sessions crash headless Chrome, so the last 13 entries were crawled one process each. |
| Arabic mode, Housing Units | Fully translated. Only resident names remain in English. 201 new Arabic dictionary entries. |
| `tsc` | Only the 2 errors that were already there (`operations-data.ts`, `Operations.tsx`) |
| `vite build` | Succeeds (the chunk-size warning was already there) |
