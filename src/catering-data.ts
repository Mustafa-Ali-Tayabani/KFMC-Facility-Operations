/**
 * Catering daily operation (package 2): diet manual, menus and recipes, synthetic patient diet
 * orders, stock lots, the Daily Catering Operation with its meal sessions, production batches,
 * trays and trolleys.
 *
 * KFMC's forms stay the record of every check: a batch is released only when the readings for its
 * dish on the official CCP / OPRP forms are within limit and signed by the Food Safety Specialist.
 * Menus, recipes, portion sizes, diet rules and time targets here are samples — Pending KFMC.
 */
import { useEffect, useState } from "react"
import { cellIssue, colsOf, recheckOf, rowsOf, templateById, type FormRecord } from "./forms-data"
import { audit, ensureNcr, notify, updateEngine, type Actor } from "./engine"
import { foodConfig } from "./food-config"
import { logEvent } from "./event-log"

export const SAMPLE = "Sample — pending KFMC menu"
export type Meal = "Breakfast" | "Lunch" | "Dinner" | "Iftar" | "Sahoor"
export const MEALS: Meal[] = ["Breakfast", "Lunch", "Dinner"]
export const RAMADAN_MEALS: Meal[] = ["Iftar", "Sahoor"]
export const FACILITY = "Main Hospital"
export const KITCHEN = "Main Kitchen"
export const CONTRACTOR = "SMEH (Dar Al-Moadat)"
/** Wards of the synthetic patient list (the Main Hospital wards on Meal Traceability). */
export const WARDS = ["ICU", "Ward 4A", "Ward 4B", "Ward 5A", "Ward 3A", "Ward 3B", "Ward 5B", "Ward 6A", "Ward 6B"]
/** Wards of the small base seed (the generated demo uses every ward). */
export const BASE_WARDS = WARDS.slice(0, 4)

/* ───────────── Roles (catering) ───────────── */
export const KITCHEN_SUP = "Head Chef"
export const TRAY_LINE = "Diet Technician"
/** Who may change a patient's diet order (Pending KFMC: clinical diet rules). Kitchen roles may not. */
/** Diet orders are owned by the Clinical Dietitian (v2 §2.7); the Ward Nurse flags NPO, isolation and discharge. */
export const DIET_EDITORS = ["Clinical Dietitian"]
export const WARD_FLAGGERS = ["Ward Nurse", "Clinical Dietitian"]
export const FOOD_SERVER = "Food Server"
export const WARD_NURSE = "Ward Nurse"
export const DISTRIBUTION_ALERT = ["Food Server", "Nutrition Supervisor"]
/** Minutes after ward arrival before uncollected trays raise an alert (sample, Pending KFMC). */
export const COLLECT_MIN = 90

/* ───────────── Diet manual ───────────── */
export type Diet = { id: string; name: string; mtRow: string; texture: "regular" | "soft" | "puree"; lowSalt?: boolean; diabetic?: boolean; renal?: boolean; pediatric?: boolean; allows: string; excludes: string }
/** The 19 diets of the Food Evaluation Form (F&N-FEF), with their Meal Traceability (F&N-MT) row. */
export const DIETS: Diet[] = [
  { id: "normal", name: "Normal diet", mtRow: "Normal", texture: "regular", allows: "All menu items", excludes: "—" },
  { id: "high-fiber", name: "High fiber", mtRow: "High fiber", texture: "regular", allows: "Whole grains, vegetables, fruit", excludes: "Refined desserts in excess" },
  { id: "hcp", name: "High calorie & protein", mtRow: "High cal / high pro", texture: "regular", allows: "Extra protein portion, supplements", excludes: "—" },
  { id: "postpartum", name: "Postpartum", mtRow: "Postpartum", texture: "regular", allows: "All menu items, extra fluids", excludes: "—" },
  { id: "restricted-salt", name: "Restricted salt", mtRow: "Restricted sodium", texture: "regular", lowSalt: true, allows: "Unsalted preparations", excludes: "Salty items (foul, pickles, cheese)" },
  { id: "restricted-fat", name: "Restricted fat", mtRow: "Restricted fat", texture: "regular", allows: "Grilled, baked, steamed", excludes: "Fried items" },
  { id: "low-fat", name: "Low fat & cholesterol", mtRow: "Low fat / low chol", texture: "regular", allows: "Lean protein, egg white", excludes: "Fried items, egg yolk, cream" },
  { id: "low-sodium", name: "Low sodium", mtRow: "Low sodium", texture: "regular", lowSalt: true, allows: "Unsalted preparations", excludes: "Salty items" },
  { id: "dm-low-salt", name: "Diabetic + low salt", mtRow: "DM", texture: "regular", diabetic: true, lowSalt: true, allows: "Controlled carbohydrate, unsalted", excludes: "Sweets, salty items" },
  { id: "insulin", name: "Insulin dependent", mtRow: "Insulin dependent", texture: "regular", diabetic: true, allows: "Controlled carbohydrate, fixed meal times", excludes: "Sweets" },
  { id: "soft", name: "Soft", mtRow: "Soft", texture: "soft", allows: "Soft and pureed items", excludes: "Raw salad, grilled whole meat" },
  { id: "soft-dm", name: "Soft DM", mtRow: "Soft DM", texture: "soft", diabetic: true, allows: "Soft items, controlled carbohydrate", excludes: "Raw salad, sweets" },
  { id: "soft-cd", name: "Soft CD", mtRow: "Soft cardiac", texture: "soft", lowSalt: true, allows: "Soft, unsalted items", excludes: "Raw salad, salty items" },
  { id: "soft-renal", name: "Soft renal", mtRow: "Soft renal", texture: "soft", renal: true, lowSalt: true, allows: "Soft, low potassium, unsalted", excludes: "Raw salad, fruit, salty items" },
  { id: "ped-1-3", name: "Pediatric 1–3 years", mtRow: "Ped 1–3 yrs", texture: "soft", pediatric: true, allows: "Soft child portions", excludes: "Whole nuts, raw salad" },
  { id: "ped-7-12", name: "Pediatric 7–12 years", mtRow: "Ped 7–12 yrs", texture: "regular", pediatric: true, allows: "Child portions of the regular menu", excludes: "—" },
  { id: "renal-dialysis", name: "Renal dialysis", mtRow: "Renal dialysis", texture: "regular", renal: true, lowSalt: true, allows: "Controlled potassium and phosphorus", excludes: "Fruit, tomato, salty items" },
  { id: "renal-9b", name: "Renal pre-ESRD 9-B", mtRow: "Renal ESRD 9-B", texture: "regular", renal: true, lowSalt: true, allows: "Low protein, low potassium", excludes: "Fruit, tomato, salty items" },
  { id: "puree", name: "Puree diet", mtRow: "Puree", texture: "puree", allows: "Pureed items only", excludes: "Everything not pureed" },
]
export const dietOf = (id: string) => DIETS.find((d) => d.id === id)
export const ALLERGENS = ["Egg", "Milk", "Gluten", "Fish", "Peanut", "Sesame", "Soy"]

