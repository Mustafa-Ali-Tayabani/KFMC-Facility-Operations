/**
 * Support Services operations (build prompt, part 3): penalty lines (from a rule, a finding or by
 * hand) that land on a contract's next open extract, and the service-desk extras: repair cost with
 * Director approval above the threshold, the resident's rating, and write-back to the source record.
 * Every change is audited in the shared engine (who, when, old → new, reason).
 */
import { audit, loadEngine, notify, responseDueOf, updateEngine, type Actor, type Ncr, type ServiceRequest } from "./engine"
import { loadMaster } from "./ss-master"
import { loadHousing, saveHousing } from "./housing-data"

const KEY = "kfmc-ss-penalty-lines-v1"
const now = () => new Date().toISOString()
const read = (): PenaltyLine[] => { try { return JSON.parse(localStorage.getItem(KEY) || "[]") } catch { return [] } }
const write = (x: PenaltyLine[]) => { localStorage.setItem(KEY, JSON.stringify(x)); window.dispatchEvent(new Event("kfmc-engine")) }

export type PenaltyLine = {
  id: string; ref: string; contractId: string; month: string
  source: "Rule" | "Finding" | "Manual"; ruleCode?: string; ncrId?: string; ncrRef?: string
  item: string; amount: number
  /** Draft until the Accountant or Director confirms it; Waived after an approved waiver. */
  status: "Draft" | "Confirmed" | "Waived" | "Cancelled"
  /** A line priced from a Pending rule is shown but never deducted. */
  basis: "Confirmed" | "Pending KFMC confirmation"
  createdBy: string; createdByRole: string; createdAt: string
  log: { at: string; by: string; role: string; action: string; comment?: string }[]
}
export const loadPenaltyLines = () => read()
/** Lines that are deducted on an extract: confirmed, priced from a confirmed rule (or by hand), not waived. */
export const appliedLines = (contractId: string, month: string) => read().filter((l) => l.contractId === contractId && l.month === month && l.status === "Confirmed" && l.basis === "Confirmed")
export const appliedTotal = (contractId: string, month: string) => appliedLines(contractId, month).reduce((n, l) => n + l.amount, 0)

