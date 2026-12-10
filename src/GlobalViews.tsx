/**
 * Package 8 — the cross-department layer of the app: global search in every top bar, a calendar,
 * the executive dashboard where every number opens its records, contractor profiles with monthly
 * scorecards, and compliance & audits. KPI definitions and targets are Pending KFMC.
 */
import { useEffect, useMemo, useRef, useState } from "react"
import Icon from "./Icon"
import Select from "./Select"
import { rememberOpen } from "./departments"
import { allTemplates, canSee, issuesOf, loadForms, templateOf, type FormRecord } from "./forms-data"
import { useForms } from "./FormsModule"
import { loadHousing, unitName, type HousingDb } from "./housing-data"
import { loadCatering, dietOf } from "./catering-data"
import { loadRooms } from "./rooms-data"
import { loadExtract, extractChain, extractTotals } from "./MonthlyExtract"
import { monthKpis } from "./certification"
import { ppmAreas } from "./ppm-data"
import { deptLabel, isOverdue, ncrOpen, openRecord, srOpen, taskClosed, taskDone, useEngine, type EngineDb, type EngineDept } from "./engine"
import { Empty, KV, Panel, tone, when, type Ctx } from "./SharedViews"
import { t as tr } from "./i18n"

type Row = { text: string; sub?: string; status?: string; bad?: boolean; open?: () => void }
function Drill({ title, rows, onClose }: { title: string; rows: Row[]; onClose: () => void }) {
  return (
    <Panel title={title} eyebrow={`${rows.length} ${tr("records")}`} onClose={onClose} wide>
      {rows.length ? rows.slice(0, 200).map((r, i) => (
        <button key={i} className="eng-linkrow" onClick={() => { onClose(); r.open?.() }} disabled={!r.open}>
          <span><strong>{r.text}</strong>{r.sub && <small>{r.sub}</small>}</span>
          {r.status && <b className={`m-pill ${r.bad ? "bad" : tone(r.status)}`}>{tr(r.status)}</b>}
          {r.open && <Icon name="arrow" size={14} />}
        </button>
      )) : <p className="ops-muted">{tr("No records.")}</p>}
    </Panel>
  )
}

