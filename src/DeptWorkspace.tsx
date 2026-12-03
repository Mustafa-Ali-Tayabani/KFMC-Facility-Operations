import { useEffect, useState, type ReactNode } from "react"
import Icon, { type IconName } from "./Icon"
import { deptOf, rememberOpen, rolesOf, type DeptId } from "./departments"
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
  noticeAudience,
  UnitsView,
  WaitingListView,
  overdueEvacuations,
  useHousing,
} from "./HousingViews"
import { isLive, stagesFor, type RequestKind } from "./housing-data"
import Select from "./Select"
import { LangSwitch, NetSwitch } from "./TopbarTools"
import { t as tr, tf } from "./i18n"
import { AuditLogView, CorrectiveActionsView, DemoBanner, EngineBell, MyApprovalsView, MyTasksView, ServiceDeskView, collectApprovals, hasApprovals, hasTasks, type Ctx } from "./SharedViews"
import { OPEN_EVENT, ncrOpen, useEngine, type EngineDept, type OpenTarget } from "./engine"
import { templateById } from "./forms-data"
import { CalendarView, ComplianceView, ContractorsView, ExecutiveDashboard, GlobalSearch } from "./GlobalViews"
import { CateringReport, DailyOperationView, EquipmentRegister, MenusView, MonitoringCentre, PatientsView, ProductionBoard, StoresView, TraysView, cateringScreens } from "./CateringViews"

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
  Units: { key: "Units", label: "Housing Units", icon: "building", intro: "Every unit by housing group and building, with its status and resident — the Masterlist of the daily report." },
  Residents: { key: "Residents", label: "Residents", icon: "people", intro: "Resident master data: KFMC ID, position, nationality, contract and current unit." },
  Requests: { key: "Requests", label: "Requests & Approvals", icon: "clipboard", intro: "Accommodation, relocation (Form 8.5) and evacuation (Form 8.3) requests moving through each approval stage." },
  "Waiting List": { key: "Waiting List", label: "Waiting List", icon: "clock", intro: "MAXIMO waiting list ranked by score, with planned units, done plans and plans rejected by residents." },
  Movements: { key: "Movements", label: "Movement Log", icon: "arrow", intro: "New arrivals, live-ins, relocations, live-outs and final exits." },
  Notifications: { key: "Notifications", label: "Notifications", icon: "bell", intro: "Copies of approved accommodation and relocation forms sent to the cc list, and notices to residents." },
  "Daily Report": { key: "Daily Report", label: "Daily Report", icon: "report", intro: "Per-hospital daily report in the same Masterlist + Movement format the housing groups send today." },
  Forms: { key: "Forms", label: "Food Safety Records", icon: "clipboard", intro: "HACCP CCP / OPRP and PRP records with critical limits and the Inspected → Noted → Reviewed → Approved chain." },
  "Form Admin": { key: "Form Admin", label: "Forms", icon: "menu", intro: "Form templates, revisions, sign-off chains and who can fill, view or sign each form." },
  Extract: { key: "Extract", label: "Monthly Extract", icon: "trend", intro: "Monthly catering extract: meal counts × contract prices, penalties and deductions, and the payment sign-off chain." },
  "HK Forms": { key: "HK Forms", label: "Housekeeping Checklists", icon: "clipboard", intro: "Official Zahran / KFMC housekeeping checklists and their sign-off status." },
  "Food Forms": { key: "Food Forms", label: "Food Safety Records", icon: "clipboard", intro: "Food & Nutrition HACCP records across the kitchen, stores and wards." },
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
  Utilities: { key: "Utilities", label: "Utilities", icon: "trend", intro: "Electricity and water bills per unit. A resident with unpaid bills is not cleared at evacuation (Housing terms 8.10 §6)." },
  "Audit Log": { key: "Audit Log", label: "Audit Log", icon: "activity", intro: "Every create, submit, sign, return, assign and close, with who, when, old → new and the reason." },
}
const SUPPORT_DESK = ["Support Coordinator", "Support Technician"]
/** "My work" group shown to roles that have tasks or decisions. */
const myWork = (role: string) => {
  const items = [...(hasTasks(role) ? ["My Tasks"] : []), ...(hasApprovals(role) ? ["My Approvals"] : []), ...(role !== "Resident" ? ["Calendar"] : [])]
  return items.length ? [{ label: "My work", items }] : []
}

