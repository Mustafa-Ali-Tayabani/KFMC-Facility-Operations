/**
 * Catering improvement pass 2 — data rules for sections B–D:
 *  B.9  formula / enteral feeds (order → Formula Room → Diet Technician check → ward → nurse)
 *  B.11 late admissions (transfers, NPO, discharge and diet changes go through changeDiet)
 *  C.12 reorder minimums and suggested purchases from the next 3 days of menus
 *  C.13 cost per portion / patient-day / meal type from the issued ingredients
 *  C.14 returned portions per dish and the waste % that flags a dish for menu review
 *  D.15 health-certificate and training expiry alerts (30 / 7 / 0 days) and the food-handling roster block
 *  D.16 simulated cold-room sensor feed filling OPRP-RF-02 and room-temperature records
 * Every number here is a sample — Pending KFMC confirmation.
 */
import {
  CYCLE,
  DIETS,
  ITEM_HOME,
  MEALS,
  allowed,
  changeDiet,
  cycleDay,
  dietOf,
  loadCatering,
  operationFor,
  recipeOf,
  todayIso,
  updateCatering,
  type CateringDb,
  type FeedRun,
  type FeedStatus,
  type FormulaOrder,
  type Meal,
  type Patient,
  type Tray,
} from "./catering-data"
import { ensureTask, notify, setTaskStatus, updateEngine, type Actor } from "./engine"
import { foodConfig } from "./food-config"
import { logEvent } from "./event-log"
import { fileFormRecord } from "./catering-forms"
import { cellKey, loadForms, saveForms, formsKey, templateById } from "./forms-data"
import { onFormSubmitted } from "./form-links"
import { load as loadOps, type RecordItem } from "./operations-data"
import { registerPrefill, type Prefill } from "./form-prefill"

const uid = () => crypto.randomUUID()
const nowIso = () => new Date().toISOString()
const SYSTEM: Actor = { role: "System", person: "System" }
const seq = (db: CateringDb, prefix: string): [string, CateringDb] => {
  const n = (db.seq[prefix] || 0) + 1
  return [`${prefix}-${String(n).padStart(4, "0")}`, { ...db, seq: { ...db.seq, [prefix]: n } }]
}

