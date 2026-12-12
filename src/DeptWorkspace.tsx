import { useHashPage } from "./ui/useHashPage"
import { NoAccess } from "./ui"
import { useEffect, useRef, useState, type ReactNode } from "react"
import Icon, { type IconName } from "./Icon"
import { accountFor, deptOf, rememberOpen, roleGroups, rolesOf, type DeptId } from "./departments"
import FormsModule, { useForms } from "./FormsModule"
import FormAdmin from "./FormAdmin"
import { isFormAdmin } from "./forms-data"
import { FormsSummary, MonthlyExtract, extractChain, extractTotals, loadExtract } from "./FoodViews"
import {
  DailyReportView,
  HousingDashboard,
  MovementsView,
  RequestsView,
  ResidentHome,
  ResidentsView,
  UtilitiesView,
  NoticesView,
  unreadFor,
  UnitsView,
  WaitingListView,
  overdueEvacuations,
  useHousing,
} from "./HousingViews"
import { DocumentsView, HousingAuditView, HrDashboard, HrInboxView, MaintDashboard, MaintenanceView, ReportsView, SettingsView, UnitWorkView } from "./HousingExtras"
import { R_HR, R_MAINT, R_RESIDENT, actsOn, isLive, type RequestKind } from "./housing-data"
import { housingNav } from "./housing-rules"
import { CommandDashboard, ComplianceNCView, ContractorStrip, ContractsView, MyWorkView, DailySummaries, EscalationsView, ExecutiveSummary, ExtractsHub, FinanceDashboard, FoodKpisView, HkExtractView, HkOperationsView, ManagementPack, PaymentCertificates, PenaltiesView, SSApprovalsInbox, SSSettings, ScorecardsView, ssNav } from "./SupportViews"
import { CafeteriaView, EventLog, FoodSettings, OverdueSignoffs, StaffRegisterView } from "./FoodV2Views"
import Select from "./Select"
import { LangSwitch, NetSwitch } from "./TopbarTools"
import { GuideButton, announce } from "./Guide"
import { isAr, t as tr, tf } from "./i18n"
import { DeptActionBar, SUPPORT_ALIAS, supportNav } from "./SSOpsViews"
import { ContractorsScreen, ContractsScreen, DocumentsScreen, MasterDataScreen } from "./SSMasterViews"
import { Crumbs, DemoChip, SideNav, UserMenu, useRail } from "./ui/Shell"
import { KpiCard, NeedsYouNow, homeSentence, needsOverdue, needsTotal, type Need } from "./ui"
import HousingMasterView from "./HousingMaster"
import { directorNeeds, myInbox } from "./SupportViews"
import { redList } from "./ss-data"
import { resetDemo, AuditLogView, CorrectiveActionsView, DemoBanner, EngineBell, useRoleNeeds, MyWorkOrders, MyApprovalsView, MyTasksView, ServiceDeskView, collectApprovals, hasApprovals, hasTasks, type Ctx } from "./SharedViews"
import { OPEN_EVENT, OPEN_KEY, isOverdue, ncrOpen, taskDone, useEngine, type EngineDept, type OpenTarget } from "./engine"
import { templateById } from "./forms-data"
import { ComplianceView, ContractorsView, ExecutiveDashboard, GlobalSearch } from "./GlobalViews"
import CalendarView from "./CalendarView"
import { CateringReport, DailyOperationView, EquipmentRegister, MenuRoundView, MenusView, MonitoringCentre, PatientsView, ProductionBoard, StoresView, TraysView } from "./CateringViews"
import { MyWardView, TodayView } from "./TodayViews"
import { demoMode } from "./ss-config"
import { FOOD_MENU } from "./food-menu"

type Props = {
  dept: Exclude<DeptId, "housekeeping">
  role: string
  person: string
  mobile: boolean
  onSwitch: (kind: "web" | "mobile") => void
  onSignOut: () => void
  onRoleChange: (role: string) => void
}
type NavItem = { key: string; label: string; icon: IconName; intro: string }

