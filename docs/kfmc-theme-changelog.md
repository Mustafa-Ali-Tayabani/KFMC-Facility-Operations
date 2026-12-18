# KFMC theme, modern rounded UI: changelog

This is a visual change only. Routes, roles, menu items, workflows, data rules and localStorage keys are unchanged.

## Foundations
- `src/ui/theme-kfmc.css` is a new stylesheet. It loads last, after `tokens.css`, from `src/main.tsx`. It contains:
  - the KFMC palette: blue 700/600/500/100/050, green 800/600/100, gold 600/100, ink 900/700/500, line, canvas and surface;
  - the five status pairs, plus text inks for status tints (`--ok-ink`, `--warn-ink`, `--bad-ink`, `--mute-ink`) and `--on-brand`.
- The existing token names (`--brand-*`, status variables, department accents and `--series-1…5`) now point at the KFMC palette, so every screen picks up the theme without markup changes.
- Shape:
  - radius: cards 20, inner tiles 14, buttons and inputs 12, badges 999;
  - shadows: soft card shadow with no border; popovers use a deeper shadow;
  - spacing: page padding 28, card padding 24, gap 20.
- On screens 1440px or wider, the shell sits in one white rounded container on the canvas.
- Hex audit: outside the token block, the theme stylesheet contains no raw colours. It uses logical properties only (no left/right).

## Chart palette
- Series order: blue `#1C82BF`, gold `#B8862F`, green `#2E8A5C`, light blue `#29A6DA`, then grey.
- I checked this palette with a colour-blindness validator, and it passes. The brief's raw order (blue-600, blue-500, green-600, gold-600) failed: the two blues can't be told apart under colour-vision deficiency. So gold, green and light blue are slightly stronger steps of the KFMC hues.
- Every chart has a legend and a Table tab, so colour never carries meaning alone.

## Shell
- **Sidebar:**
  - light, 260px wide (80px collapsed), with the collapse button at the top;
  - logo block: KFMC, department name and the DEMO chip (DEMO_MODE only);
  - uppercase section labels; 44px items, with a blue pill for the active item;
  - count badges are blue, or red when overdue;
  - user card at the bottom with avatar, name and role. Its menu has Profile, Switch role (demo), Reset demo data (demo), Language and Sign out.
- **Top bar:**
  - no breadcrumb row; the page title plus one line;
  - on a role's home: "Welcome back, name" with a sentence counting what is waiting and what is overdue, then the date;
  - right side: one search pill (Ctrl+K), messages, bell and ع / EN, all 44px round buttons.

## Dashboards
- **Support Services Director:**
  - Needs-you-now highlight card;
  - KPIs: Open work orders (featured, with a trend), Open findings, Extracts waiting, Contractor documents expiring;
  - Compliance trend: Catering and Housekeeping contractor scores by month, against a dashed target of 90 (Pending KFMC confirmation);
  - Contractor score gauge (target 90);
  - Occupancy-by-group donut;
  - Red list (top 6, with View all);
  - Monthly extract funnel (Prepared → Confirmed → Verified → Certified → Approved);
  - Findings-by-department stacked bar.
- **Catering Today** (managers and food-safety roles):
  - highlight card for the next step;
  - KPIs: Trays planned, Patient choices collected, Batches released, Records within limit;
  - Meal-flow funnel (Planned → Chosen → Cooked → Dispatched → Delivered) with the returned / not-served share;
  - Cold room and Hot holding stat tiles;
  - Recent batches table.

  Front-line catering roles keep their plain action list.
- **Housing:**
  - KPIs: Occupancy (featured, vs last month, target 90% Pending KFMC confirmation), Open requests, Make-ready, Evacuations due;
  - group donut;
  - vacancy-ageing progress list;
  - move-ins and move-outs bar chart;
  - open-requests table with a mini stage bar;
  - housing-group tiles.
