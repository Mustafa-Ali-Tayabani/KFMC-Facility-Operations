/**
 * Summarises the last UI check run (tests/ui/results.json): failing tests, and every
 * problem grouped by rule and by element, most frequent first.
 *   node scripts/ui-report.mjs [rule filter] [--all]
 */
import { readFileSync } from "node:fs"

const filter = process.argv.slice(2).find((a) => !a.startsWith("--")) || ""
const all = process.argv.includes("--all")
const r = JSON.parse(readFileSync(new URL("../tests/ui/results.json", import.meta.url), "utf8"))
const tests = []
const walk = (s, path = []) => {
  for (const sp of s.specs || []) for (const t of sp.tests) tests.push({ title: [...path, sp.title].join(" › "), results: t.results })
  for (const c of s.suites || []) walk(c, [...path, c.title].filter((x) => !x.endsWith(".ts")))
}
r.suites.forEach((s) => walk(s))
const failed = tests.filter((t) => t.results.some((x) => x.status !== "passed" && x.status !== "skipped"))
const byRule = new Map()
for (const t of failed) {
  const msg = t.results.map((x) => x.error?.message || "").join("\n").replace(/\u001b\[[0-9;]*m/g, "")
  const lines = msg.split("\n").map((l) => l.trim().replace(/^Error: /, "")).filter((l) => /^(console error|horizontal|text under|Arabic|untranslated|sticks out|title, desc|ellipsis|image failed|button without|table |opened )/.test(l))
  if (!lines.length) lines.push(`other — ${msg.split("\n")[0].slice(0, 160)}`)
  for (const l of lines) {
    const rule = l.split(/ @ | — /)[0]
    const key = l.replace(/ — \d+(\.\d+)?px$/, "").replace(/\d+ more elements/, "n more")
    if (!byRule.has(rule)) byRule.set(rule, new Map())
    const m = byRule.get(rule)
    if (!m.has(key)) m.set(key, [])
    m.get(key).push(t.title)
  }
}
console.log(`${tests.length} tests, ${failed.length} failed`)
for (const [rule, m] of [...byRule].sort((a, b) => b[1].size - a[1].size)) {
  if (filter && !rule.includes(filter)) continue
  const n = [...m.values()].reduce((a, b) => a + b.length, 0)
  console.log(`\n## ${rule}: ${m.size} distinct, ${n} occurrences`)
  for (const [key, where] of [...m].sort((a, b) => b[1].length - a[1].length).slice(0, all ? 999 : 12)) console.log(`  ${String(where.length).padStart(4)}× ${key.slice(0, 220)}\n         e.g. ${where[0]}`)
}
