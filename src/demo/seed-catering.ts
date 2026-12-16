/**
 * Demo data: Catering (Round 3 brief §1.2).
 *
 * Built through the app's own functions in the order the screens call them, with the clock set before
 * each step: patients on the shared beds, approved menu options for the 7 cycle days, 40 stock lots from
 * real deliveries (OPRP-RF-01), formula feeds, and today's Daily Catering Operation with Breakfast
 * delivered, Lunch cooking and Dinner still in the menu round. The plan is released meal by meal (the app's
 * "release again" path): Breakfast at 04:45, Lunch after its 10:00 cut-off; Dinner's demand stays open until
 * its 15:00 cut-off, so patients are still choosing.
 *
 * History is lighter: the 30 days before today are built as closed, KFMC-verified operations with their
 * batches, trays, trolleys and approved readings (raw records matching the types, the counts frozen with
 * the app's servedCounts), and July → the month before last have verified day counts only, for the monthly
 * extract. Eight findings come from real failed readings / receipts / a tray-line block and are moved
 * through every NCR state with the same calls as the Corrective Actions screen.
 */
import type { Check } from "./checks"
import { countCheck, coverageCheck, datesCheck, equalCheck, fkCheck, statusCheck } from "./checks"
import type { SeedCtx } from "./context"
import { ADMITTED_BEFORE_DISCHARGES, BEDS, DISCHARGES, INPATIENTS } from "./shared"
import {
  COURSES,
  CYCLE,
  FACILITY,
  KITCHEN,
  CONTRACTOR,
  MEALS,
  TTT_REASONS,
  WARDS,
  changeDiet,
  courseOfRecipe,
  createOperation,
  cycleDay,
  defaultsFor,
  dietOf,
  issueFefo,
  loadCatering,
  loadDemand,
  menuDayFor,
  nurseAcknowledge,
  optionsFor,
  recipeOf,
  saveSelection,
  scanAssemble,
  sessionMenu,
  setTray,
  trayBlocker,
  updateCatering,
  collectionAlerts,
  decideLot,
  type Batch,
  type CateringDb,
  type DemandRow,
  type Meal,
  type MenuCourse,
  type MenuDay,
  type Operation,
  type Patient,
  type ReceiptLine,
  type Tray,
  type Trolley,
} from "../catering-data"
import { closeMenuRound, demoFillReadings, fileDispatchRecord, fileFormRecord, fileTrolleyRecord, finalizeDemand, receiveDelivery, releasePlan, syncPlanTasks, dayTracker } from "../catering-forms"
import { advanceFeed, ensureFeeds, orderFormula, recordReturned, costSummary } from "../catering-extra"
import { categoryOf, servedCounts, verifiedDays, monthKpis, VERIFIER } from "../certification"
import { audit, ensureTask, loadEngine, notify, patchNcr, updateEngine, SYSTEM, type Actor, type Ncr } from "../engine"
import { accountFor } from "../departments"
import { cellIssue, cellKey, colsOf, currentRevision, defOf, issuesOf, limitOf, loadForms, nextRef, ownersOf, rowsOf, saveForms, signRecord, templateById, type Column, type FormRecord, type FormTemplate, type Signature } from "../forms-data"
import { onFormSigned } from "../form-links"
import { loadEvents } from "../event-log"
import { loadHousing } from "../housing-data"
import { loadEntitlements, type Entitlement } from "../events"

/* ───────────── People ───────────── */
const who = (role: string): Actor => ({ role, person: accountFor(role)?.person || role })
const CHEF = () => who("Head Chef")
const TECH = () => who("Diet Technician")
const SERVER = () => who("Food Server")
const NUTSUP = () => who("Nutrition Supervisor")
const DIETITIAN = () => who("Clinical Dietitian")
const NURSE = () => who("Ward Nurse")
const STORE = () => who("Food Storekeeper")
const FSS = () => who("Food Safety Specialist")
const SECTION = () => who(VERIFIER)
const FORMULA = () => who("Formula Room Technician")

/** Lunch dishes the ICU (soft / puree diets) is served from — released first so the ICU trolley goes early. */
const EARLY = new Set(["diet-chicken", "steamed-veg", "puree-soup", "custard"])
/** Beds left empty (6 = 120 − 114); historic discharges and today's transfer used some of them. */
const EMPTY_BEDS = ["ICU-12", "4A-14", "5A-14", "3B-13", "6A-13"]
/** Past days of closed, verified operations (planned demand, verified served counts, waste, staff meals, cold rooms). */
const HISTORY_DAYS = 30
/**
 * The most recent of those days also keep every batch, tray, trolley and per-meal reading. Older days keep the
 * planned demand and the verified counts only — browser storage (~5 MB for every department) can't hold a month of trays.
 */
const TRAY_DAYS = 1
const FOOD_SCENARIOS = ["food-lunch", "food-receiving", "food-finding", "food-extract"]

const SUPPLIER: Record<string, string> = {
  "Chicken breast": "Al-Watania Poultry",
  "Fish fillet": "Gulf Seafood",
  Eggs: "Gulf Dairy Co.",
  "Fresh milk": "Gulf Dairy Co.",
  "Mixed vegetables": "Al-Watania Farms",
  Cucumber: "Al-Watania Farms",
  Tomato: "Al-Watania Farms",
  Apples: "Fresh Fruit Co.",
  Oranges: "Fresh Fruit Co.",
}
const DRY = ["Rice (basmati)", "Lentils", "Oats", "Flour", "Fava beans (dry)", "Custard powder", "Jelly powder"]
const DRY_QTY: Record<string, number> = { "Rice (basmati)": 100, Lentils: 30, Oats: 20, Flour: 40, "Fava beans (dry)": 30, "Custard powder": 8, "Jelly powder": 8 }
const DRY_SUPPLIER = "Al-Walimah Trading"

/* ───────────── Small helpers ───────────── */
const iso = () => new Date().toISOString()
const hhmm = (d: Date) => d.toTimeString().slice(0, 5)
const plusMin = (t: string, m: number) => {
  const [h, mm] = t.split(":").map(Number)
  const x = h * 60 + mm + m
  return `${String(Math.floor(x / 60) % 24).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`
}
const oralOf = (t: Tray) => !["Not eligible", "Cancelled"].includes(t.status)

/** An in-limit value for one cell (same rules as the app's demo readings). */
function passing(ctx: SeedCtx, t: FormTemplate, rec: Pick<FormRecord, "values" | "header" | "extraRows">, s: number, r: number, col: Column, time: string): string {
  const row = rowsOf(t, rec, s)[r]
  if (col.type === "yesno") return (col.flagOn || (t.sections[s].inverted?.includes(row) ? ["Yes"] : ["No"])).includes("Yes") ? "No" : "Yes"
  if (col.type === "date") return ctx.day(60)
  if (col.type === "time") return col.within ? plusMin(rec.values[cellKey(s, r, col.within.from)] || time, 12) : time
  if (col.type === "select" || col.type === "rating") return (col.options || []).find((o) => !col.flagOn?.includes(o)) || ""
  if (col.type === "sumna") return "S"
  if (col.type !== "temp" && col.type !== "number") return ""
  const l = limitOf(t, rec, s, r, col)
  const jitter = ctx.rng.int(0, 4) / 2
  const n = l.min !== undefined && l.max !== undefined ? (l.min + l.max) / 2 : l.min !== undefined ? l.min + (col.type === "temp" ? 4 + jitter : 1) : l.max !== undefined ? l.max - (l.max > 1 ? 1 + jitter : 0) : col.type === "temp" ? 3 + jitter : ctx.rng.int(1, 6)
  return String(Math.round(n * 10) / 10)
}
/** Fills every reading cell of the given rows (all rows when none given) with in-limit values. */
function fillRows(ctx: SeedCtx, t: FormTemplate, header: Record<string, string>, extraRows: Record<number, string[]>, time: string, only?: (s: number, row: string) => boolean, base: Record<string, string> = {}): Record<string, string> {
  const values = { ...base }
  t.sections.forEach((_, s) => {
    const rec = { values, header, extraRows }
    rowsOf(t, rec, s).forEach((row, r) => {
      if (only && !only(s, row)) return
      const cols = colsOf(t, rec, s)
      // Selectors other limits depend on first, then plain cells, then times within another time.
      const order = [...cols.filter((c) => cols.some((x) => x.limitsBy?.key === c.key)), ...cols.filter((c) => !cols.some((x) => x.limitsBy?.key === c.key))].sort((a, b) => Number(Boolean(a.within)) - Number(Boolean(b.within)))
      order.forEach((col) => {
        const k = cellKey(s, r, col.key)
        if (col.default || (values[k] || "").trim()) return
        const v = passing(ctx, t, { values, header, extraRows }, s, r, col, time)
        if (v) values[k] = v
        if (cellIssue(t, { values, header, extraRows }, s, r, col)) delete values[k]
      })
    })
  })
  return values
}
/** Signs a record up the chain (steps from its current step up to `upTo`, exclusive), as the app's signers do. */
function signUp(recId: string, upTo = 99) {
  let db = loadForms()
  for (;;) {
    const cur = db.records.find((x) => x.id === recId)
    if (!cur || cur.status !== "In review" || cur.step >= upTo) break
    const t = templateById(cur.templateId, cur.rev)!
    const role = t.chain[cur.step]?.roles[0]
    if (!role) break
    const actor = who(role)
    const [next, err] = signRecord(t, cur, actor, "approve")
    if (err) break
    db = { ...db, records: db.records.map((x) => (x.id === next.id ? next : x)) }
    saveForms(db)
    onFormSigned(cur, next, actor)
    db = loadForms()
  }
}
const ncrsOf = (recordId: string): Ncr[] => loadEngine().ncrs.filter((n) => n.source.id === recordId || n.correlation === recordId)
const patch = (n: Ncr, p: Partial<Ncr>, actor: Actor, action: string, comment = "") => updateEngine((db) => patchNcr(db, n.id, p, actor, action, comment))
const at = (ctx: SeedCtx, offset: number, time: string) => {
  ctx.setTime(offset, time)
  return iso()
}

