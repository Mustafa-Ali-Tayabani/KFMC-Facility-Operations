import { F, cafeteriaOwner, fsoRole } from "./food-config"
/**
 * Digital versions of the departments' official paper forms.
 * Every template is data: header fields, grid sections (rows × columns),
 * critical limits and the sign-off chain printed at the foot of the paper form.
 */
import { accounts, type DeptId } from "./departments"
import { refreshAr, setArProvider } from "./i18n"
import { ppmAreas } from "./ppm-data"

export type ColType = "yesno" | "sumna" | "temp" | "number" | "text" | "time" | "date" | "select" | "multi" | "rating"
export type Limit = { min?: number; max?: number }
export type Column = {
  key: string
  label: string
  type: ColType
  options?: string[]
  unit?: string
  min?: number
  max?: number
  /** Answers that count as a non-conformity (select / yesno). */
  flagOn?: string[]
  /** Limit chosen by another value in the same row or the form header (e.g. Hot / Cold, Chiller / Freezer). */
  limitsBy?: { key: string; map: Record<string, Limit> }
  /** Time must be within N minutes after another time column in the row. */
  within?: { from: string; minutes: number }
  /** Dates before today are non-conforming (expiry dates). */
  future?: boolean
  /** Pre-filled value (e.g. the planned PPM week). */
  default?: string
  /** Limit is a standard value not printed on KFMC's form — shown as "to be confirmed by KFMC". */
  tbc?: boolean
  /** When true, an out-of-limit value is flagged but does not require a corrective action. */
  noAction?: boolean
}
export type Section = {
  title: string
  rows: string[]
  columns: Column[]
  /** Rows are typed in by the user (rooms, products, staff…); `rows` are suggestions. */
  addRows?: string
  /** Per-row limits for the first temperature column. */
  rowLimits?: Record<string, Limit>
  /** Rows where a "Yes" answer is the non-conformity (negatively worded questions). */
  inverted?: string[]
  note?: string
  /** Rows chosen by a header value (PPM area → equipment, hospital → wards). */
  rowsBy?: { key: string; map: Record<string, string[]> }
  /** Columns chosen by a header value (hospital → ward columns). */
  columnsBy?: { key: string; map: Record<string, Column[]> }
  /** An out-of-limit reading needs a re-check after N minutes; still out → flagged for inspection. */
  recheck?: number
}
export type HeaderField = { key: string; label: string; type?: "text" | "select" | "date" | "time" | "number"; options?: string[]; optionsBy?: { key: string; map: Record<string, string[]> }; /** Pre-filled value when a form is started. */ default?: string }
export type Step = { label: string; title: string; org: string; roles: string[] }
export type FormTemplate = {
  id: string
  code: string
  title: string
  titleAr?: string
  /** Arabic labels set by the form administrator for this form's own text (English → Arabic). */
  ar?: Record<string, string>
  dept: Exclude<DeptId, "executive">
  category: string
  frequency: "Per shift" | "Daily" | "Per meal" | "Per delivery" | "Per event" | "Weekly" | "Monthly"
  source: string
  header: HeaderField[]
  sections: Section[]
  limits?: string[]
  chain: Step[]
  photoRequired?: boolean
  /** Header field used to group records in the monthly register (room, fridge, area…). */
  registerKey?: string
  /** Food v2: the sign-off chain family (section 1) and who may only capture data (never start or submit). */
  chainKind?: "A" | "B" | "C" | "Special" | "Extract"
  coOwners?: string[]
  /** Owner by header value, e.g. site Kitchen → Head Chef, Cafeteria → Cafeteria Supervisor. */
  siteOwners?: { key: string; map: Record<string, string[]> }
  /** Default due slots when they differ from the frequency default (5×/day, 3×/day, weekly…). */
  slots?: DueSlot[]
  /** Not in the v2 ownership matrix: owner kept, Pending KFMC confirmation. */
  pendingOwner?: boolean
}

/* ───────────── Sign-off chains, as printed on the forms ───────────── */
const HK_CHAIN: Step[] = [
  { label: "Team Leader initial", title: "Assigned Team Leader", org: "Zahran Company", roles: ["Team Leader", "Supervisor"] },
  { label: "Checked by", title: "Supervisor", org: "Zahran Company", roles: ["Supervisor"] },
  { label: "Reviewed by", title: "General Supervisor", org: "Zahran Company", roles: ["General Supervisor"] },
  { label: "Approved by", title: "Housekeeping Section Head", org: "King Fahad Medical City", roles: ["Housekeeping Section Head"] },
]
const FOOD_CHAIN: Step[] = [
  { label: "Inspected by", title: "Chef / Food Safety Team", org: "Contractor", roles: ["Head Chef", "Food Safety Team"] },
  { label: "Noted by", title: "Food Safety Specialist", org: "Contractor", roles: ["Food Safety Specialist"] },
  { label: "Reviewed by", title: "Management of Contractor", org: "SMEH", roles: ["Contractor Project Manager"] },
  { label: "Approved by", title: "Food Safety Section", org: "King Fahad Medical City", roles: ["Food Safety Section"] },
]
const CLEAN_CHAIN: Step[] = [
  { label: "Checked by", title: "Cleaning Supervisor", org: "Contractor", roles: ["Food Safety Team", "Head Chef"] },
  ...FOOD_CHAIN.slice(1),
]
const STORE_CHAIN: Step[] = [
  { label: "Store keeper", title: "Store Keeper", org: "Contractor", roles: ["Food Storekeeper"] },
  { label: "Food safety officer", title: "Food Safety Officer", org: "Contractor", roles: ["Food Safety Officer"] },
  { label: "Nutrition in-charge", title: "KFMC Nutrition In-charge", org: "King Fahad Medical City", roles: ["Food Safety Section"] },
]
const NUT_CHAIN: Step[] = [
  { label: "Evaluated / inspected by", title: "Nutrition Supervisor", org: "Contractor", roles: ["Nutrition Supervisor"] },
  { label: "Evaluated by", title: "Food Safety Specialist", org: "Contractor", roles: ["Food Safety Specialist"] },
  { label: "Review & action", title: "Project Manager / Asst. Project Manager", org: "SMEH", roles: ["Contractor Project Manager", "Asst. Project Manager"] },
  { label: "Approved by", title: "KFMC Food & Nutrition Specialist", org: "King Fahad Medical City", roles: ["Food Safety Section"] },
]
const FN_DEPT: Step = { label: "Approved by", title: "Food & Nutrition Services Department", org: "King Fahad Medical City", roles: ["KFMC Head of F&N Section"] }
const WASTE_CHAIN: Step[] = [
  { label: "Inspected by", title: "Food Safety Specialist", org: "Contractor", roles: ["Food Safety Team", "Food Safety Specialist"] },
  { label: "Noted by", title: "SMEH Management", org: "SMEH", roles: ["Contractor Project Manager"] },
  { label: "Reviewed by", title: "KFMC Food & Nutrition Specialist", org: "King Fahad Medical City", roles: ["Food Safety Section"] },
  FN_DEPT,
]

/* ───────────── Shared field sets ───────────── */
const YN: Column = { key: "done", label: "Done", type: "yesno" }
export const hospitals = ["Main Hospital", "Maternity Hospital", "Children's Hospital", "Rehabilitation Hospital"]
/** Wards per hospital for meal traceability. Maternity is from the client form; the other lists are placeholders until the client sends them. */
export const hospitalWards: Record<string, string[]> = {
  "Main Hospital": ["ER", "ICU", "CCU", "Ward 4A", "Ward 4B", "Ward 5A", "Ward 5B", "Ward 6A"],
  "Maternity Hospital": ["2-4", "3-3", "M-1-H", "2-1", "2-2", "ICU", "2-3", "3-1", "3-4"],
  "Children's Hospital": ["PICU", "NICU", "Ped Ward 1", "Ped Ward 2", "Ped Oncology"],
  "Rehabilitation Hospital": ["Rehab Ward 1", "Rehab Ward 2", "Spinal Unit"],
}
const shifts3 = ["1st", "2nd", "3rd"]
const meals = ["Breakfast", "Lunch", "Dinner", "Iftar", "Sahoor"]
const hk = (key: string, label: string, options?: string[]): HeaderField => ({ key, label, type: options ? "select" : "text", options })
const HOT_COLD = { key: "mode", map: { Hot: { min: 60 }, Cold: { max: 5 } } }

/* ───────────── Housekeeping (Zahran Company / Environmental Services) ───────────── */
const housekeeping: FormTemplate[] = [
  {
    id: "hk-patient-room",
    code: "HK-DC-01",
    title: "Daily Cleaning Checklist · Patient Room & Bathroom",
    titleAr: "قائمة التنظيف اليومي لغرفة المريض ودورة المياه",
    dept: "housekeeping",
    category: "Daily cleaning",
    frequency: "Per shift",
    source: "DAILY CLEANING TERMINAL DISCHARGE patient room CHECKLIST (pg1–3, 2-shift & 3-shift)",
    header: [
      hk("hospital", "Hospital", hospitals),
      hk("floor", "Floor"),
      hk("ward", "Area / Ward"),
      hk("room", "Room #"),
      { key: "date", label: "Date", type: "date" },
      hk("pattern", "Shift schedule", ["3-shift ward", "2-shift ward"]),
      hk("shift", "Shift", shifts3),
      hk("isolation", "Room type", ["Non-isolation", "Isolation"]),
    ],
    sections: [
      {
        title: "Patient room",
        columns: [YN],
        rows: [
          "Prepare the cleaning equipment/solutions — use double bucket and colour-coded mops/cloths",
          "Always perform hand hygiene",
          "Don appropriate PPE",
          "Start from the door; damp dust and disinfect all high-touch surfaces (door handles, knobs, light switches, call box, telephone, window sills & ledges, sink & faucet, soap & paper-towel dispensers, biohazard bin, dry erase marker, over-bed table, chairs, bedside tables, wall-mounted equipment)",
          "Dry mop the floor with easy-trap duster",
        ],
      },
      {
        title: "Patient rest room",
        columns: [YN],
        rows: [
          "Flush the toilet bowl with Sodium Hypochlorite 5.25% — 1:100 dilution (500 ppm = 40 ml + 1 gallon water), 10 minutes contact time",
          "Start with highest surfaces",
          "Clean the shower incl. fixtures and surfaces, sink incl. fixtures, counter area, support bars",
          "Clean the toilet bowl and seat cover LAST",
          "Clean and disinfect the toilet floor",
        ],
      },
      {
        title: "Patient's room floor",
        columns: [YN],
        rows: [
          "Change gloves",
          "Mop floor with hospital-approved disinfectant — never shake mop",
          "Remove PPE and perform hand hygiene",
          "Call medical waste hotline (18617 & 16122) for collection",
          "Thoroughly clean and disinfect all cleaning equipment and keep dry",
        ],
      },
    ],
    limits: ["Sodium Hypochlorite 5.25% at 1:100 (500 ppm), 10 minutes contact time", "Complete the checklist after the completion of cleaning"],
    chain: HK_CHAIN,
    photoRequired: true,
    registerKey: "room",
  },
  {
    id: "hk-ward-hallway",
    code: "HK-DC-02",
    title: "Daily Cleaning Checklist · Ward / Hallway, Nurse Station & Pantry",
    titleAr: "قائمة التنظيف اليومي للجناح والممرات ومحطة التمريض والمطبخ",
    dept: "housekeeping",
    category: "Daily cleaning",
    frequency: "Per shift",
    source: "STANDARD DAILY CLEANING OF WARD HALLWAY NURSE STATION PANTRY (2-shift & 3-shift weekly schedule)",
    header: [hk("hospital", "Hospital", hospitals), hk("floor", "Floor"), hk("ward", "Area / Ward"), { key: "date", label: "Date", type: "date" }, hk("pattern", "Shift schedule", ["3-shift ward", "2-shift ward"]), { ...hk("shift", "Shift", shifts3), optionsBy: { key: "pattern", map: { "3-shift ward": shifts3, "2-shift ward": ["6am–6pm", "6pm–6am"] } } }],
    sections: [
      {
        title: "Nurse station",
        columns: [YN],
        rows: ["Floor is clean, no dust, no visible dirt", "Cabinets are clean, no dust, no visible dirt", "Washing area has soap and paper towels", "Sink and underneath: no leak, rust & blistering of paint", "Wall: no visible dirt", "Normal waste container is available and clean"],
      },
      {
        title: "Pantry",
        columns: [YN],
        rows: ["Floor is clean, no dust, no visible dirt", "Cabinets are clean, no dust, no visible dirt", "Washing area has soap and paper towels", "Sink and underneath: no leak, rust & blistering of paint", "Wall: no visible dirt", "Microwave oven is clean", "Refrigerator is clean", "Normal waste container is available and clean"],
      },
      {
        title: "Waxing & buffing (as scheduled — N/A when not due)",
        columns: [YN],
        rows: ["Waxing ward hallways", "Waxing main hallway", "Waxing elevator side", "Buffing ward hallways", "Buffing main hallway", "Buffing elevator side"],
      },
      {
        title: "Hallway",
        columns: [YN],
        rows: ["Floor", "Windows", "Ceiling", "AC / exhaust frame", "Mops", "Doors and handles", "Edges and corners", "High dusting", "Frames", "Furniture"],
      },
    ],
    chain: HK_CHAIN,
    photoRequired: true,
    registerKey: "ward",
  },
  ...(["Critical", "Non-critical"] as const).map(
    (area): FormTemplate => ({
      id: `hk-terminal-${area === "Critical" ? "critical" : "noncritical"}`,
      code: area === "Critical" ? "HK-TC-01" : "HK-TC-02",
      title: `Discharge (Isolation Room) & Terminal Cleaning · ${area} Areas`,
      titleAr: "قائمة تنظيف غرف العزل عند الخروج والتنظيف النهائي",
      dept: "housekeeping",
      category: "Discharge & terminal",
      frequency: "Per event",
      source: `discharge iso and terminal cleaning checklist ${area === "Critical" ? "critical" : "non critical"}`,
      header: [hk("hospital", "Hospital", hospitals), hk("area", "Area"), hk("room", "Room no."), { key: "date", label: "Date", type: "date" }, hk("isolationSign", "Isolation sign checked", ["Yes", "No"]), hk("reason", "Trigger", ["Discharge", "Transfer", "Terminal cleaning", "Isolation precautions lifted"])],
      sections: [
        {
          title: "Preparation",
          columns: [YN],
          rows: ["PPE worn", "Used double bucket & colour-coded mop", "Removed & disposed all unwanted/unused disposable equipment", "Curtain removed"],
        },
        {
          title: "Bed — top to bottom, head to foot, left to right (bring bed up to highest position)",
          columns: [YN],
          rows: ["Raised mattress and disinfected top, sides & bottom", "Disinfected exposed frame, bed panels", "Headboard: top, front & back disinfected", "Disinfected side rails, undercarriage or lower ledges", "Disinfected all bed controls", "Disinfected the foot-board top, front & back", "Bed moved outside of the room"],
        },
        {
          title: "Room",
          columns: [YN],
          rows: [
            "Furniture and fittings cleaned with disinfectant and moved outside the room",
            "Curtain racks and all high-level ledges cleaned with detergent & disinfected",
            "TV, shelves on high surfaces cleaned",
            "Walls, door, door handles and structural surfaces cleaned with detergent & disinfected",
            "Floor cleaned with detergent & disinfected",
            "Water on the floor suctioned",
            "Waste bags emptied & relined with new plastic waste bag",
            "All cleaning equipment thoroughly cleaned and returned to storage/janitorial room",
            "New curtains hung by laundry department",
            "Furniture & beds moved back into room",
            "PPE removed",
            "Hand washing / hand hygiene done",
          ],
        },
      ],
      chain: [HK_CHAIN[0], HK_CHAIN[1], HK_CHAIN[2], HK_CHAIN[3]],
      photoRequired: true,
      registerKey: "room",
    }),
  ),
  {
    id: "hk-uv-fumigation",
    code: "HK-UV-01",
    title: "UV & Fumigation Machine Checklist",
    titleAr: "قائمة جهاز الأشعة فوق البنفسجية والتبخير",
    dept: "housekeeping",
    category: "UV & fumigation",
    frequency: "Per event",
    source: "UV & Fumigation CHECKLIST",
    header: [hk("hospital", "Hospital", hospitals), hk("location", "Location"), { key: "date", label: "Date", type: "date" }],
    sections: [
      {
        title: "Treatments",
        addRows: "Room #",
        rows: [],
        columns: [
          { key: "machine", label: "Machine", type: "select", options: ["UV", "Fogging"] },
          { key: "start", label: "Start", type: "time" },
          { key: "end", label: "End", type: "time" },
          { key: "duration", label: "Duration (min)", type: "number" },
          { key: "nurse", label: "Counter-checked by nurse (name)", type: "text" },
          { key: "by", label: "Initiated by housekeeping (name / file #)", type: "text" },
        ],
      },
    ],
    // UV / fumigation only by an authorized disinfection technician (brief rule; who is authorized is Pending KFMC).
    chain: [{ ...HK_CHAIN[0], label: "Initiated by", title: "Authorized Disinfection Technician", roles: ["Disinfection Technician"] }, ...HK_CHAIN.slice(1)],
    photoRequired: true,
    registerKey: "location",
  },
]

