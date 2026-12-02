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
