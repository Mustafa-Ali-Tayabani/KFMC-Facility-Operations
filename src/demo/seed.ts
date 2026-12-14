/**
 * seedDemo(seed = 2026): builds the demo data of every department together, from one seed and
 * relative to the demo day, so cross-module links match and the same seed always gives the same data.
 *
 * Order matters: housing (residents feed staff-meal counts) → catering (patients on the shared beds,
 * today's operation) → housekeeping (rooms from the patients; discharges cancel trays and create
 * cleaning tasks) → support (work orders, findings and extracts read the others).
 */
import { DEMO_START, FRESH_AT_BOOT, demoToday, freezeAt, startClockAt, unfreeze } from "./clock"
import { compactDemo } from "./compact"
import { makeCtx, type SeedCtx } from "./context"
import { seedHousingDemo } from "./seed-housing"
import { seedHousekeepingDemo } from "./seed-housekeeping"
import { seedCateringDemo } from "./seed-catering"
import { seedSupportDemo } from "./seed-support"

export const DEMO_SEED = 2026
/** Marks a browser that holds the generated demo data (not the small base seed). */
export const SEEDED_KEY = "kfmc-demo-seeded"
/** Set by the test suites to keep the small base seed instead of the generated demo. */
export const BASE_KEY = "kfmc-demo-base"
/** Keys kept when the demo is rebuilt: language, UI layout, guide progress and test switches. */
const KEEP = (k: string) => k === "kfmc-lang" || k.startsWith("kfmc-ui-") || k === "kfmc-guide-progress" || k === "kfmc-demo-today" || k === BASE_KEY || k === "kfmc-ss-config" || k === "kfmc-remember-user"

export type SeedReport = { seed: number; today: string; scenario?: string; ms: number }

/** Removes every kfmc-* store (keeps the language and UI preferences). */
export function clearStores() {
  Object.keys(localStorage)
    .filter((k) => k.startsWith("kfmc-") && !KEEP(k))
    .forEach((k) => localStorage.removeItem(k))
}

/** Runs fn with Math.random and crypto.randomUUID driven by the seed, so ids are repeatable. */
function withSeededRandom<T>(ctx: SeedCtx, fn: () => T): T {
  const realRandom = Math.random
  const c = globalThis.crypto as Crypto & { randomUUID: () => string }
  const hadOwn = Object.prototype.hasOwnProperty.call(c, "randomUUID")
  const realUuid = c.randomUUID
  Math.random = () => ctx.rng.next()
  try {
    Object.defineProperty(c, "randomUUID", { value: () => ctx.rng.uuid(), configurable: true, writable: true })
  } catch {
    /* read-only: ids stay random, everything else is still seeded */
  }
  try {
    return fn()
  } finally {
    Math.random = realRandom
    try {
      if (hadOwn) Object.defineProperty(c, "randomUUID", { value: realUuid, configurable: true, writable: true })
      else delete (c as { randomUUID?: unknown }).randomUUID
    } catch {
      /* ignore */
    }
  }
}

/** Builds all demo data. `scenario` prepares the state just before step 1 of a guide scenario. */
export function seedDemo(seed = DEMO_SEED, scenario?: string): SeedReport {
  const t0 = performance.now()
  const today = demoToday()
  const ctx = makeCtx(seed, today, scenario)
  clearStores()
  withSeededRandom(ctx, () => {
    try {
      ctx.setTime(-90, "08:00")
      seedHousingDemo(ctx)
      seedCateringDemo(ctx)
      seedHousekeepingDemo(ctx)
      seedSupportDemo(ctx)
      compactDemo(ctx.ms(0, DEMO_START))
    } finally {
      unfreeze()
    }
  })
  // Keep the event log tidy: seeding writes events through the domain functions.
  localStorage.setItem(SEEDED_KEY, JSON.stringify({ seed, today, scenario: scenario || null }))
  startClockAt(ctx.ms(0, DEMO_START))
  return { seed, today, scenario, ms: Math.round(performance.now() - t0) }
}

/** True when no department store existed when the app started (first visit or just reset). */
export function needsSeed(): boolean {
  return FRESH_AT_BOOT && !localStorage.getItem(BASE_KEY) && !localStorage.getItem(SEEDED_KEY)
}

/** Freeze helper re-exported for seeders that need a specific moment. */
export { freezeAt }
