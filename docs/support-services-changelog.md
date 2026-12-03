# Support Services Management: changelog

This covers the "Support Services Management — Review & Build Prompt". Each item is marked **Done**, **Partial** or **Deferred**, with the reason.

**Where the code is:**
- `src/ss-config.ts`: flags and finance choices
- `src/ss-data.ts`: contracts, approvals, Housekeeping extract, scores, red list, escalation
- `src/SupportViews.tsx`: screens
- `src/MonthlyExtract.tsx`: catering extract fixes

**Verification:** an automated browser walkthrough checks the definition of done; 14 checks pass with no console errors. The Food suite (31 checks) and the Housing suite (44 checks) still pass.

## Section 1: bugs

| # | Item | Status | Notes |
|---|---|---|---|
| 1 | Housing Overview "Review" did nothing | Done | It now opens the request (HR-2026-0405) on the read-only Housing Requests screen. |
| 2 | Extract step 3 signed by the wrong role | Done | Chain: Contractor Accountant → Contractor PM → Food Safety Section (verifies counts) → KFMC Head of F&N Section (certifies) → SS Accountant → SS Director → Executive Director above the threshold. |
| 3 | "Switch to … & sign" | Done | Behind a DEMO_MODE flag (Settings). When off: no role switcher, no switch buttons, and the role-change handler refuses. Every signing function also checks the signer's role. |
| 4 | Counts that don't add up | Done | Department cards show every status (Draft, Awaiting sign-off, Returned, Rejected, Approved; Housing: Occupied, Vacant, Reserved, Under maintenance, Other use) with the sum written out, e.g. "288 + 532 + 3 + 17 + 29 = 869". The "awaiting sign-off" breakdown lists every step, not the first two. Each number opens its records. |
| 5 | Chilled Products Storage labelled "Daily" | Done | Now "5× daily (05:00–21:00)". The same applies to every form read several times a day. |
| 6 | Extract approved before the month ends | Done | Period close: the extract can't be prepared or submitted before the month's last day. Applies to catering and housekeeping. |
| 7 | No payment certificate print | Done | Bilingual Print / PDF of the certificate (شهادة الإنجاز والاستحقاق), plus a Payment Certificates list for Finance. |
| 8 | Developer note in the client UI | Done | Replaced with "Pending scope confirmation". |
| 9 | No count verification | Done | Before the Head of F&N can certify, the Food Safety Section's step is blocked until every verified served-meal day is in the extract with the same counts (or an accepted dispute). |
| 10 | Same menus and dashboards for all roles | Done | Accountant: finance dashboard and inbox. Director: Command Dashboard. Executive Director: Executive Summary. |
| 11 | "Daily Report" covered only Housing | Done | Renamed "Housing Daily Report", plus Housekeeping and Food daily summaries. |
| — | Executives could only read | Done | Comment / Ask for explanation / Escalate on the red list, the compliance list and the department views. Each action goes to the audit log and notifies the department head; escalation also notifies the Director or Executive Director. |
| — | Housekeeping operations not visible | Done | Read-only summary: task board, service requests, staffing and shift coverage, stock alerts. |
| — | Only the catering contract had an extract | Partial | New Housekeeping (Zahran) extract with the same chain model. **Not done:** pest control and maintenance extracts — Pending KFMC. |
| — | VAT question | Done | Configurable: fines before VAT (default, current behaviour) or after VAT. **Pending KFMC Finance confirmation.** |

## Section 2: roles

| Item | Status | Notes |
|---|---|---|
| Accountant, Director, Executive Director, in that order | Done | — |
| Quality / Infection Control Officer (flag) | Done | Read-only records plus the compliance list; can raise findings, which they then verify. |
| Contract Administrator (flag) | Done | Edits the contracts master. With the flag off, the Director does. |
| Each chain step signed by that role | Done | Enforced in `signExtract`, `signHk`, `decideApproval` and `signRecord`. |
| Zahran Contract Accountant | Done | **Not in the brief:** a new login, needed so the Housekeeping extract has a contractor-side preparer. |

## Section 3: screens