/* ───────────── Food & Nutrition Services (HACCP / FSMS) ───────────── */
const fh = {
  date: { key: "date", label: "Date", type: "date" } as HeaderField,
  meal: { key: "meal", label: "Meal", type: "select", options: meals } as HeaderField,
  site: { key: "site", label: "Location", type: "select", options: ["Kitchen", "Cafeteria"] } as HeaderField,
  shift: { key: "shift", label: "Shift", type: "select", options: ["1st Shift", "2nd Shift"] } as HeaderField,
}
const kitchenAreas = ["Receiving area", "Vegetable & salad room", "Fish room", "Bakery", "Butcher room", "Formula room", "Hot kitchen", "Tray line area", "Cafeteria serving side", "Pot wash room", "Dishwash room", "Preparation room", "General & daily store"]
const diets = ["Normal diet", "High fiber", "High calorie & protein", "Postpartum", "Restricted salt", "Restricted fat", "Low fat & cholesterol", "Low sodium", "Diabetic + low salt", "Insulin dependent", "Soft", "Soft DM", "Soft CD", "Soft renal", "Pediatric 1–3 years", "Pediatric 7–12 years", "Renal dialysis", "Renal pre-ESRD 9-B", "Puree diet"]
const rating: Column = { key: "", label: "", type: "rating", options: ["1 Excellent", "2 Acceptable", "3 Not acceptable"], flagOn: ["3 Not acceptable"] }
/** Cold rooms as named in KFMC's 2026 PPM Facility Equipment Schedule. Other freezers / chillers to be confirmed by KFMC. */
const stores = ["Cold Room 1 – Water", "Freezer Room 2 – Frozen Items", "Cold Room 3 – Fish", "Cold Room 4 – Vegetable", "Cold Room 5 – Salad", "Cold Room 6 – Fruits", "Cold Room 7 – Dairy Items", "Cold Room 8 – Meat", "Cold Room 9 – Bakery"]
const storeKind = Object.fromEntries(stores.map((x) => [x, x.startsWith("Freezer") ? ["Freezer"] : ["Chiller"]]))