/* ───────────── Recipes and cycle menu (samples) ───────────── */
/** A check the dish needs: a row on an official form, read on the same date (and meal, where the form has one). */
export type RequiredCheck = { formId: string; section: number; row: string }
export type Ingredient = { item: string; perPortion: number; unit: "kg" | "L" | "pcs" }
export type Recipe = {
  id: string
  name: string
  category: "Main" | "Starch" | "Soup" | "Salad" | "Side" | "Dessert" | "Breakfast"
  portion: string
  ingredients: Ingredient[]
  method: string
  allergens: string[]
  texture: "regular" | "soft" | "puree"
  salty?: boolean
  sweet?: boolean
  potassium?: boolean
  checks: RequiredCheck[]
  version: number
}
const R = (r: Omit<Recipe, "version">): Recipe => ({ ...r, version: 1 })
export const RECIPES: Recipe[] = [
  R({ id: "omelette", name: "Vegetable omelette", category: "Breakfast", portion: "2 eggs · 150 g", ingredients: [{ item: "Eggs", perPortion: 2, unit: "pcs" }, { item: "Mixed vegetables", perPortion: 0.04, unit: "kg" }], method: "Whisk eggs, add diced vegetables, cook on the flat-top until set; hold hot.", allergens: ["Egg"], texture: "soft", checks: [{ formId: "ccp-03", section: 0, row: "Egg (boiled / fried / omelette)" }] }),
  R({ id: "foul", name: "Foul medames", category: "Breakfast", portion: "150 g", ingredients: [{ item: "Fava beans (dry)", perPortion: 0.06, unit: "kg" }], method: "Soak, pressure-cook, season with cumin, lemon and olive oil; hold hot.", allergens: [], texture: "soft", salty: true, checks: [{ formId: "ccp-03", section: 0, row: "Foul" }] }),
  R({ id: "pancake", name: "Pancakes with honey", category: "Breakfast", portion: "2 pieces", ingredients: [{ item: "Flour", perPortion: 0.05, unit: "kg" }, { item: "Eggs", perPortion: 0.5, unit: "pcs" }, { item: "Fresh milk", perPortion: 0.08, unit: "L" }], method: "Mix batter, cook on griddle, hold hot.", allergens: ["Gluten", "Egg", "Milk"], texture: "regular", sweet: true, checks: [{ formId: "ccp-03", section: 0, row: "Pan cake" }] }),
  R({ id: "porridge", name: "Oat porridge (puree)", category: "Breakfast", portion: "200 ml", ingredients: [{ item: "Oats", perPortion: 0.04, unit: "kg" }, { item: "Fresh milk", perPortion: 0.15, unit: "L" }], method: "Simmer oats in milk, blend smooth; hold hot.", allergens: ["Milk", "Gluten"], texture: "puree", checks: [{ formId: "ccp-03", section: 0, row: "Oat porridge" }] }),
  R({ id: "fruit-cup", name: "Fresh fruit cup", category: "Dessert", portion: "120 g", ingredients: [{ item: "Apples", perPortion: 0.06, unit: "kg" }, { item: "Oranges", perPortion: 0.06, unit: "kg" }], method: "Sanitize fruit (CCP-RF-01), cut and portion cold within 30 minutes.", allergens: [], texture: "regular", potassium: true, checks: [{ formId: "ccp-01", section: 0, row: "Apple" }, { formId: "ccp-01", section: 0, row: "Orange" }] }),
  R({ id: "grilled-chicken", name: "Grilled chicken", category: "Main", portion: "150 g cooked", ingredients: [{ item: "Chicken breast", perPortion: 0.2, unit: "kg" }], method: "Marinate, grill to a core temperature of 74 °C or above; hold hot above 60 °C.", allergens: [], texture: "regular", checks: [{ formId: "ccp-02", section: 0, row: "Grilled chicken" }] }),
  R({ id: "arabic-rice", name: "Arabic rice", category: "Starch", portion: "180 g", ingredients: [{ item: "Rice (basmati)", perPortion: 0.08, unit: "kg" }], method: "Wash, cook with stock and spices; hold hot.", allergens: [], texture: "regular", salty: true, checks: [{ formId: "ccp-02", section: 0, row: "Arabic rice" }] }),
  R({ id: "steamed-veg", name: "Steamed vegetables", category: "Side", portion: "120 g", ingredients: [{ item: "Mixed vegetables", perPortion: 0.13, unit: "kg" }], method: "Steam until tender; no added salt.", allergens: [], texture: "soft", checks: [{ formId: "ccp-02", section: 0, row: "Vegetable" }] }),
  R({ id: "garden-salad", name: "Garden salad", category: "Salad", portion: "100 g", ingredients: [{ item: "Cucumber", perPortion: 0.05, unit: "kg" }, { item: "Tomato", perPortion: 0.05, unit: "kg" }], method: "Sanitize (CCP-RF-01), cut and portion cold within 30 minutes (OPRP-RF-03).", allergens: [], texture: "regular", potassium: true, checks: [{ formId: "ccp-01", section: 0, row: "Cucumber" }, { formId: "ccp-01", section: 0, row: "Tomato" }, { formId: "oprp-03", section: 0, row: "Garden salad" }] }),
  R({ id: "diet-chicken", name: "Diet chicken (unsalted, soft)", category: "Main", portion: "120 g", ingredients: [{ item: "Chicken breast", perPortion: 0.16, unit: "kg" }], method: "Poach without salt to 74 °C or above, shred; hold hot.", allergens: [], texture: "soft", checks: [{ formId: "ccp-02", section: 1, row: "Chicken" }] }),
  R({ id: "puree-soup", name: "Pureed vegetable soup", category: "Soup", portion: "250 ml", ingredients: [{ item: "Mixed vegetables", perPortion: 0.15, unit: "kg" }], method: "Cook, blend smooth, no added salt; hold hot.", allergens: [], texture: "puree", checks: [{ formId: "ccp-02", section: 1, row: "Soup" }] }),
  R({ id: "custard", name: "Vanilla custard", category: "Dessert", portion: "120 ml", ingredients: [{ item: "Fresh milk", perPortion: 0.1, unit: "L" }, { item: "Custard powder", perPortion: 0.015, unit: "kg" }], method: "Cook, cool within 2 hours (OPRP-RF-04), label with shelf life (OPRP-RF-05).", allergens: ["Milk"], texture: "puree", sweet: true, checks: [{ formId: "oprp-05", section: 0, row: "Custard" }] }),
  R({ id: "baked-fish", name: "Baked fish", category: "Main", portion: "150 g cooked", ingredients: [{ item: "Fish fillet", perPortion: 0.18, unit: "kg" }], method: "Bake to a core temperature of 66 °C or above; hold hot.", allergens: ["Fish"], texture: "soft", checks: [{ formId: "ccp-02", section: 0, row: "Fish" }] }),
  R({ id: "white-rice", name: "White rice", category: "Starch", portion: "180 g", ingredients: [{ item: "Rice (basmati)", perPortion: 0.08, unit: "kg" }], method: "Cook without salt; hold hot.", allergens: [], texture: "soft", checks: [{ formId: "ccp-02", section: 0, row: "White rice" }] }),
  R({ id: "lentil-soup", name: "Lentil soup", category: "Soup", portion: "250 ml", ingredients: [{ item: "Lentils", perPortion: 0.05, unit: "kg" }], method: "Simmer, blend; hold hot.", allergens: [], texture: "puree", salty: true, checks: [{ formId: "ccp-03", section: 0, row: "Lentil" }] }),
  R({ id: "jelly", name: "Fruit jelly", category: "Dessert", portion: "120 ml", ingredients: [{ item: "Jelly powder", perPortion: 0.02, unit: "kg" }], method: "Prepare, set chilled, label with shelf life (OPRP-RF-05).", allergens: [], texture: "puree", sweet: true, checks: [{ formId: "oprp-05", section: 0, row: "Jelly" }] }),
]
export const recipeOf = (id: string) => RECIPES.find((r) => r.id === id)
/** Whether a dish may be served on a diet (sample rules, Pending KFMC diet manual). */
export function allowed(recipe: Recipe, diet: Diet): boolean {
  if (diet.texture === "puree" && recipe.texture !== "puree") return false
  if (diet.texture === "soft" && recipe.texture === "regular") return false
  if (recipe.salty && diet.lowSalt) return false
  if (recipe.sweet && diet.diabetic) return false
  if (recipe.potassium && diet.renal) return false
  return true
}
/** Sample 7-day cycle menu (length Pending KFMC; the brief mentions a 14-day cycle). */
export const CYCLE: Record<Meal, string[]>[] = [0, 1, 2, 3, 4, 5, 6].map((d) => ({
  Breakfast: ["omelette", "foul", d % 2 ? "pancake" : "fruit-cup", "porridge"],
  Lunch: [d % 2 ? "baked-fish" : "grilled-chicken", "arabic-rice", "steamed-veg", "garden-salad", "diet-chicken", "puree-soup", "custard"],
  Dinner: [d % 2 ? "grilled-chicken" : "baked-fish", "white-rice", "lentil-soup", "diet-chicken", "jelly", "fruit-cup"],
  Iftar: ["lentil-soup", "grilled-chicken", "arabic-rice", "fruit-cup"],
  Sahoor: ["foul", "omelette", "porridge"],
}))
export const cycleDay = (date: string) => Math.floor(new Date(`${date}T00:00:00Z`).getTime() / 86400000) % CYCLE.length
export const menuFor = (date: string, meal: Meal) => CYCLE[cycleDay(date)][meal]

/* ───────────── Patients (synthetic) ───────────── */
export type Patient = {
  id: string
  mrn: string
  label: string
  hospital: string
  ward: string
  room: string
  dietId: string
  allergies: string[]
  isolation: boolean
  npo: boolean
  /** Diet order says a companion (escort) meal is served too. */
  companion?: boolean
  status: "Admitted" | "Discharged" | "Transferred"
  history: { at: string; by: string; change: string }[]
}

/* ───────────── Stock ───────────── */
export type StockStatus = "Accepted" | "Quarantined" | "Rejected" | "Discarded" | "Used"
export type StockLot = {
  id: string
  ref: string
  item: string
  kind: "Chilled" | "Frozen" | "Dry"
  supplier: string
  qty: number
  unit: "kg" | "L" | "pcs"
  receivedOn: string
  expiry: string
  location: string
  status: StockStatus
  reason?: string
  formId?: string
  ncrId?: string
}
export type Movement = { id: string; at: string; by: string; lotId: string; ref: string; item: string; kind: "Received" | "Issued" | "Quarantined" | "Released" | "Rejected" | "Discarded"; qty: number; note: string }
/** Where each stock item is kept (cold rooms as on OPRP-RF-02). */
export const ITEM_HOME: Record<string, { kind: StockLot["kind"]; location: string; unit: StockLot["unit"] }> = {
  "Chicken breast": { kind: "Chilled", location: "Cold Room 8 – Meat", unit: "kg" },
  "Fish fillet": { kind: "Chilled", location: "Cold Room 3 – Fish", unit: "kg" },
  Eggs: { kind: "Chilled", location: "Cold Room 7 – Dairy Items", unit: "pcs" },
  "Fresh milk": { kind: "Chilled", location: "Cold Room 7 – Dairy Items", unit: "L" },
  "Mixed vegetables": { kind: "Chilled", location: "Cold Room 4 – Vegetable", unit: "kg" },
  Cucumber: { kind: "Chilled", location: "Cold Room 5 – Salad", unit: "kg" },
  Tomato: { kind: "Chilled", location: "Cold Room 5 – Salad", unit: "kg" },
  Apples: { kind: "Chilled", location: "Cold Room 6 – Fruits", unit: "kg" },
  Oranges: { kind: "Chilled", location: "Cold Room 6 – Fruits", unit: "kg" },
  "Rice (basmati)": { kind: "Dry", location: "General store", unit: "kg" },
  Lentils: { kind: "Dry", location: "General store", unit: "kg" },
  Oats: { kind: "Dry", location: "General store", unit: "kg" },
  Flour: { kind: "Dry", location: "General store", unit: "kg" },
  "Fava beans (dry)": { kind: "Dry", location: "General store", unit: "kg" },
  "Custard powder": { kind: "Dry", location: "General store", unit: "kg" },
  "Jelly powder": { kind: "Dry", location: "General store", unit: "kg" },
}

