/**
 * Shared operating engine (package 1): tasks, non-conformities (NCR), service requests / work
 * orders, notifications and the audit log, used by every department.
 *
 * Demo mode: one browser-local store (`kfmc-engine-v1`). Every record keeps a stable id, a source
 * record and a correlation id, so a form, its findings, the work order and the follow-up tasks can
 * be shown together on one record page.
 */
import { useEffect, useState } from "react"
import { slaPlanFor } from "./ss-master"

export type EngineDept = "housekeeping" | "housing" | "food" | "support"
export const deptLabel: Record<EngineDept, string> = { housekeeping: "Housekeeping", housing: "Housing", food: "Catering", support: "Support Services" }

/** What created a record. `kind: "form"` points at a form record id. */
export type SourceRef = { kind: "form" | "ncr" | "request" | "task" | "housing" | "event" | "schedule" | "manual"; id: string; ref: string; label?: string }

/* ───────────── Task ───────────── */
export type TaskStatus = "Scheduled" | "Assigned" | "In Progress" | "Completed" | "Verified" | "Cancelled"
export type Task = {
  id: string
  ref: string
  /** Idempotency key: source + form + date + slot. The same key never creates a second task. */
  key: string
  title: string
  dept: EngineDept
  location: string
  source: SourceRef
  /** Form to fill, with the header it opens pre-filled with. */
  formId?: string
  formHeader?: Record<string, string>
  /** Form record this task was completed with. */
  recordId?: string
  role: string
  assignee?: string
  due: string
  priority: "Urgent" | "High" | "Normal"
  parentId?: string
  dependsOn: string[]
  status: TaskStatus
  correlation: string
  createdAt: string
  createdBy: string
  note?: string
  /** Role that checks the work and closes the task (inspection findings); without it, Completed closes it. */
  verifierRole?: string
  /** What was done, recorded on completion. */
  done?: { by: string; at: string; note: string }
}

/* ───────────── Non-conformity / corrective action ───────────── */
export type NcrStatus = "Open" | "Assigned" | "Under Correction" | "Pending Verification" | "Closed" | "Reopened"
export type Severity = "Critical" | "Major" | "Minor"
export type Measurement = { at: string; by: string; role: string; value: string; note: string; withinLimit: boolean }
export type Ncr = {
  id: string
  ref: string
  key: string
  dept: EngineDept
  source: SourceRef & { row?: string; col?: string; reading?: string; limit?: string }
  location: string
  category: string
  severity: Severity
  description: string
  containment: string
  rootCause: string
  preventive: string
  ownerRole: string
  assignee?: string
  due: string
  /** Roles allowed to verify and close (never the contractor for KFMC verification). */
  verifierRoles: string[]
  /** Repeat measurements: new records, the failed reading on the form is never overwritten. */
  repeats: Measurement[]
  correction: string
  evidence: string[]
  status: NcrStatus
  decision?: { by: string; role: string; at: string; result: "Closed" | "Reopened"; comment: string }
  correlation: string
  createdAt: string
  createdBy: string
}

/* ───────────── Service request / work order ───────────── */
export type SrStatus = "New" | "Assigned" | "In Progress" | "Completed" | "Verified" | "Closed" | "Reopened"
export type ServiceRequest = {
  id: string
  ref: string
  key: string
  kind: "Work order" | "Service request"
  fromDept: EngineDept
  toDept: EngineDept
  source?: SourceRef
  ncrId?: string
  location: string
  category: string
  priority: "Urgent" | "High" | "Normal"
  title: string
  description: string
  requesterRole: string
  requester: string
  ownerRole: string
  assignee?: string
  /** Assigned to an outside company; Support only coordinates. */
  external?: string
  /** Resolution target (the SLA). */
  slaDue: string
  /** Response target: someone must be assigned by then (red list). Absent on older records: slaDue applies. */
  responseDue?: string
  /** The SLA targets row the targets came from (service catalogue + SLA targets); absent: the fixed default hours. */
  slaId?: string
  status: SrStatus
  completion?: { by: string; at: string; note: string; photo?: string }
  evidence: string[]
  correlation: string
  createdAt: string
}