const food: FormTemplate[] = [
  {
    id: "ccp-01", code: "CCP-RF-01", title: "Sanitation of Fruits & Vegetables", dept: "food", category: "CCP records", frequency: "Per meal",
    source: "CCP RF 01 (Sanitations Fruits & Veg)", header: [fh.date, fh.meal, { key: "sanitizer", label: "Sanitizer", type: "text", default: "Chlorine tablet" }],
    sections: [{
      title: "Sanitizing", addRows: "Product", rows: ["Orange", "Apple", "Pears", "Tomato", "Carrots", "Cucumber"],
      columns: [
        { key: "tablets", label: "Tablets", type: "number" },
        { key: "litres", label: "Litres of water", type: "number" },
        { key: "contact", label: "Contact time (min)", type: "number" },
        { key: "ppm", label: "Test strip (ppm)", type: "number", min: 25, unit: "ppm" },
      ],
    }],
    limits: ["Chlorine tablet: 1 tablet in 40 litres of water = 25 ppm", "Test strip: read the colour code per the chlorine ppm instructions"],
    chain: [FOOD_CHAIN[0], { ...FOOD_CHAIN[1], label: "Reviewed by" }, { ...FOOD_CHAIN[2], label: "Noted by" }, FOOD_CHAIN[3]],
  },
  {
    id: "ccp-02", code: "CCP-RF-02", title: "Product Cooking — Final Internal Temperature", dept: "food", category: "CCP records", frequency: "Per meal",
    source: "CCP 02 - product cooking (Kitchen & Cafeteria)", header: [fh.date, fh.meal, fh.site],
    sections: [
      {
        title: "Regular menu", rows: ["Arabic rice", "White rice", "Soup of the day", "Potatoes", "Lamb", "Grilled chicken", "Fish", "Macaroni", "Fried lamb / beef / chicken", "Vegetable"],
        /** Below the limit: return to heat and re-probe (corrective action). */
        recheck: 5,
        columns: [{ key: "temp", label: "Final internal temp", type: "temp", unit: "°C" }],
        rowLimits: { Lamb: { min: 74 }, "Grilled chicken": { min: 74 }, Fish: { min: 66 }, "Fried lamb / beef / chicken": { min: 74 }, "Arabic rice": { min: 60 }, "White rice": { min: 60 }, "Soup of the day": { min: 60 }, Potatoes: { min: 60 }, Macaroni: { min: 60 }, Vegetable: { min: 60 } },
      },
      {
        title: "Diet food", rows: ["Rice", "Chicken", "Fish", "Lamb", "Vegetables", "Jareesh", "Saleeq", "Soup"],
        recheck: 5,
        columns: [{ key: "temp", label: "Final internal temp", type: "temp", unit: "°C" }],
        rowLimits: { Chicken: { min: 74 }, Fish: { min: 66 }, Lamb: { min: 74 }, Rice: { min: 60 }, Vegetables: { min: 60 }, Jareesh: { min: 60 }, Saleeq: { min: 60 }, Soup: { min: 60 } },
      },
    ],
    limits: ["Poultry, stuffed fish, ground beef, minced meat & any meat not specified: 74 °C (165 °F)", "Fish: 66 °C (150 °F)", "Non-meat items are checked against the hot-food limit of 60 °C", "Oven and fryer calibration; meticulous personal hygiene"],
    chain: FOOD_CHAIN,
  },
  {
    id: "ccp-03", code: "CCP-RF-03", title: "Hot / Cold Holding", dept: "food", category: "CCP records", frequency: "Per meal",
    source: "CCP 03 - holding (Kitchen & Cafeteria)", header: [fh.date, fh.meal, fh.site],
    sections: [{
      title: "Holding temperatures", addRows: "Product", rows: ["Pan cake", "French toast", "Shakshuka", "Egg (boiled / fried / omelette)", "Fried lamb / beef / chicken", "Lentil", "Foul"],
      columns: [
        { key: "mode", label: "Hot / Cold", type: "select", options: ["Hot", "Cold"] },
        { key: "temp", label: "Temperature", type: "temp", unit: "°C", limitsBy: HOT_COLD },
      ],
    }],
    limits: ["Hot food above 60 °C (140 °F)", "Cold food 5 °C (41 °F) or below"],
    chain: FOOD_CHAIN,
  },
  {
    id: "ccp-04", code: "CCP-CF-04 A/B", title: "Tray Set-up / Service · Hot & Cold Transportation", dept: "food", category: "CCP records", frequency: "Per meal",
    source: "CCP 04 A and B (incl. Ramadan)", header: [fh.date, fh.meal],
    sections: [{
      title: "Dispatch to wards", addRows: "Delivery area", rows: [],
      columns: [
        { key: "product", label: "Product", type: "text" },
        { key: "mode", label: "Hot / Cold", type: "select", options: ["Hot", "Cold"] },
        { key: "tDispatch", label: "Time at dispatch", type: "time" },
        { key: "temp", label: "Temp at dispatch", type: "temp", unit: "°C", limitsBy: HOT_COLD },
        { key: "tWard", label: "Time at ward", type: "time", within: { from: "tDispatch", minutes: 60 } },
        { key: "tempWard", label: "Temp at ward", type: "temp", unit: "°C", limitsBy: HOT_COLD },
      ],
    }],
    limits: ["Hot food above 60 °C, cold food 5 °C or below", "Deliver food to wards within 1 hour; food must be consumed within the next hour", "Time and temperature checked randomly to verify the process"],
    chain: FOOD_CHAIN,
  },
  {
    id: "oprp-01", code: "OPRP-RF-01", title: "Receiving of Chilled Products", dept: "food", category: "OPRP records", frequency: "Per delivery",
    source: "OPRP RF 01", header: [fh.date, { key: "time", label: "Time", type: "time" }],
    sections: (["Vegetables / fruits", "Meat / chicken", "Frozen items"] as const).map((title) => ({
      title, addRows: "Product / material", rows: [],
      columns: [
        { key: "supplier", label: "Supplier", type: "text" },
        { key: "qty", label: "Qty kg", type: "number" },
        { key: "temp", label: "Received temp", type: "temp", unit: "°C", ...(title === "Frozen items" ? { max: -18 } : { max: 5 }) },
        { key: "prod", label: "Production date", type: "date" },
        { key: "expiry", label: "Expiry", type: "date", future: true },
      ] as Column[],
    })),
    limits: ["Chilled products received at 5 °C or below", "Frozen items received at −18 °C or below (frozen-goods standard)", "Expired products are rejected"],
    chain: STORE_CHAIN,
  },
  {
    id: "oprp-02", code: "OPRP-RF-02", title: "Chilled Products Storage", dept: "food", category: "OPRP records", frequency: "Daily",
    source: "OPRP 02 Chilled Products Storage", header: [{ key: "unit", label: "Refrigerator / freezer no.", type: "select", options: stores }, { key: "kind", label: "Unit type", type: "select", options: ["Chiller", "Freezer"], optionsBy: { key: "unit", map: storeKind } }, fh.date],
    sections: [{
      title: "Readings", rows: ["5:00 AM", "9:00 AM", "1:00 PM", "5:00 PM", "9:00 PM"],
      columns: [{ key: "temp", label: "Temperature", type: "temp", unit: "°C", limitsBy: { key: "kind", map: { Chiller: { max: 5 }, Freezer: { max: -18 } } } }],
    }],
    limits: ["Chiller 5 °C or below; freezer −18 °C or below"],
    chain: FOOD_CHAIN, registerKey: "unit",
  },
  {
    id: "oprp-03", code: "OPRP-RF-03", title: "Cold Meal Portioning", dept: "food", category: "OPRP records", frequency: "Per meal",
    source: "OPRP 03 - COLD MEAL PORTIONING", header: [fh.date, fh.meal],
    sections: [{
      title: "Portioning", addRows: "Product", rows: [],
      columns: [
        { key: "start", label: "Start", type: "time" },
        { key: "end", label: "End", type: "time", within: { from: "start", minutes: 30 } },
        { key: "temp", label: "Temp", type: "temp", unit: "°C", max: 14 },
        { key: "surfaces", label: "Food-contact surfaces sanitized", type: "yesno" },
        { key: "gloves", label: "Gloves & hand sanitizer used", type: "yesno" },
        { key: "hygiene", label: "Personal hygiene maintained", type: "yesno" },
      ],
    }],
    limits: ["Exposure to ambient temperature max 30 minutes", "Product temperature max 14 °C (59 °F)", "Hats / hair nets worn by all employees"],
    chain: FOOD_CHAIN,
  },
  {
    id: "oprp-04", code: "OPRP-RF-04", title: "Product Cooling", dept: "food", category: "OPRP records", frequency: "Per event",
    source: "OPRP 04", header: [fh.date],
    sections: [{
      title: "Cooling", addRows: "Product", rows: [],
      columns: [
        { key: "initial", label: "Initial temp", type: "temp", unit: "°C" },
        { key: "start", label: "Start time at 60 °C", type: "time" },
        { key: "temp", label: "Temp after 2 hours", type: "temp", unit: "°C", max: 10 },
        { key: "end", label: "Time", type: "time", within: { from: "start", minutes: 120 } },
      ],
    }],
    limits: ["Cool from 60 °C to 10 °C within two hours"],
    chain: FOOD_CHAIN,
  },
  {
    id: "oprp-05", code: "OPRP-RF-05", title: "Shelf Life Control", dept: "food", category: "OPRP records", frequency: "Daily",
    source: "OPRP 05 - shelf life control", header: [fh.date],
    sections: [{
      title: "Products", addRows: "Product", rows: ["Sponges", "Cakes", "Jelly", "Mahalabia", "Cream caramel", "Cookies", "Dream whip", "Sweet fruits", "Custard"],
      columns: [
        { key: "location", label: "Food store / fridge no.", type: "text" },
        { key: "kind", label: "P / B", type: "select", options: ["P · Purchased ready-to-eat", "B · Prepared in bulk"] },
        { key: "expiry", label: "Expiry date", type: "date", future: true },
        { key: "undated", label: "Un-dated", type: "yesno", flagOn: ["Yes"] },
      ],
    }],
    chain: [FOOD_CHAIN[0], FOOD_CHAIN[1], FOOD_CHAIN[2], { label: "Approved by", title: "Food Production Section", org: "King Fahad Medical City", roles: ["Food Safety Section"] }],
  },
  {
    id: "oprp-06", code: "OPRP-RF-06", title: "Dish Washing Machine", dept: "food", category: "OPRP records", frequency: "Daily",
    source: "OPRP 06", header: [fh.date],
    sections: [{
      title: "Readings", rows: ["5:00 AM", "9:00 AM", "1:00 PM", "5:00 PM", "9:00 PM"], recheck: 15,
      columns: [
        { key: "t1", label: "Temp 1 · Pre-wash", type: "temp", unit: "°C", min: 40, max: 50 },
        { key: "t2", label: "Temp 2 · Power wash 1", type: "temp", unit: "°C", min: 60, max: 65 },
        { key: "t3", label: "Temp 3 · Power wash 2", type: "temp", unit: "°C", min: 60, max: 65 },
        { key: "t4", label: "Temp 4 · Power rinse", type: "temp", unit: "°C", min: 60, max: 70 },
        { key: "t5", label: "Temp 5 · Final rinse", type: "temp", unit: "°C", min: 82, max: 85 },
        { key: "t6", label: "Temp 6 · Drying", type: "temp", unit: "°C", min: 65, max: 75 },
        { key: "checkedBy", label: "Checked by", type: "text" },
      ],
    }],
    limits: ["Pre-wash 40–50 °C · power wash 1 & 2 60–65 °C · power rinse 60–70 °C · final rinse 82–85 °C (critical: never below 82 °C) · drying 65–75 °C", "An out-of-range reading is re-checked after 15 minutes; if still out, it is flagged for inspection"],
    chain: [{ label: "Checked by", title: "Maintenance Technician", org: "Contractor", roles: ["Maintenance Technician"] }, ...FOOD_CHAIN.slice(1)],
  },
  {
    id: "fryer-temp", code: "ID-FMSM FRYER-TEMP", title: "Fryer Temperature", dept: "food", category: "Equipment", frequency: "Daily",
    source: "FRYER TEMPERATURE", header: [{ key: "fryer", label: "Fryer", type: "text" }, fh.site, fh.date],
    sections: [{ title: "Readings", rows: ["Reading 1", "Reading 2"], columns: [{ key: "time", label: "Time", type: "time" }, { key: "temp", label: "Temp", type: "temp", unit: "°C" }] }],
    chain: FOOD_CHAIN, registerKey: "fryer",
  },
  {
    id: "oil-quality", code: "OIL-QUALITY", title: "Oil Quality", dept: "food", category: "Equipment", frequency: "Daily",
    source: "OIL QUALITY FORM", header: [{ key: "fryer", label: "Fryer", type: "text" }, fh.site, fh.date],
    sections: [{
      title: "Readings", rows: ["Reading 1", "Reading 2"],
      columns: [
        { key: "time", label: "Time", type: "time" },
        { key: "temp", label: "Temp", type: "temp", unit: "°C" },
        { key: "eval", label: "Evaluation", type: "select", options: ["Green", "Yellow", "Red"], flagOn: ["Yellow", "Red"] },
      ],
    }],
    limits: ["Green: good oil quality", "Yellow: medium quality — exclude", "Red: bad quality — exclude"],
    chain: FOOD_CHAIN, registerKey: "fryer",
  },
  {
    id: "room-temp", code: "KFMC-FSMS-PRP:ATT:04", title: "Daily Room Temperature Monitoring", dept: "food", category: "Monitoring", frequency: "Daily",
    source: "Room temperature monitoring", header: [{ key: "room", label: "Room / location", type: "select", options: ["Plastic store / formula", "Dry store", "General store", "Daily store", "Bakery"] }, fh.date],
    sections: [{ title: "Readings", rows: ["5:00 AM", "1:00 PM", "9:00 PM"], recheck: 15, columns: [{ key: "temp", label: "Temp", type: "temp", unit: "°C", max: 24.5 }, { key: "humidity", label: "Humidity", type: "number", unit: "%" }] }],
    limits: ["Room temperature 24.5 °C or below", "An out-of-range reading is re-checked after 15 minutes, with the corrective action recorded"],
    chain: [{ label: "Checked by", title: "Food Safety Specialist", org: "Contractor", roles: ["Food Safety Specialist", "Food Safety Team"] }, { label: "Reviewed by", title: "Management of Contractor", org: "SMEH", roles: ["Contractor Project Manager"] }, FOOD_CHAIN[3]],
    registerKey: "room",
  },
  {
    id: "water", code: "KFMC-FSMS-PRP:ATT:02", title: "Daily Water Physical Inspection", dept: "food", category: "Monitoring", frequency: "Daily",
    source: "DAILY WATER PHYSICAL INSPECTION CHECKLIST", header: [fh.date],
    sections: [{ title: "Criteria", rows: ["Colour — colourless", "Smell — odourless", "Taste", "Visibility — clear, no cloudiness"], columns: [{ key: "ok", label: "Meets criteria", type: "yesno" }] }],
    chain: FOOD_CHAIN,
  },
  {
    id: "hand-washing", code: "KFMC-FSMS-PRP:ATT:03-B", title: "Inspection of Hand Washing Stations", dept: "food", category: "Hygiene", frequency: "Per shift",
    source: "Hand washing", header: [fh.date, fh.shift],
    sections: [{
      title: "Stations", rows: ["01 Receiving area", "02 Vegetable & salad room", "03 Fish room", "04 Bakery", "05 Butcher room", "06 Formula room", "07 Tray line area", "08 Cafeteria – serving side", "09 Cafeteria – dining area (male)", "10 Cafeteria – dining area (female)"],
      columns: [{ key: "water", label: "Hot & cold water", type: "yesno" }, { key: "soap", label: "Soap / disinfectant", type: "yesno" }, { key: "dryer", label: "Hand dryer", type: "yesno" }],
    }],
    chain: FOOD_CHAIN,
  },
  {
    id: "hygiene", code: "KFMC-PRP-APT:03-01", title: "Personal Hygiene Checklist", dept: "food", category: "Hygiene", frequency: "Daily",
    source: "PERSONAL HYGIENE CHECKLIST", header: [fh.date, { key: "area", label: "Area", type: "text" }],
    sections: [{
      title: "Staff", addRows: "Name / ID · job title", rows: [],
      note: "Health status checks, as on the paper form.",
      columns: ["Proper uniform / shoes", "PPE", "Trimmed hair / shaved", "Nails & jewellery", "No gum, drinking & eating", "No cuts, boils or abscess"].map((label, i) => ({ key: `h${i + 1}`, label, type: "yesno" as const })),
    }],
    chain: WASTE_CHAIN,
  },
  {
    id: "pest", code: "PEST-CONTROL", title: "Pest Control Prevention Sheet", dept: "food", category: "Hygiene", frequency: "Per event",
    source: "PEST CONTROL PREVENTION SHEET", header: [{ key: "date", label: "Date of visit", type: "date" }, { key: "contractor", label: "Pest control contractor", type: "text" }],
    sections: [{
      title: "Installed areas", addRows: "Area",
      rows: ["Receiving area", "Lockers room", "General store room", "Salad room", "Vegetable room", "Butcher room", "Fish room", "Bakery room", "In-patient formula room", "Preparation room", "Daily store room", "Hot kitchen", "Tray line", "Male staff dining area", "Cafeteria", "Pot wash room", "Dishwashing room"],
      columns: [
        { key: "method", label: "Treatment", type: "multi", options: ["Fly killers", "Rat glue traps", "Sprayed", "Baits"] },
        { key: "product", label: "Products used", type: "text" },
        { key: "sighted", label: "Pest sighted?", type: "yesno", flagOn: ["Yes"] },
        { key: "types", label: "Types & number", type: "text" },
        { key: "dosage", label: "Dosage range", type: "text" },
        { key: "targeted", label: "Targeted areas", type: "text" },
        { key: "remarks", label: "Remarks", type: "text" },
      ],
    }],
    chain: [
      { label: "Treated by", title: "Pest Control Contractor", org: "Pest control company", roles: ["Pest Control Contractor"] },
      { label: "Checked by", title: "Food Safety Officer", org: "Contractor", roles: ["Food Safety Officer"] },
      { label: "Reviewed by", title: "Project Manager", org: "SMEH", roles: ["Contractor Project Manager"] },
      { label: "Approved by", title: "KFMC Dietician Specialist", org: "King Fahad Medical City", roles: ["Food Safety Section"] },
    ],
  },
  {
    id: "cleaning-schedule", code: "KFMC-FSMS-PRP:ATT:03", title: "Cleaning Checklist and Schedule", dept: "food", category: "Cleaning", frequency: "Daily",
    source: "Cleaning Checklist and Schedule", header: [{ key: "area", label: "Area", type: "select", options: kitchenAreas }, fh.date],
    sections: [{ title: "Items", rows: ["Wash basin #01", "Sink #02", "Table #03", "Table #04", "Air shower machine #05", "Floor", "Wall", "Ceiling & vents"], columns: [{ key: "done", label: "Cleaned", type: "yesno" }] }],
    limits: ["Item list taken from the Receiving Area sheet — the only sheet in the scan. The other areas' sheets have been requested from KFMC."],
    chain: CLEAN_CHAIN, registerKey: "area",
  },
  {
    id: "atp", code: "KFMC-FSMS-PRP:ATT:05A", title: "Cleaning Verification Log (ATP)", dept: "food", category: "Cleaning", frequency: "Daily",
    source: "Cleaning Verification Log", header: [fh.date],
    sections: [{
      title: "ATP monitoring", addRows: "Area", rows: [],
      columns: [{ key: "rlu", label: "ATP result (RLU)", type: "number" }, { key: "status", label: "Status", type: "select", options: ["Pass", "Fail"], flagOn: ["Fail"] }],
    }],
    chain: FOOD_CHAIN,
  },
  {
    id: "daily-inspection", code: "F&N-DIS", title: "Daily Inspection Summary Report", titleAr: "تقرير ملخص التفتيش اليومي", dept: "food", category: "Inspection", frequency: "Per shift",
    source: "DAILY INSPECTION SUMMARY REPORT (Arabic)", header: [{ key: "date", label: "Date covered", type: "date" }, { key: "shift", label: "Shift", type: "text" }, { key: "type", label: "Type of inspection", type: "select", options: ["Routine", "Daily inspection", "Follow-up"] }, { key: "overall", label: "Departmental review", type: "select", options: ["Excellent", "Good", "Fair", "Poor"] }],
    sections: [{
      title: "Areas", rows: ["Fish room", "Bakery", "Butcher", "Salad room", "Vegetables room", "Formula room (enteral / tube feeding)", "Hot kitchen area", "Tray line set-up", "Cafeteria counter", "Stores", "Chillers and freezers", "Pot wash room", "Receiving area", "Cart wash room", "Dishwash room", "Preparation room", "General & daily store", "Others"],
      columns: [{ key: "rating", label: "Rating", type: "sumna" }, { key: "problem", label: "Problems / deficiency", type: "text" }],
    }],
    limits: ["S = Satisfactory · U = Unsatisfactory · M = Under maintenance / renovation · N/A = Not applicable / temporarily closed"],
    chain: [FOOD_CHAIN[0], FOOD_CHAIN[3]],
  },
  {
    id: "thermo-cal", code: "KFMC-FSMS-PRP:ATT:06", title: "Thermometer Calibration Record", dept: "food", category: "Equipment", frequency: "Monthly",
    source: "Thermometer Calibration Record", header: [fh.date],
    sections: [{
      title: "Thermometers", rows: ["Thermometer #01", "Thermometer #02", "Thermometer #03", "Thermometer #04", "Thermometer #05", "Thermometer #06", "Laser #01", "Laser #02", "Laser #03"],
      columns: [{ key: "location", label: "Location", type: "text" }, { key: "ice", label: "Iced water", type: "temp", unit: "°C", min: -1, max: 1, tbc: true }, { key: "boil", label: "Boiling water", type: "temp", unit: "°C", min: 99, max: 101, tbc: true }],
    }],
    limits: ["Reference points 0 °C (iced water) and 100 °C (boiling water)", "Limits −1 to 1 °C (iced) and 99 to 101 °C (boiling): to be confirmed by KFMC — standard values, not printed on KFMC's form"],
    chain: [{ label: "Calibrated by", title: "Diet Technician", org: "Contractor", roles: ["Diet Technician"] }, ...FOOD_CHAIN.slice(1)],
  },
  {
    id: "thermo-ack", code: "KFMC-FSMS-PRP:ATT:06A", title: "Thermometer Acknowledgement", dept: "food", category: "Equipment", frequency: "Per event",
    source: "Thermometer Acknowledgement Form", header: [fh.date],
    sections: [{ title: "Issued thermometers", rows: Array.from({ length: 16 }, (_, i) => `Thermometer ${String(i + 1).padStart(2, "0")}`), columns: [{ key: "person", label: "Responsible person", type: "text" }, { key: "received", label: "Date received", type: "date" }, { key: "signature", label: "Signature on receipt", type: "text" }] }],
    limits: ["No approval chain: each responsible person signs on receipt of their thermometer"],
    chain: [{ label: "Issued by", title: "Food Safety Specialist", org: "Contractor", roles: ["Food Safety Specialist", "Food Safety Team"] }],
  },
  {
    id: "ppm", code: "KFMC-FSMS-PRP:ATT:02", title: "PPM Facility Equipment Schedule 2026", dept: "food", category: "Equipment", frequency: "Monthly",
    source: "PPM Facility Equipment Schedule (rev. 26 Aug 2026)", header: [{ key: "month", label: "Month", type: "text" }, { key: "area", label: "Area", type: "select", options: ppmAreas.map((a) => `${a.code} · ${a.name}`), default: `${ppmAreas[0].code} · ${ppmAreas[0].name}` }],
    sections: [{
      title: "Equipment", addRows: "Equipment",
      rows: [], rowsBy: { key: "area", map: Object.fromEntries(ppmAreas.map((a) => [`${a.code} · ${a.name}`, a.equipment])) },
      columns: [{ key: "week", label: "Planned", type: "select", options: ["1st week", "2nd week", "3rd week", "4th week"], default: "1st week" }, { key: "done", label: "PPM done", type: "yesno" }, { key: "doneOn", label: "Date done", type: "date" }],
    }],
    limits: ["Every item is planned for the 1st week of each month (2026 plan)"],
    chain: [{ label: "Reviewed by", title: "Management of Contractor", org: "SMEH", roles: ["Contractor Project Manager"] }, FN_DEPT],
    registerKey: "area",
  },
  {
    id: "dry-qty", code: "F&N-DRY-QC", title: "Dry Items Quantity Control", dept: "food", category: "Stores", frequency: "Per delivery",
    source: "DRY ITEMS QUANTITY CONTROL", header: [{ key: "date", label: "Pre-receiving date", type: "date" }, { key: "after", label: "Following receiving date", type: "date" }],
    sections: [{
      title: "Products",
      rows: ["Alshalan rice", "Jasmine rice", "Misry rice", "Adas", "Jam strawberry", "Jam apricot", "Honey", "Oil", "Oiltin Alarabi", "Macarona big", "Macarona small", "Sugar portion", "Sugar", "Foul magrosh", "Foul medames", "Garlic powder", "Biryani masala", "Black pepper", "White pepper", "Turmeric powder", "Custard powder", "Cumin powder", "Arabic spices", "Curry powder", "Coriander powder", "Tahina 3 kg", "Milk powder", "Patent flour", "Corn flour", "Tomato paste Saudi", "Dates", "White oats", "Ketchup", "Ketchup portion", "Tuna", "Salt", "Nescafe", "Tea Rabia", "Jelly", "Vermicelli", "Spaghetti", "Chick peas", "Cream caramel", "Olive oil portion", "Mayonnaise portion", "Green olives", "Black olives", "Pancake syrup", "Macaroni Farasat", "Corn flakes", "Mayonnaise"],
      columns: [{ key: "pre", label: "Quantity", type: "number" }, { key: "received", label: "Following receiving", type: "number" }, { key: "stock", label: "Stock (qty)", type: "number" }],
    }],
    chain: STORE_CHAIN,
  },
  {
    id: "dry-receiving", code: "F&N-DRY-RC", title: "Receiving Control Report · Dry Items", dept: "food", category: "Stores", frequency: "Per delivery",
    source: "Receiving Control Report (Dry Items)", header: [fh.date],
    sections: [{ title: "Received", addRows: "Product name", rows: [], columns: [{ key: "maker", label: "Manufacturer", type: "text" }, { key: "qty", label: "Qty", type: "number" }, { key: "prod", label: "Production date", type: "date" }, { key: "expiry", label: "Expiry date", type: "date", future: true }] }],
    chain: STORE_CHAIN,
  },
  {
    id: "food-eval", code: "F&N-FEF", title: "Food Evaluation Form", dept: "food", category: "Patient meals", frequency: "Per meal",
    source: "Food Evaluation Form", header: [fh.date, fh.meal],
    sections: [{
      title: "Diets", rows: diets,
      columns: [{ key: "items", label: "Items", type: "text" }, ...["Appearance", "Tenderness", "Taste", "Maturity"].map((label) => ({ ...rating, key: label.toLowerCase(), label }))],
    }],
    limits: ["1 Excellent · 2 Acceptable · 3 Not acceptable", "Food safety specialist is responsible for maturity; other points are the nutrition supervisor's responsibility"],
    chain: NUT_CHAIN,
  },
  {
    id: "traceability", code: "F&N-MT", title: "Meal Traceability · Diet List Summary", dept: "food", category: "Patient meals", frequency: "Per meal",
    source: "Meal Traceability (Maternity Hospital 1–3 of 3)", header: [fh.date, { key: "hospital", label: "Hospital", type: "select", options: hospitals }, fh.meal],
    sections: [
      {
        title: "Trays per ward",
        rows: ["Normal", "Low fat / low chol", "High fiber", "Low fiber", "Low sodium", "Restricted sodium", "DM", "Renal", "Renal ESRD 9-B", "Renal dialysis", "Insulin dependent", "Restricted fat", "Soft", "Soft DM", "Soft renal", "Soft cardiac", "High cal / high pro", "Liquid", "Postpartum", "Puree", "Lactose free", "Gluten free", "High fat diet", "Tube feeding", "Hepatic (low sodium, low salt, high protein)", "Iodine free", "Iodine free DM", "Low potassium", "Low protein", "Low copper", "Low iron", "Low carbohydrate", "Ketogenic", "G6PD", "GE rate", "Ped 6–12 months", "Ped 1–3 yrs", "Ped 4–6 yrs", "Ped 7–12 yrs"],
        columns: [],
        columnsBy: { key: "hospital", map: Object.fromEntries(hospitals.map((h) => [h, hospitalWards[h].map((w) => ({ key: `w${w}`, label: w, type: "number" as const }))])) },
      },
      {
        title: "Ward sign-off",
        rows: [], rowsBy: { key: "hospital", map: hospitalWards },
        columns: [{ key: "signature", label: "Signature", type: "text" }, { key: "contact", label: "Contact person", type: "text" }, { key: "ext", label: "Extension", type: "text" }, { key: "pager", label: "Pager no.", type: "text" }],
      },
    ],
    chain: [
      { label: "Noted by", title: "Food Safety Specialist", org: "Contractor", roles: ["Food Safety Specialist"] },
      { label: "Reviewed by", title: "KFMC Food & Nutrition Specialist", org: "King Fahad Medical City", roles: ["Food Safety Section"] },
      { label: "Approved by", title: "Nutrition Supervisor", org: "King Fahad Medical City", roles: ["Nutrition Supervisor"] },
    ],
  },
  {
    id: "patient-meal", code: "F&N-PMI", title: "Patient Meals Daily Inspection Report", dept: "food", category: "Patient meals", frequency: "Daily",
    source: "Patients Meal Daily Inspection Report (Oct 2026)", header: [{ key: "ward", label: "Ward", type: "text" }, fh.date, { key: "type", label: "Type of inspection", type: "select", options: ["Routine", "Follow up"] }, { key: "compliant", label: "Compliant", type: "select", options: ["Yes", "No"] }],
    sections: [{
      title: "Patients visited", addRows: "Room / bed",
      rows: [],
      columns: [
        { key: "mrn", label: "MRN", type: "text" },
        { key: "diet", label: "Diet type", type: "text" },
        { key: "iso", label: "ISO / non-ISO", type: "select", options: ["Non-ISO", "ISO"] },
        { key: "meal", label: "Meal OK (temp & quality)", type: "yesno" },
        { key: "snack", label: "Snack OK", type: "yesno" },
        { key: "comment", label: "Patient's comments", type: "text" },
      ],
    }],
    limits: ["Patients should be asked about meal temperature and quality"],
    chain: [
      { label: "Inspected by", title: "Inspector (Nutrition Supervisor)", org: "Contractor", roles: ["Nutrition Supervisor"] },
      { label: "Review & action", title: "Asst. Project Manager", org: "SMEH", roles: ["Asst. Project Manager"] },
      { label: "Remarks by", title: "KFMC Food & Nutrition Specialist", org: "King Fahad Medical City", roles: ["Food Safety Section"] },
      { label: "Approved by", title: "Head of Section", org: "King Fahad Medical City", roles: ["KFMC Head of F&N Section"] },
    ],
    registerKey: "ward",
  },
  {
    id: "selective-menu", code: "F&N-SMR", title: "Reasons of Not Distributing the Selective Menu", titleAr: "سبب عدم توزيع قائمة الطعام للمريض", dept: "food", category: "Patient meals", frequency: "Daily",
    source: "Reasons of not distributing the selective menu", header: [{ key: "hospital", label: "Hospital", type: "select", options: hospitals }, { key: "ward", label: "Ward", type: "text" }, fh.date],
    sections: [{
      title: "Patients", addRows: "Room & bed no.", rows: [],
      columns: [{ key: "patient", label: "Patient name", type: "text" }, { key: "file", label: "File no.", type: "text" }, { key: "reason", label: "Reason", type: "select", options: ["Sleep", "Not available", "Discharge", "NPO", "Anything (no preference)", "Others"] }, { key: "notes", label: "Notes", type: "text" }],
    }],
    limits: ["Food server informs all patients and companions whose choices were not taken at menu distribution times"],
    chain: [{ label: "Food server", title: "Food Server", org: "Contractor", roles: ["Nutrition Supervisor"] }, { label: "Nut. supervisor action", title: "Nutrition Supervisor", org: "Contractor", roles: ["Nutrition Supervisor"] }, { label: "Asst. PM review", title: "Asst. Project Manager", org: "SMEH", roles: ["Asst. Project Manager"] }],
  },
  {
    id: "tray-trolley", code: "F&N-TTT", title: "Tray and Trolley Tracking Report", dept: "food", category: "Patient meals", frequency: "Per meal",
    source: "Tray and Trolley Tracking Form (Sep 2026)", header: [fh.date, { key: "ward", label: "Ward", type: "text" }, fh.meal],
    sections: [
      {
        title: "Trolley run", rows: ["Trolley"],
        columns: [
          { key: "loaded", label: "Loaded trays", type: "number" },
          { key: "depart", label: "Departure", type: "time" },
          { key: "porter", label: "Porter (sign & ID no.)", type: "text" },
          { key: "arrive", label: "Arrival in ward", type: "time" },
          { key: "start", label: "Start distribution", type: "time" },
          { key: "finish", label: "Finish distribution", type: "time" },
          { key: "distributed", label: "Distributed", type: "number" },
          { key: "isolation", label: "Isolation trays", type: "number" },
          { key: "nurseAck", label: "Isolation trays received by nurse", type: "text" },
          { key: "collected", label: "Collected trays", type: "number" },
          { key: "collector", label: "Collected by (ID no.)", type: "text" },
        ],
      },
      {
        title: "Trays not distributed", addRows: "Room no.", rows: [],
        columns: [{ key: "mrn", label: "MRN", type: "text" }, { key: "diet", label: "Diet", type: "text" }, { key: "trays", label: "Trays", type: "number" }, { key: "reason", label: "Reason", type: "select", options: ["OOP · Out on pass", "CD · Change diet", "SL · Sleeping", "NR · Not in the room", "DC · Discharged", "DF · Dislike food", "O · Others"] }],
        note: "Per CPP Patient Meal Distribution 5.1.16, the nurse draws trays from the hot and cold waiting trolley when not consumed.",
      },
      {
        title: "Second collection · uncollected trays", addRows: "Room no.", rows: [],
        columns: [{ key: "trays", label: "Trays collected", type: "number" }, { key: "time", label: "Time", type: "time" }, { key: "collector", label: "Collected by (name / ID)", type: "text" }, { key: "nurse", label: "Acknowledged by nurse", type: "text" }],
      },
    ],
    chain: [{ label: "Checked by", title: "Nutrition Supervisor", org: "Contractor", roles: ["Nutrition Supervisor"] }, { label: "Reviewed by", title: "Management", org: "SMEH", roles: ["Contractor Project Manager"] }],
    registerKey: "ward",
  },
  {
    id: "ward-inspection", code: "F&N-WIC-2025", title: "Ward Inspection Checklist", dept: "food", category: "Patient meals", frequency: "Daily",
    source: "Ward Inspection Checklist 2025", header: [{ key: "ward", label: "Area of inspection", type: "text" }, fh.date, { key: "time", label: "Time", type: "time" }],
    sections: [{
      title: "Checklist points",
      rows: [
        "Waste and unwanted items removed from the pantry?",
        "Cabinet in the pantry has nutrition formula?",
        "All compartments of the cabinet clean from food waste?",
        "Floor and table of the pantry properly cleaned?",
        "Microwave / hot & cold waiting trolley / fridge properly cleaned?",
        "Hot and cold waiting trolley in condition? (N/A if not provided)",
        "Fridge has food items not belonging to patients?",
        "Fridge has items without patient information / date of storing?",
        "Food in the fridge has spoiled items?",
        "Moving trolley observed with patient meals undistributed?",
        "Hot and cold moving trolley parked in designated area?",
        "Used patient trays observed uncollected?",
        "Any pest observed in the pantry / patient room?",
        "Fridge temperature regularly recorded?",
        "Food waste from patient trays observed in the ward garbage?",
      ],
      inverted: [
        "Fridge has food items not belonging to patients?",
        "Fridge has items without patient information / date of storing?",
        "Food in the fridge has spoiled items?",
        "Moving trolley observed with patient meals undistributed?",
        "Used patient trays observed uncollected?",
        "Any pest observed in the pantry / patient room?",
        "Food waste from patient trays observed in the ward garbage?",
      ],
      columns: [{ key: "answer", label: "Yes / No", type: "yesno" }, { key: "obs", label: "Observation", type: "text" }],
    }],
    chain: [{ label: "Inspector", title: "Nutrition Supervisor", org: "Contractor", roles: ["Nutrition Supervisor"] }, { label: "Reviewed by", title: "Asst. Project Manager", org: "SMEH", roles: ["Asst. Project Manager"] }, { label: "Verified by", title: "KFMC Food & Nutrition Specialist", org: "King Fahad Medical City", roles: ["Food Safety Section"] }],
    registerKey: "ward",
  },
  {
    id: "food-waste", code: "F&N-FW", title: "Food Waste Daily Weighing Record", titleAr: "سجل الوزن اليومي لبقايا الطعام", dept: "food", category: "Monitoring", frequency: "Daily",
    source: "Food Waste (Aug 2026)", header: [fh.date],
    sections: [{
      title: "Weighing", rows: ["Food waste"],
      columns: [{ key: "total", label: "Total weight (kg)", type: "number" }, { key: "unused", label: "Unused (kg)", type: "number" }, { key: "input", label: "Into the machine (kg)", type: "number" }, { key: "compost", label: "Compost output (kg)", type: "number" }],
    }],
    limits: ["Changes in the percentage of food waste are attributed to separation of food from other materials — record remarks"],
    chain: WASTE_CHAIN,
  },
]

