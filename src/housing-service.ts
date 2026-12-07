/**
 * Every Housing state change goes through here (section 5): each function checks the role
 * against the permission matrix, changes units, residents, requests, movements and the waiting
 * list together, and writes the audit trail and notifications in the same step. Screens only
 * call these functions and save the database they return, so the Daily Report and the
 * Dashboard always read the same source.
 */
import { ensureTask, updateEngine } from "./engine"
import { emit } from "./events"
import { requestApproval } from "./ss-data"
import {
  R_ADMIN, R_COORD, R_HPRR, R_HR, R_MAINT, R_PLAN, R_RESIDENT, R_SUP,
  actsOn, ccList, currentSigners, nextRegisterRef, stagesFor, unitName, unpaidBills, officialTitle, billTotal, utilityTypes, defaultDue,
  type BillLine, type UtilityBill,
  type HousingAudit, type HousingDb, type HousingRequest, type HousingSettings, type Inspection, type InspectionItem, type MaintCategory, type MaintRequest,
  type Movement, type MovementType, type Photo, type PlanDecision, type Resident, type ResidentDoc, type DocType, type Unit, type UnitStatus, type UnitUse, type WaitingEntry,
} from "./housing-data"
import { MANAGER, availability, can, compareInspection, baselineFor, denied, docBlockers, docStatus, eligibility, profileFor, slaOf } from "./housing-rules"

export type Actor = { role: string; person: string }
export type Out = { db: HousingDb; error?: string; msg?: string }
const fail = (db: HousingDb, error: string): Out => ({ db, error })
const now = () => new Date().toISOString()
const todayIso = () => now().slice(0, 10)
const uid = () => crypto.randomUUID()

/* ───────────── Shared helpers ───────────── */
export function addAudit(db: HousingDb, actor: Actor, entity: HousingAudit["entity"], entityId: string, ref: string, action: string, extra: Partial<Pick<HousingAudit, "from" | "to" | "comment">> = {}): HousingDb {
  return { ...db, audit: [{ id: uid(), at: now(), by: actor.person, role: actor.role, entity, entityId, ref, action, ...extra }, ...db.audit] }
}
export function addNotice(db: HousingDb, to: string, text: string, ref?: string, residentId?: string, key?: string): HousingDb {
  if (key && db.notices.some((n) => n.key === key)) return db
  return { ...db, notices: [{ id: uid(), to, text, ref, at: now(), residentId, key }, ...db.notices] }
}
const residentOf = (db: HousingDb, id?: string) => db.residents.find((r) => r.id === id)
const setReq = (db: HousingDb, q: HousingRequest): HousingDb => ({ ...db, requests: db.requests.map((x) => (x.id === q.id ? q : x)) })
function setUnit(db: HousingDb, actor: Actor, unitId: string, patch: Partial<Unit>, why: string): HousingDb {
  const u = db.units.find((x) => x.id === unitId)
  if (!u) return db
  const next = { ...db, units: db.units.map((x) => (x.id === unitId ? { ...x, ...patch, ...(patch.status && patch.status !== x.status ? { since: todayIso() } : {}) } : x)) }
  return patch.status && patch.status !== u.status ? addAudit(next, actor, "unit", unitId, unitName(db, unitId), why, { from: u.status, to: patch.status }) : next
}
const step = (q: HousingRequest, actor: Actor, decision: string, note?: string, stage = q.stage) => ({ ...q, log: [...q.log, { stage, label: stagesFor(q.kind)[stage]?.label || "", by: actor.person, role: actor.role, at: now(), decision, note: note || undefined }] })
function logReq(db: HousingDb, actor: Actor, q: HousingRequest, action: string, note?: string): HousingDb {
  return addAudit(setReq(db, q), actor, "request", q.id, q.ref, action, note ? { comment: note } : {})
}
/** Tell whoever signs the request's current stage. */
function notifySigners(db: HousingDb, q: HousingRequest, text: string): HousingDb {
  let d = db
  currentSigners(q).forEach((role) => {
    if (role === R_RESIDENT) d = addNotice(d, R_RESIDENT, `${residentOf(d, q.residentId)?.name}: ${text}`, q.ref, q.residentId)
    else d = addNotice(d, role, text, q.ref)
  })
  return d
}
const tellResident = (db: HousingDb, q: { residentId: string; ref: string }, text: string) => addNotice(db, R_RESIDENT, `${residentOf(db, q.residentId)?.name}: ${text}`, q.ref, q.residentId)
function reserve(db: HousingDb, actor: Actor, unitId: string, q: HousingRequest): HousingDb {
  const u = db.units.find((x) => x.id === unitId)!
  if (u.status === "Reserved") return db
  return setUnit(db, actor, unitId, { status: "Reserved", heldFrom: u.status }, `Reserved for ${q.ref}`)
}
/** Give a held unit back: Reserved → its earlier status (vacant or ready). */
export function releaseUnit(db: HousingDb, actor: Actor, unitId: string | undefined, why: string): HousingDb {
  const u = db.units.find((x) => x.id === unitId)
  if (!u || u.status !== "Reserved") return db
  return setUnit(db, actor, u.id, { status: u.heldFrom || "Vacant", heldFrom: undefined }, why)
}
const mustAct = (db: HousingDb, q: HousingRequest, actor: Actor) => {
  const me = db.residents.find((r) => r.name === actor.person)
  return actsOn(q, actor.role, me?.id) ? "" : `${actor.role} can't act on ${q.ref} at “${stagesFor(q.kind)[q.stage]?.label}” — waiting for ${currentSigners(q).join(" or ")}`
}

/* ───────────── Submit / resubmit (Form 8.5, 8.3) ───────────── */
export function submitRequest(db: HousingDb, actor: Actor, draft: Omit<HousingRequest, "id" | "ref" | "status" | "stage" | "log" | "createdAt" | "createdBy">, newResident?: Resident): Out {
  const own = actor.role === R_RESIDENT
  if (!(own ? can(actor.role, "request.create.own") : can(actor.role, "request.create.any"))) return fail(db, denied(actor.role, "create requests"))
  let d = newResident ? { ...db, residents: [...db.residents, newResident] } : db
  const r = residentOf(d, draft.residentId)
  if (!r) return fail(db, "Choose the resident.")
  if (own && r.name !== actor.person) return fail(db, "Residents can only submit their own requests.")
  if (draft.kind === "Accommodation" && own) return fail(db, "Accommodation requests are registered by the Housing Coordinator.")
  const open = d.requests.find((q) => q.residentId === r.id && q.status === "In progress" && (q.kind === "Evacuation") === (draft.kind === "Evacuation"))
  if (open) return fail(db, `${r.name} already has ${open.ref} in progress.`)
  if (draft.kind !== "Evacuation" && d.waiting.some((w) => w.residentId === r.id && (w.action === "Pending" || w.action === "Planned"))) return fail(db, `${r.name} is already on the waiting list.`)
  if (draft.kind === "Relocation" && !r.unitId) return fail(db, "A relocation needs a resident who is currently housed — use an accommodation request for someone outside housing.")
  if (draft.kind === "Evacuation" && !r.unitId) return fail(db, "Only a housed resident can evacuate a unit.")
  const seq = d.seq + 1
  const q: HousingRequest = { ...draft, id: uid(), ref: `HR-${new Date().getFullYear()}-${String(seq).padStart(4, "0")}`, currentUnit: r.unitId ? unitName(d, r.unitId) : "Outside housing", currentUnitId: r.unitId, status: "In progress", stage: 1, log: [], createdAt: now(), createdBy: actor.person, createdByRole: actor.role }
  const filed = step(q, actor, "Submitted", own ? undefined : actor.role === R_COORD ? "Registered on behalf of the resident" : undefined, 0)
  d = { ...d, seq, requests: [filed, ...d.requests] }
  d = addAudit(d, actor, "request", q.id, q.ref, `${q.kind} request submitted`)
  d = notifySigners(d, filed, `${q.ref} · ${q.kind} — ${stagesFor(q.kind)[1].label} needed`)
  return { db: d, msg: `${q.ref} submitted · ${stagesFor(q.kind)[1].roles[0]} notified` }
}
export function resubmit(db: HousingDb, actor: Actor, q: HousingRequest, patch: Partial<HousingRequest>, note: string): Out {
  if (q.stage !== 0 || q.status !== "In progress") return fail(db, "Only a returned request can be resubmitted.")
  const block = mustAct(db, q, actor)
  if (block) return fail(db, block)
  const next = { ...step({ ...q, ...patch }, actor, "Corrected & resubmitted", note, 0), stage: 1 }
  let d = logReq(db, actor, next, "Corrected and resubmitted", note)
  d = notifySigners(d, next, `${q.ref} was corrected and resubmitted`)
  return { db: d, msg: `${q.ref} resubmitted` }
}

