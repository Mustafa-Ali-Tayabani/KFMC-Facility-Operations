/**
 * Catering v2 screens: cafeteria staff-meal entitlement (5.2), the shared Staff Register on the
 * Housekeeping People Master (5.0), the cross-department event log (5.1–5.4), overdue sign-offs (section 1)
 * and the two KFMC role flags (section 3).
 */
import { StaffRoster } from "./CateringExtraViews"
import { MenuSettings } from "./MenuSelectionViews"
import { useEffect, useMemo, useState } from "react"
import Icon from "./Icon"
import { t as tr } from "./i18n"
import { F, foodConfig, setFoodConfig } from "./food-config"
import { loadEntitlements, loadEvents, entitled, type BusEvent } from "./events"
import { loadHousing } from "./housing-data"
import { allTemplates, loadForms, ownersOf, signDue, signOverdue, templateOf, type FormRecord } from "./forms-data"
import { load as loadOps, storageKey as opsKey, type RecordItem } from "./operations-data"
import { openRecord, type Actor } from "./engine"

const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—")
const stamp = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
const SEEDED = "kfmc-meal-entitlements-seeded"

/** First use: everyone housed today already eats in the cafeteria; later changes come from Housing movements. */
function seedEntitlements() {
  if (localStorage.getItem(SEEDED)) return
  const h = loadHousing()
  const existing = loadEntitlements()
  // Merge: entitlements already created by Housing events are kept as they are.
  const add = h.residents.filter((r) => r.unitId && !existing.some((e) => e.kfmcId === r.kfmcId)).map((r) => ({ kfmcId: r.kfmcId, name: r.name, from: r.arrival, source: "Housing masterlist (initial load)" }))
  localStorage.setItem("kfmc-meal-entitlements-v1", JSON.stringify([...existing, ...add]))
  localStorage.setItem(SEEDED, "1")
}

/* ───────────── Cafeteria: staff-meal entitlement by KFMC ID (5.2) ───────────── */
export function CafeteriaView({ role, onNavigate }: { role: string; onNavigate: (m: string) => void }) {
  useState(() => (seedEntitlements(), 0))
  const [list, setList] = useState(loadEntitlements)
  const [q, setQ] = useState("")
  const [check, setCheck] = useState("")
  useEffect(() => {
    const sync = () => setList(loadEntitlements())
    window.addEventListener("kfmc-events", sync)
    return () => window.removeEventListener("kfmc-events", sync)
  }, [])
  const rows = list.filter((e) => `${e.name} ${e.kfmcId}`.toLowerCase().includes(q.toLowerCase()))
  const active = list.filter((e) => !e.to || e.to >= new Date().toISOString().slice(0, 10))
  const found = check.trim() ? list.find((e) => e.kfmcId === check.trim()) : undefined
  return (
    <div className="hs-dash">
      <div className="ops-metrics">
        <div className="ops-panel"><span><Icon name="people" size={17} /></span><small>{tr("Active entitlements")}</small><strong>{active.length}</strong><b>{tr("Staff meals by KFMC ID")}</b></div>
        <div className="ops-panel"><span><Icon name="arrow" size={17} /></span><small>{tr("From Housing movements")}</small><strong>{list.filter((e) => !e.source.startsWith("Housing masterlist")).length}</strong><b>{tr("New arrivals / live-ins and exits")}</b></div>
        <button className="ops-panel" onClick={() => onNavigate("Forms")}><span><Icon name="clipboard" size={17} /></span><small>{tr("On-duty staff meal count")}</small><strong>F&N-OSM</strong><b>{tr("Per meal · feeds the monthly extract")}</b></button>
      </div>
      <article className="ops-panel">
        <span className="eyebrow">{tr("Check a KFMC ID at the counter")}</span>
        <div className="forms-toolbar">
          <span className="forms-search"><Icon name="search" size={15} /><input placeholder={tr("KFMC ID")} value={check} onChange={(e) => setCheck(e.target.value)} /></span>
          {check.trim() && <b className={`m-pill ${entitled(check.trim()) ? "ok" : "bad"}`}>{entitled(check.trim()) ? `${tr("Entitled")} · ${found?.name}` : found && found.from > new Date().toISOString().slice(0, 10) ? `${tr("Starts on")} ${day(found.from)}` : found?.to ? `${tr("Entitlement ended")} ${day(found.to)}` : tr("No entitlement")}</b>}
        </div>
        <p className="ops-muted">{tr("The entitlement starts when Housing completes a new arrival or live-in for that KFMC ID and ends on the exit or live-out date. Same person record as Housing (People Master).")}</p>
      </article>
      <article className="ops-panel hs-flush">
        <div className="forms-toolbar"><span className="forms-search"><Icon name="search" size={15} /><input placeholder={tr("Search name or KFMC ID")} value={q} onChange={(e) => setQ(e.target.value)} /></span><span className="ops-muted">{rows.length} · {role}</span></div>
        <div className="forms-table-wrap"><table className="hs-table compact">
          <thead><tr><th>{tr("Name")}</th><th>{tr("KFMC ID")}</th><th>{tr("From")}</th><th>{tr("To")}</th><th>{tr("Source")}</th><th>{tr("Status")}</th></tr></thead>
          <tbody>{rows.slice(0, 200).map((e, i) => <tr key={e.kfmcId + i}><td>{e.name}</td><td>{e.kfmcId}</td><td>{day(e.from)}</td><td>{day(e.to)}</td><td><small>{e.source}</small></td><td><b className={`m-pill ${!e.to || e.to >= new Date().toISOString().slice(0, 10) ? "ok" : ""}`}>{!e.to || e.to >= new Date().toISOString().slice(0, 10) ? tr("Active") : tr("Ended")}</b></td></tr>)}</tbody>
        </table></div>
      </article>
    </div>
  )
}