/* ───────────── Food v2: one owner per form and the three chains (section 1–2) ───────────── */
const KFMC = "King Fahad Medical City"
const step = (label: string, title: string, org: string, roles: string[]): Step => ({ label, title, org, roles })
export const chainA = (owners: string[], fillLabel = "Inspected by"): Step[] => [
  step(fillLabel, owners.join(" / "), "Contractor", owners),
  step("Noted by", "Food Safety Specialist", "Contractor", [F.fss]),
  step("Reviewed by", "Contractor Project Manager", "SMEH", [F.pm]),
  step("Approved by", "KFMC Food Safety Section", KFMC, [F.section]),
]
export const chainB = (): Step[] => [
  step("Store keeper", "Food Storekeeper", "Contractor", [F.store]),
  step("Noted by", fsoRole() === F.fss ? "Food Safety Specialist" : "Food Safety Officer", "Contractor", [fsoRole()]),
  step("Approved by", "KFMC Nutrition In-charge (Food Safety Section)", KFMC, [F.section]),
]
export const chainC = (owner: string, fillLabel = "Inspected by"): Step[] => [
  step(fillLabel, owner, "Contractor", [owner]),
  step("Noted by", "Asst. Project Manager", "SMEH", [F.apm]),
  step("Reviewed by", "KFMC F&N Specialist (Clinical Dietitian)", KFMC, [F.dietitian]),
  step("Approved by", "KFMC Head of F&N Section", KFMC, [F.head]),
]
const MEALS3: DueSlot[] = [{ time: "07:00", label: "Breakfast", header: { meal: "Breakfast" } }, { time: "12:00", label: "Lunch", header: { meal: "Lunch" } }, { time: "18:00", label: "Dinner", header: { meal: "Dinner" } }]
const bySite = (slots: DueSlot[]): DueSlot[] => ["Kitchen", "Cafeteria"].flatMap((site) => slots.map((x) => ({ ...x, label: `${x.label ? `${x.label} · ` : ""}${site}`, header: { ...(x.header || {}), site } })))
const rounds = (times: string[]): DueSlot[] => times.map((time) => ({ time, label: `${time} round` }))
type Own = Pick<FormTemplate, "chain" | "chainKind" | "coOwners" | "siteOwners" | "slots" | "pendingOwner"> & { frequency?: FormTemplate["frequency"] }
/** Section 2 of the v2 brief. Built at load time so the two KFMC flags take effect. */
function ownership(): Record<string, Own> {
  const cafe = cafeteriaOwner()
  const site = { key: "site", map: { Kitchen: [F.chef], Cafeteria: [cafe] } }
  const chefOrCafe = [...new Set([F.chef, cafe])]
  const A = (o: string[], extra: Partial<Own> = {}, label?: string): Own => ({ chain: chainA(o, label), chainKind: "A", ...extra })
  const C = (o: string, extra: Partial<Own> = {}, label?: string): Own => ({ chain: chainC(o, label), chainKind: "C", ...extra })
  return {
    // 2.1 / 2.2 Head Chef and Cafeteria Supervisor — production records
    "ccp-02": A(chefOrCafe, { siteOwners: site, slots: bySite(MEALS3) }),
    "ccp-03": A(chefOrCafe, { siteOwners: site, slots: bySite(MEALS3) }),
    "oprp-05": A([F.chef], { slots: [{ time: "10:00" }] }),
    "fryer-temp": A(chefOrCafe, { siteOwners: site, slots: bySite([{ time: "10:00" }]) }),
    "oil-quality": A(chefOrCafe, { siteOwners: site, slots: bySite([{ time: "10:30" }]) }),
    "staff-meals": A([cafe], { slots: MEALS3 }, "Counted by"),
    // 2.3 Food Safety Team — monitoring records
    "ccp-01": A([F.fsTeam], { slots: MEALS3 }),
    "ccp-04": A([F.fsTeam], { coOwners: [F.dietTech, F.server], slots: MEALS3 }),
    "oprp-02": A([F.fsTeam], { slots: rounds(["05:00", "09:00", "13:00", "17:00", "21:00"]) }),
    "oprp-03": A([F.fsTeam], { slots: MEALS3 }),
    "oprp-04": A([F.fsTeam], { frequency: "Per event", slots: [] }),
    "oprp-06": A([F.fsTeam], { slots: rounds(["05:00", "09:00", "13:00", "17:00", "21:00"]) }),
    "room-temp": A([F.fsTeam], { slots: rounds(["05:00", "13:00", "21:00"]) }, "Checked by"),
    "hand-washing": A([F.fsTeam], { slots: [{ time: "07:00", label: "1st Shift", header: { shift: "1st Shift" } }, { time: "15:00", label: "2nd Shift", header: { shift: "2nd Shift" } }] }),
    water: A([F.fsTeam], { slots: [{ time: "08:00" }] }),
    atp: A([F.fsTeam], { frequency: "Weekly", slots: [{ time: "10:00", label: "Weekly ATP", weekday: 0 }] }),
    "cleaning-schedule": A([F.fsTeam], { slots: [{ time: "16:00" }] }, "Verified by"),
    "daily-inspection": A([F.fsTeam], { pendingOwner: true }),
    // 2.4 Food Safety Specialist — people and equipment control
    hygiene: { chainKind: "Special", chain: [step("Checked by", "Food Safety Specialist", "Contractor", [F.fss]), step("Noted by", "Diet Technician", "Contractor", [F.dietTech]), step("Reviewed by", "Contractor Project Manager", "SMEH", [F.pm]), step("Approved by", "KFMC Food Safety Section", KFMC, [F.section])], slots: [{ time: "08:00" }] },
    "thermo-cal": A([F.dietTech], { slots: [{ time: "09:00", label: "Monthly calibration", monthDays: 7 }] }, "Calibrated by"),
    "thermo-ack": { chainKind: "Special", chain: [step("Issued by", "Diet Technician", "Contractor", [F.dietTech]), step("Acknowledged by", "Thermometer holder", "Contractor", [F.fsTeam, F.chef, cafe, F.nutsup, F.store, F.server].filter((x, i, a) => a.indexOf(x) === i))], slots: [] },
    pest: { chainKind: "Special", chain: [step("Visit logged by", "Pest Control Contractor", "Contractor", [F.pest]), step("Inspected by", fsoRole() === F.fss ? "Food Safety Specialist" : "Food Safety Officer", "Contractor", [fsoRole()]), step("Reviewed by", "Contractor Project Manager", "SMEH", [F.pm]), step("Approved by", "KFMC Clinical Dietitian", KFMC, [F.dietitian])], slots: [] },
    ppm: { chainKind: "Special", chain: [step("Completed by", "Maintenance Technician", "Contractor", [F.maint]), step("Verified by", "Food Safety Specialist", "Contractor", [F.fss]), step("Reviewed by", "Contractor Project Manager", "SMEH", [F.pm]), step("Approved by", "KFMC Food Safety Section", KFMC, [F.section])], slots: [{ time: "09:00", label: "Monthly PPM", monthDays: 7 }] },
    // 2.5 Food Storekeeper — Chain B
    "oprp-01": { chain: chainB(), chainKind: "B", slots: [] },
    "dry-receiving": { chain: chainB(), chainKind: "B", slots: [] },
    "dry-qty": { chain: chainB(), chainKind: "B", slots: [] },
    // 2.6 Nutrition Supervisor — Chain C
    traceability: C(F.nutsup, { slots: MEALS3 }, "Confirmed by"),
    "selective-menu": C(F.nutsup, { coOwners: [F.server], slots: [{ time: "10:30", label: "Menu round" }] }, "Corrective action by"),
    "tray-trolley": C(F.nutsup, { coOwners: [F.server], slots: MEALS3 }),
    "ward-inspection": C(F.nutsup, { slots: [{ time: "15:00" }] }),
    "food-waste": C(F.nutsup, { slots: [{ time: "16:30" }] }),
    "food-eval": C(F.nutsup, { slots: [{ time: "13:00", label: "Lunch sample", header: { meal: "Lunch" } }] }, "Evaluated by"),
    // 2.7 Clinical Dietitian — KFMC side
    "patient-meal": { chainKind: "C", chain: [step("Inspected by", "Clinical Dietitian", KFMC, [F.dietitian]), step("Review & action", "Asst. Project Manager", "SMEH", [F.apm]), step("Approved by", "KFMC Head of F&N Section", KFMC, [F.head])], slots: [{ time: "14:00", label: "Dietitian round" }] },
  }
}
/** On-duty staff meal count (مناوبين): new form for the cafeteria; feeds the monthly extract. */
const staffMeals: FormTemplate = {
  id: "staff-meals", code: "F&N-OSM", title: "On-duty Staff Meal Count", titleAr: "عدد وجبات المناوبين", dept: "food", category: "Cafeteria", frequency: "Per meal",
  source: "Cafeteria count sheet (مناوبين) — layout Pending KFMC confirmation", header: [fh.date, fh.meal],
  sections: [{ title: "Meals served to on-duty staff", rows: ["Doctors on call", "Nursing", "Allied health", "Support services", "Contractor staff"], columns: [{ key: "count", label: "Meals served", type: "number", min: 0 }, { key: "kfmcIds", label: "KFMC IDs checked", type: "number", min: 0 }] }],
  limits: ["Only staff with an active meal entitlement (KFMC ID) are served"],
  chain: [],
}
const foodV2 = (() => {
  const own = ownership()
  return [...food, staffMeals].map((t): FormTemplate => {
    const o = own[t.id]
    if (!o) return t
    const { frequency, ...rest } = o
    return { ...t, ...rest, ...(frequency ? { frequency } : {}) }
  })
})()

