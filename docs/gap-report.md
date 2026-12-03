# Gap report: build instructions vs the app

Checked against the code on branch `feature/master-data-shifts-review-utilization`, 02 Dec 2026. The matrix in section 1 of the build instructions was written from the live site. This report corrects it where the code has moved on.

✅ Existing · 🟡 Partial · ❌ Missing

## Corrections to the instructions' matrix

| Item | Matrix said | Actually |
|---|---|---|
| Arabic / RTL | ❌ titles only | ✅ language selector on every top bar and login page, full RTL layout, about 3,000 translated labels, plus an "Arabic labels" tab in Form Admin |
| Offline | not listed | ✅ forms filled offline stay on the device and sync on reconnect, with an "Offline – will sync" badge |
| Form engine for Housekeeping | 🟡 Catering only | ✅ the same engine runs the Housekeeping checklists (HK-DC-01/02, HK-TC-01/02, HK-UV-01), including Form Settings for the Section Head |
| Form re-checks | not listed | ✅ out-of-limit readings on re-check sections need a second reading; if that is still out, the record is flagged for inspection |
| Due-time schedule | 🟡 | ✅ every form has daily due times, and the "Today" view shows Overdue and Late per slot |

## Shared platform (before package 1)

| Requirement | Status | Where it is today |
|---|---|---|
| Global shell and menu | ❌ | 4 separate workspaces (`App.tsx` → `Operations.tsx` for Housekeeping, `DeptWorkspace.tsx` for the others) |
| My Tasks (cross-department) | 🟡 | "Today" tab inside each forms module only |
| My Approvals (one list) | 🟡 | "My sign-offs" (forms), "Requests & Approvals" (housing), the extract's own sign-off |
| Form lifecycle Amended / Resubmitted / Archived | 🟡 | Draft / In review / Returned / Approved; a returned record is edited in place and the earlier version is lost |
| NCR / corrective action engine | ❌ | the corrective action is a text box on the failing row |
| Shared service requests / work orders | 🟡 | Housekeeping-only "Service Requests" in `kfmc-operations-v1` |
| Notifications by role | 🟡 | a Housekeeping bell and Housing notices, each separate |
| Calendar | 🟡 | Housekeeping Task Board has a calendar view; nothing cross-department |
| Audit trail | 🟡 | Housekeeping Activity Log, form signatures, housing request log, each separate |
| Record detail with linked records | ❌ | — |
| Demo-mode banner | 🟡 | "Demo access · browser-local data" on the login page only |
| Support department (service desk, contractors) | ❌ | the "Support Services Management" login is view-only plus extract signing |

## Catering, Housekeeping, Housing

The instructions' matrix is accurate for these sections, except for the corrections above. Nothing has been built for packages 2–7 yet.

## Data stores today

| Key | Holds |
|---|---|
| `kfmc-dept-forms-v2` | form records, numbering, form registry (revisions, access, due times) |
| `kfmc-operations-v1` | Housekeeping tasks, roster, inventory, service requests, notices |
| `kfmc-housing-v3` | housing groups, units, residents, requests, waiting list, movements |
| `kfmc-food-extract-v2` | monthly extract per month |
| `kfmc-engine-v1` (**new, package 1**) | shared tasks, NCRs, service requests / work orders, notifications, audit log |

## Package 1 — shared engine (delivered)

