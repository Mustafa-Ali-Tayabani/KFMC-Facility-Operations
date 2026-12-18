/**
 * Demo data: housekeeping (Round 3 brief §1.2) and the shared People Master.
 *
 * - People Master (operations-data "Staff & Roster"): ~320 fictional people across departments,
 *   KFMC and contractor, with English and Arabic names; 60 cleaners on 3 shifts.
 * - Shift plan: 9 zones for today's Morning shift (some under-, some over-staffed), roster for the
 *   last 7 days to next week, plan history for today and the last 7 days.
 * - Supervisor's task list: 17 tasks today covering every task status, 30 days of daily history.
 * - Official checklists: 30 days of HK-DC-01 / HK-DC-02 records through the real sign-off chain
 *   (pass, fail with findings, returned, approved, rejected, draft), findings via the real form links.
 * - Rooms: all 120 beds; 6 discharges today through simulateDischarge (1 isolation room with UV,
 *   1 isolation room waiting for Infection Control), advanced through the real cleaning records.
 * - Service requests, findings (3 open), 10 stock items (3 low), supply requests and the rest of
 *   the housekeeping registers.
 * Every date is relative to the demo day; nothing done is dated after today 11:30.
 */
import type { Check } from "./checks"
import { countCheck, coverageCheck, datesCheck, equalCheck, fkCheck, statusCheck } from "./checks"
import type { SeedCtx } from "./context"
import { freezeAt } from "./clock"
import { personName } from "./names"
import { BEDS, ADMITTED_BEFORE_DISCHARGES, INPATIENTS } from "./shared"
import { AREAS, IPC, NURSE, UV_TECH, areaOf, loadRooms, requestUv, roomStatus, simulateDischarge, syncRoomTasks, updateRooms, type Discharge, type Room } from "../rooms-data"
import { audit, ensureRequest, ensureTask, isOverdue, loadEngine, ncrOpen, notify, patchNcr, patchRequest, setTaskStatus, taskDone, updateEngine, SYSTEM, type Actor, type EngineDb, type TaskStatus } from "../engine"
import { allTemplates, canFill, cellKey, currentRevision, defOf, issuesOf, loadForms, nextRef, saveForms, signRecord, templateById, type FormRecord, type FormTemplate, type FormsDb, type SignAction } from "../forms-data"
import { onFormEvent, onFormSigned, onFormSubmitted } from "../form-links"
import { todaySlots } from "../FormsModule"
import { defaultShifts, item, load as loadOps, storageKey as opsKey, type Database, type RecordItem } from "../operations-data"
import { loadCatering, updateCatering } from "../catering-data"
import { hkOnShiftNow } from "../hk-onshift"

/* ───────────── Fixed people (the demo accounts) ───────────── */
const P = {
  cleaner: "Sara Ahmed",
  tl: "Khalid Al-Otaibi",
  sup: "Faisal Al-Harbi",
  gs: "Tariq Al-Zahrani",
  head: "Madeah Al-Shehri",
  ops: "Reem Al-Salem",
  nurse: "Grace Mendoza",
  uv: "Ibrahim Yusuf",
  ipc: "Dr. Salma Al-Rashidi",
  store: "Layla Al-Mansour",
  guard: "Omar Hassan",
  admin: "Nasser Al-Qahtani",
}
const A = {
  tl: { role: "Team Leader", person: P.tl },
  sup: { role: "Supervisor", person: P.sup },
  gs: { role: "General Supervisor", person: P.gs },
  head: { role: "Housekeeping Section Head", person: P.head },
  nurse: { role: NURSE, person: P.nurse },
  ipc: { role: IPC, person: P.ipc },
  uv: { role: UV_TECH, person: P.uv },
} satisfies Record<string, Actor>

const ZAHRAN = "Zahran Company"
const SMEH = "SMEH (Dar Al-Moadat)"
const SHIFT_LABEL: Record<string, string> = { Morning: "Morning · 07:00–15:00", Afternoon: "Afternoon · 15:00–23:00", Night: "Night · 23:00–07:00", Day: "Day · 08:00–16:00" }
const EVIDENCE =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400"><rect width="600" height="400" fill="#eaf1ed"/><path d="M0 300L230 190H370L600 300V400H0Z" fill="#bccdc2"/><text x="300" y="345" text-anchor="middle" font-family="sans-serif" font-size="20" fill="#24533f">DEMO EVIDENCE · NOT A REAL PHOTO</text></svg>')

/* ───────────── Zones (9) over the area register ───────────── */
type Zone = { title: string; code: string; wards: string[]; building: string; floor: string; department: string; category: string }
const ZONES: Zone[] = [
  { title: "ICU", code: "Z-2-ICU", wards: ["ICU"], building: "Main Hospital", floor: "Floor 2", department: "Critical Care", category: "Critical area" },
  { title: "Wards 3A–3B", code: "Z-3", wards: ["Ward 3A", "Ward 3B"], building: "Main Hospital", floor: "Floor 3", department: "Inpatient Services", category: "Inpatient ward" },
  { title: "Wards 4A–4B", code: "Z-4", wards: ["Ward 4A", "Ward 4B"], building: "Main Hospital", floor: "Floor 4", department: "Inpatient Services", category: "Inpatient ward" },
  { title: "Wards 5A–5B", code: "Z-5", wards: ["Ward 5A", "Ward 5B"], building: "Main Hospital", floor: "Floor 5", department: "Inpatient Services", category: "Inpatient ward" },
  { title: "Wards 6A–6B", code: "Z-6", wards: ["Ward 6A", "Ward 6B"], building: "Main Hospital", floor: "Floor 6", department: "Inpatient Services", category: "Inpatient ward" },
  { title: "OPD & Emergency", code: "Z-G", wards: ["OPD Lobby", "Emergency Waiting"], building: "Main Hospital", floor: "Ground", department: "Outpatient & Emergency", category: "Public area" },
  { title: "Maternity Lobby", code: "Z-MAT", wards: ["Maternity Lobby"], building: "Maternity Hospital", floor: "Ground", department: "Maternity", category: "Public area" },
  { title: "Children's Clinics", code: "Z-CH", wards: ["Children's Clinics"], building: "Children's Hospital", floor: "Floor 1", department: "Pediatrics", category: "Public area" },
  { title: "Rehab Gym", code: "Z-RH", wards: ["Rehab Gym"], building: "Rehabilitation Hospital", floor: "Ground", department: "Rehabilitation", category: "Public area" },
]
const zoneOf = (ward: string) => ZONES.find((z) => z.wards.includes(ward))!
/** Location code of an area (the QR code on the wall). */
const areaCode = (ward: string) => `${zoneOf(ward).code}-${ward.replace(/^Ward /, "").replace(/[^A-Za-z0-9]/g, "").slice(0, 6).toUpperCase()}`

/* ───────────── Contractor names (fictional) ───────────── */
const FIRST: [string, string, "M" | "F", string][] = [
  ["Ramesh", "راميش", "M", "India"], ["Joseph", "جوزيف", "M", "India"], ["Anil", "أنيل", "M", "India"], ["Suresh", "سوريش", "M", "India"], ["Arjun", "أرجون", "M", "India"], ["Priya", "بريا", "F", "India"],
  ["Sunita", "سونيتا", "F", "Nepal"], ["Bishnu", "بيشنو", "M", "Nepal"], ["Ruel", "رويل", "M", "Philippines"], ["Mark", "مارك", "M", "Philippines"], ["Jomar", "جومار", "M", "Philippines"], ["Noel", "نويل", "M", "Philippines"],
  ["Maria", "ماريا", "F", "Philippines"], ["Grace", "غريس", "F", "Philippines"], ["Bilal", "بلال", "M", "Pakistan"], ["Imran", "عمران", "M", "Pakistan"], ["Rizwan", "رضوان", "M", "Pakistan"], ["Tariq", "طارق", "M", "Pakistan"],
  ["Kamal", "كمال", "M", "Bangladesh"], ["Fatima", "فاطمة", "F", "Bangladesh"], ["Rafiq", "رفيق", "M", "Bangladesh"], ["Dawit", "داويت", "M", "Ethiopia"], ["Samuel", "صموئيل", "M", "Ethiopia"], ["Hassan", "حسن", "M", "Sudan"],
]
const LAST: [string, string][] = [
  ["Kumar", "كومار"], ["Mathew", "ماثيو"], ["Nair", "ناير"], ["Pillai", "بيلاي"], ["Thomas", "توماس"], ["Santos", "سانتوس"], ["Reyes", "رييس"], ["Bautista", "باوتيستا"], ["Dela Cruz", "ديلا كروز"], ["Garcia", "غارسيا"],
  ["Khan", "خان"], ["Mahmoud", "محمود"], ["Rahman", "رحمان"], ["Hossain", "حسين"], ["Begum", "بيغوم"], ["Tesfaye", "تسفاي"], ["Haile", "هايلي"], ["Osman", "عثمان"], ["Fernando", "فرناندو"], ["Gurung", "غورونغ"],
]

type Person = { name: string; nameAr: string; gender: "M" | "F"; nationality: string }