const NAV: Record<string, NavItem> = {
  Dashboard: { key: "Dashboard", label: "Dashboard", icon: "home", intro: "" },
  Today: { key: "Today", label: "Today", icon: "home", intro: "What needs you next — each card is one action with its due time and opens the exact record." },
  "My Ward": { key: "My Ward", label: "My ward", icon: "people", intro: "Your ward's beds: diet, allergies, NPO and isolation flags, today's tray per meal, and what you need to acknowledge." },
  "Menu Round": { key: "Menu Round", label: "Menu round", icon: "clipboard", intro: "Bedside menu round: each patient chooses from the dishes allowed for their diet and allergies, until the cut-off." },
  Units: { key: "Units", label: "Housing Units", icon: "building", intro: "Housing master data as a hierarchy — site, group, building, floor, unit, room and bed — with occupancy rolled up at every level." },
  Residents: { key: "Residents", label: "Residents", icon: "people", intro: "Resident master data: KFMC ID, position, nationality, contract and current unit." },
  Requests: { key: "Requests", label: "Requests & Approvals", icon: "clipboard", intro: "Accommodation, relocation (Form 8.5) and evacuation (Form 8.3) requests moving through each approval stage." },
  "Waiting List": { key: "Waiting List", label: "Waiting List", icon: "clock", intro: "MAXIMO waiting list ranked by score, with planned units, done plans and plans rejected by residents." },
  Movements: { key: "Movements", label: "Movement Log", icon: "arrow", intro: "New arrivals, live-ins, relocations, live-outs and final exits." },
  Notifications: { key: "Notifications", label: "Notifications", icon: "bell", intro: "Copies of approved accommodation and relocation forms sent to the cc list, and notices to residents." },
  "Daily Report": { key: "Daily Report", label: "Housing Daily Report", icon: "report", intro: "Per-hospital daily report in the same Masterlist + Movement format the housing groups send today." },
  Forms: { key: "Forms", label: "Food Safety Records", icon: "clipboard", intro: "HACCP CCP / OPRP and PRP records with critical limits and the Inspected → Noted → Reviewed → Approved chain." },
  "Form Admin": { key: "Form Admin", label: "Forms", icon: "menu", intro: "Form templates, revisions, sign-off chains and who can fill, view or sign each form." },
  Extract: { key: "Extract", label: "Catering Extract", icon: "trend", intro: "Monthly catering extract: meal counts × contract prices, penalties and deductions, and the payment sign-off chain." },
  "HK Forms": { key: "HK Forms", label: "Housekeeping Checklists", icon: "clipboard", intro: "Official Zahran / KFMC housekeeping checklists and their sign-off status." },
  "Food Forms": { key: "Food Forms", label: "Food Safety Records", icon: "clipboard", intro: "Catering HACCP records across the kitchen, stores and wards." },
  Housing: { key: "Housing", label: "Housing Overview", icon: "building", intro: "Occupancy, requests and evacuations across all housing groups." },
  "My Tasks": { key: "My Tasks", label: "My Tasks", icon: "tasks", intro: "Everything you must do, from the form schedule, returned forms, findings and events. Every task links to its source record." },
  "My Approvals": { key: "My Approvals", label: "My Approvals", icon: "inbox", intro: "Everything waiting for your decision, across departments: form sign-offs, housing stages, certifications, NCR and work verifications." },
  "Corrective Actions": { key: "Corrective Actions", label: "Corrective Actions", icon: "alert", intro: "Non-conformities raised automatically from failed readings, steps not done and inspection findings: correction, repeat measurement and KFMC verification." },
  "Service Desk": { key: "Service Desk", label: "Service Desk", icon: "wrench", intro: "Service requests and work orders between departments, with assignment, response targets, completion evidence and verification." },
  "Daily Operation": { key: "Daily Operation", label: "Daily Operation", icon: "calendar", intro: "Today's Daily Catering Operation: meal sessions, diet demand, the release plan that creates every task once, and kitchen readiness." },
  "Production Board": { key: "Production Board", label: "Production Board", icon: "grid", intro: "One card per batch. A batch is released only when the readings its recipe needs are on the official forms, within limit and verified." },
  "Trays & Distribution": { key: "Trays & Distribution", label: "Trays & Distribution", icon: "arrow", intro: "Trays planned from the diet orders: assembly with a diet re-check, verification, trolley dispatch, delivery or not served, and collection." },
  "Catering Report": { key: "Catering Report", label: "Daily Catering Report", icon: "report", intro: "Planned vs served meals, batches, missing readings, open tasks, findings, waste and approvals — every line opens its records." },
  "Patients & Diets": { key: "Patients & Diets", label: "Patients & Diets", icon: "people", intro: "Synthetic patient diet orders, the selective menu worklist and the diet manual." },
  "Menus & Recipes": { key: "Menus & Recipes", label: "Menus & Recipes", icon: "menu", intro: "Cycle menu and standard recipes with the checks each dish needs. Samples until KFMC supplies the approved menu." },
  "Stores & Inventory": { key: "Stores & Inventory", label: "Stores & Inventory", icon: "box", intro: "Stock lots by location with expiry: receiving (accept / reject / quarantine), first-expiry-first-out issues and exceptions." },
  "Monitoring Centre": { key: "Monitoring Centre", label: "Monitoring Centre", icon: "shield", intro: "Food safety monitoring: CCP, OPRP, hygiene and food-quality records, deviations and what is waiting for verification." },
  "Equipment & Calibration": { key: "Equipment & Calibration", label: "Equipment & Calibration", icon: "activity", intro: "Cold rooms with today's readings and work orders, thermometer calibration and custody, and the 2026 PPM plan." },
  Calendar: { key: "Calendar", label: "Calendar", icon: "calendar", intro: "Your week: tasks with due times, the PPM plan, catering days, discharges, housing move-ins and month end. Each entry opens its record." },
  Contractors: { key: "Contractors", label: "Contractors", icon: "people", intro: "Contractor profiles, obligations and monthly scorecards from the records: KPIs, SLAs, open findings and repeated failures." },
  Compliance: { key: "Compliance", label: "Compliance & Audits", icon: "shield", intro: "The month's audit pack: every official form, its records, sign-off state, out-of-limit values and audit trail. Every number opens its records." },
  Utilities: { key: "Utilities", label: "Utilities", icon: "trend", intro: "Monthly utility charges per unit — electricity, water, sewage, gas and any other type Housing bills. A resident with unpaid bills is not cleared at evacuation (Housing terms 8.10 §6)." },
  "Unit Work": { key: "Unit Work", label: "Make-ready & Inspections", icon: "wrench", intro: "Units being made ready (checklist with photos), check-out inspections after a move-out, and evacuation inspections (Form 8.3)." },
  Maintenance: { key: "Maintenance", label: "Maintenance Requests", icon: "wrench", intro: "Residents' maintenance requests: routed to the Maintenance Supervisor, assigned to a technician, confirmed and rated by the resident." },
  Documents: { key: "Documents", label: "My Documents", icon: "clipboard", intro: "Iqama, family card, contract and marriage certificate with expiry dates. You get a reminder 30 days before a document expires." },
  "HR Inbox": { key: "HR Inbox", label: "HR Inbox", icon: "inbox", intro: "Movements sent by Housing: acknowledge each record or send a query back. Exit rows carry the damage value and clearance status." },
  Reports: { key: "Reports", label: "Housing Reports", icon: "trend", intro: "Occupancy trend, vacancy aging, make-ready turnaround, request cycle time, waiting days and monthly movements — each exportable to Excel." },
  Settings: { key: "Settings", label: "Rules & Settings", icon: "menu", intro: "Eligibility rules, stage targets (SLA) on the Sunday–Thursday week, holidays and the damage price list." },
  "Approvals Inbox": { key: "Approvals Inbox", label: "Approvals Inbox", icon: "inbox", intro: "Everything waiting for your signature from any department: extracts, Housing overrides and unlocks, damage and penalty waivers, high-value maintenance." },
  "Compliance & NCs": { key: "Compliance & NCs", label: "Compliance & Non-conformities", icon: "alert", intro: "One list for all departments: Food HACCP breaches, Housekeeping findings and Housing SLA breaches — owner, due date, corrective action, evidence and verification." },
  Escalations: { key: "Escalations", label: "Escalations", icon: "trend", intro: "The red list and every escalation on the event bus: signer overdue → supervisor → department head → Director → Executive Director." },
  Scorecards: { key: "Scorecards", label: "Contractor Scorecards", icon: "trend", intro: "Monthly score per contractor from live records; it fills the extract's performance-evaluation penalties." },
  Contracts: { key: "Contracts", label: "Contracts", icon: "clipboard", intro: "One card per contract: value, period, price list, penalty table and contractor documents with expiry alerts." },
  Extracts: { key: "Extracts", label: "Monthly Extracts", icon: "report", intro: "Every contract's monthly extract on the same chain model, with period close." },
  "HK Extract": { key: "HK Extract", label: "Housekeeping Extract", icon: "report", intro: "Zahran housekeeping monthly extract: manpower statement, scorecard deduction, penalties, certification by the Housekeeping Section Head and the payment certificate." },
  Penalties: { key: "Penalties", label: "Penalties & Waivers", icon: "alert", intro: "Fines per contract and the waivers or disputes raised by contractors." },
  "Payment Certificates": { key: "Payment Certificates", label: "Payment Certificates", icon: "report", intro: "Approved extracts with their bilingual payment certificate for Finance." },
  "HK Operations": { key: "HK Operations", label: "Housekeeping Operations", icon: "grid", intro: "Read-only: task board, service requests, staffing and shift coverage, stock alerts." },
  "Food KPIs": { key: "Food KPIs", label: "Food Patient-meal KPIs", icon: "activity", intro: "Read-only patient-meal KPIs from live records." },
  "Housing Requests": { key: "Housing Requests", label: "Housing Requests", icon: "clipboard", intro: "Read-only Housing request pipeline: every request with its stage and time limit." },
  "Management Pack": { key: "Management Pack", label: "Management Pack", icon: "report", intro: "Monthly management pack across all departments — print / PDF or Excel." },
  "Daily Summaries": { key: "Daily Summaries", label: "Daily Summaries", icon: "report", intro: "Housekeeping and Food daily summaries." },
  "SS Settings": { key: "SS Settings", label: "Settings", icon: "menu", intro: "DEMO_MODE, optional roles, VAT base, thresholds." },
  Cafeteria: { key: "Cafeteria", label: "Cafeteria & Staff Meals", icon: "people", intro: "Staff-meal entitlement by KFMC ID — started and ended by Housing movements — and the on-duty meal count that feeds the extract." },
  "Staff Register": { key: "Staff Register", label: "Staff Register", icon: "people", intro: "Food handlers without a login, kept in the shared People Master: shift, contractor, health-certificate expiry and the last hygiene check." },
  "Food Settings": { key: "Food Settings", label: "Food Settings", icon: "menu", intro: "The KFMC role flags (Cafeteria Supervisor post, Food Safety Officer merge, executive threshold) and the form ownership matrix." },
  "Housing Audit": { key: "Housing Audit", label: "Audit Trail", icon: "activity", intro: "Every housing action — who, when, old → new value and comment. Append-only." },
  "My Work": { key: "My Work", label: "My Work", icon: "inbox", intro: "Everything waiting for you: approvals and waivers, service desk requests, findings and draft penalty lines." },
  Findings: { key: "Findings", label: "Inspections & Findings", icon: "alert", intro: "One list of findings from every department: contractor correction, KFMC verification, closed or reopened — and the penalty line a finding creates on the next extract." },
  "Documents & Expiry": { key: "Documents & Expiry", label: "Documents & Expiry", icon: "clipboard", intro: "Contractor CR, tax, GOSI, chamber, guarantee and insurance documents. Alerts at 30, 14 and 7 days; an expired document blocks the contractor's extract." },
  "Master Data": { key: "Master Data", label: "Master Data", icon: "grid", intro: "Price lists, manpower plan, penalty tables, KPI definitions, SLA targets, service catalogue and teams — versioned, with Confirmed / Pending status and an audit of every change." },
  "Audit Log": { key: "Audit Log", label: "Audit Log", icon: "activity", intro: "Every create, submit, sign, return, assign and close, with who, when, old → new and the reason." },
}
/** Department accent strip (UI redesign §3.1): thin strip and icon only. */
const DEPT_ACCENT: Record<string, string> = { housekeeping: "var(--dept-housekeeping)", housing: "var(--dept-housing)", food: "var(--dept-catering)", executive: "var(--dept-support)" }
const SUPPORT_DESK = ["Support Coordinator", "Support Technician"]
/** "My work" group shown to roles that have tasks or decisions. */
const myWork = (role: string) => {
  const items = [...(hasTasks(role) ? ["My Tasks"] : []), ...(hasApprovals(role) ? ["My Approvals"] : []), ...(role !== "Resident" ? ["Calendar"] : [])]
  return items.length ? [{ label: "My work", items }] : []
}