- **Housekeeping Operations Dashboard** (desktop, supervisors and managers):
  - KPIs: Checklists completed today (featured, vs yesterday), Rooms awaiting readiness, Open NCRs, Shift coverage (target 90%, Pending KFMC confirmation);
  - completion-by-ward progress list;
  - discharge-clean turnaround line chart (target 120 minutes, Pending KFMC confirmation);
  - approvals table;
  - staff on shift.

  The quick-actions row now wraps instead of scrolling off the edge.

## Checks
- No horizontal page overflow at 1280, 1366, 1440 or 1920 across the web roles.
- English mode shows no Arabic; the language switch is exempt.
- All new strings have Arabic keys.
- RTL mirrors through logical properties.

## Polish round 2 (part 1)

- **One selected style (A1).** Blue pill / blue-ringed card everywhere; no dark-green selection.
- **One KPI card (A2).** Legacy metric tiles, Housing Units summary and Service Desk use `KpiCard`; empty values show 0.
- **Nothing cut off (A3).** Page descriptions clamp to 2 lines with a tooltip; nav labels and department name wrap; the active nav item scrolls into view. Wide tables, tab bars and chip rows get scroll arrows and edge fades (`src/ui/hscroll.ts`). Mobile app-bar titles and unit labels wrap.
- **Status colours (A5).** One map in `src/ui/status.ts`: New, Assigned, Submitted, In progress and In review are blue; Returned is amber; Closed is grey. Lateness is its own chip and no longer recolours the status. Register codes read as words (COMP → Completed).
- **Dates and copy (A6).** `src/ui/dateText.ts` shows ISO dates as "10 Dec 2026" (display only; inputs and stored data untouched). Styled date picker on Shift Planning. Plurals fixed ("1 task", "1 day", "1 record"). Task Board checklist shows as a mini progress bar. Event log shows readable event names and "System" once. "Kitchen Supervisor" → "Head Chef". The cleaner home shows the real weekday.
- **Pending values (A7).** Inline "Pending KFMC confirmation" sentences are replaced by a small **Pending** badge with the tooltip "Value to be confirmed by KFMC". Settings pages keep one banner.
- **Charts (A8).** A ⋯ menu ("View as table", "Open list") replaces the segmented toolbar. Empty charts show an icon and one line with no axes. The legend lists only series that have data.
- **One count (A9).** The greeting count equals the "Needs you now" count. The red list is labelled "for the organisation".
- **URL routing (A11).** `src/ui/useHashPage.ts`: deep links open the page; Back, Forward and refresh keep the page. A link to a page outside your role's menu lands on home with a "No access" note.
- **Dashboards (A12).** The Support dashboard is about 1.5 screens. The overdue table moved to Escalations and the event log to Audit Log.
- **Service Desk (S08).** Each row has an Assign or Start button plus ⋯; "From → To" sits on one line; "Unassigned" is a grey badge; SLA is one chip ("Overdue 2d 17h").
- **Movement Log (S19).** Status reads "Completed"; the HR column reads "Sent · 09 Dec".
- **Mobile cleaner home (S25).** The greeting comes first, then "Needs you now". The shift card is readable. 16px top padding; content and the FAB sit clear of the bottom nav.
- **Arabic.** Keys added for every new string and event name. "Group N" → "المجموعة N".

## Polish round 2 (part 2)

- **Catering:**
  - **Daily Operation (S13):** horizontal 8-step stepper with the owner and due time on each step. Only overdue steps are red, and Notify is in each step's ⋯ menu.
  - **Production Board (S14):** neutral empty state with the button inside.
  - **Tabs:** the selected underline tab is blue everywhere.
  - **Sample-menu note:** reads "Sample menu" with a Pending badge.
- **Housing:**
  - **Units (S18):** the sites table has a ⋯ row menu instead of a faint "—", occupancy shows inline, and the 8 KPIs sit in a 4 + 4 grid.
  - **Rules & Settings (S20):** one card per rule, and the chip groups wrap.
  - **Request drawer (S30):** the current stage and action form come first, with a sticky Recommend / Return / Reject footer and the stage history in a collapsible section.
