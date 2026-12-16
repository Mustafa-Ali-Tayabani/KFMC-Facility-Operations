/**
 * Round 3 §6 — acceptance checklist, one test group per item.
 *   1–2  Reset demo data rebuilds the seeded demo; every role's screens show data, on the demo day
 *        and on a Friday five months later (dates are relative to today).
 *   3    Guide: scenarios per department, "Go there", automatic ticks, export in English and Arabic.
 *   4    Tabs: only the 3 variants, no dark pill, overflow arrows, the active tab survives a refresh.
 *   5    Landing and sign-in at 1366×768.
 *   6    is tests/ui/pages.spec.ts (UI_MATRIX=full).
 * Run: npm run test:acceptance
 */
import { expect, test, type Browser, type Page } from "@playwright/test"
import { readFileSync } from "node:fs"
import { SCENARIOS } from "../../src/guide-data"

type PageEntry = { role: string; dept: string; app: "web" | "mobile"; page: string; label: string }
const ALL: PageEntry[] = JSON.parse(readFileSync(new URL("./pages.json", import.meta.url), "utf8"))
const DAYS = { seeded: "2026-12-14", later: "2027-05-21" } as const
const at = (day: string) => new Date(`${day}T11:30:00+03:00`)
const store = (state: string) => `tests/ui/.data/${state}.state.json`

/** Accounts in the order of pages.json; each with its pages in menu order. */
const accounts = [...new Map(ALL.map((p) => [`${p.role}|${p.app}|${p.dept}`, { role: p.role, app: p.app, dept: p.dept }])).values()]
  .map((a) => ({ ...a, pages: ALL.filter((p) => p.role === a.role && p.app === a.app && p.dept === a.dept).map((p) => p.page) }))
  .filter((a) => !process.env.UI_ROLE || a.role === process.env.UI_ROLE)

/**
 * Screens whose empty state is part of the story, not missing data. Keyed "page" or "role|page".
 * Every entry says why.
 */
const EMPTY_OK: Record<string, string> = {}

async function open(browser: Browser, opts: { state?: string; day?: string; role?: string; app?: string; dept?: string; page?: string; lang?: string; width?: number; height?: number }) {
  const width = opts.width ?? (opts.app === "mobile" ? 390 : 1440)
  const context = await browser.newContext({
    storageState: opts.state ? store(opts.state) : undefined,
    viewport: { width, height: opts.height ?? (width === 390 ? 844 : 900) },
    timezoneId: "Asia/Riyadh", locale: "en-GB",
  })
  const page = await context.newPage()
  const errors: string[] = []
  page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 200)))
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 200)))
  page.on("dialog", (d) => d.accept())
  await page.clock.setFixedTime(at(opts.day ?? DAYS.seeded))
  await page.addInitScript(([o]) => {
    if (sessionStorage.getItem("acc-init")) return
    sessionStorage.setItem("acc-init", "1")
    if (o.role) sessionStorage.setItem("qbs-session", JSON.stringify({ role: o.role, mode: o.app, dept: o.dept }))
    localStorage.setItem("kfmc-lang", o.lang || "en")
  }, [opts] as const)
  await page.goto(opts.page ? `/#${encodeURIComponent(opts.page)}` : "/")
  return { context, page, errors }
}
async function settle(page: Page) {
  await page.waitForLoadState("networkidle")
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50)))))
  await page.waitForTimeout(150)
}
async function go(page: Page, hash: string) {
  await page.evaluate((h) => { location.hash = h }, `#${encodeURIComponent(hash)}`)
  await page.waitForSelector(".ops-content, .ops-main", { timeout: 20_000 })
  await settle(page)
}

/* ───────────── 1–2 · realistic data, relative to today ───────────── */

/** Visible empty states on the current screen (text of each). */
const emptiesOnScreen = () => {
  const SEL = ".ui-empty, .forms-empty, .ops-empty, .m-empty, .cal-empty, .ui-chart-empty, .ss-empty, .reg-empty, .photo-review-empty, .blueprint-empty"
  return [...document.querySelectorAll<HTMLElement>(SEL)]
    .filter((e) => e.offsetParent !== null && !e.closest("[aria-hidden='true'], .guide, .ops-modal-backdrop, [role='dialog']"))
    .map((e) => (e.innerText || "").trim().replace(/\s+/g, " ").slice(0, 90))
}
/** KPI figures on the screen: [label, value]. */
const kpisOnScreen = () =>
  [...document.querySelectorAll<HTMLElement>(".ui-kpi")].map((k) => [
    (k.querySelector(".ui-kpi-label")?.textContent || "").trim(),
    (k.querySelector(".ui-kpi-value")?.textContent || "").trim(),
  ])

