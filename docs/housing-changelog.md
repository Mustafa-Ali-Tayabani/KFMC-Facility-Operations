# Housing: fix and enhancement changelog

This covers the "KFMC Facility Operations: Housing Department Fix & Enhancement" brief. Only Housing screens changed. The shared pieces that changed are:

- the login chips, which now list every role of a department
- the demo banner, which now has a reset button
- the executive Housing tiles, which use the new unit statuses

The other departments' earlier end-to-end demos still pass.

**Data:** the Housing store is now `kfmc-housing-v4`. The seed is the same deterministic one as before, so Kareem Thomas (HR-2026-0396), row 029 and row 005 are unchanged. Browsers that used v3 start again from fresh demo data.

**Where the code is:**
- `src/housing-data.ts`: model and seed
- `src/housing-rules.ts`: permission matrix, eligibility, SLA, documents, inspection pricing, consistency check
- `src/housing-service.ts`: every state change (section 5)
- `src/HousingViews.tsx` and `src/HousingExtras.tsx`: screens

## Roles (section 1)

The eight roles appear in the brief's order on the login chips and in the role switcher. The UI uses short labels; the official titles appear in tooltips, signatures and printed forms.

| # | Login | Short label | Official title |
|---|---|---|---|
| 1 | resident / res123 (mobile) | Resident | Resident |
| 2 | hcoord / coord123 | Housing Coordinator | Coordinator, Housing Planning Department |
| 3 | hsup / hsup123 | Housing Supervisor | Housing Supervisor |
| 4 | hmaint / maint123 | Maintenance Supervisor | Maintenance Supervisor |
| 5 | hplan / plan123 | Planning Unit Head | Planning Unit Head |
| 6 | hchair / chair123 | HPRR Dept. Chairperson | Chairperson, Housing Planning and Residents Relations Department |
| 7 | hadmin / hadmin123 | Housing Admin. Chairperson | Chairperson, Housing Administration |
| 8 | hr / hr123 | HR / Recruitment Office | Recruitment Office |

The Resident chip shows on the web tab with a "Mobile app" tag, so the landing card's "8 roles" matches the chips. The sidebar for each role is built from the permission matrix. The same matrix is checked in the service functions, not only by hiding buttons.

**Removed:** the HR eligibility step from package 6. Eligibility now comes from the rules engine (C) and the document checks (G). HR is read-only plus acknowledgements, as the matrix says.

## Section 3: bugs

| # | Item | Status | Notes |
|---|---|---|---|
| 1 | Send to HR only for COMP | Done | Row and bulk buttons are disabled for other statuses, with the tooltip "Only completed movements can be sent to HR". Rows 029 (Pending) and 005 (CAN) can't be sent. |
| 2 | Only the Coordinator edits Status / P.E / sends to HR | Done | Other roles see read-only cells. The service refuses the change for any other role. |
| 3 | Lock after sending to HR | Done | Status and P.E are locked. "Unlock (Coordinator)" asks why, records who, when and why in the audit trail, and tells the Recruitment Office. |
| 4 | Group in every unit name | Done | Units always read "Group NN · Building · Unit" in the Movement Log, Requests, Residents and notifications. Movements also keep the unit id. Rows imported from a hospital's sheet keep that sheet's text. |
| 5 | Process type default | Done | New Arrival, Live In or Relocation, from the resident's record and the request kind. The Coordinator can override it. The Movement Log type follows the final value. |
| 6 | Assignment validates against the request | Done | See below. |
| 7 | Planning wording | Done | Accommodation: Accommodate / Not available – waiting list. Relocation: Relocate / Keep current unit / Not available – waiting list. The waiting-list option is kept for relocation because the seeded waiting list already has relocations. "Relocate / accommodate" is gone. |
| 8 | Return for correction | Done | On stages 2, 3, 4 and 6 and on evacuation clearance. A comment is required. The request goes back one stage, the next signer is notified, and a request returned to stage 1 is corrected and resubmitted by the requester. Reject (comment required) closes it, releases any reserved unit and notifies the resident. |
| 9 | Duplicate request | Done | The form is hidden. The warning shows with a "View open request" button. |
| 10 | Form 8.6 fields | Done | The resident ticks "without furniture" and "without electrical appliances", adds notes, and signs and dates. The Housing Supervisor countersigns with name, signature and date. The check-in inspection is part of the same step. |
| 11 | Role order | Done | Same order on the login chips and in the role switcher, and in the table above. |
| 12 | Counts reconcile | Done | Dashboard units = occupied + vacant + reserved + maintenance + other use, shown as that sum. Residents housed equals occupied staff units, and the Residents toolbar shows both numbers. A dev-only check logs any mismatch to the console after every change; none appear. |

