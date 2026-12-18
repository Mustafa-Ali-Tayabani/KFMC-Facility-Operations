/**
 * Calendar extras (Round 4): Ramadan hours, shift overlay, shift swaps, recurring events, staff
 * coverage and reminders. Data only — the screens are in CalendarExtras.tsx and CalendarView.tsx.
 * Shift and roster data are read from the operations store (Shift Management + Staff & Roster);
 * the calendar never writes that store. Everything new lives in its own localStorage key:
 *   kfmc-cal-swaps-v1      shift swap requests with their audit trail
 *   kfmc-cal-series-v1     recurring personal / team events
 *   kfmc-cal-reminders-v1  per-event reminders and the ones already shown
 *   kfmc-cal-coverage-v1   required staff per role where the shift data has no number (Pending KFMC)
 *   kfmc-cal-ramadan-v1    Ramadan mode on/off and dismissed suggestions
 * All times come from the demo clock (src/demo/clock.ts replaces Date globally).
 */
import { load as loadOps, storageKey as opsKey, type RecordItem } from "./operations-data"

/* ───────────── Small date helpers ───────────── */
export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
export const dayOf = (s: string) => new Date(`${s}T00:00:00`)
export const plusDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
export const toMin = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return (h || 0) * 60 + (m || 0) }
export const atTime = (day: string, hhmm: string) => { const d = dayOf(day); d.setMinutes(toMin(hhmm)); return d }
const read = <T,>(key: string, fallback: T): T => { try { return JSON.parse(localStorage.getItem(key) || "null") ?? fallback } catch { return fallback } }
const write = (key: string, v: unknown) => { localStorage.setItem(key, JSON.stringify(v)); window.dispatchEvent(new Event("kfmc-cal")) }
const uid = () => (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`)

/* ───────────── Ramadan ───────────── */
/** Hijri month (1–12) of a date in the Umm al-Qura calendar. */
export function hijriMonth(d: Date): number {
  try {
    const p = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { month: "numeric" }).formatToParts(d).find((x) => x.type === "month")
    return Number(p?.value) || 0
  } catch { return 0 }
}
export const isRamadan = (d: Date) => hijriMonth(d) === 9
export const hijriYear = (d: Date) => {
  try { return new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { year: "numeric" }).formatToParts(d).find((x) => x.type === "year")?.value || "" } catch { return "" }
}
/** Ramadan working hours by shift. None of these are confirmed by KFMC yet (shown with a Pending badge). */
export const RAMADAN_HOURS: Record<string, { start: string; end: string; pending: boolean }> = {
  Day: { start: "09:00", end: "15:00", pending: true },
  Morning: { start: "07:00", end: "13:00", pending: true },
  Afternoon: { start: "13:00", end: "19:00", pending: true },
  Night: { start: "19:00", end: "07:00", pending: true },
}
/** Office (day staff) band drawn on the grid in Ramadan mode. */
export const RAMADAN_DAY = RAMADAN_HOURS.Day
type RamadanPrefs = { on: boolean; dismissed: string[] }
const RKEY = "kfmc-cal-ramadan-v1"
export const loadRamadan = (): RamadanPrefs => ({ on: false, dismissed: [], ...read<Partial<RamadanPrefs>>(RKEY, {}) })
export const saveRamadan = (p: RamadanPrefs) => write(RKEY, p)

/* ───────────── Shifts and roster (read-only from the operations store) ───────────── */
export type ShiftDef = { title: string; start: string; end: string; required: number; color: string; pending?: boolean }
export type People = { name: string; role: string; dept: string }
export type RosterData = { roster: Record<string, Record<string, string>>; shifts: ShiftDef[]; people: People[] }
export function readRoster(): RosterData {
  type OpsLike = { roster?: Record<string, Record<string, string>>; records?: Record<string, RecordItem[]> }
  let db = read<OpsLike | null>(opsKey, null)
  if (!db?.records) { try { db = loadOps() } catch { db = null } }
  const shifts = (db?.records?.Shifts || []).filter((s) => s.status !== "Inactive").map((s) => ({
    title: s.title, start: s.plannedStart || "08:00", end: s.endTime || "16:00", required: Number(s.requiredCount) || 0, color: s.color || "#1B5FA8",
  }))
  const people = (db?.records?.["Staff & Roster"] || []).map((p) => ({ name: p.title, role: p.category || "", dept: p.department || "" }))
  return { roster: db?.roster || {}, shifts, people }
}
/** A shift's hours on a day, with Ramadan hours when the mode is on. */
export function shiftHours(def: ShiftDef | undefined, title: string, ramadan: boolean): { start: string; end: string; pending: boolean } {
  if (ramadan && RAMADAN_HOURS[title]) return RAMADAN_HOURS[title]
  return { start: def?.start || "08:00", end: def?.end || "16:00", pending: false }
}
export type ShiftSpan = { person: string; title: string; day: string; start: Date; end: Date; color: string; pending: boolean; swapped?: boolean }
const OFF = /^(off|leave|)$/i
/** One person's shift on a day (the roster cell, after approved swaps), or null when off. */
export function shiftOf(data: RosterData, swaps: Swap[], person: string, day: string, ramadan: boolean): ShiftSpan | null {
  const eff = effectiveCell(data, swaps, person, day)
  if (!eff || OFF.test(eff.title)) return null
  const def = data.shifts.find((s) => s.title === eff.title)
  const h = shiftHours(def, eff.title, ramadan)
  const start = atTime(day, h.start)
  let end = atTime(day, h.end)
  if (end <= start) end = plusDays(end, 1)
  return { person, title: eff.title, day, start, end, color: def?.color || "#1B5FA8", pending: h.pending, swapped: eff.swapped }
}
/** Roster cell after approved swaps: A and B exchange their cells for that day. */
export function effectiveCell(data: RosterData, swaps: Swap[], person: string, day: string): { title: string; swapped: boolean } | null {
  const base = data.roster[person]?.[day]
  const s = swaps.find((x) => x.status === "Approved" && x.date === day && (x.from === person || x.to === person))
  if (!s) return base === undefined ? null : { title: base, swapped: false }
  const other = s.from === person ? s.to : s.from
  return { title: data.roster[other]?.[day] || "Off", swapped: true }
}
/** Spans of a person that touch a day (yesterday's night shift runs into the morning). */
export function spansOn(data: RosterData, swaps: Swap[], person: string, day: Date, ramadan: boolean): ShiftSpan[] {
  const d0 = new Date(day); d0.setHours(0, 0, 0, 0)
  const d1 = plusDays(d0, 1)
  return [plusDays(d0, -1), d0].map((d) => shiftOf(data, swaps, person, isoDay(d), ramadan)).filter((s): s is ShiftSpan => !!s && s.start < d1 && s.end > d0)
}
export const roleOf = (data: RosterData, person: string) => data.people.find((p) => p.name === person)?.role || ""

/* ───────────── Coverage ───────────── */
const CKEY = "kfmc-cal-coverage-v1"
export const loadCoverageReq = (): Record<string, number> => read(CKEY, {})
export const saveCoverageReq = (v: Record<string, number>) => write(CKEY, v)
export type CoverageHour = { hour: number; on: number; required: number; pending: boolean }
/** Staff on shift vs required, hour by hour, for one role on one day. Required comes from Shift Management
 * (required count of the shifts running in that hour) for cleaners; other roles use a configurable number (Pending). */
export function coverage(data: RosterData, swaps: Swap[], role: string, day: Date, ramadan: boolean, custom: Record<string, number>): CoverageHour[] {
  const people = data.people.filter((p) => p.role === role && data.roster[p.name]).map((p) => p.name)
  const spans = people.flatMap((p) => spansOn(data, swaps, p, day, ramadan))
  const fromShifts = role === "Cleaner" && data.shifts.some((s) => s.required > 0)
  return Array.from({ length: 24 }, (_, hour) => {
    const t0 = new Date(day); t0.setHours(hour, 0, 0, 0)
    const t1 = new Date(t0.getTime() + 3600000)
    const on = spans.filter((s) => s.start < t1 && s.end > t0).length
    let required = custom[role] ?? 1, pending = true
    if (fromShifts) {
      required = data.shifts.filter((s) => {
        const h = shiftHours(s, s.title, ramadan)
        const days = [plusDays(t0, -1), t0].map((d) => { const a = atTime(isoDay(d), h.start); let b = atTime(isoDay(d), h.end); if (b <= a) b = plusDays(b, 1); return [a, b] as const })
        return s.title !== "Day" && days.some(([a, b]) => a < t1 && b > t0)
      }).reduce((n, s) => n + s.required, 0)
      pending = ramadan
    }
    return { hour, on, required, pending }
  })
}

/* ───────────── Swap requests ───────────── */
export type SwapStatus = "Pending" | "Approved" | "Rejected" | "Cancelled"
export type SwapAudit = { at: string; by: string; role: string; action: string; note?: string }
export type Swap = { id: string; ref: string; date: string; from: string; to: string; role: string; dept: string; fromShift: string; toShift: string; note: string; status: SwapStatus; audit: SwapAudit[] }
const SKEY = "kfmc-cal-swaps-v1"
export const loadSwaps = (): Swap[] => read<Swap[]>(SKEY, [])
const saveSwaps = (v: Swap[]) => write(SKEY, v)
export function requestSwap(input: Omit<Swap, "id" | "ref" | "status" | "audit">, actor: { person: string; role: string }): Swap {
  const all = loadSwaps()
  const s: Swap = { ...input, id: uid(), ref: `SW-${String(all.length + 1).padStart(3, "0")}`, status: "Pending", audit: [{ at: new Date().toISOString(), by: actor.person, role: actor.role, action: "Requested", note: input.note || undefined }] }
  saveSwaps([s, ...all])
  return s
}
export function decideSwap(id: string, status: Exclude<SwapStatus, "Pending">, actor: { person: string; role: string }, note = "") {
  saveSwaps(loadSwaps().map((s) => (s.id === id && s.status === "Pending" ? { ...s, status, audit: [...s.audit, { at: new Date().toISOString(), by: actor.person, role: actor.role, action: status, note: note || undefined }] } : s)))
}
/** Only supervisors (and the section head / operations manager above them) approve swaps. */
export const canApproveSwaps = (role: string) => /Supervisor|Section Head|Operations Manager/i.test(role)

/* ───────────── Recurring events ───────────── */
export type Freq = "none" | "daily" | "weekly" | "monthly"
export type ReminderLead = "none" | "15m" | "1h" | "1d"
export const LEAD_MS: Record<ReminderLead, number> = { none: 0, "15m": 15 * 60000, "1h": 3600000, "1d": 86400000 }
export type Override = { deleted?: boolean; title?: string; where?: string; date?: string; time?: string; mins?: number }
export type Series = {
  id: string; title: string; where: string; visibility: "personal" | "team"
  owner: string; ownerRole: string; dept: string
  startDate: string; time: string; mins: number
  freq: Freq; weekdays: number[]; ends: "never" | "on" | "after"; until?: string; count?: number
  reminder: ReminderLead; exceptions: Record<string, Override>; createdAt: string
}
const EKEY = "kfmc-cal-series-v1"
export const loadSeries = (): Series[] => read<Series[]>(EKEY, [])
export function saveSeries(s: Series) { const all = loadSeries(); saveSeriesAll(all.some((x) => x.id === s.id) ? all.map((x) => (x.id === s.id ? s : x)) : [...all, s]) }
export const saveSeriesAll = (v: Series[]) => write(EKEY, v)
export const deleteSeries = (id: string) => saveSeriesAll(loadSeries().filter((s) => s.id !== id))
export const newSeriesId = uid
/** Base dates of a series (YYYY-MM-DD), in order, up to `limit` date. Count includes deleted ones (as in RFC 5545). */
export function baseDates(s: Series, limit: string): string[] {
  const out: string[] = []
  const start = dayOf(s.startDate)
  const end = s.ends === "on" && s.until && s.until < limit ? s.until : limit
  const max = s.ends === "after" ? Math.max(1, s.count || 1) : s.freq === "none" ? 1 : 2000
  const push = (d: Date) => { const k = isoDay(d); if (k <= end && out.length < max) out.push(k); return k <= end && out.length < max }
  if (s.freq === "none") { push(start); return out }
  if (s.freq === "daily") { for (let d = start; push(d); d = plusDays(d, 1)); return out }
  if (s.freq === "weekly") {
    const wd = s.weekdays.length ? s.weekdays : [start.getDay()]
    for (let d = start; isoDay(d) <= end && out.length < max; d = plusDays(d, 1)) if (wd.includes(d.getDay())) push(d)
    return out
  }
  const dom = start.getDate()
  for (let m = 0; m < 600; m++) {
    const d = new Date(start.getFullYear(), start.getMonth() + m, dom)
    if (d.getDate() !== dom) continue // e.g. the 31st in a 30-day month: skipped, as RRULE does
    if (!push(d)) break
  }
  return out
}
export type Occurrence = { series: Series; base: string; start: Date; end: Date; title: string; where: string; edited: boolean }
export function occurrences(s: Series, from: Date, to: Date): Occurrence[] {
  // Overrides can move an occurrence by a few days, so look a little past the range.
  return baseDates(s, isoDay(plusDays(to, 31))).flatMap((base) => {
    const o = s.exceptions[base] || {}
    if (o.deleted) return []
    const start = atTime(o.date || base, o.time || s.time)
    const end = new Date(start.getTime() + (o.mins || s.mins) * 60000)
    if (start < from || start >= to) return []
    return [{ series: s, base, start, end, title: o.title || s.title, where: o.where ?? s.where, edited: !!(o.title || o.where !== undefined || o.date || o.time || o.mins) }]
  })
}
/** Who sees a series: the owner always; a team event also the owner's department. */
export const seriesVisible = (s: Series, person: string, dept: string) => s.owner === person || (s.visibility === "team" && s.dept === dept)

/* ───────────── RRULE / .ics ───────────── */
const BYDAY = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"]
const utc = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")
export function rrule(s: Series): string | null {
  if (s.freq === "none") return null
  const parts = [`FREQ=${s.freq.toUpperCase()}`]
  if (s.freq === "weekly") parts.push(`BYDAY=${(s.weekdays.length ? s.weekdays : [dayOf(s.startDate).getDay()]).map((d) => BYDAY[d]).join(",")}`)
  if (s.freq === "monthly") parts.push(`BYMONTHDAY=${dayOf(s.startDate).getDate()}`)
  if (s.ends === "on" && s.until) parts.push(`UNTIL=${utc(atTime(s.until, "23:59"))}`)
  if (s.ends === "after" && s.count) parts.push(`COUNT=${s.count}`)
  return `RRULE:${parts.join(";")}`
}
const esc = (t: string) => t.replace(/[,;]/g, " ")
/** VEVENT lines for a series: the master with RRULE and EXDATE, then one VEVENT per edited occurrence. */
export function seriesIcs(s: Series): string[] {
  const stamp = utc(new Date())
  const first = atTime(s.startDate, s.time)
  const lines = ["BEGIN:VEVENT", `UID:series-${s.id}@kfmc-demo`, `DTSTAMP:${stamp}`, `DTSTART:${utc(first)}`, `DTEND:${utc(new Date(first.getTime() + s.mins * 60000))}`, `SUMMARY:${esc(s.title)}`]
  if (s.where) lines.push(`LOCATION:${esc(s.where)}`)
  const r = rrule(s); if (r) lines.push(r)
  const ex = Object.entries(s.exceptions).filter(([, o]) => o.deleted).map(([d]) => utc(atTime(d, s.time)))
  if (ex.length) lines.push(`EXDATE:${ex.join(",")}`)
  if (s.reminder !== "none") lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(s.title)}`, `TRIGGER:-PT${LEAD_MS[s.reminder] / 60000}M`, "END:VALARM")
  lines.push("END:VEVENT")
  Object.entries(s.exceptions).filter(([, o]) => !o.deleted).forEach(([base, o]) => {
    const st = atTime(o.date || base, o.time || s.time)
    lines.push("BEGIN:VEVENT", `UID:series-${s.id}@kfmc-demo`, `DTSTAMP:${stamp}`, `RECURRENCE-ID:${utc(atTime(base, s.time))}`, `DTSTART:${utc(st)}`,
      `DTEND:${utc(new Date(st.getTime() + (o.mins || s.mins) * 60000))}`, `SUMMARY:${esc(o.title || s.title)}`, ...((o.where ?? s.where) ? [`LOCATION:${esc(o.where ?? s.where)}`] : []), "END:VEVENT")
  })
  return lines
}

