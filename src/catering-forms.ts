/**
 * Catering daily operation ↔ official forms and the shared engine: files the KFMC form records the
 * operation produces (F&N-MT, OPRP-RF-01, CCP-CF-04, F&N-TTT), releases the plan as tasks (once),
 * and keeps plan tasks in step with the records and batches they depend on.
 */
import { cellIssue, cellKey, colsOf, currentRevision, defOf, fillRoles, formsKey, limitOf, loadForms, nextRef, ownersOf, recheckKey, recheckOf, rowsOf, saveForms, signRecord, templateById, type Column, type FormRecord, type FormTemplate } from "./forms-data"
import { onFormEvent, onFormSigned, onFormSubmitted } from "./form-links"
import { accountFor } from "./departments"
import { ensureTask, loadEngine, notify, setTaskStatus, taskDone, updateEngine, type Actor, type EngineDb, type Task, type TaskStatus } from "./engine"
import {
  FACILITY,
  ITEM_HOME,
  KITCHEN_SUP,
  TRAY_LINE,
  demandCount,
  dietOf,
  loadCatering,
  operationFor,
  planSession,
  receiveLots,
  recipeOf,
  setFinal,
  updateCatering,
  type CateringDb,
  type Meal,
  type Operation,
  type ReceiptLine,
  type Trolley,
  type Batch,
  batchChecks,
  WARDS,
  EXPECTED_DELIVERIES,
  deliveryReceived,
  type Session,
  applyCutoff,
  cutoffAt,
  cutoffClosed,
  loadDemand,
  menuDayFor,
  type Selection,
} from "./catering-data"
import { logEvent } from "./event-log"
import { foodConfig } from "./food-config"

/** Files a form record produced by the operation, signed by the actor when their role fills the form. */
export function fileFormRecord(templateId: string, header: Record<string, string>, values: Record<string, string>, extraRows: Record<number, string[]>, actor: Actor, remarks = ""): FormRecord {
  const db = loadForms()
  const t = templateById(templateId)!
  const def = defOf(templateId)
  const [ref, withSeq] = nextRef(db, t)
  const at = new Date().toISOString()
  const fills = t.chain[0].roles.includes(actor.role)
  const rec: FormRecord = {
    id: crypto.randomUUID(), ref, templateId, rev: def ? currentRevision(def).rev : 1, header, values, extraRows, remarks, photos: [],
    status: fills && t.chain.length === 1 ? "Approved" : "In review",
    step: fills ? 1 : 0,
    signatures: fills ? [{ step: 0, label: t.chain[0].label, role: actor.role, name: actor.person, at, action: "Signed" }] : [],
    createdBy: actor.person, createdAt: at,
  }
  saveForms({ ...withSeq, records: [rec, ...withSeq.records] })
  window.dispatchEvent(new StorageEvent("storage", { key: formsKey }))
  onFormEvent(rec, actor, "Created", `${t.code} · filed from the daily catering operation`)
  onFormSubmitted(rec, actor, false)
  return rec
}

/** Diet Technician finalizes demand → Meal Traceability (F&N-MT) record with the ward × diet counts. */
export function finalizeDemand(opId: string, meal: Meal, actor: Actor): string {
  const op = loadCatering().operations.find((o) => o.id === opId)!
  const s = op.sessions.find((x) => x.meal === meal)!
  // With menu options, demand is frozen only after the menu round closes; then defaults are applied and counts reloaded.
  if (menuDayFor(loadCatering(), op.date, meal)) {
    if (!cutoffClosed(loadCatering(), op.date, meal)) return `The ${meal} menu round is open until ${cutoffAt(op.date, meal).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })} — finalize after the cut-off`
    closeMenuRound(op.date, meal, actor)
    updateCatering((db) => loadDemand(db, opId, meal, actor))
    return finalizeLoaded(opId, meal, actor)
  }
  return finalizeLoaded(opId, meal, actor)
}
function finalizeLoaded(opId: string, meal: Meal, actor: Actor): string {
  const op = loadCatering().operations.find((o) => o.id === opId)!
  const s = op.sessions.find((x) => x.meal === meal)!
  if (!s.demand.length) return "Load the demand first"
  if (s.demand.some((d) => d.adjust) && !(s.adjustReason || "").trim()) return "Give a reason for the manual tray adjustment"
  const t = templateById("traceability")!
  const values: Record<string, string> = {}
  s.demand.forEach((d) => {
    const r = t.sections[0].rows.indexOf(dietOf(d.dietId)!.mtRow)
    if (r < 0) return
    const key = cellKey(0, r, `w${d.ward}`)
    values[key] = String(Number(values[key] || 0) + demandCount(d))
  })
  const adj = s.demand.filter((d) => d.adjust).map((d) => `${d.ward} ${dietOf(d.dietId)?.name} ${d.adjust! > 0 ? "+" : ""}${d.adjust}`)
  const rec = fileFormRecord("traceability", { date: op.date, hospital: FACILITY, meal }, values, {}, actor, `Diet demand finalized from the diet orders · ${op.ref}${adj.length ? ` · manual adjustment: ${adj.join(", ")} — ${s.adjustReason}` : ""}${s.reopened?.length ? ` · reopened: ${s.reopened[s.reopened.length - 1].reason}` : ""}`)
  updateCatering((db) => setFinal(db, opId, meal, rec.id))
  return ""
}