/* ───────────── Approver stages: approve / return / reject (fix #8) ───────────── */
export type Decision = { note?: string; plan?: PlanDecision; unitId?: string; overrideReason?: string }
export function returnRequest(db: HousingDb, actor: Actor, q: HousingRequest, note: string): Out {
  const st = stagesFor(q.kind)[q.stage]
  if (!st?.approver) return fail(db, "This stage can't be returned.")
  const block = mustAct(db, q, actor)
  if (block) return fail(db, block)
  if (!note.trim()) return fail(db, "A comment is required to return the request for correction.")
  let d = db
  let next: HousingRequest = { ...step(q, actor, "Returned for correction", note), stage: q.stage - 1, returned: { from: q.stage, by: actor.person, role: actor.role, at: now(), note } }
  // Planning re-picks the unit when HPRR returns it.
  if (q.kind !== "Evacuation" && q.stage === 3 && q.planUnitId) {
    d = releaseUnit(d, actor, q.planUnitId, `Released — ${q.ref} returned to Planning`)
    next = { ...next, planUnitId: undefined, planDecision: undefined, override: undefined }
  }
  d = logReq(d, actor, next, `Returned to “${stagesFor(q.kind)[next.stage].label}”`, note)
  d = notifySigners(d, next, `${q.ref} returned for correction by ${actor.role}: ${note}`)
  return { db: d, msg: `${q.ref} returned to ${stagesFor(q.kind)[next.stage].label}` }
}
export function rejectRequest(db: HousingDb, actor: Actor, q: HousingRequest, note: string): Out {
  const st = stagesFor(q.kind)[q.stage]
  if (!st?.approver) return fail(db, "This stage can't reject.")
  const block = mustAct(db, q, actor)
  if (block) return fail(db, block)
  if (!note.trim()) return fail(db, "A comment is required to reject.")
  let d = releaseUnit(db, actor, q.assignment?.unitId || q.planUnitId, `Released — ${q.ref} rejected`)
  const next: HousingRequest = { ...step(q, actor, "Rejected", note), status: "Rejected" }
  d = logReq(d, actor, next, "Rejected", note)
  d = tellResident(d, q, `${q.ref} was rejected by the ${officialTitle(actor.role)}: ${note}`)
  return { db: d, msg: `${q.ref} rejected · resident notified` }
}
export function approve(db: HousingDb, actor: Actor, q: HousingRequest, x: Decision = {}): Out {
  const block = mustAct(db, q, actor)
  if (block) return fail(db, block)
  const r = residentOf(db, q.residentId)!
  let d = db
  if (q.kind === "Evacuation") {
    if (q.stage !== 2) return fail(db, "Nothing to approve at this stage.")
    const bills = unpaidBills(db, r.id)
    if (bills.length) return fail(db, `Not cleared until utility bills are paid (8.10 §6): ${bills.map((b) => `${b.month} SAR ${billTotal(b)}`).join(", ")}`)
    const next = { ...step(q, actor, "Cleared", x.note), stage: 3 }
    d = logReq(d, actor, next, "Housing clearance signed", x.note)
    d = notifySigners(d, next, `${q.ref} cleared — endorse and hand over the keys`)
    return { db: d, msg: `${q.ref} cleared` }
  }
  if (q.stage === 1) {
    const docs = docBlockers(db, q, r)
    if (docs.length) return fail(db, `Documents block the recommendation: ${docs.join(", ")}`)
    const next = { ...step(q, actor, "Recommended", x.note), stage: 2 }
    d = logReq(d, actor, next, "Supervisor recommendation signed", x.note)
    d = notifySigners(d, next, `${q.ref} · ${q.kind} — planning recommendation needed`)
    return { db: d, msg: `${q.ref} recommended · Planning Unit Head notified` }
  }
  if (q.stage === 2) {
    if (!x.plan) return fail(db, "Choose the planning decision.")
    const placing = x.plan === "Accommodate" || x.plan === "Relocate"
    if (placing) {
      const u = db.units.find((v) => v.id === x.unitId)
      if (!u) return fail(db, "Choose the unit to recommend.")
      const busy = availability(db, u, q)
      if (busy) return fail(db, busy)
      const issues = eligibility(db, q, r, u)
      if (issues.length) return fail(db, `Not eligible: ${issues.join("; ")}. Only the HPRR Dept. Chairperson can override.`)
      d = reserve(d, actor, u.id, q)
    }
    const next = { ...step(q, actor, x.plan, placing ? `Unit ${unitName(db, x.unitId)}${x.note ? ` · ${x.note}` : ""}` : x.note), stage: 3, planDecision: x.plan, planUnitId: placing ? x.unitId : undefined }
    d = logReq(d, actor, next, `Planning: ${x.plan}`, placing ? unitName(db, x.unitId) : x.note)
    d = notifySigners(d, next, `${q.ref} · Planning recommends: ${x.plan} — HPRR approval needed`)
    return { db: d, msg: `${q.ref} · ${x.plan}` }
  }
  if (q.stage === 3) {
    let next: HousingRequest = { ...q }
    if (x.unitId && x.unitId !== q.planUnitId) {
      const u = db.units.find((v) => v.id === x.unitId)!
      const busy = availability(db, u, q)
      if (busy) return fail(db, busy)
      const issues = q.override?.unitId === u.id ? [] : eligibility(db, q, r, u)
      if (issues.length && !can(actor.role, "override.eligibility")) return fail(db, `Not eligible: ${issues.join("; ")}`)
      if (issues.length && !x.overrideReason?.trim()) return fail(db, "Give the reason for overriding the eligibility rules.")
      if (issues.length) {
        // Support Services brief 4.1: the HPRR Chairperson requests the override; the SS Director approves it.
        const a = requestApproval({ key: `override:${q.id}:${u.id}`, kind: "Eligibility override", dept: "housing", title: `${q.ref} · ${unitName(db, u.id)}`, detail: `${x.overrideReason} · ${issues.join("; ")}`, payload: { requestId: q.id, unitId: u.id, reason: x.overrideReason! } }, actor)
        d = addAudit(d, actor, "request", q.id, q.ref, "Eligibility override requested from the SS Director", { to: unitName(db, u.id), comment: `${a.ref} · ${x.overrideReason}` })
        return { db: d, msg: `${q.ref}: override ${a.ref} sent to the Support Services Director — approve again once it is approved` }
      }
      d = releaseUnit(d, actor, q.planUnitId, `Released — ${q.ref} changed to another unit`)
      d = reserve(d, actor, u.id, q)
      next = { ...next, planUnitId: u.id }
    }
    const plan = next.planDecision
    if (plan === "Accommodate" || plan === "Relocate") {
      next = { ...step(next, actor, "Approved", x.note), stage: 4 }
      d = logReq(d, actor, next, "HPRR approval", x.note)
      d = notifySigners(d, next, `${q.ref} approved — fill the ${q.kind === "Relocation" ? "Relocation Accommodation Form" : "Accommodation Form (8.15)"}`)
      return { db: d, msg: `${q.ref} approved · Housing Coordinator to assign the unit` }
    }
    if (plan === "Not available – waiting list") {
      const entry: WaitingEntry = { id: uid(), workOrder: "", residentId: r.id, name: r.name, empNo: r.kfmcId, currentUnit: r.unitId ? unitName(d, r.unitId) : "Outside housing", hireDate: r.arrival, requestType: q.requiredUnit || q.kind, action: "Pending", score: Math.min(20, Math.max(1, Math.round((Date.now() - new Date(r.arrival).getTime()) / (365 * 86400000)) + 2)), unitPlan: "", requestRef: q.ref, requestId: q.id, addedAt: todayIso(), hospital: d.groups.find((g) => g.id === q.requiredGroup)?.hospital }
      next = { ...step(next, actor, "Approved", x.note), status: "Waiting list", waitingId: entry.id }
      d = logReq({ ...d, waiting: [entry, ...d.waiting] }, actor, next, "HPRR approval · added to waiting list", x.note)
      d = addAudit(d, actor, "waiting", entry.id, q.ref, "Added to waiting list")
      d = tellResident(d, q, `${q.ref}: no suitable unit now — you are on the waiting list (score ${entry.score}).`)
      return { db: d, msg: `${q.ref} approved · added to the waiting list` }
    }
    next = { ...step(next, actor, "Approved", x.note), status: "Declined" }
    d = logReq(d, actor, next, "HPRR approval · keeps current unit", x.note)
    d = tellResident(d, q, `${q.ref}: relocation not approved — you keep your current unit.`)
    return { db: d, msg: `${q.ref} closed · resident keeps the current unit` }
  }
  if (q.stage === 5) {
    const unitId = q.assignment?.unitId
    if (!unitId) return fail(db, "No unit assigned.")
    let next: HousingRequest = { ...step(q, actor, "Approved · cc sent", x.note), stage: 6, adminApproval: { by: actor.person, at: now(), cc: ccList } }
    const form = q.kind === "Relocation" ? "Relocation Accommodation Form" : "Accommodation Form (8.15)"
    ccList.forEach((to) => (d = addNotice(d, to, `Copy: ${form} ${q.assignment!.reference} approved — ${r.name} (${r.kfmcId}) · ${unitName(d, unitId)} · ${q.assignment!.processType} on ${q.assignment!.arrivalDate}${q.assignment!.arrivalTime ? ` ${q.assignment!.arrivalTime}` : ""}`, q.ref)))
    d = tellResident(d, q, `your unit ${unitName(d, unitId)} is approved — it is being made ready; you will be told when to receive it.`)
    d = startMakeReady(d, actor, unitId, "Move-in", next)
    next = { ...next }
    d = logReq(d, actor, next, "Final approval · cc list notified · make-ready started", x.note)
    return { db: d, msg: `${q.ref} approved · copies sent · make-ready task for the Maintenance Supervisor` }
  }
  return fail(db, "Nothing to approve at this stage.")
}

