import { logEvent } from "./events"
import { signOverdue } from "./forms-data"
/**
 * Connects the digital forms to the shared engine: a submitted form with out-of-limit readings or
 * "Not done" steps raises NCRs (and a work order when equipment is at fault), a returned form
 * gives the submitter a correction task, and every form action is written to the audit log.
 */
import {
  colsOf,
  cellIssue,
  cellKey,
  limitText,
  loadForms,
  recheckOf,
  rowsOf,
  templateOf,
  val,
  type FormRecord,
  type FormTemplate,
} from "./forms-data"
import {
  audit,
  ensureNcr,
  ensureRequest,
  ensureTask,
  escalateOverdue,
  loadEngine,
  notify,
  setTaskStatus,
  taskDone,
  updateEngine,
  SYSTEM,
  type Actor,
  type EngineDb,
  type Measurement,
  type Severity,
} from "./engine"
import { quarantineLocation } from "./catering-data"
import { ROUTED_FORMS, routeInfo, type Route } from "./routing"
import { ensurePpmOrders } from "./ppm"

export type Made = { ncrs: number; wos: number; tasks: number }
/** Sends one inspection finding to the department that fixes it (task, NCR or request), once. */
function routeFinding(db: EngineDb, rec: FormRecord, t: FormTemplate, s: number, r: number, row: string, routed: { route: Route; action: string }, actor: Actor): [EngineDb, "task" | "ncr" | "request" | ""] {
  const info = routeInfo[routed.route]
  const key = `route:${rec.id}:${s}:${r}`
  const where = rec.header.ward || locationOf(t, rec)
  const obs = (rec.values[cellKey(s, r, "obs")] || rec.values[cellKey(s, r, "__action")] || "").trim()
  const source = { ...formSource(rec, t), row }
  const inspector = t.chain[0].roles[0]
  // Nobody checks their own work: when the inspector also owns the fix, the form's KFMC verifier checks it.
  const checker = info.role === inspector ? t.chain[t.chain.length - 1].roles[0] : inspector
  // Food v2 event bus: a dirty pantry / fridge and a pest sighting are cross-department events to Housekeeping.
  if (routed.route === "pest") {
    const [, next, created] = ensureTask(db, {
      key, title: `UV & fumigation request · ${where}`, dept: "housekeeping", location: where, source, role: "Supervisor",
      due: new Date(Date.now() + 8 * 3600000).toISOString(), priority: "Urgent", formId: "hk-uv-fumigation", formHeader: { area: where },
      note: `${t.code} finding: ${row}${obs ? ` — ${obs}` : ""}. The visit record comes back to the Food pest sheet.`, verifierRole: checker,
    }, actor)
    if (created) logEvent("pest.sighted", `Pest sighted · ${where}: ${row}`, actor, [`Housekeeping: UV & fumigation request for ${where}`], { type: "form", id: rec.id, ref: rec.ref })
    return [next, created ? "task" : ""]
  }
  if (info.kind === "task") {
    const pantry = routed.route === "housekeeping"
    const [, next, created] = ensureTask(db, {
      key, title: `${routed.action} · ${where}`, dept: info.dept, location: where, source, role: info.role,
      due: new Date(Date.now() + 4 * 3600000).toISOString(), priority: "High",
      ...(pantry ? { formId: "hk-ward-hallway", formHeader: { area: where } } : {}),
      note: `${t.code} finding: ${row}${obs ? ` — ${obs}` : ""}`, verifierRole: checker,
    }, actor)
    if (created && pantry) logEvent("ward.pantry_issue", `Pantry / fridge issue on ${where}: ${row}`, actor, [`Housekeeping: service request on the ward hallway & pantry checklist (${where})`], { type: "form", id: rec.id, ref: rec.ref })
    return [next, created ? "task" : ""]
  }
  if (info.kind === "ncr") {
    const [, next, created] = ensureNcr(db, {
      key, dept: "food", source: { ...source, col: "Finding" }, location: where, category: "Food safety", severity: "Major",
      description: `${t.code} · ${where} · ${row}${obs ? ` — ${obs}` : ""}`, ownerRole: info.role, verifierRoles: ["Food Safety Section"],
      containment: obs ? `On the form: ${obs}` : "",
    }, actor)
    return [next, created ? "ncr" : ""]
  }
  const [, next, created] = ensureRequest(db, {
    key, kind: "Work order", fromDept: "food", toDept: "support", source,
    location: where, category: "Equipment repair", priority: "High",
    title: `${routed.action} · ${where}`, description: `${t.code} finding: ${row}${obs ? ` — ${obs}` : ""}`, requesterRole: inspector, requester: rec.createdBy,
  }, actor)
  return [next, created ? "request" : ""]
}