/** Deliveries expected each day (sample supplier schedule, Pending KFMC): each one is a receiving task for the Food Storekeeper. */
export const EXPECTED_DELIVERIES: { id: string; supplier: string; items: string[]; time: string }[] = [
  { id: "poultry", supplier: "Al-Watania Poultry", items: ["Chicken breast"], time: "07:00" },
  { id: "farms", supplier: "Al-Watania Farms", items: ["Mixed vegetables", "Tomato", "Cucumber"], time: "07:30" },
  { id: "dairy", supplier: "Gulf Dairy Co.", items: ["Fresh milk", "Eggs"], time: "08:00" },
]
/** A delivery counts as received once any lot from that supplier is recorded for the day (accepted, held or rejected). */
export const deliveryReceived = (db: CateringDb, date: string, supplier: string) => db.stock.some((l) => l.receivedOn === date && l.supplier === supplier)

/* ───────────── Daily operation ───────────── */
/** count = patients from the diet orders; adjust = manual +/- trays (late admissions, extras) — Pending KFMC confirmation. */
export type DemandRow = { ward: string; dietId: string; count: number; adjust?: number }
/** Portions of one dish for one ward: from the patients' choices and from the diet defaults. */
export type DishDemand = { recipeId: string; ward: string; chosen: number; defaults: number }
export type Session = { meal: Meal; menu: string[]; demand: DemandRow[]; dishDemand?: DishDemand[]; demandAt?: string; demandBy?: string; final: boolean; mtRecordId?: string; adjustReason?: string; reopened?: { at: string; by: string; reason: string }[] }
export type Operation = {
  id: string
  ref: string
  date: string
  facility: string
  kitchen: string
  contractor: string
  ramadan: boolean
  sessions: Session[]
  status: "Planning" | "Released" | "Closed"
  /** Tracker steps whose owner was already alerted for being overdue (step:meal). */
  alerted?: string[]
  released?: { at: string; by: string; tasks: number }
  /** Forms the released plan covers — the daily schedule leaves these to the plan's tasks. */
  plannedForms: string[]
  /** KFMC verification of the day (package 7): meals served, frozen for the monthly extract. */
  verified?: { by: string; at: string; counts: Record<string, number[]> }
  createdAt: string
  createdBy: string
}
export type BatchStatus = "To Prepare" | "Preparing" | "Awaiting Verification" | "Released"
export type Batch = { id: string; ref: string; opId: string; date: string; meal: Meal; recipeId: string; dietIds: string[]; qty: number; chef: string; station: string; status: BatchStatus; issued: { lotId: string; ref: string; item: string; qty: number }[]; releasedAt?: string; releasedBy?: string; history: { at: string; by: string; text: string }[]; fromChoices?: number; fromDefaults?: number }
export type TrayStatus = "Planned" | "Assembled" | "Verified" | "Dispatched" | "Delivered" | "Not served" | "Collected" | "Not eligible" | "Cancelled"
export type Tray = { id: string; opId: string; date: string; meal: Meal; patientId: string; ward: string; room: string; dietId: string; items: string[]; status: TrayStatus; trolleyId?: string; reason?: string; flag?: string; nurseAck?: { by: string; at: string }; scanned?: string[]; returned?: Record<string, number>; history: { at: string; by: string; text: string }[]; feedback?: TrayFeedback; companion?: boolean }
/** Optional 3-question patient feedback per tray. */
export type Rating = "Good" | "OK" | "Poor"
export type TrayFeedback = { temp: Rating; taste: Rating; qty: Rating; by: string; at: string; channel: string }
export type Trolley = { id: string; ref: string; opId: string; date: string; meal: Meal; ward: string; status: "Loading" | "Dispatched" | "Arrived" | "Collected"; dispatchAt?: string; dispatchTemp?: string; arriveAt?: string; arriveTemp?: string; collectedAt?: string; porter?: string; alerted?: boolean; tttRecordId?: string }
export type SelectionStatus = "Pending" | "Selected" | "Default" | "Declined" | "Not distributed" | "Not eligible"
export type SelectionChannel = "Menu round" | "Patient (QR)" | "Nurse on behalf" | "Dietitian override" | "Default at cut-off"
export const SMR_REASONS = ["Sleep", "Not available", "Discharge", "NPO", "Anything (no preference)", "Others"]
export type Selection = { id: string; date: string; meal: Meal; patientId: string; status: SelectionStatus; items: string[]; reason?: string; notes?: string; by?: string; at?: string; reviewedBy?: string; channel?: SelectionChannel; role?: string; companion?: boolean; invalidated?: string; trayId?: string; smrRecordId?: string }
export const TTT_REASONS = ["OOP · Out on pass", "CD · Change diet", "SL · Sleeping", "NR · Not in the room", "DC · Discharged", "DF · Dislike food", "O · Others"]

/** Enteral / formula feed order by the Clinical Dietitian (B.9). */
export type FormulaOrder = { id: string; ref: string; patientId: string; product: string; volumeMl: number; frequency: string; times: string[]; route: "Oral" | "NG tube" | "PEG" | "NJ tube"; status: "Active" | "Stopped"; by: string; at: string; note?: string }
export type FeedStatus = "To prepare" | "Prepared" | "Checked" | "Delivered" | "Received"
/** One feed of an order on one day: prepared and labelled in the Formula Room → checked → delivered → acknowledged on the ward. */
export type FeedRun = { id: string; orderId: string; date: string; time: string; patientId: string; ward: string; room: string; product: string; volumeMl: number; route: FormulaOrder["route"]; status: FeedStatus; label?: string; history: { at: string; by: string; text: string }[] }
export type CateringDb = { formula?: FormulaOrder[]; feeds?: FeedRun[]; patients: Patient[]; stock: StockLot[]; movements: Movement[]; operations: Operation[]; batches: Batch[]; trays: Tray[]; trolleys: Trolley[]; selections: Selection[]; seq: Record<string, number>; menuDays?: MenuDay[]; cutoffOverride?: Record<string, "open" | "closed">; cutoffDone?: string[] }

/* ───────────── Menu options (selective menu) ───────────── */
export const COURSES = ["Main", "Side", "Soup/Salad", "Dessert", "Drink"] as const
export type Course = (typeof COURSES)[number]
/** One course of a menu day: the dishes offered, how many a patient picks, and the dish served when they don't. */
export type MenuCourse = { course: Course; choose: number; dishes: string[]; defaultDish?: string }
export type MenuDayStatus = "Draft" | "Submitted" | "Approved" | "Returned"
/** Menu options for one cycle day and meal: built by the Head Chef, approved by the Clinical Dietitian. */
export type MenuDay = { id: string; cycleDay: number; meal: Meal; courses: MenuCourse[]; status: MenuDayStatus; comment?: string; history: { at: string; by: string; text: string }[] }
export const MENU_BUILDER = "Head Chef"
export const MENU_APPROVER = "Clinical Dietitian"
/** Who takes a selection, and through which channel. Kitchen roles never change a selection. */
export const CHOOSERS: Record<string, SelectionChannel> = { "Food Server": "Menu round", "Nutrition Supervisor": "Menu round", "Ward Nurse": "Nurse on behalf", "Clinical Dietitian": "Dietitian override" }
export const NOT_COLLECTED = ["Sleep", "Not available", "Discharge", "NPO", "Declined", "Other"]
export const courseOfRecipe = (r: Recipe): Course => (r.category === "Main" || r.category === "Breakfast" ? "Main" : r.category === "Starch" || r.category === "Side" ? "Side" : r.category === "Soup" || r.category === "Salad" ? "Soup/Salad" : "Dessert")
const menuKey = (date: string, meal: Meal) => `${date}|${meal}`

/* ───────────── Store ───────────── */
export const cateringKey = "kfmc-catering-v1"
const EVENT = "kfmc-catering"
const uid = () => crypto.randomUUID()
const nowIso = () => new Date().toISOString()
export const todayIso = () => new Date().toISOString().slice(0, 10)
const dayOffset = (d: number) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10)

