/**
 * Housing Administration data: housing groups per hospital, units, residents, movements, requests
 * (forms 8.3 / 8.5 / 8.6 / 8.10 / 8.15), the waiting list, inspections, documents, maintenance
 * requests, rules and the audit trail. Unit counts and statuses mirror the hospitals' daily
 * reports; all people are synthetic.
 */

/* ───────────── Roles (fix #11: one order everywhere) ───────────── */
import { normalizeMaster } from "./housing-master"
export const R_RESIDENT = "Resident"
export const R_COORD = "Housing Coordinator"
export const R_SUP = "Housing Supervisor"
export const R_MAINT = "Maintenance Supervisor"
export const R_PLAN = "Planning Unit Head"
export const R_HPRR = "HPRR Dept. Chairperson"
export const R_ADMIN = "Housing Admin. Chairperson"
export const R_HR = "HR / Recruitment Office"
/** Housing roles in the order used on the login chips, the role switcher and the docs. */
export const HOUSING_ROLES = [R_RESIDENT, R_COORD, R_SUP, R_MAINT, R_PLAN, R_HPRR, R_ADMIN, R_HR]
/** Official titles for signatures, tooltips and printed forms. */
export const OFFICIAL: Record<string, string> = {
  [R_RESIDENT]: "Resident",
  [R_COORD]: "Coordinator, Housing Planning Department",
  [R_SUP]: "Housing Supervisor",
  [R_MAINT]: "Maintenance Supervisor",
  [R_PLAN]: "Planning Unit Head",
  [R_HPRR]: "Chairperson, Housing Planning and Residents Relations Department",
  [R_ADMIN]: "Chairperson, Housing Administration",
  [R_HR]: "Recruitment Office",
}
export const officialTitle = (role: string) => OFFICIAL[role] || role
/** Kept for imports written before the role was renamed. */
export const HR_ROLE = R_HR

/* ───────────── Units ───────────── */
/** Unit lifecycle (feature A). Guest / office / other use is the unit's `use`, not a status. */
export type UnitStatus = "Vacant" | "Reserved" | "Make-ready" | "Ready" | "Occupied" | "Vacant – pending check-out" | "Under maintenance" | "Blocked"
export const unitStatuses: UnitStatus[] = ["Vacant", "Reserved", "Make-ready", "Ready", "Occupied", "Vacant – pending check-out", "Under maintenance", "Blocked"]
/** Statuses a unit can be allocated from. */
export const ALLOCATABLE: UnitStatus[] = ["Vacant", "Ready"]
/** The daily report's VACANT column: every staff unit that is not occupied. */
export const isVacant = (u: Unit) => u.status !== "Occupied"
export type UnitUse = "Staff" | "Guest Unit" | "Offices" | "Emergency" | "Housekeeping" | "Isolation"
export const unitUses: UnitUse[] = ["Staff", "Guest Unit", "Offices", "Emergency", "Housekeeping", "Isolation"]
export type HousingGroup = { id: string; code: string; hospital: string; hospitalAr: string; kind: "Staff" | "Families" | "Single Female" }
export type UnitKind = "Family flat" | "Single room" | "Bed space" | "Villa"
export const unitKinds: UnitKind[] = ["Family flat", "Single room", "Bed space", "Villa"]
export type Photo = { name: string; thumb?: string }
export type MakeReady = {
  id: string
  ref: string
  reason: "Move-in" | "Turnover"
  requestId?: string
  requestRef?: string
  started: string
  checklist?: Record<string, { ok: boolean; note?: string }>
  meters?: { electricity: string; water: string }
  keys?: number
  photos?: Photo[]
  doneBy?: string
  done?: string
}
export type Unit = {
  id: string
  group: string
  building: string
  unit: string
  /** "Ground", "1st", "2nd"… — needed for Form 8.5's ground-floor / upper-floor reasons. */
  floor: string
  /** Number of rooms (عدد الغرف). */
  rooms: number
  /** "Unit capacity" column of the daily report (beds in the apartment, or 1 for a flat / villa). */
  capacity: number
  status: UnitStatus
  use: UnitUse
  /** Physical kind as recorded: Bed space, Flat, Room, Studio, Villa or Office. */
  type: string
  residentId?: string
  furnished: boolean
  /** Date the unit entered its current status (days vacant / days in make-ready). */
  since?: string
  makeReady?: MakeReady
  /** Status before the unit was reserved, restored if the reservation is released. */
  heldFrom?: UnitStatus
  /** Who moved out last — the check-out inspection compares against their check-in. */
  lastResidentId?: string
}
export const unitKindOf = (u: Unit): UnitKind | null => (u.type === "Villa" ? "Villa" : u.type === "Flat" ? "Family flat" : u.type === "Room" || u.type === "Studio" ? "Single room" : u.type === "Bed space" ? "Bed space" : null)
/** Most people the unit can house: one per bed space / room, two per room in a flat or villa. */
export const maxOccupants = (u: Unit) => (u.type === "Flat" || u.type === "Villa" ? u.rooms * 2 : u.type === "Office" ? 0 : 1)

/* ───────────── People ───────────── */
export type Resident = { id: string; kfmcId: string; name: string; position: string; department: string; nationality: string; gender: "Male" | "Female"; marital: "Single" | "Married"; mobile: string; email: string; arrival: string; contract: string; unitId?: string; family?: number }
export type DocType = "Iqama" | "Family card" | "Marriage certificate" | "Employment contract" | "Passport"
export const docTypes: DocType[] = ["Iqama", "Family card", "Marriage certificate", "Employment contract", "Passport"]
export type ResidentDoc = { id: string; residentId: string; type: DocType; number: string; expiry: string; fileName: string; uploadedAt: string; uploadedBy: string }

/* ───────────── Movements ───────────── */
export type MovementType = "New arrival" | "Live-In" | "Relocation" | "Live-Out" | "Exit"
export type RegisterStatus = "COMP" | "Pending" | "CAN" | "Cannot accommodate"
export type HrState = "Not sent" | "Sent" | "Acknowledged" | "Queried"
/** One line of the Arrival & Relocation register. */
export type Movement = {
  id: string
  residentId: string
  /** Always the full "Group NN · Building · Unit" (fix #4); "—" when outside housing. */
  from: string
  to: string
  fromUnitId?: string
  toUnitId?: string
  type: MovementType
  date: string
  /** Request reference (HR-…), when the movement came from a request. */
  ref?: string
  /** Register REF# — sequential per year (001, 002…). */
  refNo?: string
  /** P.E column of the arrivals register. */
  pe?: string
  workOrder?: string
  status?: RegisterStatus
  /** Date the name was sent to HR ("All Name was send to HR" sheet). */
  sentToHR?: string
  /** Recruitment Office reply (feature E). */
  hr?: { state: "Acknowledged" | "Queried"; by: string; at: string; comment?: string }
  /** Exit clearance carried to HR: damage value and status (feature E). */
  damageValue?: number
  clearance?: string
}
export const hrState = (m: Movement): HrState => (m.hr ? m.hr.state : m.sentToHR ? "Sent" : "Not sent")

