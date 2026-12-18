/**
 * Support Services master data (build prompt, part 3.4): contractors, contracts (versioned on
 * renewal), price lists, the Housekeeping manpower plan, penalty tables, KPI definitions, SLA
 * targets, contractor documents, the service catalogue and teams. Full CRUD for the Contract
 * Administrator and the Director; every change is audited with old → new and a reason.
 * Lines marked Pending are shown with a badge and never applied to money.
 */
import { audit, updateEngine, type Actor } from "./engine"
import { can } from "./permissions"

const KEY = "kfmc-ss-master-v1"
const now = () => new Date().toISOString()
const plusDays = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)

export type Confirm = "Confirmed" | "Pending"
export type ContractDept = "Catering" | "Housekeeping" | "Housing maintenance" | "Pest" | "Facility maintenance"
export type Contractor = { id: string; name_en: string; name_ar: string; cr: string; vat: string; address: string; contact: string; phone: string; email: string; iban: string; status: "Active" | "Suspended" | "Inactive" }
export type ContractRec = {
  id: string; number: string; contractorId: string; dept: ContractDept; title_en: string; title_ar: string; start: string; end: string; value: number; paymentTerms: string; vatRule: string
  execThreshold: number; status: "Draft" | "Active" | "Suspended" | "Expired" | "Closed"; linkedForms: string; version: number; previousId?: string; extract: "catering" | "housekeeping" | null
}
export type PriceLine = { id: string; contractId: string; item: string; unit: string; price: number; effectiveFrom: string; status: Confirm }
export type ManpowerLine = { id: string; contractId: string; category: string; required: number; rate: number; effectiveFrom: string; status: Confirm }
export type PenaltyRule = { id: string; contractId: string; code: string; description: string; basis: "Per incident" | "Per %" | "Per day"; amount: number; cap: number; kpi: string; status: Confirm }
export type KpiDef = { id: string; contractId: string; name: string; source: string; formula: string; target: string; weight: number; penaltyCode: string; status: Confirm }
export type SlaTarget = { id: string; requestType: string; priority: "Urgent" | "High" | "Normal"; responseH: number; resolutionH: number; calendar: string; status: Confirm }
export type ContractorDoc = { id: string; contractorId: string; type: "CR" | "Tax" | "GOSI" | "Chamber" | "Guarantee letter" | "Insurance"; number: string; issue: string; expiry: string; fileName: string }
export type CatalogueItem = { id: string; category: string; team: string; contractorId: string; priority: "Urgent" | "High" | "Normal"; active: boolean }
export type Team = { id: string; name: string; skills: string; shift: string; kind: "KFMC" | "Contractor"; contractorId: string; active: boolean }
export type SSMaster = { contractors: Contractor[]; contracts: ContractRec[]; prices: PriceLine[]; manpower: ManpowerLine[]; penalties: PenaltyRule[]; kpis: KpiDef[]; slas: SlaTarget[]; docs: ContractorDoc[]; catalogue: CatalogueItem[]; teams: Team[] }
export type EntityKey = keyof SSMaster

