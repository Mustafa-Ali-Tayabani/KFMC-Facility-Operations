/**
 * Housing rules in one place: the permission matrix (section 1.1), eligibility (feature C and
 * fix #6), SLA timers on the Saudi working week (feature D), required documents (feature G),
 * check-out pricing against the check-in baseline (feature B) and the consistency check (fix #12).
 * Rule values are samples until KFMC confirms them.
 */
import {
  ALLOCATABLE, R_ADMIN, R_COORD, R_HPRR, R_HR, R_MAINT, R_PLAN, R_RESIDENT, R_SUP,
  currentSigners, isLive, maxOccupants, stagesFor, unitKindOf, unitName,
  type DocType, type EligibilityRule, type HousingDb, type HousingRequest, type Inspection, type InspectionItem, type Resident, type Unit, type UnitKind, type UnitStatus,
} from "./housing-data"
import { designationOf, isActive, um } from "./housing-master"

/* ───────────── Permission matrix (section 1.1) ───────────── */
export type HAction =
  | "request.create.own" | "request.create.any" | "waiting.plan" | "movement.edit" | "hr.ack"
  | "unit.edit" | "unit.maintStatus" | "resident.edit" | "report.export" | "report.import"
  | "maintenance.create" | "maintenance.handle" | "settings.edit" | "audit.view" | "checkout.inspect" | "docs.manage" | "override.eligibility" | "bills.edit"
const MATRIX: Record<HAction, string[]> = {
  "request.create.own": [R_RESIDENT],
  "request.create.any": [R_COORD],
  "waiting.plan": [R_PLAN],
  "movement.edit": [R_COORD],
  "hr.ack": [R_HR],
  "unit.edit": [R_COORD, R_SUP, R_PLAN],
  "unit.maintStatus": [R_COORD, R_SUP, R_PLAN, R_MAINT],
  "resident.edit": [R_COORD],
  "report.export": [R_COORD, R_PLAN],
  "report.import": [R_COORD, R_PLAN],
  "maintenance.create": [R_RESIDENT],
  "maintenance.handle": [R_MAINT],
  "settings.edit": [R_PLAN, R_ADMIN],
  "audit.view": [R_ADMIN],
  "checkout.inspect": [R_SUP, R_MAINT],
  "docs.manage": [R_RESIDENT, R_COORD],
  "override.eligibility": [R_HPRR],
  "bills.edit": [R_COORD, R_SUP],
}
export const can = (role: string, action: HAction) => MATRIX[action].includes(role)
/** Thrown text when a handler is called by a role the matrix doesn't allow. */
export const denied = (role: string, what: string) => `${role} can't ${what} — not permitted for this role`

/** Sidebar built from the matrix: a role never sees a screen it can't use. */
export function housingNav(role: string): { label: string; items: string[] }[] {
  switch (role) {
    case R_RESIDENT:
      return [{ label: "My housing", items: ["Dashboard", "Requests", "Maintenance", "Documents", "Notifications"] }]
    case R_HR:
      return [{ label: "Recruitment Office", items: ["Dashboard", "HR Inbox", "Movements", "Residents"] }]
    case R_MAINT:
      return [{ label: "My work", items: ["Dashboard", "Unit Work", "Maintenance", "Requests"] }, { label: "Housing", items: ["Units", "Residents", "Notifications"] }]
    case R_SUP:
      return [
        { label: "Overview", items: ["Dashboard"] },
        { label: "Housing operations", items: ["Requests", "Unit Work", "Waiting List", "Movements", "Maintenance", "Notifications"] },
        { label: "Master data", items: ["Units", "Residents", "Utilities"] },
        { label: "Reports", items: ["Daily Report", "Reports"] },
      ]
    case R_COORD:
      return [
        { label: "Overview", items: ["Dashboard"] },
        { label: "Housing operations", items: ["Requests", "Waiting List", "Movements", "Maintenance", "Notifications"] },
        { label: "Master data", items: ["Units", "Residents", "Utilities"] },
        { label: "Reports", items: ["Daily Report", "Reports"] },
      ]
    case R_PLAN:
      return [
        { label: "Overview", items: ["Dashboard"] },
        { label: "Housing operations", items: ["Requests", "Waiting List", "Movements", "Notifications"] },
        { label: "Master data", items: ["Units", "Residents", "Utilities"] },
        { label: "Reports", items: ["Daily Report", "Reports"] },
        { label: "Settings", items: ["Settings"] },
      ]
    case R_HPRR:
      return [
        { label: "Overview", items: ["Dashboard"] },
        { label: "Housing operations", items: ["Requests", "Waiting List", "Movements", "Notifications"] },
        { label: "Master data", items: ["Units", "Residents"] },
        { label: "Reports", items: ["Daily Report", "Reports"] },
      ]
    case R_ADMIN:
      return [
        { label: "Overview", items: ["Dashboard"] },
        { label: "Housing operations", items: ["Requests", "Waiting List", "Movements", "Notifications"] },
        { label: "Master data", items: ["Units", "Residents", "Utilities"] },
        { label: "Reports", items: ["Daily Report", "Reports"] },
        { label: "Administration", items: ["Settings", "Housing Audit"] },
      ]
    default:
      return [{ label: "Housing", items: ["Dashboard"] }]
  }
}