/** Who corrects and who verifies a finding on each kind of form (verifier is always KFMC). */
export function ncrRoles(t: FormTemplate): { owner: string; verifiers: string[] } {
  if (t.dept === "housekeeping") return { owner: "Supervisor", verifiers: ["Housekeeping Section Head"] }
  // Food v2 §1: the form's owner corrects; the Food Safety Specialist closes it with evidence (KFMC when the owner is the Specialist).
  const owner = t.chain[0]?.roles[0] || "Food Safety Specialist"
  if (owner === "Food Safety Specialist") return { owner, verifiers: ["Food Safety Section"] }
  return { owner, verifiers: ["Food Safety Specialist"] }
}
/** Sample severity scale — Pending KFMC confirmation. */
export const severityOf = (t: FormTemplate): Severity => (t.category === "CCP records" ? "Critical" : t.category === "OPRP records" ? "Major" : "Minor")

const LOCATION_KEYS = ["hospital", "ward", "area", "room", "unit", "location", "fryer", "site"]
export const locationOf = (t: FormTemplate, rec: Pick<FormRecord, "header">) =>
  LOCATION_KEYS.map((k) => rec.header[k]).filter(Boolean).join(" · ") || (t.dept === "food" ? "Main Kitchen" : "—")

/** Forms whose out-of-limit reading points at a piece of equipment → work order to Support. */
const EQUIPMENT: Record<string, (rec: FormRecord) => string> = {
  "oprp-02": (r) => r.header.unit || "Cold room",
  "oprp-06": () => "Dish washing machine",
  "fryer-temp": (r) => `Fryer ${r.header.fryer || ""}`.trim(),
  "room-temp": (r) => r.header.room || "Room air conditioning",
}

const formSource = (rec: FormRecord, t: FormTemplate) => ({ kind: "form" as const, id: rec.id, ref: rec.ref, label: `${t.code} · ${t.title}` })

