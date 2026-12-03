/**
 * Housing Administration data: housing groups per hospital, units, residents,
 * movements, requests (forms 8.3 / 8.5 / 8.6 / 8.10 / 8.15) and the waiting list.
 * Unit counts and statuses mirror the hospitals' daily reports; all people are synthetic.
 */
/** Occupancy status — the daily report's "Unit status" column (OCCUPIED / VACANT), plus the planning states. */
/** Unit lifecycle (brief §7.1): Available → Reserved → Under Preparation → Ready → Occupied → Under Restoration, plus Out of service. */
export type UnitStatus = "Available" | "Reserved" | "Under Preparation" | "Ready" | "Occupied" | "Under Restoration" | "Out of service"
export const unitStatuses: UnitStatus[] = ["Available", "Reserved", "Under Preparation", "Ready", "Occupied", "Under Restoration", "Out of service"]
/** The daily report's VACANT column: every staff unit that is not occupied. */
export const isVacant = (u: Unit) => u.status !== "Occupied"
/** What the unit is used for — the daily report's "Types of Unit" column, kept separate from status. */
export type UnitUse = "Staff" | "Guest Unit" | "Offices" | "Emergency" | "Housekeeping" | "Isolation"
export const unitUses: UnitUse[] = ["Staff", "Guest Unit", "Offices", "Emergency", "Housekeeping", "Isolation"]
export type HousingGroup = { id: string; code: string; hospital: string; hospitalAr: string; kind: "Staff" | "Families" | "Single Female" }
export type Unit = {
  id: string
  group: string
  building: string
  unit: string
  /** "Ground", "1st", "2nd"… — needed for Form 8.5's ground-floor / upper-floor reasons. */
  floor: string
  /** Number of rooms (عدد الغرف). */
  rooms: number
  capacity: number
  status: UnitStatus
  use: UnitUse
  /** Physical kind: bed space in a shared apartment, flat, room, studio, villa or office. */
  type: string
  residentId?: string
  furnished: boolean
  /** Preparation before move-in or restoration after move-out: the tasks that must close first. */
  cycle?: { id: string; kind: "Preparation" | "Restoration"; ref: string; since: string; damage?: string[] }
}
export type Resident = { id: string; kfmcId: string; name: string; position: string; department: string; nationality: string; gender: "Male" | "Female"; marital: "Single" | "Married"; mobile: string; email: string; arrival: string; contract: string; unitId?: string; family?: number }
export type MovementType = "New arrival" | "Live-In" | "Relocation" | "Live-Out" | "Exit"
export type RegisterStatus = "COMP" | "Pending" | "CAN" | "Cannot accommodate"
/** One line of the Arrival & Relocation register. */
export type Movement = {
  id: string
  residentId: string
  from: string
  to: string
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
}
export type Notice = { id: string; to: string; text: string; ref?: string; at: string; read?: boolean }
export type RequestKind = "Accommodation" | "Relocation" | "Evacuation"
export type Stage = { label: string; form: string; roles: string[] }
export type StepLog = { stage: number; label: string; by: string; role: string; at: string; decision: string; note?: string }
export type HousingRequest = {
  id: string
  ref: string
  kind: RequestKind
  residentId: string
  /** Form 8.5 */
  workingHours?: "Shifts" | "Day shifts only" | "On-call"
  currentUnit?: string
  requiredUnit?: string
  /** Fix #11: structured choice — required housing group and, optionally, a specific vacant unit. */
  requiredGroup?: string
  requiredUnitId?: string
  /** Fix #10: the unit the resident is moving out of, captured at submission. */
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
  exitType?: "Exit" | "Live-Out"
  /** Decisions */
  planDecision?: "Relocate / accommodate" | "Delay the request" | "Add to waiting list" | "Apologize to the resident" | "Other"
  planUnitId?: string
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
  /** Chairperson, Housing Administration approval of the assignment and the cc list notified. */
  adminApproval?: { by: string; at: string; cc: string[] }
  /** Date of receiving the unit (signed on the 8.15 / relocation form). */
  receivedDate?: string
  /** Forms 8.10 and 8.6 */
  pledgeSigned?: boolean
  unfurnished?: { noFurniture: boolean; noAppliances: boolean; notes: string }
  /** HR / eligibility verification before the Planning Unit decides (rules Pending KFMC). */
  hrCheck?: { by: string; at: string; decision: "Eligible" | "Not eligible"; note: string }
  status: "In progress" | "Completed" | "Rejected" | "Waiting list" | "Delayed" | "Declined"
  stage: number
  log: StepLog[]
  createdAt: string
  createdBy: string
}
export type WaitingEntry = { id: string; workOrder: string; residentId?: string; name: string; empNo: string; currentUnit: string; hireDate: string; requestType: string; action: "Pending" | "Planned" | "Done" | "Rejected by resident"; score: number; unitPlan: string; requestRef?: string; addedAt: string }
/** Electricity and water bills per unit (8.10 §6: the resident pays and is not cleared until paid). */
export type UtilityBill = { id: string; unitId: string; residentId: string; month: string; electricity: number; water: number; paid?: { at: string; by: string } }
export type HousingDb = { groups: HousingGroup[]; units: Unit[]; residents: Resident[]; movements: Movement[]; requests: HousingRequest[]; waiting: WaitingEntry[]; notices: Notice[]; seq: number; bills?: UtilityBill[] }

