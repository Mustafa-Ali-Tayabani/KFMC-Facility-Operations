import { type FormEvent, useEffect, useMemo, useRef, useState } from "react"
import Icon, { type IconName } from "./Icon"
import Tabs from "./ui/Tabs"
import { LangSwitch } from "./TopbarTools"
import { isAr, t } from "./i18n"
import { demoMode } from "./ss-config"
import { openGuide } from "./Guide"
import { loadHousing } from "./housing-data"
import { accounts, departments, deptOf, roleGroups, stageNotes, type Account, type AppKind, type DeptId } from "./departments"

/**
 * Round 3 · Part 4 — landing page (department picker) and split-screen department sign-in.
 * English text only: the DOM translator renders Arabic from i18n-ui-ar.ts.
 */

const ACCENT: Record<DeptId, string> = { housekeeping: "var(--dept-housekeeping)", housing: "var(--dept-housing)", food: "var(--dept-catering)", executive: "var(--dept-support)" }
const ICON: Record<DeptId, IconName> = { housekeeping: "sparkles", housing: "building", food: "meal", executive: "chart" }
const SHORT: Record<DeptId, string> = { housekeeping: "Housekeeping", housing: "Housing", food: "Catering", executive: "Support" }
const DESC: Record<DeptId, string> = {
  housekeeping: "Daily, discharge and terminal cleaning, UV and fumigation.",
  housing: "Units, residents, requests, move-ins and evacuations.",
  food: "Patient meals, kitchen records, food safety and the monthly extract.",
  executive: "Compliance, approvals, service desk and payments across departments.",
}
const DOES: Record<DeptId, [IconName, string][]> = {
  housekeeping: [["tasks", "Assign and track every cleaning task"], ["camera", "Check rooms with photo checklists"], ["shield", "Release rooms after infection-control sign-off"]],
  housing: [["bed", "Allocate units, rooms and beds"], ["clipboard", "Move requests through the approval chain"], ["wrench", "Track make-ready, maintenance and handover"]],
  food: [["meal", "Plan menus and patient choices"], ["shield", "Control food safety"], ["bed", "Track every tray to the bed"]],
  executive: [["chart", "See scores and compliance for every contractor"], ["wallet", "Approve extracts, penalties and payments"], ["inbox", "Run the service desk and escalations"]],
}

/** One line per role, shown in the demo accounts list. */
const DUTY: Record<string, string> = {
  Cleaner: "Cleans assigned rooms and submits checklists",
  "Team Leader": "Leads a cleaning crew and checks their work",
  Supervisor: "Assigns tasks and reviews checklists",
  "General Supervisor": "Oversees all supervisors on the shift",
  "Housekeeping Section Head": "KFMC approval of housekeeping records",
  "Operations Manager": "Contractor manager for the whole site",
  "Charge Nurse": "Requests discharge cleans for the ward",
  "Disinfection Technician": "Runs UV and fumigation cycles",
  "Infection Control Practitioner": "Releases rooms after infection control",
  Storekeeper: "Issues and receives cleaning supplies",
  Guard: "Logs access and incidents at the gate",
  "QBS Admin": "Manages users, forms and settings",
  Resident: "Requests housing and reports problems",
  "Housing Coordinator": "Receives requests and allocates units",
  "Housing Supervisor": "Inspects units and hands over keys",
  "Planning Unit Head": "Reviews requests against the plan",
  "HPRR Dept. Chairperson": "Approves resident requests",
  "Housing Admin. Chairperson": "Final housing approval",
  "Maintenance Supervisor": "Prepares units and fixes faults",
  "HR / Recruitment Office": "Receives movements for payroll",
  "Clinical Dietitian": "Sets patient diets and reviews choices",
  "Ward Nurse": "Records diet orders on the ward",
  "Diet Technician": "Takes patient menu choices",
  "Food Server": "Delivers trays to each bed",
  "Nutrition Supervisor": "Checks the tray line and deliveries",
  "Formula Room Technician": "Prepares infant and enteral feeds",
  "Food Storekeeper": "Receives and issues food stock",
  "Head Chef": "Runs production and kitchen records",
  "Cafeteria Supervisor": "Runs the staff cafeteria",
  "Food Safety Team": "Fills HACCP monitoring records",
  "Food Safety Specialist": "Reviews food safety records",
  "Food Safety Officer": "Signs off food safety for the contractor",
  "Asst. Project Manager": "Contractor review before KFMC",
  "Contractor Project Manager": "Contractor sign-off and the extract",
  "Food Safety Section": "KFMC food safety approval",
  "KFMC Head of F&N Section": "Final KFMC catering approval",
  "Maintenance Technician": "Fixes kitchen equipment and PPM",
  "Pest Control Contractor": "Visits, treatments and reports",
  "Contractor Accountant": "Prepares the catering extract",
  "Zahran Contract Accountant": "Prepares the housekeeping extract",
  "Support Services Accountant": "Checks extracts against the contract",
  "Support Services Director": "Approves extracts and waivers",
  "Executive Director of Operations": "Approves above the threshold",
  "Quality / Infection Control Officer": "Raises and verifies findings",
  "Contract Administrator": "Keeps contracts and certificates current",
  "Support Coordinator": "Assigns service desk work orders",
  "Support Technician": "Completes work orders on site",
}

