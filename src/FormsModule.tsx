import { PrintButton, type PrintDoc } from "./HousingExtras"
import { formArDefault } from "./i18n"
import React, { useEffect, useMemo, useState } from "react"
import Icon from "./Icon"
import { accountFor, clearPendingOpen, rememberOpen, takePendingOpen } from "./departments"
import { compressImage } from "./operations-data"
import {
  allTemplates,
  canFill,
  canSee,
  canSign,
  cellIssue,
  cellKey,
  colsOf,
  currentRevision,
  defOf,
  isDisabled,
  isFormAdmin,
  latestRevision,
  needsInspection,
  optionsOf,
  recheckKey,
  recheckOf,
  revLabel,
  signerSteps,
  templateById,
  templateOf,
  val,
  formsKey,
  issuesOf,
  snapshot,
  limitText,
  loadForms,
  nextRef,
  rowsOf,
  saveForms,
  validate,
  type Column,
  type DueSlot,
  type FormRecord,
  type FormTemplate,
  type FormsDb,
  startBlocker, submitBlocker, signRecord, canEditRecord, ownersOf, type SignAction,
} from "./forms-data"
import Select from "./Select"
import { isAr, t as tr, tf } from "./i18n"
import { isOnline, useOnline } from "./net"
import { onFormEvent, onFormSigned, onFormSubmitted } from "./form-links"
import { OPEN_EVENT, openRecord, routedItems, taskClosed, takeOpen, useEngine } from "./engine"
import { prefillFor } from "./form-prefill"
import { routeInfo, ROUTED_FORMS } from "./routing"