/* ───────────── Form 8.15 / Relocation Accommodation Form (fixes #5, #6) ───────────── */
export type AssignForm = NonNullable<HousingRequest["assignment"]>
export function assignUnit(db: HousingDb, actor: Actor, q: HousingRequest, form: AssignForm): Out {
  if (q.stage !== 4) return fail(db, "The request is not at the assignment stage.")
  const block = mustAct(db, q, actor)
  if (block) return fail(db, block)
  const r = residentOf(db, q.residentId)!
  const u = db.units.find((x) => x.id === form.unitId)
  if (!u) return fail(db, "Choose the unit.")
  const busy = availability(db, u, q)
  if (busy) return fail(db, busy)
  const issues = eligibility(db, { ...q, statedFamily: form.familyMembers }, r, u)
  if (issues.length && q.override?.unitId !== u.id) return fail(db, `Blocked: ${issues.join("; ")}. Only the HPRR Dept. Chairperson can override, with a reason.`)
  if (!form.workOrder || !form.arrivalDate || !form.emergencyName || !form.emergencyMobile) return fail(db, "Work order, date, emergency contact name and mobile are required.")
  let d = db
  if (q.planUnitId && q.planUnitId !== u.id) d = releaseUnit(d, actor, q.planUnitId, `Released — ${q.ref} assigned to another unit`)
  d = reserve(d, actor, u.id, q)
  const next = { ...step(q, actor, "Unit assigned", `${unitName(d, u.id)} · ${form.processType}`), stage: 5, planUnitId: u.id, assignment: form }
  d = logReq(d, actor, next, `${q.kind === "Relocation" ? "Relocation" : "Accommodation"} form filled · ${form.processType}`, unitName(d, u.id))
  d = notifySigners(d, next, `${q.ref} · ${unitName(d, u.id)} assigned — final approval needed`)
  return { db: d, msg: `${q.ref} · unit assigned · sent for final approval` }
}

/* ───────────── Make-ready (feature A) ───────────── */
export const MAKE_READY_ITEMS = ["AC", "Plumbing", "Electrical", "Doors & locks", "Paint", "Pest control", "Cleaning", "Keys count", "Meter readings"]
export function startMakeReady(db: HousingDb, actor: Actor, unitId: string, reason: "Move-in" | "Turnover", q?: HousingRequest): HousingDb {
  const u = db.units.find((x) => x.id === unitId)
  if (!u) return db
  const n = db.turnarounds.length + db.units.filter((x) => x.makeReady).length + 100
  const mr = { id: uid(), ref: `MR-${new Date().getFullYear()}-${String(n).padStart(4, "0")}`, reason, requestId: q?.id, requestRef: q?.ref, started: now() }
  let d = setUnit(db, actor, unitId, { status: "Make-ready", makeReady: mr, heldFrom: undefined }, reason === "Move-in" ? `Make-ready for ${q?.ref}` : "Make-ready after move-out")
  d = addNotice(d, R_MAINT, `${mr.ref} · make-ready ${unitName(d, unitId)}${q ? ` for ${q.ref}` : " (turnover)"} — checklist and photos due in ${d.settings.sla.makeready || 3} working days`, mr.ref)
  // Housekeeping cleans the unit (package 6 link); the Maintenance Supervisor's checklist confirms it.
  try {
    const name = unitName(d, unitId)
    updateEngine((e) => ensureTask(e, { key: `housing:makeready:${mr.id}:clean`, title: `Unit cleaning · ${name}`, dept: "housekeeping", location: name, source: { kind: "housing", id: q?.id || unitId, ref: q?.ref || mr.ref, label: `Make-ready ${mr.ref}` }, correlation: mr.id, role: "Supervisor", due: new Date(Date.now() + 24 * 3600000).toISOString(), priority: "High", note: `${mr.ref} · ${reason}. Confirmed on the Maintenance Supervisor's make-ready checklist.` }, actor)[1])
  } catch {
    /* engine unavailable — the housing checklist still covers cleaning */
  }
  return d
}
export type MakeReadyForm = { checklist: Record<string, { ok: boolean; note?: string }>; meters: { electricity: string; water: string }; keys: number; photos: Photo[] }
export function completeMakeReady(db: HousingDb, actor: Actor, unitId: string, f: MakeReadyForm): Out {
  if (actor.role !== R_MAINT) return fail(db, denied(actor.role, "complete make-ready"))
  const u = db.units.find((x) => x.id === unitId)
  if (!u?.makeReady || u.status !== "Make-ready") return fail(db, "This unit is not in make-ready.")
  const open = MAKE_READY_ITEMS.filter((i) => !f.checklist[i]?.ok)
  if (open.length) return fail(db, `Tick every checklist item: ${open.join(", ")}`)
  if (!f.photos.length) return fail(db, "Add at least one photo of the unit.")
  if (!f.meters.electricity || !f.meters.water) return fail(db, "Record the electricity and water meter readings.")
  if (!(f.keys > 0)) return fail(db, "Record the number of keys.")
  const mr = { ...u.makeReady, ...f, doneBy: actor.person, done: now() }
  let d = setUnit(db, actor, unitId, { status: "Ready", makeReady: undefined }, `${mr.ref} complete — unit ready`)
  d = { ...d, turnarounds: [{ unitId, ref: mr.ref, reason: mr.reason, started: mr.started, done: mr.done }, ...d.turnarounds] }
  const q = d.requests.find((x) => x.id === mr.requestId && x.status === "In progress" && x.stage === 6)
  if (q) {
    const next = { ...step(q, actor, "Unit ready", `Checklist complete · ${f.photos.length} photo(s) · meters E ${f.meters.electricity} / W ${f.meters.water} · ${f.keys} keys`), stage: 7 }
    d = logReq(d, actor, next, "Make-ready complete")
    d = tellResident(d, q, `your unit ${unitName(d, unitId)} is ready — sign the housing terms (8.10) and receive the keys.`)
    d = addNotice(d, R_COORD, `${q.ref} · ${unitName(d, unitId)} is ready for handover`, q.ref)
  }
  return { db: d, msg: `${unitName(d, unitId)} ready${q ? ` · ${q.ref} handover unlocked` : ""}` }
}