- **Support:**
  - **Catering Extract (S09):** short stepper labels with the full title as a tooltip.
  - **Master Data (S10):** links to Contractors, Contracts and Documents & Expiry instead of duplicate tabs.
  - **Contracts and master tables (S11):** "—" plus a Pending badge, and a ⋯ menu with Open, Edit and Deactivate. Deactivate still asks for a reason.
- **Housekeeping:**
  - **Task Board (S22):** fixed 2-column card details with sentence-case labels.
  - **Room Readiness (S23):** equal-height cards with the status at the bottom.
  - **Shift Planning (S24):** zone cards without left borders and one-line staff rows with tooltips.
  - **Timeline bars:** show the full title on hover.
- **Mobile:**
  - **Food Server Menu round (S27):** no Needs block, a one-line warning with "Details", and patient cards instead of a table.
  - **Support Technician (S28):** home is "My work orders" as cards, and the Web tab is removed ("Web view" stays in the profile menu).
- **Scores (A9):** one `scoreFor()` gives every contractor score on every screen.
- **Arabic (S29):** the greeting sub-line is translated, the wordmark fits on at most 2 lines, and keys were added for all new strings.
- **Fixes found on the way:**
  - Drawers sat under the sticky top bar; they now sit above it.
  - Tab rows inside drawers collapsed to 1px; they keep their height now.
  - Dates no longer break across lines.

## Round 3 (part 3): one tab system

- **One component, `src/ui/Tabs.tsx`, with three variants:**
  - **Line:** 44px white header, a straight 3px indicator that slides to the active tab, and a count badge.
  - **Segmented:** canvas track with a white active pill, for view switches.
  - **Vertical (`VerticalTabs`):** a 220px list with a 3px active bar, used for Master Data and Rules & Settings.
- **Behaviour:**
  - arrow keys, Home and End move between tabs, mirrored in Arabic;
  - ARIA tablist and tab roles;
  - overflow scrolls with fades and arrows, and the active tab scrolls into view inside its row only.
- **URL:** `useTabParam` keeps the active tab in the address (for example `#Stores%20%26%20Inventory?tab=reorder`), so a refresh or shared link opens the same tab.
- **Migrated:**
  - **Catering:** stores, menus, trays and meals.
  - **Forms:** forms and form admin.
  - **Housing:** requests drawer, unit drawer, make-ready, units table/grid, Rules & Settings.
  - **Support:** Monthly Extract, Master Data, record panels.
  - **Housekeeping:** Room Readiness, Task Board view switch, Shift Planning views, Shift Handover, Issue/Receive stock.
- **Filter chips stay chips:** outline pill; the active chip is filled blue.
- **Fixes:**
  - Pages no longer jump down on load. The sidebar's active-item scroll used `scrollIntoView`, which also scrolled the window; it now scrolls the nav only.
  - Arabic for "Marital · gender".
- **Mobile page titles:** wrap to 2 lines instead of an ellipsis. On phones the description line is hidden.
- **Arabic "New task":** translated as one phrase ("مهمة جديدة") instead of word by word.

## Round 3: Calendar redesign (`src/CalendarView.tsx`)

- **One calendar for every role and department.** Housing roles now have it in their menu too; Residents do not.
  - **Data sources:** engine tasks (form tasks show as checklists), PPM, catering days, discharges, housing move-ins and month end.
  - **New sources:** the Housekeeping Task Board and checklist assignments, and the housing holiday list.
- **Header:**
  - Today, ‹ › and the range title, plus a Day / Week / Month / Agenda segmented switch.
  - Search (focus with `/`), `.ics` export and Print / PDF.
  - View and date are kept in the URL (`#Calendar?view=week&date=2026-12-17`).
- **Left rail (260px):**
  - "My day" briefing: overdue, due soon, done, and the next item.
  - Mini month with load dots.
  - Scope (Mine / My team / All, plus a department filter under All).
  - Type filters with colour swatches and counts, and status chips.
  - Toggles for Collapse repeats, Hijri dates (Umm al-Qura) and the workload heatmap.
  - Preferences are saved per role.
