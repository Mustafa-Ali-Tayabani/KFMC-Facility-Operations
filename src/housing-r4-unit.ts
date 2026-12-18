/**
 * Round 4 · unit detail actions that are not master-data edits: a maintenance request raised by
 * housing staff for a unit (the resident raises their own through the Maintenance screen). It goes
 * to the same list, the Maintenance Supervisor, the work-order engine and the housing audit as a
 * resident's request. A request for an empty unit has no resident to confirm the fix, so the
 * Maintenance Supervisor (or a housing planner) closes it after it is fixed.
 */
import { emit } from "./events"
import { R_MAINT, unitName, type HousingDb, type MaintCategory, type MaintRequest } from "./housing-data"
import { addAudit, addNotice, type Actor, type Out } from "./housing-service"
import { canMaster, um } from "./housing-master"

const now = () => new Date().toISOString()
/** Who may raise a maintenance request from the unit detail: housing planners, supervisors and the Maintenance Supervisor. */
export const canRaiseMaint = (role: string) => canMaster(role, "maintStatus", "unit") || canMaster(role, "edit", "unit")

export function raiseUnitMaint(db: HousingDb, actor: Actor, unitId: string, f: { category: MaintCategory; description: string; slot: string }): Out {
  if (!canRaiseMaint(actor.role)) return { db, error: `${actor.role} can't raise maintenance requests for a unit` }
  const u = db.units.find((x) => x.id === unitId)
  if (!u) return { db, error: "Unit not found" }
  if (!f.description.trim()) return { db, error: "Describe the problem." }
  const resident = db.residents.find((r) => r.id === u.residentId) || db.residents.find((r) => r.unitId === u.id)
  const ref = `MT-${new Date().getFullYear()}-${String(230 + db.maintenance.length + 1).padStart(4, "0")}`
  const m: MaintRequest = {
    id: crypto.randomUUID(), ref, residentId: resident?.id || "", unitId: u.id, category: f.category, description: f.description.trim(), slot: f.slot, photos: [],
    status: "Submitted", createdAt: now(), log: [{ at: now(), by: actor.person, role: actor.role, text: `Submitted by ${actor.role} for ${um(u).code || u.unit}` }],
  }
  let d: HousingDb = { ...db, maintenance: [m, ...db.maintenance] }
  d = addAudit(d, actor, "maintenance", m.id, ref, "Maintenance request raised from the unit", { comment: `${um(u).code || u.unit} · ${f.category} · ${f.description.trim()}` })
  d = addNotice(d, R_MAINT, `${ref} · ${f.category} at ${unitName(d, u.id)} — ${f.description.trim()} (raised by ${actor.role})`, ref)
  emit("maintenance.requested", { key: `housing-maint:${m.id}`, fromDept: "housing", location: unitName(d, u.id), title: `${f.category} · ${ref}`, description: f.description.trim(), source: { type: "maintenance", id: m.id, ref } }, actor, { type: "maintenance", id: m.id, ref })
  return { db: d, msg: `${ref} sent to the Maintenance Supervisor` }
}

/** Closes a fixed request that has no resident to confirm it (raised for an empty unit). */
export function closeNoResidentMaint(db: HousingDb, actor: Actor, id: string, note: string): Out {
  const m = db.maintenance.find((x) => x.id === id)
  if (!m) return { db, error: "Request not found" }
  if (actor.role !== R_MAINT && !canMaster(actor.role, "edit", "unit")) return { db, error: `${actor.role} can't close maintenance requests` }
  if (m.residentId) return { db, error: "The resident confirms and closes this request." }
  if (m.status !== "Fixed") return { db, error: "Mark it fixed first." }
  if (!note.trim()) return { db, error: "Say how the fix was checked." }
  const d: HousingDb = { ...db, maintenance: db.maintenance.map((x) => (x.id === id ? { ...x, status: "Closed" as const, closedAt: now(), log: [...x.log, { at: now(), by: actor.person, role: actor.role, text: `Closed — ${note.trim()}` }] } : x)) }
  return { db: addAudit(d, actor, "maintenance", id, m.ref, "Closed (no resident to confirm)", { from: "Fixed", to: "Closed", comment: note.trim() }), msg: `${m.ref} closed` }
}