/* ───────────── B.9 Formula / enteral feeds ───────────── */
export const FORMULA_ROOM = "Formula Room Technician"
export const FORMULA_PRODUCTS = ["Standard polymeric 1.0 kcal/mL", "High-protein 1.5 kcal/mL", "Renal formula 2.0 kcal/mL", "Diabetic formula 1.0 kcal/mL", "Peptide-based 1.0 kcal/mL"]
export const FORMULA_ROUTES: FormulaOrder["route"][] = ["Oral", "NG tube", "PEG", "NJ tube"]
export const FREQUENCIES: Record<string, string[]> = { "Every 4 h": ["06:00", "10:00", "14:00", "18:00", "22:00"], "Every 6 h": ["06:00", "12:00", "18:00"], "Three times a day": ["08:00", "13:00", "18:00"], "Twice a day": ["08:00", "18:00"] }
/** What each feed step needs, and who does it. */
export const FEED_STEPS: Record<FeedStatus, { next?: FeedStatus; role: string[]; verb: string }> = {
  "To prepare": { next: "Prepared", role: [FORMULA_ROOM], verb: "Prepare & label" },
  Prepared: { next: "Checked", role: ["Diet Technician"], verb: "Check against the order" },
  Checked: { next: "Delivered", role: [FORMULA_ROOM, "Food Server"], verb: "Deliver to the ward" },
  Delivered: { next: "Received", role: ["Ward Nurse"], verb: "Acknowledge on the ward" },
  Received: { role: [], verb: "" },
}
export function orderFormula(db: CateringDb, o: Omit<FormulaOrder, "id" | "ref" | "status" | "by" | "at" | "times">, actor: Actor): [CateringDb, string] {
  if (actor.role !== "Clinical Dietitian") return [db, "Only the Clinical Dietitian orders formula feeds"]
  if (!o.volumeMl || o.volumeMl <= 0) return [db, "Enter the volume per feed"]
  const p = db.patients.find((x) => x.id === o.patientId)!
  let ref: string
  let out: CateringDb
  ;[ref, out] = seq(db, "EN")
  // A new order replaces the patient's active one.
  const formula = (out.formula || []).map((f) => (f.patientId === o.patientId && f.status === "Active" ? { ...f, status: "Stopped" as const } : f))
  const order: FormulaOrder = { ...o, id: uid(), ref, times: FREQUENCIES[o.frequency] || FREQUENCIES["Every 6 h"], status: "Active", by: actor.person, at: nowIso() }
  out = { ...out, formula: [order, ...formula], feeds: (out.feeds || []).filter((f) => !(f.patientId === o.patientId && f.status === "To prepare")) }
  out = ensureFeeds(out, todayIso())
  logEvent("formula.ordered", `Formula order ${ref} · ${p.room} · ${o.product} ${o.volumeMl} mL ${o.frequency} · ${o.route}`, actor, [`${FORMULA_ROOM} tasks for today`, "Diet Technician check", "Ward Nurse acknowledgement"])
  updateEngine((e) => notify(e, FORMULA_ROOM, "task", `New formula order ${ref} · ${p.room}: ${o.product} ${o.volumeMl} mL · ${o.frequency}`, { type: "patient", id: p.id }))
  return [out, ""]
}
export function stopFormula(db: CateringDb, orderId: string, actor: Actor): CateringDb {
  return { ...db, formula: (db.formula || []).map((f) => (f.id === orderId ? { ...f, status: "Stopped", note: `Stopped by ${actor.person}` } : f)), feeds: (db.feeds || []).filter((f) => !(f.orderId === orderId && f.status === "To prepare")) }
}
/** Today's feeds for every active order (once), each with a Formula Room task. */
export function ensureFeeds(db: CateringDb, date: string): CateringDb {
  const have = new Set((db.feeds || []).filter((f) => f.date === date).map((f) => `${f.orderId}|${f.time}`))
  const add: FeedRun[] = []
  ;(db.formula || []).filter((o) => o.status === "Active").forEach((o) => {
    const p = db.patients.find((x) => x.id === o.patientId)
    if (!p || p.status !== "Admitted") return
    o.times.forEach((time) => {
      if (have.has(`${o.id}|${time}`)) return
      add.push({ id: uid(), orderId: o.id, date, time, patientId: p.id, ward: p.ward, room: p.room, product: o.product, volumeMl: o.volumeMl, route: o.route, status: "To prepare", history: [{ at: nowIso(), by: "System", text: `Planned from ${o.ref}` }] })
    })
  })
  if (!add.length) return db
  updateEngine((e) => add.reduce((d, f) => ensureTask(d, { key: `feed:${f.id}`, title: `Prepare & label formula · ${f.room} · ${f.time}`, dept: "food", location: "Formula room", source: { kind: "event", id: f.id, ref: f.room, label: "Formula feed" }, role: FORMULA_ROOM, due: new Date(new Date(`${date}T${f.time}:00`).getTime() - 45 * 60000).toISOString(), priority: "High", note: `${f.product} · ${f.volumeMl} mL · ${f.route}` }, SYSTEM, true)[1], e))
  return { ...db, feeds: [...add, ...(db.feeds || [])] }
}
export const feedsFor = (db: CateringDb, date: string) => (db.feeds || []).filter((f) => f.date === date).sort((a, b) => a.time.localeCompare(b.time) || a.room.localeCompare(b.room))
export const feedsToAck = (db: CateringDb, date: string, ward: string) => feedsFor(db, date).filter((f) => f.ward === ward && f.status === "Delivered")
export function advanceFeed(db: CateringDb, id: string, actor: Actor): [CateringDb, string] {
  const f = (db.feeds || []).find((x) => x.id === id)!
  const step = FEED_STEPS[f.status]
  if (!step.next) return [db, ""]
  if (!step.role.includes(actor.role)) return [db, `${step.verb}: ${step.role.join(" or ")}`]
  // The check is a second pair of eyes: the person who prepared can't check.
  if (f.status === "Prepared" && f.history.some((h) => h.text.startsWith("Prepared") && h.by === actor.person)) return [db, "The feed must be checked by someone other than the person who prepared it"]
  const label = f.status === "To prepare" ? `${f.room} · ${f.product} · ${f.volumeMl} mL · ${f.route} · prepared ${new Date().toTimeString().slice(0, 5)} · use within 4 h` : f.label
  const text = f.status === "To prepare" ? `Prepared & labelled · ${label}` : f.status === "Prepared" ? "Checked against the order" : f.status === "Checked" ? "Delivered to the ward" : "Received on the ward"
  const out = { ...db, feeds: (db.feeds || []).map((x) => (x.id === id ? { ...x, status: step.next!, label, history: [...x.history, { at: nowIso(), by: actor.person, text }] } : x)) }
  updateEngine((e) => {
    let n = e
    const task = n.tasks.find((t) => t.key === `feed:${id}`)
    if (task && f.status === "To prepare") n = setTaskStatus(n, task.id, "Completed", actor, "Prepared & labelled")
    if (step.next === "Prepared") n = notify(n, "Diet Technician", "task", `Formula feed ready to check · ${f.room} ${f.time}`, { type: "patient", id: f.patientId })
    if (step.next === "Delivered") n = notify(n, "Ward Nurse", "task", `Formula feed delivered · ${f.ward} ${f.room} ${f.time} — acknowledge on My ward`, { type: "patient", id: f.patientId })
    return n
  })
  if (step.next === "Delivered") logEvent("formula.delivered", `Formula feed delivered · ${f.room} ${f.time}`, actor, ["Ward Nurse to acknowledge"])
  return [out, ""]
}
export const ackFeed = (db: CateringDb, id: string, actor: Actor): CateringDb => advanceFeed(db, id, actor)[0]

