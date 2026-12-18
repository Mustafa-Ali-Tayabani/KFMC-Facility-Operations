/**
 * Calendar (all roles, all departments): Day / Week / Month / Agenda.
 * Data sources are unchanged from the first calendar: engine tasks (checklists and tasks), the PPM plan,
 * catering days, discharges, housing move-ins, month end; plus the housing holiday list.
 * View and date live in the URL: #Calendar?view=week&date=2026-12-10.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react"
import Icon from "./Icon"
import Tabs, { useHashParam, useTabParam } from "./ui/Tabs"
import { rememberOpen } from "./departments"
import { loadHousing, unitName } from "./housing-data"
import { loadCatering } from "./catering-data"
import { loadRooms } from "./rooms-data"
import { extractChain } from "./MonthlyExtract"
import { ppmAreas } from "./ppm-data"
import { templateById } from "./forms-data"
import { load as loadOps } from "./operations-data"
import { audit, deptLabel, ensureTask, isOverdue, openRecord, setTaskStatus, taskDone, updateEngine, useEngine, type EngineDept, type ServiceRequest, type Task } from "./engine"
import type { Ctx } from "./SharedViews"
import { getLang, t as tr } from "./i18n"
import {
  RAMADAN_DAY, canApproveSwaps, decideSwap, deleteSeries, hijriYear, isRamadan, loadRamadan, loadReminders, loadSeries, loadSwaps, newSeriesId, occurrences,
  readRoster, saveRamadan, saveSeries, seriesIcs, seriesVisible, setReminder, shiftOf, spansOn, takeDueReminders, toMin, loadCoverageReq,
  type DueReminder, type ReminderLead, type Series, type ShiftSpan, type Swap,
} from "./calendar-extras"
import { CoverageRow, EventDialog, RamadanBanner, ReminderSelect, SeriesChoice, SwapDialog, persistCoverage, type EventMode } from "./CalendarExtras"

/* ───────────── Model ───────────── */
export type CalKind = "checklist" | "task" | "ppm" | "catering" | "housing" | "discharge" | "monthend" | "holiday" | "event" | "shift"
type CalStatus = "overdue" | "soon" | "progress" | "done" | "returned" | "open"
export type CalEv = {
  id: string; kind: CalKind; start: Date; end: Date; allDay: boolean
  /** Short title: form code · short area · shift/meal. */
  title: string; full: string; status: CalStatus
  where?: string; who?: string; ref?: string; dept: EngineDept
  scope: "mine" | "team" | "all"; open?: () => void; taskId?: string; movable: boolean; repeatKey?: string; count?: number
  /** Round 4: shift swap request / recurring event occurrence (series id + base date). */
  swapId?: string; seriesId?: string; base?: string
}
const KINDS: { key: CalKind; label: string }[] = [
  { key: "checklist", label: "Checklists" }, { key: "task", label: "Tasks" }, { key: "ppm", label: "PPM" }, { key: "catering", label: "Catering" },
  { key: "housing", label: "Housing" }, { key: "discharge", label: "Discharges" }, { key: "monthend", label: "Month end" }, { key: "holiday", label: "Holidays" },
  { key: "event", label: "Events" }, { key: "shift", label: "Shift swaps" },
]
/** Kinds added after people saved their type filter: shown unless switched off later. */
const NEW_KINDS: CalKind[] = ["event", "shift"]
const isLead = (role: string) => /Supervisor|Head|Manager|Chef|Leader|Coordinator|Inspector|Officer/i.test(role)
type View = "day" | "week" | "month" | "agenda"
type Scope = "mine" | "team" | "all"
type StatusFilter = "all" | "overdue" | "open" | "done"
// Full day: night-shift and early items (e.g. 04:12) sit at their real time instead of being pinned to the top.
const H0 = 0, H1 = 24, HOUR = 48

