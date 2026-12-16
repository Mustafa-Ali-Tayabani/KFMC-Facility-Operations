import { DEMO_SEED, seedDemo } from "./demo/seed"
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react"
import Icon from "./Icon"
import Tabs from "./ui/Tabs"
import { isAr, t as tr } from "./i18n"
import { demoMode } from "./ss-config"
import { loadEvents } from "./event-log"
import { accounts, departments, type DeptId } from "./departments"
import { SCENARIOS, scenariosFor, type GuideScenario, type GuideStep } from "./guide-data"

/**
 * Round 3 · Part 2 — the in-app flow guide. One host (mounted once in App) renders the right-side panel
 * (a bottom sheet on phones and in the Mobile app). Open it from anywhere with openGuide(dept).
 * Steps tick automatically from the event bus ("kfmc-events") and from screen confirmations ("kfmc-toast").
 */
const OPEN_KEY = "kfmc-guide-open" // sessionStorage: survives the reload done by "Go there"
const PROGRESS_KEY = "kfmc-guide-progress" // localStorage: cleared by "Reset demo data"
type Progress = Record<string, { at: number; ticks: string[]; startedAt?: string }>
type OpenState = { dept: DeptId; scenario?: string }

export const openGuide = (dept?: DeptId) => window.dispatchEvent(new CustomEvent("kfmc-guide", { detail: dept }))
/** Screens call this with their confirmation text so a guide step can tick itself. */
export const announce = (msg: string) => { if (msg) window.dispatchEvent(new CustomEvent("kfmc-toast", { detail: msg })) }

const readProgress = (): Progress => { try { return JSON.parse(localStorage.getItem(PROGRESS_KEY) || "{}") } catch { return {} } }
const writeProgress = (p: Progress) => localStorage.setItem(PROGRESS_KEY, JSON.stringify(p))
const readOpen = (): OpenState | null => { try { return JSON.parse(sessionStorage.getItem(OPEN_KEY) || "null") } catch { return null } }
const deptOfRole = (role: string) => accounts.find((a) => a.role === role)?.dept
const pick = (en: string, ar: string) => (isAr() ? ar : en)

/** **bold** → <strong>. */
function Rich({ text }: { text: string }) {
  return <>{text.split("**").map((p, i) => (i % 2 ? <strong key={i}>{p}</strong> : <Fragment key={i}>{p}</Fragment>))}</>
}
const initials = (role: string) => role.replace(/[^A-Za-z ]/g, " ").split(/\s+/).filter((w) => w && w[0] === w[0].toUpperCase()).slice(0, 2).map((w) => w[0]).join("")

function matches(step: GuideStep, kind: "event" | "toast", value: string) {
  if (!step.doneWhen) return false
  return step.doneWhen.split("|").some((m) => {
    const [k, ...rest] = m.split(":"), want = rest.join(":").toLowerCase()
    return k === kind && (kind === "event" ? value === want : value.toLowerCase().includes(want))
  })
}

/** Opens the step's screen as its role (demo mode). */
export function goTo(step: GuideStep, scenario: GuideScenario) {
  const acc = accounts.find((a) => a.role === step.role)
  if (!acc) return
  const mode = acc.apps.includes(step.app) ? step.app : acc.apps[0]
  sessionStorage.setItem("qbs-session", JSON.stringify({ role: acc.role, mode, dept: acc.dept }))
  sessionStorage.setItem(OPEN_KEY, JSON.stringify({ dept: scenario.dept, scenario: scenario.id }))
  window.history.replaceState(null, "", `#${encodeURIComponent(step.screen)}${step.tab ? `?tab=${step.tab}` : ""}`)
  window.location.reload()
}

export function GuideButton({ dept, compact }: { dept: DeptId; compact?: boolean }) {
  return (
    <button type="button" className={compact ? "m-icon-btn guide-btn" : "ui-icon-btn ui-round guide-btn"} aria-label={tr("Guide")} title={tr("Guide · how to run this flow")} onClick={() => openGuide(dept)}>
      <Icon name="book" size={18} />
    </button>
  )
}