function seed(): SSMaster {
  const contractors: Contractor[] = [
    { id: "smeh", name_en: "Dar Al-Moadat (SMEH)", name_ar: "دار المعادات", cr: "1010-SAMPLE-01", vat: "3000-SAMPLE-01", address: "Riyadh", contact: "Contract manager", phone: "011-000-0001", email: "contracts@smeh.example", iban: "SA00 0000 0000 0000 0000 1234", status: "Active" },
    { id: "zahran", name_en: "Zahran Company", name_ar: "شركة زهران", cr: "1010-SAMPLE-02", vat: "3000-SAMPLE-02", address: "Riyadh", contact: "Project manager", phone: "011-000-0002", email: "contracts@zahran.example", iban: "SA00 0000 0000 0000 0000 5678", status: "Active" },
    { id: "pest", name_en: "Rashid Pest Control", name_ar: "راشد لمكافحة الآفات", cr: "1010-SAMPLE-03", vat: "3000-SAMPLE-03", address: "Riyadh", contact: "Operations", phone: "011-000-0003", email: "ops@rashid.example", iban: "SA00 0000 0000 0000 0000 9012", status: "Active" },
    { id: "maint", name_en: "Facility maintenance contractor", name_ar: "مقاول صيانة المرافق", cr: "1010-SAMPLE-04", vat: "3000-SAMPLE-04", address: "Riyadh", contact: "Site manager", phone: "011-000-0004", email: "site@fm.example", iban: "SA00 0000 0000 0000 0000 3456", status: "Active" },
  ]
  const contracts: ContractRec[] = [
    { id: "catering", number: "16019447", contractorId: "smeh", dept: "Catering", title_en: "Cooked catering contract", title_ar: "عقد الإعاشة المطهية", start: "2024-07-01", end: "2027-06-30", value: 38400000, paymentTerms: "Monthly extract, 30 days", vatRule: "15% on net of fines", execThreshold: 1000000, status: "Active", linkedForms: "F&N forms · daily records", version: 1, extract: "catering" },
    { id: "housekeeping", number: "Pending KFMC", contractorId: "zahran", dept: "Housekeeping", title_en: "Housekeeping services contract", title_ar: "عقد خدمات النظافة", start: "2025-01-01", end: "2027-12-31", value: 21600000, paymentTerms: "Monthly extract, 30 days", vatRule: "15% on net of fines", execThreshold: 1000000, status: "Active", linkedForms: "Housekeeping checklists", version: 1, extract: "housekeeping" },
    { id: "pest", number: "Pending KFMC", contractorId: "pest", dept: "Pest", title_en: "Pest control service agreement", title_ar: "اتفاقية خدمات مكافحة الآفات", start: "2025-03-01", end: "2026-12-31", value: 480000, paymentTerms: "Monthly", vatRule: "15%", execThreshold: 1000000, status: "Active", linkedForms: "Pest sighting log", version: 1, extract: null },
    { id: "maintenance", number: "Pending KFMC", contractorId: "maint", dept: "Facility maintenance", title_en: "Facility maintenance agreement", title_ar: "اتفاقية صيانة المرافق", start: "2025-01-01", end: "2027-12-31", value: 2400000, paymentTerms: "Monthly", vatRule: "15%", execThreshold: 1000000, status: "Active", linkedForms: "Work orders · PPM", version: 1, extract: null },
  ]
  const P = (contractId: string, item: string, unit: string, price: number, status: Confirm = "Pending"): PriceLine => ({ id: `p-${contractId}-${item}`.replace(/\s+/g, "-"), contractId, item, unit, price, effectiveFrom: "2025-01-01", status })
  const prices = [P("catering", "Patients — regular", "meal", 28, "Confirmed"), P("catering", "Children", "meal", 24, "Confirmed"), P("catering", "Special diets", "meal", 34, "Confirmed"), P("catering", "Staff on duty", "meal", 18), P("pest", "Routine visit", "visit", 650), P("maintenance", "Technician hour", "hour", 95)]
  const manpower: ManpowerLine[] = [["Supervisor", 6, 9500], ["Team Leader", 18, 6500], ["Cleaner", 140, 3800], ["UV / fumigation technician", 4, 7000]].map(([c, r, rate]) => ({ id: `mp-${String(c).replace(/\W+/g, "-")}`, contractId: "housekeeping", category: String(c), required: Number(r), rate: Number(rate), effectiveFrom: "2025-01-01", status: "Pending" as Confirm }))
  const penalties: PenaltyRule[] = [
    { id: "pn-hk-01", contractId: "housekeeping", code: "HK-01", description: "Checklist not done", basis: "Per incident", amount: 200, cap: 20000, kpi: "Checklist completion", status: "Pending" },
    { id: "pn-hk-02", contractId: "housekeeping", code: "HK-02", description: "Discharge cleaning late", basis: "Per incident", amount: 300, cap: 15000, kpi: "Discharge cleaning verified", status: "Pending" },
    { id: "pn-cat-01", contractId: "catering", code: "CAT-01", description: "Critical temperature failure (CCP)", basis: "Per incident", amount: 1000, cap: 50000, kpi: "Temperature compliance (CCP / OPRP)", status: "Pending" },
    { id: "pn-cat-02", contractId: "catering", code: "CAT-02", description: "Major finding not corrected in time", basis: "Per incident", amount: 500, cap: 25000, kpi: "", status: "Confirmed" },
    { id: "pn-mt-01", contractId: "maintenance", code: "MT-01", description: "Work order past resolution target", basis: "Per day", amount: 150, cap: 10000, kpi: "Completed within SLA", status: "Pending" },
  ]
  const K = (contractId: string, name: string, source: string, weight: number, penaltyCode = ""): KpiDef => ({ id: `k-${contractId}-${name}`.replace(/\W+/g, "-"), contractId, name, source, formula: "share of records meeting the standard", target: "95%", weight, penaltyCode, status: "Pending" })
  const kpis = [
    K("catering", "On-time delivery to wards", "Trays · dispatch times", 34), K("catering", "Temperature compliance (CCP / OPRP)", "CCP / OPRP records", 33, "CAT-01"), K("catering", "Patient complaints (meal inspection)", "Patient meals daily inspection", 33),
    K("housekeeping", "Checklist completion", "Housekeeping checklists", 40, "HK-01"), K("housekeeping", "Discharge cleaning verified", "Discharge tasks", 30, "HK-02"), K("housekeeping", "Records passing review first time (photo / checklist review)", "Checklist reviews", 30),
    K("pest", "Completed within SLA", "Service desk work orders", 100), K("maintenance", "Completed within SLA", "Service desk work orders", 70, "MT-01"), K("maintenance", "Resident repair rating", "Housing maintenance ratings", 30),
  ]
  const slas: SlaTarget[] = (["Urgent", "High", "Normal"] as const).flatMap((p) => ["Electrical", "Plumbing", "HVAC", "Kitchen equipment", "Pest", "Cleaning", "Furniture"].map((t) => ({ id: `sla-${t}-${p}`.replace(/\W+/g, "-"), requestType: t, priority: p, responseH: p === "Urgent" ? 1 : p === "High" ? 4 : 24, resolutionH: p === "Urgent" ? 4 : p === "High" ? 24 : 72, calendar: "Sun–Thu · KSA holidays", status: "Pending" as Confirm })))
  const D = (contractorId: string, type: ContractorDoc["type"], days: number): ContractorDoc => ({ id: `d-${contractorId}-${type}`.replace(/\W+/g, "-"), contractorId, type, number: `${type.slice(0, 3).toUpperCase()}-${4000 + days}`, issue: plusDays(days - 365), expiry: plusDays(days), fileName: `${type}.pdf` })
  const docs = [D("smeh", "CR", 240), D("smeh", "Tax", 45), D("smeh", "GOSI", 120), D("smeh", "Guarantee letter", 410), D("zahran", "CR", 300), D("zahran", "Tax", 200), D("zahran", "GOSI", 60), D("pest", "CR", 150), D("pest", "GOSI", 75), D("pest", "Insurance", 28), D("maint", "CR", 500), D("maint", "GOSI", 180), D("maint", "Insurance", 200)]
  const catalogue: CatalogueItem[] = [["Electrical", "Electrical team", "maint", "High"], ["Plumbing", "Plumbing team", "maint", "High"], ["HVAC", "HVAC team", "maint", "High"], ["Kitchen equipment", "Kitchen equipment team", "maint", "Urgent"], ["Pest", "Pest control", "pest", "High"], ["Cleaning", "Housekeeping", "zahran", "Normal"], ["Furniture", "Carpentry team", "maint", "Normal"], ["Building maintenance", "Building team", "maint", "Normal"]].map(([c, t, k, p]) => ({ id: `cat-${c}`.replace(/\W+/g, "-"), category: c, team: t, contractorId: k, priority: p as CatalogueItem["priority"], active: true }))
  const teams: Team[] = [["Electrical team", "Electrical", "Day"], ["Plumbing team", "Plumbing", "Day"], ["HVAC team", "HVAC", "Day · on-call nights"], ["Kitchen equipment team", "Kitchen equipment", "Day"], ["Carpentry team", "Furniture · Building maintenance", "Day"], ["Building team", "Building maintenance", "Day"]].map(([n, s, sh]) => ({ id: `t-${n}`.replace(/\W+/g, "-"), name: n, skills: s, shift: sh, kind: "Contractor" as const, contractorId: "maint", active: true }))
  teams.push({ id: "t-pest", name: "Pest control", skills: "Pest", shift: "Day", kind: "Contractor", contractorId: "pest", active: true }, { id: "t-support", name: "Support technicians (KFMC)", skills: "Electrical · Plumbing · HVAC · Furniture", shift: "Day", kind: "KFMC", contractorId: "", active: true })
  return { contractors, contracts, prices, manpower, penalties, kpis, slas, docs, catalogue, teams }
}

