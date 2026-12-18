/**
 * Support Services Management data (review & build brief): contracts master, the approvals that
 * belong to Support Services (4.1), the Housekeeping (Zahran) monthly extract, contractor scores
 * from live data, the Director's red list and the escalation path on the shared event bus (4.3).
 * No duplicated stores: everything is read from the departments' own records.
 */
import { docBlockerFor } from "./ss-master"
import { adjustmentTotal } from "./ss-r4-adjust"
import { appliedTotal, ratingKpi, setLineStatus, unassignedPastSla } from "./ss-ops"
import { audit, loadEngine, ncrOpen, notify, openRecord, responseDueOf, updateEngine, type Actor, type EngineDb, type Ncr } from "./engine"
import { allTemplates, defOf, issuesOf, loadForms, signDue, signOverdue, templateOf } from "./forms-data"
import { loadHousing, saveHousing, stagesFor, unitName, type HousingDb } from "./housing-data"
import { addAudit, addNotice } from "./housing-service"
import { loadRooms, cleaningTasks } from "./rooms-data"
import { loadCatering } from "./catering-data"
import { monthKpis } from "./certification"
import { logEvent } from "./events"
import { foodConfig } from "./food-config"
import { DEPT_HEAD, EXEC_DIRECTOR, SS_ACCOUNTANT, SS_DIRECTOR, ZAHRAN_ACCOUNTANT, CONTRACT_ADMIN, settingOn, ssConfig } from "./ss-config"

const now = () => new Date().toISOString()
const today = () => now().slice(0, 10)
const uid = () => crypto.randomUUID()
const read = <T,>(key: string, fallback: T): T => {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null")
    return v ?? fallback
  } catch {
    return fallback
  }
}
const write = (key: string, v: unknown) => {
  localStorage.setItem(key, JSON.stringify(v))
  window.dispatchEvent(new Event("kfmc-ss"))
}

/* ───────────── Period close ───────────── */
export const lastDayOf = (month: string) => {
  const [y, m] = month.split("-").map(Number)
  return `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`
}
/** An extract can be submitted only once its month has ended (from the last day of the month). */
export const periodBlocker = (month: string) => (today() < lastDayOf(month) ? `The ${month} period is still open — the extract can be submitted from ${lastDayOf(month)}` : "")
/** VAT base (finance check): fines deducted before VAT (VAT on the net) or after VAT (VAT on the gross). */
/** With a month, the VAT base in force on its first day (a Pending change is never applied to money). */
export function vatOf(cost: number, fines: number, month?: string) {
  const rule = month ? settingOn("vatBase", `${month}-01`).value : ssConfig().vatBase
  const base = rule === "fines-after-vat" ? cost : cost - fines
  const vat = base * 0.15
  return { vat, net: rule === "fines-after-vat" ? cost + vat - fines : cost - fines + vat, base }
}
/** The VAT base used for a month's extract. */
export const vatBaseFor = (month: string) => settingOn("vatBase", `${month}-01`).value

/* ───────────── Contracts master ───────────── */
export type ContractDoc = { type: string; number: string; expiry: string }
export type Contract = { id: string; name: string; contractor: string; number: string; dept: "food" | "housekeeping" | "support"; value: number; start: string; end: string; priceList: string; penaltyTable: string; documents: ContractDoc[]; extract: "catering" | "housekeeping" | null }
const CKEY = "kfmc-contracts-v1"
const plusDays = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)
const docs = (offsets: number[]): ContractDoc[] => ["Commercial registration", "Tax certificate", "Guarantee letter", "Chamber of Commerce registration", "GOSI certificate"].map((type, i) => ({ type, number: `${type.split(" ").map((w) => w[0]).join("")}-${4021 + i * 37}`, expiry: plusDays(offsets[i]) }))
export const seedContracts = (): Contract[] => [
  { id: "catering", name: "Cooked catering contract", contractor: "Dar Al-Moadat (SMEH)", number: "16019447", dept: "food", value: 38400000, start: "2024-07-01", end: "2027-06-30", priceList: "Meal prices per category (extract · Contract prices)", penaltyTable: "18 performance criteria + operational and equipment fines", documents: docs([240, 45, 410, 20, 120]), extract: "catering" },
  { id: "housekeeping", name: "Housekeeping services contract", contractor: "Zahran Company", number: "Pending KFMC", dept: "housekeeping", value: 21600000, start: "2025-01-01", end: "2027-12-31", priceList: "Monthly manpower rates per category (sample)", penaltyTable: "Scorecard deduction + recorded penalties (sample)", documents: docs([300, -5, 200, 90, 60]), extract: "housekeeping" },
  { id: "pest", name: "Pest control service agreement", contractor: "Rashid Pest Control", number: "Pending KFMC", dept: "support", value: 480000, start: "2025-03-01", end: "2026-12-31", priceList: "Visit and treatment rates (Pending KFMC)", penaltyTable: "Pending KFMC", documents: docs([150, 25, 28, 300, 75]), extract: null },
  { id: "maintenance", name: "Facility maintenance agreement", contractor: "Facility maintenance contractor", number: "Pending KFMC", dept: "support", value: 2400000, start: "2025-01-01", end: "2027-12-31", priceList: "Labour and parts schedule (Pending KFMC)", penaltyTable: "SLA penalties (Pending KFMC)", documents: docs([500, 200, 330, 180, 15]), extract: null },
]
export const loadContracts = (): Contract[] => read(CKEY, null as Contract[] | null) || (write(CKEY, seedContracts()), seedContracts())
export function saveContract(c: Contract, actor: Actor): string {
  const editors = ssConfig().contractAdmin ? [CONTRACT_ADMIN] : [SS_DIRECTOR]
  if (!editors.includes(actor.role)) return `${actor.role} can't edit contracts — ${editors[0]} keeps the contracts master`
  write(CKEY, loadContracts().map((x) => (x.id === c.id ? c : x)))
  updateEngine((e) => audit(e, actor, "operation", c.id, c.name, "Contract updated"))
  return ""
}
export const docState = (d: ContractDoc) => {
  const days = Math.round((new Date(d.expiry).getTime() - Date.now()) / 86400000)
  return { days, state: days < 0 ? "Expired" : days <= 30 ? "Expiring" : "Valid" }
}
export const docAlerts = () => loadContracts().flatMap((c) => c.documents.map((d) => ({ c, d, ...docState(d) }))).filter((x) => x.state !== "Valid")