/* ───────────── Requests ───────────── */
export type Notice = { id: string; to: string; text: string; ref?: string; at: string; read?: boolean; residentId?: string; key?: string }
export type RequestKind = "Accommodation" | "Relocation" | "Evacuation"
export type Stage = { key: string; label: string; form: string; formAr: string; roles: string[]; approver?: boolean }
export type StepLog = { stage: number; label: string; by: string; role: string; at: string; decision: string; note?: string }
export type PlanDecision = "Accommodate" | "Relocate" | "Not available – waiting list" | "Keep current unit"
export type Signature = { by: string; role: string; at: string }
export type InspectionItem = { room: string; item: string; condition: "Good" | "Fair" | "Damaged" | "Missing"; note?: string }
export type Inspection = {
  id: string
  unitId: string
  residentId: string
  kind: "Check-in" | "Check-out"
  requestId?: string
  at: string
  items: InspectionItem[]
  meters: { electricity: string; water: string }
  keys: number
  photos: Photo[]
  by: string
  residentSign?: Signature
  supervisorSign?: Signature
  /** Check-out only: lines and value computed against the check-in baseline. */
  result?: { maintenance: string[]; missing: string[]; damage: number; baselineId?: string }
}
export type HousingRequest = {
  id: string
  ref: string
  kind: RequestKind
  residentId: string
  /** Form 8.5 */
  workingHours?: "Shifts" | "Day shifts only" | "On-call"
  currentUnit?: string
  requiredUnit?: string
  requiredGroup?: string
  requiredUnitId?: string
  requiredKind?: UnitKind
  /** Marital status / family size stated on the request (may differ from the resident record). */
  statedMarital?: "Single" | "Married"
  statedFamily?: number
  currentUnitId?: string
  acceptOther?: boolean
  reasons?: string[]
  otherReason?: string
  /** Form 8.3 */
  lastWorkingDay?: string
  flightDate?: string
  maximo?: string
  maintenance?: string[]
  missing?: string[]
  damageValue?: number
  checkOutId?: string
  exitType?: "Exit" | "Live-Out"
  keysReturned?: number
  /** Decisions */
  planDecision?: PlanDecision
  planUnitId?: string
  /** Eligibility override, only by the HPRR Dept. Chairperson (fix #6). */
  override?: { unitId: string; by: string; at: string; reason: string }
  /** Form 8.15 / Relocation Accommodation Form */
  assignment?: {
    reference: string
    workOrder: string
    housingType: "Inside" | "Outside"
    processType: "New Arrival" | "Live In" | "Relocation"
    unitId: string
    arrivalDate: string
    arrivalTime?: string
    contractType?: string
    familyMembers?: number
    girls?: string
    boys?: string
    domestic?: "None" | "Driver" | "House keeper" | "Driver & house keeper"
    emergencyName?: string
    emergencyMobile?: string
  }
  adminApproval?: { by: string; at: string; cc: string[] }
  receivedDate?: string
  /** Forms 8.10 and 8.6, check-in inspection, Housing Supervisor countersignature. */
  pledgeSigned?: boolean
  unfurnished?: { noFurniture: boolean; noAppliances: boolean; notes: string; residentSign?: Signature; supervisorSign?: Signature & { name: string } }
  handover?: { residentSign?: Signature; checkInId?: string; supervisorSign?: Signature }
  /** Last "return for correction" (fix #8). */
  returned?: { from: number; by: string; role: string; at: string; note: string }
  status: "In progress" | "Completed" | "Rejected" | "Waiting list" | "Declined"
  stage: number
  log: StepLog[]
  createdAt: string
  createdBy: string
  createdByRole?: string
  waitingId?: string
}
export type WaitingEntry = { id: string; workOrder: string; residentId?: string; name: string; empNo: string; currentUnit: string; hireDate: string; requestType: string; action: "Pending" | "Planned" | "Done" | "Rejected by resident"; score: number; unitPlan: string; unitPlanId?: string; requestRef?: string; requestId?: string; addedAt: string; hospital?: string }
/** A billable utility. `rate` turns consumption into SAR when a statement gives only the reading. Rates are synthetic — Pending KFMC confirmation. */
export type UtilityType = { key: string; label: string; unit: string; rate: number; active: boolean }
export const defaultUtilityTypes = (): UtilityType[] => [
  { key: "electricity", label: "Electricity", unit: "kWh", rate: 0.18, active: true },
  { key: "water", label: "Water", unit: "m³", rate: 6, active: true },
  { key: "sewage", label: "Sewage", unit: "m³", rate: 2, active: true },
  { key: "gas", label: "Gas", unit: "m³", rate: 1.5, active: true },
  { key: "chilled-water", label: "Chilled water (central A/C)", unit: "RTh", rate: 0.25, active: false },
  { key: "internet", label: "Internet / telecom", unit: "month", rate: 0, active: false },
]
/** One charge on a bill: the utility, the consumption read from the meter or statement (optional) and the SAR amount. */
export type BillLine = { type: string; reading?: number; amount: number }
export type UtilityBill = { id: string; unitId: string; residentId: string; month: string; lines: BillLine[]; /** Payment due date (YYYY-MM-DD). */ due?: string; source?: "Seed" | "Manual" | "Import"; addedBy?: string; addedAt?: string; paid?: { at: string; by: string } }
export const billTotal = (b: Pick<UtilityBill, "lines">) => Math.round(b.lines.reduce((n, l) => n + l.amount, 0) * 100) / 100
export const billAmount = (b: Pick<UtilityBill, "lines">, type: string) => b.lines.find((l) => l.type === type)
/** Default due date: the 15th of the month after the billing month. Pending KFMC confirmation. */
export const defaultDue = (month: string) => { const [y, m] = month.split("-").map(Number); const d = new Date(Date.UTC(y, m, 15)); return d.toISOString().slice(0, 10) }
/** Whole days past the due date for an unpaid bill (0 when not overdue). */
export const daysOverdue = (b: Pick<UtilityBill, "due" | "month" | "paid">, today = new Date().toISOString().slice(0, 10)) => {
  if (b.paid) return 0
  const due = b.due || defaultDue(b.month)
  return today > due ? Math.round((Date.parse(today) - Date.parse(due)) / 86400000) : 0
}
export const utilityTypes = (db: Pick<HousingDb, "settings">) => db.settings.utilityTypes || defaultUtilityTypes()

/* ───────────── Maintenance requests (feature F) ───────────── */
export const maintCategories = ["AC", "Plumbing", "Electrical", "Carpentry", "Pest", "Appliance"] as const
export type MaintCategory = (typeof maintCategories)[number]
export type MaintRequest = {
  id: string
  ref: string
  residentId: string
  unitId: string
  category: MaintCategory
  description: string
  slot: string
  photos: Photo[]
  status: "Submitted" | "Assigned" | "Fixed" | "Closed"
  technician?: string
  createdAt: string
  fixedAt?: string
  closedAt?: string
  rating?: number
  feedback?: string
  log: { at: string; by: string; role: string; text: string }[]
}
export const technicians = ["Ramesh Babu · AC", "Anwar Hossain · Plumbing", "Joel Fernandes · Electrical", "Saeed Al-Amri · Carpentry", "Rashid Pest Control", "Manoj Kumar · Appliances"]

/* ───────────── Settings: rules engine, SLA, price list, holidays (features B, C, D) ───────────── */
export type EligibilityRule = { id: string; name: string; categories: string[]; marital: "Any" | "Single" | "Married"; gender: "Any" | "Male" | "Female"; minFamily: number; contracts: string[]; groups: string[]; kinds: UnitKind[]; active: boolean }
export type HousingSettings = {
  rules: EligibilityRule[]
  /** Target working days per stage, keyed by stage key. */
  sla: Record<string, number>
  holidays: { date: string; name: string }[]
  /** SAR per item: [damaged, missing]. */
  prices: Record<string, [number, number]>
  keyPrice: number
  /** Utility types billed to residents (electricity, water, sewage, gas …). */
  utilityTypes?: UtilityType[]
}
export type HousingAudit = { id: string; at: string; by: string; role: string; entity: "request" | "unit" | "resident" | "movement" | "maintenance" | "settings" | "document" | "inspection" | "waiting" | "master"; entityId: string; ref: string; action: string; from?: string; to?: string; comment?: string }

export type HousingDb = {
  groups: HousingGroup[]
  units: Unit[]
  residents: Resident[]
  movements: Movement[]
  requests: HousingRequest[]
  waiting: WaitingEntry[]
  notices: Notice[]
  seq: number
  bills: UtilityBill[]
  inspections: Inspection[]
  docs: ResidentDoc[]
  maintenance: MaintRequest[]
  settings: HousingSettings
  audit: HousingAudit[]
  /** Completed make-ready cycles: turnaround report. */
  turnarounds: { unitId: string; ref: string; reason: string; started: string; done: string }[]
}

