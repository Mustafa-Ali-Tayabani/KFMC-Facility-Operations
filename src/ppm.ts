/**
 * Preventive maintenance from the PPM Facility Equipment Schedule 2026 (package 8): every area is
 * planned for the 1st week of each month. When the month starts, each area gets one Support work
 * order (once); if the area's PPM record isn't filed and the work order isn't done by the 7th, it
 * is overdue and escalates through the engine's SLA alerts.
 */
import { ppmAreas } from "./ppm-data"
import { ensureRequest, loadEngine, updateEngine, SYSTEM, type ServiceRequest } from "./engine"

export const ppmMonth = (d = new Date()) => d.toISOString().slice(0, 7)
const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString("en", { month: "long", year: "numeric" })
/** Work order for an area's PPM this month (undefined until created). */
export const ppmOrder = (area: string, month = ppmMonth()) => loadEngine().requests.find((r) => r.key === `ppm:${area}:${month}`)

/** Creates this month's PPM work orders once (idempotent by area + month). Returns how many were new. */
export function ensurePpmOrders(month = ppmMonth()): number {
  let made = 0
  const existing = new Set(loadEngine().requests.map((r) => r.key))
  if (ppmAreas.every((a) => existing.has(`ppm:${a.code}:${month}`))) return 0
  const due = new Date(`${month}-07T23:59:00`).toISOString()
  updateEngine((e) => {
    let db = e
    ppmAreas.forEach((a) => {
      const label = `${a.code} · ${a.name}`
      let created = false
      let sr: ServiceRequest
      ;[sr, db, created] = ensureRequest(db, {
        key: `ppm:${a.code}:${month}`, kind: "Work order", fromDept: "food", toDept: "support",
        source: { kind: "schedule", id: `ppm:${month}`, ref: "KFMC-FSMS-PRP:ATT:02", label: `PPM schedule 2026 · ${monthName(month)}` },
        location: `Main Kitchen · ${label}`, category: "Preventive maintenance", priority: "Normal",
        title: `Monthly PPM · ${label} · ${a.equipment.length} items`,
        description: `Planned for the 1st week of ${monthName(month)} (2026 PPM schedule). Record it on the PPM form for area ${label}.`,
        requesterRole: "Contractor Project Manager", requester: "PPM schedule",
      }, SYSTEM)
      if (created) {
        made++
        db = { ...db, requests: db.requests.map((r) => (r.id === sr.id ? { ...r, slaDue: due } : r)) }
      }
    })
    return db
  })
  return made
}