/* ───────────── Approvals that belong to Support Services (4.1) ───────────── */
export type ApprovalKind = "Eligibility override" | "HR unlock" | "Damage waiver" | "Penalty waiver" | "High-value maintenance"
export type ChainStep = { label: string; roles: string[] }
export type SSApproval = {
  id: string; ref: string; key?: string; kind: ApprovalKind; dept: "food" | "housekeeping" | "housing" | "support"; title: string; detail: string; amount?: number; lowRisk: boolean
  chain: ChainStep[]; step: number; status: "Pending" | "Approved" | "Returned" | "Rejected"
  log: { at: string; by: string; role: string; action: string; comment?: string }[]
  payload: Record<string, string | number>; createdAt: string; createdBy: string; createdByRole: string
}
const AKEY = "kfmc-ss-approvals-v1"
export const loadApprovals = (): SSApproval[] => read(AKEY, [] as SSApproval[])
const EXEC_STEP: ChainStep = { label: "Decided by the Executive Director (above the waiver threshold)", roles: [EXEC_DIRECTOR] }
const chainFor = (kind: ApprovalKind, dept: SSApproval["dept"], amount = 0): ChainStep[] =>
  [...baseChain(kind, dept), ...((kind === "Penalty waiver" || kind === "Damage waiver") && amount > ssConfig().execWaiverThreshold ? [EXEC_STEP] : [])]
const baseChain = (kind: ApprovalKind, dept: SSApproval["dept"]): ChainStep[] =>
  kind === "Penalty waiver" ? [{ label: "Recommended by the department head", roles: [DEPT_HEAD[dept]] }, { label: "Checked by the SS Accountant", roles: [SS_ACCOUNTANT] }, { label: "Decided by the SS Director", roles: [SS_DIRECTOR] }]
  : kind === "High-value maintenance" ? [{ label: "Department head", roles: [DEPT_HEAD[dept]] }, { label: "Approved by the SS Director", roles: [SS_DIRECTOR] }]
  : [{ label: "Approved by the SS Director", roles: [SS_DIRECTOR] }]