const FOOD_GROUP: Record<string, string> = {
  Today: "Overview", "My Ward": "Overview", "Menu Round": "Overview",
  "My Tasks": "My work", "My Approvals": "My work", Calendar: "My work",
  "Daily Operation": "Daily operation", "Production Board": "Daily operation", "Trays & Distribution": "Daily operation", "Catering Report": "Daily operation",
  "Patients & Diets": "Patients & stores", "Menus & Recipes": "Patients & stores", "Stores & Inventory": "Patients & stores", Cafeteria: "Patients & stores",
  "Monitoring Centre": "Food safety", Forms: "Food safety", "Corrective Actions": "Food safety", "Equipment & Calibration": "Food safety", "Staff Register": "Food safety",
  "Service Desk": "Service", Extract: "Contract",
  "Form Admin": "Settings", "Food Settings": "Settings", "Audit Log": "Settings",
}
function foodNav(role: string): { label: string; items: string[] }[] {
  const base = FOOD_MENU[role] || ["Today", "My Tasks"]
  const web = Boolean(accountFor(role)?.apps.includes("web"))
  // Calendar and Service Desk stay available to every web role; form admins keep the form builder.
  const keys = [...new Set([...base, ...(web ? ["Calendar", "Service Desk"] : []), ...(web && isFormAdmin("food", role) ? ["Form Admin"] : [])])]
  const order = ["Overview", "My work", "Daily operation", "Patients & stores", "Food safety", "Service", "Contract", "Settings"]
  if (!web) return [{ label: "My work", items: base }]
  return order.map((label) => ({ label, items: keys.filter((k) => FOOD_GROUP[k] === label).sort((a, b) => keys.indexOf(a) - keys.indexOf(b)) })).filter((g) => g.items.length)
}

