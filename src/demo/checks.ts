/**
 * Data-quality checks run after seedDemo (scripts/demo-check.mjs runs them before every build and
 * fails the build when one fails). Each department seeder adds its own checks with these helpers.
 */
import { knownStatus } from "../ui/status"

export type Check = { name: string; ok: boolean; detail?: string }

/** Every status string is in the StatusBadge map. */
export function statusCheck(name: string, statuses: (string | undefined | null)[]): Check {
  const bad = [...new Set(statuses.filter((s): s is string => !!s && !knownStatus(s)))]
  return { name: `${name}: statuses known to StatusBadge`, ok: bad.length === 0, detail: bad.length ? `unknown: ${bad.join(", ")}` : undefined }
}
/** Every item's reference resolves. `ref` returns the key (or undefined when the item has none). */
export function fkCheck<T>(name: string, items: T[], ref: (x: T) => string | undefined | null, exists: (key: string) => boolean): Check {
  const missing = items.map(ref).filter((k): k is string => !!k && !exists(k))
  return { name: `${name}: foreign keys resolve`, ok: missing.length === 0, detail: missing.length ? `${missing.length} missing, e.g. ${missing.slice(0, 3).join(", ")}` : undefined }
}
/** No completed record is dated in the future, and every closed record has a closed date. */
export function datesCheck<T>(name: string, items: T[], done: (x: T) => boolean, doneAt: (x: T) => string | undefined | null, now = Date.now()): Check {
  const noDate = items.filter((x) => done(x) && !doneAt(x)).length
  const future = items.filter((x) => {
    const d = done(x) ? doneAt(x) : undefined
    return !!d && new Date(d).getTime() > now + 60000
  }).length
  return { name: `${name}: completed records dated, none in the future`, ok: !noDate && !future, detail: noDate || future ? `${noDate} without a date, ${future} in the future` : undefined }
}
/** At least `min` items (spec volume). */
export function countCheck(name: string, actual: number, min: number, max = Infinity): Check {
  return { name: `${name}: ${min}${max === Infinity ? "+" : max === min ? "" : `–${max}`}`, ok: actual >= min && actual <= max, detail: `found ${actual}` }
}
/** Every status of an entity appears at least once. */
export function coverageCheck(name: string, statuses: (string | undefined)[], expected: readonly string[]): Check {
  const have = new Set(statuses)
  const miss = expected.filter((s) => !have.has(s))
  return { name: `${name}: every status present`, ok: miss.length === 0, detail: miss.length ? `missing: ${miss.join(", ")}` : undefined }
}
/** Two ways of counting the same thing agree (dashboard number vs list count). */
export function equalCheck(name: string, a: number, b: number): Check {
  return { name: `${name}: dashboard equals list`, ok: a === b, detail: a === b ? `${a}` : `${a} ≠ ${b}` }
}
