# UI redesign — changelog

Visual and interaction changes only. Routes, roles, workflows, data rules and localStorage keys are unchanged. There are two new localStorage keys, and both hold UI preferences only: `kfmc-ui-rail` (sidebar collapsed) and `kfmc-ui-nav` (collapsed nav groups).

## Done

**Foundations (§3, §12)**
- `src/ui/tokens.css` holds the tokens: brand, ink, line/surface/canvas, the five status tones, department accents, 4px spacing, radii 8/12/16/999 and the type scale.
- Legacy CSS (`index.css`, `theme.css`, `rtl.css`) is wrapped in `@layer legacy`, so the tokens always win. The old variables (`--primary`, `--border`, …) are aliases of the new tokens.
- The app uses IBM Plex Sans and IBM Plex Sans Arabic (400/500/600, self-hosted via @fontsource), with tabular numbers.
- No text is smaller than 12px: 631 font-size changes, and grey text below 4.5:1 contrast now uses `--ink-500`.
- One icon set: Lucide, 18px (20px in the nav), stroke 1.75. Directional icons flip in RTL.
- `src/ui/` contains:
  - `status.ts`, with `toneOf` and `slaOf`;
  - `index.tsx`, with StatusBadge, SlaChip, Button, KpiCard, RowMenu, NeedsYouNow, EmptyState, Stepper and SectionTitle;
  - `Shell.tsx`, with SideNav, DemoChip, UserMenu and Crumbs;
  - `Charts.tsx` and `ChartBody.tsx` (Recharts, lazy-loaded);
  - `StyleGuide.tsx`.
- The style page is at `#UI`. It is shown only when DEMO_MODE is on.

**App shell (§4)**
- Dark sidebar with collapsible groups (the choice is remembered), an active pill with a 3px indicator, and count badges that turn red for approvals and corrective actions.
- The sidebar collapses to a 72px icon rail. Under 1024px it becomes a drawer behind a menu button.
- Sidebar footer: "Developed by QBS · v4.0".
- Top bar, 64px, with five items: breadcrumb, search (⌘K / Ctrl+K), bell, EN/ع and the user menu. The user menu holds role, department, Switch role (demo), Reset demo data (demo) and Sign out.
- The yellow demo banner is gone. A DEMO chip next to the logo opens a popover with the explanation, role switcher, offline simulation and reset. The chip is hidden when DEMO_MODE is off.
- Housekeeping (`Operations.tsx`) and the other three departments (`DeptWorkspace.tsx`) use the same shell.

**Components (§5)**
- Every status helper now goes through `toneOf`, which gives five tones (ok / warn / bad / info / mute) with a dot: SharedViews `tone`, HousingViews `statusTone`, FormsModule `statusTone`, HousingExtras `hrTone` and MenuSelectionViews `tone`.
- Visible tone changes that follow from this:
  - "Rejected" forms are now red (previously amber).
  - Open and in-progress work orders are now blue/info (previously amber).
- Tables have a sticky header, 48px rows, row hover and a ⋯ row menu (for example the Director's red-list actions).
- Record modals open as a drawer on the right (on the left in Arabic), with a sticky header and footer. On mobile they open as a bottom sheet.
- Toasts appear at the bottom-right.
- Buttons come in primary, secondary, tertiary and danger, with a loading state and a reason shown when disabled.
- Charts:
  - one axis, 2px lines, bars no wider than 24px, a hairline grid;
  - a tooltip and a Chart / Table / Open list toggle;
  - a palette that passes the colour-vision validator.

**Dashboards (§6)**
- Each role's home screen has a greeting and "Needs you now", which collects that role's:
  - tasks, corrective actions and work orders;
  - forms to sign and approvals;
  - housing queues.
- Overdue items come first. When there is nothing, it shows "You're all caught up ✓".
- Support Services Director and Executive Director dashboards: KPI cards per department (stacked status bar, no equations), a Red list KPI, a contractor score line chart and an extract net payable line chart. The Executive Director's old "0 + 4 + … =" cards are replaced.
- Housing dashboard: five KPI cards (units, occupancy against a 90% target marked Pending KFMC, open requests, overdue stages, waiting list) and two bar charts (move-ins and move-outs by month, units by status).

**Screens (§7)**
- Catering Extract:
  - the 7-step sign-off stepper sits under the toolbar, with signer names and returned/current/done states;
  - the status uses StatusBadge;
  - money KPIs stay on one line.

**RTL (§9)**
- Drawers, toasts, the sidebar and directional icons mirror in Arabic.
- About 50 new Arabic keys cover the new UI strings.

## Partial

- **§13 "every dashboard has a chart":**
  - These have charts: Director, Executive Director and Housing.
  - These have "Needs you now" but no chart yet: Catering Today, Housekeeping Operations Dashboard, Accountant, Quality and Contract Administrator.
- **StatusBadge everywhere:** all `m-pill` pills are styled as badges and route through `toneOf`. Some ad-hoc coloured text (for example "Overdue · was due 07:00" on Today cards) is still plain text.
- **No inline styles:** the new code avoids them, except where values are computed (bar widths, swatches). Legacy screens still have some.
- **Steppers:** existing chains (`forms-chain`, `eng-flow`) are restyled as steppers. Only the Catering Extract uses the new `Stepper` component.

## Deferred

- §7 screen rebuilds:
  - Production Board kanban cards;
  - Trays grid;
  - Menu round as mobile cards (today a wide table that scrolls sideways);
  - Housing Units floor-plan tiles with initials and "Vacant 81d";
  - Housing Requests 8-dot mini stage bar;
  - Approvals inbox grouped by department;
  - Sign-in cards.
- Table virtualisation over 200 rows, bulk-select bar and export.
- Undo on toasts across the app (the style page shows the pattern).