/** Storekeeper records a chilled delivery → OPRP-RF-01 record (NCRs for out-of-limit / expired) + stock lots. */
export function receiveDelivery(lines: ReceiptLine[], date: string, time: string, actor: Actor): FormRecord | null {
  const chilled = lines.filter((l) => ITEM_HOME[l.item].kind !== "Dry")
  let rec: FormRecord | null = null
  if (chilled.length) {
    const sectionOf = (item: string) => (ITEM_HOME[item].kind === "Frozen" ? 2 : ["Chicken breast", "Fish fillet"].includes(item) ? 1 : 0)
    const extraRows: Record<number, string[]> = {}
    const values: Record<string, string> = {}
    chilled.forEach((l) => {
      const s = sectionOf(l.item)
      const r = (extraRows[s] ||= []).push(l.item) - 1
      Object.entries({ supplier: l.supplier, qty: String(l.qty), temp: l.temp, prod: l.prod, expiry: l.expiry }).forEach(([k, v]) => (values[cellKey(s, r, k)] = v))
      const t = Number(l.temp)
      if ((Number.isFinite(t) && t > 5) || l.expiry < date) values[cellKey(s, r, "__action")] = l.expiry < date ? "Expired — rejected at receiving" : "Placed on hold (quarantine) pending product assessment"
    })
    rec = fileFormRecord("oprp-01", { date, time }, values, extraRows, actor)
  }
  const formId = rec?.id
  updateCatering((db) => {
    let out = receiveLots(db, lines, date, formId || "", actor)
    if (formId) {
      const ncrs = loadEngine().ncrs.filter((n) => n.correlation === formId)
      out = { ...out, stock: out.stock.map((l) => (l.formId === formId && l.status !== "Accepted" ? { ...l, ncrId: ncrs.find((n) => n.source.row === l.item)?.id } : l)) }
    }
    return out
  })
  return rec
}

/** Trolley arrives on the ward → CCP-CF-04 row (dispatch / arrival time and temperature, 1-hour rule). */
export function fileDispatchRecord(tr: Trolley, actor: Actor): FormRecord {
  const values = { [cellKey(0, 0, "product")]: "Patient trays (hot)", [cellKey(0, 0, "mode")]: "Hot", [cellKey(0, 0, "tDispatch")]: hm(tr.dispatchAt), [cellKey(0, 0, "temp")]: tr.dispatchTemp || "", [cellKey(0, 0, "tWard")]: hm(tr.arriveAt), [cellKey(0, 0, "tempWard")]: tr.arriveTemp || "" }
  return fileFormRecord("ccp-04", { date: tr.date, meal: tr.meal }, values, { 0: [tr.ward] }, actor, `${tr.ref} · filed from Trays & Distribution`)
}
/** Trolley collected → F&N-TTT record with loaded / distributed / collected counts and trays not distributed. */
export function fileTrolleyRecord(db: CateringDb, tr: Trolley, actor: Actor): FormRecord {
  const trays = db.trays.filter((t) => t.trolleyId === tr.id)
  const notServed = trays.filter((t) => t.status === "Not served")
  const iso = trays.filter((t) => db.patients.find((p) => p.id === t.patientId)?.isolation)
  const values: Record<string, string> = {
    [cellKey(0, 0, "loaded")]: String(trays.length), [cellKey(0, 0, "depart")]: hm(tr.dispatchAt), [cellKey(0, 0, "porter")]: tr.porter || actor.person, [cellKey(0, 0, "arrive")]: hm(tr.arriveAt),
    [cellKey(0, 0, "start")]: hm(tr.arriveAt), [cellKey(0, 0, "finish")]: hm(tr.collectedAt), [cellKey(0, 0, "distributed")]: String(trays.length - notServed.length), [cellKey(0, 0, "isolation")]: String(iso.length),
    [cellKey(0, 0, "collected")]: String(trays.filter((t) => t.status === "Collected").length), [cellKey(0, 0, "collector")]: actor.person,
  }
  notServed.forEach((t, r) => {
    const p = db.patients.find((x) => x.id === t.patientId)
    Object.entries({ mrn: p?.mrn || "", diet: dietOf(t.dietId)?.name || "", trays: "1", reason: t.reason || "O · Others" }).forEach(([k, v]) => (values[cellKey(1, r, k)] = v))
  })
  return fileFormRecord("tray-trolley", { date: tr.date, ward: tr.ward, meal: tr.meal }, values, { 1: notServed.map((t) => t.room) }, actor, `${tr.ref} · filed from Trays & Distribution`)
}
const hm = (iso?: string) => (iso ? new Date(iso).toTimeString().slice(0, 5) : "")

