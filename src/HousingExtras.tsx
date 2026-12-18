import UITabs, { VerticalTabs, useTabParam } from "./ui/Tabs"
import { PendingBadge, RowMenu } from "./ui"
/**
 * Housing screens and parts added by the fix & enhancement brief: inspections (B), make-ready (A),
 * maintenance requests and documents for residents (F, G), the HR handshake (E), reports (J),
 * rules & settings (C, D), the audit trail (I) and bilingual printing (H).
 */
import { toneOf } from "./ui/status"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import Icon from "./Icon"
import Select from "./Select"
import {
  R_COORD, R_HPRR, R_MAINT, R_PLAN, R_RESIDENT, R_SUP, OFFICIAL, docTypes, groups as allGroups, hrState, housingTerms, housingTermsAr, isLive, maintCategories, officialTitle, stagesFor, technicians, templateFor, unitKinds, unitName, unitKindOf,
  type DocType, type EligibilityRule, type HousingDb, type HousingRequest, type HousingSettings, type Inspection, type InspectionItem, type MaintCategory, type Movement, type Photo, type Unit, type UnitKind,
} from "./housing-data"
import { baselineFor, can, compareInspection, docStatus, jobCategories, slaOf, today, unitBuckets } from "./housing-rules"
import {
  MAKE_READY_ITEMS, answerQuery, assignMaint, checkoutUnit, completeMakeReady, confirmMaint, createMaint, fixMaint, hrReply, saveSettings, uploadDoc,
  type Actor, type CheckoutForm, type Out,
} from "./housing-service"
import { canMaster, gm, isActive, um } from "./housing-master"
import { t as tr } from "./i18n"
import { nm, groupNamed, hierarchy, siteOfGroup } from "./housing-r4-names"
import { closeNoResidentMaint } from "./housing-r4-unit"

const dayOrBlank = (iso?: string) => (iso ? day(iso) : undefined)
export const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—")
export const stamp = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
export const daysSince = (iso?: string) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)) : 0)
type Save = (db: HousingDb, msg: string) => void
/** Applies a service result: saves it, or returns the error for the caller to show. */
export function useApply(onSave: Save) {
  const [error, setError] = useState("")
  const apply = (out: Out, after?: () => void) => {
    if (out.error) {
      setError(out.error)
      return false
    }
    setError("")
    onSave(out.db, out.msg || "")
    after?.()
    return true
  }
  return { error, setError, apply }
}
export const ErrorLine = ({ text }: { text: string }) => (text ? <div className="form-error"><Icon name="alert" size={16} /> {text}</div> : null)

/* ───────────── Photos ───────────── */
export async function readThumb(file: File): Promise<Photo> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => {
      const i = new Image()
      i.onload = () => ok(i)
      i.onerror = bad
      i.src = url
    })
    const s = Math.min(1, 160 / Math.max(img.width, img.height))
    const c = document.createElement("canvas")
    c.width = Math.round(img.width * s)
    c.height = Math.round(img.height * s)
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height)
    return { name: file.name, thumb: c.toDataURL("image/jpeg", 0.6) }
  } catch {
    return { name: file.name }
  } finally {
    URL.revokeObjectURL(url)
  }
}
export function PhotoInput({ photos, onChange, label = "Photos" }: { photos: Photo[]; onChange: (p: Photo[]) => void; label?: string }) {
  return (
    <div className="hx-photos">
      <span>{label}</span>
      <div>
        {photos.map((p, i) => (
          <figure key={i} title={p.name}>
            {p.thumb ? <img src={p.thumb} alt={p.name} /> : <Icon name="camera" size={18} />}
            <button type="button" aria-label="Remove photo" onClick={() => onChange(photos.filter((_, j) => j !== i))}>×</button>
          </figure>
        ))}
        <label className="hx-photo-add">
          <Icon name="camera" size={16} /> Add photo
          <input type="file" accept="image/*" capture="environment" multiple hidden onChange={async (e) => {
            const files = [...(e.target.files || [])]
            e.target.value = ""
            onChange([...photos, ...(await Promise.all(files.map(readThumb)))])
          }} />
        </label>
      </div>
    </div>
  )
}
export const PhotoStrip = ({ photos }: { photos?: Photo[] }) => (photos?.length ? <div className="hx-photos ro"><div>{photos.map((p, i) => <figure key={i} title={p.name}>{p.thumb ? <img src={p.thumb} alt={p.name} /> : <small>{p.name}</small>}</figure>)}</div></div> : null)