/** Raises the NCRs (and work orders) for a submitted record. Safe to run twice: keys are per cell. */
function raiseFindings(db: EngineDb, rec: FormRecord, t: FormTemplate, actor: Actor): [EngineDb, Made] {
  let next = db
  const made: Made = { ncrs: 0, wos: 0, tasks: 0 }
  const { owner, verifiers } = ncrRoles(t)
  const severity = severityOf(t)
  const location = locationOf(t, rec)
  const equipment = EQUIPMENT[t.id]?.(rec)
  t.sections.forEach((section, s) =>
    rowsOf(t, rec, s).forEach((row, r) =>
      colsOf(t, rec, s).forEach((col) => {
        const reason = cellIssue(t, rec, s, r, col)
        if (!reason || col.noAction) return
        const routed = ROUTED_FORMS[t.id]?.[row]
        if (routed) {
          const [after, kind] = routeFinding(next, rec, t, s, r, row, routed, actor)
          next = after
          if (kind === "ncr") made.ncrs++
          else if (kind === "request") made.wos++
          else if (kind === "task") made.tasks++
          return
        }
        const numeric = col.type === "temp" || col.type === "number"
        const reading = numeric ? `${val(rec, s, r, col)}${col.unit || ""}` : undefined
        const re = recheckOf(t, rec, s, r, col)
        const action = (rec.values[cellKey(s, r, "__action")] || "").trim()
        const repeats: Measurement[] = re.state === "resolved" || re.state === "inspection"
          ? [{ at: rec.createdAt, by: rec.createdBy, role: t.chain[0].roles[0], value: `${re.value}${col.unit || ""}`, note: `Re-check recorded on the form after ${section.recheck} min`, withinLimit: re.state === "resolved" }]
          : []
        const isEquipmentFault = Boolean(equipment) && numeric && re.state !== "resolved"
        const containment = [
          action && `On the form: ${action}`,
          t.id === "oprp-02" && isEquipmentFault && `Stock in ${equipment} placed on hold (quarantine) until a product assessment is recorded.`,
        ].filter(Boolean).join("\n")
        const [ncr, afterNcr, created] = ensureNcr(next, {
          key: `form:${rec.id}:${s}:${r}:${col.key}`,
          dept: t.dept,
          source: { ...formSource(rec, t), row, col: col.label, reading, limit: numeric ? limitText(t, rec, s, r, col) : undefined },
          location,
          category: t.dept === "housekeeping" ? "Cleaning" : t.category.replace(/ records$/, ""),
          severity,
          description: `${t.code} · ${row.length > 70 ? `${row.slice(0, 67)}…` : row} · ${col.label}: ${reason}`,
          ownerRole: owner,
          verifierRoles: verifiers,
          containment,
          repeats,
          correction: repeats.some((m) => m.withinLimit) ? action : "",
          status: repeats.some((m) => m.withinLimit) ? "Pending Verification" : "Open",
        }, actor)
        next = afterNcr
        if (!created) return
        made.ncrs++
        // A cold room out of limit puts the stock kept in it on hold until a product assessment.
        if (t.id === "oprp-02" && isEquipmentFault && equipment && actor !== SYSTEM) quarantineLocation(equipment, ncr.id, ncr.ref, actor)
        if (isEquipmentFault) {
          const [, afterWo, woCreated] = ensureRequest(next, {
            key: `wo:${rec.id}:${equipment}`,
            kind: "Work order",
            fromDept: t.dept,
            toDept: "support",
            source: formSource(rec, t),
            ncrId: ncr.id,
            location: `${equipment} · ${location}`,
            category: "Equipment repair",
            priority: severity === "Critical" ? "Urgent" : "High",
            title: `${equipment}: ${col.label} ${reason}`,
            description: `Raised automatically from ${rec.ref} (${t.code}) with ${ncr.ref}. Closing this work order does not close ${ncr.ref}: food safety must re-verify.`,
            requesterRole: owner,
            requester: rec.createdBy,
          }, actor)
          next = afterWo
          if (woCreated) made.wos++
        }
      }),
    ),
  )
  return [next, made]
}

/** Called when a record is submitted (first time or after correction). */
export function onFormSubmitted(rec: FormRecord, actor: Actor, resubmitted: boolean) {
  const t = templateOf(rec)
  if (!t) return { ncrs: 0, wos: 0, tasks: 0 }
  let made: Made = { ncrs: 0, wos: 0, tasks: 0 }
  updateEngine((db) => {
    let next = audit(db, actor, "form", rec.id, rec.ref, resubmitted ? "Resubmitted" : "Submitted", { to: rec.status, comment: t.code })
    ;[next, made] = raiseFindings(next, rec, t, actor)
    // The correction task for a returned record is complete once it is resubmitted.
    next.tasks.filter((x) => x.key.startsWith(`correct:${rec.id}:`) && !taskDone(x.status)).forEach((x) => (next = setTaskStatus(next, x.id, "Completed", actor, `${rec.ref} resubmitted`)))
    if (rec.status === "In review") t.chain[rec.step]?.roles.forEach((r) => (next = notify(next, r, "approval", `${rec.ref} · ${t.title} is waiting for your signature (${t.chain[rec.step].label})`, { type: "form", id: rec.id })))
    return next
  })
  return made
}

