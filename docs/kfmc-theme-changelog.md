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