/** Built-in forms as shipped (Rev.01). Admin changes and new forms live in the registry (FormsDb.defs). */
export const baseTemplates: FormTemplate[] = [...housekeeping, ...foodV2]
/** @deprecated use allTemplates() — kept for callers that only need the built-in list. */
export const templates = baseTemplates

/* ───────────── Records ───────────── */
export type Signature = { step: number; label: string; role: string; name: string; at: string; action: "Signed" | "Returned" | "Rejected"; comment?: string }
export type FormRecord = {
  id: string
  ref: string
  templateId: string
  header: Record<string, string>
  values: Record<string, string>
  extraRows: Record<number, string[]>
  remarks: string
  photos: string[]
  status: "Draft" | "In review" | "Approved" | "Returned" | "Rejected"
  /** Index of the chain step waiting for a signature. */
  step: number
  signatures: Signature[]
  createdBy: string
  createdAt: string
  /** Revision of the form this record was filled on (Rev.01 when absent). */
  rev?: number
  /** Saved on this device while offline; sent when the connection returns (D7). */
  pendingSync?: boolean
  /** Earlier versions, kept when the record is returned or an approved record is amended. Never edited. */
  versions?: RecordVersion[]
  /** Number of controlled amendments made after approval. */
  amendments?: number
}
export type RecordVersion = { at: string; by: string; reason: string; kind: "Returned" | "Amendment"; status: FormRecord["status"]; header: Record<string, string>; values: Record<string, string>; extraRows: Record<number, string[]>; remarks: string; signatures: Signature[] }
export const snapshot = (rec: FormRecord, by: string, reason: string, kind: RecordVersion["kind"]): RecordVersion => ({ at: new Date().toISOString(), by, reason, kind, status: rec.status, header: rec.header, values: rec.values, extraRows: rec.extraRows, remarks: rec.remarks, signatures: rec.signatures })

