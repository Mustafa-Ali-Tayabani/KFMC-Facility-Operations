/**
 * Housing Units as master data (build prompt, part 2.3): a tree navigator (Site → Group → Building →
 * Floor) with the selected level on the right — breadcrumb, roll-up cards, children, add / edit /
 * deactivate — a grid or table of units with filters and Excel export, bulk import and bulk edit, and
 * the unit detail with Details · Rooms & beds · Inventory · Resident(s) · Requests · Maintenance ·
 * Utilities · Inspections · History.
 */
import { useMemo, useState, type ReactNode } from "react"
import Icon, { type IconName } from "./Icon"
import { KpiCard, type TileTone, RowMenu } from "./ui"
import Select from "./Select"
import { getLang, t as tr } from "./i18n"
import { unitStatuses, unitUses, type HousingDb, type Unit, type UnitUse } from "./housing-data"
import {
  M, addBuilding, addFloor, addGroup, addInventory, addSite, addUnit, bedStatus, bulkSet, canMaster, checkImport, deactivateBlockers, designations, editInventory, editMaster, flatStatus, gm,
  inventoryOf, isActive, masterUnitTypes, rollup, runImport, setActive, setUnitState, spacesUnder, um,
  type Building, type Designation, type Flat, type Floor, type ImportCheck, type ImportRow, type MasterKind, type MasterUnitType, type Site,
} from "./housing-master"
import { AuditTable, InspectionReport, PanelShell, day, daysSince } from "./HousingExtras"
import type { Actor } from "./housing-service"

type Save = (db: HousingDb, msg: string) => void
type Sel = { kind: "root" | MasterKind; id: string }
const sKey = (s: string) => s.replace(/[\s–-]/g, "").replace(/\(.*\)/, "")
const clone = (db: HousingDb) => structuredClone(db) as HousingDb

/** Name in the current language; Arabic mode shows a missing Arabic name in grey with a marker. */
function Name({ en, ar }: { en: string; ar?: string }) {
  if (getLang() !== "ar") return <>{en}</>
  if (ar) return <>{ar}</>
  return <span className="hm-missing" title={tr("Translation missing")}>{en} <i>{tr("translation missing")}</i></span>
}