test.describe("1 · Reset demo data", () => {
  test("Reset demo data rebuilds the same seeded demo", async ({ browser }) => {
    // Start from the empty data state, then use the real button.
    const { context, page, errors } = await open(browser, { state: "empty", role: "Housing Supervisor", app: "web", dept: "housing", page: "Dashboard" })
    await page.waitForSelector(".ops-content, .ops-main")
    await page.evaluate(() => { localStorage.removeItem("kfmc-demo-base") })
    await page.locator(".ui-user-btn, .ui-avatar-btn").first().click()
    await page.getByRole("menuitem", { name: /Reset demo data/ }).click()
    await page.waitForFunction(() => !!localStorage.getItem("kfmc-demo-seeded"), null, { timeout: 30_000 })
    await page.waitForSelector(".ops-content, .ops-main")
    await settle(page)
    const after: Record<string, string> = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith("kfmc-")).map((k) => [k, localStorage.getItem(k) || ""])))
    await context.close()
    // The seeded snapshot, after the same app start (start-up adds reminders and notices), for a like-for-like comparison.
    const ref = await open(browser, { state: "seeded", role: "Housing Supervisor", app: "web", dept: "housing", page: "Dashboard" })
    await ref.page.waitForSelector(".ops-content, .ops-main")
    await settle(ref.page)
    const seeded: Record<string, string> = await ref.page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith("kfmc-")).map((k) => [k, localStorage.getItem(k) || ""])))
    await ref.context.close()
    // Department stores (the ones the seed builds) must match the seeded snapshot record for record.
    const counts = (v: string) => { try { const j = JSON.parse(v); return Object.fromEntries(Object.entries(j).filter(([, x]) => Array.isArray(x)).map(([k, x]) => [k, (x as unknown[]).length])) } catch { return {} } }
    const diffs: string[] = []
    for (const key of ["kfmc-housing-v4", "kfmc-catering-v1", "kfmc-engine-v1", "kfmc-operations-v1"]) {
      if (!after[key]) { diffs.push(`${key} missing after reset`); continue }
      const a = counts(after[key]), b = counts(seeded[key] || "{}")
      for (const k of Object.keys(b)) if (a[k] !== b[k]) diffs.push(`${key}.${k}: ${a[k]} after reset, ${b[k]} seeded`)
    }
    expect(errors, errors.join("\n")).toEqual([])
    expect(diffs, diffs.join("\n")).toEqual([])
  })
})

for (const [state, day] of Object.entries(DAYS)) {
  test.describe(`1–2 · every screen has data · ${day}`, () => {
    for (const acc of accounts) {
      test(`${acc.role} · ${acc.app}`, async ({ browser }) => {
        test.setTimeout(30_000 + acc.pages.length * 6_000)
        const { context, page, errors } = await open(browser, { state, day, ...acc, page: acc.pages[0] })
        await page.waitForSelector(".ops-content, .ops-main", { timeout: 20_000 })
        await settle(page)
        const problems: string[] = []
        for (const [i, p] of acc.pages.entries()) {
          if (i > 0) await go(page, p)
          const empties = await page.evaluate(emptiesOnScreen)
          const ok = EMPTY_OK[`${acc.role}|${p}`] || EMPTY_OK[p]
          if (empties.length && !ok) problems.push(`${p}: empty — ${empties.slice(0, 3).join(" | ")}`)
          if (i === 0) {
            const kpis = await page.evaluate(kpisOnScreen)
            const blank = kpis.length >= 3 && kpis.every(([, v]) => /^(0|—|-|0%|0\.0%|SAR 0)?$/.test(v.replace(/\s/g, "")))
            if (blank) problems.push(`${p} (home): every figure is zero — ${kpis.map(([l, v]) => `${l} ${v}`).join(", ")}`)
          }
        }
        await context.close()
        if (errors.length) problems.unshift(...[...new Set(errors)].map((e) => `console error — ${e}`))
        expect(problems, problems.join("\n")).toEqual([])
      })
    }
  })
}

/* ───────────── 3 · Guide ───────────── */

