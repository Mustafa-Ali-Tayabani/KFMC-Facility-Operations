import { useEffect, useState, type ReactNode } from "react"
import Icon from "./Icon"
import { accountFor, clearPendingOpen, rememberOpen, takePendingOpen } from "./departments"
import {
  housingKey,
  loadHousing,
  ccList,
  housingTerms,
  relocationReasons,
  saveHousing,
  stagesFor,
  unitName,
  unitStatuses,
  unitUses,
  isLive,
  floorName,
  chairApproval,
  otherReasons,
  nextRegisterRef,
  residentState,
  blockingRequest,
  mapMovementType,
  type UnitUse,
  type RegisterStatus,
  type HousingDb,
  type HousingRequest,
  type Movement,
  type MovementType,
  type RequestKind,
  type Resident,
  type Unit,
  type UnitStatus,
  type WaitingEntry, HR_ROLE, allocationBlock, needsHr, unpaidBills, isVacant } from "./housing-data"
import Select from "./Select"
import { INSPECTOR, cycleItems, inspectBlocker, inspectUnit, startPreparation, startRestoration } from "./housing-links"
import { openRecord, taskClosed, useEngine } from "./engine"

export function useHousing() {
  const [db, setDb] = useState<HousingDb>(loadHousing)
  useEffect(() => {
    const sync = (e: StorageEvent) => e.key === housingKey && setDb(loadHousing())
    window.addEventListener("storage", sync)
    return () => window.removeEventListener("storage", sync)
  }, [])
  const save = (next: HousingDb) => {
    saveHousing(next)
    setDb(next)
  }
  return [db, save] as const
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—")
const stamp = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
const statusTone = (s: string) => (["Occupied", "Completed", "Done", "Approved"].includes(s) ? "ok" : ["Available", "Planned"].includes(s) ? "" : ["Rejected", "Declined", "Rejected by resident", "Out of service", "Isolation", "Emergency"].includes(s) ? "bad" : "warn")
const residentOf = (db: HousingDb, id?: string) => db.residents.find((r) => r.id === id)

function Panel({ title, eyebrow, onClose, children }: { title: string; eyebrow?: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    document.addEventListener("keydown", key)
    return () => document.removeEventListener("keydown", key)
  }, [onClose])
  return (
    <div className="ops-modal-backdrop" onClick={onClose}>
      <section className="ops-modal hs-panel" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            {eyebrow && <span className="eyebrow">{eyebrow}</span>}
            <h2>{title}</h2>
          </div>
          <button onClick={onClose} aria-label="Close">×</button>
        </header>
        {children}
      </section>
    </div>
  )
}