/* ───────────── Inspection grid (feature B) ───────────── */
const CONDITIONS: InspectionItem["condition"][] = ["Good", "Fair", "Damaged", "Missing"]
export const blankItems = (u: Unit, base?: Inspection): InspectionItem[] => templateFor(u).map(([room, item]) => ({ room, item, condition: base?.items.find((b) => b.room === room && b.item === item)?.condition || "Good" }))
export function InspectionGrid({ items, onChange, baseline, readOnly }: { items: InspectionItem[]; onChange?: (i: InspectionItem[]) => void; baseline?: Inspection; readOnly?: boolean }) {
  const rooms = [...new Set(items.map((i) => i.room))]
  const set = (k: number, patch: Partial<InspectionItem>) => onChange?.(items.map((x, j) => (j === k ? { ...x, ...patch } : x)))
  return (
    <div className="hx-insp">
      {rooms.map((room) => (
        <section key={room}>
          <h4>{room}</h4>
          {items.map((it, k) => it.room !== room ? null : (
            <div key={it.item} className={`hx-insp-row c-${it.condition}`}>
              <span>{it.item}</span>
              {baseline && <small className="hx-base">Check-in: {baseline.items.find((b) => b.room === it.room && b.item === it.item)?.condition || "—"}</small>}
              {readOnly ? <b className={`m-pill ${it.condition === "Good" ? "ok" : it.condition === "Fair" ? "" : "bad"}`}>{it.condition}</b> : (
                <div className="hx-cond">{CONDITIONS.map((c) => <button type="button" key={c} className={it.condition === c ? `on c-${c}` : ""} onClick={() => set(k, { condition: c })}>{c}</button>)}</div>
              )}
              {!readOnly && it.condition !== "Good" && <input placeholder="Note" value={it.note || ""} onChange={(e) => set(k, { note: e.target.value })} />}
              {readOnly && it.note && <small>{it.note}</small>}
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}
export function MetersKeys({ meters, keys, onMeters, onKeys, readOnly }: { meters: { electricity: string; water: string }; keys: number; onMeters?: (m: { electricity: string; water: string }) => void; onKeys?: (n: number) => void; readOnly?: boolean }) {
  return (
    <div className="hs-form-grid">
      <label className="hs-field">Electricity meter (kWh)<input inputMode="numeric" disabled={readOnly} value={meters.electricity} onChange={(e) => onMeters?.({ ...meters, electricity: e.target.value })} /></label>
      <label className="hs-field">Water meter (m³)<input inputMode="numeric" disabled={readOnly} value={meters.water} onChange={(e) => onMeters?.({ ...meters, water: e.target.value })} /></label>
      <label className="hs-field">Keys handed over<input type="number" min={0} disabled={readOnly} value={keys} onChange={(e) => onKeys?.(Number(e.target.value) || 0)} /></label>
    </div>
  )
}
export function InspectionReport({ insp, db }: { insp: Inspection; db: HousingDb }) {
  const noted = insp.items.filter((i) => i.condition !== "Good")
  return (
    <div className="hx-report">
      <div className="hs-rp-head"><strong>{insp.kind} · {unitName(db, insp.unitId)}</strong><small>{stamp(insp.at)} · {insp.by}</small></div>
      <small>Meters: electricity {insp.meters.electricity || "—"} kWh · water {insp.meters.water || "—"} m³ · {insp.keys} key(s) · {insp.items.length} items checked{noted.length ? ` · ${noted.length} noted` : " · all good"}</small>
      {noted.length > 0 && <ul>{noted.map((i) => <li key={i.room + i.item}>{i.room} · {i.item}: <b>{i.condition}</b>{i.note ? ` — ${i.note}` : ""}</li>)}</ul>}
      {insp.result && <small>Charges: {[...insp.result.maintenance, ...insp.result.missing].join("; ") || "none"} · <b>SAR {insp.result.damage}</b>{insp.result.baselineId ? " · compared with the check-in" : " · no check-in baseline"}</small>}
      <small>Signed: {insp.residentSign ? `${insp.residentSign.by} (${day(insp.residentSign.at)})` : "resident —"} · {insp.supervisorSign ? `${insp.supervisorSign.by}, Housing Supervisor (${day(insp.supervisorSign.at)})` : "Housing Supervisor —"}</small>
      <PhotoStrip photos={insp.photos} />
    </div>
  )
}

/* ───────────── Check-out (8.3 maintenance or after a relocation) ───────────── */
export function CheckoutFields({ db, unit, residentId, onSubmit, submitLabel }: { db: HousingDb; unit: Unit; residentId?: string; onSubmit: (f: CheckoutForm) => void; submitLabel: string }) {
  const base = residentId ? baselineFor(db, unit.id, residentId) : undefined
  const [items, setItems] = useState(() => blankItems(unit, base))
  const [meters, setMeters] = useState({ electricity: "", water: "" })
  const [keys, setKeys] = useState(base?.keys ?? 2)
  const [photos, setPhotos] = useState<Photo[]>([])
  const [extra, setExtra] = useState({ maintenance: "", missing: "", damage: "" })
  const res = compareInspection(db, base, items, keys)
  const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean)
  const total = res.damage + (Number(extra.damage) || 0)
  return (
    <>
      {base ? <p className="ops-muted">Compared with the check-in of {day(base.at)} (signed by the resident and the Housing Supervisor). Only items worse than at check-in are charged.</p> : <div className="hs-outcome warn"><b className="m-pill warn">No baseline</b><span>No check-in inspection on record for this resident — every item is compared with “Good” and charges may be disputed.</span></div>}
      <InspectionGrid items={items} onChange={setItems} baseline={base} />
      <MetersKeys meters={meters} keys={keys} onMeters={setMeters} onKeys={setKeys} />
      <PhotoInput photos={photos} onChange={setPhotos} />
      <div className="hx-result">
        <strong>8.3 · Maintenance items</strong>
        <span>{res.maintenance.join(" · ") || "None"}</span>
        <strong>8.3 · Missing items</strong>
        <span>{res.missing.join(" · ") || "None"}</span>
        <strong>Damage value (price list)</strong>
        <span>SAR {res.damage}</span>
      </div>
      <details className="hx-more">
        <summary>Add other items not on the checklist</summary>
        <div className="hs-form-grid">
          <label className="hs-field">Other maintenance (one per line)<textarea value={extra.maintenance} onChange={(e) => setExtra({ ...extra, maintenance: e.target.value })} /></label>
          <label className="hs-field">Other missing (one per line)<textarea value={extra.missing} onChange={(e) => setExtra({ ...extra, missing: e.target.value })} /></label>
          <label className="hs-field">Extra value (SAR)<input type="number" min={0} value={extra.damage} onChange={(e) => setExtra({ ...extra, damage: e.target.value })} /></label>
        </div>
      </details>
      <footer className="hs-foot">
        <span className="ops-muted">Total damage value: <b>SAR {total}</b></span>
        <button className="ops-primary" onClick={() => onSubmit({ items, meters, keys, photos, extraMaintenance: lines(extra.maintenance), extraMissing: lines(extra.missing), extraDamage: Number(extra.damage) || 0 })}>{submitLabel}</button>
      </footer>
    </>
  )
}

/* ───────────── Make-ready checklist (feature A) ───────────── */
export function MakeReadyFields({ db, unit, actor, onSave, onDone }: { db: HousingDb; unit: Unit; actor: Actor; onSave: Save; onDone?: () => void }) {
  const [checklist, setChecklist] = useState<Record<string, { ok: boolean; note?: string }>>({})
  const [meters, setMeters] = useState({ electricity: "", water: "" })
  const [keys, setKeys] = useState(2)
  const [photos, setPhotos] = useState<Photo[]>([])
  const { error, apply } = useApply(onSave)
  const mr = unit.makeReady!
  const sla = db.settings.sla.makeready || 3
  const mine = actor.role === R_MAINT
  return (
    <div className="hx-mr">
      <p className="ops-muted">{mr.ref} · {mr.reason === "Move-in" ? `move-in for ${mr.requestRef}` : "turnover after move-out"} · started {stamp(mr.started)} · {daysSince(mr.started)} day(s) in make-ready · target {sla} working days</p>
      <div className="hx-checklist">
        {MAKE_READY_ITEMS.map((i) => (
          <label key={i} className={checklist[i]?.ok ? "on" : ""}>
            <input type="checkbox" disabled={!mine} checked={!!checklist[i]?.ok} onChange={(e) => setChecklist({ ...checklist, [i]: { ...checklist[i], ok: e.target.checked } })} />
            <span>{i}</span>
            <input placeholder="Note" disabled={!mine} value={checklist[i]?.note || ""} onChange={(e) => setChecklist({ ...checklist, [i]: { ok: !!checklist[i]?.ok, note: e.target.value } })} />
          </label>
        ))}
      </div>
      {mine ? (
        <>
          <MetersKeys meters={meters} keys={keys} onMeters={setMeters} onKeys={setKeys} />
          <PhotoInput photos={photos} onChange={setPhotos} label="Photos (at least one)" />
          <ErrorLine text={error} />
          <footer className="hs-foot"><button className="ops-primary" onClick={() => apply(completeMakeReady(db, actor, unit.id, { checklist, meters, keys, photos }), onDone)}>Unit ready · sign checklist</button></footer>
        </>
      ) : <small className="ops-muted">The Maintenance Supervisor completes the checklist with photos; the unit then becomes Ready.</small>}
    </div>
  )
}

/* ───────────── Unit work: make-ready, check-outs, evacuation inspections ───────────── */
export function UnitWorkView({ db, actor, onSave, onOpenRequest }: { db: HousingDb; actor: Actor; onSave: Save; onOpenRequest: (id: string) => void }) {
  const [tab, setTab] = useTabParam(["mr", "co", "evac"] as const, "mr")
  const [open, setOpen] = useState<string | null>(null)
  const { error, apply } = useApply(onSave)
  const mr = db.units.filter((u) => u.status === "Make-ready" && u.makeReady)
  const co = db.units.filter((u) => u.status === "Vacant – pending check-out")
  const evac = db.requests.filter((q) => q.kind === "Evacuation" && q.status === "In progress" && q.stage === 1)
  const unit = db.units.find((u) => u.id === open)
  return (
    <div className="ops-panel hs-flush">
      <UITabs value={tab} onChange={setTab} items={[["mr", "Make-ready", mr.length], ["co", "Check-out inspections", co.length], ["evac", "Evacuation inspections (8.3)", evac.length]]} />
      <div className="forms-list">
        {tab === "mr" && mr.map((u) => {
          const late = daysSince(u.makeReady!.started) > (db.settings.sla.makeready || 3) + 1
          return (
            <button key={u.id} className={`forms-row ${actor.role === R_MAINT ? "highlight" : ""}`} onClick={() => setOpen(u.id)}>
              <span className="forms-row-icon"><Icon name="wrench" size={17} /></span>
              <div><strong>{unitName(db, u.id)} · {u.makeReady!.ref}</strong><small>{u.makeReady!.reason === "Move-in" ? `Move-in · ${u.makeReady!.requestRef}` : "Turnover after move-out"} · {unitKindOf(u)} · {u.furnished ? "furnished" : "unfurnished"}</small><small>{daysSince(u.makeReady!.started)} day(s) in make-ready</small></div>
              {late && <b className="forms-flag">Over target</b>}
              <Icon name="chevron" size={15} />
            </button>
          )
        })}
        {tab === "co" && co.map((u) => (
          <button key={u.id} className="forms-row highlight" onClick={() => setOpen(u.id)}>
            <span className="forms-row-icon"><Icon name="clipboard" size={17} /></span>
            <div><strong>{unitName(db, u.id)}</strong><small>Vacated by {db.residents.find((r) => r.id === u.lastResidentId)?.name || "previous resident"} · {daysSince(u.since)} day(s) ago</small></div>
            <Icon name="chevron" size={15} />
          </button>
        ))}
        {tab === "evac" && evac.map((q) => (
          <button key={q.id} className="forms-row highlight" onClick={() => onOpenRequest(q.id)}>
            <span className="forms-row-icon"><Icon name="logout" size={17} /></span>
            <div><strong>{q.ref} · {db.residents.find((r) => r.id === q.residentId)?.name}</strong><small>{q.currentUnit || unitName(db, db.residents.find((r) => r.id === q.residentId)?.unitId)} · last working day {day(q.lastWorkingDay)}</small><small>{slaOf(db, q)?.label}</small></div>
            <Icon name="chevron" size={15} />
          </button>
        ))}
        {((tab === "mr" && !mr.length) || (tab === "co" && !co.length) || (tab === "evac" && !evac.length)) && <div className="forms-empty"><Icon name="check" size={22} /><strong>Nothing waiting</strong></div>}
      </div>
      {unit && (
        <PanelShell title={unitName(db, unit.id)} eyebrow={unit.status === "Make-ready" ? "Make-ready checklist" : "Check-out inspection"} onClose={() => setOpen(null)}>
          {unit.status === "Make-ready" ? <MakeReadyFields db={db} unit={unit} actor={actor} onSave={onSave} onDone={() => setOpen(null)} /> : can(actor.role, "checkout.inspect") ? (
            <>
              <CheckoutFields db={db} unit={unit} residentId={unit.lastResidentId} submitLabel="Sign check-out · start make-ready" onSubmit={(f) => apply(checkoutUnit(db, actor, unit.id, f), () => setOpen(null))} />
              <ErrorLine text={error} />
            </>
          ) : <p className="ops-muted">Check-out inspections are done by the Housing Supervisor or the Maintenance Supervisor.</p>}
        </PanelShell>
      )}
    </div>
  )
}

export function PanelShell({ title, eyebrow, onClose, children, wide, label }: { title: ReactNode; eyebrow?: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; label?: string }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    document.addEventListener("keydown", key)
    return () => document.removeEventListener("keydown", key)
  }, [onClose])
  return (
    <div className="ops-modal-backdrop" onClick={onClose}>
      <section className={`ops-modal hs-panel ${wide ? "hx-wide" : ""}`} role="dialog" aria-modal="true" aria-label={label || (typeof title === "string" ? title : undefined)} onClick={(e) => e.stopPropagation()}>
        <header>
          <div>{eyebrow && <span className="eyebrow">{eyebrow}</span>}<h2>{title}</h2></div>
          <button onClick={onClose} aria-label="Close">×</button>
        </header>
        {children}
      </section>
    </div>
  )
}

/* ───────────── Maintenance requests (feature F) ───────────── */
const SLOTS = ["Morning (8–12)", "Afternoon (12–4)", "Evening (4–8)", "Any time"]
export function MaintenanceView({ db, actor, onSave }: { db: HousingDb; actor: Actor; onSave: Save }) {
  const me = db.residents.find((r) => r.name === actor.person)
  const resident = actor.role === R_RESIDENT
  const [filter, setFilter] = useState<"open" | "all">("open")
  const [creating, setCreating] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const list = db.maintenance.filter((m) => (!resident || m.residentId === me?.id) && (filter === "all" || m.status !== "Closed")).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const open = db.maintenance.find((m) => m.id === openId)
  return (
    <div>
      <div className="forms-toolbar">
        <div className="forms-filter">
          <button className={filter === "open" ? "active" : ""} onClick={() => setFilter("open")}>Open</button>
          <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>All</button>
        </div>
        {can(actor.role, "maintenance.create") && me?.unitId && <button className="ops-primary" onClick={() => setCreating(true)}><Icon name="plus" size={14} /> New maintenance request</button>}
      </div>
      <div className="forms-list">
        {list.map((m) => {
          const r = db.residents.find((x) => x.id === m.residentId)
          const mine = (actor.role === R_MAINT && m.status !== "Closed" && m.status !== "Fixed") || (resident && m.status === "Fixed")
          return (
            <button key={m.id} className={`forms-row ${mine ? "highlight" : ""}`} onClick={() => setOpenId(m.id)}>
              <span className="forms-row-icon"><Icon name="wrench" size={17} /></span>
              <div><strong>{m.ref} · {m.category}{resident ? "" : ` · ${r?.name || tr("No resident")}`}</strong><small>{m.description}</small><small>{unitName(db, m.unitId)} · {stamp(m.createdAt)}{m.technician ? ` · ${m.technician}` : ""}</small></div>
              <MaintSteps status={m.status} />
              <Icon name="chevron" size={15} />
            </button>
          )
        })}
        {!list.length && <div className="forms-empty"><Icon name="check" size={22} /><strong>No maintenance requests</strong></div>}
      </div>
      {creating && <NewMaint db={db} actor={actor} onSave={onSave} onClose={() => setCreating(false)} />}
      {open && <MaintPanel db={db} m={open} actor={actor} onSave={onSave} onClose={() => setOpenId(null)} />}
    </div>
  )
}
const MAINT_FLOW = ["Submitted", "Assigned", "Fixed", "Closed"] as const
const MaintSteps = ({ status }: { status: string }) => <span className="hx-steps">{MAINT_FLOW.map((s, i) => <i key={s} className={MAINT_FLOW.indexOf(status as "Submitted") >= i ? "on" : ""} title={s} />)}<b className={`m-pill ${toneOf(status)}`}>{status}</b></span>
function NewMaint({ db, actor, onSave, onClose }: { db: HousingDb; actor: Actor; onSave: Save; onClose: () => void }) {
  const [f, setF] = useState<{ category: MaintCategory; description: string; slot: string; photos: Photo[] }>({ category: "AC", description: "", slot: SLOTS[0], photos: [] })
  const { error, apply } = useApply(onSave)
  return (
    <PanelShell title="New maintenance request" eyebrow="Routed to the Maintenance Supervisor" onClose={onClose}>
      <div className="hx-cats">{maintCategories.map((c) => <button key={c} type="button" className={f.category === c ? "on" : ""} onClick={() => setF({ ...f, category: c })}>{c}</button>)}</div>
      <label className="hs-field">What is wrong?<textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="e.g. Bedroom AC is leaking water" /></label>
      <label className="hs-field">Preferred time<Select value={f.slot} onChange={(e) => setF({ ...f, slot: e.target.value })}>{SLOTS.map((s) => <option key={s}>{s}</option>)}</Select></label>
      <PhotoInput photos={f.photos} onChange={(photos) => setF({ ...f, photos })} />
      <ErrorLine text={error} />
      <footer className="hs-foot"><button onClick={onClose}>Cancel</button><button className="ops-primary" onClick={() => apply(createMaint(db, actor, f), onClose)}>Submit</button></footer>
    </PanelShell>
  )
}
function MaintPanel({ db, m, actor, onSave, onClose }: { db: HousingDb; m: HousingDb["maintenance"][number]; actor: Actor; onSave: Save; onClose: () => void }) {
  const [tech, setTech] = useState(m.technician || "")
  const [note, setNote] = useState("")
  const [rating, setRating] = useState(0)
  const { error, apply } = useApply(onSave)
  const r = db.residents.find((x) => x.id === m.residentId)
  return (
    <PanelShell title={`${m.ref} · ${m.category}`} eyebrow={`${unitName(db, m.unitId)} · ${r?.name || tr("No resident")}`} onClose={onClose}>
      <MaintSteps status={m.status} />
      <p>{m.description}</p>
      <small className="ops-muted">Preferred time: {m.slot}{m.technician ? ` · technician ${m.technician}` : ""}</small>
      <PhotoStrip photos={m.photos} />
      <ol className="hx-log">{m.log.map((l, i) => <li key={i}><b>{l.text}</b><small>{l.by} · {stamp(l.at)}</small></li>)}</ol>
      {m.rating && <p>Rating: {"★".repeat(m.rating)}{"☆".repeat(5 - m.rating)}{m.feedback ? ` · “${m.feedback}”` : ""}</p>}
      {actor.role === R_MAINT && (m.status === "Submitted" || m.status === "Assigned") && (
        <div className="hs-action">
          <label className="hs-field">Technician<Select value={tech} onChange={(e) => setTech(e.target.value)}><option value="">Choose…</option>{technicians.map((t) => <option key={t}>{t}</option>)}</Select></label>
          {m.status === "Assigned" && <input className="hs-note" placeholder="What was done (required to mark fixed)" value={note} onChange={(e) => setNote(e.target.value)} />}
          <footer className="hs-foot">
            <button onClick={() => apply(assignMaint(db, actor, m.id, tech))} disabled={!tech || tech === m.technician}>{m.technician ? "Reassign" : "Assign"}</button>
            {m.status === "Assigned" && <button className="ops-primary" onClick={() => apply(fixMaint(db, actor, m.id, note), onClose)}>Mark fixed</button>}
          </footer>
        </div>
      )}
      {!m.residentId && m.status === "Fixed" && (actor.role === R_MAINT || canMaster(actor.role, "edit", "unit")) && (
        <div className="hs-action">
          <h3>{tr("No resident to confirm — check the fix and close")}</h3>
          <input className="hs-note" placeholder={tr("How was the fix checked? (required)")} value={note} onChange={(e) => setNote(e.target.value)} />
          <footer className="hs-foot"><button className="ops-primary" onClick={() => apply(closeNoResidentMaint(db, actor, m.id, note), onClose)}>{tr("Close request")}</button></footer>
        </div>
      )}
      {actor.role === R_RESIDENT && m.status === "Fixed" && (
        <div className="hs-action">
          <h3>Is it fixed?</h3>
          <div className="hx-stars">{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" className={rating >= n ? "on" : ""} aria-label={`${n} stars`} onClick={() => setRating(n)}>★</button>)}</div>
          <input className="hs-note" placeholder="Comment (required if not fixed)" value={note} onChange={(e) => setNote(e.target.value)} />
          <footer className="hs-foot">
            <button onClick={() => apply(confirmMaint(db, actor, m.id, false, 0, note), onClose)}>Not fixed — reopen</button>
            <button className="ops-primary" onClick={() => apply(confirmMaint(db, actor, m.id, true, rating, note), onClose)}>Confirm fixed &amp; close</button>
          </footer>
        </div>
      )}
      <ErrorLine text={error} />
    </PanelShell>
  )
}

/* ───────────── Documents (features F, G) ───────────── */
export function DocsSection({ db, residentId, actor, onSave }: { db: HousingDb; residentId: string; actor: Actor; onSave?: Save }) {
  const [adding, setAdding] = useState<DocType | null>(null)
  const [f, setF] = useState({ number: "", expiry: "", fileName: "" })
  const { error, apply } = useApply(onSave || (() => {}))
  const r = db.residents.find((x) => x.id === residentId)
  const canEdit = onSave && can(actor.role, "docs.manage") && (actor.role !== R_RESIDENT || r?.name === actor.person)
  return (
    <div className="hx-docs">
      {docTypes.map((t) => {
        const s = docStatus(db, residentId, t)
        return (
          <div key={t} className={`hx-doc s-${s.state}`}>
            <Icon name="clipboard" size={16} />
            <span><strong>{t}</strong><small>{s.doc ? `${s.doc.number} · expires ${day(s.doc.expiry)} · ${s.doc.fileName}` : "Not uploaded"}</small></span>
            <b className={`m-pill ${s.state === "Valid" ? "ok" : s.state === "Expiring" ? "warn" : s.state === "Expired" ? "bad" : ""}`}>{s.state === "Expiring" ? `Expires in ${s.days} days` : s.state}</b>
            {canEdit && <button className="hs-link" onClick={() => { setAdding(t); setF({ number: "", expiry: "", fileName: "" }) }}>{s.doc ? "Renew" : "Upload"}</button>}
          </div>
        )
      })}
      {adding && (
        <div className="hs-action">
          <h3>{adding} · upload</h3>
          <div className="hs-form-grid">
            <label className="hs-field">Document number<input value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} /></label>
            <label className="hs-field">Expiry date<input type="date" value={f.expiry} onChange={(e) => setF({ ...f, expiry: e.target.value })} /></label>
            <label className="hs-field">File (photo or PDF)<input type="file" accept="image/*,.pdf" onChange={(e) => setF({ ...f, fileName: e.target.files?.[0]?.name || "" })} /></label>
          </div>
          <ErrorLine text={error} />
          <footer className="hs-foot"><button onClick={() => setAdding(null)}>Cancel</button><button className="ops-primary" onClick={() => apply(uploadDoc(db, actor, residentId, { type: adding, ...f }), () => setAdding(null))}>Save document</button></footer>
        </div>
      )}
    </div>
  )
}
export function DocumentsView({ db, actor, onSave }: { db: HousingDb; actor: Actor; onSave: Save }) {
  const me = db.residents.find((r) => r.name === actor.person)
  if (!me) return <p className="ops-muted">Resident profile not found.</p>
  return (
    <div className="ops-panel">
      <p className="ops-muted">Keep your iqama valid at all times. Family units also need the family card and the marriage certificate (Housing terms 8.10 §2). You get a reminder 30 days before a document expires.</p>
      <DocsSection db={db} residentId={me.id} actor={actor} onSave={onSave} />
    </div>
  )
}

/* ───────────── HR handshake (feature E) ───────────── */
export const hrTone = (s: string) => toneOf(s)
export function HrInboxView({ db, actor, onSave }: { db: HousingDb; actor: Actor; onSave: Save }) {
  const [tab, setTab] = useState<"Sent" | "Queried" | "Acknowledged" | "All">("Sent")
  const [picked, setPicked] = useState<string[]>([])
  const [query, setQuery] = useState<{ ids: string[]; text: string } | null>(null)
  const { error, apply } = useApply(onSave)
  const rows = db.movements.filter((m) => m.sentToHR && (tab === "All" || hrState(m) === tab)).sort((a, b) => (b.sentToHR || "").localeCompare(a.sentToHR || ""))
  const r = (m: Movement) => db.residents.find((x) => x.id === m.residentId)
  async function exportXlsx() {
    const XLSX = await import("xlsx")
    const sheet = [["REF#", "Name", "Employee No.", "Type", "Date", "From", "To", "Sent to HR", "HR status", "Damage (SAR)", "Clearance", "Query / comment"], ...rows.map((m) => [m.refNo, r(m)?.name, r(m)?.kfmcId, m.type, m.date, m.from, m.to, m.sentToHR, hrState(m), m.damageValue ?? "", m.clearance || "", m.hr?.comment || ""])]
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheet), "Housing movements")
    XLSX.writeFile(wb, `Housing movements for HR ${today()}.xlsx`)
  }
  const canAck = can(actor.role, "hr.ack")
  return (
    <div className="ops-panel hs-flush">
      <div className="forms-toolbar">
        <div className="forms-filter">
          {(["Sent", "Queried", "Acknowledged", "All"] as const).map((t) => <button key={t} className={tab === t ? "active" : ""} onClick={() => { setTab(t); setPicked([]) }}>{t === "Sent" ? "To acknowledge" : t} · {t === "All" ? db.movements.filter((m) => m.sentToHR).length : db.movements.filter((m) => m.sentToHR && hrState(m) === t).length}</button>)}
        </div>
        {canAck && picked.length > 0 && <button className="ops-primary" onClick={() => apply(hrReply(db, actor, picked, "Acknowledged"), () => setPicked([]))}>Acknowledge {picked.length}</button>}
        {canAck && picked.length > 0 && <button onClick={() => setQuery({ ids: picked, text: "" })}>Query {picked.length}</button>}
        <button onClick={exportXlsx}><Icon name="report" size={14} /> Export for payroll (.xlsx)</button>
      </div>
      <ErrorLine text={error} />
      <div className="forms-table-wrap">
        <table className="hs-table compact">
          <thead><tr>{canAck && <th />}<th>REF#</th><th>Resident</th><th>Type</th><th>Date</th><th>From → To</th><th>Exit clearance</th><th>Sent</th><th>HR status</th>{canAck && <th />}</tr></thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id}>
                {canAck && <td>{hrState(m) !== "Acknowledged" && <input type="checkbox" aria-label={`Select ${m.refNo}`} checked={picked.includes(m.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, m.id] : picked.filter((x) => x !== m.id))} />}</td>}
                <td><strong>{m.refNo}</strong>{m.ref && <small>{m.ref}</small>}</td>
                <td>{r(m)?.name}<small>{r(m)?.kfmcId} · {r(m)?.position}</small></td>
                <td><b className={`m-pill ${m.type === "Exit" || m.type === "Live-Out" ? "bad" : m.type === "Relocation" ? "warn" : "ok"}`}>{m.type}</b></td>
                <td className="hs-nowrap">{day(m.date)}</td>
                <td>{m.from} → {m.to}</td>
                <td>{m.type === "Exit" || m.type === "Live-Out" ? <>{m.clearance || "—"}{m.damageValue !== undefined && <small>Damage SAR {m.damageValue}</small>}</> : "—"}</td>
                <td className="hs-nowrap">{day(m.sentToHR)}</td>
                <td><b className={`m-pill ${hrTone(hrState(m))}`}>{hrState(m)}</b>{m.hr && <small>{m.hr.by} · {day(m.hr.at)}{m.hr.comment ? ` · “${m.hr.comment}”` : ""}</small>}</td>
                {canAck && <td className="hs-row-actions">{hrState(m) !== "Acknowledged" && <><button onClick={() => apply(hrReply(db, actor, [m.id], "Acknowledged"))}>Acknowledge</button><button onClick={() => setQuery({ ids: [m.id], text: "" })}>Query</button></>}</td>}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={10} className="ops-muted">Nothing here.</td></tr>}
          </tbody>
        </table>
      </div>
      {query && (
        <PanelShell title={`Query ${query.ids.length} record${query.ids.length === 1 ? "" : "s"}`} eyebrow="Recruitment Office → Housing Coordinator" onClose={() => setQuery(null)}>
          <label className="hs-field">Question for Housing<textarea value={query.text} onChange={(e) => setQuery({ ...query, text: e.target.value })} /></label>
          <ErrorLine text={error} />
          <footer className="hs-foot"><button onClick={() => setQuery(null)}>Cancel</button><button className="ops-primary" onClick={() => apply(hrReply(db, actor, query.ids, "Queried", query.text), () => { setQuery(null); setPicked([]) })}>Send query</button></footer>
        </PanelShell>
      )}
    </div>
  )
}
export function AnswerQuery({ db, m, actor, onSave }: { db: HousingDb; m: Movement; actor: Actor; onSave: Save }) {
  const [text, setText] = useState("")
  const { error, apply } = useApply(onSave)
  return (
    <div className="hx-answer">
      <input placeholder="Answer HR" value={text} onChange={(e) => setText(e.target.value)} />
      <button className="hs-link" onClick={() => apply(answerQuery(db, actor, m.id, text))}>Answer &amp; re-send</button>
      {error && <small className="hs-field-error">{error}</small>}
    </div>
  )
}
export function HrDashboard({ db, onNavigate }: { db: HousingDb; onNavigate: (m: string) => void }) {
  const sent = db.movements.filter((m) => m.sentToHR)
  const count = (s: string) => db.movements.filter((m) => hrState(m) === s).length
  const exits = db.movements.filter((m) => (m.type === "Exit" || m.type === "Live-Out") && m.damageValue !== undefined).slice(0, 8)
  return (
    <div className="hs-dash">
      <div className="ops-metrics">
        {[["To acknowledge", count("Sent"), "Sent by Housing, not yet acknowledged", "inbox"], ["Queried", count("Queried"), "Waiting for Housing's answer", "alert"], ["Acknowledged", count("Acknowledged"), `${sent.length} received in total`, "check"], ["Not sent yet", db.movements.filter((m) => m.status === "COMP" && !m.sentToHR).length, "Completed movements Housing has not sent", "clock"]].map(([l, v, n, i]) => (
          <button key={String(l)} className="ops-panel" onClick={() => onNavigate("HR Inbox")}><span><Icon name={i as "inbox"} size={17} /></span><small>{l}</small><strong>{v}</strong><b>{n}</b></button>
        ))}
      </div>
      <article className="ops-panel">
        <span className="eyebrow">Exit clearance</span>
        <h2>Exits and live-outs with damage values</h2>
        <div className="forms-table-wrap"><table className="hs-table compact">
          <thead><tr><th>REF#</th><th>Resident</th><th>Unit</th><th>Date</th><th>Damage</th><th>Clearance</th><th>HR status</th></tr></thead>
          <tbody>{exits.map((m) => <tr key={m.id}><td>{m.refNo}</td><td>{db.residents.find((r) => r.id === m.residentId)?.name}</td><td>{m.from}</td><td>{day(m.date)}</td><td>SAR {m.damageValue}</td><td>{m.clearance}</td><td><b className={`m-pill ${hrTone(hrState(m))}`}>{hrState(m)}</b></td></tr>)}
            {!exits.length && <tr><td colSpan={7} className="ops-muted">No exits with clearance records yet — they appear when an evacuation (8.3) completes.</td></tr>}</tbody>
        </table></div>
      </article>
    </div>
  )
}