/* ───────────── Patients ───────────── */
type Seeded = { p: Patient; admit: number; discharge?: number }
function makePatients(ctx: SeedCtx): Seeded[] {
  const r = ctx.rng
  const free = new Set(EMPTY_BEDS)
  const beds = BEDS.filter((b) => !free.has(b.room))
  const out: Seeded[] = []
  const regular = ["normal", "normal", "normal", "normal", "normal", "high-fiber", "hcp", "restricted-salt", "restricted-fat", "low-fat", "low-sodium", "dm-low-salt", "dm-low-salt", "insulin", "renal-dialysis", "renal-9b", "soft", "soft-dm", "soft-cd", "puree"]
  const icu = ["soft", "puree", "soft-dm", "soft-renal", "soft-cd", "soft", "puree", "soft-dm"]
  let n = 0
  beds.forEach((b, i) => {
    let dietId = r.pick(regular)
    if (b.ward === "ICU") dietId = r.pick(icu)
    if (b.ward === "Ward 6A") dietId = r.chance(0.6) ? r.pick(["ped-1-3", "ped-7-12", "ped-7-12"]) : r.pick(regular)
    if (b.ward === "Ward 6B") dietId = r.chance(0.6) ? "postpartum" : r.pick(regular)
    const allergies = r.chance(0.13) ? [r.pick(["Egg", "Milk", "Gluten", "Fish", "Peanut", "Sesame", "Soy"])] : []
    const mrn = `SYN-${String(41200 + i * 17 + r.int(0, 9))}`
    const p: Patient = {
      id: `pt-${mrn.slice(4)}`,
      mrn,
      label: `Patient ${b.room}`,
      hospital: FACILITY,
      ward: b.ward,
      room: b.room,
      dietId,
      allergies,
      isolation: r.chance(b.ward === "ICU" ? 0.25 : 0.06),
      npo: false,
      companion: b.ward === "Ward 6B" && dietId === "postpartum" && r.chance(0.5) ? true : undefined,
      status: "Admitted",
      history: [],
    }
    out.push({ p, admit: -r.int(1, 26) })
    n++
  })
  // NPO: three ICU patients and one on Ward 3A (formula / tube feeds).
  out.filter((x) => x.p.ward === "ICU").slice(0, 3).forEach((x) => (x.p.npo = true))
  const w3 = out.find((x) => x.p.ward === "Ward 3A")!
  w3.p.npo = true
  // An egg allergy on a regular breakfast patient (the tray-line block below) — Ward 4B.
  const egg = out.find((x) => x.p.ward === "Ward 4B" && !x.p.npo && dietOf(x.p.dietId)!.texture !== "puree")!
  egg.p.allergies = ["Egg"]
  egg.p.dietId = "normal"
  // Historic discharges on the beds left empty.
  ;[["4A-14", "Ward 4A", -22, -9], ["5A-14", "Ward 5A", -18, -5], ["3B-13", "Ward 3B", -14, -3]].forEach(([room, ward, admit, dis], i) => {
    const p: Patient = { id: `pt-${38800 + i * 31}`, mrn: `SYN-${String(38800 + i * 31)}`, label: `Patient ${room}`, hospital: FACILITY, ward: String(ward), room: String(room), dietId: r.pick(regular), allergies: [], isolation: false, npo: false, status: "Discharged", history: [] }
    out.push({ p, admit: Number(admit), discharge: Number(dis) })
  })
  void n
  return out
}

/* ───────────── Menu options (7 cycle days) ───────────── */
function fromCycle(day: number, meal: Meal): MenuCourse[] {
  const ids = CYCLE[day][meal]
  return COURSES.map((course) => {
    const dishes = ids.filter((id) => courseOfRecipe(recipeOf(id)!) === course)
    return { course, choose: 1, dishes, defaultDish: dishes[0] }
  }).filter((c) => c.dishes.length)
}
function seedMenuDays(ctx: SeedCtx, skipToday: boolean) {
  const chef = CHEF()
  const diet = DIETITIAN()
  const todayDay = cycleDay(ctx.today)
  const days: MenuDay[] = []
  const auditRows: [string, string, string, string][] = []
  const make = (day: number, meal: Meal, status: MenuDay["status"], offset: number, comment?: string) => {
    const history: MenuDay["history"] = [{ at: at(ctx, offset, "10:00"), by: `${chef.person} (${chef.role})`, text: "Draft saved" }]
    if (status !== "Draft") history.push({ at: at(ctx, offset, "10:20"), by: `${chef.person} (${chef.role})`, text: "Submitted for approval" })
    if (status === "Approved") history.push({ at: at(ctx, offset + 1, "09:00"), by: `${diet.person} (${diet.role})`, text: "Approved per diet" })
    if (status === "Returned") history.push({ at: at(ctx, offset + 1, "09:30"), by: `${diet.person} (${diet.role})`, text: `Returned: ${comment}` })
    days.push({ id: crypto.randomUUID(), cycleDay: day, meal, courses: fromCycle(day, meal), status, comment: status === "Returned" ? comment : undefined, history })
    history.slice(1).forEach((h) => auditRows.push([`menu:${day}:${meal}`, `Menu day ${day + 1} ${meal}`, h.text, h.at]))
  }
  CYCLE.forEach((_, day) => MEALS.forEach((meal) => {
    if (skipToday && day === todayDay && meal === "Lunch") return
    make(day, meal, "Approved", -46 + day)
  }))
  // Ramadan options being prepared: one of each remaining state.
  make(0, "Iftar", "Approved", -12)
  make(1, "Iftar", "Submitted", -2)
  make(1, "Sahoor", "Returned", -4, "Add a soft option for diabetic patients before approval")
  make(2, "Iftar", "Draft", -1)
  updateCatering((db) => ({ ...db, menuDays: days }))
  updateEngine((e) => auditRows.reduce((n, [id, ref, text, when]) => {
    const actor = text.startsWith("Submitted") ? chef : diet
    const out = audit(n, actor, "operation", id, ref, text)
    return { ...out, audit: out.audit.map((a, i) => (i === 0 ? { ...a, at: when } : a)) }
  }, e))
}

/* ───────────── Stock: 40 lots from real deliveries ───────────── */
type Line = [item: string, qty: number, expiry: number, temp?: string]
function seedStock(ctx: SeedCtx) {
  const store = STORE()
  const receive = (offset: number, time: string, lines: Line[]) => {
    ctx.setTime(offset, time)
    const date = ctx.day(offset)
    const rl: ReceiptLine[] = lines.map(([item, qty, exp, temp]) => ({ item, qty, temp: temp ?? (DRY.includes(item) ? "" : String(2 + ctx.rng.int(0, 4) / 2)), expiry: ctx.day(exp), supplier: SUPPLIER[item] || DRY_SUPPLIER, prod: ctx.day(offset - 1) }))
    return receiveDelivery(rl, date, time, store)
  }
  const dry = (exp: number, scale = 1): Line[] => DRY.map((item) => [item, Math.round(DRY_QTY[item] * scale), exp])
  const recs: (FormRecord | null)[] = []
  recs.push(receive(-14, "08:10", dry(200)))
  recs.push(receive(-12, "08:05", [["Eggs", 360, 18]]))
  recs.push(receive(-10, "07:50", [["Apples", 20, 1], ["Oranges", 20, 1]]))
  const fishWarm = receive(-8, "07:40", [["Fish fillet", 12, 2, "7.5"]])
  recs.push(fishWarm)
  recs.push(receive(-6, "08:15", dry(250)))
  recs.push(receive(-4, "08:00", [["Eggs", 360, 10]]))
  recs.push(receive(-3, "07:05", [["Chicken breast", 30, 2]]))
  recs.push(receive(-3, "09:20", [["Apples", 20, 8], ["Oranges", 20, 8]]))
  recs.push(receive(-2, "07:35", [["Mixed vegetables", 30, 4]]))
  recs.push(receive(-2, "08:05", [["Fresh milk", 40, 3]]))
  recs.push(receive(-2, "09:40", [["Fish fillet", 15, 3]]))
  const chickenWarm = receive(-1, "07:10", [["Chicken breast", 25, 4], ["Chicken breast", 20, 5, "7.8"]])
  const dairy = receive(-1, "08:00", [["Eggs", 360, 14], ["Fresh milk", 40, 6], ["Fresh milk", 24, -2]])
  recs.push(receive(-1, "07:30", [["Mixed vegetables", 30, 5], ["Cucumber", 10, 5], ["Tomato", 10, 5]]))
  recs.push(receive(-1, "10:30", dry(320)))
  // Food safety signs the receiving records; yesterday's two flagged deliveries wait for the Food Safety Officer.
  ;[...recs, fishWarm].forEach((rec, i) => rec && (ctx.setTime(rec.header.date === ctx.day(-1) ? -1 : -Math.max(1, 13 - i), "13:00"), signUp(rec.id)))
  // The first dry lot set, the old eggs and fruit were used up by past batches.
  ctx.setTime(-2, "16:00")
  updateCatering((db) => {
    const firstDry = db.stock.filter((l) => l.receivedOn === ctx.day(-14) || l.receivedOn === ctx.day(-12) || l.receivedOn === ctx.day(-10))
    return {
      ...db,
      stock: db.stock.map((l) => (firstDry.includes(l) ? { ...l, qty: 0, status: "Used" } : l)),
      movements: [...firstDry.map((l) => ({ id: crypto.randomUUID(), at: iso(), by: store.person, lotId: l.id, ref: l.ref, item: l.item, kind: "Issued" as const, qty: l.qty, note: "Issued to production batches (FEFO) — lot used up" })), ...db.movements],
    }
  })
  return { fishWarm: fishWarm!, chickenWarm: chickenWarm!, dairy: dairy! }
}

/* ───────────── Formula feeds ───────────── */
function seedFormula(ctx: SeedCtx, patients: Patient[]) {
  const npo = patients.filter((p) => p.npo && p.status === "Admitted")
  const oral = patients.find((p) => p.ward === "ICU" && !p.npo && p.status === "Admitted")!
  const orders: [Patient, string, number, string, "Oral" | "NG tube" | "PEG" | "NJ tube"][] = [
    [npo[0], "Standard polymeric 1.0 kcal/mL", 250, "Every 4 h", "NG tube"],
    [npo[1], "High-protein 1.5 kcal/mL", 300, "Every 6 h", "PEG"],
    [npo.find((p) => p.ward === "Ward 3A") || npo[2], "Peptide-based 1.0 kcal/mL", 200, "Three times a day", "NJ tube"],
    [oral, "Diabetic formula 1.0 kcal/mL", 200, "Twice a day", "Oral"],
  ]
  ctx.setTime(-3, "05:30")
  updateCatering((db) => orders.reduce((acc, [p, product, volumeMl, frequency, route]) => orderFormula(acc, { patientId: p.id, product, volumeMl, frequency, route, note: route === "Oral" ? "Oral supplement between meals" : undefined }, DIETITIAN())[0], db))
}
/**
 * Moves each feed of the day through its steps (prepare −45 min, check −30, deliver −15, ward +5).
 * Today (11:30) stops part-way: 10:00 delivered but not yet acknowledged, 12:00 checked, 13:00 prepared, later to prepare.
 */