/* ───────────── Global search ───────────── */
type Hit = { group: string; text: string; sub: string; open: () => void }
export function GlobalSearch({ role, dept, onNavigate }: { role: string; dept: EngineDept; onNavigate: (m: string) => void }) {
  const [q, setQ] = useState("")
  const [open, setOpen] = useState(false)
  // Under 1024px the box collapses to an icon button; tapping it opens the search as an overlay.
  const [expanded, setExpanded] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const focus = () => { setExpanded(true); setOpen(true); window.setTimeout(() => box.current?.querySelector("input")?.focus(), 0) }
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) { setOpen(false); setExpanded(false) } }
    // ⌘K / Ctrl+K focuses the search from anywhere; Escape closes the results (UI redesign §4).
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setExpanded(true); setOpen(true); window.setTimeout(() => box.current?.querySelector("input")?.focus(), 0) }
      else if (e.key === "Escape") { setOpen(false); setExpanded(false) }
    }
    document.addEventListener("mousedown", close)
    document.addEventListener("keydown", key)
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", key) }
  }, [])
  const hits = useMemo(() => {
    const term = q.trim().toLowerCase()
    if (term.length < 2) return [] as Hit[]
    const has = (...s: (string | undefined)[]) => s.join(" ").toLowerCase().includes(term)
    const out: Hit[] = []
    const all = dept === "support"
    loadForms().records.forEach((r) => {
      const t = templateOf(r)
      if (t && canSee(t, role) && has(r.ref, t.code, t.title, ...Object.values(r.header), r.createdBy)) out.push({ group: "Form records", text: `${r.ref} · ${t.code}`, sub: `${t.title} · ${r.status} · ${Object.values(r.header).filter(Boolean).slice(0, 3).join(" · ")}`, open: () => openRecord({ type: "form", id: r.id }) })
    })
    const e = JSON.parse(localStorage.getItem("kfmc-engine-v1") || "{}") as EngineDb
    ;(e.ncrs || []).forEach((n) => (all || n.dept === dept) && has(n.ref, n.description, n.location) && out.push({ group: "NCRs", text: `${n.ref} · ${n.severity}`, sub: `${n.description} · ${n.status}`, open: () => openRecord({ type: "ncr", id: n.id }) }))
    ;(e.requests || []).forEach((r) => (all || r.fromDept === dept || r.toDept === dept) && (role !== "Resident") && has(r.ref, r.title, r.location, r.category) && out.push({ group: "Requests & work orders", text: `${r.ref} · ${r.title}`, sub: `${deptLabel[r.fromDept]} → ${deptLabel[r.toDept]} · ${r.status}`, open: () => openRecord({ type: "request", id: r.id }) }))
    ;(e.tasks || []).forEach((t) => t.role === role && has(t.ref, t.title, t.location) && out.push({ group: "My tasks", text: `${t.ref} · ${t.title}`, sub: `${t.location} · ${t.status}`, open: () => openRecord({ type: "task", id: t.id }) }))
    if ((dept === "housing" && role !== "Resident" && role !== "HR / Recruitment Office") || all) {
      const h = loadHousing()
      h.requests.forEach((r) => {
        const res = h.residents.find((x) => x.id === r.residentId)
        if (has(r.ref, r.kind, res?.name, res?.kfmcId)) out.push({ group: "Housing requests", text: `${r.ref} · ${r.kind}`, sub: `${res?.name} · ${r.status}`, open: () => { rememberOpen("request", r.id, "Requests"); onNavigate(dept === "housing" ? "Requests" : "Housing") } })
      })
      if (dept === "housing") {
        h.residents.forEach((r) => has(r.name, r.kfmcId) && out.push({ group: "Residents", text: r.name, sub: `${r.kfmcId} · ${r.unitId ? unitName(h, r.unitId) : "no unit"}`, open: () => onNavigate("Residents") }))
        h.units.forEach((u) => has(unitName(h, u.id)) && out.push({ group: "Units", text: unitName(h, u.id), sub: u.status, open: () => onNavigate("Units") }))
      }
    }
    if (dept === "food" || all) loadCatering().patients.forEach((p) => has(p.mrn, p.label, p.room) && out.push({ group: "Patients (synthetic)", text: `${p.label} · ${p.mrn}`, sub: `${p.ward} · ${dietOf(p.dietId)?.name} · ${p.status}`, open: () => onNavigate(dept === "food" ? "Patients & Diets" : "Catering Report") }))
    return out.slice(0, 40)
  }, [q, role, dept])
  const groups = [...new Set(hits.map((h) => h.group))]
  return (
    <span className={`gs ${expanded ? "expanded" : ""}`} ref={box} title={tr("Search records, refs, rooms, units, people · Ctrl+K")}>
      <button type="button" className="gs-icon" aria-label={tr("Search")} onClick={focus}><Icon name="search" size={16} /></button>
      <input placeholder={tr("Search…")} value={q} onChange={(e) => { setQ(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)} aria-label={tr("Search records, refs, rooms, units, people · Ctrl+K")} aria-keyshortcuts="Meta+K Control+K" />
      {open && q.trim().length >= 2 && (
        <div className="gs-pop" role="listbox">
          {groups.map((g) => (
            <div key={g}>
              <small className="gs-group">{tr(g)}</small>
              {hits.filter((h) => h.group === g).slice(0, 8).map((h, i) => (
                <button key={i} onClick={() => { setOpen(false); setQ(""); h.open() }}><strong>{h.text}</strong><small>{h.sub}</small></button>
              ))}
            </div>
          ))}
          {!hits.length && <p>{tr("No match")}</p>}
        </div>
      )}
    </span>
  )
}