const initials = (role: string) => role.replace(/[^A-Za-z ]/g, " ").split(/\s+/).filter((w) => w && w[0] === w[0].toUpperCase()).slice(0, 2).map((w) => w[0]).join("") || role.slice(0, 2)
const appsOf = (d: DeptId) => [...new Set(accounts.filter((a) => a.dept === d).flatMap((a) => a.apps))]

function Brand({ light = false }: { light?: boolean }) {
  return (
    <div className={`lp-brand ${light ? "light" : ""}`}>
      <img src="/kfmc-logo.png" alt="" />
      <span>
        <strong>{isAr() ? "مدينة الملك فهد الطبية" : "King Fahad Medical City"}</strong>
        <small>Facility Support Services</small>
      </span>
    </div>
  )
}

export function Landing({ onOpen }: { onOpen: (dept: DeptId) => void }) {
  const units = useMemo(() => {
    try { return loadHousing().units.length } catch { return 0 }
  }, [])
  const stats = [t("{n} departments", { n: departments.length }), t("{n} roles", { n: accounts.length }), ...(units ? [t("{n} housing units", { n: units.toLocaleString("en-US") })] : [])]
  return (
    <main className="lp page-enter">
      <header className="lp-head">
        <Brand />
        <div className="lp-head-tools">{demoMode() && <button type="button" className="lp-guide" onClick={() => openGuide("food")}><Icon name="book" size={16} /> How to demo</button>}<LangSwitch /></div>
      </header>
      <section className="lp-main">
        <div className="lp-hero">
          <span className="lp-eyebrow">Facility Support Services</span>
          <h1>One operation. Every department in view.</h1>
          <p>Pick your department to sign in. Each one has its own roles, forms and approval chain.</p>
          <div className="lp-stats">{stats.map((s) => <span key={s}>{s}</span>)}</div>
        </div>
        <div className="lp-cards">
          {departments.map((d) => {
            const n = accounts.filter((a) => a.dept === d.id).length
            return (
              <button key={d.id} type="button" className="lp-card" style={{ ["--accent" as string]: ACCENT[d.id] }} onClick={() => onOpen(d.id)}>
                <span className="lp-card-icon"><Icon name={ICON[d.id]} size={24} /></span>
                <strong>{isAr() ? d.nameAr : d.name}</strong>
                <span className="lp-card-desc">{DESC[d.id]}</span>
                <span className="lp-card-foot">
                <span className="lp-card-chips">
                  <span>{t("{n} roles", { n })}</span>
                  {appsOf(d.id).sort().reverse().map((k) => <span key={k}><Icon name={k === "web" ? "monitor" : "mobile"} size={13} /> {k === "web" ? "Web" : "Mobile app"}</span>)}
                </span>
                <span className="lp-card-go">Sign in <Icon name="arrow" size={16} /></span>
                </span>
              </button>
            )
          })}
        </div>
      </section>
      <footer className="lp-foot">
        <span>Developed by QBS · v4.0</span>
        {demoMode() && <span><Icon name="shield" size={14} /> Demo · data stored in this browser only</span>}
      </footer>
    </main>
  )
}

