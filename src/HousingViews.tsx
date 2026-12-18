import UITabs, { useTabParam } from "./ui/Tabs"
import "./i18n-housing"
import { toneOf } from "./ui/status"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import Icon from "./Icon"
import { accountFor, clearPendingOpen, takePendingOpen } from "./departments"
import {
  housingKey, loadHousing, saveHousing, ccList, housingTerms, housingTermsAr, relocationReasons, stagesFor, unitName, unitStatuses, unitUses, isLive, floorName, otherReasons,
  residentState, blockingRequest, openRequestOf, mapMovementType, unpaidBills, hrState, currentSigners, actsOn, unitKindOf, maxOccupants, unitKinds, officialTitle, billTotal, utilityTypes, defaultDue, daysOverdue,
  R_ADMIN, R_COORD, R_HPRR, R_MAINT, R_PLAN, R_RESIDENT, R_SUP, R_HR,
  type UnitUse, type RegisterStatus, type HousingDb, type HousingRequest, type Movement, type RequestKind, type Resident, type Unit, type UnitStatus, type WaitingEntry, type PlanDecision, type InspectionItem, type Photo, type UnitKind, type UtilityType, type BillLine,
} from "./housing-data"
import { can, consistencyProblems, defaultProcess, docStatus, eligibility, overdueFor, overdueRequests, profileFor, requiredDocs, slaOf, unitBuckets, unitChoices, VACANT_GROUP, MAINT_GROUP, baselineFor } from "./housing-rules"
import {
  approve, assignUnit, requestDamageWaiver, countersignHandover, declineUnit, editMovement, editUnit, evacEndorse, evacInspect, markBillPaid, saveBill, importBills, saveSettings, planWaiting, rejectPlan, rejectRequest, residentHandover, resubmit, returnRequest, saveResident, sendToHR, setUnitStatus, submitRequest, sweep, unlockMovement, noticeAudience, MANUAL_STATUSES,
  type Actor, type AssignForm,
} from "./housing-service"
import Select from "./Select"
import { KpiCard, StatusBadge, fmtDate, PendingBadge } from "./ui"

/** Register codes from the client sheet, shown as words (A5). */
const regLabel = (code: string) => ({ COMP: "Completed", CAN: "Cancelled" } as Record<string, string>)[code] || code
import ChartCard from "./ui/Charts"
import { isAr, t as tr } from "./i18n"
import { M, gm, isActive, um, unitNamed } from "./housing-master"
import { NameText, CodeName, nm, groupNamed, hierarchy, buildingOfUnit, floorOfUnit } from "./housing-r4-names"
import { HierarchyOccupancy, BuildingSummary } from "./housing-r4-daily"
import {
  AnswerQuery, AuditTable, CheckoutFields, DocsSection, ErrorLine, InspectionGrid, InspectionReport, MakeReadyFields, MetersKeys, PanelShell, PhotoInput, PrintButton, blankItems, day, daysSince, hrTone, printDocs, stamp, useApply,
} from "./HousingExtras"

/* ───────────── Store ───────────── */
export function useHousing() {
  const [db, setDb] = useState<HousingDb>(() => {
    const loaded = loadHousing()
    const swept = sweep(loaded)
    if (swept !== loaded) saveHousing(swept)
    return swept
  })
  useEffect(() => {
    const sync = (e: StorageEvent) => e.key === housingKey && setDb(loadHousing())
    window.addEventListener("storage", sync)
    return () => window.removeEventListener("storage", sync)
  }, [])
  useEffect(() => {
    // Fix #12: dev-only consistency check after every change.
    if (import.meta.env.DEV) consistencyProblems(db).forEach((p) => console.warn(`[housing consistency] ${p}`))
  }, [db])
  const save = (next: HousingDb) => {
    const swept = sweep(next)
    saveHousing(swept)
    setDb(swept)
  }
  return [db, save] as const
}

type Save = (db: HousingDb, msg: string) => void
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
const statusTone = (s: string) => (["Isolation", "Emergency"].includes(s) ? "bad" : s === "Planned" ? "mute" : toneOf(s))
const residentOf = (db: HousingDb, id?: string) => db.residents.find((r) => r.id === id)
const sKey = (s: string) => s.replace(/[\s–-]/g, "")
const Panel = PanelShell

