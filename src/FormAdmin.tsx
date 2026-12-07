/**
 * Settings → Forms (form administration): templates list, form editor with revisions,
 * new-form patterns, disable / enable, and the forms × roles access matrix.
 * Only roles listed as form admins for the department reach this screen (Food Safety Section by default).
 */
import { useMemo, useState, type ReactNode } from "react"
import Icon from "./Icon"
import Select from "./Select"
import { FormEditor, useForms } from "./FormsModule"
import {
  currentRevision,
  deptRoles,
  isDisabled,
  latestRevision,
  newDef,
  revLabel,
  templateOf,
  type Access,
  type Column,
  type ColType,
  type DueSlot,
  type FormDef,
  type FormRecord,
  type FormTemplate,
  type FormsDb,
  type HeaderField,
  type Section,
  type Step,
} from "./forms-data"
import { formArDefault, hasFormAr, t as tr, tf } from "./i18n"

const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—")
const todayIso = () => new Date().toISOString().slice(0, 10)
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24) || "field"
const frequencies: FormTemplate["frequency"][] = ["Per meal", "Per shift", "Daily", "Per delivery", "Per event", "Weekly", "Monthly"]
const stepLabels = ["Inspected by", "Checked by", "Noted by", "Reviewed by", "Verified by", "Approved by"]
const colTypes: [ColType, string][] = [
  ["temp", "Temperature"],
  ["number", "Number"],
  ["yesno", "Yes / No"],
  ["rating", "Rating (1–3)"],
  ["sumna", "S / U / M / N/A"],
  ["text", "Text"],
  ["date", "Date"],
  ["time", "Time"],
  ["select", "Choice list"],
  ["multi", "Multiple choice"],
]
const ratingOptions = ["1 Excellent", "2 Acceptable", "3 Not acceptable"]

type Props = { dept: "food" | "housekeeping"; role: string; person: string; onToast?: (m: string) => void }

export default function FormAdmin({ dept, role, person, onToast }: Props) {
  const [db, save] = useForms()
  const [tab, setTab] = useState<"forms" | "access">("forms")
  const [editing, setEditing] = useState<{ def: FormDef; isNew: boolean } | null>(null)
  const [picking, setPicking] = useState(false)
  const defs = useMemo(() => Object.values(db.defs || {}).filter((d) => d.dept === dept), [db, dept])
  const toast = (m: string) => onToast?.(m)
  const commit = (next: FormsDb, msg: string) => {
    if (save(next)) toast(msg)
  }

  if (editing)
    return (
      <DefEditor
        db={db}
        dept={dept}
        def={editing.def}
        isNew={editing.isNew}
        person={person}
        onClose={() => setEditing(null)}
        onCommit={(next, msg, keepOpen) => {
          commit(next, msg)
          if (keepOpen) setEditing({ def: next.defs![keepOpen], isNew: false })
          else setEditing(null)
        }}
      />
    )

  return (
    <section className="fa">
      <div className="forms-tabs">
        <button className={tab === "forms" ? "active" : ""} onClick={() => setTab("forms")}>{tr("Form templates")}</button>
        <button className={tab === "access" ? "active" : ""} onClick={() => setTab("access")}>{tr("Access")}</button>
      </div>
      {tab === "forms" ? (
        <TemplateList db={db} defs={defs} onOpen={(d) => setEditing({ def: d, isNew: false })} onNew={() => setPicking(true)} />
      ) : (
        <AccessMatrix db={db} dept={dept} defs={defs} person={person} onCommit={commit} />
      )}
      {picking && (
        <PatternPicker
          dept={dept}
          onClose={() => setPicking(false)}
          onPick={(t) => {
            setPicking(false)
            setEditing({ def: newDef(t, person, true), isNew: true })
          }}
        />
      )}
      <p className="ops-muted fa-foot">Form admin: {role}. The contractor cannot change forms.</p>
    </section>
  )
}