/* ───────────── Release plan ───────────── */
const DAILY_FORMS: [string, string, string][] = [
  // form, due (local time), step of the day
  ["hygiene", "06:00", "Readiness"], ["hand-washing", "06:00", "Readiness"], ["water", "06:00", "Readiness"], ["room-temp", "06:30", "Readiness"],
  ["oprp-01", "07:00", "Receiving"], ["oprp-02", "09:00", "Storage"], ["oprp-05", "09:00", "Storage"], ["selective-menu", "10:00", "Menu distribution"],
  ["patient-meal", "14:00", "Ward inspection"], ["ward-inspection", "14:30", "Ward inspection"],
  ["oprp-06", "15:00", "Collection & sanitation"], ["cleaning-schedule", "15:30", "Collection & sanitation"], ["atp", "15:30", "Collection & sanitation"], ["food-waste", "21:00", "Collection & sanitation"],
  ["daily-inspection", "21:30", "Daily summary"],
]
const MEAL_TIME: Record<Meal, string> = { Breakfast: "06:30", Lunch: "11:30", Dinner: "17:30", Iftar: "17:00", Sahoor: "02:30" }
const at = (date: string, hhmm: string, plus = 0) => {
  const [h, m] = hhmm.split(":").map(Number)
  const d = new Date(`${date}T00:00:00`)
  d.setHours(h, m + plus, 0, 0)
  return d.toISOString()
}
const STOREKEEPER = "Food Storekeeper"
const roleFor = (formId: string) => fillRoles(formId)[0] || templateById(formId)!.chain[0].roles[0]

