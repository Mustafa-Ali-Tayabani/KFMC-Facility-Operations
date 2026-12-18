import { PendingBadge, RowMenu } from "./ui"
/**
 * Support Services master data screens (build prompt, part 3.4): one generic list + form for every
 * entity (search, filters, empty state, detail, create / edit with reason / deactivate / confirm),
 * the Contractors screen with each contractor's contracts and documents, and Documents & Expiry.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react"
import Icon from "./Icon"
import Select from "./Select"
import { VerticalTabs } from "./ui/Tabs"
import { getLang, t as tr } from "./i18n"
import { PanelShell } from "./HousingExtras"
import { can } from "./permissions"
import {
  ENTITIES, confirmRow, createRow, deactivateRow, docDays, docStage, expiringDocs, loadMaster, maskIban, renewContract, updateRow,
  type EntityKey, type FieldDef, type SSMaster,
} from "./ss-master"
import type { Ctx } from "./SharedViews"

function useMaster(): SSMaster {
  const [db, setDb] = useState(loadMaster)
  useEffect(() => {
    const f = () => setDb(loadMaster())
    window.addEventListener("kfmc-ss", f)
    window.addEventListener("storage", f)
    return () => { window.removeEventListener("kfmc-ss", f); window.removeEventListener("storage", f) }
  }, [])
  return db
}
type Row = Record<string, unknown> & { id: string }
const optsOf = (f: FieldDef, db: SSMaster): [string, string][] => (typeof f.options === "function" ? f.options(db) : (f.options || []).map((o) => [o, o]))
const show = (f: FieldDef, v: unknown, db: SSMaster): string => {
  if (v === undefined || v === null || v === "") return "—"
  if (f.mask) return maskIban(String(v))
  if (f.type === "select" && typeof f.options === "function") return optsOf(f, db).find(([k]) => k === v)?.[1] || String(v)
  if (f.type === "number") return Number(v).toLocaleString("en")
  return String(v)
}
const arName = (r: Row) => (getLang() === "ar" ? (r.name_ar || r.title_ar) as string | undefined : undefined)
/** English mode never shows Arabic text: an Arabic field reads "recorded" / "missing" instead. */
/** "Pending KFMC…" values read as "—" plus a Pending badge (A7). */
const cell = (f: FieldDef, v: unknown, db: SSMaster): ReactNode => { const t = show(f, v, db); return /^pending kfmc/i.test(t.trim()) ? <>— <PendingBadge what={tr(f.label)} /></> : t }
const showField = (f: FieldDef, v: unknown, db: SSMaster) => (f.key.endsWith("_ar") && getLang() !== "ar" ? (v ? tr("Recorded") : tr("Missing")) : show(f, v, db))