/* ───────────── Dates ───────────── */
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
const parse = (s: string) => new Date(`${s}T00:00:00`)
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
const startOfWeek = (d: Date) => addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), -d.getDay())
const sameDay = (a: Date, b: Date) => iso(a) === iso(b)
const loc = () => (getLang() === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB")
const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(loc(), o)
const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
const hijri = (d: Date) => d.toLocaleDateString(getLang() === "ar" ? "ar-SA-u-ca-islamic-umalqura-nu-latn" : "en-SA-u-ca-islamic-umalqura", { day: "numeric", month: "short" })
const isWeekend = (d: Date) => d.getDay() === 5 || d.getDay() === 6
const shortArea = (s = "") => s.split(/ [–—-] | · |, /)[0].trim()

/* ───────────── Collect events (same sources as before) ───────────── */
/** Checklist card title: code · where · shift/meal. Shift and meal never double as the place
 * (scheduled slots used to store "1st" as the location, giving "HK-DC-02 · 1st · 1st"). */
const SLOT_KEYS = ["shift", "Shift", "meal", "Meal", "date", "pattern"]
function checklistTitle(code: string, tplTitle: string, header: Record<string, string> = {}, location = "") {
  const slot = header.meal || header.Meal || header.shift || header.Shift || ""
  const placeFromHeader = Object.entries(header).filter(([k, v]) => v && !SLOT_KEYS.includes(k)).map(([, v]) => v)
  const loc = shortArea(location)
  const place = placeFromHeader.length ? shortArea(placeFromHeader[placeFromHeader.length - 1]) : loc && loc !== slot && !Object.values(header).includes(loc) ? loc : shortArea((tplTitle.split(" · ")[1] || tplTitle).split(",")[0])
  const when = !slot ? "" : /^\d(st|nd|rd|th)$/i.test(slot) ? tr(`${slot.toLowerCase()} shift`) : tr(slot)
  return [code, place, when].filter(Boolean).join(" · ")
}
function taskStatus(t: Task, now: number): CalStatus {
  if (taskDone(t.status)) return "done"
  if (/return/i.test(t.note || "")) return "returned"
  if (isOverdue(t.due, false, now)) return "overdue"
  if (t.status === "In Progress") return "progress"
  if (new Date(t.due).getTime() - now < 2 * 3600000) return "soon"
  return "open"
}
function collect(ctx: Ctx, tasks: Task[], from: Date, to: Date, now: number, requests: ServiceRequest[] = []): CalEv[] {
  const out: CalEv[] = []
  const days: Date[] = []
  for (let d = new Date(from); d < to; d = addDays(d, 1)) days.push(d)
  // Overdue items from earlier days carry forward to today (all day), like overdue requests, so "My day" and the day list agree.
  const today0 = new Date(now); today0.setHours(0, 0, 0, 0)
  // Engine tasks: form tasks are checklists, the rest are tasks. Scope: my role → team (my department) → all.
  tasks.filter((t) => t.due && t.status !== "Cancelled").forEach((t) => {
    const status = taskStatus(t, now)
    const carry = status === "overdue" && new Date(t.due) < today0
    const start = carry ? today0 : new Date(t.due)
    const tpl = t.formId ? templateById(t.formId) : undefined
    const title = tpl ? checklistTitle(tpl.code, tpl.title, t.formHeader, t.location) : t.title
    const mine = t.role === ctx.role && (!t.assignee || t.assignee === ctx.person)
    out.push({
      id: `task:${t.id}`, kind: t.formId ? "checklist" : "task", start, end: carry ? start : new Date(start.getTime() + 30 * 60000), allDay: carry,
      title, full: t.title, status, where: t.location, who: t.assignee || t.role, ref: t.ref, dept: t.dept,
      scope: mine ? "mine" : t.dept === ctx.dept ? "team" : "all", open: () => openRecord({ type: "task", id: t.id }), taskId: t.id,
      movable: mine && !taskDone(t.status), repeatKey: `${t.formId || t.title}|${shortArea(t.location)}`,
    })
  })
  // Open work orders and service requests, at their response deadline. Overdue ones carry forward to today (all day).
  requests.filter((r) => r.slaDue && ["New", "Assigned", "In Progress", "Reopened"].includes(r.status)).forEach((r) => {
    const due = new Date(r.slaDue), late = due.getTime() < now
    const start = late ? today0 : due
    if (start < from || start >= to) return
    const mine = r.assignee ? r.assignee === ctx.role || (!!r.external && r.ownerRole === ctx.role) : r.ownerRole === ctx.role
    out.push({
      id: `req:${r.id}`, kind: "task", start, end: late ? start : new Date(due.getTime() + 30 * 60000), allDay: late,
      title: `${r.ref} · ${r.title}`, full: r.title, status: late ? "overdue" : r.status === "In Progress" ? "progress" : "open", where: r.location, who: r.assignee || r.ownerRole, ref: r.ref, dept: r.toDept,
      scope: mine ? "mine" : r.toDept === ctx.dept ? "team" : "all", open: () => openRecord({ type: "request", id: r.id }), movable: false,
    })
  })
  const dept = ctx.dept
  // Housekeeping Task Board records (tasks and checklist assignments). Read-only here: the board owns their edits.
  if (dept === "housekeeping") {
    const ops = loadOps()
    ;([["Tasks", "task"], ["Checklist Assignment", "checklist"]] as const).forEach(([mod, kind]) => (ops.records[mod] || []).forEach((r) => {
      if (!r.due || r.unpublished) return
      const due = new Date(r.due); if (isNaN(due.getTime())) return
      const closed = /closed|completed|approved/i.test(r.status)
      const late = !closed && !r.reviewFlags?.length && isOverdue(due.toISOString(), false, now)
      const carry = late && due < today0
      const s = carry ? today0 : due
      if (s < from || s >= to) return
      const mine = r.assignee === ctx.person || (r.assignedStaff || []).includes(ctx.person)
      out.push({
        id: `hk:${r.id}`, kind, start: s, end: carry ? s : new Date(s.getTime() + (r.duration || 30) * 60000), allDay: carry,
        title: kind === "checklist" ? [r.code, shortArea(r.location)].filter(Boolean).join(" · ") || r.title : r.title, full: r.title,
        status: closed ? "done" : r.reviewFlags?.length ? "returned" : late ? "overdue" : /progress|pending/i.test(r.status) ? "progress" : s.getTime() - now < 2 * 3600000 ? "soon" : "open",
        where: r.location, who: r.assignee || tr("Not assigned"), dept: "housekeeping", scope: mine ? "mine" : "team",
        open: () => ctx.onNavigate(mod === "Tasks" ? (/Supervisor|Manager|Head|Leader/i.test(ctx.role) ? "Tasks" : "My Tasks") : "Checklist Assignment"), movable: false, repeatKey: kind === "checklist" || r.recurrence ? `${r.code || r.title}|${r.location}` : undefined,
      })
    }))
  }
  if (dept === "food" || dept === "support") {
    days.filter((d) => d.getDate() === 1).forEach((d) => out.push({
      id: `ppm:${iso(d)}`, kind: "ppm", start: d, end: d, allDay: true, title: `PPM · ${ppmAreas.length} ${tr("areas")}`,
      full: `PPM due this week · ${ppmAreas.length} areas`, status: "open", dept: "support", scope: "team", open: () => ctx.onNavigate("Service Desk"), movable: false,
    }))
    loadCatering().operations.forEach((o) => { const d = parse(o.date); if (d >= from && d < to) out.push({
      id: `cat:${o.id}`, kind: "catering", start: d, end: d, allDay: true, title: `${o.ref} · ${tr(o.status)}`, full: `${o.ref} · ${o.status}${o.verified ? " · verified" : ""}`,
      status: o.verified ? "done" : "open", where: o.kitchen, ref: o.ref, dept: "food", scope: dept === "food" ? "mine" : "team",
      open: () => ctx.onNavigate(dept === "food" ? "Daily Operation" : "Catering Report"), movable: false,
    }) })
  }
  if (dept === "housekeeping" || dept === "support") loadRooms().events.forEach((e) => { const s = new Date(e.at); if (s >= from && s < to) out.push({
    id: `dis:${e.id}`, kind: "discharge", start: s, end: new Date(s.getTime() + 45 * 60000), allDay: false, title: `${tr("Discharge")} · ${e.room}`, full: `${e.ref} · discharge ${e.room}`,
    status: e.readyAt ? "done" : isOverdue(new Date(s.getTime() + 2 * 3600000).toISOString(), false, now) ? "overdue" : "open", where: e.room, ref: e.ref, dept: "housekeeping",
    scope: dept === "housekeeping" ? "mine" : "team", open: dept === "housekeeping" ? () => openRecord({ type: "operation", id: e.id }) : undefined, movable: false,
  }) })
  if (dept === "housing" || dept === "support") {
    const h = loadHousing()
    h.requests.filter((q) => q.assignment?.arrivalDate).forEach((q) => {
      const a = q.assignment!, s = a.arrivalTime ? new Date(`${a.arrivalDate}T${a.arrivalTime}`) : parse(a.arrivalDate)
      if (s < from || s >= to) return
      out.push({ id: `hs:${q.id}`, kind: "housing", start: s, end: new Date(s.getTime() + 3600000), allDay: !a.arrivalTime, title: `${tr("Move-in")} · ${unitName(h, a.unitId)}`,
        full: `${q.ref} · move-in ${unitName(h, a.unitId)}`, status: q.status === "Completed" ? "done" : "open", ref: q.ref, dept: "housing", scope: dept === "housing" ? "mine" : "team",
        open: () => { rememberOpen("request", q.id, "Requests"); ctx.onNavigate(dept === "housing" ? "Requests" : "Housing") }, movable: false })
    })
    h.settings.holidays.forEach((x) => { const d = parse(x.date); if (d >= from && d < to) out.push({ id: `hol:${x.date}`, kind: "holiday", start: d, end: d, allDay: true, title: x.name, full: x.name, status: "open", dept: "housing", scope: "mine", movable: false }) })
  }
  if (extractChain.some((s) => s.roles.includes(ctx.role))) days.filter((d) => addDays(d, 1).getDate() === 1).forEach((d) => out.push({
    id: `me:${iso(d)}`, kind: "monthend", start: d, end: d, allDay: true, title: `${tr("Month end")} · ${tr("Extract")}`, full: `Month end · catering extract ${iso(d).slice(0, 7)}`,
    status: "open", dept: "support", scope: "mine", open: () => ctx.onNavigate("Extract"), movable: false,
  }))
  return out
}
/** Repeats on one day (same form and area) become one "×N" card. */
function collapse(list: CalEv[]): CalEv[] {
  const by = new Map<string, CalEv[]>()
  list.forEach((e) => { const k = e.repeatKey ? `${iso(e.start)}|${e.repeatKey}` : e.id; by.set(k, [...(by.get(k) || []), e]) })
  return [...by.values()].map((g) => {
    if (g.length === 1) return g[0]
    const first = [...g].sort((a, b) => a.start.getTime() - b.start.getTime())[0]
    const rank: CalStatus[] = ["overdue", "returned", "soon", "progress", "open", "done"]
    const status = rank.find((r) => g.some((e) => e.status === r)) || "open"
    return { ...first, id: `${first.id}+${g.length}`, count: g.length, status, movable: false }
  })
}

/** Round 4 items: shift swap requests (at the shift's time) and recurring personal / team events. */
function extras(ctx: Ctx, swaps: Swap[], series: Series[], from: Date, to: Date, ramadan: boolean, roster: ReturnType<typeof readRoster>): CalEv[] {
  const out: CalEv[] = []
  const approver = canApproveSwaps(ctx.role)
  swaps.forEach((s) => {
    if (s.status === "Cancelled") return
    const involved = s.from === ctx.person || s.to === ctx.person
    if (!involved && !(approver && s.dept === ctx.dept)) return
    const d = new Date(`${s.date}T00:00:00`)
    if (d < from || d >= to) return
    const span = shiftOf({ ...roster, roster: { [s.from]: { [s.date]: s.fromShift } } }, [], s.from, s.date, ramadan)
    const start = span?.start || d, end = span?.end || d
    out.push({
      id: `swap:${s.id}`, kind: "shift", start, end: end.getTime() - start.getTime() > 3 * 3600000 ? new Date(start.getTime() + 3 * 3600000) : end, allDay: !span,
      title: `${tr("Swap")} · ${tr(s.fromShift)} · ${s.from === ctx.person ? s.to : s.from}`, full: `${tr("Shift swap")} · ${tr(s.fromShift)} · ${s.from} ⇄ ${s.to}`,
      status: s.status === "Approved" ? "done" : s.status === "Rejected" ? "returned" : "progress", who: `${s.from} ⇄ ${s.to}`, ref: s.ref, dept: ctx.dept,
      scope: involved ? "mine" : "team", movable: false, swapId: s.id,
    })
  })
  series.filter((s) => seriesVisible(s, ctx.person, ctx.dept)).forEach((s) => occurrences(s, from, to).forEach((o) => out.push({
    id: `rec:${s.id}:${o.base}`, kind: "event", start: o.start, end: o.end, allDay: false, title: o.title, full: o.title, status: "open",
    where: o.where || undefined, who: s.owner, dept: s.dept as EngineDept, scope: s.owner === ctx.person ? "mine" : "team", movable: false, seriesId: s.id, base: o.base,
  })))
  return out
}

/* ───────────── Small parts ───────────── */
function StatusIcon({ s }: { s: CalStatus }) {
  if (s === "done") return <Icon name="check" size={12} />
  if (s === "returned") return <i className="cal-glyph" aria-hidden>↺</i>
  if (s === "progress") return <i className="cal-half" aria-hidden />
  if (s === "overdue" || s === "soon") return <i className="cal-dot" aria-hidden />
  return null
}
const statusText = (s: CalStatus) => tr({ overdue: "Overdue", soon: "Due soon", progress: "In progress", done: "Done", returned: "Returned", open: "Open" }[s])
function Card({ e, style, onOpen, compact }: { e: CalEv; style?: React.CSSProperties; onOpen: (e: CalEv, el: HTMLElement) => void; compact?: boolean }) {
  const short = typeof style?.height === "number" && style.height < 44
  return (
    <button type="button" className={`cal-card k-${e.kind} s-${e.status} ${e.movable ? "movable" : "locked"} ${compact ? "compact" : ""} ${short ? "short" : ""}`} style={style}
      draggable={e.movable} onDragStart={(ev) => { ev.dataTransfer.setData("text/cal", e.id); ev.dataTransfer.effectAllowed = "move" }}
      title={`${e.allDay ? "" : hm(e.start) + " · "}${e.full}${e.movable ? "" : `\n${tr("Can't be moved from the calendar")}`}`}
      onClick={(ev) => { ev.stopPropagation(); onOpen(e, ev.currentTarget) }}>
      <span className="cal-card-top">{!e.allDay && <time>{hm(e.start)}</time>}<StatusIcon s={e.status} />{e.count ? <b className="cal-x">×{e.count}</b> : null}</span>
      <span className="cal-card-title">{e.title}</span>
    </button>
  )
}
function MiniMonth({ date, events, onPick }: { date: Date; events: CalEv[]; onPick: (d: Date) => void }) {
  const [month, setMonth] = useState(() => new Date(date.getFullYear(), date.getMonth(), 1))
  useEffect(() => setMonth(new Date(date.getFullYear(), date.getMonth(), 1)), [date.getFullYear(), date.getMonth()])
  const start = startOfWeek(month), today = new Date()
  const load = (d: Date) => events.filter((e) => sameDay(e.start, d) && e.kind !== "holiday").length
  return (
    <section className="cal-mini" aria-label={tr("Month")}>
      <header>
        <button type="button" className="ui-icon-btn" aria-label={tr("Previous month")} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><Icon name="chevron" size={14} /></button>
        <strong>{fmt(month, { month: "long", year: "numeric" })}</strong>
        <button type="button" className="ui-icon-btn" aria-label={tr("Next month")} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><Icon name="chevron" size={14} /></button>
      </header>
      <div className="cal-mini-grid">
        {Array.from({ length: 7 }, (_, i) => <small key={i}>{fmt(addDays(start, i), { weekday: "narrow" })}</small>)}
        {Array.from({ length: 42 }, (_, i) => { const d = addDays(start, i), n = load(d); return (
          <button type="button" key={i} onClick={() => onPick(d)} className={`${d.getMonth() !== month.getMonth() ? "out" : ""} ${sameDay(d, today) ? "today" : ""} ${sameDay(d, date) ? "sel" : ""} ${isWeekend(d) ? "wk" : ""}`}
            aria-label={fmt(d, { day: "numeric", month: "long" })} data-load={n > 8 ? 3 : n > 3 ? 2 : n > 0 ? 1 : 0}>{d.getDate()}</button>
        ) })}
      </div>
    </section>
  )
}

/* ───────────── Time grid (Day and Week) ───────────── */
function layout(list: CalEv[]) {
  const sorted = [...list].sort((a, b) => a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime())
  const placed: { e: CalEv; lane: number; lanes: number }[] = []
  let cluster: { e: CalEv; lane: number; lanes: number }[] = [], end = 0
  const flush = () => { const n = Math.max(...cluster.map((c) => c.lane)) + 1; cluster.forEach((c) => (c.lanes = n)); placed.push(...cluster); cluster = [] }
  sorted.forEach((e) => {
    const s = e.start.getTime(), f = Math.max(e.end.getTime(), s + 28 / HOUR * 3600000)
    if (cluster.length && s >= end) { flush(); end = 0 }
    const used = new Set(cluster.filter((c) => Math.max(c.e.end.getTime(), c.e.start.getTime() + 28 / HOUR * 3600000) > s).map((c) => c.lane))
    let lane = 0; while (used.has(lane)) lane++
    cluster.push({ e, lane, lanes: 1 }); end = Math.max(end, f)
  })
  if (cluster.length) flush()
  return placed
}
/** A shaded span on a grid column: the viewer's shift (overlay) or a person's shift in person lanes. */
type Band = { key: string; start: Date; end: Date; label: string; color: string; pending?: boolean; onClick?: () => void }
/** A grid column: a day (Day / Week) or a resource on one day (person / area lanes). */
type Col = { key: string; day: Date; head: ReactNode; match: (e: CalEv) => boolean; cls?: string; bands?: Band[] }
const dayCol = (d: Date, now: Date, hijriOn: boolean, bands?: Band[]): Col => ({
  key: iso(d), day: d, match: (e) => sameDay(e.start, d), cls: `${isWeekend(d) ? "wk" : ""} ${sameDay(d, now) ? "today" : ""}`, bands,
  head: <><small>{fmt(d, { weekday: "short" })}</small><strong>{d.getDate()}</strong>{hijriOn && <em>{hijri(d)}</em>}</>,
})
function TimeGrid({ cols, events, now, onOpen, onSlot, onDrop, onMore, work, lanes }: {
  cols: Col[]; events: CalEv[]; now: Date; onOpen: (e: CalEv, el: HTMLElement) => void
  onSlot: (at: Date) => void; onDrop: (id: string, at: Date) => void; onMore: (d: Date) => void
  /** Ramadan mode: working hours (minutes from midnight); the rest of the day is dimmed. */
  work?: { start: number; end: number }; lanes?: boolean
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const days = cols.map((c) => c.day)
  // Open on the first open item of the visible days, or an hour before now on today, whichever is earlier (07:00 when empty).
  // Land on an hour line with a little room so the top hour label is never cut in half.
  useEffect(() => {
    const el = scroller.current; if (!el) return
    const timed = events.filter((e) => !e.allDay && e.status !== "done" && days.some((d) => sameDay(d, e.start))).map((e) => e.start.getHours())
    const candidates = [...timed, ...(days.some((d) => sameDay(d, now)) ? [now.getHours() - 1] : [])]
    const hour = Math.max(H0, Math.min(...(candidates.length ? candidates : [work ? Math.floor(work.start / 60) : 7])))
    el.scrollTop = Math.max(0, (hour - H0) * HOUR - 12)
  }, [cols.length, cols[0]?.key, iso(days[0] || now)])
  const at = (d: Date, y: number) => { const m = Math.round((y / HOUR) * 4) * 15; const x = new Date(d); x.setHours(H0, 0, 0, 0); x.setMinutes(x.getMinutes() + m); return x }
  const allDay = (c: Col) => events.filter((e) => e.allDay && c.match(e))
  const maxAll = Math.max(0, ...cols.map((c) => allDay(c).length))
  const y = (d0: Date, t: Date) => Math.min(24, Math.max(0, (t.getTime() - d0.getTime()) / 3600000)) * HOUR
  return (
    <div className={`cal-grid ${cols.length === 1 ? "one" : ""} ${lanes ? "lanes" : ""}`} style={{ "--cols": cols.length } as React.CSSProperties}>
      <div className="cal-grid-head">
        <span className="cal-gutter" />
        {cols.map((c) => <div key={c.key} className={`cal-colhead ${c.cls || ""}`}>{c.head}</div>)}
      </div>
      {maxAll > 0 && (
        <div className="cal-allday">
          <span className="cal-gutter"><small>{tr("All day")}</small></span>
          {cols.map((c) => { const l = allDay(c); return (
            <div key={c.key} className={isWeekend(c.day) ? "wk" : ""}>
              {l.slice(0, 2).map((e) => <Card key={e.id} e={e} compact onOpen={onOpen} />)}
              {l.length > 2 && <button type="button" className="cal-more" onClick={() => onMore(c.day)}>+{l.length - 2} {tr("more")}</button>}
            </div>
          ) })}
        </div>
      )}
      <div className="cal-scroll" ref={scroller}>
        <div className="cal-body" style={{ height: (H1 - H0) * HOUR }}>
          <div className="cal-gutter cal-hours">{Array.from({ length: H1 - H0 }, (_, i) => <small key={i} style={{ top: i * HOUR }}>{String(H0 + i).padStart(2, "0")}:00</small>)}</div>
          {cols.map((col) => {
            const d = col.day
            const d0 = new Date(d); d0.setHours(0, 0, 0, 0)
            const placed = layout(events.filter((e) => !e.allDay && col.match(e)))
            // Side by side up to `cap` lanes (Week 2, Day 3); beyond that the last slot becomes a "+N" pill.
            const cap = cols.length === 1 ? 3 : 2
            const over = (p: { lanes: number }) => p.lanes > cap
            const hidden = placed.filter((p) => over(p) && p.lane >= cap - 1)
            const yOf = (e: CalEv) => Math.max(0, (e.start.getHours() + e.start.getMinutes() / 60 - H0) * HOUR)
            return (
              <div key={col.key} className={`cal-col ${isWeekend(d) ? "wk" : ""} ${sameDay(d, now) ? "today" : ""}`}
                onClick={(ev) => { if (ev.target === ev.currentTarget) onSlot(at(d, ev.nativeEvent.offsetY)) }}
                onDragOver={(ev) => { if (ev.dataTransfer.types.includes("text/cal")) { ev.preventDefault(); ev.dataTransfer.dropEffect = "move" } }}
                onDrop={(ev) => { ev.preventDefault(); const r = ev.currentTarget.getBoundingClientRect(); onDrop(ev.dataTransfer.getData("text/cal"), at(d, ev.clientY - r.top)) }}>
                {work && <>
                  <i className="cal-ram-off" style={{ top: 0, height: (work.start / 60) * HOUR }} aria-hidden />
                  <i className="cal-ram-off" style={{ top: (work.end / 60) * HOUR, height: Math.max(0, 24 - work.end / 60) * HOUR }} aria-hidden />
                </>}
                {col.bands?.map((b) => { const top = y(d0, b.start), h = y(d0, b.end) - top; return h > 0 ? (
                  <div key={b.key} className={`cal-shift ${b.onClick ? "mine" : ""}`} style={{ top, height: h, "--shift": b.color } as React.CSSProperties}>
                    {b.onClick
                      ? <button type="button" className="cal-shift-tag" title={b.label} onClick={(ev) => { ev.stopPropagation(); b.onClick!() }}>{b.label}</button>
                      : <span className="cal-shift-tag">{b.label}</span>}
                  </div>
                ) : null })}
                {placed.filter((p) => !(over(p) && p.lane >= cap - 1)).map(({ e, lane, lanes }) => {
                  const h = Math.max(28, ((e.end.getTime() - e.start.getTime()) / 3600000) * HOUR - 2)
                  const style = lanes > cap
                    ? { top: yOf(e), height: h, insetInlineStart: `calc((100% - 40px) * ${lane / (cap - 1)} + 2px)`, width: `calc((100% - 40px) / ${cap - 1} - 4px)` }
                    : { top: yOf(e), height: h, insetInlineStart: `calc(${(lane / lanes) * 100}% + 2px)`, width: `calc(${100 / lanes}% - 4px)` }
                  return <Card key={e.id} e={e} onOpen={onOpen} style={style} />
                })}
                {(() => {
                  // One "+N" pill per overlapping cluster, at the cluster's first hidden item.
                  const groups: CalEv[][] = []
                  hidden.sort((a, b) => a.e.start.getTime() - b.e.start.getTime()).forEach(({ e }) => { const g = groups[groups.length - 1]; if (g && e.start.getTime() - g[0].start.getTime() < 3600000) g.push(e); else groups.push([e]) })
                  return groups.map((g) => (
                    <button key={g[0].id} type="button" className="cal-more lane" title={g.map((e) => `${hm(e.start)} ${e.title}`).join("\n")} style={{ top: yOf(g[0]), insetInlineEnd: 2, width: 36 }} onClick={() => onMore(d)}>+{g.length}</button>
                  ))
                })()}
                {sameDay(d, now) && now.getHours() >= H0 && <i className="cal-now" style={{ top: (now.getHours() + now.getMinutes() / 60 - H0) * HOUR }} aria-label={tr("Now")} />}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/* ───────────── Month and Agenda ───────────── */
function MonthGrid({ date, events, now, heat, onOpen, onDay }: { date: Date; events: CalEv[]; now: Date; heat: boolean; onOpen: (e: CalEv, el: HTMLElement) => void; onDay: (d: Date) => void }) {
  const first = new Date(date.getFullYear(), date.getMonth(), 1), start = startOfWeek(first)
  const weeks = Math.ceil((first.getDay() + new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()) / 7)
  return (
    <div className="cal-month" style={{ "--weeks": weeks } as React.CSSProperties}>
      {Array.from({ length: 7 }, (_, i) => <div key={`h${i}`} className="cal-month-head">{fmt(addDays(start, i), { weekday: "short" })}</div>)}
      {Array.from({ length: weeks * 7 }, (_, i) => {
        const d = addDays(start, i), l = events.filter((e) => sameDay(e.start, d)).sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime())
        const n = l.filter((e) => e.kind !== "holiday").length
        return (
          <div key={i} className={`cal-cell ${d.getMonth() !== date.getMonth() ? "out" : ""} ${sameDay(d, now) ? "today" : ""} ${isWeekend(d) ? "wk" : ""}`} data-load={heat ? (n > 8 ? 3 : n > 3 ? 2 : n > 0 ? 1 : 0) : undefined}>
            <button type="button" className="cal-cell-day" onClick={() => onDay(d)} aria-label={fmt(d, { weekday: "long", day: "numeric", month: "long" })}>
              {d.getDate()}{l.some((e) => e.status === "overdue") && <i className="cal-dot" aria-label={tr("Overdue")} />}
            </button>
            {l.slice(0, 3).map((e) => <Card key={e.id} e={e} compact onOpen={onOpen} />)}
            {l.length > 3 && <button type="button" className="cal-more" onClick={() => onDay(d)}>+{l.length - 3} {tr("more")}</button>}
          </div>
        )
      })}
    </div>
  )
}
function Agenda({ date, events, onOpen, onSwipe }: { date: Date; events: CalEv[]; onOpen: (e: CalEv, el: HTMLElement) => void; onSwipe: (e: CalEv, dir: "done" | "open") => void }) {
  const days = Array.from({ length: 30 }, (_, i) => addDays(date, i)).map((d) => [d, events.filter((e) => sameDay(e.start, d)).sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime())] as const).filter(([, l]) => l.length)
  const sx = useRef<{ x: number; id: string } | null>(null)
  if (!days.length) return <p className="cal-empty">{tr("Nothing scheduled in the next 30 days.")}</p>
  return (
    <div className="cal-agenda">
      {days.map(([d, l]) => (
        <section key={iso(d)}>
          <h3 className={sameDay(d, new Date()) ? "today" : ""}>{fmt(d, { weekday: "long", day: "numeric", month: "long" })}</h3>
          {l.map((e) => (
            <div key={e.id} className="cal-agenda-row"
              onPointerDown={(ev: RPointerEvent) => (sx.current = { x: ev.clientX, id: e.id })}
              onPointerUp={(ev: RPointerEvent) => { const s = sx.current; sx.current = null; if (!s || s.id !== e.id) return; const dx = (ev.clientX - s.x) * (getLang() === "ar" ? -1 : 1); if (dx < -70) onSwipe(e, "done"); else if (dx > 70) onSwipe(e, "open") }}>
              <span className={`cal-agenda-time s-${e.status}`}>{e.allDay ? tr("All day") : hm(e.start)}</span>
              <Card e={e} onOpen={onOpen} />
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}

/* ───────────── .ics ───────────── */
const icsDate = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")
/** Recurring events go out once, as their series (RRULE + EXDATE + edited dates), not as single dates. */
function ics(list: CalEv[], series: Series[] = []) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//KFMC Facility Operations//Calendar//EN"]
  const ids = new Set(list.map((e) => e.seriesId).filter(Boolean))
  series.filter((s) => ids.has(s.id)).forEach((s) => lines.push(...seriesIcs(s)))
  list.filter((e) => !e.seriesId).forEach((e) => lines.push("BEGIN:VEVENT", `UID:${e.id}@kfmc-demo`, `DTSTAMP:${icsDate(new Date())}`,
    e.allDay ? `DTSTART;VALUE=DATE:${iso(e.start).replace(/-/g, "")}` : `DTSTART:${icsDate(e.start)}`, ...(e.allDay ? [] : [`DTEND:${icsDate(e.end)}`]),
    `SUMMARY:${e.full.replace(/[,;]/g, " ")}`, ...(e.where ? [`LOCATION:${e.where.replace(/[,;]/g, " ")}`] : []), "END:VEVENT"))
  lines.push("END:VCALENDAR")
  const a = document.createElement("a")
  a.href = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/calendar" }))
  a.download = list.length === 1 ? `${list[0].seriesId ? "kfmc-event" : list[0].ref || "event"}.ics` : "kfmc-calendar.ics"
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

/* ───────────── Defaults per department and role ───────────── */
function defaults(ctx: Ctx): { view: View; scope: Scope } {
  const lead = isLead(ctx.role)
  if (ctx.mobile) return { view: "agenda", scope: lead ? "team" : "mine" }
  const exec = /Director|Accountant|Chairperson|Executive/i.test(ctx.role) || ctx.dept === "support"
  if (exec) return { view: "week", scope: "all" }
  if (ctx.dept === "housekeeping" && lead) return { view: "day", scope: "team" }
  return { view: "week", scope: lead ? "team" : "mine" }
}

/* ───────────── Screen ───────────── */
export default function CalendarView(ctx: Ctx) {
  const engine = useEngine()
  const def = useMemo(() => defaults(ctx), [ctx.role, ctx.dept, ctx.mobile])
  const [viewQ, setView] = useHashParam("view", def.view, (v) => ["day", "week", "month", "agenda"].includes(v))
  const view = viewQ as View
  const [dateQ, setDateQ] = useHashParam("date", iso(new Date()), (v) => /^\d{4}-\d{2}-\d{2}$/.test(v))
  const date = parse(dateQ)
  const setDate = (d: Date) => setDateQ(iso(d))
  const prefKey = `kfmc-cal-${ctx.role}`
  const saved = useMemo(() => { try { return JSON.parse(localStorage.getItem(prefKey) || "{}") } catch { return {} } }, [prefKey])
  const [scope, setScope] = useState<Scope>(saved.scope || def.scope)
  const [kinds, setKinds] = useState<CalKind[]>(() => saved.kinds ? (saved.v === 2 ? saved.kinds : [...new Set([...saved.kinds, ...NEW_KINDS])]) : KINDS.map((k) => k.key))
  const [status, setStatus] = useState<StatusFilter>("all")
  const [deptF, setDeptF] = useState<EngineDept | "all">("all")
  const [repeats, setRepeats] = useState<boolean>(saved.repeats ?? true)
  const [hijriOn, setHijri] = useState<boolean>(saved.hijri ?? false)
  const [heat, setHeat] = useState<boolean>(saved.heat ?? false)
  const [q, setQ] = useState("")
  const [now, setNow] = useState(() => new Date())
  const [pop, setPop] = useState<{ e: CalEv; x: number; y: number } | null>(null)
  const [menu, setMenu] = useState(false)
  const [move, setMove] = useState<{ e: CalEv; to: Date; reason: string } | null>(null)
  const [draft, setDraft] = useState<{ at: Date; title: string; where: string } | null>(null)
  const [rail, setRail] = useState(!ctx.mobile)
  const [online, setOnline] = useState(navigator.onLine)
  const [tick, setTick] = useState(0)
  const search = useRef<HTMLInputElement>(null)
  // Round 4 extras: shift overlay, coverage, Ramadan hours, lanes, swaps, recurring events, reminders.
  const [overlay, setOverlay] = useState<boolean>(saved.overlay ?? false)
  const [coverOn, setCoverOn] = useState<boolean>(saved.coverage ?? false)
  const [ram, setRam] = useState(loadRamadan)
  const [laneQ, setLane] = useTabParam(["time", "people", "areas"] as const, "time", "lane")
  const [swapFor, setSwapFor] = useState<ShiftSpan | null>(null)
  const [evEdit, setEvEdit] = useState<{ value: Series; mode: EventMode; base?: string } | null>(null)
  const [choice, setChoice] = useState<{ action: "edit" | "delete"; e: CalEv } | null>(null)
  const [notices, setNotices] = useState<DueReminder[]>([])
  const [custom, setCustom] = useState(loadCoverageReq)
  const lead = isLead(ctx.role)

  useEffect(() => { localStorage.setItem(prefKey, JSON.stringify({ v: 2, scope, kinds, repeats, hijri: hijriOn, heat, overlay, coverage: coverOn })) }, [prefKey, scope, kinds, repeats, hijriOn, heat, overlay, coverOn])
  useEffect(() => {
    const i = setInterval(() => setNow(new Date()), 30000)
    const st = () => setTick((n) => n + 1), on = () => setOnline(navigator.onLine)
    window.addEventListener("storage", st); window.addEventListener("kfmc-cal", st); window.addEventListener("online", on); window.addEventListener("offline", on)
    return () => { clearInterval(i); window.removeEventListener("storage", st); window.removeEventListener("kfmc-cal", st); window.removeEventListener("online", on); window.removeEventListener("offline", on) }
  }, [])
  const swaps = useMemo(loadSwaps, [tick])
  const series = useMemo(loadSeries, [tick])
  const roster = useMemo(readRoster, [tick])
  const reminders = useMemo(() => loadReminders().set, [tick])
  // Reminders: when the demo clock passes a reminder time while the app is open, show a notice (once).
  useEffect(() => {
    const due = takeDueReminders(now.getTime(), series, ctx.person, ctx.dept)
    if (!due.length) return
    setNotices((n) => [...due, ...n].slice(0, 4))
    ctx.onToast(`${tr("Reminder")} · ${due[0].title} · ${hm(due[0].at)}`)
  }, [now.getTime(), series, ctx.person])

  // Visible range (Month and Agenda need more days than Week).
  const [from, to] = useMemo(() => {
    if (view === "day") return [date, addDays(date, 1)]
    if (view === "week") { const s = startOfWeek(date); return [s, addDays(s, 7)] }
    if (view === "month") { const s = startOfWeek(new Date(date.getFullYear(), date.getMonth(), 1)); return [s, addDays(s, 42)] }
    return [date, addDays(date, 30)]
  }, [view, dateQ])
  const all = useMemo(() => [...collect(ctx, engine.tasks, addDays(from, -1), addDays(to, 1), now.getTime(), engine.requests), ...extras(ctx, swaps, series, addDays(from, -1), addDays(to, 1), ram.on, roster)],
    [engine, ctx.role, ctx.dept, ctx.person, from.getTime(), to.getTime(), now.getTime(), tick, ram.on])
  const ramadanSuggest = useMemo(() => !ram.on && !ram.dismissed.includes(hijriYear(date)) && Array.from({ length: Math.round((to.getTime() - from.getTime()) / 86400000) }, (_, i) => addDays(from, i)).some(isRamadan), [ram, from.getTime(), to.getTime()])
  const setRamadan = (on: boolean, dismiss = false) => { const next = { ...ram, on, dismissed: dismiss ? [...new Set([...ram.dismissed, hijriYear(date)])] : ram.dismissed }; setRam(next); saveRamadan(next) }
  const hasRoster = !!roster.roster[ctx.person]
  // The viewer's own shift(s), shaded on the Day / Week grid. Future ones open the swap request.
  const myBands = (d: Date): Band[] => !overlay ? [] : spansOn(roster, swaps, ctx.person, d, ram.on).map((s) => ({
    key: `${s.day}-${s.title}`, start: s.start, end: s.end, color: s.color, pending: s.pending,
    label: `${tr("My shift")} · ${tr(s.title)} ${hm(s.start)}–${hm(s.end)}${s.swapped ? ` · ${tr("Swapped")}` : ""}`,
    onClick: () => (s.start.getTime() > now.getTime() ? setSwapFor(s) : ctx.onToast(tr("Only upcoming shifts can be swapped."))),
  }))
  const inScope = all.filter((e) => (scope === "mine" ? e.scope === "mine" : scope === "team" ? e.scope !== "all" : true) && (deptF === "all" || e.dept === deptF))
  const qq = q.trim().toLowerCase()
  const shown = inScope.filter((e) => kinds.includes(e.kind) && (status === "all" || (status === "overdue" ? e.status === "overdue" : status === "done" ? e.status === "done" : e.status !== "done"))
    && (!qq || `${e.title} ${e.full} ${e.where || ""} ${e.ref || ""} ${e.who || ""}`.toLowerCase().includes(qq)))
  const list = repeats ? collapse(shown) : shown
  const today = new Date()
  const todays = inScope.filter((e) => sameDay(e.start, today) && e.kind !== "holiday")
  const overdueNow = todays.filter((e) => e.status === "overdue")
  const brief = { overdue: overdueNow.length, soon: todays.filter((e) => e.status === "soon").length, done: todays.filter((e) => e.status === "done").length, total: todays.length,
    next: todays.filter((e) => !e.allDay && e.status !== "done" && e.start >= now).sort((a, b) => a.start.getTime() - b.start.getTime())[0] }

  const step = (n: number) => setDate(view === "day" ? addDays(date, n) : view === "week" ? addDays(date, 7 * n) : view === "month" ? new Date(date.getFullYear(), date.getMonth() + n, 1) : addDays(date, 7 * n))
  const title = view === "day" ? fmt(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    : view === "month" ? fmt(date, { month: "long", year: "numeric" })
    : (() => { const s = view === "week" ? startOfWeek(date) : date, e = addDays(s, view === "week" ? 6 : 29); return `${fmt(s, { day: "numeric", month: "short" })} – ${fmt(e, { day: "numeric", month: "short", year: "numeric" })}` })()

  // Keyboard: T today, ←/→ move, D/W/M/A views, / search, Esc closes.
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement
      if (ev.key === "Escape") { setPop(null); setMenu(false); setMove(null); setDraft(null); setSwapFor(null); setEvEdit(null); setChoice(null); return }
      if (ev.metaKey || ev.ctrlKey || ev.altKey || /INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable) return
      if (t.closest?.('[role="tablist"]') && /Arrow/.test(ev.key)) return
      const rtl = getLang() === "ar"
      const k = ev.key.toLowerCase()
      if (k === "t") setDate(new Date())
      else if (ev.key === "ArrowLeft") step(rtl ? 1 : -1)
      else if (ev.key === "ArrowRight") step(rtl ? -1 : 1)
      else if (k === "d") setView("day"); else if (k === "w") setView("week"); else if (k === "m") setView("month"); else if (k === "a") setView("agenda")
      else if (ev.key === "/") { ev.preventDefault(); search.current?.focus() }
      else return
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  const openPop = (e: CalEv, el: HTMLElement) => { const r = el.getBoundingClientRect(); setMenu(false); setPop({ e, x: r.right + 8, y: r.top }) }
  const actor = { role: ctx.role, person: ctx.person }
  const markDone = (e: CalEv) => { if (!e.taskId) return; updateEngine((db) => setTaskStatus(db, e.taskId!, "Completed", actor, "Marked done from the calendar")); ctx.onToast(tr("Marked done")); setPop(null) }
  const start = (e: CalEv) => { if (!e.taskId) return; updateEngine((db) => setTaskStatus(db, e.taskId!, "In Progress", actor)); setPop(null) }
  const onDrop = (id: string, at: Date) => { const e = all.find((x) => x.id === id); if (!e) return; if (!e.movable) { ctx.onToast(tr("This item can't be moved from the calendar.")); return } setMove({ e, to: at, reason: "" }) }
  const conflicts = move ? all.filter((x) => x.id !== move.e.id && x.scope === "mine" && !x.allDay && x.status !== "done" && x.start < new Date(move.to.getTime() + 30 * 60000) && x.end > move.to) : []
  const saveMove = () => {
    if (!move?.e.taskId || !move.reason.trim()) return
    const due = move.to.toISOString(), id = move.e.taskId
    updateEngine((db) => {
      const t = db.tasks.find((x) => x.id === id); if (!t) return db
      const next = { ...db, tasks: db.tasks.map((x) => (x.id === id ? { ...x, due } : x)) }
      return audit(next, actor, "task", id, t.ref, "Rescheduled", { from: t.due, to: due, comment: move.reason.trim() })
    })
    ctx.onToast(`${tr("Moved to")} ${fmt(move.to, { day: "numeric", month: "short" })} ${hm(move.to)}`)
    setMove(null); setPop(null)
  }
  const createTask = () => {
    if (!draft || !draft.title.trim()) return
    updateEngine((db) => ensureTask(db, { key: `cal:${crypto.randomUUID()}`, title: draft.title.trim(), dept: ctx.dept, location: draft.where.trim() || "—",
      source: { kind: "manual", id: "calendar", ref: "Calendar" }, role: ctx.role, assignee: ctx.person, due: draft.at.toISOString() }, actor)[1])
    ctx.onToast(tr("Task added")); setDraft(null)
  }
  const copyLink = (e: CalEv) => { const url = `${location.origin}${location.pathname}#Calendar?view=day&date=${iso(e.start)}`; navigator.clipboard?.writeText(url); ctx.onToast(tr("Link copied")); setMenu(false) }
  const onSlot = (at: Date) => setDraft({ at, title: "", where: "" })
  const toggleKind = (k: CalKind) => setKinds(kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k])
  const days = view === "day" ? [date] : Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(date), i))
  const depts = [...new Set(all.map((e) => e.dept))]

  /* Round 4 actions */
  const swapOf = (e: CalEv) => swaps.find((s) => s.id === e.swapId)
  const decide = (e: CalEv, status: "Approved" | "Rejected" | "Cancelled") => {
    const s = swapOf(e); if (!s) return
    decideSwap(s.id, status, actor)
    ctx.onToast(tr({ Approved: "Swap approved", Rejected: "Swap rejected", Cancelled: "Swap request cancelled" }[status])); setPop(null)
  }
  const newSeries = (at: Date, title = "", where = ""): Series => ({
    id: newSeriesId(), title, where, visibility: "personal", owner: ctx.person, ownerRole: ctx.role, dept: ctx.dept,
    startDate: iso(at), time: hm(at), mins: 60, freq: "none", weekdays: [], ends: "never", reminder: "none", exceptions: {}, createdAt: new Date().toISOString(),
  })
  const seriesOf = (e: CalEv) => series.find((s) => s.id === e.seriesId)
  const saveEvent = () => {
    if (!evEdit) return
    const v = { ...evEdit.value, title: evEdit.value.title.trim(), where: evEdit.value.where.trim() }
    if (evEdit.mode === "occurrence" && evEdit.base) {
      const cur = seriesOf({ seriesId: v.id } as CalEv); if (!cur) return
      const o = { ...(cur.exceptions[evEdit.base] || {}) }
      if (v.title !== cur.title) o.title = v.title; else delete o.title
      if (v.where !== cur.where) o.where = v.where; else delete o.where
      if (v.startDate !== evEdit.base) o.date = v.startDate; else delete o.date
      if (v.time !== cur.time) o.time = v.time; else delete o.time
      if (v.mins !== cur.mins) o.mins = v.mins; else delete o.mins
      saveSeries({ ...cur, exceptions: { ...cur.exceptions, [evEdit.base]: o } })
    } else saveSeries(v)
    ctx.onToast(tr(evEdit.mode === "new" ? "Event added" : "Event updated")); setEvEdit(null); setPop(null)
  }
  const pickSeries = (which: "one" | "all") => {
    if (!choice) return
    const s = seriesOf(choice.e); const base = choice.e.base
    if (!s || !base) { setChoice(null); return }
    if (choice.action === "delete") {
      if (which === "all") deleteSeries(s.id)
      else saveSeries({ ...s, exceptions: { ...s.exceptions, [base]: { ...(s.exceptions[base] || {}), deleted: true } } })
      ctx.onToast(tr(which === "all" ? "Series deleted" : "Event deleted"))
    } else if (which === "all") setEvEdit({ value: s, mode: "series" })
    else setEvEdit({ value: { ...s, title: choice.e.title, where: choice.e.where || "", startDate: iso(choice.e.start), time: hm(choice.e.start), mins: Math.round((choice.e.end.getTime() - choice.e.start.getTime()) / 60000) }, mode: "occurrence", base })
    setChoice(null); setPop(null)
  }
  const editEvent = (e: CalEv) => { const s = seriesOf(e); if (!s) return; if (s.freq === "none") { setEvEdit({ value: s, mode: "series" }); setPop(null) } else setChoice({ action: "edit", e }) }
  const removeEvent = (e: CalEv) => { const s = seriesOf(e); if (!s) return; if (s.freq === "none") { deleteSeries(s.id); ctx.onToast(tr("Event deleted")); setPop(null) } else setChoice({ action: "delete", e }) }
  const leadOf = (e: CalEv): ReminderLead => reminders[e.id]?.lead ?? (e.seriesId ? seriesOf(e)?.reminder || "none" : "none")
  const remindable = (e: CalEv) => !e.allDay && !e.count && e.status !== "done" && e.kind !== "holiday"
  const pendingSwaps = swaps.filter((s) => s.status === "Pending" && s.dept === ctx.dept && s.from !== ctx.person && s.to !== ctx.person)
  const openSwap = (s: Swap) => {
    const e = all.find((x) => x.swapId === s.id)
    if (e) { setMenu(false); setPop({ e, x: 300, y: 120 }) } else { setDate(new Date(`${s.date}T00:00:00`)); setView("day") }
  }
  const dayCols = days.map((d) => dayCol(d, now, hijriOn, myBands(d)))
  // Day view grouped by person or area (lanes). The busiest 11 get a column; the rest share "Other".
  const laneCols = (): Col[] => {
    const todays = list.filter((e) => sameDay(e.start, date))
    const keyOf = (e: CalEv) => (laneQ === "people" ? e.who || "Not assigned" : shortArea(e.where) || "No area")
    const groups = new Map<string, number>()
    todays.forEach((e) => groups.set(keyOf(e), (groups.get(keyOf(e)) || 0) + 1))
    const keys = [...groups.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k)
    const top = keys.length > 12 ? keys.slice(0, 11) : keys
    const other = keys.length > 12 ? new Set(keys.slice(11)) : null
    const cols: Col[] = top.map((k) => ({
      key: k, day: date, match: (e) => sameDay(e.start, date) && keyOf(e) === k, cls: laneQ === "people" && k === ctx.person ? "today" : "",
      head: <span className="cal-lane-head" title={tr(k)}>{laneQ === "people" ? <Icon name="user" size={13} /> : <Icon name="building" size={13} />}<b>{tr(k)}</b><small>{groups.get(k)}</small></span>,
      bands: laneQ === "people" && roster.roster[k] ? spansOn(roster, swaps, k, date, ram.on).map((s) => ({ key: s.title + s.day, start: s.start, end: s.end, color: s.color, label: `${tr(s.title)} ${hm(s.start)}–${hm(s.end)}` })) : undefined,
    }))
    if (other) cols.push({ key: "__other", day: date, match: (e) => sameDay(e.start, date) && other.has(keyOf(e)), head: <span className="cal-lane-head"><b>{tr("Other")}</b><small>{other.size}</small></span> })
    return cols
  }

  const railEl: ReactNode = (
    <aside className="cal-rail" aria-label={tr("Calendar filters")}>
      <section className="cal-brief" aria-label={tr("My day")}>
        <h3>{tr("My day")}</h3>
        <p>{brief.total ? `${brief.total} ${tr("today")} · ${brief.done} ${tr("done")}` : tr("Nothing due today.")}</p>
        <div className="cal-brief-row">
          <button type="button" className={`bad ${status === "overdue" ? "on" : ""}`} onClick={() => { setStatus(status === "overdue" ? "all" : "overdue"); setDate(new Date()); setView("day") }}><b>{brief.overdue}</b>{tr("Overdue")}</button>
          <button type="button" className="warn" onClick={() => { setDate(new Date()); setView("day") }}><b>{brief.soon}</b>{tr("Due soon")}</button>
        </div>
        {brief.next && <button type="button" className="cal-next" onClick={(ev) => openPop(brief.next!, ev.currentTarget)}><small>{tr("Next")} · {hm(brief.next.start)}</small><span>{brief.next.title}</span></button>}
      </section>
      <MiniMonth date={date} events={inScope} onPick={(d) => { setDate(d); if (view === "agenda") setView("day") }} />
      <section className="cal-filter">
        <h3>{tr("Show")}</h3>
        <Tabs variant="segmented" label="Scope" value={scope} onChange={setScope} items={[["mine", "Mine"], ["team", "My team"], ["all", "All"]]} />
        {scope === "all" && depts.length > 1 && (
          <div className="forms-filter cal-chips">{(["all", ...depts] as const).map((d) => <button key={d} type="button" className={deptF === d ? "active" : ""} onClick={() => setDeptF(d)}>{d === "all" ? tr("All departments") : tr(deptLabel[d])}</button>)}</div>
        )}
      </section>
      <section className="cal-filter">
        <h3>{tr("Types")}</h3>
        <ul className="cal-types">
          {KINDS.map((k) => { const n = inScope.filter((e) => e.kind === k.key && e.start >= from && e.start < to).length; return (
            <li key={k.key}><label><input type="checkbox" checked={kinds.includes(k.key)} onChange={() => toggleKind(k.key)} /><i className={`cal-sw k-${k.key}`} aria-hidden /><span>{tr(k.label)}</span><small>{n}</small></label></li>
          ) })}
        </ul>
      </section>
      <section className="cal-filter">
        <h3>{tr("Status")}</h3>
        <div className="forms-filter cal-chips">{(["all", "overdue", "open", "done"] as const).map((s) => <button key={s} type="button" className={status === s ? "active" : ""} onClick={() => setStatus(s)}>{tr({ all: "All", overdue: "Overdue", open: "Open", done: "Done" }[s])}</button>)}</div>
      </section>
      {canApproveSwaps(ctx.role) && (
        <section className="cal-filter cal-swaps" aria-label={tr("Shift swaps")}>
          <h3>{tr("Shift swaps")} {pendingSwaps.length > 0 && <b className="ui-tab-count">{pendingSwaps.length}</b>}</h3>
          {pendingSwaps.length ? pendingSwaps.slice(0, 4).map((s) => (
            <button key={s.id} type="button" className="cal-next" onClick={() => openSwap(s)}>
              <small>{fmt(new Date(`${s.date}T00:00:00`), { weekday: "short", day: "numeric", month: "short" })} · {tr(s.fromShift)}</small><span>{s.from} ⇄ {s.to}</span>
            </button>
          )) : <p className="cal-xmeta">{tr("No swap requests waiting.")}</p>}
        </section>
      )}
      <section className="cal-filter cal-switches">
        <label><input type="checkbox" checked={repeats} onChange={(e) => setRepeats(e.target.checked)} /> {tr("Collapse repeats")}</label>
        <label><input type="checkbox" checked={hijriOn} onChange={(e) => setHijri(e.target.checked)} /> {tr("Show Hijri dates")}</label>
        <label><input type="checkbox" checked={heat} onChange={(e) => setHeat(e.target.checked)} /> {tr("Workload heatmap")}</label>
      </section>
    </aside>
  )

  return (
    <div className={`cal ${ctx.mobile ? "cal-m" : ""} ${rail ? "" : "no-rail"}`}>
      {!online && <p className="cal-offline"><Icon name="alert" size={14} /> {tr("Offline · changes are kept on this device and sync when you reconnect.")}</p>}
      <header className="cal-head">
        <div className="cal-nav">
          {!ctx.mobile && <button type="button" className="ui-icon-btn" aria-label={tr(rail ? "Hide filters" : "Show filters")} aria-pressed={rail} onClick={() => setRail(!rail)}><Icon name="menu" size={16} /></button>}
          <button type="button" className="cal-today" onClick={() => setDate(new Date())} title="T">{tr("Today")}</button>
          <button type="button" className="ui-icon-btn cal-prev" aria-label={tr("Previous")} onClick={() => step(-1)}><Icon name="chevron" size={16} /></button>
          <button type="button" className="ui-icon-btn" aria-label={tr("Next")} onClick={() => step(1)}><Icon name="chevron" size={16} /></button>
          <h2>{title}</h2>
        </div>
        <div className="cal-tools">
          <span className="forms-search cal-search"><Icon name="search" size={15} /><input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search calendar")} aria-label={tr("Search calendar")} /><kbd>/</kbd></span>
          <Tabs variant="segmented" label="Calendar view" value={view} onChange={(v) => setView(v)} items={ctx.mobile ? [["day", "Day"], ["agenda", "Agenda"], ["month", "Month"]] : [["day", "Day"], ["week", "Week"], ["month", "Month"], ["agenda", "Agenda"]]} />
          {!ctx.mobile && <button type="button" className="ui-icon-btn" aria-label={tr("Download .ics")} title={tr("Download .ics")} onClick={() => ics(list.filter((e) => e.start >= from && e.start < to), series)}><Icon name="calendar" size={16} /></button>}
          {!ctx.mobile && <button type="button" className="ui-icon-btn" aria-label={tr("Print / PDF")} title={tr("Print / PDF")} onClick={() => window.print()}><Icon name="report" size={16} /></button>}
        </div>
      </header>
      {ctx.mobile && <Tabs variant="segmented" label="Scope" className="cal-mscope" value={scope} onChange={setScope} items={[["mine", "Mine"], ["team", "My team"], ["all", "All"]]} />}
      {ctx.mobile && (
        <div className="cal-strip" role="group" aria-label={tr("Week")}>
          {Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(date), i)).map((d) => (
            <button type="button" key={iso(d)} className={`${sameDay(d, date) ? "sel" : ""} ${sameDay(d, today) ? "today" : ""}`} onClick={() => setDate(d)}>
              <small>{fmt(d, { weekday: "narrow" })}</small><b>{d.getDate()}</b>{inScope.some((e) => sameDay(e.start, d) && e.status === "overdue") && <i className="cal-dot" />}
            </button>
          ))}
        </div>
      )}
      {notices.length > 0 && (
        <div className="cal-notices" role="status" aria-live="polite">
          {notices.map((n) => (
            <p key={n.key} className="cal-xnote cal-notice">
              <Icon name="bell" size={14} />
              <span><b>{tr("Reminder")}</b> · {n.title} · {fmt(n.at, { weekday: "short", day: "numeric", month: "short" })} {hm(n.at)}</span>
              <button type="button" className="ui-icon-btn" aria-label={tr("Dismiss")} onClick={() => setNotices(notices.filter((x) => x.key !== n.key))}><Icon name="close" size={14} /></button>
            </p>
          ))}
        </div>
      )}
      <RamadanBanner on={ram.on} suggest={ramadanSuggest} onTurnOn={() => setRamadan(true)} onTurnOff={() => setRamadan(false)} onDismiss={() => setRamadan(false, true)} />
      <div className="cal-layout">
        {rail && !ctx.mobile && railEl}
        <div className="cal-main">
          {(view === "week" || view === "day") && (
            <div className="cal-xbar">
              {view === "day" && <Tabs variant="segmented" label="Day layout" value={laneQ} onChange={setLane} items={[["time", "Time"], ["people", "By person"], ["areas", "By area"]]} />}
              <div className="forms-filter cal-chips" role="group" aria-label={tr("Calendar layers")}>
                <button type="button" aria-pressed={overlay} className={overlay ? "active" : ""} onClick={() => setOverlay(!overlay)}><Icon name="clock" size={14} /> {tr("My shift")}</button>
                <button type="button" aria-pressed={ram.on} className={ram.on ? "active" : ""} onClick={() => setRamadan(!ram.on)}><Icon name="sparkles" size={14} /> {tr("Ramadan hours")}</button>
                {lead && view === "day" && <button type="button" aria-pressed={coverOn} className={coverOn ? "active" : ""} onClick={() => setCoverOn(!coverOn)}><Icon name="people" size={14} /> {tr("Coverage")}</button>}
              </div>
            </div>
          )}
          {(view === "week" || view === "day") && overlay && (!hasRoster ? <p className="cal-xnote">{tr("You have no shifts on the roster.")}</p> : !dayCols.some((c) => c.bands?.length) && <p className="cal-xnote">{tr(view === "day" ? "You are off on this day." : "You are off on these days.")}</p>)}
          {view === "day" && lead && coverOn && <CoverageRow data={roster} swaps={swaps} day={date} ramadan={ram.on} custom={custom} onCustom={(v) => { setCustom(v); persistCoverage(v) }} />}
          {(view === "week" || view === "day") && (
            <div className={view === "day" ? "cal-dayview" : ""}>
              {view === "day" && laneQ !== "time"
                ? (() => { const cols = laneCols(); return cols.length
                    ? <div className="cal-lanes"><TimeGrid lanes cols={cols} events={list} now={now} work={ram.on ? { start: toMin(RAMADAN_DAY.start), end: toMin(RAMADAN_DAY.end) } : undefined} onOpen={openPop} onSlot={onSlot} onDrop={onDrop} onMore={() => setView("agenda")} /></div>
                    : <p className="cal-empty cal-grid">{tr("Nothing on this day.")}</p> })()
                : <TimeGrid cols={dayCols} events={list} now={now} work={ram.on ? { start: toMin(RAMADAN_DAY.start), end: toMin(RAMADAN_DAY.end) } : undefined} onOpen={openPop} onSlot={onSlot} onDrop={onDrop} onMore={(d) => { setDate(d); setView(view === "day" ? "agenda" : "day") }} />}
              {view === "day" && (
                <aside className="cal-daylist" aria-label={tr("Day list")}>
                  {([["Overdue", (e: CalEv) => e.status === "overdue"], ["Now", (e: CalEv) => e.status !== "done" && e.status !== "overdue" && Math.abs(e.start.getTime() - now.getTime()) < 3600000],
                    ["Later", (e: CalEv) => e.status !== "done" && e.status !== "overdue" && e.start.getTime() - now.getTime() >= 3600000], ["Done", (e: CalEv) => e.status === "done"]] as [string, (e: CalEv) => boolean][]).map(([h, f]) => {
                    // Today's Overdue section is exactly the "My day" Overdue count (repeats not collapsed, same scope).
                    const l = (h === "Overdue" && sameDay(date, today) ? overdueNow : list.filter((e) => sameDay(e.start, date) && f(e))).sort((a, b) => a.start.getTime() - b.start.getTime())
                    return l.length ? <section key={h}><h3>{tr(h)} <small>{l.length}</small></h3>{l.map((e) => <Card key={e.id} e={e} onOpen={openPop} />)}</section> : null
                  })}
                  {!list.some((e) => sameDay(e.start, date)) && <p className="cal-empty">{tr("Nothing on this day.")}</p>}
                </aside>
              )}
            </div>
          )}
          {view === "month" && <MonthGrid date={date} events={list} now={now} heat={heat} onOpen={openPop} onDay={(d) => { setDate(d); setView("day") }} />}
          {view === "agenda" && <Agenda date={date} events={list} onOpen={openPop} onSwipe={(e, dir) => (dir === "done" ? (e.movable ? markDone(e) : ctx.onToast(tr("Only your own open tasks can be marked done."))) : e.open?.())} />}
        </div>
      </div>
      {ctx.mobile && <button type="button" className="cal-fab" aria-label={tr("New task")} onClick={() => onSlot(new Date(Math.ceil(Date.now() / 900000) * 900000))}><Icon name="plus" size={22} /></button>}

      {pop && (
        <div className="cal-pop-backdrop" onClick={() => setPop(null)}>
          <section role="dialog" aria-label={pop.e.full} className={`cal-pop k-${pop.e.kind}`} onClick={(ev) => ev.stopPropagation()}
            style={ctx.mobile ? undefined : { insetInlineStart: undefined, left: Math.min(pop.x, window.innerWidth - 376), top: Math.min(Math.max(12, pop.y), window.innerHeight - 340) }}>
            <header>
              <i className={`cal-sw k-${pop.e.kind}`} aria-hidden /><small>{tr(KINDS.find((k) => k.key === pop.e.kind)!.label)}{pop.e.ref ? ` · ${pop.e.ref}` : ""}</small>
              <span className="cal-pop-tools">
                <button type="button" className="ui-icon-btn" aria-label={tr("More actions")} aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="more" size={16} /></button>
                <button type="button" className="ui-icon-btn" aria-label={tr("Close")} onClick={() => setPop(null)}><Icon name="close" size={16} /></button>
              </span>
              {menu && (
                <div className="cal-menu" role="menu">
                  <button type="button" role="menuitem" onClick={() => copyLink(pop.e)}>{tr("Copy link")}</button>
                  <button type="button" role="menuitem" onClick={() => { ics([pop.e], series); setMenu(false) }}>{tr("Download .ics")}</button>
                </div>
              )}
            </header>
            <h3>{pop.e.full}{pop.e.count ? ` ×${pop.e.count}` : ""}</h3>
            <dl>
              <dt>{tr("When")}</dt><dd>{fmt(pop.e.start, { weekday: "short", day: "numeric", month: "short" })}{pop.e.allDay ? ` · ${tr("All day")}` : ` · ${hm(pop.e.start)}`}</dd>
              {pop.e.where && <><dt>{tr("Where")}</dt><dd>{pop.e.where}</dd></>}
              {pop.e.who && <><dt>{tr("Who")}</dt><dd>{tr(pop.e.who)}</dd></>}
              {pop.e.swapId
                ? (() => { const s = swapOf(pop.e); return s ? <>
                    <dt>{tr("Status")}</dt><dd className={`cal-st s-${pop.e.status}`}><StatusIcon s={pop.e.status} /> {tr(s.status)}</dd>
                    <dt>{tr("Swap")}</dt><dd>{tr(s.fromShift)} ⇄ {tr(s.toShift)}</dd>
                    {s.note && <><dt>{tr("Note")}</dt><dd>{s.note}</dd></>}
                    <dt>{tr("History")}</dt><dd><ul className="cal-audit">{s.audit.map((a, i) => <li key={i}><b>{tr(a.action)}</b> · {a.by} · {fmt(new Date(a.at), { day: "numeric", month: "short" })} {hm(new Date(a.at))}{a.note ? ` · ${a.note}` : ""}</li>)}</ul></dd>
                  </> : null })()
                : !pop.e.seriesId && <><dt>{tr("Status")}</dt><dd className={`cal-st s-${pop.e.status}`}><StatusIcon s={pop.e.status} /> {statusText(pop.e.status)}</dd></>}
              {pop.e.seriesId && (() => { const s = seriesOf(pop.e); return s ? <>
                <dt>{tr("Repeat")}</dt><dd>{tr({ none: "Does not repeat", daily: "Daily", weekly: "Weekly", monthly: "Monthly" }[s.freq])}{s.visibility === "team" ? ` · ${tr("My team")}` : ""}</dd>
              </> : null })()}
              {remindable(pop.e) && <><dt><label htmlFor="cal-rem">{tr("Reminder")}</label></dt><dd><ReminderSelect id="cal-rem" value={leadOf(pop.e)} onChange={(r) => { setReminder(pop.e.id, r, pop.e.start, pop.e.title); ctx.onToast(tr(r === "none" ? "Reminder off" : "Reminder set")) }} /></dd></>}
            </dl>
            <footer>
              {pop.e.open && <button type="button" className="ops-primary" onClick={() => { const o = pop.e.open!; setPop(null); o() }}>{tr("Open")}</button>}
              {pop.e.movable && pop.e.status !== "progress" && <button type="button" onClick={() => start(pop.e)}>{tr("Start")}</button>}
              {pop.e.movable && <button type="button" onClick={() => markDone(pop.e)}>{tr("Mark done")}</button>}
              {pop.e.movable && <button type="button" onClick={() => setMove({ e: pop.e, to: pop.e.start, reason: "" })}>{tr("Reschedule")}</button>}
              {(() => { const s = pop.e.swapId ? swapOf(pop.e) : undefined; if (!s || s.status !== "Pending") return null
                const mine = s.from === ctx.person || s.to === ctx.person
                return <>
                  {canApproveSwaps(ctx.role) && !mine && s.dept === ctx.dept && <><button type="button" className="ops-primary" onClick={() => decide(pop.e, "Approved")}>{tr("Approve")}</button><button type="button" onClick={() => decide(pop.e, "Rejected")}>{tr("Reject")}</button></>}
                  {s.from === ctx.person && <button type="button" onClick={() => decide(pop.e, "Cancelled")}>{tr("Cancel request")}</button>}
                </> })()}
              {pop.e.seriesId && seriesOf(pop.e)?.owner === ctx.person && <><button type="button" className="ops-primary" onClick={() => editEvent(pop.e)}>{tr("Edit")}</button><button type="button" onClick={() => removeEvent(pop.e)}>{tr("Delete")}</button></>}
            </footer>
            {pop.e.swapId && swapOf(pop.e)?.status === "Pending" && !canApproveSwaps(ctx.role) && <p className="ops-muted cal-lock"><Icon name="shield" size={13} /> {tr("A supervisor approves or rejects swap requests.")}</p>}
            {!pop.e.movable && pop.e.taskId && !pop.e.count && pop.e.status !== "done" && <p className="ops-muted cal-lock"><Icon name="shield" size={13} /> {tr("Only the task owner can reschedule it.")}</p>}
          </section>
        </div>
      )}

      {move && (
        <div className="ops-modal-backdrop" onClick={() => setMove(null)}>
          <section role="dialog" aria-label={tr("Reschedule")} className="ops-modal cal-dialog" onClick={(ev) => ev.stopPropagation()}>
            <h3>{tr("Reschedule")} · {move.e.title}</h3>
            <label>{tr("New date and time")}<input type="datetime-local" value={`${iso(move.to)}T${hm(move.to)}`} onChange={(ev) => ev.target.value && setMove({ ...move, to: new Date(ev.target.value) })} /></label>
            <label>{tr("Reason (kept in the audit log)")}<textarea autoFocus value={move.reason} onChange={(ev) => setMove({ ...move, reason: ev.target.value })} rows={2} /></label>
            {conflicts.length > 0 && <p className="cal-warn"><Icon name="alert" size={14} /> {tr("Overlaps with")} {conflicts.slice(0, 2).map((c) => `${hm(c.start)} ${c.title}`).join(" · ")}</p>}
            <footer><button type="button" onClick={() => setMove(null)}>{tr("Cancel")}</button><button type="button" className="ops-primary" disabled={!move.reason.trim()} onClick={saveMove}>{tr("Move")}</button></footer>
          </section>
        </div>
      )}

      {draft && (
        <div className="ops-modal-backdrop" onClick={() => setDraft(null)}>
          <section role="dialog" aria-label={tr("New task")} className="ops-modal cal-dialog" onClick={(ev) => ev.stopPropagation()}>
            <h3>{tr("New task")}</h3>
            <Tabs variant="segmented" label="Item type" value="task" onChange={(k) => { if (k === "event") { setEvEdit({ value: newSeries(draft.at, draft.title, draft.where), mode: "new" }); setDraft(null) } }} items={[["task", "Task"], ["event", "Event"]]} />
            <label>{tr("Title")}<input autoFocus value={draft.title} onChange={(ev) => setDraft({ ...draft, title: ev.target.value })} placeholder={tr("For example: Clean spill in corridor B")} /></label>
            <label>{tr("Where")}<input value={draft.where} onChange={(ev) => setDraft({ ...draft, where: ev.target.value })} /></label>
            <label>{tr("Due")}<input type="datetime-local" value={`${iso(draft.at)}T${hm(draft.at)}`} onChange={(ev) => ev.target.value && setDraft({ ...draft, at: new Date(ev.target.value) })} /></label>
            <footer><button type="button" onClick={() => setDraft(null)}>{tr("Cancel")}</button><button type="button" className="ops-primary" disabled={!draft.title.trim()} onClick={createTask}>{tr("Add task")}</button></footer>
          </section>
        </div>
      )}

      {swapFor && <SwapDialog shift={swapFor} data={roster} swaps={swaps} actor={{ person: ctx.person, role: ctx.role, dept: ctx.dept }} onClose={() => setSwapFor(null)}
        onDone={(s) => { setSwapFor(null); ctx.onToast(`${tr("Swap request sent")} · ${s.ref}`) }} />}
      {evEdit && <EventDialog value={evEdit.value} mode={evEdit.mode} canTeam={lead} onChange={(value) => setEvEdit({ ...evEdit, value })} onSave={saveEvent} onClose={() => setEvEdit(null)}
        onAsTask={() => { setDraft({ at: new Date(`${evEdit.value.startDate}T${evEdit.value.time}`), title: evEdit.value.title, where: evEdit.value.where }); setEvEdit(null) }} />}
      {choice && <SeriesChoice action={choice.action} onPick={pickSeries} onClose={() => setChoice(null)} />}
    </div>
  )
}