**New screens** (in every department's menu, shown only to roles that use them):
- My Tasks
- My Approvals
- Corrective Actions
- Service Desk
- Audit Log (Executive and form admins)
- A record page with tabs: Summary · Tasks · Forms · Approvals · Findings · Attachments · Linked records · Timeline
- A notification bell in every top bar
- A demo-mode banner on every screen

**New proposed roles:** Support Coordinator (`scoord` / `scoord123`) and Support Technician (`stech` / `stech123`). They are labelled proposed because KFMC has not supplied Support job titles or forms.

**New data** (`kfmc-engine-v1`): tasks, NCRs (with repeat measurements), service requests / work orders, notifications and the audit log. Each record keeps its source record and a correlation id. Form records gain `versions` and `amendments`.

**Rules now enforced:**
- A form reading out of limit, or a step answered "No", raises an NCR on submit. It is raised once per cell and never duplicated.
- An out-of-limit reading on equipment forms (OPRP-RF-02, OPRP-RF-06, fryer, room temperature) also raises a work order to Support. For a cold room, the containment note puts its stock on hold.
- The failed reading is never overwritten. Corrections are new repeat measurements.
- An NCR can't go to verification without a repeat reading within the limit (or a correction note, for steps that were not done).
- Only the KFMC verifier can close an NCR (Food Safety Section, or Housekeeping Section Head). Closing the linked work order does not close the NCR.
- A returned form gives the submitter a correction task and keeps the returned version. Resubmitting completes the task.
- An approved record can be amended only with a reason. The approved version and its signatures are kept, and the chain runs again.
- Today's form schedule becomes tasks once per slot. The idempotency key is form + date + slot + header.
- Severity, correction times and response targets are samples, labelled "Pending KFMC confirmation".

**Still open from the shared-platform list:**
- Calendar
- Global shell (package 8)
- Merging Housekeeping's own Service Requests into the shared desk
- Archived state, PDF export and conditional fields in the form engine
- Notifications for overdue tasks (only NCRs and request response times escalate today)
- Decision buttons inside My Approvals (each item opens its record, where the decision is made)

## Package 2 — catering daily operation (delivered)

**New screens** (Food & Nutrition menu, shown by role):
- Daily Operation: create the operation, load and finalize demand per meal, release the plan, kitchen readiness
- Production Board: To Prepare → Preparing → Awaiting Verification → Released, with the production sheet and first-expiry-first-out (FEFO) issue
- Trays & Distribution: assemble, verify, dispatch, delivered or not served, collect
- Daily Catering Report: every line opens its records
- Patients & Diets: synthetic diet orders, selective menu worklist, diet manual
- Menus & Recipes
- Stores & Inventory: stock, receiving, movements, exceptions
- Monitoring Centre: CCP, OPRP, Hygiene, Food quality, Deviations, Verification
- Equipment & Calibration: cold rooms, thermometers, 2026 PPM plan

Executive users also see the Daily Catering Report.

**New roles** (from the brief; titles pending KFMC):
- Kitchen Supervisor (`ksup` / `ksup123`)
- Tray Line Staff (`trayline` / `tray123`)
- Clinical Dietitian (`dietitian` / `diet456`)

**New data** (`kfmc-catering-v1`): operations with meal sessions and demand, production batches, trays, trolleys, selective-menu selections, stock lots and movements, and synthetic patients. Diets, recipes and the 7-day cycle menu are code samples, labelled "Sample — pending KFMC menu".

**Forms filed by the operation:**
- Meal Traceability (F&N-MT), when demand is finalized
- Receiving of Chilled Products (OPRP-RF-01), when a delivery is recorded
- Tray Set-up / Transportation (CCP-CF-04), when a trolley reaches the ward
- Tray and Trolley Tracking (F&N-TTT), when trays are collected
- Selective Menu exceptions (F&N-SMR), on request

**Rules now enforced:**
- Release plan creates every task of the day once per role. Releasing again creates 0 new tasks.
- A batch is released only when every check its recipe needs has a reading on the official form, within the limit and signed by the Food Safety Specialist. A missing reading blocks release, and so does a failed one; a failed reading is fixed by a new record, never an edit.
- Expired or quarantined lots can't be issued. A lot held by an NCR is released only after the NCR closes.
- Chilled receiving above 5 °C quarantines the lot and raises an NCR. An expired delivery is rejected.
- A cold-room failure on Chilled Products Storage (OPRP-RF-02) puts that room's stock on hold.
- NPO patients get no oral tray. A tray can't be assembled until its dishes are released and its diet matches the current order.
- Only the Clinical Dietitian or Diet Technician can change a diet. A change after release updates demand, the trays and the batch quantities, and alerts the kitchen and tray line.
- Dispatching a trolley doesn't mark patients as served: each tray is recorded on the ward.
- Collection overdue (90 minutes, sample) alerts Tray Line Staff and the Head of Food Distribution.
- Form tasks covered by the released plan are no longer duplicated by the daily schedule.

**Still open:**
- Editing menus and recipes in the app (they are code samples until KFMC supplies them)
- A selective-menu choice made after release doesn't change the tray (a diet change does)
- Iftar / Sahoor variants of CCP-CF-04
- Dry-goods receiving form (F&N-DRY-RC) is not filed automatically
- Food evaluation "3 Not acceptable" raises an NCR through the existing form rule; it doesn't block anything

## Package 4 — ward inspection routing (delivered)

**What changed:** a Ward Inspection Checklist (F&N-WIC-2025) no longer raises one NCR per failing row. Each finding goes to the department that fixes it ([src/routing.ts](../src/routing.ts)):

| Finding | Goes to |
|---|---|
| Uncollected trays, undistributed meals, trolley not parked, tray waste in ward garbage | Catering distribution task (Tray Line Staff) |
| Missing patient name / date on fridge items | Catering labelling task |
| Food not belonging to patients, nutrition formula missing | Catering task (Nutrition Supervisor) |
| Pantry floor, table, cabinet, microwave / fridge not clean, waste not removed | Housekeeping cleaning task (Supervisor) |
| Spoiled / expired food in the fridge | Food safety NCR (Food Safety Specialist → Food Safety Section) |
| Fridge temperature not recorded / running warm, waiting trolley broken | Support work order |
| Pests | Pest-control request to Support (can be assigned to the outside pest company) |

The routing table is a sample — **Pending KFMC confirmation**.

**How each item closes:**
- **Tasks:** the owner records what was done, then the inspector checks it on the ward and closes it. When the inspector also owns the fix, the checklist's KFMC verifier (Food Safety Section) checks it instead, so nobody checks their own work.
- **NCRs and requests:** they follow their usual flow from package 1.
- **Progress:** the inspection record shows every routed item and "n/6 closed". The Monitoring Centre has a "Ward inspections" tab with the same count for every inspection.

**Also fixed (from package 2):** Tray Line Staff and Kitchen Supervisor now have My Tasks. A role without My Tasks (Food Safety Section) opens the tasks it checks from My Approvals.

**Still open:**
- Re-routing a finding to another owner after submission
- Routing for the Patient Meals Inspection (F&N-PMI) and the Daily Inspection Summary (F&N-DIS): these still raise one NCR per failing row

## Package 5 — patient discharge and room readiness (delivered)

**New screen:** Room Readiness in the Housekeeping workspace, with three tabs:
- Rooms: a board by ward
- Area register: risk level, shift pattern, frequency, daily and discharge checklist
- Discharges: a log with discharge-to-ready time

**New roles** (proposed; authorization Pending KFMC):
- Charge Nurse (`nurse` / `nurse123`): discharges, confirms rooms ready, admits
- Infection Control Practitioner (`ipc` / `ipc123`): requests UV disinfection
- Disinfection Technician (`uvtech` / `uv123`): the only role that can fill HK-UV-01

**New data** (`kfmc-rooms-v1`): rooms with their state and the discharge events. The area register is a code sample.

**Flow:** "Simulate discharge" is labelled as a simulation, with no HIS integration. It does four things:
- **Catering:** meals not yet dispatched are cancelled. A delivered tray still in the room is flagged, and Tray Line Staff get a collection task. The task closes itself when the tray is collected.
- **Housekeeping:** a terminal-cleaning task for the Team Leader, pre-filled. HK-TC-01 for critical areas (ICU), HK-TC-02 for the rest.
- **Infection Control** is notified for isolation rooms. Only that role can request UV, and only for isolation rooms. The request creates an HK-UV-01 task for the Disinfection Technician; no other role can fill the form.
- **Readiness gate:** the room goes Discharged → Cleaning in progress → Cleaned (awaiting verification) → Verified (awaiting nurse) → Ready. A cleaning task counts as verified once the Supervisor signs its checklist. The Charge Nurse's "Confirm room ready" stays blocked, with the reason shown, until every cleaning task is verified.

Damage found during the turnover can be reported as a work order to Support. "Simulate admission" puts a new synthetic patient into a ready room.

**Still open:**
- Routine cleaning tasks are not yet generated per room from the area register (the daily schedule still runs per form)
- KFMC quality inspection with a re-clean / re-inspect loop
- Monthly housekeeping certification
- Discharge from the Catering patient list (discharge starts from Room Readiness only)

## Package 6 — housing allocation and turnover (delivered)

**Unit states** now follow the brief: Available → Reserved → Under Preparation → Ready → Occupied → Under Restoration, plus Out of service. Older saved data is converted on load (Vacant → Available, Under maintenance → Out of service). The Housing dashboard shows a unit-lifecycle panel. The Daily Report still exports OCCUPIED / VACANT, as in the hospitals' format.

**New role:** HR Representative (`hr` / `hr123`). HR verifies eligibility (Eligible / Not eligible) on every accommodation and relocation request before the Planning Unit can decide. The rules are **Pending KFMC**.

**Flow:**
- **No double allocation.** A unit can be reserved only while Available and not held by another open request. This applies at Planning, for a specifically requested unit, and on the waiting-list plan.
- **Housing Administration approval** puts the unit Under Preparation. It creates a Housekeeping cleaning task, checked and closed by the Housing Supervisor, and a Support furniture and maintenance work order. The unit panel shows the items and "n/2 closed".
- **Housing inspection** by the Housing Supervisor is possible only when both items are closed. It makes the unit Ready.
- **Keys (8.10 / 8.6)** can be handed over only when the unit is Ready. The unit then goes Occupied and a Movement Log entry is written.
- **Evacuation (8.3), relocation and waiting-list moves** send the old unit to Under Restoration, with turnover cleaning plus a restoration work order when damage or missing items were recorded. The inspection makes it Available again, and it can't be allocated before that.
- **Utilities:** electricity and water bills per unit (amounts synthetic), with "Mark paid". Evacuation clearance is blocked while the resident has unpaid bills (8.10 §6).
- **Residents** can raise service requests (maintenance, furniture, pests) from the Service Desk, and see only their own.
- **Waiting-list score** is marked "rule Pending KFMC".

**Still open:**
- Periodic unit inspections (schedule and checklist "New — proposed")
- Allocation-to-move-in and turnaround-time KPIs on the dashboard
- Linking a resident complaint to a specific unit automatically

## Package 7 — monthly certification from verified records (delivered)

**Verified days:** the KFMC Food Safety Section verifies each day on the Daily Catering Report. This is blocked while any tray is still open. Verification freezes the meals actually served (delivered or collected trays), split into regular patients, children and special diets × breakfast, lunch and dinner.

**Monthly Extract:**
- **Reconciliation tab:** the contractor pulls the verified counts. Those cells become read-only, so they are no longer typed. The tab shows meals backed by verified records against meals on the contractor's statement without one, listed separately with the amount.
- **Disputes:** the contractor can dispute a verified count with a reason. The Food Safety Section accepts it (the claimed count is paid) or rejects it.
- **Gates:** the contractor accountant can't sign before pulling the verified days. The Head of Nutrition can't sign while a dispute is open.
- **KPIs & SLAs tab:** CCP/OPRP compliance, on-time delivery, meals served vs planned, NCRs, work orders within SLA and days verified, all from the month's records. Targets are Pending KFMC.
- **Fines:** the performance, equipment and operational fines are still shown, but struck through and **not deducted**, with their formulas marked Pending KFMC. A KFMC finance role can tick "KFMC has confirmed the fine formulas" to apply them.
- **Lock:** after the Executive Director signs, the extract shows "Certified and locked" and no figure can be edited.

**Still open:**
- Only Main Hospital patient meals have a digital daily record. Staff, water and companion meals and the other hospitals stay on the contractor's statement as unverified.
- Housekeeping (Zahran) monthly certification — only if KFMC confirms Zahran is certified monthly.
- Contractor scorecards (package 8).

## Status after package 7

| Package | Status |
|---|---|
| 1 Shared engine | ✅ delivered |
| 2 Catering daily operation | ✅ delivered |
| 3 Failed chiller (Demo 2) | ✅ works from packages 1 + 2: NCR, work order, stock on hold, repair doesn't close the NCR |
| 4 Ward inspection routing | ✅ delivered |
| 5 Patient discharge | ✅ delivered |
| 6 Housing allocation & turnover | ✅ delivered |
| 7 Monthly certification | ✅ delivered |
| 8 Global layer, executive drill-downs, contractors, compliance, calendar | ✅ delivered (see below) |

Acceptance checks (section 11): all 21 pass after package 8.

## Package 8 — global layer, drill-downs, contractors, compliance (delivered)

**Approach:** the two existing workspace shells (Housekeeping and the Food / Housing / Executive one) were kept rather than rebuilt as one shell. Every screen that already worked stays as it is. The cross-department layer is added to both:

- **Global search** in every web top bar. It covers form records, NCRs, requests and work orders, the user's own tasks, housing requests, residents and units, and synthetic patients. It shows only what the role can open, and each hit opens its record.
- **Breadcrumbs** in both shells (King Fahad Medical City / department / screen).
- **Calendar** in My work, as a week view. It shows the role's tasks with due times, the PPM week, catering days, discharges, housing move-ins and month end. Each entry opens its record.
- **Executive Dashboard** (Support Services Management): tiles across departments, Catering, Housekeeping and Housing. **Every number opens the records behind it.** The Food & Nutrition dashboard tiles now open their records too.
- **Contractors:** SMEH, Zahran, Rashid Pest Control and the facility maintenance contractor, each with a profile, obligations, a monthly scorecard from the records, open findings and repeated failures (the same finding more than once in 30 days). KPI definitions and targets are **Pending KFMC**.
- **Compliance & Audits:** the month's audit pack per department. It shows every official form with its records, approved / in review / returned / out-of-limit counts and audit-trail entries, and every number opens its records.
- **PPM → work orders:** each month, every area of the 2026 PPM schedule gets one Support work order. It is created once and due by the 7th, and an overdue one escalates through the SLA alerts.

**Who sees what:**
- **Executive:** Executive Dashboard, Calendar, Contractors, Compliance & Audits.
- **Food Safety Section:** Compliance and Contractors, under Settings.
- **Support Coordinator:** Contractors.
- **Housekeeping Section Head, Operations Manager and General Supervisor:** Compliance.
- **Everyone else except residents:** Calendar.

**Not done:**
- A department / facility switcher for users with access to several departments. Every demo account belongs to one department today; this needs the access model from KFMC.
- Merging Housekeeping's own Service Requests into the shared Service Desk.
- Turning the two shells into a single shell. Kept apart on purpose to avoid regressions; the shared layer gives the same menus and search.