export function loadMaster(): SSMaster {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null") as SSMaster | null
    if (v?.contractors && v.contracts) return { ...seed(), ...v }
  } catch {
    /* reseed */
  }
  const s = seed()
  localStorage.setItem(KEY, JSON.stringify(s))
  return s
}
function save(db: SSMaster) {
  localStorage.setItem(KEY, JSON.stringify(db))
  window.dispatchEvent(new Event("kfmc-ss"))
}

/* ───────────── Field definitions: one generic CRUD screen for every entity ───────────── */
export type FieldDef = { key: string; label: string; type?: "text" | "number" | "date" | "select" | "file"; options?: string[] | ((db: SSMaster) => [string, string][]); required?: boolean; list?: boolean; mask?: boolean }
const contractorOpts = (db: SSMaster): [string, string][] => db.contractors.map((c) => [c.id, c.name_en])
const contractOpts = (db: SSMaster): [string, string][] => db.contracts.filter((c) => c.status !== "Closed").map((c) => [c.id, `${c.title_en} · v${c.version}`])
export const ENTITIES: Record<EntityKey, { title: string; singular: string; fields: FieldDef[]; confirm?: boolean; softDelete: "status" | "active" | "none" }> = {
  contractors: { title: "Contractors", singular: "contractor", softDelete: "status", fields: [{ key: "name_en", label: "Name (English)", required: true, list: true }, { key: "name_ar", label: "Name (Arabic)" }, { key: "cr", label: "CR number", required: true, list: true }, { key: "vat", label: "VAT number", list: true }, { key: "address", label: "Address" }, { key: "contact", label: "Contact person", list: true }, { key: "phone", label: "Phone" }, { key: "email", label: "Email" }, { key: "iban", label: "Bank IBAN", mask: true }, { key: "status", label: "Status", type: "select", options: ["Active", "Suspended", "Inactive"], list: true }] },
  contracts: { title: "Contracts", singular: "contract", softDelete: "status", fields: [{ key: "number", label: "Contract number", required: true, list: true }, { key: "contractorId", label: "Contractor", type: "select", options: contractorOpts, required: true, list: true }, { key: "dept", label: "Department", type: "select", options: ["Catering", "Housekeeping", "Housing maintenance", "Pest", "Facility maintenance"], list: true }, { key: "title_en", label: "Title (English)", required: true, list: true }, { key: "title_ar", label: "Title (Arabic)" }, { key: "start", label: "Start", type: "date", required: true }, { key: "end", label: "End", type: "date", required: true, list: true }, { key: "value", label: "Value (SAR)", type: "number", list: true }, { key: "paymentTerms", label: "Payment terms" }, { key: "vatRule", label: "VAT rule" }, { key: "execThreshold", label: "Executive threshold (SAR)", type: "number" }, { key: "status", label: "Status", type: "select", options: ["Draft", "Active", "Suspended", "Expired", "Closed"], list: true }, { key: "linkedForms", label: "Linked forms" }] },
  prices: { title: "Price lists", singular: "price line", confirm: true, softDelete: "none", fields: [{ key: "contractId", label: "Contract", type: "select", options: contractOpts, required: true, list: true }, { key: "item", label: "Item / category", required: true, list: true }, { key: "unit", label: "Unit", list: true }, { key: "price", label: "Price (SAR)", type: "number", required: true, list: true }, { key: "effectiveFrom", label: "Effective from", type: "date", required: true, list: true }] },
  manpower: { title: "Manpower plan", singular: "manpower line", confirm: true, softDelete: "none", fields: [{ key: "contractId", label: "Contract", type: "select", options: contractOpts, required: true, list: true }, { key: "category", label: "Category", required: true, list: true }, { key: "required", label: "Required headcount", type: "number", required: true, list: true }, { key: "rate", label: "Monthly rate (SAR)", type: "number", required: true, list: true }, { key: "effectiveFrom", label: "Effective from", type: "date", required: true, list: true }] },
  penalties: { title: "Penalty tables", singular: "penalty rule", confirm: true, softDelete: "none", fields: [{ key: "contractId", label: "Contract", type: "select", options: contractOpts, required: true, list: true }, { key: "code", label: "Code", required: true, list: true }, { key: "description", label: "Description", required: true, list: true }, { key: "basis", label: "Basis", type: "select", options: ["Per incident", "Per %", "Per day"], list: true }, { key: "amount", label: "Amount (SAR)", type: "number", required: true, list: true }, { key: "cap", label: "Cap (SAR)", type: "number" }, { key: "kpi", label: "KPI link" }] },
  kpis: { title: "KPI definitions", singular: "KPI", confirm: true, softDelete: "none", fields: [{ key: "contractId", label: "Contract", type: "select", options: contractOpts, required: true, list: true }, { key: "name", label: "Name", required: true, list: true }, { key: "source", label: "Source (records)", list: true }, { key: "formula", label: "Formula" }, { key: "target", label: "Target", list: true }, { key: "weight", label: "Weight %", type: "number", required: true, list: true }, { key: "penaltyCode", label: "Penalty link" }] },
  slas: { title: "SLA / response targets", singular: "SLA target", confirm: true, softDelete: "none", fields: [{ key: "requestType", label: "Request type", required: true, list: true }, { key: "priority", label: "Priority", type: "select", options: ["Urgent", "High", "Normal"], list: true }, { key: "responseH", label: "Response (hours)", type: "number", required: true, list: true }, { key: "resolutionH", label: "Resolution (hours)", type: "number", required: true, list: true }, { key: "calendar", label: "Working calendar", list: true }] },
  docs: { title: "Contractor documents", singular: "document", softDelete: "none", fields: [{ key: "contractorId", label: "Contractor", type: "select", options: contractorOpts, required: true, list: true }, { key: "type", label: "Type", type: "select", options: ["CR", "Tax", "GOSI", "Chamber", "Guarantee letter", "Insurance"], list: true }, { key: "number", label: "Number", required: true, list: true }, { key: "issue", label: "Issue date", type: "date" }, { key: "expiry", label: "Expiry date", type: "date", required: true, list: true }, { key: "fileName", label: "File", type: "file", list: true }] },
  catalogue: { title: "Service catalogue", singular: "category", softDelete: "active", fields: [{ key: "category", label: "Category", required: true, list: true }, { key: "team", label: "Default team", list: true }, { key: "contractorId", label: "Default contractor", type: "select", options: (db) => [["", "KFMC"], ...contractorOpts(db)], list: true }, { key: "priority", label: "Default priority", type: "select", options: ["Urgent", "High", "Normal"], list: true }] },
  teams: { title: "Teams / technicians", singular: "team", softDelete: "active", fields: [{ key: "name", label: "Name", required: true, list: true }, { key: "skills", label: "Skill categories", list: true }, { key: "shift", label: "Shift", list: true }, { key: "kind", label: "KFMC or contractor", type: "select", options: ["KFMC", "Contractor"], list: true }, { key: "contractorId", label: "Contractor", type: "select", options: (db) => [["", "—"], ...contractorOpts(db)] }] },
}