function runFeeds(ctx: SeedCtx, offset: number) {
  const date = ctx.day(offset)
  ctx.setTime(offset, "05:05")
  updateCatering((db) => ensureFeeds(db, date))
  const feeds = (loadCatering().feeds || []).filter((f) => f.date === date).sort((a, b) => a.time.localeCompare(b.time))
  const steps: [number, () => Actor][] = [[-45, FORMULA], [-30, TECH], [-15, FORMULA], [5, NURSE]]
  const todayStops: Record<string, [number, string[]]> = { "10:00": [3, ["09:15", "09:30", "09:45"]], "12:00": [2, ["11:00", "11:12"]], "13:00": [1, ["11:20"]] }
  feeds.forEach((f) => {
    const stop = offset === 0 ? (f.time <= "08:00" ? [4, []] as [number, string[]] : todayStops[f.time] || [0, []]) : ([4, []] as [number, string[]])
    steps.slice(0, stop[0]).forEach(([m, actor], i) => {
      ctx.setTime(offset, stop[1][i] || plusMin(f.time, m))
      updateCatering((db) => advanceFeed(db, f.id, actor())[0])
    })
  })
}

/* ───────────── Forms written in bulk for the history ───────────── */
type RawSpec = { templateId: string; header: Record<string, string>; values: Record<string, string>; extraRows?: Record<number, string[]>; at: string; by?: string; remarks?: string }
function writeRaw(specs: RawSpec[]) {
  let db = loadForms()
  const recs: FormRecord[] = []
  specs.forEach((s) => {
    const t = templateById(s.templateId)!
    const def = defOf(s.templateId)
    let ref: string
    ;[ref, db] = nextRef(db, t)
    const signatures: Signature[] = t.chain.map((st, i) => ({ step: i, label: st.label, role: st.roles[0], name: who(st.roles[0]).person, at: new Date(new Date(s.at).getTime() + i * 47 * 60000).toISOString(), action: "Signed" as const }))
    const by = s.by || (t.chain[0] ? who(t.chain[0].roles[0]).person : "System")
    recs.push({ id: crypto.randomUUID(), ref, templateId: t.id, rev: def ? currentRevision(def).rev : 1, header: s.header, values: s.values, extraRows: s.extraRows || {}, remarks: s.remarks || "", photos: [], status: "Approved", step: t.chain.length, signatures, createdBy: by, createdAt: s.at })
  })
  recs.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  saveForms({ ...db, records: [...recs, ...db.records] })
}

/* ───────────── History: 30 detailed days + monthly verified counts ───────────── */
type History = { ops: Operation[]; batches: Batch[]; trays: Tray[]; trolleys: Trolley[]; forms: RawSpec[]; batchSeq: number; trolleySeq: number }
function buildHistory(ctx: SeedCtx, people: Seeded[], menuDb: CateringDb): History {
  const r = ctx.rng
  const h: History = { ops: [], batches: [], trays: [], trolleys: [], forms: [], batchSeq: 0, trolleySeq: 0 }
  const usedLots = loadCatering().stock.filter((l) => l.status === "Used" || l.status === "Accepted")
  const lotOf = (item: string) => usedLots.find((l) => l.item === item)
  const server = SERVER()
  const chef = CHEF()
  const tech = TECH()
  const fss = FSS()
  const section = SECTION()
  const MEAL_T: Record<string, [string, string, string]> = { Breakfast: ["06:45", "07:08", "08:35"], Lunch: ["11:40", "12:02", "13:30"], Dinner: ["17:40", "18:03", "19:25"] }
  for (let d = -HISTORY_DAYS; d <= -1; d++) {
    const date = ctx.day(d)
    const census = people.filter((x) => x.admit <= d && (x.discharge === undefined || x.discharge > d)).map((x) => x.p)
    const opId = `op-${date}`
    const ref = `DCO-${date}`
    const sessions: Operation["sessions"] = []
    const full = d >= -TRAY_DAYS
    // Daily cafeteria / waste / cold-room records only for the current month (storage budget); the extract reads this month.
    const inMonth = date.slice(0, 7) === ctx.today.slice(0, 7)
    const archived: Record<string, number[]> = { patients: [0, 0, 0], children: [0, 0, 0], special: [0, 0, 0] }
    MEALS.forEach((meal, mi) => {
      const md = menuDayFor(menuDb, date, meal)!
      const menu = sessionMenu(menuDb, date, meal)
      const [tDis, tArr, tCol] = MEAL_T[meal]
      const demand = new Map<string, DemandRow>()
      census.filter((p) => !p.npo).forEach((p) => {
        const k = `${p.ward}|${p.dietId}`
        demand.set(k, { ward: p.ward, dietId: p.dietId, count: (demand.get(k)?.count || 0) + 1 })
      })
      sessions.push({ meal, menu: full ? menu : [], demand: !full ? [] : [...demand.values()].sort((a, b) => a.ward.localeCompare(b.ward) || a.dietId.localeCompare(b.dietId)), demandAt: ctx.at(d, meal === "Breakfast" ? "04:35" : meal === "Lunch" ? "10:05" : "15:05"), demandBy: tech.person, final: true })
      // On-duty staff meals (F&N-OSM).
      if (inMonth) h.forms.push({ templateId: "staff-meals", header: { date, meal }, values: staffMealValues(ctx, meal), at: ctx.at(d, tCol), remarks: "Counted at the cafeteria against active KFMC meal entitlements" })
      if (!full) {
        demand.forEach((row) => (archived[categoryOf(row.dietId)][mi] += row.count - [...Array(row.count)].filter(() => r.chance(0.035)).length))
        return
      }
      const trolleyOf: Record<string, Trolley> = {}
      WARDS.forEach((ward) => {
        h.trolleySeq++
        const dis = plusMin(tDis, r.int(0, 8))
        const arr = plusMin(dis, r.int(14, 32))
        const tl: Trolley = { id: `tl-${date}-${mi}-${ward.replace(/\W/g, "")}`, ref: `TRL-${String(h.trolleySeq).padStart(4, "0")}`, opId, date, meal, ward, status: "Collected", dispatchAt: ctx.at(d, dis), dispatchTemp: String(66 + r.int(0, 6)), arriveAt: ctx.at(d, arr), arriveTemp: String(61 + r.int(0, 5)), collectedAt: ctx.at(d, plusMin(tCol, r.int(0, 15))), porter: tech.person }
        trolleyOf[ward] = tl
        h.trolleys.push(tl)
      })
      const trays: Tray[] = census.map((p, i) => {
        const id = `t-${date.replace(/-/g, "")}${mi}${String(i).padStart(3, "0")}`
        if (p.npo) return { id, opId, date, meal, patientId: p.id, ward: p.ward, room: p.room, dietId: p.dietId, items: [], status: "Not eligible", reason: "NPO — no oral tray", history: [] }
        const opts = optionsFor(p, md)
        const items = r.chance(0.74) ? opts.map((c) => r.pick(c.dishes)) : defaultsFor(p, md)
        const notServed = r.chance(0.035)
        const t: Tray = { id, opId, date, meal, patientId: p.id, ward: p.ward, room: p.room, dietId: p.dietId, items, status: notServed ? "Not served" : "Collected", trolleyId: trolleyOf[p.ward].id, reason: notServed ? r.pick(TTT_REASONS) : undefined, history: [] }
        if (!notServed && r.chance(0.07)) {
          const rate = () => r.pick(["Good", "Good", "Good", "OK", "OK", "Poor"] as const)
          t.feedback = { temp: rate(), taste: rate(), qty: rate(), by: server.person, at: ctx.at(d, tArr), channel: "Food Server" }
        }
        if (!notServed && r.chance(0.1)) t.returned = Object.fromEntries(items.slice(0, 2).map((id2) => [id2, r.pick([0.5, 1])]))
        return t
      })
      h.trays.push(...trays)
      menu.forEach((rid) => {
        const with_ = trays.filter((t) => t.items.includes(rid))
        if (!with_.length) return
        const recipe = recipeOf(rid)!
        h.batchSeq++
        const cook = meal === "Breakfast" ? "05:10" : meal === "Lunch" ? "09:40" : "15:10"
        h.batches.push({
          id: crypto.randomUUID(), ref: `BAT-${String(h.batchSeq).padStart(4, "0")}`, opId, date, meal, recipeId: rid, dietIds: [...new Set(with_.map((t) => t.dietId))], qty: with_.length, chef: "Chef Ramesh Kumar",
          station: recipe.category === "Salad" || recipe.category === "Dessert" ? "Cold kitchen" : "Hot kitchen", status: "Released", releasedAt: ctx.at(d, plusMin(tDis, -25)), releasedBy: fss.person,
          issued: recipe.ingredients.map((g) => ({ lotId: lotOf(g.item)?.id || "", ref: lotOf(g.item)?.ref || "", item: g.item, qty: +(g.perPortion * with_.length).toFixed(3) })),
          history: [{ at: ctx.at(d, cook), by: chef.person, text: `Planned · ${with_.length} portions · released ${plusMin(tDis, -25)}` }],
          fromChoices: undefined, fromDefaults: undefined,
        })
      })
      // Readings the released batches needed, filed and approved on the official forms.
      const byForm = new Map<string, { s: number; row: string }[]>()
      menu.forEach((rid) => recipeOf(rid)!.checks.forEach((c) => {
        const t = templateById(c.formId)!
        const key = t.header.some((x) => x.key === "meal") ? `${c.formId}|${meal}` : `${c.formId}|`
        if (!t.header.some((x) => x.key === "meal") && mi > 0 && h.forms.some((f) => f.templateId === c.formId && f.header.date === date)) {
          const f = h.forms.find((x) => x.templateId === c.formId && x.header.date === date)!
          if (!rowsOf(t, { extraRows: f.extraRows || {}, header: f.header }, c.section).includes(c.row)) f.extraRows = { ...(f.extraRows || {}), [c.section]: [...((f.extraRows || {})[c.section] || []), c.row] }
          f.values = fillRows(ctx, t, f.header, f.extraRows || {}, plusMin(tDis, -50), (s, row) => s === c.section && row === c.row, f.values)
          return
        }
        byForm.set(key, [...(byForm.get(key) || []), { s: c.section, row: c.row }])
      }))
      byForm.forEach((rows, key) => {
        const [formId] = key.split("|")
        const t = templateById(formId)!
        const header: Record<string, string> = { date }
        t.header.forEach((x) => { if (x.default) header[x.key] = x.default })
        if (t.header.some((x) => x.key === "meal")) header.meal = meal
        if (t.header.some((x) => x.key === "site")) header.site = "Kitchen"
        const extraRows: Record<number, string[]> = {}
        rows.forEach(({ s, row }) => { if (!rowsOf(t, { extraRows, header }, s).includes(row)) extraRows[s] = [...(extraRows[s] || []), row] })
        const values = fillRows(ctx, t, header, extraRows, plusMin(tDis, -50), (s, row) => rows.some((x) => x.s === s && x.row === row))
        h.forms.push({ templateId: formId, header, values, extraRows, at: ctx.at(d, plusMin(tDis, -50)), remarks: "Readings of the day's batches" })
      })
      // CCP-CF-04: dispatch and arrival per ward.
      const t04 = templateById("ccp-04")!
      const v04: Record<string, string> = {}
      WARDS.forEach((ward, wi) => {
        const tl = trolleyOf[ward]
        Object.entries({ product: "Patient trays (hot)", mode: "Hot", tDispatch: hhmm(new Date(tl.dispatchAt!)), temp: tl.dispatchTemp!, tWard: hhmm(new Date(tl.arriveAt!)), tempWard: tl.arriveTemp! }).forEach(([k, v]) => (v04[cellKey(0, wi, k)] = v))
      })
      h.forms.push({ templateId: t04.id, header: { date, meal }, values: v04, extraRows: { 0: [...WARDS] }, at: ctx.at(d, tArr), by: server.person, remarks: "Filed from Trays & Distribution" })
    })
    // Daily records: food waste and the meat cold room.
    const served = full ? h.trays.filter((t) => t.opId === opId && t.status === "Collected").length : Object.values(archived).flat().reduce((a, b) => a + b, 0)
    const kg = Math.round(served * (0.11 + r.int(0, 6) / 100) * 10) / 10
    if (inMonth) h.forms.push({ templateId: "food-waste", header: { date }, values: { "0:0:total": String(kg), "0:0:unused": String(Math.round(kg * 0.18 * 10) / 10), "0:0:input": String(Math.round(kg * 0.82 * 10) / 10), "0:0:compost": String(Math.round(kg * 0.2 * 10) / 10) }, at: ctx.at(d, "20:45") })
    ;(inMonth ? ["Cold Room 8 – Meat"] : []).forEach((unit) => {
      const t = templateById("oprp-02")!
      const header = { unit, kind: "Chiller", date }
      h.forms.push({ templateId: "oprp-02", header, values: fillRows(ctx, t, header, {}, "21:00"), at: ctx.at(d, "21:05") })
    })
    const op: Operation = { id: opId, ref, date, facility: FACILITY, kitchen: KITCHEN, contractor: CONTRACTOR, ramadan: false, sessions, status: "Closed", released: { at: ctx.at(d, "04:45"), by: chef.person, tasks: 0 }, plannedForms: [], createdAt: ctx.at(d, "04:20"), createdBy: chef.person }
    op.verified = { by: section.person, at: ctx.at(d + 1, "09:15"), counts: full ? servedCounts({ trays: h.trays } as CateringDb, op) : archived }
    h.ops.push(op)
  }
  // July → the month before the 30-day window: verified day counts only (the monthly extract reads them).
  const [y] = ctx.today.split("-").map(Number)
  const from = new Date(Date.UTC(y, 6, 1))
  const todayUtc = new Date(`${ctx.today}T00:00:00Z`)
  for (let d = -Math.round((todayUtc.getTime() - from.getTime()) / 86400000); d < -HISTORY_DAYS; d++) {
    const date = ctx.day(d)
    const census = 100 + r.int(0, 12)
    const counts: Record<string, number[]> = { patients: [0, 0, 0], children: [0, 0, 0], special: [0, 0, 0] }
    ;[0, 1, 2].forEach((m) => {
      const servedM = census - 4 - r.int(0, 4)
      const kids = Math.round(servedM * 0.06)
      const special = Math.round(servedM * 0.47)
      counts.children[m] = kids
      counts.special[m] = special
      counts.patients[m] = servedM - kids - special
    })
    h.ops.push({ id: `op-${date}`, ref: `DCO-${date}`, date, facility: FACILITY, kitchen: KITCHEN, contractor: CONTRACTOR, ramadan: false, sessions: MEALS.map((meal) => ({ meal, menu: [], demand: [], final: true })), status: "Closed", released: { at: ctx.at(d, "04:45"), by: chef.person, tasks: 0 }, plannedForms: [], verified: { by: section.person, at: ctx.at(d + 1, "09:15"), counts }, createdAt: ctx.at(d, "04:20"), createdBy: chef.person })
  }
  h.ops.sort((a, b) => b.date.localeCompare(a.date))
  return h
}
/** On-duty staff meals by group, scaled to the staff housed today (Housing residents with a unit). */
function staffMealValues(ctx: SeedCtx, meal: Meal): Record<string, string> {
  const housed = Math.max(40, loadHousing().residents.filter((x) => x.unitId).length)
  const share = meal === "Lunch" ? 0.16 : meal === "Dinner" ? 0.1 : 0.07
  const total = Math.round(housed * share)
  const split = [0.12, 0.38, 0.14, 0.16, 0.2]
  const v: Record<string, string> = {}
  split.forEach((f, i) => {
    const n = Math.max(1, Math.round(total * f) + ctx.rng.int(-2, 2))
    v[cellKey(0, i, "count")] = String(n)
    v[cellKey(0, i, "kfmcIds")] = String(n)
  })
  return v
}