/* ───────────── Profile from the request (fixes #5, #6) ───────────── */
export function jobCategory(position: string) {
  if (/consultant/i.test(position)) return "Consultant"
  if (/resident doctor|physician|doctor/i.test(position)) return "Resident Doctor"
  if (/nurs|midwife/i.test(position)) return "Nurse"
  if (/technician|assistant/i.test(position)) return "Technician"
  if (/pharmac|physio/i.test(position)) return "Allied health"
  return "Other"
}
export const jobCategories = ["Consultant", "Resident Doctor", "Nurse", "Technician", "Allied health", "Other"]
/** "Married — family of 4" → 4. */
export const parseFamily = (text?: string) => Number(text?.match(/family of (\d+)/i)?.[1]) || undefined
export function profileFor(q: HousingRequest | undefined, r: Resident) {
  const text = `${q?.otherReason || ""} ${q?.requiredUnit || ""}`
  const statedMarried = q?.statedMarital === "Married" || /\bmarried\b/i.test(text)
  const marital: "Single" | "Married" = statedMarried ? "Married" : r.marital
  const family = q?.statedFamily || parseFamily(text) || r.family || (marital === "Married" ? 2 : 1)
  const mismatch = (statedMarried && r.marital !== "Married") || (r.family !== undefined && family !== r.family && marital === "Married")
  return { marital, family, gender: r.gender, category: jobCategory(r.position), contract: r.contract, mismatch: mismatch ? `Request says ${marital.toLowerCase()}${marital === "Married" ? `, family of ${family}` : ""}; resident record says ${r.marital.toLowerCase()}${r.family ? `, family of ${r.family}` : ""}` : "" }
}
/** Process type default on Form 8.15 (fix #5). */
export function defaultProcess(db: HousingDb, q: HousingRequest, r: Resident): "New Arrival" | "Live In" | "Relocation" {
  if (q.kind === "Relocation") return "Relocation"
  const prior = !!r.unitId || db.movements.some((m) => m.residentId === r.id && m.to !== "—")
  const days = r.arrival ? (Date.now() - new Date(r.arrival).getTime()) / 86400000 : -1
  return !prior && (!r.arrival || days < 30) ? "New Arrival" : "Live In"
}

/* ───────────── Eligibility (feature C, fix #6) ───────────── */
const ruleMatches = (rule: EligibilityRule, p: ReturnType<typeof profileFor>, unitGroup?: string) =>
  rule.active &&
  (!rule.categories.length || rule.categories.includes(p.category)) &&
  (rule.marital === "Any" || rule.marital === p.marital) &&
  (rule.gender === "Any" || rule.gender === p.gender) &&
  p.family >= (rule.minFamily || 0) &&
  (!rule.contracts.length || rule.contracts.includes(p.contract)) &&
  (!rule.groups.length || !unitGroup || rule.groups.includes(unitGroup))