/** Releases the plan: batches, trays, trolleys and every task of the day, once. Returns [new tasks, error]. */
export function releasePlan(opId: string, actor: Actor): [number, string] {
  let cat = loadCatering()
  const op = cat.operations.find((o) => o.id === opId)!
  const open = op.sessions.filter((s) => !s.final)
  if (open.length) return [0, `Finalize the diet demand first: ${open.map((s) => s.meal).join(", ")}`]
  op.sessions.forEach((s) => (cat = planSession(cat, op, s, actor)))
  const planned = new Set<string>()
  let created = 0
  updateEngine((e) => {
    let db: EngineDb = e
    const add = (spec: Parameters<typeof ensureTask>[1]): Task => {
      const [task, next, isNew] = ensureTask(db, spec, actor, true)
      db = next
      if (isNew) created++
      return task
    }
    const src = { kind: "event" as const, id: op.id, ref: op.ref, label: "Daily Catering Operation" }
    const parent = add({ key: `op:${op.id}:parent`, title: `Daily Catering Operation ${op.date} · ${op.kitchen}`, dept: "food", location: op.kitchen, source: src, role: KITCHEN_SUP, due: at(op.date, "22:00"), priority: "High" })
    const base = { dept: "food" as const, location: op.kitchen, source: src, parentId: parent.id, correlation: op.id }
    DAILY_FORMS.forEach(([formId, time, step]) => {
      const t = templateById(formId)
      if (!t) return
      planned.add(formId)
      add({ ...base, key: `op:${op.id}:${formId}`, title: `${step} · ${t.title}`, formId, formHeader: formId === "selective-menu" ? { hospital: FACILITY } : {}, role: roleFor(formId), due: at(op.date, time), priority: t.category.startsWith("CCP") ? "High" : "Normal" })
    })
    op.sessions.forEach((s) => {
      const checkForms = new Set(s.menu.flatMap((id) => recipeOf(id)!.checks.map((c) => c.formId)).filter((f) => templateById(f)?.header.some((h) => h.key === "meal")))
      const perMeal = [...checkForms, "food-eval", "ccp-04", "tray-trolley"]
      perMeal.forEach((formId) => {
        const t = templateById(formId)!
        planned.add(formId)
        const step = formId === "food-eval" ? "Food evaluation" : formId === "ccp-04" || formId === "tray-trolley" ? "Tray line & dispatch" : "Production"
        add({ ...base, key: `op:${op.id}:${formId}:${s.meal}`, title: `${step} · ${t.title} · ${s.meal}`, formId, formHeader: { meal: s.meal, ...(t.header.some((h) => h.key === "site") ? { site: "Kitchen" } : {}) }, role: roleFor(formId), due: at(op.date, MEAL_TIME[s.meal], step === "Production" ? 30 : 60), priority: t.category.startsWith("CCP") ? "High" : "Normal" })
      })
      const batchTasks = cat.batches.filter((b) => b.opId === op.id && b.meal === s.meal).map((b) => add({ ...base, key: `batch:${b.id}`, title: `Prepare ${recipeOf(b.recipeId)!.name} · ${b.qty} portions · ${s.meal}`, source: { kind: "event", id: b.id, ref: b.ref, label: "Production batch" }, correlation: op.id, role: "Head Chef", due: at(op.date, MEAL_TIME[s.meal], 30), priority: "High" }))
      // Storekeeper: one issue task per batch, due issueLeadMin before the meal's cooking start (A.1).
      const cfg = foodConfig()
      cat.batches.filter((b) => b.opId === op.id && b.meal === s.meal).forEach((b) => add({ ...base, key: `issue:${b.id}`, title: `Issue ingredients · ${recipeOf(b.recipeId)!.name} · ${s.meal}`, source: { kind: "event", id: b.id, ref: b.ref, label: "Production batch" }, correlation: op.id, role: STOREKEEPER, due: at(op.date, cfg.cookStart[s.meal] || MEAL_TIME[s.meal], -cfg.issueLeadMin), priority: "High", note: `${b.qty} portions · issue first-expiry-first-out on the batch card` }))
      add({ ...base, key: `trays:${op.id}:${s.meal}`, title: `Assemble, verify and dispatch ${s.meal} trays`, role: TRAY_LINE, due: at(op.date, MEAL_TIME[s.meal], 60), priority: "High", dependsOn: batchTasks.map((t) => t.id), note: "Starts when the batches for this meal are released." })
    })
    // Storekeeper: each expected delivery is a receiving task.
    EXPECTED_DELIVERIES.forEach((d) => add({ ...base, key: `recv:${op.date}:${d.id}`, title: `Receive delivery · ${d.supplier} · ${d.items.join(", ")}`, source: { kind: "event", id: `${op.date}:${d.id}`, ref: d.supplier, label: "Expected delivery" }, correlation: op.id, role: STOREKEEPER, due: at(op.date, d.time), priority: "Normal", note: "Record it on Stores & Inventory → Receiving (OPRP-RF-01)" }))
    if (created) {
      const roles = new Set(db.tasks.filter((t) => t.correlation === op.id && t.parentId === parent.id).map((t) => t.role))
      roles.forEach((r) => (db = notify(db, r, "task", `Plan released for ${op.date}: your tasks for the day are in My Tasks`, { type: "operation", id: op.id })))
    }
    return db
  })
  cat = { ...cat, operations: cat.operations.map((o) => (o.id === op.id ? { ...o, status: "Released", released: o.released || { at: new Date().toISOString(), by: actor.person, tasks: created }, plannedForms: [...new Set([...o.plannedForms, ...planned])] } : o)) }
  updateCatering(() => cat)
  return [created, ""]
}