function navFor(dept: Props["dept"], role: string): { label: string; items: string[] }[] {
  if (dept === "housing") {
    if (role === "Resident") return [{ label: "My housing", items: ["Dashboard", "Requests", "Service Desk", "Notifications"] }]
    if (role === "HR Representative") return [{ label: "HR", items: ["Requests", "My Approvals"] }]
    if (role === "Maintenance Supervisor") return [{ label: "Housing", items: ["Dashboard", "Requests", "Units"] }, ...myWork(role), { label: "Service", items: ["Service Desk"] }]
    return [
      { label: "Overview", items: ["Dashboard"] },
      ...myWork(role),
      { label: "Housing operations", items: ["Requests", "Waiting List", "Movements", "Notifications"] },
      { label: "Service", items: ["Service Desk"] },
      { label: "Master data", items: ["Units", "Residents", "Utilities"] },
      { label: "Reports", items: ["Daily Report"] },
    ]
  }
  if (dept === "food") {
    const contract = ["Contractor Management", "Contractor Accountant", "Food Safety Section", "F&N Services Department"].includes(role)
    const screens = cateringScreens(role)
    const pick = (keys: string[]) => keys.filter((k) => screens.includes(k))
    const groups = [
      { label: "Daily operation", items: pick(["Daily Operation", "Production Board", "Trays & Distribution", "Catering Report"]) },
      { label: "Patients & stores", items: pick(["Patients & Diets", "Menus & Recipes", "Stores & Inventory"]) },
    ].filter((g) => g.items.length)
    return [
      { label: "Overview", items: ["Dashboard"] },
      ...myWork(role),
      ...groups,
      { label: "Food safety", items: [...pick(["Monitoring Centre"]), "Forms", ...(role === "Contractor Accountant" ? [] : ["Corrective Actions"]), ...pick(["Equipment & Calibration"])] },
      { label: "Service", items: ["Service Desk"] },
      ...(contract ? [{ label: "Contract", items: ["Extract"] }] : []),
      ...(isFormAdmin("food", role) ? [{ label: "Settings", items: ["Form Admin", "Compliance", "Contractors", "Audit Log"] }] : []),
    ]
  }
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

export default function DeptWorkspace({ dept, role, person, mobile, onSwitch, onSignOut, onRoleChange }: Props) {
  const info = deptOf(dept)
  const groups = navFor(dept, role)
  const items = groups.flatMap((g) => g.items)
  const [active, setActive] = useState(() => {
    const hash = decodeURIComponent(window.location.hash.slice(1))
    return items.includes(hash) ? hash : items.includes("Dashboard") ? "Dashboard" : items[0]
  })
  const [toast, setToast] = useState("")
  const [menu, setMenu] = useState(false)
  const [intent, setIntent] = useState<RequestKind | undefined>()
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
        : target.type === "operation" ? "Daily Operation"
        : target.type === "trolley" ? "Trays & Distribution"
        : target.type === "batch" ? "Production Board"
        : target.type === "ncr" ? "Corrective Actions"
        : target.type === "request" ? "Service Desk"
        : target.type === "task" ? (items.includes("My Tasks") ? "My Tasks" : "My Approvals")
        : target.type === "form" || target.type === "start" ? (dept === "food" ? "Forms" : dept === "executive" ? (formDept === "housekeeping" ? "HK Forms" : "Food Forms") : "")
        : ""
      if (screen && items.includes(screen)) setActive(screen)
    }
    window.addEventListener(OPEN_EVENT, go)
    return () => window.removeEventListener(OPEN_EVENT, go)
  }, [items.join(), forms])
  useEffect(() => {
    if (!items.includes(active)) setActive(items.includes("Dashboard") ? "Dashboard" : items[0])
  }, [role])
  useEffect(() => {
    if (active !== "Requests") setIntent(undefined)
    window.history.replaceState(null, "", `#${encodeURIComponent(active)}`)
  }, [active])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(""), 3500)
    return () => clearTimeout(t)
  }, [toast])
  const commitHousing = (next: typeof housing, msg: string) => {
    saveHousing(next)
    setToast(msg)
  }
  const nav = NAV[active] || NAV.Dashboard
  const accounts = rolesOf(dept)
  const housingQueue = housing.requests.filter((q) => q.status === "In progress" && stagesFor(q.kind)[q.stage]?.roles.includes(role)).length
  const unreadNotices = dept === "housing" ? (housing.notices || []).filter(noticeAudience(role, person)).filter((n) => !n.read).length : 0
  const approvals = items.includes("My Approvals") ? collectApprovals(engine, forms.records, role, setActive).length : 0
  const openNcrs = engine.ncrs.filter((n) => ncrOpen(n) && (n.ownerRole === role || n.assignee === role)).length
  const badge = (key: string) => (key === "Requests" ? housingQueue : key === "Notifications" ? unreadNotices : key === "My Approvals" ? approvals : key === "Corrective Actions" ? openNcrs : 0)
  const ctx: Ctx = { role, person, dept: engineDept, mobile, onToast: setToast, onNavigate: setActive, onSwitchRole: onRoleChange }
  const shared =
    active === "My Tasks" ? <MyTasksView key={role} {...ctx} />
    : active === "My Approvals" ? <MyApprovalsView key={role} {...ctx} />
    : active === "Corrective Actions" ? <CorrectiveActionsView key={role} {...ctx} />
    : active === "Service Desk" ? <ServiceDeskView key={role} {...ctx} />
    : active === "Audit Log" ? <AuditLogView />
    : active === "Calendar" ? <CalendarView key={role} {...ctx} />
    : active === "Contractors" ? <ContractorsView key={role} {...ctx} />
    : active === "Compliance" ? <ComplianceView key={role} {...ctx} />
    : active === "Daily Operation" ? <DailyOperationView key={role} {...ctx} />
    : active === "Production Board" ? <ProductionBoard key={role} {...ctx} />
    : active === "Trays & Distribution" ? <TraysView key={role} {...ctx} />
    : active === "Catering Report" ? <CateringReport key={role} {...ctx} />
    : active === "Patients & Diets" ? <PatientsView key={role} {...ctx} />
    : active === "Menus & Recipes" ? <MenusView />
    : active === "Stores & Inventory" ? <StoresView key={role} {...ctx} />
    : active === "Monitoring Centre" ? <MonitoringCentre key={role} {...ctx} />
    : active === "Equipment & Calibration" ? <EquipmentRegister />
    : null

  let content: ReactNode = shared
  if (shared) {
    /* shared screen */
  } else if (dept === "housing") {
    if (active === "Dashboard") content = role === "Resident" ? <ResidentHome db={housing} person={person} onNavigate={setActive} onCreate={(kind) => { setIntent(kind); setActive("Requests") }} /> : <HousingDashboard db={housing} onNavigate={setActive} />
    else if (active === "Units") content = <UnitsView db={housing} role={role} onSave={commitHousing} />
    else if (active === "Residents") content = <ResidentsView db={housing} role={role} onSave={commitHousing} />
    else if (active === "Requests") content = <RequestsView key={intent || "list"} db={housing} role={role} person={person} mobile={mobile} onSave={commitHousing} initialCreate={intent} onSwitchRole={onRoleChange} />
    else if (active === "Waiting List") content = <WaitingListView db={housing} role={role} onSave={commitHousing} />
    else if (active === "Movements") content = <MovementsView db={housing} role={role} onSave={commitHousing} />
    else if (active === "Daily Report") content = <DailyReportView db={housing} role={role} onSave={commitHousing} />
    else if (active === "Utilities") content = <UtilitiesView db={housing} role={role} onSave={commitHousing} />
    else if (active === "Notifications") content = <NoticesView db={housing} role={role} person={person} onSave={commitHousing} />
  } else if (dept === "food") {
    if (active === "Dashboard") content = <FormsSummary forms={forms} dept="food" role={role} onNavigate={setActive} title="Food & Nutrition · today" />
    else if (active === "Forms") content = <FormsModule key={role} dept="food" role={role} person={person} mobile={mobile} onToast={setToast} onSwitchRole={onRoleChange} />
    else if (active === "Extract") content = <MonthlyExtract role={role} person={person} onToast={setToast} onSwitchRole={onRoleChange} />
    else if (active === "Form Admin" && isFormAdmin("food", role)) content = <FormAdmin dept="food" role={role} person={person} onToast={setToast} />
  } else {
    if (active === "Dashboard") content = <><ExecutiveDashboard ctx={ctx} /><ExecutiveOverview housing={housing} forms={forms} onNavigate={setActive} /></>
    else if (active === "HK Forms") content = <FormsModule key="hk" dept="housekeeping" role={role} person={person} mobile={mobile} tab="records" onToast={setToast} onSwitchRole={onRoleChange} />
    else if (active === "Food Forms") content = <FormsModule key="fn" dept="food" role={role} person={person} mobile={mobile} tab="records" onToast={setToast} onSwitchRole={onRoleChange} />
    else if (active === "Housing") content = <HousingDashboard db={housing} onNavigate={(m) => setActive(m === "Units" || m === "Requests" || m === "Waiting List" ? "Housing" : m)} />
    else if (active === "Extract") content = <MonthlyExtract role={role} person={person} onToast={setToast} onSwitchRole={onRoleChange} />
    else if (active === "Daily Report") content = <DailyReportView db={housing} />
  }

  const title = active === "Dashboard" ? (role === "Resident" ? "My housing" : dept === "executive" ? "Executive Dashboard" : `${info.name} overview`) : nav.label
  return (
    <div className={`ops-shell dept-${dept} ${mobile ? "ops-mobile" : ""}`} style={{ ["--dept" as string]: info.color }}>
      {!mobile && (
        <aside className="ops-sidebar">
          <div className="ops-brand">
            <img src="/kfmc-logo.png" alt="King Fahad Medical City" />
            <div>
              <strong>{tr("KFMC")}</strong>
              <small>{info.name}</small>
            </div>
          </div>
          <nav>
            {groups.map((g) => (
              <div className="ops-nav-group" key={g.label}>
                <span className="ops-nav-label">{g.label}</span>
                {g.items.map((key) => (
                  <button key={key} className={active === key ? "selected" : ""} onClick={() => setActive(key)}>
                    <span><Icon name={NAV[key].icon} size={17} /></span>
                    {NAV[key].label}
                    {badge(key) > 0 && <b>{badge(key)}</b>}
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <div className="ops-sidebar-foot">
            <span className="ops-status-dot" /> {info.nameAr}
            <small>{info.unit}</small>
          </div>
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
            <NetSwitch compact />
            <EngineBell role={role} person={person} />
            <LangSwitch compact />
            <button className="m-avatar" aria-label="Sign out" onClick={onSignOut} title="Sign out">
              <Icon name="logout" size={16} />
            </button>
          </header>
        ) : (
          <header className="ops-topbar">
            <div>
              <span>{tr("King Fahad Medical City")}</span>
              <b>/</b>
              <span>{info.name}</span>
              <b>/</b>
              <strong>{nav.label}</strong>
            </div>
            <div>
              {role !== "Resident" && <GlobalSearch role={role} dept={engineDept} onNavigate={setActive} />}
              <NetSwitch />
              <EngineBell role={role} person={person} />
              <LangSwitch />
              <Select className="role-switcher" aria-label="Demonstration role" value={role} onChange={(e) => onRoleChange(e.target.value)}>
                {accounts.map((a) => <option key={a.role}>{a.role}</option>)}
              </Select>
              {accounts.find((a) => a.role === role)?.apps.includes("mobile") && <button onClick={() => onSwitch("mobile")}>{tr("Mobile view")}</button>}
              <span className="ops-avatar" title={person}>{person.replace(/^(Dr\.|Eng\.|Chef) /, "").split(" ").map((s) => s[0]).slice(0, 2).join("")}</span>
              <button onClick={onSignOut}>{tr("Sign out")}</button>
            </div>
          </header>
        )}
        <main className="ops-content">
          <DemoBanner />
          {!mobile && (
            <header className="ops-heading">
              <div>
                <span className="eyebrow">{new Date().toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long" })} · {info.unit}</span>
                <h1>{active === "Dashboard" ? `Welcome, ${person.split(" ").slice(0, 2).join(" ")}` : nav.label}</h1>
                <p>{active === "Dashboard" ? `${role} · ${info.contractor}` : nav.intro}</p>
              </div>
            </header>
          )}
          {content}
        </main>
        {mobile && (
          <nav className="m-tabbar" aria-label="Primary">
            {items.slice(0, 4).map((key) => (
              <button key={key} className={`m-tab ${active === key && !menu ? "selected" : ""}`} onClick={() => { setActive(key); setMenu(false) }}>
                <span><Icon name={NAV[key].icon} size={21} /></span>
                <b>{key === "Dashboard" ? "Home" : NAV[key].label.replace(/^My /, "").split(" ")[0]}</b>
              </button>
            ))}
            {accounts.find((a) => a.role === role)?.apps.includes("web") && (
              <button className="m-tab" onClick={() => onSwitch("web")}>
                <span><Icon name="monitor" size={21} /></span>
                <b>{tr("Web")}</b>
              </button>
            )}
          </nav>
        )}
      </div>
      {toast && <div className="ops-toast" role="status">{toast}</div>}
    </div>
  )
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
    return { dept, key, review: recs.filter((r) => r.status === "In review").length, approved: recs.filter((r) => r.status === "Approved").length, returned: recs.filter((r) => r.status === "Returned").length, total: recs.length }
  })
  return (
    <div className="hs-dash">
      <div className="exec-cards">
        {cards.map((c) => {
          const info = deptOf(c.dept)
          return (
            <button key={c.dept} className="ops-panel exec-card" style={{ ["--dept" as string]: info.color }} onClick={() => onNavigate(c.key)}>
              <span className="eyebrow">{info.name} · {info.contractor}</span>
              <strong>{c.total} records</strong>
              <small>{c.review} awaiting sign-off · {c.returned} returned · {c.approved} approved</small>
              <span className="hs-bar"><i style={{ width: `${c.total ? (c.approved / c.total) * 100 : 0}%` }} /></span>
            </button>
          )
        })}
        <button className="ops-panel exec-card" style={{ ["--dept" as string]: deptOf("housing").color }} onClick={() => onNavigate("Housing")}>
          <span className="eyebrow">Housing · {housing.groups.length} groups</span>
          <strong>{live.length ? Math.round((occ / live.length) * 100) : 0}% occupied</strong>
          <small>{occ} of {live.length} units · {housing.requests.filter((q) => q.status === "In progress").length} open requests · {overdueEvacuations(housing).length} evacuations past 14 days</small>
          <span className="hs-bar"><i style={{ width: `${live.length ? (occ / live.length) * 100 : 0}%` }} /></span>
        </button>
        <button className="ops-panel exec-card" style={{ ["--dept" as string]: deptOf("food").color }} onClick={() => onNavigate("Extract")}>
          <span className="eyebrow">Catering extract · {extract.month}</span>
          <strong>SAR {Math.round(totals.net).toLocaleString()}</strong>
          <small>{extract.status === "Approved" ? "Approved" : `Waiting: ${extractChain[extract.step]?.label}`} · {totals.meals.toLocaleString()} meals · SAR {totals.fines.toLocaleString()} penalties</small>
          <span className="hs-bar"><i style={{ width: `${(extract.step / extractChain.length) * 100}%` }} /></span>
        </button>
      </div>
      <h2 className="exec-h">{tr("Housekeeping · Zahran Company")}</h2>
      <FormsSummary compact forms={forms} dept="housekeeping" title="Housekeeping · today" onNavigate={() => onNavigate("HK Forms")} />
      <h2 className="exec-h">Food & Nutrition · SMEH</h2>
      <FormsSummary compact forms={forms} dept="food" title="Food & Nutrition · today" onNavigate={() => onNavigate("Food Forms")} />
    </div>
  )
}
