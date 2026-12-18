/** Who is on a Housekeeping shift right now (roster × shift hours). Used by the HK overview and the demo checks. */
import { dayKey, type Database, type RecordItem } from "./operations-data"

const toMin = (t = "00:00") => { const [h, m] = t.split(":").map(Number); return (h || 0) * 60 + (m || 0) }
const OFF = ["On leave", "Off duty", "Inactive", "Unavailable"]

/**
 * Housekeeping staff on shift right now: rostered today on a shift whose hours include the current time
 * (or on last night's shift that runs past midnight), and not marked off duty or on leave.
 */
export function hkOnShiftNow(db: Database, now = new Date()): { person: RecordItem; shift: RecordItem }[] {
  const shifts = db.records.Shifts || []
  const roster = db.roster || {}
  const today = dayKey(now)
  const yesterday = dayKey(new Date(now.getTime() - 86400000))
  const mins = now.getHours() * 60 + now.getMinutes()
  const running = (name: string | undefined, sameDay: boolean) => {
    const s = shifts.find((x) => x.title === name && x.status !== "Inactive")
    if (!s || !s.plannedStart || !s.endTime) return undefined
    const start = toMin(s.plannedStart), end = toMin(s.endTime)
    const wraps = end <= start
    if (sameDay) return (wraps ? mins >= start : mins >= start && mins < end) ? s : undefined
    return wraps && mins < end ? s : undefined
  }
  return (db.records["Staff & Roster"] || [])
    .filter((p) => p.department === "Housekeeping" && !OFF.includes(p.status))
    .flatMap((p) => {
      const shift = running(roster[p.title]?.[today], true) || running(roster[p.title]?.[yesterday], false)
      return shift ? [{ person: p, shift }] : []
    })
}