/* ───────────── Notifications and audit ───────────── */
export type NoteKind = "task" | "ncr" | "request" | "approval" | "returned" | "critical" | "sla"
export type RecordType = "task" | "ncr" | "request" | "form" | "housing" | "extract" | "operation" | "trolley" | "patient" | "batch" | "stock"
export type EngineNote = { id: string; toRole: string; toPerson?: string; kind: NoteKind; text: string; target: { type: RecordType; id: string }; at: string; read: boolean }
export type AuditEntry = { id: string; at: string; actor: string; role: string; type: RecordType; recordId: string; ref: string; action: string; from?: string; to?: string; comment?: string }

export type EngineDb = { tasks: Task[]; ncrs: Ncr[]; requests: ServiceRequest[]; notes: EngineNote[]; audit: AuditEntry[]; seq: Record<string, number>; backfilled?: boolean }
export type Actor = { role: string; person: string }
export const SYSTEM: Actor = { role: "System", person: "System" }

/* ───────────── Rules (sample values — Pending KFMC confirmation) ───────────── */
/** Hours to correct, by severity. The severity scale and times are samples until KFMC confirms them. */
export const ncrHours: Record<Severity, number> = { Critical: 2, Major: 8, Minor: 24 }
/** Service-level targets in hours, by priority (samples, Pending KFMC). Used only when the service
 * catalogue + SLA targets master data has no row for the request's category and priority. */
export const slaHours: Record<ServiceRequest["priority"], number> = { Urgent: 2, High: 8, Normal: 48 }
/** The response target of a request (older records have only the SLA). */
export const responseDueOf = (r: ServiceRequest) => r.responseDue || r.slaDue
/** Targets for a new request: from the service catalogue + SLA targets, else the fixed hours above. */
export function slaTargets(category: string, priority: ServiceRequest["priority"]): { responseH: number; resolutionH: number; basis: string; slaId?: string } {
  const plan = slaPlanFor(category, priority)
  if (plan) return { responseH: plan.responseH, resolutionH: plan.resolutionH, basis: `SLA ${plan.requestType} ${priority}: ${plan.responseH} h / ${plan.resolutionH} h`, slaId: plan.slaId }
  return { responseH: slaHours[priority], resolutionH: slaHours[priority], basis: `SLA default ${slaHours[priority]} h`, slaId: undefined }
}
export const PENDING = "Pending KFMC confirmation"
/** Roles that receive work for each department's service desk. */
export const deskOwner: Record<EngineDept, string> = { support: "Support Coordinator", housekeeping: "Supervisor", food: "Food Safety Specialist", housing: "Housing Coordinator" }
export const technicians: Record<EngineDept, string[]> = {
  support: ["Support Technician"],
  housekeeping: ["Supervisor", "Team Leader"],
  food: ["Food Safety Team", "Head Chef"],
  housing: ["Maintenance Supervisor"],
}
export const externalProviders = ["Facility maintenance contractor", "Rashid Pest Control", "Logistics provider"]

/** Routed findings: a task is closed when verified (or completed when nobody checks it), an NCR or request when Closed. */
export const taskClosed = (t: Task) => t.status === "Verified" || t.status === "Cancelled" || (t.status === "Completed" && !t.verifierRole)
export function routedItems(db: EngineDb, recordId: string) {
  const tasks = db.tasks.filter((t) => t.key.startsWith(`route:${recordId}:`))
  const ncrs = db.ncrs.filter((n) => n.key.startsWith(`route:${recordId}:`))
  const requests = db.requests.filter((r) => r.key.startsWith(`route:${recordId}:`))
  const total = tasks.length + ncrs.length + requests.length
  const closed = tasks.filter(taskClosed).length + ncrs.filter((n) => n.status === "Closed").length + requests.filter((r) => r.status === "Closed").length
  return { tasks, ncrs, requests, total, closed }
}
export const taskDone = (s: TaskStatus) => s === "Completed" || s === "Verified" || s === "Cancelled"
export const ncrOpen = (n: Ncr) => n.status !== "Closed"
export const srOpen = (r: ServiceRequest) => r.status !== "Closed"
export const isOverdue = (due: string, done: boolean, now = Date.now()) => !done && Boolean(due) && new Date(due).getTime() < now