/** Plan tasks follow their records: forms submitted / verified, batches released, trays dispatched. */
export function syncPlanTasks(records: FormRecord[], cat: CateringDb = loadCatering()) {
  const engine = loadEngine()
  const changes: [string, TaskStatus, string][] = []
  engine.tasks.filter((t) => t.status !== "Cancelled" && /^(op|batch|trays|issue|recv):/.test(t.key)).forEach((task) => {
    let status: TaskStatus | null = null
    let note = ""
    if (task.key.startsWith("issue:")) {
      const b = cat.batches.find((x) => x.id === task.source.id)
      status = b && (b.issued.length || b.status === "Released") ? "Completed" : "Assigned"
      note = b?.issued.length ? `Issued: ${b.issued.map((i) => i.ref).join(", ")}` : task.note || ""
    } else if (task.key.startsWith("recv:")) {
      const [, date, id] = task.key.split(":")
      const d = EXPECTED_DELIVERIES.find((x) => x.id === id)
      status = d && deliveryReceived(cat, date, d.supplier) ? "Completed" : "Assigned"
      note = status === "Completed" ? "Recorded on OPRP-RF-01" : task.note || ""
    } else if (task.key.startsWith("batch:")) {
      const b = cat.batches.find((x) => x.id === task.source.id)
      status = b?.status === "Released" ? "Completed" : b && b.status !== "To Prepare" ? "In Progress" : "Assigned"
      note = b ? `${b.ref} ${b.status}` : ""
    } else if (task.key.startsWith("trays:")) {
      const [, opId, meal] = task.key.split(":")
      const trays = cat.trays.filter((t) => t.opId === opId && t.meal === meal && !["Not eligible", "Cancelled"].includes(t.status))
      const sent = trays.filter((t) => ["Dispatched", "Delivered", "Not served", "Collected"].includes(t.status)).length
      status = trays.length && sent === trays.length ? "Completed" : trays.some((t) => t.status !== "Planned") ? "In Progress" : "Assigned"
      note = `${sent}/${trays.length} trays dispatched`
    } else if (task.formId) {
      const date = (operationFor(cat, task.due.slice(0, 10)) || cat.operations.find((o) => o.id === task.correlation))?.date || task.due.slice(0, 10)
      const rec = records
        .filter((r) => r.templateId === task.formId && (r.header.date || r.createdAt.slice(0, 10)) === date && Object.entries(task.formHeader || {}).every(([k, v]) => r.header[k] === v))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
      status = !rec ? "Assigned" : rec.status === "Approved" ? "Verified" : rec.status === "In review" ? "Completed" : "In Progress"
      note = rec ? `${rec.ref} ${rec.status}` : ""
    } else return
    if (status && status !== task.status && !(taskDone(task.status) && status === "Assigned")) changes.push([task.id, status, note])
  })
  if (changes.length) updateEngine((db) => changes.reduce((d, [id, s, n]) => setTaskStatus(d, id, s, { role: "System", person: "System" }, n), db))
}
export const releasedToday = (date: string): Operation | undefined => {
  const op = operationFor(loadCatering(), date)
  return op?.status === "Released" ? op : undefined
}

/* ───────────── Demo shortcut: readings for the release gate ───────────── */
const READ_TYPES = ["temp", "number", "yesno", "time", "date"]
const hhmm = (d: Date) => d.toTimeString().slice(0, 5)
/** An in-limit value for one cell (demo data). */
function passingValue(t: FormTemplate, rec: Pick<FormRecord, "values" | "header" | "extraRows">, s: number, r: number, col: Column): string {
  const row = rowsOf(t, rec, s)[r]
  if (col.type === "yesno") return ["Yes", "No"].find((v) => !(col.flagOn || (t.sections[s].inverted?.includes(row) ? ["Yes"] : ["No"])).includes(v)) || "Yes"
  if (col.type === "date") return new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10)
  if (col.type === "time") {
    if (!col.within) return hhmm(new Date())
    const [h, m] = (rec.values[cellKey(s, r, col.within.from)] || hhmm(new Date())).split(":").map(Number)
    const d = new Date(); d.setHours(h, m + Math.min(5, col.within.minutes), 0, 0)
    return hhmm(d)
  }
  const l = limitOf(t, rec, s, r, col)
  const n = l.min !== undefined && l.max !== undefined ? (l.min + l.max) / 2 : l.min !== undefined ? l.min + (col.type === "temp" ? 4 : 1) : l.max !== undefined ? l.max - (l.max > 1 ? 1 : 0) : 1
  return String(Math.round(n * 10) / 10)
}
/** Fills the blank reading cells of one row with in-limit values; returns the new values. */
function fillRow(t: FormTemplate, rec: Pick<FormRecord, "values" | "header" | "extraRows">, s: number, r: number): Record<string, string> {
  const values = { ...rec.values }
  // A selector another column's limit depends on (Hot / Cold, Chiller / Freezer): take its first option.
  const all = colsOf(t, rec, s)
  all.filter((c) => all.some((x) => x.limitsBy?.key === c.key) && c.options?.length).forEach((c) => {
    const k = cellKey(s, r, c.key)
    if (!(values[k] || "").trim()) values[k] = c.options![0]
  })
  // Plain cells first, then times that depend on another time in the row.
  const cols = colsOf(t, rec, s).filter((c) => READ_TYPES.includes(c.type) && !c.default).sort((a, b) => Number(Boolean(a.within)) - Number(Boolean(b.within)))
  cols.forEach((col) => {
    const k = cellKey(s, r, col.key)
    if (!(values[k] || "").trim()) values[k] = passingValue(t, { ...rec, values }, s, r, col)
    const re = recheckOf(t, { ...rec, values }, s, r, col)
    if (re.needed && re.state !== "resolved") values[recheckKey(s, r, col.key)] = passingValue(t, { ...rec, values: { ...values, [k]: "" } }, s, r, col)
    else if (cellIssue(t, { ...rec, values }, s, r, col) && !re.needed && !(values[`${s}:${r}:__action`] || "").trim()) values[`${s}:${r}:__action`] = "Demo: corrected on the spot"
  })
  return values
}
/**
 * DEMO ONLY: every blocking check of these batches gets an in-limit reading on its official form, filed by the
 * form owner and verified by the Food Safety Specialist — so a walkthrough can reach batch release quickly.
 */