export default function GuideHost({ dept: currentDept, role, mobile }: { dept?: DeptId; role?: string; mobile?: boolean }) {
  const [open, setOpen] = useState<OpenState | null>(readOpen)
  const [progress, setProgress] = useState<Progress>(readProgress)
  const [narrow, setNarrow] = useState(() => window.matchMedia("(max-width: 767px)").matches)
  useEffect(() => {
    const m = window.matchMedia("(max-width: 767px)"), on = () => setNarrow(m.matches)
    m.addEventListener("change", on)
    return () => m.removeEventListener("change", on)
  }, [])
  useEffect(() => {
    const on = (e: Event) => setOpen({ dept: ((e as CustomEvent).detail as DeptId) || currentDept || "food" })
    window.addEventListener("kfmc-guide", on)
    return () => window.removeEventListener("kfmc-guide", on)
  }, [currentDept])
  useEffect(() => { if (open) sessionStorage.setItem(OPEN_KEY, JSON.stringify(open)); else sessionStorage.removeItem(OPEN_KEY) }, [open])
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null) }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k) }, [open])

  const save = (p: Progress) => { setProgress(p); writeProgress(p) }
  const scenario = open?.scenario ? SCENARIOS.find((x) => x.id === open.scenario) : undefined
  const state = scenario ? progress[scenario.id] || { at: 0, ticks: [] } : undefined

  // Auto-tick: the first open step (from the current one on) whose matcher fits what just happened.
  useEffect(() => {
    if (!scenario || !state) return
    const tick = (kind: "event" | "toast", value: string) => {
      const cur = readProgress()[scenario.id] || { at: 0, ticks: [] }
      const i = scenario.steps.findIndex((st, n) => n >= cur.at && !cur.ticks.includes(st.id) && matches(st, kind, value))
      if (i < 0) return
      const next = { ...readProgress(), [scenario.id]: { ...cur, ticks: [...cur.ticks, scenario.steps[i].id], at: Math.min(i + 1, scenario.steps.length - 1) } }
      save(next)
    }
    const onEvent = () => { const e = loadEvents()[0]; if (e) tick("event", e.type) }
    const onToast = (e: Event) => tick("toast", String((e as CustomEvent).detail || ""))
    window.addEventListener("kfmc-events", onEvent)
    window.addEventListener("kfmc-toast", onToast)
    return () => { window.removeEventListener("kfmc-events", onEvent); window.removeEventListener("kfmc-toast", onToast) }
  }, [scenario?.id])

  // On the web the panel is docked beside the app (not modal): the page shrinks so both stay usable.
  useEffect(() => {
    document.documentElement.classList.toggle("guide-docked", !!open && !(mobile || narrow))
    return () => document.documentElement.classList.remove("guide-docked")
  }, [open, mobile, narrow])

  if (!open) return null
  const sheet = mobile || narrow
  const setAt = (at: number) => scenario && save({ ...progress, [scenario.id]: { ...state!, at } })
  const toggle = (id: string) => scenario && save({ ...progress, [scenario.id]: { ...state!, ticks: state!.ticks.includes(id) ? state!.ticks.filter((x) => x !== id) : [...state!.ticks, id] } })
  const start = (sc: GuideScenario) => {
    // Load scenario: rebuild the demo data as it is just before step 1, so every walkthrough starts clean.
    if (demoMode()) {
      if (!window.confirm(tr("Load the demo data for this scenario? Changes made in this browser are cleared."))) return
      seedDemo(DEMO_SEED, sc.id)
    }
    writeProgress({ ...readProgress(), [sc.id]: { at: 0, ticks: [], startedAt: new Date().toISOString() } })
    if (demoMode()) goTo(sc.steps[0], sc)
    else save(readProgress())
  }

  return (
    <div className={`guide-layer ${sheet ? "sheet" : ""}`} role="presentation" onClick={(e) => { if (e.target === e.currentTarget) setOpen(null) }}>
      <aside className="guide" role="dialog" aria-modal="false" aria-label={tr("Guide")}>
        <header className="guide-head">
          {scenario ? (
            <button type="button" className="ui-icon-btn guide-back" aria-label={tr("All scenarios")} onClick={() => setOpen({ dept: open.dept })}><Icon name="chevron" size={16} /></button>
          ) : <span className="guide-mark"><Icon name="book" size={18} /></span>}
          <div className="guide-title">
            <strong>{scenario ? pick(scenario.titleEn, scenario.titleAr) : tr("How to run this flow")}</strong>
            <small>{scenario ? `${tr(departments.find((d) => d.id === scenario.dept)!.name)} · ${tr("{n} min", { n: scenario.minutes })}` : tr("Step-by-step demo scenarios")}</small>
          </div>
          <button type="button" className="ui-icon-btn" aria-label={tr("Close")} onClick={() => setOpen(null)}><Icon name="close" size={16} /></button>
        </header>

        {!scenario ? (
          <ScenarioList dept={open.dept} role={role} progress={progress} onDept={(d) => setOpen({ dept: d })} onOpen={(id) => setOpen({ dept: open.dept, scenario: id })} />
        ) : (
          <ScenarioView sc={scenario} state={state!} role={role} onStart={() => start(scenario)} onAt={setAt} onToggle={toggle} />
        )}
      </aside>
    </div>
  )
}