/* ───────────── Maintenance Supervisor dashboard ───────────── */
export function MaintDashboard({ db, onNavigate }: { db: HousingDb; onNavigate: (m: string) => void }) {
  const mr = db.units.filter((u) => u.status === "Make-ready")
  const late = mr.filter((u) => u.makeReady && daysSince(u.makeReady.started) > (db.settings.sla.makeready || 3) + 1)
  const co = db.units.filter((u) => u.status === "Vacant – pending check-out")
  const evac = db.requests.filter((q) => q.kind === "Evacuation" && q.status === "In progress" && q.stage === 1)
  const mt = db.maintenance.filter((m) => m.status === "Submitted" || m.status === "Assigned")
  return (
    <div className="hs-dash">
      <div className="ops-metrics">
        {[["Make-ready", mr.length, `${late.length} over the ${db.settings.sla.makeready || 3}-day target`, "Unit Work", "wrench"], ["Check-out inspections", co.length, "Units vacated after relocation", "Unit Work", "clipboard"], ["Evacuation inspections", evac.length, "Form 8.3 · maintenance", "Unit Work", "logout"], ["Maintenance requests", mt.length, `${mt.filter((m) => m.status === "Submitted").length} not assigned yet`, "Maintenance", "wrench"]].map(([l, v, n, t, i]) => (
          <button key={String(l)} className="ops-panel" onClick={() => onNavigate(String(t))}><span><Icon name={i as "wrench"} size={17} /></span><small>{l}</small><strong>{v}</strong><b>{n}</b></button>
        ))}
      </div>
      <article className="ops-panel">
        <span className="eyebrow">My tasks</span>
        <div className="forms-list">
          {[...mr.map((u) => ({ k: u.id, t: `Make-ready · ${unitName(db, u.id)}`, s: `${u.makeReady?.ref} · ${daysSince(u.makeReady?.started)} day(s)`, to: "Unit Work" })), ...evac.map((q) => ({ k: q.id, t: `Evacuation inspection · ${q.ref}`, s: slaOf(db, q)?.label || "", to: "Unit Work" })), ...mt.map((m) => ({ k: m.id, t: `${m.ref} · ${m.category}`, s: `${unitName(db, m.unitId)} · ${m.status}`, to: "Maintenance" }))].map((x) => (
            <button key={x.k} className="forms-row" onClick={() => onNavigate(x.to)}><span className="forms-row-icon"><Icon name="wrench" size={16} /></span><div><strong>{x.t}</strong><small>{x.s}</small></div><Icon name="chevron" size={15} /></button>
          ))}
        </div>
      </article>
    </div>
  )
}