/** Called after a signature or a return. */
export function onFormSigned(before: FormRecord, after: FormRecord, actor: Actor, comment = "") {
  const t = templateOf(after)
  if (!t) return
  updateEngine((db) => {
    let next = db
    if (after.status === "Returned") {
      next = audit(next, actor, "form", after.id, after.ref, "Returned", { from: before.status, to: "Returned", comment })
      const round = after.versions?.length || 1
      const [, withTask] = ensureTask(next, {
        key: `correct:${after.id}:${round}`,
        title: `Correct and resubmit ${after.ref} · ${t.title}`,
        dept: t.dept,
        location: locationOf(t, after),
        source: { ...formSource(after, t) },
        formId: t.id,
        recordId: after.id,
        role: t.chain[0].roles[0],
        assignee: after.createdBy,
        due: new Date(Date.now() + 4 * 3600000).toISOString(),
        priority: "High",
        note: `Returned by ${actor.person} (${actor.role}): ${comment || "no comment"}`,
      }, actor)
      next = notify(withTask, t.chain[0].roles[0], "returned", `${after.ref} was returned: ${comment || "no comment"}`, { type: "form", id: after.id }, after.createdBy)
      return next
    }
    const step = t.chain[before.step]
    next = audit(next, actor, "form", after.id, after.ref, after.status === "Approved" ? "Approved" : `Signed · ${step?.label}`, { from: before.status, to: after.status, comment })
    if (after.status === "In review") t.chain[after.step]?.roles.forEach((r) => (next = notify(next, r, "approval", `${after.ref} · ${t.title} is waiting for your signature (${t.chain[after.step].label})`, { type: "form", id: after.id })))
    return next
  })
}

export function onFormEvent(rec: FormRecord, actor: Actor, action: string, comment = "") {
  updateEngine((db) => audit(db, actor, "form", rec.id, rec.ref, action, { comment }))
}

/**
 * First start of the engine in this browser: raise the findings for records that were already
 * submitted before the engine existed (sample data), so the registers are not empty and agree
 * with the forms. Runs once.
 */
/** Section 1 time limits: an overdue sign-off reminds the current signer once and shows on the Support Services dashboard. */
function escalateSignoffs() {
  const KEY = "kfmc-signoff-escalated"
  const done = new Set<string>(JSON.parse(localStorage.getItem(KEY) || "[]"))
  const due = loadForms().records.filter((r) => r.status === "In review").map((r) => ({ r, t: templateOf(r) })).filter((x) => x.t && signOverdue(x.t, x.r) && !done.has(`${x.r.id}:${x.r.step}`))
  if (!due.length) return
  updateEngine((e) => due.reduce((n, { r, t }) => t!.chain[r.step].roles.reduce((m, role) => notify(m, role, "sla", `Overdue sign-off · ${r.ref} ${t!.code} — waiting for ${t!.chain[r.step].title} since ${new Date(r.signatures[r.signatures.length - 1]?.at || r.createdAt).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}`, { type: "form", id: r.id }), n), e))
  due.forEach(({ r }) => done.add(`${r.id}:${r.step}`))
  localStorage.setItem(KEY, JSON.stringify([...done].slice(-2000)))
}
export function bootEngine() {
  ensurePpmOrders()
  escalateSignoffs()
  const db = loadEngine()
  if (db.backfilled) {
    const escalated = escalateOverdue(db)
    if (escalated !== db) updateEngine(() => escalated)
    return
  }
  const forms = loadForms()
  updateEngine((start) => {
    let next = start
    forms.records
      .filter((r) => r.status !== "Draft")
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .forEach((rec) => {
        const t = templateOf(rec)
        if (!t) return
        ;[next] = raiseFindings(next, rec, t, SYSTEM)
        if (rec.status === "Returned") {
          const ret = [...rec.signatures].reverse().find((s) => s.action === "Returned")
          ;[, next] = ensureTask(next, { key: `correct:${rec.id}:1`, title: `Correct and resubmit ${rec.ref} · ${t.title}`, dept: t.dept, location: locationOf(t, rec), source: formSource(rec, t), formId: t.id, recordId: rec.id, role: t.chain[0].roles[0], assignee: rec.createdBy, due: new Date(Date.now() + 2 * 3600000).toISOString(), priority: "High", note: ret ? `Returned by ${ret.name}: ${ret.comment || "no comment"}` : "Returned for correction" })
        }
      })
    return { ...next, backfilled: true }
  })
}