/* ───────────── Dashboard ───────────── */
export function HousingDashboard({ db, onNavigate }: { db: HousingDb; onNavigate: (m: string) => void }) {
  const live = db.units.filter(isLive)
  const occupied = live.filter((u) => u.status === "Occupied").length
  const vacant = live.filter(isVacant).length
  const ready = live.filter((u) => u.status === "Available").length
  const open = db.requests.filter((r) => r.status === "In progress")
  const overdue = overdueEvacuations(db)
  const [person, setPerson] = useState<string | null>(null)
  const stageCount = (kind: "Evacuation" | "Other") => open.filter((r) => (kind === "Evacuation") === (r.kind === "Evacuation"))
  return (
    <div className="hs-dash">
      <div className="ops-metrics">
        {[
          ["Housing units", live.length, `${db.groups.length} housing groups`, "Units", "building"],
          ["Occupancy", `${pct(occupied, live.length)}%`, `${occupied} occupied · ${vacant} vacant · ${ready} available to allocate`, "Units", "people"],
          ["Open requests", open.length, `${stageCount("Other").length} accommodation / relocation · ${stageCount("Evacuation").length} evacuation`, "Requests", "clipboard"],
          ["Waiting list", db.waiting.filter((w) => w.action === "Pending" || w.action === "Planned").length, "Pending & planned", "Waiting List", "clock"],
        ].map(([label, value, note, target, icon]) => (
          <button key={String(label)} className="ops-panel" onClick={() => onNavigate(String(target))}>
            <span><Icon name={icon as "building"} size={17} /></span>
            <small>{label}</small>
            <strong>{value}</strong>
            <b>{note}</b>
          </button>
        ))}
      </div>
      <article className="ops-panel">
        <span className="eyebrow">Unit lifecycle · staff units</span>
        <div className="hs-pipeline">
          {unitStatuses.map((st) => <button key={st} className={`hs-unit s-${st.replace(/\s/g, "")}`} onClick={() => onNavigate("Units")}><strong>{live.filter((u) => u.status === st).length}</strong><small>{st}</small></button>)}
        </div>
      </article>
      {overdue.length > 0 && (
        <div className="hs-alert">
          <Icon name="alert" size={17} />
          <div>
            <strong>{overdue.length} evacuation{overdue.length === 1 ? "" : "s"} past the 14-day handover limit</strong>
            <small>{overdue.map((r) => `${r.ref} · ${residentOf(db, r.residentId)?.name}`).join(" · ")} — Housing terms §10–11</small>
          </div>
          <button onClick={() => onNavigate("Requests")}>Review</button>
        </div>
      )}
      <div className="hs-grid-2">
        <article className="ops-panel">
          <span className="eyebrow">Daily report · all hospitals</span>
          <h2>Occupancy by housing group</h2>
          <table className="hs-table compact">
            <thead>
              <tr><th>Group</th><th>Hospital</th><th>Staff units</th><th>Occupied</th><th>Vacant</th><th>Guest / office / other use</th><th>Occupancy</th></tr>
            </thead>
            <tbody>
              {db.groups.map((g) => {
                const us = db.units.filter((u) => u.group === g.id)
                const l = us.filter(isLive)
                const o = l.filter((u) => u.status === "Occupied").length
                const v = l.filter(isVacant).length
                return (
                  <tr key={g.id}>
                    <td><strong>{g.code}</strong></td>
                    <td>{g.hospital}<small dir="rtl">{g.hospitalAr}</small></td>
                    <td>{l.length}</td>
                    <td>{o}</td>
                    <td>{v}</td>
                    <td>{us.length - l.length}</td>
                    <td><span className="hs-bar"><i style={{ width: `${pct(o, l.length)}%` }} /></span>{pct(o, l.length)}%</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </article>
        <article className="ops-panel">
          <span className="eyebrow">Workflow</span>
          <h2>Requests by stage</h2>
          <div className="hs-stages">
            {(["Accommodation", "Evacuation"] as const).map((kind) => (
              <div key={kind}>
                <h3>{kind === "Accommodation" ? "Accommodation & relocation (8.5)" : "Evacuation (8.3)"}</h3>
                {stagesFor(kind).map((s, i) => {
                  const n = open.filter((r) => (kind === "Evacuation" ? r.kind === "Evacuation" : r.kind !== "Evacuation") && r.stage === i).length
                  return (
                    <button key={s.label} className={n ? "has" : ""} onClick={() => onNavigate("Requests")}>
                      <span>{i + 1}</span>
                      <em>{s.label}<small>{s.roles.join(" / ")}</small></em>
                      <b>{n}</b>
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        </article>
      </div>
      <article className="ops-panel">
        <span className="eyebrow">Movement log</span>
        <h2>Recent movements</h2>
        <MovementTable db={db} rows={db.movements.slice(0, 8)} onOpenResident={setPerson} />
        {person && <ResidentPanel db={db} residentId={person} onClose={() => setPerson(null)} />}
      </article>
    </div>
  )
}

export function overdueEvacuations(db: HousingDb) {
  const limit = Date.now() - 14 * 86400000
  return db.requests.filter((r) => r.kind === "Evacuation" && r.status === "In progress" && r.lastWorkingDay && new Date(r.lastWorkingDay).getTime() < limit)
}

/* ───────────── Units ───────────── */
const floorOrder = (f: string) => (f.startsWith("Ground") ? 0 : parseInt(f) || 99)
export function UnitsView({ db, role, onSave }: { db: HousingDb; role: string; onSave: (db: HousingDb, msg: string) => void }) {
  const [group, setGroup] = useState(db.groups[0].id)
  const [status, setStatus] = useState("All")
  const [use, setUse] = useState("All")
  const [floor, setFloor] = useState("All")
  const [query, setQuery] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const inGroup = db.units.filter((u) => u.group === group)
  const units = inGroup
    .filter((u) => (status === "All" || u.status === status) && (use === "All" || u.use === use) && (floor === "All" || u.floor === floor))
    .filter((u) => `${u.building} ${u.unit} ${residentOf(db, u.residentId)?.name || ""}`.toLowerCase().includes(query.toLowerCase()))
  const editable = ["Housing Coordinator", "Housing Supervisor", "Chairperson, Housing Planning and Residents Relations Department"].includes(role)
  const buildings = [...new Set(inGroup.map((u) => u.building))]
  const floors = [...new Set(inGroup.map((u) => u.floor))].sort((x, y) => floorOrder(x) - floorOrder(y))
  const g = db.groups.find((x) => x.id === group)!
  const open = db.units.find((u) => u.id === openId) || null
  const [person, setPerson] = useState<string | null>(null)
  return (
    <div>
      <div className="hs-groups">
        {db.groups.map((x) => {
          const l = db.units.filter((u) => u.group === x.id && isLive(u))
          return (
            <button key={x.id} className={group === x.id ? "active" : ""} onClick={() => { setGroup(x.id); setFloor("All") }}>
              <strong>{x.code}</strong>
              <small>{x.hospital}</small>
              <em>{pct(l.filter((u) => u.status === "Occupied").length, l.length)}% occupied</em>
            </button>
          )
        })}
      </div>
      <div className="forms-toolbar">
        <span className="forms-search"><Icon name="search" size={15} /><input placeholder="Search unit or resident" value={query} onChange={(e) => setQuery(e.target.value)} /></span>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Unit status">
          <option value="All">All statuses</option>
          {unitStatuses.map((x) => <option key={x}>{x}</option>)}
        </Select>
        <Select value={use} onChange={(e) => setUse(e.target.value)} aria-label="Unit use">
          <option value="All">All uses</option>
          {unitUses.map((x) => <option key={x}>{x}</option>)}
        </Select>
        <Select value={floor} onChange={(e) => setFloor(e.target.value)} aria-label="Floor">
          <option value="All">All floors</option>
          {floors.map((x) => <option key={x}>{x}</option>)}
        </Select>
        <span className="ops-muted">{g.hospitalAr} · {units.length} units shown</span>
      </div>
      {buildings.map((b) => {
        const list = units.filter((u) => u.building === b)
        if (!list.length) return null
        const bFloors = [...new Set(list.map((u) => u.floor))].sort((x, y) => floorOrder(x) - floorOrder(y))
        return (
          <section key={b} className="hs-building">
            <h3>Building {b} <small>{list.length} units</small></h3>
            {bFloors.map((f) => (
              <div key={f} className="hs-floor">
                <span className="hs-floor-label">{f === "Ground" ? "Ground floor" : f.includes("+") ? f : `${f} floor`}</span>
                <div className="hs-unit-grid">
                  {list.filter((u) => u.floor === f).map((u) => (
                    <button key={u.id} className={`hs-unit s-${u.status.replace(/\s/g, "")} ${u.use !== "Staff" ? `use-${u.use.replace(/\s/g, "")}` : ""}`} onClick={() => setOpenId(u.id)} title={`${u.unit} · ${u.status} · ${u.use} · ${u.rooms} room(s)`}>
                      <strong>{u.unit}</strong>
                      <small>{u.use !== "Staff" ? u.use : u.status === "Occupied" ? residentOf(db, u.residentId)?.name.split(" ")[0] : u.status}</small>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </section>
        )
      })}
      <div className="hs-legend">
        {unitStatuses.map((x) => <span key={x} className={`hs-unit s-${x.replace(/\s/g, "")}`}>{x}</span>)}
        {unitUses.filter((x) => x !== "Staff").map((x) => <span key={x} className={`hs-unit s-Available use-${x.replace(/\s/g, "")}`}>{x} (use)</span>)}
      </div>
      {open && (
        <UnitPanel
          db={db}
          unit={open}
          editable={editable}
          onClose={() => setOpenId(null)}
          onChange={(patch, msg) => onSave({ ...db, units: db.units.map((u) => (u.id === open.id ? { ...u, ...patch } : u)) }, msg)}
          role={role}
          onSaveDb={onSave}
          onOpenResident={(id) => { setOpenId(null); setPerson(id) }}
        />
      )}
      {person && <ResidentPanel db={db} residentId={person} onClose={() => setPerson(null)} />}
    </div>
  )
}

function UnitPanel({ db, unit, editable, onClose, onChange, onOpenResident, role, onSaveDb }: { db: HousingDb; unit: Unit; editable: boolean; onClose: () => void; onChange: (patch: Partial<Unit>, msg: string) => void; onOpenResident?: (id: string) => void; role?: string; onSaveDb?: (db: HousingDb, msg: string) => void }) {
  const engine = useEngine()
  const [inspectError, setInspectError] = useState("")
  const items = cycleItems(engine, unit)
  const blocker = unit.cycle ? inspectBlocker(engine, unit) : ""
  const r = residentOf(db, unit.residentId)
  const label = `${unit.building} · ${unit.unit}`
  const history = db.movements.filter((m) => m.from === label || m.to === label)
  const name = unitName(db, unit.id)
  return (
    <Panel title={name} eyebrow="Housing unit" onClose={onClose}>
      <dl className="hs-dl">
        <dt>Status</dt><dd><b className={`m-pill ${statusTone(unit.status)}`}>{unit.status}</b></dd>
        <dt>Use (type of unit)</dt><dd>{unit.use}</dd>
        <dt>Kind</dt><dd>{unit.type}</dd>
        <dt>Floor</dt><dd>{unit.floor}</dd>
        <dt>Number of rooms</dt><dd>{unit.rooms}</dd>
        <dt>Capacity (apartment)</dt><dd>{unit.capacity}</dd>
        <dt>Furnishing</dt><dd>{unit.furnished ? "Furnished" : "Unfurnished — Form 8.6 on handover"}</dd>
      </dl>
      {unit.cycle && (
        <div className="fx-linked">
          <strong><Icon name="link" size={14} /> {unit.cycle.kind === "Preparation" ? "Preparation before move-in" : "Restoration after move-out"} · {unit.cycle.ref} · {items.total - items.open}/{items.total} closed</strong>
          {items.tasks.map((t) => <button key={t.id} onClick={() => openRecord({ type: "task", id: t.id })}><b>{t.ref}</b> <span>{t.title}<small>Housekeeping · {t.role} · checked by {t.verifierRole}</small></span> <em className={`m-pill ${taskClosed(t) ? "ok" : "warn"}`}>{t.status}</em></button>)}
          {items.requests.map((x) => <button key={x.id} onClick={() => openRecord({ type: "request", id: x.id })}><b>{x.ref}</b> <span>{x.title}<small>Support · {x.category}</small></span> <em className={`m-pill ${x.status === "Closed" ? "ok" : "warn"}`}>{x.status}</em></button>)}
          {role === INSPECTOR && onSaveDb ? (
            <footer className="hs-foot">
              {blocker && <small className="ops-muted">{blocker}</small>}
              <button className="ops-primary" disabled={Boolean(blocker)} onClick={() => {
                const [next, err] = inspectUnit(db, unit.id, { role, person: accountFor(role)?.person || role })
                if (err) return setInspectError(err)
                onSaveDb(next, `${unitName(db, unit.id)} inspected · ${unit.cycle!.kind === "Preparation" ? "Ready" : "Available"}`)
                onClose()
              }}>Housing inspection · mark {unit.cycle.kind === "Preparation" ? "Ready" : "Available"}</button>
            </footer>
          ) : <small className="ops-muted">The Housing Supervisor inspects the unit once every item is closed{blocker ? ` — ${blocker}` : ""}.</small>}
          {inspectError && <div className="form-error"><Icon name="alert" size={16} /> {inspectError}</div>}
        </div>
      )}
      {r && <ResidentCard r={r} />}
      {r && onOpenResident && <button className="hs-person-more" onClick={() => onOpenResident(r.id)}>View {r.name.split(" ")[0]}'s requests & history →</button>}
      {editable && (
        <div className="hs-form-grid">
          {!r && (
            <label className="hs-field">
              Status
              <Select value={unit.status} onChange={(e) => onChange({ status: e.target.value as UnitStatus }, `${name} set to ${e.target.value}`)}>
                {unitStatuses.filter((x) => x === unit.status || x === "Available" || x === "Out of service" || (x === "Occupied" && unit.use === "Offices")).map((x) => <option key={x}>{x}</option>)}
              </Select>
              <small>Reserved, preparation, ready, occupied and restoration follow the accommodation, relocation and evacuation workflow.</small>
            </label>
          )}
          {!r && (
            <label className="hs-field">
              Use
              <Select value={unit.use} onChange={(e) => onChange({ use: e.target.value as UnitUse, status: e.target.value === "Offices" ? "Occupied" : unit.status === "Occupied" ? "Available" : unit.status }, `${name} use set to ${e.target.value}`)}>
                {unitUses.map((x) => <option key={x}>{x}</option>)}
              </Select>
            </label>
          )}
          <label className="hs-field">
            Floor
            <input value={unit.floor} onChange={(e) => onChange({ floor: e.target.value }, `${name} floor updated`)} />
          </label>
          <label className="hs-field">
            Number of rooms
            <input type="number" min={1} value={unit.rooms} onChange={(e) => onChange({ rooms: Number(e.target.value) || 1 }, `${name} rooms updated`)} />
          </label>
        </div>
      )}
      <h3>Movement history</h3>
      {history.length ? <MovementTable db={db} rows={history} /> : <p className="ops-muted">No movements recorded for this unit.</p>}
    </Panel>
  )
}

function ResidentCard({ r }: { r: Resident }) {
  return (
    <div className="hs-resident">
      <span>{r.name.split(" ").map((s) => s[0]).slice(0, 2).join("")}</span>
      <div>
        <strong>{r.name}</strong>
        <small>{r.position} · {r.department} · {r.nationality}</small>
        <small>KFMC ID {r.kfmcId} · {r.mobile} · {r.email}</small>
        <small>{r.gender} · {r.marital}{r.family ? ` · family of ${r.family}` : ""} · arrived {day(r.arrival)} · {r.contract}</small>
      </div>
    </div>
  )
}

/* ───────────── New-arrival resident form (shared by Residents page and Form 8.5 / 8.15) ───────────── */
export type ResidentDraft = { name: string; kfmcId: string; gender: Resident["gender"]; marital: Resident["marital"]; nationality: string; position: string; department: string; mobile: string; email: string; contract: string; arrival: string; family: string }
export const blankResident = (): ResidentDraft => ({ name: "", kfmcId: "", gender: "Female", marital: "Single", nationality: "", position: "", department: "", mobile: "", email: "", contract: "MOH direct", arrival: new Date().toISOString().slice(0, 10), family: "" })
/** Returns the resident that already holds this KFMC ID, if any (fix #8). */
export const idOwner = (db: HousingDb, kfmcId: string, exceptId?: string) => {
  const id = kfmcId.trim()
  return id ? db.residents.find((x) => x.kfmcId.trim() === id && x.id !== exceptId) : undefined
}
export function residentProblems(db: HousingDb, d: ResidentDraft, exceptId?: string): string[] {
  const out: string[] = []
  if (!d.name.trim()) out.push("Name is required")
  if (!d.kfmcId.trim()) out.push("KFMC ID is required")
  const owner = idOwner(db, d.kfmcId, exceptId)
  if (owner) out.push(`KFMC ID ${d.kfmcId.trim()} already belongs to ${owner.name}`)
  if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim())) out.push("Email address is not valid")
  if (d.marital === "Married" && d.family && !(Number(d.family) >= 2)) out.push("A married resident's family must have at least 2 members")
  return out
}
export const draftToResident = (d: ResidentDraft): Resident => ({
  id: `R-${crypto.randomUUID().slice(0, 8)}`,
  kfmcId: d.kfmcId.trim(),
  name: d.name.trim(),
  gender: d.gender,
  marital: d.marital,
  nationality: d.nationality.trim() || "—",
  position: d.position.trim() || "—",
  department: d.department.trim() || "—",
  mobile: d.mobile.trim(),
  email: d.email.trim(),
  contract: d.contract,
  arrival: d.arrival,
  family: d.marital === "Married" ? Number(d.family) || 2 : undefined,
})
function ResidentFields({ db, d, onChange, exceptId }: { db: HousingDb; d: ResidentDraft; onChange: (d: ResidentDraft) => void; exceptId?: string }) {
  const owner = idOwner(db, d.kfmcId, exceptId)
  const set = (k: keyof ResidentDraft) => (e: { target: { value: string } }) => onChange({ ...d, [k]: e.target.value })
  return (
    <div className="hs-form-grid">
      <label className="hs-field">Name<input value={d.name} onChange={set("name")} /></label>
      <label className="hs-field">
        KFMC ID
        <input className={owner ? "hs-invalid" : ""} value={d.kfmcId} onChange={set("kfmcId")} aria-invalid={!!owner} />
        {owner && <small className="hs-field-error">Already belongs to {owner.name}{owner.unitId ? ` (${unitName(db, owner.unitId)})` : ""}</small>}
      </label>
      <label className="hs-field">Gender<Select value={d.gender} onChange={set("gender")}><option>Female</option><option>Male</option></Select></label>
      <label className="hs-field">Marital status<Select value={d.marital} onChange={set("marital")}><option>Single</option><option>Married</option></Select></label>
      {d.marital === "Married" && <label className="hs-field">Number of family members<input type="number" min={2} value={d.family} onChange={set("family")} /></label>}
      <label className="hs-field">Nationality<input value={d.nationality} onChange={set("nationality")} /></label>
      <label className="hs-field">Position<input value={d.position} onChange={set("position")} /></label>
      <label className="hs-field">Administration / department<input value={d.department} onChange={set("department")} /></label>
      <label className="hs-field">Mobile no.<input value={d.mobile} onChange={set("mobile")} inputMode="tel" /></label>
      <label className="hs-field">Email<input type="email" value={d.email} onChange={set("email")} placeholder="name@kfmc.med.sa" /></label>
      <label className="hs-field">Type of contract<Select value={d.contract} onChange={set("contract")}><option>MOH direct</option><option>Operation contract</option><option>Locum</option></Select></label>
      <label className="hs-field">Date of arrival<input type="date" value={d.arrival} onChange={set("arrival")} /></label>
    </div>
  )
}
function NewResidentPanel({ db, onClose, onSave, onStartRequest }: { db: HousingDb; onClose: () => void; onSave: (db: HousingDb, msg: string) => void; onStartRequest?: () => void }) {
  const [d, setD] = useState<ResidentDraft>(blankResident)
  const [error, setError] = useState<string[]>([])
  const save = (thenRequest: boolean) => {
    const problems = residentProblems(db, d)
    if (problems.length) return setError(problems)
    const r = draftToResident(d)
    onSave({ ...db, residents: [...db.residents, r] }, `${r.name} added as a new arrival`)
    onClose()
    if (thenRequest) onStartRequest?.()
  }
  return (
    <Panel title="New arrival" eyebrow="Resident master data" onClose={onClose}>
      <p className="ops-muted">Adds the person to the residents list (not housed yet). Housing is then assigned through an accommodation request (Form 8.5 → 8.15).</p>
      <ResidentFields db={db} d={d} onChange={(x) => { setD(x); setError([]) }} />
      {error.length > 0 && <div className="form-error"><Icon name="alert" size={16} /> <div>{error.map((x) => <div key={x}>{x}</div>)}</div></div>}
      <footer className="hs-foot">
        <button onClick={onClose}>Cancel</button>
        <button className="ops-primary" disabled={!!idOwner(db, d.kfmcId)} onClick={() => save(false)}>Save new arrival</button>
      </footer>
    </Panel>
  )
}

const residentToDraft = (r: Resident): ResidentDraft => ({ name: r.name, kfmcId: r.kfmcId, gender: r.gender, marital: r.marital, nationality: r.nationality === "—" ? "" : r.nationality, position: r.position === "—" ? "" : r.position, department: r.department === "—" ? "" : r.department, mobile: r.mobile, email: r.email, contract: r.contract, arrival: r.arrival, family: r.family ? String(r.family) : "" })
function EditResidentPanel({ db, resident, onClose, onSave }: { db: HousingDb; resident: Resident; onClose: () => void; onSave: (db: HousingDb, msg: string) => void }) {
  const [d, setD] = useState<ResidentDraft>(() => residentToDraft(resident))
  const [error, setError] = useState<string[]>([])
  const save = () => {
    const problems = residentProblems(db, d, resident.id)
    if (problems.length) return setError(problems)
    const updated = { ...draftToResident(d), id: resident.id, unitId: resident.unitId }
    onSave({ ...db, residents: db.residents.map((x) => (x.id === resident.id ? updated : x)) }, `${updated.name} updated`)
    onClose()
  }
  return (
    <Panel title={`Edit · ${resident.name}`} eyebrow="Resident master data" onClose={onClose}>
      <ResidentFields db={db} d={d} exceptId={resident.id} onChange={(x) => { setD(x); setError([]) }} />
      {error.length > 0 && <div className="form-error"><Icon name="alert" size={16} /> <div>{error.map((x) => <div key={x}>{x}</div>)}</div></div>}
      <footer className="hs-foot">
        <button onClick={onClose}>Cancel</button>
        <button className="ops-primary" disabled={!!idOwner(db, d.kfmcId, resident.id)} onClick={save}>Save changes</button>
      </footer>
    </Panel>
  )
}

/* ───────────── Resident details & history ───────────── */
/** Clickable resident name that opens the resident's full history. */
function ResidentLink({ r, onOpen, sub }: { r?: Resident; onOpen?: (id: string) => void; sub?: ReactNode }) {
  if (!r) return <strong>—</strong>
  return (
    <span className="hs-person">
      {onOpen ? <button className="hs-person-link" onClick={(e) => { e.stopPropagation(); onOpen(r.id) }}>{r.name}</button> : <strong>{r.name}</strong>}
      {sub && <small>{sub}</small>}
    </span>
  )
}
export function ResidentPanel({ db, residentId, onClose, onEdit }: { db: HousingDb; residentId: string; onClose: () => void; onEdit?: (id: string) => void }) {
  const r = residentOf(db, residentId)
  if (!r) return null
  const state = residentState(db, r)
  const unit = db.units.find((u) => u.id === r.unitId)
  const requests = db.requests.filter((q) => q.residentId === r.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const moves = db.movements.filter((m) => m.residentId === r.id)
  const waiting = db.waiting.filter((w) => w.residentId === r.id || w.empNo === r.kfmcId)
  const notices = (db.notices || []).filter((n) => n.text.includes(r.name))
  const open = requests.filter((q) => q.status === "In progress").length
  return (
    <Panel title={r.name} eyebrow={`Resident · KFMC ID ${r.kfmcId}`} onClose={onClose}>
      <div className="hs-rp-top">
        <b className={`m-pill ${state === "Housed" ? "ok" : state === "Left KFMC" ? "bad" : "warn"}`}>{state}</b>
        {onEdit && state !== "Left KFMC" && <button className="hs-person-more" onClick={() => onEdit(r.id)}>Edit resident</button>}
      </div>
      <ResidentCard r={r} />
      <div className="hs-rp-stats">
        <div><b>{requests.length}</b><small>Requests</small></div>
        <div><b>{open}</b><small>In progress</small></div>
        <div><b>{moves.length}</b><small>Movements</small></div>
        <div><b>{waiting.filter((w) => w.action === "Pending" || w.action === "Planned").length}</b><small>On waiting list</small></div>
      </div>

      <section className="hs-rp-section">
        <h3>Current housing</h3>
        {unit ? (
          <dl className="hs-dl">
            <dt>Unit</dt><dd>{unitName(db, unit.id)}</dd>
            <dt>Floor · rooms</dt><dd>{unit.floor} floor · {unit.rooms} room(s)</dd>
            <dt>Kind · use</dt><dd>{unit.type} · {unit.use}</dd>
            <dt>Furnishing</dt><dd>{unit.furnished ? "Furnished" : "Unfurnished"}</dd>
          </dl>
        ) : (
          <p className="ops-muted">{state === "Left KFMC" ? "Left KFMC — final exit recorded in the movement log." : "Not housed — awaiting a unit."}</p>
        )}
      </section>

      <section className="hs-rp-section">
        <h3>Requests</h3>
        {requests.map((q) => {
          const stages = stagesFor(q.kind)
          const last = q.log[q.log.length - 1]
          return (
            <article key={q.id} className="hs-rp-request">
              <div className="hs-rp-head">
                <strong>{q.kind} · {q.ref}</strong>
                <b className={`m-pill ${statusTone(q.status)}`}>{q.status}</b>
              </div>
              <small>
                Submitted {day(q.createdAt)}
                {q.status === "In progress" ? ` · now at stage ${q.stage + 1} of ${stages.length}: ${stages[q.stage].label}` : ""}
              </small>
              <ol>
                {q.log.map((l, i) => (
                  <li key={i}><span>{stages[l.stage]?.label ?? l.label}</span><em>{l.decision}{l.note ? ` — ${l.note}` : ""}</em><small>{l.by} · {stamp(l.at)}</small></li>
                ))}
              </ol>
              {!last && <small className="ops-muted">No steps recorded.</small>}
            </article>
          )
        })}
        {!requests.length && <p className="ops-muted">No housing requests.</p>}
      </section>

      {waiting.length > 0 && (
        <section className="hs-rp-section">
          <h3>Waiting list</h3>
          {waiting.map((w) => (
            <div key={w.id} className="hs-rp-line">
              <span><strong>{w.requestType}</strong><small>Work order {w.workOrder || "—"} · added {day(w.addedAt)}{w.unitPlan ? ` · plan ${w.unitPlan}` : ""}</small></span>
              <span className="hs-rp-right"><b className={`m-pill ${statusTone(w.action)}`}>{w.action}</b><small>Score {w.score}</small></span>
            </div>
          ))}
        </section>
      )}

      <section className="hs-rp-section">
        <h3>Movement history</h3>
        {moves.length ? (
          <div className="hs-rp-moves">
            {moves.map((m) => (
              <div key={m.id} className="hs-rp-line">
                <span>
                  <strong>{m.type}</strong>
                  <small>{m.from} → {m.to}{m.refNo ? ` · REF# ${m.refNo}` : ""}{m.workOrder ? ` · WO ${m.workOrder}` : ""}</small>
                </span>
                <span className="hs-rp-right"><small>{day(m.date)}</small>{m.status && <b className={`m-pill ${m.status === "COMP" ? "ok" : m.status === "Pending" ? "warn" : "bad"}`}>{m.status}</b>}{m.sentToHR && <small className="hs-hr">Sent to HR</small>}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="ops-muted">No movements recorded.</p>
        )}
      </section>

      {notices.length > 0 && (
        <section className="hs-rp-section">
          <h3>Notifications</h3>
          {notices.slice(0, 8).map((n) => <div key={n.id} className="hs-rp-line"><span><small>{n.to}</small>{n.text}</span><span className="hs-rp-right"><small>{stamp(n.at)}</small></span></div>)}
        </section>
      )}
    </Panel>
  )
}

/* ───────────── Residents ───────────── */
export function ResidentsView({ db, role, onSave }: { db: HousingDb; role?: string; onSave?: (db: HousingDb, msg: string) => void }) {
  const [query, setQuery] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [scope, setScope] = useState<"all" | "Housed" | "Awaiting unit" | "Left KFMC">("all")
  const [limit, setLimit] = useState(100)
  const [editing, setEditing] = useState<string | null>(null)
  const canAdd = onSave && role === "Housing Coordinator"
  const list = db.residents
    .filter((r) => scope === "all" || residentState(db, r) === scope)
    .filter((r) => `${r.name} ${r.kfmcId} ${r.position} ${r.nationality} ${r.department} ${r.email}`.toLowerCase().includes(query.toLowerCase()))
  return (
    <div className="ops-panel hs-flush">
      <div className="forms-toolbar">
        <span className="forms-search"><Icon name="search" size={15} /><input placeholder="Search name, KFMC ID, position, email…" value={query} onChange={(e) => setQuery(e.target.value)} /></span>
        <Select value={scope} onChange={(e) => { setScope(e.target.value as "all"); setLimit(100) }} aria-label="Housing status">
          <option value="all">All residents</option>
          <option value="Housed">Housed</option>
          <option value="Awaiting unit">Awaiting unit (not housed)</option>
          <option value="Left KFMC">Left KFMC (final exit)</option>
        </Select>
        <span className="ops-muted">Showing {Math.min(limit, list.length)} of {list.length} · {db.residents.filter((r) => r.unitId).length} housed · {db.residents.filter((r) => residentState(db, r) === "Awaiting unit").length} awaiting a unit</span>
        {canAdd && <button className="ops-primary" onClick={() => setAdding(true)}>+ New arrival</button>}
      </div>
      <div className="forms-table-wrap">
        <table className="hs-table">
          <thead><tr><th>Resident</th><th>KFMC ID</th><th>Position</th><th>Nationality</th><th>Status</th><th>Email</th><th>Unit</th><th>Arrival</th></tr></thead>
          <tbody>
            {list.slice(0, limit).map((r) => (
              <tr key={r.id} onClick={() => setOpenId(r.id)}>
                <td><ResidentLink r={r} onOpen={setOpenId} sub={r.department} /></td>
                <td>{r.kfmcId}</td>
                <td>{r.position}</td>
                <td>{r.nationality}</td>
                <td>{r.marital}{r.family ? ` · ${r.family}` : ""}</td>
                <td className="hs-nowrap">{r.email || "—"}</td>
                <td>{r.unitId ? unitName(db, r.unitId) : (() => { const st = residentState(db, r); return <b className={`m-pill ${st === "Left KFMC" ? "bad" : "warn"}`}>{st}</b> })()}</td>
                <td>{day(r.arrival)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.length > limit && (
        <div className="hs-more">
          <button onClick={() => setLimit((n) => n + 100)}>Show {Math.min(100, list.length - limit)} more</button>
          <button onClick={() => setLimit(list.length)}>Show all {list.length}</button>
        </div>
      )}
      {openId && <ResidentPanel db={db} residentId={openId} onClose={() => setOpenId(null)} onEdit={canAdd ? (id) => { setOpenId(null); setEditing(id) } : undefined} />}
      {editing && onSave && residentOf(db, editing) && <EditResidentPanel db={db} resident={residentOf(db, editing)!} onClose={() => { setOpenId(editing); setEditing(null) }} onSave={onSave} />}
      {adding && onSave && <NewResidentPanel db={db} onClose={() => setAdding(false)} onSave={onSave} />}
    </div>
  )
}

/* ───────────── Movements (Arrival & Relocation register) ───────────── */
function MovementTable({ db, rows, register, editable, onUpdate, onOpenResident }: { db: HousingDb; rows: Movement[]; register?: boolean; editable?: boolean; onUpdate?: (m: Movement, patch: Partial<Movement>, msg: string) => void; onOpenResident?: (id: string) => void }) {
  return (
    <div className="forms-table-wrap">
      <table className="hs-table compact">
        <thead>
          <tr>
            {register && <th>REF#</th>}
            <th>Resident</th><th>Employee no.</th><th>From</th><th>To</th><th>Type</th><th>Date</th>
            {register && <><th>P.E</th><th>Work order</th><th>Status</th><th>Sent to HR</th></>}
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => {
            const r = residentOf(db, m.residentId)
            return (
              <tr key={m.id}>
                {register && <td><strong>{m.refNo || "—"}</strong>{m.ref && <small>{m.ref}</small>}</td>}
                <td><ResidentLink r={r} onOpen={onOpenResident} sub={`${r?.position} · ${r?.nationality}`} /></td>
                <td>{r?.kfmcId}</td>
                <td>{m.from}</td>
                <td>{m.to}</td>
                <td><b className={`m-pill ${m.type === "Exit" || m.type === "Live-Out" ? "bad" : m.type === "Relocation" ? "warn" : "ok"}`}>{m.type}</b></td>
                <td>{day(m.date)}</td>
                {register && (
                  <>
                    <td>{editable ? <input className="ex-text hs-pe" value={m.pe || ""} placeholder="—" onChange={(e) => onUpdate?.(m, { pe: e.target.value }, "")} /> : m.pe || "—"}</td>
                    <td>{m.workOrder || "—"}</td>
                    <td>
                      {editable ? (
                        <Select className="hs-inline-select" value={m.status || "Pending"} onChange={(e) => onUpdate?.(m, { status: e.target.value as RegisterStatus }, `REF# ${m.refNo} status ${e.target.value}`)}>
                          {(["COMP", "Pending", "CAN", "Cannot accommodate"] as RegisterStatus[]).map((x) => <option key={x}>{x}</option>)}
                        </Select>
                      ) : (
                        <b className={`m-pill ${m.status === "COMP" ? "ok" : m.status === "Pending" ? "warn" : m.status ? "bad" : ""}`}>{m.status || "—"}</b>
                      )}
                    </td>
                    <td>
                      {m.sentToHR ? (
                        <span className="hs-hr">✓ {day(m.sentToHR)}</span>
                      ) : editable ? (
                        <button className="hs-link" onClick={() => onUpdate?.(m, { sentToHR: new Date().toISOString().slice(0, 10) }, `${r?.name} sent to HR`)}>Send to HR</button>
                      ) : (
                        "—"
                      )}
                    </td>
                  </>
                )}
              </tr>
            )
          })}
          {!rows.length && <tr><td colSpan={register ? 11 : 6} className="ops-muted">No movements.</td></tr>}
        </tbody>
      </table>
    </div>
  )
}
export function MovementsView({ db, role, onSave }: { db: HousingDb; role: string; onSave: (db: HousingDb, msg: string) => void }) {
  const [type, setType] = useState("All")
  const [tab, setTab] = useState<"register" | "hr">("register")
  const [person, setPerson] = useState<string | null>(null)
  const editable = ["Housing Coordinator", "Housing Supervisor"].includes(role)
  const rows = db.movements.filter((m) => type === "All" || m.type === type)
  const update = (m: Movement, patch: Partial<Movement>, msg: string) => {
    const next = { ...db, movements: db.movements.map((x) => (x.id === m.id ? { ...x, ...patch } : x)) }
    if (msg) onSave(next, msg)
    else onSave(next, "")
  }
  const pendingHR = db.movements.filter((m) => m.status === "COMP" && !m.sentToHR)
  const sent = db.movements.filter((m) => m.sentToHR).sort((a, b) => (b.sentToHR || "").localeCompare(a.sentToHR || ""))
  return (
    <div className="ops-panel hs-flush">
      <div className="forms-tabs">
        <button className={tab === "register" ? "active" : ""} onClick={() => setTab("register")}>Arrival & relocation register</button>
        <button className={tab === "hr" ? "active" : ""} onClick={() => setTab("hr")}>Names sent to HR · {sent.length}</button>
      </div>
      {tab === "register" ? (
        <>
          <div className="forms-toolbar hs-mv-toolbar">
            <div className="forms-filter">
              {["All", "New arrival", "Live-In", "Relocation", "Live-Out", "Exit"].map((t) => (
                <button key={t} className={type === t ? "active" : ""} onClick={() => setType(t)}>{t}</button>
              ))}
            </div>
            {editable && pendingHR.length > 0 && (
              <button className="ops-primary" onClick={() => {
                const today = new Date().toISOString().slice(0, 10)
                onSave({ ...db, movements: db.movements.map((m) => (m.status === "COMP" && !m.sentToHR ? { ...m, sentToHR: today } : m)) }, `${pendingHR.length} name${pendingHR.length === 1 ? "" : "s"} sent to HR`)
              }}>Send {pendingHR.length} completed to HR</button>
            )}
          </div>
          <MovementTable db={db} rows={rows} register editable={editable} onUpdate={update} onOpenResident={setPerson} />
        </>
      ) : (
        <div className="forms-table-wrap">
          <table className="hs-table compact">
            <thead><tr><th>#</th><th>Name</th><th>ID #</th><th>Date of sending</th><th>Type of request</th><th>REF#</th></tr></thead>
            <tbody>
              {sent.map((m, i) => {
                const r = residentOf(db, m.residentId)
                return <tr key={m.id}><td>{i + 1}</td><td><ResidentLink r={r} onOpen={setPerson} /></td><td>{r?.kfmcId}</td><td>{day(m.sentToHR)}</td><td>{m.type}</td><td>{m.refNo}</td></tr>
              })}
              {!sent.length && <tr><td colSpan={6} className="ops-muted">No names sent to HR yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {person && <ResidentPanel db={db} residentId={person} onClose={() => setPerson(null)} />}
    </div>
  )
}

/* ───────────── Requests workflow ───────────── */
export function RequestsView({ db, role, person, mobile, onSave, initialCreate, onSwitchRole }: { db: HousingDb; role: string; person: string; mobile: boolean; onSave: (db: HousingDb, msg: string) => void; initialCreate?: RequestKind; onSwitchRole?: (role: string) => void }) {
  const [filter, setFilter] = useState(role === "Resident" ? "All" : "Mine")
  const [openId, setOpenId] = useState<string | null>(() => takePendingOpen("request"))
  useEffect(() => clearPendingOpen(), [])
  const [creating, setCreating] = useState<RequestKind | null>(initialCreate || null)
  const me = db.residents.find((r) => r.name === person)
  const actionable = (q: HousingRequest) => (role === HR_ROLE ? needsHr(q) : q.status === "In progress" && stagesFor(q.kind)[q.stage]?.roles.includes(role) && (role !== "Resident" || q.residentId === me?.id))
  const visible = db.requests
    .filter((q) => role !== "Resident" || q.residentId === me?.id)
    .filter((q) => filter === "All" || (filter === "Mine" ? actionable(q) : filter === "Open" ? q.status === "In progress" : q.status !== "In progress"))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const open = db.requests.find((q) => q.id === openId)
  const canCreate = ["Resident", "Housing Coordinator"].includes(role)
  return (
    <div>
      <div className="forms-toolbar">
        <div className="forms-filter">
          {(role === "Resident" ? ["All", "Open", "Closed"] : ["Mine", "Open", "Closed", "All"]).map((f) => (
            <button key={f} className={filter === f ? "active" : ""} onClick={() => setFilter(f)}>
              {f === "Mine" ? `Waiting for me · ${db.requests.filter(actionable).length}` : f}
            </button>
          ))}
        </div>
        {canCreate && (
          <span className="hs-new">
            {role === "Housing Coordinator" && <button className="ops-primary" onClick={() => setCreating("Accommodation")}>+ Accommodation</button>}
            <button className="ops-primary" onClick={() => setCreating("Relocation")}>+ Relocation</button>
            <button className="ops-primary" onClick={() => setCreating("Evacuation")}>+ Evacuation</button>
          </span>
        )}
      </div>
      <div className="forms-list">
        {visible.map((q) => {
          const r = residentOf(db, q.residentId)
          const stage = stagesFor(q.kind)[q.stage]
          return (
            <button key={q.id} className={`forms-row ${actionable(q) ? "highlight" : ""}`} onClick={() => setOpenId(q.id)}>
              <span className="forms-row-icon"><Icon name={q.kind === "Evacuation" ? "logout" : "building"} size={17} /></span>
              <div>
                <strong>{q.kind} · {r?.name}</strong>
                <small>{q.ref} · {q.kind === "Evacuation" ? `Last working day ${day(q.lastWorkingDay)}` : `${q.currentUnit || "—"} → ${q.requiredUnit || "—"}`}</small>
                <small>{q.status === "In progress" ? `Stage ${q.stage + 1}/${stagesFor(q.kind).length}: ${stage?.label} · ${stage?.roles.join(" / ")}` : `Closed · ${q.status}`}</small>
              </div>
              {overdueEvacuations(db).includes(q) && <b className="forms-flag">14-day limit passed</b>}
              <b className={`m-pill ${statusTone(q.status)}`}>{q.status}</b>
              <Icon name="chevron" size={15} />
            </button>
          )
        })}
        {!visible.length && <div className="forms-empty"><Icon name="check" size={22} /><strong>No requests here</strong></div>}
      </div>
      {creating && <NewRequest db={db} kind={creating} role={role} me={me} mobile={mobile} onClose={() => setCreating(null)} onSave={(next, msg) => { onSave(next, msg); setCreating(null) }} person={person} />}
      {open && <RequestPanel db={db} q={open} role={role} person={person} canAct={actionable(open)} onClose={() => setOpenId(null)} onSave={onSave} onSwitch={onSwitchRole && ((next) => { rememberOpen("request", open.id, "Requests"); onSwitchRole(next) })} />}
    </div>
  )
}

function NewRequest({ db, kind, role, me, person, onClose, onSave }: { db: HousingDb; kind: RequestKind; role: string; me?: Resident; person: string; mobile: boolean; onClose: () => void; onSave: (db: HousingDb, msg: string) => void }) {
  const [residentId, setResidentId] = useState(me?.id || "")
  const [fresh, setFresh] = useState<ResidentDraft>(blankResident)
  const [reqGroup, setReqGroup] = useState(() => db.units.find((u) => u.id === me?.unitId)?.group || "")
  const [reqUnit, setReqUnit] = useState("")
  const [form, setForm] = useState<Partial<HousingRequest>>({ workingHours: "Shifts", acceptOther: true, reasons: [], otherReason: "", requiredUnit: "", lastWorkingDay: "", flightDate: "", maximo: "" })
  const [error, setError] = useState("")
  const resident = residentOf(db, residentId)
  const newArrival = kind === "Accommodation" && role === "Housing Coordinator" && !residentId
  function submit() {
    let next = db
    let rid = residentId
    if (newArrival) {
      const problems = residentProblems(db, fresh)
      if (problems.length) return setError(problems.join(" · "))
      const r = draftToResident(fresh)
      next = { ...next, residents: [...next.residents, r] }
      rid = r.id
    }
    if (!rid) return setError("Choose the resident.")
    const busy = blockingRequest(next, rid, kind)
    if (busy) return setError(`${residentOf(next, rid)?.name} ${busy}. Finish or close it before starting a new ${kind.toLowerCase()} request.`)
    if (kind === "Relocation" && !residentOf(next, rid)?.unitId) return setError("A relocation needs a resident who is currently housed — use an accommodation request for someone outside housing.")
    if (kind !== "Evacuation" && !reqGroup) return setError("Choose the required housing group (Form 8.5 · Required unit no.).")
    if (kind === "Evacuation" && (!form.lastWorkingDay || !form.maximo)) return setError("Last working day and MAXIMO number are required (Form 8.3).")
    if (kind !== "Evacuation" && !(form.reasons?.length || form.otherReason)) return setError("Give at least one reason for the request (Form 8.5).")
    if (kind !== "Evacuation" && form.reasons?.includes(otherReasons) && !form.otherReason?.trim()) return setError("Describe the other reason (Form 8.5).")
    const r = residentOf(next, rid)!
    const seq = next.seq + 1
    const q: HousingRequest = {
      id: crypto.randomUUID(),
      ref: `HR-${new Date().getFullYear()}-${String(seq).padStart(4, "0")}`,
      kind,
      residentId: rid,
      ...form,
      currentUnit: r.unitId ? unitName(next, r.unitId) : "Outside housing",
      currentUnitId: r.unitId,
      ...(kind !== "Evacuation"
        ? {
            requiredGroup: reqGroup,
            requiredUnitId: reqUnit || undefined,
            requiredUnit: reqUnit ? unitName(next, reqUnit) : `Any vacant unit · ${next.groups.find((g) => g.id === reqGroup)?.code} · ${next.groups.find((g) => g.id === reqGroup)?.hospital}${form.requiredUnit ? ` · ${form.requiredUnit}` : ""}`,
          }
        : {}),
      status: "In progress",
      stage: 1,
      log: [{ stage: 0, label: stagesFor(kind)[0].label, by: person, role, at: new Date().toISOString(), decision: "Submitted" }],
      createdAt: new Date().toISOString(),
      createdBy: person,
    }
    onSave({ ...next, seq, requests: [q, ...next.requests] }, `${q.ref} submitted · ${stagesFor(kind)[1].roles[0]} notified`)
  }
  const toggleReason = (reason: string) => setForm({ ...form, reasons: form.reasons?.includes(reason) ? form.reasons.filter((x) => x !== reason) : [...(form.reasons || []), reason] })
  return (
    <Panel title={kind === "Evacuation" ? "Evacuation Housing Unit Form" : kind === "Relocation" ? "Accommodation / Relocation Request" : "Accommodation Request"} eyebrow={kind === "Evacuation" ? "Form 8.3 · نموذج إخلاء وحدة سكنية" : "Form 8.5 · نموذج طلب التسكين / الانتقال"} onClose={onClose}>
      {role !== "Resident" && (
        <label className="hs-field">
          Resident
          <Select value={residentId} onChange={(e) => {
            setResidentId(e.target.value)
            const u = db.units.find((x) => x.id === residentOf(db, e.target.value)?.unitId)
            if (u) { setReqGroup(u.group); setReqUnit("") }
          }}>
            <option value="">{kind === "Accommodation" ? "New arrival (not yet in the system)" : "Select the resident…"}</option>
            {db.residents.filter((r) => (kind === "Accommodation" ? residentState(db, r) === "Awaiting unit" : r.unitId)).sort((a, b) => Number(!!blockingRequest(db, a.id, kind)) - Number(!!blockingRequest(db, b.id, kind)) || a.name.localeCompare(b.name)).map((r) => {
              const busy = blockingRequest(db, r.id, kind)
              return <option key={r.id} value={r.id} disabled={!!busy}>{r.name} · {r.kfmcId}{r.unitId ? ` · ${unitName(db, r.unitId)}` : ""}{busy ? ` — ${busy}` : ""}</option>
            })}
          </Select>
        </label>
      )}
      {newArrival && <ResidentFields db={db} d={fresh} onChange={(x) => { setFresh(x); setError("") }} />}
      {resident && <ResidentCard r={resident} />}
      {resident && blockingRequest(db, resident.id, kind) && (
        <div className="form-error"><Icon name="alert" size={16} /> {resident.name} {blockingRequest(db, resident.id, kind)}. A new {kind.toLowerCase()} request can't be started until it is finished or closed.</div>
      )}
      {kind === "Evacuation" ? (
        <div className="hs-form-grid">
          <label className="hs-field">Housing unit no.<input disabled value={unitName(db, resident?.unitId)} /></label>
          <label className="hs-field">Date of last working day<input type="date" value={form.lastWorkingDay} onChange={(e) => setForm({ ...form, lastWorkingDay: e.target.value })} /></label>
          <label className="hs-field">Departure flight date<input type="date" value={form.flightDate} onChange={(e) => setForm({ ...form, flightDate: e.target.value })} /></label>
          <label className="hs-field">MAXIMO no.<input value={form.maximo} onChange={(e) => setForm({ ...form, maximo: e.target.value })} /></label>
          <p className="ops-muted hs-span">The unit must be handed over within 14 days of the last working day (Housing terms §10).</p>
        </div>
      ) : (
        <>
          <div className="hs-form-grid">
            <label className="hs-field">Working hours<Select value={form.workingHours} onChange={(e) => setForm({ ...form, workingHours: e.target.value as HousingRequest["workingHours"] })}><option>Shifts</option><option>Day shifts only</option><option>On-call</option></Select></label>
            <label className="hs-field">Current unit no.<input disabled value={resident?.unitId ? `${unitName(db, resident.unitId)} · ${db.units.find((u) => u.id === resident.unitId)?.floor} floor` : resident || newArrival ? "Outside housing" : kind === "Relocation" ? "Select the resident first" : "—"} /></label>
            <label className="hs-field">Required housing group
              <Select value={reqGroup} onChange={(e) => { setReqGroup(e.target.value); setReqUnit("") }}>
                <option value="">Select the group…</option>
                {db.groups.map((g) => <option key={g.id} value={g.id}>{g.code} · {g.hospital}{db.units.find((u) => u.id === resident?.unitId)?.group === g.id ? " (current)" : ""}</option>)}
              </Select>
            </label>
            <label className="hs-field">Required unit no.
              <Select value={reqUnit} disabled={!reqGroup} onChange={(e) => setReqUnit(e.target.value)}>
                <option value="">Any vacant unit in this group</option>
                {db.units.filter((u) => u.group === reqGroup && u.status === "Available" && u.use === "Staff" && u.id !== resident?.unitId).map((u) => <option key={u.id} value={u.id}>{u.building} · {u.unit} · {u.floor} floor · {u.rooms} room(s) · {u.type}</option>)}
              </Select>
              <small>{reqGroup ? `${db.units.filter((u) => u.group === reqGroup && u.status === "Available" && u.use === "Staff").length} vacant staff units` : "Choose a group to see its vacant units"}</small>
            </label>
            <label className="hs-field">Notes on the required unit (optional)<input value={form.requiredUnit} onChange={(e) => setForm({ ...form, requiredUnit: e.target.value })} placeholder="e.g. near the hospital entrance" /></label>
            <label className="hs-field">If not available, accept another?<Select value={form.acceptOther ? "Yes" : "No"} onChange={(e) => setForm({ ...form, acceptOther: e.target.value === "Yes" })}><option>Yes</option><option>No</option></Select></label>
          </div>
          <fieldset className="hs-reasons">
            <legend>Reason for changing the unit · سبب طلب الانتقال</legend>
            {relocationReasons.map((reason) => (
              <label key={reason}><input type="checkbox" checked={form.reasons?.includes(reason)} onChange={() => toggleReason(reason)} /> {reason}</label>
            ))}
            <label><input type="checkbox" checked={form.reasons?.includes(otherReasons)} onChange={() => toggleReason(otherReasons)} /> Other reasons · أسباب أخرى</label>
            {form.reasons?.includes(otherReasons) && <input placeholder="Describe the other reason (required)" value={form.otherReason} onChange={(e) => setForm({ ...form, otherReason: e.target.value })} />}
          </fieldset>
        </>
      )}
      {error && <div className="form-error"><Icon name="alert" size={16} /> {error}</div>}
      <footer className="hs-foot"><button onClick={onClose}>Cancel</button><button className="ops-primary" disabled={!!(resident && blockingRequest(db, resident.id, kind))} onClick={submit}>Sign & submit</button></footer>
    </Panel>
  )
}

function RequestPanel({ db, q, role, person, canAct, onClose, onSave, onSwitch }: { db: HousingDb; q: HousingRequest; role: string; person: string; canAct: boolean; onClose: () => void; onSave: (db: HousingDb, msg: string) => void; onSwitch?: (role: string) => void }) {
  const stages = stagesFor(q.kind)
  const r = residentOf(db, q.residentId)!
  const [note, setNote] = useState("")
  const [choice, setChoice] = useState("")
  const [unitId, setUnitId] = useState(q.planUnitId || (q.requiredUnitId && db.units.find((u) => u.id === q.requiredUnitId)?.status === "Available" ? q.requiredUnitId : ""))
  const [lines, setLines] = useState({ maintenance: "", missing: "", damage: "" })
  const [assign, setAssign] = useState({ reference: q.ref.replace("HR", "ACC"), workOrder: "", housingType: "Inside", processType: q.kind === "Relocation" ? "Relocation" : "New Arrival", arrivalDate: new Date().toISOString().slice(0, 10), arrivalTime: "", contractType: r.contract || "", familyMembers: String(r.family || (r.marital === "Married" ? 2 : 1)), girls: "", boys: "", domestic: "None", emergencyName: "", emergencyMobile: "" })
  const [received, setReceived] = useState(new Date().toISOString().slice(0, 10))
  const [pledge, setPledge] = useState(false)
  const [unf, setUnf] = useState({ noFurniture: false, noAppliances: false, notes: "" })
  const [exitType, setExitType] = useState<"Exit" | "Live-Out">(q.exitType || "Exit")
  const [error, setError] = useState("")
  const targetUnit = db.units.find((u) => u.id === (q.assignment?.unitId || unitId))
  const curUnit = db.units.find((u) => u.id === r.unitId)
  const wantsGround = q.reasons?.includes("The need for a ground floor unit")
  const wantsUpper = q.reasons?.includes("The need for a higher floor unit")
  const [matchFloor, setMatchFloor] = useState(true)
  const floorOk = (u: Unit) => !matchFloor || (wantsGround ? u.floor.startsWith("Ground") : wantsUpper ? !u.floor.startsWith("Ground") && (!curUnit || (parseInt(u.floor) || 0) > (parseInt(curUnit.floor) || 0)) : true)
  const vacancies = db.units.filter((u) => (u.status === "Available" || u.id === q.planUnitId) && u.use === "Staff" && u.id !== r.unitId && (floorOk(u) || u.id === q.requiredUnitId))

  function advance(decision: string, patch: Partial<HousingRequest>, extra: (db: HousingDb) => HousingDb = (d) => d, message?: string) {
    const entry = { stage: q.stage, label: stages[q.stage].label, by: person, role, at: new Date().toISOString(), decision, note: note || undefined }
    const updated: HousingRequest = { ...q, ...patch, log: [...q.log, entry] }
    const next = extra({ ...db, requests: db.requests.map((x) => (x.id === q.id ? updated : x)) })
    onSave(next, message || `${q.ref} · ${decision}`)
    onClose()
  }
  const movement = (type: MovementType, from: string, to: string): Movement => ({ id: crypto.randomUUID(), residentId: r.id, from, to, type, date: new Date().toISOString().slice(0, 10), ref: q.ref, refNo: nextRegisterRef(db), workOrder: q.assignment?.workOrder || q.maximo || "", pe: "", status: "COMP" })
  const label = (id?: string) => {
    const u = db.units.find((x) => x.id === id)
    return u ? `${u.building} · ${u.unit}` : "—"
  }

  const actor = { role, person }
  let action: ReactNode = null
  if (canAct && role === HR_ROLE && needsHr(q)) {
    const decide = (eligible: boolean) => {
      const entry = { stage: q.stage, label: "HR / eligibility verification", by: person, role, at: new Date().toISOString(), decision: eligible ? "Eligible" : "Not eligible", note: note || undefined }
      const hrCheck = { by: person, at: entry.at, decision: (eligible ? "Eligible" : "Not eligible") as "Eligible", note }
      const updated: HousingRequest = { ...q, hrCheck, log: [...q.log, entry], ...(eligible ? {} : { status: "Rejected" as const }) }
      onSave({ ...db, requests: db.requests.map((x) => (x.id === q.id ? updated : x)), units: eligible ? db.units : db.units.map((u) => (u.id === q.planUnitId && u.status === "Reserved" ? { ...u, status: "Available" } : u)) }, `${q.ref} · HR: ${entry.decision}`)
      onClose()
    }
    action = (
      <>
        <h3>HR / eligibility verification</h3>
        <p className="ops-muted">Employment status, contract and housing entitlement are checked by HR before the Planning Unit decides. Eligibility rules: <b className="ct-pending">Pending KFMC confirmation</b></p>
        <input className="hs-note" placeholder="Note (required if not eligible)" value={note} onChange={(e) => setNote(e.target.value)} />
        <footer className="hs-foot">
          <button disabled={!note} onClick={() => decide(false)}>Not eligible</button>
          <button className="ops-primary" onClick={() => decide(true)}>Eligible</button>
        </footer>
      </>
    )
  }
  if (canAct && q.kind !== "Evacuation" && role !== HR_ROLE) {
    if (q.stage === 1)
      action = (
        <>
          <h3>Housing Supervisor recommendation · توصية رئيس الوحدة</h3>
          <div className="hs-choice">
            {["Resident can be relocated", "Resident can't be relocated"].map((c) => <button key={c} className={choice === c ? "active" : ""} onClick={() => setChoice(c)}>{c}</button>)}
          </div>
          <input className="hs-note" placeholder={choice.includes("can't") ? "Because… (required)" : "Note (optional)"} value={note} onChange={(e) => setNote(e.target.value)} />
          <footer className="hs-foot"><button className="ops-primary" disabled={!choice || (choice.includes("can't") && !note)} onClick={() => advance(choice, { stage: 2 })}>Sign recommendation</button></footer>
        </>
      )
    if (q.stage === 2 && !q.hrCheck)
      action = <div className="hs-tl-result waiting"><small>Waiting for HR / eligibility verification before the Planning Unit decides.</small></div>
    else if (q.stage === 2)
      action = (
        <>
          <h3>Head, Planning Unit recommendation · توصية رئيس وحدة التخطيط</h3>
          {q.requiredUnitId && allocationBlock(db, q.requiredUnitId, q.id) && <div className="form-error"><Icon name="alert" size={16} /> Requested unit: {allocationBlock(db, q.requiredUnitId, q.id)}</div>}
          <div className="hs-choice">
            {(["Relocate / accommodate", "Delay the request", "Add to waiting list", "Apologize to the resident", "Other"] as const).map((c) => <button key={c} className={choice === c ? "active" : ""} onClick={() => setChoice(c)}>{c}</button>)}
          </div>
          {choice === "Relocate / accommodate" && (wantsGround || wantsUpper) && (
            <label className="hs-check"><input type="checkbox" checked={matchFloor} onChange={(e) => setMatchFloor(e.target.checked)} /> Only show {wantsGround ? "ground-floor" : "higher-floor"} units (the resident's reason on Form 8.5)</label>
          )}
          {choice === "Relocate / accommodate" && (
            <label className="hs-field">Unit
              <Select value={unitId} onChange={(e) => setUnitId(e.target.value)}>
                <option value="">Select a vacant unit…</option>
                {[...db.groups].sort((a, b) => Number(b.id === q.requiredGroup) - Number(a.id === q.requiredGroup)).map((g) => (
                  <optgroup key={g.id} label={`${g.code} · ${g.hospital}${g.id === q.requiredGroup ? " · requested" : ""}`}>
                    {vacancies.filter((u) => u.group === g.id).slice(0, 60).map((u) => <option key={u.id} value={u.id}>{u.building} · {u.unit} · {u.floor} floor · {u.rooms} room(s) · {u.type}{u.furnished ? "" : " · unfurnished"}</option>)}
                  </optgroup>
                ))}
              </Select>
            </label>
          )}
          <input className="hs-note" placeholder="Note" value={note} onChange={(e) => setNote(e.target.value)} />
          {error && <div className="form-error"><Icon name="alert" size={16} /> {error}</div>}
          <footer className="hs-foot"><button className="ops-primary" disabled={!choice || (choice === "Relocate / accommodate" && !unitId)} onClick={() => {
            const block = choice === "Relocate / accommodate" && unitId ? allocationBlock(db, unitId, q.id) : ""
            if (block) return setError(block)
            advance(choice, { stage: 3, planDecision: choice as HousingRequest["planDecision"], planUnitId: unitId || undefined }, (d) => ({ ...d, units: d.units.map((u) => (u.id === unitId ? { ...u, status: "Reserved" } : u)) }))
          }}>Sign recommendation</button></footer>
        </>
      )
    if (q.stage === 3)
      action = (
        <>
          <h3>Approval · Chairperson, Housing Planning and Residents Relations Department · موافقة رئيس قسم التخطيط وعلاقات السكان</h3>
          <p>Planning recommends: <strong>{q.planDecision}</strong>{q.planUnitId && ` → ${unitName(db, q.planUnitId)}`}</p>
          <input className="hs-note" placeholder="Note (required to reject)" value={note} onChange={(e) => setNote(e.target.value)} />
          <footer className="hs-foot">
            <button disabled={!note} onClick={() => advance("Rejected", { status: "Rejected" }, (d) => ({ ...d, units: d.units.map((u) => (u.id === q.planUnitId && u.status === "Reserved" ? { ...u, status: "Available" } : u)) }))}>Reject</button>
            <button className="ops-primary" onClick={() => {
              const d = q.planDecision
              if (d === "Relocate / accommodate") return advance("Approved", { stage: 4 })
              if (d === "Add to waiting list") {
                const entry: WaitingEntry = { id: crypto.randomUUID(), workOrder: "", residentId: r.id, name: r.name, empNo: r.kfmcId, currentUnit: r.unitId ? label(r.unitId) : "Outside", hireDate: r.arrival, requestType: q.requiredUnit || q.kind, action: "Pending", score: Math.min(20, Math.max(1, Math.round((Date.now() - new Date(r.arrival).getTime()) / (365 * 86400000)) + 2)), unitPlan: "", requestRef: q.ref, addedAt: new Date().toISOString().slice(0, 10) }
                return advance("Approved", { status: "Waiting list" }, (x) => ({ ...x, waiting: [entry, ...x.waiting] }), `${q.ref} approved · added to waiting list`)
              }
              advance("Approved", { status: d === "Delay the request" ? "Delayed" : d === "Apologize to the resident" ? "Declined" : "Completed" })
            }}>Approve</button>
          </footer>
        </>
      )
    if (q.stage === 4)
      action = (
        <>
          <h3>{q.kind === "Relocation" ? "Relocation Accommodation Form" : "Accommodation Form (8.15)"} · Coordinator, Housing Planning</h3>
          <div className="hs-form-grid">
            <label className="hs-field">Reference no.<input value={assign.reference} onChange={(e) => setAssign({ ...assign, reference: e.target.value })} /></label>
            <label className="hs-field">Work order (MAXIMO)<input value={assign.workOrder} onChange={(e) => setAssign({ ...assign, workOrder: e.target.value })} /></label>
            <label className="hs-field">Housing type<Select value={assign.housingType} onChange={(e) => setAssign({ ...assign, housingType: e.target.value })}><option>Inside</option><option>Outside</option></Select></label>
            <label className="hs-field">Process type<Select value={assign.processType} onChange={(e) => setAssign({ ...assign, processType: e.target.value })}><option>New Arrival</option><option>Live In</option><option>Relocation</option></Select></label>
            <label className="hs-field">Unit<input disabled value={unitName(db, q.planUnitId)} /></label>
            <label className="hs-field">Date of arrival / move<input type="date" value={assign.arrivalDate} onChange={(e) => setAssign({ ...assign, arrivalDate: e.target.value })} /></label>
            <label className="hs-field">Time<input type="time" value={assign.arrivalTime} onChange={(e) => setAssign({ ...assign, arrivalTime: e.target.value })} /></label>
            <label className="hs-field">Type of contract<input value={assign.contractType} onChange={(e) => setAssign({ ...assign, contractType: e.target.value })} /></label>
            <label className="hs-field">Number of family members<input type="number" min={1} value={assign.familyMembers} onChange={(e) => setAssign({ ...assign, familyMembers: e.target.value })} /></label>
            <label className="hs-field">Number of girls and ages<input placeholder="e.g. 2 · ages 4, 9" value={assign.girls} onChange={(e) => setAssign({ ...assign, girls: e.target.value })} /></label>
            <label className="hs-field">Number of boys and ages<input placeholder="e.g. 1 · age 7" value={assign.boys} onChange={(e) => setAssign({ ...assign, boys: e.target.value })} /></label>
            <label className="hs-field">Driver / house keeper<Select value={assign.domestic} onChange={(e) => setAssign({ ...assign, domestic: e.target.value })}><option>None</option><option>Driver</option><option>House keeper</option><option>Driver & house keeper</option></Select></label>
            <span />
            <label className="hs-field">Emergency contact · name<input value={assign.emergencyName} onChange={(e) => setAssign({ ...assign, emergencyName: e.target.value })} /></label>
            <label className="hs-field">Emergency contact · mobile no.<input value={assign.emergencyMobile} onChange={(e) => setAssign({ ...assign, emergencyMobile: e.target.value })} /></label>
          </div>
          <p className="ops-muted">Assigned by: Coordinator, Housing Planning Department ({person}). Next: approval by the Chairperson, Housing Administration.</p>
          <footer className="hs-foot"><button className="ops-primary" disabled={!assign.workOrder || !assign.arrivalTime || !assign.emergencyName || !assign.emergencyMobile} onClick={() => advance("Unit assigned", { stage: 5, assignment: { ...assign, unitId: q.planUnitId!, housingType: assign.housingType as "Inside", processType: assign.processType as "Live In", familyMembers: Number(assign.familyMembers) || 1, domestic: assign.domestic as "None" } })}>Assign unit · send for approval</button></footer>
        </>
      )
    if (q.stage === 5)
      action = (
        <>
          <h3>Approval · Chairperson, Housing Administration</h3>
          <p>Assignment {q.assignment?.reference} · WO {q.assignment?.workOrder} · {unitName(db, q.assignment?.unitId)} · {q.assignment?.processType} from {day(q.assignment?.arrivalDate)}{q.assignment?.arrivalTime && ` at ${q.assignment.arrivalTime}`}</p>
          <p className="ops-muted">On approval, copies go to: {ccList.join(" · ")}</p>
          <input className="hs-note" placeholder="Note (required to reject)" value={note} onChange={(e) => setNote(e.target.value)} />
          <footer className="hs-foot">
            <button disabled={!note} onClick={() => advance("Rejected", { status: "Rejected" }, (d) => ({ ...d, units: d.units.map((u) => (u.id === q.assignment?.unitId && u.status === "Reserved" ? { ...u, status: "Available" } : u)) }))}>Reject</button>
            <button className="ops-primary" onClick={() => advance("Approved · cc sent · unit under preparation", { stage: 6, adminApproval: { by: person, at: new Date().toISOString(), cc: ccList } }, (d) => startPreparation({
              ...d,
              notices: [
                ...ccList.map((to) => ({ id: crypto.randomUUID(), to, ref: q.ref, at: new Date().toISOString(), text: `Copy: ${q.kind === "Relocation" ? "Relocation Accommodation Form" : "Accommodation Form (8.15)"} ${q.assignment?.reference} approved — ${r.name} (${r.kfmcId}) · ${unitName(d, q.assignment?.unitId)} · ${q.assignment?.processType} on ${q.assignment?.arrivalDate}${q.assignment?.arrivalTime ? ` ${q.assignment.arrivalTime}` : ""}` })),
                { id: crypto.randomUUID(), to: "Resident", ref: q.ref, at: new Date().toISOString(), text: `${r.name}: your unit ${unitName(d, q.assignment?.unitId)} is approved — receive it on ${q.assignment?.arrivalDate}${q.assignment?.arrivalTime ? ` at ${q.assignment.arrivalTime}` : ""}` },
                ...(d.notices || []),
              ],
            }, q.assignment!.unitId, q, actor), `${q.ref} approved · unit under preparation · Housekeeping cleaning and Support readiness requested`)}>Approve & send copies</button>
          </footer>
        </>
      )
    if (q.stage === 6)
      action = (
        <>
          <h3>Housing Terms & Conditions Pledge (8.10)</h3>
          <ol className="hs-terms">
            {housingTerms.map((term) => <li key={term}>{term}</li>)}
          </ol>
          <label className="hs-field">Date of receiving the unit<input type="date" value={received} onChange={(e) => setReceived(e.target.value)} /></label>
          <label className="hs-check"><input type="checkbox" checked={pledge} onChange={(e) => setPledge(e.target.checked)} /> {r.name} accepts the terms and receives unit {unitName(db, q.assignment?.unitId)}</label>
          {targetUnit && !targetUnit.furnished && (
            <>
              <h3>Unfurnished Housing Unit acknowledgment (8.6)</h3>
              <label className="hs-check"><input type="checkbox" checked={unf.noFurniture} onChange={(e) => setUnf({ ...unf, noFurniture: e.target.checked })} /> Received without furniture</label>
              <label className="hs-check"><input type="checkbox" checked={unf.noAppliances} onChange={(e) => setUnf({ ...unf, noAppliances: e.target.checked })} /> Received without electrical appliances</label>
              <input className="hs-note" placeholder="Notes" value={unf.notes} onChange={(e) => setUnf({ ...unf, notes: e.target.value })} />
            </>
          )}
          {targetUnit && targetUnit.status !== "Ready" && <div className="form-error"><Icon name="alert" size={16} /> {unitName(db, targetUnit.id)} is {targetUnit.status.toLowerCase()} — keys are handed over only when the unit is Ready (cleaning and readiness work closed, Housing inspection passed).</div>}
          {error && <div className="form-error"><Icon name="alert" size={16} /> {error}</div>}
          <footer className="hs-foot"><button className="ops-primary" disabled={Boolean(targetUnit && targetUnit.status !== "Ready")} onClick={() => {
            if (!pledge) return setError("The resident must accept the housing terms (8.10).")
            if (targetUnit && !targetUnit.furnished && !(unf.noFurniture || unf.noAppliances)) return setError("Complete the unfurnished unit acknowledgment (8.6).")
            const newUnit = q.assignment!.unitId
            const oldUnit = r.unitId
            const type: MovementType = q.kind === "Relocation" ? "Relocation" : q.assignment?.processType === "New Arrival" ? "New arrival" : "Live-In"
            advance("Unit received", { status: "Completed", stage: 7, pledgeSigned: true, receivedDate: received, unfurnished: targetUnit && !targetUnit.furnished ? unf : undefined }, (d) => {
              const moved: HousingDb = {
                ...d,
                units: d.units.map((u) => (u.id === newUnit ? { ...u, status: "Occupied", residentId: r.id, cycle: undefined } : u)),
                residents: d.residents.map((x) => (x.id === r.id ? { ...x, unitId: newUnit } : x)),
                movements: [movement(type, oldUnit ? label(oldUnit) : "—", label(newUnit)), ...d.movements],
              }
              // On relocation the old unit goes through turnover before it can be allocated again.
              return oldUnit ? startRestoration(moved, oldUnit, q, actor) : moved
            }, `${q.ref} completed · ${r.name} moved in${oldUnit ? ` · ${label(oldUnit)} under restoration` : ""}`)
          }}>Sign & receive unit</button></footer>
        </>
      )
  }
  if (canAct && q.kind === "Evacuation") {
    if (q.stage === 1)
      action = (
        <>
          <h3>Maintenance inspection · الصيانة</h3>
          <label className="hs-field">Maintenance items (one per line)<textarea value={lines.maintenance} onChange={(e) => setLines({ ...lines, maintenance: e.target.value })} /></label>
          <label className="hs-field">Missing items (one per line)<textarea value={lines.missing} onChange={(e) => setLines({ ...lines, missing: e.target.value })} /></label>
          <label className="hs-field">Damage value (SAR)<input type="number" value={lines.damage} onChange={(e) => setLines({ ...lines, damage: e.target.value })} /></label>
          <footer className="hs-foot"><button className="ops-primary" onClick={() => {
            const maintenance = lines.maintenance.split("\n").map((s) => s.trim()).filter(Boolean)
            const missing = lines.missing.split("\n").map((s) => s.trim()).filter(Boolean)
            const damageValue = Number(lines.damage) || 0
            advance(`Inspected · ${maintenance.length} maintenance · ${missing.length} missing · SAR ${damageValue}`, { stage: 2, maintenance, missing, damageValue })
          }}>Sign inspection</button></footer>
        </>
      )
    if (q.stage === 2)
      action = (
        <>
          <h3>Housing Supervisor clearance</h3>
          <input className="hs-note" placeholder="Note" value={note} onChange={(e) => setNote(e.target.value)} />
          {unpaidBills(db, r.id).length > 0 && <div className="form-error"><Icon name="alert" size={16} /> Not cleared until utility bills are paid (8.10 §6): {unpaidBills(db, r.id).map((b) => `${b.month} SAR ${b.electricity + b.water}`).join(", ")}</div>}
          <footer className="hs-foot"><button className="ops-primary" disabled={unpaidBills(db, r.id).length > 0} onClick={() => advance("Cleared", { stage: 3 })}>Sign clearance</button></footer>
        </>
      )
    if (q.stage === 3)
      action = (
        <>
          <h3>Endorsement · اقرار</h3>
          <p>I confirm the information above is correct and accept responsibility for the costs determined for malfunctions and missing items{q.damageValue ? ` (SAR ${q.damageValue})` : ""}.</p>
          <label className="hs-field">Movement type<Select value={exitType} onChange={(e) => setExitType(e.target.value as "Exit")}><option value="Exit">Final exit</option><option value="Live-Out">Live-out (leaves housing, stays employed)</option></Select></label>
          <label className="hs-check"><input type="checkbox" checked={pledge} onChange={(e) => setPledge(e.target.checked)} /> Resident endorses and hands over the keys</label>
          <footer className="hs-foot"><button className="ops-primary" disabled={!pledge} onClick={() => {
            const old = r.unitId
            advance("Endorsed & handed over", { status: "Completed", stage: 4, exitType }, (d) => {
              const out: HousingDb = { ...d, residents: d.residents.map((x) => (x.id === r.id ? { ...x, unitId: undefined } : x)), movements: [movement(exitType, label(old), "—"), ...d.movements] }
              return old ? startRestoration(out, old, q, actor, [...(q.maintenance || []), ...(q.missing || []).map((m) => `missing: ${m}`), ...(q.damageValue ? [`damage SAR ${q.damageValue}`] : [])]) : out
            }, `${q.ref} completed · unit ${label(old)} under restoration`)
          }}>Sign & complete</button></footer>
        </>
      )
  }

  return (
    <Panel title={`${q.kind} request · ${r.name}`} eyebrow={`${q.ref} · ${stages[0].form}`} onClose={onClose}>
      <ResidentCard r={r} />
      <dl className="hs-dl">
        {q.kind === "Evacuation" ? (
          <>
            <dt>Unit</dt><dd>{unitName(db, r.unitId)}</dd>
            <dt>Last working day</dt><dd>{day(q.lastWorkingDay)} · handover due {day(q.lastWorkingDay ? new Date(new Date(q.lastWorkingDay).getTime() + 14 * 86400000).toISOString() : undefined)}</dd>
            <dt>Departure flight</dt><dd>{day(q.flightDate)}</dd>
            <dt>MAXIMO no.</dt><dd>{q.maximo}</dd>
            {q.maintenance && <><dt>Maintenance</dt><dd>{q.maintenance.join(" · ") || "None"}</dd></>}
            {q.missing && <><dt>Missing</dt><dd>{q.missing.join(" · ") || "None"}</dd></>}
            {q.damageValue !== undefined && <><dt>Damage value</dt><dd>SAR {q.damageValue}</dd></>}
          </>
        ) : (
          <>
            <dt>Working hours</dt><dd>{q.workingHours}</dd>
            <dt>Current unit</dt><dd>{q.currentUnit}{curUnit && ` · ${curUnit.floor} floor · ${curUnit.rooms} room(s)`}</dd>
            <dt>Required unit</dt><dd>{q.requiredUnit || "—"} · {q.acceptOther ? "accepts alternative" : "no alternative"}</dd>
            <dt>Reasons</dt><dd>{[...(q.reasons || []).filter((x) => x !== otherReasons), q.otherReason && `Other: ${q.otherReason}`].filter(Boolean).join(" · ") || "—"}</dd>
            {q.planUnitId && <><dt>Planned unit</dt><dd>{unitName(db, q.planUnitId)}</dd></>}
            {q.assignment && <><dt>Assignment</dt><dd>{q.assignment.reference} · WO {q.assignment.workOrder} · {q.assignment.housingType} · {q.assignment.processType} · {day(q.assignment.arrivalDate)}{q.assignment.arrivalTime && ` ${q.assignment.arrivalTime}`}</dd></>}
            {q.assignment?.contractType !== undefined && <><dt>Contract / family</dt><dd>{q.assignment.contractType || "—"} · {q.assignment.familyMembers} member(s){q.assignment.girls ? ` · girls ${q.assignment.girls}` : ""}{q.assignment.boys ? ` · boys ${q.assignment.boys}` : ""} · {q.assignment.domestic}</dd></>}
            {q.assignment?.emergencyName && <><dt>Emergency contact</dt><dd>{q.assignment.emergencyName} · {q.assignment.emergencyMobile}</dd></>}
            {q.adminApproval && <><dt>Approved by</dt><dd>{q.adminApproval.by} · {stamp(q.adminApproval.at)} · cc: {q.adminApproval.cc.join(", ")}</dd></>}
            {q.receivedDate && <><dt>Date of receiving unit</dt><dd>{day(q.receivedDate)}</dd></>}
          </>
        )}
      </dl>
      {(() => {
        const lastLogged = Math.max(-1, ...q.log.map((l) => l.stage))
        const closedEarly = q.status !== "In progress" && q.status !== "Completed"
        const roles = q.status === "In progress" ? stages[q.stage].roles : []
        // The demo resident account is only the requester for their own requests; otherwise the coordinator acts on the resident's behalf.
        const target = roles.find((x) => accountFor(x) && (x !== "Resident" || accountFor(x)?.person === r.name))
        const outcome: Record<string, string> = { "Waiting list": "Approved and added to the waiting list", Delayed: "Request delayed", Declined: "Resident was apologised to", Rejected: "Request rejected", Completed: "Completed" }
        return (
          <>
            {q.status !== "In progress" && (
              <div className={`hs-outcome ${statusTone(q.status)}`}>
                <b className={`m-pill ${statusTone(q.status)}`}>{q.status}</b>
                <span>{outcome[q.status] || q.status}{closedEarly && lastLogged + 1 < stages.length ? ` after stage ${lastLogged + 1} of ${stages.length}` : ""}.</span>
              </div>
            )}
            {q.kind !== "Evacuation" && (
              <div className={`hs-outcome ${q.hrCheck ? (q.hrCheck.decision === "Eligible" ? "ok" : "bad") : "warn"}`}>
                <b className={`m-pill ${q.hrCheck ? (q.hrCheck.decision === "Eligible" ? "ok" : "bad") : "warn"}`}>HR</b>
                <span>{q.hrCheck ? `Eligibility verified: ${q.hrCheck.decision} · ${q.hrCheck.by} · ${stamp(q.hrCheck.at)}${q.hrCheck.note ? ` · “${q.hrCheck.note}”` : ""}` : needsHr(q) ? "HR / eligibility verification pending — required before the Planning Unit decides" : "No HR verification on this request (it passed Planning before HR verification was added)"}</span>
                {needsHr(q) && onSwitch && role !== HR_ROLE && <button className="forms-switch" onClick={() => onSwitch(HR_ROLE)}>Switch to {HR_ROLE} &amp; verify <Icon name="arrow" size={13} /></button>}
              </div>
            )}
            <ol className="hs-timeline">
              {stages.map((st, i) => {
                const entry = [...q.log].reverse().find((l) => l.stage === i)
                const current = q.status === "In progress" && q.stage === i
                const skipped = !entry && closedEarly && i > lastLogged
                const state = entry ? "done" : current ? "current" : skipped ? "skipped" : "todo"
                return (
                  <li key={st.label} className={state}>
                    <span className="hs-tl-dot">{entry ? <Icon name="check" size={13} /> : i + 1}</span>
                    <div className="hs-tl-body">
                      <div className="hs-tl-head">
                        <strong>{st.label}</strong>
                        <em className={`hs-tl-chip ${state}`}>{state === "done" ? "Done" : state === "current" ? "Waiting" : state === "skipped" ? "Not needed" : "Upcoming"}</em>
                      </div>
                      <div className="hs-tl-meta">
                        <span><b>Signer</b> {st.roles.join(" or ")}</span>
                        <span><b>Form</b> {st.form}</span>
                      </div>
                      {entry && (
                        <div className="hs-tl-result">
                          <span className="hs-tl-decision">{entry.decision}</span>
                          {entry.note && <q>{entry.note}</q>}
                          <small>{entry.by} · {stamp(entry.at)}</small>
                        </div>
                      )}
                      {current && !canAct && (
                        <div className="hs-tl-result waiting">
                          <small>Waiting for {roles.join(" or ")} to act.</small>
                          {onSwitch && target && <button className="forms-switch" onClick={() => onSwitch(target)}>Switch to {target} &amp; act <Icon name="arrow" size={13} /></button>}
                        </div>
                      )}
                      {current && canAct && <div className="hs-tl-result waiting"><small>Your action — see below.</small></div>}
                      {skipped && <div className="hs-tl-result"><small>Not reached — the request closed before this stage.</small></div>}
                    </div>
                  </li>
                )
              })}
            </ol>
            {action && <div className="hs-action">{action}</div>}
          </>
        )
      })()}
    </Panel>
  )
}

/* ───────────── Waiting list ───────────── */
export function WaitingListView({ db, role, onSave }: { db: HousingDb; role: string; onSave: (db: HousingDb, msg: string) => void }) {
  const [tab, setTab] = useState<"open" | "planned" | "done" | "rejected">("open")
  const [plan, setPlan] = useState<WaitingEntry | null>(null)
  const [unitId, setUnitId] = useState("")
  const [person, setPerson] = useState<string | null>(null)
  const can = ["Housing Coordinator", "Planning Unit Head"].includes(role)
  const rows = db.waiting
    .filter((w) => (tab === "open" ? w.action === "Pending" : tab === "planned" ? w.action === "Planned" : tab === "done" ? w.action === "Done" : w.action === "Rejected by resident"))
    .sort((a, b) => b.score - a.score)
  const update = (w: WaitingEntry, patch: Partial<WaitingEntry>, extra: (d: HousingDb) => HousingDb = (d) => d, msg = "Waiting list updated") =>
    onSave(extra({ ...db, waiting: db.waiting.map((x) => (x.id === w.id ? { ...x, ...patch } : x)) }), msg)
  return (
    <div className="ops-panel hs-flush">
      <div className="forms-filter">
        {([["open", "Waiting (MAXIMO)"], ["planned", "Done plan"], ["done", "Done list"], ["rejected", "Reject plan"]] as const).map(([k, l]) => (
          <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      <div className="forms-table-wrap">
        <table className="hs-table hs-waiting-table">
          <thead><tr><th>#</th><th>Work order</th><th>Name</th><th>Current unit</th><th>Date of hire</th><th>Employee #</th><th>Type of request</th><th>Action taken</th><th>Score</th><th>Unit plan</th>{can && (tab === "open" || tab === "planned") && <th>Actions</th>}</tr></thead>
          <tbody>
            {rows.map((w, i) => (
              <tr key={w.id}>
                <td>{i + 1}</td>
                <td>{w.workOrder || "—"}</td>
                <td className="hs-nowrap"><ResidentLink r={residentOf(db, w.residentId)} onOpen={setPerson} sub={w.requestRef} /></td>
                <td className="hs-nowrap">{w.currentUnit}</td>
                <td className="hs-nowrap">{day(w.hireDate)}</td>
                <td>{w.empNo}</td>
                <td>{w.requestType}</td>
                <td><b className={`m-pill ${statusTone(w.action)}`}>{w.action}</b></td>
                <td><b title="How the score is calculated is Pending KFMC confirmation">{w.score}</b><small>rule Pending KFMC</small></td>
                <td className="hs-nowrap">{w.unitPlan || "—"}</td>
                {can && (tab === "open" || tab === "planned") && (
                  <td className="hs-row-actions">
                    {w.action === "Pending" && <button onClick={() => { setPlan(w); setUnitId("") }}>Plan unit</button>}
                    {w.action === "Planned" && (
                      <>
                        <button onClick={() => {
                          const r = residentOf(db, w.residentId)
                          const target = db.units.find((u) => `${db.groups.find((g) => g.id === u.group)?.id} · ${u.unit}` === w.unitPlan || unitName(db, u.id) === w.unitPlan)
                          update(w, { action: "Done" }, (d) => {
                            if (!r || !target) return d
                            const old = r.unitId
                            const lbl = (id?: string) => { const u = d.units.find((x) => x.id === id); return u ? `${u.building} · ${u.unit}` : "—" }
                            const moved: HousingDb = {
                              ...d,
                              units: d.units.map((u) => (u.id === target.id ? { ...u, status: "Occupied", residentId: r.id } : u)),
                              residents: d.residents.map((x) => (x.id === r.id ? { ...x, unitId: target.id } : x)),
                              movements: [{ id: crypto.randomUUID(), residentId: r.id, from: lbl(old), to: lbl(target.id), type: old ? "Relocation" : "Live-In", date: new Date().toISOString().slice(0, 10), ref: w.requestRef, refNo: nextRegisterRef(d), workOrder: w.workOrder, pe: "", status: "COMP" }, ...d.movements],
                            }
                            // The unit left behind goes through turnover before it can be allocated again.
                            return old ? startRestoration(moved, old, { id: w.id, ref: w.requestRef || `WL-${w.workOrder || w.empNo}`, kind: "Relocation" } as HousingRequest, { role, person: accountFor(role)?.person || role }) : moved
                          }, `${w.name} moved to ${w.unitPlan}`)
                        }}>Done</button>
                        <button onClick={() => update(w, { action: "Rejected by resident" }, (d) => ({ ...d, units: d.units.map((u) => (unitName(d, u.id) === w.unitPlan && u.status === "Reserved" ? { ...u, status: "Available" } : u)) }), `${w.name} rejected the plan`)}>Rejected</button>
                      </>
                    )}
                  </td>
                )}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={11} className="ops-muted">No entries.</td></tr>}
          </tbody>
        </table>
      </div>
      {plan && (
        <Panel title={`Plan unit · ${plan.name}`} eyebrow="Waiting list" onClose={() => setPlan(null)}>
          <p>{plan.requestType} · score {plan.score} · currently {plan.currentUnit}</p>
          <label className="hs-field">Vacant unit
            <Select value={unitId} onChange={(e) => setUnitId(e.target.value)}>
              <option value="">Select…</option>
              {db.groups.map((g) => (
                <optgroup key={g.id} label={`${g.code} · ${g.hospital}`}>
                  {db.units.filter((u) => u.group === g.id && u.status === "Available" && u.use === "Staff").slice(0, 60).map((u) => <option key={u.id} value={u.id}>{u.building} · {u.unit} · {u.floor} floor · {u.rooms} room(s) · {u.type}</option>)}
                </optgroup>
              ))}
            </Select>
          </label>
          {unitId && allocationBlock(db, unitId) && <div className="form-error"><Icon name="alert" size={16} /> {allocationBlock(db, unitId)}</div>}
          <footer className="hs-foot"><button className="ops-primary" disabled={!unitId || Boolean(allocationBlock(db, unitId))} onClick={() => {
            update(plan, { action: "Planned", unitPlan: unitName(db, unitId) }, (d) => ({ ...d, units: d.units.map((u) => (u.id === unitId ? { ...u, status: "Reserved" } : u)) }), `${plan.name} planned for ${unitName(db, unitId)}`)
            setPlan(null)
          }}>Plan & reserve</button></footer>
        </Panel>
      )}
      {person && <ResidentPanel db={db} residentId={person} onClose={() => setPerson(null)} />}
    </div>
  )
}

/* ───────────── Daily report (Masterlist + Movement, as the hospitals send it) ───────────── */
export function DailyReportView({ db, role, onSave }: { db: HousingDb; role?: string; onSave?: (db: HousingDb, msg: string) => void }) {
  const [importResult, setImportResult] = useState<string[] | null>(null)
  /** Import the Movement sheet of a hospital daily report, mapping free-text types to the five app types. */
  async function importXlsx(file: File) {
    const XLSX = await import("xlsx")
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true })
    const sheetName = wb.SheetNames.find((n) => n.trim().toLowerCase().startsWith("movement"))
    if (!sheetName) return setImportResult(["No Movement sheet found in this file."])
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], { header: 1, raw: true, defval: "" })
    const headerAt = rows.findIndex((r) => r.some((c) => String(c).trim() === "Resident Name"))
    const body = rows.slice(headerAt >= 0 ? headerAt + 1 : 2)
    let next = { ...db, residents: [...db.residents], movements: [...db.movements] }
    let added = 0
    let dupes = 0
    const unmapped = new Map<string, number>()
    const toDate = (v: unknown) => (v instanceof Date ? `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}` : /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? String(v).slice(0, 10) : /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(String(v).trim()) ? String(v).trim().split("/").reverse().map((x) => x.padStart(2, "0")).join("-") : "")
    for (const r of body) {
      const [name, emp, position, nationality, from, to, rawType, date] = r.map((c) => (c instanceof Date ? c : String(c).trim()))
      if (!name || typeof name !== "string") continue
      const type = mapMovementType(rawType)
      if (!type) {
        const key = String(rawType || "(blank)")
        unmapped.set(key, (unmapped.get(key) || 0) + 1)
        continue
      }
      const empNo = String(emp || "").replace(/\.0$/, "")
      let resident = next.residents.find((x) => (empNo && x.kfmcId === empNo) || x.name.toLowerCase() === name.toLowerCase())
      if (!resident) {
        resident = { id: `R-imp-${crypto.randomUUID().slice(0, 8)}`, kfmcId: empNo || "—", name, position: String(position || "—"), department: "—", nationality: String(nationality || "—"), gender: "Female", marital: "Single", mobile: "", email: "", arrival: toDate(date) || "", contract: "—" }
        next.residents.push(resident)
      }
      const d = toDate(date)
      const f = String(from || "—") === "0" ? "—" : String(from || "—")
      const t = String(to || "—") === "0" ? "—" : String(to || "—")
      if (next.movements.some((m) => m.residentId === resident!.id && m.type === type && m.date === d && m.from === f && m.to === t)) {
        dupes++
        continue
      }
      next.movements.unshift({ id: crypto.randomUUID(), residentId: resident.id, from: f, to: t, type, date: d, refNo: nextRegisterRef(next), workOrder: "", pe: "", status: "COMP" })
      added++
    }
    next = { ...next, movements: next.movements.sort((a, b) => b.date.localeCompare(a.date)) }
    onSave?.(next, `${added} movement${added === 1 ? "" : "s"} imported from ${file.name}`)
    setImportResult([
      `Imported ${added} movement${added === 1 ? "" : "s"} from "${sheetName}"${dupes ? ` · ${dupes} already in the log` : ""}.`,
      ...[...unmapped].map(([k, n]) => `Skipped ${n} row${n === 1 ? "" : "s"} with unrecognised type "${k}" — add a mapping or correct the sheet.`),
    ])
  }
  const [group, setGroup] = useState(db.groups[0].id)
  const g = db.groups.find((x) => x.id === group)!
  const units = db.units.filter((u) => u.group === group)
  const labels = new Set(units.map((u) => `${u.building} · ${u.unit}`))
  const moves = db.movements.filter((m) => labels.has(m.from) || labels.has(m.to))
  const counts = unitStatuses.map((s) => [s, units.filter((u) => u.status === s).length] as const).filter(([, n]) => n)
  async function exportXlsx() {
    const XLSX = await import("xlsx")
    const master = [
      ["Group", "Blding No.", "Unit No.", "Unit capacity", "اسم المستشفى", "الدور · Floor", "عدد الغرف · Rooms", "Unit status", "Types of Unit", "Resident Name", "Employee No.", "Position", "Nationality", "Arrival Date", "Email Address", "Mobile No.", "Department"],
      ...units.map((u) => {
        const r = residentOf(db, u.residentId)
        return [g.code, u.building, u.unit, u.capacity, g.hospitalAr, u.floor, u.rooms, u.status === "Occupied" ? "OCCUPIED" : "VACANT", u.use, r?.name || "", r?.kfmcId || "", r?.position || "", r?.nationality || "", r?.arrival || "", r?.email || "", r?.mobile || "", r?.department || ""]
      }),
    ]
    const movement = [
      ["اسم الساكن", "الرقم الوظيفي", "المسمى الوظيفي", "الجنسية", "من وحده", "إلى وحده", "نوع العملية", "تاريخ ( استلام- اخلاء - انتقال) الوحده السكنية"],
      ["Resident Name", "Employee No.", "Position", "Nationality", "From", "To", "Type", "Date Received Unit"],
      ...moves.map((m) => {
        const r = residentOf(db, m.residentId)
        const ar: Record<string, string> = { "New arrival": "وصول جديد - New arrival", "Live-In": "تسكين جديد - Live-In", Relocation: "انتقال - Relocation", "Live-Out": "خروج من السكن - Live-Out", Exit: "خروج نهائي - Exit" }
        return [r?.name || "", r?.kfmcId || "", r?.position || "", r?.nationality || "", m.from, m.to, ar[m.type], m.date]
      }),
    ]
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(master), "Masterlist")
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(movement), "Movement")
    XLSX.writeFile(wb, `Daily report ${g.id} ${new Date().toISOString().slice(0, 10)} ${g.hospitalAr}.xlsx`)
  }
  return (
    <div className="ops-panel">
      <div className="forms-toolbar">
        <Select value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Housing group">
          {db.groups.map((x) => <option key={x.id} value={x.id}>{x.code} · {x.hospital}</option>)}
        </Select>
        <button className="ops-primary" onClick={exportXlsx}><Icon name="report" size={15} /> Export daily report (.xlsx)</button>
        {onSave && role === "Housing Coordinator" && (
          <label className="forms-addrow-btn hs-import">
            <Icon name="plus" size={14} /> Import movements from a daily report
            <input type="file" accept=".xlsx,.xls" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importXlsx(f); e.target.value = "" }} />
          </label>
        )}
      </div>
      <h2>Daily report · {g.code} · {g.hospital} <small dir="rtl">{g.hospitalAr}</small></h2>
      {importResult && <div className="hs-import-result">{importResult.map((x) => <p key={x}>{x}</p>)}</div>}
      <p className="ops-muted">Same layout as the hospitals' files: a Masterlist sheet (every unit with its status and resident) and a Movement sheet (arrivals, live-ins, relocations, live-outs and exits).</p>
      <div className="hs-chips">{counts.map(([s, n]) => <span key={s} className={`m-pill ${statusTone(s)}`}>{s} · {n}</span>)}</div>
      <h3>Movement ({moves.length})</h3>
      <MovementTable db={db} rows={moves} />
    </div>
  )
}

/* ───────────── Resident mobile home ───────────── */
export function ResidentHome({ db, person, onNavigate, onCreate }: { db: HousingDb; person: string; onNavigate: (m: string) => void; onCreate: (kind: RequestKind) => void }) {
  const me = db.residents.find((r) => r.name === person)
  const mine = db.requests.filter((q) => q.residentId === me?.id)
  if (!me) return <p className="ops-muted">Resident profile not found.</p>
  return (
    <div className="hs-resident-home">
      <article className="ops-panel">
        <span className="eyebrow">My housing</span>
        <h2>{unitName(db, me.unitId)}</h2>
        <ResidentCard r={me} />
      </article>
      <div className="hs-quick">
        <button onClick={() => onCreate("Relocation")}><Icon name="building" size={18} /> Request relocation</button>
        <button onClick={() => onCreate("Evacuation")}><Icon name="logout" size={18} /> Evacuate my unit</button>
      </div>
      <article className="ops-panel">
        <span className="eyebrow">My requests</span>
        {mine.map((q) => (
          <p key={q.id} className="hs-myreq" onClick={() => onNavigate("Requests")}>
            <strong>{q.ref} · {q.kind}</strong>
            <small>{q.status === "In progress" ? `Stage ${q.stage + 1}/${stagesFor(q.kind).length}: ${stagesFor(q.kind)[q.stage].label}` : q.status}</small>
          </p>
        ))}
        {!mine.length && <p className="ops-muted">No requests yet.</p>}
      </article>
    </div>
  )
}

/* ───────────── Notifications (cc copies of approved 8.15 / relocation forms) ───────────── */
/** Which notice recipients each login reads. */
export const noticeAudience = (role: string, person: string) => (n: { to: string; text: string }) =>
  role === "Resident" ? n.to === "Resident" && n.text.startsWith(person) : role === "Housing Coordinator" ? n.to === "Housing Coordinator" : role === "Housing Supervisor" ? n.to === "Supervisor, Housing Operation" : !["Resident"].includes(n.to)
export function NoticesView({ db, role, person, onSave }: { db: HousingDb; role: string; person: string; onSave: (db: HousingDb, msg: string) => void }) {
  const mine = noticeAudience(role, person)
  const list = (db.notices || []).filter(mine)
  const byTo = [...new Set(list.map((n) => n.to))]
  return (
    <div className="ops-panel">
      <div className="forms-toolbar">
        <span className="ops-muted">{list.filter((n) => !n.read).length} unread · copies go to {ccList.join(", ")} when the Chairperson, Housing Administration approves an assignment.</span>
        {list.some((n) => !n.read) && <button className="ops-primary" onClick={() => onSave({ ...db, notices: db.notices.map((n) => (mine(n) ? { ...n, read: true } : n)) }, "Notifications marked as read")}>Mark all read</button>}
      </div>
      {byTo.map((to) => (
        <section key={to} className="hs-notice-group">
          <h3>{to}</h3>
          {list.filter((n) => n.to === to).map((n) => (
            <div key={n.id} className={`hs-notice ${n.read ? "" : "unread"}`}>
              <span>{n.text}</span>
              <small>{n.ref} · {stamp(n.at)}</small>
            </div>
          ))}
        </section>
      ))}
      {!list.length && <p className="ops-muted">No notifications yet.</p>}
    </div>
  )
}

/* ───────────── Utilities (package 6) ───────────── */
/** Electricity and water bills per unit; an unpaid bill blocks evacuation clearance (8.10 §6). Amounts are synthetic. */
export function UtilitiesView({ db, role, onSave }: { db: HousingDb; role: string; onSave: (db: HousingDb, msg: string) => void }) {
  const [filter, setFilter] = useState<"unpaid" | "all">("unpaid")
  const bills = (db.bills || []).filter((b) => filter === "all" || !b.paid).sort((a, b) => b.month.localeCompare(a.month))
  const editable = ["Housing Coordinator", "Housing Supervisor"].includes(role)
  const unpaid = (db.bills || []).filter((b) => !b.paid)
  return (
    <div>
      <div className="forms-toolbar">
        <div className="forms-filter">
          <button className={filter === "unpaid" ? "active" : ""} onClick={() => setFilter("unpaid")}>Unpaid · {unpaid.length}</button>
          <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>All bills · {(db.bills || []).length}</button>
        </div>
        <span className="ops-muted">SAR {unpaid.reduce((n, b) => n + b.electricity + b.water, 0).toLocaleString()} outstanding · residents with unpaid bills are not cleared at evacuation (8.10 §6)</span>
      </div>
      <table className="hs-table">
        <thead><tr><th>Month</th><th>Unit</th><th>Resident</th><th>Electricity</th><th>Water</th><th>Total</th><th>Status</th><th /></tr></thead>
        <tbody>
          {bills.slice(0, 300).map((b) => {
            const r = residentOf(db, b.residentId)
            return (
              <tr key={b.id}>
                <td>{b.month}</td><td>{unitName(db, b.unitId)}</td><td>{r?.name}<small>{r?.kfmcId}</small></td>
                <td>SAR {b.electricity}</td><td>SAR {b.water}</td><td><strong>SAR {b.electricity + b.water}</strong></td>
                <td><b className={`m-pill ${b.paid ? "ok" : "bad"}`}>{b.paid ? "Paid" : "Unpaid"}</b>{b.paid && <small>{b.paid.by}</small>}</td>
                <td>{!b.paid && editable && <button className="eng-link" onClick={() => onSave({ ...db, bills: (db.bills || []).map((x) => (x.id === b.id ? { ...x, paid: { at: new Date().toISOString(), by: "Paid at the housing office" } } : x)) }, `${r?.name} · ${b.month} marked paid`)}>Mark paid</button>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {!bills.length && <div className="forms-empty"><Icon name="check" size={22} /><strong>No unpaid bills</strong></div>}
    </div>
  )
}
