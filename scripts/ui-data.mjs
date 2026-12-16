/**
 * Builds the three data states for the UI checks as localStorage snapshots:
 *   tests/ui/.data/{seeded,empty,stress,later}.json
 * Fixed demo day (2026-12-14) and time zone (Asia/Riyadh), so every run and every screenshot
 * sees the same records. The tests freeze the browser clock at 11:30 on that day.
 * "later" is the seeded demo built on another day (a Friday, five months on): the acceptance
 * checks use it to show the demo is relative to today and never looks stale.
 */
process.env.TZ = "Asia/Riyadh"
import { mkdirSync, writeFileSync } from "node:fs"
import { createServer } from "vite"
import { storage } from "./lib/node-browser.mjs"

export const UI_DAY = "2026-12-14"
export const LATER_DAY = "2027-05-21"
const out = new URL("../tests/ui/.data/", import.meta.url)
mkdirSync(out, { recursive: true })
const server = await createServer({ logLevel: "error", server: { middlewareMode: true, hmr: false }, appType: "custom", optimizeDeps: { noDiscovery: true, include: [] } })
try {
  await server.ssrLoadModule("/src/demo/clock.ts")
  const { loadDataState } = await server.ssrLoadModule("/src/demo/variants.ts")
  for (const [state, base, day] of [["seeded", "seeded", UI_DAY], ["empty", "empty", UI_DAY], ["stress", "stress", UI_DAY], ["later", "seeded", LATER_DAY]]) {
    storage.clear()
    storage.setItem("kfmc-demo-today", day)
    loadDataState(base)
    const snap = {}
    for (let i = 0; i < storage.length; i++) snap[storage.key(i)] = storage.getItem(storage.key(i))
    // The browser clock is frozen by the test, so the demo clock needs no offset.
    snap["kfmc-demo-clock"] = JSON.stringify({ offset: 0 })
    snap["kfmc-lang"] = "en"
    const json = JSON.stringify(snap)
    writeFileSync(new URL(`${state}.json`, out), json)
    // Playwright storageState: the same data as the browser's localStorage for the preview origin.
    const state_ = { cookies: [], origins: [{ origin: "http://localhost:4317", localStorage: Object.entries(snap).map(([name, value]) => ({ name, value })) }] }
    writeFileSync(new URL(`${state}.state.json`, out), JSON.stringify(state_))
    const size = Object.entries(snap).reduce((n, [k, v]) => n + k.length + v.length, 0)
    const big = Object.entries(snap).sort((a, b) => b[1].length - a[1].length).slice(0, 4).map(([k, v]) => `${k.replace("kfmc-", "")} ${(v.length / 1e3).toFixed(0)}K`).join(", ")
    console.log(`${state.padEnd(7)} ${(size / 1e6).toFixed(2)}M characters in localStorage (${big})`)
    // Chrome and Safari keep ~5.2M characters per origin; the stress set is test-only and may use more of it.
    if (size > (state === "stress" ? 4.8e6 : 4.0e6)) throw new Error(`${state} data is too big for localStorage`)
  }
} finally {
  await server.close()
}