/* ───────────── Today ───────────── */
function moveBatches(ids: string[], status: Batch["status"], text: string, actor: Actor) {
  if (!ids.length) return
  const when = iso()
  const db = updateCatering((d) => ({ ...d, batches: d.batches.map((x) => (ids.includes(x.id) ? { ...x, status, ...(status === "Released" ? { releasedAt: when, releasedBy: actor.person } : {}), history: [...x.history, { at: when, by: actor.person, text }] } : x)) }))
  updateEngine((e) => db.batches.filter((b) => ids.includes(b.id)).reduce((n, b) => audit(n, actor, "batch", b.id, b.ref, text, { to: status }), e))
}
/** Releases the plan for the meals whose demand is final (the app's "release again" adds the next meal later). */
function releaseFinalMeals(opId: string, actor: Actor) {
  const op = loadCatering().operations.find((o) => o.id === opId)!
  const waiting = op.sessions.filter((s) => !s.final)
  updateCatering((db) => ({ ...db, operations: db.operations.map((o) => (o.id === opId ? { ...o, sessions: o.sessions.filter((s) => s.final) } : o)) }))
  const [, err] = releasePlan(opId, actor)
  updateCatering((db) => ({ ...db, operations: db.operations.map((o) => (o.id === opId ? { ...o, sessions: MEALS.map((m) => o.sessions.find((s) => s.meal === m) || waiting.find((s) => s.meal === m)!).filter(Boolean) } : o)) }))
  if (err) throw new Error(`releasePlan: ${err}`)
}
/** The menu round for one meal: choices, reasons and a few nurse / dietitian entries, at realistic times. */
function menuRound(ctx: SeedCtx, offset: number, date: string, meal: Meal, from: string, to: string, opts: { chose: number; prefer?: (p: Patient) => Set<string> | undefined; pending?: number }) {
  const r = ctx.rng
  const db0 = loadCatering()
  const md = menuDayFor(db0, date, meal)!
  const pts = db0.patients.filter((p) => p.status === "Admitted" && !p.npo).sort((a, b) => a.room.localeCompare(b.room))
  const [fh, fm] = from.split(":").map(Number)
  const [th, tm] = to.split(":").map(Number)
  const span = th * 60 + tm - (fh * 60 + fm)
  let pending = opts.pending || 0
  updateCatering((db) => pts.reduce((acc, p, i) => {
    ctx.setTime(offset, plusMin(from, Math.floor((span * i) / pts.length)))
    const prefer = opts.prefer?.(p)
    const roll = r.next()
    let next = acc
    const options = optionsFor(p, md)
    const items = options.flatMap((c) => {
      const pool = prefer ? c.dishes.filter((d) => prefer.has(d)) : c.dishes
      return pool.length ? [r.pick(pool)] : []
    })
    const actor = p.ward === "ICU" && r.chance(0.5) ? NURSE() : SERVER()
    if (prefer || roll < opts.chose) {
      if (!items.length) return acc
      ;[next] = saveSelection(acc, date, meal, p.id, { status: "Selected", items }, actor)
    } else if (pending > 0 && roll < opts.chose + 0.08) {
      pending--
      ;[next] = saveSelection(acc, date, meal, p.id, { status: "Pending", notes: "Asleep at the round — revisit after 13:00" }, SERVER())
    } else if (roll < opts.chose + 0.11) {
      ;[next] = saveSelection(acc, date, meal, p.id, { status: "Not distributed", reason: r.pick(["Sleep", "Not available"]), notes: "" }, SERVER())
    } else if (roll < opts.chose + 0.135) {
      ;[next] = saveSelection(acc, date, meal, p.id, { status: "Declined", reason: "Declined", notes: "Prefers home food brought by family" }, SERVER())
    } else return acc
    if (p.companion && r.chance(0.6)) {
      const comp = optionsFor(p, md, true).map((c) => r.pick(c.dishes))
      ;[next] = saveSelection(next, date, meal, p.id, { status: "Selected", items: comp, companion: true }, SERVER())
    }
    return next
  }, db))
}