/* ───────────── B.11 Late admission ───────────── */
/** Admits a patient; after release the tray is added to every meal not yet dispatched and the batch counts follow. */
export function admitPatient(db: CateringDb, p: Pick<Patient, "label" | "ward" | "room" | "dietId" | "allergies">, actor: Actor): [CateringDb, string] {
  if (!p.room.trim()) return [db, "Enter the room / bed"]
  if (db.patients.some((x) => x.status === "Admitted" && x.room === p.room.trim())) return [db, `Bed ${p.room} is occupied`]
  const n = db.patients.length + 1
  const np: Patient = { id: uid(), mrn: `SYN-${String(900000 + n)}`, label: p.label || `Patient ${n}`, hospital: "Main Hospital", ward: p.ward, room: p.room.trim(), dietId: p.dietId, allergies: p.allergies, isolation: false, npo: false, status: "Admitted", history: [{ at: nowIso(), by: `${actor.person} (${actor.role})`, change: "Admitted" }] }
  let out: CateringDb = { ...db, patients: [...db.patients, np] }
  const op = operationFor(out, todayIso())
  // changeDiet with a no-op patch can't add trays, so a diet "change" to the same diet isn't used: plan via a status touch.
  if (op?.status === "Released") {
    out = { ...out, patients: out.patients.map((x) => (x.id === np.id ? { ...x, status: "Transferred" } : x)) }
    ;[out] = changeDiet(out, np.id, { status: "Admitted" }, actor)
    updateEngine((e) => ["Food Server", "Head Chef"].reduce((d, r) => notify(d, r, "task", `Late admission · ${np.ward} ${np.room} · ${dietOf(np.dietId)?.name} — tray added to the meals not yet dispatched`, { type: "operation", id: op.id }), e))
  }
  logEvent("patient.admitted", `Admitted · ${np.ward} ${np.room} · ${dietOf(np.dietId)?.name}`, actor, op?.status === "Released" ? ["Trays added", "Batch counts updated", "Food Server and Head Chef alerted"] : ["Counted in the next demand"])
  return [out, ""]
}