/** Whether a contract's extract for a month has had its final approval (figures locked). */
export function extractApproved(contractId: string, m: string): boolean {
  try {
    if (contractId === "housekeeping") return JSON.parse(localStorage.getItem("kfmc-hk-extract-v1") || "{}")[m]?.status === "Approved"
    if (contractId === "catering") return JSON.parse(localStorage.getItem("kfmc-food-extract-v2") || "{}")[m]?.status === "Approved"
  } catch { /* ignore */ }
  return false
}
/** The next open extract month for a contract: the finding's month, or the following month once that one is approved. */
export function nextExtractMonth(contractId: string, from: string): string {
  const approved = (m: string) => extractApproved(contractId, m)
  let m = from.slice(0, 7)
  for (let i = 0; i < 12 && approved(m); i++) { const [y, mm] = m.split("-").map(Number); const d = new Date(y, mm, 1); m = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` }
  return m
}
export const contractForDept = (dept: string) => (dept === "food" ? "catering" : dept === "housekeeping" ? "housekeeping" : dept === "housing" ? "maintenance" : "maintenance")

export function addPenaltyLine(spec: Pick<PenaltyLine, "contractId" | "source" | "item" | "amount"> & { ruleCode?: string; ncr?: Ncr; month?: string; reason: string }, actor: Actor): [PenaltyLine | null, string] {
  if (!spec.item.trim()) return [null, "Describe the penalty item"]
  if (!spec.reason.trim()) return [null, "A reason is required"]
  const list = read()
  if (spec.ncr && list.some((l) => l.ncrId === spec.ncr!.id && l.status !== "Cancelled")) return [null, `${spec.ncr.ref} already has a penalty line`]
  const rule = spec.ruleCode ? loadMaster().penalties.find((p) => p.code === spec.ruleCode && p.contractId === spec.contractId) : undefined
  const amount = rule ? rule.amount : spec.amount
  if (!(amount > 0)) return [null, "Enter an amount above zero"]
  const month = spec.month || nextExtractMonth(spec.contractId, spec.ncr?.createdAt || now())
  const line: PenaltyLine = {
    id: crypto.randomUUID(), ref: `PL-${String(list.length + 1).padStart(4, "0")}`, contractId: spec.contractId, month, source: spec.source, ruleCode: rule?.code, ncrId: spec.ncr?.id, ncrRef: spec.ncr?.ref,
    item: spec.item.trim(), amount, status: "Draft", basis: rule && rule.status !== "Confirmed" ? "Pending KFMC confirmation" : "Confirmed",
    createdBy: actor.person, createdByRole: actor.role, createdAt: now(), log: [{ at: now(), by: actor.person, role: actor.role, action: "Drafted", comment: spec.reason }],
  }
  write([line, ...list])
  updateEngine((e) => {
    let n = audit(e, actor, "extract", line.id, line.ref, `Penalty line drafted (${line.source})`, { to: `SAR ${amount} · ${month}`, comment: `${line.item} — ${spec.reason}` })
    n = notify(n, "Support Services Accountant", "task", `${line.ref} · draft penalty SAR ${amount} on the ${spec.contractId} extract ${month}${line.ncrRef ? ` (finding ${line.ncrRef})` : ""}`, { type: "extract", id: month })
    return n
  })
  return [line, ""]
}
export function setLineStatus(id: string, status: PenaltyLine["status"], actor: Actor, reason: string): string {
  const list = read()
  const l = list.find((x) => x.id === id)
  if (!l) return "Not found"
  if (status !== "Confirmed" && !reason.trim()) return "A reason is required"
  // A line confirmed after its month's extract was approved moves to the next open extract (approved figures stay locked).
  const month = status === "Confirmed" && extractApproved(l.contractId, l.month) ? nextExtractMonth(l.contractId, l.month) : l.month
  const moved = month !== l.month ? [{ at: now(), by: actor.person, role: actor.role, action: `Moved to ${month}`, comment: `The ${l.month} extract is already approved` }] : []
  write(list.map((x) => (x.id === id ? { ...x, month, status, log: [...x.log, ...moved, { at: now(), by: actor.person, role: actor.role, action: status, comment: reason || undefined }] } : x)))
  updateEngine((e) => {
    let n = audit(e, actor, "extract", id, l.ref, `Penalty line ${status.toLowerCase()}`, { from: l.status, to: status, comment: reason })
    if (moved.length) n = audit(n, actor, "extract", id, l.ref, "Penalty line moved to the next open extract", { from: l.month, to: month, comment: moved[0].comment })
    return n
  })
  return ""
}

/* ───────────── Service desk extras ───────────── */
const EKEY = "kfmc-ss-desk-extra-v1"
export type DeskExtra = { cost?: number; costApproval?: string; rating?: number; ratingNote?: string; writtenBack?: string }
const readX = (): Record<string, DeskExtra> => { try { return JSON.parse(localStorage.getItem(EKEY) || "{}") } catch { return {} } }
export const deskExtra = (id: string): DeskExtra => readX()[id] || {}
export function setDeskExtra(sr: ServiceRequest, patch: DeskExtra, actor: Actor, action: string, comment = "") {
  const all = readX()
  const old = all[sr.id] || {}
  localStorage.setItem(EKEY, JSON.stringify({ ...all, [sr.id]: { ...old, ...patch } }))
  updateEngine((e) => audit(e, actor, "request", sr.id, sr.ref, action, { from: Object.keys(patch).map((k) => `${k}: ${old[k as keyof DeskExtra] ?? "—"}`).join(", "), to: Object.entries(patch).map(([k, v]) => `${k}: ${v}`).join(", "), comment }))
}
/** Average resident rating (1–5) for repairs closed in a month, as a 0–100 KPI value. */
export function ratingKpi(month: string): { value: number; n: number } {
  const x = readX()
  const rated = loadEngine().requests.filter((r) => r.createdAt.startsWith(month) && x[r.id]?.rating)
  if (!rated.length) return { value: 100, n: 0 }
  return { value: Math.round((rated.reduce((n, r) => n + (x[r.id].rating || 0), 0) / rated.length / 5) * 100), n: rated.length }
}
/** Unassigned service requests past their response target (red list). */
export const unassignedPastSla = () => loadEngine().requests.filter((r) => (r.status === "New" || r.status === "Reopened") && new Date(responseDueOf(r)).getTime() < Date.now())
/** The month the Penalties screen opens on: the newest month with draft (unconfirmed) lines, else null. */
export const newestDraftMonth = (): string | null => read().filter((l) => l.status === "Draft").map((l) => l.month).sort().pop() || null

/** Closing or completing a work order updates the record it came from (Housing maintenance today). */
export function writeBack(sr: ServiceRequest, status: "Fixed" | "Closed", actor: Actor): string {
  if (!sr.key.startsWith("housing-maint:")) return ""
  const id = sr.key.slice("housing-maint:".length)
  const h = loadHousing()
  const m = h.maintenance.find((x) => x.id === id)
  if (!m || m.status === "Closed" || (status === "Fixed" && m.status === "Fixed")) return ""
  const text = status === "Closed" ? `Closed with work order ${sr.ref}` : `Repaired under work order ${sr.ref}`
  saveHousing({
    ...h,
    maintenance: h.maintenance.map((x) => (x.id === id ? { ...x, status, log: [...x.log, { at: now(), by: actor.person, role: actor.role, text }] } : x)),
    audit: [{ id: crypto.randomUUID(), at: now(), by: actor.person, role: actor.role, entity: "maintenance", entityId: id, ref: m.ref, action: text, from: m.status, to: status }, ...h.audit],
  })
  return m.ref
}