/* ───────────── Handover: 8.10 + 8.6 + check-in, Supervisor countersigns (fix #10, feature B) ───────────── */
export type HandoverForm = { pledge: boolean; received: string; unf: { noFurniture: boolean; noAppliances: boolean; notes: string }; items: InspectionItem[]; meters: { electricity: string; water: string }; keys: number; photos: Photo[] }
export function residentHandover(db: HousingDb, actor: Actor, q: HousingRequest, f: HandoverForm): Out {
  if (q.stage !== 7 || q.handover?.residentSign) return fail(db, "The resident part of the handover is not open.")
  const block = mustAct(db, q, actor)
  if (block) return fail(db, block)
  const u = db.units.find((x) => x.id === q.assignment?.unitId)!
  if (u.status !== "Ready") return fail(db, `${unitName(db, u.id)} is ${u.status.toLowerCase()} — keys are handed over only when the unit is Ready.`)
  if (!f.pledge) return fail(db, "The resident must accept the housing terms (8.10).")
  if (!u.furnished && !(f.unf.noFurniture || f.unf.noAppliances)) return fail(db, "Complete the unfurnished unit acknowledgement (8.6).")
  if (!f.meters.electricity || !f.meters.water) return fail(db, "Record the meter readings on the check-in inspection.")
  const r = residentOf(db, q.residentId)!
  const sign = { by: actor.role === R_RESIDENT ? actor.person : `${r.name} (signed by ${actor.person}, ${actor.role})`, role: actor.role, at: now() }
  const insp: Inspection = { id: uid(), unitId: u.id, residentId: r.id, kind: "Check-in", requestId: q.id, at: now(), items: f.items, meters: f.meters, keys: f.keys, photos: f.photos, by: actor.person, residentSign: sign }
  const next: HousingRequest = { ...step(q, actor, "Resident signed 8.10 / 8.6 · check-in", `${f.items.filter((i) => i.condition !== "Good").length} item(s) noted · ${f.keys} keys`), pledgeSigned: true, receivedDate: f.received, unfurnished: u.furnished ? undefined : { ...f.unf, residentSign: sign }, handover: { residentSign: sign, checkInId: insp.id } }
  let d = { ...db, inspections: [insp, ...db.inspections] }
  d = addAudit(d, actor, "inspection", insp.id, q.ref, "Check-in inspection signed by the resident")
  d = logReq(d, actor, next, "Housing terms (8.10) and 8.6 signed")
  d = notifySigners(d, next, `${q.ref} · ${unitName(d, u.id)} — countersign the 8.6 and the check-in inspection`)
  return { db: d, msg: `${q.ref} · signed · Housing Supervisor to countersign` }
}
export function declineUnit(db: HousingDb, actor: Actor, q: HousingRequest, note: string): Out {
  if (q.stage !== 7 || q.handover?.residentSign) return fail(db, "The unit can only be declined before signing.")
  const block = mustAct(db, q, actor)
  if (block) return fail(db, block)
  if (!note.trim()) return fail(db, "Give the reason the unit is declined.")
  const r = residentOf(db, q.residentId)!
  const unitId = q.assignment!.unitId
  let d = db
  const existing = d.waiting.find((w) => w.id === q.waitingId || w.requestId === q.id)
  const entry: WaitingEntry = existing ? { ...existing, action: "Rejected by resident", unitPlan: unitName(d, unitId), unitPlanId: unitId } : { id: uid(), workOrder: q.assignment?.workOrder || "", residentId: r.id, name: r.name, empNo: r.kfmcId, currentUnit: r.unitId ? unitName(d, r.unitId) : "Outside housing", hireDate: r.arrival, requestType: q.requiredUnit || q.kind, action: "Rejected by resident", score: 0, unitPlan: unitName(d, unitId), unitPlanId: unitId, requestRef: q.ref, requestId: q.id, addedAt: todayIso() }
  d = { ...d, waiting: existing ? d.waiting.map((w) => (w.id === existing.id ? entry : w)) : [entry, ...d.waiting] }
  const next: HousingRequest = { ...step(q, actor, "Unit declined by resident", note), status: "Declined" }
  d = logReq(d, actor, next, "Resident rejected the plan", note)
  d = addNotice(d, R_PLAN, `${q.ref}: ${r.name} declined ${unitName(d, unitId)} — “${note}” (Waiting List · Reject plan)`, q.ref)
  return { db: d, msg: `${q.ref} · plan rejected by the resident · unit stays ready for another allocation` }
}
export function countersignHandover(db: HousingDb, actor: Actor, q: HousingRequest, supervisorName: string): Out {
  if (q.stage !== 7 || !q.handover?.residentSign) return fail(db, "The resident has not signed yet.")
  const block = mustAct(db, q, actor)
  if (block) return fail(db, block)
  if (!supervisorName.trim()) return fail(db, "Enter the Housing Supervisor's name for the 8.6 countersignature.")
  const sign = { by: actor.person, role: actor.role, at: now() }
  let d: HousingDb = { ...db, inspections: db.inspections.map((i) => (i.id === q.handover!.checkInId ? { ...i, supervisorSign: sign } : i)) }
  const signed: HousingRequest = { ...q, handover: { ...q.handover, supervisorSign: sign }, unfurnished: q.unfurnished ? { ...q.unfurnished, supervisorSign: { ...sign, name: supervisorName } } : undefined }
  return completeAccommodation(d, actor, signed)
}
/** Section 5: one transaction when an accommodation / relocation completes. */
function completeAccommodation(db: HousingDb, actor: Actor, q: HousingRequest): Out {
  const r = residentOf(db, q.residentId)!
  const a = q.assignment!
  const newUnit = a.unitId
  const oldUnit = r.unitId
  const type: MovementType = a.processType === "Relocation" ? "Relocation" : a.processType === "New Arrival" ? "New arrival" : "Live-In"
  const p = profileFor(q, r)
  let d = db
  const mv: Movement = { id: uid(), residentId: r.id, from: oldUnit ? unitName(d, oldUnit) : "—", fromUnitId: oldUnit, to: unitName(d, newUnit), toUnitId: newUnit, type, date: q.receivedDate || todayIso(), ref: q.ref, refNo: nextRegisterRef(d), workOrder: a.workOrder, pe: "", status: "COMP" }
  d = { ...d, movements: [mv, ...d.movements] }
  d = addAudit(d, actor, "movement", mv.id, `REF# ${mv.refNo}`, `${type} recorded`, { to: mv.to })
  d = setUnit(d, actor, newUnit, { status: "Occupied", residentId: r.id, makeReady: undefined, heldFrom: undefined, lastResidentId: undefined }, `${r.name} moved in (${q.ref})`)
  if (oldUnit) d = setUnit(d, actor, oldUnit, { status: "Vacant – pending check-out", residentId: undefined, lastResidentId: r.id }, `${r.name} moved out (${q.ref}) — check-out inspection pending`)
  const marital = p.marital === "Married" && r.marital !== "Married"
  const updated: Resident = { ...r, unitId: newUnit, ...(p.marital === "Married" ? { marital: "Married" as const, family: a.familyMembers || p.family } : {}) }
  d = { ...d, residents: d.residents.map((x) => (x.id === r.id ? updated : x)) }
  if (marital || (p.marital === "Married" && r.family !== updated.family)) d = addAudit(d, actor, "resident", r.id, r.name, "Marital status / family size updated from the request", { from: `${r.marital}${r.family ? `, ${r.family}` : ""}`, to: `Married, ${updated.family}` })
  d = { ...d, waiting: d.waiting.map((w) => (w.requestId === q.id || w.id === q.waitingId ? { ...w, action: "Done" as const, unitPlan: unitName(d, newUnit), unitPlanId: newUnit } : w)) }
  const next: HousingRequest = { ...step(q, actor, "Countersigned · completed", `8.6 and check-in countersigned`), status: "Completed" }
  d = logReq(d, actor, next, "Completed — unit handed over")
  ccList.forEach((to) => (d = addNotice(d, to, `${type}: ${r.name} (${r.kfmcId}) received ${unitName(d, newUnit)} on ${mv.date} · REF# ${mv.refNo}`, q.ref)))
  d = tellResident(d, q, `welcome to ${unitName(d, newUnit)}. Your check-in inspection is saved under My unit.`)
  // Food v2 (5.2): the movement enables the person's staff-meal entitlement by KFMC ID.
  emit("housing.movement_completed", { kfmcId: r.kfmcId, name: r.name, type, date: mv.date, ref: q.ref }, actor, { type: "housing", id: q.id, ref: q.ref })
  if (oldUnit) d = addNotice(d, R_SUP, `${unitName(d, oldUnit)} vacated by ${r.name} — check-out inspection needed`, q.ref)
  return { db: d, msg: `${q.ref} completed · ${r.name} moved in · Movement Log REF# ${mv.refNo}${oldUnit ? ` · ${unitName(d, oldUnit)} pending check-out` : ""}` }
}