function seed(): CateringDb {
  // Ward 4A (indexes 1, 5, 9, 13, 17) holds a renal patient and a fish allergy for the selective-menu demo.
  const diets = ["normal", "normal", "low-sodium", "dm-low-salt", "soft", "renal-dialysis", "normal", "puree", "hcp", "insulin", "soft-renal", "normal", "low-fat", "normal", "soft-dm", "postpartum", "restricted-fat", "normal", "high-fiber", "normal"]
  const patients: Patient[] = diets.map((dietId, i) => {
    const ward = BASE_WARDS[i % BASE_WARDS.length]
    const bed = String(Math.floor(i / BASE_WARDS.length) + 1).padStart(2, "0")
    const room = `${ward === "ICU" ? "ICU" : ward.replace("Ward ", "")}-${bed}`
    return { id: uid(), mrn: `SYN-${(30412 + i * 37).toString()}`, label: `Patient ${room}`, hospital: FACILITY, ward, room, dietId, allergies: i === 5 ? ["Egg"] : i === 12 || i === 13 ? ["Fish"] : [], isolation: i === 4 || i === 9, npo: i === 8 || i === 16, status: "Admitted", history: [] }
  })
  const lots: [string, number, number, string][] = [
    // item, qty, expiry (days from today), supplier
    ["Chicken breast", 40, 4, "Al-Watania Poultry"], ["Chicken breast", 12, -1, "Al-Watania Poultry"], ["Fish fillet", 25, 3, "Gulf Seafood"], ["Eggs", 600, 12, "Al-Watania Farms"],
    ["Fresh milk", 60, 5, "Almarai"], ["Mixed vegetables", 50, 5, "Al-Watania Farms"], ["Cucumber", 15, 5, "Al-Watania Farms"], ["Tomato", 15, 5, "Al-Watania Farms"],
    ["Apples", 20, 9, "Fresh Fruit Co."], ["Oranges", 20, 9, "Fresh Fruit Co."], ["Rice (basmati)", 120, 300, "Al-Walimah"], ["Lentils", 40, 200, "Al-Walimah"],
    ["Oats", 25, 180, "Quaker"], ["Flour", 50, 150, "Grain Silos Co."], ["Fava beans (dry)", 30, 220, "Al-Walimah"], ["Custard powder", 8, 240, "Foster Clark's"], ["Jelly powder", 8, 240, "Foster Clark's"],
  ]
  const stock: StockLot[] = lots.map(([item, qty, exp, supplier], i) => ({ id: uid(), ref: `LOT-${String(5001 + i)}`, item, ...ITEM_HOME[item], supplier, qty, receivedOn: dayOffset(-2), expiry: dayOffset(exp), status: "Accepted" }))
  return { patients, stock, movements: [], operations: [], batches: [], trays: [], trolleys: [], selections: [], seq: { LOT: 5000 + lots.length } }
}
export function loadCatering(): CateringDb {
  try {
    const data = JSON.parse(localStorage.getItem(cateringKey) || "null")
    if (data?.patients && data?.operations) return data
  } catch {
    /* seed */
  }
  const db = seed()
  localStorage.setItem(cateringKey, JSON.stringify(db))
  return db
}
export function updateCatering(change: (db: CateringDb) => CateringDb): CateringDb {
  const next = change(loadCatering())
  localStorage.setItem(cateringKey, JSON.stringify(next))
  window.dispatchEvent(new Event(EVENT))
  return next
}
export function useCatering(): CateringDb {
  const [db, setDb] = useState(loadCatering)
  useEffect(() => {
    const sync = () => setDb(loadCatering())
    const storage = (e: StorageEvent) => e.key === cateringKey && sync()
    window.addEventListener(EVENT, sync)
    window.addEventListener("storage", storage)
    sync()
    return () => {
      window.removeEventListener(EVENT, sync)
      window.removeEventListener("storage", storage)
    }
  }, [])
  return db
}
function next(db: CateringDb, prefix: string, pad = 4): [string, CateringDb] {
  const n = (db.seq[prefix] || 0) + 1
  return [`${prefix}-${String(n).padStart(pad, "0")}`, { ...db, seq: { ...db.seq, [prefix]: n } }]
}

/* ───────────── Operation lifecycle ───────────── */
export const operationFor = (db: CateringDb, date: string) => db.operations.find((o) => o.date === date)
export function createOperation(db: CateringDb, date: string, ramadan: boolean, actor: Actor): CateringDb {
  if (operationFor(db, date)) return db
  const meals = ramadan ? RAMADAN_MEALS : MEALS
  const op: Operation = { id: uid(), ref: `DCO-${date}`, date, facility: FACILITY, kitchen: KITCHEN, contractor: CONTRACTOR, ramadan, sessions: meals.map((meal) => ({ meal, menu: sessionMenu(db, date, meal), demand: [], final: false })), status: "Planning", plannedForms: [], createdAt: nowIso(), createdBy: actor.person }
  updateEngine((e) => audit(e, actor, "operation", op.id, op.ref, "Daily Catering Operation created", { comment: `${op.kitchen} · ${meals.join(", ")}` }))
  return { ...db, operations: [op, ...db.operations] }
}
/** Ward × diet counts for a meal from today's diet orders. NPO and discharged patients get no oral tray. */
export function demandFrom(db: CateringDb): DemandRow[] {
  const rows = new Map<string, DemandRow>()
  db.patients.filter((p) => p.status === "Admitted" && !p.npo).forEach((p) => {
    const k = `${p.ward}|${p.dietId}`
    rows.set(k, { ward: p.ward, dietId: p.dietId, count: (rows.get(k)?.count || 0) + 1 })
  })
  return [...rows.values()].sort((a, b) => a.ward.localeCompare(b.ward) || a.dietId.localeCompare(b.dietId))
}
/** Trays for one demand line after the manual adjustment. */
export const demandCount = (d: DemandRow) => Math.max(0, d.count + (d.adjust || 0))
export const totalDemand = (s: Session) => s.demand.reduce((n, r) => n + demandCount(r), 0)
export const demandAdjusted = (s: Session) => s.demand.some((d) => d.adjust)
const patchOp = (db: CateringDb, id: string, f: (o: Operation) => Operation): CateringDb => ({ ...db, operations: db.operations.map((o) => (o.id === id ? f(o) : o)) })
export function loadDemand(db: CateringDb, opId: string, meal: Meal, actor: Actor): CateringDb {
  // Reload keeps the manual adjustments of lines that still exist.
  const date = db.operations.find((o) => o.id === opId)?.date || todayIso()
  return patchOp(db, opId, (o) => ({ ...o, sessions: o.sessions.map((s) => (s.meal === meal ? { ...s, menu: sessionMenu(db, date, meal), demand: demandFrom(db).map((d) => ({ ...d, adjust: s.demand.find((x) => x.ward === d.ward && x.dietId === d.dietId)?.adjust })), dishDemand: dishDemandFrom(db, date, meal), demandAt: nowIso(), demandBy: actor.person } : s)) }))
}
/** Manual +/- trays on one ward × diet line (before the demand is finalized). */
export function adjustDemand(db: CateringDb, opId: string, meal: Meal, ward: string, dietId: string, delta: number): CateringDb {
  return patchOp(db, opId, (o) => ({ ...o, sessions: o.sessions.map((s) => (s.meal !== meal || s.final ? s : { ...s, demand: s.demand.map((d) => (d.ward === ward && d.dietId === dietId ? { ...d, adjust: Math.max(-d.count, (d.adjust || 0) + delta) || undefined } : d)) })) }))
}
export function setAdjustReason(db: CateringDb, opId: string, meal: Meal, reason: string): CateringDb {
  return patchOp(db, opId, (o) => ({ ...o, sessions: o.sessions.map((s) => (s.meal === meal ? { ...s, adjustReason: reason } : s)) }))
}
/** Reopen a finalized demand while the plan is not yet released (reason kept on the session). */
export function reopenDemand(db: CateringDb, opId: string, meal: Meal, actor: Actor, reason: string): [CateringDb, string] {
  const op = db.operations.find((o) => o.id === opId)
  if (!op) return [db, "No operation"]
  if (op.status !== "Planning") return [db, "The plan is released — demand is locked"]
  if (!reason.trim()) return [db, "Give a reason to reopen the demand"]
  return [patchOp(db, opId, (o) => ({ ...o, sessions: o.sessions.map((s) => (s.meal === meal ? { ...s, final: false, reopened: [...(s.reopened || []), { at: nowIso(), by: actor.person, reason }] } : s)) })), ""]
}
export const setFinal = (db: CateringDb, opId: string, meal: Meal, mtRecordId: string | undefined): CateringDb =>
  patchOp(db, opId, (o) => ({ ...o, sessions: o.sessions.map((s) => (s.meal === meal ? { ...s, final: true, mtRecordId } : s)) }))