/** Copied to these offices when the Chairperson, Housing Administration approves an assignment (8.15 / relocation form). */
export const ccList = ["Chairperson, Housing Operation Department", "Recruitment Office", "Supervisor, Housing Operation", "Housing Coordinator", "Housing Data Center"]
/** Housing Terms and Conditions Pledge (8.10) — all 13 clauses, with the Arabic of the paper form. */
export const housingTerms = [
  "I have seen the housing terms and conditions, evacuation and the violation schedule, and I pledge to preserve the housing unit and its content.",
  "KFMC is entitled to verify the information provided by the resident, and that all persons residing with the resident in the unit are listed on their family card or iqama.",
  "Residents are not entitled to rent the unit internally or to assign it to others in any case.",
  "The resident has no first-degree relatives holding KFMC housing units and will report any new case.",
  "No permanent or temporary changes or additions to the unit, inside or outside, without prior written approval from the Housing Department.",
  "The resident pays electricity and water bills and will not be cleared until the agreed payment is made.",
  "The resident keeps up the periodic maintenance of the unit according to the schedule approved by the Operation and Maintenance Administration.",
  "The resident evacuates the unit when KFMC needs it and requests it.",
  "KFMC may withdraw the unit if it is proven to be used for other purposes.",
  "The resident hands over the unit within 14 days of the last day of employment.",
  "If the unit is not evacuated within that period, the competent KFMC authorities may enter the unit, inventory the resident's property and store it at the resident's expense without their approval.",
  "The unit is handed over at the end of service in a clean condition with the furniture arranged according to the unit's design.",
  "On evacuation, the resident bears all cleaning, repair and maintenance costs resulting from misuse, or any damage to the roof insulation from installing a satellite dish.",
]
export const housingTermsAr = [
  "اطلعت على شروط وأحكام السكن والإخلاء وجدول المخالفات وأتعهد بالمحافظة على الوحدة السكنية ومحتوياتها.",
  "يحق للمدينة التحقق من المعلومات المقدمة من الساكن وأن جميع المقيمين معه في الوحدة مدرجون في كرت العائلة أو الإقامة.",
  "لا يحق للساكن تأجير الوحدة داخلياً أو التنازل عنها للغير بأي حال.",
  "لا يوجد للساكن أقارب من الدرجة الأولى يشغلون وحدات سكنية بالمدينة وسيبلغ عن أي حالة جديدة.",
  "لا يجوز إجراء أي تغييرات أو إضافات دائمة أو مؤقتة على الوحدة من الداخل أو الخارج دون موافقة خطية مسبقة من إدارة الإسكان.",
  "يدفع الساكن فواتير الكهرباء والمياه ولا يتم إخلاء طرفه حتى يتم السداد المتفق عليه.",
  "يلتزم الساكن بالصيانة الدورية للوحدة وفق الجدول المعتمد من إدارة التشغيل والصيانة.",
  "يلتزم الساكن بإخلاء الوحدة عند حاجة المدينة لها وطلبها.",
  "يحق للمدينة سحب الوحدة إذا ثبت استخدامها لأغراض أخرى.",
  "يسلم الساكن الوحدة خلال 14 يوماً من آخر يوم عمل.",
  "إذا لم يتم إخلاء الوحدة خلال هذه المدة يحق للجهات المختصة بالمدينة دخول الوحدة وجرد ممتلكات الساكن وتخزينها على حسابه دون موافقته.",
  "تسلم الوحدة عند نهاية الخدمة نظيفة والأثاث مرتب وفق تصميم الوحدة.",
  "يتحمل الساكن عند الإخلاء جميع تكاليف التنظيف والإصلاح والصيانة الناتجة عن سوء الاستخدام أو أي ضرر بعزل السطح بسبب تركيب الأطباق الفضائية.",
]
export const relocationReasons = [
  "Distance between the unit and entertainment facilities",
  "The need for a ground floor unit",
  "The need for a higher floor unit",
  "Not bonding with the neighbour",
  "Share with specific partner",
]
export const otherReasons = "Other reasons"
export const floorName = (n: number) => (n === 0 ? "Ground" : `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`)

/** The workflow of section 2 of the brief: 8 stages for accommodation / relocation, 4 for evacuation. */
export const stagesFor = (kind: RequestKind): Stage[] =>
  kind === "Evacuation"
    ? [
        { key: "evac-submit", label: "Evacuation request submitted", form: "Form 8.3", formAr: "نموذج 8.3", roles: [R_RESIDENT, R_COORD] },
        { key: "evac-inspection", label: "Maintenance inspection", form: "Form 8.3 · Maintenance", formAr: "نموذج 8.3 · الصيانة", roles: [R_MAINT] },
        { key: "evac-clearance", label: "Housing clearance", form: "Form 8.3 · Housing", formAr: "نموذج 8.3 · الإسكان", roles: [R_SUP], approver: true },
        { key: "evac-endorse", label: "Endorsement & keys", form: "Form 8.3 · Endorsement", formAr: "نموذج 8.3 · الإقرار", roles: [R_RESIDENT, R_COORD] },
      ]
    : [
        { key: "submit", label: "Request submitted", form: "Form 8.5", formAr: "نموذج 8.5", roles: [R_RESIDENT, R_COORD] },
        { key: "supervisor", label: "Supervisor recommendation", form: "Form 8.5 · Supervisor", formAr: "نموذج 8.5 · المشرف", roles: [R_SUP], approver: true },
        { key: "planning", label: "Planning recommendation", form: "Form 8.5 · Planning", formAr: "نموذج 8.5 · التخطيط", roles: [R_PLAN], approver: true },
        { key: "hprr", label: "HPRR approval", form: "Form 8.5 · Approval", formAr: "نموذج 8.5 · الاعتماد", roles: [R_HPRR], approver: true },
        { key: "assign", label: kind === "Relocation" ? "Relocation assignment" : "Unit assignment", form: kind === "Relocation" ? "Relocation Accommodation Form" : "Form 8.15", formAr: kind === "Relocation" ? "نموذج تسكين الانتقال" : "نموذج 8.15", roles: [R_COORD] },
        { key: "final", label: "Final approval", form: kind === "Relocation" ? "Relocation Accommodation Form · Approved by" : "Form 8.15 · Approved by", formAr: "نموذج 8.15 · الاعتماد", roles: [R_ADMIN], approver: true },
        { key: "makeready", label: "Make-ready", form: "Make-ready checklist", formAr: "قائمة تجهيز الوحدة", roles: [R_MAINT] },
        { key: "handover", label: "Unit handover", form: "Forms 8.10 & 8.6 · check-in", formAr: "نموذجا 8.10 و 8.6 · فحص الاستلام", roles: [R_RESIDENT, R_COORD, R_SUP] },
      ]

/** Who must act now. Handover has two parts: the resident (or coordinator) first, then the Housing Supervisor countersigns. */
export function currentSigners(q: HousingRequest): string[] {
  if (q.status !== "In progress") return []
  if (q.stage === 0) return [R_RESIDENT, R_COORD]
  if (q.kind !== "Evacuation" && q.stage === 7) return q.handover?.residentSign ? [R_SUP] : [R_RESIDENT, R_COORD]
  return stagesFor(q.kind)[q.stage]?.roles || []
}
/** Whether this role (and, for residents, this person) acts on the request now. */
export const actsOn = (q: HousingRequest, role: string, residentId?: string) => currentSigners(q).includes(role) && (role !== R_RESIDENT || q.residentId === residentId)

/* ───────────── Defaults (samples — Pending KFMC confirmation) ───────────── */
export const defaultSettings = (): HousingSettings => ({
  rules: [
    { id: "r1", name: "Consultants with family", categories: ["Consultant"], marital: "Married", gender: "Any", minFamily: 0, contracts: [], groups: [], kinds: ["Villa", "Family flat"], active: true },
    { id: "r2", name: "Married staff", categories: [], marital: "Married", gender: "Any", minFamily: 0, contracts: [], groups: [], kinds: ["Family flat"], active: true },
    { id: "r3", name: "Single female staff", categories: [], marital: "Single", gender: "Female", minFamily: 0, contracts: [], groups: [], kinds: ["Single room", "Bed space"], active: true },
    { id: "r4", name: "Single male staff", categories: [], marital: "Single", gender: "Male", minFamily: 0, contracts: [], groups: [], kinds: ["Bed space"], active: true },
    { id: "r5", name: "Single consultants", categories: ["Consultant"], marital: "Single", gender: "Any", minFamily: 0, contracts: [], groups: [], kinds: ["Single room", "Bed space"], active: true },
  ],
  sla: { supervisor: 2, planning: 3, hprr: 2, assign: 2, final: 2, makeready: 3, handover: 3, submit: 3, "evac-inspection": 2, "evac-clearance": 2, "evac-endorse": 3, "evac-submit": 3 },
  holidays: [
    { date: "2026-02-22", name: "Founding Day" },
    { date: "2026-03-19", name: "Eid al-Fitr" },
    { date: "2026-03-22", name: "Eid al-Fitr" },
    { date: "2026-03-23", name: "Eid al-Fitr" },
    { date: "2026-05-26", name: "Eid al-Adha" },
    { date: "2026-05-27", name: "Eid al-Adha" },
    { date: "2026-05-28", name: "Eid al-Adha" },
    { date: "2026-09-23", name: "Saudi National Day" },
    { date: "2027-02-22", name: "Founding Day" },
  ],
  prices: {
    "Bed & mattress": [250, 900], Wardrobe: [200, 1200], "AC unit": [350, 2200], Curtains: [80, 250], "Door & lock": [150, 450], "Lights & sockets": [60, 120],
    "Taps & shower": [120, 300], WC: [200, 800], "Water heater": [250, 900], "Mirror & cabinet": [80, 250],
    Cooker: [200, 1500], Fridge: [250, 1800], "Sink & taps": [120, 350], Cabinets: [150, 600], "Washing machine": [250, 1600],
    "Sofa set": [300, 2500], "Walls & paint": [300, 300], "Gate & lock": [150, 500], "Outdoor lights": [60, 150],
  },
  keyPrice: 50,
  utilityTypes: defaultUtilityTypes(),
})