/* ───────────── Evacuation (Form 8.3) ───────────── */
export type CheckoutForm = { items: InspectionItem[]; meters: { electricity: string; water: string }; keys: number; photos: Photo[]; extraMaintenance: string[]; extraMissing: string[]; extraDamage: number }
export function evacInspect(db: HousingDb, actor: Actor, q: HousingRequest, f: CheckoutForm): Out {
  if (q.kind !== "Evacuation" || q.stage !== 1) return fail(db, "Not at the maintenance inspection.")
  const block = mustAct(db, q, actor)
  if (block) return fail(db, block)
  const r = residentOf(db, q.residentId)!
  const base = baselineFor(db, r.unitId!, r.id)
  const res = compareInspection(db, base, f.items, f.keys)
  const result = { maintenance: [...res.maintenance, ...f.extraMaintenance], missing: [...res.missing, ...f.extraMissing], damage: res.damage + (f.extraDamage || 0), baselineId: base?.id }
  const insp: Inspection = { id: uid(), unitId: r.unitId!, residentId: r.id, kind: "Check-out", requestId: q.id, at: now(), items: f.items, meters: f.meters, keys: f.keys, photos: f.photos, by: actor.person, result }
  const next: HousingRequest = { ...step(q, actor, "Inspected", `${result.maintenance.length} maintenance · ${result.missing.length} missing · SAR ${result.damage}${base ? "" : " · no check-in baseline"}`), stage: 2, maintenance: result.maintenance, missing: result.missing, damageValue: result.damage, checkOutId: insp.id }
  let d = { ...db, inspections: [insp, ...db.inspections] }
  d = addAudit(d, actor, "inspection", insp.id, q.ref, "Check-out inspection (8.3 maintenance)", { comment: `SAR ${result.damage}` })
  d = logReq(d, actor, next, "Maintenance inspection signed", `SAR ${result.damage}`)
  d = notifySigners(d, next, `${q.ref} inspected — housing clearance needed`)
  return { db: d, msg: `${q.ref} inspected · SAR ${result.damage}` }
}
export function evacEndorse(db: HousingDb, actor: Actor, q: HousingRequest, f: { exitType: "Exit" | "Live-Out"; keys: number; endorsed: boolean }): Out {
  if (q.kind !== "Evacuation" || q.stage !== 3) return fail(db, "Not at the endorsement stage.")
  const block = mustAct(db, q, actor)
  if (block) return fail(db, block)
  if (!f.endorsed) return fail(db, "The resident must endorse the damage liability and hand over the keys.")
  const r = residentOf(db, q.residentId)!
  const old = r.unitId
  let d = db
  const mv: Movement = { id: uid(), residentId: r.id, from: unitName(d, old), fromUnitId: old, to: "—", type: f.exitType, date: todayIso(), ref: q.ref, refNo: nextRegisterRef(d), workOrder: q.maximo || "", pe: "", status: "COMP", damageValue: q.damageValue || 0, clearance: q.damageValue ? `Damage SAR ${q.damageValue} to recover` : "Cleared — no charges" }
  d = { ...d, movements: [mv, ...d.movements] }
  d = addAudit(d, actor, "movement", mv.id, `REF# ${mv.refNo}`, `${f.exitType} recorded`, { from: mv.from, comment: mv.clearance })
  d = { ...d, residents: d.residents.map((x) => (x.id === r.id ? { ...x, unitId: undefined } : x)) }
  if (old) {
    d = setUnit(d, actor, old, { residentId: undefined, lastResidentId: r.id }, "Vacated")
    d = startMakeReady(d, actor, old, "Turnover")
  }
  const next: HousingRequest = { ...step(q, actor, "Endorsed & keys handed over", `${f.keys} key(s) · ${f.exitType === "Exit" ? "final exit" : "live-out"}`), status: "Completed", exitType: f.exitType, keysReturned: f.keys }
  d = logReq(d, actor, next, "Evacuation completed")
  emit("housing.movement_completed", { kfmcId: r.kfmcId, name: r.name, type: f.exitType, date: mv.date, ref: q.ref }, actor, { type: "housing", id: q.id, ref: q.ref })
  d = addNotice(d, "Recruitment Office", `${f.exitType === "Exit" ? "Final exit" : "Live-out"} clearance: ${r.name} (${r.kfmcId}) · ${unitName(db, old)} · ${mv.clearance}`, q.ref)
  return { db: d, msg: `${q.ref} completed · ${unitName(db, old)} to make-ready · clearance sent with the movement` }
}

/* ───────────── Check-out after relocation (feature B) ───────────── */
export function checkoutUnit(db: HousingDb, actor: Actor, unitId: string, f: CheckoutForm): Out {
  if (!can(actor.role, "checkout.inspect")) return fail(db, denied(actor.role, "do check-out inspections"))
  const u = db.units.find((x) => x.id === unitId)
  if (u?.status !== "Vacant – pending check-out") return fail(db, "The unit is not waiting for a check-out inspection.")
  const base = u.lastResidentId ? baselineFor(db, unitId, u.lastResidentId) : undefined
  const res = compareInspection(db, base, f.items, f.keys)
  const result = { maintenance: [...res.maintenance, ...f.extraMaintenance], missing: [...res.missing, ...f.extraMissing], damage: res.damage + (f.extraDamage || 0), baselineId: base?.id }
  const insp: Inspection = { id: uid(), unitId, residentId: u.lastResidentId || "", kind: "Check-out", at: now(), items: f.items, meters: f.meters, keys: f.keys, photos: f.photos, by: actor.person, result }
  let d = { ...db, inspections: [insp, ...db.inspections] }
  d = addAudit(d, actor, "inspection", insp.id, unitName(db, unitId), "Check-out inspection", { comment: `SAR ${result.damage}` })
  const who = residentOf(d, u.lastResidentId)
  if (result.damage && who) {
    d = addNotice(d, "Recruitment Office", `Damage charge: ${who.name} (${who.kfmcId}) · ${unitName(d, unitId)} · SAR ${result.damage} (${[...result.maintenance, ...result.missing].join("; ")})`, unitName(d, unitId))
    d = tellResident(d, { residentId: who.id, ref: unitName(d, unitId) }, `check-out of ${unitName(d, unitId)}: SAR ${result.damage} for ${[...result.maintenance, ...result.missing].join("; ")}.`)
  }
  d = startMakeReady(d, actor, unitId, "Turnover")
  return { db: d, msg: `${unitName(d, unitId)} checked out${result.damage ? ` · SAR ${result.damage} charged` : " · no charges"} · make-ready started` }
}

/* ───────────── Movement Log & HR handshake (fixes #1–#3, feature E) ───────────── */
export function editMovement(db: HousingDb, actor: Actor, id: string, patch: Pick<Partial<Movement>, "status" | "pe">): Out {
  if (!can(actor.role, "movement.edit")) return fail(db, denied(actor.role, "edit the Movement Log"))
  const m = db.movements.find((x) => x.id === id)!
  if (m.sentToHR) return fail(db, `REF# ${m.refNo} was sent to HR — unlock it first.`)
  let d = { ...db, movements: db.movements.map((x) => (x.id === id ? { ...x, ...patch } : x)) }
  if (patch.status) d = addAudit(d, actor, "movement", id, `REF# ${m.refNo}`, "Status changed", { from: m.status, to: patch.status })
  if (patch.pe !== undefined && patch.pe !== m.pe) d = addAudit(d, actor, "movement", id, `REF# ${m.refNo}`, "P.E changed", { from: m.pe || "—", to: patch.pe || "—" })
  return { db: d, msg: patch.status ? `REF# ${m.refNo} · ${patch.status}` : "" }
}
export function sendToHR(db: HousingDb, actor: Actor, ids: string[]): Out {
  if (!can(actor.role, "movement.edit")) return fail(db, denied(actor.role, "send movements to HR"))
  const rows = db.movements.filter((m) => ids.includes(m.id))
  const bad = rows.filter((m) => m.status !== "COMP")
  if (bad.length) return fail(db, `Only completed movements can be sent to HR — REF# ${bad.map((m) => m.refNo).join(", ")} ${bad.length === 1 ? "is" : "are"} ${bad.map((m) => m.status).join("/")}`)
  const send = rows.filter((m) => !m.sentToHR)
  if (!send.length) return fail(db, "Nothing to send.")
  const day = todayIso()
  let d = { ...db, movements: db.movements.map((m) => (send.some((s) => s.id === m.id) ? { ...m, sentToHR: day, hr: undefined } : m)) }
  send.forEach((m) => (d = addAudit(d, actor, "movement", m.id, `REF# ${m.refNo}`, "Sent to HR")))
  d = addNotice(d, "Recruitment Office", `${send.length} movement${send.length === 1 ? "" : "s"} sent for acknowledgement (REF# ${send.map((m) => m.refNo).join(", ")})`, "HR")
  return { db: d, msg: `${send.length} name${send.length === 1 ? "" : "s"} sent to HR` }
}
/** HR unlock of a sent movement: requested by Housing, approved by the SS Director (Support Services brief 4.1). */
export function unlockMovement(db: HousingDb, actor: Actor, id: string, reason: string): Out {
  if (!can(actor.role, "movement.edit") && actor.role !== R_HPRR) return fail(db, denied(actor.role, "request an unlock"))
  if (!reason.trim()) return fail(db, "Give the reason for unlocking.")
  const m = db.movements.find((x) => x.id === id)!
  const a = requestApproval({ key: `unlock:${id}:${m.sentToHR}`, kind: "HR unlock", dept: "housing", title: `REF# ${m.refNo} · ${m.type}`, detail: reason, payload: { movementId: id, reason } }, actor)
  return { db: addAudit(db, actor, "movement", id, `REF# ${m.refNo}`, "Unlock requested from the SS Director", { comment: `${a.ref} · ${reason}` }), msg: `Unlock ${a.ref} sent to the Support Services Director` }
}
export function requestDamageWaiver(db: HousingDb, actor: Actor, movementId: string, reason: string): Out {
  if (actor.role !== R_HPRR) return fail(db, denied(actor.role, "request a damage waiver"))
  if (!reason.trim()) return fail(db, "Give the reason for the waiver.")
  const m = db.movements.find((x) => x.id === movementId)!
  if (!m.damageValue) return fail(db, "No damage value to waive.")
  const a = requestApproval({ key: `waiver:${movementId}`, kind: "Damage waiver", dept: "housing", title: `REF# ${m.refNo} · SAR ${m.damageValue}`, detail: reason, amount: m.damageValue, payload: { movementId, reason } }, actor)
  return { db: addAudit(db, actor, "movement", movementId, `REF# ${m.refNo}`, "Damage waiver requested from the SS Director", { comment: `${a.ref} · ${reason}` }), msg: `Waiver ${a.ref} sent to the Support Services Director` }
}
/** Direct unlock (kept for the SS approval effect and tests of the old flow). */
export function unlockMovementNow(db: HousingDb, actor: Actor, id: string, reason: string): Out {
  const m = db.movements.find((x) => x.id === id)!
  let d = { ...db, movements: db.movements.map((x) => (x.id === id ? { ...x, sentToHR: undefined, hr: undefined } : x)) }
  d = addAudit(d, actor, "movement", id, `REF# ${m.refNo}`, "Unlocked after sending to HR", { from: `Sent ${m.sentToHR}${m.hr ? ` · ${m.hr.state}` : ""}`, to: "Editable", comment: reason })
  d = addNotice(d, "Recruitment Office", `REF# ${m.refNo} was withdrawn for correction by ${actor.person}: ${reason}`, "HR")
  return { db: d, msg: `REF# ${m.refNo} unlocked — re-send it after correcting` }
}
export function hrReply(db: HousingDb, actor: Actor, ids: string[], state: "Acknowledged" | "Queried", comment = ""): Out {
  if (!can(actor.role, "hr.ack")) return fail(db, denied(actor.role, "acknowledge HR records"))
  if (state === "Queried" && !comment.trim()) return fail(db, "Write the query.")
  const rows = db.movements.filter((m) => ids.includes(m.id) && m.sentToHR)
  let d = { ...db, movements: db.movements.map((m) => (rows.some((x) => x.id === m.id) ? { ...m, hr: { state, by: actor.person, at: now(), comment: comment || undefined } } : m)) }
  rows.forEach((m) => (d = addAudit(d, actor, "movement", m.id, `REF# ${m.refNo}`, state === "Acknowledged" ? "Acknowledged by HR" : "Queried by HR", { comment })))
  if (state === "Queried") d = addNotice(d, R_COORD, `HR query on REF# ${rows.map((m) => m.refNo).join(", ")}: ${comment}`, "HR")
  return { db: d, msg: `${rows.length} record${rows.length === 1 ? "" : "s"} ${state.toLowerCase()}` }
}
export function answerQuery(db: HousingDb, actor: Actor, id: string, answer: string): Out {
  if (!can(actor.role, "movement.edit")) return fail(db, denied(actor.role, "answer HR queries"))
  if (!answer.trim()) return fail(db, "Write the answer.")
  const m = db.movements.find((x) => x.id === id)!
  let d = { ...db, movements: db.movements.map((x) => (x.id === id ? { ...x, hr: undefined, sentToHR: todayIso() } : x)) }
  d = addAudit(d, actor, "movement", id, `REF# ${m.refNo}`, "HR query answered · re-sent", { comment: answer })
  d = addNotice(d, "Recruitment Office", `Answer on REF# ${m.refNo}: ${answer}`, "HR")
  return { db: d, msg: `REF# ${m.refNo} answered and re-sent` }
}

