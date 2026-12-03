/**
 * Cross-department event bus (Food v2 brief, section 5 and 6). A department emits an event; the
 * handler creates the task, request or record change in the target department, links it back to the
 * source record, and the event is logged with what it caused. Synthetic events only — no HIS feed.
 */
import { audit, ensureRequest, ensureTask, loadEngine, notify, updateEngine, type Actor, type EngineDb } from "./engine"
import { changeDiet, loadCatering, setTray, updateCatering } from "./catering-data"
import { areaOf, loadRooms, simulateDischarge } from "./rooms-data"

export type EventType =
  | "patient.discharged" | "patient.iso_flagged" | "ward.pantry_issue" | "trays.uncollected" | "pest.sighted"
  | "housing.movement_completed" | "maintenance.requested" | "extract.submitted"
  | "signoff.overdue" | "nc.opened" | "nc.overdue" | "evacuation.breach" | "override.requested"
export type Source = { type: string; id: string; ref: string }
export type BusEvent = { id: string; type: EventType; at: string; by: string; role: string; summary: string; source?: Source; effects: string[] }
const KEY = "kfmc-events-v1"
const hours = (h: number) => new Date(Date.now() + h * 3600000).toISOString()
export const loadEvents = (): BusEvent[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]")
  } catch {
    return []
  }
}
function record(ev: BusEvent) {
  localStorage.setItem(KEY, JSON.stringify([ev, ...loadEvents()].slice(0, 400)))
  window.dispatchEvent(new Event("kfmc-events"))
}
/** For events raised inside another transaction (form routing): log what already happened. */
export function logEvent(type: EventType, summary: string, actor: Actor, effects: string[], source?: Source) {
  record({ id: crypto.randomUUID(), type, at: new Date().toISOString(), by: actor.person, role: actor.role, summary, source, effects })
}

/* ───────────── Staff-meal entitlement (5.2): one record per KFMC ID ───────────── */
export type Entitlement = { kfmcId: string; name: string; from: string; to?: string; source: string }
const EKEY = "kfmc-meal-entitlements-v1"
export const loadEntitlements = (): Entitlement[] => {
  try {
    return JSON.parse(localStorage.getItem(EKEY) || "[]")
  } catch {
    return []
  }
}
const saveEntitlements = (list: Entitlement[]) => localStorage.setItem(EKEY, JSON.stringify(list))
export const entitled = (kfmcId: string, day = new Date().toISOString().slice(0, 10)) => loadEntitlements().some((e) => e.kfmcId === kfmcId && e.from <= day && (!e.to || e.to >= day))

export type Payloads = {
  "patient.discharged": { patientId: string }
  "patient.iso_flagged": { patientId: string; isolation: boolean }
  "ward.pantry_issue": { ward: string; shift?: string; note: string; source?: Source }
  "trays.uncollected": { ward: string; room?: string; note?: string }
  "pest.sighted": { area: string; note: string; source?: Source }
  "housing.movement_completed": { kfmcId: string; name: string; type: string; date: string; ref: string }
  "maintenance.requested": { key: string; fromDept: "food" | "housing" | "housekeeping"; location: string; title: string; description: string; source: Source; priority?: "Urgent" | "High" | "Normal" }
  "extract.submitted": { month: string; amount: number; by: string }
}