/* ───────────── Store ───────────── */
export const engineKey = "kfmc-engine-v1"
const EVENT = "kfmc-engine"
const empty = (): EngineDb => ({ tasks: [], ncrs: [], requests: [], notes: [], audit: [], seq: {} })

export function loadEngine(): EngineDb {
  try {
    const data = JSON.parse(localStorage.getItem(engineKey) || "null")
    if (data?.tasks && data?.ncrs) return { ...empty(), ...data }
  } catch {
    /* fall through */
  }
  return empty()
}
function saveEngine(db: EngineDb) {
  // Keep the newest notifications and audit entries so browser storage never fills up.
  const trimmed = { ...db, notes: db.notes.slice(0, 300), audit: db.audit.slice(0, 2000) }
  localStorage.setItem(engineKey, JSON.stringify(trimmed))
  window.dispatchEvent(new Event(EVENT))
}
/** Reads the latest store, applies a change and saves it. Safe to call from any module. */
export function updateEngine(change: (db: EngineDb) => EngineDb): EngineDb {
  const next = change(loadEngine())
  saveEngine(next)
  return next
}
export function useEngine(): EngineDb {
  const [db, setDb] = useState(loadEngine)
  useEffect(() => {
    const sync = () => setDb(loadEngine())
    const storage = (e: StorageEvent) => e.key === engineKey && sync()
    window.addEventListener(EVENT, sync)
    window.addEventListener("storage", storage)
    // Effects declared before this one (e.g. the schedule) may already have written to the store.
    sync()
    return () => {
      window.removeEventListener(EVENT, sync)
      window.removeEventListener("storage", storage)
    }
  }, [])
  return db
}

/* ───────────── Helpers ───────────── */
const now = () => new Date().toISOString()
const hoursFromNow = (h: number) => new Date(Date.now() + h * 3600000).toISOString()
const uid = () => crypto.randomUUID()
function nextRef(db: EngineDb, prefix: string): [string, EngineDb] {
  const n = (db.seq[prefix] || 0) + 1
  return [`${prefix}-${String(n).padStart(4, "0")}`, { ...db, seq: { ...db.seq, [prefix]: n } }]
}
export function audit(db: EngineDb, actor: Actor, type: RecordType, recordId: string, ref: string, action: string, extra: Partial<Pick<AuditEntry, "from" | "to" | "comment">> = {}): EngineDb {
  return { ...db, audit: [{ id: uid(), at: now(), actor: actor.person, role: actor.role, type, recordId, ref, action, ...extra }, ...db.audit] }
}
export function notify(db: EngineDb, toRole: string, kind: NoteKind, text: string, target: EngineNote["target"], toPerson?: string): EngineDb {
  return { ...db, notes: [{ id: uid(), toRole, toPerson, kind, text, target, at: now(), read: false }, ...db.notes] }
}
export const notesFor = (db: EngineDb, role: string, person: string) => db.notes.filter((n) => n.toRole === role && (!n.toPerson || n.toPerson === person))
export const markRead = (ids: string[]) => updateEngine((db) => ({ ...db, notes: db.notes.map((n) => (ids.includes(n.id) ? { ...n, read: true } : n)) }))