export function demoFillReadings(batches: Batch[]): number {
  let db = loadForms()
  const touched = new Set<string>()
  const person = (role: string) => accountFor(role)?.person || role
  batches.forEach((b) => {
    // Re-read each check against the records filed so far, so one record covers every row it holds.
    recipeOf(b.recipeId)!.checks.forEach((_, i) => {
      const c = batchChecks(db.records, b)[i]
      if (c.state === "passed") return
      const t = templateById(c.check.formId)!
      const hasMeal = t.header.some((h) => h.key === "meal")
      // Same form, day and meal already filed: add the row to it instead of a second record that would hide the first.
      let rec = db.records.find((x) => x.id === c.recordId) || db.records
        .filter((x) => x.templateId === t.id && x.status !== "Draft" && (x.header.date || x.createdAt.slice(0, 10)) === b.date && (!hasMeal || x.header.meal === b.meal))
        .sort((x, y) => y.createdAt.localeCompare(x.createdAt))[0]
      if (!rec) {
        const header: Record<string, string> = {}
        t.header.forEach((h) => { if (h.default) header[h.key] = h.default })
        header.date = b.date
        if (t.header.some((h) => h.key === "meal")) header.meal = b.meal
        if (t.header.some((h) => h.key === "site")) header.site = "Kitchen"
        const owner = ownersOf(t, header)[0]
        const extraRows: Record<number, string[]> = {}
        if (!rowsOf(t, { extraRows, header }, c.check.section).includes(c.check.row)) extraRows[c.check.section] = [c.check.row]
        const r = rowsOf(t, { extraRows, header }, c.check.section).indexOf(c.check.row)
        const values = fillRow(t, { values: {}, header, extraRows }, c.check.section, r)
        rec = fileFormRecord(t.id, header, values, extraRows, { role: owner, person: person(owner) }, "Demo readings")
        db = loadForms()
      } else {
        let extraRows = rec.extraRows
        if (!rowsOf(t, rec, c.check.section).includes(c.check.row)) extraRows = { ...extraRows, [c.check.section]: [...(extraRows[c.check.section] || []), c.check.row] }
        const r = rowsOf(t, { ...rec, extraRows }, c.check.section).indexOf(c.check.row)
        const values = fillRow(t, { ...rec, extraRows }, c.check.section, r)
        rec = { ...rec, values, extraRows }
        const id = rec.id
        db = { ...db, records: db.records.map((x) => (x.id === id ? rec! : x)) }
      }
      touched.add(rec.id)
      // The owner signs (if still at step 0), then the Food Safety Specialist verifies (step 1).
      for (const step of [0, 1]) {
        const cur = db.records.find((x) => x.id === rec!.id)!
        if (cur.status !== "In review" && cur.status !== "Returned") break
        if (cur.step !== step) continue
        const role = t.chain[step]?.roles[0]
        if (!role) break
        const [next, err] = signRecord(t, cur.status === "Returned" ? { ...cur, status: "In review" } : cur, { role, person: person(role) }, "approve")
        if (err) break
        db = { ...db, records: db.records.map((x) => (x.id === next.id ? next : x)) }
        onFormSigned(cur, next, { role, person: person(role) })
      }
      saveForms(db)
    })
  })
  window.dispatchEvent(new StorageEvent("storage", { key: formsKey }))
  return touched.size
}

/* ───────────── Selective menu: cut-off ───────────── */
const SMR_REASON: Record<string, string> = { Sleep: "Sleep", "Not available": "Not available", Discharge: "Discharge", NPO: "NPO", Declined: "Others", Other: "Others" }
/**
 * Closes the menu round for a meal (once): defaults for everyone who did not choose, one F&N-SMR per ward
 * with the reasons, and the Nutrition Supervisor notified for corrective action. Returns the number defaulted.
 */