const diff = (a: Record<string, unknown>, b: Record<string, unknown>) => {
  const keys = Object.keys(b).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))
  return [keys.map((k) => `${k}: ${a[k] ?? "—"}`).join(" · "), keys.map((k) => `${k}: ${b[k] ?? "—"}`).join(" · "), keys] as const
}
const ref = (e: EntityKey, r: Record<string, unknown>) => String(r.code || r.number || r.name_en || r.title_en || r.item || r.category || r.name || r.type || r.requestType || r.id)
function check(db: SSMaster, e: EntityKey, rec: Record<string, unknown>): string {
  const missing = ENTITIES[e].fields.filter((f) => f.required && (rec[f.key] === undefined || rec[f.key] === "" || (f.type === "number" && Number.isNaN(Number(rec[f.key])))))
  if (missing.length) return `Required: ${missing.map((f) => f.label).join(", ")}`
  if (e === "kpis") {
    const total = db.kpis.filter((k) => k.contractId === rec.contractId && k.id !== rec.id).reduce((n, k) => n + k.weight, 0) + Number(rec.weight)
    if (total > 100) return `Weights for this contract would total ${total}% — they must total 100%`
  }
  if (e === "penalties" && db.penalties.some((p) => p.code === rec.code && p.contractId === rec.contractId && p.id !== rec.id)) return `Code ${rec.code} already exists on this contract`
  if (e === "contracts" && String(rec.end) < String(rec.start)) return "The end date is before the start date"
  return ""
}
export function createRow(e: EntityKey, rec: Record<string, unknown>, actor: Actor): string {
  if (!can(actor.role, "create", `ss.${e}`)) return `${actor.role} can't create ${ENTITIES[e].singular}s`
  const db = loadMaster()
  const row = { ...rec, id: `${e}-${Date.now().toString(36)}`, ...(ENTITIES[e].confirm ? { status: "Pending" } : {}), ...(e === "contracts" ? { version: 1, extract: null } : {}), ...(ENTITIES[e].softDelete === "active" ? { active: true } : {}) }
  const err = check(db, e, row)
  if (err) return err
  ;(db[e] as unknown as Record<string, unknown>[]).push(row)
  save(db)
  updateEngine((x) => audit(x, actor, "operation", String(row.id), `${ENTITIES[e].singular} · ${ref(e, row)}`, "Created", { to: ref(e, row) }))
  return ""
}
export function updateRow(e: EntityKey, id: string, patch: Record<string, unknown>, actor: Actor, reason: string): string {
  if (!can(actor.role, "edit", `ss.${e}`)) return `${actor.role} can't edit ${ENTITIES[e].singular}s`
  if (!reason.trim()) return "A reason is required for every change to master data"
  const db = loadMaster()
  const list = db[e] as unknown as Record<string, unknown>[]
  const cur = list.find((r) => r.id === id)
  if (!cur) return "Not found"
  // A confirmed line can't be edited in place: confirming locks it (a new effective-dated line replaces it).
  if (ENTITIES[e].confirm && cur.status === "Confirmed" && Object.keys(patch).some((k) => k !== "status")) return "Confirmed lines are locked — add a new line with a later effective date"
  const next = { ...cur, ...patch }
  const err = check(db, e, next)
  if (err) return err
  const [from, to] = diff(cur, patch)
  if (!to) return "Nothing changed"
  Object.assign(cur, patch)
  save(db)
  updateEngine((x) => audit(x, actor, "operation", id, `${ENTITIES[e].singular} · ${ref(e, cur)}`, "Edited", { from, to, comment: reason }))
  return ""
}
/** Soft delete for anything with history; hard delete only for lines never used (Pending lines and documents). */
export function deactivateRow(e: EntityKey, id: string, actor: Actor, reason: string): string {
  if (!can(actor.role, "deactivate", `ss.${e}`)) return `${actor.role} can't deactivate ${ENTITIES[e].singular}s`
  if (!reason.trim()) return "A reason is required"
  const db = loadMaster()
  const list = db[e] as unknown as Record<string, unknown>[]
  const cur = list.find((r) => r.id === id)
  if (!cur) return "Not found"
  const mode = ENTITIES[e].softDelete
  if (e === "contractors" && db.contracts.some((c) => c.contractorId === id && c.status === "Active")) return "This contractor has an active contract — close or suspend the contract first"
  if (mode === "status") cur.status = e === "contractors" ? "Inactive" : "Closed"
  else if (mode === "active") cur.active = false
  else {
    if (ENTITIES[e].confirm && cur.status === "Confirmed") return "A confirmed line has been used for money — add a new effective-dated line instead of deleting"
    list.splice(list.indexOf(cur), 1)
  }
  save(db)
  updateEngine((x) => audit(x, actor, "operation", id, `${ENTITIES[e].singular} · ${ref(e, cur)}`, mode === "none" ? "Deleted (never used)" : "Deactivated", { comment: reason }))
  return ""
}
export function confirmRow(e: EntityKey, id: string, actor: Actor): string {
  if (!can(actor.role, "approve", `ss.${e}`)) return `${actor.role} can't confirm ${ENTITIES[e].singular}s`
  const db = loadMaster()
  const cur = (db[e] as unknown as Record<string, unknown>[]).find((r) => r.id === id)
  if (!cur) return "Not found"
  if (e === "kpis") {
    const total = db.kpis.filter((k) => k.contractId === cur.contractId).reduce((n, k) => n + k.weight, 0)
    if (total !== 100) return `KPI weights for this contract total ${total}% — they must total 100% before confirming`
  }
  cur.status = "Confirmed"
  save(db)
  updateEngine((x) => audit(x, actor, "operation", id, `${ENTITIES[e].singular} · ${ref(e, cur)}`, "Confirmed by KFMC", { from: "Pending", to: "Confirmed" }))
  return ""
}
/** Renewal creates a new version and keeps the old one (closed). */
export function renewContract(id: string, end: string, value: number, actor: Actor, reason: string): string {
  if (!can(actor.role, "edit", "ss.contracts")) return "Not permitted"
  if (!reason.trim()) return "A reason is required"
  const db = loadMaster()
  const c = db.contracts.find((x) => x.id === id)
  if (!c) return "Not found"
  if (end <= c.end) return "The renewal must end after the current contract"
  const nid = `${c.id.replace(/-v\d+$/, "")}-v${c.version + 1}`
  db.contracts.push({ ...c, id: nid, version: c.version + 1, previousId: c.id, start: c.end, end, value, status: "Active" })
  c.status = "Closed"
  save(db)
  updateEngine((x) => audit(x, actor, "operation", nid, `contract · ${c.number}`, `Renewed as version ${c.version + 1}`, { from: `v${c.version} to ${c.end}`, to: `v${c.version + 1} to ${end}`, comment: reason }))
  return ""
}