/** Dispatch → arrival (CCP-CF-04) → delivered / not served → collected (F&N-TTT) for one trolley. */
function runTrolley(ctx: SeedCtx, opId: string, meal: Meal, ward: string, times: { dispatch: string; arrive?: string; deliver?: string; collect?: string }, notServedRate = 0.04) {
  const r = ctx.rng
  const tech = TECH()
  const server = SERVER()
  const cur = loadCatering()
  const tl = cur.trolleys.find((t) => t.opId === opId && t.meal === meal && t.ward === ward)!
  const oral = cur.trays.filter((t) => t.opId === opId && t.meal === meal && t.ward === ward && oralOf(t))
  if (!oral.length || oral.some((t) => t.status !== "Verified")) return false
  ctx.setTime(0, times.dispatch)
  const temp = String(66 + r.int(0, 5))
  updateCatering((db) => setTray({ ...db, trolleys: db.trolleys.map((x) => (x.id === tl.id ? { ...x, status: "Dispatched", dispatchAt: iso(), dispatchTemp: temp, porter: tech.person } : x)) }, oral.map((t) => t.id), "Dispatched", tech, { trolleyId: tl.id }))
  if (!times.arrive) return true
  ctx.setTime(0, times.arrive)
  const arriveTemp = String(61 + r.int(0, 4))
  const arrived = { ...loadCatering().trolleys.find((x) => x.id === tl.id)!, status: "Arrived" as const, arriveAt: iso(), arriveTemp }
  updateCatering((db) => ({ ...db, trolleys: db.trolleys.map((x) => (x.id === tl.id ? arrived : x)) }))
  fileDispatchRecord(arrived, server)
  if (!times.deliver) return true
  ctx.setTime(0, times.deliver)
  const notServed = oral.filter(() => r.chance(notServedRate))
  updateCatering((db) => {
    let out = setTray(db, oral.filter((t) => !notServed.includes(t)).map((t) => t.id), "Delivered", server)
    notServed.forEach((t) => (out = setTray(out, [t.id], "Not served", server, { reason: r.pick(TTT_REASONS.filter((x) => !x.startsWith("DC"))) })))
    // Feedback from a few patients at the bedside.
    oral.filter((t) => !notServed.includes(t) && r.chance(0.12)).forEach((t) => {
      const rate = () => r.pick(["Good", "Good", "Good", "OK", "Poor"] as const)
      out = { ...out, trays: out.trays.map((x) => (x.id === t.id ? { ...x, feedback: { temp: rate(), taste: rate(), qty: rate(), by: server.person, at: iso(), channel: "Food Server" } } : x)) }
    })
    return out
  })
  if (!times.collect) return true
  ctx.setTime(0, times.collect)
  const delivered = loadCatering().trays.filter((t) => t.trolleyId === tl.id && t.status === "Delivered")
  updateCatering((db) => delivered.filter(() => r.chance(0.12)).reduce((acc, t) => recordReturned(acc, t.id, Object.fromEntries(t.items.map((id) => [id, r.pick([0, 0.5, 1])])), server), db))
  const db = updateCatering((x) => setTray({ ...x, trolleys: x.trolleys.map((t) => (t.id === tl.id ? { ...t, status: "Collected", collectedAt: iso() } : t)) }, delivered.map((t) => t.id), "Collected", server))
  const rec = fileTrolleyRecord(db, db.trolleys.find((x) => x.id === tl.id)!, server)
  updateCatering((x) => ({ ...x, trolleys: x.trolleys.map((t) => (t.id === tl.id ? { ...t, tttRecordId: rec.id } : t)) }))
  return true
}

function seedToday(ctx: SeedCtx) {
  const r = ctx.rng
  const today = ctx.today
  const chef = CHEF()
  const tech = TECH()
  // Head Chef starts the day; Diet Technician finalizes Breakfast (its round closed last night).
  ctx.setTime(0, "04:20")
  updateCatering((db) => createOperation(db, today, false, chef))
  const opId = loadCatering().operations.find((o) => o.date === today)!.id
  ctx.setTime(0, "04:35")
  updateCatering((db) => loadDemand(db, opId, "Breakfast", tech))
  const e1 = finalizeDemand(opId, "Breakfast", tech)
  if (e1) throw new Error(`finalize Breakfast: ${e1}`)
  ctx.setTime(0, "04:45")
  releaseFinalMeals(opId, chef)

  /* Breakfast: issue → cook → readings → release → tray line → wards. */
  const batchesOf = (meal: Meal) => loadCatering().batches.filter((b) => b.opId === opId && b.meal === meal)
  ctx.setTime(0, "04:50")
  updateCatering((db) => batchesOf("Breakfast").reduce((acc, b) => issueFefo(acc, b.id, STORE())[0], db))
  ctx.setTime(0, "05:00")
  moveBatches(batchesOf("Breakfast").map((b) => b.id), "Preparing", "Preparation started", chef)
  ctx.setTime(0, "05:50")
  moveBatches(batchesOf("Breakfast").map((b) => b.id), "Awaiting Verification", "Cooked · readings recorded, sent for verification", chef)
  ctx.setTime(0, "06:00")
  demoFillReadings(batchesOf("Breakfast"))
  ctx.setTime(0, "06:10")
  moveBatches(batchesOf("Breakfast").map((b) => b.id), "Released", "Released for service", FSS())
  // Tray line: one allergen is caught by the scan (finding), then every ready tray is scanned and assembled.
  ctx.setTime(0, "06:15")
  const cat1 = loadCatering()
  const eggTray = cat1.trays.find((t) => t.opId === opId && t.meal === "Breakfast" && t.status === "Planned" && cat1.patients.find((p) => p.id === t.patientId)?.allergies.includes("Egg"))
  if (eggTray) updateCatering((db) => scanAssemble(db, eggTray.id, cat1.patients.find((p) => p.id === eggTray.patientId)!.mrn, ["omelette"], tech)[0])
  ctx.setTime(0, "06:20")
  const forms1 = loadForms().records
  updateCatering((db) => db.trays.filter((t) => t.opId === opId && t.meal === "Breakfast" && t.status === "Planned" && !trayBlocker(db, forms1, t)).reduce((acc, t) => scanAssemble(acc, t.id, "", t.items, tech)[0], db))
  ctx.setTime(0, "06:35")
  updateCatering((db) => setTray(db, db.trays.filter((t) => t.opId === opId && t.meal === "Breakfast" && t.status === "Assembled").map((t) => t.id), "Verified", NUTSUP()))
  const late = "Ward 3B"
  WARDS.forEach((ward, i) => {
    const d = plusMin("06:42", i * 2)
    runTrolley(ctx, opId, "Breakfast", ward, { dispatch: d, arrive: plusMin(d, 18 + r.int(0, 8)), deliver: plusMin(d, 34 + r.int(0, 6)), collect: ward === late ? undefined : plusMin("08:25", i * 3) })
  })
  // The ward nurse acknowledges two undelivered trays.
  ctx.setTime(0, "09:05")
  updateCatering((db) => db.trays.filter((t) => t.opId === opId && t.meal === "Breakfast" && t.status === "Not served").slice(0, 2).reduce((acc, t) => nurseAcknowledge(acc, t.id, NURSE()), db))
  ctx.setTime(0, "09:10")
  syncPlanTasks(loadForms().records)

  /* Lunch: round until the 10:00 cut-off, demand, release, issue, cooking in progress; the ICU goes first. */
  const earlyWard = (w: string) => w === "Ward 3A" || w === "Ward 3B"
  const early = (p: Patient) => (p.ward === "ICU" || (earlyWard(p.ward) && dietOf(p.dietId)!.texture !== "regular") ? EARLY : undefined)
  menuRound(ctx, 0, today, "Lunch", "07:30", "09:50", { chose: 0.7, prefer: early })
  ctx.setTime(0, "10:00")
  closeMenuRound(today, "Lunch", NUTSUP())
  ctx.setTime(0, "10:05")
  updateCatering((db) => loadDemand(db, opId, "Lunch", tech))
  const e2 = finalizeDemand(opId, "Lunch", tech)
  if (e2) throw new Error(`finalize Lunch: ${e2}`)
  ctx.setTime(0, "10:10")
  releaseFinalMeals(opId, chef)
  ctx.setTime(0, "10:20")
  updateCatering((db) => batchesOf("Lunch").reduce((acc, b) => issueFefo(acc, b.id, STORE())[0], db))
  const lunch = batchesOf("Lunch")
  const earlyB = lunch.filter((b) => EARLY.has(b.recipeId))
  const rest = lunch.filter((b) => !EARLY.has(b.recipeId))
  const cold = rest.filter((b) => recipeOf(b.recipeId)!.category === "Salad")
  const hot = rest.filter((b) => !cold.includes(b))
  const rice = hot.find((b) => b.recipeId === "arabic-rice") || hot[hot.length - 1]
  ctx.setTime(0, "10:30")
  moveBatches([...earlyB, ...hot].map((b) => b.id), "Preparing", "Preparation started", chef)
  ctx.setTime(0, "11:00")
  moveBatches([...earlyB, rice].filter(Boolean).map((b) => b.id), "Awaiting Verification", "Cooked · readings recorded, sent for verification", chef)
  ctx.setTime(0, "11:05")
  demoFillReadings(earlyB)
  ctx.setTime(0, "11:08")
  moveBatches(earlyB.map((b) => b.id), "Released", "Released for service", FSS())
  // Trays whose dishes are all released: ICU, and the soft / puree trays on Ward 3A.
  ctx.setTime(0, "11:12")
  const forms2 = loadForms().records
  updateCatering((db) => db.trays.filter((t) => t.opId === opId && t.meal === "Lunch" && t.status === "Planned" && (t.ward === "ICU" || earlyWard(t.ward)) && !trayBlocker(db, forms2, t)).reduce((acc, t) => scanAssemble(acc, t.id, "", t.items, tech)[0], db))
  ctx.setTime(0, "11:16")
  updateCatering((db) => {
    const asm = db.trays.filter((t) => t.opId === opId && t.meal === "Lunch" && t.status === "Assembled")
    const w3 = asm.filter((t) => earlyWard(t.ward))
    return setTray(db, [...asm.filter((t) => t.ward === "ICU"), ...w3.slice(0, Math.max(0, w3.length - 2))].map((t) => t.id), "Verified", NUTSUP())
  })
  runTrolley(ctx, opId, "Lunch", "ICU", { dispatch: "11:20" })
  // A patient is transferred out before lunch reaches the ward: their lunch tray is cancelled.
  ctx.setTime(0, "11:15")
  const leaving = loadCatering().patients.find((p) => p.ward === "Ward 5A" && p.status === "Admitted" && !p.npo && !p.companion)!
  updateCatering((db) => changeDiet(db, leaving.id, { status: "Transferred" }, NURSE())[0])

  /* Dinner: the menu round is open until 15:00; the Diet Technician has loaded a provisional demand. */
  menuRound(ctx, 0, today, "Dinner", "10:30", "11:25", { chose: 0.56, pending: 3 })
  ctx.setTime(0, "11:26")
  // One clinical override by the dietitian (texture after a swallowing review).
  const soft = loadCatering().patients.find((p) => p.status === "Admitted" && !p.npo && p.ward === "Ward 4A" && dietOf(p.dietId)!.texture === "soft")
  if (soft) {
    const md = menuDayFor(loadCatering(), today, "Dinner")!
    updateCatering((db) => saveSelection(db, today, "Dinner", soft.id, { status: "Selected", items: optionsFor(soft, md).map((c) => c.dishes[0]), notes: "Swallowing review — soft texture only", channel: "Dietitian override" }, DIETITIAN())[0])
  }
  ctx.setTime(0, "11:28")
  updateCatering((db) => loadDemand(db, opId, "Dinner", tech))
  ctx.setTime(0, "11:29")
  updateCatering(collectionAlerts)
  syncPlanTasks(loadForms().records)
  return opId
}