/** Dishes on one patient's tray: the session menu filtered by diet and allergies, or their selection. */
export function trayItems(db: CateringDb, p: Patient, s: Session, date: string): string[] {
  const md = menuDayFor(db, date, s.meal)
  if (md) {
    const sel = selectionOf(db, date, s.meal, p.id)
    return sel && (sel.status === "Selected" || sel.status === "Default") && !choiceError(p, md, sel.items) ? sel.items : defaultsFor(p, md)
  }
  const diet = dietOf(p.dietId)!
  const fit = s.menu.filter((id) => {
    const r = recipeOf(id)
    return r && allowed(r, diet) && !r.allergens.some((a) => p.allergies.includes(a))
  })
  const sel = db.selections.find((x) => x.date === date && x.meal === s.meal && x.patientId === p.id && x.status === "Selected")
  const chosen = sel ? fit.filter((id) => sel.items.includes(id)) : []
  return chosen.length ? chosen : fit
}

/** Batches and trays for a session (planned once). */
export function planSession(db: CateringDb, op: Operation, s: Session, actor: Actor): CateringDb {
  let out = db
  const exists = (pid: string) => out.trays.some((t) => t.opId === op.id && t.meal === s.meal && t.patientId === pid)
  out.patients.filter((p) => p.status === "Admitted").forEach((p) => {
    if (exists(p.id)) return
    const items = p.npo ? [] : trayItems(out, p, s, op.date)
    out = { ...out, trays: [...out.trays, { id: uid(), opId: op.id, date: op.date, meal: s.meal, patientId: p.id, ward: p.ward, room: p.room, dietId: p.dietId, items, status: p.npo ? "Not eligible" : "Planned", reason: p.npo ? "NPO — no oral tray" : undefined, history: [{ at: nowIso(), by: actor.person, text: p.npo ? "Not eligible (NPO)" : "Planned" }] }] }
  })
  WARDS.forEach((ward) => {
    if (out.trolleys.some((t) => t.opId === op.id && t.meal === s.meal && t.ward === ward)) return
    let ref: string
    ;[ref, out] = next(out, "TRL")
    out = { ...out, trolleys: [...out.trolleys, { id: uid(), ref, opId: op.id, date: op.date, meal: s.meal, ward, status: "Loading" }] }
  })
  s.menu.forEach((rid) => {
    if (out.batches.some((b) => b.opId === op.id && b.meal === s.meal && b.recipeId === rid)) return
    const trays = out.trays.filter((t) => t.opId === op.id && t.meal === s.meal && t.items.includes(rid))
    // Manual demand adjustments add (or remove) portions for the diets this dish suits.
    const extra = s.demand.reduce((n, d) => n + (d.adjust && allowed(recipeOf(rid)!, dietOf(d.dietId)!) ? d.adjust : 0), 0)
    // Companion meals are counted per dish (they have no patient tray).
    const companions = out.selections.filter((x) => x.date === op.date && x.meal === s.meal && x.companion && ["Selected", "Default"].includes(x.status) && x.items.includes(rid)).length
    const chosen = trays.filter((t) => selectionOf(out, op.date, s.meal, t.patientId)?.status === "Selected").length
    const base = Math.max(0, trays.length + extra + companions)
    const qty = Math.ceil(base * (1 + (foodConfig().bufferPct || 0) / 100))
    if (!qty) return
    let ref: string
    ;[ref, out] = next(out, "BAT")
    const station = recipeOf(rid)!.category === "Salad" || recipeOf(rid)!.category === "Dessert" ? "Cold kitchen" : "Hot kitchen"
    out = { ...out, batches: [...out.batches, { id: uid(), ref, opId: op.id, date: op.date, meal: s.meal, recipeId: rid, dietIds: [...new Set([...trays.map((t) => t.dietId), ...s.demand.filter((d) => (d.adjust || 0) > 0 && allowed(recipeOf(rid)!, dietOf(d.dietId)!)).map((d) => d.dietId)])], qty, fromChoices: menuDayFor(out, op.date, s.meal) ? chosen : undefined, fromDefaults: menuDayFor(out, op.date, s.meal) ? trays.length - chosen + companions : undefined, chef: "Chef Ramesh Kumar", station, status: "To Prepare", issued: [], history: [{ at: nowIso(), by: actor.person, text: `Planned · ${qty} portions${extra ? ` (${extra > 0 ? "+" : ""}${extra} manual adjustment)` : ""}${qty > base ? ` · incl. ${qty - base} buffer` : ""}` }] }] }
  })
  // Each selection points at its tray; the audit log keeps the selection → tray → batch link.
  const md = menuDayFor(out, op.date, s.meal)
  if (md) {
    const trays = out.trays.filter((t) => t.opId === op.id && t.meal === s.meal)
    out = { ...out, selections: out.selections.map((x) => (x.date === op.date && x.meal === s.meal && !x.companion ? { ...x, trayId: trays.find((t) => t.patientId === x.patientId)?.id } : x)) }
    const batches = out.batches.filter((b) => b.opId === op.id && b.meal === s.meal)
    updateEngine((e) => audit(e, actor, "operation", op.id, op.ref, `Selections linked · ${s.meal}`, { comment: `${trays.filter((t) => t.items.length).length} trays from ${out.selections.filter((x) => x.date === op.date && x.meal === s.meal && x.status === "Selected").length} choices + defaults → ${batches.map((b) => `${b.ref} ${recipeOf(b.recipeId)?.name} ${b.qty}`).join(", ")}` }))
  }
  return out
}

/* ───────────── Selective menu: options, defaults, cut-off ───────────── */
/** The approved menu options for a date and meal, if any (otherwise trays follow the cycle menu). */
export const menuDayFor = (db: CateringDb, date: string, meal: Meal) => (db.menuDays || []).find((m) => m.cycleDay === cycleDay(date) && m.meal === meal && m.status === "Approved")
export const menuDraft = (db: CateringDb, day: number, meal: Meal) => (db.menuDays || []).find((m) => m.cycleDay === day && m.meal === meal)
/** Dishes a session cooks from: every dish of the approved options, else the cycle menu. */
export function sessionMenu(db: CateringDb, date: string, meal: Meal): string[] {
  const md = menuDayFor(db, date, meal)
  return md ? [...new Set(md.courses.flatMap((c) => c.dishes))] : menuFor(date, meal)
}
/** Companions eat from the normal diet and have no allergy on record. */
const companionOf = (p: Patient): Patient => ({ ...p, dietId: "normal", allergies: [] })
/** The options a patient may see: each course filtered by their diet and allergies. */
export function optionsFor(p: Patient, md: MenuDay, companion = false): MenuCourse[] {
  const who = companion ? companionOf(p) : p
  const diet = dietOf(who.dietId)!
  return md.courses.map((c) => ({ ...c, dishes: c.dishes.filter((id) => { const r = recipeOf(id); return r && allowed(r, diet) && !r.allergens.some((a) => who.allergies.includes(a)) }) })).filter((c) => c.dishes.length)
}
/** Dishes served when the patient does not choose: the course default when allowed, else the first allowed options. */
export function defaultsFor(p: Patient, md: MenuDay, companion = false): string[] {
  return optionsFor(p, md, companion).flatMap((c) => {
    const first = c.defaultDish && c.dishes.includes(c.defaultDish) ? [c.defaultDish] : []
    return [...first, ...c.dishes.filter((d) => !first.includes(d))].slice(0, Math.max(1, c.choose))
  })
}
/** Why a set of dishes is not a valid choice for this patient, or "". */
export function choiceError(p: Patient, md: MenuDay, items: string[], companion = false): string {
  const opts = optionsFor(p, md, companion)
  const off = items.find((id) => !opts.some((c) => c.dishes.includes(id)))
  if (off) return `${recipeOf(off)?.name || off} is not allowed for ${companion ? "the companion" : dietOf(p.dietId)?.name}${!companion && recipeOf(off)?.allergens.some((a) => p.allergies.includes(a)) ? " (allergy)" : ""}`
  const over = opts.find((c) => items.filter((id) => c.dishes.includes(id)).length > c.choose)
  return over ? `${over.course}: choose ${over.choose}` : ""
}
export const selectionOf = (db: CateringDb, date: string, meal: Meal, patientId: string, companion = false) => db.selections.find((x) => x.date === date && x.meal === meal && x.patientId === patientId && Boolean(x.companion) === companion)
/** When the menu round for a meal closes (the evening before for breakfast by default). */
export function cutoffAt(date: string, meal: Meal): Date {
  const c = foodConfig().cutoffs[meal] || { time: "10:00" }
  const [h, m] = c.time.split(":").map(Number)
  const d = new Date(`${date}T00:00:00`)
  if (c.dayBefore) d.setDate(d.getDate() - 1)
  d.setHours(h || 0, m || 0, 0, 0)
  return d
}
/** Whether selections for a meal are locked: a demo override, else the clock. */
export function cutoffClosed(db: CateringDb, date: string, meal: Meal): boolean {
  const o = db.cutoffOverride?.[menuKey(date, meal)]
  return o ? o === "closed" : Date.now() >= cutoffAt(date, meal).getTime()
}
export const cutoffApplied = (db: CateringDb, date: string, meal: Meal) => (db.cutoffDone || []).includes(menuKey(date, meal))
export function setCutoffOverride(db: CateringDb, date: string, meal: Meal, v: "open" | "closed"): CateringDb {
  const key = menuKey(date, meal)
  return { ...db, cutoffOverride: { ...(db.cutoffOverride || {}), [key]: v }, cutoffDone: v === "open" ? (db.cutoffDone || []).filter((k) => k !== key) : db.cutoffDone }
}
/** Saves a patient's (or companion's) choice. Returns an error when locked, not allowed, or the role may not choose. */
export function saveSelection(db: CateringDb, date: string, meal: Meal, patientId: string, patch: { items?: string[]; status?: SelectionStatus; reason?: string; notes?: string; companion?: boolean; channel?: SelectionChannel }, actor: Actor): [CateringDb, string] {
  const p = db.patients.find((x) => x.id === patientId)
  if (!p) return [db, "Patient not found"]
  const channel = patch.channel || CHOOSERS[actor.role]
  if (!channel) return [db, `${actor.role} can't change a patient's selection`]
  const md = menuDayFor(db, date, meal)
  if (!md) return [db, `No approved menu options for ${meal} — ask the Head Chef and Clinical Dietitian`]
  if (cutoffClosed(db, date, meal) && channel !== "Dietitian override") return [db, `${meal} selections are locked after the cut-off`]
  if (channel === "Dietitian override" && !(patch.notes || "").trim() && patch.status !== "Not distributed") return [db, "Give the clinical reason for the override"]
  if (p.status !== "Admitted" || p.npo) return [db, p.npo ? "NPO — no oral tray" : "Patient is not admitted"]
  const status = patch.status || "Selected"
  const items = status === "Selected" ? patch.items || [] : []
  if (status === "Selected") {
    if (!items.length) return [db, "Pick at least one dish"]
    const err = choiceError(p, md, items, patch.companion)
    if (err) return [db, err]
  }
  const cur = selectionOf(db, date, meal, patientId, Boolean(patch.companion))
  const next: Selection = { ...(cur || { id: uid(), date, meal, patientId }), status, items, reason: status === "Selected" ? undefined : patch.reason, notes: patch.notes, companion: patch.companion || undefined, channel, by: actor.person, role: actor.role, at: nowIso(), invalidated: undefined }
  const out = { ...db, selections: cur ? db.selections.map((x) => (x.id === cur.id ? next : x)) : [...db.selections, next] }
  logEvent("menu.selected", `${p.room} ${meal}${patch.companion ? " (companion)" : ""}: ${status === "Selected" ? items.map((id) => recipeOf(id)?.name).join(", ") : `not collected · ${patch.reason}`}`, actor, [`${channel}${patch.notes ? ` · ${patch.notes}` : ""}`], { type: "selection", id: next.id, ref: p.mrn })
  return [out, ""]
}
/**
 * At the cut-off: every eligible patient without a choice gets the diet defaults (reason kept for F&N-SMR),
 * NPO / discharged patients lose their selection, and the meal locks. Runs once per date and meal.
 * Returns the defaulted selections so the caller can file F&N-SMR and notify.
 */