**Fix #6 in detail:**
- The number of family members defaults from the request ("Married — family of 4" → 4).
- Capacity is checked as the most people a unit can house: one per bed space or room, two per room in a flat or villa. The Masterlist's "Unit capacity" column is unchanged.
- The unit kind must match the request's required kind.
- Single Female buildings take women only.
- Family buildings need a married resident.
- A failed check blocks assignment. Only the HPRR Dept. Chairperson can override, at the HPRR approval stage, with a reason that is logged.
- When the request says married and the record says single, both screens show a mismatch and the record is updated on completion.
- **Kareem Thomas:** Group 30 · A · 003 is blocked ("Family of 4 needs 4 places — flat with 1 room houses at most 2"). A two-room family flat passes, and he completes as Live-In, married, family of 4.

## Section 4: features

| Item | Status | Notes |
|---|---|---|
| A. Unit lifecycle and make-ready | Done | See below. |
| B. Check-in / check-out inspection | Done | See below. |
| C. Eligibility rules engine | Partly done | Rules table works (Rule → Condition → Allowed unit kinds / groups). The Planning Unit Head's picker lists only eligible vacant or ready units, best fit first. "Show all (override)" is enabled only for the HPRR Dept. Chairperson. **Not done:** the resident record has no "hospital of work" field yet, so the rules and sorting use the housing group in its place. The rules are samples (Pending KFMC confirmation). |
| D. SLA timers and escalation | Done | See below. |
| E. HR handshake | Done | The Recruitment Office has its own dashboard and HR Inbox: acknowledge or query, singly or in bulk, and export to Excel for payroll. Every Movement Log row shows Not sent / Sent / Acknowledged / Queried. The Coordinator answers a query, which re-sends the row. Exit rows carry the damage value and clearance status. |
| F. Resident mobile app | Partly done | See below. |
| G. Document and expiry checks | Done | Required documents: an iqama always; family card and marriage certificate for family units. The Supervisor stage shows the checklist, and a missing or expired document blocks the recommendation (seeded example: HR-2026-0415). Reminders go out 30 days before expiry. The demo stores only the file name, not the file. |
| H. Arabic / RTL and bilingual print | Done | Every Housing screen works in Arabic, right-to-left, with no page errors; the 8.10 terms use the Arabic of the paper form. "Print / PDF" produces a bilingual page with the KFMC header, signatures and dates for 8.5, 8.15 (or the relocation form), 8.10, 8.6 and 8.3. Data people type stays as entered. **The Arabic interface text and printed labels are our translation and need KFMC to check them (Pending KFMC confirmation).** |
| I. Audit trail | Done | Append-only log covering requests, units, residents, movements, inspections, maintenance, documents, the waiting list and settings. Each request, unit and resident has a History tab, and the Housing Admin. Chairperson has a filterable Audit Trail screen. In this demo the log lives in browser storage. Making it truly immutable needs the backend. |
| J. Reports | Done | See below. |
| K. Demo data controls | Done | "Reset demo data" in the top bar next to the role switcher and in the demo banner, which reads "Demo — data stored in this browser only" and works on mobile too. **Deferred:** the production backend (Postgres with row-level security, KFMC Active Directory SSO), as the brief says. |

**A. Unit lifecycle and make-ready:**
- Statuses: Vacant → Reserved → Make-ready → Ready → Occupied → Vacant – pending check-out → Make-ready. Also Under maintenance and Blocked; guest, office and other use stay as the unit's use.
- Final approval turns the reserved unit into Make-ready and gives the Maintenance Supervisor a checklist: AC, plumbing, electrical, doors and locks, paint, pest control, cleaning, keys count, meter readings. It needs at least one photo, and completing it makes the unit Ready and unlocks handover.
- A unit can't become Occupied without passing Ready.
- Unit tiles show the colour per status, days vacant and days in make-ready. The status filter exists. The Masterlist shows the new statuses.
- The Housekeeping cleaning task from package 6 is still created; the Support work order is dropped, because the Maintenance Supervisor's checklist now covers readiness.