test.describe("3 · Guide", () => {
  const depts = [...new Set(SCENARIOS.map((s) => s.dept))]
  test("scenarios per department (§2.3)", () => {
    const per = Object.fromEntries(depts.map((d) => [d, SCENARIOS.filter((s) => s.dept === d).length]))
    expect(SCENARIOS.length, JSON.stringify(per)).toBe(14)
    expect(depts.length).toBe(4)
    for (const s of SCENARIOS) {
      expect(s.titleAr && s.goalAr, s.id).toBeTruthy()
      for (const st of s.steps) expect(/[؀-ۿ]/.test(st.doAr || ""), `${s.id} · ${st.id}: Arabic text`).toBe(true)
    }
  })

  // Every role/screen a step points at is reachable by that role (Go there lands on it).
  const pairs = [...new Map(SCENARIOS.flatMap((s) => s.steps.map((st) => [`${st.role}|${st.screen}|${st.app}`, { ...st, scenario: s.id, dept: s.dept }]))).values()]
  test(`"Go there" opens the right role and screen (${pairs.length} pairs)`, async ({ browser }) => {
    test.setTimeout(30_000 + pairs.length * 6_000)
    const bad: string[] = []
    for (const st of pairs) {
      const acc = ALL.find((p) => p.role === st.role && p.app === st.app) || ALL.find((p) => p.role === st.role)
      if (!acc) { bad.push(`${st.scenario}: no account for ${st.role}`); continue }
      const { context, page } = await open(browser, { state: "seeded", role: acc.role, app: acc.app, dept: acc.dept, page: st.screen })
      await page.waitForSelector(".ops-content, .ops-main", { timeout: 20_000 })
      await settle(page)
      const r = await page.evaluate(() => ({ denied: !!document.querySelector(".ui-noaccess"), page: decodeURIComponent(location.hash.slice(1)).split("?")[0] }))
      if (r.denied || r.page !== st.screen) bad.push(`${st.scenario}: ${st.role} → ${st.screen} landed on ${r.page}${r.denied ? " (no access)" : ""}`)
      await context.close()
    }
    expect(bad, bad.join("\n")).toEqual([])
  })

  test("Go there from the panel, automatic tick, and export in English and Arabic", async ({ browser }) => {
    // 1920: the panel is docked beside the app, so the step can be done with the guide open.
    const { context, page, errors } = await open(browser, { state: "seeded", role: "Housing Supervisor", app: "web", dept: "housing", page: "Dashboard", width: 1920, height: 1080 })
    await page.waitForSelector(".ops-content")
    await page.click(".ops-topbar .guide-btn")
    await expect(page.locator(".guide-card")).toHaveCount(SCENARIOS.filter((s) => s.dept === "housing").length)
    await page.locator(".guide-card", { hasText: "Evacuation" }).click()
    for (let i = 0; i < 3; i++) await page.click(".guide-pager .guide-primary:not(.ghost)")
    await expect(page.locator(".guide-pager span")).toHaveText("Step 4 of 8")
    await page.click(".guide-steps li.cur .guide-actions .guide-primary")
    await page.waitForFunction(() => decodeURIComponent(location.hash.slice(1)).startsWith("Utilities"))
    await expect(page.locator(".guide-title strong")).toContainText("Evacuation")
    // A real action ticks the step.
    await settle(page)
    await page.locator(".ops-content button", { hasText: /^Unpaid/ }).first().click()
    await page.locator(".ops-content button", { hasText: /^Mark paid$/ }).first().click()
    await page.waitForFunction(() => (JSON.parse(localStorage.getItem("kfmc-guide-progress") || "{}")["housing-evacuation"]?.ticks || []).includes("pay"))
    // Export: capture the printable page instead of opening a print window.
    await page.evaluate(() => { (window as any).__html = []; window.open = (() => ({ document: { write: (h: string) => (window as any).__html.push(h), close() {} }, focus() {}, print() {} })) as any })
    await page.keyboard.press("Escape")
    await page.click(".ops-topbar .guide-btn")
    await page.evaluate(() => (document.querySelector(".guide-back") as HTMLElement | null)?.click())
    await page.click(".guide-export .guide-primary")
    await page.locator(".guide-export .ui-tabs button").nth(1).click()
    await page.click(".guide-export .guide-primary")
    const html: string[] = await page.evaluate(() => (window as any).__html)
    const text = (h: string) => h.replace(/<style[\s\S]*?<\/style>/, "").replace(/<[^>]+>/g, " ")
    await context.close()
    expect(html.length).toBe(2)
    expect(/[؀-ۿ]/.test(text(html[0])), "English export has no Arabic").toBe(false)
    expect(html[1]).toContain('dir="rtl"')
    expect(errors, errors.join("\n")).toEqual([])
  })
})

/* ───────────── 4 · Tabs ───────────── */