function navFor(dept: Props["dept"], role: string): { label: string; items: string[] }[] {
  // Housing: built from the permission matrix — a role never sees a screen it can't use.
  // Calendar is for every role but Residents (Round 3); it sits next to the first group's home item.
  if (dept === "housing") return housingNav(role).map((g, i) => (i === 0 && role !== "Resident" && !g.items.includes("Calendar") ? { ...g, items: [...g.items.slice(0, 1), "Calendar", ...g.items.slice(1)] } : g))
  if (dept === "food") return foodNav(role)
  if (dept === "executive") { const sup = supportNav(role); if (sup) return sup }
  const ss = ssNav(role)
  if (ss) return ss
  if (SUPPORT_DESK.includes(role)) return [{ label: "Overview", items: ["Dashboard"] }, ...myWork(role), { label: "Support services", items: ["Service Desk", "Corrective Actions", ...(role === "Support Coordinator" ? ["Contractors"] : [])] }]
  return [
    { label: "Overview", items: ["Dashboard"] },
    ...myWork(role),
    { label: "Departments", items: ["HK Forms", "Food Forms", "Catering Report", "Housing"] },
    { label: "Quality & service", items: ["Corrective Actions", "Service Desk"] },
    { label: "Contracts & reports", items: ["Extract", "Contractors", "Daily Report"] },
    { label: "Administration", items: ["Compliance", "Audit Log"] },
  ]
}

/** Landing screen: Today (catering), the dashboard, or the role's first screen. */
const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening" }
const home = (items: string[]) => (items.includes("Today") ? "Today" : items.includes("Dashboard") ? "Dashboard" : items[0])