const REMEMBER = "kfmc-remember-user"

export function SignIn({ dept, kind, onKind, onDept, onBack, onSuccess }: {
  dept: DeptId; kind: AppKind; onKind: (k: AppKind) => void; onDept: (d: DeptId) => void; onBack: () => void; onSuccess: (account: Account, kind: AppKind) => void
}) {
  const info = deptOf(dept)
  const demo = demoMode()
  const remembered = localStorage.getItem(REMEMBER) || ""
  const first = accounts.find((a) => a.username === remembered && a.dept === dept) || (demo ? accounts.find((a) => a.dept === dept && a.apps.includes(kind)) : undefined)
  const [username, setUsername] = useState(first?.username || "")
  const [password, setPassword] = useState(demo ? first?.password || "" : "")
  const [show, setShow] = useState(false)
  const [remember, setRemember] = useState(Boolean(remembered))
  const [err, setErr] = useState<{ field: "username" | "password"; text: string; fix?: () => void; fixLabel?: string } | null>(null)
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState("")
  const userRef = useRef<HTMLInputElement>(null)
  useEffect(() => setErr(null), [dept, kind])

  const kinds = (["web", "mobile"] as AppKind[]).filter((k) => accounts.some((a) => a.dept === dept && a.apps.includes(k)))
  const roleCount = accounts.filter((a) => a.dept === dept).length

  function finish(a: Account, k: AppKind) {
    if (remember) localStorage.setItem(REMEMBER, a.username)
    else localStorage.removeItem(REMEMBER)
    setErr(null)
    setLoading(true)
    window.setTimeout(() => onSuccess(a, k), 450)
  }
  function signIn(e: FormEvent) {
    e.preventDefault()
    const byName = accounts.find((a) => a.username === username.trim())
    if (!byName) return setErr({ field: "username", text: "We can't find that username." })
    if (byName.password !== password) return setErr({ field: "password", text: "That password isn't right." })
    if (byName.dept !== dept) return setErr({ field: "username", text: t("This is a {dept} account.", { dept: t(deptOf(byName.dept).name) }), fix: () => onDept(byName.dept), fixLabel: t("Go to {dept}", { dept: t(SHORT[byName.dept]) }) })
    if (!byName.apps.includes(kind)) return setErr({ field: "username", text: byName.apps[0] === "web" ? t("{role} uses the Web app.", { role: t(byName.role) }) : t("{role} uses the Mobile app.", { role: t(byName.role) }), fix: () => onKind(byName.apps[0]), fixLabel: byName.apps[0] === "web" ? t("Switch to Web") : t("Switch to Mobile") })
    finish(byName, kind)
  }
  function pick(a: Account) {
    const k = a.apps.includes(kind) ? kind : a.apps[0]
    if (k !== kind) onKind(k)
    setUsername(a.username)
    setPassword(a.password)
    finish(a, k)
  }

  const needle = q.trim().toLowerCase()
  const groups = roleGroups(dept)
    .map((g) => ({ ...g, accounts: g.accounts.filter((a) => !needle || `${a.role} ${DUTY[a.role] || ""} ${a.person}`.toLowerCase().includes(needle)) }))
    .filter((g) => g.accounts.length)

  return (
    <main className="si page-enter" style={{ ["--accent" as string]: ACCENT[dept] }}>
      <aside className="si-side">
        <button type="button" className="si-back" onClick={onBack}><Icon name="arrow" size={15} /> Back to departments</button>
        <Brand light />
        <div className="si-side-copy">
          <span className="si-unit">{info.unit}</span>
          <h1>{isAr() ? info.nameAr : info.name}</h1>
          <p>{DESC[dept]}</p>
          <ul>
            {DOES[dept].map(([icon, text]) => <li key={text}><span><Icon name={icon} size={17} /></span>{text}</li>)}
          </ul>
        </div>
        <small className="si-side-foot"><Icon name="shield" size={14} /> {info.contractor}</small>
      </aside>

      <section className="si-main">
        <div className="si-tools"><LangSwitch /></div>
        <div className="si-card">
          <Tabs variant="segmented" label="Department" className="si-depts" value={dept} onChange={(d) => onDept(d as DeptId)} items={departments.map((d) => ({ key: d.id, label: SHORT[d.id] }))} />
          <form className="si-form" onSubmit={signIn} noValidate>
            <div className="si-title">
              <h2>Welcome back</h2>
              <p>{t("Sign in to {dept}.", { dept: t(info.name) })}</p>
            </div>
            {kinds.length > 1 && (
              <Tabs variant="segmented" label="Application" className="si-kind" value={kind} onChange={(k) => onKind(k as AppKind)} items={kinds.map((k) => ({ key: k, label: k === "web" ? "Web" : "Mobile", icon: (k === "web" ? "monitor" : "mobile") as IconName }))} />
            )}
            <div className={`si-field ${err?.field === "username" ? "bad" : ""}`}>
              <label htmlFor="si-user">Username</label>
              <span className="si-input">
                <Icon name="user" size={18} />
                <input id="si-user" ref={userRef} value={username} onChange={(e) => { setUsername(e.target.value); setErr(null) }} autoComplete="username" aria-invalid={err?.field === "username"} aria-describedby={err?.field === "username" ? "si-err" : undefined} />
              </span>
              {err?.field === "username" && <ErrorLine err={err} />}
            </div>
            <div className={`si-field ${err?.field === "password" ? "bad" : ""}`}>
              <label htmlFor="si-pass">Password</label>
              <span className="si-input">
                <Icon name="shield" size={18} />
                <input id="si-pass" type={show ? "text" : "password"} value={password} onChange={(e) => { setPassword(e.target.value); setErr(null) }} autoComplete="current-password" aria-invalid={err?.field === "password"} aria-describedby={err?.field === "password" ? "si-err" : undefined} />
                <button type="button" className="si-eye" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}>
                  <EyeIcon off={show} />
                </button>
              </span>
              {err?.field === "password" && <ErrorLine err={err} />}
            </div>
            <label className="si-remember">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              <span>Remember me</span>
            </label>
            <button className="si-submit" type="submit" disabled={loading}>
              {loading ? <span className="loader" /> : <>Sign in <Icon name="arrow" size={18} /></>}
            </button>
          </form>

          {demo && (
            <div className={`si-demo ${open ? "open" : ""}`}>
              <button type="button" className="si-demo-head" aria-expanded={open} aria-controls="si-demo-body" onClick={() => setOpen(!open)}>
                <span><Icon name="people" size={16} /> {t("Demo accounts · {n} roles", { n: roleCount })}</span>
                <Icon name="down" size={16} />
              </button>
              {open && (
                <div className="si-demo-body" id="si-demo-body">
                  <span className="si-search"><Icon name="search" size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search roles" aria-label="Search roles" /></span>
                  <div className="si-demo-list">
                    {groups.map((g, i) => (
                      <section key={g.stage} className="si-group">
                        <h3><b>{i + 1}</b><span>{g.stage}{stageNotes[g.stage] && <small>{stageNotes[g.stage]}</small>}</span></h3>
                        {g.accounts.map((a) => (
                          <button type="button" key={a.username} className="si-role" data-user={a.username} onClick={() => pick(a)}>
                            <span className="si-avatar" aria-hidden="true">{initials(a.role)}</span>
                            <span className="si-role-copy"><strong>{a.role}</strong><small>{DUTY[a.role] || a.person}</small></span>
                            {a.apps.includes("mobile") && <em className="si-chip"><Icon name="mobile" size={12} /> Mobile app</em>}
                          </button>
                        ))}
                      </section>
                    ))}
                    {!groups.length && <p className="si-none">No role matches “{q}”.</p>}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </main>
  )
}

function ErrorLine({ err }: { err: { text: string; fix?: () => void; fixLabel?: string } }) {
  return (
    <span className="si-err" id="si-err" role="alert">
      <Icon name="alert" size={14} /> {err.text}
      {err.fix && <button type="button" onClick={err.fix}>{err.fixLabel}</button>}
    </span>
  )
}

function EyeIcon({ off }: { off: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="M3 3l18 18" />}
    </svg>
  )
}