/* ───────────── Read helpers used by extracts, scorecards and the service desk ───────────── */
/** The price valid in a month (latest effective line on or before the month's first day). */
export function priceFor(contractId: string, item: string, month: string): PriceLine | undefined {
  return loadMaster().prices.filter((p) => p.contractId === contractId && p.item === item && p.effectiveFrom <= `${month}-01`).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0]
}
export const docDays = (d: ContractorDoc) => Math.round((new Date(d.expiry).getTime() - Date.now()) / 86400000)
export const docStage = (d: ContractorDoc) => { const n = docDays(d); return n < 0 ? "Expired" : n <= 7 ? "7 days" : n <= 14 ? "14 days" : n <= 30 ? "30 days" : "Valid" }
export function expiringDocs() {
  const m = loadMaster()
  return m.docs.map((d) => ({ d, c: m.contractors.find((c) => c.id === d.contractorId), days: docDays(d), stage: docStage(d) })).filter((x) => x.stage !== "Valid").sort((a, b) => a.days - b.days)
}
/** An expired document blocks the contractor's extract submission. */
export function docBlockerFor(contractId: string): string {
  const m = loadMaster()
  const c = m.contracts.find((x) => x.id === contractId)
  const bad = m.docs.filter((d) => d.contractorId === c?.contractorId && docDays(d) < 0)
  return bad.length ? `Submission blocked — expired contractor document(s): ${bad.map((d) => `${d.type} ${d.number} (expired ${d.expiry})`).join(", ")}` : ""
}
export const contractorOf = (contractId: string) => { const m = loadMaster(); const c = m.contracts.find((x) => x.id === contractId || x.id.startsWith(`${contractId}-v`)); return m.contractors.find((x) => x.id === c?.contractorId) }
export const kpisFor = (contractId: string) => loadMaster().kpis.filter((k) => k.contractId === contractId)
export const slaFor = (category: string, priority: string) => loadMaster().slas.find((s) => s.requestType === category && s.priority === priority)
export const catalogueFor = (category: string) => loadMaster().catalogue.find((c) => c.category === category && c.active)
/** The master data without writing it (the service desk reads it while other modules are seeding). */
function peekMaster(): SSMaster {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null") as SSMaster | null
    if (v?.contractors && v.contracts) return { ...seed(), ...v }
  } catch {
    /* fall back to the seed */
  }
  return seed()
}
/**
 * The service desk's targets for a request: the active service-catalogue entry for its category (same
 * name, or the catalogue name followed by more words — "Pest control" → "Pest"), then the SLA target
 * row for that request type and the request's priority. Null when either is missing (fixed hours apply).
 * SLA rows are not money, so Pending rows apply (shown with the Pending badge).
 */
export function slaPlanFor(category: string, priority: SlaTarget["priority"]): { requestType: string; responseH: number; resolutionH: number; pending: boolean; slaId: string } | null {
  const m = peekMaster()
  const c = category.trim().toLowerCase()
  if (!c) return null
  const active = m.catalogue.filter((x) => x.active)
  const cat = active.find((x) => x.category.toLowerCase() === c) || active.find((x) => c.startsWith(`${x.category.toLowerCase()} `))
  if (!cat) return null
  const sla = m.slas.find((s) => s.requestType.toLowerCase() === cat.category.toLowerCase() && s.priority === priority)
  if (!sla || !(Number(sla.resolutionH) > 0) || !(Number(sla.responseH) > 0)) return null
  return { requestType: sla.requestType, responseH: Number(sla.responseH), resolutionH: Number(sla.resolutionH), pending: sla.status !== "Confirmed", slaId: sla.id }
}
export const maskIban = (s: string) => (s.length > 8 ? `${s.slice(0, 4)} •••• •••• ${s.replace(/\s/g, "").slice(-4)}` : s)