/* ───────────── Waiting list ───────────── */
export function planWaiting(db: HousingDb, actor: Actor, wId: string, unitId: string): Out {
  if (!can(actor.role, "waiting.plan")) return fail(db, denied(actor.role, "plan waiting-list units"))
  const w = db.waiting.find((x) => x.id === wId)!
  const r = residentOf(db, w.residentId)
  if (!r) return fail(db, "This entry has no resident record.")
  const u = db.units.find((x) => x.id === unitId)!
  const linked = db.requests.find((q) => q.id === w.requestId)
  const busy = availability(db, u, linked)
  if (busy) return fail(db, busy)
  const issues = eligibility(db, linked, r, u)
  if (issues.length) return fail(db, `Not eligible: ${issues.join("; ")}`)
  let d = db
  let q: HousingRequest
  const kind = r.unitId ? "Relocation" : "Accommodation"
  if (linked) {
    q = { ...step(linked, actor, `Planned from the waiting list`, unitName(d, unitId), 2), status: "In progress", stage: 4, planDecision: r.unitId ? "Relocate" : "Accommodate", planUnitId: unitId, waitingId: w.id }
    d = setReq(d, q)
  } else {
    const seq = d.seq + 1
    q = { id: uid(), ref: `HR-${new Date().getFullYear()}-${String(seq).padStart(4, "0")}`, kind, residentId: r.id, currentUnit: r.unitId ? unitName(d, r.unitId) : "Outside housing", currentUnitId: r.unitId, requiredUnit: w.requestType, requiredGroup: u.group, planDecision: r.unitId ? "Relocate" : "Accommodate", planUnitId: unitId, status: "In progress", stage: 4, log: [], createdAt: now(), createdBy: actor.person, createdByRole: actor.role, waitingId: w.id }
    q = step(q, actor, `Planned from the waiting list (WO ${w.workOrder || "—"})`, unitName(d, unitId), 2)
    d = { ...d, seq, requests: [q, ...d.requests] }
  }
  d = reserve(d, actor, unitId, q)
  d = { ...d, waiting: d.waiting.map((x) => (x.id === wId ? { ...x, action: "Planned" as const, unitPlan: unitName(d, unitId), unitPlanId: unitId, requestId: q.id, requestRef: q.ref } : x)) }
  d = addAudit(d, actor, "waiting", wId, q.ref, "Unit planned", { to: unitName(d, unitId) })
  d = addNotice(d, R_COORD, `${q.ref} · ${r.name} planned for ${unitName(d, unitId)} from the waiting list — fill the ${kind === "Relocation" ? "Relocation Accommodation Form" : "Accommodation Form (8.15)"}`, q.ref)
  return { db: d, msg: `${r.name} planned for ${unitName(d, unitId)} · ${q.ref} at assignment` }
}
export function rejectPlan(db: HousingDb, actor: Actor, wId: string, note: string): Out {
  if (!can(actor.role, "waiting.plan")) return fail(db, denied(actor.role, "record a rejected plan"))
  if (!note.trim()) return fail(db, "Give the resident's reason.")
  const w = db.waiting.find((x) => x.id === wId)!
  let d = db
  const q = d.requests.find((x) => x.id === w.requestId && x.status === "In progress")
  if (q) {
    d = releaseUnit(d, actor, q.assignment?.unitId || q.planUnitId, `Released — plan rejected by the resident`)
    d = logReq(d, actor, { ...step(q, actor, "Plan rejected by resident", note), status: "Declined" }, "Plan rejected by the resident", note)
  } else d = releaseUnit(d, actor, w.unitPlanId, "Released — plan rejected by the resident")
  d = { ...d, waiting: d.waiting.map((x) => (x.id === wId ? { ...x, action: "Rejected by resident" as const } : x)) }
  d = addAudit(d, actor, "waiting", wId, w.requestRef || w.workOrder, "Plan rejected by the resident", { comment: note })
  return { db: d, msg: `${w.name} rejected the plan` }
}

/* ───────────── Units ───────────── */
export const MANUAL_STATUSES: UnitStatus[] = ["Vacant", "Under maintenance", "Blocked"]
export function setUnitStatus(db: HousingDb, actor: Actor, unitId: string, status: UnitStatus): Out {
  const u = db.units.find((x) => x.id === unitId)!
  if (u.residentId) return fail(db, "An occupied unit changes status through evacuation or relocation.")
  const full = can(actor.role, "unit.edit")
  const maint = can(actor.role, "unit.maintStatus")
  if (!maint) return fail(db, denied(actor.role, "change unit status"))
  const allowed = full ? MANUAL_STATUSES : (["Vacant", "Under maintenance"] as UnitStatus[])
  if (!allowed.includes(status) || !allowed.includes(u.status)) return fail(db, `${actor.role} can't move a unit from ${u.status} to ${status}${full ? "" : " — maintenance statuses only"}. Ready, reserved, make-ready and occupied follow the workflow.`)
  return { db: setUnit(db, actor, unitId, { status }, "Status changed"), msg: `${unitName(db, unitId)} set to ${status}` }
}
export function editUnit(db: HousingDb, actor: Actor, unitId: string, patch: { use?: UnitUse; floor?: string; rooms?: number }): Out {
  if (!can(actor.role, "unit.edit")) return fail(db, denied(actor.role, "edit units"))
  const u = db.units.find((x) => x.id === unitId)!
  if (patch.use && u.residentId) return fail(db, "Change the use only when the unit is empty.")
  let d = { ...db, units: db.units.map((x) => (x.id === unitId ? { ...x, ...patch, ...(patch.use === "Offices" ? { status: "Occupied" as const } : patch.use && x.status === "Occupied" ? { status: "Vacant" as const } : {}) } : x)) }
  const key = Object.keys(patch)[0] as keyof typeof patch
  d = addAudit(d, actor, "unit", unitId, unitName(db, unitId), `${key} changed`, { from: String(u[key]), to: String(patch[key]) })
  return { db: d, msg: `${unitName(db, unitId)} updated` }
}