export const cellKey = (s: number, r: number, c: string) => `${s}:${r}:${c}`
type RecLike = Pick<FormRecord, "values" | "header" | "extraRows">
export const rowsOf = (t: FormTemplate, rec: Pick<FormRecord, "extraRows" | "header">, s: number) => {
  const sec = t.sections[s]
  const base = sec.rowsBy ? sec.rowsBy.map[rec.header?.[sec.rowsBy.key] || ""] || [] : sec.rows
  return [...base, ...(rec.extraRows[s] || [])]
}
export const colsOf = (t: FormTemplate, rec: Pick<FormRecord, "header">, s: number): Column[] => {
  const sec = t.sections[s]
  return sec.columnsBy ? sec.columnsBy.map[rec.header?.[sec.columnsBy.key] || ""] || [] : sec.columns
}
export const optionsOf = (h: HeaderField, header: Record<string, string>) => (h.optionsBy ? h.optionsBy.map[header[h.optionsBy.key] || ""] || h.options || [] : h.options || [])
/** Stored value, or the column default. */
export const val = (rec: Pick<FormRecord, "values">, s: number, r: number, col: Column) => rec.values[cellKey(s, r, col.key)] ?? col.default ?? ""
export const recheckKey = (s: number, r: number, c: string) => `${s}:${r}:${c}__re`
const toMin = (v: string) => {
  const [h, m] = v.split(":").map(Number)
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : NaN
}
const today = () => new Date().toISOString().slice(0, 10)

export function limitOf(t: FormTemplate, rec: RecLike, s: number, r: number, col: Column): Limit {
  const section = t.sections[s]
  const row = rowsOf(t, rec, s)[r]
  let limit: Limit = { min: col.min, max: col.max }
  if (section.rowLimits?.[row] && colsOf(t, rec, s).find((c) => c.type === "temp")?.key === col.key) limit = section.rowLimits[row]
  if (col.limitsBy) limit = col.limitsBy.map[rec.values[cellKey(s, r, col.limitsBy.key)] || rec.header[col.limitsBy.key] || ""] || limit
  return limit
}
function numberIssue(n: number, limit: Limit, unit = "") {
  if (limit.min !== undefined && n < limit.min) return `${n}${unit} below ${limit.min}${unit}`
  if (limit.max !== undefined && n > limit.max) return `${n}${unit} above ${limit.max}${unit}`
  return ""
}

/** Returns a reason when the cell value is a non-conformity, otherwise "". */
export function cellIssue(t: FormTemplate, rec: RecLike, s: number, r: number, col: Column): string {
  const section = t.sections[s]
  const row = rowsOf(t, rec, s)[r]
  const v = val(rec, s, r, col).trim()
  if (!v) return ""
  if (col.type === "yesno") {
    const bad = col.flagOn || (section.inverted?.includes(row) ? ["Yes"] : ["No"])
    return bad.includes(v) ? `Answered ${v}` : ""
  }
  if (col.type === "sumna") return v === "U" ? "Unsatisfactory" : ""
  if (col.type === "select" || col.type === "rating") return col.flagOn?.includes(v) ? v : ""
  if (col.type === "multi") return v.split(", ").some((x) => col.flagOn?.includes(x)) ? v : ""
  if (col.type === "date") return col.future && v < today() ? "Expired" : ""
  if (col.type === "time" && col.within) {
    const from = toMin(rec.values[cellKey(s, r, col.within.from)] || "")
    const to = toMin(v)
    if (Number.isNaN(from) || Number.isNaN(to)) return ""
    const diff = (to - from + 1440) % 1440
    return diff > col.within.minutes ? `${diff} min (limit ${col.within.minutes})` : ""
  }
  if (col.type === "temp" || col.type === "number") {
    const n = Number(v)
    if (!Number.isFinite(n)) return "Not a number"
    const issue = numberIssue(n, limitOf(t, rec, s, r, col), col.unit)
    return issue && col.tbc ? `${issue} (limit to be confirmed by KFMC)` : issue
  }
  return ""
}
export function limitText(t: FormTemplate, rec: RecLike, s: number, r: number, col: Column) {
  const limit = limitOf(t, rec, s, r, col)
  const tbc = col.tbc ? " · TBC" : ""
  if (limit.min !== undefined && limit.max !== undefined) return `${limit.min}–${limit.max}${col.unit || ""}${tbc}`
  if (limit.min !== undefined) return `≥ ${limit.min}${col.unit || ""}${tbc}`
  if (limit.max !== undefined) return `≤ ${limit.max}${col.unit || ""}${tbc}`
  return ""
}
/** Re-check state of an out-of-limit numeric reading on a section that requires re-checks. */
export function recheckOf(t: FormTemplate, rec: RecLike, s: number, r: number, col: Column): { needed: boolean; value: string; state: "" | "pending" | "resolved" | "inspection" } {
  const needed = Boolean(t.sections[s].recheck && (col.type === "temp" || col.type === "number") && cellIssue(t, rec, s, r, col))
  const value = (rec.values[recheckKey(s, r, col.key)] || "").trim()
  if (!needed) return { needed, value, state: "" }
  if (!value) return { needed, value, state: "pending" }
  const still = numberIssue(Number(value), limitOf(t, rec, s, r, col), col.unit)
  return { needed, value, state: still ? "inspection" : "resolved" }
}

export type Issue = { s: number; r: number; row: string; col: string; reason: string; recheck?: string }
export function issuesOf(t: FormTemplate, rec: RecLike): Issue[] {
  const out: Issue[] = []
  t.sections.forEach((section, s) =>
    rowsOf(t, rec, s).forEach((row, r) =>
      colsOf(t, rec, s).forEach((col) => {
        const reason = cellIssue(t, rec, s, r, col)
        if (!reason) return
        const re = recheckOf(t, rec, s, r, col)
        out.push({ s, r, row, col: col.label, reason, recheck: re.state === "resolved" ? `re-checked ${re.value}${col.unit || ""} after ${section.recheck} min — within limit` : re.state === "inspection" ? `re-checked ${re.value}${col.unit || ""} — still out, flagged for inspection` : re.state === "pending" ? `re-check due in ${section.recheck} min` : undefined })
      }),
    ),
  )
  return out
}
export const needsInspection = (t: FormTemplate, rec: RecLike) => issuesOf(t, rec).some((x) => x.recheck?.includes("inspection"))
/** Every row needs an answer; every non-conformity, "No" or "N/A" needs a corrective action / remark; re-checks must be recorded. */
export function validate(t: FormTemplate, rec: FormRecord): string[] {
  const problems: string[] = []
  t.header.forEach((h) => {
    if (!rec.header[h.key]) problems.push(`${h.label} is required`)
  })
  let empty = 0
  let missingAction = 0
  let missingRecheck = 0
  t.sections.forEach((section, s) => {
    const cols = colsOf(t, rec, s)
    rowsOf(t, rec, s).forEach((_, r) => {
      const answered = cols.some((c) => !c.default && val(rec, s, r, c).trim())
      if (!answered) empty++
      const needsAction = cols.some((c) => !c.noAction && cellIssue(t, rec, s, r, c)) || cols.some((c) => (c.type === "yesno" || c.type === "sumna") && val(rec, s, r, c) === "N/A")
      if (needsAction && !(rec.values[cellKey(s, r, "__action")] || "").trim()) missingAction++
      if (cols.some((c) => recheckOf(t, rec, s, r, c).state === "pending")) missingRecheck++
    })
  })
  if (empty) problems.push(`${empty} row${empty === 1 ? " has" : "s have"} no answer`)
  if (missingAction) problems.push(`${missingAction} non-conforming or N/A row${missingAction === 1 ? " needs" : "s need"} a corrective action / remark`)
  if (missingRecheck) problems.push(`${missingRecheck} out-of-limit reading${missingRecheck === 1 ? " needs" : "s need"} the re-check value`)
  if (t.photoRequired && !rec.photos.length) problems.push("Attach at least one photo as evidence")
  return problems
}

export const canSign = (t: FormTemplate, rec: FormRecord, role: string) =>
  rec.status === "In review" && Boolean(t.chain[rec.step]?.roles.includes(role))