/* ───────────── B2: templates list ───────────── */
function TemplateList({ db, defs, onOpen, onNew }: { db: FormsDb; defs: FormDef[]; onOpen: (d: FormDef) => void; onNew: () => void }) {
  const [q, setQ] = useState("")
  const [status, setStatus] = useState("All")
  const rows = defs
    .map((d) => ({ d, t: currentRevision(d).template, last: latestRevision(d), open: db.records.filter((r) => r.templateId === d.id && (r.status === "In review" || r.status === "Draft" || r.status === "Returned")).length, disabled: isDisabled(d.id) }))
    .filter((x) => status === "All" || (status === "Active") === !x.disabled)
    .filter((x) => `${x.t.code} ${x.t.title} ${x.t.titleAr || ""} ${x.t.category}`.toLowerCase().includes(q.toLowerCase()))
  const lastChange = (d: FormDef) => [...d.history].sort((a, b) => b.at.localeCompare(a.at))[0]
  return (
    <div className="ops-panel hs-flush">
      <div className="forms-toolbar">
        <span className="forms-search"><Icon name="search" size={15} /><input placeholder={tr("Search code, title, category…")} value={q} onChange={(e) => setQ(e.target.value)} /></span>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option>{tr("All")}</option>
          <option>{tr("Active")}</option>
          <option>{tr("Disabled")}</option>
        </Select>
        <span className="ops-muted">{rows.length} of {defs.length} forms</span>
        <button className="ops-primary" onClick={onNew}>{tr("+ New form")}</button>
      </div>
      <div className="forms-table-wrap">
        <table className="hs-table fa-table">
          <thead><tr><th>{tr("Code")}</th><th>{tr("Title")}</th><th>{tr("Category")}</th><th>{tr("Frequency")}</th><th>{tr("Status")}</th><th>{tr("Revision")}</th><th>{tr("Last changed")}</th><th>{tr("Open records")}</th></tr></thead>
          <tbody>
            {rows.map(({ d, t, last, open, disabled }) => {
              const lc = lastChange(d)
              return (
                <tr className="clickable" key={d.id} onClick={() => onOpen(d)}>
                  <td className="hs-nowrap"><span className="forms-code">{t.code}</span></td>
                  <td><strong>{t.title}</strong>{t.titleAr && <small dir="rtl">{t.titleAr}</small>}</td>
                  <td>{t.category}</td>
                  <td>{t.frequency}</td>
                  <td>{disabled ? <b className="m-pill bad">{tr("Disabled")}</b> : d.disabled ? <b className="m-pill warn">Disables {fmtDate(d.disabled.since)}</b> : <b className="m-pill ok">{tr("Active")}</b>}</td>
                  <td className="hs-nowrap">{revLabel(currentRevision(d).rev)}{last.rev > currentRevision(d).rev && <small>{revLabel(last.rev)} from {fmtDate(last.effective)}</small>}</td>
                  <td className="hs-nowrap">{fmtDate(lc?.at)}<small>{lc?.by}</small></td>
                  <td>{open || "—"}</td>
                </tr>
              )
            })}
            {!rows.length && <tr><td colSpan={8} className="ops-muted">{tr("No forms match.")}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/* ───────────── B4: new form from a pattern ───────────── */
const defaultChain = (dept: string): Step[] =>
  dept === "food"
    ? [
        { label: "Inspected by", title: "Chef / Food Safety Team", org: "Contractor", roles: ["Head Chef", "Food Safety Team"] },
        { label: "Noted by", title: "Food Safety Specialist", org: "Contractor", roles: ["Food Safety Specialist"] },
        { label: "Reviewed by", title: "Management of Contractor", org: "SMEH", roles: ["Contractor Project Manager"] },
        { label: "Approved by", title: "Food Safety Section", org: "King Fahad Medical City", roles: ["Food Safety Section"] },
      ]
    : [
        { label: "Inspected by", title: "Team Leader", org: "Zahran Company", roles: ["Team Leader"] },
        { label: "Checked by", title: "Supervisor", org: "Zahran Company", roles: ["Supervisor"] },
        { label: "Approved by", title: "Housekeeping Section Head", org: "King Fahad Medical City", roles: ["Housekeeping Section Head"] },
      ]
const patterns: { key: string; title: string; example: string; build: () => Pick<FormTemplate, "frequency" | "header" | "sections" | "category"> }[] = [
  {
    key: "items",
    title: "Item list × readings",
    example: "Cooking, holding, dry items",
    build: () => ({ category: "CCP records", frequency: "Per meal", header: [{ key: "date", label: "Date", type: "date" }, { key: "meal", label: "Meal", type: "select", options: ["Breakfast", "Lunch", "Dinner"] }], sections: [{ title: "Items", rows: ["Item 1", "Item 2"], columns: [{ key: "temp", label: "Temperature", type: "temp", unit: "°C", min: 60 }] }] }),
  },
  {
    key: "slots",
    title: "Fixed time slots",
    example: "Fridges, dishwasher, room temperature",
    build: () => ({ category: "Monitoring", frequency: "Daily", header: [{ key: "unit", label: "Unit", type: "select", options: ["Unit 1"] }, { key: "date", label: "Date", type: "date" }], sections: [{ title: "Readings", rows: ["6:00 AM", "2:00 PM", "10:00 PM"], columns: [{ key: "temp", label: "Temperature", type: "temp", unit: "°C", max: 5 }] }] }),
  },
  {
    key: "checklist",
    title: "Yes / No checklist",
    example: "Hand washing, ward inspection",
    build: () => ({ category: "Hygiene", frequency: "Daily", header: [{ key: "date", label: "Date", type: "date" }, { key: "area", label: "Area", type: "text" }], sections: [{ title: "Checklist", rows: ["Check 1", "Check 2"], columns: [{ key: "ok", label: "Compliant", type: "yesno" }] }] }),
  },
  {
    key: "rating",
    title: "Rating grid",
    example: "Food evaluation, daily inspection summary",
    build: () => ({ category: "Inspection", frequency: "Daily", header: [{ key: "date", label: "Date", type: "date" }], sections: [{ title: "Areas", rows: ["Area 1", "Area 2"], columns: [{ key: "rating", label: "Rating", type: "rating", options: ratingOptions, flagOn: ["3 Not acceptable"] }] }] }),
  },
  {
    key: "log",
    title: "Open log with + Add row",
    example: "Receiving, ATP, pest control",
    build: () => ({ category: "Stores", frequency: "Per event", header: [{ key: "date", label: "Date", type: "date" }], sections: [{ title: "Entries", rows: [], addRows: "Entry", columns: [{ key: "detail", label: "Detail", type: "text" }, { key: "qty", label: "Quantity", type: "number" }] }] }),
  },
]
function PatternPicker({ dept, onClose, onPick }: { dept: "food" | "housekeeping"; onClose: () => void; onPick: (t: FormTemplate) => void }) {
  return (
    <div className="ops-modal-backdrop" onClick={onClose}>
      <section className="ops-modal fa-picker" role="dialog" aria-modal="true" aria-label="New form" onClick={(e) => e.stopPropagation()}>
        <header><div><span className="eyebrow">{tr("New form")}</span><h2>{tr("Pick a pattern")}</h2></div><button onClick={onClose} aria-label="Close">×</button></header>
        <p className="ops-muted">{tr("You can change everything in the editor afterwards.")}</p>
        <div className="fa-patterns">
          {patterns.map((p) => (
            <button key={p.key} onClick={() => onPick({ id: `custom-${crypto.randomUUID().slice(0, 8)}`, code: "", title: "", dept, chain: defaultChain(dept), source: "Created in the app", limits: [], ...p.build() })}>
              <strong>{p.title}</strong>
              <small>e.g. {p.example}</small>
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}

/* ───────────── B3 / B5 / C2: form editor ───────────── */
type EdTab = "details" | "fields" | "limits" | "chain" | "arabic" | "preview" | "history"
function diff(a: FormTemplate, b: FormTemplate, dueA: DueSlot[], dueB: DueSlot[]): string[] {
  const out: string[] = []
  ;(["code", "title", "titleAr", "category", "frequency"] as const).forEach((k) => {
    if ((a[k] || "") !== (b[k] || "")) out.push(`${k === "titleAr" ? "Arabic title" : k[0].toUpperCase() + k.slice(1)}: "${a[k] || ""}" → "${b[k] || ""}"`)
  })
  const arA = a.ar || {}, arB = b.ar || {}
  const arChanged = [...new Set([...Object.keys(arA), ...Object.keys(arB)])].filter((k) => (arA[k] || "") !== (arB[k] || "")).length
  if (arChanged) out.push(`Arabic labels: ${arChanged} changed`)
  if (JSON.stringify(dueA) !== JSON.stringify(dueB)) out.push(`Due times: ${dueA.map((d) => d.time).join(", ") || "none"} → ${dueB.map((d) => d.time).join(", ") || "none"}`)
  const ha = a.header.map((h) => h.label), hb = b.header.map((h) => h.label)
  hb.filter((x) => !ha.includes(x)).forEach((x) => out.push(`Header field added: ${x}`))
  ha.filter((x) => !hb.includes(x)).forEach((x) => out.push(`Header field removed: ${x}`))
  b.sections.forEach((sb, i) => {
    const sa = a.sections.find((x) => x.title === sb.title) || a.sections[i]
    if (!sa) return out.push(`Section added: ${sb.title}`)
    if (sa.title !== sb.title) out.push(`Section renamed: ${sa.title} → ${sb.title}`)
    sb.rows.filter((r) => !sa.rows.includes(r)).forEach((r) => out.push(`${sb.title}: item added "${r}"`))
    sa.rows.filter((r) => !sb.rows.includes(r)).forEach((r) => out.push(`${sb.title}: item removed "${r}"`))
    if (sa.rows.join("|") !== sb.rows.join("|") && sa.rows.length === sb.rows.length && sa.rows.every((r) => sb.rows.includes(r))) out.push(`${sb.title}: items reordered`)
    sb.columns.forEach((cb) => {
      const ca = sa.columns.find((c) => c.key === cb.key)
      if (!ca) return out.push(`${sb.title}: reading added "${cb.label}"`)
      const lim = (c: Column) => `${c.min ?? ""}–${c.max ?? ""}${c.unit || ""}`
      if (ca.label !== cb.label) out.push(`${sb.title}: reading renamed "${ca.label}" → "${cb.label}"`)
      if (ca.type !== cb.type) out.push(`${sb.title} · ${cb.label}: type ${ca.type} → ${cb.type}`)
      if (lim(ca) !== lim(cb)) out.push(`${sb.title} · ${cb.label}: limit ${lim(ca)} → ${lim(cb)}`)
      if (!!ca.noAction !== !!cb.noAction) out.push(`${sb.title} · ${cb.label}: corrective action ${cb.noAction ? "optional" : "required"}`)
    })
    sa.columns.filter((ca) => !sb.columns.some((c) => c.key === ca.key)).forEach((ca) => out.push(`${sb.title}: reading removed "${ca.label}"`))
    if ((sa.addRows || "") !== (sb.addRows || "")) out.push(`${sb.title}: + Add row ${sb.addRows ? `allowed (${sb.addRows})` : "turned off"}`)
  })
  a.sections.filter((sa, i) => !b.sections.some((sb) => sb.title === sa.title) && !b.sections[i]).forEach((sa) => out.push(`Section removed: ${sa.title}`))
  if ((a.limits || []).join("\n") !== (b.limits || []).join("\n")) out.push("Limits text updated")
  const chainText = (c: Step[]) => c.map((s, i) => (i === 0 ? s.label : `${s.label}: ${s.roles.join("/")}`)).join(" → ")
  if (chainText(a.chain) !== chainText(b.chain)) out.push(`Sign-off chain: ${chainText(a.chain)} → ${chainText(b.chain)}`)
  return out
}

function DefEditor({ db, dept, def, isNew, person, onClose, onCommit }: { db: FormsDb; dept: "food" | "housekeeping"; def: FormDef; isNew: boolean; person: string; onClose: () => void; onCommit: (db: FormsDb, msg: string, keepOpen?: string) => void }) {
  const base = latestRevision(def)
  const [t, setT] = useState<FormTemplate>(() => clone(base.template))
  const [due, setDue] = useState<DueSlot[]>(() => clone(def.dueTimes))
  const [tab, setTab] = useState<EdTab>("details")
  const [effective, setEffective] = useState(todayIso())
  const [errors, setErrors] = useState<string[]>([])
  const [moveWaiting, setMoveWaiting] = useState(false)
  const [disableOpen, setDisableOpen] = useState(false)
  const roles = deptRoles(dept)
  const changes = isNew ? ["Form created"] : diff(base.template, t, def.dueTimes, due)
  const waitingRecs = db.records.filter((r) => r.templateId === def.id && r.status === "In review")
  /** Records waiting at a step whose roles would all be removed by this change (C1 rule). */
  const stranded = waitingRecs.filter((r) => {
    const rt = templateOf(r)
    const stepNow = rt?.chain[r.step]
    if (!stepNow) return false
    const stepNew = t.chain[r.step]
    return !stepNew || !stepNow.roles.some((x) => stepNew.roles.includes(x))
  })
  const fills = Object.entries(def.access).filter(([, a]) => a === "Fill").map(([r]) => r)

  function validateDraft(): string[] {
    const e: string[] = []
    if (!t.code.trim()) e.push("Code is required")
    if (Object.values(db.defs || {}).some((d) => d.id !== def.id && currentRevision(d).template.code.trim().toLowerCase() === t.code.trim().toLowerCase())) e.push(`Code ${t.code} is already used by another form`)
    if (!t.title.trim()) e.push("English title is required")
    if (!t.sections.length) e.push("Add at least one section")
    t.sections.forEach((s, i) => {
      if (!s.title.trim()) e.push(`Section ${i + 1} needs a title`)
      if (!s.rows.length && !s.addRows && !s.rowsBy) e.push(`${s.title || `Section ${i + 1}`}: add items or allow + Add row`)
      if (!s.columns.length && !s.columnsBy) e.push(`${s.title || `Section ${i + 1}`}: add at least one reading`)
      s.columns.forEach((c) => {
        if (!c.label.trim()) e.push(`${s.title}: every reading needs a name`)
        if (c.min !== undefined && c.max !== undefined && c.min > c.max) e.push(`${s.title} · ${c.label}: min is above max`)
        if ((c.type === "select" || c.type === "multi") && !c.options?.length) e.push(`${s.title} · ${c.label}: add the choices`)
      })
    })
    t.chain.forEach((s, i) => {
      if (i > 0 && !s.roles.length) e.push(`Sign-off step ${i + 1} (${s.label}) needs a role`)
    })
    if (!isDisabled(def.id) && !fills.length) e.push("Every active form needs at least one role with Fill access (set it in Access)")
    if (stranded.length && !moveWaiting) e.push(`${stranded.length} record${stranded.length === 1 ? " is" : "s are"} waiting on a sign-off step whose role you removed — move them to the new chain first (below)`)
    return e
  }
  function saveRevision() {
    const e = validateDraft()
    setErrors(e)
    if (e.length) return
    const at = new Date().toISOString()
    const rev = isNew ? 1 : base.rev + 1
    const tpl = { ...clone(t), chain: t.chain.map((s, i) => (i === 0 ? { ...s, roles: fills } : s)) }
    const nextDef: FormDef = isNew
      ? { ...def, revisions: [{ rev: 1, effective, at, by: person, changes: ["Form created"], template: tpl }], dueTimes: due, history: [{ at, by: person, action: "Created", detail: `${tpl.code} · ${tpl.title}` }] }
      : { ...def, revisions: [...def.revisions, { rev, effective, at, by: person, changes, template: tpl }], dueTimes: due, history: [...def.history, { at, by: person, action: "Revised", detail: `${revLabel(rev)} effective ${fmtDate(effective)} · ${changes.length} change${changes.length === 1 ? "" : "s"}` }] }
    let records = db.records
    if (moveWaiting && stranded.length) {
      const ids = new Set(stranded.map((r) => r.id))
      records = records.map((r) => (ids.has(r.id) ? { ...r, rev, step: Math.min(r.step, tpl.chain.length - 1) } : r))
      nextDef.history.push({ at, by: person, action: "Records moved", detail: `${stranded.map((r) => r.ref).join(", ")} moved to ${revLabel(rev)} — now waiting for ${tpl.chain[Math.min(stranded[0].step, tpl.chain.length - 1)].roles.join(" / ")}` })
    }
    onCommit({ ...db, records, defs: { ...(db.defs || {}), [def.id]: nextDef } }, isNew ? `${tpl.code} created` : `${tpl.code} saved as ${revLabel(rev)}${effective > todayIso() ? ` (effective ${fmtDate(effective)})` : ""}`, def.id)
    setMoveWaiting(false)
  }
  function setDisabled(reason: string, since: string) {
    const at = new Date().toISOString()
    const nextDef: FormDef = { ...def, disabled: { since, reason, by: person, at }, history: [...def.history, { at, by: person, action: "Disabled", detail: `From ${fmtDate(since)} — ${reason}` }] }
    onCommit({ ...db, defs: { ...(db.defs || {}), [def.id]: nextDef } }, `${t.code} disabled from ${fmtDate(since)}`, def.id)
    setDisableOpen(false)
  }
  function enable() {
    const at = new Date().toISOString()
    const { disabled: _d, ...rest } = def
    const nextDef: FormDef = { ...rest, history: [...def.history, { at, by: person, action: "Enabled", detail: "Form enabled again" }] }
    onCommit({ ...db, defs: { ...(db.defs || {}), [def.id]: nextDef } }, `${t.code} enabled`, def.id)
  }
  const disabledNow = isDisabled(def.id)
  const previewRecord: FormRecord = { id: "preview", ref: "", templateId: def.id, rev: isNew ? 1 : base.rev + 1, header: Object.fromEntries(t.header.map((h) => [h.key, h.default || (h.type === "date" ? todayIso() : "")])), values: {}, extraRows: {}, remarks: "", photos: [], status: "Draft", step: 0, signatures: [], createdBy: person, createdAt: new Date().toISOString() }
  const [previewRec, setPreviewRec] = useState<FormRecord>(previewRecord)

  return (
    <section className="fa-editor">
      <header className="fa-editor-head">
        <button className="forms-back" onClick={onClose}>{tr("← Forms")}</button>
        <div>
          <span className="eyebrow">{isNew ? "New form" : `${t.code} · ${revLabel(currentRevision(def).rev)} in force`}</span>
          <h2>{t.title || "Untitled form"}</h2>
          {!isNew && (disabledNow ? <b className="m-pill bad">Disabled since {fmtDate(def.disabled!.since)} — {def.disabled!.reason}</b> : def.disabled ? <b className="m-pill warn">Disables on {fmtDate(def.disabled.since)}</b> : <b className="m-pill ok">{tr("Active")}</b>)}
        </div>
        {!isNew && (def.disabled ? <button onClick={enable}>{tr("Enable form")}</button> : <button className="fa-danger" onClick={() => setDisableOpen(true)}>{tr("Disable form…")}</button>)}
      </header>
      <div className="forms-tabs">
        {([["details", "Details"], ["fields", "Fields"], ["limits", "Limits text"], ["chain", "Sign-off chain"], ["arabic", "Arabic labels"], ["preview", "Preview"], ...(isNew ? [] : [["history", "History"]])] as [EdTab, string][]).map(([k, l]) => (
          <button key={k} className={tab === k ? "active" : ""} onClick={() => { setTab(k); if (k === "preview") setPreviewRec(previewRecord) }}>{l}</button>
        ))}
      </div>

      {tab === "details" && <DetailsTab t={t} setT={setT} due={due} setDue={setDue} />}
      {tab === "fields" && <FieldsTab t={t} setT={setT} />}
      {tab === "limits" && (
        <div className="ops-panel">
          <h3 className="fa-h">{tr("Guidance box shown at the top of the form")}</h3>
          <p className="ops-muted">One line per point (critical limits, method, notes).</p>
          <textarea className="fa-textarea" rows={8} value={(t.limits || []).join("\n")} onChange={(e) => setT({ ...t, limits: e.target.value.split("\n").filter((x, i, a) => x.trim() || i < a.length - 1) })} />
        </div>
      )}
      {tab === "chain" && <ChainTab t={t} setT={setT} roles={roles} fills={fills} waiting={waitingRecs} />}
      {tab === "preview" && (
        <div className="fa-preview">
          <p className="ops-muted">This is the form exactly as the filler will see it (nothing is saved).</p>
          <FormEditor record={previewRec} template={{ ...t, chain: t.chain.map((s, i) => (i === 0 ? { ...s, roles: fills } : s)) }} preview mobile={false} error={[]} onChange={setPreviewRec} onCancel={() => setTab("details")} onSave={() => undefined} />
        </div>
      )}
      {tab === "arabic" && <ArabicTab t={t} setT={setT} />}
      {tab === "history" && <HistoryTab def={def} />}

      {stranded.length > 0 && (
        <div className="fa-warn">
          <Icon name="alert" size={16} />
          <div>
            <strong>{stranded.length} record{stranded.length === 1 ? " is" : "s are"} waiting for a role you removed from the sign-off chain</strong>
            <small>{stranded.map((r) => `${r.ref} (step ${r.step + 1}: ${templateOf(r)?.chain[r.step]?.roles.join(" / ")})`).join(" · ")}</small>
            <label className="hs-check"><input type="checkbox" checked={moveWaiting} onChange={(e) => setMoveWaiting(e.target.checked)} /> Reassign them: move these records to the new revision so they wait for {t.chain[Math.min(stranded[0].step, t.chain.length - 1)]?.roles.join(" / ") || "the new step"}</label>
          </div>
        </div>
      )}
      {errors.length > 0 && <div className="form-error forms-errors"><Icon name="alert" size={16} /><div>{errors.map((x) => <div key={x}>{x}</div>)}</div></div>}

      {tab !== "history" && (
        <footer className="fa-save">
          <div>
            <strong>{isNew ? "Create this form" : changes.length ? `${changes.length} change${changes.length === 1 ? "" : "s"} → ${revLabel(base.rev + 1)}` : "No changes yet"}</strong>
            {!isNew && changes.length > 0 && <small>{changes.slice(0, 3).join(" · ")}{changes.length > 3 ? ` · +${changes.length - 3} more` : ""}</small>}
            <small>New records use the new revision from the effective date; submitted records keep the revision they were filled on.</small>
          </div>
          <label className="hs-field">{tr("Effective date")}<input type="date" min={todayIso()} value={effective} onChange={(e) => setEffective(e.target.value)} /></label>
          <button onClick={onClose}>{tr("Cancel")}</button>
          <button className="ops-primary" disabled={!isNew && !changes.length} onClick={saveRevision}>{isNew ? "Create form" : `Save as ${revLabel(base.rev + 1)}`}</button>
        </footer>
      )}
      {disableOpen && <DisableDialog title={t.title} openCount={db.records.filter((r) => r.templateId === def.id && r.status === "In review").length} onClose={() => setDisableOpen(false)} onConfirm={setDisabled} />}
    </section>
  )
}

function DisableDialog({ title, openCount, onClose, onConfirm }: { title: string; openCount: number; onClose: () => void; onConfirm: (reason: string, since: string) => void }) {
  const [reason, setReason] = useState("")
  const [since, setSince] = useState(todayIso())
  return (
    <div className="ops-modal-backdrop fx-confirm-backdrop" onClick={onClose}>
      <section className="fx-confirm" role="dialog" aria-modal="true" aria-label="Disable form" onClick={(e) => e.stopPropagation()}>
        <h2>Disable {title}?</h2>
        <ul className="fa-bullets">
          <li>It disappears from Start a form, Today and the dashboard's "due today".</li>
          <li>{tr("Nobody can start new records.")}</li>
          <li>{openCount ? `${openCount} record${openCount === 1 ? "" : "s"} in progress can still be signed to the end.` : "Records in progress can still be signed to the end."}</li>
          <li>Old records stay in All records and the Monthly register, labelled "Disabled since …".</li>
        </ul>
        <label className="hs-field">Reason (required)<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tr("e.g. Replaced by the new combined holding form")} /></label>
        <label className="hs-field">{tr("Effective date")}<input type="date" value={since} onChange={(e) => setSince(e.target.value)} /></label>
        <footer><button onClick={onClose}>{tr("Cancel")}</button><button className="ops-primary fa-danger-btn" disabled={!reason.trim()} onClick={() => onConfirm(reason.trim(), since)}>{tr("Disable form")}</button></footer>
      </section>
    </div>
  )
}

function DetailsTab({ t, setT, due, setDue }: { t: FormTemplate; setT: (t: FormTemplate) => void; due: DueSlot[]; setDue: (d: DueSlot[]) => void }) {
  const slotFields = t.header.filter((h) => h.type === "select" && h.options?.length && ["meal", "shift", "unit", "site"].includes(h.key))
  return (
    <div className="ops-panel">
      <div className="hs-form-grid">
        <label className="hs-field">{tr("Code")}<input value={t.code} onChange={(e) => setT({ ...t, code: e.target.value })} placeholder={tr("e.g. CCP-RF-05")} /></label>
        <label className="hs-field">{tr("Category")}<input value={t.category} onChange={(e) => setT({ ...t, category: e.target.value })} /></label>
        <label className="hs-field">{tr("English title")}<input value={t.title} onChange={(e) => setT({ ...t, title: e.target.value })} /></label>
        <label className="hs-field">{tr("Arabic title")}<input dir="rtl" value={t.titleAr || ""} onChange={(e) => setT({ ...t, titleAr: e.target.value })} /></label>
        <label className="hs-field">{tr("Frequency")}
          <Select value={t.frequency} onChange={(e) => setT({ ...t, frequency: e.target.value as FormTemplate["frequency"] })}>
            {frequencies.map((f) => <option key={f}>{f}</option>)}
          </Select>
        </label>
        <label className="hs-field">{tr("Photo evidence")}
          <Select value={t.photoRequired ? "Required" : "Optional"} onChange={(e) => setT({ ...t, photoRequired: e.target.value === "Required" })}><option>{tr("Optional")}</option><option>{tr("Required")}</option></Select>
        </label>
      </div>
      <h3 className="fa-h">{tr("Due times")} <small>{tr("feed the Today view")}</small></h3>
      <div className="fa-due">
        {due.map((d, i) => (
          <div key={i} className="fa-due-row">
            <input type="time" value={d.time} onChange={(e) => setDue(due.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)))} aria-label="Time" />
            <input value={d.label || ""} placeholder={tr("Label (e.g. Lunch)")} onChange={(e) => setDue(due.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
            {slotFields.map((h) => (
              <Select key={h.key} value={d.header?.[h.key] || ""} aria-label={h.label} onChange={(e) => setDue(due.map((x, j) => (j === i ? { ...x, header: { ...(x.header || {}), [h.key]: e.target.value }, label: x.label || e.target.value } : x)))}>
                <option value="">{h.label}: any</option>
                {h.options!.map((o) => <option key={o}>{o}</option>)}
              </Select>
            ))}
            <button className="hs-link" onClick={() => setDue(due.filter((_, j) => j !== i))}>{tr("Remove")}</button>
          </div>
        ))}
        {!due.length && <p className="ops-muted">{tr("No due times — the form is started when needed and does not appear in Today.")}</p>}
        <button className="forms-addrow-btn" onClick={() => setDue([...due, { time: "09:00" }])}><Icon name="plus" size={14} /> {tr("Add due time")}</button>
      </div>
    </div>
  )
}

function Mover({ onUp, onDown, onRemove, upDisabled, downDisabled }: { onUp: () => void; onDown: () => void; onRemove: () => void; upDisabled?: boolean; downDisabled?: boolean }) {
  return (
    <span className="fa-mover">
      <button disabled={upDisabled} onClick={onUp} aria-label="Move up">↑</button>
      <button disabled={downDisabled} onClick={onDown} aria-label="Move down">↓</button>
      <button onClick={onRemove} aria-label="Remove">✕</button>
    </span>
  )
}
const move = <T,>(list: T[], i: number, d: number) => {
  const next = [...list]
  const [x] = next.splice(i, 1)
  next.splice(i + d, 0, x)
  return next
}

function FieldsTab({ t, setT }: { t: FormTemplate; setT: (t: FormTemplate) => void }) {
  const setSection = (i: number, s: Section) => setT({ ...t, sections: t.sections.map((x, j) => (j === i ? s : x)) })
  const setHeader = (h: HeaderField[]) => setT({ ...t, header: h })
  const [newRows, setNewRows] = useState<Record<number, string>>({})
  return (
    <div className="fa-fields">
      <div className="ops-panel">
        <h3 className="fa-h">{tr("Header fields")} <small>asked once per record (date, meal, site, unit…)</small></h3>
        <div className="forms-table-wrap"><table className="hs-table compact fa-grid">
          <thead><tr><th>{tr("Label")}</th><th>{tr("Type")}</th><th>Choices (comma-separated)</th><th>{tr("Default")}</th><th /></tr></thead>
          <tbody>
            {t.header.map((h, i) => (
              <tr key={i}>
                <td><input value={h.label} onChange={(e) => setHeader(t.header.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} /></td>
                <td>
                  <Select value={h.type || "text"} onChange={(e) => setHeader(t.header.map((x, j) => (j === i ? { ...x, type: e.target.value as HeaderField["type"] } : x)))}>
                    <option value="text">{tr("Text")}</option><option value="select">{tr("Choice list")}</option><option value="date">{tr("Date")}</option><option value="time">{tr("Time")}</option><option value="number">{tr("Number")}</option>
                  </Select>
                </td>
                <td>{h.type === "select" ? <input value={(h.options || []).join(", ")} onChange={(e) => setHeader(t.header.map((x, j) => (j === i ? { ...x, options: e.target.value.split(",").map((o) => o.trim()).filter(Boolean) } : x)))} /> : <span className="ops-muted">—</span>}</td>
                <td><input value={h.default || ""} placeholder={h.type === "date" ? "today" : ""} onChange={(e) => setHeader(t.header.map((x, j) => (j === i ? { ...x, default: e.target.value || undefined } : x)))} /></td>
                <td><Mover upDisabled={i === 0} downDisabled={i === t.header.length - 1} onUp={() => setHeader(move(t.header, i, -1))} onDown={() => setHeader(move(t.header, i, 1))} onRemove={() => setHeader(t.header.filter((_, j) => j !== i))} /></td>
              </tr>
            ))}
          </tbody>
        </table></div>
        <button className="forms-addrow-btn" onClick={() => setHeader([...t.header, { key: `${slug("field")}_${t.header.length + 1}`, label: "New field", type: "text" }])}><Icon name="plus" size={14} /> {tr("Add header field")}</button>
      </div>

      {t.sections.map((s, si) => (
        <div key={si} className="ops-panel fa-section">
          <div className="fa-section-head">
            <label className="hs-field">{tr("Section title")}<input value={s.title} onChange={(e) => setSection(si, { ...s, title: e.target.value })} /></label>
            <Mover upDisabled={si === 0} downDisabled={si === t.sections.length - 1} onUp={() => setT({ ...t, sections: move(t.sections, si, -1) })} onDown={() => setT({ ...t, sections: move(t.sections, si, 1) })} onRemove={() => setT({ ...t, sections: t.sections.filter((_, j) => j !== si) })} />
          </div>
          <div className="fa-two">
            <div>
              <h4>Items (rows)</h4>
              {s.rowsBy ? (
                <p className="ops-muted">Items come from the "{t.header.find((h) => h.key === s.rowsBy!.key)?.label}" list (e.g. PPM areas, hospital wards) and are kept as they are.</p>
              ) : (
                <>
                  <ol className="fa-rows">
                    {s.rows.map((row, ri) => (
                      <li key={ri}>
                        <input value={row} onChange={(e) => setSection(si, { ...s, rows: s.rows.map((x, j) => (j === ri ? e.target.value : x)) })} />
                        <Mover upDisabled={ri === 0} downDisabled={ri === s.rows.length - 1} onUp={() => setSection(si, { ...s, rows: move(s.rows, ri, -1) })} onDown={() => setSection(si, { ...s, rows: move(s.rows, ri, 1) })} onRemove={() => setSection(si, { ...s, rows: s.rows.filter((_, j) => j !== ri) })} />
                      </li>
                    ))}
                  </ol>
                  <form className="forms-addrow" onSubmit={(e) => { e.preventDefault(); const v = (newRows[si] || "").trim(); if (!v) return; setSection(si, { ...s, rows: [...s.rows, v] }); setNewRows({ ...newRows, [si]: "" }) }}>
                    <input placeholder={tr("Add an item")} value={newRows[si] || ""} onChange={(e) => setNewRows({ ...newRows, [si]: e.target.value })} />
                    <button type="submit"><Icon name="plus" size={14} /> {tr("Add")}</button>
                  </form>
                </>
              )}
              <label className="hs-check fa-check"><input type="checkbox" checked={!!s.addRows} onChange={(e) => setSection(si, { ...s, addRows: e.target.checked ? s.addRows || "Item" : undefined })} /> {tr("Fillers may + Add row")}</label>
              {s.addRows && <label className="hs-field">{tr("Name of an added row")}<input value={s.addRows} onChange={(e) => setSection(si, { ...s, addRows: e.target.value })} /></label>}
              <label className="hs-field">Re-check out-of-limit readings after (minutes)<input type="number" min={0} value={s.recheck || ""} placeholder={tr("no re-check")} onChange={(e) => setSection(si, { ...s, recheck: Number(e.target.value) || undefined })} /></label>
            </div>
            <div>
              <h4>Readings (columns)</h4>
              {s.columnsBy ? (
                <p className="ops-muted">Readings come from the "{t.header.find((h) => h.key === s.columnsBy!.key)?.label}" list and are kept as they are.</p>
              ) : (
                <div className="forms-table-wrap"><table className="hs-table compact fa-grid">
                  <thead><tr><th>{tr("Name")}</th><th>{tr("Type")}</th><th>{tr("Unit")}</th><th>{tr("Min")}</th><th>{tr("Max")}</th><th title="An out-of-limit value requires a corrective action">{tr("Action req.")}</th><th /></tr></thead>
                  <tbody>
                    {s.columns.map((c, ci) => {
                      const setCol = (patch: Partial<Column>) => setSection(si, { ...s, columns: s.columns.map((x, j) => (j === ci ? { ...x, ...patch } : x)) })
                      const numeric = c.type === "temp" || c.type === "number"
                      return (
                        <tr key={ci}>
                          <td>
                            <input value={c.label} onChange={(e) => setCol({ label: e.target.value })} />
                            {(c.type === "select" || c.type === "multi") && <input className="fa-options" placeholder={tr("Choices, comma-separated")} value={(c.options || []).join(", ")} onChange={(e) => setCol({ options: e.target.value.split(",").map((o) => o.trim()).filter(Boolean) })} />}
                            {(c.limitsBy || c.within || s.rowLimits) && <small className="ops-muted">Has an advanced rule (kept)</small>}
                          </td>
                          <td>
                            <Select value={c.type} onChange={(e) => {
                              const type = e.target.value as ColType
                              setCol({ type, unit: type === "temp" ? c.unit || "°C" : numeric ? c.unit : undefined, options: type === "rating" ? ratingOptions : c.options, flagOn: type === "rating" ? ["3 Not acceptable"] : c.flagOn })
                            }}>
                              {colTypes.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                            </Select>
                          </td>
                          <td>{numeric ? <input className="fa-num" value={c.unit || ""} onChange={(e) => setCol({ unit: e.target.value || undefined })} /> : "—"}</td>
                          <td>{numeric ? <input className="fa-num" type="number" step="any" value={c.min ?? ""} onChange={(e) => setCol({ min: e.target.value === "" ? undefined : Number(e.target.value) })} /> : "—"}</td>
                          <td>{numeric ? <input className="fa-num" type="number" step="any" value={c.max ?? ""} onChange={(e) => setCol({ max: e.target.value === "" ? undefined : Number(e.target.value) })} /> : "—"}</td>
                          <td><input type="checkbox" checked={!c.noAction} onChange={(e) => setCol({ noAction: !e.target.checked || undefined })} aria-label="Corrective action required" /></td>
                          <td><Mover upDisabled={ci === 0} downDisabled={ci === s.columns.length - 1} onUp={() => setSection(si, { ...s, columns: move(s.columns, ci, -1) })} onDown={() => setSection(si, { ...s, columns: move(s.columns, ci, 1) })} onRemove={() => setSection(si, { ...s, columns: s.columns.filter((_, j) => j !== ci) })} /></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table></div>
              )}
              {!s.columnsBy && <button className="forms-addrow-btn" onClick={() => setSection(si, { ...s, columns: [...s.columns, { key: `r${Date.now().toString(36)}`, label: "New reading", type: "number" }] })}><Icon name="plus" size={14} /> {tr("Add reading")}</button>}
            </div>
          </div>
        </div>
      ))}
      <button className="forms-addrow-btn" onClick={() => setT({ ...t, sections: [...t.sections, { title: `Section ${t.sections.length + 1}`, rows: ["Item 1"], columns: [{ key: "ok", label: "Done", type: "yesno" }] }] })}><Icon name="plus" size={14} /> {tr("Add section")}</button>
    </div>
  )
}

function ChainTab({ t, setT, roles, fills, waiting }: { t: FormTemplate; setT: (t: FormTemplate) => void; roles: string[]; fills: string[]; waiting: FormRecord[] }) {
  const setStep = (i: number, s: Step) => setT({ ...t, chain: t.chain.map((x, j) => (j === i ? s : x)) })
  const waitingAt = (i: number) => waiting.filter((r) => r.step === i)
  return (
    <div className="ops-panel">
      <h3 className="fa-h">{tr("Sign-off chain")} <small>roles are picked from the role list; who fills the form is set in Access</small></h3>
      <ol className="fa-chain">
        {t.chain.map((s, i) => (
          <li key={i}>
            <span className="fa-chain-n">{i + 1}</span>
            <div className="fa-chain-body">
              <div className="hs-form-grid">
                <label className="hs-field">{tr("Label")}
                  <Select value={s.label} onChange={(e) => setStep(i, { ...s, label: e.target.value })}>
                    {[...new Set([...stepLabels, s.label])].map((l) => <option key={l}>{l}</option>)}
                  </Select>
                </label>
                <label className="hs-field">{tr("Title printed on the form")}<input value={s.title} onChange={(e) => setStep(i, { ...s, title: e.target.value })} /></label>
              </div>
              {i === 0 ? (
                <p className="fa-fillers">{tr("Filled and signed by the roles with")} <b>{tr("Fill")}</b> access: {fills.length ? fills.map((r) => <b key={r} className="m-pill ok">{r}</b>) : <b className="m-pill bad">{tr("none yet — set in Access")}</b>}</p>
              ) : (
                <div className="fa-roles" role="group" aria-label={`Roles for ${s.label}`}>
                  {roles.map((r) => {
                    const on = s.roles.includes(r)
                    const blocked = on && waitingAt(i).length > 0 && s.roles.length === 1
                    return (
                      <button key={r} className={on ? "on" : ""} title={blocked ? `${waitingAt(i).length} records are waiting for this role — add another role first` : ""} onClick={() => setStep(i, { ...s, roles: on ? s.roles.filter((x) => x !== r) : [...s.roles, r] })}>{r}</button>
                    )
                  })}
                </div>
              )}
              {i > 0 && waitingAt(i).length > 0 && <small className="fa-waiting">{waitingAt(i).length} record{waitingAt(i).length === 1 ? " is" : "s are"} waiting for this step ({s.roles.join(" / ") || "no role"})</small>}
            </div>
            {i > 0 && <Mover upDisabled={i === 1} downDisabled={i === t.chain.length - 1} onUp={() => setT({ ...t, chain: move(t.chain, i, -1) })} onDown={() => setT({ ...t, chain: move(t.chain, i, 1) })} onRemove={() => setT({ ...t, chain: t.chain.filter((_, j) => j !== i) })} />}
          </li>
        ))}
      </ol>
      <button className="forms-addrow-btn" onClick={() => setT({ ...t, chain: [...t.chain, { label: "Approved by", title: "", org: "", roles: [] }] })}><Icon name="plus" size={14} /> {tr("Add step")}</button>
    </div>
  )
}

/** Every piece of English text on the form, in the order it is printed. */
function formTexts(t: FormTemplate): string[] {
  const out: string[] = [t.title]
  t.header.forEach((h) => out.push(h.label, ...(h.options || [])))
  t.sections.forEach((sec) => {
    out.push(sec.title, ...(sec.note ? [sec.note] : []), ...sec.rows, ...Object.values(sec.rowsBy?.map || {}).flat())
    const cols = [...sec.columns, ...Object.values(sec.columnsBy?.map || {}).flat()]
    cols.forEach((c) => out.push(c.label, ...(c.options || [])))
  })
  out.push(...(t.limits || []))
  t.chain.forEach((st) => out.push(st.label, st.title))
  return [...new Set(out.map((x) => x.trim()).filter((x) => /[A-Za-z]/.test(x)))]
}

/** D6: Arabic for this form's own text. Blank uses the shared translation; missing ones are listed first. */
function ArabicTab({ t, setT }: { t: FormTemplate; setT: (t: FormTemplate) => void }) {
  const [onlyMissing, setOnlyMissing] = useState(false)
  const texts = formTexts(t).filter((x) => x !== t.title)
  const own = t.ar || {}
  const missing = texts.filter((x) => !hasFormAr(x, own))
  const list = onlyMissing ? missing : [...missing, ...texts.filter((x) => hasFormAr(x, own))]
  const set = (en: string, ar: string) => {
    const next = { ...own }
    if (ar.trim()) next[en] = ar
    else delete next[en]
    setT({ ...t, ar: next })
  }
  return (
    <div className="fa-panel fa-arabic">
      <p className="fa-hint">{tr("Arabic shown on screen when the app is switched to العربية. Leave blank to use the shared translation.")}</p>
      <div className="fa-ar-head">
        <span className={`m-pill ${missing.length ? "warn" : "ok"}`}>{missing.length ? `${missing.length} · ${tr("Missing Arabic")}` : tr("All labels have Arabic")}</span>
        <label className="fa-check"><input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} /> {tr("Missing Arabic")}</label>
      </div>
      <div className="forms-table-wrap"><table className="hs-table compact fa-ar-table">
        <thead><tr><th>{tr("English")}</th><th>{tr("Arabic")}</th></tr></thead>
        <tbody>
          {list.map((en) => (
            <tr key={en} className={hasFormAr(en, own) ? "" : "fa-ar-missing"}>
              <td translate="no" dir="ltr">{en}</td>
              <td><input dir="rtl" value={own[en] || ""} placeholder={formArDefault(en) || "—"} onChange={(e) => set(en, e.target.value)} /></td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </div>
  )
}

function HistoryTab({ def }: { def: FormDef }) {
  const cur = currentRevision(def).rev
  return (
    <div className="fa-history">
      <div className="ops-panel">
        <h3 className="fa-h">{tr("Revisions")}</h3>
        {[...def.revisions].reverse().map((r) => (
          <article key={r.rev} className="fa-rev">
            <header><strong>{revLabel(r.rev)}</strong>{r.rev === cur && <b className="m-pill ok">{tr("In force")}</b>}{r.effective > todayIso() && <b className="m-pill warn">From {fmtDate(r.effective)}</b>}<small>effective {fmtDate(r.effective)} · saved {fmtDate(r.at)} by {r.by}</small></header>
            <ul>{r.changes.map((c, i) => <li key={i}>{c}</li>)}</ul>
          </article>
        ))}
      </div>
      <div className="ops-panel">
        <h3 className="fa-h">{tr("Activity")}</h3>
        {[...def.history].reverse().map((h, i) => (
          <div key={i} className="hs-rp-line"><span><strong>{h.action}</strong><small>{h.detail}</small></span><span className="hs-rp-right"><small>{fmtDate(h.at)}</small><small>{h.by}</small></span></div>
        ))}
      </div>
    </div>
  )
}

/* ───────────── C1: access matrix (forms × roles) and role view ───────────── */
function AccessMatrix({ db, dept, defs, person, onCommit }: { db: FormsDb; dept: string; defs: FormDef[]; person: string; onCommit: (db: FormsDb, msg: string) => void }) {
  const roles = deptRoles(dept)
  const [pending, setPending] = useState<Record<string, Record<string, Access | null>>>({})
  const [view, setView] = useState<"matrix" | "role">("matrix")
  const [roleSel, setRoleSel] = useState(roles[0])
  const [q, setQ] = useState("")
  const [errors, setErrors] = useState<string[]>([])
  const value = (d: FormDef, r: string): Access | null => (pending[d.id] && r in pending[d.id] ? pending[d.id][r] : d.access[r] || null)
  const setCell = (d: FormDef, r: string, v: Access | null) => setPending({ ...pending, [d.id]: { ...(pending[d.id] || {}), [r]: v } })
  const signs = (d: FormDef, r: string) => currentRevision(d).template.chain.map((s, i) => (i > 0 && s.roles.includes(r) ? i + 1 : 0)).filter(Boolean)
  const list = defs.filter((d) => `${currentRevision(d).template.code} ${currentRevision(d).template.title}`.toLowerCase().includes(q.toLowerCase()))
  const changedCount = Object.values(pending).reduce((n, m) => n + Object.keys(m).length, 0)
  function saveAccess() {
    const e: string[] = []
    const nextDefs = { ...(db.defs || {}) }
    const at = new Date().toISOString()
    Object.entries(pending).forEach(([id, changes]) => {
      const d = nextDefs[id]
      const access = { ...d.access }
      const notes: string[] = []
      Object.entries(changes).forEach(([r, v]) => {
        const before = access[r] || "—"
        if (v) access[r] = v
        else delete access[r]
        if (before !== (v || "—")) notes.push(`${r}: ${before} → ${v || "—"}`)
      })
      if (!isDisabled(id) && !Object.values(access).includes("Fill")) e.push(`${currentRevision(d).template.code} ${currentRevision(d).template.title}: needs at least one Fill role`)
      if (notes.length) nextDefs[id] = { ...d, access, history: [...d.history, { at, by: person, action: "Access changed", detail: notes.join(" · ") }] }
    })
    setErrors(e)
    if (e.length) return
    onCommit({ ...db, defs: nextDefs }, `Access saved for ${Object.keys(pending).length} form${Object.keys(pending).length === 1 ? "" : "s"}`)
    setPending({})
  }
  const Cell = ({ d, r }: { d: FormDef; r: string }) => {
    const v = value(d, r)
    const st = signs(d, r)
    const dirty = pending[d.id] && r in pending[d.id]
    return (
      <td className={`fa-cell ${v === "Fill" ? "fill" : v === "View" ? "view" : st.length ? "view" : ""} ${dirty ? "dirty" : ""}`}>
        <Select value={v || (st.length ? "View" : "")} aria-label={`${r} on ${currentRevision(d).template.code}`} onChange={(e) => setCell(d, r, (e.target.value || null) as Access | null)}>
          <option value="Fill">{tr("Fill")}</option>
          <option value="View">{tr("View")}</option>
          {!st.length && <option value="">—</option>}
        </Select>
        {st.length > 0 && <small className="fa-sign" title="Set by the sign-off chain">Signs step {st.join(", ")}</small>}
      </td>
    )
  }
  return (
    <div className="ops-panel hs-flush">
      <div className="forms-toolbar">
        <div className="forms-filter">
          <button className={view === "matrix" ? "active" : ""} onClick={() => setView("matrix")}>{tr("Forms × roles")}</button>
          <button className={view === "role" ? "active" : ""} onClick={() => setView("role")}>{tr("By role")}</button>
        </div>
        {view === "role" && (
          <Select value={roleSel} onChange={(e) => setRoleSel(e.target.value)} aria-label="Role">
            {roles.map((r) => <option key={r}>{r}</option>)}
          </Select>
        )}
        <span className="forms-search"><Icon name="search" size={15} /><input placeholder={tr("Search forms…")} value={q} onChange={(e) => setQ(e.target.value)} /></span>
        <button className="ops-primary" disabled={!changedCount} onClick={saveAccess}>Save access{changedCount ? ` (${changedCount})` : ""}</button>
      </div>
      <p className="ops-muted fa-legend"><b className="fa-key fill">{tr("Fill")}</b> {tr("can start and submit ·")} <b className="fa-key view">{tr("View")}</b> {tr("sees records, can't start ·")} <b className="fa-key">—</b> {tr("doesn't see the form ·")} <b>{tr("Signs step n")}</b> comes from the sign-off chain (edit it in the form's Sign-off tab)</p>
      {errors.length > 0 && <div className="form-error forms-errors"><Icon name="alert" size={16} /><div>{errors.map((x) => <div key={x}>{x}</div>)}</div></div>}
      {view === "matrix" ? (
        <div className="forms-table-wrap">
          <table className="hs-table compact fa-matrix">
            <thead><tr><th>{tr("Form")}</th>{roles.map((r) => <th key={r}><span>{r}</span></th>)}</tr></thead>
            <tbody>
              {list.map((d) => {
                const t = currentRevision(d).template
                return (
                  <tr key={d.id} className={isDisabled(d.id) ? "fa-off" : ""}>
                    <th><span className="forms-code">{t.code}</span><small>{t.title}{isDisabled(d.id) ? " · disabled" : ""}</small></th>
                    {roles.map((r) => <Cell key={r} d={d} r={r} />)}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <RoleView list={list} role={roleSel} value={value} signs={signs} setCell={setCell} />
      )}
    </div>
  )
}
function RoleView({ list, role, value, signs, setCell }: { list: FormDef[]; role: string; value: (d: FormDef, r: string) => Access | null; signs: (d: FormDef, r: string) => number[]; setCell: (d: FormDef, r: string, v: Access | null) => void }): ReactNode {
  const counts = { Fill: list.filter((d) => value(d, role) === "Fill").length, View: list.filter((d) => value(d, role) === "View").length, Sign: list.filter((d) => signs(d, role).length).length }
  return (
    <div>
      <p className="fa-role-sum"><b>{role}</b> fills {counts.Fill} · views {counts.View} · signs {counts.Sign} form{counts.Sign === 1 ? "" : "s"}</p>
      <div className="forms-table-wrap"><table className="hs-table compact">
        <thead><tr><th>{tr("Form")}</th><th>{tr("Access")}</th><th>{tr("Signs")}</th></tr></thead>
        <tbody>
          {list.map((d) => {
            const t = currentRevision(d).template
            const st = signs(d, role)
            const v = value(d, role) || (st.length ? "View" : "")
            return (
              <tr key={d.id}>
                <td><span className="forms-code">{t.code}</span> {t.title}</td>
                <td>
                  <span className="forms-seg fa-seg">
                    {(["Fill", "View", ""] as const).map((o) => (
                      <button key={o || "none"} disabled={o === "" && st.length > 0} className={v === o ? "on" : ""} onClick={() => setCell(d, role, (o || null) as Access | null)}>{o || "—"}</button>
                    ))}
                  </span>
                </td>
                <td>{st.length ? `Step ${st.join(", ")}` : "—"}</td>
              </tr>
            )
          })}
        </tbody>
      </table></div>
    </div>
  )
}