/* ───────────── Reports (feature J) ───────────── */
async function exportSheet(name: string, rows: (string | number)[][]) {
  const XLSX = await import("xlsx")
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name.slice(0, 30))
  XLSX.writeFile(wb, `${name} ${today()}.xlsx`)
}
function ReportTable({ title, eyebrow, head, rows, note }: { title: string; eyebrow: string; head: string[]; rows: (string | number)[][]; note?: string }) {
  return (
    <article className="ops-panel">
      <div className="hx-report-head">
        <div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2></div>
        <button onClick={() => exportSheet(title, [head, ...rows])}><Icon name="report" size={14} /> Export (.xlsx)</button>
      </div>
      {note && <p className="ops-muted">{note}</p>}
      <div className="forms-table-wrap"><table className="hs-table compact"><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}{!rows.length && <tr><td colSpan={head.length} className="ops-muted">No data yet.</td></tr>}</tbody></table></div>
    </article>
  )
}
const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : 0)
export function ReportsView({ db }: { db: HousingDb }) {
  const r = useMemo(() => {
    const groupOfUnit = (id?: string) => db.units.find((u) => u.id === id)?.group
    // Occupancy trend: today's occupied staff units, rolled back through the movements of each week.
    const weeks = Array.from({ length: 8 }, (_, i) => new Date(Date.now() - (7 - i) * 7 * 86400000))
    // Rows follow the hierarchy codes (site → group → building); deactivated records drop out.
    const liveGroups = db.groups.filter((g) => isActive(gm(g)))
    const gLabel = (g: HousingDb["groups"][number]) => `${siteOfGroup(db, g)?.code || ""} › ${g.id} · ${nm(groupNamed(g))}`
    const trend = liveGroups.map((g) => {
      const staff = db.units.filter((u) => u.group === g.id && isLive(u) && isActive(um(u)))
      const occ = staff.filter((u) => u.status === "Occupied").length
      const cols = weeks.map((w) => {
        const after = db.movements.filter((m) => new Date(m.date) > w)
        const n = occ - after.filter((m) => groupOfUnit(m.toUnitId) === g.id).length + after.filter((m) => groupOfUnit(m.fromUnitId) === g.id).length
        return staff.length ? `${Math.round((n / staff.length) * 100)}%` : "—"
      })
      return [gLabel(g), staff.length, ...cols]
    })
    const buildings = hierarchy(db).flatMap(({ site, groups }) => groups.flatMap(({ group: g, buildings: bs }) => bs.map((b) => {
      const b2 = unitBuckets(db.units.filter((u) => um(u).buildingId === b.id))
      return [site.code, g.id, b.code, nm(b), b2.staff, b2.occupied, b2.vacant, b2.reserved, b2.maintenance, b2.other, b2.staff ? `${Math.round((b2.occupied / b2.staff) * 100)}%` : "—"]
    })))
    const vacantUnits = db.units.filter((u) => isLive(u) && isActive(um(u)) && u.status !== "Occupied" && u.status !== "Reserved")
    const aging = liveGroups.map((g) => {
      const us = vacantUnits.filter((u) => u.group === g.id).map((u) => daysSince(u.since))
      return [gLabel(g), us.filter((d) => d <= 7).length, us.filter((d) => d > 7 && d <= 30).length, us.filter((d) => d > 30 && d <= 90).length, us.filter((d) => d > 90).length, avg(us)]
    })
    const turn = (["Move-in", "Turnover"] as const).map((reason) => {
      const xs = db.turnarounds.filter((t) => t.reason === reason).map((t) => (new Date(t.done).getTime() - new Date(t.started).getTime()) / 86400000)
      return [reason, xs.length, avg(xs), xs.length ? Math.round(Math.max(...xs) * 10) / 10 : 0, db.units.filter((u) => u.makeReady?.reason === reason).length]
    })
    const stageDays = new Map<string, number[]>()
    const byRole = new Map<string, { approved: number; returned: number; rejected: number }>()
    db.requests.forEach((q) => q.log.forEach((l, i) => {
      if (i > 0) {
        const k = `${q.kind === "Evacuation" ? "8.3" : "8.5"} · ${l.label}`
        stageDays.set(k, [...(stageDays.get(k) || []), (new Date(l.at).getTime() - new Date(q.log[i - 1].at).getTime()) / 86400000])
      }
      if (l.stage === 0) return
      const x = byRole.get(l.role) || { approved: 0, returned: 0, rejected: 0 }
      if (/return/i.test(l.decision)) x.returned++
      else if (/reject|declin/i.test(l.decision)) x.rejected++
      else x.approved++
      byRole.set(l.role, x)
    }))
    const waitRows = (key: (w: HousingDb["waiting"][number]) => string) => {
      const m = new Map<string, number[]>()
      db.waiting.filter((w) => w.action === "Pending" || w.action === "Planned").forEach((w) => m.set(key(w), [...(m.get(key(w)) || []), daysSince(w.addedAt)]))
      return [...m].map(([k, xs]) => [k, xs.length, avg(xs), Math.max(...xs)])
    }
    const hospitalOf = (w: HousingDb["waiting"][number]) => w.hospital || db.groups.find((g) => w.currentUnit.startsWith(`${g.code} ·`))?.hospital || "Outside housing"
    const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (5 - i)); return d.toISOString().slice(0, 7) })
    const types = ["New arrival", "Live-In", "Relocation", "Live-Out", "Exit"]
    const moves = months.map((mo) => [mo, ...types.map((t) => db.movements.filter((m) => m.date.startsWith(mo) && m.type === t).length), db.movements.filter((m) => m.date.startsWith(mo)).length, db.movements.filter((m) => m.date.startsWith(mo) && m.sentToHR).length])
    return { weeks, trend, buildings, aging, turn, stages: [...stageDays].map(([k, xs]) => [k, xs.length, avg(xs)]), roles: [...byRole].map(([k, x]) => [k, x.approved, x.returned, x.rejected]), waitType: waitRows((w) => w.requestType), waitHosp: waitRows(hospitalOf), moves, types }
  }, [db])
  return (
    <div className="hs-dash">
      <ReportTable eyebrow="Occupancy" title="Occupancy by group · last 8 weeks" head={["Group", "Staff units", ...r.weeks.map((w) => w.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }))]} rows={r.trend} note="Rebuilt from the Movement Log: each week's figure is today's occupancy with later moves reversed." />
      <ReportTable eyebrow="Occupancy" title="Occupancy by building" head={["Site", "Group", "Building code", "Building", "Staff units", "Occupied", "Vacant", "Reserved", "Maintenance", "Other use", "Occupancy"]} rows={r.buildings} />
      <ReportTable eyebrow="Vacancy" title="Vacancy aging (days vacant)" head={["Group", "0–7", "8–30", "31–90", "90+", "Average days"]} rows={r.aging} />
      <ReportTable eyebrow="Make-ready" title="Make-ready turnaround" head={["Reason", "Completed", "Average days", "Longest", "In progress"]} rows={r.turn} />
      <ReportTable eyebrow="Requests" title="Request cycle time per stage" head={["Stage", "Steps signed", "Average days"]} rows={r.stages} />
      <ReportTable eyebrow="Requests" title="Approvals, returns and rejections by role" head={["Role", "Approved / signed", "Returned", "Rejected / declined"]} rows={r.roles} />
      <ReportTable eyebrow="Waiting list" title="Waiting days by request type" head={["Request type", "Waiting", "Average days", "Longest"]} rows={r.waitType} />
      <ReportTable eyebrow="Waiting list" title="Waiting days by hospital" head={["Hospital", "Waiting", "Average days", "Longest"]} rows={r.waitHosp} />
      <ReportTable eyebrow="Movements" title="Movement summary per month" head={["Month", ...r.types, "Total", "Sent to HR"]} rows={r.moves} />
    </div>
  )
}