/* ───────────── Readings of the day: 12 pieces of equipment, readiness forms ───────────── */
function seedEquipment(ctx: SeedCtx, offset: number) {
  const date = ctx.day(offset)
  const cold = templateById("oprp-02")!
  ;(cold.header[0].options || []).forEach((unit, i) => {
    ctx.setTime(offset, plusMin("09:10", i))
    const header = { unit, kind: /freez/i.test(unit) ? "Freezer" : "Chiller", date }
    const breach = unit === "Cold Room 9 – Bakery" && offset === 0
    const values = fillRows(ctx, cold, header, {}, "09:00", (_, row) => row === "5:00 AM" || row === "9:00 AM")
    if (breach) values[cellKey(0, 1, "temp")] = "8.6"
    if (breach) values[cellKey(0, 1, "__action")] = "Door seal found damaged — door closed, maintenance called"
    fileFormRecord("oprp-02", header, values, {}, who(ownersOf(cold, header)[0]), breach ? "9:00 AM reading above 5 °C" : "")
  })
  const room = templateById("room-temp")!
  ;["Dry store", "General store", "Daily store"].forEach((name, i) => {
    ctx.setTime(offset, plusMin("05:10", i * 3))
    const header = { room: name, date }
    fileFormRecord("room-temp", header, fillRows(ctx, room, header, {}, "05:00", (_, row) => row === "5:00 AM"), {}, who(ownersOf(room, header)[0]))
  })
  // Readiness of the kitchen (hygiene, hand washing, water) before production.
  ;["hygiene", "hand-washing", "water"].forEach((id, i) => {
    const t = templateById(id)
    if (!t) return
    ctx.setTime(offset, plusMin("05:30", i * 6))
    const header: Record<string, string> = { date }
    t.header.forEach((x) => { if (x.default) header[x.key] = x.default; else if (x.key === "site") header.site = "Kitchen"; else if (x.key === "shift") header.shift = "1st Shift"; else if (x.type === "select" && x.options?.length && x.key !== "date") header[x.key] = x.options[0] })
    const values = fillRows(ctx, t, header, {}, "05:30")
    if (issuesOf(t, { values, header, extraRows: {} }).length) return
    fileFormRecord(id, header, values, {}, who(ownersOf(t, header)[0]))
  })
}

/* ───────────── Findings through every state ───────────── */
function seedPastFindings(ctx: SeedCtx) {
  // Day −2 lunch: grilled chicken probed at 68 °C, back to heat, re-probed at 79 °C (raised as Pending Verification).
  const c2 = templateById("ccp-02")!
  ctx.setTime(-2, "11:05")
  const h2 = { date: ctx.day(-2), meal: "Lunch", site: "Kitchen" }
  const v2 = fillRows(ctx, c2, h2, {}, "11:00", (s, row) => (s === 0 && ["Arabic rice", "Grilled chicken", "Vegetable"].includes(row)) || (s === 1 && ["Chicken", "Soup"].includes(row)))
  const gc = rowsOf(c2, { extraRows: {}, header: h2 }, 0).indexOf("Grilled chicken")
  v2[cellKey(0, gc, "temp")] = "68"
  v2[`0:${gc}:temp__re`] = "79"
  v2[cellKey(0, gc, "__action")] = "Returned to the grill for 4 minutes and re-probed"
  const r4 = fileFormRecord("ccp-02", h2, v2, {}, CHEF())
  // Day −3: the dry store at 26.8 °C at 1 PM → repeat reading, verified and closed.
  const rt = templateById("room-temp")!
  ctx.setTime(-3, "13:10")
  const h5 = { room: "Dry store", date: ctx.day(-3) }
  const v5 = fillRows(ctx, rt, h5, {}, "05:00", (_, row) => row === "5:00 AM")
  v5[cellKey(0, 1, "temp")] = "26.8"
  v5[cellKey(0, 1, "humidity")] = "48"
  v5[cellKey(0, 1, "__action")] = "Store door left open during unloading; AC set point checked"
  const r5 = fileFormRecord("room-temp", h5, v5, {}, who(ownersOf(rt, h5)[0]))
  // Day −5 dinner: lentil soup held at 55 °C → corrected, then reopened by the Food Safety Specialist.
  const c3 = templateById("ccp-03")!
  ctx.setTime(-5, "17:20")
  const h8 = { date: ctx.day(-5), meal: "Dinner", site: "Kitchen" }
  const lentil = rowsOf(c3, { extraRows: {}, header: h8 }, 0).indexOf("Lentil")
  const v8 = fillRows(ctx, c3, h8, {}, "17:15", (_, row) => row === "Lentil")
  v8[cellKey(0, lentil, "mode")] = "Hot"
  v8[cellKey(0, lentil, "temp")] = "55"
  v8[cellKey(0, lentil, "__action")] = "Soup reheated to 75 °C before service"
  const r8 = fileFormRecord("ccp-03", h8, v8, {}, CHEF())
  ;[r4, r5, r8].forEach((rec) => signUp(rec.id, 2))
  return { r4, r5, r8 }
}
function progressFindings(ctx: SeedCtx, ids: { r4: FormRecord; r5: FormRecord; r8: FormRecord; fishWarm: FormRecord; chickenWarm: FormRecord; dairy: FormRecord }) {
  const fss = FSS()
  const close = (n: Ncr, offset: number, time: string, actor: Actor, comment: string) => {
    ctx.setTime(offset, time)
    patch(n, { status: "Closed", decision: { by: actor.person, role: actor.role, at: iso(), result: "Closed", comment } }, actor, "Verified and closed", comment)
    updateEngine((db) => notify(db, n.ownerRole, "ncr", `${n.ref} verified and closed by ${actor.role}`, { type: "ncr", id: n.id }))
  }
  const send = (n: Ncr, offset: number, time: string, actor: Actor, p: Partial<Ncr>) => {
    ctx.setTime(offset, time)
    patch(n, { status: "Pending Verification", ...p }, actor, "Sent for verification")
    updateEngine((db) => n.verifierRoles.reduce((d, role) => notify(d, role, "approval", `${n.ref} is waiting for your verification · ${n.description}`, { type: "ncr", id: n.id }), db))
  }
  const repeat = (n: Ncr, offset: number, time: string, actor: Actor, value: string, note: string): Ncr["repeats"] => {
    ctx.setTime(offset, time)
    const repeats = [...n.repeats, { at: iso(), by: actor.person, role: actor.role, value, note, withinLimit: true }]
    patch(n, { repeats, status: "Under Correction" }, actor, `Repeat measurement ${value}`)
    return repeats
  }
  // Discarded fish (day −8): lot assessed and discarded, NCR closed.
  const fish = ncrsOf(ids.fishWarm.id)[0]
  if (fish) {
    ctx.setTime(-7, "10:00")
    const lot = loadCatering().stock.find((l) => l.formId === ids.fishWarm.id)
    if (lot) updateCatering((db) => decideLot(db, lot.id, false, fss, "Product assessment: surface temperature 7.5 °C on arrival — discarded"))
    const reps = repeat(fish, -7, "10:05", who(fish.ownerRole), "3.9 °C", "Supplier vehicle re-checked on the next delivery")
    send({ ...fish, repeats: reps }, -7, "10:10", who(fish.ownerRole), { correction: "Lot discarded; supplier warned in writing", rootCause: "Delivery vehicle chiller failure", preventive: "Vehicle temperature log checked at every delivery" })
    close(fish, -6, "09:30", who(fish.verifierRoles[0]), "Discard confirmed on the stock movements; supplier letter on file")
  }
  // Dry store (day −3): closed.
  const dry = ncrsOf(ids.r5.id)[0]
  if (dry) {
    const reps = repeat(dry, -3, "13:30", who(dry.ownerRole), "23.6 °C", "Re-checked after 15 minutes with the door closed")
    send({ ...dry, repeats: reps }, -3, "13:40", who(dry.ownerRole), { correction: "Door closed, unloading moved to the side entrance", rootCause: "Door held open during unloading" })
    close(dry, -2, "10:15", who(dry.verifierRoles[0]), "Readings normal since; closed")
  }
  // Lentil soup (day −5): sent with a repeat reading, reopened by the verifier.
  const len = ncrsOf(ids.r8.id)[0]
  if (len) {
    const reps = repeat(len, -5, "17:40", who(len.ownerRole), "75 °C", "Reheated and re-probed before service")
    send({ ...len, repeats: reps }, -5, "17:45", who(len.ownerRole), { correction: "Soup reheated to 75 °C" })
    ctx.setTime(-4, "09:20")
    const v = who(len.verifierRoles[0])
    const comment = "Holding cabinet thermostat not checked — add the root cause and the cabinet check"
    patch(len, { status: "Reopened", decision: { by: v.person, role: v.role, at: iso(), result: "Reopened", comment } }, v, "Reopened", comment)
    updateEngine((db) => notify(db, len.ownerRole, "returned", `${len.ref} reopened by ${v.role}: ${comment}`, { type: "ncr", id: len.id }))
  }
  // Yesterday's warm chicken (quarantined lot): assigned to the Food Safety Team for the product assessment.
  const chick = ncrsOf(ids.chickenWarm.id)[0]
  if (chick) {
    ctx.setTime(-1, "08:30")
    const owner = who(chick.ownerRole)
    patch(chick, { status: "Assigned", assignee: "Food Safety Team", containment: "Lot placed on hold in Cold Room 8 pending product assessment" }, owner, "Assigned to Food Safety Team")
    updateEngine((db) => notify(db, "Food Safety Team", "ncr", `${chick.ref} assigned to you · ${chick.description}`, { type: "ncr", id: chick.id }))
  }
  // Yesterday's expired milk (rejected at receiving): under correction with the supplier.
  const milk = ncrsOf(ids.dairy.id)[0]
  if (milk) {
    ctx.setTime(-1, "09:15")
    patch(milk, { status: "Under Correction", containment: "Lot rejected at receiving and returned with the driver", correction: "Credit note requested from Gulf Dairy Co." }, who(milk.ownerRole), "Correction started")
  }
  // Day −2 grilled chicken: raised as Pending Verification (re-probe on the form) — the verifier has not decided yet.
}
function closeTrayLineFinding(ctx: SeedCtx) {
  const n = loadEngine().ncrs.find((x) => x.key.startsWith("trayline:") && x.status === "Open")
  if (!n) return
  const owner = who(n.ownerRole)
  ctx.setTime(0, "06:40")
  patch(n, { status: "Under Correction", containment: "Tray held at the tray line", correction: "Omelette removed; tray rebuilt with the patient's egg-free choice and re-scanned" }, owner, "Correction started")
  ctx.setTime(0, "06:44")
  patch(n, { status: "Pending Verification", rootCause: "Tray card not read before plating", preventive: "Allergen labels scanned at every tray" }, owner, "Sent for verification")
  const v = who(n.verifierRoles[0])
  ctx.setTime(0, "08:05")
  patch(n, { status: "Closed", decision: { by: v.person, role: v.role, at: iso(), result: "Closed", comment: "Re-scan on record; no allergen reached the patient" } }, v, "Verified and closed", "Re-scan on record")
}