/* ───────────── Tasks ───────────── */
export type TaskSpec = Omit<Task, "id" | "ref" | "status" | "createdAt" | "createdBy" | "dependsOn" | "priority" | "correlation"> & Partial<Pick<Task, "status" | "dependsOn" | "priority" | "correlation">>
/** Creates the task once. A second call with the same key returns the existing task unchanged. */
export function ensureTask(db: EngineDb, spec: TaskSpec, actor: Actor = SYSTEM, quiet = false): [Task, EngineDb, boolean] {
  const found = db.tasks.find((t) => t.key === spec.key)
  if (found) return [found, db, false]
  const [ref, withSeq] = nextRef(db, "TSK")
  const task: Task = { priority: "Normal", dependsOn: [], status: spec.assignee ? "Assigned" : "Scheduled", correlation: spec.source.id, ...spec, id: uid(), ref, createdAt: now(), createdBy: actor.person }
  let next = { ...withSeq, tasks: [task, ...withSeq.tasks] }
  next = audit(next, actor, "task", task.id, ref, "Created", { to: task.status, comment: `From ${task.source.kind} ${task.source.ref}` })
  if (!quiet) next = notify(next, task.role, "task", `New task ${ref}: ${task.title}`, { type: "task", id: task.id }, task.assignee)
  return [task, next, true]
}
/** Why a task cannot be completed yet, or "". */
export function taskBlocker(db: EngineDb, task: Task): string {
  const deps = task.dependsOn.map((id) => db.tasks.find((t) => t.id === id)).filter((t): t is Task => Boolean(t) && !taskDone(t!.status))
  if (deps.length) return `Waiting for ${deps.map((t) => t.ref).join(", ")} to be completed first`
  const children = db.tasks.filter((t) => t.parentId === task.id && !taskDone(t.status))
  if (children.length) return `${children.length} required sub-task${children.length === 1 ? " is" : "s are"} still open`
  return ""
}
export function setTaskStatus(db: EngineDb, id: string, status: TaskStatus, actor: Actor, comment = ""): EngineDb {
  const task = db.tasks.find((t) => t.id === id)
  if (!task || task.status === status) return db
  let next = { ...db, tasks: db.tasks.map((t) => (t.id === id ? { ...t, status, note: comment || t.note } : t)) }
  next = audit(next, actor, "task", id, task.ref, status === "Cancelled" ? "Cancelled" : `Status → ${status}`, { from: task.status, to: status, comment })
  return next
}

/* ───────────── NCRs ───────────── */
export type NcrSpec = Pick<Ncr, "key" | "dept" | "source" | "location" | "category" | "severity" | "description" | "ownerRole" | "verifierRoles"> & Partial<Pick<Ncr, "containment" | "correlation" | "repeats" | "correction" | "status">>
export function ensureNcr(db: EngineDb, spec: NcrSpec, actor: Actor = SYSTEM): [Ncr, EngineDb, boolean] {
  const found = db.ncrs.find((n) => n.key === spec.key)
  if (found) return [found, db, false]
  const [ref, withSeq] = nextRef(db, "NCR")
  const ncr: Ncr = { containment: "", rootCause: "", preventive: "", repeats: [], correction: "", evidence: [], status: "Open", correlation: spec.source.id, ...spec, id: uid(), ref, due: hoursFromNow(ncrHours[spec.severity]), createdAt: now(), createdBy: actor.person }
  let next = { ...withSeq, ncrs: [ncr, ...withSeq.ncrs] }
  next = audit(next, actor, "ncr", ncr.id, ref, "Raised", { to: ncr.status, comment: ncr.description })
  next = notify(next, ncr.ownerRole, ncr.severity === "Critical" ? "critical" : "ncr", `${ncr.severity === "Critical" ? "Critical failure · " : ""}${ref} · ${ncr.description}`, { type: "ncr", id: ncr.id })
  if (ncr.severity === "Critical") ncr.verifierRoles.forEach((r) => (next = notify(next, r, "critical", `Critical failure · ${ref} · ${ncr.description}`, { type: "ncr", id: ncr.id })))
  return [ncr, next, true]
}
export function patchNcr(db: EngineDb, id: string, patch: Partial<Ncr>, actor: Actor, action: string, comment = ""): EngineDb {
  const n = db.ncrs.find((x) => x.id === id)
  if (!n) return db
  let next = { ...db, ncrs: db.ncrs.map((x) => (x.id === id ? { ...x, ...patch } : x)) }
  next = audit(next, actor, "ncr", id, n.ref, action, { from: patch.status && patch.status !== n.status ? n.status : undefined, to: patch.status && patch.status !== n.status ? patch.status : undefined, comment })
  return next
}
/** Why the NCR cannot go to verification yet, or "". */
export function ncrReadyBlocker(n: Ncr): string {
  if (n.source.reading && !n.repeats.some((m) => m.withinLimit)) return "Record a repeat measurement within the limit first. The original reading stays on the form."
  if (!n.source.reading && !n.correction.trim()) return "Describe the correction carried out first."
  return ""
}