export default function DeptWorkspace({ dept, role, person, mobile, onSwitch, onSignOut, onRoleChange }: Props) {
  const info = deptOf(dept)
  const groups = navFor(dept, role)
  const items = groups.flatMap((g) => g.items)
  const viaRecord = useRef(false)
  const [active, setActive, denied, clearDenied] = useHashPage((p) => items.includes(p), () => home(items), (p) => p, () => {
    // A record waiting to be opened (from a notification or link) opens Food Safety Records even when it is off the menu.
    const pending = (() => { try { return JSON.parse(sessionStorage.getItem(OPEN_KEY) || "null") as OpenTarget | null } catch { return null } })()
    if (dept === "food" && pending && (pending.type === "form" || pending.type === "start") && !items.includes("Forms")) { viaRecord.current = true; return "Forms" }
    return undefined
  })
  const [toast, setToast] = useState("")
  const [rail, toggleRail] = useRail()
  const [navOpen, setNavOpen] = useState(false)
  const [menu, setMenu] = useState(false)
  const [intent, setIntent] = useState<RequestKind | undefined>()
  const [reqFilter, setReqFilter] = useState<string | undefined>()
  const [reqSeq, setReqSeq] = useState(0)
  const [housing, saveHousing] = useHousing()
  const [forms] = useForms()
  const engine = useEngine()
  const engineDept: EngineDept = dept === "executive" ? "support" : dept
  // Tasks, approvals and notifications open records that live on other screens of this workspace.
  useEffect(() => {
    const go = (e: Event) => {
      const target = (e as CustomEvent<OpenTarget>).detail
      const formDept = target.type === "form" ? templateById(forms.records.find((r) => r.id === target.id)?.templateId || "")?.dept : undefined
      const screen =
        target.type === "housing" ? (rememberOpen("request", target.id, "Requests"), "Requests")
        : target.type === "operation" ? (items.includes("Daily Operation") ? "Daily Operation" : "Today")
        : target.type === "trolley" ? "Trays & Distribution"
        : target.type === "batch" ? "Production Board"
        : target.type === "ncr" ? (items.includes("Corrective Actions") ? "Corrective Actions" : "Today")
        : target.type === "request" ? "Service Desk"
        : target.type === "task" ? (items.includes("My Tasks") ? "My Tasks" : items.includes("Today") ? "Today" : "My Approvals")
        : target.type === "form" || target.type === "start" ? (dept === "food" ? "Forms" : dept === "executive" ? (formDept === "housekeeping" ? "HK Forms" : "Food Forms") : "")
        : ""
      // Food Safety Records is not on every menu, but a record opened from a task or sign-off still opens in it.
      if (screen === "Forms" && dept === "food" && !items.includes(screen)) { viaRecord.current = true; setActive(screen) }
      else if (screen && items.includes(screen)) { viaRecord.current = false; setActive(screen) }
    }
    window.addEventListener(OPEN_EVENT, go)
    return () => window.removeEventListener(OPEN_EVENT, go)
  }, [items.join(), forms])
  useEffect(() => {
    if (!items.includes(active) && !(active === "Forms" && viaRecord.current)) setActive(home(items))
    if (active !== "Forms") viaRecord.current = false
  }, [role, active])
  useEffect(() => {
    if (active !== "Requests") { setIntent(undefined); setReqFilter(undefined) }
  }, [active])
  useEffect(() => {
    if (!toast) return
    announce(toast)
    const t = setTimeout(() => setToast(""), 3500)
    return () => clearTimeout(t)
  }, [toast])
  const commitHousing = (next: typeof housing, msg: string) => {
    saveHousing(next)
    setToast(msg)
  }
  /** Food v2: owners see "My forms today", followers "Waiting for my signature". */
  const FOOD_LABELS: Record<string, string> = { "My Tasks": "My forms today", "My Approvals": "Waiting for my signature" }
  const labelOf = (key: string) => (dept === "food" && FOOD_LABELS[key]) || NAV[key].label
  /** Short names for the phone's bottom tab bar. */
  const TAB_SHORT: Record<string, string> = { Today: "Today", "My Ward": "My ward", "Menu Round": "Menu", Dashboard: "Home", "My Tasks": dept === "food" ? "Forms" : "Tasks", "My Approvals": "Sign-offs", "Trays & Distribution": "Trays", "Patients & Diets": "Patients", "Unit Work": "Make-ready", "Maintenance": "Repairs", Documents: "Documents", Notifications: "Alerts", Requests: "Requests", "Daily Operation": "Day plan", "Production Board": "Production", Calendar: "Calendar" }
  const tabLabel = (key: string) => TAB_SHORT[key] || labelOf(key).replace(/^My /, "").split(" ")[0]
  const nav0 = NAV[active] || NAV.Dashboard
  const nav = { ...nav0, label: labelOf(nav0.key) }
  const accounts = rolesOf(dept)
  const actor = { role, person }
  const meId = housing.residents.find((r) => r.name === person)?.id
  const housingQueue = housing.requests.filter((q) => actsOn(q, role, meId)).length
  const unreadNotices = dept === "housing" ? unreadFor(housing, role, person) : 0
  /** "Requests?overdue" opens the Requests list on a filter. */
  const go = (m: string) => {
    const [key, filter] = m.split("?")
    setReqFilter(filter)
    if (key === "Requests") setReqSeq((n) => n + 1)
    setActive(key)
  }
  const openRequest = (id: string) => {
    const screen = dept === "executive" ? "Housing Requests" : "Requests"
    rememberOpen("request", id, screen)
    go(screen)
  }
  const housingBadge = (key: string) =>
    key === "Unit Work" ? housing.units.filter((u) => u.status === "Make-ready" || u.status === "Vacant – pending check-out").length + housing.requests.filter((q) => q.kind === "Evacuation" && q.status === "In progress" && q.stage === 1).length
    : key === "HR Inbox" ? housing.movements.filter((m) => m.sentToHR && !m.hr).length
    : key === "Maintenance" ? housing.maintenance.filter((m) => (role === R_MAINT ? m.status === "Submitted" || m.status === "Assigned" : role === R_RESIDENT ? m.residentId === meId && m.status === "Fixed" : false)).length
    : 0
  const approvals = items.includes("My Approvals") ? collectApprovals(engine, forms.records, role, setActive).length : 0
  const openNcrs = engine.ncrs.filter((n) => ncrOpen(n) && (n.ownerRole === role || n.assignee === role)).length
  const badge = (key: string) => (key === "Requests" ? housingQueue : key === "Notifications" ? unreadNotices : key === "My Approvals" ? approvals : key === "Corrective Actions" ? openNcrs : dept === "housing" ? housingBadge(key) : 0)
  // "Switch to <role> & …" shortcuts exist only in DEMO_MODE; outside it each blocked step offers "Notify <role>".
  const switchRole = demoMode() ? onRoleChange : undefined
  const ctx: Ctx = { role, person, dept: engineDept, mobile, onToast: setToast, onNavigate: (m: string) => setActive(!items.includes(m) && SUPPORT_ALIAS[m] && items.includes(SUPPORT_ALIAS[m]) ? SUPPORT_ALIAS[m] : m), onSwitchRole: switchRole }
  const allowed = items.includes(active) || (active === "Forms" && viaRecord.current)
  const shared = !allowed ? null
    : active === "Today" ? <TodayView key={role} {...ctx} />
    : active === "My Ward" ? <MyWardView key={role} {...ctx} />
    : active === "Menu Round" ? <MenuRoundView key={role} {...ctx} />
    : active === "My Tasks" ? <MyTasksView key={role} {...ctx} />
    : active === "My Approvals" ? <MyApprovalsView key={role} {...ctx} />
    : active === "Corrective Actions" ? <CorrectiveActionsView key={role} {...ctx} />
    : active === "Service Desk" ? <ServiceDeskView key={role} {...ctx} />
    : active === "Audit Log" ? <div className="ui-dash"><AuditLogView /><EventLog limit={30} /></div>
    : active === "Calendar" ? <CalendarView key={role} {...ctx} />
    : active === "Contractors" ? (dept === "executive" ? <ContractorsScreen ctx={ctx} /> : <ContractorsView key={role} {...ctx} />)
    : active === "Compliance" ? <ComplianceView key={role} {...ctx} />
    : active === "Daily Operation" ? <DailyOperationView key={role} {...ctx} />
    : active === "Production Board" ? <ProductionBoard key={role} {...ctx} />
    : active === "Trays & Distribution" ? <TraysView key={role} {...ctx} />
    : active === "Catering Report" ? <CateringReport key={role} {...ctx} />
    : active === "Patients & Diets" ? <PatientsView key={role} {...ctx} />
    : active === "Menus & Recipes" ? <MenusView {...ctx} />
    : active === "Stores & Inventory" ? <StoresView key={role} {...ctx} />
    : active === "Monitoring Centre" ? <MonitoringCentre key={role} {...ctx} />
    : active === "Equipment & Calibration" ? <EquipmentRegister ctx={ctx} />
    : null

  let content: ReactNode = shared
  if (shared) {
    /* shared screen */
  } else if (dept === "housing" && items.includes(active)) {
    if (active === "Dashboard") content = role === R_RESIDENT ? <ResidentHome db={housing} actor={actor} onNavigate={go} onOpenRequest={openRequest} onCreate={(kind) => { setIntent(kind); go("Requests") }} /> : role === R_HR ? <HrDashboard db={housing} onNavigate={go} /> : role === R_MAINT ? <MaintDashboard db={housing} onNavigate={go} /> : <HousingDashboard db={housing} role={role} onNavigate={go} onOpenRequest={openRequest} />
    else if (active === "Units") content = role === "Resident" ? <UnitsView db={housing} actor={actor} onSave={commitHousing} /> : <HousingMasterView db={housing} actor={actor} onSave={commitHousing} />
    else if (active === "Residents") content = <ResidentsView db={housing} actor={actor} onSave={commitHousing} />
    else if (active === "Requests") content = <RequestsView key={`${intent || "list"}-${reqSeq}`} db={housing} actor={actor} mobile={mobile} onSave={commitHousing} initialCreate={intent} initialFilter={reqFilter} onSwitchRole={switchRole} />
    else if (active === "Waiting List") content = <WaitingListView db={housing} actor={actor} onSave={commitHousing} onOpenRequest={openRequest} />
    else if (active === "Movements") content = <MovementsView db={housing} actor={actor} onSave={commitHousing} />
    else if (active === "Daily Report") content = <DailyReportView db={housing} actor={actor} onSave={commitHousing} />
    else if (active === "Utilities") content = <UtilitiesView db={housing} actor={actor} onSave={commitHousing} />
    else if (active === "Notifications") content = <NoticesView db={housing} actor={actor} onSave={commitHousing} />
    else if (active === "Unit Work") content = <UnitWorkView db={housing} actor={actor} onSave={commitHousing} onOpenRequest={openRequest} />
    else if (active === "Maintenance") content = <MaintenanceView db={housing} actor={actor} onSave={commitHousing} />
    else if (active === "Documents") content = <DocumentsView db={housing} actor={actor} onSave={commitHousing} />
    else if (active === "HR Inbox") content = <HrInboxView db={housing} actor={actor} onSave={commitHousing} />
    else if (active === "Reports") content = <ReportsView db={housing} />
    else if (active === "Settings") content = <SettingsView key={JSON.stringify(housing.settings).length} db={housing} actor={actor} onSave={commitHousing} />
    else if (active === "Housing Audit") content = <HousingAuditView db={housing} />
  } else if (!allowed) {
    content = null
  } else if (dept === "food") {
    if (active === "Dashboard") content = <FormsSummary forms={forms} dept="food" role={role} onNavigate={setActive} title="Catering · today" />
    else if (active === "Forms") content = <FormsModule key={role} dept="food" role={role} person={person} mobile={mobile} onToast={setToast} onSwitchRole={switchRole} />
    else if (active === "Extract") content = <MonthlyExtract role={role} person={person} onToast={setToast} onSwitchRole={switchRole} />
    else if (active === "Form Admin" && isFormAdmin("food", role)) content = <FormAdmin dept="food" role={role} person={person} onToast={setToast} />
    else if (active === "Cafeteria") content = <CafeteriaView role={role} onNavigate={setActive} />
    else if (active === "Staff Register") content = <StaffRegisterView />
    else if (active === "Food Settings") content = <FoodSettings actor={actor} />
  } else {
    if (active === "Dashboard") content = role === "Support Technician" ? <MyWorkOrders ctx={ctx} /> : role === "Support Services Director" ? <div className="ui-dash"><CommandDashboard ctx={ctx} /></div> : role === "Executive Director of Operations" ? <ExecutiveSummary ctx={ctx} /> : role === "Support Services Accountant" ? <FinanceDashboard ctx={ctx} /> : role === "Quality / Infection Control Officer" ? <ComplianceNCView ctx={ctx} /> : role === "Contract Administrator" ? <ContractsView ctx={ctx} /> : <div className="dash-stack"><ExecutiveDashboard ctx={ctx} /><OverdueSignoffs /><EventLog limit={12} /><ExecutiveOverview housing={housing} forms={forms} onNavigate={setActive} /></div>
    else if (active === "Approvals Inbox") content = <SSApprovalsInbox ctx={ctx} />
    else if (active === "My Work") content = <MyWorkView ctx={ctx} />
    else if (active === "Findings") content = <ComplianceNCView ctx={ctx} />
    else if (active === "Documents & Expiry") content = <DocumentsScreen ctx={ctx} />
    else if (active === "Master Data") content = <MasterDataScreen ctx={ctx} />
    else if (active === "Compliance & NCs") content = <ComplianceNCView ctx={ctx} />
    else if (active === "Escalations") content = <div className="ui-dash"><EscalationsView ctx={ctx} /><OverdueSignoffs /></div>
    else if (active === "Scorecards") content = <ScorecardsView />
    else if (active === "Contracts") content = <ContractsScreen ctx={ctx} />
    else if (active === "Extracts") content = <ExtractsHub ctx={ctx} />
    else if (active === "HK Extract") content = <HkExtractView ctx={ctx} />
    else if (active === "Penalties") content = <PenaltiesView ctx={ctx} />
    else if (active === "Payment Certificates") content = <PaymentCertificates />
    else if (active === "HK Operations") content = <HkOperationsView ctx={ctx} />
    else if (active === "Food KPIs") content = <FoodKpisView ctx={ctx} />
    else if (active === "Housing Requests") content = <RequestsView db={housing} actor={actor} mobile={mobile} onSave={commitHousing} initialFilter="all" />
    else if (active === "Management Pack") content = <ManagementPack />
    else if (active === "Daily Summaries") content = <DailySummaries ctx={ctx} />
    else if (active === "SS Settings") content = <SSSettings ctx={ctx} />
    else if (active === "HK Forms") content = <FormsModule key="hk" dept="housekeeping" role={role} person={person} mobile={mobile} tab="records" onToast={setToast} onSwitchRole={switchRole} />
    else if (active === "Food Forms") content = <FormsModule key="fn" dept="food" role={role} person={person} mobile={mobile} tab="records" onToast={setToast} onSwitchRole={switchRole} />
    else if (active === "Housing") content = <HousingDashboard db={housing} role={role} onOpenRequest={openRequest} onNavigate={(m) => setActive(m.startsWith("Requests") && items.includes("Housing Requests") ? "Housing Requests" : ["Units", "Requests", "Waiting List", "Requests?overdue"].includes(m) ? "Housing" : m.split("?")[0])} />
    else if (active === "Extract") content = <MonthlyExtract role={role} person={person} onToast={setToast} onSwitchRole={switchRole} />
    else if (active === "Daily Report") content = <DailyReportView db={housing} />
  }

  // Top bar (KFMC theme §3): the page title and one line under it; on the home screen a greeting and what is waiting.
  const atHome = active === home(items)
  // "Needs you now" and the greeting come from one list, so the counts always match (polish A9).
  const listNeeds: Need[] = ["Requests", "Unit Work", "HR Inbox", "Maintenance"].filter((k) => items.includes(k) && badge(k) > 0).map((k) => ({ key: k, title: `${badge(k)} × ${tr(labelOf(k))}`, text: tr("Waiting for your action"), tone: "warn" as const, action: tr("Open list"), onClick: () => setActive(k), count: badge(k) }))
  const roleNeeds = useRoleNeeds(role, person, items, setActive, listNeeds)
  const needs = role === "Support Services Director" ? directorNeeds(role, setActive) : roleNeeds
  const waiting = needsTotal(needs) - needsOverdue(needs)
  const overdueTasks = needsOverdue(needs)
  const homeLine = homeSentence(waiting + overdueTasks, overdueTasks)
  const today = new Date().toLocaleDateString(isAr() ? "ar-SA-u-ca-gregory" : "en-GB", { weekday: "long", day: "numeric", month: "long" })
  const inboxKey = ["My Approvals", "My Work", "Approvals Inbox", "Notifications"].find((k) => items.includes(k))
  const title = active === "Dashboard" ? (role === "Resident" ? "My housing" : role === "Support Technician" ? "My work orders" : dept === "executive" ? "Executive Dashboard" : `${info.name} overview`) : nav.label
  return (
    <div className={`ops-shell dept-${dept} ${mobile ? "ops-mobile" : ""} ${rail && !mobile ? "rail" : ""} ${navOpen ? "nav-open" : ""}`} style={{ ["--dept" as string]: DEPT_ACCENT[dept] || info.color }}>
      {!mobile && (
        <aside className="ops-sidebar">
          <div className="ops-brand">
            <img src="/kfmc-logo.png" alt="King Fahad Medical City" />
            <div>
              <strong><span className="ops-brand-word">{tr("KFMC")}</span> <DemoChip role={role} roleGroups={roleGroups(dept)} onRoleChange={onRoleChange} /></strong>
              <small>{isAr() ? info.nameAr : info.name}</small>
            </div>
          </div>
          <SideNav groups={groups} active={active} onSelect={(k) => { setActive(k); setNavOpen(false) }} labelOf={labelOf} iconOf={(k) => NAV[k].icon} badgeOf={badge} badTone={(k) => k === "My Approvals" || k === "Corrective Actions" || k === "Approvals Inbox"} rail={rail} onToggleRail={toggleRail}
            user={<UserMenu card person={person} role={role} dept={info.name} roleGroups={roleGroups(dept)} onRoleChange={onRoleChange} onSignOut={onSignOut} extra={accounts.find((a) => a.role === role)?.apps.includes("mobile") ? [{ label: "Mobile view", icon: "mobile", onClick: () => onSwitch("mobile") }] : []} />} />
        </aside>
      )}
      <div className="ops-main">
        {mobile ? (
          <header className="m-appbar">
            <img src="/kfmc-logo.png" alt="King Fahad Medical City" />
            <div className="m-appbar-title">
              <small>{info.name} · {role}</small>
              <strong>{title}</strong>
            </div>
            <GuideButton dept={dept} compact />
            <EngineBell role={role} person={person} />
            <LangSwitch compact />
            <UserMenu person={person} role={role} dept={info.name} roleGroups={roleGroups(dept)} onRoleChange={onRoleChange} onSignOut={onSignOut} extra={accounts.find((a) => a.role === role)?.apps.includes("web") ? [{ label: "Web view", icon: "monitor", onClick: () => onSwitch("web") }] : []} />
          </header>
        ) : (
          <header className="ops-topbar">
            <div className="ui-topbar-title">
              <button type="button" className="ui-icon-btn ui-burger" aria-label={tr("Menu")} onClick={() => setNavOpen(!navOpen)}><Icon name="menu" size={18} /></button>
              <div>
                <h1>{atHome ? `${tr("Welcome back")}, ${person.split(" ").slice(0, 2).join(" ")}` : nav.label}</h1>
                <p title={atHome ? undefined : tr(nav.intro)}>{atHome ? `${homeLine} · ${today}` : tr(nav.intro)}</p>
              </div>
            </div>
            <div>
              {role !== "Resident" && <GlobalSearch role={role} dept={engineDept} onNavigate={setActive} />}
              {inboxKey && <button type="button" className="ui-icon-btn ui-round" aria-label={tr(labelOf(inboxKey))} title={tr(labelOf(inboxKey))} onClick={() => setActive(inboxKey)}><Icon name="inbox" size={18} />{badge(inboxKey) > 0 && <i className="ui-dot" />}</button>}
              <GuideButton dept={dept} />
              <EngineBell role={role} person={person} />
              <LangSwitch />
            </div>
          </header>
        )}
        <main className="ops-content">
          {denied && <NoAccess page={denied} onClose={clearDenied} />}
          {dept === "executive" && <DeptActionBar ctx={ctx} screen={active} />}
          {active === home(items) && active !== "Today" && role !== "Support Services Director" && role !== R_RESIDENT && role !== "Support Technician" && active !== "Menu Round" && <div className="ui-dash-needs"><NeedsYouNow items={needs} /></div>}
          {content}
        </main>
        {mobile && (
          <nav className="m-tabbar" aria-label="Primary">
            {items.slice(0, role === R_RESIDENT ? 5 : 4).map((key) => (
              <button key={key} className={`m-tab ${active === key && !menu ? "selected" : ""}`} onClick={() => { setActive(key); setMenu(false) }}>
                <span><Icon name={NAV[key].icon} size={21} /></span>
                <b>{tabLabel(key)}</b>
              </button>
            ))}
            {/* "Web view" lives in the profile menu (S28), not the tab bar. */}
          </nav>
        )}
      </div>
      {toast && <div className="ops-toast" role="status">{toast}</div>}
    </div>
  )
}

