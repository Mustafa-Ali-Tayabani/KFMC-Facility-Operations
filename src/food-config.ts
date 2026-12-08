/**
 * Catering configuration (v2 brief, section 3): the two role flags KFMC still has to confirm,
 * the role names, and a one-time rename of old role names in data saved by this browser.
 */
export type FoodConfig = {
  /** KFMC has a separate cafeteria post; when off, the Head Chef owns the cafeteria forms too. */
  cafeteriaSupervisor: boolean
  /** The Food Safety Officer and the Food Safety Specialist are the same person (Chain B step 2 becomes FSS). */
  mergeFso: boolean
  /** Extract amount above which the Executive Director of Operations must approve (SAR). Pending KFMC. */
  execThreshold: number
  /** Selective-menu cut-off per meal (HH:MM; dayBefore = the evening before). Pending KFMC confirmation. */
  cutoffs: Record<string, { time: string; dayBefore?: boolean }>
  /** Extra portions cooked on top of the finalized selections (%). */
  bufferPct: number
  /** Patients may choose their own meal from a QR code on the bed. */
  patientQr: boolean
}
const KEY = "kfmc-food-config"
export const defaultCutoffs: FoodConfig["cutoffs"] = { Breakfast: { time: "20:00", dayBefore: true }, Lunch: { time: "10:00" }, Dinner: { time: "15:00" }, Iftar: { time: "13:00" }, Sahoor: { time: "22:00", dayBefore: true } }
export const defaultFoodConfig: FoodConfig = { cafeteriaSupervisor: true, mergeFso: false, execThreshold: 1000000, cutoffs: defaultCutoffs, bufferPct: 0, patientQr: false }
export function foodConfig(): FoodConfig {
  try {
    return { ...defaultFoodConfig, ...JSON.parse(localStorage.getItem(KEY) || "{}") }
  } catch {
    return defaultFoodConfig
  }
}
/** Saves the flags and reloads, because the role list and the form chains are built from them. */
export function setFoodConfig(patch: Partial<FoodConfig>) {
  localStorage.setItem(KEY, JSON.stringify({ ...foodConfig(), ...patch }))
  window.location.reload()
}
/** Saves settings that don't change roles or chains (cut-offs, buffer, QR) without a reload. */
export function saveFoodConfig(patch: Partial<FoodConfig>) {
  localStorage.setItem(KEY, JSON.stringify({ ...foodConfig(), ...patch }))
  window.dispatchEvent(new Event("kfmc-food-config"))
}

/* Roles (section 3). Owners fill forms; followers note, review, approve. */
export const F = {
  dietitian: "Clinical Dietitian",
  nutsup: "Nutrition Supervisor",
  chef: "Head Chef",
  cafe: "Cafeteria Supervisor",
  fsTeam: "Food Safety Team",
  store: "Food Storekeeper",
  server: "Food Server",
  dietTech: "Diet Technician",
  nurse: "Ward Nurse",
  fss: "Food Safety Specialist",
  fso: "Food Safety Officer",
  apm: "Asst. Project Manager",
  pm: "Contractor Project Manager",
  section: "Food Safety Section",
  head: "KFMC Head of F&N Section",
  maint: "Maintenance Technician",
  pest: "Pest Control Contractor",
  accountant: "Contractor Accountant",
} as const
/** Chain B step 2: the Food Safety Officer, or the Food Safety Specialist when KFMC merges the two. */
export const fsoRole = () => (foodConfig().mergeFso ? F.fss : F.fso)
/** Owner of the cafeteria forms: the Cafeteria Supervisor, or the Head Chef when there is no separate post. */
export const cafeteriaOwner = () => (foodConfig().cafeteriaSupervisor ? F.cafe : F.chef)

/** Old role names → v2 names (renamed or merged). */
export const ROLE_RENAMES: Record<string, string> = {
  Chef: F.chef,
  "Kitchen Supervisor": F.chef,
  "Contractor Management": F.pm,
  "F&N Services Department": F.head,
  "Head of Food Distribution": F.nutsup,
  "Tray Line Staff": F.dietTech,
}
/** Rewrites the old role names once in everything this browser saved, so existing demo data keeps working. */
export function migrateRoleNames() {
  const FLAG = "kfmc-food-roles-v2"
  if (localStorage.getItem(FLAG)) return
  Object.keys(localStorage).filter((k) => k.startsWith("kfmc-") || k === "qbs-session").forEach((k) => {
    let v = localStorage.getItem(k) || ""
    Object.entries(ROLE_RENAMES).forEach(([from, to]) => (v = v.split(`"${from}"`).join(`"${to}"`)))
    localStorage.setItem(k, v)
  })
  const s = sessionStorage.getItem("qbs-session")
  if (s) {
    let v = s
    Object.entries(ROLE_RENAMES).forEach(([from, to]) => (v = v.split(`"${from}"`).join(`"${to}"`)))
    sessionStorage.setItem("qbs-session", v)
  }
  localStorage.setItem(FLAG, "1")
}