export function allowedKinds(db: HousingDb, q: HousingRequest | undefined, r: Resident, unitGroup?: string) {
  const p = profileFor(q, r)
  const rules = db.settings.rules.filter((x) => ruleMatches(x, p, unitGroup))
  return { kinds: [...new Set(rules.flatMap((x) => x.kinds))] as UnitKind[], rules }
}
/** Hard rules and the rules engine: every reason this unit is not eligible for this request. */
export function eligibility(db: HousingDb, q: HousingRequest | undefined, r: Resident, u: Unit): string[] {
  const out: string[] = []
  const p = profileFor(q, r)
  const g = db.groups.find((x) => x.id === u.group)
  const kind = unitKindOf(u)
  if (u.use !== "Staff" || !kind) out.push(`${unitName(db, u.id)} is a ${u.use.toLowerCase()} unit, not staff housing`)
  const cap = um(u).maxOcc ?? maxOccupants(u)
  if (cap < p.family) out.push(`Family of ${p.family} needs ${p.family} places — ${u.type.toLowerCase()} with ${u.rooms} room(s) houses at most ${cap}`)
  if (q?.requiredKind && kind && kind !== q.requiredKind) out.push(`Request needs a ${q.requiredKind.toLowerCase()}; this is a ${kind.toLowerCase()}`)
  // Designation is on the building (part 2.1): a single female resident can't get a Families unit, and so on.
  const des = designationOf(db, u)
  if (!isActive(um(u))) out.push(`${unitName(db, u.id)} is deactivated`)
  if (des === "Single Female" && r.gender !== "Female") out.push(`${g?.code} · ${u.building} is designated Single Female — female residents only`)
  if (des === "Single Male" && r.gender !== "Male") out.push(`${g?.code} · ${u.building} is designated Single Male — male residents only`)
  if (des === "Families" && p.marital !== "Married") out.push(`${g?.code} · ${u.building} is designated Families — the resident must be married`)
  if (des && des !== "Families" && des !== "Mixed staff" && p.marital === "Married" && (p.family || 1) > 1) out.push(`${g?.code} · ${u.building} is designated ${des} — not for a family`)
  if (des === "Guest") out.push(`${g?.code} · ${u.building} is guest housing — not for staff allocation`)
  if (kind) {
    const { kinds, rules } = allowedKinds(db, q, r, u.group)
    if (!rules.length) out.push(`No eligibility rule matches ${p.category.toLowerCase()} · ${p.marital.toLowerCase()} · ${p.gender.toLowerCase()}`)
    else if (!kinds.includes(kind)) out.push(`Rules (${rules.map((x) => x.name).join(", ")}) allow ${kinds.join(" / ").toLowerCase()} — not ${kind.toLowerCase()}`)
  }
  return out
}
/** Why the unit can't be held for this request at all (not overridable): no double allocation, not free. */
export function availability(db: HousingDb, u: Unit, q?: HousingRequest): string {
  const holder = db.requests.find((x) => x.id !== q?.id && x.status === "In progress" && (x.planUnitId === u.id || x.assignment?.unitId === u.id))
  if (holder) return `${unitName(db, u.id)} is already allocated to ${holder.ref} — no double allocation`
  const mine = q && (q.planUnitId === u.id || q.assignment?.unitId === u.id)
  if (!ALLOCATABLE.includes(u.status) && !(mine && u.status === "Reserved")) return `${unitName(db, u.id)} is ${u.status.toLowerCase()} — only vacant or ready units can be allocated`
  return ""
}
/** Units a planner may choose, best fit first: requested group, same hospital as now, exact kind, floor wish. */
export function unitChoices(db: HousingDb, q: HousingRequest, r: Resident, showAll: boolean) {
  const cur = db.units.find((u) => u.id === r.unitId)
  const ground = q.reasons?.includes("The need for a ground floor unit")
  const upper = q.reasons?.includes("The need for a higher floor unit")
  return db.units
    .filter((u) => u.use === "Staff" && isActive(um(u)) && u.id !== r.unitId && !availability(db, u, q))
    .map((u) => ({ u, issues: eligibility(db, q, r, u) }))
    .filter((x) => showAll || !x.issues.length)
    .map((x) => {
      let score = 0
      if (x.u.group === q.requiredGroup) score += 100
      if (cur && x.u.group === cur.group) score += 40
      if (q.requiredKind && unitKindOf(x.u) === q.requiredKind) score += 20
      if (ground && x.u.floor.startsWith("Ground")) score += 15
      if (upper && !x.u.floor.startsWith("Ground")) score += 15
      if (x.u.status === "Ready") score += 5
      if (q.requiredUnitId === x.u.id) score += 200
      return { ...x, score }
    })
    .sort((a, b) => b.score - a.score || a.u.id.localeCompare(b.u.id))
}

