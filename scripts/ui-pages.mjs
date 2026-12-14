/**
 * Lists every role × app × page for the UI checks: signs in as each account in each of its apps,
 * clicks every navigation button (sidebar, mobile tab bar and "More" drawer) and records the page
 * key it opens. Writes tests/ui/pages.json — rerun after adding a page: npm run test:ui:pages
 */
import { chromium } from "@playwright/test"
import { spawn } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"

const PORT = 4317
const base = `http://localhost:${PORT}/`
const up = async () => { try { return (await fetch(base)).ok } catch { return false } }
let server
if (!(await up())) {
  server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort"], { stdio: "ignore" })
  for (let i = 0; i < 50 && !(await up()); i++) await new Promise((r) => setTimeout(r, 200))
}
const snap = JSON.parse(readFileSync(new URL("../tests/ui/.data/seeded.json", import.meta.url), "utf8"))
const browser = await chromium.launch({ channel: process.env.UI_CHANNEL || "chrome" })
const SKIP = /^(×|Sign out|Switch to|Web view|Mobile view|Scan|More)$/
const NAV = ".ops-sidebar nav button, .m-tabbar button, .m-drawer nav button, .m-drawer .m-drawer-nav button"

async function open(ctx, acc, app, hash = "") {
  const p = await ctx.newPage()
  await p.addInitScript(([snap, acc, app]) => {
    if (!sessionStorage.getItem("ui-init")) {
      sessionStorage.setItem("ui-init", "1")
      localStorage.clear()
      for (const [k, v] of Object.entries(snap)) localStorage.setItem(k, v)
    }
    sessionStorage.setItem("qbs-session", JSON.stringify({ role: acc.role, mode: app, dept: acc.dept }))
  }, [snap, acc, app])
  await p.goto(base + hash)
  await p.waitForSelector(".ops-content, .ops-main, main", { timeout: 15000 })
  await p.waitForTimeout(300)
  return p
}

const accounts = await (async () => {
  const ctx = await browser.newContext()
  const p = await ctx.newPage()
  await p.goto(base)
  const list = await p.evaluate(async () => (await import("/src/departments.ts").catch(() => null))?.accounts || null)
  await ctx.close()
  return list
})()
// The preview build has no /src: read the accounts from the source instead.
const accs = accounts || (() => {
  const src = readFileSync(new URL("../src/departments.ts", import.meta.url), "utf8")
  return [...src.matchAll(/\{ username: "[^"]+", password: "[^"]+", role: "([^"]+)", dept: "([^"]+)",[^}]*?apps: \[([^\]]+)\]/g)].map((m) => ({ role: m[1], dept: m[2], apps: m[3].match(/"(\w+)"/g).map((x) => x.slice(1, -1)) }))
})()

const pages = []
for (const acc of accs) {
  for (const app of acc.apps) {
    const ctx = await browser.newContext({ viewport: app === "mobile" ? { width: 390, height: 844 } : { width: 1440, height: 900 }, timezoneId: "Asia/Riyadh" })
    try {
      let p = await open(ctx, acc, app)
      const home = decodeURIComponent(p.url().split("#")[1] || "").split("?")[0]
      const labels = await p.evaluate((sel) => [...document.querySelectorAll(sel)].map((b) => b.textContent.trim()), NAV)
      const keys = new Map()
      if (home) keys.set(home, "Home")
      for (let i = 0; i < labels.length; i++) {
        if (!labels[i] || new RegExp("^(×|Sign out|Switch to|Web view|Mobile view|Scan|More)").test(labels[i])) continue
        await p.evaluate(([sel, i]) => document.querySelectorAll(sel)[i]?.click(), [NAV, i])
        await p.waitForTimeout(120)
        const key = decodeURIComponent(p.url().split("#")[1] || "").split("?")[0]
        const denied = await p.locator(".ui-noaccess").count()
        if (key && !denied && !keys.has(key)) keys.set(key, labels[i].replace(/\d+$/, ""))
      }
      await p.close()
      for (const [page, label] of keys) pages.push({ role: acc.role, dept: acc.dept, app, page, label })
      console.log(`${acc.role} (${app}): ${keys.size} pages`)
    } catch (e) {
      console.log(`${acc.role} (${app}): FAILED ${e.message.split("\n")[0]}`)
    } finally {
      await ctx.close()
    }
  }
}
await browser.close()
server?.kill()
writeFileSync(new URL("../tests/ui/pages.json", import.meta.url), JSON.stringify(pages, null, 1) + "\n")
console.log(`${pages.length} role × app × page entries → tests/ui/pages.json`)
