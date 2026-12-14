/**
 * Layout lint (Round 3 §5.1), as a ratchet: the existing CSS has many hard-coded values, so each file
 * may not get WORSE than its recorded count (scripts/ui-lint-baseline.json); new code follows the rules.
 *   - colours: hex values outside src/ui/tokens.css (use var(--…) tokens)
 *   - font sizes in px outside src/ui/tokens.css (and none under 12px anywhere)
 *   - physical properties (margin-left, padding-right, left:, text-align: left …) — use logical ones
 *   node scripts/ui-lint.mjs            check
 *   node scripts/ui-lint.mjs --update   record the current counts as the new baseline
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"

const root = new URL("..", import.meta.url).pathname
const baselineFile = join(root, "scripts/ui-lint-baseline.json")
const files = []
const walk = (d) => readdirSync(d).forEach((f) => { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : /\.(css|tsx)$/.test(f) && files.push(p) })
walk(join(root, "src"))

const RULES = {
  hex: { re: /#[0-9a-fA-F]{3,8}\b(?![-\w])/g, css: true, tsx: /style=\{\{[^}]*#[0-9a-fA-F]{3,8}/g },
  pxFont: { re: /font(?:-size)?:\s*[^;]*?\b\d+(?:\.\d+)?px/g, css: true, tsx: /fontSize:\s*\d+/g },
  physical: { re: /(?:^|[\s;{])(?:margin|padding|border)-(?:left|right)\b|(?:^|[\s;{])(?:left|right)\s*:|text-align:\s*(?:left|right)\b|float:\s*(?:left|right)/g, css: true, tsx: /(?:margin|padding)(?:Left|Right)\s*:|textAlign:\s*["'](?:left|right)/g },
}
/** Under 12px is never allowed, baseline or not. */
const TINY = /font(?:-size)?:\s*[^;]*?(?<![\d.])(?:[0-9]|1[01])(?:\.\d+)?px/g

const counts = {}
const tiny = []
for (const f of files) {
  const rel = relative(root, f)
  const isCss = f.endsWith(".css")
  // Comments and print-only blocks don't count.
  const text = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
  for (const [name, r] of Object.entries(RULES)) {
    if (rel === "src/ui/tokens.css" && name !== "physical") continue
    if (name === "physical" && rel === "src/rtl.css") continue
    const re = isCss ? r.re : r.tsx
    const n = (text.match(re) || []).length
    if (n) (counts[rel] ||= {})[name] = n
  }
  if (isCss) for (const m of text.match(TINY) || []) tiny.push(`${rel}: ${m.trim()}`)
}

if (process.argv.includes("--update")) {
  writeFileSync(baselineFile, JSON.stringify(counts, null, 1) + "\n")
  console.log(`ui-lint baseline updated (${Object.keys(counts).length} files)`)
  process.exit(0)
}
const base = JSON.parse(readFileSync(baselineFile, "utf8"))
const worse = []
for (const [file, c] of Object.entries(counts)) for (const [rule, n] of Object.entries(c)) if (n > (base[file]?.[rule] || 0)) worse.push(`${file}: ${rule} ${base[file]?.[rule] || 0} → ${n}`)
const better = Object.entries(base).flatMap(([file, c]) => Object.entries(c).filter(([rule, n]) => (counts[file]?.[rule] || 0) < n).map(([rule, n]) => `${file}: ${rule} ${n} → ${counts[file]?.[rule] || 0}`))
const total = (o) => Object.values(o).reduce((s, c) => s + Object.values(c).reduce((a, b) => a + b, 0), 0)
console.log(`ui-lint: ${total(counts)} hard-coded values (baseline ${total(base)})${better.length ? `, ${better.length} file/rule pairs improved — run with --update to lock them in` : ""}`)
if (tiny.length) console.log(`text under 12px:\n  ${tiny.join("\n  ")}`)
if (worse.length) console.log(`new hard-coded values (use tokens and logical properties):\n  ${worse.join("\n  ")}`)
if (tiny.length || worse.length) process.exit(1)