/* ───────────── Seed ───────────── */
let rngState = 26
const rnd = () => {
  rngState = (rngState * 1103515245 + 12345) % 2147483648
  return rngState / 2147483648
}
const pick = <T,>(list: T[]) => list[Math.floor(rnd() * list.length)]
const firstF = ["Maria", "Grace", "Anju", "Joy", "Putri", "Sinta", "Fatima", "Rina", "Liza", "Aisha", "Divya", "Merin", "Asha", "Noor", "Sara", "Hana", "Rania", "Mona", "Leah", "Bianca", "Nisha", "Reshma", "Dewi", "Ayu"]
const firstM = ["Ahmed", "Mohammed", "Omar", "Rahul", "Joseph", "Arif", "Khalid", "Yusuf", "Tariq", "Samir", "Ravi", "Hassan", "Bilal", "Faisal", "Kareem", "Adel"]
const last = ["Santos", "Reyes", "Thomas", "Joseph", "Kurian", "Pratiwi", "Hidayat", "Mahmoud", "Hassan", "Al-Otaibi", "Al-Shammari", "Khan", "Siddiqui", "Varghese", "Nair", "Cruz", "Mendoza", "Wijaya", "Abdelrahman", "Saleh", "Haddad", "Mathew"]
const nations = ["Filipino", "Indian", "Indonesian", "Egyptian", "Saudi", "Pakistani", "Jordanian", "Sudanese"]
const positions = ["Nurse", "Nursing Specialist", "Staff Nurse", "Resident Doctor", "Pharmacist", "Lab Technician", "Radiology Technician", "Physiotherapist", "Dental Assistant", "Consultant", "Midwife"]
const depts = ["ER", "ICU", "NICU", "OR", "MW", "FW", "OPD", "Laboratory", "Radiology", "Pharmacy", "Quality", "Dialysis"]

export const groups: HousingGroup[] = [
  { id: "G01", code: "Group 1", hospital: "KFMC Main Campus · Villas", hospitalAr: "المدينة الطبية · الفلل", kind: "Families" },
  { id: "G26", code: "Group 26", hospital: "Rimah Hospital", hospitalAr: "مستشفى رماح", kind: "Staff" },
  { id: "G28", code: "Group 28", hospital: "Al-Ghat Hospital", hospitalAr: "مستشفى الغاط", kind: "Staff" },
  { id: "G30", code: "Group 30", hospital: "King Khalid Hospital, Majmaah", hospitalAr: "مستشفى الملك خالد بالمجمعة", kind: "Families" },
  { id: "G32", code: "Group 32", hospital: "Tumair General Hospital", hospitalAr: "مستشفى تمير العام", kind: "Staff" },
  { id: "G34", code: "Group 34", hospital: "Hotat Sudair Hospital", hospitalAr: "مستشفى حوطة سدير", kind: "Staff" },
  { id: "G36", code: "Group 36", hospital: "Artawiya Hospital", hospitalAr: "مستشفى الأرطاوية", kind: "Staff" },
  { id: "G38F", code: "Group 38", hospital: "Zulfi Hospital · Families", hospitalAr: "مستشفى الزلفي · عوائل", kind: "Families" },
  { id: "G38S", code: "Group 38", hospital: "Zulfi Hospital · Single Female", hospitalAr: "مستشفى الزلفي · عازبات", kind: "Single Female" },
]
/** [group, building, units, beds per apartment, type, occupied, guest, offices] — from the daily reports. */
const layout: [string, string, number, number, string, number, number, number][] = [
  ["G01", "Villas", 90, 1, "Villa", 64, 0, 0],
  ["G26", "26-A", 6, 1, "Offices", 0, 0, 6],
  ["G26", "26-B", 57, 6, "Staff", 24, 0, 3],
  ["G26", "26-C", 21, 6, "Staff", 10, 0, 4],
  ["G28", "G28", 72, 4, "Staff", 14, 0, 0],
  ...(["A", "B", "C", "D", "E", "F", "G", "H", "L", "M", "N"].map((b, i) => ["G30", b, [37, 9, 9, 11, 9, 10, 9, 54, 24, 54, 16][i], 1, "Flat", [12, 3, 3, 4, 3, 3, 3, 18, 8, 17, 5][i], 0, 0] as [string, string, number, number, string, number, number, number])),
  ["G32", "G32", 54, 3, "Staff", 18, 5, 1],
  ["G34", "G-34", 62, 2, "Staff", 21, 0, 0],
  ["G36", "G-36", 49, 3, "Staff", 8, 6, 1],
  ["G38F", "G38-A", 12, 1, "Flat", 1, 0, 0],
  ["G38F", "G38-B", 12, 1, "Flat", 1, 0, 0],
  ["G38F", "G38-C", 12, 1, "Flat", 0, 0, 0],
  ["G38S", "38-A", 60, 2, "Room", 16, 0, 0],
  ["G38S", "38-B", 60, 2, "Room", 16, 0, 0],
  ["G38S", "38-C", 60, 2, "Studio", 16, 0, 0],
]

const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10)
/** Full unit name — the group is mandatory because building letters repeat across groups (fix #4). */
export const unitName = (db: Pick<HousingDb, "units" | "groups">, id?: string) => {
  const u = db.units.find((x) => x.id === id)
  if (!u) return "—"
  const g = db.groups.find((x) => x.id === u.group)
  return `${g?.code || u.group} · ${u.building} · ${u.unit}`
}