export function applyCutoff(db: CateringDb, date: string, meal: Meal, actor: Actor): [CateringDb, Selection[]] {
  const md = menuDayFor(db, date, meal)
  const key = menuKey(date, meal)
  if (!md || cutoffApplied(db, date, meal)) return [db, []]
  let selections = [...db.selections]
  const defaulted: Selection[] = []
  const put = (sel: Selection) => (selections = selections.some((x) => x.id === sel.id) ? selections.map((x) => (x.id === sel.id ? sel : x)) : [...selections, sel])
  db.patients.forEach((p) => {
    ;[false, ...(p.companion ? [true] : [])].forEach((companion) => {
      const cur = selections.find((x) => x.date === date && x.meal === meal && x.patientId === p.id && Boolean(x.companion) === companion)
      const base = cur || { id: uid(), date, meal, patientId: p.id, status: "Pending" as SelectionStatus, items: [], companion: companion || undefined }
      // Discharged: no meal; NPO: no patient tray (the companion still eats).
      if (p.status !== "Admitted" || (p.npo && !companion)) return put({ ...base, status: "Not eligible", items: [], reason: p.status !== "Admitted" ? "Discharge" : "NPO", at: nowIso() })
      if (cur?.status === "Selected" && !choiceError(p, md, cur.items, companion)) return
      const sel: Selection = { ...base, status: "Default", items: defaultsFor(p, md, companion), reason: cur?.reason || (cur?.status === "Declined" ? "Declined" : cur?.status === "Selected" ? "Choice no longer allowed" : "Other"), notes: cur?.reason ? cur.notes : cur?.notes || "No selection by the cut-off", channel: "Default at cut-off", by: actor.person, role: actor.role, at: nowIso() }
      put(sel)
      defaulted.push(sel)
    })
  })
  return [{ ...db, selections, cutoffDone: [...(db.cutoffDone || []), key] }, defaulted]
}
/** Per-dish demand: each patient's choice (or the diet defaults) by ward, plus companion meals. */
export function dishDemandFrom(db: CateringDb, date: string, meal: Meal): DishDemand[] | undefined {
  const md = menuDayFor(db, date, meal)
  if (!md) return undefined
  const rows = new Map<string, DishDemand>()
  const add = (rid: string, ward: string, chosen: boolean) => {
    const k = `${rid}|${ward}`
    const r = rows.get(k) || { recipeId: rid, ward, chosen: 0, defaults: 0 }
    if (chosen) r.chosen++
    else r.defaults++
    rows.set(k, r)
  }
  db.patients.filter((p) => p.status === "Admitted").forEach((p) => {
    ;[false, ...(p.companion ? [true] : [])].forEach((companion) => {
      if (p.npo && !companion) return
      const sel = selectionOf(db, date, meal, p.id, companion)
      const ok = sel?.status === "Selected" && !choiceError(p, md, sel.items, companion)
      const items = ok ? sel!.items : sel?.status === "Default" ? sel.items : defaultsFor(p, md, companion)
      items.forEach((rid) => add(rid, p.ward, ok))
    })
  })
  return [...rows.values()].sort((a, b) => a.recipeId.localeCompare(b.recipeId) || a.ward.localeCompare(b.ward))
}
/** After a diet / allergy / NPO / discharge change: re-check today's selections; replace dishes no longer allowed. */
function revalidateSelections(db: CateringDb, p: Patient, changes: string[], actor: Actor, today: string): CateringDb {
  let out = db
  db.selections.filter((x) => x.patientId === p.id && x.date === today && ["Selected", "Default", "Pending", "Not distributed", "Declined"].includes(x.status)).forEach((sel) => {
    const md = menuDayFor(out, today, sel.meal)
    if (!md) return
    let next: Selection | null = null
    let why = ""
    if (p.status !== "Admitted" || (p.npo && !sel.companion)) {
      next = { ...sel, status: "Not eligible", items: [], reason: p.npo ? "NPO" : "Discharge", invalidated: changes.join(" · ") }
      why = p.npo ? "NPO — selection removed" : "Discharged — selection removed"
    } else if (["Selected", "Default"].includes(sel.status) && choiceError(p, md, sel.items, sel.companion)) {
      const keep = sel.items.filter((id) => !choiceError(p, md, [id], sel.companion))
      const opts = optionsFor(p, md, sel.companion)
      const defs = defaultsFor(p, md, sel.companion)
      const items = [...keep, ...defs.filter((d) => { const c = opts.find((o) => o.dishes.includes(d)); return c && keep.filter((k) => c.dishes.includes(k)).length < c.choose })]
      const gone = sel.items.filter((id) => !keep.includes(id)).map((id) => recipeOf(id)?.name)
      next = { ...sel, items, invalidated: `${gone.join(", ")} no longer allowed (${changes.join(" · ")}) — replaced with the diet default` }
      why = next.invalidated!
    }
    if (!next) return
    const n = next
    out = { ...out, selections: out.selections.map((x) => (x.id === n.id ? n : x)) }
    updateEngine((e) => [FOOD_SERVER, "Nutrition Supervisor"].reduce((m, r) => notify(m, r, "task", `Menu selection changed · ${p.room} ${sel.meal}: ${why}`, { type: "operation", id: today }), e))
    logEvent("menu.selection_invalidated", `${p.room} ${sel.meal}: ${why}`, actor, ["Food Server and Nutrition Supervisor notified"], { type: "selection", id: sel.id, ref: p.mrn })
  })
  return out
}

