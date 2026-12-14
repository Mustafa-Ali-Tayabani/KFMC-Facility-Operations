/**
 * Demo clock. Import this module first (main.tsx) so every `new Date()` and `Date.now()` in the
 * app reads the same clock.
 *
 * - After seedDemo the clock starts at today 11:30 (or DEMO_TODAY) and runs forward in real time,
 *   so the seeded stages (Breakfast delivered, Lunch cooking, Dinner choosing) match the time shown.
 * - "Advance time" adds to the offset, to show SLA and overdue states.
 * - While seeding, the clock is frozen at a chosen moment so records get exact, repeatable times.
 * Without a stored demo clock (e.g. the base seed used by the test suites) the real clock is used.
 */
const RealDate = Date
const KEY = "kfmc-demo-clock"
/** Time of day the seeded demo starts at. */
export const DEMO_START = "11:30"

type ClockState = { offset: number }
let offset = 0
let frozen: number | null = null

function readState(): ClockState | null {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(KEY) || "null")
  } catch {
    return null
  }
}
const nowMs = () => (frozen !== null ? frozen : RealDate.now() + offset)

class DemoDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(nowMs())
    else super(...(args as [number]))
  }
  static now() {
    return nowMs()
  }
}

/** Whether this browser held no department data when the app started (read before any module seeds its store). */
export const FRESH_AT_BOOT = (() => {
  const ls = globalThis.localStorage
  if (!ls) return false
  // Reset demo data sets this flag before reloading: other code may write a store in between.
  if (ls.getItem("kfmc-demo-reseed")) {
    ls.removeItem("kfmc-demo-reseed")
    return !ls.getItem("kfmc-demo-base")
  }
  return !["kfmc-engine-v1", "kfmc-housing-v4", "kfmc-catering-v1", "kfmc-operations-v1", "kfmc-demo-seeded"].some((k) => ls.getItem(k)) && !ls.getItem("kfmc-demo-base")
})()

let installed = false
export function installClock() {
  if (installed) return
  installed = true
  offset = readState()?.offset || 0
  ;(globalThis as { Date: DateConstructor }).Date = DemoDate as unknown as DateConstructor
}
installClock()

/** The date the demo is built around: `?demoToday=YYYY-MM-DD` or localStorage kfmc-demo-today, else the real today. */
export function demoToday(): string {
  const fromUrl = typeof location !== "undefined" ? new URLSearchParams(location.search).get("demoToday") : null
  const stored = globalThis.localStorage?.getItem("kfmc-demo-today")
  const pick = fromUrl || stored
  if (pick && /^\d{4}-\d{2}-\d{2}$/.test(pick)) return pick
  const d = new RealDate()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
/** Local time on `date` (YYYY-MM-DD) as epoch ms. */
export function localMs(date: string, hhmm = "00:00"): number {
  const [y, m, d] = date.split("-").map(Number)
  const [hh, mm] = hhmm.split(":").map(Number)
  return new RealDate(y, m - 1, d, hh, mm || 0, 0, 0).getTime()
}
/** Freeze the clock at a moment (seeding only). */
export function freezeAt(ms: number) {
  frozen = ms
}
export function unfreeze() {
  frozen = null
}
/** Start the running demo clock so that "now" equals `ms`. */
export function startClockAt(ms: number) {
  offset = ms - RealDate.now()
  frozen = null
  globalThis.localStorage?.setItem(KEY, JSON.stringify({ offset } satisfies ClockState))
}
export function clearClock() {
  offset = 0
  frozen = null
  globalThis.localStorage?.removeItem(KEY)
}
/** Move the demo clock forward (Advance time +1h / +1 day). */
export function advanceClock(ms: number) {
  offset += ms
  globalThis.localStorage?.setItem(KEY, JSON.stringify({ offset } satisfies ClockState))
}
export const clockOffset = () => offset
export const realNow = () => RealDate.now()
