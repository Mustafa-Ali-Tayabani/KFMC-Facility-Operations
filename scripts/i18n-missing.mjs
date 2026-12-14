/**
 * Which English strings the Arabic translator (src/i18n.ts arOf) still leaves in English.
 *   node scripts/i18n-missing.mjs strings.txt     one string per line
 * Prints each string that gets no Arabic, or whose Arabic still has a run of plain English words.
 */
import { readFileSync } from "node:fs"
import { createServer } from "vite"
import "./lib/node-browser.mjs"

const file = process.argv[2]
const lines = readFileSync(file, "utf8").split("\n").map((l) => l.trim()).filter(Boolean)
const server = await createServer({ logLevel: "error", server: { middlewareMode: true, hmr: false }, appType: "custom", optimizeDeps: { noDiscovery: true, include: [] } })
const SENTENCE = /(^|[^A-Za-z])[a-z]{3,}( [a-z]{2,}){2,}/
try {
  const { arOf } = await server.ssrLoadModule("/src/i18n.ts")
  // Pattern files register themselves on import, as in the app.
  for (const m of ["/src/i18n-housing.ts", "/src/i18n-demo-ar.ts"]) await server.ssrLoadModule(m).catch(() => {})
  let missing = 0
  for (const s of lines) {
    const ar = arOf(s)
    const bad = !ar || SENTENCE.test(ar) || ar === s
    if (bad) { missing++; console.log(`MISSING  ${s}${ar && ar !== s ? `   →   ${ar}` : ""}`) }
  }
  console.log(`${lines.length - missing}/${lines.length} translated`)
} finally {
  await server.close()
}