/* ───────────── Residents ───────────── */
export function saveResident(db: HousingDb, actor: Actor, r: Resident, isNew: boolean): Out {
  if (!can(actor.role, "resident.edit")) return fail(db, denied(actor.role, "add or edit residents"))
  const before = db.residents.find((x) => x.id === r.id)
  let d = isNew ? { ...db, residents: [...db.residents, r] } : { ...db, residents: db.residents.map((x) => (x.id === r.id ? r : x)) }
  d = addAudit(d, actor, "resident", r.id, r.name, isNew ? "Resident added" : "Resident edited", before ? { from: `${before.marital}${before.family ? `, ${before.family}` : ""} · ${before.position}`, to: `${r.marital}${r.family ? `, ${r.family}` : ""} · ${r.position}` } : {})
  return { db: d, msg: isNew ? `${r.name} added` : `${r.name} updated` }
}

/* ───────────── Maintenance requests (feature F) ───────────── */
export function createMaint(db: HousingDb, actor: Actor, f: { category: MaintCategory; description: string; slot: string; photos: Photo[] }): Out {
  if (!can(actor.role, "maintenance.create")) return fail(db, denied(actor.role, "raise maintenance requests"))
  const r = db.residents.find((x) => x.name === actor.person)
  if (!r?.unitId) return fail(db, "Only a housed resident can raise a maintenance request.")
  if (!f.description.trim()) return fail(db, "Describe the problem.")
  const ref = `MT-${new Date().getFullYear()}-${String(230 + db.maintenance.length + 1).padStart(4, "0")}`
  const m: MaintRequest = { id: uid(), ref, residentId: r.id, unitId: r.unitId, category: f.category, description: f.description.trim(), slot: f.slot, photos: f.photos, status: "Submitted", createdAt: now(), log: [{ at: now(), by: r.name, role: R_RESIDENT, text: "Submitted" }] }
  let d = { ...db, maintenance: [m, ...db.maintenance] }
  d = addAudit(d, actor, "maintenance", m.id, ref, "Maintenance request raised", { comment: `${f.category} · ${f.description}` })
  d = addNotice(d, R_MAINT, `${ref} · ${f.category} at ${unitName(d, r.unitId)} — ${f.description} (preferred ${f.slot})`, ref)
  // 5.3: resident repairs also go into the one maintenance work-order engine.
  emit("maintenance.requested", { key: `housing-maint:${m.id}`, fromDept: "housing", location: unitName(d, r.unitId), title: `${f.category} · ${ref}`, description: f.description, source: { type: "maintenance", id: m.id, ref } }, actor, { type: "maintenance", id: m.id, ref })
  return { db: d, msg: `${ref} sent to the Maintenance Supervisor` }
}
function maintStep(db: HousingDb, actor: Actor, id: string, patch: Partial<MaintRequest>, text: string, audit: string): HousingDb {
  const m = db.maintenance.find((x) => x.id === id)!
  const d = { ...db, maintenance: db.maintenance.map((x) => (x.id === id ? { ...x, ...patch, log: [...x.log, { at: now(), by: actor.person, role: actor.role, text }] } : x)) }
  return addAudit(d, actor, "maintenance", id, m.ref, audit, { from: m.status, to: patch.status || m.status })
}
export function assignMaint(db: HousingDb, actor: Actor, id: string, technician: string): Out {
  if (!can(actor.role, "maintenance.handle")) return fail(db, denied(actor.role, "assign maintenance"))
  if (!technician) return fail(db, "Choose the technician.")
  const m = db.maintenance.find((x) => x.id === id)!
  let d = maintStep(db, actor, id, { status: "Assigned", technician }, `Assigned to ${technician}`, "Technician assigned")
  d = tellResident(d, m, `${m.ref}: ${technician} will attend (${m.slot}).`)
  return { db: d, msg: `${m.ref} assigned to ${technician}` }
}
export function fixMaint(db: HousingDb, actor: Actor, id: string, note: string): Out {
  if (!can(actor.role, "maintenance.handle")) return fail(db, denied(actor.role, "close maintenance work"))
  const m = db.maintenance.find((x) => x.id === id)!
  if (m.status !== "Assigned") return fail(db, "Assign a technician first.")
  if (!note.trim()) return fail(db, "Describe what was done.")
  let d = maintStep(db, actor, id, { status: "Fixed", fixedAt: now() }, `Fixed — ${note}`, "Marked fixed")
  d = tellResident(d, m, `${m.ref} (${m.category}) was fixed — please confirm and rate the work.`)
  return { db: d, msg: `${m.ref} fixed · waiting for the resident to confirm` }
}
export function confirmMaint(db: HousingDb, actor: Actor, id: string, ok: boolean, rating: number, feedback: string): Out {
  const m = db.maintenance.find((x) => x.id === id)!
  const r = residentOf(db, m.residentId)
  if (actor.role !== R_RESIDENT || r?.name !== actor.person) return fail(db, "Only the resident who raised it can confirm the fix.")
  if (m.status !== "Fixed") return fail(db, "Nothing to confirm yet.")
  if (!ok) {
    if (!feedback.trim()) return fail(db, "Say what is still wrong.")
    let d = maintStep(db, actor, id, { status: "Assigned", fixedAt: undefined }, `Not fixed — ${feedback}`, "Reopened by the resident")
    d = addNotice(d, R_MAINT, `${m.ref} reopened by ${r.name}: ${feedback}`, m.ref)
    return { db: d, msg: `${m.ref} reopened` }
  }
  if (!(rating >= 1)) return fail(db, "Rate the work (1–5 stars).")
  return { db: maintStep(db, actor, id, { status: "Closed", closedAt: now(), rating, feedback: feedback || undefined }, `Confirmed fixed · ${rating}★${feedback ? ` · ${feedback}` : ""}`, "Closed by the resident"), msg: `${m.ref} closed · thank you` }
}

/* ───────────── Documents (feature G) ───────────── */
export function uploadDoc(db: HousingDb, actor: Actor, residentId: string, f: { type: DocType; number: string; expiry: string; fileName: string }): Out {
  if (!can(actor.role, "docs.manage")) return fail(db, denied(actor.role, "upload documents"))
  const r = residentOf(db, residentId)!
  if (actor.role === R_RESIDENT && r.name !== actor.person) return fail(db, "Residents upload their own documents only.")
  if (!f.number.trim() || !f.expiry || !f.fileName) return fail(db, "Document number, expiry date and the file are required.")
  const doc: ResidentDoc = { id: uid(), residentId, type: f.type, number: f.number.trim(), expiry: f.expiry, fileName: f.fileName, uploadedAt: todayIso(), uploadedBy: actor.person }
  let d = { ...db, docs: [doc, ...db.docs] }
  d = addAudit(d, actor, "document", doc.id, r.name, `${f.type} uploaded`, { comment: `${f.number} · expires ${f.expiry}` })
  return { db: d, msg: `${f.type} saved` }
}

/* ───────────── Settings & bills ───────────── */
export function saveSettings(db: HousingDb, actor: Actor, settings: HousingSettings, what: string): Out {
  if (!can(actor.role, "settings.edit")) return fail(db, denied(actor.role, "change housing rules"))
  return { db: addAudit({ ...db, settings }, actor, "settings", "settings", "Rules & settings", what), msg: `${what} saved` }
}
export function markBillPaid(db: HousingDb, actor: Actor, billId: string): Out {
  if (!can(actor.role, "bills.edit")) return fail(db, denied(actor.role, "record payments"))
  const b = db.bills.find((x) => x.id === billId)!
  const d = { ...db, bills: db.bills.map((x) => (x.id === billId ? { ...x, paid: { at: now(), by: "Paid at the housing office" } } : x)) }
  return { db: addAudit(d, actor, "resident", b.residentId, residentOf(db, b.residentId)?.name || "", `Utility bill ${b.month} paid`, { comment: `SAR ${billTotal(b)}` }), msg: `${b.month} marked paid` }
}

/** The resident a unit's bill is charged to: the unit's registered resident, else whoever lives there. */
const occupantOf = (db: HousingDb, unitId: string) => {
  const u = db.units.find((x) => x.id === unitId)
  return db.residents.find((r) => r.id === u?.residentId) || db.residents.find((r) => r.unitId === unitId)
}
export type BillInput = { unitId: string; month: string; lines: BillLine[]; due?: string }
/**
 * Adds a month's utility charges to a unit. A unit has one bill per month: charges for a type that
 * is already on the unpaid bill replace it (a corrected statement), new types are added. A paid bill
 * can't be changed.
 */