export function closeMenuRound(date: string, meal: Meal, actor: Actor): number {
  let defaulted: Selection[] = []
  updateCatering((db) => {
    const [out, d] = applyCutoff(db, date, meal, actor)
    defaulted = d
    return out
  })
  const cat = loadCatering()
  if (!cutoffClosed(cat, date, meal) || !menuDayFor(cat, date, meal)) return 0
  const smr: Record<string, string> = {}
  WARDS.forEach((ward) => {
    const rows = defaulted.filter((x) => cat.patients.find((p) => p.id === x.patientId)?.ward === ward)
    if (!rows.length) return
    const values: Record<string, string> = {}
    const rooms: string[] = []
    rows.forEach((x, r) => {
      const p = cat.patients.find((q) => q.id === x.patientId)!
      rooms.push(`${p.room}${x.companion ? " (companion)" : ""}`)
      Object.entries({ patient: p.label, file: p.mrn, reason: SMR_REASON[x.reason || "Other"] || "Others", notes: [meal, x.reason === "Declined" ? "Declined" : "", x.notes || "", "diet default served"].filter(Boolean).join(" · ") }).forEach(([k, v]) => (values[`0:${r}:${k}`] = v))
    })
    const rec = fileFormRecord("selective-menu", { hospital: FACILITY, ward, date }, values, { 0: rooms }, actor, `${meal} menu round closed at the cut-off`)
    rows.forEach((x) => (smr[x.id] = rec.id))
  })
  if (Object.keys(smr).length) updateCatering((db) => ({ ...db, selections: db.selections.map((x) => (smr[x.id] ? { ...x, smrRecordId: smr[x.id] } : x)) }))
  if (defaulted.length) updateEngine((e) => notify(e, "Nutrition Supervisor", "task", `${meal} menu round closed · ${defaulted.length} patient${defaulted.length === 1 ? "" : "s"} on the diet default — reasons filed on F&N-SMR for corrective action`, { type: "operation", id: date }))
  defaulted.forEach((x) => {
    const p = cat.patients.find((q) => q.id === x.patientId)!
    logEvent("menu.defaulted", `${p.room} ${meal}${x.companion ? " (companion)" : ""}: diet default · ${x.reason}`, actor, ["F&N-SMR filed for the Nutrition Supervisor"], { type: "selection", id: x.id, ref: p.mrn })
  })
  logEvent("menu.cutoff_reached", `${meal} ${date}: menu round closed`, actor, [`${defaulted.length} defaulted`, `${Object.values(smr).filter((v, i, a) => a.indexOf(v) === i).length} F&N-SMR filed`])
  return defaulted.length
}

