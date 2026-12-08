import { ssConfig } from "./ss-config"
import { foodConfig } from "./food-config"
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
    name: "Catering",
    nameAr: "الإعاشة",
    unit: "Catering Services · Food Safety Section",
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
  /** Workflow stage the role belongs to; roles are listed in workflow order. */
  stage?: string
  apps: AppKind[]
  /** Display name used for signatures and "assigned to me" filters. */
  person: string
  /** Defaults used to pre-fill form headers (site, hospital, ward…). */
  profile?: Record<string, string>
}

const allAccounts: Account[] = [
  // ── Housekeeping · in workflow order ──
  { username: "cleaner", password: "clean123", role: "Cleaner", dept: "housekeeping", stage: "Cleaning & sign-off chain", apps: ["mobile"], person: "Sara Ahmed" },
  { username: "teamlead", password: "lead123", role: "Team Leader", dept: "housekeeping", stage: "Cleaning & sign-off chain", apps: ["mobile", "web"], person: "Khalid Al-Otaibi", profile: { hospital: "Main Hospital", floor: "Floor 4", ward: "Ward 4A" } },
  { username: "supervisor", password: "sup123", role: "Supervisor", dept: "housekeeping", stage: "Cleaning & sign-off chain", apps: ["web", "mobile"], person: "Faisal Al-Harbi" },
  { username: "gensup", password: "gs123", role: "General Supervisor", dept: "housekeeping", stage: "Cleaning & sign-off chain", apps: ["web"], person: "Tariq Al-Zahrani" },
  { username: "hkhead", password: "head123", role: "Housekeeping Section Head", dept: "housekeeping", stage: "Cleaning & sign-off chain", apps: ["web"], person: "Madeah Al-Shehri" },
  { username: "ops", password: "ops123", role: "Operations Manager", dept: "housekeeping", stage: "Cleaning & sign-off chain", apps: ["web"], person: "Reem Al-Salem" },
  { username: "nurse", password: "nurse123", role: "Charge Nurse", dept: "housekeeping", stage: "Discharge & room readiness", apps: ["web"], person: "Grace Mendoza" },
  { username: "uvtech", password: "uv123", role: "Disinfection Technician", dept: "housekeeping", stage: "Discharge & room readiness", apps: ["web"], person: "Ibrahim Yusuf" },
  { username: "ipc", password: "ipc123", role: "Infection Control Practitioner", dept: "housekeeping", stage: "Discharge & room readiness", apps: ["web"], person: "Dr. Salma Al-Rashidi" },
  { username: "storekeeper", password: "store123", role: "Storekeeper", dept: "housekeeping", stage: "Support", apps: ["web"], person: "Layla Al-Mansour" },
  { username: "guard", password: "guard123", role: "Guard", dept: "housekeeping", stage: "Support", apps: ["mobile"], person: "Omar Hassan" },
  { username: "admin", password: "admin123", role: "QBS Admin", dept: "housekeeping", stage: "Support", apps: ["web"], person: "Nasser Al-Qahtani" },
  // ── Housing · in workflow order ──
  { username: "resident", password: "res123", role: "Resident", dept: "housing", stage: "Request & approval · 8.5 → 8.15", apps: ["mobile"], person: "Lina Haddad" },
  { username: "hcoord", password: "coord123", role: "Housing Coordinator", dept: "housing", stage: "Request & approval · 8.5 → 8.15", apps: ["web"], person: "Hessa Al-Dossary" },
  { username: "hsup", password: "hsup123", role: "Housing Supervisor", dept: "housing", stage: "Request & approval · 8.5 → 8.15", apps: ["web", "mobile"], person: "Mansour Al-Ghamdi" },
  { username: "hplan", password: "plan123", role: "Planning Unit Head", dept: "housing", stage: "Request & approval · 8.5 → 8.15", apps: ["web"], person: "Bandar Al-Rashid" },
  { username: "hchair", password: "chair123", role: "HPRR Dept. Chairperson", dept: "housing", stage: "Request & approval · 8.5 → 8.15", apps: ["web"], person: "Dr. Mona Al-Saud" },
  { username: "hadmin", password: "hadmin123", role: "Housing Admin. Chairperson", dept: "housing", stage: "Request & approval · 8.5 → 8.15", apps: ["web"], person: "Abdulrahman Al-Shehri" },
  { username: "hmaint", password: "maint123", role: "Maintenance Supervisor", dept: "housing", stage: "Make-ready & handover", apps: ["mobile", "web"], person: "Yasser Al-Harthi" },
  { username: "hr", password: "hr123", role: "HR / Recruitment Office", dept: "housing", stage: "Movement to HR", apps: ["web"], person: "Nadia Al-Mutairi" },
  // ── Catering · in workflow order ──
  { username: "dietitian", password: "diet456", role: "Clinical Dietitian", dept: "food", stage: "Patient meals", apps: ["web", "mobile"], person: "Reem Al-Otaibi" },
  { username: "wardnurse", password: "ward123", role: "Ward Nurse", dept: "food", stage: "Patient meals", apps: ["mobile"], person: "Fatima Al-Zahrani" },
  { username: "diettech", password: "diet123", role: "Diet Technician", dept: "food", stage: "Patient meals", apps: ["mobile", "web"], person: "Mariam Al-Juhani" },
  { username: "server", password: "serve123", role: "Food Server", dept: "food", stage: "Patient meals", apps: ["mobile"], person: "Joseph Mathew" },
  { username: "nutsup", password: "nut123", role: "Nutrition Supervisor", dept: "food", stage: "Patient meals", apps: ["mobile", "web"], person: "Aisha Al-Qarni", profile: { hospital: "Maternity Hospital" } },
  { username: "formula", password: "formula123", role: "Formula Room Technician", dept: "food", stage: "Patient meals", apps: ["mobile", "web"], person: "Rana Al-Fayez" },
  { username: "fstore", password: "fstore123", role: "Food Storekeeper", dept: "food", stage: "Kitchen & stores", apps: ["mobile", "web"], person: "Imran Sheikh" },
  { username: "chef", password: "chef123", role: "Head Chef", dept: "food", stage: "Kitchen & stores", apps: ["mobile", "web"], person: "Chef Ramesh Kumar", profile: { site: "Kitchen" } },
  { username: "cafe", password: "cafe123", role: "Cafeteria Supervisor", dept: "food", stage: "Kitchen & stores", apps: ["mobile", "web"], person: "Vikram Nair", profile: { site: "Cafeteria" } },
  { username: "fsteam", password: "fst123", role: "Food Safety Team", dept: "food", stage: "Kitchen & stores", apps: ["mobile", "web"], person: "Joy Santos", profile: { site: "Kitchen" } },
  { username: "fss", password: "fss123", role: "Food Safety Specialist", dept: "food", stage: "Sign-off chain", apps: ["web", "mobile"], person: "Hanan Al-Buraidi" },
  { username: "fso", password: "fso123", role: "Food Safety Officer", dept: "food", stage: "Sign-off chain", apps: ["web", "mobile"], person: "Sameer Qureshi" },
  { username: "apm", password: "apm123", role: "Asst. Project Manager", dept: "food", stage: "Sign-off chain", apps: ["web"], person: "Rami Khoury" },
  { username: "smeh", password: "smeh123", role: "Contractor Project Manager", dept: "food", stage: "Sign-off chain", apps: ["web"], person: "Ahmed Azab" },
  { username: "fsection", password: "fsec123", role: "Food Safety Section", dept: "food", stage: "Sign-off chain", apps: ["web"], person: "Ahlam Al-Qahtani" },
  { username: "fnhead", password: "fnhead123", role: "KFMC Head of F&N Section", dept: "food", stage: "Sign-off chain", apps: ["web"], person: "Dr. Nawal Al-Harbi" },
  { username: "fmaint", password: "fmaint123", role: "Maintenance Technician", dept: "food", stage: "Support & finance", apps: ["mobile", "web"], person: "Sanjay Pillai" },
  { username: "pest", password: "pest123", role: "Pest Control Contractor", dept: "food", stage: "Support & finance", apps: ["mobile", "web"], person: "Rashid Pest Control" },
  { username: "smehacct", password: "acct123", role: "Contractor Accountant", dept: "food", stage: "Support & finance", apps: ["web"], person: "Mahmoud Saeed" },
  // ── Support Services Management · in workflow order ──
  { username: "zahranacct", password: "zah123", role: "Zahran Contract Accountant", dept: "executive", stage: "Extract & approval chain", apps: ["web"], person: "Sameh Fawzi" },
  { username: "ssacct", password: "ssacct123", role: "Support Services Accountant", dept: "executive", stage: "Extract & approval chain", apps: ["web"], person: "Abdullah Al-Zulfah" },
  { username: "director", password: "dir123", role: "Support Services Director", dept: "executive", stage: "Extract & approval chain", apps: ["web"], person: "Eng. Ahmed Al-Kathiri" },
  { username: "execdir", password: "exec123", role: "Executive Director of Operations", dept: "executive", stage: "Extract & approval chain", apps: ["web"], person: "Eng. Abdulaziz Al-Sudairi" },
  { username: "quality", password: "qic123", role: "Quality / Infection Control Officer", dept: "executive", stage: "Oversight", apps: ["web"], person: "Dr. Huda Al-Anazi" },
  { username: "contracts", password: "ca123", role: "Contract Administrator", dept: "executive", stage: "Oversight", apps: ["web"], person: "Majed Al-Harbi" },
  { username: "scoord", password: "scoord123", role: "Support Coordinator", dept: "executive", stage: "Service desk", apps: ["web", "mobile"], person: "Noura Al-Faraj" },
  { username: "stech", password: "stech123", role: "Support Technician", dept: "executive", stage: "Service desk", apps: ["mobile", "web"], person: "Waleed Al-Enezi" },
]

