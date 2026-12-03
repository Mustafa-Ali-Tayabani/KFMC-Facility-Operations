# Food & Nutrition v2: changelog

This covers the "Form Ownership, Flow, Roles & Cross-Department Links (v2)" brief. Each item is marked **Done**, **Partial** or **Deferred**, with the reason.

**Where the code is:**
- `src/food-config.ts`: role flags, role names, a one-time rename of old role names in saved data
- `src/forms-data.ts`: ownership matrix, chains, and the start / submit / sign rules
- `src/events.ts`: event bus and staff-meal entitlements
- `src/FoodV2Views.tsx`: Cafeteria, Staff Register, event log, overdue sign-offs, Food Settings
- `src/catering-data.ts` and `src/CateringViews.tsx`: tray-line scan, Ward Nurse and Food Server steps
- `src/MonthlyExtract.tsx`: extract chain

**Verification:** an automated browser walkthrough checks (a)–(e) plus the chain rules; 30 checks pass with no console errors. The Housing suite (44 checks) still passes.

## Section 1: the three sign-off chains

| Item | Status | Notes |
|---|---|---|
| Chain A, B, C as printed on the forms | Done | A: owner → Food Safety Specialist (Noted) → Contractor Project Manager (Reviewed) → KFMC Food Safety Section (Approved). B: Storekeeper → Food Safety Officer, or the Specialist when merged → KFMC Food Safety Section. C: owner → Asst. PM → KFMC F&N Specialist (Clinical Dietitian) → KFMC Head of F&N Section. |
| Approve / Return / Reject | Done | Implemented in `signRecord` (forms-data), not only in the buttons. A signer can only act on their own step. Return needs a comment and goes back to the previous signer; from the first follower it goes back to the owner. Reject is only possible at the final step. |
| Out-of-limit value needs a corrective action and opens a non-conformity | Done | The corrective action was already required before submitting. The NCR is now owned by the form's owner and closed with evidence by the Food Safety Specialist (by KFMC when the owner is the Specialist). |
| Time limits | Done | Per-meal records must be noted by the end of that shift; every record must be approved within 2 working days. An overdue step reminds the current signer once and appears under "Overdue sign-offs" on the Support Services dashboard. |
| Food Safety Officer merge flag | Done | Food Settings: the Officer login is hidden and Chain B step 2 becomes the Specialist. |

## Section 2: form ownership matrix

| Item | Status | Notes |
|---|---|---|
| 2.1 Head Chef: CCP-RF-02, CCP-RF-03, OPRP-RF-05, fryer, oil | Done | CCP-02, CCP-03, fryer and oil are split by site: Kitchen is the Head Chef's, Cafeteria the Cafeteria Supervisor's. Each owner sees only their own due slots. |
| 2.2 Cafeteria Supervisor (flag) and on-duty staff meal count | Done | New form F&N-OSM, owned by the Cafeteria Supervisor (Chain A). Approved counts are pulled into the extract's On-duty staff line. **The layout is our sample — Pending KFMC.** With the flag off, the Head Chef owns these forms. |
| 2.3 Food Safety Team: monitoring forms | Done | Due times: per meal, 5×/day (05/09/13/17/21), 3×/day, per shift (1st/2nd), daily, and weekly ATP on Sundays. On CCP-CF-04 the Diet Technician and Food Server are co-owners: they capture data on a record the owner started, but can't start or submit it. |
| 2.3 Cleaning schedule: cleaning work assigned through the Staff Register | Partial | The Food Safety Team records the verification and the Staff Register lists the handlers. **Not done:** assigning cleaning tasks to people without a login. |
| 2.4 Specialist-side chains | Done | Hygiene (Specialist → Diet Technician → PM → Section), thermometer calibration (Diet Technician first), thermometer acknowledgement (issued → holder acknowledges), pest (contractor → Officer → PM → Clinical Dietitian), PPM (technician → Specialist verifies → PM → Section; monthly, first week). |
| 2.5 Storekeeper: Chain B on receiving and dry stores | Done | A rejected delivery is still handled at receiving, as in package 2. |
| 2.6 Nutrition Supervisor: Chain C | Done | Traceability (generated automatically, confirmed by the Supervisor), reasons for not distributing the menu (Food Server co-owner), tray and trolley tracking (Food Server co-owner; the Ward Nurse acknowledges undelivered trays), ward inspection, food waste, food evaluation. |
| 2.6 Food evaluation: joint evaluators (Specialist and PM) | Partial | The form follows Chain C. **Not done:** separate joint-evaluator signatures. |
| 2.7 Clinical Dietitian: diet orders and the patient meal inspection | Done | Only the Dietitian changes diet orders. The Patient Meals Inspection goes Dietitian → Asst. PM (review & action) → Head of F&N Section. |
| 2.8 Extract chain | Done | Accountant prepares → PM submits → Food Safety Section verifies the counts → Head of F&N certifies → Support Services Accountant checks → Director approves → Executive Director only above the threshold (sample SAR 1,000,000, set in Food Settings). Meal counts come from verified served trays and approved cafeteria counts. |
| F&N-DIS Daily Inspection Summary | Partial | Not in the matrix. Given to the Food Safety Team on Chain A and marked "Pending KFMC". |

## Section 3: roles

| Item | Status | Notes |
|---|---|---|
| New roles | Done | Food Server (mobile), Ward Nurse (mobile), Cafeteria Supervisor (behind the flag). The Clinical Dietitian already existed. |
| Renames | Done | Chef → Head Chef, Contractor Management → Contractor Project Manager, F&N Services Department → KFMC Head of F&N Section. Data saved in the browser is renamed once on load. |
| Merges | Done | Head of Food Distribution → Nutrition Supervisor. **Not in the brief:** we also merged the package-2 roles Kitchen Supervisor → Head Chef and Tray Line Staff → Diet Technician, because the brief's final role list doesn't include them. |
| Sidebar | Done | Owners see "My forms today", followers "Waiting for my signature". |