/** Copied to these offices when the Chairperson, Housing Administration approves an assignment (8.15 / relocation form). */
export const ccList = ["Chairperson, Housing Operation Department", "Recruitment Office", "Supervisor, Housing Operation", "Housing Coordinator", "Housing Data Center"]
/** Housing Terms and Conditions Pledge (8.10) — all 13 clauses. */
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
export const relocationReasons = [
  "Distance between the unit and entertainment facilities",
  "The need for a ground floor unit",
  "The need for a higher floor unit",
  "Not bonding with the neighbour",
  "Share with specific partner",
]
/** Stage 4 of Form 8.5, titled as on the paper form. */
export const chairApproval = "Planning & Residents Relations approval"
export const otherReasons = "Other reasons"
export const floorName = (n: number) => (n === 0 ? "Ground" : `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`)
export const stagesFor = (kind: RequestKind): Stage[] =>
  kind === "Evacuation"
    ? [
        { label: "Evacuation request submitted", form: "Form 8.3", roles: ["Resident", "Housing Coordinator"] },
        { label: "Maintenance inspection", form: "Form 8.3 · Maintenance", roles: ["Maintenance Supervisor"] },
        { label: "Housing Supervisor clearance", form: "Form 8.3 · Housing", roles: ["Housing Supervisor"] },
        { label: "Resident endorsement & key handover", form: "Form 8.3 · Endorsement", roles: ["Resident", "Housing Coordinator"] },
      ]
    : [
        { label: "Request submitted", form: "Form 8.5", roles: ["Resident", "Housing Coordinator"] },
        { label: "Housing Supervisor recommendation", form: "Form 8.5 · Supervisor", roles: ["Housing Supervisor"] },
        { label: "Planning Unit recommendation", form: "Form 8.5 · Planning", roles: ["Planning Unit Head"] },
        { label: chairApproval, form: "Form 8.5 · Approval", roles: ["Chairperson, Housing Planning and Residents Relations Department"] },
        { label: kind === "Relocation" ? "Relocation assignment" : "Accommodation assignment", form: kind === "Relocation" ? "Relocation Accommodation Form" : "Form 8.15", roles: ["Housing Coordinator"] },
        { label: "Housing Administration approval", form: kind === "Relocation" ? "Relocation Accommodation Form · Approved by" : "Form 8.15 · Approved by", roles: ["Housing Administration Chairperson"] },
        { label: "Resident receives unit", form: "Forms 8.10 & 8.6", roles: ["Resident", "Housing Coordinator"] },
      ]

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
      made.push({ id: `${group}-${building}-${label}`, group, building, unit: label, floor: type === "Villa" ? "Ground + 1st" : floorName(floor), rooms, capacity: beds, status: "Available", use: "Staff", type: kind, furnished: rnd() > 0.15 })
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
      } else if (rnd() < 0.035) u.status = "Out of service"
    })
    units.push(...made)
  })
  // A few special-purpose units seen in the reports' status list.
  const g26 = units.filter((u) => u.group === "G26" && u.status === "Available")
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
  const unitLabel = (id?: string) => {
    const u = units.find((x) => x.id === id)
    return u ? `${u.building} · ${u.unit}` : "—"
  }

  const occupiedRes = residents.filter((r) => r.unitId && r.id !== lina.id)
  const movements: Movement[] = occupiedRes.filter((_, i) => i % 8 === 1).slice(0, 26).map((r, i) => ({
    id: `M${i + 1}`,
    residentId: r.id,
    from: i % 5 === 3 ? unitLabel(units.find((u) => u.group === units.find((x) => x.id === r.unitId)?.group && u.status === "Available" && u.use === "Staff")?.id) : "—",
    to: unitLabel(r.unitId),
    type: (i % 5 === 3 ? "Relocation" : i % 3 === 0 ? "New arrival" : "Live-In") as MovementType,
    date: iso(Math.floor(i * 3.4) + 1),
  }))
  // Departed residents (no unit).
  for (let i = 0; i < 4; i++) {
    const r = person(true)
    movements.push({ id: `M${movements.length + 1}`, residentId: r.id, from: unitLabel(units.find((u) => u.group === ["G26", "G34", "G32", "G30"][i] && u.status === "Available" && u.use === "Staff")?.id), to: "—", type: i === 2 ? "Live-Out" : "Exit", date: iso(5 + i * 9) })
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

  const vacantIn = (group: string, n = 0) => units.filter((u) => u.group === group && u.status === "Available" && u.use === "Staff")[n]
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
  if (reserved) reserved.status = "Reserved"
  const requests: HousingRequest[] = [
    { id: "q1", ref: "HR-2026-0412", kind: "Relocation", residentId: lina.id, workingHours: "Shifts", currentUnit: unitLabel(lina.unitId), requiredUnit: "Ground floor, same group", acceptOther: true, reasons: ["The need for a ground floor unit"], otherReason: "", status: "In progress", stage: 1, log: [log(0, "Request submitted", "Lina Haddad", "Resident", 20, "Submitted")], createdAt: at(20), createdBy: "Lina Haddad" },
    { id: "q2", ref: "HR-2026-0409", kind: "Accommodation", residentId: newcomer.id, workingHours: "Shifts", currentUnit: "—", requiredUnit: "Any vacant bed space · Group 34", acceptOther: true, reasons: [], otherReason: "New arrival — nursing recruitment batch Oct 2026", status: "In progress", stage: 2, log: [log(0, "Request submitted", "Hessa Al-Dossary", "Housing Coordinator", 52, "Submitted on behalf of new arrival"), log(1, "Housing Supervisor recommendation", "Mansour Al-Ghamdi", "Housing Supervisor", 30, "Resident can be accommodated")], createdAt: at(52), createdBy: "Hessa Al-Dossary" },
    { id: "q3", ref: "HR-2026-0401", kind: "Relocation", residentId: mover.id, workingHours: "Day shifts only", currentUnit: unitLabel(mover.unitId), requiredUnit: "Share with specific partner", acceptOther: false, reasons: ["Share with specific partner", "Not bonding with the neighbour"], otherReason: "", planDecision: "Relocate / accommodate", planUnitId: planned?.id, status: "In progress", stage: 3, log: [log(0, "Request submitted", mover.name, "Resident", 120, "Submitted"), log(1, "Housing Supervisor recommendation", "Mansour Al-Ghamdi", "Housing Supervisor", 96, "Resident can be relocated"), log(2, "Planning Unit recommendation", "Bandar Al-Rashid", "Planning Unit Head", 70, "Relocate / accommodate", `Unit ${unitLabel(planned?.id)}`)], createdAt: at(120), createdBy: mover.name },
    { id: "q4", ref: "HR-2026-0396", kind: "Accommodation", residentId: newcomer2.id, workingHours: "On-call", currentUnit: "Outside housing", requiredUnit: "Family flat · Group 30", acceptOther: true, reasons: [], otherReason: "Married — family of 4", planDecision: "Relocate / accommodate", planUnitId: reserved?.id, status: "In progress", stage: 4, log: [log(0, "Request submitted", "Hessa Al-Dossary", "Housing Coordinator", 200, "Submitted"), log(1, "Housing Supervisor recommendation", "Mansour Al-Ghamdi", "Housing Supervisor", 170, "Resident can be accommodated"), log(2, "Planning Unit recommendation", "Bandar Al-Rashid", "Planning Unit Head", 150, "Relocate / accommodate", `Unit ${unitLabel(reserved?.id)}`), log(3, chairApproval, "Dr. Mona Al-Saud", "Chairperson, Housing Planning and Residents Relations Department", 100, "Approved")], createdAt: at(200), createdBy: "Hessa Al-Dossary" },
    { id: "q5", ref: "HR-2026-0405", kind: "Evacuation", residentId: leaver.id, lastWorkingDay: iso(17), flightDate: iso(3), maximo: "18902231", status: "In progress", stage: 1, log: [log(0, "Evacuation request submitted", leaver.name, "Resident", 90, "Submitted")], createdAt: at(90), createdBy: leaver.name },
    { id: "q6", ref: "HR-2026-0398", kind: "Evacuation", residentId: leaver2.id, lastWorkingDay: iso(4), flightDate: iso(-6), maximo: "18877104", maintenance: ["AC filter replacement", "Bathroom tap leaking"], missing: ["1 × wardrobe key"], damageValue: 150, status: "In progress", stage: 3, exitType: "Exit", log: [log(0, "Evacuation request submitted", leaver2.name, "Resident", 140, "Submitted"), log(1, "Maintenance inspection", "Yasser Al-Harthi", "Maintenance Supervisor", 60, "Inspected", "2 maintenance items · 1 missing · SAR 150"), log(2, "Housing Supervisor clearance", "Mansour Al-Ghamdi", "Housing Supervisor", 30, "Cleared")], createdAt: at(140), createdBy: leaver2.name },
    { id: "q7", ref: "HR-2026-0388", kind: "Relocation", residentId: mover2.id, workingHours: "Shifts", currentUnit: unitLabel(mover2.unitId), requiredUnit: "Higher floor", acceptOther: true, reasons: ["The need for a higher floor unit"], planDecision: "Add to waiting list", status: "Waiting list", stage: 4, log: [log(0, "Request submitted", mover2.name, "Resident", 400, "Submitted"), log(1, "Housing Supervisor recommendation", "Mansour Al-Ghamdi", "Housing Supervisor", 380, "Resident can be relocated"), log(2, "Planning Unit recommendation", "Bandar Al-Rashid", "Planning Unit Head", 360, "Add to waiting list", "No higher-floor vacancy in the group"), log(3, chairApproval, "Dr. Mona Al-Saud", "Chairperson, Housing Planning and Residents Relations Department", 340, "Approved")], createdAt: at(400), createdBy: mover2.name },
  ]
  const waiting: WaitingEntry[] = [
    { id: "w1", workOrder: "18810457", residentId: mover2.id, name: mover2.name, empNo: mover2.kfmcId, currentUnit: unitLabel(mover2.unitId), hireDate: mover2.arrival, requestType: "Upper floor in same group", action: "Pending", score: 12, unitPlan: "", requestRef: "HR-2026-0388", addedAt: iso(14) },
    ...[
      ["17389049", "Request for inside villa", 9, "Pending", ""],
      ["13489577", "Outside to inside request", 11, "Planned", "G30 · H-021"],
      ["16400667", "Upper floor to ground floor", 14, "Planned", "G34 · 102-A"],
      ["14589504", "Family flat request", 15, "Pending", ""],
      ["12476430", "From Group 26 to Group 34", 8, "Done", "G34 · 108-B"],
      ["12046145", "Live-in", 4, "Rejected by resident", "G26 · 203-B"],
    ].map(([wo, type, score, action, plan], i): WaitingEntry => {
      const r = occupiedRes[30 + i * 7]
      return { id: `w${i + 2}`, workOrder: String(wo), residentId: r.id, name: r.name, empNo: r.kfmcId, currentUnit: unitLabel(r.unitId), hireDate: r.arrival, requestType: String(type), action: action as WaitingEntry["action"], score: Number(score), unitPlan: String(plan), addedAt: iso(20 + i * 11) }
    }),
  ]
  const db: HousingDb = { groups, units, residents, movements, requests, waiting, notices: [], seq: 412 }
  return { ...db, bills: seedBills(db) }
}