function ScenarioList({ dept, role, progress, onDept, onOpen }: { dept: DeptId; role?: string; progress: Progress; onDept: (d: DeptId) => void; onOpen: (id: string) => void }) {
  const list = scenariosFor(dept)
  const [lang, setLang] = useState<"en" | "ar">(isAr() ? "ar" : "en")
  return (
    <div className="guide-body">
      <Tabs variant="segmented" label="Department" className="guide-depts" value={dept} onChange={(d) => onDept(d as DeptId)} items={departments.map((d) => ({ key: d.id, label: { housekeeping: "Housekeeping", housing: "Housing", food: "Catering", executive: "Support" }[d.id] }))} />
      <ol className="guide-list">
        {list.map((sc) => {
          const p = progress[sc.id], done = p?.ticks.length || 0
          const mine = role && sc.steps.some((x) => x.role === role)
          return (
            <li key={sc.id}>
              <button type="button" className="guide-card" onClick={() => onOpen(sc.id)}>
                <strong>{pick(sc.titleEn, sc.titleAr)}</strong>
                <span>{pick(sc.goalEn, sc.goalAr)}</span>
                <small>
                  <span>{tr("{n} steps", { n: sc.steps.length })}</span><span>{tr("{n} min", { n: sc.minutes })}</span>
                  {mine && <span className="guide-you">{tr("You take part")}</span>}
                  {done > 0 && <span className="guide-prog">{tr("{a} of {b} done", { a: done, b: sc.steps.length })}</span>}
                </small>
              </button>
            </li>
          )
        })}
      </ol>
      <footer className="guide-export">
        <span>{tr("Export guide (PDF)")}</span>
        <Tabs variant="segmented" label="Language" value={lang} onChange={(v) => setLang(v as "en" | "ar")} items={[["en", "English"], ["ar", "Arabic"]]} />
        <button type="button" className="guide-primary ghost" onClick={() => exportGuide(dept, lang)}><Icon name="report" size={15} /> {tr("Export")}</button>
      </footer>
    </div>
  )
}