/* ───────────── Staff-meal entitlements from Housing ───────────── */
function seedEntitlements(ctx: SeedCtx) {
  const h = loadHousing()
  const existing = loadEntitlements()
  const add: Entitlement[] = h.residents.filter((x) => x.unitId && !existing.some((e) => e.kfmcId === x.kfmcId)).map((x) => ({ kfmcId: x.kfmcId, name: x.name, from: x.arrival || ctx.day(-200), source: "Housing masterlist (initial load)" }))
  localStorage.setItem("kfmc-meal-entitlements-v1", JSON.stringify([...existing, ...add]))
  localStorage.setItem("kfmc-meal-entitlements-seeded", "1")
}

/* ───────────── Entry point ───────────── */
export function seedCateringDemo(ctx: SeedCtx): void {
  // Node (demo-check) has no StorageEvent; the form functions dispatch one. Browsers already have it.
  const g = globalThis as { StorageEvent?: unknown }
  if (typeof g.StorageEvent === "undefined") g.StorageEvent = class extends Event { key: string | null; constructor(type: string, init?: { key?: string }) { super(type); this.key = init?.key ?? null } }
  const scenario = FOOD_SCENARIOS.includes(ctx.scenario || "") ? ctx.scenario : undefined
  const lunchWalk = scenario === "food-lunch"
  const eventsBefore = loadEvents()
  const T0 = performance.now()
  const lap = (what: string) => { if ((globalThis as { __seedTiming?: boolean }).__seedTiming) console.log(`  catering · ${what}: ${Math.round(performance.now() - T0)} ms`) }

  // Patients (replace the small base seed).
  ctx.setTime(-30, "08:00")
  const people = makePatients(ctx)
  people.forEach(({ p, admit, discharge }) => {
    p.history = [{ at: ctx.at(admit, "14:00"), by: `${NURSE().person} (Ward Nurse)`, change: `Admitted · ${dietOf(p.dietId)?.name}` }]
    if (discharge !== undefined) p.history.push({ at: ctx.at(discharge, "12:00"), by: `${NURSE().person} (Ward Nurse)`, change: "discharged" })
  })
  loadCatering()
  updateCatering(() => ({ patients: people.map((x) => x.p), stock: [], movements: [], operations: [], batches: [], trays: [], trolleys: [], selections: [], seq: {}, menuDays: [], formula: [], feeds: [] }))

  lap("patients")
  seedMenuDays(ctx, lunchWalk)
  lap("menu days")
  const lots = seedStock(ctx)
  lap("stock")
  const past = seedPastFindings(ctx)
  progressFindings(ctx, { ...past, ...lots })
  seedFormula(ctx, people.map((x) => x.p))
  runFeeds(ctx, -1)
  lap("findings + formula")

  // History (pure data first so today's refs follow the past ones).
  ctx.setTime(-1, "22:00")
  const history = buildHistory(ctx, people, loadCatering())
  lap("history built")
  writeRaw(history.forms)
  lap("history forms")
  updateCatering((db) => ({ ...db, seq: { ...db.seq, BAT: history.batchSeq, TRL: history.trolleySeq } }))

  // A diet change yesterday (before the breakfast round), then the breakfast round for today, closed at 20:00.
  ctx.setTime(-1, "13:00")
  const dm = loadCatering().patients.find((p) => p.status === "Admitted" && p.ward === "Ward 5B" && p.dietId === "normal")
  if (dm) updateCatering((db) => changeDiet(db, dm.id, { dietId: "dm-low-salt" }, DIETITIAN(), ctx.day(-1))[0])
  menuRound(ctx, -1, ctx.today, "Breakfast", "15:00", "19:40", { chose: 0.72 })
  ctx.setTime(-1, "20:00")
  closeMenuRound(ctx.today, "Breakfast", NUTSUP())

  lap("breakfast round")
  seedEquipment(ctx, 0)
  lap("equipment")
  runFeeds(ctx, 0)
  if (!lunchWalk) {
    seedToday(ctx)
    closeTrayLineFinding(ctx)
  }

  lap("today")
  // Past operations go in last (one write), newest first after today's.
  ctx.setTime(0, "11:29")
  updateCatering((db) => ({ ...db, operations: [...db.operations, ...history.ops], batches: [...history.batches, ...db.batches], trays: [...history.trays, ...db.trays], trolleys: [...history.trolleys, ...db.trolleys] }))
  seedEntitlements(ctx)
  seedSupportRoleTasks(ctx)
  kfmcSignoffs(ctx)
  lap("history stored")

  // Keep the event log for the other departments: catering keeps its newest 150 events.
  const before = new Set(eventsBefore.map((e) => e.id))
  const mine = loadEvents().filter((e) => !before.has(e.id))
  localStorage.setItem("kfmc-events-v1", JSON.stringify([...mine.slice(0, 150), ...eventsBefore].slice(0, 400)))
}

/** KFMC reviewers have sign-offs waiting: older records move on to the Clinical Dietitian, the Head of F&N Section and the Food Safety Section. */
function kfmcSignoffs(ctx: SeedCtx) {
  const waiting = (templateId: string, step: number) =>
    loadForms().records.filter((r) => r.templateId === templateId && r.status === "In review" && r.step === step)
      .sort((a, b) => (a.header.date || a.createdAt).localeCompare(b.header.date || b.createdAt))
  ctx.setTime(-1, "15:00")
  // Selective menu sheets: 2 at the Clinical Dietitian (step 3), 1 at the Head of F&N Section (step 4).
  const menus = waiting("selective-menu", 1)
  menus.slice(0, 2).forEach((r) => signUp(r.id, 2))
  menus.slice(2, 3).forEach((r) => signUp(r.id, 3))
  // CCP records reviewed by the contractor's project manager reach the Food Safety Section.
  ;[...waiting("ccp-03", 2).slice(0, 1), ...waiting("ccp-01", 2).slice(0, 1)].forEach((r) => signUp(r.id, 3))
  ctx.setTime(0, "11:29")
}

/** The kitchen's maintenance technician and pest control contractor each have work today (planned schedule tasks). */
function seedSupportRoleTasks(ctx: SeedCtx) {
  const iso = (ms: number) => new Date(ms).toISOString()
  ctx.setTime(0, "07:00")
  const plan = (id: string, ref: string, label: string) => ({ kind: "schedule" as const, id, ref, label })
  updateEngine((db0) => {
    let db = db0
    const add = (spec: Parameters<typeof ensureTask>[1]) => { db = ensureTask(db, spec, SYSTEM, true)[1] }
    add({ key: `demo:fmaint:coldroom:${ctx.day(0)}`, title: "Meat cold room above limit · check door seal and compressor", dept: "food", location: "Main kitchen · Meat cold room", source: plan(`pm:coldroom:${ctx.day(0)}`, "CAT-PM-02", "Kitchen equipment maintenance plan"), role: "Maintenance Technician", due: iso(ctx.ms(0, "13:00")), priority: "High" })
    add({ key: `demo:fmaint:dishwasher:${ctx.day(1)}`, title: "Dishwasher final-rinse thermometer calibration", dept: "food", location: "Main kitchen · Dish wash", source: plan(`pm:dishwasher:${ctx.day(1)}`, "CAT-PM-05", "Kitchen equipment maintenance plan"), role: "Maintenance Technician", due: iso(ctx.ms(1, "10:00")) })
    add({ key: `demo:pest:visit:${ctx.day(0)}`, title: "Monthly pest control visit · Main kitchen", dept: "food", location: "Main kitchen", formId: "pest", formHeader: { date: ctx.day(0) }, source: plan(`pest:visit:${ctx.day(0)}`, "PEST-CONTROL", "Pest control service plan"), role: "Pest Control Contractor", due: iso(ctx.ms(0, "15:00")) })
    add({ key: `demo:pest:bait:${ctx.day(3)}`, title: "Bait station check · Dry stores", dept: "food", location: "Main kitchen · Dry stores", source: plan(`pest:bait:${ctx.day(3)}`, "PEST-CONTROL", "Pest control service plan"), role: "Pest Control Contractor", due: iso(ctx.ms(3, "09:00")) })
    return db
  })
  ctx.setTime(0, "11:29")
}

/* ───────────── Checks ───────────── */
const TRAY_S = ["Planned", "Assembled", "Verified", "Dispatched", "Delivered", "Not served", "Collected", "Not eligible", "Cancelled"]
const BATCH_S = ["To Prepare", "Preparing", "Awaiting Verification", "Released"]
const SEL_S = ["Pending", "Selected", "Default", "Declined", "Not distributed", "Not eligible"]
const TROLLEY_S = ["Loading", "Dispatched", "Arrived", "Collected"]
const MENU_S = ["Draft", "Submitted", "Approved", "Returned"]
const STOCK_S = ["Accepted", "Quarantined", "Rejected", "Discarded", "Used"]
const FEED_S = ["To prepare", "Prepared", "Checked", "Delivered", "Received"]
const NCR_S = ["Open", "Assigned", "Under Correction", "Pending Verification", "Closed", "Reopened"]