- **Week:**
  - 05:00–24:00 grid, scrolled to now, with a red now-line.
  - Fri/Sat tinted; the week starts on Sunday.
  - All-day row of chips with "+N more".
  - Overlapping cards sit side by side (2 in Week, 3 in Day), then a "+N" pill that opens the day.
- **Event cards:**
  - White, 10px radius, 4px type-colour bar, time and status icon, short title of at most 2 lines.
  - Height follows duration (minimum 28px); short cards put the time and title on one line.
  - **Status:** overdue shows a red dot and red time; due soon is amber; in progress is a half circle; done is a green check at 60% opacity; returned shows ↺.
  - Repeats on one day become one "×N" card.
- **Day:**
  - The grid plus a side list grouped Overdue / Now / Later / Done.
  - Housekeeping leads open on Day view by default.
- **Month:** cells at least 120px with 3 chips plus "+N". Today is tinted and overdue days get a red dot. Optional workload heatmap.
- **Agenda:** the mobile default. Sticky day headers, empty days skipped. Swipe left marks your own task done; swipe right opens it.
- **Popover (360px; bottom sheet on mobile):**
  - Shows details, with Open, Start, Mark done and Reschedule.
  - The ⋯ menu has Copy link and Download .ics.
- **Reschedule:**
  - Only the task owner can move a task, by dragging it or with Reschedule.
  - The reason is required and is written to the audit log ("Rescheduled", from → to).
  - Overlaps with your other items are flagged.
  - Board-owned items are locked and show a not-allowed cursor.
- **New task:** click an empty slot (or tap + on mobile).
- **Keyboard:** T, ← / → (mirrored in Arabic), D / W / M / A, `/`, Esc.
- **Live updates:** the calendar refreshes from engine changes, the storage event and a once-a-minute clock.
- **Offline note:** shown when the browser is offline.
- **Arabic:** mirrored layout, `ar-SA` Gregorian month names and Hijri dates. Every new string has a key.
- **Sidebar checks** (already met; re-verified across 8 roles at 1366×900 and 1366×768):
  - exactly one active item;
  - no focus ring after a mouse click;
  - the last section label and item sit fully above the 16px fade.
- **Not built yet:** Ramadan mode, shift and leave overlay, swap requests, a recurring-series editor, coverage check, supervisor resource lanes and reminders. They need shift and leave data; they will be added with the Round 3 demo data.

## Round 3 (part 4): landing and sign-in pages

- New `src/Login.tsx` (`Landing`, `SignIn`) replaces the old Entry/Login in `App.tsx`.
- **Landing:** header with the KFMC logo (48px) and "King Fahad Medical City", language switch; hero with eyebrow, title, one line and three live stat chips (departments, roles, housing units from the housing data); soft blue-050 → white gradient with a faint line pattern (QBS watermark removed); 2×2 department cards (≥ 320×180) with accent icon tile, one-line description, role and app chips, full-card "Sign in", hover lift and focus ring; footer "Developed by QBS · v4.0" and, in demo mode, "Demo · data stored in this browser only". One column below 1080px.
- **Sign-in (split 40 / 60):** left panel KFMC blue → deep green with a 4% department tint and line pattern, logo on a white tile, "Back to departments", department name (36px), description and three "what you can do here" bullets; it stays put while the right side scrolls. Right: centred card (max 440px) with the department switcher and Web · Mobile as segmented tabs, "Welcome back", 48px inputs with icons, masked password with an eye toggle, Remember me (keeps the username in this browser), full-width 48px KFMC-blue button.
- **Errors** sit under the field they belong to; an account from another department or app gets a one-click fix ("Go to Housekeeping", "Switch to Mobile").
- **Demo accounts** (demo mode only): collapsed card "Demo accounts · N roles"; opened, a search field and roles grouped by numbered flow stage, each row with initials, role, a one-line duty and a "Mobile app" chip. Clicking a role signs in straight away (switching to the Mobile app when the role has no web access).
- The sign-in page is full screen for both apps; Mobile roles land in the phone frame after signing in. Below 768px the frame is dropped (was 560px) and the left panel becomes a compact header.
- Fits above the fold at 1366×768 (Sign in button bottom at 584px). RTL mirrors the whole page; all new text is in `i18n-ui-ar.ts`.
- Not yet: the "How to demo" header button — it arrives with the guide panel (Part 2).

