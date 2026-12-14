/**
 * Round 3 §5.2 — every role × page, across viewports, languages and data states.
 * Quick run (default): seeded data, 1440 web / 390 mobile, English and Arabic.
 * UI_MATRIX=full: web at 1280 / 1440 / 1920 and mobile at 390, both languages, seeded / empty / stress.
 * UI_VISUAL=1: also compare a screenshot with the approved baseline (tests/ui/baseline, 0.5 %).
 * Filter with UI_ROLE="Head Chef" or UI_DEPT=food, or Playwright's -g.
 */
import { expect, test } from "@playwright/test"
import { readFileSync } from "node:fs"
import { UI_AR } from "../../src/i18n-ui-ar"
import { auditPage } from "./audit"

type PageEntry = { role: string; dept: string; app: "web" | "mobile"; page: string; label: string }
const ALL: PageEntry[] = JSON.parse(readFileSync(new URL("./pages.json", import.meta.url), "utf8"))
const full = process.env.UI_MATRIX === "full"
const visual = !!process.env.UI_VISUAL
const pages = ALL.filter((p) => (!process.env.UI_ROLE || p.role === process.env.UI_ROLE) && (!process.env.UI_DEPT || p.dept === process.env.UI_DEPT))
const datasets = (process.env.UI_DATA?.split(",") || (full ? ["seeded", "empty", "stress"] : ["seeded"])) as ("seeded" | "empty" | "stress")[]
const langs = (process.env.UI_LANG?.split(",") || ["en", "ar"]) as ("en" | "ar")[]
const webSizes = full ? [1280, 1440, 1920] : [1440]
const HEIGHT: Record<number, number> = { 1280: 800, 1440: 900, 1920: 1080, 390: 844 }
/** The browser clock is frozen at 11:30 on the fixed demo day (scripts/ui-data.mjs). */
const NOW = new Date("2026-12-14T11:30:00+03:00")
const uiKeys = Object.keys(UI_AR).filter((k) => k.length > 3 && /[a-z]/.test(k))
const slug = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase()

for (const data of datasets) {
  for (const lang of langs) {
    test.describe(`${data} · ${lang}`, () => {
      test.use({ storageState: `tests/ui/.data/${data}.state.json` })
      for (const entry of pages) {
        const widths = entry.app === "mobile" ? [390] : webSizes
        for (const width of widths) {
          test(`${entry.role} · ${entry.app} · ${entry.page} · ${width}`, async ({ browser }) => {
            const context = await browser.newContext({ storageState: `tests/ui/.data/${data}.state.json`, viewport: { width, height: HEIGHT[width] }, timezoneId: "Asia/Riyadh", locale: "en-GB" })
            const page = await context.newPage()
            const errors: string[] = []
            page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 200)))
            page.on("pageerror", (e) => errors.push(e.message.slice(0, 200)))
            await page.clock.setFixedTime(NOW)
            await page.addInitScript(([entry, lang]) => {
              sessionStorage.setItem("qbs-session", JSON.stringify({ role: entry.role, mode: entry.app, dept: entry.dept }))
              localStorage.setItem("kfmc-lang", lang)
            }, [entry, lang] as const)
            await page.goto(`/#${encodeURIComponent(entry.page)}`)
            await page.waitForSelector(".ops-content, .ops-main", { timeout: 20_000 })
            await page.waitForLoadState("networkidle")
            // Let the rAF layout pass (tooltips on cut-off text, table labels) finish first.
            await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50)))))
            await page.waitForTimeout(250)
            const landed = await page.evaluate(() => decodeURIComponent(location.hash.slice(1)).split("?")[0])
            const problems = await page.evaluate(auditPage, { lang, mobile: entry.app === "mobile", uiKeys })
            if (landed !== entry.page) problems.unshift(`opened ${landed || "home"} instead of ${entry.page}`)
            if (errors.length) problems.unshift(...[...new Set(errors)].map((e) => `console error — ${e}`))
            if (visual) await expect(page).toHaveScreenshot(`${data}-${lang}-${width}-${slug(entry.role)}-${entry.app}-${slug(entry.page)}.png`, { fullPage: false })
            await context.close()
            expect(problems, problems.join("\n")).toEqual([])
          })
        }
      }
    })
  }
}