/* ───────────── C.12 Reorder minimums and purchase suggestions ───────────── */
export type StockLine = { item: string; unit: string; onHand: number; min: number; need3d: number; suggested: number }
const usable = (db: CateringDb, item: string) => db.stock.filter((l) => l.item === item && l.status === "Accepted" && l.expiry >= todayIso()).reduce((n, l) => n + l.qty, 0)
/** Ingredient need for the next `days` days of cycle menus × today's admitted patients per allowed diet. */
export function menuNeed(db: CateringDb, days = 3): Record<string, number> {
  const need: Record<string, number> = {}
  const pts = db.patients.filter((p) => p.status === "Admitted" && !p.npo)
  for (let d = 1; d <= days; d++) {
    const date = new Date(Date.now() + d * 86400000).toISOString().slice(0, 10)
    MEALS.forEach((m: Meal) => CYCLE[cycleDay(date)][m].forEach((rid) => {
      const r = recipeOf(rid)
      if (!r) return
      const portions = pts.filter((p) => allowed(r, dietOf(p.dietId) || DIETS[0])).length
      r.ingredients.forEach((g) => (need[g.item] = (need[g.item] || 0) + g.perPortion * portions))
    }))
  }
  return need
}
export function stockLines(db: CateringDb): StockLine[] {
  const cfg = foodConfig()
  const need = menuNeed(db)
  return Object.keys(ITEM_HOME).map((item) => {
    const onHand = +usable(db, item).toFixed(2)
    const min = cfg.reorderMin[item] ?? 0
    const need3d = +(need[item] || 0).toFixed(2)
    return { item, unit: ITEM_HOME[item].unit, onHand, min, need3d, suggested: Math.max(0, Math.ceil(need3d + min - onHand)) }
  })
}
export const belowMinimum = (db: CateringDb) => stockLines(db).filter((l) => l.onHand < l.min)
/** Alerts the Food Storekeeper and Head Chef once a day for each item that falls below its minimum. */
export function alertBelowMinimum(db: CateringDb = loadCatering()) {
  const key = `kfmc-low-${todayIso()}`
  const done: string[] = JSON.parse(localStorage.getItem(key) || "[]")
  const fresh = belowMinimum(db).filter((l) => !done.includes(l.item))
  if (!fresh.length) return
  localStorage.setItem(key, JSON.stringify([...done, ...fresh.map((l) => l.item)]))
  updateEngine((e) => fresh.reduce((d, l) => ["Food Storekeeper", "Head Chef"].reduce((x, r) => notify(x, r, "sla", `Below reorder minimum · ${l.item}: ${l.onHand} ${l.unit} on hand, minimum ${l.min} — suggested purchase ${l.suggested} ${l.unit}`, { type: "stock", id: l.item }), d), e))
  fresh.forEach((l) => logEvent("stock.below_min", `${l.item} below minimum (${l.onHand}/${l.min} ${l.unit})`, SYSTEM, [`Suggested purchase ${l.suggested} ${l.unit}`]))
}

/* ───────────── C.13 Cost per meal ───────────── */
export const batchCost = (b: CateringDb["batches"][number]) => b.issued.reduce((n, i) => n + i.qty * (foodConfig().unitCost[i.item] ?? 0), 0)
export function costSummary(db: CateringDb, date: string) {
  const batches = db.batches.filter((b) => b.date === date && b.issued.length)
  const total = batches.reduce((n, b) => n + batchCost(b), 0)
  const perMeal = MEALS.map((m) => {
    const bs = batches.filter((b) => b.meal === m)
    const cost = bs.reduce((n, b) => n + batchCost(b), 0)
    const trays = db.trays.filter((t) => t.date === date && t.meal === m && !["Not eligible", "Cancelled"].includes(t.status)).length
    return { meal: m, cost, trays, perTray: trays ? cost / trays : 0 }
  })
  const patients = new Set(db.trays.filter((t) => t.date === date && !["Not eligible", "Cancelled"].includes(t.status)).map((t) => t.patientId)).size
  const perDish = batches.map((b) => ({ id: b.id, ref: b.ref, dish: recipeOf(b.recipeId)?.name || b.recipeId, meal: b.meal, qty: b.qty, cost: batchCost(b), perPortion: b.qty ? batchCost(b) / b.qty : 0 }))
  return { total, perMeal, perDish, patients, perPatientDay: patients ? total / patients : 0 }
}