export function seedHousing(): HousingDb {
  rngState = 26
  const units: Unit[] = []
  const residents: Resident[] = []
  let empNo = 51600000
  const person = (female: boolean, family = false): Resident => {
    const name = `${pick(female ? firstF : firstM)} ${pick(last)}`
    const id = `R${residents.length + 1}`
    const r: Resident = {
      id,
      kfmcId: String((empNo += 7)),
      name,
      position: pick(positions),
      department: pick(depts),
      nationality: pick(nations),
      gender: female ? "Female" : "Male",
      marital: family ? "Married" : "Single",
      mobile: `05${Math.floor(10000000 + rnd() * 89999999)}`,
      email: `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.kfmc`,
      arrival: iso(Math.floor(30 + rnd() * 2400)),
      contract: pick(["MOH direct", "Operation contract", "Locum"]),
      family: family ? 2 + Math.floor(rnd() * 4) : undefined,
    }
    residents.push(r)
    return r
  }
  layout.forEach(([group, building, count, beds, type, occupied, guest, offices]) => {
    const g = groups.find((x) => x.id === group)!
    const made: Unit[] = []
    const perFloor = type === "Room" || type === "Studio" ? 10 : 4
    for (let i = 0; i < count; i++) {
      const apt = Math.floor(i / beds)
      const floor = type === "Villa" ? 0 : beds > 1 ? Math.floor(apt / 4) : Math.floor(i / perFloor)
      const label = type === "Villa" ? `V-${String(i + 1).padStart(2, "0")}` : beds > 1 ? `${floor + 1}${String((apt % 4) + 1).padStart(2, "0")}-${"ABCDEF"[i % beds]}` : `${String(i + 1).padStart(3, "0")}`
      const kind = type === "Staff" ? "Bed space" : type === "Offices" ? "Office" : type
      const rooms = kind === "Bed space" ? Math.ceil(beds / 2) : kind === "Villa" ? 4 + Math.floor(rnd() * 2) : kind === "Flat" ? 1 + Math.floor(rnd() * 3) : 1
      made.push({ id: `${group}-${building}-${label}`, group, building, unit: label, floor: type === "Villa" ? "Ground + 1st" : floorName(floor), rooms, capacity: beds, status: "Vacant", use: "Staff", type: kind, furnished: rnd() > 0.15 })
    }
    // Offices are recorded as OCCUPIED in the reports; guest units as VACANT.
    made.slice(0, offices).forEach((u) => ((u.status = "Occupied"), (u.use = "Offices")))
    made.slice(offices, offices + guest).forEach((u) => (u.use = "Guest Unit"))
    const free = made.slice(offices + guest)
    const chosen = new Set<number>()
    while (chosen.size < Math.min(occupied, free.length)) chosen.add(Math.floor(rnd() * free.length))
    free.forEach((u, i) => {
      if (chosen.has(i)) {
        const r = person(g.kind === "Single Female" || rnd() < 0.7, g.kind === "Families")
        u.status = "Occupied"
        u.residentId = r.id
        r.unitId = u.id
      } else if (rnd() < 0.035) u.status = "Under maintenance"
    })
    units.push(...made)
  })
  // A few special-purpose units seen in the reports' status list.
  const g26 = units.filter((u) => u.group === "G26" && u.status === "Vacant")
  if (g26[0]) g26[0].use = "Isolation"
  if (g26[1]) g26[1].use = "Emergency"
  if (g26[2]) g26[2].use = "Housekeeping"

  // The demo resident account.
  const lina = residents.find((r) => r.gender === "Female" && units.find((u) => u.id === r.unitId && u.group === "G34" && u.floor !== "Ground"))!
  lina.name = "Lina Haddad"
  lina.nationality = "Jordanian"
  lina.position = "Pharmacist"
  lina.department = "Pharmacy"
  lina.email = "lina.haddad@example.kfmc"
  const name = (id?: string) => unitName({ units, groups }, id)

  const occupiedRes = residents.filter((r) => r.unitId && r.id !== lina.id)
  const movements: Movement[] = occupiedRes.filter((_, i) => i % 8 === 1).slice(0, 26).map((r, i) => {
    const fromId = i % 5 === 3 ? units.find((u) => u.group === units.find((x) => x.id === r.unitId)?.group && u.status === "Vacant" && u.use === "Staff")?.id : undefined
    return { id: `M${i + 1}`, residentId: r.id, from: name(fromId), fromUnitId: fromId, to: name(r.unitId), toUnitId: r.unitId, type: (i % 5 === 3 ? "Relocation" : i % 3 === 0 ? "New arrival" : "Live-In") as MovementType, date: iso(Math.floor(i * 3.4) + 1) }
  })
  // Departed residents (no unit).
  for (let i = 0; i < 4; i++) {
    const r = person(true)
    const fromId = units.find((u) => u.group === ["G26", "G34", "G32", "G30"][i] && u.status === "Vacant" && u.use === "Staff")?.id
    movements.push({ id: `M${movements.length + 1}`, residentId: r.id, from: name(fromId), fromUnitId: fromId, to: "—", type: i === 2 ? "Live-Out" : "Exit", date: iso(5 + i * 9) })
  }
  movements.sort((a, b) => a.date.localeCompare(b.date))
  movements.forEach((m, i) => {
    m.refNo = String(i + 1).padStart(3, "0")
    m.workOrder = String(18700000 + Math.floor(rnd() * 400000))
    m.pe = i % 6 === 2 ? String(57000 + Math.floor(rnd() * 900)) : ""
    m.status = i === movements.length - 2 ? "Pending" : i === 4 ? "CAN" : "COMP"
    if (m.status === "COMP" && i < movements.length - 6) m.sentToHR = m.date
  })
  movements.reverse()

  const vacantIn = (group: string, n = 0) => units.filter((u) => u.group === group && u.status === "Vacant" && u.use === "Staff")[n]
  const at = (h: number) => new Date(Date.now() - h * 3600000).toISOString()
  const log = (stage: number, label: string, by: string, role: string, h: number, decision: string, note?: string): StepLog => ({ stage, label, by, role, at: at(h), decision, note })
  const newcomer = person(true)
  const newcomer2 = person(false)
  const leaver = occupiedRes[8]
  const leaver2 = occupiedRes[15]
  const mover = occupiedRes[3]
  const mover2 = occupiedRes[20]
  const planned = vacantIn("G34", 2)
  const reserved = vacantIn("G30", 1)
  if (planned) ((planned.status = "Reserved"), (planned.heldFrom = "Vacant"))
  if (reserved) ((reserved.status = "Reserved"), (reserved.heldFrom = "Vacant"))
  const S = "Mansour Al-Ghamdi", P = "Bandar Al-Rashid", H = "Dr. Mona Al-Saud", C = "Hessa Al-Dossary", A = "Abdulrahman Al-Shehri", M = "Yasser Al-Harthi"
  const requests: HousingRequest[] = [
    { id: "q1", ref: "HR-2026-0412", kind: "Relocation", residentId: lina.id, workingHours: "Shifts", currentUnit: name(lina.unitId), currentUnitId: lina.unitId, requiredGroup: "G34", requiredUnit: "Ground floor, same group", acceptOther: true, reasons: ["The need for a ground floor unit"], otherReason: "", status: "In progress", stage: 1, log: [log(0, "Request submitted", "Lina Haddad", R_RESIDENT, 20, "Submitted")], createdAt: at(20), createdBy: "Lina Haddad", createdByRole: R_RESIDENT },
    { id: "q2", ref: "HR-2026-0409", kind: "Accommodation", residentId: newcomer.id, workingHours: "Shifts", currentUnit: "Outside housing", requiredGroup: "G34", requiredKind: "Bed space", requiredUnit: "Any vacant bed space · Group 34", acceptOther: true, reasons: [otherReasons], otherReason: "New arrival — nursing recruitment batch Oct 2026", status: "In progress", stage: 2, log: [log(0, "Request submitted", C, R_COORD, 52, "Submitted on behalf of new arrival"), log(1, "Supervisor recommendation", S, R_SUP, 30, "Recommended", "Resident can be accommodated")], createdAt: at(52), createdBy: C, createdByRole: R_COORD },
    { id: "q3", ref: "HR-2026-0401", kind: "Relocation", residentId: mover.id, workingHours: "Day shifts only", currentUnit: name(mover.unitId), currentUnitId: mover.unitId, requiredGroup: "G34", requiredUnit: "Share with specific partner", acceptOther: false, reasons: ["Share with specific partner", "Not bonding with the neighbour"], otherReason: "", planDecision: "Relocate", planUnitId: planned?.id, status: "In progress", stage: 3, log: [log(0, "Request submitted", mover.name, R_RESIDENT, 120, "Submitted"), log(1, "Supervisor recommendation", S, R_SUP, 96, "Recommended", "Resident can be relocated"), log(2, "Planning recommendation", P, R_PLAN, 70, "Relocate", `Unit ${name(planned?.id)}`)], createdAt: at(120), createdBy: mover.name, createdByRole: R_RESIDENT },
    { id: "q4", ref: "HR-2026-0396", kind: "Accommodation", residentId: newcomer2.id, workingHours: "On-call", currentUnit: "Outside housing", requiredGroup: "G30", requiredKind: "Family flat", requiredUnit: "Family flat · Group 30", statedMarital: "Married", statedFamily: 4, acceptOther: true, reasons: [otherReasons], otherReason: "Married — family of 4", planDecision: "Accommodate", planUnitId: reserved?.id, status: "In progress", stage: 4, log: [log(0, "Request submitted", C, R_COORD, 200, "Submitted"), log(1, "Supervisor recommendation", S, R_SUP, 170, "Recommended", "Resident can be accommodated"), log(2, "Planning recommendation", P, R_PLAN, 150, "Accommodate", `Unit ${name(reserved?.id)}`), log(3, "HPRR approval", H, R_HPRR, 30, "Approved")], createdAt: at(200), createdBy: C, createdByRole: R_COORD },
    { id: "q5", ref: "HR-2026-0405", kind: "Evacuation", residentId: leaver.id, currentUnit: name(leaver.unitId), currentUnitId: leaver.unitId, lastWorkingDay: iso(17), flightDate: iso(3), maximo: "18902231", status: "In progress", stage: 1, log: [log(0, "Evacuation request submitted", leaver.name, R_RESIDENT, 90, "Submitted")], createdAt: at(90), createdBy: leaver.name, createdByRole: R_RESIDENT },
    { id: "q6", ref: "HR-2026-0398", kind: "Evacuation", residentId: leaver2.id, currentUnit: name(leaver2.unitId), currentUnitId: leaver2.unitId, lastWorkingDay: iso(4), flightDate: iso(-6), maximo: "18877104", maintenance: ["Bathroom · Taps & shower — damaged", "Bedroom · AC unit — damaged"], missing: ["1 × key"], damageValue: 520, status: "In progress", stage: 3, exitType: "Exit", log: [log(0, "Evacuation request submitted", leaver2.name, R_RESIDENT, 140, "Submitted"), log(1, "Maintenance inspection", M, R_MAINT, 60, "Inspected", "2 maintenance · 1 missing · SAR 520"), log(2, "Housing clearance", S, R_SUP, 30, "Cleared")], createdAt: at(140), createdBy: leaver2.name, createdByRole: R_RESIDENT },
    { id: "q7", ref: "HR-2026-0388", kind: "Relocation", residentId: mover2.id, workingHours: "Shifts", currentUnit: name(mover2.unitId), currentUnitId: mover2.unitId, requiredUnit: "Higher floor", acceptOther: true, reasons: ["The need for a higher floor unit"], planDecision: "Not available – waiting list", status: "Waiting list", stage: 3, log: [log(0, "Request submitted", mover2.name, R_RESIDENT, 400, "Submitted"), log(1, "Supervisor recommendation", S, R_SUP, 380, "Recommended", "Resident can be relocated"), log(2, "Planning recommendation", P, R_PLAN, 360, "Not available – waiting list", "No higher-floor vacancy in the group"), log(3, "HPRR approval", H, R_HPRR, 340, "Approved")], createdAt: at(400), createdBy: mover2.name, createdByRole: R_RESIDENT },
  ]
  const label = (id?: string) => name(id)
  const waiting: WaitingEntry[] = [
    { id: "w1", workOrder: "18810457", residentId: mover2.id, name: mover2.name, empNo: mover2.kfmcId, currentUnit: label(mover2.unitId), hireDate: mover2.arrival, requestType: "Upper floor in same group", action: "Pending", score: 12, unitPlan: "", requestRef: "HR-2026-0388", requestId: "q7", addedAt: iso(14) },
    ...[
      ["17389049", "Request for inside villa", 9, "Pending", ""],
      ["13489577", "Outside to inside request", 11, "Pending", ""],
      ["16400667", "Upper floor to ground floor", 14, "Pending", ""],
      ["14589504", "Family flat request", 15, "Pending", ""],
      ["12476430", "From Group 26 to Group 34", 8, "Done", "Group 34 · G-34 · 108-B"],
      ["12046145", "Live-in", 4, "Rejected by resident", "Group 26 · 26-B · 203-B"],
    ].map(([wo, type, score, action, plan], i): WaitingEntry => {
      const r = occupiedRes[30 + i * 7]
      return { id: `w${i + 2}`, workOrder: String(wo), residentId: r.id, name: r.name, empNo: r.kfmcId, currentUnit: label(r.unitId), hireDate: r.arrival, requestType: String(type), action: action as WaitingEntry["action"], score: Number(score), unitPlan: String(plan), addedAt: iso(20 + i * 11) }
    }),
  ]
  const db: HousingDb = { groups, units, residents, movements, requests, waiting, notices: [], seq: 412, bills: [], inspections: [], docs: [], maintenance: [], settings: defaultSettings(), audit: [], turnarounds: [] }
  db.bills = seedBills(db)

  /* ── Additions for the full workflow (no change to the records above) ── */
  const findVacant = (group: string, test: (u: Unit) => boolean, n = 0) => units.filter((u) => u.group === group && u.status === "Vacant" && u.use === "Staff" && test(u))[n]
  const daysAgo = (d: number) => new Date(Date.now() - d * 86400000).toISOString()
  // Status-since dates for days vacant / days in make-ready.
  units.forEach((u, i) => (u.since = u.status === "Occupied" ? residents.find((r) => r.id === u.residentId)?.arrival || iso(200) : iso(5 + ((i * 37) % 160))))
  // Ready units (made ready, waiting to be allocated) and turnover make-ready in progress.
  ;["G34", "G32", "G26", "G30", "G38S"].forEach((g, i) => {
    const u = findVacant(g, () => true, 4 + i)
    if (u) ((u.status = "Ready"), (u.since = iso(2 + i)))
  })
  const turnover = [findVacant("G26", () => true, 9), findVacant("G38S", () => true, 12)]
  turnover.forEach((u, i) => {
    if (!u) return
    u.status = "Make-ready"
    u.since = iso(1 + i * 3)
    u.makeReady = { id: `mr-${u.id}`, ref: `MR-2026-${String(80 + i).padStart(4, "0")}`, reason: "Turnover", started: daysAgo(1 + i * 3) }
  })
  const pending = [findVacant("G28", () => true, 3), findVacant("G36", () => true, 5)]
  pending.forEach((u, i) => u && ((u.status = "Vacant – pending check-out"), (u.since = iso(1 + i)), (u.lastResidentId = movements.filter((m) => m.type === "Exit")[i]?.residentId)))

  // Three more accommodation requests so every stage of the workflow has a live example.
  const n3 = person(true)
  const n4 = person(false, true)
  const n5 = person(true)
  n4.name = "Omar Siddiqui"
  n4.position = "Consultant"
  n4.family = 3
  const finalUnit = findVacant("G38S", () => true, 2)
  const mrUnit = findVacant("G30", (u) => u.rooms >= 2, 3)
  const readyUnit = findVacant("G34", () => true, 8)
  if (finalUnit) ((finalUnit.status = "Reserved"), (finalUnit.heldFrom = "Vacant"))
  if (readyUnit) ((readyUnit.status = "Ready"), (readyUnit.furnished = false))
  const assign = (unitId: string | undefined, ref: string, process: "New Arrival" | "Live In", family: number) => ({ reference: ref.replace("HR", "ACC"), workOrder: String(18920000 + family * 17), housingType: "Inside" as const, processType: process, unitId: unitId!, arrivalDate: iso(-3), arrivalTime: "10:00", contractType: "MOH direct", familyMembers: family, domestic: "None" as const, emergencyName: "Family contact", emergencyMobile: "0550000000" })
  const chain = (h0: number, who: string, whoRole: string, plan: PlanDecision, uid?: string) => [
    log(0, "Request submitted", who, whoRole, h0, "Submitted"),
    log(1, "Supervisor recommendation", S, R_SUP, h0 - 20, "Recommended"),
    log(2, "Planning recommendation", P, R_PLAN, h0 - 40, plan, `Unit ${name(uid)}`),
    log(3, "HPRR approval", H, R_HPRR, h0 - 60, "Approved"),
    log(4, "Unit assignment", C, R_COORD, h0 - 80, "Unit assigned"),
  ]
  requests.push(
    { id: "q8", ref: "HR-2026-0384", kind: "Accommodation", residentId: n3.id, workingHours: "Shifts", currentUnit: "Outside housing", requiredGroup: "G38S", requiredKind: "Single room", requiredUnit: "Single room · Group 38", acceptOther: true, reasons: [otherReasons], otherReason: "New arrival — nursing", planDecision: "Accommodate", planUnitId: finalUnit?.id, assignment: assign(finalUnit?.id, "HR-2026-0384", "New Arrival", 1), status: "In progress", stage: 5, log: chain(160, C, R_COORD, "Accommodate", finalUnit?.id), createdAt: at(160), createdBy: C, createdByRole: R_COORD },
    { id: "q9", ref: "HR-2026-0379", kind: "Accommodation", residentId: n4.id, workingHours: "On-call", currentUnit: "Outside housing", requiredGroup: "G30", requiredKind: "Family flat", requiredUnit: "Family flat · Group 30", statedMarital: "Married", statedFamily: 3, acceptOther: true, reasons: [otherReasons], otherReason: "Married — family of 3", planDecision: "Accommodate", planUnitId: mrUnit?.id, assignment: assign(mrUnit?.id, "HR-2026-0379", "Live In", 3), adminApproval: { by: A, at: at(70), cc: ccList }, status: "In progress", stage: 6, log: [...chain(240, C, R_COORD, "Accommodate", mrUnit?.id), log(5, "Final approval", A, R_ADMIN, 70, "Approved · cc sent")], createdAt: at(240), createdBy: C, createdByRole: R_COORD },
    { id: "q10", ref: "HR-2026-0371", kind: "Accommodation", residentId: n5.id, workingHours: "Shifts", currentUnit: "Outside housing", requiredGroup: "G34", requiredKind: "Bed space", requiredUnit: "Bed space · Group 34", acceptOther: true, reasons: [otherReasons], otherReason: "New arrival — lab", planDecision: "Accommodate", planUnitId: readyUnit?.id, assignment: assign(readyUnit?.id, "HR-2026-0371", "New Arrival", 1), adminApproval: { by: A, at: at(150), cc: ccList }, status: "In progress", stage: 7, log: [...chain(300, C, R_COORD, "Accommodate", readyUnit?.id), log(5, "Final approval", A, R_ADMIN, 150, "Approved · cc sent"), log(6, "Make-ready", M, R_MAINT, 30, "Unit ready", "Checklist complete · 3 photos")], createdAt: at(300), createdBy: C, createdByRole: R_COORD },
  )
  n3.arrival = iso(-3)
  n5.arrival = iso(-1)
  if (mrUnit) {
    mrUnit.status = "Make-ready"
    mrUnit.since = iso(2)
    mrUnit.makeReady = { id: `mr-${mrUnit.id}`, ref: "MR-2026-0091", reason: "Move-in", requestId: "q9", requestRef: "HR-2026-0379", started: at(70) }
  }
  // A request for a family flat at the Supervisor stage, held by an expired iqama (feature G).
  const n6 = person(false, true)
  requests.push({ id: "q11", ref: "HR-2026-0415", kind: "Accommodation", residentId: n6.id, workingHours: "Shifts", currentUnit: "Outside housing", requiredGroup: "G01", requiredKind: "Villa", requiredUnit: "Villa · Group 1", statedMarital: "Married", statedFamily: n6.family, acceptOther: true, reasons: [otherReasons], otherReason: `Married — family of ${n6.family}`, status: "In progress", stage: 1, log: [log(0, "Request submitted", C, R_COORD, 72, "Submitted")], createdAt: at(72), createdBy: C, createdByRole: R_COORD })
  // Kareem Thomas (q4) is single on the resident record but the request says married, family of 4 (fix #6).
  newcomer2.marital = "Single"
  newcomer2.family = undefined

  // Documents (feature G): iqamas for everyone in a request, family papers where needed.
  const doc = (r: Resident, type: DocType, expiryDays: number, i: number): ResidentDoc => ({ id: `D-${r.id}-${type.replace(/\s/g, "")}`, residentId: r.id, type, number: `${type === "Iqama" ? "2" : "F"}${String(4400000 + i * 7919).slice(0, 7)}`, expiry: iso(-expiryDays), fileName: `${type.toLowerCase().replace(/\s/g, "-")}.pdf`, uploadedAt: iso(30), uploadedBy: C })
  const inReq = [...new Set(requests.map((q) => q.residentId))].map((id) => residents.find((r) => r.id === id)!)
  inReq.forEach((r, i) => db.docs.push(doc(r, "Iqama", r.id === lina.id ? 20 : r.id === n6.id ? -12 : 180 + i * 20, i)))
  ;[newcomer2, n4, n6].forEach((r, i) => db.docs.push(doc(r, "Family card", 400, 50 + i), doc(r, "Marriage certificate", 3650, 60 + i)))
  db.docs.push(doc(lina, "Employment contract", 300, 70), doc(lina, "Passport", 900, 71))

  // Check-in baselines (feature B) for the units of the evacuating residents and the demo resident.
  ;[leaver, lina, leaver2].forEach((r, i) => {
    const u = units.find((x) => x.id === r.unitId)
    if (!u) return
    db.inspections.push({ id: `I-in-${r.id}`, unitId: u.id, residentId: r.id, kind: "Check-in", at: daysAgo(300 + i * 40), items: templateFor(u).map(([room, item]) => ({ room, item, condition: item === "Curtains" && i === 0 ? "Fair" : "Good" })), meters: { electricity: String(12400 + i * 811), water: String(340 + i * 57) }, keys: 3, photos: [{ name: "living-room.jpg" }, { name: "kitchen.jpg" }], by: S, residentSign: { by: r.name, role: R_RESIDENT, at: daysAgo(300 + i * 40) }, supervisorSign: { by: S, role: R_SUP, at: daysAgo(300 + i * 40) } })
  })

  // Maintenance requests (feature F).
  const mreq = (i: number, r: Resident, category: MaintCategory, description: string, status: MaintRequest["status"], h: number, extra: Partial<MaintRequest> = {}): MaintRequest => ({ id: `MT${i}`, ref: `MT-2026-${String(230 + i).padStart(4, "0")}`, residentId: r.id, unitId: r.unitId!, category, description, slot: "Morning (8–12)", photos: [{ name: "photo-1.jpg" }], status, createdAt: at(h), log: [{ at: at(h), by: r.name, role: R_RESIDENT, text: "Submitted" }], ...extra })
  db.maintenance = [
    mreq(1, lina, "AC", "Bedroom AC is blowing warm air.", "Fixed", 50, { technician: technicians[0], fixedAt: at(4), log: [{ at: at(50), by: lina.name, role: R_RESIDENT, text: "Submitted" }, { at: at(40), by: M, role: R_MAINT, text: `Assigned to ${technicians[0]}` }, { at: at(4), by: M, role: R_MAINT, text: "Fixed — gas refilled, filter cleaned" }] }),
    mreq(2, lina, "Plumbing", "Kitchen sink drains slowly.", "Closed", 400, { technician: technicians[1], fixedAt: at(380), closedAt: at(370), rating: 5, feedback: "Quick and tidy." }),
    mreq(3, occupiedRes[40], "Electrical", "Bathroom light flickers.", "Submitted", 6),
    mreq(4, occupiedRes[55], "Pest", "Cockroaches in the kitchen.", "Assigned", 30, { technician: technicians[4] }),
    mreq(5, occupiedRes[70], "Appliance", "Washing machine does not spin.", "Submitted", 20),
  ]

  // HR handshake states on rows already sent (feature E).
  db.movements.filter((m) => m.sentToHR).forEach((m, i) => {
    if (i % 4 !== 3) m.hr = { state: "Acknowledged", by: "Nadia Al-Mutairi", at: `${m.sentToHR}T12:00:00.000Z` }
  })
  const queried = db.movements.find((m) => m.sentToHR && !m.hr)
  if (queried) queried.hr = { state: "Queried", by: "Nadia Al-Mutairi", at: daysAgo(1), comment: "Please confirm the date received — it differs from the payroll start date." }

  // Past make-ready cycles for the turnaround report.
  db.turnarounds = Array.from({ length: 14 }, (_, i) => {
    const u = units.filter((x) => x.use === "Staff")[i * 53]
    const start = 6 + i * 9
    return { unitId: u.id, ref: `MR-2026-${String(40 + i).padStart(4, "0")}`, reason: i % 3 ? "Turnover" : "Move-in", started: daysAgo(start), done: daysAgo(start - 1 - (i % 5)) }
  })

  // The audit trail starts from the request histories already on record.
  db.audit = requests.flatMap((q) => q.log.map((l, i) => ({ id: `A-${q.id}-${i}`, at: l.at, by: l.by, role: l.role, entity: "request" as const, entityId: q.id, ref: q.ref, action: `${l.label}: ${l.decision}`, comment: l.note }))).sort((a, b) => b.at.localeCompare(a.at))
  db.notices = [
    { id: "n1", to: R_RESIDENT, residentId: lina.id, text: `Lina Haddad: your iqama expires on ${iso(-20)} — upload the renewed copy (Documents).`, ref: "Documents", at: at(3), key: `doc:D-${lina.id}-Iqama` },
    { id: "n2", to: R_RESIDENT, residentId: lina.id, text: "Lina Haddad: MT-2026-0231 (AC) was fixed — please confirm and rate the work.", ref: "MT-2026-0231", at: at(4) },
  ]
  return db
}