export function requestApproval(spec: Pick<SSApproval, "kind" | "dept" | "title" | "detail" | "payload"> & { amount?: number; key?: string }, actor: Actor): SSApproval {
  const list = loadApprovals()
  const dup = spec.key && list.find((a) => a.key === spec.key)
  if (dup) return dup
  const a: SSApproval = { ...spec, id: uid(), ref: `SSA-${String(list.length + 101).padStart(4, "0")}`, lowRisk: spec.kind === "HR unlock" || (spec.kind === "Penalty waiver" && (spec.amount || 0) <= ssConfig().lowRiskAmount), chain: chainFor(spec.kind, spec.dept, spec.amount), step: 0, status: "Pending", log: [{ at: now(), by: actor.person, role: actor.role, action: "Requested" }], createdAt: now(), createdBy: actor.person, createdByRole: actor.role }
  write(AKEY, [a, ...list])
  updateEngine((e) => a.chain[0].roles.reduce((n, r) => notify(n, r, "approval", `${a.ref} · ${a.kind}: ${a.title} — waiting for you`, { type: "operation", id: a.id }), audit(e, actor, "operation", a.id, a.ref, `${a.kind} requested`, { comment: a.detail })))
  logEvent("override.requested", `${a.kind} · ${a.title}`, actor, [`Approvals inbox: ${a.chain[0].roles.join(" / ")}`], { type: "approval", id: a.id, ref: a.ref })
  return a
}
export const currentRoles = (a: SSApproval) => (a.status === "Pending" ? a.chain[a.step]?.roles || [] : [])
/** Approve / Return / Reject, enforced here: only the current step's role decides; return and reject need a comment. */
export function decideApproval(id: string, actor: Actor, action: "approve" | "return" | "reject", comment = ""): string {
  const list = loadApprovals()
  const a = list.find((x) => x.id === id)
  if (!a) return "Not found"
  if (!currentRoles(a).includes(actor.role)) return `${a.ref} is waiting for ${currentRoles(a).join(" / ") || "nobody"} — ${actor.role} can't decide it`
  if (action !== "approve" && !comment.trim()) return "A comment is required to return or reject"
  const last = a.step === a.chain.length - 1
  let next: SSApproval = { ...a, log: [...a.log, { at: now(), by: actor.person, role: actor.role, action: action === "approve" ? (last ? "Approved" : "Recommended") : action === "return" ? "Returned" : "Rejected", comment: comment || undefined }] }
  if (action === "approve") next = last ? { ...next, status: "Approved", step: a.step + 1 } : { ...next, step: a.step + 1 }
  else if (action === "reject") next = { ...next, status: "Rejected" }
  else next = a.step > 0 ? { ...next, step: a.step - 1 } : { ...next, status: "Returned" }
  write(AKEY, list.map((x) => (x.id === id ? next : x)))
  if (next.status === "Approved") applyApproval(next, actor)
  updateEngine((e) => {
    let n = audit(e, actor, "operation", a.id, a.ref, `${a.kind}: ${next.log[next.log.length - 1].action}`, { comment })
    const to = next.status === "Pending" ? currentRoles(next) : [a.createdByRole]
    to.forEach((r) => (n = notify(n, r, "approval", `${a.ref} · ${a.kind} ${next.status === "Pending" ? "waiting for you" : next.status.toLowerCase()}: ${a.title}${comment ? ` — ${comment}` : ""}`, { type: "operation", id: a.id })))
    return n
  })
  return ""
}
/** What a final approval changes in the department's own data. */
function applyApproval(a: SSApproval, actor: Actor) {
  const by = `${actor.person} (${actor.role})`
  if (a.kind === "Eligibility override" || a.kind === "HR unlock" || a.kind === "Damage waiver") {
    let h: HousingDb = loadHousing()
    if (a.kind === "Eligibility override") {
      const q = h.requests.find((x) => x.id === a.payload.requestId)
      if (q) {
        h = { ...h, requests: h.requests.map((x) => (x.id === q.id ? { ...x, override: { unitId: String(a.payload.unitId), by, at: now(), reason: String(a.payload.reason) } } : x)) }
        h = addAudit(h, actor, "request", q.id, q.ref, "Eligibility override approved by the SS Director", { to: unitName(h, String(a.payload.unitId)), comment: String(a.payload.reason) })
        h = addNotice(h, "HPRR Dept. Chairperson", `${q.ref}: eligibility override for ${unitName(h, String(a.payload.unitId))} approved by the SS Director — approve the request to continue`, q.ref)
      }
    }
    if (a.kind === "HR unlock") {
      const m = h.movements.find((x) => x.id === a.payload.movementId)
      if (m) {
        h = { ...h, movements: h.movements.map((x) => (x.id === m.id ? { ...x, sentToHR: undefined, hr: undefined } : x)) }
        h = addAudit(h, actor, "movement", m.id, `REF# ${m.refNo}`, "Unlocked after sending to HR (SS Director approval)", { from: `Sent ${m.sentToHR}`, to: "Editable", comment: String(a.payload.reason) })
        h = addNotice(h, "Recruitment Office", `REF# ${m.refNo} was withdrawn for correction (approved by the SS Director): ${a.payload.reason}`, "HR")
        h = addNotice(h, "Housing Coordinator", `REF# ${m.refNo} unlocked — correct it and send it to HR again`, "HR")
      }
    }
    if (a.kind === "Damage waiver") {
      const m = h.movements.find((x) => x.id === a.payload.movementId)
      if (m) {
        h = { ...h, movements: h.movements.map((x) => (x.id === m.id ? { ...x, damageValue: 0, clearance: `Damage SAR ${m.damageValue} waived by the SS Director` } : x)) }
        h = addAudit(h, actor, "movement", m.id, `REF# ${m.refNo}`, "Damage value waived", { from: `SAR ${m.damageValue}`, to: "SAR 0", comment: String(a.payload.reason) })
        h = addNotice(h, "Recruitment Office", `Exit clearance REF# ${m.refNo}: damage SAR ${m.damageValue} waived by the SS Director`, "HR")
      }
    }
    saveHousing(h)
  }
  if (a.kind === "Penalty waiver" && a.payload.lineId) setLineStatus(String(a.payload.lineId), "Waived", actor, `Waiver ${a.ref} approved`)
  if (a.kind === "Penalty waiver") {
    const all = read<Record<string, { penalties: { id: string; deduction: number; fine: number; notes: string }[] }>>("kfmc-food-extract-v2", {})
    const ex = all[String(a.payload.month)]
    if (ex) {
      ex.penalties = ex.penalties.map((p) => (p.id === a.payload.penaltyId ? { ...p, deduction: 0, fine: 0, notes: `${p.notes ? `${p.notes} · ` : ""}Waived by the SS Director (${a.ref})` } : p))
      write("kfmc-food-extract-v2", all)
    }
  }
  if (a.kind === "High-value maintenance") updateEngine((e) => audit(e, actor, "operation", String(a.payload.key), a.title, "Repair cost approved by the SS Director", { comment: `SAR ${a.amount}` }))
}
/** Catering maintenance lines above the cost threshold need the Director (department head first). */
export function syncMaintenanceApprovals() {
  const all = read<Record<string, { month: string; maintenance: { id: string; equipment: string; repair: string; cost: number }[] }>>("kfmc-food-extract-v2", {})
  Object.values(all).forEach((ex) => (ex.maintenance || []).filter((m) => m.cost > ssConfig().maintenanceThreshold).forEach((m) => requestApproval({ key: `maint:${ex.month}:${m.id}`, kind: "High-value maintenance", dept: "food", title: `${m.equipment} · ${m.repair}`, detail: `Catering extract ${ex.month} · above SAR ${ssConfig().maintenanceThreshold.toLocaleString()}`, amount: m.cost, payload: { key: `maint:${ex.month}:${m.id}` } }, { role: "System", person: "System" })))
}