/* ───────────── C.14 Waste per dish ───────────── */
/** Returned portions recorded at collection: 0, ½ or 1 portion back per dish. */
export function recordReturned(db: CateringDb, trayId: string, returned: Record<string, number>, actor: Actor): CateringDb {
  const text = Object.entries(returned).filter(([, v]) => v > 0).map(([id, v]) => `${recipeOf(id)?.name} ${v === 1 ? "all" : "half"}`).join(", ") || "nothing returned"
  return { ...db, trays: db.trays.map((t) => (t.id === trayId ? { ...t, returned, history: [...t.history, { at: nowIso(), by: actor.person, text: `Returned portions · ${text}` }] } : t)) }
}
export type DishWaste = { id: string; dish: string; produced: number; chosen: number; served: number; returned: number; notServed: number; wastePct: number; flagged: boolean }
export function wasteByDish(db: CateringDb, date: string): DishWaste[] {
  const limit = foodConfig().wastePct
  const trays = db.trays.filter((t: Tray) => t.date === date)
  const ids = [...new Set(db.batches.filter((b) => b.date === date).map((b) => b.recipeId))]
  return ids.map((id) => {
    const produced = db.batches.filter((b) => b.date === date && b.recipeId === id).reduce((n, b) => n + b.qty, 0)
    const chosen = (db.selections || []).filter((s) => s.date === date && s.status === "Selected" && s.items.includes(id)).length
    const served = trays.filter((t) => ["Delivered", "Collected"].includes(t.status) && t.items.includes(id)).length
    const returned = trays.reduce((n, t) => n + (t.returned?.[id] || 0), 0)
    const notServed = trays.filter((t) => t.status === "Not served" && t.items.includes(id)).length
    const wastePct = served + notServed ? Math.round(((returned + notServed) / (served + notServed)) * 100) : 0
    return { id, dish: recipeOf(id)?.name || id, produced, chosen, served, returned, notServed, wastePct, flagged: served + notServed >= 3 && wastePct > limit }
  }).sort((a, b) => b.wastePct - a.wastePct)
}
/** A dish over the waste limit goes to the Head Chef and Clinical Dietitian for menu review (once a day). */
export function alertWaste(db: CateringDb, date: string) {
  const key = `kfmc-waste-${date}`
  const done: string[] = JSON.parse(localStorage.getItem(key) || "[]")
  const fresh = wasteByDish(db, date).filter((w) => w.flagged && !done.includes(w.id))
  if (!fresh.length) return
  localStorage.setItem(key, JSON.stringify([...done, ...fresh.map((w) => w.id)]))
  updateEngine((e) => fresh.reduce((d, w) => ["Head Chef", "Clinical Dietitian"].reduce((x, r) => notify(x, r, "sla", `Menu review · ${w.dish}: ${w.wastePct}% returned or not served today (limit ${foodConfig().wastePct}%)`, { type: "operation", id: date }), d), e))
  fresh.forEach((w) => logEvent("waste.flagged", `${w.dish} · ${w.wastePct}% waste`, SYSTEM, ["Menu review: Head Chef, Clinical Dietitian"]))
}