/** Demo data control in the role menu (feature K). */
function ResetDemo() {
  return <button className="hx-reset" title={tr("Clear every change made in this browser and start from the demo data again")} onClick={resetDemo}>{tr("Reset demo data")}</button>
}

function ExecutiveOverview({ housing, forms, onNavigate }: { housing: ReturnType<typeof useHousing>[0]; forms: ReturnType<typeof useForms>[0]; onNavigate: (m: string) => void }) {
  const live = housing.units.filter(isLive)
  const occ = live.filter((u) => u.status === "Occupied").length
  const extract = loadExtract(new Date().toISOString().slice(0, 7))
  const totals = extractTotals(extract)
  const cards = [
    { dept: "housekeeping" as const, key: "HK Forms" },
    { dept: "food" as const, key: "Food Forms" },
  ].map(({ dept, key }) => {
    const recs = forms.records.filter((r) => r.ref.startsWith(dept === "housekeeping" ? "HK" : "FN"))
    return { dept, key, review: recs.filter((r) => r.status === "In review").length, approved: recs.filter((r) => r.status === "Approved").length, returned: recs.filter((r) => r.status === "Returned").length, draft: recs.filter((r) => r.status === "Draft").length, rejected: recs.filter((r) => r.status === "Rejected").length, total: recs.length }
  })
  return (
    <div className="hs-dash">
      <div className="ui-kpis">
        {cards.map((c) => {
          const info = deptOf(c.dept)
          return (
            <KpiCard key={c.dept} label={`${info.name} · ${info.contractor}`} icon={c.dept === "food" ? "meal" : "clipboard"} value={c.total} unit={tr("records")}
              segments={[{ label: "Approved", value: c.approved, tone: "ok" }, { label: "Awaiting sign-off", value: c.review, tone: "warn" }, { label: "Returned", value: c.returned, tone: "bad" }, { label: "Rejected", value: c.rejected, tone: "bad" }, { label: "Draft", value: c.draft, tone: "mute" }]}
              onClick={() => onNavigate(c.key)} />
          )
        })}
        <KpiCard label={`${tr("Housing")} · ${housing.groups.length} ${tr("groups")}`} icon="building" value={live.length ? Math.round((occ / live.length) * 100) : 0} unit={`% ${tr("occupied")}`} target="90% · Pending KFMC"
          segments={[{ label: "Occupied", value: occ, tone: "ok" }, { label: "Vacant", value: live.length - occ, tone: "mute" }]}
          hint={`${housing.requests.filter((q) => q.status === "In progress").length} ${tr("open requests")} · ${overdueEvacuations(housing).length} ${tr("evacuations past 14 days")}`}
          onClick={() => onNavigate("Housing")} />
        <KpiCard label={`${tr("Catering extract")} · ${extract.month}`} icon="wallet" value={Math.round(totals.net).toLocaleString("en-US")} unit="SAR"
          target={extract.status === "Approved" ? tr("Approved") : `${tr("Waiting")}: ${tr(extractChain[extract.step]?.label || "")}`}
          segments={[{ label: "Steps done", value: extract.step, tone: "ok" }, { label: "Steps left", value: Math.max(0, extractChain.length - extract.step), tone: "mute" }]}
          onClick={() => onNavigate("Extract")} />
      </div>
      <h2 className="exec-h">{tr("Housekeeping · Zahran Company")}</h2>
      <FormsSummary compact forms={forms} dept="housekeeping" title="Housekeeping · today" onNavigate={() => onNavigate("HK Forms")} />
      <h2 className="exec-h">Catering · SMEH</h2>
      <FormsSummary compact forms={forms} dept="food" title="Catering · today" onNavigate={() => onNavigate("Food Forms")} />
    </div>
  )
}