/* ───────────── Housekeeping (Zahran) monthly extract ───────────── */
export const HK_CHAIN: ChainStep[] = [
  { label: "Prepared by · Zahran contract accountant", roles: [ZAHRAN_ACCOUNTANT] },
  { label: "Certified · Housekeeping Section Head (attendance, checklist completion)", roles: ["Housekeeping Section Head"] },
  { label: "Checked · Support Services Accountant", roles: [SS_ACCOUNTANT] },
  { label: "Approved · Support Services Director", roles: [SS_DIRECTOR] },
  { label: "Approved · Executive Director of Operations (above the threshold)", roles: [EXEC_DIRECTOR] },
]
export type HkExtract = {
  month: string; status: "Draft" | "In review" | "Approved"; step: number
  signatures: { step: number; label: string; name: string; role: string; at: string; action: "Signed" | "Returned"; comment?: string }[]
  manpower: { category: string; required: number; actual: number; rate: number }[]
  attendanceVerified?: { by: string; at: string }; checklistVerified?: { by: string; at: string }
  score?: number; penalties: { id: string; text: string; amount: number }[]; other: number
}
const HKEY = "kfmc-hk-extract-v1"
const seedHk = (month: string): HkExtract => ({ month, status: "Draft", step: 0, signatures: [], manpower: [["Supervisor", 6, 6, 9500], ["Team Leader", 18, 17, 6500], ["Cleaner", 140, 136, 3800], ["UV / fumigation technician", 4, 4, 7000]].map(([category, required, actual, rate]) => ({ category: String(category), required: Number(required), actual: Number(actual), rate: Number(rate) })), penalties: [], other: 0 })
export const loadHk = (month: string): HkExtract => read<Record<string, HkExtract>>(HKEY, {})[month] || seedHk(month)
export const saveHk = (e: HkExtract) => write(HKEY, { ...read<Record<string, HkExtract>>(HKEY, {}), [e.month]: e })
/** Share of the month's due Housekeeping checklists that were filed (from the form schedule and records). */
export function hkChecklistCompletion(month: string) {
  const hk = allTemplates().filter((t) => t.dept === "housekeeping")
  const [y, m] = month.split("-").map(Number)
  const dim = new Date(y, m, 0).getDate()
  const daysElapsed = month < today().slice(0, 7) ? dim : month === today().slice(0, 7) ? Number(today().slice(8, 10)) : 0
  const expected = hk.reduce((n, t) => n + (defOf(t.id)?.dueTimes.length || 0), 0) * daysElapsed
  const filed = loadForms().records.filter((r) => hk.some((t) => t.id === r.templateId) && r.status !== "Draft" && (r.header.date || r.createdAt).startsWith(month)).length
  return { expected, filed, pct: expected ? Math.min(100, Math.round((filed / expected) * 100)) : 100 }
}
export function hkTotals(e: HkExtract) {
  const manpower = e.manpower.reduce((n, x) => n + x.actual * x.rate, 0)
  const shortage = e.manpower.reduce((n, x) => n + Math.max(0, x.required - x.actual) * x.rate, 0)
  const score = e.score ?? contractorScore("zahran", e.month).score
  const performance = Math.round(manpower * Math.max(0, 100 - score) / 100 * 0.05)
  // Extract penalties plus confirmed penalty lines (from rules, findings or by hand) for the month.
  const penalties = e.penalties.reduce((n, p) => n + p.amount, 0) + appliedTotal("housekeeping", e.month)
  const fines = performance + penalties + (e.other || 0)
  // Adjustment lines (Accountant / Director, with a reason) change the amount before VAT.
  const adjustments = adjustmentTotal("housekeeping", e.month)
  const { vat, net } = vatOf(manpower + adjustments, fines, e.month)
  return { manpower, shortage, score, performance, penalties, fines, adjustments, due: manpower + adjustments - fines, vat, net }
}
/** The month every finance and contractor screen opens on: the last closed month (same as the HK extract). */
export const closedMonth = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7) }
/** One source of truth for the housekeeping figures (score, deduction, checklists) on Scorecards, Penalties, the HK Extract and the Management Pack. */
export function hkFigures(month: string) {
  const e = loadHk(month)
  return { ...hkTotals(e), checklists: hkChecklistCompletion(month), frozen: e.score != null, status: e.status }
}
export function signHk(e: HkExtract, actor: Actor): [HkExtract, string] {
  if (e.status === "Approved") return [e, "Already approved"]
  const st = HK_CHAIN[e.step]
  if (!st.roles.includes(actor.role)) return [e, `Waiting for ${st.label} — ${actor.role} can't sign out of order`]
  if (e.step === 0) {
    const p = periodBlocker(e.month) || docBlockerFor("housekeeping")
    if (p) return [e, p]
  }
  if (e.step === 1 && !(e.attendanceVerified && e.checklistVerified)) return [e, "Certify attendance and checklist completion first"]
  const t = hkTotals(e)
  const skipExec = e.step + 1 === HK_CHAIN.length - 1 && t.net <= foodConfig().execThreshold
  const done = e.step + 1 >= HK_CHAIN.length || skipExec
  const next: HkExtract = { ...e, score: e.score ?? t.score, step: e.step + 1, status: done ? "Approved" : "In review", signatures: [...e.signatures, { step: e.step, label: st.label, name: actor.person, role: actor.role, at: now(), action: "Signed" }] }
  updateEngine((x) => audit(x, actor, "extract", `hk-${e.month}`, `HK extract ${e.month}`, `Signed · ${st.label}`, { to: next.status }))
  if (e.step === 0) logEvent("extract.submitted", `Housekeeping extract ${e.month} submitted · SAR ${Math.round(t.net).toLocaleString()}`, actor, ["Housekeeping Section Head to certify"], { type: "extract", id: `hk-${e.month}`, ref: `HK extract ${e.month}` })
  return [next, ""]
}
export function returnHk(e: HkExtract, actor: Actor, comment: string): [HkExtract, string] {
  const st = HK_CHAIN[e.step]
  if (!st?.roles.includes(actor.role) || e.status === "Approved") return [e, "Not your step"]
  if (!comment.trim()) return [e, "A comment is required to return"]
  updateEngine((x) => audit(x, actor, "extract", `hk-${e.month}`, `HK extract ${e.month}`, "Returned to the contractor", { comment }))
  return [{ ...e, step: 0, status: "Draft", signatures: [...e.signatures, { step: e.step, label: st.label, name: actor.person, role: actor.role, at: now(), action: "Returned", comment }] }, ""]
}