/** Inspection rooms and items per unit kind (feature B). Unfurnished units skip the furniture. */
const FURNITURE = ["Bed & mattress", "Wardrobe", "Curtains", "Cooker", "Fridge", "Washing machine", "Sofa set"]
const ROOM_ITEMS: Record<string, string[]> = {
  Bedroom: ["Bed & mattress", "Wardrobe", "AC unit", "Curtains", "Door & lock", "Lights & sockets"],
  Room: ["Bed & mattress", "Wardrobe", "AC unit", "Curtains", "Door & lock", "Lights & sockets", "Walls & paint"],
  Bathroom: ["Taps & shower", "WC", "Water heater", "Mirror & cabinet"],
  Kitchen: ["Cooker", "Fridge", "Sink & taps", "Cabinets", "Washing machine"],
  Kitchenette: ["Fridge", "Sink & taps", "Cabinets"],
  Living: ["Sofa set", "AC unit", "Curtains", "Lights & sockets", "Walls & paint"],
  Outside: ["Gate & lock", "Outdoor lights"],
}
export function templateFor(u: Unit): [string, string][] {
  const kind = unitKindOf(u)
  const rooms: [string, string][] =
    kind === "Bed space" ? [["Bedroom", "Bedroom"], ["Shared bathroom", "Bathroom"], ["Shared kitchen", "Kitchen"]]
    : kind === "Single room" ? [["Room", "Room"], ["Bathroom", "Bathroom"], ["Kitchenette", "Kitchenette"]]
    : kind === "Villa" ? [["Majlis", "Living"], ["Living room", "Living"], ...Array.from({ length: u.rooms }, (_, i) => [`Bedroom ${i + 1}`, "Bedroom"] as [string, string]), ["Kitchen", "Kitchen"], ["Bathrooms", "Bathroom"], ["Garden & parking", "Outside"]]
    : [["Living room", "Living"], ...Array.from({ length: u.rooms }, (_, i) => [`Bedroom ${i + 1}`, "Bedroom"] as [string, string]), ["Kitchen", "Kitchen"], ["Bathroom", "Bathroom"]]
  return rooms.flatMap(([room, type]) => ROOM_ITEMS[type].filter((item) => u.furnished || !FURNITURE.includes(item)).map((item) => [room, item] as [string, string]))
}