/** Frequency as people read it: forms read several times a day show "5× daily (05:00–21:00)" rather than "Daily". */
export function freqLabel(t: FormTemplate): string {
  const slots = defOf(t.id)?.dueTimes || t.slots || []
  if (slots.length > 1 && slots.every((x) => !x.header) && (t.frequency === "Daily" || t.frequency === "Per shift")) return `${slots.length}× daily (${slots[0].time}–${slots[slots.length - 1].time})`
  return t.frequency
}
/* ───────────── Food v2 rules, enforced in the handlers (section 1, 6) ───────────── */
/** Owners of a form for this header: the site owner when the form is split by site, else the chain's first step. */
export function ownersOf(t: FormTemplate, header: Record<string, string> = {}): string[] {
  if (t.siteOwners) {
    const v = header[t.siteOwners.key]
    if (v && t.siteOwners.map[v]) return t.siteOwners.map[v]
  }
  return t.chain[0]?.roles || []
}
/** Only an owner may start a form; co-owners capture data on a record the owner started. */
export function startBlocker(t: FormTemplate, role: string, header: Record<string, string> = {}): string {
  if (!isActive(t.id)) return `${t.code} is disabled`
  if (t.dept === "food" && t.chainKind) {
    if (t.coOwners?.includes(role) && !ownersOf(t, header).includes(role)) return `${role} captures data on ${t.code}; the record is started by ${ownersOf(t, header).join(" / ")}`
    if (!ownersOf(t, header).includes(role)) return `${t.code}${t.siteOwners && header[t.siteOwners.key] ? ` (${header[t.siteOwners.key]})` : ""} is filled by ${ownersOf(t, header).join(" / ")} only`
    return ""
  }
  return canFill(t, role) ? "" : `Your role can't fill ${t.code}`
}
/** Owner submits; a co-owner may save captured data but not submit. */
export function submitBlocker(t: FormTemplate, rec: FormRecord, role: string): string {
  if (t.dept !== "food" || !t.chainKind) return canFill(t, role) ? "" : `Your role can't submit ${t.code}`
  if (!ownersOf(t, rec.header).includes(role)) return `${t.code} is submitted by ${ownersOf(t, rec.header).join(" / ")} — ${role} only captures data`
  return ""
}
export const canEditRecord = (t: FormTemplate, rec: FormRecord, role: string) =>
  (rec.status === "Draft" || rec.status === "Returned") && (ownersOf(t, rec.header).includes(role) || Boolean(t.coOwners?.includes(role)) || (!t.chainKind && canFill(t, role)))
export type SignAction = "approve" | "return" | "reject"
/**
 * One sign-off step. Approve moves to the next signer (or Approved); Return goes back to the previous
 * signer — or to the owner from step 2 — with a comment; Reject is allowed only at the final step.
 * Nobody signs out of order: only the roles of the current step may act.
 */
export function signRecord(t: FormTemplate, rec: FormRecord, actor: { role: string; person: string }, action: SignAction, comment = ""): [FormRecord, string] {
  if (rec.status !== "In review") return [rec, `${rec.ref} is ${rec.status.toLowerCase()} — nothing to sign`]
  const st = t.chain[rec.step]
  if (!st?.roles.includes(actor.role)) return [rec, `${rec.ref} is waiting for ${st?.title || "the next signer"} — ${actor.role} can't sign out of order`]
  if (action !== "approve" && !comment.trim()) return [rec, "A comment is required to return or reject"]
  const last = rec.step === t.chain.length - 1
  if (action === "reject" && !last) return [rec, "Only the final signer can reject — return it instead"]
  const at = new Date().toISOString()
  const sig = { step: rec.step, label: st.label, role: actor.role, name: actor.person, at, action: action === "approve" ? ("Signed" as const) : action === "reject" ? ("Rejected" as const) : ("Returned" as const), comment: comment || undefined }
  if (action === "approve") return [{ ...rec, step: rec.step + 1, status: last ? "Approved" : "In review", signatures: [...rec.signatures, sig] }, ""]
  if (action === "reject") return [{ ...rec, status: "Rejected", signatures: [...rec.signatures, sig] }, ""]
  const back = rec.step - 1
  // Back to the previous signer; from the first follower it goes back to the owner for correction.
  if (back >= 1) return [{ ...rec, step: back, status: "In review", signatures: [...rec.signatures, sig] }, ""]
  return [{ ...rec, step: 0, status: "Returned", signatures: [...rec.signatures, sig], versions: [...(rec.versions || []), snapshot(rec, actor.person, comment, "Returned")] }, ""]
}

/* ───────────── Sign-off time limits (section 1) ───────────── */
const shiftEnd = (meal?: string) => (meal === "Dinner" || meal === "Iftar" || meal === "Sahoor" ? "23:00" : "15:00")
const addWorkdays = (from: Date, n: number) => {
  const d = new Date(from)
  while (n > 0) {
    d.setDate(d.getDate() + 1)
    if (d.getDay() <= 4) n--
  }
  return d
}
/** When the current step is due: per-meal records are noted by the end of that shift; every record is approved within 2 working days of submission. */
export function signDue(t: FormTemplate, rec: FormRecord): Date | null {
  if (rec.status !== "In review") return null
  const submitted = rec.signatures.find((s) => s.step === 0 && s.action === "Signed")?.at || rec.createdAt
  if (rec.step === 1 && t.frequency === "Per meal") {
    const day = rec.header.date || submitted.slice(0, 10)
    return new Date(`${day}T${shiftEnd(rec.header.meal)}:00`)
  }
  return addWorkdays(new Date(submitted), 2)
}
export const signOverdue = (t: FormTemplate, rec: FormRecord, now = new Date()) => {
  const due = signDue(t, rec)
  return !!due && now > due
}
export const canFill = (t: FormTemplate, role: string) => accessOf(t.id, role) === "Fill" && isActive(t.id)

/* ───────────── Housing / store wrapper ───────────── */
export const formsKey = "kfmc-dept-forms-v2"
export type FormsDb = { records: FormRecord[]; seq: Record<string, number>; defs?: Record<string, FormDef>; formAdmins?: Record<string, string[]> }

/* ───────────── Form registry: revisions, access, due times, disable / enable ───────────── */
export type Access = "Fill" | "View"
export type Revision = { rev: number; effective: string; at: string; by: string; changes: string[]; template: FormTemplate }
export type HistoryEntry = { at: string; by: string; action: "Created" | "Revised" | "Disabled" | "Enabled" | "Access changed" | "Records moved"; detail: string }
/** A time a form is due each day; header pre-fills the slot (meal, shift, unit…). */
export type DueSlot = { time: string; label?: string; header?: Record<string, string>; /** 0 = Sunday; slot only on that weekday (weekly forms). */ weekday?: number; /** Slot only on days 1–N of the month (monthly forms planned for the 1st week). */ monthDays?: number }
export type FormDef = {
  id: string
  dept: FormTemplate["dept"]
  custom?: boolean
  revisions: Revision[]
  access: Record<string, Access>
  dueTimes: DueSlot[]
  disabled?: { since: string; reason: string; by: string; at: string }
  history: HistoryEntry[]
}
export const revLabel = (n?: number) => `Rev.${String(n || 1).padStart(2, "0")}`
const todayIso = () => new Date().toISOString().slice(0, 10)
/** Roles that can view every form of their department without being set in the matrix. */
export const readOnlyRoles: Record<string, string[]> = {
  food: ["Food Safety Section", "KFMC Head of F&N Section", "Nutrition Supervisor", "Contractor Project Manager", "Head Chef", "Clinical Dietitian"],
  housekeeping: ["Supervisor", "General Supervisor", "Housekeeping Section Head", "Operations Manager", "QBS Admin"],
}
export const defaultFormAdmins: Record<string, string[]> = { food: ["Food Safety Section"], housekeeping: ["Housekeeping Section Head"] }
/** Roles of a department that the access matrix can address (executive roles always see everything read-only). */
export const deptRoles = (dept: string) => accounts.filter((a) => a.dept === dept).map((a) => a.role).filter((r, i, all) => all.indexOf(r) === i)

function defaultDue(t: FormTemplate): DueSlot[] {
  if (t.slots) return t.slots
  const shift = t.header.find((h) => h.key === "shift")
  if (t.frequency === "Per meal" && t.header.some((h) => h.key === "meal"))
    return [{ time: "07:00", label: "Breakfast", header: { meal: "Breakfast" } }, { time: "12:00", label: "Lunch", header: { meal: "Lunch" } }, { time: "18:00", label: "Dinner", header: { meal: "Dinner" } }]
  if (t.frequency === "Per shift" && shift?.options?.length) {
    const times = shift.options.length === 3 ? ["07:00", "15:00", "23:00"] : ["08:00", "20:00"]
    return shift.options.map((o, i) => ({ time: times[i] || "08:00", label: o, header: { shift: o } }))
  }
  if (t.frequency === "Daily") return [{ time: "09:00" }]
  return []
}
function defaultAccess(t: FormTemplate): Record<string, Access> {
  const access: Record<string, Access> = {}
  t.chain[0].roles.forEach((r) => (access[r] = "Fill"))
  t.chain.slice(1).forEach((s) => s.roles.forEach((r) => access[r] ||= "View"))
  ;(readOnlyRoles[t.dept] || []).forEach((r) => (access[r] ||= "View"))
  return access
}
export function newDef(t: FormTemplate, by: string, custom = false): FormDef {
  const at = new Date().toISOString()
  return { id: t.id, dept: t.dept, custom, revisions: [{ rev: 1, effective: custom ? todayIso() : "2022-06-22", at, by, changes: [custom ? "Form created" : "Paper form as received from KFMC"], template: t }], access: defaultAccess(t), dueTimes: defaultDue(t), history: [{ at, by, action: "Created", detail: custom ? "New form" : "Imported from KFMC paper form" }] }
}
/** Adds a registry entry for every built-in form that does not have one yet. */
export function ensureDefs(db: FormsDb): FormsDb {
  const defs = { ...(db.defs || {}) }
  let changed = !db.defs
  baseTemplates.forEach((t) => {
    const def = defs[t.id]
    if (!def) {
      defs[t.id] = newDef(t, "System")
      changed = true
      return
    }
    // Corrections to the built-in paper forms must reach browsers that saved the registry earlier.
    // Only the untouched system revision is refreshed; revisions made by a form admin are kept.
    const sys = def.revisions.find((r) => r.rev === 1 && r.by === "System")
    if (!def.custom && sys && JSON.stringify(sys.template) !== JSON.stringify(t)) {
      const untouched = def.history.every((h) => h.action === "Created")
      defs[t.id] = {
        ...def,
        revisions: def.revisions.map((r) => (r === sys ? { ...r, template: t } : r)),
        ...(untouched ? { access: defaultAccess(t), dueTimes: defaultDue(t) } : {}),
      }
      changed = true
    }
  })
  return changed || !db.formAdmins ? { ...db, defs, formAdmins: db.formAdmins || { ...defaultFormAdmins } } : db
}
let registry: Record<string, FormDef> = {}
let admins: Record<string, string[]> = { ...defaultFormAdmins }
export const setRegistry = (db: FormsDb) => {
  registry = db.defs || {}
  refreshAr()
  admins = db.formAdmins || { ...defaultFormAdmins }
}
export const defOf = (id: string) => registry[id]
export const allDefs = () => Object.values(registry)
/** Latest revision in force on the given day (future-dated revisions wait until their effective date). */
export function currentRevision(def: FormDef, asOf = todayIso()): Revision {
  const live = def.revisions.filter((r) => r.effective <= asOf)
  return (live.length ? live : def.revisions).reduce((a, b) => (b.rev > a.rev ? b : a))
}
export const latestRevision = (def: FormDef) => def.revisions.reduce((a, b) => (b.rev > a.rev ? b : a))
export function templateById(id: string, rev?: number): FormTemplate | undefined {
  const def = registry[id]
  if (!def) return baseTemplates.find((t) => t.id === id)
  if (rev) return def.revisions.find((r) => r.rev === rev)?.template || currentRevision(def).template
  return currentRevision(def).template
}
/** Template a record was filled on. */
export const templateOf = (rec: Pick<FormRecord, "templateId" | "rev">) => templateById(rec.templateId, rec.rev || 1)
/** Arabic for every form's title and own labels, used by the screen translation (D6). */
setArProvider(() => {
  const out: Record<string, string> = {}
  for (const t of allTemplates()) {
    Object.assign(out, t.ar || {})
    if (t.titleAr) out[t.title] = t.titleAr
  }
  return out
})
/** Every form in its current revision (built-in order first, then new forms). */
export function allTemplates(): FormTemplate[] {
  const ids = [...baseTemplates.map((t) => t.id), ...Object.keys(registry).filter((id) => !baseTemplates.some((t) => t.id === id))]
  return ids.map((id) => templateById(id)!).filter(Boolean)
}
export const isDisabled = (id: string, asOf = todayIso()) => Boolean(registry[id]?.disabled && registry[id].disabled!.since <= asOf)
export const isActive = (id: string) => !isDisabled(id)
export const isFormAdmin = (dept: string, role: string) => (admins[dept] || []).includes(role)
/** Role's relation to a form: Fill / View from the access matrix, Sign from the current sign-off chain (steps after the filler). */
export function accessOf(id: string, role: string): Access | null {
  const def = registry[id]
  if (!def) {
    const t = baseTemplates.find((x) => x.id === id)
    return t?.chain[0].roles.includes(role) ? "Fill" : null
  }
  return def.access[role] || null
}
export function signerSteps(t: FormTemplate, role: string): number[] {
  return t.chain.map((s, i) => (i > 0 && s.roles.includes(role) ? i : -1)).filter((i) => i > 0)
}
/** Can this role see the form at all (fill, view, or sign a step)? Executive roles see everything. */
export function canSee(t: FormTemplate, role: string) {
  if (accounts.find((a) => a.role === role)?.dept === "executive") return true
  return accessOf(t.id, role) !== null || signerSteps(t, role).length > 0
}
export const fillRoles = (id: string) => Object.entries(registry[id]?.access || {}).filter(([, a]) => a === "Fill").map(([r]) => r)