/* ───────────── Rules & settings (features B, C, D) ───────────── */
export function SettingsView({ db, actor, onSave }: { db: HousingDb; actor: Actor; onSave: Save }) {
  const [tab, setTab] = useState<"rules" | "sla" | "holidays" | "prices">("rules")
  const [s, setS] = useState<HousingSettings>(db.settings)
  const { error, apply } = useApply(onSave)
  const edit = can(actor.role, "settings.edit")
  const dirty = JSON.stringify(s) !== JSON.stringify(db.settings)
  const setRule = (id: string, patch: Partial<EligibilityRule>) => setS({ ...s, rules: s.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)) })
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const stageList = [...stagesFor("Accommodation"), ...stagesFor("Evacuation")]
  return (
    <div className="ops-panel">
      <div className="hs-outcome warn"><PendingBadge /><span>Sample rules, targets, holidays and prices. KFMC Housing Administration confirms the real values.</span></div>
      <VerticalTabs label="Rules & settings" value={tab} onChange={setTab} items={[{ key: "rules", label: "Eligibility rules", count: s.rules.length }, { key: "sla", label: "Stage targets (SLA)" }, { key: "holidays", label: "Holidays" }, { key: "prices", label: "Damage price list" }]}>
      {tab === "rules" && (
        <>
          <p className="ops-muted">A resident may get the union of the unit kinds of every active rule that matches them. Hard rules always apply: capacity ≥ family size, Single Female buildings for women only, family buildings for married residents. The Planning Unit Head's picker only lists units that pass; only the HPRR Dept. Chairperson can override, with a logged reason.</p>
          {/* One card per rule (S20): label 120px, values wrap; no 7-column form table. */}
          <div className="hx-rule-cards">
            {s.rules.map((r) => {
              const chips = <T extends string>(all: readonly T[], on: T[], set: (v: T[]) => void, label?: (v: T) => string, title?: (v: T) => string) => (
                <div className="forms-multi wrap">{all.map((c) => <button key={c} disabled={!edit} title={title?.(c)} className={on.includes(c) ? "on" : ""} onClick={() => set(toggle(on, c))}>{label ? label(c) : c}</button>)}{!on.length && <small className="ops-muted">Any</small>}</div>
              )
              return (
                <section key={r.id} className={`hx-rule-card ${r.active ? "" : "off"}`}>
                  <header>
                    {edit ? <input className="ex-text" value={r.name} aria-label="Rule name" onChange={(e) => setRule(r.id, { name: e.target.value })} /> : <strong>{r.name}</strong>}
                    <label className="hx-rule-active"><input type="checkbox" disabled={!edit} checked={r.active} onChange={(e) => setRule(r.id, { active: e.target.checked })} /> Active</label>
                    {edit && <RowMenu items={[{ label: "Remove rule", danger: true, onClick: () => setS({ ...s, rules: s.rules.filter((x) => x.id !== r.id) }) }]} />}
                  </header>
                  <dl>
                    <div><dt>Job category</dt><dd>{chips(jobCategories, r.categories, (v) => setRule(r.id, { categories: v }))}</dd></div>
                    <div><dt>Marital · gender</dt><dd className="hx-rule-inline">
                      {edit ? <Select value={r.marital} aria-label="Marital" onChange={(e) => setRule(r.id, { marital: e.target.value as "Any" })}><option>Any</option><option>Single</option><option>Married</option></Select> : r.marital}
                      {edit ? <Select value={r.gender} aria-label="Gender" onChange={(e) => setRule(r.id, { gender: e.target.value as "Any" })}><option>Any</option><option>Male</option><option>Female</option></Select> : r.gender}
                      <label>Min family {edit ? <input className="ex-num" type="number" min={0} value={r.minFamily} onChange={(e) => setRule(r.id, { minFamily: Number(e.target.value) || 0 })} /> : r.minFamily || "—"}</label>
                    </dd></div>
                    <div><dt>Contract</dt><dd>{chips(["MOH direct", "Operation contract", "Locum"], r.contracts, (v) => setRule(r.id, { contracts: v }))}</dd></div>
                    <div><dt>Hospital (group)</dt><dd>{chips(allGroups.map((g) => g.id), r.groups, (v) => setRule(r.id, { groups: v }), undefined, (id) => allGroups.find((g) => g.id === id)?.hospital || id)}</dd></div>
                    <div><dt>Allowed unit kinds</dt><dd>{chips(unitKinds as readonly string[], r.kinds as string[], (v) => setRule(r.id, { kinds: v as UnitKind[] }))}</dd></div>
                  </dl>
                </section>
              )
            })}
          </div>
          {edit && <button className="forms-addrow-btn" onClick={() => setS({ ...s, rules: [...s.rules, { id: crypto.randomUUID(), name: "New rule", categories: [], marital: "Any", gender: "Any", minFamily: 0, contracts: [], groups: [], kinds: [], active: true }] })}><Icon name="plus" size={14} /> Add rule</button>}
        </>
      )}
      {tab === "sla" && (
        <div className="forms-table-wrap"><table className="hs-table compact">
          <thead><tr><th>Stage</th><th>Signer</th><th>Target (working days, Sun–Thu)</th><th>Escalates to</th></tr></thead>
          <tbody>{stageList.filter((st, i, a) => a.findIndex((x) => x.key === st.key) === i).map((st) => (
            <tr key={st.key}><td>{st.label}<small>{st.form}</small></td><td>{st.roles.join(" / ")}</td><td>{edit ? <input className="ex-num" type="number" min={0} value={s.sla[st.key] ?? 0} onChange={(e) => setS({ ...s, sla: { ...s.sla, [st.key]: Number(e.target.value) || 0 } })} /> : s.sla[st.key] ?? "—"}</td><td>{st.roles.map((r) => ({ [R_SUP]: R_PLAN, [R_PLAN]: R_HPRR, [R_HPRR]: "Housing Admin. Chairperson", [R_COORD]: R_PLAN, [R_MAINT]: R_SUP, [R_RESIDENT]: R_COORD } as Record<string, string>)[r]).filter(Boolean).join(" / ") || "—"}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {tab === "holidays" && (
        <>
          <div className="forms-table-wrap"><table className="hs-table compact"><thead><tr><th>Date</th><th>Holiday</th>{edit && <th />}</tr></thead>
            <tbody>{s.holidays.map((h, i) => <tr key={i}><td>{edit ? <input type="date" className="clickable ex-text" value={h.date} onChange={(e) => setS({ ...s, holidays: s.holidays.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)) })} /> : day(h.date)}</td><td>{edit ? <input className="ex-text" value={h.name} onChange={(e) => setS({ ...s, holidays: s.holidays.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} /> : h.name}</td>{edit && <td><button className="hs-link" onClick={() => setS({ ...s, holidays: s.holidays.filter((_, j) => j !== i) })}>Remove</button></td>}</tr>)}</tbody>
          </table></div>
          {edit && <button className="forms-addrow-btn" onClick={() => setS({ ...s, holidays: [...s.holidays, { date: today(), name: "Holiday" }] })}><Icon name="plus" size={14} /> Add holiday</button>}
          <p className="ops-muted">Friday and Saturday are the weekend. Hijri holiday dates move each year — confirm them with KFMC.</p>
        </>
      )}
      {tab === "prices" && (
        <>
          <div className="forms-table-wrap"><table className="hs-table compact"><thead><tr><th>Item</th><th>Damaged (SAR)</th><th>Missing (SAR)</th></tr></thead>
            <tbody>
              {Object.entries(s.prices).map(([item, [d, m]]) => <tr key={item}><td>{item}</td><td>{edit ? <input className="ex-num" type="number" value={d} onChange={(e) => setS({ ...s, prices: { ...s.prices, [item]: [Number(e.target.value) || 0, m] } })} /> : d}</td><td>{edit ? <input className="ex-num" type="number" value={m} onChange={(e) => setS({ ...s, prices: { ...s.prices, [item]: [d, Number(e.target.value) || 0] } })} /> : m}</td></tr>)}
              <tr><td>Each missing key</td><td>—</td><td>{edit ? <input className="ex-num" type="number" value={s.keyPrice} onChange={(e) => setS({ ...s, keyPrice: Number(e.target.value) || 0 })} /> : s.keyPrice}</td></tr>
            </tbody>
          </table></div>
        </>
      )}
      <ErrorLine text={error} />
      {edit && <footer className="hs-foot"><button disabled={!dirty} onClick={() => setS(db.settings)}>Discard</button><button className="ops-primary" disabled={!dirty} onClick={() => apply(saveSettings(db, actor, s, tab === "rules" ? "Eligibility rules" : tab === "sla" ? "Stage targets" : tab === "holidays" ? "Holidays" : "Damage price list"))}>Save changes</button></footer>}
      </VerticalTabs>
      {!edit && <p className="ops-muted">Read only — the Planning Unit Head and the Housing Admin. Chairperson maintain these settings.</p>}
    </div>
  )
}

/* ───────────── Audit trail (feature I) ───────────── */
export function AuditTable({ rows }: { rows: HousingDb["audit"] }) {
  return (
    <div className="forms-table-wrap">
      <table className="hs-table compact">
        <thead><tr><th>When</th><th>Who</th><th>Record</th><th>Action</th><th>Old → new</th><th>Comment</th></tr></thead>
        <tbody>
          {rows.map((a) => <tr key={a.id}><td className="hs-nowrap">{stamp(a.at)}</td><td>{a.by}<small title={officialTitle(a.role)}>{a.role}</small></td><td>{a.ref}<small>{a.entity}</small></td><td>{a.action}</td><td>{a.from || a.to ? `${a.from || "—"} → ${a.to || "—"}` : ""}</td><td>{a.comment || ""}</td></tr>)}
          {!rows.length && <tr><td colSpan={6} className="ops-muted">No history yet.</td></tr>}
        </tbody>
      </table>
    </div>
  )
}
export function HousingAuditView({ db }: { db: HousingDb }) {
  const [entity, setEntity] = useState("All")
  const [role, setRole] = useState("All")
  const [q, setQ] = useState("")
  const [from, setFrom] = useState("")
  const rows = db.audit.filter((a) => (entity === "All" || a.entity === entity) && (role === "All" || a.role === role) && (!from || a.at.slice(0, 10) >= from) && `${a.by} ${a.ref} ${a.action} ${a.comment || ""} ${a.from || ""} ${a.to || ""}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <div className="ops-panel hs-flush">
      <div className="forms-toolbar">
        <span className="forms-search"><Icon name="search" size={15} /><input placeholder="Search who, record, action, comment…" value={q} onChange={(e) => setQ(e.target.value)} /></span>
        <Select value={entity} onChange={(e) => setEntity(e.target.value)} aria-label="Record type"><option value="All">All records</option>{["request", "unit", "resident", "movement", "inspection", "maintenance", "document", "waiting", "settings"].map((x) => <option key={x} value={x}>{x}</option>)}</Select>
        <Select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role"><option value="All">All roles</option>{[...new Set(db.audit.map((a) => a.role))].map((x) => <option key={x}>{x}</option>)}</Select>
        <label className="hx-date">From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <span className="ops-muted">{rows.length} entries · append-only</span>
      </div>
      <AuditTable rows={rows.slice(0, 400)} />
    </div>
  )
}

/* ───────────── Bilingual print (feature H) ───────────── */
type PrintRow = [string, string, ReactNode]
type PrintSign = { en: string; ar: string; name?: string; date?: string }
export type PrintDoc = { no: string; title: string; titleAr: string; rows: PrintRow[]; list?: { en: string; ar: string }[]; signs: PrintSign[]; cc?: string[] }
export function PrintButton({ doc, label = "Print / PDF" }: { doc: PrintDoc; label?: string }) {
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!on) return
    document.body.classList.add("hx-printing")
    const done = () => { document.body.classList.remove("hx-printing"); setOn(false) }
    window.addEventListener("afterprint", done)
    const t = window.setTimeout(() => window.print(), 50)
    return () => { window.clearTimeout(t); window.removeEventListener("afterprint", done); document.body.classList.remove("hx-printing") }
  }, [on])
  return (
    <>
      <button className="hx-print-btn" onClick={() => setOn(true)}><Icon name="report" size={14} /> {label} · {doc.no}</button>
      {on && createPortal(<PrintSheet doc={doc} />, document.body)}
    </>
  )
}
function PrintSheet({ doc }: { doc: PrintDoc }) {
  return (
    <div className="hx-print" translate="no">
      <header>
        <img src="/kfmc-logo.png" alt="" />
        <div><strong>King Fahad Medical City</strong><small>Housing Administration · Housing Planning &amp; Residents Relations</small></div>
        <div dir="rtl"><strong>مدينة الملك فهد الطبية</strong><small>إدارة الإسكان · قسم التخطيط وعلاقات السكان</small></div>
      </header>
      <h1><span>{doc.title}</span><span dir="rtl">{doc.titleAr}</span></h1>
      <p className="hx-print-no">{doc.no}</p>
      <table>
        <tbody>{doc.rows.map(([en, ar, v], i) => <tr key={i}><th>{en}</th><td>{v ?? "—"}</td><th dir="rtl">{ar}</th></tr>)}</tbody>
      </table>
      {doc.list && <ol className="hx-print-list">{doc.list.map((x, i) => <li key={i}><span>{x.en}</span><span dir="rtl">{x.ar}</span></li>)}</ol>}
      <div className="hx-print-signs">
        {doc.signs.map((s, i) => <div key={i}><small>{s.en} · <span dir="rtl">{s.ar}</span></small><b>{s.name || " "}</b><em>Signature · التوقيع ____________</em><em>Date · التاريخ {s.date || "____________"}</em></div>)}
      </div>
      {doc.cc && <p className="hx-print-cc">cc · نسخة إلى: {doc.cc.join(" · ")}</p>}
    </div>
  )
}
const signOf = (q: HousingRequest, stage: number) => q.log.filter((l) => l.stage === stage).slice(-1)[0]
export function printDocs(db: HousingDb, q: HousingRequest): PrintDoc[] {
  const r = db.residents.find((x) => x.id === q.residentId)!
  const out: PrintDoc[] = []
  const person: PrintRow[] = [["Name", "الاسم", r.name], ["KFMC ID", "الرقم الوظيفي", r.kfmcId], ["Position", "المسمى الوظيفي", r.position], ["Administration / department", "الإدارة / القسم", r.department], ["Nationality", "الجنسية", r.nationality], ["Mobile no.", "رقم الجوال", r.mobile]]
  const s = (stage: number, en: string, ar: string): PrintSign => { const l = signOf(q, stage); return { en, ar, name: l ? `${l.by} — ${l.decision}` : undefined, date: l ? day(l.at) : undefined } }
  if (q.kind === "Evacuation") {
    out.push({ no: "Form 8.3", title: "Evacuation Housing Unit Form", titleAr: "نموذج إخلاء وحدة سكنية", rows: [...person, ["Housing unit no.", "رقم الوحدة السكنية", q.currentUnit], ["Date of last working day", "تاريخ آخر يوم عمل", day(q.lastWorkingDay)], ["Departure flight date", "تاريخ رحلة المغادرة", day(q.flightDate)], ["MAXIMO no.", "رقم ماكسيمو", q.maximo], ["Maintenance items", "بنود الصيانة", (q.maintenance || []).join(" · ") || "—"], ["Missing items", "المفقودات", (q.missing || []).join(" · ") || "—"], ["Damage value (SAR)", "قيمة التلفيات (ريال)", q.damageValue ?? "—"], ["Keys returned", "المفاتيح المسلمة", q.keysReturned ?? "—"]], list: [{ en: "I confirm the information above is correct and accept responsibility for the costs determined for malfunctions and missing items.", ar: "أقر بصحة المعلومات أعلاه وأتحمل التكاليف المحددة للأعطال والمفقودات." }], signs: [s(1, "Maintenance Supervisor", "مشرف الصيانة"), s(2, "Housing Supervisor", "مشرف الإسكان"), s(3, "Resident endorsement", "إقرار الساكن")] })
    return out
  }
  out.push({ no: "Form 8.5", title: "Accommodation / Relocation Request", titleAr: "نموذج طلب التسكين / الانتقال", rows: [...person, ["Request", "نوع الطلب", q.kind], ["Working hours", "ساعات العمل", q.workingHours], ["Current unit no.", "رقم الوحدة الحالية", q.currentUnit], ["Required unit", "الوحدة المطلوبة", q.requiredUnit], ["Accept another if not available", "قبول وحدة أخرى", q.acceptOther ? "Yes · نعم" : "No · لا"], ["Reasons", "الأسباب", [...(q.reasons || []).filter((x) => x !== "Other reasons"), q.otherReason].filter(Boolean).join(" · ")], ["Planning decision", "توصية التخطيط", q.planDecision ? `${q.planDecision}${q.planUnitId ? ` · ${unitName(db, q.planUnitId)}` : ""}` : "—"]], signs: [s(0, "Applicant", "مقدم الطلب"), s(1, "Housing Supervisor recommendation", "توصية مشرف الإسكان"), s(2, "Head, Planning Unit", "رئيس وحدة التخطيط"), s(3, OFFICIAL[R_HPRR], "رئيس قسم التخطيط وعلاقات السكان")] })
  if (q.assignment) {
    const a = q.assignment
    out.push({ no: q.kind === "Relocation" ? "Relocation Accommodation Form" : "Form 8.15", title: q.kind === "Relocation" ? "Relocation Accommodation Form" : "Accommodation Form", titleAr: q.kind === "Relocation" ? "نموذج تسكين الانتقال" : "نموذج التسكين", rows: [["Reference no.", "الرقم المرجعي", a.reference], ["Work order (MAXIMO)", "أمر العمل", a.workOrder], ...person.slice(0, 3), ["Housing type", "نوع السكن", a.housingType], ["Process type", "نوع العملية", a.processType], ["Unit", "الوحدة", unitName(db, a.unitId)], ["Date / time of arrival", "تاريخ / وقت الوصول", `${day(a.arrivalDate)} ${a.arrivalTime || ""}`], ["Type of contract", "نوع العقد", a.contractType], ["Family members", "عدد أفراد الأسرة", a.familyMembers], ["Girls · boys (ages)", "البنات · الأولاد (الأعمار)", `${a.girls || "—"} · ${a.boys || "—"}`], ["Driver / house keeper", "سائق / عاملة منزلية", a.domestic], ["Emergency contact", "جهة الاتصال للطوارئ", `${a.emergencyName || ""} · ${a.emergencyMobile || ""}`]], signs: [s(4, OFFICIAL[R_COORD], "منسق قسم تخطيط الإسكان"), s(5, OFFICIAL["Housing Admin. Chairperson"], "رئيس إدارة الإسكان"), { en: "Date of receiving the unit", ar: "تاريخ استلام الوحدة", name: r.name, date: q.status === "Completed" ? dayOrBlank(q.receivedDate) : undefined }], cc: q.adminApproval?.cc })
  }
  if (q.stage >= 7 || q.pledgeSigned) {
    out.push({ no: "Form 8.10", title: "Housing Terms & Conditions Pledge", titleAr: "تعهد بشروط وأحكام السكن", rows: [...person.slice(0, 2), ["Unit", "الوحدة", unitName(db, q.assignment?.unitId)]], list: housingTerms.map((en, i) => ({ en, ar: housingTermsAr[i] })), signs: [{ en: "Resident", ar: "الساكن", name: q.handover?.residentSign?.by, date: dayOrBlank(q.handover?.residentSign?.at) }] })
    const u = db.units.find((x) => x.id === q.assignment?.unitId)
    if (u && !u.furnished) out.push({ no: "Form 8.6", title: "Unfurnished Housing Unit", titleAr: "إقرار استلام وحدة سكنية غير مؤثثة", rows: [...person.slice(0, 2), ["Unit", "الوحدة", unitName(db, u.id)], ["Received without furniture", "استلمت بدون أثاث", q.unfurnished?.noFurniture ? "☑" : "☐"], ["Received without electrical appliances", "استلمت بدون أجهزة كهربائية", q.unfurnished?.noAppliances ? "☑" : "☐"], ["Notes", "ملاحظات", q.unfurnished?.notes || "—"]], signs: [{ en: "Resident", ar: "الساكن", name: q.unfurnished?.residentSign?.by, date: dayOrBlank(q.unfurnished?.residentSign?.at) }, { en: "Housing Supervisor", ar: "مشرف الإسكان", name: q.unfurnished?.supervisorSign?.name, date: dayOrBlank(q.unfurnished?.supervisorSign?.at) }] })
  }
  return out
}