/* ───────────── D.15 Staff certificates and training ───────────── */
const STAFF_KEY = "kfmc-food-staff-v2"
type StaffExtra = { trainingExpiry: string; onDuty: boolean }
/** Sample training expiries (food-hygiene course) for the seeded food handlers. */
const TRAINING = ["2027-05-01", "2026-12-12", "2027-02-01", "2026-12-08", "2027-03-15", "2026-12-31", "2027-01-20", "2027-04-04"]
export function staffExtra(staff: RecordItem[]): Record<string, StaffExtra> {
  const saved: Record<string, StaffExtra> = JSON.parse(localStorage.getItem(STAFF_KEY) || "{}")
  let changed = false
  staff.forEach((p, i) => { if (!saved[p.id]) { saved[p.id] = { trainingExpiry: TRAINING[i % TRAINING.length], onDuty: true }; changed = true } })
  if (changed) localStorage.setItem(STAFF_KEY, JSON.stringify(saved))
  return saved
}
export function setOnDuty(id: string, onDuty: boolean) {
  const saved: Record<string, StaffExtra> = JSON.parse(localStorage.getItem(STAFF_KEY) || "{}")
  localStorage.setItem(STAFF_KEY, JSON.stringify({ ...saved, [id]: { ...saved[id], onDuty } }))
}
export const daysTo = (d?: string) => (d ? Math.ceil((new Date(`${d}T00:00:00`).getTime() - new Date(`${todayIso()}T00:00:00`).getTime()) / 86400000) : 9999)
/** 30 / 7 / 0-day stage of a date, or null when further than 30 days. */
export const expiryStage = (d?: string): 30 | 7 | 0 | null => { const n = daysTo(d); return n <= 0 ? 0 : n <= 7 ? 7 : n <= 30 ? 30 : null }
/** Expired certificate or training: blocked from food-handling tasks on the roster. */
export const staffBlocked = (p: RecordItem, x?: StaffExtra) => daysTo(p.idExpiry) <= 0 || daysTo(x?.trainingExpiry) <= 0
export function alertStaffExpiry(staff: RecordItem[]) {
  const extra = staffExtra(staff)
  const key = "kfmc-staff-alerts"
  const done: string[] = JSON.parse(localStorage.getItem(key) || "[]")
  const fresh: { k: string; text: string }[] = []
  staff.forEach((p) => {
    ;([["Health certificate", p.idExpiry], ["Food-hygiene training", extra[p.id]?.trainingExpiry]] as const).forEach(([what, d]) => {
      const st = expiryStage(d)
      if (st === null) return
      const k = `${p.id}:${what}:${st}`
      if (done.includes(k)) return
      fresh.push({ k, text: st === 0 ? `${what} expired · ${p.title} (${d}) — blocked from food handling` : `${what} expires in ${daysTo(d)} days · ${p.title} (${d})` })
    })
  })
  if (!fresh.length) return
  localStorage.setItem(key, JSON.stringify([...done, ...fresh.map((f) => f.k)]))
  updateEngine((e) => fresh.reduce((d, f) => ["Food Safety Specialist", "Head Chef"].reduce((x, r) => notify(x, r, "sla", f.text, { type: "task", id: "staff" }), d), e))
  fresh.forEach((f) => logEvent("staff.cert_expiring", f.text, SYSTEM, ["Food Safety Specialist and Head Chef alerted"]))
}
export const foodStaff = (): RecordItem[] => (loadOps().records["Staff & Roster"] || []).filter((p) => p.department === "Catering" || p.department === "Food & Nutrition")

/* ───────────── D.16 Cold-room sensor feed (simulated) ───────────── */
const SENSOR: Actor = { role: "Sensor", person: "Cold-room sensor" }
const slotIndex = (rows: string[], now = new Date()) => {
  const mins = (r: string) => { const [t, ap] = r.split(" "); const [h, m] = t.split(":").map(Number); return ((h % 12) + (ap === "PM" ? 12 : 0)) * 60 + (m || 0) }
  const cur = now.getHours() * 60 + now.getMinutes()
  let idx = 0
  rows.forEach((r, i) => { if (mins(r) <= cur) idx = i })
  return idx
}
/**
 * One sensor sweep: writes the current slot's temperature for every cold room (OPRP-RF-02) and store room
 * (room temperature), on today's record per unit — created by the sensor when missing. A reading over the limit
 * raises the form's corrective action and a breach alert. `breach` forces one out-of-limit reading (demo).
 */
