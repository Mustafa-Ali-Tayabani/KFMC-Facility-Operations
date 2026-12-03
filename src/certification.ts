/**
 * Monthly certification from verified records (package 7). The KFMC reviewer verifies each day's
 * catering operation (the Daily Catering Report): the meals actually served are frozen as that
 * day's verified count. At month end the extract pulls those counts instead of typed numbers;
 * anything without a verified record is listed separately as unverified, and the contractor can
 * dispute a verified count for KFMC to decide.
 */
import { loadCatering, updateCatering, dietOf, type CateringDb, type Operation } from "./catering-data"
import { audit, loadEngine, ncrOpen, updateEngine, type Actor } from "./engine"
import { loadForms, templateOf, issuesOf } from "./forms-data"

export const VERIFIER = "Food Safety Section"
/** Extract category of a patient tray: regular, children or special diet. */
export function categoryOf(dietId: string): "patients" | "children" | "special" {
  const d = dietOf(dietId)
  if (!d) return "special"
  if (d.pediatric) return "children"
  return ["normal", "high-fiber", "hcp", "postpartum"].includes(d.id) ? "patients" : "special"
}
const MEAL_INDEX: Record<string, number> = { Breakfast: 0, Lunch: 1, Dinner: 2, Iftar: 2, Sahoor: 0 }

/** Meals served on the operation's day, by extract category × [breakfast, lunch, dinner]. */
export function servedCounts(cat: CateringDb, op: Operation): Record<string, number[]> {
  const out: Record<string, number[]> = { patients: [0, 0, 0], children: [0, 0, 0], special: [0, 0, 0] }
  cat.trays.filter((t) => t.opId === op.id && (t.status === "Delivered" || t.status === "Collected")).forEach((t) => {
    out[categoryOf(t.dietId)][MEAL_INDEX[t.meal] ?? 1]++
  })
  return out
}
/** Why the day can't be verified yet, or "". */
export function verifyBlocker(cat: CateringDb, op: Operation): string {
  if (op.status === "Planning") return "The plan was never released"
  const open = cat.trays.filter((t) => t.opId === op.id && ["Planned", "Assembled", "Verified", "Dispatched"].includes(t.status))
  if (open.length) return `${open.length} tray${open.length === 1 ? " is" : "s are"} not yet delivered, not served or cancelled`
  return ""
}
export function verifyDay(opId: string, actor: Actor): string {
  if (actor.role !== VERIFIER) return "The day is verified by the KFMC Food Safety Section"
  const cat = loadCatering()
  const op = cat.operations.find((o) => o.id === opId)!
  const block = verifyBlocker(cat, op)
  if (block) return block
  const counts = servedCounts(cat, op)
  updateCatering((db) => ({ ...db, operations: db.operations.map((o) => (o.id === opId ? { ...o, verified: { by: actor.person, at: new Date().toISOString(), counts } } : o)) }))
  const total = Object.values(counts).flat().reduce((a, b) => a + b, 0)
  updateEngine((e) => audit(e, actor, "operation", op.id, op.ref, "Day verified (KFMC)", { comment: `${total} meals served on verified records` }))
  return ""
}
/** Verified catering days of a month: day of month (1-based) → counts. */
export function verifiedDays(month: string): { day: number; ref: string; by: string; counts: Record<string, number[]> }[] {
  return loadCatering().operations.filter((o) => o.date.startsWith(month) && o.verified).map((o) => ({ day: Number(o.date.slice(8, 10)), ref: o.ref, by: o.verified!.by, counts: o.verified!.counts })).sort((a, b) => a.day - b.day)
}

/** Contract KPIs for the month, from the records (definitions and targets Pending KFMC). */
export function monthKpis(month: string) {
  const forms = loadForms().records.filter((r) => (r.header.date || r.createdAt.slice(0, 10)).startsWith(month) && r.status !== "Draft")
  const food = forms.filter((r) => templateOf(r)?.dept === "food")
  const ccp = food.filter((r) => templateOf(r)?.category.startsWith("CCP") || templateOf(r)?.category.startsWith("OPRP"))
  const compliant = ccp.filter((r) => !issuesOf(templateOf(r)!, r).length).length
  const dispatch = food.filter((r) => r.templateId === "ccp-04")
  const onTime = dispatch.filter((r) => !issuesOf(templateOf(r)!, r).some((x) => x.col === "Time at ward")).length
  const e = loadEngine()
  const ncrs = e.ncrs.filter((n) => n.dept === "food" && n.createdAt.startsWith(month))
  const reqs = e.requests.filter((r) => r.fromDept === "food" && r.createdAt.startsWith(month))
  const metSla = reqs.filter((r) => r.status === "Closed" && r.completion && r.completion.at <= r.slaDue).length
  const cat = loadCatering()
  const ops = cat.operations.filter((o) => o.date.startsWith(month))
  const trays = cat.trays.filter((t) => ops.some((o) => o.id === t.opId) && !["Not eligible", "Cancelled"].includes(t.status))
  const served = trays.filter((t) => t.status === "Delivered" || t.status === "Collected").length
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—")
  return [
    { kpi: "CCP / OPRP records within limit", value: pct(compliant, ccp.length), detail: `${compliant} of ${ccp.length} records` },
    { kpi: "On-time delivery to wards (≤ 60 min, CCP-CF-04)", value: pct(onTime, dispatch.length), detail: `${onTime} of ${dispatch.length} dispatches` },
    { kpi: "Meals served vs planned", value: pct(served, trays.length), detail: `${served} of ${trays.length} oral trays` },
    { kpi: "Food safety NCRs raised / still open", value: `${ncrs.length} / ${ncrs.filter(ncrOpen).length}`, detail: `${ncrs.filter((n) => n.severity === "Critical").length} critical` },
    { kpi: "Work orders closed within SLA", value: pct(metSla, reqs.length), detail: `${metSla} of ${reqs.length} raised by catering` },
    { kpi: "Days verified by KFMC", value: `${ops.filter((o) => o.verified).length} / ${ops.length}`, detail: "Daily Catering Operations this month" },
  ]
}