/* ───────────── Reminders ───────────── */
export type ReminderEntry = { lead: ReminderLead; at: string; title: string }
type ReminderStore = { set: Record<string, ReminderEntry>; fired: Record<string, string> }
const MKEY = "kfmc-cal-reminders-v1"
export const loadReminders = (): ReminderStore => ({ set: {}, fired: {}, ...read<Partial<ReminderStore>>(MKEY, {}) })
export function setReminder(id: string, lead: ReminderLead, at: Date, title: string) {
  const r = loadReminders()
  // "No reminder" on one date of a recurring event is kept, so it overrides the series reminder.
  if (lead === "none" && !id.startsWith("rec:")) delete r.set[id]
  else r.set[id] = { lead, at: at.toISOString(), title }
  write(MKEY, r)
}
export type DueReminder = { key: string; id: string; title: string; at: Date; lead: ReminderLead }
/** Reminders whose time has passed (within the last day) and were not shown yet; marks them shown. */
export function takeDueReminders(now: number, series: Series[], person: string, dept: string): DueReminder[] {
  const r = loadReminders()
  const cand: DueReminder[] = Object.entries(r.set).map(([id, e]) => ({ key: `${id}|${e.at}`, id, title: e.title, at: new Date(e.at), lead: e.lead }))
  // Recurring events carry their reminder on the series; an occurrence entry in `set` replaces it.
  const from = new Date(now - 86400000), to = new Date(now + 2 * 86400000)
  series.filter((s) => s.reminder !== "none" && seriesVisible(s, person, dept)).forEach((s) => occurrences(s, from, to).forEach((o) => {
    const id = `rec:${s.id}:${o.base}`
    if (!r.set[id]) cand.push({ key: `${id}|${o.start.toISOString()}`, id, title: o.title, at: o.start, lead: s.reminder })
  }))
  const due = cand.filter((c) => { if (c.lead === "none") return false; const when = c.at.getTime() - LEAD_MS[c.lead]; return !r.fired[c.key] && when <= now && now - when < 86400000 })
  if (due.length) { due.forEach((d) => (r.fired[d.key] = new Date(now).toISOString())); write(MKEY, r) }
  return due
}