/** Roles behind a KFMC flag (Food v2): the Cafeteria Supervisor post, and the Food Safety Officer when merged with the Specialist. */
export const accounts: Account[] = allAccounts.filter((a) => !(a.role === "Cafeteria Supervisor" && !foodConfig().cafeteriaSupervisor) && !(a.role === "Food Safety Officer" && foodConfig().mergeFso) && !(a.role === "Quality / Infection Control Officer" && !ssConfig().qualityOfficer) && !(a.role === "Contract Administrator" && !ssConfig().contractAdmin))
export const deptOf = (id: DeptId) => departments.find((d) => d.id === id) || departments[0]
export const rolesOf = (dept: DeptId) => accounts.filter((a) => a.dept === dept)
/** One line under each stage heading. */
export const stageNotes: Record<string, string> = {
  "Cleaning & sign-off chain": "Daily cleaning by the Zahran crew, checked up the chain to KFMC",
  "Discharge & room readiness": "Ward requests the discharge clean, UV / fumigation, infection-control release",
  "Request & approval · 8.5 → 8.15": "Resident request through the five signatures",
  "Make-ready & handover": "Unit prepared, inspected and handed over",
  "Movement to HR": "Movements sent to the Recruitment Office",
  "Patient meals": "Diet order → tray → ward delivery → evaluation",
  "Kitchen & stores": "Receiving, production and service — the form owners",
  "Sign-off chain": "Contractor review, then KFMC approval",
  "Extract & approval chain": "Contractor extract → SS Accountant → Director → Executive Director",
  "Oversight": "Compliance, infection control and contracts",
  "Service desk": "Proposed roles — Pending KFMC confirmation",
}
/** A department's roles grouped by workflow stage, in order. */
export function roleGroups(dept: DeptId, list: Account[] = accounts) {
  const groups: { stage: string; accounts: Account[] }[] = []
  list.filter((a) => a.dept === dept).forEach((a) => {
    const stage = a.stage || "Other"
    const g = groups.find((x) => x.stage === stage)
    if (g) g.accounts.push(a)
    else groups.push({ stage, accounts: [a] })
  })
  return groups
}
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