/** Emits an event: runs its handler and logs the event with its effects. Returns the effects or an error. */
export function emit<T extends keyof Payloads>(type: T, p: Payloads[T], actor: Actor, source?: Source): { effects: string[]; error?: string } {
  const effects: string[] = []
  let summary = type as string
  const src = (s?: Source) => ({ kind: "event" as const, id: s?.id || crypto.randomUUID(), ref: s?.ref || type, label: `Event ${type}` })
  switch (type) {
    case "patient.discharged": {
      const x = p as Payloads["patient.discharged"]
      const pt = loadCatering().patients.find((q) => q.id === x.patientId)
      if (!pt || pt.status !== "Admitted") return { effects, error: "Patient is not admitted" }
      summary = `${pt.label} discharged from ${pt.ward} · ${pt.room}`
      if (loadRooms().rooms.some((r) => r.id === pt.room)) {
        const err = simulateDischarge(pt.room, actor)
        if (err) return { effects, error: err }
        const ev = loadRooms().events[0]
        effects.push(`Food: ${ev.cancelledTrays} next meal${ev.cancelledTrays === 1 ? "" : "s"} cancelled, bed dropped from the diet census`, `Housekeeping: discharge / terminal cleaning task for ${pt.room}`)
      } else {
        const before = loadCatering().trays.filter((t) => t.patientId === pt.id && t.status === "Cancelled").length
        updateCatering((db) => changeDiet(db, pt.id, { status: "Discharged" }, actor)[0])
        const n = loadCatering().trays.filter((t) => t.patientId === pt.id && t.status === "Cancelled").length - before
        updateEngine((e) => ensureTask(e, { key: `event:discharge:${pt.id}`, title: `Discharge cleaning · ${pt.ward} · ${pt.room}`, dept: "housekeeping", location: `${pt.ward} · ${pt.room}`, source: src(source), role: "Team Leader", due: hours(2), priority: "High", note: `Patient discharged (${pt.mrn}). ${pt.isolation ? "Isolation room — apply the isolation cleaning checklist." : ""}` }, actor)[1])
        effects.push(`Food: ${n} next meal${n === 1 ? "" : "s"} cancelled`, `Housekeeping: discharge cleaning task for ${pt.room}`)
      }
      break
    }
    case "patient.iso_flagged": {
      const x = p as Payloads["patient.iso_flagged"]
      const pt = loadCatering().patients.find((q) => q.id === x.patientId)!
      summary = `${pt.label} (${pt.ward} · ${pt.room}) ${x.isolation ? "flagged isolation" : "isolation lifted"}`
      updateCatering((db) => {
        let [out] = changeDiet(db, pt.id, { isolation: x.isolation }, actor)
        const open = out.trays.filter((t) => t.patientId === pt.id && ["Planned", "Assembled", "Verified"].includes(t.status))
        if (x.isolation && open.length) out = setTray(out, open.map((t) => t.id), "Planned", actor, { flag: "ISO — disposable tray" })
        return out
      })
      effects.push(x.isolation ? "Food: disposable / ISO trays marked on tray tracking" : "Food: ISO flag removed")
      if (x.isolation) {
        updateEngine((e) => ensureTask(e, { key: `event:iso:${pt.id}:${new Date().toISOString().slice(0, 10)}`, title: `Isolation cleaning checklist · ${pt.ward} · ${pt.room}`, dept: "housekeeping", location: `${pt.ward} · ${pt.room}`, source: src(source), role: "Team Leader", due: hours(4), priority: "High", note: `Patient flagged ISO by ${actor.role}. Apply the isolation cleaning checklist.` }, actor)[1])
        effects.push(`Housekeeping: isolation cleaning task for ${pt.room}`)
      }
      break
    }
    case "ward.pantry_issue": {
      const x = p as Payloads["ward.pantry_issue"]
      summary = `Pantry / fridge issue on ${x.ward}: ${x.note}`
      const area = areaOf(x.ward)
      updateEngine((e) => ensureTask(e, { key: `event:pantry:${x.source?.id || x.ward}:${x.note}`, title: `Standard daily cleaning of ward hallway, nurse station & pantry · ${x.ward}`, dept: "housekeeping", location: x.ward, source: src(x.source || source), role: "Supervisor", due: hours(4), priority: "High", formId: "hk-ward-hallway", formHeader: { hospital: area?.hospital || "Main Hospital", area: x.ward, ...(x.shift ? { shift: x.shift } : {}) }, note: `Food ward inspection: ${x.note}` }, actor)[1])
      effects.push(`Housekeeping: service request on the ward hallway & pantry checklist (${x.ward})`)
      break
    }
    case "trays.uncollected": {
      const x = p as Payloads["trays.uncollected"]
      summary = `Uncollected trays seen on ${x.ward}${x.room ? ` · ${x.room}` : ""}`
      updateEngine((e) => notify(e, "Nutrition Supervisor", "sla", `Uncollected trays reported by ${actor.role} (${actor.person}) on ${x.ward}${x.room ? ` · ${x.room}` : ""}${x.note ? ` — ${x.note}` : ""}`, { type: "operation", id: x.ward }))
      const today = new Date().toISOString().slice(0, 10)
      updateCatering((db) => ({ ...db, trolleys: db.trolleys.map((t) => (t.ward === x.ward && t.date === today && t.status === "Arrived" ? { ...t, alerted: true } : t)), trays: db.trays.map((t) => (t.ward === x.ward && t.date === today && t.status === "Delivered" ? { ...t, flag: `Uncollected — reported by ${actor.role}`, history: [...t.history, { at: new Date().toISOString(), by: actor.person, text: "Reported uncollected by Housekeeping" }] } : t)) }))
      effects.push("Food: alert to the Nutrition Supervisor", `Food: logged on the ${x.ward} tray & trolley report`)
      break
    }
    case "pest.sighted": {
      const x = p as Payloads["pest.sighted"]
      summary = `Pest sighted · ${x.area}: ${x.note}`
      updateEngine((e) => ensureTask(e, { key: `event:pest:${x.source?.id || x.area}`, title: `UV & fumigation request · ${x.area}`, dept: "housekeeping", location: x.area, source: src(x.source || source), role: "Supervisor", due: hours(8), priority: "Urgent", formId: "hk-uv-fumigation", formHeader: { area: x.area }, note: `Pest sighting on a Food record: ${x.note}. The visit record comes back to the Food pest sheet.` }, actor)[1])
      effects.push(`Housekeeping: UV & fumigation request for ${x.area}`)
      break
    }
    case "housing.movement_completed": {
      const x = p as Payloads["housing.movement_completed"]
      const list = loadEntitlements()
      const ends = x.type === "Exit" || x.type === "Live-Out"
      summary = `${x.type}: ${x.name} (${x.kfmcId}) on ${x.date}`
      if (ends) {
        saveEntitlements(list.map((e) => (e.kfmcId === x.kfmcId && !e.to ? { ...e, to: x.date } : e)))
        effects.push(`Food: staff-meal entitlement ends ${x.date}`)
      } else if (x.type === "New arrival" || x.type === "Live-In") {
        if (!list.some((e) => e.kfmcId === x.kfmcId && !e.to)) saveEntitlements([{ kfmcId: x.kfmcId, name: x.name, from: x.date, source: x.ref }, ...list])
        effects.push(`Food: staff-meal (cafeteria) entitlement from ${x.date}`)
      } else effects.push("Food: entitlement unchanged (relocation)")
      break
    }
    case "maintenance.requested": {
      const x = p as Payloads["maintenance.requested"]
      summary = `${x.title} · ${x.location}`
      let ref = ""
      updateEngine((e) => {
        const [wo, next] = ensureRequest(e, { key: x.key, kind: "Work order", fromDept: x.fromDept, toDept: "support", source: { kind: "event", id: x.source.id, ref: x.source.ref, label: `${x.fromDept} maintenance` }, location: x.location, category: "Building maintenance", priority: x.priority || "Normal", title: x.title, description: x.description, requesterRole: actor.role, requester: actor.person }, actor)
        ref = wo.ref
        return next
      })
      effects.push(`Maintenance: work order ${ref} in the shared engine`)
      break
    }
    case "extract.submitted": {
      const x = p as Payloads["extract.submitted"]
      summary = `Monthly extract ${x.month} submitted · SAR ${Math.round(x.amount).toLocaleString()}`
      updateEngine((e) => ["Support Services Accountant", "Support Services Director"].reduce((n: EngineDb, r) => notify(n, r, "task", `Food extract ${x.month} submitted by ${x.by} — SAR ${Math.round(x.amount).toLocaleString()}; it reaches you after KFMC verification and certification`, { type: "extract", id: x.month }), e))
      effects.push("Support Services: Accountant and Director notified")
      break
    }
  }
  updateEngine((e) => audit(e, actor, "operation", source?.id || type, type, `Event ${type}`, { comment: `${summary} → ${effects.join("; ")}` }))
  record({ id: crypto.randomUUID(), type, at: new Date().toISOString(), by: actor.person, role: actor.role, summary, source, effects })
  void loadEngine
  return { effects }
}