export const housingKey = "kfmc-housing-v3"
export function loadHousing(): HousingDb {
  try {
    const data = JSON.parse(localStorage.getItem(housingKey) || "null")
    if (data?.units && data?.requests) {
      // Older saves used Vacant / Under maintenance; map them to the brief's unit states.
      const old: Record<string, UnitStatus> = { Vacant: "Available", "Under maintenance": "Out of service" }
      if (data.units.some((u: Unit) => old[u.status])) data.units = data.units.map((u: Unit) => (old[u.status] ? { ...u, status: old[u.status] } : u))
      data.bills ||= seedBills(data)
      return data
    }
  } catch {
    /* reseed */
  }
  const seeded = seedHousing()
  try {
    saveHousing(seeded)
  } catch {
    /* storage unavailable — keep in memory */
  }
  return seeded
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

/** Housing status of a person: housed, waiting for a unit, or no longer at KFMC (latest movement is a final Exit). */
export type ResidentState = "Housed" | "Awaiting unit" | "Left KFMC"
export function residentState(db: HousingDb, r: Resident): ResidentState {
  if (r.unitId) return "Housed"
  const last = db.movements.filter((m) => m.residentId === r.id).sort((a, b) => b.date.localeCompare(a.date))[0]
  return last?.type === "Exit" ? "Left KFMC" : "Awaiting unit"
}

/**
 * Why a resident can't start another request of this kind: an Accommodation / Relocation (Form 8.5)
 * still in progress, an active waiting-list entry, or — for evacuation — an open evacuation. Null when free.
 */
export function blockingRequest(db: HousingDb, residentId: string, kind: RequestKind): string | null {
  const is85 = kind !== "Evacuation"
  const open = db.requests.find((q) => q.residentId === residentId && q.status === "In progress" && (q.kind === "Evacuation") !== is85)
  if (open) return `already has ${open.ref} in progress (stage ${open.stage + 1}/${stagesFor(open.kind).length})`
  if (is85) {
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
export const unitName = (db: HousingDb, id?: string) => {
  const u = db.units.find((x) => x.id === id)
  if (!u) return "—"
  const g = db.groups.find((x) => x.id === u.group)
  return `${g?.code || u.group} · ${u.building} · ${u.unit}`
}

/** Sample utility bills for the last two months (amounts synthetic); about one in eight left unpaid. */
export function seedBills(db: Pick<HousingDb, "units" | "residents">): UtilityBill[] {
  const months = [1, 2].map((m) => { const d = new Date(); d.setMonth(d.getMonth() - m); return d.toISOString().slice(0, 7) })
  const out: UtilityBill[] = []
  db.residents.filter((r) => r.unitId).forEach((r, i) => months.forEach((month, j) => {
    const unpaid = j === 0 && i % 8 === 3
    out.push({ id: `B-${r.id}-${month}`, unitId: r.unitId!, residentId: r.id, month, electricity: 80 + ((i * 37 + j * 11) % 140), water: 20 + ((i * 13 + j * 7) % 40), ...(unpaid ? {} : { paid: { at: `${month}-25T10:00:00Z`, by: "Payroll deduction" } }) })
  }))
  return out
}
export const unpaidBills = (db: HousingDb, residentId: string) => (db.bills || []).filter((b) => b.residentId === residentId && !b.paid)
/** HR verification is needed on accommodation / relocation requests before Planning decides. */
export const needsHr = (q: HousingRequest) => q.kind !== "Evacuation" && q.status === "In progress" && q.stage <= 2 && !q.hrCheck
export const HR_ROLE = "HR Representative"
/** Why a unit can't be reserved for this request (no double allocation), or "". */
export function allocationBlock(db: HousingDb, unitId: string, requestId?: string): string {
  const u = db.units.find((x) => x.id === unitId)
  if (!u) return "Unit not found"
  const holder = db.requests.find((q) => q.id !== requestId && q.status === "In progress" && (q.planUnitId === unitId || q.assignment?.unitId === unitId))
  if (holder) return `${unitName(db, unitId)} is already allocated to ${holder.ref} — no double allocation`
  if (u.status !== "Available" && !(requestId && db.requests.find((q) => q.id === requestId)?.planUnitId === unitId)) return `${unitName(db, unitId)} is ${u.status.toLowerCase()} — only Available units can be allocated`
  return ""
}