/* ───────────── Dashboard ───────────── */
const lastMonths = (n: number) => Array.from({ length: n }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (n - 1 - i)); return d.toISOString().slice(0, 7) })
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString("en-GB", { month: "short" })
export function HousingDashboard({ db, role, onNavigate, onOpenRequest }: { db: HousingDb; role: string; onNavigate: (m: string) => void; onOpenRequest?: (id: string) => void }) {
  const b = unitBuckets(db.units)
  const open = db.requests.filter((r) => r.status === "In progress")
  const overdue = overdueEvacuations(db)
  const late = overdueRequests(db)
  const mine = overdueFor(db, role)
  const [person, setPerson] = useState<string | null>(null)
  const late_ = new Set(late.map((q) => q.id))
  // Last month's figures for the trend chips: undo this month's moves and requests.
  const m0 = new Date().toISOString().slice(0, 7)
  const ins = db.movements.filter((v) => v.date.startsWith(m0) && (v.type === "New arrival" || v.type === "Live-In")).length
  const outs = db.movements.filter((v) => v.date.startsWith(m0) && (v.type === "Live-Out" || v.type === "Exit")).length
  const occPrev = Math.max(0, b.occupied - ins + outs)
  const openPrev = db.requests.filter((r) => r.createdAt.slice(0, 7) < m0 && (r.status === "In progress" || (r.log[r.log.length - 1]?.at || "").slice(0, 7) >= m0)).length
  // Active groups and active units only, labelled with the hierarchy code (G38) and name.
  const liveGroups = db.groups.filter((g) => isActive(gm(g)))
  const groupRows = liveGroups.map((g) => {
    const units = db.units.filter((u) => u.group === g.id && isLive(u) && isActive(um(u)))
    const vacant = units.filter((u) => u.status === "Vacant")
    const old = vacant.filter((u) => u.since && Date.now() - new Date(u.since).getTime() > 30 * 86400e3).length
    return { g, occupied: units.filter((u) => u.status === "Occupied").length, vacant: vacant.length, old }
  })
  const sorted = [...groupRows].sort((a, z) => z.occupied - a.occupied)
  const byGroup = [...sorted.slice(0, 4).map((r) => ({ x: `${r.g.id} · ${nm(groupNamed(r.g))}`, Units: r.occupied })), ...(sorted.length > 4 ? [{ x: "Other groups", Units: sorted.slice(4).reduce((n, r) => n + r.occupied, 0) }] : [])]
  const ageing = [...groupRows].filter((r) => r.vacant).sort((a, z) => z.vacant - a.vacant).slice(0, 6).map((r) => ({ x: `${r.g.id} · ${r.vacant} ${tr("vacant")}`, "Over 30 days": Math.round((r.old / r.vacant) * 100) }))
  return (
    <div className="hs-dash">
      <div className="ui-kpis">
        <KpiCard featured label="Occupancy" icon="building" value={pct(b.occupied, b.staff)} unit="%" prev={pct(occPrev, b.staff)} period="vs last month" target="90% · Pending KFMC confirmation" onClick={() => onNavigate("Units")} />
        <KpiCard label="Open requests" icon="clipboard" tile="green" value={open.length} prev={openPrev} goodWhen="down" period="vs last month" onClick={() => onNavigate("Requests")} />
        <KpiCard label="Make-ready in progress" icon="wrench" tile="gold" value={db.units.filter((u) => isLive(u) && u.status === "Make-ready").length} onClick={() => onNavigate("Units")} />
        <KpiCard label="Evacuations due" icon="alert" tile="red" value={open.filter((r) => r.kind === "Evacuation").length} hint={`${overdue.length} ${tr("past the 14-day limit")}`} goodWhen="down" onClick={() => onNavigate("Requests")} />
      </div>
      <div className="ui-grid-3">
        <ChartCard title="Occupancy by housing group" caption="Occupied staff units" onOpen={() => onNavigate("Units")}
          spec={{ kind: "donut", series: ["Units"], centre: "occupied units", data: byGroup }} />
        <ChartCard title="Vacancy ageing by group" caption="Share of vacant units empty for more than 30 days" onOpen={() => onNavigate("Units")}
          spec={{ kind: "progress", series: ["Over 30 days"], data: ageing }} />
        <ChartCard title="Move-ins and move-outs by month" caption="From the movement log · all sites" onOpen={() => onNavigate("Movements")}
          spec={{ kind: "bar", series: ["Move-ins", "Move-outs"], data: lastMonths(6).map((m) => ({ x: monthLabel(m), "Move-ins": db.movements.filter((v) => v.date.startsWith(m) && (v.type === "New arrival" || v.type === "Live-In")).length, "Move-outs": db.movements.filter((v) => v.date.startsWith(m) && (v.type === "Live-Out" || v.type === "Exit")).length })) }} />
      </div>
      <section className="ui-panel">
        <header className="ui-panel-head"><h2>{tr("Open requests")}</h2><button type="button" className="ui-link" onClick={() => onNavigate("Requests")}>{tr("View all")}</button></header>
        <div className="forms-table-wrap"><table className="hs-table">
          <thead><tr><th>{tr("Request")}</th><th>{tr("Resident")}</th><th>{tr("Stage")}</th><th>{tr("Status")}</th><th className="ui-action-cell"><span className="ui-visually-hidden">{tr("Actions")}</span></th></tr></thead>
          <tbody>{open.slice(0, 6).map((q) => {
            const st = stagesFor(q.kind)
            const res = db.residents.find((r) => r.id === q.residentId)
            const late = late_.has(q.id)
            return (
              <tr key={q.id} className="clickable" onClick={() => onOpenRequest?.(q.id)}>
                <td><strong>{q.ref}</strong><small>{tr(q.kind)}</small></td>
                <td>{res?.name || "—"}</td>
                <td><span className="ui-mini-steps" aria-label={`${tr("Stage")} ${q.stage + 1} / ${st.length}`}>{st.map((_, k) => <i key={k} className={k < q.stage ? "done" : k === q.stage ? (late ? "late" : "current") : ""} />)}</span><small>{tr(st[q.stage]?.label || "")}</small></td>
                <td><StatusBadge status={late ? "Overdue" : q.status} /></td>
                <td className="ui-action-cell"><button type="button" className="ui-icon-round" aria-label={tr("Open")} onClick={(e) => { e.stopPropagation(); onOpenRequest?.(q.id) }}><Icon name="search" size={16} /></button></td>
              </tr>
            )
          })}</tbody>
        </table></div>
      </section>
      <section className="ui-panel">
        <header className="ui-panel-head"><h2>{tr("Housing groups")}</h2><button type="button" className="ui-link" onClick={() => onNavigate("Units")}>{tr("View all")}</button></header>
        <div className="ui-cats">{liveGroups.map((g) => { const us = db.units.filter((u) => u.group === g.id && isLive(u) && isActive(um(u))); return <button key={g.id} type="button" className="ui-cat" onClick={() => onNavigate("Units")}><span className="ui-tile green"><Icon name="building" size={18} /></span><CodeName code={g.id} x={groupNamed(g)} /><small>{us.filter((u) => u.status === "Occupied").length} / {us.length}</small></button> })}</div>
      </section>
      <article className="ops-panel">
        <span className="eyebrow">Unit lifecycle · staff units</span>
        <div className="hs-pipeline">
          {unitStatuses.map((st) => <button key={st} className={`hs-unit s-${sKey(st)}`} onClick={() => onNavigate("Units")}><strong>{db.units.filter((u) => isLive(u) && u.status === st).length}</strong><small>{st}</small></button>)}
          <button className="hs-unit use-GuestUnit" onClick={() => onNavigate("Units")}><strong>{b.other}</strong><small>Guest / office / other use</small></button>
        </div>
      </article>
      {mine.length > 0 && (
        <article className="ops-panel hx-escalations">
          <span className="eyebrow">Overdue · escalated to you</span>
          <div className="forms-list">
            {mine.map((q) => {
              const s = slaOf(db, q)!
              return (
                <button key={q.id} className="forms-row highlight" onClick={() => onOpenRequest?.(q.id)}>
                  <span className="forms-row-icon"><Icon name="alert" size={16} /></span>
                  <div><strong>{q.ref} · {q.kind} · {residentOf(db, q.residentId)?.name}</strong><small>{stagesFor(q.kind)[q.stage].label} · waiting for {currentSigners(q).join(" / ")}</small></div>
                  <b className="forms-flag">{s.label}</b>
                  <Icon name="chevron" size={15} />
                </button>
              )
            })}
          </div>
        </article>
      )}
      {overdue.length > 0 && (
        <div className="hs-alert">
          <Icon name="alert" size={17} />
          <div>
            <strong>{overdue.length} evacuation{overdue.length === 1 ? "" : "s"} past the 14-day handover limit</strong>
            <small>{overdue.map((r) => `${r.ref} · ${residentOf(db, r.residentId)?.name}`).join(" · ")} — Housing terms §10–11</small>
          </div>
          <button onClick={() => (onOpenRequest ? onOpenRequest(overdue[0].id) : onNavigate("Requests"))}>Review {overdue.length > 1 ? `(${overdue[0].ref} first)` : overdue[0].ref}</button>
        </div>
      )}
      <div className="hs-grid-2">
        <article className="ops-panel">
          <span className="eyebrow">Daily report · all hospitals</span>
          <h2>Occupancy by site, group and building</h2>
          <HierarchyOccupancy db={db} />
        </article>
        <article className="ops-panel">
          <span className="eyebrow">Workflow</span>
          <h2>Requests by stage</h2>
          <div className="hs-stages">
            {(["Accommodation", "Evacuation"] as const).map((kind) => (
              <div key={kind}>
                <h3>{kind === "Accommodation" ? "Accommodation & relocation (8.5 → 8.15)" : "Evacuation (8.3)"}</h3>
                {stagesFor(kind).map((s, i) => {
                  const list = open.filter((r) => (kind === "Evacuation" ? r.kind === "Evacuation" : r.kind !== "Evacuation") && r.stage === i)
                  const n = list.length
                  const lateN = list.filter((q) => slaOf(db, q)?.overdue).length
                  return (
                    <button key={s.key} className={n ? "has" : ""} onClick={() => onNavigate("Requests")}>
                      <span>{i + 1}</span>
                      <em>{s.label}<small>{s.roles.join(" / ")}</small></em>
                      <b>{n}{lateN ? <i className="hx-late-dot" title={`${lateN} overdue`}>{lateN}</i> : null}</b>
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
        {person && <ResidentPanel db={db} residentId={person} actor={{ role, person: accountFor(role)?.person || role }} onClose={() => setPerson(null)} />}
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
const tileNote = (db: HousingDb, u: Unit) =>
  u.use !== "Staff" ? u.use
  : u.status === "Occupied" ? residentOf(db, u.residentId)?.name.split(" ")[0]
  : u.status === "Make-ready" ? `Make-ready ${daysSince(u.makeReady?.started || u.since)}d`
  : u.status === "Vacant" || u.status === "Ready" ? `${u.status} ${daysSince(u.since)}d`
  : u.status === "Vacant – pending check-out" ? "Check-out"
  : u.status
export function UnitsView({ db, actor, onSave }: { db: HousingDb; actor: Actor; onSave: Save }) {
  const [group, setGroup] = useState(db.groups[0].id)
  const [status, setStatus] = useState("All")
  const [use, setUse] = useState("All")
  const [floor, setFloor] = useState("All")
  const [query, setQuery] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const [person, setPerson] = useState<string | null>(null)
  const me = actor.role === R_RESIDENT ? db.residents.find((r) => r.name === actor.person) : undefined
  const inGroup = db.units.filter((u) => u.group === group)
  const units = inGroup
    .filter((u) => (status === "All" || u.status === status) && (use === "All" || u.use === use) && (floor === "All" || u.floor === floor))
    .filter((u) => `${u.building} ${u.unit} ${residentOf(db, u.residentId)?.name || ""}`.toLowerCase().includes(query.toLowerCase()))
  const buildings = [...new Set(inGroup.map((u) => u.building))]
  const floors = [...new Set(inGroup.map((u) => u.floor))].sort((x, y) => floorOrder(x) - floorOrder(y))
  const g = db.groups.find((x) => x.id === group)!
  const open = db.units.find((u) => u.id === openId) || null
  if (me) return <p className="ops-muted">Your unit is on the Home screen.</p>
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
        <span className="ops-muted">{isAr() ? g.hospitalAr || g.hospital : g.hospital} · {units.length} units shown</span>
      </div>
      {buildings.map((b) => {
        const list = units.filter((u) => u.building === b)
        if (!list.length) return null
        const bFloors = [...new Set(list.map((u) => u.floor))].sort((x, y) => floorOrder(x) - floorOrder(y))
        return (
          <section key={b} className="hs-building">
            <h3>{g.code} · Building {b} <small>{list.length} units</small></h3>
            {bFloors.map((f) => (
              <div key={f} className="hs-floor">
                <span className="hs-floor-label">{f === "Ground" ? "Ground floor" : f.includes("+") ? f : `${f} floor`}</span>
                <div className="hs-unit-grid">
                  {list.filter((u) => u.floor === f).map((u) => (
                    <button key={u.id} className={`hs-unit s-${sKey(u.status)} ${u.use !== "Staff" ? `use-${sKey(u.use)}` : ""}`} onClick={() => setOpenId(u.id)} title={`${unitName(db, u.id)} · ${u.status} · ${u.use} · ${u.rooms} room(s)`}>
                      <strong>{u.unit}</strong>
                      <small>{tileNote(db, u)}</small>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </section>
        )
      })}
      <div className="hs-legend">
        {unitStatuses.map((x) => <span key={x} className={`hs-unit s-${sKey(x)}`}>{x}</span>)}
        {unitUses.filter((x) => x !== "Staff").map((x) => <span key={x} className={`hs-unit s-Vacant use-${sKey(x)}`}>{x} (use)</span>)}
      </div>
      {open && <UnitPanel db={db} unit={open} actor={actor} onSave={onSave} onClose={() => setOpenId(null)} onOpenResident={(id) => { setOpenId(null); setPerson(id) }} />}
      {person && <ResidentPanel db={db} residentId={person} actor={actor} onSave={onSave} onClose={() => setPerson(null)} />}
    </div>
  )
}

function UnitPanel({ db, unit, actor, onSave, onClose, onOpenResident }: { db: HousingDb; unit: Unit; actor: Actor; onSave: Save; onClose: () => void; onOpenResident?: (id: string) => void }) {
  const [tab, setTab] = useState<"Details" | "History" | "Inspections">("Details")
  const { error, apply } = useApply(onSave)
  const r = residentOf(db, unit.residentId)
  const name = unitName(db, unit.id)
  const full = can(actor.role, "unit.edit")
  const maint = can(actor.role, "unit.maintStatus")
  const statusOptions = !r ? (full ? MANUAL_STATUSES : maint ? (["Vacant", "Under maintenance"] as UnitStatus[]) : []) : []
  const canStatus = statusOptions.includes(unit.status)
  const history = db.movements.filter((m) => m.fromUnitId === unit.id || m.toUnitId === unit.id || m.from === name || m.to === name)
  const insps = db.inspections.filter((i) => i.unitId === unit.id)
  const holder = db.requests.find((q) => q.status === "In progress" && (q.planUnitId === unit.id || q.assignment?.unitId === unit.id))
  return (
    <Panel title={name} eyebrow="Housing unit" onClose={onClose}>
      <UITabs value={tab} onChange={setTab} items={[["Details", "Details"], ["History", "History"], ["Inspections", "Inspections", insps.length]]} />
      {tab === "Details" && (
        <>
          <dl className="hs-dl">
            <dt>Status</dt><dd><b className={`m-pill ${statusTone(unit.status)}`}>{unit.status}</b> since {day(unit.since)} ({daysSince(unit.since)} days)</dd>
            <dt>Use (type of unit)</dt><dd>{unit.use}</dd>
            <dt>Kind</dt><dd>{unitKindOf(unit) || unit.type} · {unit.type}</dd>
            <dt>Floor · rooms</dt><dd>{unit.floor} · {unit.rooms} room(s)</dd>
            <dt>Houses at most</dt><dd>{maxOccupants(unit)} person(s){unit.type === "Bed space" ? ` · bed in a ${unit.capacity}-bed apartment` : ""}</dd>
            <dt>Furnishing</dt><dd>{unit.furnished ? "Furnished" : "Unfurnished — Form 8.6 on handover"}</dd>
            {holder && <><dt>Allocated to</dt><dd>{holder.ref} · {residentOf(db, holder.residentId)?.name} · stage {holder.stage + 1}: {stagesFor(holder.kind)[holder.stage].label}</dd></>}
          </dl>
          {unit.status === "Make-ready" && unit.makeReady && <div className="fx-linked"><strong><Icon name="wrench" size={14} /> Make-ready {unit.makeReady.ref}</strong><MakeReadyFields db={db} unit={unit} actor={actor} onSave={onSave} onDone={onClose} /></div>}
          {unit.status === "Vacant – pending check-out" && <p className="ops-muted">Waiting for the check-out inspection (Make-ready &amp; Inspections) before make-ready starts.</p>}
          {r && <ResidentCard r={r} limited={actor.role === R_MAINT} />}
          {r && onOpenResident && actor.role !== R_MAINT && <button className="hs-person-more" onClick={() => onOpenResident(r.id)}>View {r.name.split(" ")[0]}'s requests &amp; history →</button>}
          {(canStatus || full) && (
            <div className="hs-form-grid">
              {canStatus && (
                <label className="hs-field">
                  Status
                  <Select value={unit.status} onChange={(e) => apply(setUnitStatus(db, actor, unit.id, e.target.value as UnitStatus))}>
                    {statusOptions.map((x) => <option key={x}>{x}</option>)}
                  </Select>
                  <small>{full ? "Reserved, make-ready, ready and occupied follow the workflow." : "Maintenance statuses only."}</small>
                </label>
              )}
              {full && !r && (
                <label className="hs-field">Use
                  <Select value={unit.use} onChange={(e) => apply(editUnit(db, actor, unit.id, { use: e.target.value as UnitUse }))}>{unitUses.map((x) => <option key={x}>{x}</option>)}</Select>
                </label>
              )}
              {full && <label className="hs-field">Floor<input defaultValue={unit.floor} onBlur={(e) => e.target.value !== unit.floor && apply(editUnit(db, actor, unit.id, { floor: e.target.value }))} /></label>}
              {full && <label className="hs-field">Number of rooms<input type="number" min={1} defaultValue={unit.rooms} onBlur={(e) => Number(e.target.value) !== unit.rooms && apply(editUnit(db, actor, unit.id, { rooms: Number(e.target.value) || 1 }))} /></label>}
            </div>
          )}
          {!canStatus && !full && <p className="ops-muted">View only for {actor.role}.</p>}
          <ErrorLine text={error} />
        </>
      )}
      {tab === "History" && (
        <>
          <h3>Movements</h3>
          {history.length ? <MovementTable db={db} rows={history} /> : <p className="ops-muted">No movements recorded for this unit.</p>}
          <h3>Changes</h3>
          <AuditTable rows={db.audit.filter((a) => a.entityId === unit.id || a.ref === name)} />
        </>
      )}
      {tab === "Inspections" && (insps.length ? insps.map((i) => <InspectionReport key={i.id} insp={i} db={db} />) : <p className="ops-muted">No check-in or check-out inspections recorded for this unit.</p>)}
    </Panel>
  )
}

function ResidentCard({ r, limited }: { r: Resident; limited?: boolean }) {
  return (
    <div className="hs-resident">
      <span>{r.name.split(" ").map((s) => s[0]).slice(0, 2).join("")}</span>
      <div>
        <strong>{r.name}</strong>
        {!limited && <small>{r.position} · {r.department} · {r.nationality}</small>}
        {!limited && <small>KFMC ID {r.kfmcId} · {r.mobile} · {r.email}</small>}
        {!limited && <small>{r.gender} · {r.marital}{r.family ? ` · family of ${r.family}` : ""} · arrived {day(r.arrival)} · {r.contract}</small>}
      </div>
    </div>
  )
}

/* ───────────── Resident master data ───────────── */
export type ResidentDraft = { name: string; kfmcId: string; gender: Resident["gender"]; marital: Resident["marital"]; nationality: string; position: string; department: string; mobile: string; email: string; contract: string; arrival: string; family: string }
export const blankResident = (): ResidentDraft => ({ name: "", kfmcId: "", gender: "Female", marital: "Single", nationality: "", position: "", department: "", mobile: "", email: "", contract: "MOH direct", arrival: new Date().toISOString().slice(0, 10), family: "" })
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
  id: `R-${crypto.randomUUID().slice(0, 8)}`, kfmcId: d.kfmcId.trim(), name: d.name.trim(), gender: d.gender, marital: d.marital, nationality: d.nationality.trim() || "—", position: d.position.trim() || "—", department: d.department.trim() || "—", mobile: d.mobile.trim(), email: d.email.trim(), contract: d.contract, arrival: d.arrival, family: d.marital === "Married" ? Number(d.family) || 2 : undefined,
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
const residentToDraft = (r: Resident): ResidentDraft => ({ name: r.name, kfmcId: r.kfmcId, gender: r.gender, marital: r.marital, nationality: r.nationality === "—" ? "" : r.nationality, position: r.position === "—" ? "" : r.position, department: r.department === "—" ? "" : r.department, mobile: r.mobile, email: r.email, contract: r.contract, arrival: r.arrival, family: r.family ? String(r.family) : "" })
function ResidentEditor({ db, resident, actor, onClose, onSave }: { db: HousingDb; resident?: Resident; actor: Actor; onClose: () => void; onSave: Save }) {
  const [d, setD] = useState<ResidentDraft>(() => (resident ? residentToDraft(resident) : blankResident()))
  const [errs, setErrs] = useState<string[]>([])
  const { error, apply } = useApply(onSave)
  const save = () => {
    const problems = residentProblems(db, d, resident?.id)
    if (problems.length) return setErrs(problems)
    const r = resident ? { ...draftToResident(d), id: resident.id, unitId: resident.unitId } : draftToResident(d)
    apply(saveResident(db, actor, r, !resident), onClose)
  }
  return (
    <Panel title={resident ? `Edit · ${resident.name}` : "New arrival"} eyebrow="Resident master data" onClose={onClose}>
      {!resident && <p className="ops-muted">Adds the person to the residents list (not housed yet). Housing is then assigned through an accommodation request (Form 8.5 → 8.15).</p>}
      <ResidentFields db={db} d={d} exceptId={resident?.id} onChange={(x) => { setD(x); setErrs([]) }} />
      {errs.length > 0 && <div className="form-error"><Icon name="alert" size={16} /> <div>{errs.map((x) => <div key={x}>{x}</div>)}</div></div>}
      <ErrorLine text={error} />
      <footer className="hs-foot"><button onClick={onClose}>Cancel</button><button className="ops-primary" disabled={!!idOwner(db, d.kfmcId, resident?.id)} onClick={save}>{resident ? "Save changes" : "Save new arrival"}</button></footer>
    </Panel>
  )
}

/* ───────────── Resident details & history ───────────── */
function ResidentLink({ r, onOpen, sub }: { r?: Resident; onOpen?: (id: string) => void; sub?: ReactNode }) {
  if (!r) return <strong>—</strong>
  return (
    <span className="hs-person">
      {onOpen ? <button className="hs-person-link" onClick={(e) => { e.stopPropagation(); onOpen(r.id) }}>{r.name}</button> : <strong>{r.name}</strong>}
      {sub && <small>{sub}</small>}
    </span>
  )
}
export function ResidentPanel({ db, residentId, actor, onClose, onEdit, onSave }: { db: HousingDb; residentId: string; actor: Actor; onClose: () => void; onEdit?: (id: string) => void; onSave?: Save }) {
  const [tab, setTab] = useState<"Overview" | "Documents" | "History">("Overview")
  const r = residentOf(db, residentId)
  if (!r) return null
  const limited = actor.role === R_MAINT
  const state = residentState(db, r)
  const unit = db.units.find((u) => u.id === r.unitId)
  const requests = db.requests.filter((q) => q.residentId === r.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const moves = db.movements.filter((m) => m.residentId === r.id)
  const waiting = db.waiting.filter((w) => w.residentId === r.id || w.empNo === r.kfmcId)
  if (limited) return <Panel title={r.name} eyebrow="Resident" onClose={onClose}><ResidentCard r={r} limited /><p>{unit ? unitName(db, unit.id) : state}</p></Panel>
  return (
    <Panel title={r.name} eyebrow={`Resident · KFMC ID ${r.kfmcId}`} onClose={onClose}>
      <div className="hs-rp-top">
        <b className={`m-pill ${state === "Housed" ? "ok" : state === "Exited" ? "bad" : "warn"}`}>{state}</b>
        {onEdit && state !== "Exited" && <button className="hs-person-more" onClick={() => onEdit(r.id)}>Edit resident</button>}
      </div>
      <ResidentCard r={r} />
      <UITabs value={tab} onChange={setTab} items={(["Overview", "Documents", "History"] as const).map((t) => [t, t] as [typeof t, string])} />
      {tab === "Overview" && (
        <>
          <div className="hs-rp-stats">
            <div><b>{requests.length}</b><small>Requests</small></div>
            <div><b>{requests.filter((q) => q.status === "In progress").length}</b><small>In progress</small></div>
            <div><b>{moves.length}</b><small>Movements</small></div>
            <div><b>{waiting.filter((w) => w.action === "Pending" || w.action === "Planned").length}</b><small>On waiting list</small></div>
          </div>
          <section className="hs-rp-section">
            <h3>Current housing</h3>
            {unit ? (
              <dl className="hs-dl">
                <dt>Unit</dt><dd>{unitName(db, unit.id)}</dd>
                <dt>Floor · rooms</dt><dd>{unit.floor} · {unit.rooms} room(s)</dd>
                <dt>Kind · use</dt><dd>{unitKindOf(unit)} · {unit.use}</dd>
                <dt>Furnishing</dt><dd>{unit.furnished ? "Furnished" : "Unfurnished"}</dd>
              </dl>
            ) : <p className="ops-muted">{state === "Exited" ? "Exited KFMC — final exit recorded in the movement log." : state === "Live-out" ? "Live-out — left housing, still employed." : "Not housed — awaiting a unit."}</p>}
          </section>
          <section className="hs-rp-section">
            <h3>Requests</h3>
            {requests.map((q) => (
              <article key={q.id} className="hs-rp-request">
                <div className="hs-rp-head"><strong>{q.kind} · {q.ref}</strong><b className={`m-pill ${statusTone(q.status)}`}>{q.status}</b></div>
                <small>Submitted {day(q.createdAt)}{q.status === "In progress" ? ` · now at stage ${q.stage + 1} of ${stagesFor(q.kind).length}: ${stagesFor(q.kind)[q.stage].label}` : ""}</small>
                <ol>{q.log.map((l, i) => <li key={i}><span>{l.label}</span><em>{l.decision}{l.note ? ` — ${l.note}` : ""}</em><small>{l.by} · {stamp(l.at)}</small></li>)}</ol>
              </article>
            ))}
            {!requests.length && <p className="ops-muted">No housing requests.</p>}
          </section>
          {waiting.length > 0 && (
            <section className="hs-rp-section">
              <h3>Waiting list</h3>
              {waiting.map((w) => <div key={w.id} className="hs-rp-line"><span><strong>{w.requestType}</strong><small>Work order {w.workOrder || "—"} · added {day(w.addedAt)}{w.unitPlan ? ` · plan ${w.unitPlan}` : ""}</small></span><span className="hs-rp-right"><b className={`m-pill ${statusTone(w.action)}`}>{w.action}</b><small>Score {w.score}</small></span></div>)}
            </section>
          )}
          <section className="hs-rp-section">
            <h3>Movement history</h3>
            {moves.length ? moves.map((m) => (
              <div key={m.id} className="hs-rp-line">
                <span><strong>{m.type}</strong><small>{m.from} → {m.to}{m.refNo ? ` · REF# ${m.refNo}` : ""}{m.workOrder ? ` · WO ${m.workOrder}` : ""}</small></span>
                <span className="hs-rp-right"><small>{day(m.date)}</small>{m.status && <StatusBadge status={regLabel(m.status)} />}<small className={`m-pill ${hrTone(hrState(m))}`}>HR: {hrState(m)}</small></span>
              </div>
            )) : <p className="ops-muted">No movements recorded.</p>}
          </section>
        </>
      )}
      {tab === "Documents" && <DocsSection db={db} residentId={r.id} actor={actor} onSave={actor.role === R_COORD ? onSave : undefined} />}
      {tab === "History" && <AuditTable rows={db.audit.filter((a) => a.entityId === r.id || requests.some((q) => q.id === a.entityId) || moves.some((m) => m.id === a.entityId))} />}
    </Panel>
  )
}

/* ───────────── Residents ───────────── */
export function ResidentsView({ db, actor, onSave }: { db: HousingDb; actor: Actor; onSave: Save }) {
  const [query, setQuery] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [scope, setScope] = useState<"all" | "Housed" | "Awaiting unit" | "Live-out" | "Exited">("all")
  const [limit, setLimit] = useState(100)
  const [editing, setEditing] = useState<string | null>(null)
  const canEdit = can(actor.role, "resident.edit")
  const limited = actor.role === R_MAINT
  const list = db.residents
    .filter((r) => scope === "all" || residentState(db, r) === scope)
    .filter((r) => `${r.name} ${r.kfmcId} ${r.position} ${r.nationality} ${r.department} ${r.email} ${r.unitId ? unitName(db, r.unitId) : ""}`.toLowerCase().includes(query.toLowerCase()))
  const housed = db.residents.filter((r) => r.unitId).length
  return (
    <div className="ops-panel hs-flush">
      <div className="forms-toolbar">
        <span className="forms-search"><Icon name="search" size={15} /><input placeholder={limited ? "Search name or unit…" : "Search name, KFMC ID, position, email…"} value={query} onChange={(e) => setQuery(e.target.value)} /></span>
        <Select value={scope} onChange={(e) => { setScope(e.target.value as "all"); setLimit(100) }} aria-label="Housing status">
          <option value="all">All residents</option>
          <option value="Housed">Housed</option>
          <option value="Awaiting unit">Awaiting unit (not housed)</option>
          <option value="Live-out">Live-out</option>
          <option value="Exited">Exited KFMC</option>
        </Select>
        <span className="ops-muted">Showing {Math.min(limit, list.length)} of {list.length} · {housed} housed = {db.units.filter((u) => isLive(u) && u.status === "Occupied").length} occupied staff units</span>
        {canEdit && <button className="ops-primary" onClick={() => setAdding(true)}>+ New arrival</button>}
      </div>
      <div className="forms-table-wrap">
        <table className="hs-table">
          <thead><tr>{limited ? <><th>Resident</th><th>Unit</th></> : <><th>Resident</th><th>KFMC ID</th><th>Position</th><th>Nationality</th><th>Status</th><th>Email</th><th>Unit</th><th>Arrival</th></>}</tr></thead>
          <tbody>
            {list.slice(0, limit).map((r) => {
              const unitCell = r.unitId ? unitName(db, r.unitId) : (() => { const st = residentState(db, r); return <b className={`m-pill ${st === "Exited" ? "bad" : "warn"}`}>{st}</b> })()
              return limited ? (
                <tr key={r.id}><td><strong>{r.name}</strong></td><td>{unitCell}</td></tr>
              ) : (
                <tr className="clickable" key={r.id} onClick={() => setOpenId(r.id)}>
                  <td><ResidentLink r={r} onOpen={setOpenId} sub={r.department} /></td>
                  <td>{r.kfmcId}</td><td>{r.position}</td><td>{r.nationality}</td>
                  <td>{r.marital}{r.family ? ` · ${r.family}` : ""}</td>
                  <td className="hs-nowrap">{r.email || "—"}</td>
                  <td>{unitCell}</td>
                  <td>{day(r.arrival)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {list.length > limit && <div className="hs-more"><button onClick={() => setLimit((n) => n + 100)}>Show {Math.min(100, list.length - limit)} more</button><button onClick={() => setLimit(list.length)}>Show all {list.length}</button></div>}
      {openId && <ResidentPanel db={db} residentId={openId} actor={actor} onSave={onSave} onClose={() => setOpenId(null)} onEdit={canEdit ? (id) => { setOpenId(null); setEditing(id) } : undefined} />}
      {editing && residentOf(db, editing) && <ResidentEditor db={db} actor={actor} resident={residentOf(db, editing)} onClose={() => { setOpenId(editing); setEditing(null) }} onSave={onSave} />}
      {adding && <ResidentEditor db={db} actor={actor} onClose={() => setAdding(false)} onSave={onSave} />}
    </div>
  )
}

/* ───────────── Movement Log (fixes #1–#4, feature E) ───────────── */
function MovementTable({ db, rows, register, actor, onSave, onOpenResident, onUnlock }: { db: HousingDb; rows: Movement[]; register?: boolean; actor?: Actor; onSave?: Save; onOpenResident?: (id: string) => void; onUnlock?: (m: Movement) => void }) {
  const editable = !!actor && can(actor.role, "movement.edit")
  const { error, apply } = useApply(onSave || (() => {}))
  return (
    <div className="forms-table-wrap">
      <ErrorLine text={error} />
      <div className="forms-table-wrap"><table className="hs-table compact">
        <thead>
          <tr>
            {register && <th>REF#</th>}
            <th>Resident</th><th>Employee no.</th><th>From</th><th>To</th><th>Type</th><th>Date</th>
            {register && <><th>P.E</th><th>Work order</th><th>Status</th><th>HR</th></>}
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => {
            const r = residentOf(db, m.residentId)
            const locked = !!m.sentToHR
            const st = hrState(m)
            return (
              <tr key={m.id}>
                {register && <td><strong>{m.refNo || "—"}</strong>{m.ref && <small>{m.ref}</small>}</td>}
                <td><ResidentLink r={r} onOpen={onOpenResident} sub={`${r?.position} · ${r?.nationality}`} /></td>
                <td>{r?.kfmcId}</td>
                <td className="hx-unitcell">{m.from}</td>
                <td className="hx-unitcell">{m.to}</td>
                <td><b className={`m-pill ${m.type === "Exit" || m.type === "Live-Out" ? "bad" : m.type === "Relocation" ? "warn" : "ok"}`}>{m.type}</b>{m.damageValue !== undefined && <small>Damage SAR {m.damageValue}</small>}</td>
                <td className="hs-nowrap">{day(m.date)}</td>
                {register && (
                  <>
                    <td>{editable && !locked ? <input className="ex-text hs-pe" defaultValue={m.pe || ""} placeholder="—" onBlur={(e) => e.target.value !== (m.pe || "") && apply(editMovement(db, actor!, m.id, { pe: e.target.value }))} /> : m.pe || "—"}</td>
                    <td>{m.workOrder || "—"}</td>
                    <td>
                      {editable && !locked ? (
                        <Select className="hs-inline-select" value={m.status || "Pending"} onChange={(e) => apply(editMovement(db, actor!, m.id, { status: e.target.value as RegisterStatus }))}>
                          {(["COMP", "Pending", "CAN", "Cannot accommodate"] as RegisterStatus[]).map((x) => <option key={x} value={x}>{tr(regLabel(x))}</option>)}
                        </Select>
                      ) : m.status ? <StatusBadge status={regLabel(m.status)} /> : "—"}
                      {locked && <small title="Locked after sending to HR">🔒 locked</small>}
                    </td>
                    <td className="hx-hr-cell">
                      <b className={`m-pill ${hrTone(st)}`}>{m.sentToHR && st === "Sent" ? `${tr("Sent")} · ${fmtDate(m.sentToHR).replace(/ \d{4}$/, "")}` : tr(st)}</b>
                      {m.hr && <small>{tr(m.hr.state)} · {fmtDate(m.hr.at)}</small>}
                      {m.hr?.state === "Queried" && <small className="hs-field-error">“{m.hr.comment}”</small>}
                      {editable && !m.sentToHR && <button className="hs-link" disabled={m.status !== "COMP"} title={m.status !== "COMP" ? "Only completed movements can be sent to HR" : "Send to the Recruitment Office"} onClick={() => apply(sendToHR(db, actor!, [m.id]))}>Send to HR</button>}
                      {editable && m.hr?.state === "Queried" && <AnswerQuery db={db} m={m} actor={actor!} onSave={onSave!} />}
                      {editable && locked && onUnlock && <button className="hs-link" onClick={() => onUnlock(m)}>Request unlock (SS Director)</button>}
                    </td>
                  </>
                )}
              </tr>
            )
          })}
          {!rows.length && <tr><td colSpan={register ? 11 : 6} className="ops-muted">No movements.</td></tr>}
        </tbody>
      </table></div>
    </div>
  )
}
export function MovementsView({ db, actor, onSave }: { db: HousingDb; actor: Actor; onSave: Save }) {
  const [type, setType] = useState("All")
  const [tab, setTab] = useTabParam(["register", "hr"] as const, "register")
  const [person, setPerson] = useState<string | null>(null)
  const [unlock, setUnlock] = useState<Movement | null>(null)
  const [reason, setReason] = useState("")
  const { error, apply } = useApply(onSave)
  const editable = can(actor.role, "movement.edit")
  const rows = db.movements.filter((m) => type === "All" || m.type === type)
  const pendingHR = db.movements.filter((m) => m.status === "COMP" && !m.sentToHR)
  const sent = db.movements.filter((m) => m.sentToHR).sort((a, b) => (b.sentToHR || "").localeCompare(a.sentToHR || ""))
  return (
    <div className="ops-panel hs-flush">
      <UITabs value={tab} onChange={setTab} items={[["register", "Arrival & relocation register"], ["hr", "Names sent to HR", sent.length]]} />
      {tab === "register" ? (
        <>
          <div className="forms-toolbar hs-mv-toolbar">
            <div className="forms-filter">{["All", "New arrival", "Live-In", "Relocation", "Live-Out", "Exit"].map((t) => <button key={t} className={type === t ? "active" : ""} onClick={() => setType(t)}>{t}</button>)}</div>
            {editable && <button className="ops-primary" disabled={!pendingHR.length} title={pendingHR.length ? "" : "Only completed movements can be sent to HR"} onClick={() => apply(sendToHR(db, actor, pendingHR.map((m) => m.id)))}>Send {pendingHR.length} completed to HR</button>}
            {!editable && <span className="ops-muted">View only — the Housing Coordinator edits status and P.E and sends to HR.</span>}
          </div>
          <ErrorLine text={error} />
          <MovementTable db={db} rows={rows} register actor={actor} onSave={onSave} onOpenResident={actor.role === R_MAINT ? undefined : setPerson} onUnlock={(m) => { setUnlock(m); setReason("") }} />
        </>
      ) : (
        <div className="forms-table-wrap">
          <table className="hs-table compact">
            <thead><tr><th>#</th><th>Name</th><th>ID #</th><th>Date of sending</th><th>Type of request</th><th>REF#</th><th>HR status</th></tr></thead>
            <tbody>
              {sent.map((m, i) => { const r = residentOf(db, m.residentId); return <tr key={m.id}><td>{i + 1}</td><td><ResidentLink r={r} onOpen={setPerson} /></td><td>{r?.kfmcId}</td><td>{day(m.sentToHR)}</td><td>{m.type}</td><td>{m.refNo}</td><td><b className={`m-pill ${hrTone(hrState(m))}`}>{hrState(m)}</b>{m.hr && <small>{m.hr.by} · {day(m.hr.at)}</small>}</td></tr> })}
              {!sent.length && <tr><td colSpan={7} className="ops-muted">No names sent to HR yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {unlock && (
        <Panel title={`Request unlock · REF# ${unlock.refNo}`} eyebrow="Movement Log · approved by the Support Services Director" onClose={() => setUnlock(null)}>
          <p className="ops-muted">Sent to HR on {day(unlock.sentToHR)}{unlock.hr ? ` · ${unlock.hr.state.toLowerCase()} by ${unlock.hr.by}` : ""}. Unlocking withdraws it from HR; send it again after correcting.</p>
          <label className="hs-field">Why does it need correcting?<textarea value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <ErrorLine text={error} />
          <footer className="hs-foot"><button onClick={() => setUnlock(null)}>Cancel</button><button className="ops-primary" onClick={() => apply(unlockMovement(db, actor, unlock.id, reason), () => setUnlock(null))}>Send to the SS Director</button></footer>
        </Panel>
      )}
      {person && <ResidentPanel db={db} residentId={person} actor={actor} onSave={onSave} onClose={() => setPerson(null)} />}
    </div>
  )
}

/* ───────────── Requests workflow ───────────── */
export function RequestsView({ db, actor, mobile, onSave, initialCreate, initialFilter, onSwitchRole }: { db: HousingDb; actor: Actor; mobile: boolean; onSave: Save; initialCreate?: RequestKind; initialFilter?: string; onSwitchRole?: (role: string) => void }) {
  const { role } = actor
  const me = db.residents.find((r) => r.name === actor.person)
  const [filter, setFilter] = useState(initialFilter === "overdue" ? "Overdue" : initialFilter === "all" || role === R_RESIDENT ? "All" : "Mine")
  const [openId, setOpenId] = useState<string | null>(() => takePendingOpen("request"))
  useEffect(() => clearPendingOpen(), [])
  const [creating, setCreating] = useState<RequestKind | null>(initialCreate || null)
  const actionable = (q: HousingRequest) => actsOn(q, role, me?.id)
  const scope = (q: HousingRequest) => (role === R_RESIDENT ? q.residentId === me?.id : role === R_MAINT ? q.kind === "Evacuation" || (q.status === "In progress" && q.stage >= 6) : true)
  const visible = db.requests
    .filter(scope)
    .filter((q) => filter === "All" || (filter === "Mine" ? actionable(q) : filter === "Overdue" ? (slaOf(db, q)?.overdue || 0) > 0 : filter === "Open" ? q.status === "In progress" : q.status !== "In progress"))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const open = db.requests.find((q) => q.id === openId)
  const canCreate = can(role, "request.create.own") || can(role, "request.create.any")
  return (
    <div>
      <div className="forms-toolbar">
        <div className="forms-filter">
          {(role === R_RESIDENT ? ["All", "Open", "Closed"] : ["Mine", "Overdue", "Open", "Closed", "All"]).map((f) => (
            <button key={f} className={filter === f ? "active" : ""} onClick={() => setFilter(f)}>
              {f === "Mine" ? `Waiting for me · ${db.requests.filter(scope).filter(actionable).length}` : f === "Overdue" ? `Overdue · ${db.requests.filter(scope).filter((q) => slaOf(db, q)?.overdue).length}` : f}
            </button>
          ))}
        </div>
        {canCreate && (
          <span className="hs-new">
            {role === R_COORD && <button className="ops-primary" onClick={() => setCreating("Accommodation")}>+ Accommodation</button>}
            <button className="ops-primary" onClick={() => setCreating("Relocation")}>+ Relocation</button>
            <button className="ops-primary" onClick={() => setCreating("Evacuation")}>+ Evacuation</button>
          </span>
        )}
      </div>
      <div className="forms-list">
        {visible.map((q) => {
          const r = residentOf(db, q.residentId)
          const stage = stagesFor(q.kind)[q.stage]
          const s = slaOf(db, q)
          return (
            <button key={q.id} className={`forms-row ${actionable(q) ? "highlight" : ""} ${s?.overdue ? "hx-overdue" : ""}`} onClick={() => setOpenId(q.id)}>
              <span className="forms-row-icon"><Icon name={q.kind === "Evacuation" ? "logout" : "building"} size={17} /></span>
              <div>
                <strong>{q.kind} · {r?.name}</strong>
                <small>{q.ref} · {q.kind === "Evacuation" ? `${q.currentUnit || unitName(db, r?.unitId)} · last working day ${day(q.lastWorkingDay)}` : `${q.currentUnit || "—"} → ${q.assignment ? unitName(db, q.assignment.unitId) : q.planUnitId ? unitName(db, q.planUnitId) : q.requiredUnit || "—"}`}</small>
                <small>{q.status === "In progress" ? `Stage ${q.stage + 1}/${stagesFor(q.kind).length}: ${stage?.label} · ${currentSigners(q).join(" / ")}` : `Closed · ${q.status}`}{q.returned && q.stage === q.returned.from - 1 && q.status === "In progress" ? " · returned for correction" : ""}</small>
              </div>
              {overdueEvacuations(db).includes(q) && <b className="forms-flag">14-day limit passed</b>}
              {s && <b className={`hx-sla ${s.overdue ? "late" : s.left <= 1 ? "soon" : ""}`}>{s.label}</b>}
              <b className={`m-pill ${statusTone(q.status)}`}>{q.status}</b>
              <Icon name="chevron" size={15} />
            </button>
          )
        })}
        {!visible.length && <div className="forms-empty"><Icon name="check" size={22} /><strong>No requests here</strong></div>}
      </div>
      {creating && <NewRequest db={db} kind={creating} actor={actor} me={me} mobile={mobile} onClose={() => setCreating(null)} onSave={onSave} onOpen={(id) => { setCreating(null); setOpenId(id) }} />}
      {open && <RequestPanel db={db} q={open} actor={actor} canAct={actionable(open)} onClose={() => setOpenId(null)} onSave={onSave} onSwitch={onSwitchRole} />}
    </div>
  )
}

export function NewRequest({ db, kind, actor, me, onClose, onSave, onOpen }: { db: HousingDb; kind: RequestKind; actor: Actor; me?: Resident; mobile: boolean; onClose: () => void; onSave: Save; onOpen: (id: string) => void }) {
  const { role } = actor
  const [residentId, setResidentId] = useState(me?.id || "")
  const [fresh, setFresh] = useState<ResidentDraft>(blankResident)
  const [reqGroup, setReqGroup] = useState(() => db.units.find((u) => u.id === me?.unitId)?.group || "")
  const [reqUnit, setReqUnit] = useState("")
  const [form, setForm] = useState<Partial<HousingRequest>>({ workingHours: "Shifts", acceptOther: true, reasons: [], otherReason: "", requiredUnit: "", lastWorkingDay: "", flightDate: "", maximo: "" })
  const [kindReq, setKindReq] = useState<UnitKind | "">("")
  const [stated, setStated] = useState({ marital: "", family: "" })
  const { error, setError, apply } = useApply(onSave)
  const resident = residentOf(db, residentId)
  const newArrival = kind === "Accommodation" && role === R_COORD && !residentId
  const openReq = resident ? openRequestOf(db, resident.id, kind) : undefined
  const busy = resident ? blockingRequest(db, resident.id, kind) : null
  function submit() {
    let rid = residentId
    let created: Resident | undefined
    if (newArrival) {
      const problems = residentProblems(db, fresh)
      if (problems.length) return setError(problems.join(" · "))
      created = draftToResident(fresh)
      rid = created.id
    }
    if (kind !== "Evacuation" && !reqGroup) return setError("Choose the required housing group (Form 8.5 · Required unit no.).")
    if (kind === "Evacuation" && (!form.lastWorkingDay || !form.maximo)) return setError("Last working day and MAXIMO number are required (Form 8.3).")
    if (kind !== "Evacuation" && !(form.reasons?.length || form.otherReason)) return setError("Give at least one reason for the request (Form 8.5).")
    if (kind !== "Evacuation" && form.reasons?.includes(otherReasons) && !form.otherReason?.trim()) return setError("Describe the other reason (Form 8.5).")
    const g = db.groups.find((x) => x.id === reqGroup)
    const draft = {
      kind, residentId: rid, ...form,
      ...(kind !== "Evacuation" ? {
        requiredGroup: reqGroup, requiredUnitId: reqUnit || undefined, requiredKind: kindReq || undefined,
        requiredUnit: reqUnit ? unitName(db, reqUnit) : `${kindReq || "Any vacant unit"} · ${g?.code} · ${g?.hospital}${form.requiredUnit ? ` · ${form.requiredUnit}` : ""}`,
        statedMarital: (stated.marital || undefined) as HousingRequest["statedMarital"], statedFamily: Number(stated.family) || undefined,
      } : {}),
    } as Parameters<typeof submitRequest>[2]
    apply(submitRequest(db, actor, draft, created), onClose)
  }
  const toggleReason = (reason: string) => setForm({ ...form, reasons: form.reasons?.includes(reason) ? form.reasons.filter((x) => x !== reason) : [...(form.reasons || []), reason] })
  return (
    <Panel title={kind === "Evacuation" ? "Evacuation Housing Unit Form" : kind === "Relocation" ? "Accommodation / Relocation Request" : "Accommodation Request"} eyebrow={kind === "Evacuation" ? "Form 8.3" : "Form 8.5"} onClose={onClose}>
      {role !== R_RESIDENT && (
        <label className="hs-field">
          Resident
          <Select value={residentId} onChange={(e) => {
            setResidentId(e.target.value)
            setError("")
            const u = db.units.find((x) => x.id === residentOf(db, e.target.value)?.unitId)
            if (u) { setReqGroup(u.group); setReqUnit("") }
          }}>
            <option value="">{kind === "Accommodation" ? "New arrival (not yet in the system)" : "Select the resident…"}</option>
            {db.residents.filter((r) => (kind === "Accommodation" ? residentState(db, r) === "Awaiting unit" || residentState(db, r) === "Live-out" : r.unitId)).sort((a, b) => a.name.localeCompare(b.name)).map((r) => {
              const b = blockingRequest(db, r.id, kind)
              return <option key={r.id} value={r.id}>{r.name} · {r.kfmcId}{r.unitId ? ` · ${unitName(db, r.unitId)}` : ""}{b ? " — has an open request" : ""}</option>
            })}
          </Select>
        </label>
      )}
      {resident && busy ? (
        // Fix #9: an open request hides the form.
        <div className="hx-dup">
          <Icon name="alert" size={18} />
          <div><strong>{resident.name} {busy}.</strong><small>A new {kind.toLowerCase()} request can't be started until it is finished or closed.</small></div>
          {openReq ? <button className="ops-primary" onClick={() => onOpen(openReq.id)}>View open request</button> : <button onClick={onClose}>Close</button>}
        </div>
      ) : (
        <>
          {newArrival && <ResidentFields db={db} d={fresh} onChange={(x) => { setFresh(x); setError("") }} />}
          {resident && <ResidentCard r={resident} />}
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
                <label className="hs-field">Required unit type
                  <Select value={kindReq} onChange={(e) => setKindReq(e.target.value as UnitKind)}><option value="">Any</option>{unitKinds.map((k) => <option key={k}>{k}</option>)}</Select>
                </label>
                <label className="hs-field">Required unit no.
                  <Select value={reqUnit} disabled={!reqGroup} onChange={(e) => setReqUnit(e.target.value)}>
                    <option value="">Any suitable unit in this group</option>
                    {db.units.filter((u) => u.group === reqGroup && (u.status === "Vacant" || u.status === "Ready") && u.use === "Staff" && u.id !== resident?.unitId && (!kindReq || unitKindOf(u) === kindReq)).map((u) => <option key={u.id} value={u.id}>{u.building} · {u.unit} · {u.floor} floor · {u.rooms} room(s) · {unitKindOf(u)}</option>)}
                  </Select>
                </label>
                <label className="hs-field">Notes on the required unit (optional)<input value={form.requiredUnit} onChange={(e) => setForm({ ...form, requiredUnit: e.target.value })} placeholder="e.g. near the hospital entrance" /></label>
                <label className="hs-field">If not available, accept another?<Select value={form.acceptOther ? "Yes" : "No"} onChange={(e) => setForm({ ...form, acceptOther: e.target.value === "Yes" })}><option>Yes</option><option>No</option></Select></label>
                {role === R_COORD && <label className="hs-field">Marital status on the request<Select value={stated.marital} onChange={(e) => setStated({ ...stated, marital: e.target.value })}><option value="">As on the resident record</option><option>Single</option><option>Married</option></Select></label>}
                {role === R_COORD && stated.marital === "Married" && <label className="hs-field">Family members (incl. resident)<input type="number" min={2} value={stated.family} onChange={(e) => setStated({ ...stated, family: e.target.value })} /></label>}
              </div>
              <fieldset className="hs-reasons">
                <legend>Reason for changing the unit</legend>
                {relocationReasons.map((reason) => <label key={reason}><input type="checkbox" checked={form.reasons?.includes(reason)} onChange={() => toggleReason(reason)} /> {reason}</label>)}
                <label><input type="checkbox" checked={form.reasons?.includes(otherReasons)} onChange={() => toggleReason(otherReasons)} /> Other reasons</label>
                {form.reasons?.includes(otherReasons) && <input placeholder="Describe the other reason (required)" value={form.otherReason} onChange={(e) => setForm({ ...form, otherReason: e.target.value })} />}
              </fieldset>
            </>
          )}
          <ErrorLine text={error} />
          <footer className="hs-foot"><button onClick={onClose}>Cancel</button><button className="ops-primary" onClick={submit}>Sign &amp; submit</button></footer>
        </>
      )}
    </Panel>
  )
}

/* Unit picker with eligibility (feature C): eligible units only, best fit first; "Show all" needs the override right. */
function UnitPicker({ db, q, r, value, onChange, actor, family }: { db: HousingDb; q: HousingRequest; r: Resident; value: string; onChange: (id: string) => void; actor: Actor; family?: number }) {
  const [showAll, setShowAll] = useState(false)
  const mayOverride = can(actor.role, "override.eligibility")
  const qx = family ? { ...q, statedFamily: family } : q
  const choices = useMemo(() => unitChoices(db, qx, r, showAll && mayOverride).slice(0, 160), [db, q.id, family, showAll, mayOverride])
  const cur = db.units.find((u) => u.id === value)
  const curIssues = cur ? eligibility(db, qx, r, cur) : []
  const byGroup = db.groups.map((g) => ({ g, list: choices.filter((c) => c.u.group === g.id) })).filter((x) => x.list.length)
  return (
    <>
      <label className="hs-field">Unit
        <Select value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Select a unit…</option>
          {cur && !choices.some((c) => c.u.id === cur.id) && <option value={cur.id}>{unitName(db, cur.id)} · {unitKindOf(cur)} · max {maxOccupants(cur)} · {cur.status}{curIssues.length ? " · ⚠ not eligible" : ""}</option>}
          {byGroup.map(({ g, list }) => (
            <optgroup key={g.id} label={`${g.code} · ${g.hospital}${g.id === q.requiredGroup ? " · requested" : ""}`}>
              {list.map(({ u, issues }) => <option key={u.id} value={u.id}>{u.building} · {u.unit} · {unitKindOf(u)} · {u.rooms} room(s) · max {maxOccupants(u)} · {u.floor} floor · {u.status}{u.furnished ? "" : " · unfurnished"}{issues.length ? " · ⚠ not eligible" : ""}</option>)}
            </optgroup>
          ))}
        </Select>
        <small>{choices.length} {showAll && mayOverride ? "free units (all)" : "eligible free units, best fit first"}</small>
      </label>
      <label className="hs-check" title={mayOverride ? "" : "Only the HPRR Dept. Chairperson can override eligibility"}>
        <input type="checkbox" disabled={!mayOverride} checked={showAll && mayOverride} onChange={(e) => setShowAll(e.target.checked)} /> Show all (override){mayOverride ? "" : " — HPRR Dept. Chairperson only"}
      </label>
    </>
  )
}
function EligibilityCheck({ db, q, r, unitId, family }: { db: HousingDb; q: HousingRequest; r: Resident; unitId?: string; family?: number }) {
  const u = db.units.find((x) => x.id === unitId)
  if (!u) return null
  const issues = eligibility(db, family ? { ...q, statedFamily: family } : q, r, u)
  const overridden = q.override?.unitId === u.id
  return issues.length ? (
    <div className={`hs-outcome ${overridden ? "warn" : "bad"}`}>
      <b className={`m-pill ${overridden ? "warn" : "bad"}`}>{overridden ? "Override" : "Blocked"}</b>
      <span>{unitName(db, u.id)}: {issues.join(" · ")}{overridden ? ` — overridden by ${q.override!.by}: “${q.override!.reason}”` : ""}</span>
    </div>
  ) : <div className="hs-outcome ok"><b className="m-pill ok">Eligible</b><span>{unitName(db, u.id)} · {unitKindOf(u)} · up to {maxOccupants(u)} people · capacity, unit kind, building and eligibility rules pass</span></div>
}
function DecisionBar({ note, setNote, onApprove, onReturn, onReject, approveLabel, approveDisabled, returnTo }: { note: string; setNote: (s: string) => void; onApprove: () => void; onReturn?: () => void; onReject?: () => void; approveLabel: string; approveDisabled?: boolean; returnTo?: string }) {
  return (
    <>
      <input className="hs-note" placeholder={onReturn || onReject ? "Comment (required to return or reject)" : "Note (optional)"} value={note} onChange={(e) => setNote(e.target.value)} />
      <footer className="hs-foot">
        {onReject && <button className="hx-danger" disabled={!note.trim()} onClick={onReject}>Reject</button>}
        {onReturn && <button disabled={!note.trim()} onClick={onReturn} title={returnTo ? `Back to: ${returnTo}` : ""}>Return for correction</button>}
        <button className="ops-primary" disabled={approveDisabled} onClick={onApprove}>{approveLabel}</button>
      </footer>
    </>
  )
}

function RequestPanel({ db, q, actor, canAct, onClose, onSave, onSwitch }: { db: HousingDb; q: HousingRequest; actor: Actor; canAct: boolean; onClose: () => void; onSave: Save; onSwitch?: (role: string) => void }) {
  const { role, person } = actor
  const stages = stagesFor(q.kind)
  const r = residentOf(db, q.residentId)!
  const p = profileFor(q, r)
  const [tab, setTab] = useState<"Workflow" | "History" | "Print">("Workflow")
  const [note, setNote] = useState("")
  const [plan, setPlan] = useState<PlanDecision | "">("")
  const [unitId, setUnitId] = useState(q.planUnitId || "")
  const [overrideReason, setOverrideReason] = useState("")
  const [assign, setAssign] = useState<AssignForm>(() => ({ reference: q.ref.replace("HR", "ACC"), workOrder: "", housingType: "Inside", processType: defaultProcess(db, q, r), unitId: q.planUnitId || "", arrivalDate: new Date().toISOString().slice(0, 10), arrivalTime: "", contractType: r.contract || "", familyMembers: p.family, girls: "", boys: "", domestic: "None", emergencyName: "", emergencyMobile: "" }))
  const target = db.units.find((u) => u.id === q.assignment?.unitId)
  const [hand, setHand] = useState(() => ({ pledge: false, received: new Date().toISOString().slice(0, 10), unf: { noFurniture: false, noAppliances: false, notes: "" }, items: target ? blankItems(target) : ([] as InspectionItem[]), meters: { electricity: "", water: "" }, keys: 2, photos: [] as Photo[] }))
  const [supName, setSupName] = useState(person)
  const [endorse, setEndorse] = useState({ exitType: (q.exitType || "Exit") as "Exit" | "Live-Out", keys: 2, endorsed: false })
  const [fix, setFix] = useState({ otherReason: q.otherReason || "", requiredUnit: q.requiredUnit || "" })
  const { error, apply } = useApply(onSave)
  const done = () => onClose()
  const s = slaOf(db, q)

  let action: ReactNode = null
  if (canAct && q.stage === 0) {
    action = (
      <>
        <h3>Returned for correction</h3>
        <div className="hs-outcome warn"><b className="m-pill warn">Returned</b><span>{q.returned?.role} ({q.returned?.by}): “{q.returned?.note}”</span></div>
        {q.kind !== "Evacuation" && (
          <div className="hs-form-grid">
            <label className="hs-field">Required unit<input value={fix.requiredUnit} onChange={(e) => setFix({ ...fix, requiredUnit: e.target.value })} /></label>
            <label className="hs-field">Reason / details<input value={fix.otherReason} onChange={(e) => setFix({ ...fix, otherReason: e.target.value })} /></label>
          </div>
        )}
        <input className="hs-note" placeholder="What was corrected (required)" value={note} onChange={(e) => setNote(e.target.value)} />
        <footer className="hs-foot"><button className="ops-primary" disabled={!note.trim()} onClick={() => apply(resubmit(db, actor, q, q.kind === "Evacuation" ? {} : { requiredUnit: fix.requiredUnit, otherReason: fix.otherReason }, note), done)}>Resubmit</button></footer>
      </>
    )
  } else if (canAct && q.kind !== "Evacuation") {
    const ret = () => apply(returnRequest(db, actor, q, note), done)
    const rej = () => apply(rejectRequest(db, actor, q, note), done)
    if (q.stage === 1) {
      const req = requiredDocs(db, q, r)
      const blocked = req.some((t) => ["Missing", "Expired"].includes(docStatus(db, r.id, t).state))
      action = (
        <>
          <h3>Supervisor recommendation</h3>
          <div className="hx-doccheck">
            <strong>Required documents</strong>
            {req.map((t) => { const st = docStatus(db, r.id, t); return <span key={t} className={`m-pill ${st.state === "Valid" ? "ok" : st.state === "Expiring" ? "warn" : "bad"}`}>{t} · {st.state === "Expiring" ? `expires in ${st.days} days` : st.state.toLowerCase()}{st.doc ? ` (${day(st.doc.expiry)})` : ""}</span> })}
            {blocked && <small className="hs-field-error">Missing or expired documents block the recommendation — return the request so the resident can upload them.</small>}
          </div>
          {p.mismatch && <div className="hs-outcome warn"><b className="m-pill warn">Mismatch</b><span>{p.mismatch}. The resident record is updated on completion.</span></div>}
          <DecisionBar note={note} setNote={setNote} approveLabel="Recommend" approveDisabled={blocked} onApprove={() => apply(approve(db, actor, q, { note }), done)} onReturn={ret} onReject={rej} returnTo={stages[0].label} />
        </>
      )
    }
    if (q.stage === 2) {
      // Fix #7: wording matches the request kind.
      const options: PlanDecision[] = q.kind === "Accommodation" ? ["Accommodate", "Not available – waiting list"] : ["Relocate", "Keep current unit", "Not available – waiting list"]
      const placing = plan === "Accommodate" || plan === "Relocate"
      action = (
        <>
          <h3>Head, Planning Unit recommendation</h3>
          <p className="ops-muted">Profile: {p.category} · {p.marital} · {p.gender} · family of {p.family}{q.requiredKind ? ` · needs a ${q.requiredKind.toLowerCase()}` : ""}</p>
          <div className="hs-choice">{options.map((c) => <button key={c} className={plan === c ? "active" : ""} onClick={() => setPlan(c)}>{c}</button>)}</div>
          {placing && <UnitPicker db={db} q={q} r={r} value={unitId} onChange={setUnitId} actor={actor} />}
          {placing && <EligibilityCheck db={db} q={q} r={r} unitId={unitId} />}
          <DecisionBar note={note} setNote={setNote} approveLabel="Sign recommendation" approveDisabled={!plan || (placing && !unitId)} onApprove={() => apply(approve(db, actor, q, { note, plan: plan as PlanDecision, unitId }), done)} onReturn={ret} onReject={rej} returnTo={stages[1].label} />
        </>
      )
    }
    if (q.stage === 3) {
      const placing = q.planDecision === "Accommodate" || q.planDecision === "Relocate"
      const chosen = db.units.find((u) => u.id === unitId)
      const issues = chosen ? eligibility(db, q, r, chosen) : []
      action = (
        <>
          <h3>Approval · {officialTitle(R_HPRR)}</h3>
          <p>Planning recommends: <strong>{q.planDecision}</strong>{q.planUnitId && ` → ${unitName(db, q.planUnitId)}`}</p>
          {placing && <UnitPicker db={db} q={q} r={r} value={unitId} onChange={setUnitId} actor={actor} />}
          {placing && <EligibilityCheck db={db} q={q} r={r} unitId={unitId} />}
          {placing && issues.length > 0 && <label className="hs-field">Override reason (logged)<input value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} placeholder="Why this unit despite the rules" /></label>}
          <DecisionBar note={note} setNote={setNote} approveLabel={issues.length ? "Request override from the SS Director" : "Approve"} approveDisabled={placing && (!unitId || (issues.length > 0 && !overrideReason.trim()))} onApprove={() => apply(approve(db, actor, q, { note, unitId, overrideReason }), done)} onReturn={ret} onReject={rej} returnTo={stages[2].label} />
        </>
      )
    }
    if (q.stage === 4) {
      const set = (k: keyof AssignForm) => (e: { target: { value: string } }) => setAssign({ ...assign, [k]: k === "familyMembers" ? Number(e.target.value) || 1 : e.target.value })
      const u = db.units.find((x) => x.id === assign.unitId)
      const blocked = !u || (eligibility(db, { ...q, statedFamily: assign.familyMembers }, r, u).length > 0 && q.override?.unitId !== u.id)
      action = (
        <>
          <h3>{q.kind === "Relocation" ? "Relocation Accommodation Form" : "Accommodation Form (8.15)"} · {officialTitle(R_COORD)}</h3>
          {p.mismatch && <div className="hs-outcome warn"><b className="m-pill warn">Mismatch</b><span>{p.mismatch} — the record is updated to the request on completion.</span></div>}
          <UnitPicker db={db} q={q} r={r} value={assign.unitId} onChange={(id) => setAssign({ ...assign, unitId: id })} actor={actor} family={assign.familyMembers} />
          <EligibilityCheck db={db} q={q} r={r} unitId={assign.unitId} family={assign.familyMembers} />
          <div className="hs-form-grid">
            <label className="hs-field">Reference no.<input value={assign.reference} onChange={set("reference")} /></label>
            <label className="hs-field">Work order (MAXIMO)<input value={assign.workOrder} onChange={set("workOrder")} /></label>
            <label className="hs-field">Housing type<Select value={assign.housingType} onChange={set("housingType")}><option>Inside</option><option>Outside</option></Select></label>
            <label className="hs-field">Process type<Select value={assign.processType} onChange={set("processType")}><option>New Arrival</option><option>Live In</option><option>Relocation</option></Select><small>Default from the resident: {defaultProcess(db, q, r)}. The Movement Log uses this value.</small></label>
            <label className="hs-field">Date of arrival / move<input type="date" value={assign.arrivalDate} onChange={set("arrivalDate")} /></label>
            <label className="hs-field">Time<input type="time" value={assign.arrivalTime} onChange={set("arrivalTime")} /></label>
            <label className="hs-field">Type of contract<input value={assign.contractType} onChange={set("contractType")} /></label>
            <label className="hs-field">Number of family members<input type="number" min={1} value={assign.familyMembers} onChange={set("familyMembers")} /><small>From the request: {p.family}</small></label>
            <label className="hs-field">Number of girls and ages<input placeholder="e.g. 2 · ages 4, 9" value={assign.girls} onChange={set("girls")} /></label>
            <label className="hs-field">Number of boys and ages<input placeholder="e.g. 1 · age 7" value={assign.boys} onChange={set("boys")} /></label>
            <label className="hs-field">Driver / house keeper<Select value={assign.domestic} onChange={set("domestic")}><option>None</option><option>Driver</option><option>House keeper</option><option>Driver &amp; house keeper</option></Select></label>
            <span />
            <label className="hs-field">Emergency contact · name<input value={assign.emergencyName} onChange={set("emergencyName")} /></label>
            <label className="hs-field">Emergency contact · mobile no.<input value={assign.emergencyMobile} onChange={set("emergencyMobile")} /></label>
          </div>
          <footer className="hs-foot"><button className="ops-primary" disabled={blocked} title={blocked ? "Choose an eligible unit" : ""} onClick={() => apply(assignUnit(db, actor, q, assign), done)}>Assign unit · send for final approval</button></footer>
        </>
      )
    }
    if (q.stage === 5)
      action = (
        <>
          <h3>Final approval · {officialTitle(R_ADMIN)}</h3>
          <p>Assignment {q.assignment?.reference} · WO {q.assignment?.workOrder} · {unitName(db, q.assignment?.unitId)} · {q.assignment?.processType} from {day(q.assignment?.arrivalDate)}{q.assignment?.arrivalTime && ` at ${q.assignment.arrivalTime}`} · family of {q.assignment?.familyMembers}</p>
          <EligibilityCheck db={db} q={q} r={r} unitId={q.assignment?.unitId} family={q.assignment?.familyMembers} />
          <p className="ops-muted">On approval, copies go to: {ccList.join(" · ")}. The Maintenance Supervisor gets the make-ready task.</p>
          <DecisionBar note={note} setNote={setNote} approveLabel="Approve & send copies" onApprove={() => apply(approve(db, actor, q, { note }), done)} onReturn={() => apply(returnRequest(db, actor, q, note), done)} onReject={() => apply(rejectRequest(db, actor, q, note), done)} returnTo={stages[4].label} />
        </>
      )
    if (q.stage === 6 && target?.makeReady) action = <><h3>Make-ready · {target.makeReady.ref}</h3><MakeReadyFields db={db} unit={target} actor={actor} onSave={onSave} onDone={done} /></>
    if (q.stage === 7 && !q.handover?.residentSign && target)
      action = (
        <>
          <h3>Housing Terms &amp; Conditions Pledge (8.10)</h3>
          <details className="hx-terms"><summary>Read all 13 terms</summary><ol className="hs-terms">{housingTerms.map((t, i) => <li key={t}>{isAr() ? housingTermsAr[i] : t}</li>)}</ol></details>
          <label className="hs-field">Date of receiving the unit<input type="date" value={hand.received} onChange={(e) => setHand({ ...hand, received: e.target.value })} /></label>
          <label className="hs-check"><input type="checkbox" checked={hand.pledge} onChange={(e) => setHand({ ...hand, pledge: e.target.checked })} /> {r.name} accepts the terms and receives unit {unitName(db, target.id)}{role === R_COORD ? " (signed on the resident's behalf)" : ""}</label>
          {!target.furnished && (
            <>
              <h3>Unfurnished Housing Unit acknowledgement (8.6)</h3>
              <label className="hs-check"><input type="checkbox" checked={hand.unf.noFurniture} onChange={(e) => setHand({ ...hand, unf: { ...hand.unf, noFurniture: e.target.checked } })} /> Received without furniture</label>
              <label className="hs-check"><input type="checkbox" checked={hand.unf.noAppliances} onChange={(e) => setHand({ ...hand, unf: { ...hand.unf, noAppliances: e.target.checked } })} /> Received without electrical appliances</label>
              <input className="hs-note" placeholder="Notes" value={hand.unf.notes} onChange={(e) => setHand({ ...hand, unf: { ...hand.unf, notes: e.target.value } })} />
              <small className="ops-muted">Resident signature and date are recorded on signing; the Housing Supervisor countersigns next.</small>
            </>
          )}
          <h3>Check-in inspection</h3>
          <p className="ops-muted">The baseline for any damage charge at check-out. Mark anything not in good condition.</p>
          <InspectionGrid items={hand.items} onChange={(items) => setHand({ ...hand, items })} />
          <MetersKeys meters={hand.meters} keys={hand.keys} onMeters={(meters) => setHand({ ...hand, meters })} onKeys={(keys) => setHand({ ...hand, keys })} />
          <PhotoInput photos={hand.photos} onChange={(photos) => setHand({ ...hand, photos })} />
          {target.status !== "Ready" && <div className="form-error"><Icon name="alert" size={16} /> {unitName(db, target.id)} is {target.status.toLowerCase()} — keys are handed over only when the unit is Ready.</div>}
          <input className="hs-note" placeholder="Reason, if the resident declines this unit" value={note} onChange={(e) => setNote(e.target.value)} />
          <footer className="hs-foot">
            <button className="hx-danger" disabled={!note.trim()} onClick={() => apply(declineUnit(db, actor, q, note), done)}>Resident declines the unit</button>
            <button className="ops-primary" disabled={target.status !== "Ready"} onClick={() => apply(residentHandover(db, actor, q, hand), done)}>Sign &amp; receive keys</button>
          </footer>
        </>
      )
    if (q.stage === 7 && q.handover?.residentSign) {
      const insp = db.inspections.find((i) => i.id === q.handover!.checkInId)
      action = (
        <>
          <h3>Housing Supervisor countersignature · 8.6 &amp; check-in</h3>
          <p>Resident signed {stamp(q.handover.residentSign.at)} · {q.handover.residentSign.by}</p>
          {insp && <InspectionReport insp={insp} db={db} />}
          {q.unfurnished && <p>8.6: {q.unfurnished.noFurniture ? "without furniture" : ""}{q.unfurnished.noFurniture && q.unfurnished.noAppliances ? " · " : ""}{q.unfurnished.noAppliances ? "without electrical appliances" : ""}{q.unfurnished.notes ? ` · “${q.unfurnished.notes}”` : ""}</p>}
          <label className="hs-field">Housing Supervisor name<input value={supName} onChange={(e) => setSupName(e.target.value)} /></label>
          <footer className="hs-foot"><button className="ops-primary" onClick={() => apply(countersignHandover(db, actor, q, supName), done)}>Countersign &amp; complete</button></footer>
        </>
      )
    }
  } else if (canAct && q.kind === "Evacuation") {
    const unit = db.units.find((u) => u.id === r.unitId)
    if (q.stage === 1 && unit) action = <><h3>Maintenance inspection (check-out vs check-in)</h3><CheckoutFields db={db} unit={unit} residentId={r.id} submitLabel="Sign inspection" onSubmit={(f) => apply(evacInspect(db, actor, q, f), done)} /></>
    if (q.stage === 2) {
      const bills = unpaidBills(db, r.id)
      action = (
        <>
          <h3>Housing clearance</h3>
          {bills.length > 0 && <div className="form-error"><Icon name="alert" size={16} /> Not cleared until utility bills are paid (8.10 §6): {bills.map((b) => `${b.month} SAR ${billTotal(b)}`).join(", ")}</div>}
          <DecisionBar note={note} setNote={setNote} approveLabel="Sign clearance" approveDisabled={bills.length > 0} onApprove={() => apply(approve(db, actor, q, { note }), done)} onReturn={() => apply(returnRequest(db, actor, q, note), done)} onReject={() => apply(rejectRequest(db, actor, q, note), done)} returnTo={stages[1].label} />
        </>
      )
    }
    if (q.stage === 3)
      action = (
        <>
          <h3>Endorsement</h3>
          <p>I confirm the information above is correct and accept responsibility for the costs determined for malfunctions and missing items{q.damageValue ? ` (SAR ${q.damageValue})` : ""}.</p>
          <div className="hs-form-grid">
            <label className="hs-field">Movement type<Select value={endorse.exitType} onChange={(e) => setEndorse({ ...endorse, exitType: e.target.value as "Exit" })}><option value="Exit">Final exit</option><option value="Live-Out">Live-out (leaves housing, stays employed)</option></Select></label>
            <label className="hs-field">Keys handed over<input type="number" min={0} value={endorse.keys} onChange={(e) => setEndorse({ ...endorse, keys: Number(e.target.value) || 0 })} /></label>
          </div>
          <label className="hs-check"><input type="checkbox" checked={endorse.endorsed} onChange={(e) => setEndorse({ ...endorse, endorsed: e.target.checked })} /> {role === R_COORD ? `Signed on behalf of ${r.name}: ` : ""}resident endorses the damage liability and hands over the keys</label>
          <footer className="hs-foot"><button className="ops-primary" disabled={!endorse.endorsed} onClick={() => apply(evacEndorse(db, actor, q, endorse), done)}>Sign &amp; complete</button></footer>
        </>
      )
  }

  const exitMove = q.kind === "Evacuation" && q.status === "Completed" ? db.movements.find((m) => m.ref === q.ref && (m.type === "Exit" || m.type === "Live-Out")) : undefined
  if (!action && exitMove?.damageValue && role === R_HPRR)
    action = (
      <>
        <h3>Damage value waiver · SAR {exitMove.damageValue}</h3>
        <p className="ops-muted">Requested by the HPRR Dept. Chairperson, decided by the Support Services Director. The HR clearance record changes only after approval.</p>
        <input className="hs-note" placeholder="Reason for the waiver (required)" value={note} onChange={(e) => setNote(e.target.value)} />
        <footer className="hs-foot"><button className="ops-primary" disabled={!note.trim()} onClick={() => apply(requestDamageWaiver(db, actor, exitMove.id, note), done)}>Request waiver from the SS Director</button></footer>
      </>
    )
  const lastLogged = Math.max(-1, ...q.log.map((l) => l.stage))
  const closedEarly = q.status !== "In progress" && q.status !== "Completed"
  const signers = currentSigners(q)
  const switchTo = signers.find((x) => accountFor(x) && (x !== R_RESIDENT || accountFor(x)?.person === r.name))
  const outcome: Record<string, string> = { "Waiting list": "Approved and added to the waiting list", Declined: q.planDecision === "Keep current unit" ? "Closed — the resident keeps the current unit" : "Declined", Rejected: "Request rejected", Completed: "Completed" }
  return (
    <Panel title={`${q.kind} request · ${r.name}`} eyebrow={`${q.ref} · ${stages[0].form}`} onClose={onClose}>
      <ResidentCard r={r} limited={role === R_MAINT} />
      <UITabs value={tab} onChange={setTab} items={(["Workflow", "History", "Print"] as const).map((t) => [t, t === "Print" ? "Print / PDF" : t] as [typeof t, string])} />
      {tab === "History" && <AuditTable rows={db.audit.filter((a) => a.entityId === q.id || a.ref === q.ref)} />}
      {tab === "Print" && <div className="hx-print-list-btns">{printDocs(db, q).map((d) => <PrintButton key={d.no} doc={d} />)}<p className="ops-muted">Bilingual layout with the KFMC header, signatures and dates, as on the paper forms. Choose “Save as PDF” in the print dialog.</p></div>}
      {tab === "Workflow" && (
        <>
          {q.status === "In progress" && (
            <div className="hx-stage-now">
              <span className="hs-tl-dot">{q.stage + 1}</span>
              <div><small>Stage {q.stage + 1} of {stages.length}</small><strong>{stages[q.stage]?.label}</strong><small>{canAct ? "Your action" : `Waiting for ${signers.join(" or ")}`}</small></div>
              {s && <b className={`hx-sla ${s.overdue ? "late" : s.left <= 1 ? "soon" : ""}`}>{s.label}</b>}
            </div>
          )}
          {action && <div className="hs-action hx-action-first">{action}</div>}
          <dl className="hs-dl">
            {q.kind === "Evacuation" ? (
              <>
                <dt>Unit</dt><dd>{q.currentUnit || unitName(db, r.unitId)}</dd>
                <dt>Last working day</dt><dd>{day(q.lastWorkingDay)} · handover due {day(q.lastWorkingDay ? new Date(new Date(q.lastWorkingDay).getTime() + 14 * 86400000).toISOString() : undefined)}</dd>
                <dt>Departure flight</dt><dd>{day(q.flightDate)}</dd>
                <dt>MAXIMO no.</dt><dd>{q.maximo}</dd>
                {q.maintenance && <><dt>Maintenance</dt><dd>{q.maintenance.join(" · ") || "None"}</dd></>}
                {q.missing && <><dt>Missing</dt><dd>{q.missing.join(" · ") || "None"}</dd></>}
                {q.damageValue !== undefined && <><dt>Damage value</dt><dd>SAR {q.damageValue}</dd></>}
              </>
            ) : (
              <>
                <dt>Working hours</dt><dd>{q.workingHours || "—"}</dd>
                <dt>Current unit</dt><dd>{q.currentUnit}</dd>
                <dt>Required unit</dt><dd>{q.requiredUnit || "—"} · {q.acceptOther ? "accepts alternative" : "no alternative"}</dd>
                <dt>Reasons</dt><dd>{[...(q.reasons || []).filter((x) => x !== otherReasons), q.otherReason && `Other: ${q.otherReason}`].filter(Boolean).join(" · ") || "—"}</dd>
                <dt>Profile</dt><dd>{p.category} · {p.marital} · family of {p.family}{p.mismatch ? <b className="m-pill warn hx-inline-pill">record differs</b> : null}</dd>
                {q.planUnitId && <><dt>Planned unit</dt><dd>{unitName(db, q.planUnitId)}{q.override ? ` · override by ${q.override.by}` : ""}</dd></>}
                {q.assignment && <><dt>Assignment</dt><dd>{q.assignment.reference} · WO {q.assignment.workOrder} · {q.assignment.housingType} · {q.assignment.processType} · {day(q.assignment.arrivalDate)}{q.assignment.arrivalTime && ` ${q.assignment.arrivalTime}`} · family of {q.assignment.familyMembers}</dd></>}
                {q.adminApproval && <><dt>Approved by</dt><dd>{q.adminApproval.by} · {stamp(q.adminApproval.at)} · cc: {q.adminApproval.cc.join(", ")}</dd></>}
                {q.receivedDate && q.status === "Completed" && <><dt>Date of receiving unit</dt><dd>{day(q.receivedDate)}</dd></>}
              </>
            )}
          </dl>
          {q.status !== "In progress" && (
            <div className={`hs-outcome ${statusTone(q.status)}`}>
              <b className={`m-pill ${statusTone(q.status)}`}>{q.status}</b>
              <span>{outcome[q.status] || q.status}{closedEarly && lastLogged + 1 < stages.length ? ` after stage ${lastLogged + 1} of ${stages.length}` : ""}.</span>
            </div>
          )}
          <details className="hx-history" open={!action}>
            <summary>History · {stages.length} stages</summary>
            <ol className="hs-timeline">
              {stages.map((st, i) => {
                const entry = [...q.log].reverse().find((l) => l.stage === i)
                const current = q.status === "In progress" && q.stage === i
                const skipped = !current && closedEarly && i > lastLogged
                const state = current ? "current" : entry && i <= (q.status === "In progress" ? q.stage : 99) ? "done" : skipped ? "skipped" : "todo"
                return (
                  <li key={st.key} className={state}>
                    <span className="hs-tl-dot">{state === "done" ? <Icon name="check" size={13} /> : i + 1}</span>
                    <div className="hs-tl-body">
                      <div className="hs-tl-head">
                        <strong>{st.label}</strong>
                        <em className={`hs-tl-chip ${state}`}>{state === "done" ? "Done" : state === "current" ? "Waiting" : state === "skipped" ? "Not needed" : "Upcoming"}</em>
                        {current && s && <b className={`hx-sla ${s.overdue ? "late" : s.left <= 1 ? "soon" : ""}`}>{s.label}</b>}
                      </div>
                      <div className="hs-tl-meta"><span><b>Signer</b> {st.roles.join(" or ")}</span><span><b>Form</b> {st.form}</span></div>
                      {entry && <div className="hs-tl-result"><span className="hs-tl-decision">{entry.decision}</span>{entry.note && <q>{entry.note}</q>}<small>{entry.by} · {stamp(entry.at)}</small></div>}
                      {current && !canAct && (
                        <div className="hs-tl-result waiting">
                          <small>Waiting for {signers.join(" or ")}.</small>
                          {onSwitch && switchTo && role !== switchTo && <button className="forms-switch" onClick={() => onSwitch(switchTo)}>Switch to {switchTo} &amp; act <Icon name="arrow" size={13} /></button>}
                        </div>
                      )}
                      {current && canAct && <div className="hs-tl-result waiting"><small>Your action — see below.</small></div>}
                      {skipped && <div className="hs-tl-result"><small>Not reached — the request closed before this stage.</small></div>}
                    </div>
                  </li>
                )
              })}
            </ol>
          </details>
          <ErrorLine text={error} />
        </>
      )}
    </Panel>
  )
}

/* ───────────── Waiting list ───────────── */
export function WaitingListView({ db, actor, onSave, onOpenRequest }: { db: HousingDb; actor: Actor; onSave: Save; onOpenRequest: (id: string) => void }) {
  const [tab, setTab] = useState<"open" | "planned" | "done" | "rejected">("open")
  const [plan, setPlan] = useState<WaitingEntry | null>(null)
  const [unitId, setUnitId] = useState("")
  const [reject, setReject] = useState<WaitingEntry | null>(null)
  const [note, setNote] = useState("")
  const [person, setPerson] = useState<string | null>(null)
  const { error, apply } = useApply(onSave)
  const canPlan = can(actor.role, "waiting.plan")
  const rows = db.waiting.filter((w) => (tab === "open" ? w.action === "Pending" : tab === "planned" ? w.action === "Planned" : tab === "done" ? w.action === "Done" : w.action === "Rejected by resident")).sort((a, b) => b.score - a.score)
  const planR = plan ? residentOf(db, plan.residentId) : undefined
  const planQ: HousingRequest | undefined = plan && planR ? db.requests.find((q) => q.id === plan.requestId) || ({ id: `wl-${plan.id}`, ref: plan.workOrder, kind: planR.unitId ? "Relocation" : "Accommodation", residentId: planR.id, requiredUnit: plan.requestType, status: "In progress", stage: 2, log: [], createdAt: plan.addedAt, createdBy: "" } as HousingRequest) : undefined
  return (
    <div className="ops-panel hs-flush">
      <div className="forms-filter">
        {([["open", "Waiting (MAXIMO)"], ["planned", "Done plan"], ["done", "Done list"], ["rejected", "Reject plan"]] as const).map(([k, l]) => <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>{l} · {db.waiting.filter((w) => (k === "open" ? w.action === "Pending" : k === "planned" ? w.action === "Planned" : k === "done" ? w.action === "Done" : w.action === "Rejected by resident")).length}</button>)}
      </div>
      {!canPlan && <p className="ops-muted hx-pad">View only — the Planning Unit Head plans units.</p>}
      <ErrorLine text={error} />
      <div className="forms-table-wrap">
        <table className="hs-table hs-waiting-table">
          <thead><tr><th>#</th><th>Work order</th><th>Name</th><th>Current unit</th><th>Date of hire</th><th>Employee #</th><th>Type of request</th><th>Action taken</th><th>Score</th><th>Unit plan</th><th>Actions</th></tr></thead>
          <tbody>
            {rows.map((w, i) => {
              const q = db.requests.find((x) => x.id === w.requestId)
              return (
                <tr key={w.id}>
                  <td>{i + 1}</td>
                  <td>{w.workOrder || "—"}</td>
                  <td className="hs-nowrap"><ResidentLink r={residentOf(db, w.residentId)} onOpen={setPerson} sub={w.requestRef} /></td>
                  <td className="hs-nowrap">{w.currentUnit}</td>
                  <td className="hs-nowrap">{day(w.hireDate)}</td>
                  <td>{w.empNo}</td>
                  <td>{w.requestType}</td>
                  <td><b className={`m-pill ${statusTone(w.action)}`}>{w.action}</b><small>{daysSince(w.addedAt)} days on list</small></td>
                  <td><b title="How the score is calculated is Pending KFMC confirmation">{w.score}</b><PendingBadge what="How the score is calculated" /></td>
                  <td className="hs-nowrap">{w.unitPlan || "—"}</td>
                  <td className="hs-row-actions">
                    {canPlan && w.action === "Pending" && <button onClick={() => { setPlan(w); setUnitId("") }}>Plan unit</button>}
                    {w.action === "Planned" && q && <button onClick={() => onOpenRequest(q.id)}>{q.ref} · stage {q.stage + 1}</button>}
                    {canPlan && w.action === "Planned" && <button onClick={() => { setReject(w); setNote("") }}>Rejected by resident</button>}
                    {w.action === "Planned" && <small className="ops-muted">Done when the unit is handed over</small>}
                  </td>
                </tr>
              )
            })}
            {!rows.length && <tr><td colSpan={11} className="ops-muted">No entries.</td></tr>}
          </tbody>
        </table>
      </div>
      {plan && planR && planQ && (
        <Panel title={`Plan unit · ${plan.name}`} eyebrow="Waiting list · creates the assignment step" onClose={() => setPlan(null)}>
          <p>{plan.requestType} · score {plan.score} · currently {plan.currentUnit}</p>
          <UnitPicker db={db} q={planQ} r={planR} value={unitId} onChange={setUnitId} actor={actor} />
          <EligibilityCheck db={db} q={planQ} r={planR} unitId={unitId} />
          <p className="ops-muted">Planning reserves the unit and sends {planQ.kind === "Relocation" ? "a relocation" : "an accommodation"} to the Housing Coordinator for the {planQ.kind === "Relocation" ? "Relocation Accommodation Form" : "Form 8.15"}; it then goes through final approval, make-ready and handover. The entry moves to the Done list on handover.</p>
          <ErrorLine text={error} />
          <footer className="hs-foot"><button className="ops-primary" disabled={!unitId} onClick={() => apply(planWaiting(db, actor, plan.id, unitId), () => setPlan(null))}>Plan &amp; reserve</button></footer>
        </Panel>
      )}
      {reject && (
        <Panel title={`Plan rejected · ${reject.name}`} eyebrow="Waiting list · Reject plan" onClose={() => setReject(null)}>
          <label className="hs-field">Resident's reason<textarea value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <ErrorLine text={error} />
          <footer className="hs-foot"><button onClick={() => setReject(null)}>Cancel</button><button className="ops-primary" onClick={() => apply(rejectPlan(db, actor, reject.id, note), () => setReject(null))}>Record rejection</button></footer>
        </Panel>
      )}
      {person && <ResidentPanel db={db} residentId={person} actor={actor} onClose={() => setPerson(null)} />}
    </div>
  )
}

/* ───────────── Daily report (Masterlist + Movement, as the hospitals send it) ───────────── */
export function DailyReportView({ db, actor, onSave }: { db: HousingDb; actor?: Actor; onSave?: Save }) {
  const [importResult, setImportResult] = useState<string[] | null>(null)
  const tree = hierarchy(db)
  const [group, setGroup] = useState(() => tree[0]?.groups[0]?.group.id || db.groups[0].id)
  const [show, setShow] = useState(60)
  const canExport = !actor || can(actor.role, "report.export")
  const canImport = !!actor && !!onSave && can(actor.role, "report.import")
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
      next.movements.unshift({ id: crypto.randomUUID(), residentId: resident.id, from: f, to: t, type, date: d, refNo: String(next.movements.filter((m) => m.refNo && m.date.startsWith(String(new Date().getFullYear()))).length + 1).padStart(3, "0"), workOrder: "", pe: "", status: "COMP" })
      added++
    }
    next = { ...next, movements: next.movements.sort((a, b) => b.date.localeCompare(a.date)), audit: [{ id: crypto.randomUUID(), at: new Date().toISOString(), by: actor!.person, role: actor!.role, entity: "movement", entityId: "import", ref: file.name, action: `${added} movements imported from the daily report` }, ...next.audit] }
    onSave?.(next, `${added} movement${added === 1 ? "" : "s"} imported from ${file.name}`)
    setImportResult([`Imported ${added} movement${added === 1 ? "" : "s"} from "${sheetName}"${dupes ? ` · ${dupes} already in the log` : ""}.`, ...[...unmapped].map(([k, n]) => `Skipped ${n} row${n === 1 ? "" : "s"} with unrecognised type "${k}" — add a mapping or correct the sheet.`)])
  }
  const g = db.groups.find((x) => x.id === group) || db.groups[0]
  const site = M(db).sites.find((x) => x.id === gm(g).siteId)
  // Active units only, in hierarchy order: building code → floor → unit code.
  const bOrder = (u: Unit) => buildingOfUnit(db, u)?.code || u.building
  const units = db.units.filter((u) => u.group === g.id && isActive(um(u))).sort((a, z) => bOrder(a).localeCompare(bOrder(z), "en", { numeric: true }) || (floorOfUnit(db, a)?.number ?? 0) - (floorOfUnit(db, z)?.number ?? 0) || (um(a).code || a.unit).localeCompare(um(z).code || z.unit, "en", { numeric: true }))
  const ids = new Set(units.map((u) => u.id))
  const names = new Set(units.map((u) => unitName(db, u.id)))
  const moves = db.movements.filter((m) => ids.has(m.fromUnitId || "") || ids.has(m.toUnitId || "") || names.has(m.from) || names.has(m.to))
  const b = unitBuckets(units)
  async function exportXlsx() {
    const XLSX = await import("xlsx")
    // Same columns as the hospitals' Masterlist; the lifecycle status is added as the last column.
    const master = [
      // Group and building are the hierarchy codes; site, building name and unit code follow at the end.
      ["Group", "Blding No.", "Unit No.", "Unit capacity", "اسم المستشفى", "الدور · Floor", "عدد الغرف · Rooms", "Unit status", "Types of Unit", "Resident Name", "Employee No.", "Position", "Nationality", "Arrival Date", "Email Address", "Mobile No.", "Department", "Lifecycle status", "Site code", "Building name", "Unit code"],
      ...units.map((u) => {
        const r = residentOf(db, u.residentId)
        const bl = buildingOfUnit(db, u)
        return [g.id, bl?.code || u.building, u.unit, u.capacity, site?.name_ar || g.hospitalAr, u.floor, u.rooms, u.status === "Occupied" ? "OCCUPIED" : "VACANT", u.use, r?.name || "", r?.kfmcId || "", r?.position || "", r?.nationality || "", r?.arrival || "", r?.email || "", r?.mobile || "", r?.department || "", u.status, site?.code || "", bl?.name_en || "", um(u).code || ""]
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
        <Select value={g.id} onChange={(e) => { setGroup(e.target.value); setShow(60) }} aria-label="Housing group">
          {tree.map(({ site: s, groups }) => <optgroup key={s.id} label={`${s.code} · ${nm(s)}`}>{groups.map(({ group: x }) => <option key={x.id} value={x.id}>{x.id} · {nm(groupNamed(x))}</option>)}</optgroup>)}
        </Select>
        {canExport && <button className="ops-primary" onClick={exportXlsx}><Icon name="report" size={15} /> Export daily report (.xlsx)</button>}
        {canImport && (
          <label className="forms-addrow-btn hs-import">
            <Icon name="plus" size={14} /> Import movements from a daily report
            <input type="file" accept=".xlsx,.xls" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importXlsx(f); e.target.value = "" }} />
          </label>
        )}
        {!canExport && <span className="ops-muted">View only — the Housing Coordinator and the Planning Unit Head export and import.</span>}
      </div>
      <h2 className="hr4-dr-title">{tr("Daily report")} · {site ? <CodeName code={site.code} x={site} /> : null} › <CodeName code={g.id} x={groupNamed(g)} /></h2>
      {importResult && <div className="hs-import-result">{importResult.map((x) => <p key={x}>{x}</p>)}</div>}
      <p className="ops-muted">{tr("Same layout as the hospitals' files: a Masterlist sheet (every unit with its status and resident) and a Movement sheet. Counts come from the same records as the Dashboard.")} {`${b.total} units = ${b.occupied} occupied + ${b.vacant} vacant + ${b.reserved} reserved + ${b.maintenance} maintenance + ${b.other} other use`}</p>
      <div className="hs-chips">{unitStatuses.map((s) => [s, units.filter((u) => u.status === s).length] as const).filter(([, n]) => n).map(([s, n]) => <span key={s} className={`m-pill ${statusTone(s)}`}>{s} · {n}</span>)}</div>
      <h3>{tr("By building")}</h3>
      <BuildingSummary db={db} groupId={g.id} />
      <h3>Masterlist ({units.length})</h3>
      <div className="forms-table-wrap">
        <table className="hs-table compact">
          <thead><tr><th>Building</th><th>Unit</th><th>Floor</th><th>Rooms</th><th>Unit status</th><th>Lifecycle</th><th>Type of unit</th><th>Resident</th><th>Employee no.</th></tr></thead>
          <tbody>{units.slice(0, show).map((u) => { const r = residentOf(db, u.residentId); const bl = buildingOfUnit(db, u); const fl = floorOfUnit(db, u); return <tr key={u.id}><td>{bl ? <CodeName code={bl.code} x={bl} /> : u.building}</td><td><strong>{um(u).code || u.unit}</strong><small><NameText x={unitNamed(u)} /></small></td><td>{fl ? <NameText x={fl} /> : u.floor}</td><td>{u.rooms}</td><td>{u.status === "Occupied" ? "OCCUPIED" : "VACANT"}</td><td><b className={`m-pill ${statusTone(u.status)}`}>{u.status}</b></td><td>{u.use}</td><td>{r?.name || ""}</td><td>{r?.kfmcId || ""}</td></tr> })}</tbody>
        </table>
      </div>
      {units.length > show && <div className="hs-more"><button onClick={() => setShow(units.length)}>Show all {units.length}</button></div>}
      <h3>Movement ({moves.length})</h3>
      <MovementTable db={db} rows={moves} />
    </div>
  )
}

/* ───────────── Resident mobile home (feature F) ───────────── */
export function ResidentHome({ db, actor, onNavigate, onCreate, onOpenRequest }: { db: HousingDb; actor: Actor; onNavigate: (m: string) => void; onCreate: (kind: RequestKind) => void; onOpenRequest: (id: string) => void }) {
  const me = db.residents.find((r) => r.name === actor.person)
  if (!me) return <p className="ops-muted">Resident profile not found.</p>
  const unit = db.units.find((u) => u.id === me.unitId)
  const mine = db.requests.filter((q) => q.residentId === me.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const checkIn = unit ? baselineFor(db, unit.id, me.id) : undefined
  const evac = mine.find((q) => q.kind === "Evacuation")
  const exitMove = db.movements.find((m) => m.residentId === me.id && (m.type === "Exit" || m.type === "Live-Out"))
  const docs = ["Iqama", "Family card", "Marriage certificate"].map((t) => ({ t, s: docStatus(db, me.id, t as "Iqama") })).filter((x) => x.s.state === "Expiring" || x.s.state === "Expired" || (x.t === "Iqama" && x.s.state === "Missing"))
  const fixed = db.maintenance.filter((m) => m.residentId === me.id && m.status === "Fixed")
  const openMaint = db.maintenance.filter((m) => m.residentId === me.id && m.status !== "Closed")
  return (
    <div className="hs-resident-home">
      <article className="ops-panel">
        <span className="eyebrow">My unit</span>
        <h2>{unit ? unitName(db, unit.id) : residentState(db, me)}</h2>
        {unit && <small className="ops-muted">{unitKindOf(unit)} · {unit.floor} floor · {unit.rooms} room(s) · {unit.furnished ? "furnished" : "unfurnished"} · since {day(me.arrival)}</small>}
        {checkIn ? <InspectionReport insp={checkIn} db={db} /> : unit && <p className="ops-muted">No check-in inspection on record for your unit.</p>}
        <details className="hx-terms"><summary>House rules · Housing Terms &amp; Conditions (8.10)</summary><ol className="hs-terms">{housingTerms.map((t, i) => <li key={t}>{isAr() ? housingTermsAr[i] : t}</li>)}</ol></details>
      </article>
      {(docs.length > 0 || fixed.length > 0) && (
        <article className="ops-panel hx-reminders">
          {docs.map((d) => <button key={d.t} className="hs-alert" onClick={() => onNavigate("Documents")}><Icon name="alert" size={16} /><div><strong>{d.t} {d.s.state === "Expiring" ? `expires in ${d.s.days} days` : d.s.state.toLowerCase()}</strong><small>Upload the renewed copy</small></div></button>)}
          {fixed.map((m) => <button key={m.id} className="hs-alert ok" onClick={() => onNavigate("Maintenance")}><Icon name="check" size={16} /><div><strong>{m.ref} · {m.category} fixed</strong><small>Confirm and rate the work</small></div></button>)}
        </article>
      )}
      <div className="hs-quick">
        {me.unitId && <button onClick={() => onCreate("Relocation")}><Icon name="building" size={18} /> Request relocation</button>}
        {me.unitId && <button onClick={() => onCreate("Evacuation")}><Icon name="logout" size={18} /> Evacuate my unit</button>}
        {me.unitId && <button onClick={() => onNavigate("Maintenance")}><Icon name="wrench" size={18} /> Report a problem{openMaint.length ? ` · ${openMaint.length} open` : ""}</button>}
        <button onClick={() => onNavigate("Documents")}><Icon name="clipboard" size={18} /> My documents</button>
      </div>
      <article className="ops-panel">
        <span className="eyebrow">My requests</span>
        {mine.map((q) => {
          const st = stagesFor(q.kind)
          const s = slaOf(db, q)
          return (
            <button key={q.id} className="hx-track" onClick={() => onOpenRequest(q.id)}>
              <strong>{q.ref} · {q.kind}</strong>
              <span className="hx-steps">{st.map((x, i) => <i key={x.key} className={q.status === "Completed" || i < q.stage ? "on" : i === q.stage && q.status === "In progress" ? "now" : ""} title={x.label} />)}</span>
              <small>{q.status === "In progress" ? `Stage ${q.stage + 1}/${st.length}: ${st[q.stage].label}${s ? ` · ${s.label}` : ""}` : q.status}</small>
            </button>
          )
        })}
        {!mine.length && <p className="ops-muted">No requests yet.</p>}
      </article>
      {(evac || exitMove) && (
        <article className="ops-panel">
          <span className="eyebrow">Clearance</span>
          {evac && <p><strong>{evac.ref}</strong> · {evac.status === "In progress" ? stagesFor("Evacuation")[evac.stage].label : evac.status}</p>}
          {evac?.damageValue !== undefined && <p>Inspection: {[...(evac.maintenance || []), ...(evac.missing || [])].join(" · ") || "no charges"} · damage value <b>SAR {evac.damageValue}</b></p>}
          {unpaidBills(db, me.id).length > 0 && <p className="hs-field-error">Unpaid utility bills: {unpaidBills(db, me.id).map((b) => `${b.month} SAR ${billTotal(b)}`).join(", ")} — clearance waits for payment.</p>}
          {exitMove && <p>HR clearance: {exitMove.clearance || "—"} · <b className={`m-pill ${hrTone(hrState(exitMove))}`}>{hrState(exitMove)}</b></p>}
        </article>
      )}
    </div>
  )
}

/* ───────────── Notifications ───────────── */
export function NoticesView({ db, actor, onSave }: { db: HousingDb; actor: Actor; onSave: Save }) {
  const me = db.residents.find((r) => r.name === actor.person)
  const mine = noticeAudience(actor.role, me?.id)
  const list = db.notices.filter(mine)
  const byTo = [...new Set(list.map((n) => n.to))]
  return (
    <div className="ops-panel">
      <div className="forms-toolbar">
        <span className="ops-muted">{list.filter((n) => !n.read).length} unread{actor.role === R_RESIDENT ? "" : ` · copies go to ${ccList.join(", ")} when the Housing Admin. Chairperson approves an assignment`}</span>
        {list.some((n) => !n.read) && <button className="ops-primary" onClick={() => onSave({ ...db, notices: db.notices.map((n) => (mine(n) ? { ...n, read: true } : n)) }, "Notifications marked as read")}>Mark all read</button>}
      </div>
      {byTo.map((to) => (
        <section key={to} className="hs-notice-group">
          <h3>{to}</h3>
          {list.filter((n) => n.to === to).map((n) => <div key={n.id} className={`hs-notice ${n.read ? "" : "unread"}`}><span>{n.text}</span><small>{n.ref} · {stamp(n.at)}</small></div>)}
        </section>
      ))}
      {!list.length && <p className="ops-muted">No notifications yet.</p>}
    </div>
  )
}
export const unreadFor = (db: HousingDb, role: string, person: string) => {
  const me = db.residents.find((r) => r.name === person)
  return db.notices.filter(noticeAudience(role, me?.id)).filter((n) => !n.read).length
}

/* ───────────── Utilities ───────────── */
const lastMonth = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7) }
const sarFmt = (n: number) => `SAR ${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
function downloadCsv(name: string, rows: (string | number)[][]) {
  const csv = rows.map((r) => r.map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(",")).join("\n")
  const a = document.createElement("a")
  a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }))
  a.download = name
  a.click()
  // Revoke after the download has started (revoking at once can cancel it).
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export function UtilitiesView({ db, actor, onSave }: { db: HousingDb; actor: Actor; onSave: Save }) {
  const [filter, setFilter] = useState<"unpaid" | "all">("unpaid")
  const [month, setMonth] = useState("")
  const [type, setType] = useState("")
  const [panel, setPanel] = useState<"" | "add" | "import" | "types">("")
  const [problems, setProblems] = useState<string[]>([])
  const { error, setError, apply } = useApply(onSave)
  const types = utilityTypes(db)
  const label = (k: string) => types.find((t) => t.key === k)?.label || k
  const editable = can(actor.role, "bills.edit")
  const months = [...new Set(db.bills.map((b) => b.month))].sort().reverse()
  const bills = db.bills
    .filter((b) => (filter === "all" || !b.paid) && (!month || b.month === month) && (!type || b.lines.some((l) => l.type === type && l.amount > 0)))
    .sort((a, b) => b.month.localeCompare(a.month))
  const unpaid = db.bills.filter((b) => !b.paid)
  // Columns: every active type plus any inactive type that still has charges in view.
  const cols = types.filter((t) => t.active || bills.some((b) => b.lines.some((l) => l.type === t.key)))
  const template = () => {
    const m = month || lastMonth()
    const active = types.filter((t) => t.active)
    const occupied = db.units.filter((u) => db.residents.some((r) => r.unitId === u.id))
    downloadCsv(`utilities-${m}.csv`, [["month", "unit", "type", "consumption", "amount", "due"], ...occupied.flatMap((u) => active.map((t) => [m, unitName(db, u.id), t.label, "", "", defaultDue(m)]))])
  }
  const exportBills = () => downloadCsv(`utility-bills${month ? `-${month}` : ""}.csv`, [["month", "unit", "resident", "kfmc id", ...cols.flatMap((t) => [`${t.label} (${t.unit})`, `${t.label} SAR`]), "total SAR", "due", "status"], ...bills.map((b) => { const r = residentOf(db, b.residentId); return [b.month, unitName(db, b.unitId), r?.name || "", r?.kfmcId || "", ...cols.flatMap((t) => { const l = b.lines.find((x) => x.type === t.key); return [l?.reading ?? "", l?.amount ?? ""] }), billTotal(b), b.due || defaultDue(b.month), b.paid ? `Paid · ${b.paid.by}` : "Unpaid"] })])
  const toggle = (p: typeof panel) => { setPanel(panel === p ? "" : p); setProblems([]); setError("") }
  return (
    <div>
      {panel === "add" && <BillForm db={db} types={types.filter((t) => t.active)} onCancel={() => setPanel("")} onSubmit={(f) => apply(saveBill(db, actor, f), () => setPanel(""))} />}
      {panel === "import" && (
        <div className="ops-panel ut-card">
          <div className="ut-card-head">
            <div><h2>Import utility charges</h2><p className="ops-muted">One row per unit, month and utility: <code>month, unit, type, consumption, amount, due</code>. Leave <code>amount</code> blank to price it from consumption × rate. Units are written as the app shows them, e.g. {unitName(db, db.units.find((u) => u.residentId)?.id)}.</p></div>
            <button className="ut-x" aria-label="Close" onClick={() => setPanel("")}>×</button>
          </div>
          <div className="ut-actions">
            <button onClick={template}><Icon name="report" size={15} /> Download template · {month || lastMonth()}</button>
            <label className="ops-primary ut-file"><Icon name="inbox" size={15} /> Choose CSV file<input type="file" accept=".csv,text/csv" onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ""
              if (!file) return
              const out = importBills(db, actor, await file.text())
              setProblems(out.problems)
              apply(out)
            }} /></label>
          </div>
          {problems.length > 0 && <div className="ut-problems"><strong>{problems.length} row(s) skipped</strong><ul>{problems.slice(0, 30).map((p) => <li key={p}>{p}</li>)}</ul>{problems.length > 30 && <small>… and {problems.length - 30} more</small>}</div>}
        </div>
      )}
      {panel === "types" && <UtilityTypesPanel db={db} actor={actor} apply={apply} onClose={() => setPanel("")} />}
      <div className="ops-panel hs-flush">
      <div className="forms-toolbar">
        <div className="forms-filter">
          <button className={filter === "unpaid" ? "active" : ""} onClick={() => setFilter("unpaid")}>Unpaid · {unpaid.length}</button>
          <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>All bills · {db.bills.length}</button>
        </div>
        <Select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month"><option value="">All months</option>{months.map((m) => <option key={m}>{m}</option>)}</Select>
        <Select value={type} onChange={(e) => setType(e.target.value)} aria-label="Utility type"><option value="">All utilities</option>{types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</Select>
        <div className="hs-new">
          <button onClick={() => toggle("types")} className={panel === "types" ? "active" : ""}>Utility types · {types.filter((t) => t.active).length}</button>
          <button onClick={exportBills}><Icon name="report" size={15} /> Export</button>
          {editable && <button onClick={() => toggle("import")} className={panel === "import" ? "active" : ""}><Icon name="inbox" size={15} /> Import CSV</button>}
          {editable && <button className="ops-primary" onClick={() => toggle("add")}><Icon name="plus" size={15} /> Add bill</button>}
        </div>
      </div>
      <div className="ut-stats">
        <span><b>{sarFmt(unpaid.reduce((n, b) => n + billTotal(b), 0))}</b> outstanding</span>
        <span><b>{new Set(unpaid.map((b) => b.residentId)).size}</b> residents with unpaid bills</span>
        <span><b className={unpaid.some((b) => daysOverdue(b) > 0) ? "ut-late" : ""}>{unpaid.filter((b) => daysOverdue(b) > 0).length}</b> past due date</span>
        <span className="ut-note" title="Each month: download the template, fill consumption or amount from meter readings / provider statements, then import, or add a single bill. Unpaid bills block evacuation clearance (8.10 §6). Provider feed (SEC / NWC) and payroll deduction: Pending KFMC confirmation."><Icon name="clipboard" size={14} /> Monthly template → import · unpaid bills block clearance (8.10 §6) <b className="m-pill warn">Provider feed · Pending KFMC</b></span>
      </div>
      <ErrorLine text={error} />
      <div className="forms-table-wrap">
      <table className="hs-table ut-table">
        <thead><tr><th>Month</th><th>Unit</th><th>Resident</th>{cols.map((t) => <th key={t.key} className="ut-num">{t.label}</th>)}<th className="ut-num">Total</th><th>Due</th><th>Status</th><th /></tr></thead>
        <tbody>
          {bills.slice(0, 300).map((b) => {
            const r = residentOf(db, b.residentId)
            const unit = (k: string) => types.find((t) => t.key === k)?.unit
            return (
              <tr key={b.id}>
                <td>{b.month}{b.source && b.source !== "Seed" && <small>{b.source}</small>}</td><td className="hx-unitcell">{unitName(db, b.unitId)}</td><td><strong className="ut-name">{r?.name}</strong><small>{r?.kfmcId}</small></td>
                {cols.map((t) => {
                  const l = b.lines.find((x) => x.type === t.key)
                  return <td key={t.key} className="ut-num">{l ? <>{sarFmt(l.amount)}{l.reading !== undefined && <small>{l.reading.toLocaleString()} {unit(t.key)}</small>}</> : <span className="ut-none">—</span>}</td>
                })}
                <td className="ut-num"><strong>{sarFmt(billTotal(b))}</strong></td>
                <td className="ut-due">{day(b.due || defaultDue(b.month))}{daysOverdue(b) > 0 && <small className="ut-late">{daysOverdue(b)} day(s) overdue</small>}</td>
                <td><b className={`m-pill ${b.paid ? "ok" : "bad"}`}>{b.paid ? "Paid" : "Unpaid"}</b>{b.paid && <small>{b.paid.by}</small>}</td>
                <td>{!b.paid && editable && <button className="eng-link" onClick={() => apply(markBillPaid(db, actor, b.id))}>Mark paid</button>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      </div>
      {bills.length > 300 && <p className="ops-muted">Showing 300 of {bills.length} — filter by month or utility, or export the full list.</p>}
      {!bills.length && <div className="forms-empty"><Icon name="check" size={22} /><strong>{filter === "unpaid" ? "No unpaid bills" : "No bills match"}</strong></div>}
      {type && <p className="ops-muted">Filtered to bills with a {label(type)} charge.</p>}
      </div>
    </div>
  )
}

function BillForm({ db, types, onSubmit, onCancel }: { db: HousingDb; types: UtilityType[]; onSubmit: (f: { unitId: string; month: string; lines: BillLine[]; due: string }) => void; onCancel: () => void }) {
  const [unitId, setUnitId] = useState("")
  const [month, setMonth] = useState(lastMonth())
  const [due, setDue] = useState(defaultDue(lastMonth()))
  const monthOpts = useMemo(() => Array.from({ length: 13 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); return d.toISOString().slice(0, 7) }), [])
  const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" })
  const [vals, setVals] = useState<Record<string, { reading: string; amount: string }>>({})
  const occupied = useMemo(() => db.units.filter((u) => db.residents.some((r) => r.unitId === u.id)).map((u) => ({ id: u.id, name: unitName(db, u.id), who: (db.residents.find((r) => r.id === u.residentId) || db.residents.find((r) => r.unitId === u.id))?.name || "" })), [db])
  const unit = occupied.find((u) => u.id === unitId)
  const resident = unit && (db.residents.find((r) => r.id === db.units.find((x) => x.id === unit.id)?.residentId) || db.residents.find((r) => r.unitId === unit.id))
  const set = (k: string, f: "reading" | "amount", v: string) => setVals({ ...vals, [k]: { ...(vals[k] || { reading: "", amount: "" }), [f]: v } })
  const amountOf = (t: UtilityType) => { const v = vals[t.key]; if (!v) return 0; if (v.amount !== "") return Number(v.amount); return v.reading !== "" ? Math.round(Number(v.reading) * t.rate * 100) / 100 : 0 }
  const lines: BillLine[] = types.filter((t) => vals[t.key] && (vals[t.key].amount !== "" || vals[t.key].reading !== "")).map((t) => ({ type: t.key, amount: amountOf(t), ...(vals[t.key].reading !== "" ? { reading: Number(vals[t.key].reading) } : {}) }))
  return (
    <div className="ops-panel ut-card">
      <div className="ut-card-head"><div><h2>Add a utility bill</h2><p className="ops-muted">One bill per unit and month. A blank amount is priced from consumption × rate.</p></div><button className="ut-x" aria-label="Close" onClick={onCancel}>×</button></div>
      <div className="hs-form-grid ut-grid">
        <label className="hs-field ut-span2">Unit
          <Select value={unitId} onChange={(e) => setUnitId(e.target.value)} aria-label="Unit">
            <option value="">Search occupied units or residents…</option>
            {occupied.map((u) => <option key={u.id} value={u.id}>{`${u.name} — ${u.who}`}</option>)}
          </Select>
          {resident && <small>Billed to {resident.name} · {resident.kfmcId}</small>}
        </label>
        <label className="hs-field">Billing month
          <Select value={month} onChange={(e) => { setMonth(e.target.value); setDue(defaultDue(e.target.value)) }} aria-label="Billing month">
            {monthOpts.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
          </Select>
        </label>
        <label className="hs-field">Due date<input type="date" value={due} min={`${month}-01`} onChange={(e) => setDue(e.target.value)} /><small>Default: 15th of the following month <PendingBadge what="Due date rule" /></small></label>
      </div>
      <div className="forms-table-wrap"><table className="hs-table ut-lines">
        <thead><tr><th>Utility</th><th>Consumption</th><th>Amount (SAR)</th></tr></thead>
        <tbody>
          {types.map((t) => (
            <tr key={t.key}>
              <td><strong className="ut-name">{t.label}</strong><small>{t.rate ? `SAR ${t.rate} / ${t.unit}` : "Fixed charge"}</small></td>
              <td><div className="ut-unit"><input inputMode="decimal" value={vals[t.key]?.reading || ""} onChange={(e) => set(t.key, "reading", e.target.value)} placeholder="0" /><span>{t.unit}</span></div></td>
              <td><input inputMode="decimal" value={vals[t.key]?.amount || ""} onChange={(e) => set(t.key, "amount", e.target.value)} placeholder={vals[t.key]?.reading ? String(amountOf(t)) : "0"} /></td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <div className="forms-editor-foot ut-foot">
        <span className="ut-total">Total <b>{sarFmt(lines.reduce((n, l) => n + l.amount, 0))}</b></span>
        <button onClick={onCancel}>Cancel</button>
        <button className="ops-primary" disabled={!unit || !lines.length || !due} onClick={() => unit && onSubmit({ unitId: unit.id, month, lines, due })}>Save bill</button>
      </div>
    </div>
  )
}

function UtilityTypesPanel({ db, actor, apply, onClose }: { db: HousingDb; actor: Actor; apply: (o: ReturnType<typeof saveSettings>) => boolean; onClose: () => void }) {
  const editable = can(actor.role, "settings.edit")
  const [rows, setRows] = useState<UtilityType[]>(utilityTypes(db))
  const [draft, setDraft] = useState({ label: "", unit: "", rate: "" })
  const patch = (k: string, p: Partial<UtilityType>) => setRows(rows.map((r) => (r.key === k ? { ...r, ...p } : r)))
  const add = () => {
    const key = draft.label.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
    if (!key || rows.some((r) => r.key === key)) return
    setRows([...rows, { key, label: draft.label.trim(), unit: draft.unit.trim() || "unit", rate: Number(draft.rate) || 0, active: true }])
    setDraft({ label: "", unit: "", rate: "" })
  }
  const dirty = JSON.stringify(rows) !== JSON.stringify(utilityTypes(db))
  return (
    <div className="ops-panel ut-card">
      <div className="ut-card-head">
        <div><h2>Utility types</h2><p className="ops-muted">Which utilities are billed to residents, and the rate used to price a consumption reading. <>Rates <PendingBadge what="Rates" /></>{!editable && " · Only Planning or the Housing Admin. Chairperson can change them."}</p></div>
        <button className="ut-x" aria-label="Close" onClick={onClose}>×</button>
      </div>
      <div className="forms-table-wrap">
        <table className="hs-table ut-types">
          <colgroup><col /><col style={{ width: 150 }} /><col style={{ width: 170 }} /><col style={{ width: 130 }} /></colgroup>
          <thead><tr><th>Utility</th><th>Unit</th><th>Rate (SAR / unit)</th><th>Billed</th></tr></thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.key} className={t.active ? "" : "ut-off"}>
                <td>{editable ? <input value={t.label} onChange={(e) => patch(t.key, { label: e.target.value })} aria-label="Utility" /> : <strong className="ut-name">{t.label}</strong>}</td>
                <td>{editable ? <input value={t.unit} onChange={(e) => patch(t.key, { unit: e.target.value })} aria-label="Unit" /> : t.unit}</td>
                <td>{editable ? <div className="ut-unit"><input inputMode="decimal" value={t.rate} onChange={(e) => patch(t.key, { rate: Number(e.target.value) || 0 })} aria-label="Rate" /><span>/ {t.unit}</span></div> : `SAR ${t.rate} / ${t.unit}`}</td>
                <td>
                  <label className="ut-switch">
                    <input type="checkbox" disabled={!editable} checked={t.active} onChange={(e) => patch(t.key, { active: e.target.checked })} />
                    <i aria-hidden="true" /><span>{t.active ? "Billed" : "Off"}</span>
                  </label>
                </td>
              </tr>
            ))}
            {editable && (
              <tr className="ut-addrow">
                <td><input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="Add a type, e.g. Waste collection" aria-label="New utility" /></td>
                <td><input value={draft.unit} onChange={(e) => setDraft({ ...draft, unit: e.target.value })} placeholder="month" aria-label="New unit" /></td>
                <td><input inputMode="decimal" value={draft.rate} onChange={(e) => setDraft({ ...draft, rate: e.target.value })} placeholder="0" aria-label="New rate" /></td>
                <td><button className="ut-add" onClick={add} disabled={!draft.label.trim()}><Icon name="plus" size={14} /> Add</button></td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {editable && (
        <div className="forms-editor-foot ut-foot">
          <span className="ut-total">{dirty ? "Unsaved changes" : "No changes"}</span>
          <button onClick={() => { setRows(utilityTypes(db)); onClose() }}>Cancel</button>
          <button className="ops-primary" disabled={!dirty} onClick={() => apply(saveSettings(db, actor, { ...db.settings, utilityTypes: rows }, "Utility types"))}>Save utility types</button>
        </div>
      )}
    </div>
  )
}

/* Re-exported for screens outside Housing. */
export { R_HR, VACANT_GROUP, MAINT_GROUP, floorName }
