/**
 * Housing ↔ Housekeeping and Support (package 6). Approving an allocation puts the unit Under
 * Preparation with a Housekeeping cleaning task and a Support furniture / maintenance work order;
 * a move-out puts the old unit Under Restoration with turnover cleaning (and restoration work when
 * damage was found). The Housing Supervisor's inspection makes the unit Ready (or Available again)
 * only once those items are closed.
 */
import { audit, ensureRequest, ensureTask, loadEngine, notify, taskClosed, updateEngine, type Actor, type EngineDb } from "./engine"
import { unitName, type HousingDb, type HousingRequest, type Unit } from "./housing-data"

export const INSPECTOR = "Housing Supervisor"
const hours = (h: number) => new Date(Date.now() + h * 3600000).toISOString()

/** The cleaning task and work orders of a unit's current preparation / restoration. */
export function cycleItems(e: EngineDb, u: Unit) {
  if (!u.cycle) return { tasks: [], requests: [], open: 0, total: 0 }
  const tasks = e.tasks.filter((t) => t.correlation === u.cycle!.id)
  const requests = e.requests.filter((r) => r.correlation === u.cycle!.id)
  const open = tasks.filter((t) => !taskClosed(t)).length + requests.filter((r) => r.status !== "Closed").length
  return { tasks, requests, open, total: tasks.length + requests.length }
}
export function inspectBlocker(e: EngineDb, u: Unit): string {
  if (!u.cycle) return "Nothing to inspect"
  const x = cycleItems(e, u)
  const open = [...x.tasks.filter((t) => !taskClosed(t)).map((t) => `${t.ref} (${t.status})`), ...x.requests.filter((r) => r.status !== "Closed").map((r) => `${r.ref} (${r.status})`)]
  return open.length ? `Waiting for ${open.join(", ")}` : ""
}

function startCycle(db: HousingDb, unitId: string, kind: "Preparation" | "Restoration", q: HousingRequest, actor: Actor, damage: string[] = []): HousingDb {
  const u = db.units.find((x) => x.id === unitId)
  if (!u) return db
  const name = unitName(db, unitId)
  const id = `unit:${unitId}:${q.id}:${kind}`
  updateEngine((e) => {
    let n = e
    const src = { kind: "housing" as const, id: q.id, ref: q.ref, label: kind === "Preparation" ? `Allocation · ${q.kind}` : q.kind === "Evacuation" ? "Evacuation (Form 8.3)" : "Move-out after relocation" }
    ;[, n] = ensureTask(n, {
      key: `housing:${id}:clean`, title: kind === "Preparation" ? `Unit cleaning before move-in · ${name}` : `Turnover cleaning after move-out · ${name}`,
      dept: "housekeeping", location: name, source: src, correlation: id, role: "Supervisor", due: hours(24), priority: "High",
      note: `${q.ref} · ${kind}. Checked and closed by the Housing Supervisor.`, verifierRole: INSPECTOR,
    }, actor)
    if (kind === "Preparation" || damage.length) {
      ;[, n] = ensureRequest(n, {
        key: `housing:${id}:wo`, kind: "Work order", fromDept: "housing", toDept: "support", source: src, correlation: id, location: name,
        category: kind === "Preparation" ? "Furniture" : "Building maintenance", priority: "High",
        title: kind === "Preparation" ? `Furniture & maintenance readiness · ${name}${u.furnished ? "" : " · unfurnished (8.6)"}` : `Restoration after move-out · ${name}`,
        description: kind === "Preparation" ? `Check furniture, appliances, AC, plumbing and keys before the resident of ${q.ref} moves in.` : `Damage / maintenance found at move-out: ${damage.join("; ")}`,
        requesterRole: INSPECTOR, requester: "Housing Supervisor",
      }, actor)
    }
    n = notify(n, INSPECTOR, "task", `${name} is ${kind === "Preparation" ? "under preparation" : "under restoration"} (${q.ref}) — inspect when the tasks are closed`, { type: "housing", id: q.id })
    return audit(n, actor, "housing", q.id, q.ref, `Unit ${kind === "Preparation" ? "under preparation" : "under restoration"}`, { to: kind === "Preparation" ? "Under Preparation" : "Under Restoration", comment: name })
  })
  return { ...db, units: db.units.map((x) => (x.id === unitId ? { ...x, status: kind === "Preparation" ? "Under Preparation" : "Under Restoration", residentId: kind === "Restoration" ? undefined : x.residentId, cycle: { id, kind, ref: q.ref, since: new Date().toISOString(), damage } } : x)) }
}
export const startPreparation = (db: HousingDb, unitId: string, q: HousingRequest, actor: Actor) => startCycle(db, unitId, "Preparation", q, actor)
export const startRestoration = (db: HousingDb, unitId: string, q: HousingRequest, actor: Actor, damage: string[] = []) => startCycle(db, unitId, "Restoration", q, actor, damage)

/** Housing inspection: Under Preparation → Ready, Under Restoration → Available. */
export function inspectUnit(db: HousingDb, unitId: string, actor: Actor): [HousingDb, string] {
  const u = db.units.find((x) => x.id === unitId)!
  if (actor.role !== INSPECTOR) return [db, "The Housing Supervisor inspects the unit"]
  const block = inspectBlocker(loadEngine(), u)
  if (block) return [db, block]
  const to = u.cycle!.kind === "Preparation" ? "Ready" : "Available"
  updateEngine((e) => audit(e, actor, "housing", u.cycle!.ref, unitName(db, unitId), "Housing inspection passed", { from: u.status, to }))
  return [{ ...db, units: db.units.map((x) => (x.id === unitId ? { ...x, status: to, cycle: undefined } : x)) }, ""]
}