/* ───────────── Documents (feature G) ───────────── */
export function requiredDocs(db: HousingDb, q: HousingRequest, r: Resident): DocType[] {
  const p = profileFor(q, r)
  const req = db.units.find((x) => x.id === q.requiredUnitId)
  const family = p.marital === "Married" || q.requiredKind === "Family flat" || q.requiredKind === "Villa" || (req ? designationOf(db, req) === "Families" : false)
  return q.kind === "Evacuation" ? [] : family ? ["Iqama", "Family card", "Marriage certificate"] : ["Iqama"]
}
export const today = () => new Date().toISOString().slice(0, 10)
export function docStatus(db: HousingDb, residentId: string, type: DocType) {
  const d = db.docs.filter((x) => x.residentId === residentId && x.type === type).sort((a, b) => b.expiry.localeCompare(a.expiry))[0]
  if (!d) return { doc: d, state: "Missing" as const }
  const days = Math.round((new Date(d.expiry).getTime() - Date.now()) / 86400000)
  return { doc: d, days, state: days < 0 ? ("Expired" as const) : days <= 30 ? ("Expiring" as const) : ("Valid" as const) }
}
export const docBlockers = (db: HousingDb, q: HousingRequest, r: Resident) =>
  requiredDocs(db, q, r).map((t) => ({ t, s: docStatus(db, r.id, t) })).filter((x) => x.s.state === "Missing" || x.s.state === "Expired").map((x) => `${x.t} ${x.s.state.toLowerCase()}`)

/* ───────────── SLA on the Saudi working week (feature D) ───────────── */
const isWorking = (d: Date, holidays: Set<string>) => d.getDay() <= 4 && !holidays.has(d.toISOString().slice(0, 10))
export function addWorkingDays(start: string, n: number, holidayList: { date: string }[]): Date {
  const holidays = new Set(holidayList.map((h) => h.date))
  const d = new Date(start)
  let left = n
  while (left > 0) {
    d.setDate(d.getDate() + 1)
    if (isWorking(d, holidays)) left--
  }
  return d
}
export function workingDaysBetween(from: Date, to: Date, holidayList: { date: string }[]) {
  const holidays = new Set(holidayList.map((h) => h.date))
  const sign = to >= from ? 1 : -1
  const d = new Date(sign > 0 ? from : to)
  const end = sign > 0 ? to : from
  let n = 0
  while (d.toISOString().slice(0, 10) < end.toISOString().slice(0, 10)) {
    d.setDate(d.getDate() + 1)
    if (isWorking(d, holidays)) n++
  }
  return n * sign
}
/** When the current stage started: the last step signed, or creation. */
export const stageStart = (q: HousingRequest) => q.log[q.log.length - 1]?.at || q.createdAt
export type Sla = { key: string; days: number; start: string; due: Date; overdue: number; left: number; label: string }
export function slaOf(db: HousingDb, q: HousingRequest): Sla | null {
  if (q.status !== "In progress") return null
  const st = stagesFor(q.kind)[q.stage]
  const days = db.settings.sla[st.key]
  if (!days) return null
  const start = stageStart(q)
  const due = addWorkingDays(start, days, db.settings.holidays)
  const now = new Date()
  const overdue = now > due ? Math.max(1, workingDaysBetween(due, now, db.settings.holidays)) : 0
  const left = overdue ? 0 : workingDaysBetween(now, due, db.settings.holidays)
  return { key: st.key, days, start, due, overdue, left, label: overdue ? `Overdue by ${overdue} working day${overdue === 1 ? "" : "s"}` : left === 0 ? "Due today" : `Due in ${left} working day${left === 1 ? "" : "s"}` }
}
/** Escalation: the signer's manager (Supervisor → Planning Head → HPRR Chair → Housing Admin. Chair). */
export const MANAGER: Record<string, string> = { [R_SUP]: R_PLAN, [R_PLAN]: R_HPRR, [R_HPRR]: R_ADMIN, [R_COORD]: R_PLAN, [R_MAINT]: R_SUP, [R_RESIDENT]: R_COORD }
export const overdueRequests = (db: HousingDb) => db.requests.filter((q) => (slaOf(db, q)?.overdue || 0) > 0)
/** Overdue stages this role signs or manages. */
export const overdueFor = (db: HousingDb, role: string) => overdueRequests(db).filter((q) => currentSigners(q).some((s) => s === role || MANAGER[s] === role))