export type FormsTab = "today" | "signoffs" | "records" | "library" | "register"
type Props = {
  dept: "housekeeping" | "food" | "all"
  role: string
  person: string
  mobile: boolean
  tab?: FormsTab
  onToast?: (message: string) => void
  /** Demo: switch to the account that must act next. */
  onSwitchRole?: (role: string) => void
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
const today = () => new Date().toISOString().slice(0, 10)
const statusTone = (s: FormRecord["status"]) => (s === "Approved" ? "ok" : s === "Returned" ? "bad" : s === "Draft" ? "" : "warn")

/** 466 → "7 h 46 min", 45 → "45 min", 120 → "2 h". */
export const duration = (min: number) => {
  const h = Math.floor(min / 60), m = Math.round(min % 60)
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`
}

const UNSAVED_KEY = "kfmc-form-unsaved"
/** The form that was being filled on this device, if this role may still fill it. */
function keptDraft(role: string): FormRecord | null {
  try {
    const kept = JSON.parse(localStorage.getItem(UNSAVED_KEY) || "null") as FormRecord | null
    const t = kept && templateOf(kept)
    return kept && t && canFill(t, role) ? kept : null
  } catch {
    return null
  }
}

/** Shared hook so dashboards read the same form records the module writes. */
export function useForms() {
  const [db, setDb] = useState<FormsDb>(loadForms)
  useEffect(() => {
    const sync = (e: StorageEvent) => e.key === formsKey && setDb(loadForms())
    window.addEventListener("storage", sync)
    return () => window.removeEventListener("storage", sync)
  }, [])
  const commit = (input: FormsDb) => {
    // Offline (D7): every record this write changes stays on the device, flagged to sync later.
    let next = input
    if (!isOnline()) {
      const before = new Map(loadForms().records.map((r) => [r.id, r]))
      next = { ...input, records: input.records.map((r) => (before.get(r.id) === r || JSON.stringify(before.get(r.id)) === JSON.stringify(r) ? r : { ...r, pendingSync: true })) }
    }
    try {
      saveForms(next)
      setDb(next)
      return true
    } catch {
      return false
    }
  }
  return [db, commit] as const
}

/** Sends records kept on the device while offline. Returns how many were sent. */
export function syncPending(): number {
  const db = loadForms()
  const waiting = db.records.filter((r) => r.pendingSync).length
  if (!waiting || !isOnline()) return 0
  saveForms({ ...db, records: db.records.map((r) => (r.pendingSync ? { ...r, pendingSync: false } : r)) })
  window.dispatchEvent(new StorageEvent("storage", { key: formsKey }))
  return waiting
}

/** Small "Offline – will sync" badge (D7). */
export function SyncBadge({ record }: { record?: FormRecord }) {
  const online = useOnline()
  if (record ? !record.pendingSync : online) return null
  return <b className="sync-badge" title={tr("Saved on this device. It will be sent when the connection returns.")}><i /> {online ? tr("Sending…") : tr("Offline – will sync")}</b>
}

/** Meal from the clock (D4): breakfast until 10:30, lunch until 16:00, then dinner. */
export const mealNow = (d = new Date()) => {
  const m = d.getHours() * 60 + d.getMinutes()
  return m < 630 ? "Breakfast" : m < 960 ? "Lunch" : "Dinner"
}
const dateOf = (r: FormRecord) => r.header.date || r.createdAt.slice(0, 10)
const GRACE_MIN = 30
type TodaySlot = { t: FormTemplate; time: string; label: string; header: Record<string, string>; rec?: FormRecord; state: "Not started" | "Draft" | "Submitted" | "Returned" | "Overdue" | "Late"; minutesLate: number }
/** Due slots for today (D1): each form's due times, expanded per unit for daily forms grouped by a unit list. */
export function todaySlots(db: FormsDb, forms: FormTemplate[], now = new Date(), role?: string): TodaySlot[] {
  const day = now.toISOString().slice(0, 10)
  const nowMin = now.getHours() * 60 + now.getMinutes()
  const out: TodaySlot[] = []
  forms.forEach((t) => {
    const def = defOf(t.id)
    if (!def || isDisabled(t.id)) return
    def.dueTimes.forEach((slot: DueSlot) => {
      // Weekly / monthly forms are due only on their day; site-split forms only for that site's owner.
      if (slot.weekday !== undefined && now.getDay() !== slot.weekday) return
      if (slot.monthDays && now.getDate() > slot.monthDays) return
      if (role && t.siteOwners && slot.header?.[t.siteOwners.key] && !ownersOf(t, slot.header).includes(role)) return
      const unitField = t.registerKey ? t.header.find((h) => h.key === t.registerKey && h.type === "select" && h.options?.length) : undefined
      const expand = t.frequency === "Daily" && unitField && !slot.header?.[unitField.key] ? unitField.options!.map((o) => ({ ...slot.header, [unitField.key]: o })) : [slot.header || {}]
      expand.forEach((header) => {
        const recs = db.records.filter((r) => r.templateId === t.id && dateOf(r) === day && Object.entries(header).every(([k, v]) => r.header[k] === v)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        const rec = recs.find((r) => r.status !== "Draft") || recs[0]
        const [h, m] = slot.time.split(":").map(Number)
        const late = nowMin - (h * 60 + m)
        const submitted = rec && (rec.status === "In review" || rec.status === "Approved")
        const state: TodaySlot["state"] = submitted ? "Submitted" : rec?.status === "Returned" ? "Returned" : late > GRACE_MIN ? "Late" : late > 0 ? "Overdue" : rec?.status === "Draft" ? "Draft" : "Not started"
        out.push({ t, time: slot.time, label: [slot.label, ...Object.values(header).filter((v) => v !== slot.label)].filter(Boolean).join(" · "), header, rec, state, minutesLate: late })
      })
    })
  })
  return out.sort((a, b) => a.time.localeCompare(b.time) || a.t.title.localeCompare(b.t.title))
}

export default function FormsModule({ dept, role, person, mobile, tab: initialTab, onToast, onSwitchRole }: Props) {
  const [db, save] = useForms()
  const all = useMemo(() => allTemplates().filter((t) => dept === "all" || t.dept === dept), [dept, db])
  const visible = all.filter((t) => canSee(t, role))
  const fillable = visible.filter((t) => canFill(t, role))
  const signer = visible.some((t) => signerSteps(t, role).length > 0)
  const supervisor = signer || isFormAdmin(dept === "all" ? "food" : dept, role)
  const signQueue = db.records.filter((r) => {
    const t = templateOf(r)
    return t && visible.some((v) => v.id === t.id) && canSign(t, r, role)
  })
  const defaultTab: FormsTab = signer ? "signoffs" : fillable.length ? "today" : "records"
  const [tab, setTab] = useState<FormsTab>(initialTab || defaultTab)
  const [openId, setOpenId] = useState<string | null>(() => takePendingOpen("form"))
  useEffect(() => clearPendingOpen(), [])
  // A task, approval or notification elsewhere asked to open a record or start a pre-filled form.
  useEffect(() => {
    const consume = () => {
      const target = takeOpen(["form", "start"])
      if (!target) return
      if (target.type === "form") setOpenId(target.id)
      else {
        const t = templateById(target.id)
        if (t) start(t, target.header || {})
        else toast(tr("Your role can’t fill this form"))
      }
    }
    consume()
    window.addEventListener(OPEN_EVENT, consume)
    return () => window.removeEventListener(OPEN_EVENT, consume)
  }, [])
  const [restored] = useState(() => (openId ? null : keptDraft(role)))
  const [draft, setDraft] = useState<FormRecord | null>(restored)
  const [query, setQuery] = useState("")
  const [libQuery, setLibQuery] = useState("")
  const [status, setStatus] = useState("All")
  const [formFilter, setFormFilter] = useState("All")
  const [category, setCategory] = useState("All")
  const [showAll, setShowAll] = useState(false)
  const [bulk, setBulk] = useState(false)
  const [error, setError] = useState<string[]>([])
  const toast = (m: string) => onToast?.(m)
  const online = useOnline()
  useEffect(() => {
    if (!online) return
    const sent = syncPending()
    if (sent) toast(tr(sent === 1 ? "Back online · 1 record synced" : "Back online · {n} records synced", { n: sent }))
  }, [online])
  // D7: the form being filled is kept on the device after every change, so a dropped connection,
  // a closed tab or a crash never loses it. It is restored the next time Forms opens.
  useEffect(() => {
    if (draft) localStorage.setItem(UNSAVED_KEY, JSON.stringify(draft))
    else localStorage.removeItem(UNSAVED_KEY)
  }, [draft])
  useEffect(() => {
    if (restored) toast(tr("Unsent form restored from this device"))
  }, [])
  const profile = accountFor(role)?.profile || {}

  const records = db.records
    .filter((r) => visible.some((t) => t.id === r.templateId))
    .filter((r) => formFilter === "All" || r.templateId === formFilter)
    .filter((r) => status === "All" || r.status === status)
    .filter((r) => {
      const t = templateOf(r)!
      const text = `${r.ref} ${t.title} ${t.code} ${Object.values(r.header).join(" ")} ${r.createdBy}`.toLowerCase()
      return text.includes(query.toLowerCase())
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const open = db.records.find((r) => r.id === openId) || null

  /** Start a form pre-filled (D4): date = today, meal from the clock, site / hospital / ward from the user's profile, plus the Today slot. */
  function start(t: FormTemplate, slotHeader: Record<string, string> = {}) {
    const header: Record<string, string> = {}
    t.header.forEach((h) => {
      if (slotHeader[h.key]) header[h.key] = slotHeader[h.key]
      else if (h.default) header[h.key] = h.default
      else if (h.type === "date") header[h.key] = today()
      else if (h.type === "time") header[h.key] = new Date().toTimeString().slice(0, 5)
      else if (h.key === "meal" && h.options?.includes(mealNow())) header[h.key] = mealNow()
      else if (profile[h.key] && (!h.options || h.options.includes(profile[h.key]))) header[h.key] = profile[h.key]
    })
    if (t.header.some((h) => h.key === "month") && !header.month) header.month = new Date().toLocaleDateString("en", { month: "long", year: "numeric" })
    // Food v2: only the owner starts a form (the site decides the owner of kitchen / cafeteria records).
    if (t.siteOwners && !header[t.siteOwners.key]) {
      const mine = Object.entries(t.siteOwners.map).find(([, roles]) => roles.includes(role))
      if (mine) header[t.siteOwners.key] = mine[0]
    }
    const blocked = startBlocker(t, role, header)
    if (blocked) return toast(blocked)
    const def = defOf(t.id)
    setError([])
    const pre = prefillFor(t.id, header)
    if (pre) toast(tr("Pre-filled from today's records — check before submitting"))
    setDraft({ id: crypto.randomUUID(), ref: "", templateId: t.id, rev: def ? currentRevision(def).rev : 1, header, values: pre?.values || {}, extraRows: pre?.extraRows || {}, remarks: pre?.remarks || "", photos: [], status: "Draft", step: 0, signatures: [], createdBy: person, createdAt: new Date().toISOString() })
  }
  function persist(record: FormRecord, submit: boolean) {
    const t = templateOf(record)!
    if (submit) {
      const notOwner = submitBlocker(t, record, role)
      if (notOwner) {
        setError([notOwner])
        return
      }
      if (isDisabled(t.id) && !record.ref) {
        setError([`${t.title} has been disabled — new records can't be submitted.`])
        return
      }
      const problems = validate(t, record)
      if (problems.length) {
        setError(problems)
        return
      }
    }
    let next = db
    let rec = record
    if (!rec.ref) {
      const [ref, seq] = nextRef(db, t)
      rec = { ...rec, ref }
      next = seq
    }
    if (submit) {
      rec = {
        ...rec,
        status: t.chain.length === 1 ? "Approved" : "In review",
        step: 1,
        signatures: [...rec.signatures, { step: 0, label: t.chain[0].label, role, name: person, at: new Date().toISOString(), action: "Signed" }],
      }
    }
    const exists = next.records.some((r) => r.id === rec.id)
    const ok = save({ ...next, records: exists ? next.records.map((r) => (r.id === rec.id ? rec : r)) : [rec, ...next.records] })
    if (!ok) {
      setError(["Browser storage is full. Remove a photo or use a smaller image."])
      return
    }
    setDraft(null)
    setError([])
    setOpenId(rec.id)
    const actor = { role, person }
    if (!exists) onFormEvent(rec, actor, "Created", t.code)
    const made = submit ? onFormSubmitted(rec, actor, Boolean(record.versions?.length)) : { ncrs: 0, wos: 0, tasks: 0 }
    const raised = [made.ncrs && `${made.ncrs} NCR${made.ncrs === 1 ? "" : "s"} raised`, made.wos && `${made.wos} request${made.wos === 1 ? "" : "s"} sent to Support`, made.tasks && `${made.tasks} task${made.tasks === 1 ? "" : "s"} routed to their owners`].filter(Boolean).join(" · ")
    toast((submit ? (t.chain.length === 1 ? `${rec.ref} signed and filed` : `${rec.ref} submitted to ${t.chain[1].title}`) : `${rec.ref} saved as draft`) + (raised ? ` · ${raised}` : ""))
  }
  /** Controlled amendment of an approved record: the approved version is kept and the chain runs again. */
  function amend(record: FormRecord, reason: string) {
    const rec: FormRecord = { ...record, status: "Draft", step: 0, signatures: [], amendments: (record.amendments || 0) + 1, versions: [...(record.versions || []), snapshot(record, person, reason, "Amendment")] }
    save({ ...db, records: db.records.map((r) => (r.id === rec.id ? rec : r)) })
    onFormEvent(rec, { role, person }, "Amendment started", reason)
    setOpenId(null)
    setDraft(rec)
    toast(`${rec.ref} reopened for amendment · approved version kept`)
  }
  const signed = (record: FormRecord, action: SignAction, comment = "") => signRecord(templateOf(record)!, record, { role, person }, action, comment)
  function sign(record: FormRecord, action: SignAction, comment = "") {
    const t = templateOf(record)!
    const [rec, err] = signed(record, action, comment)
    if (err) return toast(err)
    save({ ...db, records: db.records.map((r) => (r.id === rec.id ? rec : r)) })
    onFormSigned(record, rec, { role, person }, comment)
    toast(action === "approve" ? (rec.status === "Approved" ? `${rec.ref} approved` : `${rec.ref} signed · sent to ${t.chain[rec.step].title}`) : action === "reject" ? `${rec.ref} rejected` : rec.status === "Returned" ? `${rec.ref} returned to ${record.createdBy}` : `${rec.ref} returned to ${t.chain[rec.step].title}`)
  }
  const clean = signQueue.filter((r) => !issuesOf(templateOf(r)!, r).length)
  function signAllClean() {
    const ids = new Set(clean.map((r) => r.id))
    const pairs = new Map<string, FormRecord>()
    save({ ...db, records: db.records.map((r) => (ids.has(r.id) ? (pairs.set(r.id, signed(r, "approve")[0]), pairs.get(r.id)!) : r)) })
    clean.forEach((r) => onFormSigned(r, pairs.get(r.id)!, { role, person }, "Signed with “Sign all without flags”"))
    setBulk(false)
    toast(`${clean.length} record${clean.length === 1 ? "" : "s"} signed`)
  }
  const openSlot = (slot: TodaySlot) => {
    if (slot.rec && canEditRecord(slot.t, slot.rec, role)) {
      setError([])
      setDraft(slot.rec)
    } else if (slot.rec) setOpenId(slot.rec.id)
    else start(slot.t, { ...slot.header })
  }

  if (draft) {
    return <FormEditor record={draft} mobile={mobile} error={error} onChange={setDraft} onCancel={() => { setDraft(null); setError([]) }} onSave={(submit) => persist(draft, submit)} />
  }
  if (open) {
    const t = templateOf(open)!
    const editable = canEditRecord(t, open, role)
    return (
      <FormViewer
        record={open}
        template={t}
        mobile={mobile}
        canSign={canSign(t, open, role)}
        editable={editable}
        onBack={() => setOpenId(null)}
        onEdit={() => { setDraft(open); setError([]) }}
        onSign={(action, comment) => sign(open, action, comment)}
        canAmend={open.status === "Approved" && canFill(t, role)}
        onAmend={(reason) => amend(open, reason)}
        role={role}
        onSwitch={onSwitchRole && ((next) => {
          rememberOpen("form", open.id, t.dept === "housekeeping" ? "Official Checklists" : "Forms")
          onSwitchRole(next)
        })}
      />
    )
  }

  const libraryForms = (showAll && supervisor ? visible : fillable).filter((t) => !isDisabled(t.id) || showAll)
  const categories = ["All", ...new Set(libraryForms.map((t) => t.category))]
  const slots = todaySlots(db, fillable, new Date(), role)
  const tabs: [FormsTab, string][] = [
    ...(fillable.length ? ([["today", `Today${slots.filter((x) => x.state === "Overdue" || x.state === "Late").length ? ` · ${slots.filter((x) => x.state === "Overdue" || x.state === "Late").length} overdue` : ""}`]] as [FormsTab, string][]) : []),
    ...(signer ? ([["signoffs", `My sign-offs${signQueue.length ? ` · ${signQueue.length}` : ""}`]] as [FormsTab, string][]) : []),
    ...(fillable.length || supervisor ? ([["library", "Start a form"]] as [FormsTab, string][]) : []),
    ["records", "All records"],
    ["register", "Monthly register"],
  ]
  const activeTab = tabs.some(([k]) => k === tab) ? tab : tabs[0][0]
  return (
    <section className={`forms-module ${mobile ? "is-mobile" : ""}`}>
      <div className="forms-tabs" role="tablist">
        {tabs.map(([key, label]) => (
          <button key={key} role="tab" aria-selected={activeTab === key} className={activeTab === key ? "active" : ""} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>

      {activeTab === "today" && <TodayView slots={slots} onOpen={openSlot} />}

      {activeTab === "signoffs" && (
        <div className="forms-list">
          {signQueue.length > 0 && (
            <div className="fx-bulk">
              <span>{signQueue.length} waiting · {clean.length} without flags · {signQueue.length - clean.length} flagged (open one by one)</span>
              <button className="ops-primary" disabled={!clean.length} onClick={() => setBulk(true)}><Icon name="check" size={14} /> {tr("Sign all without flags")}</button>
            </div>
          )}
          {signQueue.map((r) => <RecordRow key={r.id} record={r} onOpen={() => setOpenId(r.id)} highlight />)}
          {!signQueue.length && (
            <div className="forms-empty">
              <Icon name="check" size={22} />
              <strong>{tr("Nothing waiting for your signature")}</strong>
              <p>{tr("Records reach you when the previous person in the sign-off chain signs.")}</p>
            </div>
          )}
          {bulk && (
            <div className="ops-modal-backdrop fx-confirm-backdrop" onClick={() => setBulk(false)}>
              <section className="fx-confirm" role="dialog" aria-modal="true" aria-label="Sign all without flags" onClick={(e) => e.stopPropagation()}>
                <h2>Sign {clean.length} record{clean.length === 1 ? "" : "s"}?</h2>
                <p className="ops-muted">You sign each as {role}. Records with out-of-limit readings are not included — open those one by one.</p>
                <ul>
                  {clean.map((r) => {
                    const t = templateOf(r)!
                    const details = t.header.filter((h) => r.header[h.key]).slice(0, 3).map((h) => `${h.label}: ${r.header[h.key]}`)
                    return (
                      <li key={r.id}>
                        <strong>{r.ref} — {t.title}</strong>
                        <small>You sign as “{t.chain[r.step]?.label}” · step {r.step + 1} of {t.chain.length}</small>
                        <small>{[...details, `filled by ${r.createdBy}`].join(" · ")}</small>
                      </li>
                    )
                  })}
                </ul>
                <footer><button onClick={() => setBulk(false)}>{tr("Cancel")}</button><button className="ops-primary" onClick={signAllClean}>Sign {clean.length}</button></footer>
              </section>
            </div>
          )}
        </div>
      )}

      {activeTab === "library" && (
        <>
          <div className="forms-toolbar">
            <span className="forms-search">
              <Icon name="search" size={15} />
              <input placeholder={tr("Search forms by name or code…")} value={libQuery} onChange={(e) => setLibQuery(e.target.value)} />
            </span>
            {supervisor && (
              <label className="reg-toggle"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show all forms (view-only for forms you don't fill)</label>
            )}
          </div>
          <div className="forms-filter">
            {categories.map((c) => (
              <button key={c} className={category === c ? "active" : ""} onClick={() => setCategory(c)}>{c}</button>
            ))}
          </div>
          <div className="forms-library">
            {libraryForms
              .filter((t) => category === "All" || t.category === category)
              .filter((t) => `${t.title} ${t.code} ${t.titleAr || ""}`.toLowerCase().includes(libQuery.toLowerCase()))
              .map((t) => (
                <FormCard
                  key={t.id}
                  t={t}
                  db={db}
                  canStart={canFill(t, role)}
                  onStart={() => start(t)}
                  onView={() => { setFormFilter(t.id); setTab("records") }}
                />
              ))}
            {!libraryForms.length && <p className="ops-muted">{tr("No forms to start for your role.")}</p>}
          </div>
        </>
      )}

      {activeTab === "records" && (
        <>
          <div className="forms-toolbar">
            <span className="forms-search">
              <Icon name="search" size={15} />
              <input placeholder={tr("Search ref, form, room, ward…")} value={query} onChange={(e) => setQuery(e.target.value)} />
            </span>
            <Select value={formFilter} onChange={(e) => setFormFilter(e.target.value)} aria-label="Form">
              <option value="All">{tr("All forms")}</option>
              {visible.map((t) => <option key={t.id} value={t.id}>{t.code} · {t.title}</option>)}
            </Select>
            <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
              {["All", "Draft", "In review", "Returned", "Approved"].map((s) => <option key={s}>{s}</option>)}
            </Select>
          </div>
          <div className="forms-list">
            {records.map((r) => <RecordRow key={r.id} record={r} onOpen={() => setOpenId(r.id)} />)}
            {!records.length && <p className="ops-muted">{tr("No records match.")}</p>}
          </div>
        </>
      )}

      {activeTab === "register" && <Register db={db} templates={visible} onOpen={(id) => setOpenId(id)} />}
    </section>
  )
}

function TodayView({ slots, onOpen }: { slots: TodaySlot[]; onOpen: (s: TodaySlot) => void }) {
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({})
  const times = [...new Set(slots.map((s) => s.time))]
  const done = slots.filter((s) => s.state === "Submitted").length
  const tone = (st: TodaySlot["state"]) => (st === "Submitted" ? "ok" : st === "Late" || st === "Returned" ? "bad" : st === "Overdue" ? "warn" : st === "Draft" ? "draft" : "")
  const stateText = (s: TodaySlot) => (s.state === "Late" ? `Overdue · ${duration(s.minutesLate)}` : s.state)
  const worst = (list: TodaySlot[]) => (list.some((x) => x.state === "Late" || x.state === "Returned") ? "bad" : list.some((x) => x.state === "Overdue") ? "warn" : list.every((x) => x.state === "Submitted") ? "ok" : "")
  if (!slots.length) return <div className="forms-empty"><Icon name="clock" size={22} /><strong>{tr("Nothing scheduled for today")}</strong><p>{tr("Forms with due times for your role appear here.")}</p></div>
  const Row = ({ s, sub }: { s: TodaySlot; sub?: boolean }) => (
    <button className={`fx-today-row ${tone(s.state)} ${sub ? "sub" : ""}`} onClick={() => onOpen(s)}>
      <span className="fx-today-time">{sub ? "" : s.time}</span>
      <span className="fx-today-main">
        <strong>{sub ? s.label : s.t.title}</strong>
        <small>{sub ? s.rec?.ref || s.t.code : `${s.t.code}${s.label ? ` · ${s.label}` : ""}${s.rec?.ref ? ` · ${s.rec.ref}` : ""}`}</small>
      </span>
      <b className={`fx-state ${tone(s.state)}`}>{stateText(s)}</b>
      <Icon name="chevron" size={15} />
    </button>
  )
  return (
    <div className="fx-today">
      <div className="fx-today-head">
        <strong>{done} of {slots.length} done today</strong>
        <span className="hs-bar"><i style={{ width: `${(done / slots.length) * 100}%` }} /></span>
        <small>Overdue turns amber at the due time and red after {GRACE_MIN} minutes.</small>
      </div>
      {times.map((time) => {
        const at = slots.filter((s) => s.time === time)
        const byForm = [...new Set(at.map((s) => s.t.id))].map((id) => at.filter((s) => s.t.id === id))
        return (
          <section key={time} className="fx-today-group">
            <h3>{time}</h3>
            {byForm.map((group) => {
              if (group.length === 1) return <Row key={group[0].t.id + group[0].label} s={group[0]} />
              const key = `${time}-${group[0].t.id}`
              const t = group[0].t
              const n = (st: TodaySlot["state"][]) => group.filter((x) => st.includes(x.state)).length
              const parts = [`${n(["Submitted"])} done`, n(["Overdue", "Late"]) && `${n(["Overdue", "Late"])} overdue`, n(["Returned"]) && `${n(["Returned"])} returned`, n(["Not started", "Draft"]) && `${n(["Not started", "Draft"])} to do`].filter(Boolean)
              const unitLabel = t.header.find((h) => h.key === t.registerKey)?.label.toLowerCase() || "items"
              return (
                <div key={key} className="fx-today-bundle">
                  <button className={`fx-today-row ${worst(group)}`} onClick={() => setOpenGroups({ ...openGroups, [key]: !openGroups[key] })} aria-expanded={!!openGroups[key]}>
                    <span className="fx-today-time">{time}</span>
                    <span className="fx-today-main">
                      <strong>{t.title}</strong>
                      <small>{t.code} · {group.length} {unitLabel.includes("no.") ? "units" : unitLabel.endsWith("s") ? unitLabel : `${unitLabel}s`} · {parts.join(" · ")}</small>
                    </span>
                    <b className={`fx-state ${worst(group)}`}>{n(["Submitted"])} / {group.length}</b>
                    <span className={`fx-caret ${openGroups[key] ? "open" : ""}`}>›</span>
                  </button>
                  {openGroups[key] && <div className="fx-today-subs">{group.map((s) => <Row key={s.label} s={s} sub />)}</div>}
                </div>
              )
            })}
          </section>
        )
      })}
    </div>
  )
}

function FormCard({ t, db, canStart, onStart, onView }: { t: FormTemplate; db: FormsDb; canStart: boolean; onStart: () => void; onView: () => void }) {
  const recs = db.records.filter((r) => r.templateId === t.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const last = recs[0]
  const lastLabel = last ? `${[last.header.meal, last.header.shift, last.header.unit, last.header.area, last.header.room].filter(Boolean)[0] || when(last.createdAt).split(",")[0]}, ${new Date(last.createdAt).toTimeString().slice(0, 5)}` : "Never"
  const def = defOf(t.id)
  const pendingSlots = todaySlots(db, [t]).filter((x) => x.state !== "Submitted")
  const nextSlot = pendingSlots[0]
  const nextText = !def?.dueTimes.length
    ? "When needed"
    : !nextSlot
      ? "Done for today"
      : nextSlot.state === "Overdue" || nextSlot.state === "Late"
        ? `Overdue since ${nextSlot.time}${pendingSlots.length > 1 ? ` · ${pendingSlots.length} open` : ""}`
        : `${nextSlot.label ? `${nextSlot.label.split(" · ")[0]}, ` : ""}${nextSlot.time}`
  const disabled = isDisabled(t.id)
  return (
    <article className={`${canStart ? "" : "locked"} ${disabled ? "disabled" : ""}`}>
      <header>
        <span className="forms-code">{t.code}</span>
        <span className="m-pill">{t.frequency}</span>
      </header>
      <strong>{t.title}</strong>
      {t.titleAr && <small dir="rtl">{t.titleAr}</small>}
      <span className="fx-steps" aria-label={`Sign-off: ${t.chain.map((c) => c.title).join(", ")}`}>
        {t.chain.map((c, i) => <i key={i} title={`${i + 1}. ${c.label} — ${c.title}`} />)}
        <em>{t.chain.length} step{t.chain.length === 1 ? "" : "s"}</em>
      </span>
      <dl className="fx-meta">
        <dt>{tr("Last done")}</dt><dd>{lastLabel}</dd>
        <dt>{tr("Next due")}</dt><dd className={nextText.startsWith("Overdue") ? "fx-overdue" : ""}>{disabled ? "—" : nextText}</dd>
      </dl>
      <footer>
        {disabled ? (
          <b className="m-pill bad">Disabled since {new Date(defOf(t.id)!.disabled!.since).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</b>
        ) : canStart ? (
          <button onClick={onStart}><Icon name="plus" size={14} /> {tr("Start")}</button>
        ) : (
          <b className="m-pill">{tr("View only")}</b>
        )}
        <button className="fx-link" onClick={onView}>{recs.length} record{recs.length === 1 ? "" : "s"}</button>
      </footer>
    </article>
  )
}

function RecordRow({ record, onOpen, highlight }: { record: FormRecord; onOpen: () => void; highlight?: boolean }) {
  const t = templateOf(record)!
  const issues = issuesOf(t, record).length
  const where = ["room", "ward", "area", "unit", "location", "fryer", "site", "meal"].map((k) => record.header[k]).filter(Boolean).slice(0, 2).join(" · ")
  const waiting = record.status === "In review" ? t.chain[record.step]?.title : record.status === "Returned" ? record.createdBy : ""
  return (
    <button className={`forms-row ${highlight ? "highlight" : ""}`} onClick={onOpen}>
      <span className="forms-row-icon"><Icon name="clipboard" size={17} /></span>
      <div>
        <strong>{t.title}</strong>
        <small>
          {record.ref || "Draft"} · {t.code}{where && ` · ${where}`} · {record.header.date || record.header.month || ""}
        </small>
        <small>
          By {record.createdBy} · {when(record.createdAt)}
          {waiting && ` · waiting: ${waiting}`}
        </small>
      </div>
      <SyncBadge record={record} />
      {isDisabled(t.id) && <b className="m-pill">{tr("Form disabled")}</b>}
      {needsInspection(t, record) && <b className="forms-flag">{tr("Inspection")}</b>}
      {issues > 0 && <b className="forms-flag">{issues} flag{issues === 1 ? "" : "s"}</b>}
      <b className={`m-pill ${statusTone(record.status)}`}>{record.status}</b>
      <Icon name="chevron" size={15} />
    </button>
  )
}

/**
 * Readings are typed into text boxes with a numeric keypad rather than <input type="number">:
 * number boxes silently drop Arabic-Indic digits (٧٥) typed on an Arabic keyboard, so nothing
 * appeared. Arabic / Persian digits and the Arabic decimal mark are converted as they are typed.
 */
export function toNumberText(raw: string): string {
  const latin = raw
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\u066B,]/g, ".")
    .replace(/[\u2212\u2013]/g, "-")
  const sign = latin.trim().startsWith("-") ? "-" : ""
  const [whole, ...rest] = latin.replace(/[^\d.]/g, "").split(".")
  return sign + whole + (rest.length ? "." + rest.join("") : "")
}

function Cell({ col, value, issue, limit, onChange, disabled }: { col: Column; value: string; issue: string; limit: string; onChange: (v: string) => void; disabled?: boolean }) {
  if (col.type === "yesno" || col.type === "sumna") {
    const options = col.type === "yesno" ? ["Yes", "No", "N/A"] : ["S", "U", "M", "N/A"]
    return (
      <span className={`forms-seg ${issue ? "bad" : ""}`}>
        {options.map((o) => (
          <button type="button" key={o} disabled={disabled} className={value === o ? `on v-${o.replace("/", "")}` : ""} onClick={() => onChange(value === o ? "" : o)}>
            {o}
          </button>
        ))}
      </span>
    )
  }
  if (col.type === "multi") {
    const picked = value ? value.split(", ") : []
    return (
      <span className="forms-multi">
        {col.options?.map((o) => (
          <button type="button" key={o} disabled={disabled} className={picked.includes(o) ? "on" : ""} onClick={() => onChange((picked.includes(o) ? picked.filter((x) => x !== o) : [...picked, o]).filter((x) => col.options?.includes(x)).sort((a, b) => col.options!.indexOf(a) - col.options!.indexOf(b)).join(", "))}>
            {o}
          </button>
        ))}
      </span>
    )
  }
  if (col.type === "select" || col.type === "rating")
    return (
      <Select className={issue ? "bad" : ""} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} aria-label={col.label}>
        <option value="">—</option>
        {col.options?.map((o) => <option key={o}>{o}</option>)}
      </Select>
    )
  const numeric = col.type === "temp" || col.type === "number"
  return (
    <span className={`forms-input ${issue ? "bad" : ""}`}>
      <input
        type={numeric ? "text" : col.type === "time" ? "time" : col.type === "date" ? "date" : "text"}
        inputMode={numeric ? "decimal" : undefined}
        value={value}
        disabled={disabled}
        aria-label={col.label}
        placeholder={limit || (col.unit ? col.unit : "")}
        onChange={(e) => onChange(numeric ? toNumberText(e.target.value) : e.target.value)}
      />
      {col.unit && <i>{col.unit}</i>}
    </span>
  )
}

/** 15-minute re-check of an out-of-limit reading (dish washer, room temperature). */
function Recheck({ t, record, s, r, c, onChange }: { t: FormTemplate; record: FormRecord; s: number; r: number; c: Column; onChange: (key: string, v: string) => void }) {
  const re = recheckOf(t, record, s, r, c)
  if (!re.needed) return null
  return (
    <span className={`forms-recheck ${re.state}`}>
      <input type="text" inputMode="decimal" placeholder={`Re-check +${t.sections[s].recheck} min`} value={re.value} onChange={(e) => onChange(recheckKey(s, r, c.key), toNumberText(e.target.value))} aria-label={`${c.label} re-check`} />
      <small>{re.state === "pending" ? "Re-check required" : re.state === "resolved" ? "Within limit" : "Still out · inspection"}</small>
    </span>
  )
}

export function FormEditor({ record, mobile, error, onChange, onCancel, onSave, template, preview }: { record: FormRecord; mobile: boolean; error: string[]; onChange: (r: FormRecord) => void; onCancel: () => void; onSave: (submit: boolean) => void; template?: FormTemplate; preview?: boolean }) {
  const t = template || templateOf(record)!
  const [newRow, setNewRow] = useState<Record<number, string>>({})
  const set = (key: string, v: string) => onChange({ ...record, values: { ...record.values, [key]: v } })
  const issues = issuesOf(t, record)
  const returned = [...record.signatures].reverse().find((s) => s.action === "Returned")
  const def = defOf(record.templateId)
  const newest = def ? latestRevision(def) : undefined
  const outdated = newest && newest.rev > (record.rev || 1) && newest.effective <= today()
  // progress for the bottom bar: a row counts as done when any of its readings is answered
  let total = 0
  let done = 0
  t.sections.forEach((_, si) => {
    const cols = colsOf(t, record, si)
    rowsOf(t, record, si).forEach((__, ri) => {
      total++
      if (cols.some((c) => !c.default && val(record, si, ri, c).trim())) done++
    })
  })
  /** Enter moves to the next field instead of submitting (D3). */
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const el = e.target as HTMLElement
    if (e.key !== "Enter" || el.tagName !== "INPUT" || el.closest(".forms-addrow")) return
    e.preventDefault()
    const fields = [...(e.currentTarget.querySelectorAll<HTMLElement>(".fx-field input, .fx-field .ss-trigger, .fx-field .forms-seg button:first-child"))].filter((x) => !(x as HTMLInputElement).disabled)
    const i = fields.indexOf(el)
    fields[i + 1]?.focus()
  }
  return (
    <section className={`forms-editor fx-editor ${mobile ? "is-mobile" : ""}`} onKeyDown={onKeyDown}>
      <header className="forms-editor-head">
        {!preview && <button className="forms-back" onClick={onCancel}>{tr("← Back")}</button>}
        <div>
          <span className="eyebrow">{t.code} · {revLabel(record.rev)} · {t.frequency}</span>
          <h2>{t.title}</h2>
          {t.titleAr && !isAr() && <small dir="rtl">{t.titleAr}</small>}
        </div>
      </header>
      {outdated && (
        <div className="fx-rev-banner"><Icon name="alert" size={15} /> This form was updated to {revLabel(newest!.rev)} on {new Date(newest!.effective).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}; your draft uses {revLabel(record.rev)}.</div>
      )}
      {record.status === "Returned" && returned && (
        <div className="forms-returned">
          <Icon name="alert" size={16} /> Returned by {returned.name} ({returned.label}): {returned.comment || "no comment"}
        </div>
      )}
      {t.limits && (
        <ul className="forms-limits">
          {t.limits.map((l) => <li key={l}>{l}</li>)}
        </ul>
      )}
      <div className="forms-header-grid">
        {t.header.map((h) => (
          <label key={h.key}>
            {h.label}
            {h.type === "select" ? (
              <Select value={record.header[h.key] || ""} onChange={(e) => {
                const header = { ...record.header, [h.key]: e.target.value }
                t.header.forEach((dep) => {
                  if (dep.optionsBy?.key !== h.key) return
                  const allowed = optionsOf(dep, header)
                  if (allowed.length === 1) header[dep.key] = allowed[0]
                  else if (header[dep.key] && !allowed.includes(header[dep.key])) header[dep.key] = ""
                })
                onChange({ ...record, header })
              }}>
                <option value="">{tr("Select…")}</option>
                {optionsOf(h, record.header).map((o) => <option key={o}>{o}</option>)}
              </Select>
            ) : (
              <input type={h.type === "date" ? "date" : h.type === "time" ? "time" : "text"} inputMode={h.type === "number" ? "decimal" : undefined} value={record.header[h.key] || ""} onChange={(e) => onChange({ ...record, header: { ...record.header, [h.key]: h.type === "number" ? toNumberText(e.target.value) : e.target.value } })} />
            )}
          </label>
        ))}
      </div>
      {t.sections.map((section, s) => {
        const rows = rowsOf(t, record, s)
        const cols = colsOf(t, record, s)
        if (!rows.length && !section.addRows) return <div className="forms-section" key={section.title}><h3>{section.title}</h3><p className="ops-muted">Choose {t.header.find((h) => h.key === (section.rowsBy || section.columnsBy)?.key)?.label.toLowerCase() || "the header fields"} above to load the rows.</p></div>
        return (
          <div className="forms-section" key={section.title}>
            <h3>{section.title}</h3>
            {section.note && <p className="ops-muted">{section.note}</p>}
            {mobile || cols.length === 1 ? (
              <div className="fx-rows">
                {rows.map((row, r) => {
                  const rowIssue = cols.some((c) => cellIssue(t, record, s, r, c))
                  const na = cols.some((c) => val(record, s, r, c) === "N/A")
                  const answered = cols.some((c) => !c.default && val(record, s, r, c).trim())
                  const needs = (rowIssue && cols.some((c) => !c.noAction && cellIssue(t, record, s, r, c))) || na
                  return (
                    <div key={`${row}-${r}`} className={`fx-row ${rowIssue ? "bad" : answered ? "ok" : ""} ${cols.length > 1 ? "multi" : ""}`}>
                      <span className="fx-item"><b>{r + 1}</b>{row}</span>
                      <div className="fx-cells">
                        {cols.map((c) => {
                          const issue = cellIssue(t, record, s, r, c)
                          const limit = limitText(t, record, s, r, c)
                          return (
                            <div key={c.key} className="fx-field" title={issue || limit}>
                              {cols.length > 1 && <span className="fx-label">{c.label}</span>}
                              <Cell col={c} value={val(record, s, r, c)} issue={issue} limit={limit} onChange={(v) => set(cellKey(s, r, c.key), v)} />
                              <Recheck t={t} record={record} s={s} r={r} c={c} onChange={set} />
                            </div>
                          )
                        })}
                      </div>
                      <span className={`fx-mark ${rowIssue ? "bad" : answered ? "ok" : ""}`} aria-label={rowIssue ? "Out of limit" : answered ? "Done" : "Not answered"}>{rowIssue ? "✗" : answered ? "✓" : ""}</span>
                      {(needs || (rowIssue && record.values[cellKey(s, r, "__action")])) && (
                        <div className="fx-action">
                          {rowIssue && <small className="forms-issue">{issuesOf(t, record).filter((x) => x.s === s && x.r === r).map((x) => `${x.col}: ${x.reason}`).join(" · ")}</small>}
                          <input className={`forms-action ${needs && !(record.values[cellKey(s, r, "__action")] || "").trim() ? "required" : ""}`} placeholder={na && !rowIssue ? "Reason for N/A (required)" : "Corrective action taken (required)"} value={record.values[cellKey(s, r, "__action")] || ""} onChange={(e) => set(cellKey(s, r, "__action"), e.target.value)} />
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="forms-table-wrap">
                <table className="forms-table">
                  <thead>
                    <tr>
                      <th>{section.addRows || "Item"}</th>
                      {cols.map((c) => <th key={c.key}>{c.label}</th>)}
                      <th>{tr("Corrective action / remark")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, r) => {
                      const rowIssue = cols.some((c) => cellIssue(t, record, s, r, c))
                      const na = cols.some((c) => val(record, s, r, c) === "N/A")
                      return (
                        <tr key={`${row}-${r}`} className={rowIssue ? "bad" : ""}>
                          <td>{row}</td>
                          {cols.map((c) => {
                            const issue = cellIssue(t, record, s, r, c)
                            const limit = limitText(t, record, s, r, c)
                            return (
                              <td key={c.key} title={issue || limit}>
                                <span className="fx-field fx-field-cell">
                                  <Cell col={c} value={val(record, s, r, c)} issue={issue} limit={limit} onChange={(v) => set(cellKey(s, r, c.key), v)} />
                                  <Recheck t={t} record={record} s={s} r={r} c={c} onChange={set} />
                                </span>
                              </td>
                            )
                          })}
                          <td>
                            <input className={`forms-action ${(rowIssue || na) && !(record.values[cellKey(s, r, "__action")] || "").trim() ? "required" : ""}`} placeholder={rowIssue ? "Required" : na ? "Reason for N/A" : "Optional"} value={record.values[cellKey(s, r, "__action")] || ""} onChange={(e) => set(cellKey(s, r, "__action"), e.target.value)} />
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {section.addRows && (
              <form
                className="forms-addrow"
                onSubmit={(e) => {
                  e.preventDefault()
                  const label = (newRow[s] || "").trim()
                  if (!label) return
                  onChange({ ...record, extraRows: { ...record.extraRows, [s]: [...(record.extraRows[s] || []), label] } })
                  setNewRow({ ...newRow, [s]: "" })
                }}
              >
                <input placeholder={`Add ${section.addRows.toLowerCase()}`} value={newRow[s] || ""} onChange={(e) => setNewRow({ ...newRow, [s]: e.target.value })} />
                <button type="submit"><Icon name="plus" size={14} /> {tr("Add row")}</button>
              </form>
            )}
          </div>
        )
      })}
      <div className="forms-section">
        <h3>Remarks & evidence</h3>
        <textarea placeholder={tr("General remarks")} value={record.remarks} onChange={(e) => onChange({ ...record, remarks: e.target.value })} />
        <div className="forms-photos">
          {record.photos.map((p, i) => (
            <span key={i}>
              <img src={p} alt={`Evidence ${i + 1}`} />
              <button onClick={() => onChange({ ...record, photos: record.photos.filter((_, j) => j !== i) })} aria-label="Remove photo">×</button>
            </span>
          ))}
          <label className="forms-photo-add">
            <Icon name="camera" size={18} />
            {t.photoRequired ? "Add photo (required)" : "Add photo"}
            <input type="file" accept="image/*" capture="environment" hidden onChange={async (e) => {
              const file = e.target.files?.[0]
              if (!file) return
              const url = await compressImage(file, 900, 0.6)
              onChange({ ...record, photos: [...record.photos, url] })
              e.target.value = ""
            }} />
          </label>
        </div>
      </div>
      {error.length > 0 && (
        <div className="form-error forms-errors">
          <Icon name="alert" size={16} />
          <div>{error.map((e) => <div key={e}>{e}</div>)}</div>
        </div>
      )}
      <footer className="fx-bar">
        <span className="fx-bar-progress">
          <b>{done} / {total}</b> done
          {issues.length > 0 && <em> · {issues.length} flag{issues.length === 1 ? "" : "s"}</em>}
          <i className="hs-bar"><i style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></i>
        </span>
        {!preview && <SyncBadge />}
        <button onClick={() => onSave(false)}>{tr("Save draft")}</button>
        <button className="ops-primary" onClick={() => onSave(true)}>
          {tr("Submit")} <Icon name="arrow" size={15} />
        </button>
      </footer>
    </section>
  )
}

function FormViewer({ record, template: t, mobile, canSign, editable, onBack, onEdit, onSign, role, onSwitch, canAmend, onAmend }: { record: FormRecord; template: FormTemplate; mobile: boolean; canSign: boolean; editable: boolean; onBack: () => void; onEdit: () => void; onSign: (action: SignAction, comment?: string) => void; role: string; onSwitch?: (role: string) => void; canAmend?: boolean; onAmend?: (reason: string) => void }) {
  const engine = useEngine()
  const findings = engine.ncrs.filter((n) => n.correlation === record.id && !n.key.startsWith("route:"))
  const orders = engine.requests.filter((r) => r.correlation === record.id && !r.key.startsWith("route:"))
  const routed = routedItems(engine, record.id)
  const routeOf = (row?: string) => (row && ROUTED_FORMS[t.id]?.[row] ? routeInfo[ROUTED_FORMS[t.id][row].route].label : "")
  const [amendReason, setAmendReason] = useState("")
  const [amending, setAmending] = useState(false)
  const switchBtn = (roles: string[], verb: string) => {
    const target = roles.find((r) => accountFor(r))
    if (!onSwitch || !target || roles.includes(role)) return null
    return (
      <button className="forms-switch" onClick={() => onSwitch(target)}>
        Switch to {target} &amp; {verb} <Icon name="arrow" size={13} />
      </button>
    )
  }
  const [comment, setComment] = useState("")
  const issues = issuesOf(t, record)
  const signedAt = (i: number) => [...record.signatures].reverse().find((s) => s.step === i && s.action === "Signed" && record.signatures.indexOf(s) > record.signatures.map((x) => x.action).lastIndexOf("Returned"))
  return (
    <section className={`forms-editor forms-view ${mobile ? "is-mobile" : ""}`}>
      <header className="forms-editor-head">
        <button className="forms-back" onClick={onBack}>{tr("← Back")}</button>
        <div>
          <span className="eyebrow">{record.ref} · {t.code} · {revLabel(record.rev)}</span>
          {isDisabled(t.id) && <b className="m-pill bad fx-disabled-tag">Form disabled since {new Date(defOf(t.id)!.disabled!.since).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</b>}
          <h2>{t.title}</h2>
          <small>{t.header.map((h) => record.header[h.key] && `${h.label}: ${record.header[h.key]}`).filter(Boolean).join(" · ")}</small>
        </div>
        <SyncBadge record={record} />
        <b className={`m-pill ${statusTone(record.status)}`}>{record.status}</b>
        {!mobile && <PrintButton doc={formPrintDoc(t, record)} label={tr("Print / PDF")} />}
      </header>
      {record.status === "Draft" && isDisabled(t.id) && <div className="fx-rev-banner"><Icon name="alert" size={15} /> This form was disabled on {new Date(defOf(t.id)!.disabled!.since).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })} ({defOf(t.id)!.disabled!.reason}) — this draft can't be submitted.</div>}
      {record.status === "Draft" && (() => {
        const d = defOf(t.id)
        const newest = d ? latestRevision(d) : undefined
        return newest && newest.rev > (record.rev || 1) ? <div className="fx-rev-banner"><Icon name="alert" size={15} /> This form was updated to {revLabel(newest.rev)}; this draft uses {revLabel(record.rev)}.</div> : null
      })()}

      <ol className="forms-chain">
        {t.chain.map((step, i) => {
          const sig = signedAt(i)
          const current = record.status === "In review" && record.step === i
          return (
            <li key={step.label} className={sig ? "done" : current ? "current" : ""}>
              <span>{sig ? <Icon name="check" size={13} /> : i + 1}</span>
              <div>
                <strong>{step.label}</strong>
                <small>{step.title} · {step.org}</small>
                {sig ? <em>{sig.name} · {when(sig.at)}</em> : current ? <em>{tr("Waiting for signature")}</em> : null}
                {current && switchBtn(step.roles, "sign")}
                {record.status === "Returned" && i === 0 && switchBtn(step.roles, "correct")}
              </div>
            </li>
          )
        })}
      </ol>
      {record.signatures.filter((s) => s.action === "Returned").map((s, i) => (
        <div key={i} className="forms-returned"><Icon name="alert" size={15} /> Returned by {s.name} · {when(s.at)}: {s.comment || "no comment"}</div>
      ))}

      {routed.total > 0 && (
        <div className="fx-linked fx-routed">
          <strong><Icon name="link" size={14} /> {tr("Findings routed to their owners")} · {routed.closed}/{routed.total} {tr("closed")}<span className="hs-bar"><i style={{ width: `${(routed.closed / routed.total) * 100}%` }} /></span></strong>
          {routed.tasks.map((x) => (
            <button key={x.id} onClick={() => openRecord({ type: "task", id: x.id })}>
              <b>{x.ref}</b> <span>{x.title}<small>{tr(routeOf((x.source as { row?: string }).row))} · {x.role}</small></span> <em className={`m-pill ${taskClosed(x) ? "ok" : "warn"}`}>{tr(x.status)}</em>
            </button>
          ))}
          {routed.ncrs.map((n) => (
            <button key={n.id} onClick={() => openRecord({ type: "ncr", id: n.id })}>
              <b>{n.ref}</b> <span>{n.description}<small>{tr("Food safety NCR")} · {n.ownerRole}</small></span> <em className={`m-pill ${n.status === "Closed" ? "ok" : "warn"}`}>{tr(n.status)}</em>
            </button>
          ))}
          {routed.requests.map((r) => (
            <button key={r.id} onClick={() => openRecord({ type: "request", id: r.id })}>
              <b>{r.ref}</b> <span>{r.title}<small>{r.category === "Pest control" ? tr("Pest-control request") : tr("Support work order")} · {r.ownerRole}</small></span> <em className={`m-pill ${r.status === "Closed" ? "ok" : "warn"}`}>{tr(r.status)}</em>
            </button>
          ))}
        </div>
      )}
      {(findings.length > 0 || orders.length > 0) && (
        <div className="fx-linked">
          <strong><Icon name="link" size={14} /> {tr("Raised from this record")}</strong>
          {findings.map((n) => (
            <button key={n.id} onClick={() => openRecord({ type: "ncr", id: n.id })}>
              <b>{n.ref}</b> <span>{n.description}</span> <em className={`m-pill ${n.status === "Closed" ? "ok" : "warn"}`}>{n.status}</em>
            </button>
          ))}
          {orders.map((r) => (
            <button key={r.id} onClick={() => openRecord({ type: "request", id: r.id })}>
              <b>{r.ref}</b> <span>{r.title}</span> <em className={`m-pill ${r.status === "Closed" ? "ok" : "warn"}`}>{r.status}</em>
            </button>
          ))}
        </div>
      )}
      {(record.versions?.length || 0) > 0 && (
        <details className="fx-versions">
          <summary>{record.versions!.length} earlier version{record.versions!.length === 1 ? "" : "s"} kept · {record.versions!.filter((v) => v.kind === "Returned").length} returned · {record.amendments || 0} amendment{record.amendments === 1 ? "" : "s"}</summary>
          <ol>
            {record.versions!.map((v, i) => {
              const changed = new Set([...Object.keys(v.values), ...Object.keys(record.values)].filter((k) => (v.values[k] || "") !== (record.values[k] || ""))).size
              return <li key={i}><strong>Version {i + 1} · {v.kind === "Returned" ? "returned" : "approved, then amended"}</strong><small>{when(v.at)} · {v.by} · “{v.reason || "no comment"}” · {changed} cell{changed === 1 ? "" : "s"} differ from the current version · {v.signatures.filter((s) => s.action === "Signed").length} signature{v.signatures.length === 1 ? "" : "s"} on it</small></li>
            })}
          </ol>
        </details>
      )}
      {issues.length > 0 && (
        <div className="forms-issues">
          <strong><Icon name="alert" size={15} /> {issues.length} non-conformit{issues.length === 1 ? "y" : "ies"}</strong>
          {issues.map((x, i) => (
            <div key={i}>
              <span>{x.row} · {x.col}: {x.reason}{x.recheck && <b className={x.recheck.includes("inspection") ? "forms-insp" : "forms-ok"}> · {x.recheck}</b>}</span>
              <em>{record.values[cellKey(x.s, x.r, "__action")] || "No corrective action recorded"}</em>
            </div>
          ))}
        </div>
      )}

      {t.sections.map((section, s) => { const cols = colsOf(t, record, s); return (
        <div className="forms-section" key={section.title}>
          <h3>{section.title}</h3>
          <div className="forms-table-wrap">
            <table className="forms-table read">
              <thead>
                <tr>
                  <th>{section.addRows || "Item"}</th>
                  {cols.map((c) => <th key={c.key}>{c.label}</th>)}
                  <th>{tr("Corrective action / remark")}</th>
                </tr>
              </thead>
              <tbody>
                {rowsOf(t, record, s).map((row, r) => (
                  <tr key={`${row}-${r}`}>
                    <td>{row}</td>
                    {cols.map((c) => {
                      const v = val(record, s, r, c) || "—"
                      const issue = cellIssue(t, record, s, r, c)
                      const re = recheckOf(t, record, s, r, c)
                      return <td key={c.key} className={issue ? "bad" : ""}>{v}{c.unit && v !== "—" ? ` ${c.unit}` : ""}{re.value && <em className={`forms-re ${re.state}`}> → {re.value}{c.unit ? ` ${c.unit}` : ""}</em>}</td>
                    })}
                    <td>{record.values[cellKey(s, r, "__action")] || ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )})}
      {(record.remarks || record.photos.length > 0) && (
        <div className="forms-section">
          <h3>Remarks & evidence</h3>
          {record.remarks && <p>{record.remarks}</p>}
          <div className="forms-photos">{record.photos.map((p, i) => <span key={i}><img src={p} alt={`Evidence ${i + 1}`} /></span>)}</div>
        </div>
      )}
      {canSign && (
        <footer className="forms-editor-foot forms-sign">
          <input placeholder={tr(record.step === t.chain.length - 1 ? "Comment (required to return or reject)" : "Comment (required to return)")} value={comment} onChange={(e) => setComment(e.target.value)} />
          {record.step === t.chain.length - 1 && <button className="hx-danger" disabled={!comment.trim()} onClick={() => onSign("reject", comment)}>{tr("Reject")}</button>}
          <button disabled={!comment.trim()} onClick={() => onSign("return", comment)} title={record.step > 1 ? `Back to ${t.chain[record.step - 1].title}` : "Back to the owner for correction"}>{tr("Return")}</button>
          <button className="ops-primary" onClick={() => onSign("approve", comment)}>
            <Icon name="check" size={15} /> Sign · {t.chain[record.step].label}
          </button>
        </footer>
      )}
      {canAmend && onAmend && (
        <footer className="forms-editor-foot forms-sign">
          {amending ? (
            <>
              <input placeholder={tr("Reason for the amendment (required)")} value={amendReason} onChange={(e) => setAmendReason(e.target.value)} />
              <button onClick={() => setAmending(false)}>{tr("Cancel")}</button>
              <button className="ops-primary" disabled={!amendReason.trim()} onClick={() => onAmend(amendReason.trim())}>{tr("Reopen for amendment")}</button>
            </>
          ) : (
            <button onClick={() => setAmending(true)}>{tr("Amend approved record")}</button>
          )}
        </footer>
      )}
      {editable && (
        <footer className="forms-editor-foot">
          <button className="ops-primary" onClick={onEdit}>{record.status === "Returned" ? "Correct & resubmit" : "Continue editing"}</button>
        </footer>
      )}
    </section>
  )
}

/** Bilingual print of any form record (Food v2 §6 shared extras): English and Arabic labels side by side, values, and every signature of the chain. */
function formPrintDoc(t: FormTemplate, rec: FormRecord): PrintDoc {
  const ar = (en: string) => t.ar?.[en] || formArDefault(en) || ""
  const rows: PrintDoc["rows"] = t.header.map((h) => [h.label, ar(h.label), rec.header[h.key] || "—"])
  t.sections.forEach((sec, si) => {
    const cols = colsOf(t, rec, si)
    rowsOf(t, rec, si).forEach((row, ri) => {
      const v = cols.map((c) => { const x = val(rec, si, ri, c); return x ? `${c.label}: ${x}${c.unit && !x.endsWith(c.unit) ? ` ${c.unit}` : ""}` : "" }).filter(Boolean).join(" · ")
      const action = rec.values[cellKey(si, ri, "__action")]
      rows.push([`${sec.title ? `${sec.title} · ` : ""}${row}`, ar(row), `${v || "—"}${action ? ` · Action: ${action}` : ""}`])
    })
  })
  if (rec.remarks) rows.push(["Remarks", "ملاحظات", rec.remarks])
  const sig = (i: number) => [...rec.signatures].reverse().find((x) => x.step === i && x.action === "Signed")
  return {
    no: `${t.code} · ${rec.ref || "draft"}`,
    title: t.title,
    titleAr: t.titleAr || ar(t.title) || t.title,
    rows,
    signs: t.chain.map((st, i) => ({ en: `${st.label} · ${st.title}`, ar: ar(st.label) || ar(st.title) || "", name: sig(i) ? `${sig(i)!.name}` : undefined, date: sig(i) ? new Date(sig(i)!.at).toLocaleDateString("en-GB") : undefined })),
  }
}

/** Paper-style monthly sheet: one row per room / unit / area, one column per day, one tile per record. */
const statusMeta: Record<FormRecord["status"], { icon: string; label: string; tone: string }> = {
  Approved: { icon: "✓", label: "Approved — full chain signed", tone: "ok" },
  "In review": { icon: "…", label: "In review — waiting for a signature", tone: "warn" },
  Returned: { icon: "↩", label: "Returned for correction", tone: "bad" },
  Rejected: { icon: "✕", label: "Rejected at the final step", tone: "bad" },
  Draft: { icon: "✎", label: "Draft — not submitted", tone: "draft" },
}
const shiftTag = (shift?: string) => (!shift ? "" : shift.startsWith("6am") ? "D" : shift.startsWith("6pm") ? "N" : shift.replace(/[^0-9]/g, "") || shift[0])
function Register({ db, templates: list, onOpen }: { db: FormsDb; templates: FormTemplate[]; onOpen: (id: string) => void }) {
  const [templateId, setTemplateId] = useState(list.find((t) => t.registerKey)?.id || list[0]?.id)
  const [month, setMonth] = useState(today().slice(0, 7))
  const [allRows, setAllRows] = useState(true)
  const t = templateById(templateId)
  if (!t) return null
  const key = t.registerKey || "date"
  const keyField = t.header.find((h) => h.key === key)
  const keyLabel = keyField?.label || "Date"
  const [y, m] = month.split("-").map(Number)
  const days = new Date(y, m, 0).getDate()
  const todayStr = today()
  const dateOf = (r: FormRecord) => r.header.date || r.createdAt.slice(0, 10)
  const recs = db.records.filter((r) => r.templateId === t.id && dateOf(r).slice(0, 7) === month)
  const fixed = keyField?.type === "select" && keyField.options?.length ? keyField.options : []
  const seen = [...new Set(recs.map((r) => r.header[key] || "—"))]
  const groups = allRows && fixed.length ? [...fixed, ...seen.filter((g) => !fixed.includes(g))] : seen.sort()
  const routine = ["Daily", "Per shift", "Per meal"].includes(t.frequency)
  const isPast = (date: string) => date <= todayStr
  const shiftBased = t.header.some((h) => h.key === "shift")
  const count = (st: FormRecord["status"]) => recs.filter((r) => r.status === st).length
  const flagged = recs.filter((r) => issuesOf(t, r).length).length
  const pastDays = Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`).filter(isPast)
  const missing = routine ? groups.reduce((n, g) => n + pastDays.filter((d) => !recs.some((r) => (r.header[key] || "—") === g && dateOf(r) === d)).length, 0) : 0
  const weekday = (d: number) => new Date(y, m - 1, d).getDay()
  return (
    <div className="forms-register">
      <div className="forms-toolbar">
        <Select value={templateId} onChange={(e) => setTemplateId(e.target.value)} aria-label="Form">
          {list.map((x) => <option key={x.id} value={x.id}>{x.code} · {x.title}{isDisabled(x.id) ? " (disabled)" : ""}</option>)}
        </Select>
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month" />
        {fixed.length > 0 && (
          <label className="reg-toggle"><input type="checkbox" checked={allRows} onChange={(e) => setAllRows(e.target.checked)} /> Show every {keyLabel.toLowerCase()} ({fixed.length})</label>
        )}
      </div>

      {isDisabled(t.id) && <div className="fx-rev-banner"><Icon name="alert" size={15} /> {t.title} disabled since {new Date(defOf(t.id)!.disabled!.since).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })} — {defOf(t.id)!.disabled!.reason}. Past records remain below.</div>}
      <div className="reg-summary">
        <div><b>{recs.length}</b><span>{tr("records this month")}</span></div>
        <div className="ok"><b>{count("Approved")}</b><span>{tr("approved")}</span></div>
        <div className="warn"><b>{count("In review")}</b><span>{tr("waiting for signature")}</span></div>
        <div className="bad"><b>{count("Returned")}</b><span>{tr("returned")}</span></div>
        <div className="flag"><b>{flagged}</b><span>{tr("with out-of-limit readings")}</span></div>
        {routine && <div className="miss"><b>{missing}</b><span>past day{missing === 1 ? "" : "s"} with no record</span></div>}
      </div>

      <div className="reg-legend" aria-label="Legend">
        {(["Approved", "In review", "Returned", "Draft"] as const).map((st) => (
          <span key={st}><i className={`reg-tile ${statusMeta[st].tone}`}>{statusMeta[st].icon}</i>{st}</span>
        ))}
        <span><i className="reg-tile ok flagged">✓</i>{tr("Out-of-limit reading")}</span>
        {routine && <span><i className="reg-tile missing" />No record (past day)</span>}
        <span><i className="reg-tile future" />{tr("Upcoming day")}</span>
        {shiftBased && <span className="reg-legend-note">{tr("Tiles show the shift: 1 / 2 / 3, or D / N on 2-shift wards")}</span>}
      </div>

      <div className="forms-table-wrap">
        <table className="reg-grid">
          <thead>
            <tr>
              <th className="reg-rowhead">{keyLabel}</th>
              {Array.from({ length: days }, (_, i) => {
                const date = `${month}-${String(i + 1).padStart(2, "0")}`
                const wd = weekday(i + 1)
                return (
                  <th key={i} className={`${date === todayStr ? "today" : ""} ${wd === 5 || wd === 6 ? "weekend" : ""} ${!isPast(date) ? "future" : ""}`}>
                    <small>{"SMTWTFS"[wd]}</small>
                    {i + 1}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const rowRecs = recs.filter((r) => (r.header[key] || "—") === g)
              const recorded = new Set(rowRecs.map(dateOf)).size
              const rowFlags = rowRecs.filter((r) => issuesOf(t, r).length).length
              return (
                <tr key={g}>
                  <th className="reg-rowhead" scope="row">
                    <strong>{g}</strong>
                    <small>
                      {routine ? `${new Set(rowRecs.map(dateOf).filter(isPast)).size} of ${pastDays.length} days recorded` : `${recorded} day${recorded === 1 ? "" : "s"} recorded`}
                      {rowFlags > 0 && <em> · {rowFlags} flagged</em>}
                    </small>
                  </th>
                  {Array.from({ length: days }, (_, i) => {
                    const date = `${month}-${String(i + 1).padStart(2, "0")}`
                    const wd = weekday(i + 1)
                    const cell = rowRecs.filter((r) => dateOf(r) === date).sort((a, b) => (a.header.shift || "").localeCompare(b.header.shift || ""))
                    const future = !isPast(date)
                    return (
                      <td key={i} className={`${date === todayStr ? "today" : ""} ${wd === 5 || wd === 6 ? "weekend" : ""} ${future ? "future" : ""}`}>
                        <div className="reg-cell">
                          {cell.map((r) => {
                            const meta = statusMeta[r.status]
                            const issues = issuesOf(t, r).length
                            const waiting = r.status === "In review" ? ` · waiting for ${t.chain[r.step]?.title}` : ""
                            return (
                              <button
                                key={r.id}
                                className={`reg-tile ${meta.tone} ${issues ? "flagged" : ""}`}
                                title={`${r.ref} · ${meta.label}${waiting}${r.header.shift ? ` · ${r.header.shift} shift` : ""}${issues ? ` · ${issues} out-of-limit reading${issues === 1 ? "" : "s"}` : ""} · by ${r.createdBy}`}
                                aria-label={`${r.ref}, ${r.status}${issues ? `, ${issues} flags` : ""}`}
                                onClick={() => onOpen(r.id)}
                              >
                                {shiftBased && r.header.shift ? shiftTag(r.header.shift) : meta.icon}
                              </button>
                            )
                          })}
                          {!cell.length && routine && !future && <span className="reg-tile missing" title={`No ${t.title} record for ${g} on ${date}`} />}
                        </div>
                      </td>
                    )
                  })}
                </tr>
              )
            })}
            {!groups.length && (
              <tr><td colSpan={days + 1} className="reg-empty">No {t.title} records in {new Date(y, m - 1, 1).toLocaleDateString("en", { month: "long", year: "numeric" })}.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="ops-muted reg-hint">{tr("Click any tile to open the record. Hover for its reference, status and who it is waiting for.")}</p>
    </div>
  )
}