export function saveBill(db: HousingDb, actor: Actor, f: BillInput, source: "Manual" | "Import" = "Manual"): Out {
  if (!can(actor.role, "bills.edit")) return fail(db, denied(actor.role, "enter utility bills"))
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(f.month)) return fail(db, "Choose the billing month (YYYY-MM).")
  if (f.month > now().slice(0, 7)) return fail(db, "The billing month can't be in the future.")
  const u = db.units.find((x) => x.id === f.unitId)
  if (!u) return fail(db, "Choose the unit.")
  if (f.due && (!/^\d{4}-\d{2}-\d{2}$/.test(f.due) || isNaN(Date.parse(f.due)))) return fail(db, `Due date "${f.due}" is not a date (YYYY-MM-DD).`)
  if (f.due && f.due < `${f.month}-01`) return fail(db, "The due date can't be before the billing month.")
  const r = occupantOf(db, u.id)
  if (!r) return fail(db, `${unitName(db, u.id)} has no resident to bill.`)
  const types = utilityTypes(db)
  const lines = f.lines.filter((l) => l.amount > 0 || (l.reading || 0) > 0)
  if (!lines.length) return fail(db, "Enter at least one charge.")
  for (const l of lines) {
    const t = types.find((x) => x.key === l.type)
    if (!t) return fail(db, `Unknown utility type "${l.type}".`)
    if (!(l.amount >= 0) || (l.reading !== undefined && !(l.reading >= 0))) return fail(db, `${t.label}: amounts and readings must be zero or more.`)
  }
  const existing = db.bills.find((b) => b.unitId === u.id && b.month === f.month && b.residentId === r.id)
  if (existing?.paid) return fail(db, `${unitName(db, u.id)} · ${f.month} is already paid — it can't be changed.`)
  const merged: BillLine[] = existing ? [...existing.lines.filter((l) => !lines.some((n) => n.type === l.type)), ...lines] : lines
  const bill: UtilityBill = { ...(existing || { id: `B-${r.id}-${f.month}`, unitId: u.id, residentId: r.id, month: f.month }), lines: merged, due: f.due || existing?.due || defaultDue(f.month), source, addedBy: actor.person, addedAt: now() }
  const d = { ...db, bills: existing ? db.bills.map((b) => (b.id === existing.id ? bill : b)) : [bill, ...db.bills] }
  const what = lines.map((l) => `${types.find((t) => t.key === l.type)!.label} SAR ${l.amount}`).join(" · ")
  return { db: addAudit(d, actor, "resident", r.id, r.name, `Utility bill ${f.month} ${existing ? "updated" : "added"} (${source.toLowerCase()})`, { comment: what }), msg: `${unitName(db, u.id)} · ${f.month} ${existing ? "updated" : "saved"} — SAR ${billTotal(bill)}` }
}

const norm = (s: string) => s.toLowerCase().replace(/[\s·/\\_-]+/g, "")
/** Splits one CSV line, honouring double-quoted fields. */
function csvCells(line: string) {
  const out: string[] = []
  let cur = "", q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++ } else if (c === '"') q = false; else cur += c }
    else if (c === '"') q = true
    else if (c === "," || c === ";" || c === "\t") { out.push(cur.trim()); cur = "" }
    else cur += c
  }
  out.push(cur.trim())
  return out
}
/**
 * Imports a CSV of utility charges — one row per unit, month and type:
 * month, unit, type, consumption, amount and optionally due (YYYY-MM-DD). The unit is the full unit name as the app shows it
 * (e.g. "G-34 · 204-A") or the unit id; the type is the label or key. A blank amount is worked out
 * from consumption × the type's rate. Good rows are saved; bad rows are listed and skipped.
 */
export function importBills(db: HousingDb, actor: Actor, text: string): Out & { problems: string[]; saved: number } {
  const problems: string[] = []
  if (!can(actor.role, "bills.edit")) return { ...fail(db, denied(actor.role, "import utility bills")), problems, saved: 0 }
  const rows = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map(csvCells)
  if (rows.length < 2) return { ...fail(db, "The file has no rows. Use the template: month, unit, type, consumption, amount."), problems, saved: 0 }
  const head = rows[0].map((h) => norm(h))
  const col = (...names: string[]) => head.findIndex((h) => names.some((n) => h.startsWith(n)))
  const ci = { month: col("month"), unit: col("unit"), type: col("type", "utility"), reading: col("consumption", "reading", "usage"), amount: col("amount", "sar"), due: col("due", "duedate") }
  if (ci.month < 0 || ci.unit < 0 || ci.type < 0 || (ci.amount < 0 && ci.reading < 0)) return { ...fail(db, "Missing columns. The header must have month, unit, type and consumption and/or amount."), problems, saved: 0 }
  const byName = new Map<string, string>()
  db.units.forEach((u) => { byName.set(norm(unitName(db, u.id)), u.id); byName.set(norm(u.id), u.id) })
  const types = utilityTypes(db)
  const groups = new Map<string, BillInput>()
  rows.slice(1).forEach((r, i) => {
    const line = i + 2
    const month = (r[ci.month] || "").slice(0, 7)
    const unitId = byName.get(norm(r[ci.unit] || ""))
    const t = types.find((x) => norm(x.key) === norm(r[ci.type] || "") || norm(x.label) === norm(r[ci.type] || ""))
    const reading = ci.reading >= 0 && r[ci.reading] !== "" && r[ci.reading] !== undefined ? Number(r[ci.reading]) : undefined
    const rawAmount = ci.amount >= 0 ? r[ci.amount] : ""
    if (!unitId) return problems.push(`Row ${line}: unit "${r[ci.unit] || ""}" not found`)
    if (!t) return problems.push(`Row ${line}: utility type "${r[ci.type] || ""}" not recognised`)
    if (reading !== undefined && !(reading >= 0)) return problems.push(`Row ${line}: consumption "${r[ci.reading]}" is not a number`)
    const amount = rawAmount !== "" && rawAmount !== undefined ? Number(rawAmount) : reading !== undefined ? Math.round(reading * t.rate * 100) / 100 : NaN
    if (!(amount >= 0)) return problems.push(`Row ${line}: no amount and no consumption to price`)
    const due = ci.due >= 0 && r[ci.due] ? r[ci.due] : undefined
    const key = `${unitId}|${month}`
    const g: BillInput = groups.get(key) || { unitId, month, lines: [] }
    if (due) g.due = due
    g.lines = [...g.lines.filter((l) => l.type !== t.key), { type: t.key, reading, amount }]
    groups.set(key, g)
  })
  let d = db
  let saved = 0
  groups.forEach((g) => {
    const out = saveBill(d, actor, g, "Import")
    if (out.error) problems.push(`${unitName(db, g.unitId)} · ${g.month}: ${out.error}`)
    else ((d = out.db), (saved += 1))
  })
  if (!saved) return { ...fail(db, `Nothing imported — ${problems.length} problem(s).`), problems, saved }
  return { db: d, msg: `${saved} bill(s) imported${problems.length ? ` · ${problems.length} row(s) skipped` : ""}`, problems, saved }
}

/* ───────────── Sweep: SLA escalation and document reminders (features D, G) ───────────── */
/** Adds each overdue-stage escalation and each 30-day document reminder once. Returns the same object when nothing is new. */
export function sweep(db: HousingDb): HousingDb {
  let d = db
  db.requests.forEach((q) => {
    const s = slaOf(db, q)
    if (!s?.overdue) return
    currentSigners(q).forEach((role) => {
      const key = `sla:${q.id}:${q.stage}:${role}`
      const text = `${q.ref} · “${stagesFor(q.kind)[q.stage].label}” is overdue by ${s.overdue} working day${s.overdue === 1 ? "" : "s"} (target ${s.days})`
      d = role === R_RESIDENT ? addNotice(d, R_RESIDENT, `${residentOf(d, q.residentId)?.name}: ${text}`, q.ref, q.residentId, key) : addNotice(d, role, text, q.ref, undefined, key)
      const mgr = MANAGER[role]
      if (mgr) d = addNotice(d, mgr, `Escalated: ${text} — waiting for ${role}`, q.ref, undefined, `${key}:mgr`)
    })
  })
  db.docs.forEach((doc) => {
    const st = docStatus(db, doc.residentId, doc.type)
    if (st.doc?.id !== doc.id || (st.state !== "Expiring" && st.state !== "Expired")) return
    const r = residentOf(db, doc.residentId)
    if (!r) return
    d = addNotice(d, R_RESIDENT, `${r.name}: your ${doc.type.toLowerCase()} ${st.state === "Expired" ? "expired" : "expires"} on ${doc.expiry} — upload the renewed copy (Documents).`, "Documents", r.id, `doc:${doc.id}`)
  })
  return d
}
/** Roles that read a notice addressed to an office or role. */
export const noticeAudience = (role: string, residentId?: string) => (n: { to: string; residentId?: string }) =>
  role === R_RESIDENT ? n.to === R_RESIDENT && n.residentId === residentId
  : role === R_HR ? n.to === "Recruitment Office" || n.to === R_HR
  : role === R_SUP ? n.to === R_SUP || n.to === "Supervisor, Housing Operation"
  : role === R_ADMIN ? n.to === R_ADMIN || n.to === "Chairperson, Housing Operation Department" || n.to === "Housing Data Center"
  : role === R_HPRR || role === R_PLAN || role === R_MAINT || role === R_COORD ? n.to === role
  : false
export const ROLE_SET = [R_RESIDENT, R_COORD, R_SUP, R_MAINT, R_PLAN, R_HPRR, R_ADMIN, R_HR]