/* ───────────── Contractor scores from live data (0–100) ───────────── */
export type ScorePart = { label: string; value: number; basis: string }
const pctNum = (v: string) => (v.endsWith("%") ? Number(v.slice(0, -1)) : NaN)
export function contractorScore(id: string, month: string): { score: number; parts: ScorePart[]; openNcs: number } {
  const e = loadEngine()
  const inMonth = (iso: string) => iso.startsWith(month)
  const dept = id === "smeh" ? "food" : id === "zahran" ? "housekeeping" : "support"
  const openNcs = e.ncrs.filter((n) => n.dept === dept && ncrOpen(n)).length
  const parts: ScorePart[] = []
  if (id === "smeh") {
    const k = monthKpis(month)
    const add = (label: string, v: string, basis: string) => parts.push({ label, value: isNaN(pctNum(v)) ? 100 : pctNum(v), basis: isNaN(pctNum(v)) ? "no records yet — full score" : basis })
    add("On-time delivery to wards", k[1].value, k[1].detail)
    add("Temperature compliance (CCP / OPRP)", k[0].value, k[0].detail)
    const pmi = loadForms().records.filter((r) => r.templateId === "patient-meal" && inMonth(r.header.date || r.createdAt) && r.status !== "Draft")
    const answers = pmi.flatMap((r) => Object.entries(r.values).filter(([k2]) => k2.endsWith(":meal")).map(([, v]) => v))
    parts.push({ label: "Patient complaints (meal inspection)", value: answers.length ? Math.round((answers.filter((v) => v === "Yes").length / answers.length) * 100) : 100, basis: `${answers.filter((v) => v === "No").length} complaint(s) in ${answers.length} patient visits` })
  } else if (id === "zahran") {
    const c = hkChecklistCompletion(month)
    parts.push({ label: "Checklist completion", value: c.pct, basis: `${c.filed} of ${c.expected} due checklists filed` })
    const terminal = e.tasks.filter((t) => t.key.startsWith("discharge:") && t.dept === "housekeeping" && inMonth(t.createdAt))
    parts.push({ label: "Discharge cleaning verified", value: terminal.length ? Math.round((terminal.filter((t) => t.status === "Verified").length / terminal.length) * 100) : 100, basis: `${terminal.length} discharge task(s)` })
    const recs = loadForms().records.filter((r) => templateOf(r)?.dept === "housekeeping" && inMonth(r.header.date || r.createdAt) && r.status !== "Draft")
    const returned = recs.filter((r) => r.signatures.some((s) => s.action === "Returned")).length
    parts.push({ label: "Records passing review first time (photo / checklist review)", value: recs.length ? Math.round(((recs.length - returned) / recs.length) * 100) : 100, basis: `${returned} returned of ${recs.length}` })
  } else {
    const reqs = e.requests.filter((r) => inMonth(r.createdAt) && (id === "pest" ? r.category === "Pest control" : ["Equipment repair", "Preventive maintenance", "Building maintenance"].includes(r.category)))
    const met = reqs.filter((r) => r.completion && r.completion.at <= r.slaDue).length
    parts.push({ label: "Completed within SLA", value: reqs.length ? Math.round((met / reqs.length) * 100) : 100, basis: `${met} of ${reqs.length}` })
    if (id === "maint") { const r = ratingKpi(month); parts.push({ label: "Resident repair rating", value: r.value, basis: r.n ? `${r.n} rated repair(s)` : "no ratings yet — full score" }) }
  }
  const avg = parts.reduce((n, p) => n + p.value, 0) / Math.max(1, parts.length)
  parts.push({ label: "Open non-conformities", value: -Math.min(20, openNcs * 2), basis: `${openNcs} open · −2 points each (max −20)` })
  return { score: Math.max(0, Math.round(avg - Math.min(20, openNcs * 2))), parts, openNcs }
}
/** Catering performance table (18 criteria) filled from live data; criteria without data keep the full score. */
export function cateringScoresFromLive(month: string, max: number[]): { scores: number[]; basis: string[] } {
  const e = loadEngine()
  const cat = loadCatering()
  const forms = loadForms().records.filter((r) => (r.header.date || r.createdAt).startsWith(month) && r.status !== "Draft")
  const scores = [...max]
  const basis = max.map(() => "No live data — full score")
  const ratio = (ok: number, all: number) => (all ? ok / all : 1)
  const hyg = forms.filter((r) => r.templateId === "hygiene")
  const hr = ratio(hyg.filter((r) => !issuesOf(templateOf(r)!, r).length).length, hyg.length)
  scores[3] = Math.round(max[3] * hr); basis[3] = `${hyg.length} hygiene checklist(s), ${Math.round(hr * 100)}% clean`
  const eq = e.requests.filter((r) => r.fromDept === "food" && r.category === "Equipment repair" && r.status !== "Closed").length
  scores[9] = Math.max(0, max[9] - eq); basis[9] = `${eq} equipment work order(s) open`
  const ccp = forms.filter((r) => templateOf(r)?.category === "CCP records")
  const cr = ratio(ccp.filter((r) => !issuesOf(templateOf(r)!, r).length).length, ccp.length)
  scores[12] = Math.round(max[12] * cr); basis[12] = `${ccp.length} CCP record(s), ${Math.round(cr * 100)}% within limit`
  const sel = cat.selections.filter((s) => s.date.startsWith(month))
  const sr = ratio(sel.filter((s) => s.status === "Selected").length, sel.filter((s) => s.status !== "Not eligible").length)
  scores[14] = Math.round(max[14] * sr); basis[14] = `${sel.length} menu round entries, ${Math.round(sr * 100)}% chosen`
  const blocks = e.audit.filter((a) => a.action === "Tray line scan blocked" && a.at.startsWith(month)).length
  scores[15] = Math.max(0, max[15] - blocks); basis[15] = `${blocks} diet / allergy mismatch(es) blocked at the tray line`
  const tr = cat.trolleys.filter((t) => t.date.startsWith(month) && t.collectedAt && t.arriveAt)
  const late = tr.filter((t) => new Date(t.collectedAt!).getTime() - new Date(t.arriveAt!).getTime() > 45 * 60000).length
  scores[17] = Math.round(max[17] * ratio(tr.length - late, tr.length)); basis[17] = `${late} of ${tr.length} trolley(s) collected after 45 minutes`
  return { scores, basis }
}