export const housingKey = "kfmc-housing-v4"
export function loadHousing(): HousingDb {
  try {
    const data = JSON.parse(localStorage.getItem(housingKey) || "null")
    if (data?.units && data?.requests && data?.settings) return normalizeMaster(migrateBills(data))
  } catch {
    /* reseed */
  }
  const seeded = normalizeMaster(seedHousing())
  try {
    saveHousing(seeded)
  } catch {
    /* storage unavailable — keep in memory */
  }
  return seeded
}
/** Bills saved before utility types existed had fixed electricity / water fields: turn them into lines. */
function migrateBills(db: HousingDb): HousingDb {
  if (!db.settings.utilityTypes) db.settings = { ...db.settings, utilityTypes: defaultUtilityTypes() }
  db.bills = (db.bills || []).map((b) => {
    if (Array.isArray(b.lines)) return b
    const { electricity = 0, water = 0, ...rest } = b as UtilityBill & { electricity?: number; water?: number }
    return { ...rest, lines: [{ type: "electricity", amount: electricity }, { type: "water", amount: water }], source: "Seed" as const }
  })
  return db
}
export function saveHousing(db: HousingDb) {
  localStorage.setItem(housingKey, JSON.stringify(db))
}
/**
 * Maps the movement-type text found in the hospitals' daily reports to the app's five types.
 * Covers the bilingual values ("وصول جديد - New arrival") and the Arabic-only free text some
 * sheets use (تغير سكن, دخول السكن, خروج من السكن). Returns null for anything unrecognised.
 */
