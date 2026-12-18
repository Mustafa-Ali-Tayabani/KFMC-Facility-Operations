import UITabs from "./ui/Tabs"
/**
 * Shared screens used by every department (package 1): My Tasks, My Approvals, Corrective
 * Actions (NCR register), Service Desk (service requests and work orders), Audit Log, the
 * notification bell and the record page that shows a record with everything linked to it.
 */
import { slaOf, toneOf } from "./ui/status"
import { KpiCard, NeedsYouNow, PendingBadge, RowMenu, StatusBadge, needsTotal, needsOverdue, type Need } from "./ui"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import Icon from "./Icon"
import Select from "./Select"
import { accountFor, accounts, rememberOpen } from "./departments"
import { allTemplates, canFill, canSign, loadForms, signOverdue, templateOf, type FormRecord } from "./forms-data"
import { slaOf as housingSla } from "./housing-rules"
import { duration, todaySlots, useForms } from "./FormsModule"
import { actsOn, loadHousing, stagesFor } from "./housing-data"
import { HK_CHAIN, loadApprovals, loadHk, requestApproval } from "./ss-data"
import { deskExtra, setDeskExtra, writeBack } from "./ss-ops"
import { ssConfig } from "./ss-config"
import { myInbox, SSApprovalsInbox } from "./SupportViews"
import { extractChain, loadExtract } from "./MonthlyExtract"
import { compressImage } from "./operations-data"
import { releasedToday, syncPlanTasks } from "./catering-forms"
import { routeInfo } from "./routing"
import { syncRoomTasks, UV_TECH } from "./rooms-data"
import {
  type OpenTarget,
  OPEN_EVENT,
  deskOwner,
  SYSTEM,
  deptLabel,
  ensureRequest,
  ensureTask,
  externalProviders,
  isOverdue,
  markRead,
  ncrOpen,
  ncrReadyBlocker,
  notesFor,
  notify,
  openRecord,
  patchNcr,
  patchRequest,
  setTaskStatus,
  srOpen,
  takeOpen,
  taskBlocker,
  taskDone,
  technicians,
  updateEngine,
  useEngine,
  type Actor,
  type EngineDb,
  type EngineDept,
  type Ncr,
  type RecordType,
  type ServiceRequest,
  type Task,
} from "./engine"
import { t as tr } from "./i18n"

export type Ctx = {
  role: string
  person: string
  dept: EngineDept
  mobile?: boolean
  onToast: (m: string) => void
  /** Switch to another screen of the current workspace. */
  onNavigate: (module: string) => void
  /** Demo: sign in as the account that must act next. */
  onSwitchRole?: (role: string) => void
}

/* ───────────── Small helpers ───────────── */
export const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
const personOf = (role?: string) => (role ? accountFor(role)?.person || role : "—")
export function dueText(due: string, done: boolean) {
  if (!due) return "—"
  const min = Math.round((new Date(due).getTime() - Date.now()) / 60000)
  if (done) return when(due)
  return min < 0 ? `${duration(-min)} overdue` : `due in ${duration(min)}`
}
/** Work-order tone: a closed job is done (ok); everything else follows the app-wide status map. */
export const tone = (status: string, overdue = false) => toneOf(status, overdue)
/** Parses "≤ 5°C", "≥ 75°C", "60–65°C" and tells whether a value is inside. */
export function withinLimit(limit: string | undefined, raw: string): boolean {
  const n = Number(raw.replace(",", "."))
  if (!Number.isFinite(n) || !limit) return false
  const range = limit.match(/(-?[\d.]+)–(-?[\d.]+)/)
  if (range) return n >= Number(range[1]) && n <= Number(range[2])
  const max = limit.match(/≤\s*(-?[\d.]+)/)
  if (max) return n <= Number(max[1])
  const min = limit.match(/≥\s*(-?[\d.]+)/)
  if (min) return n >= Number(min[1])
  return false
}
const formOf = (id: string): FormRecord | undefined => loadForms().records.find((r) => r.id === id)

