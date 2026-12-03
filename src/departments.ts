/**
 * Department structure of the Facility Support Services programme
 * (مشروع نظام الإدارة التنفيذية للخدمات المساندة للمرافق).
 * Each department has its own login accounts, roles and workspace.
 */
export type DeptId = "housekeeping" | "housing" | "food" | "executive"
export type AppKind = "web" | "mobile"

export type Department = {
  id: DeptId
  name: string
  nameAr: string
  unit: string
  contractor: string
  tagline: string
  color: string
}

export const departments: Department[] = [
  {
    id: "housekeeping",
    name: "Housekeeping",
    nameAr: "قسم النظافة",
    unit: "Environmental Services Department · Housekeeping Section",
    contractor: "Zahran Company",
    tagline: "Daily, discharge & terminal cleaning, UV & fumigation",
    color: "#20775b",
  },
  {
    id: "housing",
    name: "Housing",
    nameAr: "إدارة الإسكان",
    unit: "Housing Planning & Residents Relations",
    contractor: "KFMC Housing Administration",
    tagline: "Units, residents, accommodation, relocation & evacuation",
    color: "#3d4f9a",
  },
  {
    id: "food",
    name: "Food & Nutrition",
    nameAr: "خدمات الغذاء والتغذية",
    unit: "Food & Nutrition Services Department · Food Safety Section",
    contractor: "Dar Al-Moadat (SMEH) · Contract 16019447",
    tagline: "HACCP CCP/OPRP records, patient meals, monthly extract",
    color: "#c27a12",
  },
  {
    id: "executive",
    name: "Support Services Management",
    nameAr: "إدارة الخدمات المساندة",
    unit: "Executive Management · Facility Support Services",
    contractor: "KFMC",
    tagline: "Cross-department compliance, approvals, service desk and occupancy",
    color: "#163e32",
  },
]

export type Account = {
  username: string
  password: string
  role: string
  dept: DeptId
  apps: AppKind[]
  /** Display name used for signatures and "assigned to me" filters. */
  person: string
  /** Defaults used to pre-fill form headers (site, hospital, ward…). */
  profile?: Record<string, string>
}