export function sensorSweep(breach?: string): { written: number; breaches: string[] } {
  const date = todayIso()
  const breaches: string[] = []
  let written = 0
  const write = (templateId: string, headerKey: string, unit: string, header: Record<string, string>, temp: number, limit: number) => {
    const t = templateById(templateId)!
    const r = slotIndex(t.sections[0].rows)
    const db = loadForms()
    let rec = db.records.find((x) => x.templateId === templateId && x.header[headerKey] === unit && x.header.date === date && x.createdBy === SENSOR.person)
    const k = cellKey(0, r, "temp")
    if (rec?.values[k] && unit !== breach) return
    const value = String(temp)
    if (!rec) rec = fileFormRecord(templateId, header, { [k]: value }, {}, SENSOR, "Filled automatically by the cold-room sensor feed")
    else {
      const next = { ...rec, values: { ...rec.values, [k]: value }, remarks: rec.remarks || "Filled automatically by the cold-room sensor feed" }
      saveForms({ ...db, records: db.records.map((x) => (x.id === rec!.id ? next : x)) })
      window.dispatchEvent(new StorageEvent("storage", { key: formsKey }))
      onFormSubmitted(next, SENSOR, false)
    }
    written++
    if (temp > limit) {
      breaches.push(`${unit} ${value} °C`)
      updateEngine((e) => ["Food Safety Team", "Food Safety Specialist", "Maintenance Technician"].reduce((d, role) => notify(d, role, "sla", `Sensor breach · ${unit}: ${value} °C (limit ${limit} °C) at ${t.sections[0].rows[r]}`, { type: "form", id: rec!.id }), e))
      logEvent("sensor.breach", `${unit} ${value} °C (limit ${limit} °C)`, SENSOR, ["Corrective action opened from the form", "Food Safety and Maintenance alerted"])
    }
  }
  const rooms = templateById("oprp-02")!.header[0].options || []
  rooms.forEach((unit) => {
    const freezer = /freez/i.test(unit)
    const limit = freezer ? -18 : 5
    const temp = unit === breach ? (freezer ? -12.5 : 9.4) : +(freezer ? -21 + Math.random() * 2 : 2 + Math.random() * 2).toFixed(1)
    write("oprp-02", "unit", unit, { unit, kind: freezer ? "Freezer" : "Chiller", date }, temp, limit)
  })
  ;(templateById("room-temp")!.header[0].options || []).forEach((room) => write("room-temp", "room", room, { room, date }, room === breach ? 27.1 : +(20 + Math.random() * 3).toFixed(1), 24.5))
  return { written, breaches }
}
export { updateCatering }

/* ───────────── B.10 Tray feedback feeds the inspection and evaluation forms ───────────── */
const RATE: Record<string, number> = { Good: 1, OK: 2, Poor: 3 }
const RATING = ["1 Excellent", "2 Acceptable", "3 Not acceptable"]
registerPrefill((templateId, header): Prefill | null => {
  const date = header.date || todayIso()
  const db = loadCatering()
  const withFb = db.trays.filter((t) => t.date === date && t.feedback)
  if (templateId === "patient-meal" && header.ward) {
    const rows = withFb.filter((t) => t.ward === header.ward)
    if (!rows.length) return null
    const values: Record<string, string> = {}
    rows.forEach((t, i) => {
      const p = db.patients.find((x) => x.id === t.patientId)
      const f = t.feedback!
      values[cellKey(0, i, "mrn")] = p?.mrn || ""
      values[cellKey(0, i, "diet")] = dietOf(t.dietId)?.name || ""
      values[cellKey(0, i, "iso")] = p?.isolation ? "ISO" : "Non-ISO"
      values[cellKey(0, i, "meal")] = f.temp !== "Poor" && f.taste !== "Poor" ? "Yes" : "No"
      values[cellKey(0, i, "comment")] = `${t.meal}: temperature ${f.temp} · taste ${f.taste} · quantity ${f.qty} (${f.channel})`
    })
    return { values, extraRows: { 0: rows.map((t) => t.room) } as Record<number, string[]>, remarks: `${rows.length} rooms pre-filled from today's tray feedback` }
  }
  if (templateId === "food-eval" && header.meal) {
    const t = templateById("food-eval")!
    const rows = withFb.filter((x) => x.meal === header.meal)
    if (!rows.length) return null
    const values: Record<string, string> = {}
    t.sections[0].rows.forEach((row, r) => {
      const mine = rows.filter((x) => dietOf(x.dietId)?.name === row)
      if (!mine.length) return
      const avg = Math.round(mine.reduce((n, x) => n + RATE[x.feedback!.taste], 0) / mine.length)
      values[cellKey(0, r, "items")] = [...new Set(mine.flatMap((x) => x.items.map((id) => recipeOf(id)?.name || id)))].join(", ")
      values[cellKey(0, r, "taste")] = RATING[Math.min(3, Math.max(1, avg)) - 1]
    })
    return Object.keys(values).length ? { values, extraRows: {}, remarks: `Taste pre-filled from ${rows.length} patient feedback ratings` } : null
  }
  return null
})