## Round 3 (part 2): in-app flow guide

- Flows are written once as data in `src/guide-data.ts` (`GuideStep`, `GuideScenario`): 14 scenarios — Housekeeping 3, Catering 4, Housing 4, Support 3 — each with goal, roles, minutes, "what to notice" and steps in English and Arabic. Button names are the real labels in the build.
- `src/Guide.tsx`: `GuideHost` (mounted once in `App`, demo mode), `GuideButton` (book icon) in every top bar and mobile app bar, and "How to demo" on the landing page. Right-side 420px panel (left in RTL); bottom sheet on phones and in the Mobile app; Esc closes.
- Scenario view: intro, role chips (yours highlighted), numbered stepper with role, screen, What to do (bold button names), What you'll see; "Step n of N" with Back / Next.
- "Go there" (demo): signs in as the step's role in the right app, opens the screen (and tab), and reopens the guide on the same scenario.
- Auto-tick: `doneWhen` matches a bus event (`event:housing.movement_completed`) or the screen's confirmation toast (`toast:marked paid`). Both shells broadcast their toasts with `announce()`. Steps can be ticked by hand. Progress is kept in this browser (`kfmc-guide-progress`).
- "Start this scenario": for the two long flows it first clears the demo data (keeps language and UI choices) so the walkthrough starts clean; then opens step 1. Becomes the Part 1 "Load scenario" hook once seeded scenario states exist.
- "Export guide (PDF)": prints all of a department's scenarios in English or Arabic (RTL) through the browser's print dialog.
- Where the code differs from the brief, the guide follows the code: accommodation requests are created by the Housing Coordinator; cleaner tasks are accepted by the Supervisor and the official checklist has its own four-signature chain; UV is requested before the clean for isolation rooms; Catering is told at discharge; findings are raised directly by the Quality Officer (no inspection screen).

## Calendar fixes (12 Dec)
- Checklist titles read code · place · shift; scheduled slots no longer store the shift as the location.
- Day / Week cover 00:00–24:00; the grid opens on the first open item or an hour before now, on an hour line.
- Mini month cells centred under their weekday; today ringed.

## Round 3 (part 1): seeded demo data

