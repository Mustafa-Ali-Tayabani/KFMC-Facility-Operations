/**
 * Demo data checks (Round 3 §1.3). Builds the demo with seedDemo() in Node (through Vite's SSR
 * loader, with an in-memory localStorage), runs every data-quality check, checks that the same seed
 * gives the same data, and exits 1 if anything fails. Runs before every `vite build`.
 *   node scripts/demo-check.mjs [--verbose] [--today=YYYY-MM-DD]
 */
import { createServer } from "vite"

const args = process.argv.slice(2)
const verbose = args.includes("--verbose")
const todayArg = args.find((a) => a.startsWith("--today="))?.slice(8)

class MemoryStorage {
  #m = new Map()
  get length() { return this.#m.size }
  key(i) { return [...this.#m.keys()][i] ?? null }
  getItem(k) { return this.#m.has(k) ? this.#m.get(k) : null }
  setItem(k, v) { this.#m.set(String(k), String(v)) }
  removeItem(k) { this.#m.delete(k) }
  clear() { this.#m.clear() }
}
const storage = new MemoryStorage()
// Object.keys(localStorage) must list the stored keys, like the browser.
const localStorage = new Proxy(storage, {
  ownKeys: (t) => [...Array(t.length).keys()].map((i) => t.key(i)),
  getOwnPropertyDescriptor: (t, k) => (typeof k === "string" && t.getItem(k) !== null ? { enumerable: true, configurable: true, value: t.getItem(k) } : undefined),
  get: (t, k) => { const v = t[k]; return typeof v === "function" ? v.bind(t) : v },
})
const win = new EventTarget()
Object.assign(globalThis, {
  localStorage,
  sessionStorage: new MemoryStorage(),
  window: Object.assign(win, { localStorage, location: { search: "", hash: "", href: "http://localhost/" }, confirm: () => true, alert: () => {} }),
  location: { search: "", hash: "", href: "http://localhost/" },
  document: { documentElement: { lang: "en", dir: "ltr", setAttribute() {} }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] },
  ...(globalThis.StorageEvent ? {} : { StorageEvent: class extends Event { constructor(t, o = {}) { super(t); Object.assign(this, { key: o.key ?? null, newValue: o.newValue ?? null, oldValue: o.oldValue ?? null, storageArea: o.storageArea ?? null }) } } }),
  ...(globalThis.CustomEvent ? {} : { CustomEvent: class extends Event { constructor(t, o) { super(t); this.detail = o?.detail } } }),
})
if (todayArg) storage.setItem("kfmc-demo-today", todayArg)

const server = await createServer({ logLevel: "error", server: { middlewareMode: true, hmr: false }, appType: "custom", optimizeDeps: { noDiscovery: true, include: [] } })
let failed = 0
try {
  await server.ssrLoadModule("/src/demo/clock.ts")
  const { seedDemo } = await server.ssrLoadModule("/src/demo/seed.ts")
  const { runChecks } = await server.ssrLoadModule("/src/demo/run-checks.ts")

  const snapshot = () => Object.fromEntries([...Array(storage.length).keys()].map((i) => storage.key(i)).filter((k) => k !== "kfmc-demo-clock").sort().map((k) => [k, storage.getItem(k)]))
  const r1 = seedDemo()
  const first = snapshot()
  const results = runChecks()
  const r2 = seedDemo()
  const second = snapshot()
  const diff = Object.keys({ ...first, ...second }).filter((k) => first[k] !== second[k])
  results.push({ dept: "shared", checks: [{ name: "same seed gives the same data", ok: diff.length === 0, detail: diff.length ? `differs: ${diff.join(", ")}` : undefined }] })

  // Every guide scenario must seed without errors (its volumes differ on purpose, so only crashes count).
  const { SCENARIOS } = await server.ssrLoadModule("/src/guide-data.ts")
  const scen = []
  for (const sc of SCENARIOS) {
    try {
      seedDemo(undefined, sc.id)
      scen.push({ name: `scenario ${sc.id} seeds`, ok: true })
    } catch (e) {
      scen.push({ name: `scenario ${sc.id} seeds`, ok: false, detail: String(e?.message || e) })
    }
  }
  results.push({ dept: "scenarios", checks: scen })
  // localStorage holds about 5M characters per origin in Chrome / Safari: keep the demo well below.
  seedDemo()
  const size = [...Array(storage.length).keys()].reduce((n, i) => n + storage.key(i).length + storage.getItem(storage.key(i)).length, 0)
  results.push({ dept: "shared", checks: [{ name: "demo data fits in localStorage (< 4.0M characters)", ok: size < 4e6, detail: `${(size / 1e6).toFixed(2)}M characters` }] })

  console.log(`Demo data: seed ${r1.seed}, demo day ${r1.today}, built in ${r1.ms} ms (${r2.ms} ms second run)`)
  for (const { dept, checks } of results) {
    const bad = checks.filter((c) => !c.ok)
    failed += bad.length
    console.log(`  ${bad.length ? "✗" : "✓"} ${dept}: ${checks.length - bad.length}/${checks.length} checks pass`)
    for (const c of checks) if (!c.ok || verbose) console.log(`      ${c.ok ? "PASS" : "FAIL"} ${c.name}${c.detail ? ` — ${c.detail}` : ""}`)
  }
} catch (e) {
  failed++
  console.error("Demo data checks crashed:", e?.stack || e)
} finally {
  await server.close()
}
if (failed) {
  console.error(`\n${failed} demo data check(s) failed.`)
  process.exit(1)
}