function ScenarioView({ sc, state, role, onStart, onAt, onToggle }: { sc: GuideScenario; state: { at: number; ticks: string[]; startedAt?: string }; role?: string; onStart: () => void; onAt: (n: number) => void; onToggle: (id: string) => void }) {
  const roles = useMemo(() => [...new Set(sc.steps.map((x) => x.role))], [sc.id])
  const at = Math.min(state.at, sc.steps.length - 1)
  const demo = demoMode()
  return (
    <div className="guide-body">
      <section className="guide-intro">
        <p>{pick(sc.goalEn, sc.goalAr)}</p>
        <div className="guide-roles" aria-label={tr("Roles involved")}>{roles.map((r) => <span key={r} className={r === role ? "me" : ""}><i>{initials(r)}</i>{tr(r)}</span>)}</div>
        <p className="guide-notice"><Icon name="sparkles" size={14} /> <span><b>{tr("What to notice")}:</b> {pick(sc.noticeEn, sc.noticeAr)}</span></p>
        {demo && (
          <button type="button" className="guide-primary" onClick={onStart}><Icon name="arrow" size={15} /> {state.startedAt ? tr("Restart this scenario") : tr("Start this scenario")}</button>
        )}
      </section>
      <ol className="guide-steps">
        {sc.steps.map((st, i) => {
          const done = state.ticks.includes(st.id), cur = i === at
          return (
            <li key={st.id} className={`${cur ? "cur" : ""} ${done ? "done" : ""}`}>
              <button type="button" className="guide-tick" aria-pressed={done} aria-label={done ? tr("Mark as not done") : tr("Mark as done")} onClick={() => onToggle(st.id)}>
                {done ? <Icon name="check" size={14} /> : i + 1}
              </button>
              <div className="guide-step">
                <button type="button" className="guide-step-head" aria-expanded={cur} onClick={() => onAt(i)}>
                  <span className="guide-avatar" aria-hidden>{initials(st.role)}</span>
                  <span><strong>{tr(st.role)}</strong><small>{tr(st.screen === "Requests" ? "Requests & Approvals" : st.screen === "Unit Work" ? "Make-ready & Inspections" : st.screen === "Movements" ? "Movement Log" : st.screen === "Maintenance" ? "Maintenance Requests" : st.screen)}{st.app === "mobile" ? ` · ${tr("Mobile app")}` : ""}</small></span>
                </button>
                {cur && (
                  <div className="guide-detail">
                    <p><b>{tr("What to do")}</b><Rich text={pick(st.doEn, st.doAr)} /></p>
                    <p><b>{tr("What you'll see")}</b>{pick(st.expectEn, st.expectAr)}</p>
                    <div className="guide-actions">
                      {demo && <button type="button" className="guide-primary" onClick={() => goTo(st, sc)}><Icon name="arrow" size={15} /> {tr("Go there")}</button>}
                      {!done && <button type="button" className="guide-primary ghost" onClick={() => onToggle(st.id)}><Icon name="check" size={15} /> {tr("Mark as done")}</button>}
                      {st.doneWhen && !done && <small className="guide-auto">{tr("Ticks itself when the app records this step.")}</small>}
                    </div>
                  </div>
                )}
              </div>
            </li>
          )
        })}
      </ol>
      <footer className="guide-pager">
        <span>{tr("Step {a} of {b}", { a: at + 1, b: sc.steps.length })}</span>
        <button type="button" className="guide-primary ghost" disabled={at === 0} onClick={() => onAt(at - 1)}>{tr("Back")}</button>
        <button type="button" className="guide-primary" disabled={at === sc.steps.length - 1} onClick={() => onAt(at + 1)}>{tr("Next")}</button>
      </footer>
    </div>
  )
}