/* ───────────── Red list (Director) and escalation (4.3) ───────────── */
export type RedItem = { key: string; kind: string; dept: string; text: string; sub: string; ageDays: number; critical: boolean; open?: () => void; target?: { type: string; id: string } }
const ageDays = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000))
export function redList(): RedItem[] {
  const out: RedItem[] = []
  const e = loadEngine()
  const forms = loadForms()
  forms.records.filter((r) => r.status === "In review").forEach((r) => {
    const t = templateOf(r)
    if (!t || !signOverdue(t, r)) return
    out.push({ key: `so:${r.id}:${r.step}`, kind: "Overdue sign-off", dept: t.dept, text: `${r.ref} · ${t.code} · ${t.title}`, sub: `Waiting for ${t.chain[r.step]?.title} since ${signDue(t, r)!.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}`, ageDays: ageDays(signDue(t, r)!.toISOString()), critical: t.category === "CCP records", target: { type: "form", id: r.id } })
  })
  e.ncrs.filter((n) => ncrOpen(n) && ageDays(n.createdAt) >= ssConfig().ncDays).forEach((n: Ncr) => out.push({ key: `nc:${n.id}`, kind: "Open non-conformity", dept: n.dept, text: `${n.ref} · ${n.description}`, sub: `${n.status} · owner ${n.ownerRole} · open ${ageDays(n.createdAt)} days`, ageDays: ageDays(n.createdAt), critical: n.severity === "Critical", target: { type: "ncr", id: n.id } }))
  unassignedPastSla().forEach((r) => out.push({ key: `sr:${r.id}`, kind: "Unassigned past response target", dept: r.toDept, text: `${r.ref} · ${r.title}`, sub: `${r.location} · raised ${new Date(r.createdAt).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} · nobody assigned`, ageDays: ageDays(responseDueOf(r)), critical: r.priority === "Urgent", target: { type: "request", id: r.id } }))
  const h = loadHousing()
  h.requests.filter((q) => q.kind === "Evacuation" && q.status === "In progress" && q.lastWorkingDay && ageDays(q.lastWorkingDay) > 14).forEach((q) => out.push({ key: `ev:${q.id}`, kind: "Evacuation past 14 days", dept: "housing", text: `${q.ref} · ${h.residents.find((r) => r.id === q.residentId)?.name}`, sub: `Last working day ${q.lastWorkingDay} · ${ageDays(q.lastWorkingDay!)} days · stage ${stagesFor(q.kind)[q.stage].label}`, ageDays: ageDays(q.lastWorkingDay!) - 14, critical: ageDays(q.lastWorkingDay!) > 30, target: { type: "housing", id: q.id } }))
  h.units.filter((u) => u.status === "Make-ready" && u.makeReady && ageDays(u.makeReady.started) > (h.settings.sla.makeready || 3) + 1).forEach((u) => out.push({ key: `mr:${u.id}`, kind: "Make-ready overdue", dept: "housing", text: `${unitName(h, u.id)} · ${u.makeReady!.ref}`, sub: `${ageDays(u.makeReady!.started)} days in make-ready`, ageDays: ageDays(u.makeReady!.started), critical: false }))
  const cat = loadCatering()
  cat.trolleys.filter((t) => t.status === "Dispatched" && t.dispatchAt && Date.now() - new Date(t.dispatchAt).getTime() > 60 * 60000).forEach((t) => out.push({ key: `md:${t.id}`, kind: "Missed meal delivery", dept: "food", text: `${t.ref} · ${t.ward} · ${t.meal}`, sub: `Dispatched ${new Date(t.dispatchAt!).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}, not on the ward after 60 min`, ageDays: 0, critical: false, target: { type: "trolley", id: t.id } }))
  const rooms = loadRooms()
  rooms.events.filter((ev) => !ev.readyAt && Date.now() - new Date(ev.at).getTime() > 2 * 3600000).forEach((ev) => {
    const tasks = cleaningTasks(e, ev)
    if (tasks.length && tasks.every((t) => t.status === "Verified")) return
    out.push({ key: `rm:${ev.id}`, kind: "Discharge room not cleaned", dept: "housekeeping", text: `${ev.room} · ${ev.ward} · ${ev.ref}`, sub: `Discharged ${new Date(ev.at).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} · ${tasks.filter((t) => t.status === "Verified").length}/${tasks.length} cleaning task(s) verified`, ageDays: ageDays(ev.at), critical: ev.isolation, target: { type: "operation", id: ev.id } })
  })
  return out.sort((a, b) => Number(b.critical) - Number(a.critical) || b.ageDays - a.ageDays)
}
export const openRed = (x: RedItem) => x.target && openRecord({ type: x.target.type as "form", id: x.target.id })
const SUPERVISOR: Record<string, string> = { "Food Safety Specialist": "Contractor Project Manager", "Contractor Project Manager": "KFMC Head of F&N Section", "Asst. Project Manager": "Contractor Project Manager", "Food Safety Section": "KFMC Head of F&N Section", "Clinical Dietitian": "KFMC Head of F&N Section", "Team Leader": "Supervisor", Supervisor: "General Supervisor", "General Supervisor": "Housekeeping Section Head" }
/**
 * Escalation path on the event bus (4.3): signer overdue → their supervisor → department head →
 * SS Director (red list) → Executive Director when critical (food safety, infection control) or an
 * evacuation is over 30 days. Each level is raised once.
 */