/* ───────────── Calendar ───────────── */
type Ev = { date: string; time?: string; text: string; kind: "task" | "ppm" | "catering" | "discharge" | "housing" | "contract"; done?: boolean; late?: boolean; open?: () => void }
/** Local calendar date (toISOString would shift the day in Riyadh time). */
const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
export function CalendarView(ctx: Ctx) {
  const engine = useEngine()
  const [start, setStart] = useState(() => { const d = new Date(); d.setDate(d.getDate() - d.getDay()); return localDay(d) })
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(`${start}T00:00:00`); d.setDate(d.getDate() + i); return localDay(d) })
  const events: Ev[] = useMemo(() => {
    const out: Ev[] = []
    engine.tasks.filter((t) => t.role === ctx.role && t.due).forEach((t) => out.push({ date: localDay(new Date(t.due)), time: new Date(t.due).toTimeString().slice(0, 5), text: t.title, kind: "task", done: taskDone(t.status), late: isOverdue(t.due, taskDone(t.status)), open: () => openRecord({ type: "task", id: t.id }) }))
    const staff = ctx.dept === "food" || ctx.dept === "support"
    if (staff) {
      days.filter((d) => Number(d.slice(8, 10)) === 1).forEach((d) => {
        const wos = engine.requests.filter((r) => r.key.startsWith("ppm:") && r.key.endsWith(`:${d.slice(0, 7)}`))
        out.push({ date: d, text: `PPM due this week · ${ppmAreas.length} areas · ${wos.filter((r) => r.status === "Closed").length}/${wos.length} work orders closed`, kind: "ppm", done: wos.length > 0 && wos.every((r) => r.status === "Closed"), open: () => ctx.onNavigate("Service Desk") })
      })
    }
    if (ctx.dept === "food" || ctx.dept === "support") loadCatering().operations.forEach((o) => out.push({ date: o.date, text: `${o.ref} · ${o.status}${o.verified ? " · verified" : ""}`, kind: "catering", done: Boolean(o.verified), open: () => ctx.onNavigate(ctx.dept === "food" ? "Daily Operation" : "Catering Report") }))
    if (ctx.dept === "housekeeping" || ctx.dept === "support") loadRooms().events.forEach((e) => out.push({ date: localDay(new Date(e.at)), time: new Date(e.at).toTimeString().slice(0, 5), text: `${e.ref} · discharge ${e.room}`, kind: "discharge", done: Boolean(e.readyAt), open: ctx.dept === "housekeeping" ? () => openRecord({ type: "operation", id: e.id }) : undefined }))
    if (ctx.dept === "housing" || ctx.dept === "support") loadHousing().requests.filter((q) => q.assignment?.arrivalDate).forEach((q) => out.push({ date: q.assignment!.arrivalDate, time: q.assignment!.arrivalTime, text: `${q.ref} · move-in ${unitName(loadHousing(), q.assignment!.unitId)}`, kind: "housing", done: q.status === "Completed", open: () => { rememberOpen("request", q.id, "Requests"); ctx.onNavigate(ctx.dept === "housing" ? "Requests" : "Housing") } }))
    if (extractChain.some((s) => s.roles.includes(ctx.role))) days.filter((d) => { const n = new Date(`${d}T00:00:00`); n.setDate(n.getDate() + 1); return n.getDate() === 1 }).forEach((d) => out.push({ date: d, text: `Month end · catering extract ${d.slice(0, 7)}`, kind: "contract", open: () => ctx.onNavigate("Extract") }))
    return out
  }, [engine, ctx.role, ctx.dept, start])
  const shift = (n: number) => { const d = new Date(`${start}T00:00:00`); d.setDate(d.getDate() + n); setStart(localDay(d)) }
  const today = localDay(new Date())
  return (
    <div className="hs-dash">
      <div className="forms-toolbar">
        <button onClick={() => shift(-7)}>{tr("← Previous week")}</button>
        <strong>{new Date(`${days[0]}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} – {new Date(`${days[6]}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</strong>
        <button onClick={() => shift(7)}>{tr("Next week →")}</button>
        <span className="ops-muted">{tr("My tasks, PPM plan, catering days, discharges, move-ins and month end")}</span>
      </div>
      <div className="cal-week">
        {days.map((d) => {
          const list = events.filter((e) => e.date === d).sort((a, b) => (a.time || "").localeCompare(b.time || ""))
          return (
            <section key={d} className={`cal-day ${d === today ? "today" : ""}`}>
              <header><strong>{new Date(`${d}T00:00:00`).toLocaleDateString("en", { weekday: "short" })}</strong><span>{Number(d.slice(8, 10))}</span></header>
              {list.slice(0, 14).map((e, i) => (
                <button key={i} className={`cal-ev ${e.kind} ${e.done ? "done" : ""} ${e.late ? "late" : ""}`} onClick={e.open} disabled={!e.open}>
                  {e.time && <time>{e.time}</time>}<span>{e.text}</span>
                </button>
              ))}
              {list.length > 14 && <small className="ops-muted">+{list.length - 14} {tr("more")}</small>}
            </section>
          )
        })}
      </div>
    </div>
  )
}

/* ───────────── Executive dashboard — every number opens its records ───────────── */
export function ExecutiveDashboard({ ctx }: { ctx: Ctx }) {
  const engine = useEngine()
  const [forms] = useForms()
  const [drill, setDrill] = useState<{ title: string; rows: Row[] } | null>(null)
  const date = new Date().toISOString().slice(0, 10)
  const h: HousingDb = loadHousing()
  const cat = loadCatering()
  const rooms = loadRooms()
  const op = cat.operations.find((o) => o.date === date)
  const ex = loadExtract(date.slice(0, 7))
  const formRow = (r: FormRecord): Row => ({ text: `${r.ref} · ${templateOf(r)?.code} · ${templateOf(r)?.title}`, sub: `${Object.values(r.header).filter(Boolean).slice(0, 3).join(" · ")} · ${r.createdBy}`, status: r.status, open: () => openRecord({ type: "form", id: r.id }) })
  const ncrRow = (n: (typeof engine.ncrs)[0]): Row => ({ text: `${n.ref} · ${n.description}`, sub: `${deptLabel[n.dept]} · ${n.severity} · ${n.ownerRole}`, status: n.status, bad: isOverdue(n.due, !ncrOpen(n)), open: () => openRecord({ type: "ncr", id: n.id }) })
  const reqRow = (r: (typeof engine.requests)[0]): Row => ({ text: `${r.ref} · ${r.title}`, sub: `${deptLabel[r.fromDept]} → ${deptLabel[r.toDept]} · ${r.category}`, status: r.status, bad: ["New", "Assigned", "In Progress", "Reopened"].includes(r.status) && isOverdue(r.slaDue, false), open: () => openRecord({ type: "request", id: r.id }) })
  const hk = (r: FormRecord) => templateOf(r)?.dept === "housekeeping"
  const fn = (r: FormRecord) => templateOf(r)?.dept === "food"
  const openNcrs = engine.ncrs.filter(ncrOpen)
  const breached = engine.requests.filter((r) => ["New", "Assigned", "In Progress", "Reopened"].includes(r.status) && isOverdue(r.slaDue, false))
  const trays = op ? cat.trays.filter((t) => t.opId === op.id && !["Not eligible", "Cancelled"].includes(t.status)) : []
  const served = trays.filter((t) => t.status === "Delivered" || t.status === "Collected")
  const roomList = rooms.rooms.filter((r) => r.state === "Turnover")
  const live = h.units.filter((u) => u.use === "Staff")
  const sections: { dept: string; color: string; tiles: { label: string; value: string; note: string; rows: () => Row[] }[] }[] = [
    {
      dept: "Across departments", color: "#163e32", tiles: [
        { label: "Open NCRs", value: String(openNcrs.length), note: `${openNcrs.filter((n) => isOverdue(n.due, false)).length} overdue · ${openNcrs.filter((n) => n.severity === "Critical").length} critical`, rows: () => openNcrs.map(ncrRow) },
        { label: "Open service requests & work orders", value: String(engine.requests.filter(srOpen).length), note: `${breached.length} past SLA`, rows: () => engine.requests.filter(srOpen).map(reqRow) },
        { label: "SLA breached", value: String(breached.length), note: "Requests past their response target", rows: () => breached.map(reqRow) },
        { label: "Overdue tasks", value: String(engine.tasks.filter((t) => isOverdue(t.due, taskDone(t.status))).length), note: "All roles", rows: () => engine.tasks.filter((t) => isOverdue(t.due, taskDone(t.status))).map((t) => ({ text: `${t.ref} · ${t.title}`, sub: `${t.role} · ${deptLabel[t.dept]}`, status: t.status, bad: true, open: () => openRecord({ type: "task", id: t.id }) })) },
      ],
    },
    {
      dept: "Catering · SMEH", color: "#c27a12", tiles: [
        { label: "Records awaiting sign-off", value: String(forms.records.filter((r) => fn(r) && r.status === "In review").length), note: `${forms.records.filter((r) => fn(r) && r.status === "Returned").length} returned`, rows: () => forms.records.filter((r) => fn(r) && r.status === "In review").map(formRow) },
        { label: "Meals served today", value: op ? `${served.length}/${trays.length}` : "—", note: op ? `${op.ref} · ${op.status}${op.verified ? " · verified" : ""}` : "No operation today", rows: () => trays.map((t) => ({ text: `${t.meal} · ${t.ward} · ${t.room}`, sub: dietOf(t.dietId)?.name, status: t.status, open: () => ctx.onNavigate("Catering Report") })) },
        { label: "Food safety NCRs open", value: String(openNcrs.filter((n) => n.dept === "food").length), note: "From failed readings and inspections", rows: () => openNcrs.filter((n) => n.dept === "food").map(ncrRow) },
        { label: "Monthly extract", value: `SAR ${Math.round(extractTotals(ex).net).toLocaleString()}`, note: ex.status === "Approved" ? "Certified and locked" : `Waiting: ${extractChain[ex.step]?.label}`, rows: () => {
          const t = extractTotals(ex)
          const go = () => ctx.onNavigate("Extract")
          return [
            { text: `Meal cost (a) · SAR ${Math.round(t.cost).toLocaleString()}`, sub: `${t.meals.toLocaleString()} meals · ${t.verifiedMeals} backed by verified daily records`, open: go },
            { text: `Deductions (b) · SAR ${Math.round(t.fines).toLocaleString()}`, sub: `Utilities SAR ${Math.round(t.utilities).toLocaleString()} · fines SAR ${Math.round(t.pendingFines).toLocaleString()} ${ex.finesConfirmed ? "applied" : "shown, not deducted (Pending KFMC)"}`, open: go },
            { text: `Net payable · SAR ${Math.round(t.net).toLocaleString()}`, sub: "incl. 15% VAT", open: go },
            ...ex.signatures.map((s) => ({ text: `${s.label} · ${s.name}`, sub: when(s.at), status: s.action || "Signed", open: go })),
          ]
        } },
      ],
    },
    {
      dept: "Housekeeping · Zahran", color: "#20775b", tiles: [
        { label: "Checklists awaiting sign-off", value: String(forms.records.filter((r) => hk(r) && r.status === "In review").length), note: `${forms.records.filter((r) => hk(r) && r.status === "Returned").length} returned`, rows: () => forms.records.filter((r) => hk(r) && r.status === "In review").map(formRow) },
        { label: "Rooms awaiting readiness", value: String(roomList.length), note: "Discharged, cleaning or verification pending", rows: () => roomList.map((r) => ({ text: `${r.id} · ${r.ward}`, sub: rooms.events.find((e) => e.id === r.eventId)?.ref, status: "In Progress" })) },
        { label: "Cleaning NCRs open", value: String(openNcrs.filter((n) => n.dept === "housekeeping").length), note: "Steps not done, inspection failures", rows: () => openNcrs.filter((n) => n.dept === "housekeeping").map(ncrRow) },
      ],
    },
    {
      dept: "Housing", color: "#3d4f9a", tiles: [
        { label: "Occupancy", value: `${live.length ? Math.round((live.filter((u) => u.status === "Occupied").length / live.length) * 100) : 0}%`, note: `${live.filter((u) => u.status === "Vacant" || u.status === "Ready").length} free to allocate`, rows: () => live.filter((u) => u.status === "Occupied").map((u) => ({ text: unitName(h, u.id), sub: h.residents.find((r) => r.id === u.residentId)?.name, status: "Occupied", open: () => ctx.onNavigate("Housing") })) },
        { label: "Units in turnover", value: String(live.filter((u) => ["Reserved", "Make-ready", "Vacant – pending check-out"].includes(u.status)).length), note: "Reserved, make-ready, pending check-out", rows: () => live.filter((u) => ["Reserved", "Make-ready", "Vacant – pending check-out"].includes(u.status)).map((u) => ({ text: unitName(h, u.id), sub: u.makeReady?.ref, status: u.status })) },
        { label: "Open housing requests", value: String(h.requests.filter((q) => q.status === "In progress").length), note: `${h.requests.filter((q) => q.status === "In progress" && q.kind === "Evacuation").length} evacuations`, rows: () => h.requests.filter((q) => q.status === "In progress").map((q) => ({ text: `${q.ref} · ${q.kind}`, sub: h.residents.find((x) => x.id === q.residentId)?.name, status: "In Progress", open: () => ctx.onNavigate("Housing") })) },
      ],
    },
  ]
  return (
    <div className="hs-dash">
      {sections.map((s) => (
        <section key={s.dept} className="exd-section" style={{ ["--dept" as string]: s.color }}>
          <h2 className="exec-h">{tr(s.dept)}</h2>
          <div className="ops-metrics">
            {s.tiles.map((t) => (
              <button key={t.label} className="ops-panel" onClick={() => setDrill({ title: `${s.dept} · ${t.label}`, rows: t.rows() })} title={tr("Show these records")}>
                <small>{tr(t.label)}</small>
                <strong>{t.value}</strong>
                <b>{t.note}</b>
              </button>
            ))}
          </div>
        </section>
      ))}
      {drill && <Drill title={drill.title} rows={drill.rows} onClose={() => setDrill(null)} />}
    </div>
  )
}

/* ───────────── Contractors ───────────── */
type Contractor = { id: string; name: string; scope: string; contract: string; dept: EngineDept; obligations: string[] }
export const CONTRACTORS: Contractor[] = [
  { id: "smeh", name: "Dar Al-Moadat (SMEH)", scope: "Cooked catering — patients, staff and companions", contract: "Contract 16019447", dept: "food", obligations: ["HACCP CCP / OPRP monitoring with KFMC forms", "Meals per diet and patient choice", "Tray delivery within 1 hour; collection after service", "Monthly extract with meal counts and attachments"] },
  { id: "zahran", name: "Zahran Company", scope: "Housekeeping — daily, discharge and terminal cleaning, UV", contract: "Housekeeping contract (number Pending KFMC)", dept: "housekeeping", obligations: ["Daily cleaning per shift with HK-DC-01 / 02", "Discharge / terminal cleaning (HK-TC-01 / 02)", "UV and fumigation by authorized technicians", "Spill and on-demand cleaning within response targets"] },
  { id: "pest", name: "Rashid Pest Control", scope: "Pest control — kitchen, wards, housing", contract: "Service agreement (Pending KFMC)", dept: "support", obligations: ["Routine treatment per PEST-CONTROL sheet", "Response to pest-control requests"] },
  { id: "maint", name: "Facility maintenance contractor", scope: "Equipment repair and PPM", contract: "Maintenance agreement (Pending KFMC)", dept: "support", obligations: ["Monthly PPM per the 2026 schedule", "Repair of equipment work orders within SLA"] },
]
function scorecard(c: Contractor, month: string, e: EngineDb, records: FormRecord[]) {
  const inMonth = (iso: string) => iso.startsWith(month)
  const metSla = (rs: EngineDb["requests"]) => rs.filter((r) => r.completion && r.completion.at <= r.slaDue).length
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—")
  if (c.id === "smeh") return monthKpis(month).map((k) => ({ kpi: k.kpi, value: k.value, basis: k.detail }))
  if (c.id === "zahran") {
    const recs = records.filter((r) => templateOf(r)?.dept === "housekeeping" && inMonth(r.header.date || r.createdAt))
    const returned = recs.filter((r) => r.signatures.some((s) => s.action === "Returned")).length
    const ncrs = e.ncrs.filter((n) => n.dept === "housekeeping" && inMonth(n.createdAt))
    const terminal = e.tasks.filter((t) => t.key.startsWith("discharge:") && t.dept === "housekeeping" && inMonth(t.createdAt))
    const desk = e.requests.filter((r) => r.toDept === "housekeeping" && inMonth(r.createdAt))
    return [
      { kpi: "Checklists submitted", value: String(recs.length), basis: `${recs.filter((r) => r.status === "Approved").length} fully approved` },
      { kpi: "Checklists returned for correction", value: pct(returned, recs.length), basis: `${returned} of ${recs.length}` },
      { kpi: "Cleaning NCRs raised / open", value: `${ncrs.length} / ${ncrs.filter(ncrOpen).length}`, basis: "Steps not done, inspection failures" },
      { kpi: "Discharge cleaning verified", value: pct(terminal.filter((t) => t.status === "Verified").length, terminal.length), basis: `${terminal.length} discharge tasks` },
      { kpi: "Requests closed within SLA", value: pct(metSla(desk), desk.length), basis: `${desk.length} requests received` },
    ]
  }
  const reqs = e.requests.filter((r) => inMonth(r.createdAt) && (c.id === "pest" ? r.category === "Pest control" : r.category === "Equipment repair" || r.category === "Preventive maintenance"))
  return [
    { kpi: c.id === "pest" ? "Pest-control requests" : "Work orders (repair + PPM)", value: String(reqs.length), basis: `${reqs.filter((r) => r.status === "Closed").length} closed` },
    { kpi: "Completed within SLA", value: pct(metSla(reqs), reqs.length), basis: `${metSla(reqs)} of ${reqs.length}` },
    { kpi: "Reopened after completion", value: String(e.audit.filter((a) => a.type === "request" && a.action.startsWith("Reopened") && reqs.some((r) => r.id === a.recordId)).length), basis: "First-time fix" },
    ...(c.id === "maint" ? [{ kpi: "PPM work orders done this month", value: pct(reqs.filter((r) => r.category === "Preventive maintenance" && r.status === "Closed").length, reqs.filter((r) => r.category === "Preventive maintenance").length), basis: `${ppmAreas.length} areas planned for the 1st week` }] : []),
  ]
}
/** Same finding more than once in the last 30 days (same form row / location). */
function repeated(e: EngineDb, dept: EngineDept) {
  const since = new Date(Date.now() - 30 * 86400000).toISOString()
  const groups = new Map<string, typeof e.ncrs>()
  e.ncrs.filter((n) => n.dept === dept && n.createdAt >= since).forEach((n) => {
    const k = `${n.source.label || ""}|${n.source.row || ""}|${n.location}`
    groups.set(k, [...(groups.get(k) || []), n])
  })
  return [...groups.values()].filter((g) => g.length > 1)
}
export function ContractorsView(ctx: Ctx) {
  const engine = useEngine()
  const [forms] = useForms()
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7))
  const [openId, setOpenId] = useState<string | null>(null)
  const c = CONTRACTORS.find((x) => x.id === openId)
  return (
    <div className="hs-dash">
      <div className="forms-toolbar">
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label={tr("Month")} />
        <span className="ops-muted">{tr("Scorecards from the month's records. KPI definitions, targets and SLAs")}: <b className="ct-pending">{tr("Pending KFMC confirmation")}</b></span>
      </div>
      <div className="ct-recipes">
        {CONTRACTORS.map((x) => {
          const ncrs = engine.ncrs.filter((n) => n.dept === x.dept && ncrOpen(n)).length
          const rep = x.dept !== "support" ? repeated(engine, x.dept).length : 0
          return (
            <button key={x.id} className="ct-card" onClick={() => setOpenId(x.id)}>
              <strong>{x.name}</strong>
              <small>{x.scope}</small>
              <small>{x.contract}</small>
              <span className="ct-checks">{x.dept !== "support" && <i className={ncrs ? "failed" : "passed"}>{ncrs} {tr("open findings")}</i>}{rep > 0 && <i className="failed">{rep} {tr("repeated")}</i>}</span>
            </button>
          )
        })}
      </div>
      {c && (
        <Panel title={c.name} eyebrow={`${tr("Contractor")} · ${c.contract}`} onClose={() => setOpenId(null)} wide>
          <KV rows={[["Scope", c.scope], ["Department", deptLabel[c.dept]]]} />
          <h3>{tr("Obligations")}</h3>
          <ul className="ctr-list">{c.obligations.map((o) => <li key={o}>{o}</li>)}</ul>
          <h3>{tr("Monthly scorecard")} · {month}</h3>
          <div className="forms-table-wrap"><table className="hs-table compact">
            <thead><tr><th>KPI</th><th>{tr("Value")}</th><th>{tr("Basis")}</th><th>{tr("Target")}</th></tr></thead>
            <tbody>{scorecard(c, month, engine, forms.records).map((k) => <tr key={k.kpi}><td><strong>{k.kpi}</strong></td><td><b>{k.value}</b></td><td>{k.basis}</td><td><b className="ct-pending">{tr("Pending KFMC")}</b></td></tr>)}</tbody>
          </table></div>
          {c.dept !== "support" && (
            <>
              <h3>{tr("Findings")} · {tr("open")}</h3>
              {engine.ncrs.filter((n) => n.dept === c.dept && ncrOpen(n)).slice(0, 20).map((n) => <button key={n.id} className="eng-linkrow" onClick={() => openRecord({ type: "ncr", id: n.id })}><Icon name="alert" size={15} /><span><strong>{n.ref} · {n.severity}</strong><small>{n.description}</small></span><b className={`m-pill ${tone(n.status)}`}>{tr(n.status)}</b></button>)}
              <h3>{tr("Repeated failures")} · {tr("last 30 days")}</h3>
              {repeated(engine, c.dept).map((g, i) => <div key={i} className="eng-linkrow"><Icon name="activity" size={15} /><span><strong>{g.length}× {g[0].source.row || g[0].description}</strong><small>{g[0].source.label} · {g[0].location} · {g.map((n) => n.ref).join(", ")}</small></span></div>)}
              {!repeated(engine, c.dept).length && <p className="ops-muted">{tr("No repeated findings.")}</p>}
            </>
          )}
        </Panel>
      )}
      {void ctx}
    </div>
  )
}