export function checkCateringDemo(): Check[] {
  const cat = loadCatering()
  const engine = loadEngine()
  const today = new Date(Date.now()).toISOString().slice(0, 10)
  const localToday = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` })()
  void today
  const day = (n: number) => { const [y, m, d] = localToday.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10) }
  const op = cat.operations.find((o) => o.date === localToday)
  const trays = cat.trays
  const todays = op ? trays.filter((t) => t.opId === op.id) : []
  const patients = new Map(cat.patients.map((p) => [p.id, p]))
  const ops = new Map(cat.operations.map((o) => [o.id, o]))
  const beds = new Set(BEDS.map((b) => b.room))
  const trolleys = new Map(cat.trolleys.map((t) => [t.id, t]))
  const admitted = cat.patients.filter((p) => p.status === "Admitted")
  const dischargedToday = cat.patients.filter((p) => p.status === "Discharged" && p.history.some((h) => h.at.slice(0, 10) >= day(-1) && /discharged/i.test(h.change)))
  const live = cat.stock.filter((l) => l.status === "Accepted" && l.qty > 0)
  const expiring = live.filter((l) => l.expiry >= localToday && l.expiry <= day(3))
  const food = engine.ncrs.filter((n) => n.dept === "food")
  const approvedDays = new Set((cat.menuDays || []).filter((m) => m.status === "Approved" && MEALS.includes(m.meal)).map((m) => `${m.cycleDay}|${m.meal}`))
  const past = cat.operations.filter((o) => o.date >= day(-30) && o.date <= day(-1))
  const steps = dayTracker(cat, localToday)
  const step = (k: string) => steps.find((s) => s.key === k)!
  const mealTrays = (m: Meal) => todays.filter((t) => t.meal === m && oralOf(t))
  const month = localToday.slice(0, 7)
  const monthOps = cat.operations.filter((o) => o.date.startsWith(month))
  const monthTrays = trays.filter((t) => monthOps.some((o) => o.id === t.opId) && oralOf(t))
  const kpi = monthKpis(month).find((k) => k.kpi.startsWith("Meals served vs planned"))!
  const verifiedSum = verifiedDays(month).reduce((n, d) => n + Object.values(d.counts).flat().reduce((a, b) => a + b, 0), 0)
  const liveSum = monthOps.filter((o) => o.verified).reduce((n, o) => n + trays.filter((t) => t.opId === o.id && (t.status === "Delivered" || t.status === "Collected")).length, 0)
  const lightSum = monthOps.filter((o) => o.verified && !trays.some((t) => t.opId === o.id)).reduce((n, o) => n + Object.values(o.verified!.counts).flat().reduce((a, b) => a + b, 0), 0)
  const trayStep = step("trays")
  const [sentShown, totalShown] = (trayStep.detail.match(/(\d+)\/(\d+) trays dispatched/) || [, "-1", "-1"]).slice(1).map(Number)
  const cost = costSummary(cat, localToday).perMeal.find((m) => m.meal === "Breakfast")!
  const sixMonths = new Set(cat.operations.filter((o) => o.verified).map((o) => o.date.slice(0, 7)))
  const expectedAdmitted = dischargedToday.length >= DISCHARGES ? INPATIENTS : ADMITTED_BEFORE_DISCHARGES
  return [
    countCheck("Admitted inpatients (108 after the 6 discharges)", admitted.length, expectedAdmitted, expectedAdmitted),
    equalCheck("Admitted + discharged today = 114 beds filled before discharges", admitted.length + Math.min(dischargedToday.length, DISCHARGES), ADMITTED_BEFORE_DISCHARGES),
    { name: "Admitted patients on distinct shared beds", ok: new Set(admitted.map((p) => p.room)).size === admitted.length && admitted.every((p) => beds.has(p.room)), detail: `${admitted.length} patients` },
    countCheck("Patients with diets, allergies, NPO and isolation flags", Math.min(admitted.filter((p) => p.allergies.length).length, admitted.filter((p) => p.npo).length, admitted.filter((p) => p.isolation).length, new Set(admitted.map((p) => p.dietId)).size), 3),
    countCheck("Stock lots", cat.stock.length, 40, 40),
    countCheck("Lots expiring within 3 days", expiring.length, 3, 3),
    countCheck("Quarantined lots", cat.stock.filter((l) => l.status === "Quarantined").length, 1, 1),
    countCheck("Rejected lots", cat.stock.filter((l) => l.status === "Rejected").length, 1, 1),
    countCheck("Suppliers", new Set(cat.stock.map((l) => l.supplier)).size, 6, 6),
    countCheck("Approved menu options (7 cycle days × 3 meals)", approvedDays.size, 21, 21),
    countCheck("Formula feed orders", (cat.formula || []).filter((f) => f.status === "Active").length, 4, 4),
    countCheck("Food findings (NCRs)", food.length, 8),
    countCheck("Closed operations in the last 30 days", past.filter((o) => o.status === "Closed" && o.verified).length, 30, 30),
    countCheck("Months with KFMC-verified catering days", sixMonths.size, 6),
    countCheck("Equipment readings today (OPRP-RF-02 + room temperature)", loadForms().records.filter((r) => (r.templateId === "oprp-02" || r.templateId === "room-temp") && r.header.date === localToday).length, 12, 12),
    countCheck("Cold rooms out of range today", loadForms().records.filter((r) => r.templateId === "oprp-02" && r.header.date === localToday && issuesOf(templateById(r.templateId, r.rev)!, r).length).length, 1, 1),
    { name: "Today: Breakfast delivered", ok: !!op && mealTrays("Breakfast").length > 0 && mealTrays("Breakfast").every((t) => ["Delivered", "Not served", "Collected"].includes(t.status)), detail: `${mealTrays("Breakfast").length} oral trays` },
    { name: "Today: Lunch at Cook", ok: step("issue").status === "Done" && step("cook").meal === "Lunch", detail: `${step("cook").meal} · ${step("cook").detail}` },
    { name: "Today: Dinner at Patients choosing (menu round open, demand not final)", ok: step("demand").meal === "Dinner" && !!op?.sessions.find((s) => s.meal === "Dinner" && !s.final) && cat.selections.some((s) => s.date === localToday && s.meal === "Dinner" && s.status === "Selected"), detail: step("demand").detail },
    coverageCheck("Tray", trays.map((t) => t.status), TRAY_S),
    coverageCheck("Batch", cat.batches.map((b) => b.status), BATCH_S),
    coverageCheck("Selection", cat.selections.map((s) => s.status), SEL_S),
    coverageCheck("Trolley", cat.trolleys.map((t) => t.status), TROLLEY_S),
    coverageCheck("Menu day", (cat.menuDays || []).map((m) => m.status), MENU_S),
    coverageCheck("Stock lot", cat.stock.map((l) => l.status), STOCK_S),
    coverageCheck("Formula feed", (cat.feeds || []).map((f) => f.status), FEED_S),
    coverageCheck("Finding (NCR)", food.map((n) => n.status), NCR_S),
    statusCheck("Catering records", [...cat.patients.map((p) => p.status), ...cat.stock.map((l) => l.status), ...cat.operations.map((o) => o.status), ...cat.batches.map((b) => b.status), ...trays.map((t) => t.status), ...cat.trolleys.map((t) => t.status), ...cat.selections.map((s) => s.status), ...(cat.menuDays || []).map((m) => m.status), ...(cat.feeds || []).map((f) => f.status), ...(cat.formula || []).map((f) => f.status), ...food.map((n) => n.status)]),
    fkCheck("Tray → patient", trays, (t) => t.patientId, (k) => patients.has(k)),
    fkCheck("Tray → patient → shared bed", trays, (t) => patients.get(t.patientId)?.room, (k) => beds.has(k)),
    fkCheck("Tray → operation", trays, (t) => t.opId, (k) => ops.has(k)),
    fkCheck("Tray → trolley", trays, (t) => t.trolleyId, (k) => trolleys.has(k)),
    fkCheck("Batch → operation", cat.batches, (b) => b.opId, (k) => ops.has(k)),
    fkCheck("Trolley → operation", cat.trolleys, (t) => t.opId, (k) => ops.has(k)),
    fkCheck("Selection → patient", cat.selections, (s) => s.patientId, (k) => patients.has(k)),
    fkCheck("Formula / feed → patient", [...(cat.formula || []), ...(cat.feeds || [])], (f) => f.patientId, (k) => patients.has(k)),
    datesCheck("Operations (closed = verified)", cat.operations, (o) => o.status === "Closed", (o) => o.verified?.at),
    datesCheck("Batches released", cat.batches, (b) => b.status === "Released", (b) => b.releasedAt),
    datesCheck("Trays collected", trays, (t) => t.status === "Collected", (t) => (t.trolleyId ? trolleys.get(t.trolleyId)?.collectedAt : undefined)),
    datesCheck("Trolleys collected", cat.trolleys, (t) => t.status === "Collected", (t) => t.collectedAt),
    datesCheck("Feeds received", cat.feeds || [], (f) => f.status === "Received", (f) => f.history[f.history.length - 1]?.at),
    datesCheck("Selections made", cat.selections, (s) => s.status === "Selected" || s.status === "Default", (s) => s.at),
    datesCheck("Findings closed", food, (n) => n.status === "Closed", (n) => n.decision?.at),
    equalCheck("Meals served vs planned (monthly KPI)", Number((kpi.detail.match(/^(\d+) of (\d+)/) || [])[1] ?? -1) * 100000 + Number((kpi.detail.match(/^(\d+) of (\d+)/) || [])[2] ?? -1), monthTrays.filter((t) => t.status === "Delivered" || t.status === "Collected").length * 100000 + monthTrays.length),
    equalCheck("Verified meals of the month (extract source) vs delivered trays", verifiedSum, liveSum + lightSum),
    equalCheck("Today's tracker: Lunch trays dispatched", sentShown * 1000 + totalShown, mealTrays("Lunch").filter((t) => ["Dispatched", "Delivered", "Not served", "Collected"].includes(t.status)).length * 1000 + mealTrays("Lunch").length),
    equalCheck("Daily report: Breakfast trays (cost per tray)", cost.trays, mealTrays("Breakfast").length),
  ]
}