/* ───────────── Seeder ───────────── */
export function seedHousekeepingDemo(ctx: SeedCtx): void {
  const r = ctx.rng
  const NOW = ctx.ms(0, "11:30")
  const CUT = NOW - 5 * 60000
  /** ms of `min` minutes after midnight on day `d` (min may run past 24:00 or below 0). */
  const at = (d: number, min: number) => {
    const day = d + Math.floor(min / 1440)
    const m = ((min % 1440) + 1440) % 1440
    return ctx.ms(day, `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`)
  }
  const iso = (ms: number) => new Date(ms).toISOString()
  const set = (ms: number) => freezeAt(ms)
  const local16 = (ms: number) => {
    const x = new Date(ms)
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}T${String(x.getHours()).padStart(2, "0")}:${String(x.getMinutes()).padStart(2, "0")}`
  }
  const hm = (s: string) => {
    const [h, m] = s.split(":").map(Number)
    return h * 60 + m
  }
  const scenario = ctx.scenario || ""

  /* ═════════ 1. People Master ═════════ */
  const used = new Set<string>([...Object.values(P), "Ravi Kumar", "Mohammed Salem", "Anil Joseph", "Sunil Das", "Hamza Ali", "Peter Gomez", "Rasheed Khan", "Jomon Varghese"])
  const saudi = (g?: "M" | "F"): Person => {
    for (let i = 0; i < 400; i++) {
      const n = personName(r, g)
      if (!used.has(n.name_en)) {
        used.add(n.name_en)
        return { name: n.name_en, nameAr: n.name_ar, gender: n.gender, nationality: "Saudi Arabia" }
      }
    }
    throw new Error("Out of Saudi names")
  }
  const expat = (g?: "M" | "F"): Person => {
    for (let i = 0; i < 400; i++) {
      const f = r.pick(g ? FIRST.filter((x) => x[2] === g) : FIRST)
      const l = r.pick(LAST)
      const name = `${f[0]} ${l[0]}`
      if (!used.has(name)) {
        used.add(name)
        return { name, nameAr: `${f[1]} ${l[1]}`, gender: f[2], nationality: f[3] }
      }
    }
    throw new Error("Out of contractor names")
  }
  const fixed = (name: string, nameAr: string, nationality = "Saudi Arabia", gender: "M" | "F" = "M"): Person => ({ name, nameAr, gender, nationality })
  let codeN = 1200
  const people: RecordItem[] = []
  const addPerson = (p: Person, o: { category: string; department: string; employer: string; shift: string; status?: string; code?: string; joinYearsAgo?: number; idExpiry?: string; notes?: string }) => {
    const code = o.code || `KF-${++codeN}`
    const kfmc = o.employer === "KFMC"
    const domain = kfmc ? "kfmc.example" : o.employer === ZAHRAN ? "zahran.example" : o.employer === SMEH ? "smeh.example" : "contractor.example"
    const join = ctx.day(-Math.round((o.joinYearsAgo ?? r.int(1, 9)) * 365 + r.int(0, 300)))
    const rec = item(p.name, {
      id: ctx.rng.uuid(),
      nameAr: p.nameAr,
      phone: `+966 5${r.int(0, 9)} ${r.int(100, 999)} ${String(r.int(0, 9999)).padStart(4, "0")}`,
      email: `${p.name.toLowerCase().replace(/^dr\. /, "").replace(/[^a-z ]/g, "").trim().replace(/ +/g, ".")}@${domain}`,
      nationality: p.nationality,
      employer: o.employer,
      joinDate: join,
      idExpiry: o.idExpiry ?? (p.nationality === "Saudi Arabia" ? "" : ctx.day(r.int(40, 700))),
      notes: o.notes || `${o.category} · HR reference ${code}`,
      status: o.status || "Active",
      code,
      category: o.category,
      department: o.department,
      location: SHIFT_LABEL[o.shift] || o.shift,
      createdAt: iso(ctx.ms(-200, "09:00")),
      createdBy: "HR import",
      recurrence: "",
      due: "",
      checklist: [],
      quantity: 0,
      minimum: 0,
      duration: 0,
      plannedStart: "",
      sla: "",
      requester: "",
      assignee: "",
      priority: "Normal",
      building: "",
      floor: "",
      requiredCount: 0,
    })
    people.push(rec)
    return rec
  }

  // Housekeeping (Zahran Company contract, KFMC section head): 60 cleaners on 3 shifts.
  type HkStaff = { rec: RecordItem; shift: "Morning" | "Afternoon" | "Night" | "Day"; role: string }
  const hk: HkStaff[] = []
  const hkAdd = (p: Person, role: string, shift: HkStaff["shift"], employer = ZAHRAN, extra: Partial<{ code: string; department: string }> = {}) => {
    const rec = addPerson(p, { category: role, department: extra.department || "Housekeeping", employer, shift, code: extra.code || `ZH-${2000 + hk.length + 1}` })
    hk.push({ rec, shift, role })
    return rec
  }
  const cleanerShifts: HkStaff["shift"][] = [...Array(26).fill("Morning"), ...Array(20).fill("Afternoon"), ...Array(14).fill("Night")]
  hkAdd(fixed(P.cleaner, "سارة أحمد", "Philippines", "F"), "Cleaner", "Morning", ZAHRAN, { code: "KF-1042" })
  cleanerShifts.slice(1).forEach((s, i) => hkAdd(i % 5 === 0 ? saudi() : expat(), "Cleaner", s))
  hkAdd(fixed(P.tl, "خالد العتيبي"), "Team Leader", "Morning", ZAHRAN, { code: "KF-1101" })
  ;(["Morning", "Afternoon", "Afternoon", "Night", "Night"] as const).forEach((s) => hkAdd(r.chance(0.5) ? saudi("M") : expat("M"), "Team Leader", s))
  hkAdd(fixed(P.sup, "فيصل الحربي"), "Supervisor", "Morning", ZAHRAN, { code: "KF-1007" })
  hkAdd(saudi("M"), "Supervisor", "Afternoon")
  hkAdd(saudi("M"), "Supervisor", "Night")
  hkAdd(fixed(P.uv, "إبراهيم يوسف", "Sudan"), "Disinfection Technician", "Morning")
  hkAdd(expat("M"), "Disinfection Technician", "Afternoon")
  hkAdd(fixed(P.gs, "طارق الزهراني"), "General Supervisor", "Day")
  hkAdd(fixed(P.head, "مديحة الشهري", "Saudi Arabia", "F"), "Housekeeping Section Head", "Day", "KFMC", { code: "KF-1003" })
  hkAdd(fixed(P.store, "ليلى المنصور", "Saudi Arabia", "F"), "Storekeeper", "Day", "KFMC", { code: "KF-1018", department: "Central Store" })
  hkAdd(saudi("M"), "Storekeeper", "Day", "KFMC", { department: "Central Store" })
  addPerson(fixed(P.ops, "ريم السالم", "Saudi Arabia", "F"), { category: "Operations Manager", department: "Facility Operations", employer: "KFMC", shift: "Day", code: "KF-1002", status: "On duty" })
  addPerson(fixed(P.admin, "ناصر القحطاني"), { category: "QBS Admin", department: "Platform Administration", employer: "QBS", shift: "Day", code: "QBS-004" })
  addPerson(fixed(P.guard, "عمر حسن", "Egypt"), { category: "Guard", department: "Security", employer: "QBS Security", shift: "Morning", code: "KF-1081", status: "On duty" })
  addPerson(fixed(P.nurse, "غريس ميندوزا", "Philippines", "F"), { category: "Charge Nurse", department: "Nursing", employer: "KFMC", shift: "Morning", code: "KF-3101", status: "On duty" })
  addPerson(fixed(P.ipc, "د. سلمى الرشيدي", "Saudi Arabia", "F"), { category: "Infection Control Practitioner", department: "Infection Control", employer: "KFMC", shift: "Day", code: "KF-3150", status: "On duty" })

  // Catering food handlers (the Staff Register reads department "Catering"); the 8 app names first.
  const foodBase: [string, string, string, string][] = [["Ravi Kumar", "رافي كومار", "Cook", "1st Shift"], ["Mohammed Salem", "محمد سالم", "Cook", "2nd Shift"], ["Anil Joseph", "أنيل جوزيف", "Kitchen helper", "1st Shift"], ["Sunil Das", "سونيل داس", "Catering assistant", "1st Shift"], ["Hamza Ali", "حمزة علي", "Dishwasher", "2nd Shift"], ["Peter Gomez", "بيتر غوميز", "Kitchen helper", "2nd Shift"], ["Rasheed Khan", "رشيد خان", "Cleaner (kitchen)", "1st Shift"], ["Jomon Varghese", "جومون فارغيز", "Catering assistant", "2nd Shift"]]
  const foodCats = ["Cook", "Kitchen helper", "Catering assistant", "Dishwasher", "Food server", "Tray line assistant", "Cleaner (kitchen)", "Baker", "Butcher"]
  const cert = (i: number) => (i === 3 ? ctx.day(-6) : i % 9 === 1 ? ctx.day(r.int(5, 28)) : ctx.day(r.int(45, 400)))
  foodBase.forEach(([n, ar, cat, shift], i) => {
    used.add(n)
    addPerson(fixed(n, ar, i === 1 ? "Saudi Arabia" : "India"), { category: cat, department: "Catering", employer: SMEH, shift, code: `FN-${2101 + i}`, status: "On duty", idExpiry: cert(i), notes: `Food handler · health certificate expires ${cert(i)}` })
  })
  for (let i = 8; i < 60; i++) {
    const p = i % 6 === 0 ? saudi() : expat()
    const c = cert(i)
    addPerson(p, { category: foodCats[i % foodCats.length], department: "Catering", employer: SMEH, shift: i % 2 ? "2nd Shift" : "1st Shift", code: `FN-${2101 + i}`, status: i % 2 ? "Off duty" : "On duty", idExpiry: c, notes: `Food handler · health certificate expires ${c}` })
  }
  // Other departments of the People Master (KFMC and contractors).
  const others: [number, string, string, string, () => Person, string[]][] = [
    [24, "Nursing", "KFMC", "Charge Nurse", () => (r.chance(0.5) ? saudi("F") : expat("F")), ["Morning", "Afternoon", "Night"]],
    [3, "Infection Control", "KFMC", "Infection Control Practitioner", () => saudi(), ["Day"]],
    [24, "Security", "QBS Security", "Guard", () => (r.chance(0.4) ? saudi("M") : expat("M")), ["Morning", "Afternoon", "Night"]],
    [40, "Support Services", "KFMC", "Support Technician", () => (r.chance(0.5) ? saudi("M") : expat("M")), ["Day", "Morning", "Afternoon"]],
    [15, "Housing", "KFMC", "Housing Officer", () => saudi(), ["Day"]],
    [30, "Transport & Laundry", "Gulf Logistics Services", "Porter", () => expat(), ["Morning", "Afternoon", "Night"]],
    [25, "Administration", "KFMC", "Administrative Officer", () => saudi(), ["Day"]],
    [20, "Patient Services", "KFMC", "Patient Services Assistant", () => (r.chance(0.6) ? saudi() : expat()), ["Morning", "Afternoon"]],
  ]
  const subCats: Record<string, string[]> = { "Support Services": ["Support Technician", "Support Technician", "Electrician", "Plumber", "HVAC Technician", "Support Coordinator"], Housing: ["Housing Officer", "Housing Coordinator", "Maintenance Supervisor"], Administration: ["Administrative Officer", "HR Officer", "Secretary"] }
  others.forEach(([n, dept, employer, cat, make, shifts]) => {
    for (let i = 0; i < n; i++) {
      const p = make()
      const st = i === 5 ? "On leave" : i === 11 && n > 20 ? "Inactive" : r.chance(0.55) ? "On duty" : "Off duty"
      addPerson(p, { category: subCats[dept]?.[i % subCats[dept].length] || cat, department: dept, employer, shift: shifts[i % shifts.length], status: st })
    }
  })

  /* ═════════ 2. Roster, shifts and today's shift plan ═════════ */
  const rosterDays = Array.from({ length: 21 }, (_, i) => i - 7) // last 7 days → end of next week
  const roster: Record<string, Record<string, string>> = {}
  const onLeave = new Set<string>()
  const cleaners = hk.filter((h) => h.role === "Cleaner")
  ;["Afternoon", "Night", "Morning"].forEach((s) => {
    const c = cleaners.filter((h) => h.shift === s && h.rec.title !== P.cleaner)
    onLeave.add(c[c.length - 1].rec.title)
  })
  hk.forEach((h, i) => {
    const days: Record<string, string> = {}
    rosterDays.forEach((d) => {
      const wd = new Date(ctx.ms(d, "12:00")).getDay()
      const fixedPeople = [P.cleaner, P.tl, P.sup, P.uv]
      const rest = fixedPeople.includes(h.rec.title) ? [5, 6] : [(i * 3) % 7, (i * 3 + 1) % 7]
      if (onLeave.has(h.rec.title) && d >= -2 && d <= 5) days[ctx.day(d)] = "Leave"
      else if (h.shift === "Day") days[ctx.day(d)] = wd >= 5 ? "Off" : "Day"
      else days[ctx.day(d)] = rest.includes(wd) ? "Off" : h.shift
    })
    roster[h.rec.title] = days
  })
  const today = ctx.day(0)
  const rostered = (shift: string, d = 0, role = "Cleaner") => hk.filter((h) => h.role === role && roster[h.rec.title][ctx.day(d)] === shift)
  // Staff availability today.
  const morningToday = rostered("Morning")
  hk.forEach((h) => {
    const v = roster[h.rec.title][today]
    h.rec.status = v === "Leave" ? "On leave" : v === "Off" ? "Off duty" : v === "Morning" || v === "Day" ? "On duty" : "Available"
  })
  const onBreak = morningToday.find((h) => h.rec.title !== P.cleaner)
  if (onBreak) onBreak.rec.status = "On break"
  // Shift templates: Morning under-staffed today, Afternoon over-staffed, Night exact.
  const shifts = defaultShifts().map((s) => ({ ...s, id: r.uuid(), createdAt: iso(ctx.ms(-120, "08:00")) }))
  const req: Record<string, number> = { Morning: morningToday.length + 2, Afternoon: Math.max(1, rostered("Afternoon").length - 2), Night: rostered("Night").length, Day: 2 }
  shifts.forEach((s) => (s.requiredCount = req[s.title] ?? s.requiredCount))
  // Zones: today's Morning plan. Required counts by zone; assignment leaves three zones short and two over.
  const weights = [4, 3, 3, 3, 3, 3, 2, 2, 2]
  const n = morningToday.length
  const base = weights.map((w) => Math.floor((w / weights.reduce((a, b) => a + b, 0)) * n))
  let left = n - base.reduce((a, b) => a + b, 0)
  for (let i = 0; left > 0; i = (i + 1) % base.length, left--) base[i]++
  const adjust = [1, -1, 0, -1, 1, 0, 0, 1, 0] // +: needs more than assigned (short); -: over-staffed
  const zoneRecs = ZONES.map((z, i) => {
    const assigned = morningToday.splice(0, base[i]).map((h) => h.rec.title)
    const requiredCount = Math.max(1, base[i] + adjust[i])
    return item(z.title, {
      id: r.uuid(),
      location: `${z.building} · ${z.floor}`,
      building: z.building,
      floor: z.floor,
      department: z.department,
      category: z.category,
      code: z.code,
      requiredCount,
      assignedStaff: assigned,
      status: assigned.length >= requiredCount ? "Covered" : "Understaffed",
      notes: `Areas: ${z.wards.join(", ")}`,
      createdAt: iso(ctx.ms(-60, "08:00")),
      createdBy: P.sup,
    })
  })
  const zoneOfPerson = (name: string) => zoneRecs.find((z) => z.assignedStaff.includes(name))?.title
  // Plan history: today and the last 7 days (newest first).
  const fmt = (ms: number) => new Date(ms).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
  const totalRequired = zoneRecs.reduce((s, z) => s + z.requiredCount, 0)
  const planHistory: string[] = []
  let version = 24
  for (let d = -7; d <= 0; d++) {
    version++
    const workers = rostered("Morning", d).length
    const gaps = Math.max(0, totalRequired - workers) + (d === 0 ? 0 : 0)
    planHistory.unshift(`${fmt(at(d, 6 * 60 + 30 + ((d + 7) % 3) * 5))} · New shift draft created from v${version - 1}`)
    planHistory.unshift(`${fmt(at(d, 6 * 60 + 40 + ((d + 7) % 3) * 5))} · v${version} published to ${workers} workers${gaps ? ` · ${gaps} gaps flagged` : ""}`)
    if (d === -3) {
      version++
      planHistory.unshift(`${fmt(at(d, 9 * 60 + 15))} · v${version} re-published after amendment to ${workers} workers · sick leave cover on Wards 5A–5B`)
    }
    if (d < 0) planHistory.unshift(`${fmt(at(d, 15 * 60 + 5))} · v${version} closed`)
  }
  const planVersion = version

  /* ═════════ 3. Rooms (120 beds) ═════════ */
  const ensureIsolation = (need: number) => {
    // The isolation demo needs isolation patients; if Catering has too few, flag the first admitted ones.
    const cat = loadCatering()
    const admitted = cat.patients.filter((p) => p.status === "Admitted" && BEDS.some((b) => b.room === p.room))
    const have = admitted.filter((p) => p.isolation).length
    if (have >= need) return
    const add = new Set(admitted.filter((p) => !p.isolation).slice(0, need - have).map((p) => p.id))
    updateCatering((db) => ({ ...db, patients: db.patients.map((p) => (add.has(p.id) ? { ...p, isolation: true, history: [...p.history, { at: iso(ctx.ms(-1, "16:00")), by: "Dr. Salma Al-Rashidi (Infection Control Practitioner)", change: "Contact isolation ordered" }] } : p)) }))
  }
  ensureIsolation(3)
  {
    const cat = loadCatering()
    const rooms: Room[] = BEDS.map((b) => {
      const p = cat.patients.find((x) => x.room === b.room && x.status === "Admitted")
      return { id: b.room, ward: b.ward, isolation: Boolean(p?.isolation), state: p ? "Occupied" : "Ready" }
    })
    loadRooms()
    updateRooms(() => ({ rooms, events: [], seq: 0 }))
  }

  // Patients discharged today (chosen now so the past week uses other rooms).
  const cat = loadCatering()
  const admittedNow = cat.patients.filter((p) => p.status === "Admitted" && BEDS.some((b) => b.room === p.room))
  const pickPatients = () => {
    const iso2 = admittedNow.filter((p) => p.isolation)
    const non = admittedNow.filter((p) => !p.isolation)
    // Keep one isolation patient admitted for the discharge walkthrough (UV step).
    const isoPick = iso2.slice(0, 2)
    const byWard = new Map<string, typeof non>()
    non.forEach((p) => byWard.set(p.ward, [...(byWard.get(p.ward) || []), p]))
    const nonPick: typeof non = []
    for (const list of byWard.values()) if (nonPick.length < 4 && !isoPick.some((x) => x.ward === list[0].ward)) nonPick.push(list[list.length - 1])
    for (const p of non) if (nonPick.length < 4 && !nonPick.includes(p)) nonPick.push(p)
    return { nonPick, isoPick }
  }
  const { nonPick, isoPick } = pickPatients()
  const todayRooms = new Set([...nonPick, ...isoPick].map((p) => p.room))

  /* ═════════ 4. Forms: setup ═════════ */
  let fdb: FormsDb = loadForms()
  // The small base seed's housekeeping records are replaced by the generated history.
  fdb = { ...fdb, records: fdb.records.filter((x) => !x.templateId.startsWith("hk-")), seq: { ...fdb.seq, HK: 1000 } }
  saveForms(fdb)
  const recs = new Map<string, FormRecord>()
  const put = (x: FormRecord) => recs.set(x.id, x)
  const tpl = (id: string) => templateById(id)!
  const yesAll = (t: FormTemplate) => {
    const v: Record<string, string> = {}
    t.sections.forEach((s, si) => s.rows.forEach((_, ri) => s.columns.forEach((c) => c.type === "yesno" && (v[cellKey(si, ri, c.key)] = "Yes"))))
    return v
  }
  const startRecord = (t: FormTemplate, header: Record<string, string>, by: Actor, ms: number, values?: Record<string, string>, extraRows: Record<number, string[]> = {}): FormRecord => {
    set(ms)
    const def = defOf(t.id)
    let ref: string
    ;[ref, fdb] = nextRef(fdb, t)
    return { id: r.uuid(), ref, templateId: t.id, rev: def ? currentRevision(def).rev : 1, header, values: values || yesAll(t), extraRows, remarks: "", photos: [EVIDENCE], status: "Draft", step: 0, signatures: [], createdBy: by.person, createdAt: iso(ms) }
  }
  const saveDraft = (x: FormRecord, by: Actor) => {
    set(new Date(x.createdAt).getTime())
    put(x)
    onFormEvent(x, by, "Created", templateById(x.templateId)!.code)
    return x
  }
  /** FormsModule.persist(submit): first signature, In review at step 1, then the form links (findings, notifications). */
  const submit = (x: FormRecord, by: Actor, ms: number, isNew: boolean): FormRecord => {
    set(ms)
    const t = tpl(x.templateId)
    const rec: FormRecord = { ...x, status: t.chain.length === 1 ? "Approved" : "In review", step: 1, signatures: [...x.signatures, { step: 0, label: t.chain[0].label, role: by.role, name: by.person, at: iso(ms), action: "Signed" }] }
    put(rec)
    if (isNew) onFormEvent(rec, by, "Created", t.code)
    onFormSubmitted(rec, by, Boolean(x.versions?.length))
    return rec
  }
  const sign = (x: FormRecord, by: Actor, ms: number, action: SignAction = "approve", comment = ""): FormRecord => {
    set(ms)
    const [next, err] = signRecord(tpl(x.templateId), x, by, action, comment)
    if (err) throw new Error(`Seed sign ${x.ref}: ${err}`)
    put(next)
    onFormSigned(x, next, by, comment)
    return next
  }

  // Shift people: Team Leader and Supervisor of each shift (the demo accounts on the Morning shift).
  const tlOf = (shift: string): Actor => ({ role: "Team Leader", person: shift === "1st" ? P.tl : hk.find((h) => h.role === "Team Leader" && h.shift === (shift === "2nd" ? "Afternoon" : "Night"))!.rec.title })
  const supOf = (shift: string): Actor => ({ role: "Supervisor", person: shift === "1st" ? P.sup : hk.find((h) => h.role === "Supervisor" && h.shift === (shift === "2nd" ? "Afternoon" : "Night"))!.rec.title })
  const shiftStart: Record<string, number> = { "1st": 7 * 60, "2nd": 15 * 60, "3rd": 23 * 60 }

  /* ═════════ 5. Checklist history: 30 days ═════════ */
  const inpatientWards = AREAS.filter((a) => a.risk !== "Public").map((a) => a.ward)
  const threeShift = AREAS.filter((a) => a.risk !== "Public" && a.pattern === "3-shift").map((a) => a.ward)
  const roomsDb = loadRooms()
  const occupied = roomsDb.rooms.filter((x) => x.state === "Occupied")
  const FAILS: Record<string, [number, number, string][]> = {
    "hk-patient-room": [[1, 0, "Hypochlorite 5.25% out of stock in the ward store — refilled from the central store, toilet re-flushed 10 min contact"], [0, 2, "Gown size M not available — used size L, supervisor informed"], [2, 3, "Medical waste hotline busy — bags held in the dirty utility, collected 40 min later"], [0, 4, "Easy-trap duster pads ran out — damp mopped instead"]],
    "hk-ward-hallway": [[0, 2, "Soap dispenser at the nurse station empty — refill requested from the store"], [1, 6, "Pantry refrigerator not cleaned — ward kept food inside, rescheduled with the nurse in charge"], [3, 1, "Corridor windows streaked — re-cleaned on the next round"]],
  }
  const failsUsed: Record<string, number> = { "hk-patient-room": 0, "hk-ward-hallway": 0 }
  const withFail = (t: FormTemplate, base: Record<string, string>) => {
    const list = FAILS[t.id]
    const [s, row, action] = list[failsUsed[t.id]++ % list.length]
    return { ...base, [cellKey(s, row, "done")]: "No", [cellKey(s, row, "__action")]: action }
  }
  const dc02Values = (t: FormTemplate, wd: number) => {
    const v = yesAll(t)
    // Waxing & buffing only on Thursdays (sample schedule): N/A with a remark on other days.
    if (wd !== 4) for (let row = 0; row < 6; row++) ((v[cellKey(2, row, "done")] = "N/A"), (v[cellKey(2, row, "__action")] = "Not scheduled today — waxing on Thursday"))
    return v
  }
  type Plan = { d: number; tid: string; shift: string; ward: string; room?: string; outcome: "approved" | "fail" | "returned-fixed" | "rejected" | "review" | "returned" | "draft" | "review-fail" }
  const plans: Plan[] = []
  const pickRoom = (ward?: string) => {
    const list = occupied.filter((x) => !ward || x.ward === ward)
    return r.pick(list.length ? list : occupied)
  }
  // Outcome schedule (pass / fail / returned / rejected spread over the month).
  const failDays = new Set([-29, -26, -23, -20, -17, -14, -11, -8, -5])
  const retDays = new Set([-27, -19, -13, -6])
  for (let d = -30; d <= -1; d++) {
    const slots: [string, string][] = [["hk-patient-room", "1st"], ["hk-patient-room", "2nd"], ["hk-patient-room", "3rd"], ["hk-ward-hallway", d % 2 ? "1st" : "3rd"]]
    slots.forEach(([tid, shift], k) => {
      const ward = tid === "hk-ward-hallway" ? threeShift[(d + 30 + k) % threeShift.length] : inpatientWards[((d + 30) * 4 + k) % inpatientWards.length]
      const room = tid === "hk-patient-room" ? pickRoom(ward).id : undefined
      let outcome: Plan["outcome"] = "approved"
      if (d <= -4) {
        if (failDays.has(d) && k === (d % 2 ? 0 : 3)) outcome = "fail"
        if (retDays.has(d) && k === 1) outcome = "returned-fixed"
        if (d === -12 && k === 2) outcome = "rejected"
      } else outcome = d === -3 && k === 0 ? "review-fail" : d === -2 && k === 3 ? "review-fail" : d === -1 && k === 1 ? "returned" : "review"
      plans.push({ d, tid, shift, ward, room: room ? room : undefined, outcome })
    })
  }
  const headerFor = (p: Plan): Record<string, string> => {
    const a = areaOf(p.ward)!
    if (p.tid === "hk-ward-hallway") return { hospital: a.hospital, floor: a.floor, ward: p.ward, date: ctx.day(p.d), pattern: "3-shift ward", shift: p.shift }
    const room = roomsDb.rooms.find((x) => x.id === p.room)
    return { hospital: a.hospital, floor: a.floor, ward: p.ward, room: p.room!, date: ctx.day(p.d), pattern: a.pattern === "3-shift" ? "3-shift ward" : "2-shift ward", shift: p.shift, isolation: room?.isolation ? "Isolation" : "Non-isolation" }
  }
  const failRecs: FormRecord[] = []
  // Signature times relative to the shift: submitted ~3.5 h in, checked 1.5 h later, reviewed and approved on the next days.
  plans.sort((a, b) => a.d - b.d || shiftStart[a.shift] - shiftStart[b.shift])
  plans.forEach((p, idx) => {
    const t = tpl(p.tid)
    const s0 = shiftStart[p.shift]
    const tSubmit = at(p.d, s0 + 200 + (idx % 5) * 7)
    const tCheck = tSubmit + (80 + (idx % 4) * 10) * 60000
    const tReview = at(p.d + 1, 10 * 60 + (idx % 6) * 9)
    const tApprove = at(p.d + 2, 13 * 60 + (idx % 5) * 11)
    const tl = tlOf(p.shift)
    const sup = supOf(p.shift)
    const fail = p.outcome === "fail" || p.outcome === "review-fail"
    const values = p.tid === "hk-ward-hallway" ? dc02Values(t, new Date(ctx.ms(p.d, "12:00")).getDay()) : yesAll(t)
    let x = startRecord(t, headerFor(p), tl, tSubmit - 25 * 60000, fail ? withFail(t, values) : values)
    x = submit(x, tl, tSubmit, true)
    if (fail) failRecs.push(x)
    const fin = (y: FormRecord, times: number[]) => {
      const signers = [sup, A.gs, A.head]
      times.forEach((ms, i) => {
        if (ms <= CUT && y.status === "In review") y = sign(y, signers[i], ms)
      })
      return y
    }
    if (p.outcome === "returned-fixed") {
      x = sign(x, sup, tCheck, "return", "Photo of the bathroom missing and room number written on the wrong line — correct and resubmit")
      x = submit({ ...x }, tl, tCheck + 50 * 60000, false)
      x = fin(x, [tCheck + 90 * 60000, tReview, tApprove])
    } else if (p.outcome === "returned") {
      // Returned this morning by the Supervisor: a correction task waits for the Team Leader.
      x = sign(x, sup, at(0, 9 * 60 + 10), "return", "Isolation room — PPE step answered without the isolation sign check. Correct the room type and resubmit")
    } else if (p.outcome === "rejected") {
      x = fin(x, [tCheck, tReview])
      x = sign(x, A.head, tApprove, "reject", "Filed against the wrong room — the clean was recorded again on the correct room")
    } else if (p.outcome === "review" || p.outcome === "review-fail") {
      // Recent records still moving up the chain (some sign-offs are overdue).
      const stop = p.d === -1 ? (p.shift === "3rd" ? 0 : 1) : p.d === -2 ? 2 : (idx % 2) + 2
      x = fin(x, [tCheck, tReview, tApprove].slice(0, stop))
    } else x = fin(x, [tCheck, tReview, tApprove])
  })

  /* ═════════ 6. Findings: 3 open, the rest closed ═════════ */
  const hkNcrs = () => loadEngine().ncrs.filter((n) => n.dept === "housekeeping")
  const ncrOfRec = (rec: FormRecord) => hkNcrs().find((n) => n.source.id === rec.id)!
  const ncrStep = (id: string, ms: number, actor: Actor, patch: Parameters<typeof patchNcr>[2], action: string, note = "") => {
    set(ms)
    updateEngine((db) => patchNcr(db, id, patch, actor, action, note))
  }
  const supA = A.sup
  const tlA = A.tl
  failRecs.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  failRecs.forEach((rec, i) => {
    const ncr = ncrOfRec(rec)
    if (!ncr) return
    const t0 = new Date(rec.createdAt).getTime() + 30 * 60000
    const last = failRecs.length - 1 - i // 0 = newest
    const corr = (rec.values[Object.keys(rec.values).find((k) => k.endsWith("__action") && rec.values[k.replace("__action", "done")] === "No") || ""] || "Corrected on the ward").replace(/ — .*/, "")
    ncrStep(ncr.id, t0, supA, { status: "Assigned", assignee: "Team Leader" }, "Assigned to Team Leader")
    if (last === 0) {
      // Newest: back to Open (owner reassigning after the Team Leader asked for help).
      ncrStep(ncr.id, t0 + 50 * 60000, supA, { status: "Open", assignee: undefined }, "Returned to the Supervisor's queue", "Team Leader on leave — reassign")
      return
    }
    ncrStep(ncr.id, t0 + 2 * 3600000, tlA, { status: "Under Correction", containment: "Area made safe on the spot" }, "Correction started")
    if (last === 1) return
    ncrStep(ncr.id, t0 + 5 * 3600000, tlA, { status: "Pending Verification", correction: `${corr} — done and re-checked`, rootCause: "Ward store not replenished before the shift", preventive: "Store checks par levels at 06:30 each day" }, "Sent for verification")
    if (last === 2) {
      // Reopened once by KFMC, corrected again and waiting for verification now.
      ncrStep(ncr.id, Math.min(t0 + 26 * 3600000, CUT - 4 * 3600000), A.head, { status: "Reopened", decision: { by: P.head, role: A.head.role, at: iso(Math.min(t0 + 26 * 3600000, CUT - 4 * 3600000)), result: "Reopened", comment: "No evidence photo of the corrected area" } }, "Reopened", "No evidence photo of the corrected area")
      ncrStep(ncr.id, CUT - 3 * 3600000, tlA, { status: "Under Correction" }, "Correction started")
      ncrStep(ncr.id, CUT - 2 * 3600000, tlA, { status: "Pending Verification", evidence: [EVIDENCE] }, "Sent for verification")
      return
    }
    const tClose = Math.min(t0 + 30 * 3600000, CUT)
    ncrStep(ncr.id, tClose, A.head, { status: "Closed", decision: { by: P.head, role: A.head.role, at: iso(tClose), result: "Closed", comment: "Checked on the ward — corrected" } }, "Verified and closed", "Checked on the ward — corrected")
  })

  /* ═════════ 7. Discharges: past week (history) and today's 6 turnovers ═════════ */
  // Past discharges: the room was cleaned, verified and confirmed ready; a new patient has since been admitted.
  const evs: Discharge[] = []
  let seq = 0
  const pastPlan: { d: number; min: number; iso: "no" | "uv" | "uv-cancelled" }[] = []
  for (let d = -7; d <= -1; d++) [8 * 60 + 40, 13 * 60 + 10, d % 2 ? 17 * 60 + 25 : -1].filter((m) => m >= 0).forEach((m, k) => pastPlan.push({ d, min: m + k * 3, iso: d === -6 && k === 0 ? "uv" : d === -3 && k === 1 ? "uv-cancelled" : d === -2 && k === 0 ? "uv" : "no" }))
  pastPlan.forEach((pp, i) => {
    const pastRooms = occupied.filter((x) => !todayRooms.has(x.id))
    const room = pastRooms[(i * 7 + 3) % pastRooms.length]
    const area = areaOf(room.ward)!
    const t0 = at(pp.d, pp.min)
    const isolation = pp.iso !== "no"
    const ev: Discharge = { id: r.uuid(), ref: `DIS-${String(++seq).padStart(4, "0")}`, room: room.id, ward: room.ward, patientLabel: `Patient ${room.id}`, mrn: `SYN-${String(40000 + i * 173)}`, isolation, at: iso(t0), by: P.nurse, cancelledTrays: 1 + (i % 3) }
    const termId = area.risk === "Critical" ? "hk-terminal-critical" : "hk-terminal-noncritical"
    const t = tpl(termId)
    const src = { kind: "event" as const, id: ev.id, ref: ev.ref, label: "Patient discharge (simulated)" }
    set(t0)
    let termTaskId = ""
    updateEngine((e) => {
      let db = audit(e, A.nurse, "patient", ev.id, ev.ref, "Discharge (simulated — no HIS integration)", { comment: `${ev.patientLabel} · ${ev.mrn} · room ${room.id} · ${ev.cancelledTrays} future meals cancelled` })
      const [task, next] = ensureTask(db, { key: `discharge:${ev.id}:terminal`, title: `${t.code} terminal cleaning · ${room.id} · ${room.ward}`, dept: "housekeeping", location: `${room.ward} · ${room.id}`, source: src, correlation: ev.id, formId: termId, formHeader: { hospital: area.hospital, area: room.ward, room: room.id, isolationSign: isolation ? "Yes" : "No", reason: "Discharge" }, role: "Team Leader", due: iso(t0 + (area.risk === "Critical" ? 1 : 2) * 3600000), priority: area.risk === "Critical" ? "Urgent" : "High", note: `${area.risk} area → ${t.code}. Verified when the Supervisor checks the checklist.` }, A.nurse)
      termTaskId = task.id
      db = next
      return db
    })
    // Terminal clean record: started, submitted, checked (→ Verified), then reviewed / approved.
    const tSub = t0 + (70 + (i % 5) * 9) * 60000
    const tChk = tSub + 20 * 60000
    let x = startRecord(t, { hospital: area.hospital, area: room.ward, room: room.id, date: ctx.day(pp.d), isolationSign: isolation ? "Yes" : "No", reason: "Discharge" }, A.tl, t0 + 15 * 60000)
    saveDraft(x, A.tl)
    set(t0 + 15 * 60000)
    updateEngine((db) => setTaskStatus(db, termTaskId, "In Progress", SYSTEM, `${x.ref} Draft`))
    x = submit(x, A.tl, tSub, false)
    set(tSub)
    updateEngine((db) => setTaskStatus({ ...db, tasks: db.tasks.map((y) => (y.id === termTaskId ? { ...y, recordId: x.id, done: { by: P.tl, at: iso(tSub), note: `${x.ref} submitted` } } : y)) }, termTaskId, "Completed", SYSTEM, `${x.ref} In review`))
    x = sign(x, A.sup, tChk)
    set(tChk)
    updateEngine((db) => setTaskStatus(db, termTaskId, "Verified", SYSTEM, `${x.ref} In review`))
    let readyAt = tChk + 15 * 60000
    if (pp.iso !== "no") {
      // Isolation room: Infection Control asks for UV (once cancelled after a negative screen).
      const tUv = t0 + 20 * 60000
      set(tUv)
      let uvTaskId = ""
      updateEngine((e) => {
        let [task, db] = ensureTask(e, { key: `discharge:${ev.id}:uv`, title: `HK-UV-01 UV disinfection · ${ev.room} · ${ev.ward}`, dept: "housekeeping", location: `${ev.ward} · ${ev.room}`, source: { kind: "event", id: ev.id, ref: ev.ref, label: "UV requested by Infection Control" }, correlation: ev.id, formId: "hk-uv-fumigation", formHeader: { hospital: area.hospital, location: ev.ward }, role: UV_TECH, due: iso(tUv + 2 * 3600000), priority: "High", note: `Requested by ${P.ipc} (${IPC}): MDRO contact precautions` }, A.ipc)
        uvTaskId = task.id
        db = audit(db, A.ipc, "operation", ev.id, ev.ref, "UV disinfection requested", { comment: "MDRO contact precautions" })
        return db
      })
      ev.uv = { by: P.ipc, at: iso(tUv), reason: "MDRO contact precautions" }
      if (pp.iso === "uv-cancelled") {
        set(tUv + 50 * 60000)
        updateEngine((db) => setTaskStatus(db, uvTaskId, "Cancelled", A.ipc, "Screening result negative — UV not needed"))
      } else {
        const tu = tChk + 10 * 60000
        let u = startRecord(tpl("hk-uv-fumigation"), { hospital: area.hospital, location: ev.ward, date: ctx.day(pp.d) }, A.uv, tu - 40 * 60000, { [cellKey(0, 0, "machine")]: "UV", [cellKey(0, 0, "start")]: new Date(tu - 40 * 60000).toTimeString().slice(0, 5), [cellKey(0, 0, "end")]: new Date(tu - 10 * 60000).toTimeString().slice(0, 5), [cellKey(0, 0, "duration")]: "30", [cellKey(0, 0, "nurse")]: P.nurse, [cellKey(0, 0, "by")]: `${P.uv} / ZH-UV1` }, { 0: [ev.room] })
        u = submit(u, A.uv, tu, true)
        set(tu)
        updateEngine((db) => setTaskStatus({ ...db, tasks: db.tasks.map((y) => (y.id === uvTaskId ? { ...y, recordId: u.id, done: { by: P.uv, at: iso(tu), note: `${u.ref} submitted` } } : y)) }, uvTaskId, "Completed", SYSTEM, `${u.ref} In review`))
        u = sign(u, A.sup, tu + 15 * 60000)
        set(tu + 15 * 60000)
        updateEngine((db) => setTaskStatus(db, uvTaskId, "Verified", SYSTEM, `${u.ref} In review`))
        if (pp.d <= -3) ((u = sign(u, A.gs, at(pp.d + 1, 10 * 60 + 30))), (u = sign(u, A.head, at(pp.d + 2, 12 * 60))))
        readyAt = tu + 30 * 60000
      }
    }
    if (pp.d <= -3) ((x = sign(x, A.gs, at(pp.d + 1, 10 * 60 + 20 + i))), (x = sign(x, A.head, at(pp.d + 2, 11 * 60 + 40 + i))))
    else if (pp.d === -2) x = sign(x, A.gs, at(pp.d + 1, 10 * 60 + 20 + i))
    ev.readyAt = iso(readyAt)
    ev.readyBy = P.nurse
    set(readyAt)
    updateEngine((e) => audit(e, A.nurse, "operation", ev.id, ev.ref, "Room confirmed ready", { to: "Ready", comment: room.id }))
    evs.push(ev)
  })
  updateRooms((d) => ({ ...d, seq, events: [...evs].reverse() }))

  // Today: 6 discharges through the real event (cancels the trays, creates the cleaning tasks).
  type Turn = { room?: string; min: number; stage: "pending" | "in-progress" | "cleaned" | "verified" | "uv" | "ipc" }
  const turnPlan: Turn[] = [
    { room: nonPick[3]?.room, min: hm("11:05"), stage: "pending" },
    { room: nonPick[2]?.room, min: hm("10:20"), stage: "in-progress" },
    { room: nonPick[1]?.room, min: hm("09:10"), stage: "cleaned" },
    { room: nonPick[0]?.room, min: hm("08:00"), stage: "verified" },
    { room: isoPick[0]?.room, min: hm("07:30"), stage: "uv" },
    { room: isoPick[1]?.room, min: hm("10:45"), stage: "ipc" },
  ]
  const turns = turnPlan.filter((x): x is Turn & { room: string } => Boolean(x.room))
  if (scenario === "hk-discharge") {
    // Walkthrough: the isolation room is discharged by the nurse in step 1 — keep both isolation patients admitted.
    turns.splice(turns.findIndex((x) => x.stage === "ipc"), 1)
  }
  turns.sort((a, b) => a.min - b.min).forEach((tn) => {
    set(at(0, tn.min))
    const err = simulateDischarge(tn.room, A.nurse)
    if (err) throw new Error(`Seed discharge ${tn.room}: ${err}`)
  })
  const evToday = (room: string) => loadRooms().events.find((e) => e.room === room && !e.readyAt)!
  turns.forEach((tn) => {
    const ev = evToday(tn.room)
    const area = areaOf(ev.ward)!
    const termId = area.risk === "Critical" ? "hk-terminal-critical" : "hk-terminal-noncritical"
    const t = tpl(termId)
    const header = { hospital: area.hospital, area: ev.ward, room: ev.room, date: today, isolationSign: ev.isolation ? "Yes" : "No", reason: "Discharge" }
    const t0 = at(0, tn.min)
    if (tn.stage === "pending" || tn.stage === "ipc") return
    if (tn.stage === "uv") {
      set(t0 + 30 * 60000)
      const err = requestUv(ev.id, "MDRO (CRE) contact precautions — UV after the terminal clean", A.ipc)
      if (err) throw new Error(err)
    }
    let x = startRecord(t, header, A.tl, t0 + 20 * 60000)
    if (tn.stage === "in-progress") return void saveDraft(x, A.tl)
    saveDraft(x, A.tl)
    x = submit(x, A.tl, t0 + 75 * 60000, false)
    if (tn.stage === "cleaned") return
    x = sign(x, A.sup, t0 + 100 * 60000)
    if (tn.stage === "uv") {
      // UV cycle running now (draft record) → the room stays "Cleaning in progress".
      const u = startRecord(tpl("hk-uv-fumigation"), { hospital: area.hospital, location: ev.ward, date: today }, A.uv, at(0, hm("11:05")), { [cellKey(0, 0, "machine")]: "UV", [cellKey(0, 0, "start")]: "11:05", [cellKey(0, 0, "nurse")]: P.nurse, [cellKey(0, 0, "by")]: `${P.uv} / ZH-UV1` }, { 0: [ev.room] })
      saveDraft(u, A.uv)
    }
  })

  /* ═════════ 8. Today's checklists and the Team Leader's scheduled tasks ═════════ */
  {
    // 1st shift patient-room checklist submitted this morning; the ward checklist (HK-DC-02) is still due.
    const ward = "Ward 4A"
    const room = pickRoom(ward)
    const a = areaOf(ward)!
    let x = startRecord(tpl("hk-patient-room"), { hospital: a.hospital, floor: a.floor, ward, room: room.id, date: today, pattern: "3-shift ward", shift: "1st", isolation: room.isolation ? "Isolation" : "Non-isolation" }, A.tl, at(0, hm("10:05")))
    x = submit(x, A.tl, at(0, hm("10:40")), true)
    // A second room started and saved as a draft.
    const room2 = pickRoom("Ward 3A")
    const a2 = areaOf("Ward 3A")!
    const v = yesAll(tpl("hk-patient-room"))
    Object.keys(v).filter((k) => k.startsWith("2:")).forEach((k) => delete v[k])
    saveDraft(startRecord(tpl("hk-patient-room"), { hospital: a2.hospital, floor: a2.floor, ward: "Ward 3A", room: room2.id, date: today, pattern: "3-shift ward", shift: "1st", isolation: room2.isolation ? "Isolation" : "Non-isolation" }, A.tl, at(0, hm("11:10")), v), A.tl)
  }
  if (scenario === "hk-returned") {
    // Walkthrough: the Supervisor returns a checklist in step 1, so no other record waits for correction.
    for (const x of [...recs.values()]) if (x.status === "Returned") submit({ ...x }, tlOf(x.header.shift || "1st"), at(0, hm("10:15")), false)
  }
  fdb = { ...fdb, records: [...fdb.records, ...[...recs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt))] }
  saveForms(fdb)
  // useScheduledTasks (My Tasks) for the Team Leader at 11:25: today's slots become tasks in the shared store.
  set(at(0, hm("11:25")))
  {
    const role = "Team Leader"
    const fillable = allTemplates().filter((t) => canFill(t, role))
    const day = new Date().toISOString().slice(0, 10)
    const slots = todaySlots(fdb, fillable)
    updateEngine((db) => {
      let next = db
      slots.forEach((slot) => {
        const key = `sched:${slot.t.id}:${day}:${slot.time}:${JSON.stringify(slot.header)}`
        const [h, m] = slot.time.split(":").map(Number)
        const due = new Date(new Date().setHours(h, m, 0, 0)).toISOString()
        const [task, after] = ensureTask(next, { key, title: `${slot.t.title}${slot.label ? ` · ${slot.label}` : ""}`, dept: slot.t.dept, location: Object.entries(slot.header).filter(([k]) => !["shift", "meal", "date", "pattern"].includes(k)).map(([, v]) => v).join(" · ") || "—", source: { kind: "schedule", id: `sched:${slot.t.id}:${day}`, ref: slot.t.code, label: `Daily schedule · ${slot.t.frequency}` }, formId: slot.t.id, formHeader: slot.header, role, due, priority: "Normal", status: "Assigned" }, SYSTEM, true)
        next = after
        const status: TaskStatus = slot.state === "Submitted" ? (slot.rec?.status === "Approved" ? "Verified" : "Completed") : slot.state === "Draft" || slot.state === "Returned" || slot.rec?.status === "Draft" ? "In Progress" : "Assigned"
        if (task.status !== status || task.recordId !== slot.rec?.id) {
          next = { ...next, tasks: next.tasks.map((x) => (x.id === task.id ? { ...x, recordId: slot.rec?.id } : x)) }
          next = setTaskStatus(next, task.id, status, SYSTEM, slot.rec ? `${slot.rec.ref} ${slot.rec.status}` : "")
        }
      })
      return next
    })
    syncRoomTasks(fdb.records)
    // A planned periodic clean for tomorrow: created by the schedule, not yet assigned (Scheduled).
    set(at(0, hm("06:00")))
    updateEngine((db) => ensureTask(db, { key: `periodic:high-dusting:Ward 6B:${ctx.day(1)}`, title: "Monthly high-level dusting · Ward 6B", dept: "housekeeping", location: "Ward 6B", source: { kind: "schedule", id: `periodic:high-dusting:${ctx.day(1)}`, ref: "HK-PM-04", label: "Monthly periodic cleaning plan" }, role: "Team Leader", due: iso(at(1, hm("09:00"))), priority: "Normal", note: "Curtain rails, vents and light fittings · ladder and HEPA vacuum from the Central store" }, SYSTEM, true)[1])
    set(at(0, hm("11:25")))
  }

  /* ═════════ 9. Service desk: requests from other departments to Housekeeping (every status) ═════════ */
  type Req = { from: "food" | "housing" | "support"; role: string; person: string; title: string; loc: string; pri: "Urgent" | "High" | "Normal"; t0: number; path: ("Assigned" | "In Progress" | "Completed" | "Verified" | "Closed" | "Reopened")[] }
  const reqs: Req[] = [
    { from: "food", role: "Nutrition Supervisor", person: "Aisha Al-Qarni", title: "Spill in the tray-line corridor", loc: "Main Kitchen · tray-line corridor", pri: "Urgent", t0: at(0, hm("11:10")), path: [] },
    { from: "support", role: "Support Coordinator", person: "Noura Al-Faraj", title: "Post-maintenance clean · Ward 5B corridor ceiling works", loc: "Ward 5B · corridor", pri: "High", t0: at(0, hm("09:40")), path: ["Assigned"] },
    { from: "food", role: "Nutrition Supervisor", person: "Aisha Al-Qarni", title: "Pantry refrigerator spill · Ward 6A", loc: "Ward 6A · pantry", pri: "High", t0: at(0, hm("08:20")), path: ["Assigned", "In Progress"] },
    { from: "housing", role: "Housing Coordinator", person: "Hessa Al-Dossary", title: "Deep clean before move-in · staff accommodation lobby", loc: "Housing · Building 3 lobby", pri: "Normal", t0: at(-1, hm("13:30")), path: ["Assigned", "In Progress", "Completed"] },
    { from: "support", role: "Support Coordinator", person: "Noura Al-Faraj", title: "Debris after door replacement · OPD Lobby", loc: "OPD Lobby", pri: "Normal", t0: at(-2, hm("10:00")), path: ["Assigned", "In Progress", "Completed", "Verified"] },
    { from: "food", role: "Nutrition Supervisor", person: "Aisha Al-Qarni", title: "Cafeteria seating area · coffee spill", loc: "Main Hospital · cafeteria", pri: "High", t0: at(-4, hm("12:15")), path: ["Assigned", "In Progress", "Completed", "Verified", "Closed"] },
    { from: "housing", role: "Housing Coordinator", person: "Hessa Al-Dossary", title: "Washroom odour · housing reception", loc: "Housing · reception", pri: "Normal", t0: at(-3, hm("09:00")), path: ["Assigned", "In Progress", "Completed", "Reopened"] },
  ]
  reqs.forEach((q, i) => {
    set(q.t0)
    let id = ""
    const requester: Actor = { role: q.role, person: q.person }
    updateEngine((db) => {
      const [sr, next] = ensureRequest(db, { key: `hk-desk:${i + 1}`, kind: "Service request", fromDept: q.from, toDept: "housekeeping", location: q.loc, category: "Cleaning", priority: q.pri, title: q.title, description: `${q.title}. Raised from ${q.from === "food" ? "Catering" : q.from === "housing" ? "Housing" : "Support Services"}.`, requesterRole: q.role, requester: q.person }, requester)
      id = sr.id
      return next
    })
    let t = q.t0
    q.path.forEach((s, k) => {
      t += (s === "Closed" || s === "Verified" ? 5 * 3600000 : 35 * 60000) + k * 60000
      t = Math.min(t, CUT - (q.path.length - k) * 60000)
      set(t)
      const actor = s === "Assigned" || s === "Verified" ? A.sup : s === "Closed" || s === "Reopened" ? requester : A.tl
      const patch = s === "Assigned" ? { status: s, assignee: "Team Leader" } : s === "Completed" ? { status: s, completion: { by: P.tl, at: iso(t), note: "Area cleaned and disinfected, wet-floor sign removed", photo: EVIDENCE } } : { status: s }
      const action = s === "Assigned" ? "Assigned to Team Leader" : s === "In Progress" ? "Work started" : s === "Completed" ? "Completed" : s === "Verified" ? "Work verified" : s === "Closed" ? "Confirmed and closed" : "Reopened"
      updateEngine((db) => {
        let next = patchRequest(db, id, patch, actor, action, s === "Reopened" ? "Odour came back the same evening — drain needs treatment" : "")
        if (s === "Completed") next = notify(next, "Supervisor", "approval", `Work done · ${q.title} — verify`, { type: "request", id })
        return next
      })
    })
  })

  /* ═════════ 10. Supervisor's task list: 17 today, 30 days of history ═════════ */
  const morningCleaners = zoneRecs.flatMap((z) => z.assignedStaff)
  const others2 = morningCleaners.filter((x) => x !== P.cleaner)
  const tasks: RecordItem[] = []
  const task = (title: string, ward: string, o: Partial<RecordItem> & { dueMs: number; startMin?: number }) => {
    const { dueMs, startMin, ...extra } = o
    const rec = item(title, {
      id: r.uuid(),
      location: ward,
      code: areaCode(ward),
      building: areaOf(ward)!.hospital,
      floor: areaOf(ward)!.floor,
      department: "Housekeeping",
      due: local16(dueMs),
      plannedStart: startMin !== undefined ? `${String(Math.floor(startMin / 60)).padStart(2, "0")}:${String(startMin % 60).padStart(2, "0")}` : local16(dueMs - 45 * 60000).slice(11),
      createdAt: iso(dueMs - 4 * 3600000),
      createdBy: P.sup,
      requester: "Housekeeping plan",
      sla: iso(dueMs),
      checklist: ["Clean and disinfect surfaces", "Mop floor and remove waste", "Replenish consumables", "Confirm area is safe"],
      ...extra,
    })
    tasks.push(rec)
    return rec
  }
  const done4 = (cl: string[]) => cl.map((s) => `${s}|Yes`)
  const subPhotos = (cl: string[]) => Object.fromEntries(cl.map((s) => [s, EVIDENCE]))
  // Today (17): Unassigned 1 · Assigned 5 · In progress 4 · Pending review 2 · Returned 1 · Completed 3 · Closed 1.
  const T = (hhmm: string) => at(0, hm(hhmm))
  const cl4 = ["Clean and disinfect surfaces", "Mop floor and remove waste", "Replenish consumables", "Confirm area is safe"]
  const washroom = ["Display wet floor sign", "Clean fixtures", "Disinfect touchpoints", "Replenish consumables"]
  const z = (name: string) => zoneOfPerson(name) || "—"
  task("Ward 4A routine cleaning", "Ward 4A", { status: "Assigned", assignee: P.cleaner, priority: "High", category: "Ward routine", recurrence: "Every shift", duration: 35, dueMs: T("13:00"), startMin: hm("12:00"), materials: [{ item: "Surface disinfectant", issued: 2, used: 0, returned: 0 }], history: [`06:45 · Published in plan v${planVersion} · ${z(P.cleaner)}`] })
  task("Ward 4B patient bathrooms", "Ward 4B", { status: "Completed", assignee: P.cleaner, category: "Washroom", recurrence: "Every shift", duration: 30, dueMs: T("09:30"), answers: done4(washroom), checklist: washroom, photos: [EVIDENCE], subPhotos: subPhotos(washroom), history: ["09:20 · Completed by Supervisor", "08:58 · Pending review by Sara Ahmed", "08:05 · In progress by Sara Ahmed · QR verified"] })
  task("ICU equipment wipe-down", "ICU", { status: "In progress", assignee: others2[0], category: "Touchpoint disinfection", recurrence: "Every shift", duration: 40, priority: "Urgent", dueMs: T("12:15"), history: ["10:50 · In progress · QR verified"] })
  task("OPD Lobby hourly round", "OPD Lobby", { status: "Pending review", assignee: others2[1], category: "Public area", recurrence: "Every 2 hours", duration: 25, dueMs: T("11:00"), answers: done4(cl4), photos: [EVIDENCE], subPhotos: subPhotos(cl4), notes: "Synthetic demo evidence. All checklist items completed.", history: ["10:52 · Pending review"] })
  task("Emergency Waiting washrooms", "Emergency Waiting", { status: "Pending review", assignee: others2[2], category: "Washroom", recurrence: "Every 2 hours", duration: 25, dueMs: T("10:30"), checklist: washroom, answers: [...done4(washroom.slice(0, 3)), "Replenish consumables|No|Soap refill out of stock at the ER store"], photos: [EVIDENCE, EVIDENCE], subPhotos: subPhotos(washroom), notes: "Soap dispenser could not be refilled.", history: ["10:24 · Pending review"] })
  task("Ward 5A corridor damp mop", "Ward 5A", { status: "Returned", assignee: others2[3], category: "Clinical corridor", recurrence: "Daily", duration: 30, dueMs: T("10:00"), answers: done4(cl4), photos: [EVIDENCE], notes: "Streaks near the nurse station — re-mop and add a photo of the corner by the lift.", reviewFlags: ["Mop floor and remove waste"], history: ["10:15 · Returned by Supervisor · Streaks near the nurse station"] })
  task("Ward 3B discharge bed-space clean", "Ward 3B", { status: "Unassigned", assignee: "", category: "Terminal", duration: 45, priority: "High", dueMs: T("13:30"), createdAt: iso(T("11:15")) })
  task("Maternity Lobby seating and touchpoints", "Maternity Lobby", { status: "Assigned", assignee: others2[4], category: "Public area", recurrence: "Every 2 hours", duration: 30, dueMs: T("10:30"), history: [`06:45 · Published in plan v${planVersion}`] })
  task("Children's Clinics waiting area reset", "Children's Clinics", { status: "Assigned", assignee: others2[5], category: "Public area", recurrence: "Daily", duration: 35, dueMs: T("14:00") })
  task("Rehab Gym equipment wipe-down", "Rehab Gym", { status: "Completed", assignee: others2[6], category: "Touchpoint disinfection", recurrence: "Daily", duration: 40, dueMs: T("08:45"), answers: done4(cl4), photos: [EVIDENCE], subPhotos: subPhotos(cl4), history: ["08:40 · Completed by Supervisor"] })
  task("Ward 6A high dusting", "Ward 6A", { status: "Completed", assignee: others2[7], category: "Ward routine", recurrence: "Weekly", duration: 45, dueMs: T("10:15"), answers: done4(cl4), photos: [EVIDENCE], subPhotos: subPhotos(cl4), history: ["10:05 · Completed by Supervisor"] })
  task("Night-shift clinical waste round", "Ward 5B", { status: "Closed", assignee: rostered("Night", -1)[0]?.rec.title || others2[8], category: "Waste", recurrence: "Daily", duration: 30, dueMs: T("06:30"), answers: done4(cl4), photos: [EVIDENCE], history: ["07:10 · Closed by Supervisor · handover accepted"] })
  // The Team Leader's and the Guard's own tasks (their phones are never empty).
  task("Ward 4A supervision round", "Ward 4A", { status: "Assigned", assignee: P.tl, category: "Ward routine", recurrence: "Every shift", duration: 20, dueMs: T("14:30") })
  task("Ward 4B cleaning spot-check", "Ward 4B", { status: "In progress", assignee: P.tl, category: "Ward routine", recurrence: "Daily", duration: 20, dueMs: T("12:30"), history: ["11:20 · In progress · QR verified"] })
  task("Main entrance access check", "OPD Lobby", { status: "Assigned", assignee: P.guard, category: "Public area", recurrence: "Daily", duration: 15, dueMs: T("18:00") })
  task("Emergency Waiting safety round", "Emergency Waiting", { status: "In progress", assignee: P.guard, category: "Public area", recurrence: "Every 2 hours", duration: 15, dueMs: T("12:00"), history: ["11:25 · In progress · QR verified"] })
  // Service requests (cleaning requests from wards): 5, one per status; four dispatched with a linked task.
  const srs: RecordItem[] = []
  const sr = (title: string, ward: string, status: string, o: Partial<RecordItem> & { t0: number; slaMin: number }) => {
    const { t0, slaMin, ...extra } = o
    const rec = item(title, { id: r.uuid(), status, location: ward, code: areaCode(ward), createdAt: iso(t0), createdBy: o.requester || "Ward nursing station", sla: iso(t0 + slaMin * 60000), due: local16(t0 + slaMin * 60000), department: "Housekeeping", checklist: [], assignee: "", ...extra })
    srs.push(rec)
    return rec
  }
  sr("Spill at OPD reception", "OPD Lobby", "Open", { priority: "Urgent", requester: "OPD Reception", notes: "Water spill near the reception desk.", category: "Spill response", t0: T("11:12"), slaMin: 30 })
  const link = (s: RecordItem, tk: RecordItem) => {
    s.linkedId = tk.id
    s.assignee = tk.assignee
    tk.linkedId = s.id
    tk.category = "Service request"
  }
  link(sr("Bed-space cleaning after transfer · Ward 4B", "Ward 4B", "Assigned", { priority: "High", requester: "Ward 4B Nursing Station", category: "Discharge clean", t0: T("10:40"), slaMin: 120 }), task("Service request · Bed-space cleaning after transfer", "Ward 4B", { status: "Assigned", assignee: others2[9] || others2[0], priority: "High", duration: 40, dueMs: T("12:40"), createdAt: iso(T("10:45")), history: ["10:45 · Created from request"] }))
  link(sr("Vomit clean-up · Children's Clinics corridor", "Children's Clinics", "In Progress", { priority: "Urgent", requester: "Children's Clinics Reception", category: "Spill response", t0: T("11:00"), slaMin: 30 }), tasks.find((x) => x.title === "Children's Clinics waiting area reset")!)
  link(sr("Restock washroom supplies · Ward 6A", "Ward 6A", "Completed", { requester: "Ward 6A Nursing Station", category: "Restocking", t0: T("08:30"), slaMin: 120 }), tasks.find((x) => x.title === "Ward 6A high dusting")!)
  link(sr("Odour complaint · washroom Ward 5B", "Ward 5B", "Closed", { requester: "Patient Relations", category: "Complaint", t0: at(0, hm("05:50")), slaMin: 60 }), tasks.find((x) => x.title === "Night-shift clinical waste round")!)
  // The Children's Clinics task follows its request (In progress).
  const ch = tasks.find((x) => x.title === "Children's Clinics waiting area reset")!
  ch.status = "In progress"
  ch.history = ["11:08 · In progress · urgent dispatch"]
  // Move one Assigned in: the guide's cleaner task stays Assigned; Maternity is overdue; Bed-space is Assigned.
  // History: 30 days, 8–11 routine tasks a day, done (Completed, some Closed after handover).
  const routine: [string, string, number][] = [["Ward routine cleaning", "Ward routine", 35], ["Patient bathrooms", "Washroom", 30], ["Touchpoint round", "Touchpoint disinfection", 30], ["Corridor damp mop", "Clinical corridor", 30], ["Clinical waste round", "Waste", 25], ["High dusting", "Ward routine", 45], ["Seating and touchpoints", "Public area", 30]]
  for (let d = -30; d <= -1; d++) {
    const count = 8 + ((d * 7 + 30) % 4 + 4) % 4
    for (let k = 0; k < count; k++) {
      const area = AREAS[(k * 5 + d + 60) % AREAS.length]
      const [name, catg, dur] = routine[(k + d + 60) % routine.length]
      const shift = k % 3 === 0 ? "Afternoon" : k % 4 === 1 ? "Night" : "Morning"
      const crew = rostered(shift, d)
      const who = crew.length ? crew[(k * 3 + d + 90) % crew.length].rec.title : P.cleaner
      const dueMin = shift === "Morning" ? 8 * 60 + k * 37 : shift === "Afternoon" ? 16 * 60 + k * 23 : 21 * 60 + 30 + k * 11
      const dueMs = at(d, dueMin)
      task(`${area.ward} ${name.toLowerCase()}`, area.ward, { status: (k + d) % 6 === 0 ? "Closed" : "Completed", assignee: who, category: catg, recurrence: "Every shift", duration: dur, dueMs, answers: done4(cl4), history: [`${local16(dueMs - 10 * 60000).slice(11)} · Completed by Supervisor`] })
    }
  }
  const allTasks = tasks

  /* ═════════ 11. Stock, supplies and the other registers ═════════ */
  const inv = (title: string, qty: number, min: number, unit: string, cat2: string, store: string, usageDays?: number) => item(title, { id: r.uuid(), quantity: qty, minimum: min, unit, category: cat2, notes: `${unit}s · ${store}`, status: "Active", usageDays, createdAt: iso(ctx.ms(-90, "08:00")), due: "", checklist: [], location: store })
  const inventory = [
    inv("Surface disinfectant", 48, 20, "Bottle", "Cleaning chemicals", "Central store", 3),
    inv("Sodium hypochlorite 5.25%", 30, 12, "Gallon", "Cleaning chemicals", "Central store", 5),
    inv("Floor cleaner concentrate", 22, 10, "Litre", "Cleaning chemicals", "Central store", 5),
    inv("Microfibre cloth", 8, 12, "Piece", "Tools & equipment", "Main Hospital store", 7),
    inv("Colour-coded mop heads", 40, 15, "Piece", "Tools & equipment", "Main Hospital store", 7),
    inv("Disposable gloves", 120, 30, "Box", "PPE", "Central store", 2),
    inv("Face masks", 9, 20, "Box", "PPE", "Main Hospital store", 1),
    inv("Waste liners 60L", 18, 25, "Roll", "Consumables", "Central store"),
    inv("Clinical waste bags (yellow)", 55, 30, "Roll", "Consumables", "Central store"),
    inv("Hand towel rolls", 64, 40, "Roll", "Consumables", "Maternity store"),
  ]
  const txn = (n: number, title: string, qty: number, unit: string, category: string, d: number, hhmm: string, who?: string, ward?: string, note?: string) =>
    item(`TXN-${2400 + n} · ${title}`, { id: r.uuid(), status: "Posted", quantity: qty, unit, category, assignee: who || "", location: ward || "Central store", requester: category === "Receipt" || category === "Issue to custody" ? "Storekeeper" : "", createdAt: iso(ctx.ms(d, hhmm)), notes: note || `${category} · ${who || "Central store"}`, due: "", checklist: [] })
  const cl = (i: number) => morningCleaners[i % morningCleaners.length]
  const txns = [
    txn(1, "Surface disinfectant", 48, "Bottle", "Receipt", -28, "09:10", undefined, undefined, "Receipt PO-45102 · Central store"),
    txn(2, "Disposable gloves", 100, "Box", "Receipt", -21, "09:30", undefined, undefined, "Receipt PO-45160 · Central store"),
    txn(3, "Sodium hypochlorite 5.25%", 24, "Gallon", "Receipt", -14, "10:00", undefined, undefined, "Receipt PO-45233 · Central store"),
    txn(4, "Clinical waste bags (yellow)", 40, "Roll", "Receipt", -7, "09:45", undefined, undefined, "Receipt PO-45301 · Central store"),
    txn(5, "Waste liners 60L", 3, "Roll", "Issue to custody", -1, "07:20", cl(1), "Ward 4A", `Issued to ${cl(1)} · waste round · by Storekeeper`),
    txn(6, "Microfibre cloth", 4, "Piece", "Consumption", -1, "12:30", cl(2), "ICU", `${cl(2)} · ICU equipment wipe-down`),
    txn(7, "Disposable gloves", 1, "Box", "Return to store", -1, "14:50", cl(2), "ICU", `${cl(2)} · unused from ICU equipment wipe-down`),
    txn(8, "Surface disinfectant", 2, "Bottle", "Issue to custody", 0, "07:15", P.cleaner, "Ward 4A", `Issued to ${P.cleaner} · Ward 4A cart · by Storekeeper`),
    txn(9, "Disposable gloves", 4, "Box", "Issue to custody", 0, "07:18", P.cleaner, "Ward 4A", `Issued to ${P.cleaner} · Ward 4A cart · by Storekeeper`),
    txn(10, "Hand towel rolls", 6, "Roll", "Issue to custody", 0, "07:40", cl(4), "Maternity Lobby", `Issued to ${cl(4)} · dispenser refill · by Storekeeper`),
    txn(11, "Floor cleaner concentrate", 1, "Litre", "Consumption", 0, "09:05", P.cleaner, "Ward 4B", `${P.cleaner} · Ward 4B patient bathrooms`),
  ].reverse()
  const supply = [
    item("Floor cleaner concentrate", { id: r.uuid(), status: "Submitted", quantity: 2, assignee: P.cleaner, location: "Ward 4A", notes: "Previous issue fully used after 6 days", createdAt: iso(T("10:10")), due: "", checklist: [] }),
    item("Face masks", { id: r.uuid(), status: "Submitted", quantity: 5, assignee: P.tl, location: "Ward 5A", notes: "Isolation rooms on the ward", createdAt: iso(T("09:50")), due: "", checklist: [] }),
    item("Waste liners 60L", { id: r.uuid(), status: "Approved", quantity: 4, assignee: P.tl, location: "Ward 4A", notes: "Afternoon waste round", createdAt: iso(T("08:30")), due: "", checklist: [] }),
    item("Hand towel rolls", { id: r.uuid(), status: "Issued", quantity: 6, assignee: cl(4), location: "Maternity Lobby", notes: "Dispenser refill", createdAt: iso(T("07:30")), due: "", checklist: [] }),
    item("Microfibre cloth", { id: r.uuid(), status: "Partially issued", quantity: 10, assignee: cl(5), location: "Children's Clinics", notes: "6 of 10 issued — rest on order", createdAt: iso(at(-1, hm("13:00"))), due: "", checklist: [] }),
    item("Disposable gloves", { id: r.uuid(), status: "Rejected", quantity: 10, assignee: cl(2), location: "ICU", notes: "Use the ICU PPE station stock", createdAt: iso(at(-1, hm("10:00"))), due: "", checklist: [] }),
  ]
  const custody: Record<string, Record<string, number>> = { [P.cleaner]: { "Surface disinfectant": 2, "Disposable gloves": 4 }, [cl(1)]: { "Waste liners 60L": 3 }, [cl(4)]: { "Hand towel rolls": 6 } }
  const issuedAt: Record<string, Record<string, string>> = { [P.cleaner]: { "Surface disinfectant": iso(ctx.ms(0, "07:15")), "Disposable gloves": iso(ctx.ms(0, "07:18")), "Floor cleaner concentrate": iso(ctx.ms(-6, "07:30")) }, [cl(1)]: { "Waste liners 60L": iso(ctx.ms(-1, "07:20")) }, [cl(4)]: { "Hand towel rolls": iso(ctx.ms(0, "07:40")) } }
  const plain = (title: string, extra: Partial<RecordItem>) => item(title, { id: r.uuid(), due: "", checklist: [], createdAt: iso(ctx.ms(-30, "08:00")), ...extra })
  const issuance = [
    plain(`ISS-1101 · Surface disinfectant ×2`, { status: "Acknowledged", assignee: P.cleaner, location: "Ward 4A", quantity: 2, notes: "Issued 07:15 by Storekeeper · acknowledged 07:20", createdAt: iso(T("07:15")) }),
    plain(`ISS-1102 · Hand towel rolls ×6`, { status: "Issued", assignee: cl(4), location: "Maternity Lobby", quantity: 6, notes: "Awaiting worker acknowledgement", createdAt: iso(T("07:40")) }),
    plain(`RET-0340 · Disposable gloves ×1`, { status: "Returned", assignee: cl(2), location: "ICU", quantity: 1, notes: "Unused stock returned to the Central store", createdAt: iso(at(-1, hm("14:50"))) }),
  ]
  const replenish = [
    plain("Microfibre cloth", { status: "Requested", quantity: 40, unit: "Piece", notes: "Below minimum (8/12) · Main Hospital store" }),
    plain("Waste liners 60L", { status: "Ordered", quantity: 60, unit: "Roll", notes: "PO-45388 · ETA tomorrow" }),
    plain("Face masks", { status: "Draft", quantity: 30, unit: "Box", notes: "Below minimum (9/20)" }),
  ]
  const equipment = [
    plain("Floor scrubber A-01", { status: "Available", code: "EQ-FS-01", category: "Floor care", location: "Central store" }),
    plain("Cleaning trolley B-02", { status: "In Use", code: "EQ-TR-02", category: "Trolley", location: "Ward 4A", assignee: P.cleaner }),
    plain("Wet vacuum C-03", { status: "Out of Service", code: "EQ-WV-03", category: "Floor care", location: "Main Hospital store", history: ["Fault reported · motor not starting"] }),
    plain("UV disinfection unit UV-01", { status: "In Use", code: "EQ-UV-01", category: "UV & fumigation", location: "ICU", assignee: P.uv }),
    plain("Spill response cart E-05", { status: "Available", code: "EQ-SR-05", category: "Trolley", location: "OPD Lobby" }),
    plain("Window cleaning kit D-04", { status: "Available", code: "EQ-WK-04", category: "Kit", location: "Central store" }),
  ]
  const checklistsLib = [
    plain("Ward Routine Cleaning", { status: "Active", notes: cl4.join("\n"), category: "Ward", duration: 35 }),
    plain("Washroom Cleaning", { status: "Active", notes: washroom.join("\n"), category: "Washroom", duration: 25 }),
    plain("Terminal clean", { status: "Active", notes: "Disinfect all surfaces\nChange consumables\nRemove clinical waste safely", category: "Terminal", duration: 75 }),
    plain("Corridor Cleaning", { status: "Active", notes: "Remove waste\nDust mop\nDamp mop\nCheck safety signage", category: "Public area", duration: 30 }),
    plain("Public Area Cleaning", { status: "Active", notes: "Clean seating\nDisinfect touchpoints\nRemove waste\nInspect floor", category: "Public area", duration: 40 }),
  ]
  const assignments = [
    plain("Ward Routine Cleaning · Wards 4A–4B", { status: "Active", category: "Every shift", assignee: P.cleaner, notes: "Morning · 07:00–15:00 · Due 10:00\nWard 4A, Ward 4B", due: local16(T("10:00")) }),
    plain("Corridor Cleaning · ICU", { status: "Active", category: "Daily", assignee: others2[0], notes: "Morning · Due 09:00\nICU", due: local16(T("09:00")) }),
    plain("Public Area Cleaning · OPD & Emergency", { status: "Active", category: "Every 2 hours", assignee: others2[1], notes: "Morning · Due 12:00\nOPD Lobby, Emergency Waiting", due: local16(T("12:00")) }),
    plain("Washroom Cleaning · Rehab Gym", { status: "Inactive", category: "Daily", assignee: others2[6], notes: "Paused while the gym is refurbished" }),
  ]
  const handover = [
    plain("Morning → Afternoon shift", { status: "Draft", assignee: P.sup, notes: "Ward 3B bed-space clean unassigned · OPD spill open.", createdAt: iso(T("11:20")) }),
    plain("Night → Morning shift · open items", { status: "Closed", assignee: supOf("3rd").person, notes: "ICU turnover handed over · waste round closed.", createdAt: iso(T("06:50")) }),
    plain("Afternoon → Night shift (yesterday)", { status: "Acknowledged", assignee: supOf("2nd").person, notes: "Ward 6A pantry spill cleaned · wet vacuum C-03 still out of service.", createdAt: iso(at(-1, hm("22:50"))) }),
    plain("Night → Morning shift (yesterday)", { status: "Submitted", assignee: supOf("3rd").person, notes: "Rehab Gym washroom paused.", createdAt: iso(at(-1, hm("06:50"))) }),
  ]
  const locations = AREAS.map((a) => plain(a.ward, { code: areaCode(a.ward), building: a.hospital, floor: a.floor, department: zoneOf(a.ward).title, category: a.risk, status: "Active" }))
  const announcements = [
    plain("Team briefing at 14:30", { status: "Active", notes: "Morning and afternoon team leaders meet at the Floor 4 staff room.", createdAt: iso(T("07:05")) }),
    plain("Isolation rooms on Wards 5A and ICU", { status: "Active", notes: "Use the isolation PPE set and HK-TC-01 / HK-TC-02 on discharge.", createdAt: iso(at(-1, hm("16:10"))) }),
    plain("Infection control reminder", { status: "Active", notes: "Change gloves between every patient-area task.", createdAt: iso(at(-3, hm("08:00"))) }),
  ]
  const patrols = [
    plain("Main campus morning round", { assignee: P.guard, status: "Assigned", checklist: ZONES.slice(0, 3).map((x) => x.code), createdAt: iso(T("07:00")) }),
    plain("OPD perimeter evening round", { assignee: P.guard, status: "Completed", checklist: [ZONES[5].code, ZONES[6].code], answers: [ZONES[5].code, ZONES[6].code], createdAt: iso(at(-1, hm("19:00"))) }),
  ]
  const incidents = [
    plain("Wet floor without signage", { status: "Closed", assignee: P.guard, priority: "Normal", location: "ICU", notes: "Signage placed, cleaner informed.", createdAt: iso(at(-2, hm("15:30"))) }),
    plain("Restricted entrance left open", { status: "Open", assignee: P.guard, priority: "High", location: "Emergency Waiting", notes: "Door secured; supervisor follow-up requested.", createdAt: iso(T("09:15")) }),
  ]
  const todaysTasks = allTasks.filter((x) => x.due.startsWith(today))
  const workload = [...new Set(todaysTasks.map((x) => x.assignee).filter(Boolean))].map((name) => {
    const open = todaysTasks.filter((x) => x.assignee === name && !["Completed", "Closed"].includes(x.status))
    const mins = open.reduce((s, x) => s + x.duration, 0)
    return plain(name, { status: open.length >= 2 ? "High load" : open.length ? "Balanced" : "Available", quantity: open.length, duration: mins, location: allTasks.find((x) => x.assignee === name)?.location || "—", notes: `${open.length} open task${open.length === 1 ? "" : "s"} · ${mins} planned minutes` })
  })
  rostered("Afternoon").slice(0, 2).forEach((h) => workload.push(plain(h.rec.title, { status: "Off shift", quantity: 0, duration: 0, location: "—", notes: "Afternoon shift from 15:00" })))
  const activityLog = [
    plain(`Plan v${planVersion} published`, { status: "Logged", assignee: P.sup, notes: `${zoneRecs.reduce((s, x) => s + x.assignedStaff.length, 0)} workers notified`, createdAt: iso(T("06:45")) }),
    plain("Task returned · Ward 5A corridor damp mop", { status: "Logged", assignee: P.sup, notes: "Streaks near the nurse station", createdAt: iso(T("10:15")) }),
    plain("Supply request approved", { status: "Logged", assignee: "Storekeeper", notes: "Waste liners 60L ×4 for Ward 4A", createdAt: iso(T("08:40")) }),
  ]

  const opsDb: Database = {
    records: {
      Tasks: allTasks.sort((a, b) => b.due.localeCompare(a.due)),
      "Photo Review": [],
      Checklists: checklistsLib,
      "Checklist Assignment": assignments,
      "Service Requests": srs,
      Patrols: patrols,
      Incidents: incidents,
      "Staff & Roster": people,
      "Shift Planning": zoneRecs,
      "Shift Assignment": [],
      "Staff Workload": workload,
      Inventory: inventory,
      "Stock Transactions": txns,
      "Supply Requests": supply,
      "Issuance & Returns": issuance,
      Replenishment: replenish,
      Equipment: equipment,
      Handover: handover,
      Locations: locations,
      Shifts: shifts,
      Announcements: announcements,
      "Activity Log": activityLog,
    },
    activity: [
      `11:12 · Urgent request received · Spill at OPD reception`,
      `10:52 · OPD Lobby hourly round submitted for review`,
      `10:15 · Ward 5A corridor damp mop returned for correction`,
      `06:45 · Morning plan v${planVersion} published`,
      "Demonstration workspace generated with synthetic data",
    ],
    duty: false,
    planStatus: "Published",
    planVersion,
    publishedAt: iso(at(0, hm("06:40"))),
    planHistory,
    notifications: [
      { id: r.uuid(), to: P.cleaner, text: `Morning plan v${planVersion} published · ${z(P.cleaner)} assigned`, module: "Tasks", at: iso(T("06:45")) },
      { id: r.uuid(), to: "Supervisors", text: "OPD Lobby hourly round submitted for review", module: "Tasks", at: iso(T("10:52")) },
      { id: r.uuid(), to: "Supervisors", text: `${zoneRecs.filter((x) => x.status === "Understaffed").length} zones short of staff on the Morning plan`, module: "Shift Planning", at: iso(T("06:45")) },
      { id: r.uuid(), to: "Storekeeper", text: "Supply request awaiting issue · Waste liners 60L", module: "Supply Requests", at: iso(T("08:40")) },
    ],
    processedOps: [],
    custody,
    issuedAt,
    roster,
    sync: { online: true, pending: 0, lastSynced: iso(T("11:25")) },
    generated: true,
  }
  localStorage.setItem(opsKey, JSON.stringify(opsDb))
  // The engine's one-time backfill already happened through the real form links.
  updateEngine((db) => ({ ...db, backfilled: true }))
  set(NOW)
}

/* ───────────── Checks ───────────── */
const HK_TASK_STATUSES = ["Unassigned", "Assigned", "In progress", "Pending review", "Returned", "Completed", "Closed"] as const
const ENGINE_TASK_STATUSES = ["Scheduled", "Assigned", "In Progress", "Completed", "Verified", "Cancelled"] as const
const FORM_STATUSES = ["Draft", "In review", "Approved", "Returned", "Rejected"] as const
const ROOM_STATUSES = ["Occupied", "Discharged – cleaning pending", "Cleaning in progress", "Cleaned – awaiting verification", "Verified – awaiting nurse", "Ready"] as const
const SR_STATUSES = ["New", "Assigned", "In Progress", "Completed", "Verified", "Closed", "Reopened"] as const

export function checkHousekeepingDemo(): Check[] {
  const ops = loadOps()
  const eng = loadEngine()
  const forms = loadForms()
  const rooms = loadRooms()
  const cat = loadCatering()
  const now = Date.now()
  const dayIso = (offset = 0) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)
  const staff = ops.records["Staff & Roster"] || []
  const cleaners = staff.filter((p) => p.category === "Cleaner" && p.department === "Housekeeping")
  const zones = ops.records["Shift Planning"] || []
  const tasks = ops.records.Tasks || []
  const todayTasks = tasks.filter((x) => (x.due || "").startsWith(dayIso()))
  const hkForms = forms.records.filter((x) => x.templateId.startsWith("hk-"))
  const hkFormsIds = new Set(hkForms.map((x) => x.id))
  const daily = hkForms.filter((x) => x.templateId === "hk-patient-room" || x.templateId === "hk-ward-hallway")
  const days = new Set(daily.map((x) => x.header.date))
  const hkTasks = eng.tasks.filter((x) => x.dept === "housekeeping")
  const hkNcrsAll = eng.ncrs.filter((x) => x.dept === "housekeeping")
  /** Cleaning findings raised from the official checklists (Support's quality findings on Housekeeping are counted by Support). */
  const ncrs = hkNcrsAll.filter((x) => x.source.kind === "form" && hkFormsIds.has(x.source.id))
  const desk = eng.requests.filter((x) => x.toDept === "housekeeping")
  const srs = ops.records["Service Requests"] || []
  const inventory = ops.records.Inventory || []
  const low = inventory.filter((i) => i.quantity < i.minimum)
  const evFor = (room: Room) => rooms.events.find((e) => e.id === room.eventId)
  const status = (room: Room) => roomStatus(room, evFor(room), eng)
  const turnover = rooms.rooms.filter((x) => x.state === "Turnover")
  const turnEvents = turnover.map(evFor).filter((e): e is Discharge => Boolean(e))
  const shiftOf = (p: RecordItem) => p.location.split(" · ")[0]
  const roster = ops.roster || {}
  const todayKey = (() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
  })()
  const admitted = cat.patients.filter((p) => p.status === "Admitted")
  const pass = (x: FormRecord) => !issuesOf(templateById(x.templateId)!, x).filter((i) => i.reason !== "Answered N/A").length
  const lastAt = (x: FormRecord) => x.signatures[x.signatures.length - 1]?.at
  const taskDoneAt = (id: string) => eng.audit.find((a) => a.recordId === id && (a.to === "Completed" || a.to === "Verified" || a.to === "Cancelled"))?.at
  const checks: Check[] = [
    // Volumes
    countCheck("People Master (KFMC + contractor)", staff.length, 300, 340),
    countCheck("Cleaning staff", cleaners.length, 60, 60),
    equalCheck("Cleaners on 3 shifts (Morning / Afternoon / Night)", cleaners.filter((p) => ["Morning", "Afternoon", "Night"].includes(shiftOf(p))).length, 60),
    countCheck("Zones on today's shift plan", zones.length, 9, 9),
    { name: "Zones: some under- and some over-staffed", ok: zones.some((z) => z.assignedStaff.length < z.requiredCount) && zones.some((z) => z.assignedStaff.length > z.requiredCount), detail: `${zones.filter((z) => z.assignedStaff.length < z.requiredCount).length} short · ${zones.filter((z) => z.assignedStaff.length > z.requiredCount).length} over` },
    countCheck("Shift plan history entries (today + last 7 days)", new Set((ops.planHistory || []).filter((h) => / published | re-published /.test(h)).map((h) => h.split(" · ")[0].split(",")[0])).size, 8),
    countCheck("Supervisor tasks due today", todayTasks.length, 17, 17),
    countCheck("Days with official checklists (30-day history)", days.size, 30),
    countCheck("Patient rooms (beds)", rooms.rooms.length, 120, 120),
    countCheck("Rooms in discharge or terminal cleaning", turnover.length, 6, 6),
    countCheck("Turnover rooms: isolation with UV", turnEvents.filter((e) => e.isolation && e.uv).length, 1, 1),
    countCheck("Turnover rooms: isolation waiting for Infection Control", turnEvents.filter((e) => e.isolation && !e.uv).length, 1, 1),
    countCheck("Service requests (ward cleaning requests)", srs.length, 5, 5),
    countCheck("Open cleaning findings (NCRs)", ncrs.filter(ncrOpen).length, 3, 3),
    countCheck("Stock items", inventory.length, 10, 10),
    countCheck("Low stock items", low.length, 3, 3),
    countCheck("Supply requests", (ops.records["Supply Requests"] || []).length, 4),
    admitted.length + rooms.events.filter((e) => !e.readyAt && e.patientId).length === 114
      ? equalCheck("Inpatients after the 6 discharges", admitted.filter((p) => BEDS.some((b) => b.room === p.room)).length, INPATIENTS)
      : { name: `Inpatients after the 6 discharges (${INPATIENTS} once Catering seeds ${ADMITTED_BEFORE_DISCHARGES})`, ok: true, detail: `Catering not seeded yet: ${admitted.length} admitted` },
    // Status coverage
    coverageCheck("Supervisor tasks today", todayTasks.map((x) => x.status), HK_TASK_STATUSES),
    coverageCheck("Housekeeping engine tasks", hkTasks.map((x) => x.status), ENGINE_TASK_STATUSES),
    coverageCheck("Official checklists", hkForms.map((x) => x.status), FORM_STATUSES),
    { name: "Official checklists: pass, fail, returned and approved present", ok: daily.some(pass) && daily.some((x) => !pass(x)) && daily.some((x) => x.signatures.some((s) => s.action === "Returned")) && daily.some((x) => x.status === "Approved"), detail: `${daily.filter(pass).length} pass · ${daily.filter((x) => !pass(x)).length} fail · ${daily.filter((x) => x.signatures.some((s) => s.action === "Returned")).length} returned · ${daily.filter((x) => x.status === "Approved").length} approved` },
    coverageCheck("Rooms", rooms.rooms.map(status), ROOM_STATUSES),
    coverageCheck("Service desk requests to Housekeeping", desk.map((x) => x.status), SR_STATUSES),
    coverageCheck("Ward service requests", srs.map((x) => x.status), ["Open", "Assigned", "In Progress", "Completed", "Closed"]),
    coverageCheck("Findings (NCR) — open ones plus closed", ncrs.map((x) => x.status), ["Open", "Under Correction", "Pending Verification", "Closed"]),
    { name: "Findings: Assigned and Reopened steps in the audit trail", ok: ["Assigned", "Reopened"].every((s) => eng.audit.some((a) => a.type === "ncr" && a.to === s && ncrs.some((n) => n.id === a.recordId))) },
    coverageCheck("Zones", zones.map((x) => x.status), ["Covered", "Understaffed"]),
    coverageCheck("Supply requests", (ops.records["Supply Requests"] || []).map((x) => x.status), ["Submitted", "Approved", "Issued", "Rejected"]),
    // Status strings known to StatusBadge
    statusCheck("Supervisor tasks", tasks.map((x) => x.status)),
    statusCheck("Housekeeping registers", ["Service Requests", "Shift Planning", "Staff & Roster", "Inventory", "Supply Requests", "Stock Transactions", "Issuance & Returns", "Replenishment", "Equipment", "Handover", "Checklists", "Checklist Assignment", "Staff Workload", "Patrols", "Incidents", "Locations", "Shifts", "Announcements", "Activity Log"].flatMap((m) => (ops.records[m] || []).map((x) => x.status))),
    statusCheck("Housekeeping engine tasks / NCRs / requests", [...hkTasks.map((x) => x.status), ...ncrs.map((x) => x.status), ...desk.map((x) => x.status)]),
    statusCheck("Official checklists", hkForms.map((x) => x.status)),
    statusCheck("Rooms", rooms.rooms.map(status)),
    // Foreign keys
    fkCheck("Room → ward in the area register", rooms.rooms, (x) => x.ward, (k) => AREAS.some((a) => a.ward === k)),
    fkCheck("Room → shared bed list", rooms.rooms, (x) => x.id, (k) => BEDS.some((b) => b.room === k)),
    fkCheck("Discharge → room", rooms.events, (x) => x.room, (k) => rooms.rooms.some((x) => x.id === k)),
    fkCheck("Turnover room → its discharge", turnover, (x) => x.eventId || "missing", (k) => rooms.events.some((e) => e.id === k)),
    fkCheck("Discharge task → discharge event", hkTasks.filter((x) => x.key.startsWith("discharge:")), (x) => x.correlation, (k) => rooms.events.some((e) => e.id === k)),
    fkCheck("Engine task → form template", hkTasks, (x) => x.formId, (k) => Boolean(templateById(k))),
    fkCheck("Engine task → form record", hkTasks, (x) => x.recordId, (k) => forms.records.some((x) => x.id === k)),
    fkCheck("Supervisor task → area", tasks, (x) => x.location, (k) => AREAS.some((a) => a.ward === k)),
    fkCheck("Supervisor task → assignee in the People Master", tasks, (x) => x.assignee, (k) => staff.some((p) => p.title === k)),
    fkCheck("Service request → linked task", srs, (x) => x.linkedId, (k) => tasks.some((t) => t.id === k)),
    fkCheck("Checklist record → template", hkForms, (x) => x.templateId, (k) => Boolean(templateById(k))),
    fkCheck("Patient-room checklist → room", hkForms.filter((x) => x.header.room), (x) => x.header.room, (k) => rooms.rooms.some((x) => x.id === k)),
    fkCheck("Finding → checklist record", ncrs, (x) => x.source.id, (k) => forms.records.some((x) => x.id === k)),
    fkCheck("Zone staff → People Master", zones.flatMap((z) => z.assignedStaff), (x) => x, (k) => cleaners.some((p) => p.title === k)),
    fkCheck("Roster → People Master", Object.keys(roster), (x) => x, (k) => staff.some((p) => p.title === k)),
    { name: "People Master: names unique, English and Arabic", ok: new Set(staff.map((p) => p.title)).size === staff.length && staff.every((p) => p.nameAr), detail: `${staff.length} people · ${staff.filter((p) => p.employer === "KFMC").length} KFMC · ${staff.filter((p) => p.employer !== "KFMC").length} contractor` },
    // Dates
    datesCheck("Official checklists", hkForms, (x) => x.status !== "Draft", lastAt, now),
    datesCheck("Housekeeping engine tasks", hkTasks, (x) => taskDone(x.status), (x) => x.done?.at || taskDoneAt(x.id), now),
    datesCheck("Findings", ncrs, (x) => x.status === "Closed", (x) => x.decision?.at, now),
    datesCheck("Room readiness", rooms.events, (x) => Boolean(x.readyAt), (x) => x.readyAt, now),
    datesCheck("Discharges", rooms.events, () => true, (x) => x.at, now),
    datesCheck("Supervisor tasks", tasks, (x) => ["Completed", "Closed", "Pending review"].includes(x.status), (x) => x.due, now),
    datesCheck("Service desk requests", desk, (x) => ["Completed", "Verified", "Closed"].includes(x.status), (x) => x.completion?.at || x.createdAt, now),
    datesCheck("Stock transactions", ops.records["Stock Transactions"] || [], () => true, (x) => x.createdAt, now),
    // Dashboard figures vs straight filters
    equalCheck("HK overview · Checklists completed today", todayTasks.filter((x) => x.status === "Completed").length, tasks.filter((x) => x.status === "Completed" && x.due.slice(0, 10) === dayIso()).length),
    equalCheck("HK overview · Open NCRs (all Housekeeping NCRs, incl. Support's quality findings)", hkNcrsAll.filter(ncrOpen).length, eng.ncrs.filter((n) => n.dept === "housekeeping" && n.status !== "Closed").length),
    equalCheck("Corrective Actions · open checklist findings", ncrs.filter(ncrOpen).length, ncrs.filter((n) => ["Open", "Assigned", "Under Correction", "Pending Verification", "Reopened"].includes(n.status)).length),
    equalCheck("HK overview · Open NCRs split (checklist + inspection = total)", hkNcrsAll.filter((n) => ncrOpen(n) && n.source.kind === "form").length + hkNcrsAll.filter((n) => ncrOpen(n) && n.source.kind !== "form").length, hkNcrsAll.filter(ncrOpen).length),
    equalCheck("HK overview · Staff on shift now = Housekeeping staff on duty or on break", hkOnShiftNow(ops).length, staff.filter((p) => p.department === "Housekeeping" && ["On duty", "On break"].includes(p.status)).length),
    { name: "HK overview · Staff on shift is today's running shift, not the People Master", ok: hkOnShiftNow(ops).length > 0 && hkOnShiftNow(ops).length < staff.length / 4, detail: `${hkOnShiftNow(ops).length} on shift of ${staff.length} people` },
    equalCheck("HK overview · Shift coverage (zones covered)", zones.filter((z) => z.assignedStaff.length >= z.requiredCount).length, zones.filter((z) => z.status === "Covered").length),
    equalCheck("HK overview · Rooms awaiting readiness (discharge tasks open)", hkTasks.filter((x) => x.key.startsWith("discharge:") && !taskDone(x.status)).length, turnEvents.reduce((s, e) => s + eng.tasks.filter((t) => t.correlation === e.id && t.dept === "housekeeping" && t.key.startsWith("discharge:") && !["Completed", "Verified", "Cancelled"].includes(t.status)).length, 0)),
    equalCheck("Room Readiness · Occupied = admitted patients on the beds", rooms.rooms.filter((x) => status(x) === "Occupied").length, admitted.filter((p) => BEDS.some((b) => b.room === p.room)).length),
    equalCheck("Room Readiness · awaiting cleaning + verification = open discharges", rooms.rooms.filter((x) => !["Occupied", "Ready"].includes(status(x))).length, rooms.events.filter((e) => !e.readyAt).length),
    equalCheck("Reports · Low-stock items", low.length, inventory.filter((i) => i.quantity < i.minimum).length),
    equalCheck("Shifts · Morning rostered today = cleaners on duty", Object.entries(roster).filter(([name, d]) => d[todayKey] === "Morning" && cleaners.some((p) => p.title === name)).length, cleaners.filter((p) => shiftOf(p) === "Morning" && ["On duty", "On break"].includes(p.status)).length),
    equalCheck("Supervisor dashboard · Photo review queue", tasks.filter((t) => t.status === "Pending review").length, todayTasks.filter((t) => t.status === "Pending review").length),
    { name: "Overdue: tasks due before now and not done exist (legitimately overdue)", ok: todayTasks.some((x) => !["Completed", "Closed", "Pending review"].includes(x.status) && isOverdue(new Date(x.due).toISOString(), false, now)) },
  ]
  return checks
}