/* ───────────── Compliance & Audits ───────────── */
export function ComplianceView(ctx: Ctx) {
  const [forms] = useForms()
  const engine = useEngine()
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7))
  const [dept, setDept] = useState<"food" | "housekeeping">(ctx.dept === "housekeeping" ? "housekeeping" : "food")
  const [drill, setDrill] = useState<{ title: string; rows: Row[] } | null>(null)
  const recs = forms.records.filter((r) => templateOf(r)?.dept === dept && (r.header.date || r.createdAt).startsWith(month))
  const templates = allTemplates().filter((t) => t.dept === dept)
  const row = (r: FormRecord): Row => ({ text: `${r.ref} · ${Object.values(r.header).filter(Boolean).slice(0, 3).join(" · ")}`, sub: `${r.createdBy} · ${when(r.createdAt)}`, status: r.status, bad: issuesOf(templateOf(r)!, r).length > 0, open: () => openRecord({ type: "form", id: r.id }) })
  const ncrs = engine.ncrs.filter((n) => n.dept === dept && n.createdAt.startsWith(month))
  const verifiedTasks = engine.tasks.filter((t) => t.dept === dept && t.createdAt.startsWith(month))
  return (
    <div className="hs-dash">
      <div className="forms-toolbar">
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label={tr("Month")} />
        {ctx.dept === "support" && (
          <Select value={dept} onChange={(e) => setDept(e.target.value as "food")} aria-label={tr("Department")}>
            <option value="food">{deptLabel.food}</option><option value="housekeeping">{deptLabel.housekeeping}</option>
          </Select>
        )}
        <span className="ops-muted">{tr("Audit pack for the month: every official form, its records and their sign-off state.")}</span>
      </div>
      <div className="ops-metrics">
        {[
          ["Records filed", recs.filter((r) => r.status !== "Draft").length, `${recs.filter((r) => r.status === "Approved").length} fully approved`, recs.filter((r) => r.status !== "Draft")],
          ["Awaiting signature", recs.filter((r) => r.status === "In review").length, "Sign-off chain not complete", recs.filter((r) => r.status === "In review")],
          ["Returned", recs.filter((r) => r.status === "Returned" || r.versions?.length).length, "Corrected and resubmitted, versions kept", recs.filter((r) => r.status === "Returned" || r.versions?.length)],
          ["With out-of-limit values", recs.filter((r) => issuesOf(templateOf(r)!, r).length).length, `${ncrs.length} NCRs · ${ncrs.filter(ncrOpen).length} open`, recs.filter((r) => issuesOf(templateOf(r)!, r).length)],
        ].map(([l, v, n, list]) => (
          <button key={String(l)} className="ops-panel" onClick={() => setDrill({ title: String(l), rows: (list as FormRecord[]).map(row) })}>
            <small>{tr(String(l))}</small><strong>{String(v)}</strong><b>{String(n)}</b>
          </button>
        ))}
      </div>
      <article className="ops-panel">
        <div className="forms-table-wrap"><table className="hs-table">
          <thead><tr><th>{tr("Form")}</th><th>{tr("Frequency")}</th><th>{tr("Records")}</th><th>{tr("Approved")}</th><th>{tr("In review")}</th><th>{tr("Returned")}</th><th>{tr("Out of limit")}</th><th>{tr("Audit trail")}</th></tr></thead>
          <tbody>
            {templates.map((t) => {
              const list = recs.filter((r) => r.templateId === t.id && r.status !== "Draft")
              if (!list.length && t.frequency === "Per event") return null
              const bad = list.filter((r) => issuesOf(t, r).length)
              return (
                <tr className="clickable" key={t.id} onClick={() => setDrill({ title: `${t.code} · ${t.title}`, rows: list.map(row) })}>
                  <td><strong>{t.code}</strong><small>{t.title}</small></td>
                  <td>{t.frequency}</td>
                  <td>{list.length || <b className="m-pill bad">{tr("None")}</b>}</td>
                  <td>{list.filter((r) => r.status === "Approved").length}</td>
                  <td>{list.filter((r) => r.status === "In review").length}</td>
                  <td>{list.filter((r) => r.status === "Returned" || r.versions?.length).length}</td>
                  <td>{bad.length ? <b className="m-pill bad">{bad.length}</b> : "—"}</td>
                  <td><small>{engine.audit.filter((a) => list.some((r) => r.id === a.recordId)).length} {tr("entries")}</small></td>
                </tr>
              )
            })}
          </tbody>
        </table></div>
        <p className="ops-muted">{tr("Tasks this month")}: {verifiedTasks.length} · {verifiedTasks.filter(taskClosed).length} {tr("closed")}. {tr("Retention and electronic-signature policy")}: <b className="ct-pending">{tr("Pending KFMC confirmation")}</b></p>
      </article>
      {drill && <Drill title={drill.title} rows={drill.rows} onClose={() => setDrill(null)} />}
    </div>
  )
}
export { Drill, type Row }
export const noData = Empty