| Screen | Status | Notes |
|---|---|---|
| Command Dashboard | Done | Department cards that add up, plus a red list: overdue sign-offs, non-conformities open longer than X days (3 by default), evacuations past 14 days, make-ready overdue, missed meal deliveries, uncleaned discharge rooms. Every number opens its records. |
| Approvals Inbox | Partial | Covers both extracts, Housing eligibility overrides, HR unlocks, damage waivers, penalty waivers and high-value maintenance. Approve / Return / Reject with comments, and bulk approve for low-risk items. **Not built:** high-value maintenance requests are only raised from catering extract maintenance lines over the threshold; there's no general "request approval" form. |
| Compliance & Non-conformities | Done | One list: engine non-conformities from Food and Housekeeping, plus Housing SLA breaches, with owner, due date, corrective action, evidence and verification. |
| Contracts & documents | Done | Catering 16019447, Zahran, pest control and maintenance: value, period, price list, penalty table, documents with expiry alerts. Contract values, dates and document numbers are samples. |
| Monthly Extracts | Done | Both extracts: period close, attachments (catering), bilingual PDF, comparison with the previous month, and history. |
| Contractor Scorecard | Partial | Monthly 0–100 score from live data per contractor. The catering score fills the 18-criterion performance table when the verified counts are pulled; the Zahran score sets the housekeeping performance deduction. Criteria without live data keep the full score. **Pending KFMC:** weights and targets. |
| Department views with comments | Done | Housekeeping checklists and operations; Food records and patient-meal KPIs; Housing overview, pipeline and requests. |
| Monthly management pack | Done | Print / PDF and Excel (with the red list). |
| Executive Summary | Done | Department status, extracts waiting for the Executive Director, top 5 risks, month on month. |

## Section 4: links

| Item | Status | Notes |
|---|---|---|
| 4.1 Catering extract chain | Done | — |
| 4.1 Housekeeping extract | Done | Zahran accountant → Housekeeping Section Head certifies (attendance and checklist completion, which is calculated from the records) → SS Accountant → SS Director → Executive Director above the threshold. |
| 4.1 Housing override, HR unlock, damage waiver | Done | Each is requested from Housing and approved by the SS Director, and applied to Housing's own data only after approval. **Deviation:** the HR unlock is requested by the Housing Coordinator, who owns the Movement Log; the HPRR Chairperson can request it too. |
| 4.1 Penalty waiver / dispute | Done | Contractor raises it → department head → SS Accountant → SS Director. |
| 4.1 High-value maintenance | Partial | Department head → SS Director, raised automatically for catering extract maintenance lines over the threshold. **Not done:** raising it from engine work orders. |
| 4.2 Read-only KPIs from shared data | Done | No duplicated stores: everything is read from the departments' own records. |
| 4.3 Escalation path | Done | On the event bus: `signoff.overdue`, `nc.opened`, `nc.overdue`, `evacuation.breach`, `extract.submitted`, `override.requested`. Signer → supervisor → department head → Director (red list) → Executive Director for critical items (food safety, infection control) or evacuations over 30 days. Each level is raised once. |

## Shared extras

| Item | Status | Notes |
|---|---|---|
| Arabic / RTL | Done | Arabic added for the new screens. **The translations need KFMC to check them.** |
| Bilingual print | Done | Certificates and the management pack. |
| Audit trail on approvals | Done | Every decision is written to the audit log with role and comment. |
| Reset demo data | Done | — |

## Definition of done

| Item | Status | Notes |
|---|---|---|
| December extract can't be submitted before 31 Dec | Done | — |
| January extract through all 7 steps, each by its own role, DEMO_MODE off, printed certificate | Done | **Threshold note:** with the default SAR 1,000,000 threshold, a full catering month (about SAR 3.3 million) reaches the Executive Director. The test used a lower threshold to be sure; the Zahran extract (about SAR 0.8 million) stops at the Director by default. |
| Food non-conformity open 3+ days on the red list; "Ask for explanation" notifies the Head of F&N Section | Done | — |
| Housing "Review" opens HR-2026-0405 | Done | — |
| Every dashboard number adds up and opens its list | Done | — |
| Housekeeping extract end to end | Done | — |