const tabProblems = () => {
  const out: string[] = []
  const lum = (c: string) => { const m = c.match(/\d+(\.\d+)?/g); if (!m) return 1; const [r, g, b, a = "1"] = m.map(Number) as unknown as number[]; return Number(a) < 0.3 ? 1 : (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 }
  for (const list of document.querySelectorAll<HTMLElement>("[role='tablist']")) {
    if (list.offsetParent === null) continue
    const name = list.getAttribute("aria-label") || (list.textContent || "").trim().slice(0, 30)
    if (!list.classList.contains("ui-tabs") || !["line", "segmented", "vertical"].some((v) => list.classList.contains(v))) { out.push(`tablist "${name}" is not one of the 3 Tab variants`); continue }
    const active = list.querySelector<HTMLElement>("[aria-selected='true']")
    if (active && !list.classList.contains("vertical")) {
      const bg = getComputedStyle(active).backgroundColor
      if (lum(bg) < 0.45) out.push(`tablist "${name}": dark pill on the active tab (${bg})`)
      const after = getComputedStyle(active, "::after")
      if (after.content !== "none" && parseFloat(after.borderBottomWidth) > 0 && parseFloat(after.borderBottomLeftRadius) > 4) out.push(`tablist "${name}": curved underline`)
    }
    if (!list.classList.contains("vertical") && list.scrollWidth > list.clientWidth + 2) {
      if (!list.classList.contains("ui-hscroll") || !(list.classList.contains("can-end") || list.classList.contains("can-start"))) out.push(`tablist "${name}" overflows without scroll arrows`)
    }
    for (const b of list.querySelectorAll<HTMLElement>("[role='tab']")) {
      if (b.scrollWidth > b.clientWidth + 1 || getComputedStyle(b).whiteSpace === "normal" && b.getClientRects().length > 1) out.push(`tablist "${name}": tab "${b.textContent?.trim()}" is cut or wraps`)
    }
  }
  return out
}

test.describe("4 · Tabs", () => {
  for (const acc of accounts) {
    test(`${acc.role} · ${acc.app}`, async ({ browser }) => {
      test.setTimeout(30_000 + acc.pages.length * 8_000)
      const { context, page } = await open(browser, { state: "seeded", ...acc, page: acc.pages[0] })
      await page.waitForSelector(".ops-content, .ops-main", { timeout: 20_000 })
      await settle(page)
      const problems: string[] = []
      for (const [i, p] of acc.pages.entries()) {
        if (i > 0) await go(page, p)
        problems.push(...(await page.evaluate(tabProblems)).map((x) => `${p}: ${x}`))
        // The active page tab (line variant in the content area) survives a refresh.
        const tabs = page.locator(".ops-content .ui-tabs.line [role='tab']:not([disabled]), .ops-main .ui-tabs.line [role='tab']:not([disabled])")
        const n = await tabs.count()
        if (n >= 2) {
          const pick = tabs.nth(n - 1)
          const label = ((await pick.textContent()) || "").trim()
          await pick.click()
          await page.waitForTimeout(100)
          await page.reload()
          await page.waitForSelector(".ops-content, .ops-main", { timeout: 20_000 })
          await settle(page)
          const now = await page.locator(".ui-tabs.line [role='tab'][aria-selected='true']").allTextContents()
          if (!now.map((t) => t.trim()).includes(label)) problems.push(`${p}: tab "${label}" is not active after a refresh (active: ${now.join(", ") || "none"})`)
        }
      }
      await context.close()
      expect(problems, problems.join("\n")).toEqual([])
    })
  }
})

/* ───────────── 5 · Landing and sign-in ───────────── */

test.describe("5 · Landing and sign-in at 1366×768", () => {
  for (const lang of ["en", "ar"]) {
    test(lang, async ({ browser }) => {
      const { context, page, errors } = await open(browser, { lang, width: 1366, height: 768 })
      await expect(page.locator(".lp-card")).toHaveCount(4)
      await page.locator(".lp-card").first().click()
      await page.waitForSelector(".si-form")
      const box = await page.locator(".si-submit").boundingBox()
      expect(box && box.y + box.height <= 768, `Sign in button bottom at ${box && box.y + box.height}px`).toBe(true)
      await expect(page.locator("#si-pass")).toHaveAttribute("type", "password")
      // Demo accounts: collapsible and grouped.
      const head = page.locator(".si-demo-head")
      const expanded = await head.getAttribute("aria-expanded")
      await head.click()
      await expect(head).toHaveAttribute("aria-expanded", expanded === "true" ? "false" : "true")
      if (expanded !== "true") {
        expect(await page.locator(".si-group h3").count()).toBeGreaterThanOrEqual(2)
        await head.click()
      } else {
        await head.click()
        expect(await page.locator(".si-group h3").count()).toBeGreaterThanOrEqual(2)
      }
      const scroll = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
      await context.close()
      expect(scroll, "horizontal scroll").toBe(false)
      expect(errors, errors.join("\n")).toEqual([])
    })
  }
})
