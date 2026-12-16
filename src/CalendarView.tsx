/**
 * Calendar (all roles, all departments): Day / Week / Month / Agenda.
 * Data sources are unchanged from the first calendar: engine tasks (checklists and tasks), the PPM plan,
 * catering days, discharges, housing move-ins, month end; plus the housing holiday list.
 * View and date live in the URL: #Calendar?view=week&date=2026-12-10.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react"
import Icon from "./Icon"
import Tabs, { useHashParam } from "./ui/Tabs"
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

/* ───────────── Model ───────────── */
export type CalKind = "checklist" | "task" | "ppm" | "catering" | "housing" | "discharge" | "monthend" | "holiday"
type CalStatus = "overdue" | "soon" | "progress" | "done" | "returned" | "open"
export type CalEv = {
  id: string; kind: CalKind; start: Date; end: Date; allDay: boolean
  /** Short title: form code · short area · shift/meal. */
  title: string; full: string; status: CalStatus
  where?: string; who?: string; ref?: string; dept: EngineDept
  scope: "mine" | "team" | "all"; open?: () => void; taskId?: string; movable: boolean; repeatKey?: string; count?: number
}
const KINDS: { key: CalKind; label: string }[] = [
  { key: "checklist", label: "Checklists" }, { key: "task", label: "Tasks" }, { key: "ppm", label: "PPM" }, { key: "catering", label: "Catering" },
  { key: "housing", label: "Housing" }, { key: "discharge", label: "Discharges" }, { key: "monthend", label: "Month end" }, { key: "holiday", label: "Holidays" },
]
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
  // Engine tasks: form tasks are checklists, the rest are tasks. Scope: my role → team (my department) → all.
  tasks.filter((t) => t.due && t.status !== "Cancelled").forEach((t) => {
    const start = new Date(t.due)
    const tpl = t.formId ? templateById(t.formId) : undefined
    const title = tpl ? checklistTitle(tpl.code, tpl.title, t.formHeader, t.location) : t.title
    const mine = t.role === ctx.role && (!t.assignee || t.assignee === ctx.person)
    out.push({
      id: `task:${t.id}`, kind: t.formId ? "checklist" : "task", start, end: new Date(start.getTime() + 30 * 60000), allDay: false,
      title, full: t.title, status: taskStatus(t, now), where: t.location, who: t.assignee || t.role, ref: t.ref, dept: t.dept,
      scope: mine ? "mine" : t.dept === ctx.dept ? "team" : "all", open: () => openRecord({ type: "task", id: t.id }), taskId: t.id,
      movable: mine && !taskDone(t.status), repeatKey: `${t.formId || t.title}|${shortArea(t.location)}`,
    })
  })
  // Open work orders and service requests, at their response deadline. Overdue ones carry forward to today (all day).
  const today0 = new Date(now); today0.setHours(0, 0, 0, 0)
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
      const s = new Date(r.due); if (isNaN(s.getTime()) || s < from || s >= to) return
      const closed = /closed|completed|approved/i.test(r.status)
      const mine = r.assignee === ctx.person || (r.assignedStaff || []).includes(ctx.person)
      out.push({
        id: `hk:${r.id}`, kind, start: s, end: new Date(s.getTime() + (r.duration || 30) * 60000), allDay: false,
        title: kind === "checklist" ? [r.code, shortArea(r.location)].filter(Boolean).join(" · ") || r.title : r.title, full: r.title,
        status: closed ? "done" : r.reviewFlags?.length ? "returned" : isOverdue(s.toISOString(), false, now) ? "overdue" : /progress|pending/i.test(r.status) ? "progress" : s.getTime() - now < 2 * 3600000 ? "soon" : "open",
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
function TimeGrid({ days, events, now, hijriOn, onOpen, onSlot, onDrop, onMore }: {
  days: Date[]; events: CalEv[]; now: Date; hijriOn: boolean; onOpen: (e: CalEv, el: HTMLElement) => void
  onSlot: (at: Date) => void; onDrop: (id: string, at: Date) => void; onMore: (d: Date) => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  // Open on the first open item of the visible days, or an hour before now on today, whichever is earlier (07:00 when empty).
  // Land on an hour line with a little room so the top hour label is never cut in half.
  useEffect(() => {
    const el = scroller.current; if (!el) return
    const timed = events.filter((e) => !e.allDay && e.status !== "done" && days.some((d) => sameDay(d, e.start))).map((e) => e.start.getHours())
    const candidates = [...timed, ...(days.some((d) => sameDay(d, now)) ? [now.getHours() - 1] : [])]
    const hour = Math.max(H0, Math.min(...(candidates.length ? candidates : [7])))
    el.scrollTop = Math.max(0, (hour - H0) * HOUR - 12)
  }, [days.length, iso(days[0])])
  const at = (d: Date, y: number) => { const m = Math.round((y / HOUR) * 4) * 15; const x = new Date(d); x.setHours(H0, 0, 0, 0); x.setMinutes(x.getMinutes() + m); return x }
  const allDay = (d: Date) => events.filter((e) => e.allDay && sameDay(e.start, d))
  const maxAll = Math.max(0, ...days.map((d) => allDay(d).length))
  return (
    <div className={`cal-grid ${days.length === 1 ? "one" : ""}`} style={{ "--cols": days.length } as React.CSSProperties}>
      <div className="cal-grid-head">
        <span className="cal-gutter" />
        {days.map((d) => (
          <div key={iso(d)} className={`cal-colhead ${sameDay(d, now) ? "today" : ""} ${isWeekend(d) ? "wk" : ""}`}>
            <small>{fmt(d, { weekday: "short" })}</small><strong>{d.getDate()}</strong>{hijriOn && <em>{hijri(d)}</em>}
          </div>
        ))}
      </div>
      {maxAll > 0 && (
        <div className="cal-allday">
          <span className="cal-gutter"><small>{tr("All day")}</small></span>
          {days.map((d) => { const l = allDay(d); return (
            <div key={iso(d)} className={isWeekend(d) ? "wk" : ""}>
              {l.slice(0, 2).map((e) => <Card key={e.id} e={e} compact onOpen={onOpen} />)}
              {l.length > 2 && <button type="button" className="cal-more" onClick={() => onMore(d)}>+{l.length - 2} {tr("more")}</button>}
            </div>
          ) })}
        </div>
      )}
      <div className="cal-scroll" ref={scroller}>
        <div className="cal-body" style={{ height: (H1 - H0) * HOUR }}>
          <div className="cal-gutter cal-hours">{Array.from({ length: H1 - H0 }, (_, i) => <small key={i} style={{ top: i * HOUR }}>{String(H0 + i).padStart(2, "0")}:00</small>)}</div>
          {days.map((d) => {
            const placed = layout(events.filter((e) => !e.allDay && sameDay(e.start, d)))
            // Side by side up to `cap` lanes (Week 2, Day 3); beyond that the last slot becomes a "+N" pill.
            const cap = days.length === 1 ? 3 : 2
            const over = (p: { lanes: number }) => p.lanes > cap
            const hidden = placed.filter((p) => over(p) && p.lane >= cap - 1)
            const yOf = (e: CalEv) => Math.max(0, (e.start.getHours() + e.start.getMinutes() / 60 - H0) * HOUR)
            return (
              <div key={iso(d)} className={`cal-col ${isWeekend(d) ? "wk" : ""} ${sameDay(d, now) ? "today" : ""}`}
                onClick={(ev) => { if (ev.target === ev.currentTarget) onSlot(at(d, ev.nativeEvent.offsetY)) }}
                onDragOver={(ev) => { if (ev.dataTransfer.types.includes("text/cal")) { ev.preventDefault(); ev.dataTransfer.dropEffect = "move" } }}
                onDrop={(ev) => { ev.preventDefault(); const r = ev.currentTarget.getBoundingClientRect(); onDrop(ev.dataTransfer.getData("text/cal"), at(d, ev.clientY - r.top)) }}>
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
function ics(list: CalEv[]) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//KFMC Facility Operations//Calendar//EN"]
  list.forEach((e) => lines.push("BEGIN:VEVENT", `UID:${e.id}@kfmc-demo`, `DTSTAMP:${icsDate(new Date())}`,
    e.allDay ? `DTSTART;VALUE=DATE:${iso(e.start).replace(/-/g, "")}` : `DTSTART:${icsDate(e.start)}`, ...(e.allDay ? [] : [`DTEND:${icsDate(e.end)}`]),
    `SUMMARY:${e.full.replace(/[,;]/g, " ")}`, ...(e.where ? [`LOCATION:${e.where.replace(/[,;]/g, " ")}`] : []), "END:VEVENT"))
  lines.push("END:VCALENDAR")
  const a = document.createElement("a")
  a.href = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/calendar" }))
  a.download = list.length === 1 ? `${list[0].ref || "event"}.ics` : "kfmc-calendar.ics"
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

/* ───────────── Defaults per department and role ───────────── */
function defaults(ctx: Ctx): { view: View; scope: Scope } {
  const lead = /Supervisor|Head|Manager|Chef|Leader|Coordinator|Inspector|Officer/i.test(ctx.role)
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
  const [kinds, setKinds] = useState<CalKind[]>(saved.kinds || KINDS.map((k) => k.key))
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

  useEffect(() => { localStorage.setItem(prefKey, JSON.stringify({ scope, kinds, repeats, hijri: hijriOn, heat })) }, [prefKey, scope, kinds, repeats, hijriOn, heat])
  useEffect(() => {
    const i = setInterval(() => setNow(new Date()), 60000)
    const st = () => setTick((n) => n + 1), on = () => setOnline(navigator.onLine)
    window.addEventListener("storage", st); window.addEventListener("online", on); window.addEventListener("offline", on)
    return () => { clearInterval(i); window.removeEventListener("storage", st); window.removeEventListener("online", on); window.removeEventListener("offline", on) }
  }, [])

  // Visible range (Month and Agenda need more days than Week).
  const [from, to] = useMemo(() => {
    if (view === "day") return [date, addDays(date, 1)]
    if (view === "week") { const s = startOfWeek(date); return [s, addDays(s, 7)] }
    if (view === "month") { const s = startOfWeek(new Date(date.getFullYear(), date.getMonth(), 1)); return [s, addDays(s, 42)] }
    return [date, addDays(date, 30)]
  }, [view, dateQ])
  const all = useMemo(() => collect(ctx, engine.tasks, addDays(from, -1), addDays(to, 1), now.getTime(), engine.requests), [engine, ctx.role, ctx.dept, ctx.person, from.getTime(), to.getTime(), now.getTime(), tick])
  const inScope = all.filter((e) => (scope === "mine" ? e.scope === "mine" : scope === "team" ? e.scope !== "all" : true) && (deptF === "all" || e.dept === deptF))
  const qq = q.trim().toLowerCase()
  const shown = inScope.filter((e) => kinds.includes(e.kind) && (status === "all" || (status === "overdue" ? e.status === "overdue" : status === "done" ? e.status === "done" : e.status !== "done"))
    && (!qq || `${e.title} ${e.full} ${e.where || ""} ${e.ref || ""} ${e.who || ""}`.toLowerCase().includes(qq)))
  const list = repeats ? collapse(shown) : shown
  const today = new Date()
  const todays = inScope.filter((e) => sameDay(e.start, today) && e.kind !== "holiday")
  const brief = { overdue: inScope.filter((e) => e.status === "overdue").length, soon: todays.filter((e) => e.status === "soon").length, done: todays.filter((e) => e.status === "done").length, total: todays.length,
    next: todays.filter((e) => !e.allDay && e.status !== "done" && e.start >= now).sort((a, b) => a.start.getTime() - b.start.getTime())[0] }

  const step = (n: number) => setDate(view === "day" ? addDays(date, n) : view === "week" ? addDays(date, 7 * n) : view === "month" ? new Date(date.getFullYear(), date.getMonth() + n, 1) : addDays(date, 7 * n))
  const title = view === "day" ? fmt(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    : view === "month" ? fmt(date, { month: "long", year: "numeric" })
    : (() => { const s = view === "week" ? startOfWeek(date) : date, e = addDays(s, view === "week" ? 6 : 29); return `${fmt(s, { day: "numeric", month: "short" })} – ${fmt(e, { day: "numeric", month: "short", year: "numeric" })}` })()

  // Keyboard: T today, ←/→ move, D/W/M/A views, / search, Esc closes.
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement
      if (ev.key === "Escape") { setPop(null); setMenu(false); setMove(null); setDraft(null); return }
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

  const railEl: ReactNode = (
    <aside className="cal-rail" aria-label={tr("Calendar filters")}>
      <section className="cal-brief" aria-label={tr("My day")}>
        <h3>{tr("My day")}</h3>
        <p>{brief.total ? `${brief.total} ${tr("today")} · ${brief.done} ${tr("done")}` : tr("Nothing due today.")}</p>
        <div className="cal-brief-row">
          <button type="button" className={`bad ${status === "overdue" ? "on" : ""}`} onClick={() => setStatus(status === "overdue" ? "all" : "overdue")}><b>{brief.overdue}</b>{tr("Overdue")}</button>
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
          {!ctx.mobile && <button type="button" className="ui-icon-btn" aria-label={tr("Download .ics")} title={tr("Download .ics")} onClick={() => ics(list.filter((e) => e.start >= from && e.start < to))}><Icon name="calendar" size={16} /></button>}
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
      <div className="cal-layout">
        {rail && !ctx.mobile && railEl}
        <div className="cal-main">
          {(view === "week" || view === "day") && (
            <div className={view === "day" ? "cal-dayview" : ""}>
              <TimeGrid days={days} events={list} now={now} hijriOn={hijriOn} onOpen={openPop} onSlot={onSlot} onDrop={onDrop} onMore={(d) => { setDate(d); setView(view === "day" ? "agenda" : "day") }} />
              {view === "day" && (
                <aside className="cal-daylist" aria-label={tr("Day list")}>
                  {([["Overdue", (e: CalEv) => e.status === "overdue"], ["Now", (e: CalEv) => e.status !== "done" && e.status !== "overdue" && Math.abs(e.start.getTime() - now.getTime()) < 3600000],
                    ["Later", (e: CalEv) => e.status !== "done" && e.status !== "overdue" && e.start.getTime() - now.getTime() >= 3600000], ["Done", (e: CalEv) => e.status === "done"]] as [string, (e: CalEv) => boolean][]).map(([h, f]) => {
                    const l = list.filter((e) => sameDay(e.start, date) && f(e)).sort((a, b) => a.start.getTime() - b.start.getTime())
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
                  <button type="button" role="menuitem" onClick={() => { ics([pop.e]); setMenu(false) }}>{tr("Download .ics")}</button>
                </div>
              )}
            </header>
            <h3>{pop.e.full}{pop.e.count ? ` ×${pop.e.count}` : ""}</h3>
            <dl>
              <dt>{tr("When")}</dt><dd>{fmt(pop.e.start, { weekday: "short", day: "numeric", month: "short" })}{pop.e.allDay ? ` · ${tr("All day")}` : ` · ${hm(pop.e.start)}`}</dd>
              {pop.e.where && <><dt>{tr("Where")}</dt><dd>{pop.e.where}</dd></>}
              {pop.e.who && <><dt>{tr("Who")}</dt><dd>{tr(pop.e.who)}</dd></>}
              <dt>{tr("Status")}</dt><dd className={`cal-st s-${pop.e.status}`}><StatusIcon s={pop.e.status} /> {statusText(pop.e.status)}</dd>
            </dl>
            <footer>
              {pop.e.open && <button type="button" className="ops-primary" onClick={() => { const o = pop.e.open!; setPop(null); o() }}>{tr("Open")}</button>}
              {pop.e.movable && pop.e.status !== "progress" && <button type="button" onClick={() => start(pop.e)}>{tr("Start")}</button>}
              {pop.e.movable && <button type="button" onClick={() => markDone(pop.e)}>{tr("Mark done")}</button>}
              {pop.e.movable && <button type="button" onClick={() => setMove({ e: pop.e, to: pop.e.start, reason: "" })}>{tr("Reschedule")}</button>}
            </footer>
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
            <label>{tr("Title")}<input autoFocus value={draft.title} onChange={(ev) => setDraft({ ...draft, title: ev.target.value })} placeholder={tr("For example: Clean spill in corridor B")} /></label>
            <label>{tr("Where")}<input value={draft.where} onChange={(ev) => setDraft({ ...draft, where: ev.target.value })} /></label>
            <label>{tr("Due")}<input type="datetime-local" value={`${iso(draft.at)}T${hm(draft.at)}`} onChange={(ev) => ev.target.value && setDraft({ ...draft, at: new Date(ev.target.value) })} /></label>
            <footer><button type="button" onClick={() => setDraft(null)}>{tr("Cancel")}</button><button type="button" className="ops-primary" disabled={!draft.title.trim()} onClick={createTask}>{tr("Add task")}</button></footer>
          </section>
        </div>
      )}
    </div>
  )
}