- `src/demo/seed.ts` → `seedDemo(seed = 2026, scenario?)` builds every department together from one seed: housing → catering → housekeeping → support, so cross-module links match (move-ins create staff-meal entitlements, discharges cancel trays and create cleaning tasks, failed readings raise findings, records feed the extracts). Same seed → identical data (checked on every build).
- Records are created through the app's own functions with the clock frozen at each step (`ctx.setTime`), so audit, notifications, engine tasks and the event log look exactly as if the UI had made them. Dates are relative to the demo day; `?demoToday=YYYY-MM-DD` or `localStorage kfmc-demo-today` overrides it.
- **Demo clock** (`src/demo/clock.ts`, imported first): after seeding the app runs from today 11:30, so Breakfast is delivered, Lunch is cooking and Dinner choices are open. "Advance time +1 h / +1 day" moves the clock to show SLA and overdue states.
- **Volumes:** Housing 893 units in 9 groups, 43 requests over every stage (returned, rejected, waiting list, override with the SS Director), ~50 movements with every HR state, 15 waiting rows, 3 months of bills (2 unpaid), 6 make-ready, 8 maintenance, documents 2 expiring / 1 expired. Catering 108 inpatients on 120 shared beds, 7 approved cycle days, today's three meals at three stages, 30 verified past days, 40 lots, 12 equipment readings (1 cold room out of range), 4 formula orders, findings in every state. Housekeeping 321 people in the People Master (60 cleaners on 3 shifts / 9 zones), plans for today and 7 days back, 17 tasks today in every status (2 each for the Team Leader and Guard), 154 checklists over 31 days, 6 rooms in turnover. Support 40 work orders, 12 findings (1 critical), extracts Jul–Oct approved, Nov at step 4, Dec draft, 5 penalty lines, 3 waivers, 6 escalations, contractor documents 1 expired / 3 expiring.
- Shared master: 4 hospitals, 14 wards / areas, 120 beds (`src/demo/shared.ts`); catering `WARDS` grows to 9 wards (the small base seed keeps its 4).
- **Checks** (`npm run check:demo`, run before every `npm run build`): foreign keys, dashboard figure = list count, every status known to StatusBadge, every status present, no completed record in the future and none closed without a date, every guide scenario seeds, total size under 4M characters. 266 checks.
- **Demo menu** (user menu and DEMO chip): Load scenario… (opens the guide's scenarios), Advance time +1 h / +1 day, Reset demo data (rebuilds the seeded demo).
- Guide "Start this scenario" now loads the seeded state just before step 1 (`seedDemo(2026, scenarioId)`).
- Fix: a diet change no longer plans a meal whose menu choices are still open.
- Storage: ~3.9M characters after compaction (`src/demo/compact.ts`); Chrome's quota is ~5.2M.

## Round 3 (part 5): UI rules and Playwright checks

- Layout rules and commands: `docs/ui-checks.md`.
- **Playwright** (`tests/ui/`, `playwright.config.ts`): every account × reachable page (`tests/ui/pages.json`, 587 pages from `npm run test:ui:pages`) at 1280 / 1440 / 1920 and 390 mobile, English and Arabic, with seeded, empty and stress data (500 rows, 80-character names). The clock is frozen at 14 Dec 2026 11:30 Riyadh.
- Each page fails on: horizontal scroll, console errors, text under 12px, Arabic in English mode, untranslated English in Arabic mode, content sticking out of its card, cut-off titles or ellipsis without a tooltip, broken images, unlabeled buttons, and bare tables (no scroll wrapper). Optional visual diff at 0.5% (`npm run test:ui:visual`; baselines are local).
- `npm run test:ui` (quick matrix), `test:ui:full` (≈9,000 tests), `node scripts/ui-report.mjs` groups failures by rule.
- `scripts/ui-lint.mjs`: ratchet on hard-coded hex colours, px font sizes and physical properties (baseline 2597, can only go down); any font under 12px fails.
- Data states: `src/demo/variants.ts` (`emptyDemo`, `stressDemo`), written by `scripts/ui-data.mjs`.
- Fixes found by the checks: every 10–11px font raised to 12px; bare tables wrapped (`TableWrap`) and shown as label/value cards on mobile; cut-off text gets an automatic tooltip (`src/ui/hscroll.ts`); long titles, names and references wrap inside their cards; shift timeline blocks clip to their row; ~470 missing Arabic strings and 50 patterns (`src/i18n-demo-ar.ts`).

## Round 3 (part 6): acceptance

- `npm run test:acceptance` (`tests/ui/acceptance.spec.ts`) checks the six acceptance items:
  1. **Reset demo data** (account menu) rebuilds the same seeded demo.
  2. **Every screen has data:** every role's screens show data and no home screen is all zeros, both on the demo day and on a Friday five months later (`later` data state), so the demo is relative to today.
  3. **Guide:** 14 scenarios in 4 departments, all 56 step screens reachable by their role, "Go there" from the panel, a real action ticks its step, export in English and Arabic.
  4. **Tabs:** only the 3 variants (no dark pill, no curved underline), overflowing rows scroll with arrows, the active tab survives a refresh.
  5. **Landing and sign-in at 1366×768:** the form above the fold, password dots, demo accounts collapsible and grouped (English and Arabic).
  6. **The Playwright suite:** `test:ui:full`.
- **Fixes the checks found:**
  - **Tabs:** 8 pages now keep their tab in the URL (`?tab=`), so a refresh returns to it: Extract, Handover, Forms / Official Checklists, Movements, Room Readiness, Form Admin, Unit Work, Monitoring Centre. Mobile segmented tabs no longer clip their labels. Two filter-chip rows no longer claim to be tabs.
  - **Home screens:** ward roles open on Room Readiness and the UV technician on My Tasks, instead of a placeholder Dashboard. Forms that are only filled on request (UV) open on "Start a form" when nothing is scheduled today.
  - **Seed data:**
    - the Team Leader and the Guard each have 2 tasks today, and the Team Leader has 2 supply requests;
    - the catering Maintenance Technician and Pest Control Contractor have planned tasks;
    - the Clinical Dietitian, the Head of F&N Section and the Food Safety Section have sign-offs waiting.
  - **Calendar:** shows open work orders at their response deadline; overdue ones carry forward to today.
  - **Guide:** no longer modal on the web. Screens 1680px or wider make room for the panel; narrower screens show it over the right edge with no backdrop, so the step can be done with the guide open.
  - **Arabic mode:**
    - the stricter check found ~320 English strings; about 140 entries and 40 patterns were added;
    - dates and group codes are now rewritten after translation, not before;
    - multi-line notes are translated line by line.
  - **Downloads:** the blob URL is revoked after the download starts, not at once.

## Round 4: remaining items

Every Partial / Deferred row in `docs/build-prompt-changelog.md` is now Done. Translations for each area are in `src/i18n-r4-*.ts`; styles are in `src/ui/r4-*.css` (tokens only; ui-lint stays at its baseline).

- **Support** (`ss-r4-*`):
  - **Service Desk targets:** each request's response and resolution targets come from the service catalogue and SLA targets. Requests that match no target keep the fixed hours.
  - **Settings:** settings have dated versions, and every change is logged. Pending values never touch money.
  - **Extracts:** confirmed catering penalty lines are deducted from the catering extract. Both extracts take audited adjustment lines.
  - **Penalties screen:** opens on the month that has draft penalty lines.
- **Housing** (`housing-r4-*`):
  - **Hierarchy codes:** the Daily Report, dashboard and reports are grouped by site, group and building code.
  - **Unit detail tabs:** Details, Rooms & beds, Maintenance, Requests and Utilities can be edited, each change audited with a reason.
  - **Names:** every floor, flat, unit and room has an English and an Arabic name (data version 3).
  - **Coordinator:** can only view master data, but can still start requests and add bills from the unit page.
- **Calendar** (`calendar-extras.ts`, `CalendarExtras.tsx`):
  - **New modes:** Ramadan hours (marked Pending), a My shift overlay, and coverage per hour for leads.
  - **Day view:** can show lanes by person or by area.
  - **Swap requests:** supervisors approve them, with a record of each step.
  - **Recurring events:** repeat daily, weekly or monthly. Single dates can be edited, and the .ics export writes RRULE, EXDATE and RECURRENCE-ID.
  - **Reminders:** an in-app notice when one comes due.
  - **Limits:** approved swaps change only the calendar, not Shift Assignment. Reminders fire only while the calendar is open.
- **Open questions, settled:**
  - **My Day "Overdue":** the box counts exactly the overdue items in today's list. Earlier overdue items carry over to today.
  - **Housekeeping "Staff on shift":** lists only Housekeeping staff on a running shift (23 on the demo day, not the whole People Master).
  - **Housekeeping "Open NCRs":** the total is unchanged and the note shows the split, "3 checklist · 3 inspection".
  - **Head Chef's Daily Operation:** step deadlines now match the kitchen's own tasks (Cook due 30 minutes after the meal time). At 11:30 nothing shows Overdue.
  - **Penalty scenario:** the Penalties screen opens on the month with the new line.
  - **Flows that differ from the brief:** the app keeps its current flows, and the guide follows them (see Round 3 part 2).
  - **Safari storage:** the demo stays under 4.0M characters, a limit demo-check enforces, below the ~5M per-site browser limit.