/* ───────────── Staff Register on the shared People Master (5.0) ───────────── */
/** Department of the food handlers in the shared People Master (records saved before the rename say "Food & Nutrition"). */
const FOOD_DEPT = "Catering"
const isFoodDept = (d?: string) => d === FOOD_DEPT || d === "Food & Nutrition"
const SEED_STAFF: [string, string, string, string][] = [
  ["Ravi Kumar", "Cook", "1st Shift", "2027-03-14"], ["Mohammed Salem", "Cook", "2nd Shift", "2026-12-20"], ["Anil Joseph", "Kitchen helper", "1st Shift", "2027-06-01"],
  ["Sunil Das", "Catering assistant", "1st Shift", "2026-11-30"], ["Hamza Ali", "Dishwasher", "2nd Shift", "2027-01-15"], ["Peter Gomez", "Kitchen helper", "2nd Shift", "2027-02-10"],
  ["Rasheed Khan", "Cleaner (kitchen)", "1st Shift", "2027-04-22"], ["Jomon Varghese", "Catering assistant", "2nd Shift", "2027-05-05"],
]
/** Adds the Food handlers to the Housekeeping People Master once — one person list for all departments. */
function ensureFoodStaff(): RecordItem[] {
  const db = loadOps()
  const people = db.records["Staff & Roster"] || []
  if (!people.some((p) => isFoodDept(p.department))) {
    const base = people[0]
    const add = SEED_STAFF.map(([name, cat, shift, cert], i): RecordItem => ({ ...base, id: crypto.randomUUID(), title: name, category: cat, department: FOOD_DEPT, employer: "SMEH (Dar Al-Moadat)", location: shift, code: `FN-${2101 + i}`, idExpiry: cert, status: "On duty", phone: "", email: "", nationality: "", joinDate: "2025-01-01", notes: `Food handler · health certificate expires ${cert}`, assignedStaff: [], materials: [], history: [] }))
    db.records["Staff & Roster"] = [...people, ...add]
    localStorage.setItem(opsKey, JSON.stringify(db))
  }
  return (loadOps().records["Staff & Roster"] || []).filter((p) => isFoodDept(p.department))
}
export function StaffRegisterView() {
  return <div className="hs-dash"><StaffRoster /><StaffList /></div>
}
function StaffList() {
  const [staff] = useState(ensureFoodStaff)
  const forms = loadForms()
  const hygiene = forms.records.filter((r) => r.templateId === "hygiene" && r.status !== "Draft").sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const lastCheck = (name: string) => hygiene.find((r) => Object.keys(r.extraRows || {}).some((k) => (r.extraRows[Number(k)] || []).includes(name)) || JSON.stringify(r.values).includes(name))
  const soon = (d?: string) => (d ? (new Date(d).getTime() - Date.now()) / 86400000 : 999)
  return (
    <div className="ops-panel hs-flush">
      <p className="ops-muted hx-pad">{tr("Food handlers without a login are kept in the shared People Master (Housekeeping · Staff & Roster). Supervisors assign their tasks and record checks on them; the personal hygiene checklist is recorded against these names.")}</p>
      <div className="forms-table-wrap"><table className="hs-table">
        <thead><tr><th>{tr("Name")}</th><th>{tr("Position")}</th><th>{tr("Shift")}</th><th>{tr("Contractor")}</th><th>{tr("Health certificate")}</th><th>{tr("Last hygiene check")}</th></tr></thead>
        <tbody>
          {staff.map((p) => {
            const c = lastCheck(p.title)
            const d = soon(p.idExpiry)
            return (
              <tr key={p.id}>
                <td><strong>{p.title}</strong><small>{p.code}</small></td>
                <td>{tr(p.category)}</td>
                <td>{tr(p.location)}</td>
                <td>{p.employer}</td>
                <td><b className={`m-pill ${d < 0 ? "bad" : d <= 30 ? "warn" : "ok"}`}>{d < 0 ? tr("Expired") : d <= 30 ? tr("Expires soon") : tr("Valid")}</b><small>{day(p.idExpiry)}</small></td>
                <td>{c ? <button className="hs-link" onClick={() => openRecord({ type: "form", id: c.id })}>{c.ref} · {day(c.createdAt)}</button> : <span className="ops-muted">—</span>}</td>
              </tr>
            )
          })}
        </tbody>
      </table></div>
    </div>
  )
}