## Section 4: daily flow (task generation and patient flow)

| Item | Status | Notes |
|---|---|---|
| Daily form tasks from each form's frequency | Done | Each form's due times (above) create its daily tasks, with due / late status. |
| Escalation of overdue items | Partial | Overdue sign-offs go to the current signer and the Support Services dashboard. Missed form fills show as Late on "My forms today". **Not done:** escalating a missed fill to the next signer. |
| Patient flow from diet orders to the extract | Done | Diet orders → automatic diet census → bedside menu round (Food Server; reason when the menu isn't collected) → production plan → CCP records → tray line → dispatch (Diet Technician, CCP-CF-04 A) → ward arrival (Food Server, CCP-CF-04 B) → delivered / not served → Ward Nurse acknowledgement → collection → ward inspection → Dietitian inspection. Served meals reach the extract after KFMC verifies the day, which we kept from package 7. |
| Tray-line scan with allergy check | Done | The Diet Technician scans the patient label and each dish label. A dish with the patient's allergen, a dish outside the diet, or the wrong patient label is blocked and logged. |

## Section 5: links with the other departments

| Item | Status | Notes |
|---|---|---|
| 5.0 People Master | Done | The Staff Register lists Food handlers from the shared People Master (Housekeeping · Staff & Roster), with health-certificate expiry and last hygiene check. |
| 5.0 Location Hierarchy | Partial | Wards and rooms come from the Room Readiness area register, which Housekeeping also uses. **Not done:** the Housekeeping Location Hierarchy screen is not the source yet. |
| 5.0 Shift Planning | Deferred | Food uses the shift field on its forms. Reusing the Housekeeping roster needs Food shift patterns from KFMC. |
| 5.0 Service Requests and Activity Log | Done | Already one shared engine. Every event is also written to the audit log and the event log. |
| 5.0 Inventory | Deferred | Food stores keep their own model of stock lots with expiry (first-expiry-first-out issuing, quarantine). Merging them into the Housekeeping inventory needs a data migration. |
| 5.0 Contracts / extracts model for Zahran | Deferred | No Housekeeping extract data from KFMC yet. |
| 5.1 Discharge / transfer | Done | Ward Nurse or Dietitian → `patient.discharged`: the next meals are cancelled and the bed leaves the census; Housekeeping gets a discharge / terminal cleaning task. |
| 5.1 Isolation (ISO) flag | Done | `patient.iso_flagged`: trays are marked "ISO — disposable tray"; Housekeeping gets an isolation cleaning task. |
| 5.1 Dirty pantry / fridge | Done | `ward.pantry_issue`: a ward-inspection finding creates a request on Housekeeping's ward hallway & pantry checklist. |
| 5.1 Uncollected trays | Done | `trays.uncollected`: "Report uncollected trays" on Room Readiness alerts the Nutrition Supervisor and marks the ward's trays. **Not done:** a button on the cleaner and guard mobile home. |
| 5.1 Pest sighting | Partial | `pest.sighted`: the ward-inspection pest row creates a Housekeeping UV & fumigation task. **Not done:** a sighting on the Food pest sheet doesn't trigger it yet. |
| 5.1 Kitchen deep cleaning | Deferred | — |
| 5.2 New arrival / live-in → staff-meal entitlement; exit / live-out ends it | Done | `housing.movement_completed`. The Cafeteria screen checks a KFMC ID at the counter. |
| 5.2 Food handlers in housing; guest catering | Deferred | Pending KFMC, as the brief says. |
| 5.3 One maintenance work-order engine | Partial | Food equipment faults, PPM and Housing resident repairs (`maintenance.requested`) all create work orders in the shared engine. **Not done:** repair costs flowing into the extract's maintenance sheet; it is still typed. |
| 5.4 Extract approval chain | Done | — |
| 5.4 Overdue sign-offs and event log on the Support Services dashboard | Done | — |
| 5.4 Unified approvals inbox | Partial | My Approvals covers the extract steps. There's no Housekeeping extract, and Housing overrides are signed by the HPRR Chairperson, not Support Services. |
| 5.4 Compliance and KPIs | Partial | The package-8 compliance and contractor scorecards still apply. **Not done:** the new cross-department KPIs. |

## Section 6: build prompt extras and definition of done

| Item | Status | Notes |
|---|---|---|
| Arabic / RTL | Done | Arabic added for the new Food screens. **The translations need KFMC to check them.** |
| Bilingual print / PDF for every form | Done | English and Arabic labels side by side, values, corrective actions and every signature of the chain. |
| Reset demo data and demo banner | Done | Shared with Housing. |
| (a) One lunch service | Done | One ward served end to end with: an out-of-limit cooking temperature (corrective action → NCR → closed by the Specialist), a patient whose menu wasn't collected (with a reason), an allergy mismatch blocked at the tray line, and the Patient Meals Inspection approved. The extract's day count equals the meals served. |
| (b) Discharge | Done | Next meal cancelled and a Housekeeping cleaning task appears. |
| (c) Dirty pantry | Done | Housekeeping service request appears. |
| (d) Housing new arrival | Done | Staff-meal entitlement enabled. |
| (e) Extract | Done | Taken through the Support Services Director. |

**Test shortcut:** in the (a) script, batches are marked released directly. The release gate itself is still enforced and is covered by the package 2 demo.