**B. Check-in / check-out inspection:**
- The template depends on the unit kind: rooms × items, with furniture left out for unfurnished units.
- Each item is rated Good / Fair / Damaged / Missing. Meter readings, key count and photos are recorded.
- Check-in is signed by the resident and countersigned by the Housing Supervisor.
- Check-out compares against the check-in and pre-fills the 8.3 maintenance and missing lines, plus the damage value from the configurable price list. Extra items can be added.
- A check-out with no baseline is flagged as disputable.
- After a relocation, the old unit waits as "Vacant – pending check-out" for the Housing or Maintenance Supervisor. Charges go to the Recruitment Office and the resident.

**D. SLA timers and escalation:**
- Each stage has a target in working days, counting Sunday to Thursday and skipping configurable holidays. The holidays are samples; Hijri dates need confirming.
- Each stage shows "Due in X / Overdue by Y".
- An overdue stage notifies the signer and their manager, once. The chain is Supervisor → Planning Head → HPRR Chair → Housing Admin. Chair; Maintenance → Housing Supervisor; Coordinator → Planning Head.
- The dashboard has an "Overdue stages" tile that opens the overdue requests, and an "Overdue · escalated to you" list.
- The report shows average days per stage.
- Escalation stays inside the app; there is no email or SMS.

**F. Resident mobile app** (tabs: Home · Requests · Maintenance · Documents · Notifications):
- **My unit:** unit details, check-in report, meter readings and the 8.10 house rules.
- **Requests:** 8.5 relocation and 8.3 evacuation, with a stage tracker and SLA.
- **Maintenance:** category, description, photos, preferred time → Maintenance Supervisor assigns a technician → marks it fixed → the resident confirms and rates it, or reopens it.
- **Documents:** upload and renew documents, with expiry reminders.
- **Clearance:** inspection outcome, damage value, unpaid bills and HR status.
- **Deferred:** guest / visitor registration, until KFMC confirms the policy allows it.
- Technicians are picked from a list. They don't have their own login.

**J. Reports:**
- Occupancy by group over 8 weeks, rebuilt from the Movement Log because there are no stored daily snapshots.
- Occupancy by building, vacancy aging and make-ready turnaround.
- Request cycle time per stage, and approvals, returns and rejections by role.
- Waiting days by request type and by hospital.
- Movements per month.
- Every table exports to Excel.
- The daily report export and import format is unchanged, with one addition: a "Lifecycle status" column at the end of the Masterlist. The "Unit status" column still says OCCUPIED / VACANT, and import reads only the Movement sheet.

## Section 5: data consistency

**Done.** Completion runs as one function in `housing-service.ts` and does all of this together:
- writes the Movement Log row
- updates the unit and the resident link; the old unit becomes "Vacant – pending check-out"
- updates the resident, including marital status and family size
- moves the waiting-list entry to Done, or to Reject plan when the resident declines the unit
- sends the cc and resident notifications
- writes the audit entries

**Waiting-list planning:** it now creates or reopens the linked request at the assignment step. A planned unit therefore goes through 8.15, final approval, make-ready and handover; there's no shortcut "Done" that skips them.

**Single source:** the Dashboard, Daily Report and Reports all count from the same units and residents.

## Section 6: definition of done

All of these were checked with an automated browser walkthrough of every role, on web and mobile; 44 checks pass with no console errors:
- both workflows, end to end
- Kareem blocked, then completed
- the Movement Log rules
- return for correction, then resubmit
- duplicate request
- the documents block
- planning wording
- the HR handshake
- a maintenance request from raise to close
- print
- Arabic RTL on every screen
- counts reconcile

**Daily report round trip:** exported from the app, one row added, imported back. It imported 1 new row and recognised the existing one as a duplicate.

The earlier package demos (catering, food safety links, discharge, certification, global layer) still pass.
