import { PatientMenuPage } from "./MenuSelectionViews"
import { migrateRoleNames } from "./food-config"
migrateRoleNames()
import { Suspense, lazy, useEffect, useState } from "react"
import { Landing, SignIn } from "./Login"
import GuideHost from "./Guide"
import Operations from "./Operations"
import DeptWorkspace from "./DeptWorkspace"
import DeviceFrame from "./DeviceFrame"
import { bootEngine } from "./form-links"
import { demoMode } from "./ss-config"
const StyleGuide = lazy(() => import("./ui/StyleGuide"))
import { escalationSweep, syncMaintenanceApprovals } from "./ss-data"
import { accountFor, accounts, type Account, type AppKind, type DeptId } from "./departments"

type AppMode = "entry" | "login" | "web" | "mobile"
type Session = { role: string; mode: AppMode; dept: DeptId; kind?: AppKind }

export default function App() {
  const [mode, setMode] = useState<AppMode>("entry")
  const [loginKind, setLoginKind] = useState<AppKind>("web")
  const [dept, setDept] = useState<DeptId>("housekeeping")
  const [role, setRole] = useState("Supervisor")
  const account = accountFor(role)
  const person = account?.person || role

  const persist = (s: Session) => window.sessionStorage.setItem("qbs-session", JSON.stringify(s))
  // Shared engine: raise findings for records submitted before it existed, escalate overdue items.
  useEffect(() => {
    const boot = () => {
      bootEngine()
      escalationSweep()
      syncMaintenanceApprovals()
    }
    boot()
    document.body.classList.toggle("no-demo", !demoMode())
    const timer = window.setInterval(boot, 60000)
    return () => window.clearInterval(timer)
  }, [])
  const [, setHash] = useState(window.location.hash)
  useEffect(() => {
    const on = () => setHash(window.location.hash)
    window.addEventListener("hashchange", on)
    return () => window.removeEventListener("hashchange", on)
  }, [])
  useEffect(() => {
    const saved = window.sessionStorage.getItem("qbs-session")
    if (!saved) return
    try {
      const parsed = JSON.parse(saved) as Session
      if (parsed.mode === "login") {
        setDept(parsed.dept || "housekeeping")
        setLoginKind(parsed.kind === "mobile" ? "mobile" : "web")
        setMode("login")
        return
      }
      const found = accountFor(parsed.role)
      if (found && found.apps.includes(parsed.mode as AppKind)) {
        setRole(found.role)
        setDept(found.dept)
        setMode(parsed.mode)
      }
    } catch {
      window.sessionStorage.removeItem("qbs-session")
    }
  }, [])

  function openLogin(nextDept: DeptId, kind?: AppKind) {
    const apps = accounts.filter((a) => a.dept === nextDept).flatMap((a) => a.apps)
    const k = kind && apps.includes(kind) ? kind : apps.includes("web") ? "web" : "mobile"
    setDept(nextDept)
    setLoginKind(k)
    setMode("login")
    persist({ role, mode: "login", dept: nextDept, kind: k })
  }
  function completeLogin(a: Account, kind: AppKind = loginKind) {
    setRole(a.role)
    setDept(a.dept)
    setMode(kind)
    persist({ role: a.role, mode: kind, dept: a.dept })
  }
  function switchApp(kind: AppKind) {
    if (!account?.apps.includes(kind)) {
      window.sessionStorage.removeItem("qbs-session")
      return openLogin(dept, kind)
    }
    setMode(kind)
    persist({ role, mode: kind, dept })
  }
  function signOut() {
    window.sessionStorage.removeItem("qbs-session")
    openLogin(dept, mode === "mobile" ? "mobile" : "web")
  }
  function changeDemoRole(nextRole: string) {
    // DEMO_MODE off: no role switching — each step is signed by a user who signed in with that role.
    if (!demoMode()) return
    const next = accountFor(nextRole)
    if (!next) return
    const nextMode = next.apps.includes(mode as AppKind) ? mode : next.apps[0]
    setRole(next.role)
    setDept(next.dept)
    setMode(nextMode)
    persist({ role: next.role, mode: nextMode, dept: next.dept })
  }

  // Patient self-service menu page (QR on the bed): no login, tied to bed + MRN.
  if (window.location.hash.startsWith("#patient-menu")) return <PatientMenuPage />
  // UI style page (redesign §12): demo builds only.
  if (window.location.hash === "#UI" && demoMode()) return <Suspense fallback={null}><StyleGuide /></Suspense>
  const guide = demoMode() ? <GuideHost dept={mode === "entry" || mode === "login" ? undefined : dept} role={mode === "entry" || mode === "login" ? undefined : role} mobile={mode === "mobile"} /> : null
  if (mode === "entry") return <><Landing onOpen={(d) => openLogin(d)} />{guide}</>
  // The sign-in page is full screen for both apps; Mobile roles land in the phone frame after signing in.
  if (mode === "login") return <><SignIn key={dept} dept={dept} kind={loginKind} onKind={(k) => { setLoginKind(k); persist({ role, mode: "login", dept, kind: k }) }} onDept={(d) => openLogin(d, loginKind)} onBack={() => { window.sessionStorage.removeItem("qbs-session"); setMode("entry") }} onSuccess={completeLogin} />{guide}</>
  const workspace =
    dept === "housekeeping" ? (
      <Operations role={role} person={person} mobile={mode === "mobile"} onSwitch={switchApp} onSignOut={signOut} onRoleChange={changeDemoRole} />
    ) : (
      <DeptWorkspace key={dept} dept={dept} role={role} person={person} mobile={mode === "mobile"} onSwitch={switchApp} onSignOut={signOut} onRoleChange={changeDemoRole} />
    )
  return <>{mode === "mobile" ? <DeviceFrame>{workspace}</DeviceFrame> : workspace}{guide}</>
}
