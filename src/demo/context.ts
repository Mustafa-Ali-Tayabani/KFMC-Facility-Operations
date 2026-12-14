/** What every department seeder gets: the seeded random source and date helpers relative to the demo day. */
import { freezeAt, localMs } from "./clock"
import { Rng } from "./rng"

export type SeedCtx = {
  rng: Rng
  /** The demo day, YYYY-MM-DD. */
  today: string
  /** Date `offset` days from the demo day, YYYY-MM-DD. */
  day: (offset: number) => string
  /** Epoch ms of `hh:mm` local time `offset` days from the demo day. */
  ms: (offset: number, hhmm?: string) => number
  /** ISO timestamp of `hh:mm` local time `offset` days from the demo day. */
  at: (offset: number, hhmm?: string) => string
  /** Freeze the clock at that moment, so domain functions that stamp "now" record it. */
  setTime: (offset: number, hhmm?: string) => void
  /** Scenario being prepared, if any (Load scenario). */
  scenario?: string
}

export function makeCtx(seed: number, today: string, scenario?: string): SeedCtx {
  const ms = (offset: number, hhmm = "09:00") => {
    const [y, m, d] = today.split("-").map(Number)
    const base = new Date(Date.UTC(y, m - 1, d + offset))
    const iso = base.toISOString().slice(0, 10)
    return localMs(iso, hhmm)
  }
  const day = (offset: number) => {
    const [y, m, d] = today.split("-").map(Number)
    return new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10)
  }
  return {
    rng: new Rng(seed),
    today,
    day,
    ms,
    at: (offset, hhmm) => new Date(ms(offset, hhmm)).toISOString(),
    setTime: (offset, hhmm) => freezeAt(ms(offset, hhmm)),
    scenario,
  }
}