/* ───────────── Cross-department event log ───────────── */
/** "step.overdue" → "Step overdue": event keys are never shown raw (A6). */
const eventLabel = (key: string) => { const w = key.replace(/[._]+/g, " ").trim(); return w.charAt(0).toUpperCase() + w.slice(1) }

export function EventLog({ limit = 30 }: { limit?: number }) {
  const [list, setList] = useState<BusEvent[]>(loadEvents)
  useEffect(() => {
    const sync = () => setList(loadEvents())
    window.addEventListener("kfmc-events", sync)
    return () => window.removeEventListener("kfmc-events", sync)
  }, [])
  return (
    <article className="ops-panel">
      <span className="eyebrow">{tr("Cross-department events")}</span>
      <h2>{tr("Event bus · what each event caused")}</h2>
      <div className="forms-list">
        {list.slice(0, limit).map((e) => (
          <div key={e.id} className="forms-row">
            <span className="forms-row-icon"><Icon name="link" size={16} /></span>
            <div><strong>{tr(eventLabel(e.type))}</strong><small>{e.summary}</small>{e.effects.length > 0 && <small>{e.effects.join(" · ")}</small>}<small>{!e.by || e.by === e.role ? tr(e.role || "System") : `${e.by} (${tr(e.role)})`} · {stamp(e.at)}{e.source ? ` · ${e.source.ref}` : ""}</small></div>
          </div>
        ))}
        {!list.length && <p className="ops-muted">{tr("No cross-department events yet. Discharging a patient, flagging isolation, a ward-inspection finding or a Housing move-in creates one.")}</p>}
      </div>
    </article>
  )
}