/** Generic list for one entity. `fixed` pre-filters (e.g. a contractor's contracts). */
export function MasterTable({ ctx, entity, fixed, compact }: { ctx: Ctx; entity: EntityKey; fixed?: Record<string, string>; compact?: boolean }) {
  const db = useMaster()
  const def = ENTITIES[entity]
  const res = `ss.${entity}`
  const [q, setQ] = useState("")
  const [status, setStatus] = useState("All")
  const [parent, setParent] = useState("All")
  const [form, setForm] = useState<{ id?: string } | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const rows = (db[entity] as unknown as Row[]).filter((r) => !fixed || Object.entries(fixed).every(([k, v]) => r[k] === v))
  const parentField = def.fields.find((f) => f.key === "contractId" || f.key === "contractorId")
  const statuses = [...new Set(rows.map((r) => String(r.status ?? (r.active === false ? "Inactive" : r.active === true ? "Active" : ""))).filter(Boolean))]
  const list = rows.filter((r) => {
    const st = String(r.status ?? (r.active === false ? "Inactive" : "Active"))
    if (status !== "All" && st !== status) return false
    if (parent !== "All" && parentField && r[parentField.key] !== parent) return false
    return !q || JSON.stringify(r).toLowerCase().includes(q.toLowerCase())
  })
  const cols = def.fields.filter((f) => f.list && !(fixed && f.key in fixed))
  const open = rows.find((r) => r.id === openId)
  const kpiTotals = entity === "kpis" ? Object.entries(rows.reduce<Record<string, number>>((m, k) => ({ ...m, [String(k.contractId)]: (m[String(k.contractId)] || 0) + Number(k.weight) }), {})) : []
  return (
    <article className={compact ? "ss-mt compact" : "ops-panel ss-mt"}>
      {!compact && <header className="ss-mt-head"><h3>{tr(def.title)} · {list.length}</h3>{can(ctx.role, "create", res) && <button className="ops-primary" onClick={() => setForm({})}><Icon name="plus" size={14} /> {tr("Add")} {tr(def.singular)}</button>}</header>}
      {compact && can(ctx.role, "create", res) && <button className="hs-link" onClick={() => setForm({})}><Icon name="plus" size={13} /> {tr("Add")} {tr(def.singular)}</button>}
      {!compact && (
        <div className="forms-toolbar">
          <span className="forms-search"><Icon name="search" size={15} /><input placeholder={tr("Search")} value={q} onChange={(e) => setQ(e.target.value)} /></span>
          {statuses.length > 1 && <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label={tr("Status")}><option value="All">{tr("All statuses")}</option>{statuses.map((s) => <option key={s} value={s}>{tr(s)}</option>)}</Select>}
          {parentField && !fixed && <Select value={parent} onChange={(e) => setParent(e.target.value)} aria-label={tr(parentField.label)}><option value="All">{tr("All")} · {tr(parentField.label)}</option>{optsOf(parentField, db).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}
          {def.confirm && <span className="ops-muted">{tr("Only Confirmed lines are applied to money. Pending lines show a badge.")}</span>}
        </div>
      )}
      {(entity === "slas" || entity === "catalogue") && !compact && <p className="ops-muted ss-r4-note">{tr("The Service Desk takes each new request's response and resolution targets from here: the active catalogue category of the request, then the SLA target row for that category and the request's priority. Without a matching row, the fixed hours apply (Urgent 2 h, High 8 h, Normal 48 h). Requests already raised keep their targets.")}</p>}
      {kpiTotals.some(([, t]) => t !== 100) && <p className="form-error">{kpiTotals.filter(([, t]) => t !== 100).map(([c, t]) => `${db.contracts.find((x) => x.id === c)?.title_en || c}: ${t}%`).join(" · ")} — {tr("weights must total 100%")}</p>}
      <div className="forms-table-wrap"><table className="hs-table compact">
        <thead><tr>{cols.map((f) => <th key={f.key}>{tr(f.label)}</th>)}{def.confirm && <th>{tr("Confirmation")}</th>}{entity === "docs" && <th>{tr("Expiry alert")}</th>}<th aria-label={tr("Actions")} /></tr></thead>
        <tbody>
          {list.map((r) => (
            <tr key={r.id} className={`clickable ${r.status === "Inactive" || r.status === "Closed" || r.active === false ? "hm-off" : ""}`} onClick={() => setOpenId(r.id)}>
              {cols.map((f, i) => <td key={f.key}>{i === 0 ? <strong>{arName(r) && (f.key === "name_en" || f.key === "title_en") ? arName(r) : cell(f, r[f.key], db)}</strong> : f.key === "status" ? <b className={`m-pill ${r.status === "Active" || r.status === "Confirmed" ? "ok" : r.status === "Draft" || r.status === "Pending" ? "warn" : "bad"}`}>{tr(String(r.status))}</b> : cell(f, r[f.key], db)}</td>)}
              {def.confirm && <td><b className={`m-pill ${r.status === "Confirmed" ? "ok" : "warn"}`}>{tr(String(r.status))}</b></td>}
              {entity === "docs" && <td><DocBadge days={docDays(r as never)} /></td>}
              <td className="ui-row-actions" onClick={(e) => e.stopPropagation()}><RowMenu items={[
                { label: tr("Open"), onClick: () => setOpenId(r.id) },
                ...(can(ctx.role, "edit", res) ? [{ label: tr("Edit"), onClick: () => setForm({ id: r.id }) }] : []),
                ...(can(ctx.role, "edit", res) && r.status !== "Inactive" && r.active !== false ? [{ label: tr(def.softDelete === "none" ? "Delete" : "Deactivate"), danger: true, onClick: () => setOpenId(r.id) }] : []),
              ]} /></td>
            </tr>
          ))}
          {!list.length && <tr><td colSpan={cols.length + 3} className="ops-muted">{tr(rows.length ? "Nothing matches these filters." : "Nothing recorded yet.")}</td></tr>}
        </tbody>
      </table></div>
      {form && <RowForm ctx={ctx} entity={entity} db={db} row={form.id ? rows.find((r) => r.id === form.id) : undefined} fixed={fixed} onClose={() => setForm(null)} />}
      {open && !form && <RowDetail ctx={ctx} entity={entity} db={db} row={open} onClose={() => setOpenId(null)} onEdit={() => setForm({ id: open.id })} />}
    </article>
  )
}
export function DocBadge({ days }: { days: number }) {
  const stage = days < 0 ? "Expired" : days <= 7 ? "7 days" : days <= 14 ? "14 days" : days <= 30 ? "30 days" : "Valid"
  return <b className={`m-pill ${stage === "Valid" ? "ok" : stage === "Expired" || stage === "7 days" ? "bad" : "warn"}`}>{stage === "Valid" ? tr("Valid") : stage === "Expired" ? `${tr("Expired")} ${-days} ${tr("days ago")}` : `${tr("Expires in")} ${days} ${tr("days")}`}</b>
}

function RowDetail({ ctx, entity, db, row, onClose, onEdit }: { ctx: Ctx; entity: EntityKey; db: SSMaster; row: Row; onClose: () => void; onEdit: () => void }) {
  const def = ENTITIES[entity]
  const res = `ss.${entity}`
  const [reason, setReason] = useState("")
  const [err, setErr] = useState("")
  const [renew, setRenew] = useState({ end: "", value: String(row.value ?? ""), reason: "" })
  const actor = { role: ctx.role, person: ctx.person }
  const live = !(row.status === "Inactive" || row.status === "Closed" || row.active === false)
  return (
    <PanelShell title={String(arName(row) || row.name_en || row.title_en || row.item || row.category || row.name || row.code || row.number || row.type || row.requestType)} eyebrow={tr(def.singular)} onClose={onClose}>
      <dl className="hs-dl">{def.fields.map((f) => <><dt key={f.key + "t"}>{tr(f.label)}</dt><dd key={f.key}>{showField(f, row[f.key], db)}</dd></>)}{def.confirm && <><dt>{tr("Confirmation")}</dt><dd><b className={`m-pill ${row.status === "Confirmed" ? "ok" : "warn"}`}>{tr(String(row.status))}</b></dd></>}{entity === "contracts" && <><dt>{tr("Version")}</dt><dd>v{String(row.version)}{row.previousId ? ` · ${tr("renewal of")} ${row.previousId}` : ""}</dd></>}</dl>
      {entity === "contractors" && <><h3>{tr("Contracts")}</h3><MasterTable ctx={ctx} entity="contracts" fixed={{ contractorId: row.id }} compact /><h3>{tr("Documents")}</h3><MasterTable ctx={ctx} entity="docs" fixed={{ contractorId: row.id }} compact /></>}
      {entity === "contracts" && <><h3>{tr("Price list")}</h3><MasterTable ctx={ctx} entity="prices" fixed={{ contractId: row.id }} compact /><h3>{tr("Penalty table")}</h3><MasterTable ctx={ctx} entity="penalties" fixed={{ contractId: row.id }} compact /><h3>{tr("KPI definitions")}</h3><MasterTable ctx={ctx} entity="kpis" fixed={{ contractId: row.id }} compact />{row.dept === "Housekeeping" && <><h3>{tr("Manpower plan")}</h3><MasterTable ctx={ctx} entity="manpower" fixed={{ contractId: row.id }} compact /></>}</>}
      <div className="hm-actions">
        {live && can(ctx.role, "edit", res) && <button onClick={onEdit}><Icon name="clipboard" size={14} /> {tr("Edit")}</button>}
        {def.confirm && row.status === "Pending" && can(ctx.role, "approve", res) && <button className="ops-primary" onClick={() => { const e = confirmRow(entity, row.id, actor); if (e) setErr(e); else ctx.onToast(tr("Confirmed")) }}>{tr("Confirm (KFMC)")}</button>}
      </div>
      {entity === "contracts" && live && can(ctx.role, "edit", res) && (
        <div className="hm-state"><h3>{tr("Renew")}</h3><p className="ops-muted">{tr("Renewal creates a new version and keeps the old one.")}</p>
          <div className="hs-form-grid"><label className="hs-field">{tr("New end date")}<input type="date" value={renew.end} onChange={(e) => setRenew({ ...renew, end: e.target.value })} /></label><label className="hs-field">{tr("Value (SAR)")}<input type="number" value={renew.value} onChange={(e) => setRenew({ ...renew, value: e.target.value })} /></label><label className="hs-field">{tr("Reason (required)")}<input value={renew.reason} onChange={(e) => setRenew({ ...renew, reason: e.target.value })} /></label></div>
          <button disabled={!renew.end || !renew.reason.trim()} onClick={() => { const e = renewContract(row.id, renew.end, Number(renew.value) || 0, actor, renew.reason); if (e) setErr(e); else { ctx.onToast(tr("Contract renewed")); onClose() } }}>{tr("Renew contract")}</button></div>
      )}
      {live && can(ctx.role, "deactivate", res) && (
        <div className="hm-state"><h3>{tr(def.softDelete === "none" ? "Delete" : "Deactivate")}</h3>
          <label className="hs-field">{tr("Reason (required)")}<input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <button disabled={!reason.trim()} onClick={() => { const e = deactivateRow(entity, row.id, actor, reason); if (e) setErr(e); else { ctx.onToast(tr("Saved")); onClose() } }}>{tr(def.softDelete === "none" ? "Delete" : "Deactivate")}</button></div>
      )}
      {err && <p className="form-error">{err}</p>}
    </PanelShell>
  )
}

function RowForm({ ctx, entity, db, row, fixed, onClose }: { ctx: Ctx; entity: EntityKey; db: SSMaster; row?: Row; fixed?: Record<string, string>; onClose: () => void }) {
  const def = ENTITIES[entity]
  const [f, setF] = useState<Record<string, unknown>>(() => row ? { ...row } : { ...Object.fromEntries(def.fields.map((x) => [x.key, x.type === "select" ? optsOf(x, db)[0]?.[0] ?? "" : x.type === "number" ? 0 : ""])), ...fixed })
  const [reason, setReason] = useState("")
  const [err, setErr] = useState("")
  const actor = { role: ctx.role, person: ctx.person }
  const fields = def.fields.filter((x) => !(fixed && x.key in fixed) && (entity !== "contracts" || x.key !== "status" || row))
  function submit() {
    const vals: Record<string, unknown> = {}
    def.fields.forEach((x) => (vals[x.key] = x.type === "number" ? Number(f[x.key]) : f[x.key]))
    let e = ""
    if (row) {
      const patch = Object.fromEntries(Object.entries(vals).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(row[k])))
      e = updateRow(entity, row.id, patch, actor, reason)
    } else e = createRow(entity, { ...vals, ...(entity === "contracts" ? { status: "Draft" } : {}) }, actor)
    if (e) setErr(e)
    else { ctx.onToast(tr(row ? "Saved" : "Added")); onClose() }
  }
  return (
    <PanelShell title={`${tr(row ? "Edit" : "Add")} ${tr(def.singular)}`} eyebrow={tr(def.title)} onClose={onClose}>
      <div className="hs-form-grid">
        {fields.map((x) => (
          <label key={x.key} className="hs-field">{tr(x.label)}{x.required ? " *" : ""}
            {x.type === "select" ? <Select value={String(f[x.key] ?? "")} onChange={(e) => setF({ ...f, [x.key]: e.target.value })}>{optsOf(x, db).map(([k, l]) => <option key={k} value={k}>{tr(l)}</option>)}</Select>
              : x.type === "file" ? <span className="hs-upload"><Icon name="report" size={14} /> {String(f[x.key] || tr("Choose file"))}<input type="file" hidden onChange={(e) => e.target.files?.[0] && setF({ ...f, [x.key]: e.target.files[0].name })} /></span>
              : <input type={x.type === "number" ? "number" : x.type === "date" ? "date" : "text"} value={String(f[x.key] ?? "")} onChange={(e) => setF({ ...f, [x.key]: e.target.value })} />}
          </label>
        ))}
      </div>
      {row && <label className="hs-field">{tr("Reason for the change (required)")}<input value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
      {err && <p className="form-error">{err}</p>}
      <div className="forms-editor-foot"><button onClick={onClose}>{tr("Cancel")}</button><button className="ops-primary" disabled={Boolean(row) && !reason.trim()} onClick={submit}>{tr(row ? "Save changes" : "Add")}</button></div>
    </PanelShell>
  )
}

/* ───────────── Screens ───────────── */
export function ContractorsScreen({ ctx }: { ctx: Ctx }) { return <div className="hs-dash"><MasterTable ctx={ctx} entity="contractors" /></div> }
export function ContractsScreen({ ctx }: { ctx: Ctx }) { return <div className="hs-dash"><MasterTable ctx={ctx} entity="contracts" /></div> }
export function DocumentsScreen({ ctx }: { ctx: Ctx }) {
  useMaster()
  const list = expiringDocs()
  return (
    <div className="hs-dash">
      <div className="ops-metrics">
        {(["Expired", "7 days", "14 days", "30 days"] as const).map((s) => <div key={s} className="ops-panel"><small>{tr(s === "Expired" ? "Expired" : `Expiring within ${s}`)}</small><strong>{list.filter((x) => x.stage === s).length}</strong><b>{s === "Expired" ? tr("blocks the extract submission") : tr("alert sent")}</b></div>)}
      </div>
      <MasterTable ctx={ctx} entity="docs" />
    </div>
  )
}
const TABS: [EntityKey, string][] = [["prices", "Price lists"], ["manpower", "Manpower plan"], ["penalties", "Penalty tables"], ["kpis", "KPI definitions"], ["slas", "SLA targets"], ["catalogue", "Service catalogue"], ["teams", "Teams"]]
/** Contractors, contracts and documents have their own pages (S10): linked, not duplicated as tabs. */
const ELSEWHERE: [string, string][] = [["Contractors", "Contractors"], ["Contracts", "Contracts"], ["Documents & Expiry", "Documents & Expiry"]]
export function MasterDataScreen({ ctx }: { ctx: Ctx }) {
  const [tab, setTab] = useState<EntityKey>(() => (sessionStorage.getItem("kfmc-ss-md") as EntityKey) || "prices")
  const pick = (t: EntityKey) => { setTab(t); sessionStorage.setItem("kfmc-ss-md", t) }
  const tabs = useMemo(() => TABS.filter(([k]) => can(ctx.role, "view", `ss.${k}`)), [ctx.role])
  return (
    <div className="hs-dash">
      <VerticalTabs label="Master data" value={tab} onChange={pick} items={tabs}>
        <p className="ops-muted md-elsewhere">{tr("Also kept on their own pages")}: {ELSEWHERE.map(([page, label], i) => <span key={page}>{i > 0 && " · "}<button className="hs-link" onClick={() => ctx.onNavigate(page)}>{tr(label)}</button></span>)}</p>
        <MasterTable key={tab} ctx={ctx} entity={tabs.some(([k]) => k === tab) ? tab : "prices"} />
      </VerticalTabs>
    </div>
  )
}
export { docStage }