export function escalationSweep() {
  const KEY = "kfmc-escalations-v1"
  const done: Record<string, number> = read(KEY, {})
  const actor: Actor = { role: "System", person: "Escalation" }
  const raise = (key: string, level: number, type: Parameters<typeof logEvent>[0], summary: string, to: string[], source?: { type: string; id: string; ref: string }) => {
    if ((done[key] || 0) >= level) return
    done[key] = level
    updateEngine((e: EngineDb) => to.reduce((n, r) => notify(n, r, "sla", `Escalation: ${summary}`, { type: (source?.type || "operation") as "form", id: source?.id || key }), e))
    logEvent(type, summary, actor, to.map((r) => `Notified ${r}`), source)
  }
  const e = loadEngine()
  e.ncrs.filter(ncrOpen).forEach((n) => {
    const src = { type: "ncr", id: n.id, ref: n.ref }
    raise(`nc:${n.id}`, 1, "nc.opened", `${n.ref} opened · ${n.description}`, [DEPT_HEAD[n.dept] || SS_DIRECTOR], src)
    const age = ageDays(n.createdAt)
    if (age >= ssConfig().ncDays) raise(`nc:${n.id}`, 2, "nc.overdue", `${n.ref} open ${age} days · ${n.description}`, [DEPT_HEAD[n.dept] || SS_DIRECTOR, SS_DIRECTOR], src)
    if (age >= ssConfig().ncDays && n.severity === "Critical") raise(`nc:${n.id}`, 3, "nc.overdue", `Critical ${n.ref} still open after ${age} days`, [EXEC_DIRECTOR], src)
  })
  loadForms().records.filter((r) => r.status === "In review").forEach((r) => {
    const t = templateOf(r)
    if (!t || !signOverdue(t, r)) return
    const days = ageDays(signDue(t, r)!.toISOString())
    const signer = t.chain[r.step]?.roles[0]
    const src = { type: "form", id: r.id, ref: r.ref }
    raise(`so:${r.id}:${r.step}`, 1, "signoff.overdue", `${r.ref} ${t.code} waiting for ${t.chain[r.step]?.title}`, [SUPERVISOR[signer] || DEPT_HEAD[t.dept]], src)
    if (days >= 1) raise(`so:${r.id}:${r.step}`, 2, "signoff.overdue", `${r.ref} ${t.code} overdue ${days} day(s)`, [DEPT_HEAD[t.dept], SS_DIRECTOR], src)
    if (days >= 1 && t.category === "CCP records") raise(`so:${r.id}:${r.step}`, 3, "signoff.overdue", `Food-safety record ${r.ref} unsigned ${days} day(s)`, [EXEC_DIRECTOR], src)
  })
  const h = loadHousing()
  h.requests.filter((q) => q.kind === "Evacuation" && q.status === "In progress" && q.lastWorkingDay && ageDays(q.lastWorkingDay) > 14).forEach((q) => {
    const src = { type: "housing", id: q.id, ref: q.ref }
    raise(`ev:${q.id}`, 1, "evacuation.breach", `${q.ref} past the 14-day handover limit`, [DEPT_HEAD.housing, SS_DIRECTOR], src)
    if (ageDays(q.lastWorkingDay!) > 30) raise(`ev:${q.id}`, 2, "evacuation.breach", `${q.ref} evacuation over 30 days`, [EXEC_DIRECTOR], src)
  })
  write(KEY, done)
}

/* ───────────── Executives' comments, explanations and escalations ───────────── */
export type ExecAction = "Comment" | "Explanation requested" | "Escalated"
export function execAction(target: { type: string; id: string; ref: string; dept: string }, actor: Actor, action: ExecAction, text: string): string {
  if (!text.trim()) return "Write the comment or question"
  const head = DEPT_HEAD[target.dept] || SS_DIRECTOR
  const to = action === "Comment" ? [] : action === "Escalated" ? [head, ...(actor.role === SS_DIRECTOR ? [EXEC_DIRECTOR] : [SS_DIRECTOR])] : [head]
  updateEngine((e) => to.reduce((n, r) => notify(n, r, action === "Escalated" ? "sla" : "approval", `${action} by ${actor.person} (${actor.role}) on ${target.ref}: ${text}`, { type: target.type as "ncr", id: target.id }), audit(e, actor, (["ncr", "task", "request", "form", "housing"].includes(target.type) ? target.type : "operation") as "ncr", target.id, target.ref, action, { comment: text })))
  return ""
}
export const execNotes = (id: string) => loadEngine().audit.filter((a) => a.recordId === id && ["Comment", "Explanation requested", "Escalated"].includes(a.action))