export function nextRef(db: FormsDb, t: FormTemplate): [string, FormsDb] {
  const prefix = t.dept === "housekeeping" ? "HK" : "FN"
  const n = (db.seq[prefix] || 1000) + 1
  return [`${prefix}-${n}`, { ...db, seq: { ...db.seq, [prefix]: n } }]
}

function seedForms(): FormsDb {
  const day = (offset: number) => new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10)
  const at = (h: number) => new Date(Date.now() - h * 3600000).toISOString()
  const records: FormRecord[] = []
  let hk = 1000
  let fn = 1000
  const make = (templateId: string, header: Record<string, string>, fill: (t: FormTemplate) => Record<string, string>, status: FormRecord["status"], step: number, by: string, hoursAgo: number, extraRows: Record<number, string[]> = {}, remarks = "") => {
    const t = templateById(templateId)!
    const ref = t.dept === "housekeeping" ? `HK-${++hk}` : `FN-${++fn}`
    const signatures: Signature[] = []
    const signers: Record<string, string> = { "Team Leader": "Khalid Al-Otaibi", "Disinfection Technician": "Ibrahim Yusuf", Supervisor: "Faisal Al-Harbi", "General Supervisor": "Tariq Al-Zahrani", "Housekeeping Section Head": "Madeah Al-Shehri", Chef: "Chef Ramesh Kumar", "Food Safety Team": "Joy Santos", "Food Safety Specialist": "Hanan Al-Buraidi", "Contractor Project Manager": "Ahmed Azab", "Food Safety Section": "Ahlam Al-Qahtani", "Food Storekeeper": "Imran Sheikh", "Nutrition Supervisor": "Aisha Al-Qarni", "KFMC Head of F&N Section": "Dr. Nawal Al-Harbi", "Maintenance Technician": "Sanjay Pillai", "Diet Technician": "Mariam Al-Juhani", "Pest Control Contractor": "Rashid Pest Control", "Food Safety Officer": "Sameer Qureshi", "Asst. Project Manager": "Rami Khoury" }
    const signedUpTo = status === "Approved" ? t.chain.length : status === "Draft" ? 0 : step
    for (let i = 0; i < signedUpTo; i++) {
      const role = t.chain[i].roles[0]
      signatures.push({ step: i, label: t.chain[i].label, role, name: signers[role] || role, at: at(hoursAgo - i * 0.5), action: "Signed" })
    }
    records.push({ id: crypto.randomUUID(), ref, templateId, header, values: fill(t), extraRows, remarks, photos: [], status, step: status === "Approved" ? t.chain.length : step, signatures, createdBy: by, createdAt: at(hoursAgo) })
  }
  const allYes = (t: FormTemplate, extra: Record<string, string> = {}) => {
    const v: Record<string, string> = {}
    t.sections.forEach((section, s) => section.rows.forEach((_, r) => section.columns.forEach((c) => c.type === "yesno" && (v[cellKey(s, r, c.key)] = "Yes"))))
    return { ...v, ...extra }
  }
  // Housekeeping
  const room = { hospital: "Main Hospital", floor: "Floor 4", ward: "Ward 4A", pattern: "3-shift ward", isolation: "Non-isolation" }
  make("hk-patient-room", { ...room, room: "4A-12", date: day(0), shift: "1st" }, (t) => allYes(t), "In review", 1, "Khalid Al-Otaibi", 2)
  make("hk-patient-room", { ...room, room: "4A-14", date: day(0), shift: "1st", isolation: "Isolation" }, (t) => allYes(t, { [cellKey(1, 0, "done")]: "No", [cellKey(1, 0, "__action")]: "Hypochlorite stock out at ward store — refilled from central store and re-done at 09:40" }), "In review", 2, "Khalid Al-Otaibi", 3)
  make("hk-patient-room", { ...room, room: "4A-12", date: day(1), shift: "3rd" }, (t) => allYes(t), "Approved", 4, "Khalid Al-Otaibi", 20)
  make("hk-patient-room", { ...room, room: "4A-12", date: day(1), shift: "2nd" }, (t) => allYes(t), "Approved", 4, "Khalid Al-Otaibi", 28)
  make("hk-patient-room", { ...room, room: "4A-12", date: day(1), shift: "1st" }, (t) => allYes(t), "Approved", 4, "Khalid Al-Otaibi", 34)
  make("hk-ward-hallway", { hospital: "Main Hospital", floor: "Floor 4", ward: "Ward 4A", date: day(0), pattern: "3-shift ward", shift: "1st" }, (t) => allYes(t, { ...Object.fromEntries([0, 1, 2, 3, 4, 5].map((r) => [cellKey(2, r, "done"), "N/A"])), ...Object.fromEntries([0, 1, 2, 3, 4, 5].map((r) => [cellKey(2, r, "__action"), "Not scheduled today — waxing on Thursday"])) }), "In review", 3, "Khalid Al-Otaibi", 4)
  make("hk-terminal-critical", { hospital: "Main Hospital", area: "ICU", room: "ICU-06", date: day(0), isolationSign: "Yes", reason: "Discharge" }, (t) => allYes(t), "Returned", 0, "Khalid Al-Otaibi", 5, {}, "")
  make("hk-uv-fumigation", { hospital: "Main Hospital", location: "ICU", date: day(0) }, () => ({ [cellKey(0, 0, "machine")]: "UV", [cellKey(0, 0, "start")]: "08:10", [cellKey(0, 0, "end")]: "08:40", [cellKey(0, 0, "duration")]: "30", [cellKey(0, 0, "nurse")]: "N. Rahma", [cellKey(0, 0, "by")]: "K. Al-Otaibi / 1101" }), "In review", 1, "Khalid Al-Otaibi", 1, { 0: ["ICU-06"] })
  // Food
  make("ccp-02", { date: day(0), meal: "Lunch", site: "Kitchen" }, () => ({ [cellKey(0, 0, "temp")]: "78", [cellKey(0, 1, "temp")]: "80", [cellKey(0, 2, "temp")]: "85", [cellKey(0, 3, "temp")]: "72", [cellKey(0, 4, "temp")]: "76", [cellKey(0, 5, "temp")]: "71", [cellKey(0, 5, "__action")]: "Returned to oven 6 min — re-probed 77 °C", [recheckKey(0, 5, "temp")]: "77", [cellKey(0, 6, "temp")]: "68", [cellKey(0, 7, "temp")]: "70", [cellKey(0, 8, "temp")]: "79", [cellKey(0, 9, "temp")]: "66", ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((r, i) => [cellKey(1, r, "temp"), String([75, 77, 69, 78, 70, 72, 74, 82][i])])) }), "In review", 1, "Chef Ramesh Kumar", 2)
  make("ccp-03", { date: day(0), meal: "Breakfast", site: "Kitchen" }, () => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].flatMap((r, i) => [[cellKey(0, r, "mode"), "Hot"], [cellKey(0, r, "temp"), String([63, 65, 66, 64, 70, 68, 62][i])]])), "In review", 2, "Chef Ramesh Kumar", 6)
  make("oprp-02", { unit: "Cold Room 1 – Water", kind: "Chiller", date: day(0) }, () => ({ [cellKey(0, 0, "temp")]: "3", [cellKey(0, 1, "temp")]: "4", [cellKey(0, 2, "temp")]: "7", [cellKey(0, 2, "__action")]: "Door left open during receiving — closed, re-checked 4 °C at 13:30" }), "Draft", 0, "Joy Santos", 1)
  make("oprp-02", { unit: "Freezer Room 2 – Frozen Items", kind: "Freezer", date: day(1) }, () => Object.fromEntries([0, 1, 2, 3, 4].map((r) => [cellKey(0, r, "temp"), "-20"])), "Approved", 4, "Joy Santos", 26)
  make("hand-washing", { date: day(0), shift: "1st Shift" }, (t) => allYes(t, { [cellKey(0, 6, "dryer")]: "No", [cellKey(0, 6, "__action")]: "Hand dryer fault reported to maintenance WO 18833102; paper towels placed" }), "In review", 1, "Joy Santos", 3)
  make("ward-inspection", { ward: "Ward 3-1 (Maternity)", date: day(0), time: "11:30" }, (t) => ({ ...Object.fromEntries(t.sections[0].rows.map((row, r) => [cellKey(0, r, "answer"), t.sections[0].inverted?.includes(row) ? "No" : "Yes"])), [cellKey(0, 11, "answer")]: "Yes", [cellKey(0, 11, "__action")]: "6 lunch trays uncollected at 15:10 — porter called, collected 15:25" }), "In review", 1, "Aisha Al-Qarni", 2)
  make("oprp-01", { date: day(0), time: "06:40" }, () => ({ [cellKey(0, 0, "supplier")]: "Al-Watania Farms", [cellKey(0, 0, "qty")]: "40", [cellKey(0, 0, "temp")]: "4", [cellKey(0, 0, "expiry")]: day(-5), [cellKey(1, 0, "supplier")]: "Al-Watania Poultry", [cellKey(1, 0, "qty")]: "60", [cellKey(1, 0, "temp")]: "3", [cellKey(1, 0, "expiry")]: day(-4) }), "In review", 1, "Imran Sheikh", 5, { 0: ["Lettuce"], 1: ["Chicken breast"] })
  make("food-waste", { date: day(1) }, () => ({ [cellKey(0, 0, "total")]: "212", [cellKey(0, 0, "unused")]: "38", [cellKey(0, 0, "input")]: "174", [cellKey(0, 0, "compost")]: "21" }), "Approved", 3, "Joy Santos", 22)
  make("oprp-06", { date: day(0) }, () => ({ ...Object.fromEntries([0, 1, 2].flatMap((r) => [[cellKey(0, r, "t1"), "45"], [cellKey(0, r, "t2"), "62"], [cellKey(0, r, "t3"), "63"], [cellKey(0, r, "t4"), "66"], [cellKey(0, r, "t5"), r === 2 ? "80" : "83"], [cellKey(0, r, "t6"), "70"], [cellKey(0, r, "checkedBy"), "S. Pillai"]])), [`0:2:t5__re`]: "83", [cellKey(0, 2, "__action")]: "Booster heater tripped — reset by maintenance, re-checked at 13:15" }), "In review", 1, "Sanjay Pillai", 2, { 0: [] })
  make("ppm", { month: new Date().toLocaleDateString("en", { month: "long", year: "numeric" }), area: "A · Receiving Area" }, () => Object.fromEntries(Array.from({ length: 13 }, (_, r) => [[cellKey(0, r, "done"), "Yes"], [cellKey(0, r, "doneOn"), day(20)]]).flat()), "In review", 1, "Ahmed Azab", 30)
  return { records, seq: { HK: hk, FN: fn } }
}

/** Cooking records saved before the re-check field existed: copy "re-probed NN" from the corrective action into the re-check. */
function migrateReprobes(db: FormsDb): FormsDb {
  let changed = false
  const records = db.records.map((r) => {
    if (r.templateId !== "ccp-02") return r
    const values = { ...r.values }
    Object.keys(values).filter((k) => k.endsWith(":__action")).forEach((k) => {
      const m = /re-?probed\s+(\d+(?:\.\d+)?)/i.exec(values[k] || "")
      const [s0, r0] = k.split(":")
      const key = recheckKey(Number(s0), Number(r0), "temp")
      if (m && !values[key]) ((values[key] = m[1]), (changed = true))
    })
    return changed ? { ...r, values } : r
  })
  return changed ? { ...db, records } : db
}
export function loadForms(): FormsDb {
  try {
    const data = JSON.parse(localStorage.getItem(formsKey) || "null")
    if (data?.records && data?.seq) {
      const db = ensureDefs(migrateReprobes(data))
      setRegistry(db)
      if (db !== data) saveForms(db)
      return db
    }
  } catch {
    /* fall through to seed */
  }
  // Persist the sample data so record ids stay stable across remounts and tabs.
  const seeded = ensureDefs(seedForms())
  setRegistry(seeded)
  try {
    saveForms(seeded)
  } catch {
    /* storage unavailable — keep in memory */
  }
  return seeded
}
export function saveForms(db: FormsDb) {
  setRegistry(db)
  localStorage.setItem(formsKey, JSON.stringify(db))
}
