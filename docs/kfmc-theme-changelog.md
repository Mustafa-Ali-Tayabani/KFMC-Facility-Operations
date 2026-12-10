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