export const accounts: Account[] = [
  // Housekeeping — the original operations workspace plus the Zahran / KFMC sign-off chain.
  { username: "supervisor", password: "sup123", role: "Supervisor", dept: "housekeeping", apps: ["web", "mobile"], person: "Faisal Al-Harbi" },
  { username: "teamlead", password: "lead123", role: "Team Leader", dept: "housekeeping", apps: ["mobile", "web"], person: "Khalid Al-Otaibi", profile: { hospital: "Main Hospital", floor: "Floor 4", ward: "Ward 4A" } },
  { username: "gensup", password: "gs123", role: "General Supervisor", dept: "housekeeping", apps: ["web"], person: "Tariq Al-Zahrani" },
  { username: "hkhead", password: "head123", role: "Housekeeping Section Head", dept: "housekeeping", apps: ["web"], person: "Madeah Al-Shehri" },
  { username: "ops", password: "ops123", role: "Operations Manager", dept: "housekeeping", apps: ["web"], person: "Reem Al-Salem" },
  { username: "storekeeper", password: "store123", role: "Storekeeper", dept: "housekeeping", apps: ["web"], person: "Layla Al-Mansour" },
  { username: "cleaner", password: "clean123", role: "Cleaner", dept: "housekeeping", apps: ["mobile"], person: "Sara Ahmed" },
  { username: "guard", password: "guard123", role: "Guard", dept: "housekeeping", apps: ["mobile"], person: "Omar Hassan" },
  { username: "admin", password: "admin123", role: "QBS Admin", dept: "housekeeping", apps: ["web"], person: "Nasser Al-Qahtani" },
  // Discharge and room readiness (package 5) — proposed roles, authorization Pending KFMC.
  { username: "uvtech", password: "uv123", role: "Disinfection Technician", dept: "housekeeping", apps: ["web"], person: "Ibrahim Yusuf" },
  { username: "nurse", password: "nurse123", role: "Charge Nurse", dept: "housekeeping", apps: ["web"], person: "Grace Mendoza" },
  { username: "ipc", password: "ipc123", role: "Infection Control Practitioner", dept: "housekeeping", apps: ["web"], person: "Dr. Salma Al-Rashidi" },
  // Housing
  { username: "hcoord", password: "coord123", role: "Housing Coordinator", dept: "housing", apps: ["web"], person: "Hessa Al-Dossary" },
  { username: "hsup", password: "hsup123", role: "Housing Supervisor", dept: "housing", apps: ["web", "mobile"], person: "Mansour Al-Ghamdi" },
  { username: "hplan", password: "plan123", role: "Planning Unit Head", dept: "housing", apps: ["web"], person: "Bandar Al-Rashid" },
  { username: "hchair", password: "chair123", role: "Chairperson, Housing Planning and Residents Relations Department", dept: "housing", apps: ["web"], person: "Dr. Mona Al-Saud" },
  { username: "hmaint", password: "maint123", role: "Maintenance Supervisor", dept: "housing", apps: ["mobile", "web"], person: "Yasser Al-Harthi" },
  { username: "hadmin", password: "hadmin123", role: "Housing Administration Chairperson", dept: "housing", apps: ["web"], person: "Abdulrahman Al-Shehri" },
  { username: "resident", password: "res123", role: "Resident", dept: "housing", apps: ["mobile"], person: "Lina Haddad" },
  // Allocation eligibility (package 6) — proposed role; eligibility rules Pending KFMC.
  { username: "hr", password: "hr123", role: "HR Representative", dept: "housing", apps: ["web"], person: "Nadia Al-Mutairi" },
  // Food & Nutrition
  { username: "chef", password: "chef123", role: "Chef", dept: "food", apps: ["mobile", "web"], person: "Chef Ramesh Kumar", profile: { site: "Kitchen" } },
  { username: "fsteam", password: "fst123", role: "Food Safety Team", dept: "food", apps: ["mobile", "web"], person: "Joy Santos", profile: { site: "Kitchen" } },
  { username: "fstore", password: "fstore123", role: "Food Storekeeper", dept: "food", apps: ["mobile", "web"], person: "Imran Sheikh" },
  { username: "nutsup", password: "nut123", role: "Nutrition Supervisor", dept: "food", apps: ["mobile", "web"], person: "Aisha Al-Qarni", profile: { hospital: "Maternity Hospital" } },
  { username: "fss", password: "fss123", role: "Food Safety Specialist", dept: "food", apps: ["web", "mobile"], person: "Hanan Al-Buraidi" },
  { username: "smeh", password: "smeh123", role: "Contractor Management", dept: "food", apps: ["web"], person: "Ahmed Azab" },
  { username: "fso", password: "fso123", role: "Food Safety Officer", dept: "food", apps: ["web", "mobile"], person: "Sameer Qureshi" },
  { username: "apm", password: "apm123", role: "Asst. Project Manager", dept: "food", apps: ["web"], person: "Rami Khoury" },
  { username: "fsection", password: "fsec123", role: "Food Safety Section", dept: "food", apps: ["web"], person: "Ahlam Al-Qahtani" },
  { username: "fnhead", password: "fnhead123", role: "F&N Services Department", dept: "food", apps: ["web"], person: "Dr. Nawal Al-Harbi" },
  { username: "fdist", password: "dist123", role: "Head of Food Distribution", dept: "food", apps: ["web"], person: "Fahad Al-Mutlaq" },
  { username: "fmaint", password: "fmaint123", role: "Maintenance Technician", dept: "food", apps: ["mobile", "web"], person: "Sanjay Pillai" },
  { username: "diettech", password: "diet123", role: "Diet Technician", dept: "food", apps: ["mobile", "web"], person: "Mariam Al-Juhani" },
  { username: "pest", password: "pest123", role: "Pest Control Contractor", dept: "food", apps: ["mobile", "web"], person: "Rashid Pest Control" },
  { username: "smehacct", password: "acct123", role: "Contractor Accountant", dept: "food", apps: ["web"], person: "Mahmoud Saeed" },
  // Daily catering operation (package 2) — roles from the KFMC brief, titles pending KFMC confirmation.
  { username: "ksup", password: "ksup123", role: "Kitchen Supervisor", dept: "food", apps: ["web", "mobile"], person: "Vikram Nair", profile: { site: "Kitchen" } },
  { username: "trayline", password: "tray123", role: "Tray Line Staff", dept: "food", apps: ["mobile", "web"], person: "Joseph Mathew" },
  { username: "dietitian", password: "diet456", role: "Clinical Dietitian", dept: "food", apps: ["web", "mobile"], person: "Reem Al-Otaibi" },
  // Executive
  { username: "director", password: "dir123", role: "Support Services Director", dept: "executive", apps: ["web"], person: "Eng. Ahmed Al-Kathiri" },
  { username: "ssacct", password: "ssacct123", role: "Support Services Accountant", dept: "executive", apps: ["web"], person: "Abdullah Al-Zulfah" },
  { username: "execdir", password: "exec123", role: "Executive Director of Operations", dept: "executive", apps: ["web"], person: "Eng. Abdulaziz Al-Sudairi" },
  // Support service desk — proposed roles (KFMC supplied no Support forms or job titles yet).
  { username: "scoord", password: "scoord123", role: "Support Coordinator", dept: "executive", apps: ["web", "mobile"], person: "Noura Al-Faraj" },
  { username: "stech", password: "stech123", role: "Support Technician", dept: "executive", apps: ["mobile", "web"], person: "Waleed Al-Enezi" },
]

export const deptOf = (id: DeptId) => departments.find((d) => d.id === id) || departments[0]
export const rolesOf = (dept: DeptId) => accounts.filter((a) => a.dept === dept)
export const accountFor = (role: string) => accounts.find((a) => a.role === role)

/** Demo helper: remember what to reopen after switching to the account that must act next. */
export const pendingOpenKey = "kfmc-pending-open"
export function rememberOpen(kind: "form" | "request", id: string, hash: string) {
  sessionStorage.setItem(pendingOpenKey, JSON.stringify({ kind, id }))
  window.history.replaceState(null, "", `#${encodeURIComponent(hash)}`)
}
/** Read (without consuming — StrictMode runs state initializers twice) the record to reopen. */
export function takePendingOpen(kind: "form" | "request"): string | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(pendingOpenKey) || "null")
    return p?.kind === kind ? p.id : null
  } catch {
    return null
  }
}
export const clearPendingOpen = () => sessionStorage.removeItem(pendingOpenKey)
