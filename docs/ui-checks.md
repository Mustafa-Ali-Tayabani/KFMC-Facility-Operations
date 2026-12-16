# UI checks ("don't break the UI")

Round 3 §5. Layout rules for code review, and the automatic checks that enforce them.

## Layout rules

- **Shell:** the content column (`.ops-content`, `.ops-main`) has `min-width: 0`. Grid and flex children that hold text get `min-width: 0` too.
- **Tables:** every table sits in `<TableWrap>` (`src/ui/index.tsx`, class `forms-table-wrap`).
  - This gives horizontal scroll, sticky first and action columns, and an edge shadow (`src/ui/hscroll.ts`).
  - In the Mobile app each row becomes a card, and the column header is shown above each value (`data-label`, set automatically). Never put a bare `<table>` on a phone screen.
- **Text:**
  - No fixed widths on text containers: use `max-width` and let text wrap.
  - Ellipsis is allowed only in table cells and chips. A truncated element (ellipsis or line-clamp) automatically gets its full text as a `title` tooltip (`hscroll.ts`).
  - Page titles, page descriptions and nav labels are never cut; they wrap.
  - IDs, refs and e-mails use `overflow-wrap: anywhere`.
  - No text under 12px.
- **States:**
  - Empty lists and charts use `EmptyState`, with the same wording in English and Arabic.
  - The demo reads its data synchronously from the browser, so there is no loading or error state to show yet. When a real API arrives, lists and charts get a skeleton while loading and an error with Retry.
- **Tokens:** colours and font sizes come from `src/ui/tokens.css` variables. Use logical properties (`margin-inline-start`, `inset-inline-end`, `text-align: start`) so RTL can't break.

## Commands

| Command | What it does |
|---|---|
| `npm run check:demo` | Seeds the demo in Node and runs the data checks: foreign keys, dashboard figure = list count, statuses, dates and scenarios. Also runs before every `npm run build`. |
| `node scripts/ui-lint.mjs` | Static lint for hard-coded hex colours, px font sizes and physical properties. Existing files may not get worse than `scripts/ui-lint-baseline.json`; `--update` locks in improvements. No text under 12px anywhere. |
| `npm run test:ui` | Playwright, quick run: every role × page, seeded data, web at 1440 and Mobile at 390, English and Arabic (about 1,200 pages, about 12 min with 6 workers). |
| `npm run test:ui:full` | The whole matrix: web at 1280 / 1440 / 1920 and Mobile at 390, English and Arabic, seeded / empty / stress data (`later` = the seeded demo built on 21 May 2027, used by the acceptance checks). |
| `npm run test:ui:visual` | Adds a screenshot comparison with the approved baseline (0.5% threshold). Approve a new baseline with `npx playwright test --update-snapshots` (with `UI_VISUAL=1`). Baselines are kept outside git (`tests/ui/baseline/`, a few hundred MB). Store them with the CI cache or as a deploy artifact. |
| `npm run test:acceptance` | The Round 3 acceptance checklist (`tests/ui/acceptance.spec.ts`): Reset demo data rebuilds the seeded demo; every role's screens show data on the demo day and on a Friday five months later; Guide scenarios, "Go there", automatic ticks and export in both languages; only the 3 tab variants, overflow arrows and the active tab after a refresh; landing and sign-in at 1366×768. About 200 tests, 10 min. |
| `npm run test:ui:pages` | Re-lists every role × app × page into `tests/ui/pages.json`. Run it after adding a page or a menu item. |
| `node scripts/ui-report.mjs [rule]` | Groups the last run's problems by rule and element, most frequent first. The HTML report is in `tests/ui/report/`. |

Filters: `UI_ROLE="Head Chef"`, `UI_DEPT=food`, `UI_LANG=ar`, `UI_DATA=empty,stress`, `UI_WORKERS=4`.

### What each page is checked for

1. Horizontal page scroll.
2. Any console error.
3. Visible text under 12px.
4. Language:
   - Arabic characters in English mode, outside print views and the language switch;
   - in Arabic mode, a UI string from the dictionary left in English, a run of plain English words, a short English label ("Add bill"), or English left over in partly translated text.
5. An element sticking out of its card.
6. A page title, description or nav label that is cut off, or an ellipsis without a tooltip.
7. An image that fails to load.
8. A button without a label.
9. A table outside `TableWrap`, or still laid out as a table on a phone.
10. The page didn't open (wrong page or no access).

### Data states

`scripts/ui-data.mjs` builds three localStorage snapshots on a fixed demo day (14 Dec 2026, Asia/Riyadh). The tests freeze the browser clock at 11:30.

- **seeded:** `seedDemo(2026)`.
- **empty:** a new deployment, with master data and settings but no records, people or patients.
- **stress:** 500 work orders, engine tasks, Housekeeping tasks, housing residents and housing requests, with 80-character names. Findings, form records and catering keep their seeded counts but get 80-character text.

## Before merging a UI change

1. Run the guide scenarios end to end (Guide panel → Start this scenario → Go there…) on desktop and in the Mobile app.
2. Switch to Arabic and back.
3. Collapse and expand the sidebar.
4. Check one page at 1280px.
5. Run `npm run test:ui` and `node scripts/ui-lint.mjs`.