/* ───────────── Service requests / work orders ───────────── */
export type SrSpec = Pick<ServiceRequest, "key" | "kind" | "fromDept" | "toDept" | "location" | "category" | "priority" | "title" | "description" | "requesterRole" | "requester"> & Partial<Pick<ServiceRequest, "source" | "ncrId" | "correlation" | "evidence">>
export function ensureRequest(db: EngineDb, spec: SrSpec, actor: Actor = SYSTEM): [ServiceRequest, EngineDb, boolean] {
  const found = db.requests.find((r) => r.key === spec.key)
  if (found) return [found, db, false]
  const [ref, withSeq] = nextRef(db, spec.kind === "Work order" ? "WO" : "SR")
  const sla = slaTargets(spec.category, spec.priority)
  const sr: ServiceRequest = { evidence: [], correlation: spec.source?.id || spec.key, ...spec, id: uid(), ref, ownerRole: deskOwner[spec.toDept], slaDue: hoursFromNow(sla.resolutionH), ...(sla.slaId ? { responseDue: hoursFromNow(sla.responseH), slaId: sla.slaId } : {}), status: "New", createdAt: now() }
  let next = { ...withSeq, requests: [sr, ...withSeq.requests] }
  next = audit(next, actor, "request", sr.id, ref, "Raised", { to: "New", comment: `${deptLabel[sr.fromDept]} → ${deptLabel[sr.toDept]} · ${sr.title}${sla.slaId ? ` · ${sla.basis}` : ""}` })
  next = notify(next, sr.ownerRole, "request", `${sr.kind} ${ref} from ${deptLabel[sr.fromDept]}: ${sr.title}`, { type: "request", id: sr.id })
  return [sr, next, true]
}
export function patchRequest(db: EngineDb, id: string, patch: Partial<ServiceRequest>, actor: Actor, action: string, comment = ""): EngineDb {
  const r = db.requests.find((x) => x.id === id)
  if (!r) return db
  let next = { ...db, requests: db.requests.map((x) => (x.id === id ? { ...x, ...patch } : x)) }
  next = audit(next, actor, "request", id, r.ref, action, { from: patch.status && patch.status !== r.status ? r.status : undefined, to: patch.status && patch.status !== r.status ? patch.status : undefined, comment })
  return next
}

/** Raises one notification per overdue item (NCR, request SLA) — at most once per item. */
export function escalateOverdue(db: EngineDb): EngineDb {
  let next = db
  const flagged = new Set(db.notes.filter((n) => n.kind === "sla").map((n) => n.target.id))
  db.ncrs.filter((n) => ncrOpen(n) && isOverdue(n.due, false) && !flagged.has(n.id)).forEach((n) => {
    next = notify(next, n.ownerRole, "sla", `${n.ref} is overdue · ${n.description}`, { type: "ncr", id: n.id })
  })
  db.requests.filter((r) => ["New", "Assigned", "In Progress", "Reopened"].includes(r.status) && isOverdue(r.slaDue, false) && !flagged.has(r.id)).forEach((r) => {
    next = notify(next, r.ownerRole, "sla", `SLA breached · ${r.ref} · ${r.title}`, { type: "request", id: r.id })
  })
  return next
}

/* ───────────── Cross-module navigation ───────────── */
/** Screen that shows each record type, by shell. Forms and housing requests open in their own modules. */
export const OPEN_EVENT = "kfmc-open-record"
export const OPEN_KEY = "kfmc-open-record"
export type OpenTarget = { type: RecordType | "start"; id: string; header?: Record<string, string> }
/** Asks the current workspace to show a record (it switches to the right screen). */
export function openRecord(target: OpenTarget) {
  sessionStorage.setItem(OPEN_KEY, JSON.stringify(target))
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: target }))
}
/** The record a screen should open on arrival (read once). */
export function takeOpen(types: OpenTarget["type"][]): OpenTarget | null {
  try {
    const t = JSON.parse(sessionStorage.getItem(OPEN_KEY) || "null") as OpenTarget | null
    if (t && types.includes(t.type)) {
      sessionStorage.removeItem(OPEN_KEY)
      return t
    }
  } catch {
    /* ignore */
  }
  return null
}

/** Everything linked to a correlation id (one source form, one event…). */
export function linked(db: EngineDb, correlation: string) {
  return {
    tasks: db.tasks.filter((t) => t.correlation === correlation),
    ncrs: db.ncrs.filter((n) => n.correlation === correlation),
    requests: db.requests.filter((r) => r.correlation === correlation),
  }
}