export function Panel({ title, eyebrow, onClose, children, wide }: { title: string; eyebrow?: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    document.addEventListener("keydown", key)
    return () => document.removeEventListener("keydown", key)
  }, [onClose])
  return (
    <div className="ops-modal-backdrop" onClick={onClose}>
      <section className={`ops-modal hs-panel eng-panel ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            {eyebrow && <span className="eyebrow">{eyebrow}</span>}
            <h2>{title}</h2>
          </div>
          <button onClick={onClose} aria-label="Close">×</button>
        </header>
        {children}
      </section>
    </div>
  )
}
/** KPI tile that filters the list below it: the theme KpiCard (polish A2), blue ring when it is the active filter. */
export function Metric({ label, value, note, icon, active, onClick }: { label: string; value: number; note: string; icon: "alert" | "clock" | "check" | "shield" | "tasks" | "wrench" | "inbox" | "box" | "people" | "trend" | "report" | "clipboard" | "activity"; active?: boolean; onClick: () => void }) {
  const tile = icon === "alert" || icon === "clock" ? (value ? "red" : "grey") : icon === "check" ? "green" : icon === "shield" ? "gold" : "blue"
  return <KpiCard label={label} value={value} note={note} icon={icon} tile={tile} selected={!!active} onClick={onClick} />
}
/** Empty state: neutral icon (never a ✓, which reads as "done"), one title, one line, optional action inside it. */
export function Empty({ title, text, icon = "inbox", action }: { title: string; text: string; icon?: "inbox" | "calendar" | "search" | "box" | "clipboard" | "check"; action?: React.ReactNode }) {
  return (
    <div className="forms-empty">
      <Icon name={icon} size={22} />
      <strong>{title}</strong>
      <p>{text}</p>
      {action}
    </div>
  )
}
function PhotoInput({ onPhoto }: { onPhoto: (data: string) => void }) {
  return (
    <label className="eng-photo">
      <Icon name="camera" size={15} /> {tr("Add photo")}
      <input type="file" accept="image/*" capture="environment" onChange={async (e) => { const f = e.target.files?.[0]; if (f) onPhoto(await compressImage(f)) }} />
    </label>
  )
}
/** Opens a record from anywhere: the shell switches screen, the screen opens the record. */
const open = (type: RecordType, id: string) => openRecord({ type, id })
/** Listens for "open this record" requests addressed to this screen. */
export function useOpenTarget(types: RecordType[], onOpen: (id: string) => void) {
  useEffect(() => {
    const consume = () => {
      const t = takeOpen(types)
      if (t) onOpen(t.id)
    }
    consume()
    window.addEventListener(OPEN_EVENT, consume)
    return () => window.removeEventListener(OPEN_EVENT, consume)
  }, [])
}

/* ───────────── My Tasks ───────────── */
/** Today's due form slots for this role become tasks in the shared store (once — idempotent by key). */
export function useScheduledTasks(role: string, dept: EngineDept) {
  const [forms] = useForms()
  useEffect(() => {
    // Forms covered by today's released catering plan get their tasks from the plan, not the schedule.
    const planned = new Set(releasedToday(new Date().toISOString().slice(0, 10))?.plannedForms || [])
    const fillable = allTemplates().filter((t) => canFill(t, role) && !planned.has(t.id))
    if (!fillable.length) return
    const day = new Date().toISOString().slice(0, 10)
    const slots = todaySlots(forms, fillable)
    const before = JSON.stringify(slots.map((s) => [s.t.id, s.time, s.state, s.rec?.id, s.rec?.status]))
    updateEngine((db) => {
      let next = db
      slots.forEach((slot) => {
        const key = `sched:${slot.t.id}:${day}:${slot.time}:${JSON.stringify(slot.header)}`
        const [h, m] = slot.time.split(":").map(Number)
        const due = new Date(new Date().setHours(h, m, 0, 0)).toISOString()
        let task: Task
        ;[task, next] = ensureTask(next, { key, title: `${slot.t.title}${slot.label ? ` · ${slot.label}` : ""}`, dept: slot.t.dept, location: Object.entries(slot.header).filter(([k]) => !["shift", "meal", "date", "pattern"].includes(k)).map(([, v]) => v).join(" · ") || (slot.t.dept === "food" ? "Main Kitchen" : "—"), source: { kind: "schedule", id: `sched:${slot.t.id}:${day}`, ref: slot.t.code, label: `Daily schedule · ${slot.t.frequency}` }, formId: slot.t.id, formHeader: slot.header, role, due, priority: slot.t.category === "CCP records" ? "High" : "Normal", status: "Assigned" }, SYSTEM, true)
        const status = slot.state === "Submitted" ? (slot.rec?.status === "Approved" ? "Verified" : "Completed") : slot.state === "Draft" || slot.state === "Returned" || slot.rec?.status === "Draft" ? "In Progress" : "Assigned"
        if (task.status !== status || task.recordId !== slot.rec?.id) {
          next = { ...next, tasks: next.tasks.map((x) => (x.id === task.id ? { ...x, recordId: slot.rec?.id } : x)) }
          next = setTaskStatus(next, task.id, status, SYSTEM, slot.rec ? `${slot.rec.ref} ${slot.rec.status}` : "")
        }
      })
      return next
    })
    void before
    syncPlanTasks(forms.records)
    syncRoomTasks(forms.records)
  }, [forms, role, dept])
}

export function MyTasksView(ctx: Ctx) {
  const { role, person } = ctx
  useScheduledTasks(role, ctx.dept)
  const db = useEngine()
  const [view, setView] = useState<"open" | "overdue" | "done">("open")
  const [openId, setOpenId] = useState<string | null>(null)
  useOpenTarget(["task"], setOpenId)
  const mine = db.tasks.filter((t) => t.role === role && (!t.assignee || t.assignee === person))
  const myNcrs = db.ncrs.filter((n) => ncrOpen(n) && n.status !== "Pending Verification" && (n.assignee ? n.assignee === role : n.ownerRole === role))
  const myOrders = db.requests.filter((r) => ["New", "Assigned", "In Progress", "Reopened"].includes(r.status) && (r.assignee ? r.assignee === role || (r.external && r.ownerRole === role) : r.ownerRole === role))
  const overdue = (t: Task) => isOverdue(t.due, taskDone(t.status))
  const list = mine
    .filter((t) => (view === "done" ? taskDone(t.status) : view === "overdue" ? overdue(t) : !taskDone(t.status)))
    .sort((a, b) => a.due.localeCompare(b.due))
  const openCount = mine.filter((t) => !taskDone(t.status)).length
  return (
    <div className="hs-dash">
      <div className="ui-kpis">
        <Metric label={tr("Open tasks")} value={openCount} note={tr("Scheduled forms, corrections and follow-ups")} icon="tasks" active={view === "open"} onClick={() => setView("open")} />
        <Metric label={tr("Overdue")} value={mine.filter(overdue).length} note={tr("Past the due time")} icon="clock" active={view === "overdue"} onClick={() => setView("overdue")} />
        <Metric label={tr("Corrective actions")} value={myNcrs.length} note={tr("NCRs you must correct")} icon="alert" onClick={() => ctx.onNavigate("Corrective Actions")} />
        <Metric label={tr("Work orders")} value={myOrders.length} note={tr("Requests assigned to you")} icon="wrench" onClick={() => ctx.onNavigate("Service Desk")} />
      </div>
      <article className="ops-panel">
        <div className="eng-head">
          <h2>{view === "done" ? tr("Completed tasks") : view === "overdue" ? tr("Overdue tasks") : tr("My open tasks")}</h2>
          <div className="forms-filter">
            {(["open", "overdue", "done"] as const).map((v) => <button key={v} className={view === v ? "active" : ""} onClick={() => setView(v)}>{v === "open" ? tr("Open") : v === "overdue" ? tr("Overdue") : tr("Done")}</button>)}
          </div>
        </div>
        <TaskTable db={db} tasks={list} onOpen={setOpenId} />
        {!list.length && <Empty title={tr("No tasks here")} text={tr("Tasks are created by the daily form schedule, returned forms, findings and events.")} />}
      </article>
      {(myNcrs.length > 0 || myOrders.length > 0) && (
        <article className="ops-panel">
          <h2>{tr("Corrective actions and work orders for you")}</h2>
          <div className="forms-table-wrap"><table className="hs-table">
            <tbody>
              {myNcrs.map((n) => (
                <tr className="clickable" key={n.id} onClick={() => open("ncr", n.id)}>
                  <td><strong>{n.ref}</strong><small>{n.severity} · {n.category}</small></td>
                  <td>{n.description}<small>{n.location}</small></td>
                  <td><b className={`m-pill ${tone(n.status, isOverdue(n.due, false))}`}>{n.status}</b><small>{dueText(n.due, false)}</small></td>
                </tr>
              ))}
              {myOrders.map((r) => (
                <tr className="clickable" key={r.id} onClick={() => open("request", r.id)}>
                  <td><strong>{r.ref}</strong><small>{r.kind} · {r.priority}</small></td>
                  <td>{r.title}<small>{r.location}</small></td>
                  <td><b className={`m-pill ${tone(r.status, isOverdue(r.slaDue, false))}`}>{r.status}</b><small>{dueText(r.slaDue, false)}</small></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </article>
      )}
      {openId && <RecordPanel type="task" id={openId} ctx={ctx} onClose={() => setOpenId(null)} />}
    </div>
  )
}

function TaskTable({ db, tasks, onOpen }: { db: EngineDb; tasks: Task[]; onOpen: (id: string) => void }) {
  if (!tasks.length) return null
  return (
    <div className="forms-table-wrap">
      <table className="hs-table">
        <thead>
          <tr><th>{tr("Task")}</th><th>{tr("Location")}</th><th>{tr("Source")}</th><th>{tr("Due")}</th><th>{tr("Status")}</th></tr>
        </thead>
        <tbody>
          {tasks.map((t) => {
            const late = isOverdue(t.due, taskDone(t.status))
            const blocked = taskBlocker(db, t)
            return (
              <tr className="clickable" key={t.id} onClick={() => onOpen(t.id)}>
                <td><strong>{t.title}</strong><small>{t.ref} · {t.priority}{blocked ? ` · ${blocked}` : ""}</small></td>
                <td>{t.location}</td>
                <td>{t.source.ref}<small>{t.source.label || t.source.kind}</small></td>
                <td className={late ? "eng-late" : ""}>{dueText(t.due, taskDone(t.status))}</td>
                <td><b className={`m-pill ${tone(t.status, late)}`}>{late ? tr("Overdue") : t.status}</b></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/* ───────────── My Approvals ───────────── */
/** Sign-off labels name the past act ("Approved by"); the approver's step names the action to take. */
const ACT: Record<string, string> = { "Approved by": "Approve", "Checked by": "Check", "Reviewed by": "Review", "Verified by": "Verify", "Noted by": "Note", "Inspected by": "Inspect", "Evaluated by": "Evaluate", "Calibrated by": "Calibrate", "Issued by": "Issue", "Initiated by": "Initiate", "Treated by": "Treat", "Remarks by": "Add remarks" }
const act = (label: string) => tr(ACT[label] || label)
/** `step` and `by` are the two lines of the "Your step" cell; `overdue` is set only where the record has a sign-off time limit. */
type Approval = { key: string; type: string; ref: string; title: string; detail: string; step?: string; by?: string; since: string; overdue?: boolean; flagged?: boolean; onOpen: () => void }
/** Everything waiting for this role's decision, across departments. */
export function collectApprovals(db: EngineDb, records: FormRecord[], role: string, onNavigate: (m: string) => void): Approval[] {
  const out: Approval[] = []
  records.forEach((r) => {
    const t = templateOf(r)
    if (!t || !canSign(t, r, role)) return
    const last = r.signatures[r.signatures.length - 1]
    out.push({ key: r.id, type: tr("Form record"), ref: r.ref, title: `${t.code} · ${t.title}`, detail: `${t.chain[r.step].label} · step ${r.step + 1} of ${t.chain.length} · filled by ${r.createdBy}`, step: `${act(t.chain[r.step].label)} · ${tr("step {n} of {m}", { n: r.step + 1, m: t.chain.length })}`, by: `${tr("Submitted by")} ${r.createdBy}`, overdue: signOverdue(t, r), since: last?.at || r.createdAt, flagged: db.ncrs.some((n) => n.correlation === r.id && ncrOpen(n)), onOpen: () => openRecord({ type: "form", id: r.id }) })
  })
  if (role !== "Resident")
    loadHousing().requests.filter((q) => actsOn(q, role)).forEach((q) => {
      const stages = stagesFor(q.kind)
      const stage = stages[q.stage]
      out.push({ key: q.id, type: tr("Housing request"), ref: q.ref, title: `${q.kind} · ${stage.form}`, detail: stage.label, step: `${act(stage.label)} · ${tr("step {n} of {m}", { n: q.stage + 1, m: stages.length })}`, by: `${tr("Submitted by")} ${q.createdBy}`, overdue: (housingSla(loadHousing(), q)?.overdue || 0) > 0, since: q.log[q.log.length - 1]?.at || q.createdAt, onOpen: () => { rememberOpen("request", q.id, "Requests"); onNavigate("Requests") } })
    })
  ;[0, 1, 2].forEach((back) => {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - back)
    const m = d.toISOString().slice(0, 7)
    const hk = loadHk(m)
    if (hk.status !== "Approved" && hk.signatures.length && HK_CHAIN[hk.step]?.roles.includes(role)) out.push({ key: `hk-${m}`, type: tr("Housekeeping extract"), ref: `HK extract ${m}`, title: tr("Zahran monthly extract"), detail: HK_CHAIN[hk.step].label, step: `${act(HK_CHAIN[hk.step].label)} · ${tr("step {n} of {m}", { n: hk.step + 1, m: HK_CHAIN.length })}`, by: `${tr("Submitted by")} ${hk.signatures[0]?.name || "—"}`, since: hk.signatures[hk.signatures.length - 1].at, onOpen: () => onNavigate(role === "Housekeeping Section Head" ? "Contract Extract" : "HK Extract") })
  })
  const month = new Date().toISOString().slice(0, 7)
  const ex = loadExtract(month)
  if (ex.status !== "Approved" && extractChain[ex.step]?.roles.includes(role))
    out.push({ key: `extract-${month}`, type: tr("Monthly certification"), ref: `Extract ${month}`, title: tr("Monthly catering extract"), detail: extractChain[ex.step].label, step: `${act(extractChain[ex.step].label)} · ${tr("step {n} of {m}", { n: ex.step + 1, m: extractChain.length })}`, by: ex.signatures[0] ? `${tr("Submitted by")} ${ex.signatures[0].name}` : undefined, since: ex.signatures[ex.signatures.length - 1]?.at || `${month}-01T00:00:00Z`, onOpen: () => onNavigate("Extract") })
  db.tasks.filter((t) => t.status === "Completed" && t.verifierRole === role).forEach((t) =>
    out.push({ key: t.id, type: tr("Finding check"), ref: t.ref, title: t.title, detail: `${tr("Done by")} ${t.done?.by || t.role} · ${t.done?.note || ""}`, since: t.done?.at || t.createdAt, onOpen: () => open("task", t.id) }),
  )
  db.ncrs.filter((n) => n.status === "Pending Verification" && n.verifierRoles.includes(role)).forEach((n) =>
    out.push({ key: n.id, type: tr("NCR verification"), ref: n.ref, title: n.description, detail: `${n.severity} · ${n.repeats.length} repeat measurement${n.repeats.length === 1 ? "" : "s"} · owner ${n.ownerRole}`, since: n.createdAt, flagged: n.severity === "Critical", onOpen: () => open("ncr", n.id) }),
  )
  db.requests.forEach((r) => {
    if (r.status === "Completed" && r.ownerRole === role) out.push({ key: r.id, type: tr("Work verification"), ref: r.ref, title: r.title, detail: `${tr("Completed by")} ${r.external || personOf(r.assignee)} · ${tr("verify the work")}`, since: r.completion?.at || r.createdAt, onOpen: () => open("request", r.id) })
    if (r.status === "Verified" && r.requesterRole === role) out.push({ key: r.id, type: tr("Requester confirmation"), ref: r.ref, title: r.title, detail: tr("Support verified the work · confirm and close"), since: r.completion?.at || r.createdAt, onOpen: () => open("request", r.id) })
  })
  return out.sort((a, b) => a.since.localeCompare(b.since))
}
/** Roles that receive tasks (fill forms, own corrective actions, do service work). */
export function hasTasks(role: string) {
  // Housing has no desk or form tasks yet (package 6), so its roles are left out until it does.
  const desks = (["support", "housekeeping", "food"] as EngineDept[]).flatMap((d) => [deskOwner[d], ...technicians[d]])
  // Roles that receive plan tasks (package 2) or routed inspection findings (package 4).
  const taskRoles = [UV_TECH, "Team Leader", "Supervisor", "Food Safety Specialist", "Nutrition Supervisor", "Food Safety Officer", "Head Chef", "Diet Technician", ...Object.values(routeInfo).map((r) => r.role)]
  return allTemplates().some((t) => canFill(t, role)) || taskRoles.includes(role) || desks.includes(role)
}
/** Roles that sign, verify or certify something. */
export function hasApprovals(role: string) {
  return (
    allTemplates().some((t) => t.chain.slice(1).some((s) => s.roles.includes(role))) ||
    extractChain.some((s) => s.roles.includes(role)) ||
    ["Food Safety Section", "Housekeeping Section Head", "Nutrition Supervisor", "KFMC Head of F&N Section", "Support Services Accountant", "Support Services Director", "Executive Director of Operations"].includes(role) ||
    Object.values(deskOwner).includes(role) ||
    (["Accommodation", "Relocation", "Evacuation"] as const).some((k) => stagesFor(k).slice(1).some((st) => st.roles.includes(role) && role !== "Resident"))
  )
}
/** "2 days" with an SLA colour: red when past the record's time limit, neutral when it has none. Full date in the tooltip. */
function WaitingSince({ since, overdue }: { since: string; overdue?: boolean }) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(since).getTime()) / 60000))
  const text = mins < 60 ? tr("{n} min", { n: Math.max(1, mins) }) : mins < 1440 ? tr("{n} h", { n: Math.round(mins / 60) }) : tr(Math.round(mins / 1440) === 1 ? "{n} day" : "{n} days", { n: Math.round(mins / 1440) })
  return <span className={`ui-sla ${overdue ? "bad" : overdue === false ? "info" : "mute"}`} title={new Date(since).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}><Icon name="clock" size={14} />{text}{overdue ? ` · ${tr("overdue")}` : ""}</span>
}
export function MyApprovalsView(ctx: Ctx) {
  const { role } = ctx
  const db = useEngine()
  const [forms] = useForms()
  const items: Approval[] = useMemo(() => collectApprovals(db, forms.records, role, ctx.onNavigate), [db, forms, role])
  // Checkers without a My Tasks screen open the tasks they verify here.
  const [taskId, setTaskId] = useState<string | null>(null)
  useOpenTarget(["task"], setTaskId)
  const types = [...new Set(items.map((i) => i.type))]
  const [type, setType] = useState("All")
  const shown = items.filter((i) => type === "All" || i.type === type)
  return (
    <div className="hs-dash">
      {/* Support Services approvals that reach department heads (penalty waivers, high-value maintenance). */}
      <SSApprovalsInbox ctx={ctx} embedded />
      <div className="forms-filter">
        {["All", ...types].map((x) => <button key={x} className={type === x ? "active" : ""} onClick={() => setType(x)}>{x === "All" ? tr("All") : x} · {x === "All" ? items.length : items.filter((i) => i.type === x).length}</button>)}
      </div>
      <article className="ops-panel">
        <h2>{tr("Waiting for your decision")}</h2>
        {shown.length > 0 && (
          <div className="forms-table-wrap"><table className="hs-table">
            <thead><tr><th>{tr("Type")}</th><th>{tr("Record")}</th><th>{tr("Your step")}</th><th>{tr("Waiting since")}</th><th className="ui-action-cell"><span className="ui-visually-hidden">{tr("Actions")}</span></th></tr></thead>
            <tbody>
              {shown.map((i) => (
                <tr className="clickable" key={i.type + i.key} onClick={i.onOpen}>
                  <td>{i.type}</td>
                  <td><strong>{i.ref}</strong><small>{i.title}</small></td>
                  <td className="ui-step-cell"><strong>{i.step || i.detail}</strong>{i.by && <small>{i.by}</small>}{i.flagged && <small className="eng-flag">{tr("Has open findings — review before signing")}</small>}</td>
                  <td><WaitingSince since={i.since} overdue={i.overdue} /></td>
                  <td className="ui-action-cell"><button type="button" className="ui-btn secondary compact" onClick={(e) => { e.stopPropagation(); i.onOpen() }}>{tr("Review")}</button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        {!shown.length && <Empty title={tr("Nothing waiting for you")} text={tr("Form sign-offs, housing stages, certifications, NCR verifications and work verifications for your role appear here.")} />}
      </article>
      {taskId && <RecordPanel type="task" id={taskId} ctx={ctx} onClose={() => setTaskId(null)} />}
    </div>
  )
}

/* ───────────── Corrective Actions (NCR register) ───────────── */
export function CorrectiveActionsView(ctx: Ctx) {
  const db = useEngine()
  const [filter, setFilter] = useState<"open" | "overdue" | "verify" | "closed" | "all">("open")
  const [sev, setSev] = useState("All")
  const [dept, setDept] = useState(ctx.dept === "support" ? "All" : ctx.dept)
  const [query, setQuery] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  useOpenTarget(["ncr"], setOpenId)
  const scope = db.ncrs.filter((n) => dept === "All" || n.dept === dept)
  const overdue = (n: Ncr) => ncrOpen(n) && isOverdue(n.due, false)
  const list = scope
    .filter((n) => (filter === "open" ? ncrOpen(n) : filter === "overdue" ? overdue(n) : filter === "verify" ? n.status === "Pending Verification" : filter === "closed" ? !ncrOpen(n) : true))
    .filter((n) => sev === "All" || n.severity === sev)
    .filter((n) => `${n.ref} ${n.description} ${n.location} ${n.source.ref}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => Number(ncrOpen(b)) - Number(ncrOpen(a)) || b.createdAt.localeCompare(a.createdAt))
  return (
    <div className="hs-dash">
      <div className="ui-kpis">
        <Metric label={tr("Open NCRs")} value={scope.filter(ncrOpen).length} note={tr("{n} critical", { n: scope.filter((n) => ncrOpen(n) && n.severity === "Critical").length })} icon="alert" active={filter === "open"} onClick={() => setFilter("open")} />
        <Metric label={tr("Overdue")} value={scope.filter(overdue).length} note={tr("Past the correction time")} icon="clock" active={filter === "overdue"} onClick={() => setFilter("overdue")} />
        <Metric label={tr("Pending verification")} value={scope.filter((n) => n.status === "Pending Verification").length} note={tr("Waiting for the KFMC verifier")} icon="shield" active={filter === "verify"} onClick={() => setFilter("verify")} />
        <Metric label={tr("Closed")} value={scope.filter((n) => !ncrOpen(n)).length} note={tr("Verified and closed")} icon="check" active={filter === "closed"} onClick={() => setFilter("closed")} />
      </div>
      <div className="forms-toolbar">
        <span className="forms-search"><Icon name="search" size={15} /><input placeholder={tr("Search NCR, form, location…")} value={query} onChange={(e) => setQuery(e.target.value)} /></span>
        <Select value={sev} onChange={(e) => setSev(e.target.value)} aria-label="Severity">
          {["All", "Critical", "Major", "Minor"].map((x) => <option key={x} value={x}>{x === "All" ? tr("All severities") : x}</option>)}
        </Select>
        {ctx.dept === "support" && (
          <Select value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Department">
            <option value="All">{tr("All departments")}</option>
            {(["food", "housekeeping", "housing"] as EngineDept[]).map((d) => <option key={d} value={d}>{deptLabel[d]}</option>)}
          </Select>
        )}
        <Select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Status">
          <option value="open">{tr("Open")}</option><option value="overdue">{tr("Overdue")}</option><option value="verify">{tr("Pending verification")}</option><option value="closed">{tr("Closed")}</option><option value="all">{tr("All")}</option>
        </Select>
        <span className="ops-muted">{tr("Severity scale and correction times")} <PendingBadge what={tr("Severity scale and correction times")} /></span>
      </div>
      <article className="ops-panel">
        {list.length > 0 && (
          <div className="forms-table-wrap"><table className="hs-table">
            <thead><tr><th>NCR</th><th>{tr("Finding")}</th><th>{tr("Source")}</th><th>{tr("Owner")}</th><th>{tr("Due")}</th><th>{tr("Status")}</th></tr></thead>
            <tbody>
              {list.map((n) => (
                <tr className="clickable" key={n.id} onClick={() => setOpenId(n.id)}>
                  <td><strong>{n.ref}</strong><small className={`eng-sev ${n.severity}`}>{n.severity}</small></td>
                  <td>{n.description}<small>{n.location}</small></td>
                  <td>{n.source.ref}<small>{n.source.label}</small></td>
                  <td>{n.assignee || n.ownerRole}<small>{personOf(n.assignee || n.ownerRole)}</small></td>
                  <td className={overdue(n) ? "eng-late" : ""}>{dueText(n.due, !ncrOpen(n))}</td>
                  <td><b className={`m-pill ${tone(n.status, overdue(n))}`}>{n.status}</b></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        {!list.length && <Empty title={tr("No NCRs match")} text={tr("NCRs are raised automatically when a form reading is out of limit or a required step is not done.")} />}
      </article>
      {openId && <RecordPanel type="ncr" id={openId} ctx={ctx} onClose={() => setOpenId(null)} />}
    </div>
  )
}

/* ───────────── Service Desk ───────────── */
const categories: Record<EngineDept, string[]> = {
  support: ["Equipment repair", "Building maintenance", "Furniture", "Pest control", "Logistics", "IT / telephony"],
  housekeeping: ["Spill response", "On-demand cleaning", "Restocking", "Waste collection"],
  food: ["Meal issue", "Tray collection", "Pantry"],
  housing: ["Unit maintenance", "Furniture"],
}
export function ServiceDeskView(ctx: Ctx) {
  const db = useEngine()
  const [scope, setScope] = useState<"received" | "raised" | "all">(ctx.dept === "support" ? "received" : "raised")
  const [status, setStatus] = useState("Open")
  const [openId, setOpenId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  useOpenTarget(["request"], setOpenId)
  const receiver = db.requests.some((r) => r.toDept === ctx.dept) || ctx.dept === "support" || ctx.dept === "housekeeping"
  const base = db.requests.filter((r) => (scope === "received" ? r.toDept === ctx.dept : scope === "raised" ? r.fromDept === ctx.dept : true)).filter((r) => ctx.role !== "Resident" || r.requester === ctx.person)
  const list = base
    .filter((r) => (status === "Open" ? srOpen(r) : status === "All" ? true : r.status === status))
    .sort((a, b) => Number(srOpen(b)) - Number(srOpen(a)) || b.createdAt.localeCompare(a.createdAt))
  const breached = (r: ServiceRequest) => ["New", "Assigned", "In Progress", "Reopened"].includes(r.status) && isOverdue(r.slaDue, false)
  return (
    <div className="hs-dash">
      <div className="ui-kpis">
        <Metric label={tr("Open")} value={base.filter(srOpen).length} note={tr("Not yet closed")} icon="inbox" active={status === "Open"} onClick={() => setStatus("Open")} />
        <Metric label={tr("SLA breached")} value={base.filter(breached).length} note={tr("Past the response target")} icon="clock" onClick={() => setStatus("Open")} />
        <Metric label={tr("Awaiting verification")} value={base.filter((r) => r.status === "Completed").length} note={tr("Work done, not yet verified")} icon="shield" active={status === "Completed"} onClick={() => setStatus("Completed")} />
        <Metric label={tr("Closed")} value={base.filter((r) => r.status === "Closed").length} note={tr("Verified and confirmed")} icon="check" active={status === "Closed"} onClick={() => setStatus("Closed")} />
      </div>
      <div className="forms-toolbar">
        <div className="forms-filter">
          {receiver && <button className={scope === "received" ? "active" : ""} onClick={() => setScope("received")}>{tr("Received by")} {deptLabel[ctx.dept]}</button>}
          <button className={scope === "raised" ? "active" : ""} onClick={() => setScope("raised")}>{tr("Raised by")} {deptLabel[ctx.dept]}</button>
          {ctx.dept === "support" && <button className={scope === "all" ? "active" : ""} onClick={() => setScope("all")}>{tr("All departments")}</button>}
        </div>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          {["Open", "New", "Assigned", "In Progress", "Completed", "Verified", "Closed", "Reopened", "All"].map((s) => <option key={s} value={s}>{tr(s)}</option>)}
        </Select>
        <span className="ops-muted">{tr("Response targets")} <PendingBadge what={tr("Response targets")} /></span>
        <button className="ops-primary" onClick={() => setCreating(true)}><Icon name="plus" size={14} /> {tr("New request")}</button>
      </div>
      <article className="ops-panel">
        {list.length > 0 && (
          <div className="forms-table-wrap"><table className="hs-table sd-table">
            <thead><tr><th>{tr("Request")}</th><th>{tr("From → To")}</th><th>{tr("Location")}</th><th>{tr("Assigned to")}</th><th>SLA</th><th>{tr("Status")}</th><th aria-label={tr("Actions")} /></tr></thead>
            <tbody>
              {list.map((r) => {
                const open = ["New", "Assigned", "In Progress", "Reopened"].includes(r.status)
                const sla = slaOf(r.slaDue, !open)
                const act = (r.status === "New" || r.status === "Reopened") && r.ownerRole === ctx.role ? tr("Assign") : r.status === "Assigned" && (r.assignee === ctx.role || (Boolean(r.external) && r.ownerRole === ctx.role)) ? tr("Start") : ""
                return (
                <tr className="clickable" key={r.id} onClick={() => setOpenId(r.id)}>
                  <td><strong>{r.ref} · {r.title}</strong><small>{r.kind} · {r.category} · {r.priority}</small></td>
                  <td className="nowrap">{deptLabel[r.fromDept]} → {deptLabel[r.toDept]}</td>
                  <td><span className="ui-clamp2" title={r.location}>{r.location}</span></td>
                  <td>{r.external ? <>{r.external}<small>{tr("External provider")}</small></> : r.assignee ? <>{personOf(r.assignee)}<small>{r.assignee}</small></> : <span className="ui-badge mute">{tr("Unassigned")}</span>}</td>
                  <td className="nowrap">{open && sla ? <span className={`ui-badge ${sla.tone}`}>{tr(sla.text.replace(/ \d.*$/, ""))} {sla.text.replace(/^\D+/, "")}</span> : <span className="ops-muted">{dueText(r.slaDue, true)}</span>}</td>
                  <td><StatusBadge status={r.status} /></td>
                  <td className="ui-row-actions" onClick={(e) => e.stopPropagation()}>
                    {act && <button className="ops-secondary sm" onClick={() => setOpenId(r.id)}>{act}</button>}
                    <RowMenu items={[{ label: tr("Open"), onClick: () => setOpenId(r.id) }]} />
                  </td>
                </tr>
                )
              })}
            </tbody>
          </table></div>
        )}
        {!list.length && <Empty title={tr("No requests here")} text={tr("Requests are raised by any department, or automatically from failed equipment readings and inspection findings.")} />}
      </article>
      {openId && <RecordPanel type="request" id={openId} ctx={ctx} onClose={() => setOpenId(null)} />}
      {creating && <NewRequest ctx={ctx} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); setOpenId(id) }} />}
    </div>
  )
}

function NewRequest({ ctx, onClose, onCreated }: { ctx: Ctx; onClose: () => void; onCreated: (id: string) => void }) {
  const targets: EngineDept[] = (["support", "housekeeping"] as EngineDept[]).filter((d) => d !== ctx.dept)
  const [to, setTo] = useState<EngineDept>(targets[0])
  const [category, setCategory] = useState(categories[targets[0]][0])
  const [title, setTitle] = useState("")
  const [location, setLocation] = useState("")
  const [priority, setPriority] = useState<ServiceRequest["priority"]>("Normal")
  const [description, setDescription] = useState("")
  const [photo, setPhoto] = useState("")
  const ok = title.trim() && location.trim()
  function create() {
    let id = ""
    updateEngine((db) => {
      const [sr, next] = ensureRequest(db, { key: `manual:${crypto.randomUUID()}`, kind: "Service request", fromDept: ctx.dept, toDept: to, location: location.trim(), category, priority, title: title.trim(), description: description.trim(), requesterRole: ctx.role, requester: ctx.person, evidence: photo ? [photo] : [], source: { kind: "manual", id: "", ref: tr("Raised by hand") } }, { role: ctx.role, person: ctx.person })
      id = sr.id
      return next
    })
    ctx.onToast(tr("Request sent to {d}", { d: deptLabel[to] }))
    onCreated(id)
  }
  return (
    <Panel title={tr("New service request")} eyebrow={deptLabel[ctx.dept]} onClose={onClose}>
      <div className="eng-form">
        <label className="hs-field">{tr("Send to")}
          <Select value={to} onChange={(e) => { const d = e.target.value as EngineDept; setTo(d); setCategory(categories[d][0]) }}>
            {targets.map((d) => <option key={d} value={d}>{deptLabel[d]}</option>)}
          </Select>
        </label>
        <label className="hs-field">{tr("Category")}
          <Select value={category} onChange={(e) => setCategory(e.target.value)}>{categories[to].map((c) => <option key={c}>{c}</option>)}</Select>
        </label>
        <label className="hs-field">{tr("Title")}<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr("What is needed?")} /></label>
        <label className="hs-field">{tr("Location")}<input value={location} onChange={(e) => setLocation(e.target.value)} placeholder={tr("Building · floor · room")} /></label>
        <label className="hs-field">{tr("Priority")}
          <Select value={priority} onChange={(e) => setPriority(e.target.value as ServiceRequest["priority"])}>{["Urgent", "High", "Normal"].map((p) => <option key={p}>{p}</option>)}</Select>
        </label>
        <label className="hs-field eng-span">{tr("Description")}<textarea value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <div className="eng-span">{photo ? <img className="eng-thumb" src={photo} alt="" /> : <PhotoInput onPhoto={setPhoto} />}</div>
      </div>
      <footer className="eng-actions"><button onClick={onClose}>{tr("Cancel")}</button><button className="ops-primary" disabled={!ok} onClick={create}>{tr("Send request")}</button></footer>
    </Panel>
  )
}

/* ───────────── Audit log ───────────── */
export function AuditLogView() {
  const db = useEngine()
  const [type, setType] = useState("All")
  const [query, setQuery] = useState("")
  const rows = db.audit.filter((a) => (type === "All" || a.type === type) && `${a.ref} ${a.action} ${a.actor} ${a.role} ${a.comment || ""}`.toLowerCase().includes(query.toLowerCase())).slice(0, 400)
  return (
    <div className="hs-dash">
      <div className="forms-toolbar">
        <span className="forms-search"><Icon name="search" size={15} /><input placeholder={tr("Search record, person, action…")} value={query} onChange={(e) => setQuery(e.target.value)} /></span>
        <Select value={type} onChange={(e) => setType(e.target.value)} aria-label="Record type">
          {[["All", "All record types"], ["form", "Form records"], ["task", "Tasks"], ["ncr", "NCRs"], ["request", "Service requests / work orders"]].map(([v, l]) => <option key={v} value={v}>{tr(l)}</option>)}
        </Select>
        <span className="ops-muted">{db.audit.length} {tr("entries")}</span>
      </div>
      <article className="ops-panel">
        <div className="forms-table-wrap"><table className="hs-table">
          <thead><tr><th>{tr("Time")}</th><th>{tr("Record")}</th><th>{tr("Action")}</th><th>{tr("Change")}</th><th>{tr("By")}</th><th>{tr("Reason / comment")}</th></tr></thead>
          <tbody>
            {rows.map((a) => (
              <tr className="clickable" key={a.id} onClick={() => ["task", "ncr", "request", "form", "operation", "batch"].includes(a.type) && open(a.type, a.recordId)}>
                <td>{when(a.at)}</td>
                <td><strong>{a.ref}</strong><small>{a.type}</small></td>
                <td>{a.action}</td>
                <td>{a.from || a.to ? `${a.from || "—"} → ${a.to || "—"}` : ""}</td>
                <td>{a.actor}<small>{a.role}</small></td>
                <td>{a.comment}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
        {!rows.length && <Empty title={tr("No entries")} text={tr("Every create, submit, sign, return, assign and close is recorded here.")} />}
      </article>
    </div>
  )
}

/* ───────────── Notifications ───────────── */
export function EngineNotices({ role, person, onDone }: { role: string; person: string; onDone?: () => void }) {
  const db = useEngine()
  const mine = notesFor(db, role, person).slice(0, 15)
  if (!mine.length) return null
  return (
    <>
      {mine.map((n) => (
        <button key={n.id} className={`${n.read ? "" : "unread"} eng-note ${n.kind}`} onClick={() => { markRead([n.id]); open(n.target.type, n.target.id); onDone?.() }}>
          <span>{n.text}</span>
          <small>{n.kind === "critical" ? tr("Critical") : n.kind === "sla" ? tr("Overdue") : n.kind === "approval" ? tr("Approval") : n.kind === "returned" ? tr("Returned") : tr("Update")} · {when(n.at)}</small>
        </button>
      ))}
    </>
  )
}
export function EngineBell({ role, person }: { role: string; person: string }) {
  const db = useEngine()
  const [openPanel, setOpen] = useState(false)
  const mine = notesFor(db, role, person)
  const unread = mine.filter((n) => !n.read)
  return (
    <span className="ops-bell-wrap">
      <button className="ops-notification-button" aria-label={tr("Notifications")} aria-expanded={openPanel} onClick={() => setOpen(!openPanel)}>
        <Icon name="bell" size={17} />
        {unread.length > 0 && <i />}
      </button>
      {openPanel && (
        <div className="ops-bell-panel" role="menu">
          <header>
            <strong>{tr("Notifications")}</strong>
            <small>{unread.length} {tr("unread")}{unread.length > 0 && <button className="eng-link" onClick={() => markRead(unread.map((n) => n.id))}> · {tr("mark all read")}</button>}</small>
          </header>
          <EngineNotices role={role} person={person} onDone={() => setOpen(false)} />
          {!mine.length && <p>{tr("No notifications yet.")}</p>}
        </div>
      )}
    </span>
  )
}
export function unreadCount(db: EngineDb, role: string, person: string) {
  return notesFor(db, role, person).filter((n) => !n.read).length
}

/** Shown on every screen while all data is demo data in this browser. */
/** Clears this browser's demo data (every kfmc-* key except the language) and reloads. */
export function resetDemo() {
  if (!window.confirm(tr("Reset all demo data in this browser? Every request, record and change made here is cleared."))) return
  Object.keys(localStorage).filter((k) => k.startsWith("kfmc-") && k !== "kfmc-lang").forEach((k) => localStorage.removeItem(k))
  // Rebuild the generated demo data on the next start (main.tsx → seedDemo).
  localStorage.setItem("kfmc-demo-reseed", "1")
  window.location.reload()
}
export function DemoBanner() {
  return <div className="demo-banner" role="note"><i /> {tr("Demo — data stored in this browser only")} <span>{tr("Testers on other devices don't see these changes.")}</span><button onClick={resetDemo}>{tr("Reset demo data")}</button></div>
}

/* ───────────── Record page ───────────── */
type Tab = "Summary" | "Tasks" | "Forms" | "Approvals" | "Findings" | "Attachments" | "Linked" | "Timeline"
export function RecordPanel({ type, id, ctx, onClose }: { type: "task" | "ncr" | "request"; id: string; ctx: Ctx; onClose: () => void }) {
  const db = useEngine()
  const [tab, setTab] = useState<Tab>("Summary")
  const record = type === "task" ? db.tasks.find((x) => x.id === id) : type === "ncr" ? db.ncrs.find((x) => x.id === id) : db.requests.find((x) => x.id === id)
  if (!record) return null
  const correlation = record.correlation
  const sourceFormId = type === "task" ? (record as Task).recordId || ((record as Task).source.kind === "form" ? (record as Task).source.id : "") : (record as Ncr | ServiceRequest).source?.kind === "form" ? (record as Ncr).source!.id : ""
  const form = sourceFormId ? formOf(sourceFormId) : undefined
  const tasks = db.tasks.filter((t) => t.id !== id && (t.correlation === correlation || t.correlation === id || t.parentId === id))
  const ncrs = db.ncrs.filter((n) => n.id !== id && (n.correlation === correlation || (type === "request" && (record as ServiceRequest).ncrId === n.id)))
  const requests = db.requests.filter((r) => r.id !== id && (r.correlation === correlation || r.ncrId === id))
  const evidence = type === "ncr" ? (record as Ncr).evidence : type === "request" ? [...(record as ServiceRequest).evidence, ...((record as ServiceRequest).completion?.photo ? [(record as ServiceRequest).completion!.photo!] : [])] : []
  const ids = new Set([id, sourceFormId, ...tasks.map((t) => t.id), ...ncrs.map((n) => n.id), ...requests.map((r) => r.id)].filter(Boolean))
  // The log is stored newest first; reversing keeps the order of entries written in the same instant.
  const timeline = db.audit.filter((a) => ids.has(a.recordId)).reverse()
  const approvals = form ? form.signatures.length : 0
  const tabs: [Tab, number | null][] = [
    ["Summary", null],
    ["Tasks", tasks.length],
    ["Forms", form ? 1 : 0],
    ["Approvals", approvals + (type === "ncr" && (record as Ncr).decision ? 1 : 0)],
    ["Findings", ncrs.length],
    ["Attachments", evidence.length],
    ["Linked", tasks.length + ncrs.length + requests.length + (form ? 1 : 0)],
    ["Timeline", timeline.length],
  ]
  const label: Record<Tab, string> = { Summary: "Summary", Tasks: "Tasks", Forms: "Forms", Approvals: "Approvals", Findings: "Findings / NCRs", Attachments: "Attachments", Linked: "Linked records", Timeline: "Timeline" }
  const title = type === "task" ? (record as Task).title : type === "ncr" ? (record as Ncr).description : (record as ServiceRequest).title
  const eyebrow = `${record.ref} · ${type === "task" ? tr("Task") : type === "ncr" ? tr("Non-conformity") : (record as ServiceRequest).kind}`
  return (
    <Panel title={title} eyebrow={eyebrow} onClose={onClose} wide>
      <UITabs value={tab} onChange={setTab} items={tabs.filter(([k, n]) => n === null || n > 0 || k === "Timeline").map(([k, n]) => ({ key: k, label: label[k], count: n || undefined }))} />
      {tab === "Summary" && (type === "task" ? <TaskSummary task={record as Task} ctx={ctx} /> : type === "ncr" ? <NcrSummary ncr={record as Ncr} ctx={ctx} orders={requests} /> : <RequestSummary sr={record as ServiceRequest} ctx={ctx} />)}
      {tab === "Tasks" && <TaskTable db={db} tasks={tasks} onOpen={(x) => open("task", x)} />}
      {tab === "Forms" && form && <FormLink rec={form} />}
      {tab === "Approvals" && (
        <ol className="eng-steps">
          {form?.signatures.map((s, i) => <li key={i} className={s.action === "Returned" ? "bad" : "ok"}><strong>{form.ref} · {s.label}</strong><small>{s.name} · {s.role} · {when(s.at)} · {s.action}{s.comment ? ` · “${s.comment}”` : ""}</small></li>)}
          {type === "ncr" && (record as Ncr).decision && <li className={(record as Ncr).decision!.result === "Closed" ? "ok" : "bad"}><strong>{record.ref} · {tr("Verification")}</strong><small>{(record as Ncr).decision!.by} · {(record as Ncr).decision!.role} · {when((record as Ncr).decision!.at)} · {(record as Ncr).decision!.result} · “{(record as Ncr).decision!.comment}”</small></li>}
        </ol>
      )}
      {tab === "Findings" && <LinkedList db={db} ncrs={ncrs} requests={[]} tasks={[]} />}
      {tab === "Attachments" && <div className="forms-photos">{evidence.map((p, i) => <span key={i}><img src={p} alt={`Evidence ${i + 1}`} /></span>)}</div>}
      {tab === "Linked" && (
        <>
          {form && <FormLink rec={form} />}
          <LinkedList db={db} ncrs={ncrs} requests={requests} tasks={tasks} />
        </>
      )}
      {tab === "Timeline" && (
        <ol className="eng-timeline">
          {timeline.map((a) => (
            <li key={a.id} className={a.recordId === id ? "self" : ""}>
              <time>{when(a.at)}</time>
              <div><strong>{a.ref} · {a.action}</strong>{(a.from || a.to) && <em> {a.from || "—"} → {a.to || "—"}</em>}<small>{a.actor} · {a.role}{a.comment ? ` · ${a.comment}` : ""}</small></div>
            </li>
          ))}
          {!timeline.length && <p className="ops-muted">{tr("No changes recorded yet.")}</p>}
        </ol>
      )}
    </Panel>
  )
}
function FormLink({ rec }: { rec: FormRecord }) {
  const t = templateOf(rec)
  return (
    <button className="eng-linkrow" onClick={() => openRecord({ type: "form", id: rec.id })}>
      <Icon name="clipboard" size={15} />
      <span><strong>{rec.ref} · {t?.code}</strong><small>{t?.title} · {rec.status} · {tr("filled by")} {rec.createdBy} · {when(rec.createdAt)}</small></span>
      <Icon name="arrow" size={14} />
    </button>
  )
}
function LinkedList({ ncrs, requests, tasks }: { db: EngineDb; ncrs: Ncr[]; requests: ServiceRequest[]; tasks: Task[] }) {
  return (
    <>
      {ncrs.map((n) => <button key={n.id} className="eng-linkrow" onClick={() => open("ncr", n.id)}><Icon name="alert" size={15} /><span><strong>{n.ref} · {n.severity}</strong><small>{n.description}</small></span><b className={`m-pill ${tone(n.status)}`}>{n.status}</b></button>)}
      {requests.map((r) => <button key={r.id} className="eng-linkrow" onClick={() => open("request", r.id)}><Icon name="wrench" size={15} /><span><strong>{r.ref} · {r.kind}</strong><small>{r.title} · {deptLabel[r.toDept]}</small></span><b className={`m-pill ${tone(r.status)}`}>{r.status}</b></button>)}
      {tasks.map((t) => <button key={t.id} className="eng-linkrow" onClick={() => open("task", t.id)}><Icon name="tasks" size={15} /><span><strong>{t.ref}</strong><small>{t.title} · {t.role}</small></span><b className={`m-pill ${tone(t.status)}`}>{t.status}</b></button>)}
    </>
  )
}
export function KV({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="eng-kv">{rows.filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => <div key={k}><dt>{tr(k)}</dt><dd>{v}</dd></div>)}</dl>
}
function SwitchTo({ ctx, roles, verb }: { ctx: Ctx; roles: string[]; verb: string }) {
  const target = roles.find((r) => r !== ctx.role && accountFor(r))
  if (!target || roles.includes(ctx.role)) return null
  if (!ctx.onSwitchRole) return <NotifyRole ctx={ctx} role={target} what={`${verb} — requested by ${ctx.role}`} />
  return <button className="forms-switch" onClick={() => ctx.onSwitchRole!(target)}>{tr("Switch to")} {target} &amp; {verb} <Icon name="arrow" size={13} /></button>
}
/**
 * Hands a blocked step to the role that does it, without switching roles: creates (or raises to Urgent) a task in that
 * role's My forms today and sends a notification. Used everywhere the demo shows "Switch to <role> & …".
 */
export function nudgeRole(ctx: Pick<Ctx, "role" | "person" | "dept" | "onToast">, role: string, what: string, target?: OpenTarget) {
  const day = new Date().toISOString().slice(0, 10)
  const key = `nudge:${role}:${target ? `${target.type}:${target.id}` : what}:${day}`
  updateEngine((db) => {
    const [task, next, isNew] = ensureTask(db, {
      key, title: what, dept: ctx.dept, location: "—",
      source: { kind: "manual", id: key, ref: tr("Notify"), label: `${tr("From")} ${ctx.role} · ${ctx.person}` },
      ...(target?.type === "start" ? { formId: target.id, formHeader: target.header } : {}),
      role, due: new Date(Date.now() + 30 * 60000).toISOString(), priority: "High",
    }, { role: ctx.role, person: ctx.person }, true)
    const raised = isNew ? next : { ...next, tasks: next.tasks.map((t) => (t.id === task.id ? { ...t, priority: "Urgent" as const } : t)) }
    const to = target && target.type !== "start" ? { type: target.type, id: target.id } : { type: "task" as const, id: task.id }
    return notify(raised, role, "task", `${isNew ? "" : "Reminder · "}${ctx.role}: ${what}`, to)
  })
  ctx.onToast(`${tr(role)} ${tr("notified")}`)
}
export function NotifyRole({ ctx, role, what, target }: { ctx: Ctx; role: string; what: string; target?: OpenTarget }) {
  if (ctx.role === role) return null
  return <button className="forms-switch notify" onClick={() => nudgeRole(ctx, role, what, target)}><Icon name="bell" size={13} /> {tr("Notify")} {tr(role)}</button>
}

function TaskSummary({ task, ctx }: { task: Task; ctx: Ctx }) {
  const db = useEngine()
  const actor: Actor = { role: ctx.role, person: ctx.person }
  const mine = task.role === ctx.role
  const blocker = taskBlocker(db, task)
  const late = isOverdue(task.due, taskDone(task.status))
  const set = (s: Task["status"], msg: string) => { updateEngine((d) => setTaskStatus(d, task.id, s, actor)); ctx.onToast(msg) }
  const startForm = () => openRecord(task.recordId ? { type: "form", id: task.recordId } : { type: "start", id: task.formId!, header: task.formHeader })
  const [note, setNote] = useState("")
  const verifier = task.verifierRole
  const complete = () => {
    updateEngine((d) => {
      let n = setTaskStatus({ ...d, tasks: d.tasks.map((x) => (x.id === task.id ? { ...x, done: { by: ctx.person, at: new Date().toISOString(), note } } : x)) }, task.id, "Completed", actor, note)
      if (verifier) n = notify(n, verifier, "approval", `${task.ref} done · ${task.title} — check and close`, { type: "task", id: task.id })
      return n
    })
    setNote("")
    ctx.onToast(verifier ? `${task.ref} ${tr("completed · sent to")} ${verifier}` : `${task.ref} ${tr("completed")}`)
  }
  const decide = (ok: boolean) => {
    updateEngine((d) => {
      let n = setTaskStatus(d, task.id, ok ? "Verified" : "Assigned", actor, note || (ok ? "Checked on the ward" : ""))
      if (!ok) n = notify(n, task.role, "returned", `${task.ref} reopened by ${ctx.role}: ${note}`, { type: "task", id: task.id })
      return n
    })
    setNote("")
    ctx.onToast(ok ? `${task.ref} ${tr("verified and closed")}` : `${task.ref} ${tr("reopened")}`)
  }
  return (
    <>
      <KV rows={[
        ["Status", <b className={`m-pill ${tone(task.status, late)}`}>{late ? `${task.status} · ${tr("Overdue")}` : task.status}</b>],
        ["Assigned to", `${task.role}${task.assignee ? ` · ${task.assignee}` : ""}`],
        ["Due", dueText(task.due, taskDone(task.status))],
        ["Location", task.location],
        ["Department", deptLabel[task.dept]],
        ["Created from", `${task.source.ref}${task.source.label ? ` · ${task.source.label}` : ""}`],
        ["Note", task.note],
        ["Blocked", blocker],
        ["Done", task.done && `${task.done.note || "—"} · ${task.done.by} · ${when(task.done.at)}`],
        ["Checked by", verifier && `${verifier}${task.status === "Verified" ? ` · ${tr("closed")}` : ""}`],
      ]} />
      <footer className="eng-actions">
        {task.formId && mine && !taskDone(task.status) && <button className="ops-primary" onClick={startForm}><Icon name="clipboard" size={14} /> {task.recordId ? tr("Open the form") : tr("Start the form")}</button>}
        {task.formId && task.recordId && (taskDone(task.status) || !mine) && <button onClick={startForm}>{tr("View the form")}</button>}
        {!task.formId && mine && task.status !== "In Progress" && !taskDone(task.status) && <button onClick={() => set("In Progress", `${task.ref} started`)}>{tr("Start")}</button>}
        {!task.formId && mine && !taskDone(task.status) && (
          <>
            <input placeholder={verifier ? tr("What was done (required)") : tr("What was done")} value={note} onChange={(e) => setNote(e.target.value)} />
            <button className="ops-primary" disabled={Boolean(blocker) || (Boolean(verifier) && !note.trim())} title={blocker} onClick={complete}>{tr("Complete")}</button>
          </>
        )}
        {verifier && task.status === "Completed" && verifier === ctx.role && (
          <>
            <input placeholder={tr("Comment (required to reopen)")} value={note} onChange={(e) => setNote(e.target.value)} />
            <button disabled={!note.trim()} onClick={() => decide(false)}>{tr("Reopen")}</button>
            <button className="ops-primary" onClick={() => decide(true)}>{tr("Verify & close")}</button>
          </>
        )}
        {verifier && task.status === "Completed" && verifier !== ctx.role && <><span className="ops-muted">{tr("Waiting for")} {verifier}</span><SwitchTo ctx={ctx} roles={[verifier]} verb={tr("verify")} /></>}
        {!mine && !taskDone(task.status) && <SwitchTo ctx={ctx} roles={[task.role]} verb={tr("do it")} />}
      </footer>
      {task.formId && <p className="ops-muted">{tr("This task completes itself when the form is submitted, and is verified when the form's sign-off chain is complete.")}</p>}
    </>
  )
}

function NcrSummary({ ncr, ctx, orders }: { ncr: Ncr; ctx: Ctx; orders: ServiceRequest[] }) {
  const actor: Actor = { role: ctx.role, person: ctx.person }
  const isOwner = ncr.ownerRole === ctx.role || ncr.assignee === ctx.role
  const isVerifier = ncr.verifierRoles.includes(ctx.role)
  const [assignee, setAssignee] = useState(ncr.assignee || ncr.ownerRole)
  const [reading, setReading] = useState("")
  const [readingNote, setReadingNote] = useState("")
  const [comment, setComment] = useState("")
  const [draft, setDraft] = useState({ containment: ncr.containment, rootCause: ncr.rootCause, preventive: ncr.preventive, correction: ncr.correction })
  useEffect(() => setDraft({ containment: ncr.containment, rootCause: ncr.rootCause, preventive: ncr.preventive, correction: ncr.correction }), [ncr.id, ncr.status])
  const blocker = ncrReadyBlocker({ ...ncr, ...draft })
  const assignable = [...new Set([ncr.ownerRole, ...(ncr.dept === "housekeeping" ? ["Team Leader"] : ["Food Safety Team", "Head Chef", "Food Storekeeper", "Maintenance Technician", "Nutrition Supervisor"])])].filter((r) => accounts.some((a) => a.role === r))
  const openOrders = orders.filter((o) => o.ncrId === ncr.id && srOpen(o))
  const change = (patch: Partial<Ncr>, action: string, msg: string, extra?: (db: EngineDb) => EngineDb, note = "") => {
    updateEngine((db) => {
      let next = patchNcr(db, ncr.id, patch, actor, action, note)
      if (extra) next = extra(next)
      return next
    })
    ctx.onToast(msg)
  }
  const editable = isOwner && ["Assigned", "Under Correction", "Reopened", "Open"].includes(ncr.status)
  const ok = withinLimit(ncr.source.limit, reading)
  return (
    <>
      <KV rows={[
        ["Status", <b className={`m-pill ${tone(ncr.status, isOverdue(ncr.due, !ncrOpen(ncr)))}`}>{ncr.status}</b>],
        ["Severity", <span>{ncr.severity} <PendingBadge what={tr("Severity scale")} /></span>],
        ["Source", `${ncr.source.ref} · ${ncr.source.label || ""}`],
        ["Original reading", ncr.source.reading && <span><b className="eng-bad">{ncr.source.reading}</b> · {tr("limit")} {ncr.source.limit} · {tr("kept on the form, never overwritten")}</span>],
        ["Location", ncr.location],
        ["Owner", `${ncr.ownerRole} · ${personOf(ncr.ownerRole)}`],
        ["Assigned to", ncr.assignee && `${ncr.assignee} · ${personOf(ncr.assignee)}`],
        ["Verifier", ncr.verifierRoles.join(", ")],
        ["Due", dueText(ncr.due, !ncrOpen(ncr))],
      ]} />
      {openOrders.length > 0 && <div className="fx-rev-banner"><Icon name="wrench" size={15} /> {openOrders.map((o) => `${o.ref} (${o.status})`).join(", ")} — {tr("the repair is tracked separately. Completing it does not close this NCR.")}</div>}
      {ncr.status !== "Closed" && orders.some((o) => o.ncrId === ncr.id && !srOpen(o)) && <div className="fx-rev-banner ok"><Icon name="check" size={15} /> {tr("Repair work order closed. This NCR stays open until food safety re-verifies.")}</div>}
      <div className="eng-form">
        {[["containment", "Immediate containment"], ["correction", "Correction carried out"], ["rootCause", "Root cause"], ["preventive", "Preventive action"]].map(([k, l]) => (
          <label key={k} className="hs-field eng-span">{tr(l)}{ncr.severity !== "Minor" && (k === "rootCause" || k === "preventive") && <small className="ops-muted"> · {tr("required for critical and repeated findings")}</small>}
            <textarea readOnly={!editable} value={draft[k as keyof typeof draft]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
          </label>
        ))}
      </div>
      {ncr.repeats.length > 0 && (
        <>
          <h3>{tr("Repeat measurements")}</h3>
          <ol className="eng-steps">{ncr.repeats.map((m, i) => <li key={i} className={m.withinLimit ? "ok" : "bad"}><strong>{m.value} · {m.withinLimit ? tr("within limit") : tr("still out of limit")}</strong><small>{m.by} · {m.role} · {when(m.at)} · {m.note}</small></li>)}</ol>
        </>
      )}
      {editable && ncr.source.reading && (
        <div className="eng-measure">
          <input inputMode="decimal" placeholder={`${tr("New reading")} (${tr("limit")} ${ncr.source.limit})`} value={reading} onChange={(e) => setReading(e.target.value)} />
          <input placeholder={tr("Note, e.g. product assessment")} value={readingNote} onChange={(e) => setReadingNote(e.target.value)} />
          <button disabled={!reading.trim()} onClick={() => { change({ repeats: [...ncr.repeats, { at: new Date().toISOString(), by: ctx.person, role: ctx.role, value: `${reading}${(ncr.source.reading || "").replace(/^-?[\d.]+/, "")}`, note: readingNote, withinLimit: ok }], ...draft }, `Repeat measurement ${reading}`, ok ? tr("Repeat reading recorded · within limit") : tr("Repeat reading recorded · still out of limit")); setReading(""); setReadingNote("") }}>{tr("Record repeat measurement")}</button>
          {reading && <small className={ok ? "forms-ok" : "eng-bad"}>{ok ? tr("Within limit") : tr("Out of limit")}</small>}
        </div>
      )}
      {editable && <div className="eng-span">{ncr.evidence.map((p, i) => <img key={i} className="eng-thumb" src={p} alt="" />)}<PhotoInput onPhoto={(p) => change({ evidence: [...ncr.evidence, p] }, "Evidence added", tr("Photo added"))} /></div>}
      <footer className="eng-actions">
        {isOwner && (ncr.status === "Open" || ncr.status === "Reopened") && (
          <>
            <Select value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label="Assign to">{assignable.map((r) => <option key={r}>{r}</option>)}</Select>
            <button onClick={() => change({ status: "Assigned", assignee, ...draft }, `Assigned to ${assignee}`, `${ncr.ref} assigned to ${assignee}`, (db) => notify(db, assignee, "ncr", `${ncr.ref} assigned to you · ${ncr.description}`, { type: "ncr", id: ncr.id }))}>{tr("Assign")}</button>
          </>
        )}
        {editable && ncr.status !== "Under Correction" && <button onClick={() => change({ status: "Under Correction", ...draft }, "Correction started", `${ncr.ref} under correction`)}>{tr("Start correction")}</button>}
        {editable && <button onClick={() => change({ ...draft }, "Details updated", tr("Saved"))}>{tr("Save")}</button>}
        {editable && <button className="ops-primary" disabled={Boolean(blocker)} title={blocker} onClick={() => change({ status: "Pending Verification", ...draft }, "Sent for verification", `${ncr.ref} sent to ${ncr.verifierRoles[0]}`, (db) => ncr.verifierRoles.reduce((d, r) => notify(d, r, "approval", `${ncr.ref} is waiting for your verification · ${ncr.description}`, { type: "ncr", id: ncr.id }), db))}>{tr("Send for verification")}</button>}
        {ncr.status === "Pending Verification" && isVerifier && (
          <>
            <input placeholder={tr("Verification comment (required)")} value={comment} onChange={(e) => setComment(e.target.value)} />
            <button disabled={!comment.trim()} onClick={() => change({ status: "Reopened", decision: { by: ctx.person, role: ctx.role, at: new Date().toISOString(), result: "Reopened", comment } }, "Reopened", `${ncr.ref} reopened`, (db) => notify(db, ncr.ownerRole, "returned", `${ncr.ref} reopened by ${ctx.role}: ${comment}`, { type: "ncr", id: ncr.id }), comment)}>{tr("Reopen")}</button>
            <button className="ops-primary" disabled={!comment.trim()} onClick={() => change({ status: "Closed", decision: { by: ctx.person, role: ctx.role, at: new Date().toISOString(), result: "Closed", comment } }, "Verified and closed", `${ncr.ref} verified and closed`, (db) => notify(db, ncr.ownerRole, "ncr", `${ncr.ref} verified and closed by ${ctx.role}`, { type: "ncr", id: ncr.id }), comment)}>{tr("Verify & close")}</button>
          </>
        )}
        {ncr.status === "Pending Verification" && !isVerifier && <><span className="ops-muted">{tr("Waiting for")} {ncr.verifierRoles.join(" / ")}</span><SwitchTo ctx={ctx} roles={ncr.verifierRoles} verb={tr("verify")} /></>}
        {ncrOpen(ncr) && ncr.status !== "Pending Verification" && !isOwner && <SwitchTo ctx={ctx} roles={[ncr.assignee || ncr.ownerRole]} verb={tr("correct")} />}
      </footer>
      {editable && blocker && <p className="ops-muted">{blocker}</p>}
    </>
  )
}

function RequestSummary({ sr, ctx }: { sr: ServiceRequest; ctx: Ctx }) {
  const actor: Actor = { role: ctx.role, person: ctx.person }
  const coordinator = sr.ownerRole === ctx.role
  const doer = sr.assignee === ctx.role || (Boolean(sr.external) && coordinator)
  const requester = sr.requesterRole === ctx.role
  const options = [...technicians[sr.toDept].filter((r) => accounts.some((a) => a.role === r)), ...(sr.toDept === "support" ? externalProviders.map((p) => `External · ${p}`) : [])]
  const [assignTo, setAssignTo] = useState(options[0] || "")
  const [note, setNote] = useState("")
  const [photo, setPhoto] = useState("")
  const [comment, setComment] = useState("")
  const [cost, setCost] = useState("")
  const [rating, setRating] = useState(0)
  const x = deskExtra(sr.id)
  const limit = ssConfig().maintenanceThreshold
  const costApproval = x.costApproval ? loadApprovals().find((a) => a.id === x.costApproval) : undefined
  // Cost above the threshold: the Director approves before the work is verified (Pending KFMC confirmation of the threshold).
  const costBlock = (x.cost || 0) > limit && costApproval?.status !== "Approved" ? `Cost SAR ${(x.cost || 0).toLocaleString()} is above SAR ${limit.toLocaleString()} — waiting for the Director's approval (${costApproval?.ref || "not requested"})` : ""
  const change = (patch: Partial<ServiceRequest>, action: string, msg: string, extra?: (db: EngineDb) => EngineDb, c = "") => {
    updateEngine((db) => {
      let next = patchRequest(db, sr.id, patch, actor, action, c)
      if (extra) next = extra(next)
      return next
    })
    // Write the outcome back to the record the work order came from.
    if (patch.status === "Completed" || patch.status === "Closed") {
      const ref = writeBack(sr, patch.status === "Closed" ? "Closed" : "Fixed", actor)
      if (ref) msg = `${msg} · ${ref} updated`
    }
    ctx.onToast(msg)
  }
  const recordCost = () => {
    const n = Number(cost)
    if (!(n > 0)) return
    let approval = x.costApproval
    if (n > limit) approval = requestApproval({ key: `wo-cost:${sr.id}`, kind: "High-value maintenance", dept: sr.fromDept === "food" || sr.fromDept === "housekeeping" || sr.fromDept === "housing" ? sr.fromDept : "support", title: `${sr.ref} · ${sr.title}`, detail: `Work order cost above SAR ${limit.toLocaleString()}`, amount: n, payload: { key: sr.id } }, actor).id
    setDeskExtra(sr, { cost: n, costApproval: approval }, actor, "Repair cost recorded", n > limit ? "Above the threshold — sent to the Director" : "")
  }
  const breached = ["New", "Assigned", "In Progress", "Reopened"].includes(sr.status) && isOverdue(sr.slaDue, false)
  const nextRole = sr.status === "New" || sr.status === "Reopened" || sr.status === "Completed" ? sr.ownerRole : sr.status === "Verified" ? sr.requesterRole : sr.external ? sr.ownerRole : sr.assignee || sr.ownerRole
  return (
    <>
      <div className="eng-flow">
        {["New", "Assigned", "In Progress", "Completed", "Verified", "Closed"].map((s, i, all) => {
          const at = all.indexOf(sr.status === "Reopened" ? "New" : sr.status)
          return <span key={s} className={i < at ? "done" : i === at ? "current" : ""}>{tr(s)}</span>
        })}
      </div>
      <KV rows={[
        ["Status", <b className={`m-pill ${tone(sr.status, breached)}`}>{sr.status}{breached ? ` · ${tr("SLA breached")}` : ""}</b>],
        ["From", `${deptLabel[sr.fromDept]} · ${sr.requester} (${sr.requesterRole})`],
        ["To", `${deptLabel[sr.toDept]} · ${sr.ownerRole}`],
        ["Category", `${sr.category} · ${sr.priority}`],
        ["Location", sr.location],
        ["Assigned to", sr.external ? `${sr.external} (${tr("external — Support coordinates")})` : sr.assignee && `${sr.assignee} · ${personOf(sr.assignee)}`],
        ["Response due", sr.responseDue && (sr.status === "New" || sr.status === "Reopened") ? dueText(sr.responseDue, false) : undefined],
        ["SLA", <span>{dueText(sr.slaDue, !["New", "Assigned", "In Progress", "Reopened"].includes(sr.status))} · {tr(sr.slaId ? "SLA targets" : "Default hours")} <PendingBadge what={tr("Response targets")} /></span>],
        ["Description", sr.description],
        ["Completion", sr.completion && `${sr.completion.note} · ${sr.completion.by} · ${when(sr.completion.at)}`],
        ["Cost", x.cost ? `SAR ${x.cost.toLocaleString()}${costApproval ? ` · ${costApproval.ref} ${costApproval.status}` : ""}` : undefined],
        ["Rating", x.rating ? `${"★".repeat(x.rating)}${"☆".repeat(5 - x.rating)}${x.ratingNote ? ` · ${x.ratingNote}` : ""}` : undefined],
      ]} />
      {costBlock && <p className="eng-blocker">{tr(costBlock)}</p>}
      <footer className="eng-actions">
        {coordinator && (sr.status === "New" || sr.status === "Reopened") && (
          <>
            <Select value={assignTo} onChange={(e) => setAssignTo(e.target.value)} aria-label="Assign to">{options.map((o) => <option key={o}>{o}</option>)}</Select>
            <button className="ops-primary" onClick={() => {
              const external = assignTo.startsWith("External · ") ? assignTo.replace("External · ", "") : undefined
              change({ status: "Assigned", assignee: external ? undefined : assignTo, external }, `Assigned to ${external || assignTo}`, `${sr.ref} assigned to ${external || personOf(assignTo)}`, (db) => (external ? db : notify(db, assignTo, "request", `${sr.ref} assigned to you · ${sr.title}`, { type: "request", id: sr.id })))
            }}>{tr("Assign")}</button>
          </>
        )}
        {doer && sr.status === "Assigned" && <button className="ops-primary" onClick={() => change({ status: "In Progress" }, "Work started", `${sr.ref} in progress`)}>{tr("Start work")}</button>}
        {(doer || coordinator) && ["In Progress", "Completed"].includes(sr.status) && !x.cost && (
          <>
            <input type="number" min="0" placeholder={tr("Repair cost (SAR)")} value={cost} onChange={(e) => setCost(e.target.value)} aria-label={tr("Repair cost (SAR)")} />
            <button disabled={!(Number(cost) > 0)} onClick={recordCost}>{tr("Record cost")}</button>
          </>
        )}
        {doer && sr.status === "In Progress" && (
          <>
            <input placeholder={tr("What was done (required)")} value={note} onChange={(e) => setNote(e.target.value)} />
            {photo ? <img className="eng-thumb" src={photo} alt="" /> : <PhotoInput onPhoto={setPhoto} />}
            <button className="ops-primary" disabled={!note.trim()} onClick={() => change({ status: "Completed", completion: { by: sr.external ? `${sr.external} (recorded by ${ctx.person})` : ctx.person, at: new Date().toISOString(), note, photo: photo || undefined } }, "Completed", `${sr.ref} completed · sent for verification`, (db) => {
              let next = notify(db, sr.ownerRole, "approval", `${sr.ref} completed · verify the work`, { type: "request", id: sr.id })
              if (sr.ncrId) next = notify(next, sr.requesterRole, "ncr", `${sr.ref} repair completed. The linked NCR is still open until it is re-verified.`, { type: "ncr", id: sr.ncrId })
              return next
            }, note)}>{tr("Complete")}</button>
          </>
        )}
        {coordinator && sr.status === "Completed" && (
          <>
            <input placeholder={tr("Comment")} value={comment} onChange={(e) => setComment(e.target.value)} />
            <button disabled={!comment.trim()} onClick={() => change({ status: "Reopened" }, "Reopened", `${sr.ref} reopened`, undefined, comment)}>{tr("Reopen")}</button>
            <button className="ops-primary" disabled={Boolean(costBlock)} onClick={() => change({ status: "Verified" }, "Work verified", `${sr.ref} verified · requester asked to confirm`, (db) => notify(db, sr.requesterRole, "approval", `${sr.ref} verified by ${deptLabel[sr.toDept]} · confirm and close`, { type: "request", id: sr.id }), comment)}>{tr("Verify work")}</button>
          </>
        )}
        {(requester || coordinator) && sr.status === "Verified" && (
          <>
            <input placeholder={tr("Comment")} value={comment} onChange={(e) => setComment(e.target.value)} />
            {requester && <button disabled={!comment.trim()} onClick={() => change({ status: "Reopened" }, "Reopened by requester", `${sr.ref} reopened`, (db) => notify(db, sr.ownerRole, "returned", `${sr.ref} reopened by ${sr.requesterRole}: ${comment}`, { type: "request", id: sr.id }), comment)}>{tr("Reopen")}</button>}
            {requester && (
              <span className="sd-rating" role="group" aria-label={tr("Rate the repair")}>
                {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" className={n <= rating ? "on" : ""} aria-label={`${n} / 5`} onClick={() => setRating(n)}>★</button>)}
              </span>
            )}
            <button className="ops-primary" disabled={requester && !rating} onClick={() => {
              if (requester && rating) setDeskExtra(sr, { rating, ratingNote: comment || undefined }, actor, "Repair rated", `${rating}/5`)
              change({ status: "Closed" }, requester ? "Confirmed and closed" : "Closed", `${sr.ref} closed`, undefined, comment)
            }}>{requester ? tr("Rate & close") : tr("Close")}</button>
          </>
        )}
        {sr.status !== "Closed" && nextRole !== ctx.role && <><span className="ops-muted">{tr("Next")}: {nextRole}</span><SwitchTo ctx={ctx} roles={[nextRole]} verb={tr("act")} /></>}
      </footer>
      {sr.ncrId && <p className="ops-muted">{tr("Linked NCR")}: {tr("closing this work order does not close the NCR. An authorized food safety verifier must close it.")}</p>}
    </>
  )
}

/**
 * "Needs you now" for any role (UI redesign §6): the role's own open tasks, corrective actions,
 * work orders and sign-offs, grouped by kind, overdue first. Each card opens the list it lives in.
 */
/** The user's own waiting work as "Needs you now" cards. The greeting count is needsTotal() of this same list. */
export function useRoleNeeds(role: string, person: string, items: string[], onNavigate: (screen: string) => void, extra: Need[] = []): Need[] {
  const db = useEngine()
  const [forms] = useForms()
  const go = (...prefs: string[]) => () => onNavigate(prefs.find((p) => items.includes(p)) || items[0])
  const mineT = db.tasks.filter((x) => x.role === role && (!x.assignee || x.assignee === person) && !taskDone(x.status))
  const mineN = db.ncrs.filter((n) => ncrOpen(n) && (n.status === "Pending Verification" ? n.verifierRoles.includes(role) : n.ownerRole === role))
  const mineS = db.requests.filter((r) => srOpen(r) && r.ownerRole === role && r.status !== "Completed")
  const signs = forms.records.filter((r) => { const tp = templateOf(r); return tp ? canSign(tp, r, role) : false })
  const approvals = myInbox(role)
  const late = <T,>(list: T[], due: (x: T) => string) => list.filter((x) => isOverdue(due(x), false)).length
  const card = (key: string, n: number, label: string, overdue: number, refs: string[], action: string, onClick: () => void): Need[] =>
    n ? [{ key, title: `${n} × ${tr(label)}`, text: [overdue ? `${overdue} ${tr("overdue")}` : "", refs.slice(0, 2).join(" · ")].filter(Boolean).join(" · "), tone: overdue ? "bad" : "warn", action: tr(action), onClick, count: n, overdue }] : []
  return [
    ...card("tasks", mineT.length, "Tasks", late(mineT, (x) => x.due), mineT.map((x) => x.ref), "Open tasks", go("My Tasks", "Task Board", "Today", "Daily Operation")),
    ...card("ncr", mineN.length, "Corrective actions", late(mineN, (x) => x.due), mineN.map((x) => x.ref), "Open corrective actions", go("Corrective Actions", "Compliance & NCs", "Inspections & Findings")),
    ...card("sr", mineS.length, "Work orders", late(mineS, (x) => x.slaDue), mineS.map((x) => x.ref), "Open work orders", go("Service Desk", "Maintenance", "Requests")),
    ...card("sign", signs.length, "Forms to sign", 0, signs.map((x) => x.ref), "Review", go("My Approvals", "Approvals", "My Work", "Forms")),
    ...card("appr", approvals.length, "Approvals", 0, approvals.map((x) => x.ref), "Review", go("My Work", "My Approvals", "Approvals Inbox")),
    ...extra,
  ].sort((a, b) => (a.tone === "bad" ? 0 : 1) - (b.tone === "bad" ? 0 : 1))
}
export function RoleNeeds({ role, person, items, onNavigate, extra = [], showEmpty = true }: { role: string; person: string; items: string[]; onNavigate: (screen: string) => void; extra?: Need[]; showEmpty?: boolean }) {
  const needs = useRoleNeeds(role, person, items, onNavigate, extra)
  return <NeedsYouNow items={needs} showEmpty={showEmpty} />
}
export { needsTotal, needsOverdue }

/** Support Technician home (S28): the work orders waiting for me, as cards — tap one to open it. */
export function MyWorkOrders({ ctx }: { ctx: Ctx }) {
  const db = useEngine()
  const [openId, setOpenId] = useState<string | null>(null)
  useOpenTarget(["request"], setOpenId)
  const live = ["New", "Assigned", "In Progress", "Reopened"]
  const mine = db.requests
    .filter((r) => live.includes(r.status) && (r.assignee ? r.assignee === ctx.role || (r.external && r.ownerRole === ctx.role) : r.ownerRole === ctx.role))
    .sort((a, b) => Number(isOverdue(b.slaDue, false)) - Number(isOverdue(a.slaDue, false)) || a.slaDue.localeCompare(b.slaDue))
  const late = mine.filter((r) => isOverdue(r.slaDue, false)).length
  return (
    <div className="hs-dash wo-home">
      <div className="ui-section-title"><h2>{tr("My work orders")}</h2><span className={`ui-badge ${late ? "bad" : "info"}`}>{mine.length} {tr("open")}{late ? ` · ${late} ${tr("overdue")}` : ""}</span></div>
      {mine.length ? (
        <div className="wo-cards">
          {mine.map((r) => {
            const sla = slaOf(r.slaDue, false)
            return (
              <button key={r.id} type="button" className="wo-card" onClick={() => setOpenId(r.id)}>
                <span className="wo-card-top"><StatusBadge status={r.status} />{sla && <span className={`ui-badge ${sla.tone}`}>{tr(sla.text.replace(/ \d.*$/, ""))} {sla.text.replace(/^\D+/, "")}</span>}</span>
                <strong>{r.title}</strong>
                <small><Icon name="building" size={13} /> {r.location}</small>
                <small className="ops-muted">{r.ref} · {tr(r.priority)} · {deptLabel[r.fromDept]}</small>
              </button>
            )
          })}
        </div>
      ) : (
        <Empty icon="check" title={tr("No work orders for you")} text={tr("New work orders appear here as soon as they are assigned to you.")} action={<button className="ops-secondary" onClick={() => ctx.onNavigate("Service Desk")}>{tr("Open the Service Desk")}</button>} />
      )}
      {openId && <RecordPanel type="request" id={openId} ctx={ctx} onClose={() => setOpenId(null)} />}
    </div>
  )
}