export default function HousingMasterView({ db, actor, onSave }: { db: HousingDb; actor: Actor; onSave: Save }) {
  const m = M(db)
  const [sel, setSel] = useState<Sel>(() => {
    try { return JSON.parse(sessionStorage.getItem("kfmc-hm-sel") || "") as Sel } catch { return { kind: "root", id: "" } }
  })
  const go = (s: Sel) => { setSel(s); sessionStorage.setItem("kfmc-hm-sel", JSON.stringify(s)) }
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [form, setForm] = useState<{ mode: "add" | "edit"; kind: MasterKind; id?: string; parent?: string } | null>(null)
  const [deact, setDeact] = useState<{ kind: MasterKind; id: string; active: boolean } | null>(null)
  const [unitId, setUnitId] = useState<string | null>(null)
  const [flatId, setFlatId] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [showInactive, setShowInactive] = useState(false)
  const run = (change: (d: HousingDb) => string, msg: string): string => {
    const next = clone(db)
    const err = change(next)
    if (!err) onSave(next, msg)
    return err
  }
  const vis = <T extends { active?: boolean }>(x: T) => showInactive || isActive(x)
  const site = (id: string) => m.sites.find((s) => s.id === id)
  const group = (id: string) => db.groups.find((g) => g.id === id)
  const building = (id: string) => m.buildings.find((b) => b.id === id)
  const floor = (id: string) => m.floors.find((f) => f.id === id)
  // Path from the root to the selection.
  const path: Sel[] = []
  if (sel.kind === "floor") { const f = floor(sel.id); const b = f && building(f.buildingId); const g = b && group(b.groupId); if (g) path.push({ kind: "site", id: gm(g).siteId! }, { kind: "group", id: g.id }, { kind: "building", id: b!.id }) }
  if (sel.kind === "building") { const b = building(sel.id); const g = b && group(b.groupId); if (g) path.push({ kind: "site", id: gm(g).siteId! }, { kind: "group", id: g.id }) }
  if (sel.kind === "group") { const g = group(sel.id); if (g) path.push({ kind: "site", id: gm(g).siteId! }) }
  const label = (s: Sel): ReactNode => {
    if (s.kind === "site") { const x = site(s.id); return x ? <Name en={x.name_en} ar={x.name_ar} /> : s.id }
    if (s.kind === "group") { const x = group(s.id); return x ? <Name en={gm(x).name_en || x.code} ar={gm(x).name_ar} /> : s.id }
    if (s.kind === "building") { const x = building(s.id); return x ? <><Name en={x.name_en} ar={x.name_ar} /> ({tr(x.designation)})</> : s.id }
    if (s.kind === "floor") { const x = floor(s.id); return x ? `${tr("Floor")} ${tr(x.label)}` : s.id }
    return tr("All sites")
  }
  const valid = sel.kind === "root" || (sel.kind === "site" && site(sel.id)) || (sel.kind === "group" && group(sel.id)) || (sel.kind === "building" && building(sel.id)) || (sel.kind === "floor" && floor(sel.id))
  const cur: Sel = valid ? sel : { kind: "root", id: "" }
  const units = cur.kind === "root" ? db.units.filter((u) => isActive(um(u))) : spacesUnder(db, cur.kind as MasterKind, cur.id)
  const r = rollup(units)
  const childKindOf = ({ root: "site", site: "group", group: "building", building: "floor", floor: "unit" } as Record<string, MasterKind>)[cur.kind]
  const record = cur.kind === "site" ? site(cur.id) : cur.kind === "group" ? group(cur.id) : cur.kind === "building" ? building(cur.id) : cur.kind === "floor" ? floor(cur.id) : undefined
  const recActive = record ? isActive(record as { active?: boolean }) : true
  const toggle = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }))
  return (
    <div className="hm">
      <aside className="hm-tree ops-panel" aria-label={tr("Housing hierarchy")}>
        <button className={`hm-node lvl0 ${cur.kind === "root" ? "on" : ""}`} onClick={() => go({ kind: "root", id: "" })}><Icon name="building" size={14} /> {tr("All sites")}</button>
        {m.sites.filter(vis).map((s) => (
          <div key={s.id}>
            <div className="hm-row"><button className="hm-caret" aria-label={tr("Expand")} onClick={() => toggle(s.id)}>{open[s.id] ? "▾" : "▸"}</button><button className={`hm-node lvl1 ${cur.kind === "site" && cur.id === s.id ? "on" : ""} ${isActive(s) ? "" : "off"}`} onClick={() => { go({ kind: "site", id: s.id }); setOpen((o) => ({ ...o, [s.id]: true })) }}><Name en={s.name_en} ar={s.name_ar} /><small>{s.code}</small></button></div>
            {open[s.id] && db.groups.filter((g) => gm(g).siteId === s.id && vis(gm(g))).map((g) => (
              <div key={g.id}>
                <div className="hm-row"><button className="hm-caret" aria-label={tr("Expand")} onClick={() => toggle(g.id)}>{open[g.id] ? "▾" : "▸"}</button><button className={`hm-node lvl2 ${cur.kind === "group" && cur.id === g.id ? "on" : ""} ${isActive(gm(g)) ? "" : "off"}`} onClick={() => { go({ kind: "group", id: g.id }); setOpen((o) => ({ ...o, [g.id]: true })) }}><Name en={gm(g).name_en || g.code} ar={gm(g).name_ar} /><small>{g.id}</small></button></div>
                {open[g.id] && m.buildings.filter((b) => b.groupId === g.id && vis(b)).map((b) => (
                  <div key={b.id}>
                    <div className="hm-row"><button className="hm-caret" aria-label={tr("Expand")} onClick={() => toggle(b.id)}>{open[b.id] ? "▾" : "▸"}</button><button className={`hm-node lvl3 ${cur.kind === "building" && cur.id === b.id ? "on" : ""} ${isActive(b) ? "" : "off"}`} onClick={() => { go({ kind: "building", id: b.id }); setOpen((o) => ({ ...o, [b.id]: true })) }}><Name en={b.name_en} ar={b.name_ar} /><small>{tr(b.designation)}</small></button></div>
                    {open[b.id] && m.floors.filter((f) => f.buildingId === b.id && vis(f)).sort((x, y) => x.number - y.number).map((f) => (
                      <div className="hm-row" key={f.id}><span className="hm-caret" /><button className={`hm-node lvl4 ${cur.kind === "floor" && cur.id === f.id ? "on" : ""} ${isActive(f) ? "" : "off"}`} onClick={() => go({ kind: "floor", id: f.id })}>{tr("Floor")} {tr(f.label)}<small>{spacesUnder(db, "floor", f.id).length}</small></button></div>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        ))}
        <label className="hm-inactive"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> {tr("Show deactivated")}</label>
      </aside>
      <section className="hm-main">
        <nav className="hm-crumbs" aria-label={tr("Breadcrumb")}>
          <button onClick={() => go({ kind: "root", id: "" })}>{tr("All sites")}</button>
          {[...path, ...(cur.kind === "root" ? [] : [cur])].map((p) => <span key={p.kind + p.id}><i>›</i><button onClick={() => go(p)}>{label(p)}</button></span>)}
        </nav>
        <header className="hm-head">
          <div>
            <span className="eyebrow">{cur.kind === "root" ? tr("Housing master data") : tr(cur.kind === "site" ? "Site / hospital" : cur.kind === "group" ? "Housing group" : cur.kind === "building" ? "Building" : "Floor")}{record && "code" in record ? ` · ${(record as { code: string }).code}` : ""}</span>
            <h2>{label(cur)}{!recActive && <b className="m-pill bad">{tr("Deactivated")}</b>}</h2>
          </div>
          <div className="hm-actions">
            {childKindOf && canMaster(actor.role, "create", childKindOf) && recActive && <button className="ops-primary" onClick={() => setForm({ mode: "add", kind: childKindOf, parent: cur.id })}><Icon name="plus" size={14} /> {tr("Add")} {tr(childKindOf === "site" ? "site" : childKindOf === "group" ? "group" : childKindOf === "building" ? "building" : childKindOf === "floor" ? "floor" : "unit")}</button>}
            {cur.kind !== "root" && canMaster(actor.role, "edit", cur.kind as MasterKind) && <button onClick={() => setForm({ mode: "edit", kind: cur.kind as MasterKind, id: cur.id })}><Icon name="clipboard" size={14} /> {tr("Edit")}</button>}
            {cur.kind !== "root" && canMaster(actor.role, "deactivate", cur.kind as MasterKind) && <button onClick={() => setDeact({ kind: cur.kind as MasterKind, id: cur.id, active: !recActive })}>{recActive ? tr("Deactivate") : tr("Reactivate")}</button>}
            {canMaster(actor.role, "create", "unit") && <button onClick={() => setImporting(true)}><Icon name="report" size={14} /> {tr("Import from Excel")}</button>}
          </div>
        </header>
        {record && <Facts kind={cur.kind as MasterKind} rec={record} db={db} />}
        <div className="ui-kpis compact">
          {([["Total", r.total, "blue", "building"], ["Occupied", r.occupied, "green", "people"], ["Vacant", r.vacant, "blue", "home"], ["Reserved", r.reserved, "gold", "clock"], ["Make-ready", r.makeReady, "gold", "wrench"], ["Maintenance", r.maintenance, "red", "wrench"], ["Blocked", r.blocked, "red", "alert"], ["Occupancy", `${r.pct}%`, "blue", "chart"]] as [string, number | string, TileTone, IconName][]).map(([k, v, tone, icon]) => (
            <KpiCard key={k} label={k} value={v} tile={tone} icon={icon} />
          ))}
        </div>
        {cur.kind !== "floor" && <Children db={db} cur={cur} vis={vis} onOpen={go} />}
        <UnitList db={db} units={cur.kind === "root" ? db.units : spacesUnder(db, cur.kind as MasterKind, cur.id).concat(showInactive ? db.units.filter((u) => !isActive(um(u)) && (cur.kind === "floor" ? um(u).floorId === cur.id : cur.kind === "building" ? um(u).buildingId === cur.id : false)) : [])} floorView={cur.kind === "floor" || cur.kind === "building"} actor={actor} onOpenUnit={setUnitId} onOpenFlat={setFlatId} onBulk={(ids, change, reason) => {
          let res = { ok: 0, errors: [] as string[] }
          const e = run((d) => { res = bulkSet(d, actor, ids, change, reason); return res.ok ? "" : res.errors[0] || "Nothing changed" }, `${res.ok || ids.length} unit(s) updated`)
          return e || (res.errors.length ? `${res.errors.length} skipped: ${res.errors.slice(0, 3).join(" · ")}` : "")
        }} />
      </section>
      {form && <NodeForm db={db} actor={actor} {...form} onClose={() => setForm(null)} run={run} />}
      {deact && <DeactivatePanel db={db} {...deact} onClose={() => setDeact(null)} onDone={(reason) => run((d) => setActive(d, actor, deact.kind, deact.id, deact.active, reason), deact.active ? tr("Reactivated") : tr("Deactivated"))} />}
      {unitId && db.units.find((u) => u.id === unitId) && <UnitDetail db={db} unit={db.units.find((u) => u.id === unitId)!} actor={actor} run={run} onClose={() => setUnitId(null)} onEdit={() => setForm({ mode: "edit", kind: "unit", id: unitId })} />}
      {flatId && m.flats.find((f) => f.id === flatId) && <FlatDetail db={db} flat={m.flats.find((f) => f.id === flatId)!} actor={actor} run={run} onClose={() => setFlatId(null)} onOpenBed={(id) => { setFlatId(null); setUnitId(id) }} />}
      {importing && <ImportPanel db={db} actor={actor} run={run} onClose={() => setImporting(false)} />}
    </div>
  )
}

function Facts({ kind, rec, db }: { kind: MasterKind; rec: object; db: HousingDb }) {
  const x = rec as Record<string, unknown>
  const rows: [string, ReactNode][] =
    kind === "site" ? [["City", x.city as string], ["Region", x.region as string], ["Hospital contact", (x.contact as string) || "—"]]
    : kind === "group" ? [["Site", M(db).sites.find((s) => s.id === x.siteId)?.name_en], ["Address", (x.address as string) || "—"], ["Housing supervisor", (x.housingSupervisor as string) || "—"], ["Maintenance supervisor", (x.maintSupervisor as string) || "—"]]
    : kind === "building" ? [["Designation", tr(x.designation as string)], ["Floors", String(x.floors)], ["Year built", String(x.yearBuilt || "—")], ["Lift", x.lift ? tr("Yes") : tr("No")]]
    : kind === "floor" ? [["Accessible", x.accessible ? tr("Yes") : tr("No")]] : []
  return <dl className="hm-facts">{rows.map(([k, v]) => <div key={k}><dt>{tr(k)}</dt><dd>{v || "—"}</dd></div>)}</dl>
}

function Children({ db, cur, vis, onOpen }: { db: HousingDb; cur: Sel; vis: (x: { active?: boolean }) => boolean; onOpen: (s: Sel) => void }) {
  const m = M(db)
  type Row = { sel: Sel; code: string; en: string; ar?: string; extra: string; active: boolean }
  const rows: Row[] =
    cur.kind === "root" ? m.sites.filter(vis).map((s) => ({ sel: { kind: "site", id: s.id }, code: s.code, en: s.name_en, ar: s.name_ar, extra: s.city, active: isActive(s) }))
    : cur.kind === "site" ? db.groups.filter((g) => gm(g).siteId === cur.id && vis(gm(g))).map((g) => ({ sel: { kind: "group", id: g.id }, code: g.id, en: gm(g).name_en || g.code, ar: gm(g).name_ar, extra: `${m.buildings.filter((b) => b.groupId === g.id).length} ${tr("building(s)")}`, active: isActive(gm(g)) }))
    : cur.kind === "group" ? m.buildings.filter((b) => b.groupId === cur.id && vis(b)).map((b) => ({ sel: { kind: "building", id: b.id }, code: b.code, en: b.name_en, ar: b.name_ar, extra: tr(b.designation), active: isActive(b) }))
    : m.floors.filter((f) => f.buildingId === cur.id && vis(f)).sort((a, b) => a.number - b.number).map((f) => ({ sel: { kind: "floor", id: f.id }, code: f.code, en: `${tr("Floor")} ${tr(f.label)}`, extra: f.accessible ? tr("Accessible") : "", active: isActive(f) }))
  const title = { root: "Sites / hospitals", site: "Housing groups", group: "Buildings", building: "Floors" }[cur.kind as string] || ""
  return (
    <article className="ops-panel">
      <h3>{tr(title)} · {rows.length}</h3>
      <div className="forms-table-wrap"><table className="hs-table compact">
        <thead><tr><th>{tr("Code")}</th><th>{tr("Name")}</th><th>{cur.kind === "group" ? tr("Designation") : cur.kind === "root" ? tr("City") : ""}</th><th>{tr("Units")}</th><th>{tr("Occupied")}</th><th>{tr("Vacant")}</th><th>{tr("Occupancy")}</th><th aria-label={tr("Actions")} /></tr></thead>
        <tbody>
          {rows.map((x) => { const ru = rollup(spacesUnder(db, x.sel.kind as MasterKind, x.sel.id)); return (
            <tr key={x.sel.id} className={`clickable ${x.active ? "" : "hm-off"}`} onClick={() => onOpen(x.sel)}>
              <td><strong>{x.code}</strong></td><td><Name en={x.en} ar={x.ar} /></td><td>{x.extra}</td><td>{ru.total}</td><td>{ru.occupied}</td><td>{ru.vacant}</td>
              <td><span className="hm-occ"><span className="hs-bar"><i style={{ width: `${ru.pct}%` }} /></span>{ru.pct}%</span></td><td className="ui-row-actions" onClick={(e) => e.stopPropagation()}>{!x.active && <b className="m-pill mute">{tr("Deactivated")}</b>}<RowMenu items={[{ label: tr("Open"), onClick: () => onOpen(x.sel) }]} /></td>
            </tr>
          ) })}
          {!rows.length && <tr><td colSpan={8} className="ops-muted">{tr("Nothing here yet. Use Add to create the first one.")}</td></tr>}
        </tbody>
      </table></div>
    </article>
  )
}

const residentName = (db: HousingDb, id?: string) => db.residents.find((r) => r.id === id)?.name || ""
function UnitList({ db, units, floorView, actor, onOpenUnit, onOpenFlat, onBulk }: { db: HousingDb; units: Unit[]; floorView: boolean; actor: Actor; onOpenUnit: (id: string) => void; onOpenFlat: (id: string) => void; onBulk: (ids: string[], change: { status?: "Under maintenance" | "Blocked" | "Back in service"; use?: UnitUse }, reason: string) => string }) {
  const m = M(db)
  const [view, setView] = useState<"grid" | "table">(() => (sessionStorage.getItem("kfmc-hm-view") as "grid" | "table") || "table")
  const [q, setQ] = useState("")
  const [status, setStatus] = useState("All")
  const [use, setUse] = useState("All")
  const [type, setType] = useState("All")
  const [desig, setDesig] = useState("All")
  const [furn, setFurn] = useState("All")
  const [freeBeds, setFreeBeds] = useState(false)
  const [vacDays, setVacDays] = useState("")
  const [picked, setPicked] = useState<string[]>([])
  const [bulk, setBulk] = useState<{ status: string; use: string; reason: string; err: string }>({ status: "", use: "", reason: "", err: "" })
  const [limit, setLimit] = useState(100)
  const setV = (v: "grid" | "table") => { setView(v); sessionStorage.setItem("kfmc-hm-view", v) }
  const typeOf = (u: Unit): string => (u.type === "Bed space" ? "Bed-space room" : u.type === "Flat" ? "Family flat" : u.type === "Room" ? "Single room" : u.type === "Office" ? "Office" : u.type)
  const list = useMemo(() => units.filter((u) => {
    const b = m.buildings.find((x) => x.id === um(u).buildingId)
    if (status !== "All" && u.status !== status) return false
    if (use !== "All" && u.use !== use) return false
    if (type !== "All" && typeOf(u) !== type) return false
    if (desig !== "All" && b?.designation !== desig) return false
    if (furn !== "All" && (furn === "Yes") !== u.furnished) return false
    if (freeBeds && !(u.type === "Bed space" && bedStatus(u) === "Free")) return false
    if (vacDays && !(["Vacant", "Ready"].includes(u.status) && daysSince(u.since) > Number(vacDays))) return false
    const text = `${um(u).code || ""} ${u.unit} ${u.building} ${residentName(db, u.residentId)}`.toLowerCase()
    return !q || text.includes(q.toLowerCase())
  }), [units, status, use, type, desig, furn, freeBeds, vacDays, q, db]) // eslint-disable-line react-hooks/exhaustive-deps
  const canBulk = canMaster(actor.role, "maintStatus", "unit") || canMaster(actor.role, "edit", "unit")
  async function exportXlsx() {
    const XLSX = await import("xlsx")
    const rows = list.map((u) => {
      const b = m.buildings.find((x) => x.id === um(u).buildingId)
      const g = db.groups.find((x) => x.id === u.group)
      const res = db.residents.find((x) => x.id === u.residentId)
      return { Code: um(u).code || "", Site: g?.hospital || "", Group: g?.code || "", Building: b?.code || u.building, Designation: b?.designation || "", Floor: u.floor, Unit: u.unit, Type: typeOf(u), Bedrooms: u.rooms, Bathrooms: um(u).bathrooms ?? "", "Area m²": um(u).area ?? "", Capacity: u.capacity, Furnished: u.furnished ? "Yes" : "No", Use: u.use, Status: u.status, "Days in status": daysSince(u.since), Resident: res?.name || "", "Employee no.": res?.kfmcId || "", "Electricity meter": um(u).meters?.electricity || "", "Water meter": um(u).meters?.water || "" }
    })
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Masterlist")
    XLSX.writeFile(wb, `Housing masterlist ${new Date().toISOString().slice(0, 10)}.xlsx`)
  }
  // Grid: tiles per floor; bed-space apartments are one tile with their beds.
  const floorsOf = [...new Set(list.map((u) => um(u).floorId))].map((id) => m.floors.find((f) => f.id === id)).filter(Boolean) as Floor[]
  return (
    <article className="ops-panel">
      <div className="hm-listhead">
        <h3>{tr("Units")} · {list.length}</h3>
        <div className="forms-tabs hm-view">{(["table", "grid"] as const).map((v) => <button key={v} className={view === v ? "active" : ""} onClick={() => setV(v)}>{tr(v === "grid" ? "Grid" : "Table")}</button>)}</div>
        <button onClick={exportXlsx}><Icon name="report" size={14} /> {tr("Export (.xlsx)")}</button>
      </div>
      <div className="forms-toolbar hm-filters">
        <span className="forms-search"><Icon name="search" size={15} /><input placeholder={tr("Search code, unit or resident")} value={q} onChange={(e) => setQ(e.target.value)} /></span>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label={tr("Status")}><option value="All">{tr("All statuses")}</option>{unitStatuses.map((x) => <option key={x} value={x}>{tr(x)}</option>)}</Select>
        <Select value={use} onChange={(e) => setUse(e.target.value)} aria-label={tr("Use")}><option value="All">{tr("All uses")}</option>{unitUses.map((x) => <option key={x} value={x}>{tr(x)}</option>)}</Select>
        <Select value={type} onChange={(e) => setType(e.target.value)} aria-label={tr("Type")}><option value="All">{tr("All types")}</option>{[...masterUnitTypes, "Office"].map((x) => <option key={x} value={x}>{tr(x)}</option>)}</Select>
        <Select value={desig} onChange={(e) => setDesig(e.target.value)} aria-label={tr("Designation")}><option value="All">{tr("All designations")}</option>{designations.map((x) => <option key={x} value={x}>{tr(x)}</option>)}</Select>
        <Select value={furn} onChange={(e) => setFurn(e.target.value)} aria-label={tr("Furnished")}><option value="All">{tr("Furnished or not")}</option><option value="Yes">{tr("Furnished")}</option><option value="No">{tr("Unfurnished")}</option></Select>
        <label className="hs-check"><input type="checkbox" checked={freeBeds} onChange={(e) => setFreeBeds(e.target.checked)} /> {tr("Free beds only")}</label>
        <label className="hm-vac">{tr("Vacant more than")} <input type="number" min={0} value={vacDays} onChange={(e) => setVacDays(e.target.value)} aria-label={tr("Days vacant")} /> {tr("days")}</label>
      </div>
      {canBulk && picked.length > 0 && (
        <div className="hm-bulk">
          <strong>{picked.length} {tr("selected")}</strong>
          <Select value={bulk.status} onChange={(e) => setBulk({ ...bulk, status: e.target.value })} aria-label={tr("Set status")}><option value="">{tr("Status: no change")}</option>{["Under maintenance", "Blocked", "Back in service"].map((x) => <option key={x} value={x}>{tr(x)}</option>)}</Select>
          {canMaster(actor.role, "edit", "unit") && <Select value={bulk.use} onChange={(e) => setBulk({ ...bulk, use: e.target.value })} aria-label={tr("Set use")}><option value="">{tr("Use: no change")}</option>{unitUses.map((x) => <option key={x} value={x}>{tr(x)}</option>)}</Select>}
          <input placeholder={tr("Reason (required)")} value={bulk.reason} onChange={(e) => setBulk({ ...bulk, reason: e.target.value })} />
          <button className="ops-primary" disabled={!bulk.reason.trim() || (!bulk.status && !bulk.use)} onClick={() => { const err = onBulk(picked, { status: (bulk.status || undefined) as never, use: (bulk.use || undefined) as UnitUse | undefined }, bulk.reason); setBulk({ status: "", use: "", reason: "", err }); if (!err) setPicked([]) }}>{tr("Apply to selected")}</button>
          <button onClick={() => setPicked([])}>{tr("Clear")}</button>
          {bulk.err && <p className="form-error">{bulk.err}</p>}
        </div>
      )}
      {view === "table" ? (
        <div className="forms-table-wrap"><table className="hs-table compact">
          <thead><tr>{canBulk && <th><input type="checkbox" aria-label={tr("Select all")} checked={picked.length > 0 && picked.length === list.slice(0, limit).length} onChange={(e) => setPicked(e.target.checked ? list.slice(0, limit).map((u) => u.id) : [])} /></th>}<th>{tr("Code")}</th><th>{tr("Type")}</th><th>{tr("Floor")}</th><th>{tr("Bedrooms")}</th><th>{tr("Use")}</th><th>{tr("Status")}</th><th>{tr("Resident")}</th><th>{tr("Days")}</th></tr></thead>
          <tbody>
            {list.slice(0, limit).map((u) => (
              <tr key={u.id} className={`clickable ${isActive(um(u)) ? "" : "hm-off"}`} onClick={() => onOpenUnit(u.id)}>
                {canBulk && <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={tr("Select")} checked={picked.includes(u.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, u.id] : picked.filter((x) => x !== u.id))} /></td>}
                <td><strong>{um(u).code || u.unit}</strong>{um(u).flatId && <small><button className="hs-link" onClick={(e) => { e.stopPropagation(); onOpenFlat(um(u).flatId!) }}>{m.flats.find((f) => f.id === um(u).flatId)?.label} · {um(u).bedLabel}</button></small>}</td>
                <td>{tr(typeOf(u))}</td><td>{tr(u.floor)}</td><td>{u.rooms}</td><td>{tr(u.use)}</td>
                <td><b className={`m-pill ${u.status === "Occupied" ? "ok" : ["Under maintenance", "Blocked"].includes(u.status) ? "bad" : ["Reserved", "Make-ready"].includes(u.status) ? "warn" : ""}`}>{tr(u.status)}</b>{!isActive(um(u)) && <small>{tr("Deactivated")}</small>}</td>
                <td>{residentName(db, u.residentId) || "—"}</td><td>{daysSince(u.since)}</td>
              </tr>
            ))}
            {!list.length && <tr><td colSpan={9} className="ops-muted">{tr("No units match these filters.")}</td></tr>}
          </tbody>
        </table></div>
      ) : (
        floorsOf.sort((a, b) => a.buildingId.localeCompare(b.buildingId) || a.number - b.number).map((f) => {
          const here = list.filter((u) => um(u).floorId === f.id)
          const flats = [...new Set(here.filter((u) => um(u).flatId).map((u) => um(u).flatId!))]
          const singles = here.filter((u) => !um(u).flatId)
          return (
            <div key={f.id} className="hs-floor">
              <span className="hs-floor-label">{m.buildings.find((b) => b.id === f.buildingId)?.code} · {tr("Floor")} {tr(f.label)}</span>
              <div className="hs-unit-grid">
                {singles.map((u) => <button key={u.id} className={`hs-unit s-${sKey(u.status)} ${u.use !== "Staff" ? `use-${sKey(u.use)}` : ""}`} onClick={() => onOpenUnit(u.id)} title={`${um(u).code} · ${u.status}`}><strong>{u.unit}</strong><small>{u.use !== "Staff" ? tr(u.use) : u.status === "Occupied" ? residentName(db, u.residentId).split(" ")[0] : tr(u.status)}</small></button>)}
                {flats.map((id) => { const fl = m.flats.find((x) => x.id === id)!; const st = flatStatus(db, id); return <button key={id} className={`hs-unit hm-flat s-${sKey(st)}`} onClick={() => onOpenFlat(id)} title={`${fl.code} · ${st}`}><strong>{fl.label.replace("Flat ", "")}</strong><small>{tr(st.replace(/ \(.*\)/, ""))}{st.includes("(") ? ` ${st.match(/\((.*)\)/)![1]}` : ""}</small></button> })}
              </div>
            </div>
          )
        })
      )}
      {view === "table" && list.length > limit && <button className="hs-link" onClick={() => setLimit(limit + 200)}>{tr("Show more")} ({list.length - limit})</button>}
      {!floorView && view === "grid" && <p className="ops-muted">{tr("Tip: pick a building or floor in the tree for a tidier grid.")}</p>}
    </article>
  )
}

/* ───────────── Add / edit form ───────────── */
function NodeForm({ db, actor, mode, kind, id, parent, onClose, run }: { db: HousingDb; actor: Actor; mode: "add" | "edit"; kind: MasterKind; id?: string; parent?: string; onClose: () => void; run: (c: (d: HousingDb) => string, msg: string) => string }) {
  const m = M(db)
  const rec = mode === "edit" ? (kind === "site" ? m.sites.find((x) => x.id === id) : kind === "group" ? db.groups.find((x) => x.id === id) : kind === "building" ? m.buildings.find((x) => x.id === id) : kind === "floor" ? m.floors.find((x) => x.id === id) : db.units.find((x) => x.id === id)) as Record<string, unknown> | undefined : undefined
  const init: Record<string, unknown> = rec ? { ...rec, ...(kind === "unit" ? { bathrooms: um(rec as Unit).bathrooms, area: um(rec as Unit).area, notes: um(rec as Unit).notes, electricity: um(rec as Unit).meters?.electricity, water: um(rec as Unit).meters?.water, gas: um(rec as Unit).meters?.gas } : {}) }
    : kind === "site" ? { code: "", name_en: "", name_ar: "", city: "", region: "Riyadh", contact: "" }
    : kind === "group" ? { code: "", name_en: "", name_ar: "", address: "", housingSupervisor: "", maintSupervisor: "" }
    : kind === "building" ? { suffix: "", name_en: "", name_ar: "", designation: "Families", floors: 2, yearBuilt: "", lift: false }
    : kind === "floor" ? { number: (m.floors.filter((f) => f.buildingId === parent).length), accessible: false }
    : { label: "", type: "Single room", bedrooms: 1, bathrooms: 1, area: 22, maxOcc: 1, furnished: true, use: "Staff", beds: 2, electricity: "", water: "", gas: "", notes: "" }
  const [f, setF] = useState<Record<string, unknown>>(init)
  const [reason, setReason] = useState("")
  const [err, setErr] = useState("")
  const set = (k: string, v: unknown) => setF({ ...f, [k]: v })
  const txt = (k: string, l: string, ph = "") => <label className="hs-field">{tr(l)}<input value={String(f[k] ?? "")} placeholder={ph} onChange={(e) => set(k, e.target.value)} /></label>
  const num = (k: string, l: string) => <label className="hs-field">{tr(l)}<input type="number" min={0} value={String(f[k] ?? "")} onChange={(e) => set(k, Number(e.target.value))} /></label>
  const chk = (k: string, l: string) => <label className="hs-check"><input type="checkbox" checked={Boolean(f[k])} onChange={(e) => set(k, e.target.checked)} /> {tr(l)}</label>
  const sel = (k: string, l: string, opts: readonly string[]) => <label className="hs-field">{tr(l)}<Select value={String(f[k] ?? "")} onChange={(e) => set(k, e.target.value)}>{opts.map((o) => <option key={o} value={o}>{tr(o)}</option>)}</Select></label>
  const canCode = canMaster(actor.role, "editCode", kind)
  const parentBuilding = kind === "floor" ? m.buildings.find((b) => b.id === parent) : undefined
  const parentFloor = kind === "unit" && mode === "add" ? m.floors.find((x) => x.id === parent) : undefined
  function submit() {
    let e = ""
    if (mode === "add") {
      if (kind === "site") e = run((d) => addSite(d, actor, f as never), tr("Site added"))
      else if (kind === "group") e = run((d) => addGroup(d, actor, parent!, f as never), tr("Group added"))
      else if (kind === "building") e = run((d) => addBuilding(d, actor, parent!, { suffix: String(f.suffix || ""), name_en: String(f.name_en || ""), name_ar: String(f.name_ar || ""), designation: f.designation as Designation, floors: Number(f.floors) || 1, lift: Boolean(f.lift), yearBuilt: Number(f.yearBuilt) || undefined }), tr("Building added"))
      else if (kind === "floor") e = run((d) => addFloor(d, actor, parent!, Number(f.number), Boolean(f.accessible)), tr("Floor added"))
      else e = run((d) => addUnit(d, actor, parent!, { label: String(f.label), type: f.type as MasterUnitType, bedrooms: Number(f.bedrooms), bathrooms: Number(f.bathrooms), area: Number(f.area), maxOcc: Number(f.maxOcc), furnished: Boolean(f.furnished), use: f.use as UnitUse, beds: Number(f.beds), meters: { electricity: String(f.electricity || ""), water: String(f.water || ""), gas: String(f.gas || "") }, notes: String(f.notes || "") }), tr("Unit added"))
    } else {
      const keys: Record<string, string[]> = { site: ["code", "name_en", "name_ar", "city", "region", "contact"], group: ["name_en", "name_ar", "address", "gps", "housingSupervisor", "maintSupervisor"], building: ["code", "name_en", "name_ar", "designation", "floors", "yearBuilt", "lift"], floor: ["label", "accessible"], unit: ["code", "rooms", "bathrooms", "area", "maxOcc", "furnished", "notes"] }
      const patch: Record<string, unknown> = {}
      keys[kind].forEach((k) => { if (JSON.stringify(f[k]) !== JSON.stringify(init[k]) && (k !== "code" || canCode)) patch[k] = k === "yearBuilt" || k === "floors" || k === "rooms" || k === "bathrooms" || k === "area" || k === "maxOcc" ? Number(f[k]) || 0 : f[k] })
      if (kind === "unit" && (f.electricity !== init.electricity || f.water !== init.water || f.gas !== init.gas)) patch.meters = { electricity: f.electricity, water: f.water, gas: f.gas }
      e = run((d) => editMaster(d, actor, kind, id!, patch, reason), tr("Saved"))
    }
    if (e) setErr(e)
    else onClose()
  }
  const title = `${tr(mode === "add" ? "Add" : "Edit")} ${tr(kind === "site" ? "site / hospital" : kind === "group" ? "housing group" : kind)}`
  return (
    <PanelShell title={title} eyebrow={parentFloor ? `${tr("Floor")} ${parentFloor.code}` : parentBuilding ? parentBuilding.code : tr("Housing master data")} onClose={onClose}>
      <div className="hs-form-grid">
        {kind === "site" && <>{(mode === "add" || canCode) && txt("code", "Code", "ZUL")}{txt("name_en", "Name (English)")}{txt("name_ar", "Name (Arabic)")}{txt("city", "City")}{txt("region", "Region")}{txt("contact", "Hospital contact")}</>}
        {kind === "group" && <>{mode === "add" && txt("code", "Code", "G40")}{txt("name_en", "Name (English)", "Group 40")}{txt("name_ar", "Name (Arabic)")}{txt("address", "Address / GPS")}{txt("housingSupervisor", "Housing supervisor")}{txt("maintSupervisor", "Maintenance supervisor")}</>}
        {kind === "building" && <>{mode === "add" ? txt("suffix", "Code suffix", "A") : canCode && txt("code", "Code")}{txt("name_en", "Name (English)", "Block A")}{txt("name_ar", "Name (Arabic)")}{sel("designation", "Designation", designations)}{num("floors", "Number of floors")}{num("yearBuilt", "Year built")}{chk("lift", "Lift")}</>}
        {kind === "floor" && <>{mode === "add" ? num("number", "Floor number (0 = Ground)") : txt("label", "Label")}{chk("accessible", "Accessible")}</>}
        {kind === "unit" && <>
          {mode === "add" ? txt("label", "Unit number", "102") : canCode && txt("code", "Code")}
          {mode === "add" && sel("type", "Type", masterUnitTypes)}
          {num(mode === "add" ? "bedrooms" : "rooms", "Bedrooms")}{num("bathrooms", "Bathrooms")}{num("area", "Area m²")}
          {(mode === "edit" || f.type !== "Bed-space room") && num("maxOcc", "Max occupants")}
          {mode === "add" && f.type === "Bed-space room" && num("beds", "Bed spaces")}
          {mode === "add" && sel("use", "Use", unitUses)}
          {chk("furnished", "Furnished")}
          {txt("electricity", "Electricity meter")}{txt("water", "Water meter")}{txt("gas", "Gas meter")}{txt("notes", "Notes")}
        </>}
      </div>
      {parentFloor && <p className="ops-muted">{tr("The code is generated from the parent:")} <b>{parentFloor.code}-{String(f.label || "…")}</b></p>}
      {mode === "edit" && <label className="hs-field">{tr("Reason for the change (required)")}<input value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
      {err && <p className="form-error">{err}</p>}
      <div className="forms-editor-foot"><button onClick={onClose}>{tr("Cancel")}</button><button className="ops-primary" disabled={mode === "edit" && !reason.trim()} onClick={submit}>{tr(mode === "add" ? "Add" : "Save changes")}</button></div>
    </PanelShell>
  )
}

function DeactivatePanel({ db, kind, id, active, onClose, onDone }: { db: HousingDb; kind: MasterKind; id: string; active: boolean; onClose: () => void; onDone: (reason: string) => string }) {
  const blockers = active ? [] : deactivateBlockers(db, kind, id)
  const [reason, setReason] = useState("")
  const [err, setErr] = useState("")
  return (
    <PanelShell title={tr(active ? "Reactivate" : "Deactivate")} eyebrow={tr("Housing master data")} onClose={onClose}>
      {blockers.length ? (
        <><p>{tr("This can't be deactivated yet:")}</p><ul className="hm-blockers">{blockers.map((b) => <li key={b}>{b}</li>)}</ul></>
      ) : (
        <>
          <p className="ops-muted">{tr(active ? "The record and the units under it come back into use." : "The record and its history are kept; it disappears from pickers and counts. Units under it are deactivated too.")}</p>
          <label className="hs-field">{tr("Reason (required)")}<input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          {err && <p className="form-error">{err}</p>}
        </>
      )}
      <div className="forms-editor-foot"><button onClick={onClose}>{tr("Close")}</button>{!blockers.length && <button className="ops-primary" disabled={!reason.trim()} onClick={() => { const e = onDone(reason); if (e) setErr(e); else onClose() }}>{tr(active ? "Reactivate" : "Deactivate")}</button>}</div>
    </PanelShell>
  )
}

/* ───────────── Unit detail ───────────── */
const UNIT_TABS = ["Details", "Rooms & beds", "Inventory", "Resident(s)", "Requests", "Maintenance", "Utilities", "Inspections", "History"] as const
function UnitDetail({ db, unit, actor, run, onClose, onEdit }: { db: HousingDb; unit: Unit; actor: Actor; run: (c: (d: HousingDb) => string, msg: string) => string; onClose: () => void; onEdit: () => void }) {
  const m = M(db)
  const [tab, setTab] = useState<(typeof UNIT_TABS)[number]>("Details")
  const [state, setState] = useState({ status: "", use: "", reason: "", err: "" })
  const [inv, setInv] = useState({ item: "", qty: 1, condition: "Good", tag: "", err: "" })
  const x = um(unit)
  const b = m.buildings.find((y) => y.id === x.buildingId)
  const g = db.groups.find((y) => y.id === unit.group)
  const flat = m.flats.find((y) => y.id === x.flatId)
  const residents = db.residents.filter((r) => r.unitId === unit.id || (flat && db.units.some((u) => um(u).flatId === flat.id && u.id === r.unitId)))
  const name = x.code || unit.unit
  const reqs = db.requests.filter((q) => q.planUnitId === unit.id || q.assignment?.unitId === unit.id || q.requiredUnitId === unit.id)
  const maint = db.maintenance.filter((q) => q.unitId === unit.id)
  const bills = db.bills.filter((q) => q.unitId === unit.id)
  const insps = db.inspections.filter((q) => q.unitId === unit.id)
  const items = inventoryOf(db, unit)
  const editable = canMaster(actor.role, "edit", "unit")
  const maintable = canMaster(actor.role, "maintStatus", "unit")
  const statusOptions = [...(["Under maintenance", "Blocked"].includes(unit.status) ? ["Back in service"] : []), ...(unit.status !== "Under maintenance" ? ["Under maintenance"] : []), ...(unit.status !== "Blocked" && unit.status !== "Occupied" ? ["Blocked"] : [])]
  return (
    <PanelShell title={name} eyebrow={`${g?.code || ""} · ${b?.name_en || unit.building} · ${tr("Floor")} ${tr(unit.floor)}`} onClose={onClose} wide>
      <div className="forms-tabs">{UNIT_TABS.map((t) => <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>{tr(t)}{t === "Requests" ? ` · ${reqs.length}` : t === "Maintenance" ? ` · ${maint.length}` : t === "Inspections" ? ` · ${insps.length}` : ""}</button>)}</div>
      {tab === "Details" && (
        <>
          <dl className="hs-dl">
            <dt>{tr("Status")}</dt><dd><b className="m-pill">{tr(unit.status)}</b> {tr("since")} {day(unit.since)} ({daysSince(unit.since)} {tr("days")}){!isActive(x) && <b className="m-pill bad">{tr("Deactivated")}</b>}</dd>
            <dt>{tr("Type")}</dt><dd>{tr(unit.type === "Bed space" ? "Bed space" : unit.type === "Flat" ? "Family flat" : unit.type === "Room" ? "Single room" : unit.type)}{flat ? ` · ${flat.label} · ${x.roomLabel} · ${x.bedLabel}` : ""}</dd>
            <dt>{tr("Designation")}</dt><dd>{b ? tr(b.designation) : "—"}</dd>
            <dt>{tr("Use")}</dt><dd>{tr(unit.use)}</dd>
            <dt>{tr("Bedrooms · bathrooms · area")}</dt><dd>{unit.rooms} · {x.bathrooms ?? "—"} · {x.area ?? "—"} m²</dd>
            <dt>{tr("Max occupants")}</dt><dd>{x.maxOcc ?? (unit.type === "Flat" || unit.type === "Villa" ? unit.rooms * 2 : 1)}</dd>
            <dt>{tr("Furnished")}</dt><dd>{unit.furnished ? tr("Yes") : tr("No")}</dd>
            <dt>{tr("Meters")}</dt><dd>{tr("Electricity")} {x.meters?.electricity || "—"} · {tr("Water")} {x.meters?.water || "—"} · {tr("Gas")} {x.meters?.gas || "—"}</dd>
            {x.notes && <><dt>{tr("Notes")}</dt><dd>{x.notes}</dd></>}
          </dl>
          <div className="hm-actions">{editable && <button onClick={onEdit}><Icon name="clipboard" size={14} /> {tr("Edit details")}</button>}</div>
          {(maintable || editable) && (
            <div className="hm-state">
              <h3>{tr("Status or use change")}</h3>
              <p className="ops-muted">{tr("Reserved, make-ready, ready and occupied follow the workflow. Only Under maintenance, Blocked and use changes are set by hand, with a reason.")}</p>
              <div className="hs-form-grid">
                {maintable && <label className="hs-field">{tr("Status")}<Select value={state.status} onChange={(e) => setState({ ...state, status: e.target.value })}><option value="">{tr("No change")}</option>{statusOptions.map((s) => <option key={s} value={s}>{tr(s)}</option>)}</Select></label>}
                {editable && <label className="hs-field">{tr("Use")}<Select value={state.use} onChange={(e) => setState({ ...state, use: e.target.value })}><option value="">{tr("No change")}</option>{unitUses.filter((u) => u !== unit.use).map((u) => <option key={u} value={u}>{tr(u)}</option>)}</Select></label>}
                <label className="hs-field">{tr("Reason (required)")}<input value={state.reason} onChange={(e) => setState({ ...state, reason: e.target.value })} /></label>
              </div>
              <button className="ops-primary" disabled={!state.reason.trim() || (!state.status && !state.use)} onClick={() => { const err = run((d) => setUnitState(d, actor, unit.id, { status: (state.status || undefined) as never, use: (state.use || undefined) as UnitUse | undefined }, state.reason), tr("Unit updated")); setState({ status: "", use: "", reason: "", err }) }}>{tr("Apply")}</button>
              {state.err && <p className="form-error">{state.err}</p>}
            </div>
          )}
        </>
      )}
      {tab === "Rooms & beds" && (
        flat ? <FlatBeds db={db} flat={flat} />
        : <div className="forms-table-wrap"><table className="hs-table compact"><thead><tr><th>{tr("Room")}</th><th>{tr("Type")}</th><th>{tr("Shared")}</th><th>{tr("Beds")}</th></tr></thead>
            <tbody>{(x.roomList || []).map((r) => <tr key={r.id}><td>{tr(r.label)}</td><td>{tr(r.type)}</td><td>{r.shared ? tr("Yes") : tr("No")}</td><td>{r.beds}</td></tr>)}{!(x.roomList || []).length && <tr><td colSpan={4} className="ops-muted">{tr("No rooms recorded — single-space unit.")}</td></tr>}</tbody></table></div>
      )}
      {tab === "Inventory" && (
        <>
          <p className="ops-muted">{tr("Feeds the check-in and check-out inspection and the damage price list.")}</p>
          <div className="forms-table-wrap"><table className="hs-table compact"><thead><tr><th>{tr("Asset tag")}</th><th>{tr("Item")}</th><th>{tr("Qty")}</th><th>{tr("Condition")}</th></tr></thead>
            <tbody>{items.map((it) => <tr key={it.id}><td>{it.tag}</td><td>{tr(it.item)}</td><td>{it.qty}</td><td>{editable && !it.id.startsWith("std-") ? <Select value={it.condition} onChange={(e) => { const reason = window.prompt(tr("Reason for the change")) || ""; const err = run((d) => editInventory(d, actor, it.id, { condition: e.target.value as never }, reason), tr("Saved")); if (err) setInv({ ...inv, err }) }}>{["Good", "Fair", "Damaged", "Missing"].map((c) => <option key={c} value={c}>{tr(c)}</option>)}</Select> : tr(it.condition)}</td></tr>)}
              {!items.length && <tr><td colSpan={4} className="ops-muted">{tr("Unfurnished — no inventory recorded.")}</td></tr>}</tbody></table></div>
          {items.some((i) => i.id.startsWith("std-")) && <p className="ops-muted">{tr("Standard list for this unit type until the real inventory is recorded.")}</p>}
          {editable && (
            <div className="hs-form-grid">
              <label className="hs-field">{tr("Item")}<input value={inv.item} onChange={(e) => setInv({ ...inv, item: e.target.value })} placeholder={tr("Bed, wardrobe, AC…")} /></label>
              <label className="hs-field">{tr("Qty")}<input type="number" min={1} value={inv.qty} onChange={(e) => setInv({ ...inv, qty: Number(e.target.value) })} /></label>
              <label className="hs-field">{tr("Condition")}<Select value={inv.condition} onChange={(e) => setInv({ ...inv, condition: e.target.value })}>{["Good", "Fair", "Damaged", "Missing"].map((c) => <option key={c} value={c}>{tr(c)}</option>)}</Select></label>
              <label className="hs-field">{tr("Asset tag")}<input value={inv.tag} onChange={(e) => setInv({ ...inv, tag: e.target.value })} /></label>
              <button className="ops-primary" onClick={() => { const err = run((d) => addInventory(d, actor, unit.id, { item: inv.item, qty: inv.qty, condition: inv.condition as never, tag: inv.tag }), tr("Item added")); setInv(err ? { ...inv, err } : { item: "", qty: 1, condition: "Good", tag: "", err: "" }) }}>{tr("Add item")}</button>
            </div>
          )}
          {inv.err && <p className="form-error">{inv.err}</p>}
        </>
      )}
      {tab === "Resident(s)" && (residents.length ? <div className="forms-table-wrap"><table className="hs-table compact"><thead><tr><th>{tr("Name")}</th><th>{tr("Employee no.")}</th><th>{tr("Position")}</th><th>{tr("Since")}</th><th>{tr("Space")}</th></tr></thead><tbody>{residents.map((r) => <tr key={r.id}><td>{r.name}</td><td>{r.kfmcId}</td><td>{r.position}</td><td>{day(r.arrival)}</td><td>{um(db.units.find((u) => u.id === r.unitId)!).bedLabel || name}</td></tr>)}</tbody></table></div> : <p className="ops-muted">{tr("No resident.")}</p>)}
      {tab === "Requests" && <List rows={reqs.map((q) => [q.ref, `${tr(q.kind)} · ${db.residents.find((r) => r.id === q.residentId)?.name || ""}`, tr(q.status)])} empty="No requests for this unit." />}
      {tab === "Maintenance" && <List rows={maint.map((q) => [q.ref, `${tr(q.category)} · ${q.description}`, tr(q.status)])} empty="No maintenance requests for this unit." />}
      {tab === "Utilities" && <List rows={bills.map((q) => [q.month, q.lines.map((l) => `${l.type} ${l.amount}`).join(" · "), q.paid ? tr("Paid") : tr("Unpaid")])} empty="No utility bills for this unit." />}
      {tab === "Inspections" && (insps.length ? insps.map((i) => <InspectionReport key={i.id} insp={i} db={db} />) : <p className="ops-muted">{tr("No check-in or check-out inspections recorded for this unit.")}</p>)}
      {tab === "History" && <AuditTable rows={db.audit.filter((a) => a.entityId === unit.id || a.ref === name || a.ref === x.code)} />}
    </PanelShell>
  )
}
function List({ rows, empty }: { rows: [string, string, string][]; empty: string }) {
  return rows.length ? <div className="forms-table-wrap"><table className="hs-table compact"><tbody>{rows.map((r, i) => <tr key={i}><td><strong>{r[0]}</strong></td><td>{r[1]}</td><td>{r[2]}</td></tr>)}</tbody></table></div> : <p className="ops-muted">{tr(empty)}</p>
}
function FlatBeds({ db, flat, onOpenBed }: { db: HousingDb; flat: Flat; onOpenBed?: (id: string) => void }) {
  const beds = db.units.filter((u) => um(u).flatId === flat.id)
  const rooms = [...new Set(beds.map((u) => um(u).roomLabel || "Bedroom 1"))]
  return (
    <div className="hm-rooms">
      {rooms.map((r) => (
        <div key={r} className="hm-room"><h4>{tr(r)} <small>{tr("shared")} · {beds.filter((u) => (um(u).roomLabel || "Bedroom 1") === r).length} {tr("beds")}</small></h4>
          {beds.filter((u) => (um(u).roomLabel || "Bedroom 1") === r).map((u) => { const s = bedStatus(u); return (
            <button key={u.id} className={`hm-bed ${s}`} onClick={() => onOpenBed?.(u.id)} disabled={!onOpenBed}><strong>{tr(um(u).bedLabel || "Bed")}</strong><span>{tr(s)}</span><small>{residentName(db, u.residentId) || "—"}</small></button>
          ) })}
        </div>
      ))}
    </div>
  )
}
function FlatDetail({ db, flat, actor, run, onClose, onOpenBed }: { db: HousingDb; flat: Flat; actor: Actor; run: (c: (d: HousingDb) => string, msg: string) => string; onClose: () => void; onOpenBed: (id: string) => void }) {
  const st = flatStatus(db, flat.id)
  const [reason, setReason] = useState("")
  const [err, setErr] = useState("")
  return (
    <PanelShell title={`${flat.label} · ${flat.code}`} eyebrow={tr("Bed-space room")} onClose={onClose}>
      <dl className="hs-dl"><dt>{tr("Status")}</dt><dd><b className="m-pill">{tr(st.replace(/ \(.*\)/, ""))}{st.includes("(") ? ` ${st.match(/\((.*)\)/)![1]}` : ""}</b></dd><dt>{tr("Bedrooms · bathrooms · area")}</dt><dd>{flat.bedrooms} · {flat.bathrooms} · {flat.area} m²</dd><dt>{tr("Furnished")}</dt><dd>{flat.furnished ? tr("Yes") : tr("No")}</dd></dl>
      <h3>{tr("Rooms & beds")}</h3>
      <p className="ops-muted">{tr("Allocation takes one bed, not the whole flat. The flat is Occupied only when every bed is taken.")}</p>
      <FlatBeds db={db} flat={flat} onOpenBed={onOpenBed} />
      {canMaster(actor.role, "deactivate", "flat") && (
        <div className="hm-state"><h3>{tr(isActive(flat) ? "Deactivate this flat" : "Reactivate this flat")}</h3>
          <label className="hs-field">{tr("Reason (required)")}<input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <button disabled={!reason.trim()} onClick={() => { const e = run((d) => setActive(d, actor, "flat", flat.id, !isActive(flat), reason), tr("Saved")); setErr(e); if (!e) onClose() }}>{tr(isActive(flat) ? "Deactivate" : "Reactivate")}</button>
          {err && <p className="form-error">{err}</p>}</div>
      )}
    </PanelShell>
  )
}

/* ───────────── Bulk import from the hospitals' Masterlist ───────────── */
const TEMPLATE_HEAD = ["Building code", "Floor", "Unit", "Type", "Bedrooms", "Bathrooms", "Area m2", "Max occupants", "Furnished", "Use", "Bed spaces"]
function ImportPanel({ db, actor, run, onClose }: { db: HousingDb; actor: Actor; run: (c: (d: HousingDb) => string, msg: string) => string; onClose: () => void }) {
  const [checks, setChecks] = useState<ImportCheck[] | null>(null)
  const [msg, setMsg] = useState("")
  async function template() {
    const XLSX = await import("xlsx")
    const b = M(db).buildings[0]
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([TEMPLATE_HEAD, [b?.code || "G38-A", "1", "150", "Single room", 1, 1, 22, 1, "Yes", "Staff", ""], [b?.code || "G38-A", "1", "151", "Bed-space room", 2, 1, 60, 4, "Yes", "Staff", 4]]), "Units")
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Building code", "Name", "Designation"], ...M(db).buildings.map((x) => [x.code, x.name_en, x.designation])]), "Building codes")
    XLSX.writeFile(wb, "Housing units import template.xlsx")
  }
  async function read(file: File) {
    const XLSX = await import("xlsx")
    const wb = XLSX.read(await file.arrayBuffer())
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]], { defval: "" })
    const parsed: ImportRow[] = rows.map((r, i) => ({ row: i + 2, building: String(r["Building code"] ?? ""), floor: String(r["Floor"] ?? ""), unit: String(r["Unit"] ?? "").trim(), type: String(r["Type"] ?? "").trim(), bedrooms: Number(r["Bedrooms"]) || 1, bathrooms: Number(r["Bathrooms"]) || 1, area: Number(r["Area m2"]) || 0, maxOcc: Number(r["Max occupants"]) || 1, furnished: /^y/i.test(String(r["Furnished"] ?? "")), use: String(r["Use"] || "Staff"), beds: Number(r["Bed spaces"]) || 0 }))
    setChecks(checkImport(db, parsed))
    setMsg("")
  }
  const bad = checks?.filter((c) => c.error) || []
  const good = checks?.filter((c) => !c.error) || []
  return (
    <PanelShell title={tr("Import units from Excel")} eyebrow={tr("Masterlist")} onClose={onClose} wide>
      <p className="ops-muted">{tr("Use the template. Every row needs an existing building code and floor; codes are generated from the parent and must be unique. Rows with errors are skipped.")}</p>
      <div className="forms-toolbar"><button onClick={template}><Icon name="report" size={14} /> {tr("Download template")}</button><label className="hs-upload"><Icon name="report" size={14} /> {tr("Choose file")}<input type="file" accept=".xlsx,.xls,.csv" data-testid="hm-import" onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} hidden /></label></div>
      {checks && (
        <>
          <p><b>{good.length}</b> {tr("ready to import")} · <b className={bad.length ? "hm-err" : ""}>{bad.length}</b> {tr("with errors")}</p>
          <div className="forms-table-wrap"><table className="hs-table compact"><thead><tr><th>{tr("Row")}</th><th>{tr("Building code")}</th><th>{tr("Floor")}</th><th>{tr("Unit")}</th><th>{tr("Type")}</th><th>{tr("Check")}</th></tr></thead>
            <tbody>{checks.map((c) => <tr key={c.row.row} className={c.error ? "hm-bad" : ""}><td>{c.row.row}</td><td>{c.row.building}</td><td>{c.row.floor}</td><td>{c.row.unit}</td><td>{c.row.type}</td><td>{c.error || tr("OK")}</td></tr>)}</tbody></table></div>
          <div className="forms-editor-foot"><button onClick={onClose}>{tr("Cancel")}</button><button className="ops-primary" disabled={!good.length} onClick={() => { let n = 0; const e = run((d) => { n = runImport(d, actor, checks); return n ? "" : "Nothing imported" }, `${good.length} ${tr("unit(s) imported")}`); setMsg(e || `${n} ${tr("unit(s) imported")}${bad.length ? ` · ${bad.length} ${tr("skipped")}` : ""}`); if (!e) setChecks(null) }}>{tr("Import")} {good.length}</button></div>
        </>
      )}
      {msg && <p className="ops-muted" data-testid="hm-import-msg">{msg}</p>}
    </PanelShell>
  )
}
export type { Site, Building, Designation }