/* ───────────── Overdue sign-offs (section 1 time limits) ───────────── */
export function overdueSignoffs(records: FormRecord[] = loadForms().records) {
  return records.map((r) => ({ r, t: templateOf(r) })).filter((x) => x.t && signOverdue(x.t, x.r)) as { r: FormRecord; t: NonNullable<ReturnType<typeof templateOf>> }[]
}
export function OverdueSignoffs() {
  const list = useMemo(() => overdueSignoffs(), [])
  return (
    <article className="ops-panel">
      <span className="eyebrow">{tr("Sign-off time limits")}</span>
      <h2>{tr("Overdue sign-offs")} · {list.length}</h2>
      <p className="ops-muted">{tr("Per-meal records are noted by the end of that shift; every record is approved within 2 working days of submission. The current signer is reminded once it is overdue.")}</p>
      <div className="forms-table-wrap"><table className="hs-table compact">
        <thead><tr><th>{tr("Record")}</th><th>{tr("Form")}</th><th>{tr("Waiting for")}</th><th>{tr("Was due")}</th></tr></thead>
        <tbody>{list.slice(0, 60).map(({ r, t }) => <tr className="clickable" key={r.id} onClick={() => openRecord({ type: "form", id: r.id })}><td>{r.ref}</td><td>{t.code} · {t.title}</td><td>{t.chain[r.step]?.title}</td><td>{stamp(signDue(t, r)!.toISOString())}</td></tr>)}
          {!list.length && <tr><td colSpan={4} className="ops-muted">{tr("Nothing overdue.")}</td></tr>}</tbody>
      </table></div>
    </article>
  )
}

/* ───────────── Food settings: the KFMC flags ───────────── */
export function FoodSettings({ actor }: { actor: Actor }) {
  const c = foodConfig()
  const [threshold, setThreshold] = useState(String(c.execThreshold))
  const edit = actor.role === F.section
  const owners = allTemplates().filter((t) => t.dept === "food" && t.chainKind)
  return (
    <div className="hs-dash">
      <article className="ops-panel">
        <span className="eyebrow">{tr("Pending KFMC confirmation")}</span>
        <h2>{tr("Role flags")}</h2>
        <label className="hs-check"><input type="checkbox" disabled={!edit} checked={c.cafeteriaSupervisor} onChange={(e) => setFoodConfig({ cafeteriaSupervisor: e.target.checked })} /> {tr("KFMC has a separate Cafeteria Supervisor post (off: the Head Chef owns the cafeteria forms)")}</label>
        <label className="hs-check"><input type="checkbox" disabled={!edit} checked={c.mergeFso} onChange={(e) => setFoodConfig({ mergeFso: e.target.checked })} /> {tr("The Food Safety Officer and the Food Safety Specialist are the same person (Chain B step 2 becomes the Specialist)")}</label>
        <label className="hs-field">{tr("Extract amount needing the Executive Director (SAR)")}<input type="number" disabled={!edit} value={threshold} onChange={(e) => setThreshold(e.target.value)} onBlur={() => Number(threshold) !== c.execThreshold && setFoodConfig({ execThreshold: Number(threshold) || 0 })} /></label>
        {!edit && <p className="ops-muted">{tr("Read only — the KFMC Food Safety Section sets these flags.")}</p>}
      </article>
      <MenuSettings edit={edit} />
      <article className="ops-panel">
        <span className="eyebrow">{tr("Form ownership matrix")}</span>
        <div className="forms-table-wrap"><table className="hs-table compact">
          <thead><tr><th>{tr("Form")}</th><th>{tr("Chain")}</th><th>{tr("Owner")}</th><th>{tr("Co-owners (data capture)")}</th><th>{tr("Signers")}</th></tr></thead>
          <tbody>{owners.map((t) => <tr key={t.id}><td>{t.code}<small>{t.title}</small></td><td>{t.chainKind}{t.pendingOwner ? " · Pending KFMC" : ""}</td><td>{t.siteOwners ? Object.entries(t.siteOwners.map).map(([k, v]) => `${k}: ${v.join("/")}`).join(" · ") : ownersOf(t).join(" / ")}</td><td>{t.coOwners?.join(", ") || "—"}</td><td><small>{t.chain.slice(1).map((s) => `${s.label}: ${s.title}`).join(" → ")}</small></td></tr>)}</tbody>
        </table></div>
      </article>
    </div>
  )
}