/* ───────────── Release gate ───────────── */
export type CheckState = { check: RequiredCheck; code: string; state: "missing" | "failed" | "awaiting" | "passed"; detail: string; recordId?: string }
/** The form record a check reads: same form, same date, same meal when the form has a meal. */
export function checkRecord(records: FormRecord[], c: RequiredCheck, date: string, meal: Meal): FormRecord | undefined {
  const t = templateById(c.formId)
  const hasMeal = t?.header.some((h) => h.key === "meal")
  return records
    .filter((r) => r.templateId === c.formId && r.status !== "Draft" && (r.header.date || r.createdAt.slice(0, 10)) === date && (!hasMeal || r.header.meal === meal))
    .filter((r) => rowsOf(templateById(r.templateId, r.rev)!, r, c.section).includes(c.row))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
}
/** A check passes only with a reading present, within limit, and signed by the Food Safety Specialist (step 2 of the chain). A missing reading is never a pass. */
export function checkState(records: FormRecord[], c: RequiredCheck, date: string, meal: Meal): CheckState {
  const t = templateById(c.formId)!
  const rec = checkRecord(records, c, date, meal)
  const code = t.code
  if (!rec) return { check: c, code, state: "missing", detail: `No ${code} record with “${c.row}” for this ${t.header.some((h) => h.key === "meal") ? "meal" : "day"}` }
  const tpl = templateById(rec.templateId, rec.rev)!
  const r = rowsOf(tpl, rec, c.section).indexOf(c.row)
  const cols = colsOf(tpl, rec, c.section)
  const blank = cols.filter((col) => !col.default && (["temp", "number", "yesno", "time"].includes(col.type) || (col.type === "date" && col.future))).some((col) => !(rec.values[`${c.section}:${r}:${col.key}`] || "").trim())
  if (blank) return { check: c, code, state: "missing", detail: `${rec.ref}: reading for “${c.row}” not recorded`, recordId: rec.id }
  const fail = cols.map((col) => ({ col, issue: cellIssue(tpl, rec, c.section, r, col), re: recheckOf(tpl, rec, c.section, r, col) })).find((x) => x.issue && x.re.state !== "resolved")
  if (fail) return { check: c, code, state: "failed", detail: `${rec.ref}: ${c.row} · ${fail.col.label} ${fail.issue}`, recordId: rec.id }
  const verified = rec.status === "Approved" || rec.signatures.some((s) => s.step === 1 && s.action === "Signed" && rec.step > 1)
  if (!verified) return { check: c, code, state: "awaiting", detail: `${rec.ref}: within limit · waiting for the Food Safety Specialist to verify`, recordId: rec.id }
  return { check: c, code, state: "passed", detail: `${rec.ref}: within limit · verified`, recordId: rec.id }
}
export const batchChecks = (records: FormRecord[], b: Batch) => recipeOf(b.recipeId)!.checks.map((c) => checkState(records, c, b.date, b.meal))
export function releaseBlocker(records: FormRecord[], b: Batch): string {
  const states = batchChecks(records, b)
  const bad = states.filter((s) => s.state !== "passed")
  if (!bad.length) return ""
  const f = bad.find((s) => s.state === "failed")
  return f ? `Failed check — ${f.detail}` : bad.find((s) => s.state === "missing") ? `Missing reading — ${bad.find((s) => s.state === "missing")!.detail}` : `Not verified — ${bad[0].detail}`
}