export function mapMovementType(raw: unknown): MovementType | null {
  const t = String(raw ?? "").replace(/\s+/g, " ").trim().toLowerCase()
  if (!t) return null
  const has = (...keys: string[]) => keys.some((k) => t.includes(k.toLowerCase()))
  if (has("خروج نهائي", "final exit") || /\bexit\b/.test(t)) return "Exit"
  if (has("خروج من السكن", "live-out", "live out", "liveout")) return "Live-Out"
  if (has("وصول جديد", "new arrival", "new arrvial")) return "New arrival"
  if (has("انتقال", "تغير سكن", "تغيير سكن", "تغير السكن", "تغيير السكن", "relocation")) return "Relocation"
  if (has("تسكين جديد", "دخول السكن", "دخول سكن", "live-in", "live in", "livein")) return "Live-In"
  return null
}

/** Housing status of a person: housed, waiting for a unit, live-out (left housing) or exited KFMC. */
export type ResidentState = "Housed" | "Awaiting unit" | "Live-out" | "Exited"
export function residentState(db: HousingDb, r: Resident): ResidentState {
  if (r.unitId) return "Housed"
  const last = db.movements.filter((m) => m.residentId === r.id).sort((a, b) => b.date.localeCompare(a.date))[0]
  return last?.type === "Exit" ? "Exited" : last?.type === "Live-Out" ? "Live-out" : "Awaiting unit"
}

/**
 * Why a resident can't start another request of this kind: an Accommodation / Relocation (Form 8.5)
 * still in progress, an active waiting-list entry, or — for evacuation — an open evacuation.
 */
export function openRequestOf(db: HousingDb, residentId: string, kind: RequestKind): HousingRequest | undefined {
  const is85 = kind !== "Evacuation"
  return db.requests.find((q) => q.residentId === residentId && q.status === "In progress" && (q.kind === "Evacuation") !== is85)
}
export function blockingRequest(db: HousingDb, residentId: string, kind: RequestKind): string | null {
  const open = openRequestOf(db, residentId, kind)
  if (open) return `already has ${open.ref} in progress (stage ${open.stage + 1}/${stagesFor(open.kind).length})`
  if (kind !== "Evacuation") {
    const r = db.residents.find((x) => x.id === residentId)
    const w = db.waiting.find((x) => (x.residentId === residentId || (r && x.empNo === r.kfmcId)) && (x.action === "Pending" || x.action === "Planned"))
    if (w) return `already on the waiting list${w.requestRef ? ` (${w.requestRef})` : ""} — ${w.action.toLowerCase()}`
  }
  return null
}

/** Units counted in occupancy: staff housing only (not guest, office or special-purpose units). */
export const isLive = (u: Unit) => u.use === "Staff"
export const nextRegisterRef = (db: HousingDb) => {
  const year = new Date().getFullYear()
  const n = db.movements.filter((m) => m.refNo && m.date.startsWith(String(year))).length + 1
  return String(n).padStart(3, "0")
}

/** Sample utility bills for the last two months (readings and amounts synthetic); about one in eight left unpaid. */
export function seedBills(db: Pick<HousingDb, "units" | "residents">): UtilityBill[] {
  const months = [1, 2].map((m) => { const d = new Date(); d.setMonth(d.getMonth() - m); return d.toISOString().slice(0, 7) })
  const out: UtilityBill[] = []
  db.residents.filter((r) => r.unitId).forEach((r, i) => months.forEach((month, j) => {
    const unpaid = j === 0 && i % 8 === 3
    const kwh = 450 + ((i * 37 + j * 11) % 780)
    const m3 = 4 + ((i * 13 + j * 7) % 7)
    const lines: BillLine[] = [
      { type: "electricity", reading: kwh, amount: Math.round(kwh * 0.18) },
      { type: "water", reading: m3, amount: m3 * 6 },
      { type: "sewage", reading: m3, amount: m3 * 2 },
    ]
    if (i % 3 === 0) lines.push({ type: "gas", reading: 6 + (i % 9), amount: (6 + (i % 9)) * 1.5 })
    out.push({ id: `B-${r.id}-${month}`, unitId: r.unitId!, residentId: r.id, month, lines, due: defaultDue(month), source: "Seed", ...(unpaid ? {} : { paid: { at: `${month}-25T10:00:00Z`, by: "Payroll deduction" } }) })
  }))
  return out
}
export const unpaidBills = (db: HousingDb, residentId: string) => (db.bills || []).filter((b) => b.residentId === residentId && !b.paid)