/* ───────────── Check-out vs check-in (feature B) ───────────── */
const WORSE: Record<InspectionItem["condition"], number> = { Good: 0, Fair: 1, Damaged: 2, Missing: 3 }
export function compareInspection(db: HousingDb, baseline: Inspection | undefined, items: InspectionItem[], keys: number) {
  const maintenance: string[] = []
  const missing: string[] = []
  let damage = 0
  items.forEach((it) => {
    const before = baseline?.items.find((b) => b.room === it.room && b.item === it.item)?.condition || "Good"
    if (WORSE[it.condition] <= WORSE[before] || it.condition === "Fair") return
    const [dmg, miss] = db.settings.prices[it.item] || [100, 300]
    if (it.condition === "Missing") {
      missing.push(`${it.room} · ${it.item}`)
      damage += miss
    } else {
      maintenance.push(`${it.room} · ${it.item} — damaged`)
      damage += dmg
    }
  })
  const lostKeys = Math.max(0, (baseline?.keys ?? keys) - keys)
  if (lostKeys) {
    missing.push(`${lostKeys} × key`)
    damage += lostKeys * db.settings.keyPrice
  }
  return { maintenance, missing, damage, baselineId: baseline?.id }
}
export const baselineFor = (db: HousingDb, unitId: string, residentId: string) =>
  db.inspections.filter((i) => i.kind === "Check-in" && i.unitId === unitId && i.residentId === residentId).sort((a, b) => b.at.localeCompare(a.at))[0]

/* ───────────── Counts that reconcile (fix #12) ───────────── */
export const VACANT_GROUP: UnitStatus[] = ["Vacant", "Ready", "Make-ready", "Vacant – pending check-out"]
export const MAINT_GROUP: UnitStatus[] = ["Under maintenance", "Blocked"]
export function unitBuckets(all: Unit[]) {
  // Deactivated units keep their history but drop out of every count (part 2.4).
  const units = all.filter((u) => isActive(um(u)))
  const staff = units.filter(isLive)
  const occupied = staff.filter((u) => u.status === "Occupied").length
  const vacant = staff.filter((u) => VACANT_GROUP.includes(u.status)).length
  const reserved = staff.filter((u) => u.status === "Reserved").length
  const maintenance = staff.filter((u) => MAINT_GROUP.includes(u.status)).length
  const other = units.length - staff.length
  return { total: units.length, staff: staff.length, occupied, vacant, reserved, maintenance, other, allocatable: staff.filter((u) => ALLOCATABLE.includes(u.status)).length }
}
/** Dev-only: every mismatch between units, residents and the dashboard counts. */
export function consistencyProblems(db: HousingDb): string[] {
  const out: string[] = []
  const b = unitBuckets(db.units)
  if (b.occupied + b.vacant + b.reserved + b.maintenance + b.other !== b.total) out.push(`Unit buckets ${b.occupied}+${b.vacant}+${b.reserved}+${b.maintenance}+${b.other} ≠ ${b.total}`)
  db.residents.filter((r) => r.unitId).forEach((r) => {
    const u = db.units.find((x) => x.id === r.unitId)
    if (!u) out.push(`${r.name} points to a missing unit ${r.unitId}`)
    else if (u.residentId !== r.id || u.status !== "Occupied") out.push(`${r.name} → ${unitName(db, u.id)} but the unit is ${u.status} / resident ${u.residentId || "none"}`)
  })
  db.units.filter((u) => u.residentId).forEach((u) => {
    const r = db.residents.find((x) => x.id === u.residentId)
    if (!r || r.unitId !== u.id) out.push(`${unitName(db, u.id)} lists ${u.residentId} who is not linked back`)
  })
  const housed = db.residents.filter((r) => r.unitId).length
  const occStaff = db.units.filter((u) => isLive(u) && u.status === "Occupied").length
  if (housed !== occStaff) out.push(`Residents housed ${housed} ≠ occupied staff units ${occStaff}`)
  return out
}