/* ───────────── Daily Operation tracker (A.5) ───────────── */
export type StepStatus = "Done" | "Due" | "Overdue"
export type DayStep = { key: string; label: string; owner: string; due?: Date; status: StepStatus; detail: string; meal?: Meal; screen: string }
const minus = (d: Date, min: number) => new Date(d.getTime() - min * 60000)
const timeOn = (date: string, hhmm: string) => new Date(at(date, hhmm))
/** The eight steps of the kitchen day with owner, due time and status. Per-meal steps follow the first meal not yet done. */
export function dayTracker(cat: CateringDb, date: string, now = Date.now()): DayStep[] {
  const cfg = foodConfig()
  const op = operationFor(cat, date)
  const status = (done: boolean, due?: Date): StepStatus => (done ? "Done" : due && due.getTime() < now ? "Overdue" : "Due")
  const sessions: Session[] = op?.sessions || []
  const meals: Meal[] = sessions.length ? sessions.map((s) => s.meal) : ["Breakfast", "Lunch", "Dinner"]
  const cook = (m: Meal) => timeOn(date, cfg.cookStart[m] || MEAL_TIME[m])
  const serve = (m: Meal) => timeOn(date, MEAL_TIME[m])
  /** Step deadlines match the engine tasks the release creates: batch "Prepare …" tasks due MEAL_TIME + 30, the trays task MEAL_TIME + 60. */
  const after = (m: Meal, min: number) => new Date(serve(m).getTime() + min * 60000)
  const batchesOf = (m: Meal) => cat.batches.filter((b) => b.opId === op?.id && b.meal === m)
  const traysOf = (m: Meal) => cat.trays.filter((t) => t.opId === op?.id && t.meal === m && !["Not eligible", "Cancelled"].includes(t.status))
  /** A per-meal step: done when every meal is done; otherwise due for the first meal that isn't. */
  const perMeal = (key: string, label: string, owner: string, screen: string, done: (m: Meal) => boolean, due: (m: Meal) => Date, detail: (m: Meal) => string): DayStep => {
    const next = meals.find((m) => !done(m))
    if (!op || !next) return { key, label, owner, screen, status: op ? "Done" : "Due", due: op ? undefined : due(meals[0]), detail: op ? `${meals.length}/${meals.length} ${meals.length === 1 ? "meal" : "meals"}` : "—" }
    const waits = key !== "demand" && !(op.status === "Released" || op.status === "Closed")
    return { key, label, owner, screen, meal: next, due: due(next), status: status(false, due(next)), detail: `${next} · ${waits ? "waits for the plan release" : detail(next)}` }
  }
  const released = op?.status === "Released" || op?.status === "Closed"
  const firstCook = meals.map(cook).sort((a, b) => a.getTime() - b.getTime())[0]
  return [
    { key: "create", label: "Create", owner: KITCHEN_SUP, screen: "Daily Operation", due: timeOn(date, cfg.createBy), status: status(Boolean(op), timeOn(date, cfg.createBy)), detail: op ? `${op.ref} · ${op.createdBy}` : "Start today's kitchen day" },
    perMeal("demand", "Demand", TRAY_LINE, "Daily Operation", (m) => Boolean(sessions.find((s) => s.meal === m)?.final), (m) => cutoffAt(date, m), () => "finalize the trays per ward and diet"),
    { key: "release", label: "Release", owner: KITCHEN_SUP, screen: "Daily Operation", due: minus(firstCook, cfg.issueLeadMin + 15), status: status(released, minus(firstCook, cfg.issueLeadMin + 15)), detail: released ? `${op?.released?.tasks ?? 0} tasks created` : "Release the plan after the demand is final" },
    perMeal("issue", "Issue", STOREKEEPER, "Production Board", (m) => released && batchesOf(m).every((b) => b.issued.length > 0 || b.status === "Released"), (m) => minus(cook(m), cfg.issueLeadMin), (m) => `${batchesOf(m).filter((b) => b.issued.length).length}/${batchesOf(m).length} batches issued`),
    perMeal("cook", "Cook", KITCHEN_SUP, "Production Board", (m) => released && batchesOf(m).every((b) => ["Awaiting Verification", "Released"].includes(b.status)), (m) => after(m, 30), (m) => `${batchesOf(m).filter((b) => ["Awaiting Verification", "Released"].includes(b.status)).length}/${batchesOf(m).length} batches cooked`),
    perMeal("verify", "Verify / release", "Food Safety Specialist", "Production Board", (m) => released && batchesOf(m).every((b) => b.status === "Released"), (m) => after(m, 45), (m) => `${batchesOf(m).filter((b) => b.status === "Released").length}/${batchesOf(m).length} batches released`),
    perMeal("trays", "Trays", TRAY_LINE, "Trays & Distribution", (m) => released && traysOf(m).every((t) => ["Dispatched", "Delivered", "Not served", "Collected"].includes(t.status)), (m) => after(m, 60), (m) => `${traysOf(m).filter((t) => ["Dispatched", "Delivered", "Not served", "Collected"].includes(t.status)).length}/${traysOf(m).length} trays dispatched`),
    perMeal("deliver", "Deliver", "Food Server", "Trays & Distribution", (m) => released && traysOf(m).every((t) => ["Delivered", "Not served", "Collected"].includes(t.status)), (m) => after(m, 105), (m) => `${traysOf(m).filter((t) => ["Delivered", "Not served", "Collected"].includes(t.status)).length}/${traysOf(m).length} trays delivered`),
  ]
}
/** An overdue step alerts its owner once (per step and meal). */
export function alertOverdueSteps(date: string) {
  const cat = loadCatering()
  const op = operationFor(cat, date)
  const late = dayTracker(cat, date).filter((s) => s.status === "Overdue")
  const fresh = late.filter((s) => !(op?.alerted || []).includes(`${s.key}:${s.meal || ""}`) && !(s.key === "create" && localStorage.getItem(`kfmc-alert-create-${date}`)))
  if (!fresh.length) return
  updateEngine((db) => fresh.reduce((d, s) => notify(d, s.owner, "task", `Overdue · ${s.label}${s.meal ? ` · ${s.meal}` : ""}: ${s.detail} (due ${s.due?.toTimeString().slice(0, 5)})`, { type: "operation", id: op?.id || date }), db))
  if (op) updateCatering((db) => ({ ...db, operations: db.operations.map((o) => (o.id === op.id ? { ...o, alerted: [...(o.alerted || []), ...fresh.map((s) => `${s.key}:${s.meal || ""}`)] } : o)) }))
  else localStorage.setItem(`kfmc-alert-create-${date}`, "1")
  fresh.forEach((s) => logEvent("step.overdue", `Daily Operation step overdue · ${s.label}${s.meal ? ` · ${s.meal}` : ""}`, { role: "System", person: "System" }, [`${s.owner} alerted`]))
}