/* ───────────── Stock ───────────── */
export const usable = (l: StockLot, date = todayIso()) => l.status === "Accepted" && l.qty > 0 && l.expiry >= date
/** First-expiry-first-out issue of every ingredient of a batch. Fails without touching stock if anything is short. */
export function issueFefo(db: CateringDb, batchId: string, actor: Actor): [CateringDb, string] {
  const b = db.batches.find((x) => x.id === batchId)!
  const r = recipeOf(b.recipeId)!
  let stock = db.stock.map((l) => ({ ...l }))
  const issued: Batch["issued"] = []
  const moves: Movement[] = []
  for (const ing of r.ingredients) {
    let need = +(ing.perPortion * b.qty).toFixed(3)
    const lots = stock.filter((l) => l.item === ing.item && usable(l, b.date)).sort((x, y) => x.expiry.localeCompare(y.expiry))
    for (const l of lots) {
      if (need <= 0) break
      const take = Math.min(l.qty, need)
      l.qty = +(l.qty - take).toFixed(3)
      if (l.qty === 0) l.status = "Used"
      need = +(need - take).toFixed(3)
      issued.push({ lotId: l.id, ref: l.ref, item: l.item, qty: take })
      moves.push({ id: uid(), at: nowIso(), by: actor.person, lotId: l.id, ref: l.ref, item: l.item, kind: "Issued", qty: take, note: `${b.ref} · ${r.name} · ${b.meal}` })
    }
    if (need > 0) {
      const blocked = db.stock.filter((l) => l.item === ing.item && l.qty > 0 && !usable(l, b.date))
      return [db, `Not enough usable ${ing.item}: short ${need} ${ing.unit}${blocked.length ? ` (${blocked.map((l) => `${l.ref} ${l.expiry < b.date ? "expired" : l.status.toLowerCase()}`).join(", ")} can't be issued)` : ""}`]
    }
  }
  const nextDb = { ...db, stock, movements: [...moves, ...db.movements], batches: db.batches.map((x) => (x.id === b.id ? { ...x, issued: [...x.issued, ...issued], history: [...x.history, { at: nowIso(), by: actor.person, text: `Ingredients issued (FEFO): ${issued.map((i) => `${i.ref} ${i.qty}`).join(", ")}` }] } : x)) }
  return [nextDb, ""]
}
/** Puts every usable lot in a location on hold (cold room failure). */
export function quarantineLocation(location: string, ncrId: string, ncrRef: string, actor: Actor) {
  updateCatering((db) => {
    const hit = db.stock.filter((l) => l.location === location && l.status === "Accepted" && l.qty > 0)
    if (!hit.length) return db
    return {
      ...db,
      stock: db.stock.map((l) => (hit.includes(l) ? { ...l, status: "Quarantined", ncrId, reason: `${ncrRef}: ${location} out of limit` } : l)),
      movements: [...hit.map((l) => ({ id: uid(), at: nowIso(), by: actor.person, lotId: l.id, ref: l.ref, item: l.item, kind: "Quarantined" as const, qty: l.qty, note: `${ncrRef} · ${location}` })), ...db.movements],
    }
  })
}
export function decideLot(db: CateringDb, lotId: string, release: boolean, actor: Actor, note: string): CateringDb {
  const l = db.stock.find((x) => x.id === lotId)!
  return {
    ...db,
    stock: db.stock.map((x) => (x.id === lotId ? { ...x, status: release ? "Accepted" : "Discarded", reason: note } : x)),
    movements: [{ id: uid(), at: nowIso(), by: actor.person, lotId, ref: l.ref, item: l.item, kind: release ? "Released" : "Discarded", qty: l.qty, note }, ...db.movements],
  }
}
export type ReceiptLine = { item: string; qty: number; temp: string; expiry: string; supplier: string; prod: string }
/** Stock lots from a delivery: out-of-limit temperature → quarantined, expired → rejected. */
export function receiveLots(db: CateringDb, lines: ReceiptLine[], date: string, formId: string, actor: Actor): CateringDb {
  let out = db
  lines.forEach((ln) => {
    const home = ITEM_HOME[ln.item]
    const limit = home.kind === "Frozen" ? -18 : 5
    const t = Number(ln.temp)
    const expired = ln.expiry < date
    const warm = home.kind !== "Dry" && Number.isFinite(t) && t > limit
    const status: StockStatus = expired ? "Rejected" : warm ? "Quarantined" : "Accepted"
    const reason = expired ? `Expired ${ln.expiry} — rejected at receiving` : warm ? `Received at ${ln.temp} °C (limit ${limit} °C) — on hold pending assessment` : undefined
    let ref: string
    ;[ref, out] = next(out, "LOT")
    const lot: StockLot = { id: uid(), ref, item: ln.item, kind: home.kind, supplier: ln.supplier, qty: ln.qty, unit: home.unit, receivedOn: date, expiry: ln.expiry, location: home.location, status, reason, formId }
    out = { ...out, stock: [lot, ...out.stock], movements: [{ id: uid(), at: nowIso(), by: actor.person, lotId: lot.id, ref, item: ln.item, kind: status === "Accepted" ? "Received" : status === "Rejected" ? "Rejected" : "Quarantined", qty: ln.qty, note: reason || `Received from ${ln.supplier}` }, ...out.movements] }
  })
  return out
}

/* ───────────── Diet changes after release ───────────── */
export function changeDiet(db: CateringDb, patientId: string, patch: Partial<Pick<Patient, "dietId" | "npo" | "allergies" | "isolation" | "status" | "ward" | "room">>, actor: Actor, today = todayIso()): [CateringDb, string[]] {
  const p = db.patients.find((x) => x.id === patientId)!
  const changes: string[] = []
  if ((patch.ward && patch.ward !== p.ward) || (patch.room && patch.room !== p.room)) changes.push(`transfer ${p.ward} ${p.room} → ${patch.ward || p.ward} ${patch.room || p.room}`)
  if (patch.dietId && patch.dietId !== p.dietId) changes.push(`diet ${dietOf(p.dietId)?.name} → ${dietOf(patch.dietId)?.name}`)
  if (patch.npo !== undefined && patch.npo !== p.npo) changes.push(patch.npo ? "NPO ordered" : "NPO lifted")
  if (patch.allergies && patch.allergies.join() !== p.allergies.join()) changes.push(`allergies: ${patch.allergies.join(", ") || "none"}`)
  if (patch.isolation !== undefined && patch.isolation !== p.isolation) changes.push(patch.isolation ? "isolation" : "isolation lifted")
  if (patch.status && patch.status !== p.status) changes.push(patch.status.toLowerCase())
  if (!changes.length) return [db, []]
  const np: Patient = { ...p, ...patch, history: [...p.history, { at: nowIso(), by: `${actor.person} (${actor.role})`, change: changes.join(" · ") }] }
  let out: CateringDb = { ...db, patients: db.patients.map((x) => (x.id === p.id ? np : x)) }
  out = revalidateSelections(out, np, changes, actor, today)
  const moved = changes.find((c) => c.startsWith("transfer"))
  if (moved) logEvent("patient.transferred", `${p.label} · ${moved}`, actor, ["Trays not yet dispatched follow the patient", "Food Server, Head Chef and Diet Technician alerted after release"])
  const effects: string[] = []
  const op = operationFor(out, today)
  if (op?.status === "Released") {
    op.sessions.forEach((s) => {
      // Demand for sessions not yet dispatched follows the new order.
      const tray = out.trays.find((t) => t.opId === op.id && t.meal === s.meal && t.patientId === p.id)
      const gone = tray && ["Dispatched", "Delivered", "Collected", "Not served"].includes(tray.status)
      if (gone) return
      out = patchOp(out, op.id, (o) => ({ ...o, sessions: o.sessions.map((x) => (x.meal === s.meal ? { ...x, demand: demandFrom(out), dishDemand: dishDemandFrom(out, op.date, s.meal) } : x)) }))
      const leaving = np.status !== "Admitted"
      const items = np.npo || leaving ? [] : trayItems(out, np, s, op.date)
      const status: TrayStatus = leaving ? "Cancelled" : np.npo ? "Not eligible" : "Planned"
      const text = `Order changed (${changes.join(" · ")}) → ${status}${tray && ["Assembled", "Verified"].includes(tray.status) ? " · was assembled, reassemble" : ""}`
      if (tray) out = { ...out, trays: out.trays.map((t) => (t.id === tray.id ? { ...t, ward: np.ward, room: np.room, dietId: np.dietId, items, status, reason: np.npo ? "NPO — no oral tray" : leaving ? `Patient ${np.status.toLowerCase()}` : undefined, flag: leaving ? `Patient ${np.status.toLowerCase()} — meal cancelled` : changes.some((c) => c.startsWith("transfer")) ? `Transferred — deliver to ${np.ward} ${np.room}` : "Diet changed after release", history: [...t.history, { at: nowIso(), by: actor.person, text }] } : t)) }
      // A session whose choices are still open is planned at its cut-off, not by a diet change.
      else if (!leaving && s.final) out = planSession(out, op, s, actor)
      // Batch quantities follow the trays.
      out = { ...out, batches: out.batches.map((b) => (b.opId === op.id && b.meal === s.meal && b.status !== "Released" ? { ...b, qty: out.trays.filter((t) => t.opId === op.id && t.meal === s.meal && t.items.includes(b.recipeId)).length } : b)) }
      effects.push(`${s.meal}: tray ${status.toLowerCase()}`)
    })
    updateEngine((e) => {
      let n = audit(e, actor, "patient", p.id, p.label, "Diet order changed", { comment: `${changes.join(" · ")} · ${effects.join(" · ")}` })
      ;[KITCHEN_SUP, TRAY_LINE, "Food Server"].forEach((r) => (n = notify(n, r, "task", `Diet change after release · ${p.label} (${p.ward}): ${changes.join(" · ")} — demand and trays updated`, { type: "operation", id: op.id })))
      return n
    })
  }
  return [out, effects]
}

/* ───────────── Trays and trolleys ───────────── */
export function trayBlocker(db: CateringDb, records: FormRecord[], t: Tray): string {
  const p = db.patients.find((x) => x.id === t.patientId)
  if (!p || p.status !== "Admitted") return "Patient no longer admitted"
  if (p.npo) return "NPO — an oral tray can't be assembled or dispatched"
  if (p.dietId !== t.dietId) return `Diet on the tray (${dietOf(t.dietId)?.name}) differs from the current order (${dietOf(p.dietId)?.name})`
  const clash = allergyClash(p, t.items)
  if (clash) return clash
  const notReleased = t.items.map((id) => db.batches.find((b) => b.opId === t.opId && b.meal === t.meal && b.recipeId === id)).filter((b) => !b || b.status !== "Released")
  if (notReleased.length) return `Waiting for batch release: ${notReleased.map((b) => (b ? `${b.ref} ${recipeOf(b.recipeId)?.name}` : "dish not planned")).join(", ")}`
  void records
  return ""
}
/** The allergen on a dish the patient is allergic to, as a tray-line message, or "". */
export function allergyClash(p: Patient, items: string[]): string {
  for (const id of items) {
    const r = recipeOf(id)
    const hit = r?.allergens.find((a) => p.allergies.includes(a))
    if (hit) return `Allergy mismatch — ${r!.name} contains ${hit}; ${p.label} is allergic to ${hit}`
  }
  return ""
}
/**
 * Tray line (v2 §4): the Diet Technician scans the patient label and each dish label onto the tray.
 * A wrong patient, a dish outside the diet or an allergen the patient reacts to is blocked and logged.
 */
export function scanAssemble(db: CateringDb, trayId: string, patientLabel: string, scanned: string[], actor: Actor): [CateringDb, string] {
  const t = db.trays.find((x) => x.id === trayId)!
  const p = db.patients.find((x) => x.id === t.patientId)!
  const err = (m: string): [CateringDb, string] => {
    updateEngine((e) => {
      const n = audit(e, actor, "patient", p.id, p.label, "Tray line scan blocked", { comment: m })
      // Any mismatch at the tray line opens a corrective action (one per tray).
      return ensureNcr(n, { key: `trayline:${t.id}`, dept: "food", source: { kind: "manual", id: t.id, ref: `${t.meal} ${t.room}`, label: "Tray line scan" }, location: `${t.ward} · ${t.room}`, category: "Tray line", severity: m.startsWith("Allergy") ? "Critical" : "Major", description: `Tray line mismatch · ${t.room} ${t.meal}: ${m}`, ownerRole: TRAY_LINE, verifierRoles: ["Nutrition Supervisor"] }, actor)[1]
    })
    return [{ ...db, trays: db.trays.map((x) => (x.id === t.id ? { ...x, history: [...x.history, { at: nowIso(), by: actor.person, text: `Scan blocked · ${m}` }] } : x)) }, m]
  }
  if (patientLabel.trim() && patientLabel.trim() !== p.mrn && patientLabel.trim() !== p.room) return err(`Label ${patientLabel} does not match ${p.label} (${p.mrn})`)
  if (!scanned.length) return [db, "Scan at least one dish"]
  const clash = allergyClash(p, scanned)
  if (clash) return err(clash)
  const diet = dietOf(p.dietId)!
  const off = scanned.map(recipeOf).find((r) => r && !allowed(r, diet))
  if (off) return err(`${off.name} is not allowed on ${diet.name}`)
  // With menu options, the tray must carry exactly the patient's choice (or the diet default).
  if (menuDayFor(db, t.date, t.meal)) {
    const extra = scanned.find((id) => !t.items.includes(id))
    if (extra) return err(`${recipeOf(extra)?.name} is not on ${p.room}'s selection (${t.items.map((id) => recipeOf(id)?.name).join(", ")})`)
    const missing = t.items.find((id) => !scanned.includes(id))
    if (missing) return err(`Missing ${recipeOf(missing)?.name} from ${p.room}'s selection`)
  }
  return [{ ...db, trays: db.trays.map((x) => (x.id === t.id ? { ...x, items: scanned, scanned, status: "Assembled", history: [...x.history, { at: nowIso(), by: actor.person, text: `Assembled · labels scanned (${scanned.map((id) => recipeOf(id)?.name).join(", ")})` }] } : x)) }, ""]
}
/** Ward Nurse acknowledges a tray that was not delivered (v2 §2.6). */
export function nurseAcknowledge(db: CateringDb, trayId: string, actor: Actor): CateringDb {
  return { ...db, trays: db.trays.map((t) => (t.id === trayId ? { ...t, nurseAck: { by: actor.person, at: nowIso() }, history: [...t.history, { at: nowIso(), by: actor.person, text: "Undelivered tray acknowledged by the ward nurse" }] } : t)) }
}
export function setTray(db: CateringDb, ids: string[], status: TrayStatus, actor: Actor, extra: Partial<Tray> = {}): CateringDb {
  return { ...db, trays: db.trays.map((t) => (ids.includes(t.id) ? { ...t, ...extra, status, history: [...t.history, { at: nowIso(), by: actor.person, text: `${status}${extra.reason ? ` · ${extra.reason}` : ""}` }] } : t)) }
}
/** Trolleys that arrived and are still uncollected past the target: alert distribution once. */
export function collectionAlerts(db: CateringDb): CateringDb {
  const late = db.trolleys.filter((t) => t.status === "Arrived" && !t.alerted && t.arriveAt && Date.now() - new Date(t.arriveAt).getTime() > COLLECT_MIN * 60000)
  if (!late.length) return db
  updateEngine((e) => late.reduce((n, t) => DISTRIBUTION_ALERT.reduce((m, r) => notify(m, r, "sla", `Tray collection overdue · ${t.ref} ${t.ward} ${t.meal} — arrived ${new Date(t.arriveAt!).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}, target ${COLLECT_MIN} min`, { type: "trolley", id: t.id }), n), e))
  return { ...db, trolleys: db.trolleys.map((t) => (late.includes(t) ? { ...t, alerted: true } : t)) }
}