/* ───────────── Printable guide (PDF via the browser's print dialog) ───────────── */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
const bold = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
export function guideHtml(dept: DeptId, lang: "en" | "ar"): string {
  const ar = lang === "ar"
  const T = (en: string, a: string) => (ar ? a : en)
  const d = departments.find((x) => x.id === dept)!
  const role = (r: string) => (ar ? ROLE_AR[r] || r : r)
  const body = scenariosFor(dept).map((sc, n) => `
    <section>
      <h2>${n + 1}. ${esc(T(sc.titleEn, sc.titleAr))}</h2>
      <p class="meta">${T(`${sc.steps.length} steps · about ${sc.minutes} minutes`, `${sc.steps.length} خطوة · حوالي ${sc.minutes} دقيقة`)}</p>
      <p><b>${T("Goal", "الهدف")}:</b> ${esc(T(sc.goalEn, sc.goalAr))}</p>
      <p><b>${T("Roles", "الأدوار")}:</b> ${[...new Set(sc.steps.map((x) => x.role))].map((r) => esc(role(r))).join(" · ")}</p>
      <p><b>${T("What to notice", "ما يجب ملاحظته")}:</b> ${esc(T(sc.noticeEn, sc.noticeAr))}</p>
      <table><thead><tr><th>#</th><th>${T("Role · screen", "الدور · الشاشة")}</th><th>${T("What to do", "ما يجب فعله")}</th><th>${T("What you'll see", "النتيجة المتوقعة")}</th></tr></thead><tbody>
      ${sc.steps.map((st, i) => `<tr><td>${i + 1}</td><td><b>${esc(role(st.role))}</b><br><small>${esc(st.screen)}${st.app === "mobile" ? T(" · Mobile app", " · تطبيق الجوال") : ""}</small></td><td>${bold(T(st.doEn, st.doAr))}</td><td>${esc(T(st.expectEn, st.expectAr))}</td></tr>`).join("")}
      </tbody></table>
    </section>`).join("")
  return `<!doctype html><html lang="${lang}" dir="${ar ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>${esc(T(`${d.name} · demo guide`, `${d.nameAr} · دليل العرض`))}</title>
  <style>body{font-family:"IBM Plex Sans","IBM Plex Sans Arabic",system-ui,sans-serif;color:#0F172A;margin:32px;font-size:12px;line-height:1.5}h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:24px 0 4px;color:#13679E}.meta{color:#64748B;margin:0 0 8px}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #E2E8F0;padding:6px 8px;vertical-align:top;text-align:start}th{background:#F2F9FD}section{break-inside:auto}tr{break-inside:avoid}small{color:#64748B}@page{margin:14mm}</style></head>
  <body><h1>${esc(T(`${d.name} · how to run the demo flows`, `${d.nameAr} · طريقة تشغيل سيناريوهات العرض`))}</h1><p class="meta">${esc(T("King Fahad Medical City · Facility Support Services", "مدينة الملك فهد الطبية · الخدمات المساندة للمرافق"))}</p>${body}</body></html>`
}
export function exportGuide(dept: DeptId, lang: "en" | "ar") {
  const w = window.open("", "_blank")
  if (!w) return
  w.document.write(guideHtml(dept, lang))
  w.document.close()
  w.focus()
  setTimeout(() => w.print(), 300)
}
/** Role names for the Arabic printout (the screen uses the DOM translator instead). */
const ROLE_AR: Record<string, string> = {
  Cleaner: "عامل نظافة", "Team Leader": "قائد فريق", Supervisor: "مشرف", "General Supervisor": "مشرف عام", "Housekeeping Section Head": "رئيس قسم النظافة",
  "Charge Nurse": "الممرضة المسؤولة", "Disinfection Technician": "فني التطهير", "Infection Control Practitioner": "ممارس مكافحة العدوى",
  Resident: "ساكن", "Housing Coordinator": "منسق الإسكان", "Housing Supervisor": "مشرف الإسكان", "Planning Unit Head": "رئيس وحدة التخطيط", "HPRR Dept. Chairperson": "رئيس قسم HPRR",
  "Housing Admin. Chairperson": "رئيس إدارة الإسكان", "Maintenance Supervisor": "مشرف الصيانة", "HR / Recruitment Office": "الموارد البشرية / مكتب التوظيف",
  "Clinical Dietitian": "أخصائي التغذية العلاجية", "Ward Nurse": "ممرضة الجناح", "Diet Technician": "فني الحميات", "Food Server": "موزع الطعام", "Nutrition Supervisor": "مشرف التغذية",
  "Food Storekeeper": "أمين مخزن الأغذية", "Head Chef": "رئيس الطهاة", "Food Safety Specialist": "أخصائي سلامة الغذاء", "Food Safety Officer": "مسؤول سلامة الغذاء", "Food Safety Section": "قسم سلامة الغذاء",
  "KFMC Head of F&N Section": "رئيس قسم الأغذية والتغذية", "Contractor Accountant": "محاسب المقاول", "Contractor Project Manager": "مدير مشروع المقاول",
  "Support Services Accountant": "محاسب الخدمات المساندة", "Support Services Director": "مدير الخدمات المساندة", "Executive Director of Operations": "المدير التنفيذي للعمليات",
  "Quality / Infection Control Officer": "مسؤول الجودة / مكافحة العدوى", "Contract Administrator": "مسؤول العقود", "Support Coordinator": "منسق الدعم", "Support Technician": "فني الدعم",
}
export type { ReactNode }
