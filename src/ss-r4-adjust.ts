/**
 * Extract adjustment lines (build prompt, part 3 — Monthly Extracts): a positive or negative amount
 * with a reason, added by the Support Services Accountant or Director before the extract's final
 * approval. An adjustment changes the amount before VAT (a), so VAT follows the contract's VAT base.
 * Every addition and removal is written to the engine audit (who, when, old → new, reason).
 */
import { audit, updateEngine, type Actor } from "./engine"
import { can } from "./permissions"
import { extractApproved } from "./ss-ops"

const KEY = "kfmc-ss-adjustments-v1"
const now = () => new Date().toISOString()
export type AdjContract = "catering" | "housekeeping"
export type Adjustment = {
  id: string; ref: string; contractId: AdjContract; month: string; amount: number; reason: string
  by: string; role: string; at: string
  status: "Active" | "Removed"
  removed?: { by: string; role: string; at: string; reason: string }
}
const read = (): Adjustment[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v : [] } catch { return [] } }
const write = (x: Adjustment[]) => { localStorage.setItem(KEY, JSON.stringify(x)); window.dispatchEvent(new Event("kfmc-engine")) }

export const loadAdjustments = () => read()
/** Adjustments in force on a contract's extract for a month. */
export const adjustmentsFor = (contractId: AdjContract, month: string) => read().filter((a) => a.contractId === contractId && a.month === month && a.status === "Active")
export const adjustmentTotal = (contractId: AdjContract, month: string) => adjustmentsFor(contractId, month).reduce((n, a) => n + a.amount, 0)
const label = (c: AdjContract) => (c === "catering" ? "Catering" : "Housekeeping")
const money = (n: number) => `${n < 0 ? "−" : "+"}SAR ${Math.abs(Math.round(n * 100) / 100).toLocaleString("en-US")}`

export function addAdjustment(spec: { contractId: AdjContract; month: string; amount: number; reason: string }, actor: Actor): [Adjustment | null, string] {
  if (!can(actor.role, "create", "ss.adjustments")) return [null, "Only the Support Services Accountant or Director can add adjustment lines"]
  if (extractApproved(spec.contractId, spec.month)) return [null, "The extract is approved — its figures are locked"]
  if (!Number.isFinite(spec.amount) || spec.amount === 0) return [null, "Enter an amount (positive or negative), not zero"]
  if (!spec.reason.trim()) return [null, "A reason is required"]
  const list = read()
  const a: Adjustment = { id: crypto.randomUUID(), ref: `ADJ-${String(list.length + 1).padStart(4, "0")}`, contractId: spec.contractId, month: spec.month, amount: spec.amount, reason: spec.reason.trim(), by: actor.person, role: actor.role, at: now(), status: "Active" }
  const before = adjustmentTotal(spec.contractId, spec.month)
  write([a, ...list])
  updateEngine((e) => audit(e, actor, "extract", a.id, a.ref, `Adjustment line added · ${label(a.contractId)} extract ${a.month}`, { from: `Adjustments ${money(before)}`, to: `Adjustments ${money(before + a.amount)} (${money(a.amount)})`, comment: a.reason }))
  return [a, ""]
}
export function removeAdjustment(id: string, actor: Actor, reason: string): string {
  if (!can(actor.role, "deactivate", "ss.adjustments")) return "Only the Support Services Accountant or Director can remove adjustment lines"
  const list = read()
  const a = list.find((x) => x.id === id)
  if (!a || a.status !== "Active") return "Not found"
  if (extractApproved(a.contractId, a.month)) return "The extract is approved — its figures are locked"
  if (!reason.trim()) return "A reason is required"
  const before = adjustmentTotal(a.contractId, a.month)
  write(list.map((x) => (x.id === id ? { ...x, status: "Removed", removed: { by: actor.person, role: actor.role, at: now(), reason: reason.trim() } } : x)))
  updateEngine((e) => audit(e, actor, "extract", a.id, a.ref, `Adjustment line removed · ${label(a.contractId)} extract ${a.month}`, { from: `Adjustments ${money(before)}`, to: `Adjustments ${money(before - a.amount)}`, comment: reason.trim() }))
  return ""
}
