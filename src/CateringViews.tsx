import { toneOf } from "./ui/status"
import { PendingBadge } from "./ui"
/**
 * Catering daily operation screens (package 2): Daily Operation planner, Production Board,
 * Trays & Distribution, Patients & Diets (diet orders, selective menu, diet manual), Menus &
 * Recipes, Stores & Inventory, Food Safety Monitoring Centre, Equipment & Calibration and the
 * Daily Catering Report.
 */
import { foodScreens } from "./food-menu"
import { DayTracker, useOverdueAlerts } from "./TodayViews"
import { FORMULA_ROOM, belowMinimum, costSummary, recordReturned, wasteByDish, alertWaste } from "./catering-extra"
import { AdmitPanel, FormulaFeeds, FormulaOrderBox, ReorderView, SensorPanel, TransferBox } from "./CateringExtraViews"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import Icon from "./Icon"
import Select from "./Select"
import { useForms } from "./FormsModule"
import { allTemplates, loadForms, issuesOf, ownersOf, templateById, templateOf, type FormRecord } from "./forms-data"
import { ppmAreas } from "./ppm-data"
import { openRecord, ncrOpen, srOpen, taskDone, isOverdue, useEngine, updateEngine, audit, routedItems, type Actor, type OpenTarget } from "./engine"
import { Empty, KV, Metric, NotifyRole, Panel, tone, when, type Ctx } from "./SharedViews"
import {
  type CheckState,
  ALLERGENS,
  COLLECT_MIN,
  CONTRACTOR,
  CYCLE,
  DIETS,
  DIET_EDITORS,
  WARD_FLAGGERS,
  FOOD_SERVER,
  WARD_NURSE,
  scanAssemble,
  nurseAcknowledge,
  FACILITY,
  ITEM_HOME,
  KITCHEN,
  KITCHEN_SUP,
  MEALS,
  RECIPES,
  SAMPLE,
  SMR_REASONS,
  TRAY_LINE,
  TTT_REASONS,
  EXPECTED_DELIVERIES,
  deliveryReceived,
  WARDS,
  allowed,
  batchChecks,
  changeDiet,
  collectionAlerts,
  createOperation,
  cycleDay,
  decideLot,
  dietOf,
  issueFefo,
  loadDemand,
  operationFor,
  recipeOf,
  releaseBlocker,
  setTray,
  todayIso,
  totalDemand,
  cutoffAt,
  cutoffClosed,
  menuDayFor,
  selectionOf,
  setCutoffOverride,
  type Rating,
  adjustDemand,
  demandAdjusted,
  demandCount,
  reopenDemand,
  setAdjustReason,
  trayBlocker,
  trayItems,
  updateCatering,
  usable,
  useCatering,
  type Batch,
  type CateringDb,
  type Meal,
  type Operation,
  type Patient,
  type ReceiptLine,
  type Selection,
  type Tray,
  type Trolley,
} from "./catering-data"
import { VERIFIER, servedCounts, verifyBlocker, verifyDay } from "./certification"
import { demoFillReadings, fileDispatchRecord, fileFormRecord, fileTrolleyRecord, finalizeDemand, receiveDelivery, releasePlan, syncPlanTasks } from "./catering-forms"
import { t as tr } from "./i18n"
import { emit } from "./events"
import { demoMode } from "./ss-config"
import { MenuOptionsBuilder, SelectionWorklist, useCutoffWatcher, patientLink } from "./MenuSelectionViews"
import { foodConfig } from "./food-config"

const actorOf = (ctx: Ctx): Actor => ({ role: ctx.role, person: ctx.person })
const hm = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "—")
/** Who does each step of the patient flow (Food v2 §4). */
const R = {
  plan: [KITCHEN_SUP, "Contractor Project Manager"],
  demand: ["Diet Technician", "Nutrition Supervisor"],
  release: [KITCHEN_SUP],
  issue: [KITCHEN_SUP, "Food Storekeeper"],
  cook: [KITCHEN_SUP],
  /** Batch release authority (Pending KFMC). */
  releaseBatch: ["Food Safety Specialist"],
  /** Tray line: Diet Technician scans the patient and dish labels; dispatch records CCP-CF-04 A. */
  assemble: [TRAY_LINE],
  verifyTray: ["Nutrition Supervisor"],
  dispatch: [TRAY_LINE],
  /** Food Server: ward arrival (CCP-CF-04 B), delivered / not served, collection. */
  distribute: [FOOD_SERVER],
  collect: [FOOD_SERVER, "Nutrition Supervisor"],
  receive: ["Food Storekeeper"],
  lots: ["Food Safety Specialist", "Food Safety Section"],
  /** Bedside menu round. */
  menu: [FOOD_SERVER, "Nutrition Supervisor"],
}
const can = (ctx: Ctx, roles: string[]) => roles.includes(ctx.role)
/** Demo shortcut: hand the next step to the role that does it (hidden when demo mode is off). */
function SwitchStep({ ctx, role, verb, screen, open, what }: { ctx: Ctx; role: string; verb: string; screen?: string; open?: OpenTarget; what?: string }) {
  if (ctx.role === role) return null
  if (!ctx.onSwitchRole || !demoMode()) return <NotifyRole ctx={ctx} role={role} what={what || `${tr(verb)} · ${tr(screen || "Daily Operation")}`} target={open} />
  return <button className="forms-switch" onClick={() => { ctx.onSwitchRole!(role); if (screen) ctx.onNavigate?.(screen); if (open) setTimeout(() => openRecord(open), 150) }}>{tr("Switch to")} {tr(role)} &amp; {tr(verb)} <Icon name="arrow" size={13} /></button>
}
/** Meal / ward picked on the tray and production screens survive a demo role switch. */
function useStickyState<T extends string>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => (sessionStorage.getItem(key) as T) || initial)
  return [v, (x: T) => { sessionStorage.setItem(key, x); setV(x) }]
}
/** Who clears a check that blocks release: the form owner fills / re-checks, the Food Safety Specialist verifies. */
function checkOwner(c: CheckState): { role: string; verb: string } {
  if (c.state === "awaiting") return { role: "Food Safety Specialist", verb: "verify" }
  return { role: ownersOf(templateById(c.check.formId)!, { site: "Kitchen" })[0] || KITCHEN_SUP, verb: c.state === "failed" ? "re-check" : "fill" }
}
function checkTarget(c: CheckState, meal: Meal): OpenTarget {
  if (c.recordId) return { type: "form", id: c.recordId }
  const t = templateById(c.check.formId)!
  return { type: "start", id: c.check.formId, header: { ...(t.header.some((h) => h.key === "meal") ? { meal } : {}), ...(t.header.some((h) => h.key === "site") ? { site: "Kitchen" } : {}) } }
}
/** The one button for a blocking check: act now if it is your step, else hand it to the role that does it. */
function CheckAct({ ctx, c, meal }: { ctx: Ctx; c: CheckState; meal: Meal }) {
  const { role, verb } = checkOwner(c)
  const target = checkTarget(c, meal)
  if (ctx.role === role) return <button className="ops-primary" onClick={() => openRecord(target)}>{tr(c.state === "awaiting" ? "Open & sign" : c.state === "failed" ? "Record the re-check" : c.recordId ? "Fill the reading" : "Start the form")}</button>
  return <SwitchStep ctx={ctx} role={role} verb={verb} screen="Forms" open={target} what={`${tr(verb)} · ${templateById(c.check.formId)?.title || c.check.formId} · ${meal}`} />
}
/** Move several batches at once (bulk actions on the board). */
function moveBatches(ctx: Ctx, ids: string[], status: Batch["status"], text: string) {
  const at = new Date().toISOString()
  const db = updateCatering((d) => ({ ...d, batches: d.batches.map((x) => (ids.includes(x.id) ? { ...x, status, history: [...x.history, { at, by: ctx.person, text }] } : x)) }))
  db.batches.filter((b) => ids.includes(b.id)).forEach((b) => updateEngine((e) => audit(e, actorOf(ctx), "batch", b.id, b.ref, text, { to: status })))
}
/** Release one batch for service: status, history and audit together. */
function releaseBatches(ctx: Ctx, ids: string[]) {
  const at = new Date().toISOString()
  const db = updateCatering((d) => ({ ...d, batches: d.batches.map((x) => (ids.includes(x.id) ? { ...x, status: "Released" as const, releasedAt: at, releasedBy: ctx.person, history: [...x.history, { at, by: ctx.person, text: "Released for service" }] } : x)) }))
  db.batches.filter((b) => ids.includes(b.id)).forEach((b) => updateEngine((e) => audit(e, actorOf(ctx), "batch", b.id, b.ref, "Released for service", { to: "Released" })))
}
function Pending({ text = "Pending KFMC confirmation" }: { text?: string }) {
  // The only custom text is the sample-menu note: say what is pending, then the badge (A7).
  return text === "Pending KFMC confirmation" ? <PendingBadge /> : <span className="ui-pending-line">{tr("Sample menu")} <PendingBadge what={tr("Menu")} /></span>
}
function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, string, number?][] }) {
  return (
    <div className="forms-tabs" role="tablist">
      {items.map(([k, l, n]) => (
        <button key={k} role="tab" aria-selected={value === k} className={value === k ? "active" : ""} onClick={() => onChange(k)}>
          {tr(l)}{n ? ` · ${n}` : ""}
        </button>
      ))}
    </div>
  )
}
function NoOperation({ ctx }: { ctx: Ctx }) {
  return (
    <article className="ops-panel">
      <Empty icon="calendar" title={tr("No Daily Catering Operation for today")} text={tr("The Head Chef creates it on the Daily Operation screen; batches, trays and tasks follow when the plan is released.")} action={<button className="ops-primary" onClick={() => ctx.onNavigate("Daily Operation")}>{tr("Open Daily Operation")}</button>} />
    </article>
  )
}
const meals = (op?: Operation): Meal[] => (op ? op.sessions.map((s) => s.meal) : MEALS)
function MealTabs({ op, meal, setMeal, count }: { op?: Operation; meal: Meal; setMeal: (m: Meal) => void; count?: (m: Meal) => number }) {
  return <Tabs value={meal} onChange={setMeal} items={meals(op).map((m) => [m, m, count?.(m)] as [Meal, string, number?])} />
}
const defaultMeal = (op?: Operation): Meal => {
  const h = new Date().getHours()
  const m = h < 10 ? "Breakfast" : h < 16 ? "Lunch" : "Dinner"
  return op && !op.sessions.some((s) => s.meal === m) ? op.sessions[0].meal : m
}

/* ───────────── Daily Operation (planner) ───────────── */
const READINESS = ["hygiene", "hand-washing", "water", "room-temp", "thermo-ack", "pest"]
export function DailyOperationView(ctx: Ctx) {
  const cat = useCatering()
  const engine = useEngine()
  const [forms] = useForms()
  const date = todayIso()
  const op = operationFor(cat, date)
  const [ramadan, setRamadan] = useState(false)
  const [reopenFor, setReopenFor] = useState<Meal | null>(null)
  const [view, setView] = useState<Record<string, "diet" | "dish">>({})
  useCutoffWatcher(ctx, cat, date)
  useOverdueAlerts(date)
  const [reopenWhy, setReopenWhy] = useState("")
  useEffect(() => syncPlanTasks(forms.records, cat), [forms, cat])
  if (!op) {
    const planner = can(ctx, R.plan)
    const meanwhile: [string, string] | null = ["Clinical Dietitian", "Head Chef"].includes(ctx.role)
      ? ["Check today's menu options", "Menus & Recipes"]
      : [FOOD_SERVER, "Nutrition Supervisor", "Ward Nurse", "Diet Technician"].includes(ctx.role)
        ? ["Check the patients and their diets", "Patients & Diets"]
        : null
    const flow: [string, string, string][] = [
      ["Start the day", "Opens today's meals: breakfast, lunch and dinner.", KITCHEN_SUP],
      ["Count the trays", "How many trays per ward and diet. Patients pick their dishes until the cut-off.", "Diet Technician"],
      ["Release the plan", "Creates the cooking batches, the patient trays and everyone's tasks.", KITCHEN_SUP],
      ["Cook and check", "The kitchen cooks each batch; Food Safety checks the temperature and releases it.", "Food Safety Specialist"],
      ["Send the trays", "Trays are built, checked against the diet, and taken to the wards.", FOOD_SERVER],
    ]
    return (
      <div className="ct-start">
        <article className="ops-panel ct-start-main">
          <span className="ct-start-icon"><Icon name="calendar" size={22} /></span>
          <span className="eyebrow">{tr("Today")} · {date}</span>
          <h2>{planner ? tr("Start today's kitchen day") : tr("Today's kitchen day hasn't started yet")}</h2>
          <p className="ct-start-lead">
            {planner
              ? tr("One click opens breakfast, lunch and dinner for every ward. Nothing is cooked or sent until you release the plan later.")
              : `${tr(KITCHEN_SUP)} ${tr("starts the day. Once it's started, this page shows each meal and what to do next.")}`}
          </p>
          <div className="ct-start-facts">
            <span><small>{tr("Kitchen")}</small>{KITCHEN}</span>
            <span><small>{tr("Meals")}</small>{ramadan ? `${tr("Iftar")} · ${tr("Sahoor")}` : MEALS.map((m) => tr(m)).join(" · ")}</span>
            <span><small>{tr("Menu")}</small>{tr("Cycle day")} {cycleDay(date) + 1} / {CYCLE.length}</span>
            <span><small>{tr("Contractor")}</small>{CONTRACTOR}</span>
          </div>
          {planner ? (
            <>
              <label className="reg-toggle"><input type="checkbox" checked={ramadan} onChange={(e) => setRamadan(e.target.checked)} /> {tr("It's Ramadan — use Iftar and Sahoor instead")}</label>
              <div className="ct-start-go">
                <button className="ops-primary" onClick={() => { updateCatering((db) => createOperation(db, date, ramadan, actorOf(ctx))); ctx.onToast(tr("Daily Catering Operation created")) }}>{tr("Start today")} <Icon name="arrow" size={14} /></button>
              </div>
            </>
          ) : (
            <div className="ct-start-wait">
              <span className="ct-start-dot" />
              <div>
                <strong>{tr("Waiting for the")} {tr(KITCHEN_SUP)}</strong>
                <small>{tr("You're signed in as")} {tr(ctx.role)} — {tr("you don't need to do anything here yet.")}</small>
              </div>
              <div className="ct-start-btns">
                <SwitchStep ctx={ctx} role={KITCHEN_SUP} verb="start the day" />
                {meanwhile && <button onClick={() => ctx.onNavigate(meanwhile[1])}>{tr(meanwhile[0])}</button>}
              </div>
            </div>
          )}
          <small className="ct-start-note"><Pending text={SAMPLE} /></small>
        </article>
        <article className="ops-panel ct-start-flow">
          <h3>{tr("How a kitchen day works")}</h3>
          <ol>
            {flow.map(([t, d, who], i) => (
              <li key={t} className={i === 0 ? "now" : ""}>
                <span className="n">{i + 1}</span>
                <div><strong>{tr(t)}</strong><small>{tr(d)}</small><em>{tr(who)}{ctx.role === who ? ` · ${tr("you")}` : ""}</em></div>
              </li>
            ))}
          </ol>
        </article>
      </div>
    )
  }
  const actor = actorOf(ctx)
  const batches = cat.batches.filter((b) => b.opId === op.id)
  const trays = cat.trays.filter((t) => t.opId === op.id)
  const eligible = trays.filter((t) => !["Not eligible", "Cancelled"].includes(t.status))
  const sent = eligible.filter((t) => ["Dispatched", "Delivered", "Not served", "Collected"].includes(t.status))
  const planTasks = engine.tasks.filter((t) => t.correlation === op.id)
  function release() {
    const [n, err] = releasePlan(op!.id, actor)
    if (err) return ctx.onToast(err)
    ctx.onToast(op!.status === "Released" ? tr("Plan already released — {n} new tasks (nothing is created twice)", { n }) : tr("Plan released · {n} tasks created", { n }))
  }
  return (
    <div className="hs-dash">
      <article className="ops-panel ct-op">
        <div>
          <span className="eyebrow">{op.ref} · {op.facility} · {op.kitchen}</span>
          <h2>{tr("Daily Catering Operation")} · {op.date}{op.ramadan ? ` · ${tr("Ramadan")}` : ""}</h2>
          <small className="ops-muted">{op.contractor} · {tr("Menu cycle day")} {cycleDay(op.date) + 1}/{CYCLE.length} · <Pending text={SAMPLE} /></small>
        </div>
        <b className={`m-pill ${toneOf(op.status)}`}>{tr(op.status)}</b>
      </article>
      <DayTracker ctx={ctx} cat={cat} date={date} />
      <div className="ct-sessions">
        {op.sessions.map((s) => { const editing = can(ctx, R.demand) && !s.final; const md = menuDayFor(cat, op.date, s.meal); const roundOpen = Boolean(md) && !cutoffClosed(cat, op.date, s.meal); const byDish = (view[s.meal] || (s.dishDemand ? "dish" : "diet")) === "dish" && Boolean(s.dishDemand); return (
          <article key={s.meal} className="ops-panel ct-session">
            <header><h3>{tr(s.meal)}</h3><b className={`m-pill ${s.final ? "ok" : s.demand.length ? "warn" : ""}`}>{s.final ? tr("Demand final") : s.demand.length ? tr("Demand loaded") : tr("No demand yet")}</b></header>
            <div className="ct-chips">{s.menu.map((id) => <span key={id}>{recipeOf(id)?.name}</span>)}</div>
            {md && (
              <p className={`ct-round ${roundOpen ? "" : "closed"}`}>
                <Icon name="clock" size={13} /> {roundOpen ? `${tr("Menu round open")} · ${tr("cut-off")} ${cutoffAt(op.date, s.meal).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : tr("Menu round closed — selections locked")}
                {" · "}{cat.selections.filter((x) => x.date === op.date && x.meal === s.meal && x.status === "Selected").length} {tr("choices")}
                {demoMode() && roundOpen && !s.final && <button className="eng-link" onClick={() => { updateCatering((db) => setCutoffOverride(db, op.date, s.meal, "closed")); ctx.onToast(tr("Demo: cut-off reached")) }}>{tr("Demo: reach the cut-off now")}</button>}
              </p>
            )}
            {s.dishDemand && s.demand.length > 0 && (
              <div className="forms-tabs ct-viewtabs">
                <button className={!byDish ? "active" : ""} onClick={() => setView({ ...view, [s.meal]: "diet" })}>{tr("By diet")}</button>
                <button className={byDish ? "active" : ""} onClick={() => setView({ ...view, [s.meal]: "dish" })}>{tr("By dish")}</button>
              </div>
            )}
            {byDish && s.dishDemand && (
              <div className="forms-table-wrap"><table className="hs-table ct-demand">
                <thead><tr><th>{tr("Dish")}</th><th>{tr("Chosen")}</th><th>{tr("Defaults")}</th><th>{tr("Portions")}</th></tr></thead>
                <tbody>
                  {[...new Set(s.dishDemand.map((d) => d.recipeId))].map((rid) => {
                    const rows = s.dishDemand!.filter((d) => d.recipeId === rid)
                    const c = rows.reduce((n, d) => n + d.chosen, 0)
                    const f = rows.reduce((n, d) => n + d.defaults, 0)
                    return <tr key={rid}><td>{recipeOf(rid)?.name}<small>{rows.map((d) => `${d.ward} ${d.chosen + d.defaults}`).join(" · ")}</small></td><td>{c}</td><td>{f}</td><td><strong>{c + f}</strong></td></tr>
                  })}
                  <tr><td colSpan={3}><strong>{tr("Patient choices + diet defaults")}</strong><small>{roundOpen ? tr("Pending patients counted at their diet default until the cut-off") : tr("Frozen at the cut-off")}</small></td><td><strong>{s.dishDemand.reduce((n, d) => n + d.chosen + d.defaults, 0)}</strong></td></tr>
                </tbody>
              </table></div>
            )}
            {!byDish && s.demand.length > 0 && (
              <div className="forms-table-wrap"><table className="hs-table ct-demand">
                <thead><tr><th>{tr("Ward")}</th><th>{tr("Diets")}</th><th>{tr("Trays")}</th></tr></thead>
                <tbody>
                  {WARDS.map((w) => {
                    const rows = s.demand.filter((d) => d.ward === w)
                    if (!rows.length) return null
                    return (
                      <tr key={w}>
                        <td>{w}</td>
                        <td>
                          {editing ? (
                            <span className="ct-adj-list">
                              {rows.map((d) => (
                                <span key={d.dietId} className={`ct-adj ${d.adjust ? "changed" : ""}`}>
                                  <em>{dietOf(d.dietId)?.name}</em>
                                  <button aria-label={tr("One tray fewer")} disabled={demandCount(d) === 0} onClick={() => updateCatering((db) => adjustDemand(db, op.id, s.meal, d.ward, d.dietId, -1))}>−</button>
                                  <b>{demandCount(d)}</b>
                                  <button aria-label={tr("One tray more")} onClick={() => updateCatering((db) => adjustDemand(db, op.id, s.meal, d.ward, d.dietId, 1))}>+</button>
                                  {d.adjust ? <small>{d.adjust > 0 ? "+" : ""}{d.adjust}</small> : null}
                                </span>
                              ))}
                            </span>
                          ) : (
                            <small>{rows.map((d) => `${dietOf(d.dietId)?.name} ${demandCount(d)}${d.adjust ? ` (${d.adjust > 0 ? "+" : ""}${d.adjust})` : ""}`).join(" · ")}</small>
                          )}
                        </td>
                        <td><strong>{rows.reduce((n, d) => n + demandCount(d), 0)}</strong></td>
                      </tr>
                    )
                  })}
                  <tr><td colSpan={2}><strong>{tr("Total oral trays")}</strong><small>{tr("NPO and discharged patients are excluded")}{demandAdjusted(s) ? ` · ${tr("includes manual adjustments")}` : ""}</small></td><td><strong>{totalDemand(s)}</strong></td></tr>
                </tbody>
              </table></div>
            )}
            {editing && s.demand.length > 0 && <p className="ops-muted ct-adj-hint">{tr("Use − / + for trays the diet orders don't show yet (late admission, extra portion). Manual adjustment:")} <Pending /></p>}
            {editing && demandAdjusted(s) && (
              <label className="ct-adj-reason">{tr("Reason for the adjustment")}<input value={s.adjustReason || ""} placeholder={tr("e.g. 2 late admissions on Ward 4A")} onChange={(e) => { const v = e.target.value; updateCatering((db) => setAdjustReason(db, op.id, s.meal, v)) }} /></label>
            )}
            {s.final && reopenFor === s.meal && (
              <div className="ct-adj-reason">
                <label>{tr("Why reopen the demand?")}<input autoFocus value={reopenWhy} placeholder={tr("e.g. diet order changed after finalizing")} onChange={(e) => setReopenWhy(e.target.value)} /></label>
                <div className="ct-next-act">
                  <button onClick={() => { setReopenFor(null); setReopenWhy("") }}>{tr("Cancel")}</button>
                  <button className="ops-primary" disabled={!reopenWhy.trim()} onClick={() => { let err = ""; updateCatering((db) => { const [out, e] = reopenDemand(db, op.id, s.meal, actor, reopenWhy); err = e; return out }); ctx.onToast(err || tr("Demand reopened — reload or adjust, then finalize again")); setReopenFor(null); setReopenWhy("") }}>{tr("Reopen demand")}</button>
                </div>
              </div>
            )}
            <footer className="eng-actions">
              {s.mtRecordId && <button onClick={() => openRecord({ type: "form", id: s.mtRecordId! })}><Icon name="clipboard" size={13} /> F&N-MT</button>}
              {can(ctx, R.demand) && !s.final && <button onClick={() => { updateCatering((db) => loadDemand(db, op.id, s.meal, actor)); ctx.onToast(tr("Demand loaded from the diet orders")) }}>{s.demand.length ? tr("Reload demand") : tr("Load demand")}</button>}
              {can(ctx, R.demand) && !s.final && <button className="ops-primary" disabled={!s.demand.length || roundOpen || (demandAdjusted(s) && !(s.adjustReason || "").trim())} title={roundOpen ? tr("Allowed after the menu cut-off") : demandAdjusted(s) && !(s.adjustReason || "").trim() ? tr("Give a reason for the manual tray adjustment") : ""} onClick={() => { const err = finalizeDemand(op.id, s.meal, actor); ctx.onToast(err || tr("Demand finalized · Meal Traceability record filed")) }}>{tr("Finalize demand")}</button>}
              {!can(ctx, R.demand) && !s.final && <span className="ops-muted">{tr("Diet Technician loads and finalizes demand")}</span>}
              {can(ctx, R.demand) && s.final && op.status === "Planning" && reopenFor !== s.meal && <button onClick={() => setReopenFor(s.meal)}>{tr("Reopen demand")}</button>}
              {can(ctx, R.demand) && s.final && op.status !== "Planning" && <span className="ops-muted">{tr("Plan released — demand is locked; diet changes show on the trays")}</span>}
            </footer>
          </article>
        )})}
      </div>
      <article className="ops-panel">
        <div className="eng-head">
          <div><h2>{tr("Release plan")}</h2><small className="ops-muted">{tr("Creates every task of the day for each role once, with the batches, trays and trolleys. Releasing again creates nothing new.")}</small></div>
          {can(ctx, R.release) ? <button className="ops-primary" disabled={!op.sessions.every((s) => s.final)} title={op.sessions.every((s) => s.final) ? "" : tr("Finalize the diet demand first")} onClick={release}><Icon name="tasks" size={14} /> {tr("Release plan")}</button> : <span className="ops-muted">{tr("Released by the Head Chef")}</span>}
        </div>
        {op.released && <KV rows={[["Released", `${when(op.released.at)} · ${op.released.by}`], ["Tasks", `${planTasks.length} · ${planTasks.filter((t) => taskDone(t.status)).length} ${tr("done")}`], ["Batches", String(batches.length)], ["Trays", `${eligible.length} ${tr("oral")} · ${trays.length - eligible.length} ${tr("not eligible")}`]]} />}
      </article>
      <Readiness records={forms.records} date={date} />
    </div>
  )
}
function Readiness({ records, date }: { records: FormRecord[]; date: string }) {
  const engine = useEngine()
  return (
    <article className="ops-panel">
      <h2>{tr("Kitchen readiness")}</h2>
      <p className="ops-muted">{tr("Hygiene, hand washing, water, room temperature, thermometer custody and pest control. A failure raises an NCR to the supervisor; whether it stops production is")} <Pending /></p>
      <div className="forms-table-wrap"><table className="hs-table">
        <tbody>
          {READINESS.map((id) => {
            const t = templateById(id)!
            const rec = records.filter((r) => r.templateId === id && (r.header.date || r.createdAt.slice(0, 10)) === date).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
            const ncrs = rec ? engine.ncrs.filter((n) => n.correlation === rec.id && ncrOpen(n)) : []
            const state = !rec ? "missing" : ncrs.length || issuesOf(t, rec).length ? "flagged" : rec.status === "Draft" ? "draft" : "ok"
            return (
              <tr className="clickable" key={id} onClick={() => rec && openRecord({ type: "form", id: rec.id })}>
                <td><strong>{t.title}</strong><small>{t.code} · {t.frequency}</small></td>
                <td>{rec ? `${rec.ref} · ${rec.status}` : tr("Not recorded today")}</td>
                <td><b className={`m-pill ${state === "ok" ? "ok" : state === "missing" ? "" : state === "flagged" ? "bad" : "warn"}`}>{state === "ok" ? tr("Ready") : state === "missing" ? tr("Missing") : state === "flagged" ? `${tr("Area flagged")}${ncrs.length ? ` · ${ncrs.map((n) => n.ref).join(", ")}` : ""}` : tr("Draft")}</b></td>
              </tr>
            )
          })}
        </tbody>
      </table></div>
    </article>
  )
}

/* ───────────── Production Board ───────────── */
const COLUMNS: Batch["status"][] = ["To Prepare", "Preparing", "Awaiting Verification", "Released"]
export function ProductionBoard(ctx: Ctx) {
  const cat = useCatering()
  const [forms] = useForms()
  const op = operationFor(cat, todayIso())
  const [meal, setMeal] = useStickyState<Meal>("kfmc-ct-meal", defaultMeal(op))
  const [openId, setOpenId] = useState<string | null>(null)
  useEffect(() => syncPlanTasks(forms.records, cat), [forms, cat])
  if (!op || op.status === "Planning") return <NoOperation ctx={ctx} />
  const batches = cat.batches.filter((b) => b.opId === op.id && b.meal === meal)
  const open = cat.batches.find((b) => b.id === openId)
  const awaiting = batches.filter((b) => b.status === "Awaiting Verification")
  const ready = awaiting.filter((b) => !releaseBlocker(forms.records, b))
  const releaser = can(ctx, R.releaseBatch)
  const cook = can(ctx, R.cook)
  const open_ = batches.filter((b) => b.status !== "Released")
  const toPrepare = batches.filter((b) => b.status === "To Prepare")
  const preparing = batches.filter((b) => b.status === "Preparing")
  // Blocking checks of the batches in progress, one line per form record (or per form still to start).
  const todo: { key: string; c: CheckState; ref: string; rows: string[]; dishes: string[] }[] = []
  batches.filter((b) => b.status === "Preparing" || b.status === "Awaiting Verification").forEach((b) => batchChecks(forms.records, b).filter((c) => c.state !== "passed").forEach((c) => {
    const key = `${c.recordId || c.check.formId}:${c.state}`
    const g = todo.find((x) => x.key === key) || (todo.push({ key, c, ref: forms.records.find((x) => x.id === c.recordId)?.ref || "", rows: [], dishes: [] }), todo[todo.length - 1])
    if (!g.rows.includes(c.check.row)) g.rows.push(c.check.row)
    const dish = recipeOf(b.recipeId)!.name
    if (!g.dishes.includes(dish)) g.dishes.push(dish)
  }))
  const startAll = () => {
    const actor = actorOf(ctx)
    let short = 0
    const db = updateCatering((d) => toPrepare.reduce((acc, b) => {
      if (b.issued.length) return acc
      const [out, e] = issueFefo(acc, b.id, actor)
      if (e) short++
      return e ? acc : out
    }, d))
    const ids = db.batches.filter((b) => toPrepare.some((x) => x.id === b.id) && b.issued.length).map((b) => b.id)
    moveBatches(ctx, ids, "Preparing", "Ingredients issued (FEFO) · preparation started")
    ctx.onToast(`${ids.length} ${tr("batches started")}${short ? ` · ${short} ${tr("short of stock")}` : ""}`)
  }
  return (
    <div className="hs-dash">
      <MealTabs op={op} meal={meal} setMeal={setMeal} count={(m) => cat.batches.filter((b) => b.opId === op.id && b.meal === m && b.status !== "Released").length} />
      <p className="ops-muted">{tr("A batch moves to Released only when every check its recipe needs has a reading on the official form, within limit and verified by the Food Safety Specialist. A missing reading is never a pass. Release authority:")} <Pending /></p>
      {open_.length > 0 && (
        <div className="ct-next">
          <span>{toPrepare.length} {tr("to prepare")} · {preparing.length} {tr("preparing")} · <b>{ready.length}</b> {tr("of")} {awaiting.length} {tr("ready to release")}</span>
          <div className="ct-next-act">
            {cook && toPrepare.length > 0 && <button onClick={startAll}>{tr("Issue & start all")} · {toPrepare.length}</button>}
            {cook && preparing.length > 0 && <button className="ops-primary" onClick={() => { moveBatches(ctx, preparing.map((b) => b.id), "Awaiting Verification", "Cooked · readings recorded, sent for verification"); ctx.onToast(`${preparing.length} ${tr("batches sent for verification")}`) }}>{tr("Send all for verification")} · {preparing.length}</button>}
            {!cook && toPrepare.length + preparing.length > 0 && <SwitchStep ctx={ctx} role={KITCHEN_SUP} verb="cook" />}
            {releaser && awaiting.length > 0 && <button className="ops-primary" disabled={!ready.length} title={ready.length ? "" : tr("Fill the readings below first")} onClick={() => { releaseBatches(ctx, ready.map((b) => b.id)); ctx.onToast(`${ready.length} ${tr("batches released")}`) }}><Icon name="check" size={15} /> {tr("Release all ready")} · {ready.length}</button>}
            {!releaser && ready.length > 0 && <SwitchStep ctx={ctx} role="Food Safety Specialist" verb="release" />}
          </div>
        </div>
      )}
      {todo.length > 0 && (
        <div className="ops-panel ct-todo">
          <header>
            <div><strong>{tr("Readings needed before release")} · {todo.length}</strong><small>{tr("One line per form record — fill it once and it covers every dish listed.")}</small></div>
            {demoMode() && <button className="forms-switch" title={tr("Demo only: files in-limit readings on the official forms, signed by the owner and verified by the Food Safety Specialist")} onClick={() => { const n = demoFillReadings(batches.filter((b) => b.status === "Preparing" || b.status === "Awaiting Verification")); ctx.onToast(`${tr("Demo readings filed on")} ${n} ${tr("form records")}`) }}>{tr("Demo: fill all readings")} · {todo.length}</button>}
          </header>
          <ul>
            {todo.map((g) => (
              <li key={g.key}>
                <b className={`m-pill ${g.c.state === "failed" ? "bad" : "warn"}`}>{tr(g.c.state === "failed" ? "Failed" : g.c.state === "awaiting" ? "To verify" : "Missing")}</b>
                <div>
                  <strong>{g.c.code} · {tr(templateById(g.c.check.formId)!.title)}{g.ref ? ` · ${g.ref}` : ""}</strong>
                  <small>{g.rows.join(", ")} · {tr("for")} {g.dishes.join(", ")} · {tr(checkOwner(g.c).role)}</small>
                </div>
                <CheckAct ctx={ctx} c={g.c} meal={meal} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="ct-board">
        {COLUMNS.map((col) => (
          <section key={col} className="ct-col">
            <header><strong>{tr(col)}</strong><b>{batches.filter((b) => b.status === col).length}</b></header>
            {batches.filter((b) => b.status === col).map((b) => {
              const checks = batchChecks(forms.records, b)
              const r = recipeOf(b.recipeId)!
              const blocker = b.status === "Awaiting Verification" ? releaseBlocker(forms.records, b) : ""
              return (
                <div key={b.id} className="ct-cardwrap">
                  <button className="ct-card" onClick={() => setOpenId(b.id)}>
                    <strong>{r.name}</strong>
                    <small>{b.ref} · {b.qty} {tr("portions")} · {b.station}</small>
                    <small>{b.dietIds.map((d) => dietOf(d)?.name).join(", ")}</small>
                    {b.fromChoices !== undefined && <small className="ct-from">{tr("from")} {b.fromChoices} {tr("patient choices")} + {b.fromDefaults} {tr("defaults")}</small>}
                    <span className="ct-checks">{checks.map((c, i) => <i key={i} className={c.state} title={c.detail}>{c.code.replace("KFMC-FSMS-", "")} · {c.check.row}</i>)}</span>
                    {!b.issued.length && b.status !== "Released" && <em className="ct-warn">{tr("Ingredients not issued")}</em>}
                    {blocker && <em className="ct-why"><Icon name="alert" size={12} /> {blocker}</em>}
                  </button>
                  {b.status === "Awaiting Verification" && releaser && <button className="ct-card-act ops-primary" disabled={Boolean(blocker)} title={blocker} onClick={() => { releaseBatches(ctx, [b.id]); ctx.onToast(`${b.ref} · ${tr("Released")}`) }}>{tr("Release batch")}</button>}
                </div>
              )
            })}
          </section>
        ))}
      </div>
      {open && <BatchPanel ctx={ctx} batch={open} records={forms.records} onClose={() => setOpenId(null)} />}
    </div>
  )
}
function BatchPanel({ ctx, batch: b, records, onClose }: { ctx: Ctx; batch: Batch; records: FormRecord[]; onClose: () => void }) {
  const r = recipeOf(b.recipeId)!
  const checks = batchChecks(records, b)
  const blocker = releaseBlocker(records, b)
  const actor = actorOf(ctx)
  const move = (status: Batch["status"], text: string) => {
    updateCatering((db) => ({ ...db, batches: db.batches.map((x) => (x.id === b.id ? { ...x, status, ...(status === "Released" ? { releasedAt: new Date().toISOString(), releasedBy: ctx.person } : {}), history: [...x.history, { at: new Date().toISOString(), by: ctx.person, text }] } : x)) }))
    updateEngine((e) => audit(e, actor, "batch", b.id, b.ref, text, { to: status }))
    ctx.onToast(`${b.ref} · ${tr(status)}`)
  }
  const issue = () => {
    let err = ""
    updateCatering((db) => {
      const [out, e] = issueFefo(db, b.id, actor)
      err = e
      return out
    })
    ctx.onToast(err || tr("Ingredients issued first-expiry-first-out"))
  }
  return (
    <Panel title={`${r.name} · ${b.meal}`} eyebrow={`${b.ref} · ${tr("Production batch")}`} onClose={onClose} wide>
      <div className="eng-flow">{COLUMNS.map((c, i) => <span key={c} className={i < COLUMNS.indexOf(b.status) ? "done" : c === b.status ? "current" : ""}>{tr(c)}</span>)}</div>
      <KV rows={[["Portions", `${b.qty} (${tr("demand × recipe portion")}: ${r.portion})`], ["Diets", b.dietIds.map((d) => dietOf(d)?.name).join(", ")], ["Station", b.station], ["Head Chef", b.chef], ["Allergens", r.allergens.join(", ") || "—"]]} />
      <h3>{tr("Required checks")}</h3>
      <ol className="eng-steps">
        {checks.map((c, i) => (
          <li key={i} className={c.state === "passed" ? "ok" : c.state === "failed" ? "bad" : "warn"}>
            <strong>{c.code} · {c.check.row} · {tr(c.state === "passed" ? "Passed" : c.state === "failed" ? "Failed" : c.state === "awaiting" ? "Awaiting verification" : "Missing")}</strong>
            <small>{c.detail}</small>
            {c.state !== "passed" && <small className="ct-who">{tr(checkOwner(c).verb === "verify" ? "Verified by" : "Filled by")}: <b>{tr(checkOwner(c).role)}</b> · {tr(templateById(c.check.formId)!.title)}</small>}
            <span className="ct-inline">
              {c.state === "passed" ? <button onClick={() => openRecord(checkTarget(c, b.meal))}>{tr("Open record")}</button> : <CheckAct ctx={ctx} c={c} meal={b.meal} />}
            </span>
          </li>
        ))}
      </ol>
      <h3>{tr("Production sheet")}</h3>
      <div className="forms-table-wrap"><table className="hs-table">
        <thead><tr><th>{tr("Ingredient")}</th><th>{tr("Needed")}</th><th>{tr("Issued (lot)")}</th></tr></thead>
        <tbody>
          {r.ingredients.map((g) => (
            <tr key={g.item}><td>{g.item}</td><td>{+(g.perPortion * b.qty).toFixed(2)} {g.unit}</td><td>{b.issued.filter((i) => i.item === g.item).map((i) => `${i.ref} · ${+i.qty.toFixed(2)}`).join(", ") || "—"}</td></tr>
          ))}
        </tbody>
      </table></div>
      <footer className="eng-actions">
        {b.status !== "Released" && !b.issued.length && can(ctx, R.issue) && <button onClick={issue}>{tr("Issue ingredients (FEFO)")}</button>}
        {b.status === "To Prepare" && can(ctx, R.cook) && <button disabled={!b.issued.length} title={b.issued.length ? "" : tr("Issue the ingredients first")} onClick={() => move("Preparing", "Preparation started")}>{tr("Start preparing")}</button>}
        {b.status === "Preparing" && can(ctx, R.cook) && <button className="ops-primary" onClick={() => move("Awaiting Verification", "Cooked · readings recorded, sent for verification")}>{tr("Cooked · send for verification")}</button>}
        {b.status === "Awaiting Verification" && can(ctx, R.releaseBatch) && <button className="ops-primary" disabled={Boolean(blocker)} title={blocker} onClick={() => { releaseBatches(ctx, [b.id]); ctx.onToast(`${b.ref} · ${tr("Released")}`) }}>{tr("Release batch")}</button>}
        {b.status === "Awaiting Verification" && !blocker && <SwitchStep ctx={ctx} role="Food Safety Specialist" verb="release" />}
      </footer>
      {b.status !== "Released" && blocker && <p className="ct-block"><Icon name="alert" size={14} /> {tr("Release blocked")}: {blocker}</p>}
      <ol className="eng-timeline">{b.history.map((h, i) => <li key={i}><time>{when(h.at)}</time><div><strong>{h.text}</strong><small>{h.by}</small></div></li>)}</ol>
    </Panel>
  )
}

/* ───────────── Trays & Distribution ───────────── */
export function TraysView(ctx: Ctx) {
  const formulaRole = ctx.role === FORMULA_ROOM
  const [tab, setTab] = useState<"trays" | "formula">(() => (sessionStorage.getItem("kfmc-trays-tab") as "formula" | null) || (formulaRole ? "formula" : "trays"))
  useEffect(() => sessionStorage.removeItem("kfmc-trays-tab"), [])
  if (formulaRole) return <FormulaFeeds ctx={ctx} />
  return (
    <div className="hs-dash">
      <Tabs value={tab} onChange={setTab} items={[["trays", "Meal trays"], ["formula", "Formula feeds"]]} />
      {tab === "trays" ? <TrayBoard {...ctx} /> : <FormulaFeeds ctx={ctx} />}
    </div>
  )
}
function TrayBoard(ctx: Ctx) {
  const cat = useCatering()
  const [forms] = useForms()
  const op = operationFor(cat, todayIso())
  const [meal, setMeal] = useStickyState<Meal>("kfmc-ct-meal", defaultMeal(op))
  const [ward, setWard] = useStickyState("kfmc-ct-ward", WARDS[0])
  const [temp, setTemp] = useState("68")
  const [reason, setReason] = useState<Record<string, string>>({})
  const [fb, setFb] = useState<{ tray: string; temp: Rating; taste: Rating; qty: Rating } | null>(null)
  const [ret, setRet] = useState<{ tray: string; values: Record<string, number> } | null>(null)
  const [scan, setScan] = useState<{ tray: string; label: string; items: string[]; error?: string } | null>(null)
  useEffect(() => {
    const timer = window.setInterval(() => updateCatering(collectionAlerts), 60000)
    updateCatering(collectionAlerts)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => syncPlanTasks(forms.records, cat), [forms, cat])
  if (!op || op.status === "Planning") return <NoOperation ctx={ctx} />
  const actor = actorOf(ctx)
  const trays = cat.trays.filter((t) => t.opId === op.id && t.meal === meal && t.ward === ward).sort((a, b) => a.room.localeCompare(b.room))
  const trolley = cat.trolleys.find((t) => t.opId === op.id && t.meal === meal && t.ward === ward)!
  const oral = trays.filter((t) => !["Not eligible", "Cancelled"].includes(t.status))
  const ready = (t: Tray) => !trayBlocker(cat, forms.records, t)
  const save = (fn: (db: CateringDb) => CateringDb, msg: string) => { updateCatering(fn); ctx.onToast(msg) }
  const setTrolley = (patch: Partial<Trolley>) => (db: CateringDb): CateringDb => ({ ...db, trolleys: db.trolleys.map((x) => (x.id === trolley.id ? { ...x, ...patch } : x)) })
  const canDispatch = oral.length > 0 && oral.every((t) => t.status === "Verified")
  // What still stands between this trolley and dispatch, and who does it.
  const waitingBatch = oral.filter((t) => ["Planned", "Assembled"].includes(t.status) && trayBlocker(cat, forms.records, t).startsWith("Waiting for batch release"))
  const otherBlock = oral.filter((t) => ["Planned", "Assembled"].includes(t.status) && !waitingBatch.includes(t) && !ready(t))
  const toAssemble = oral.filter((t) => t.status === "Planned" && ready(t))
  const toVerify = oral.filter((t) => t.status === "Assembled" && ready(t))
  const steps: { done: boolean; label: string; who: string; action?: ReactNode }[] = trolley.status !== "Loading" ? [] : [
    { done: !waitingBatch.length, label: waitingBatch.length ? `${waitingBatch.length} ${tr("trays wait for batch release")}` : tr("Batches released"), who: "Food Safety Specialist", action: waitingBatch.length ? <>{ctx.onNavigate && cateringScreens(ctx.role).includes("Production Board") && <button onClick={() => ctx.onNavigate!("Production Board")}>{tr("Open Production Board")}</button>}<SwitchStep ctx={ctx} role="Food Safety Specialist" verb="release" screen="Production Board" /></> : null },
    { done: !toAssemble.length && !waitingBatch.length, label: toAssemble.length ? `${toAssemble.length} ${tr("trays to scan & assemble")}` : tr("Trays assembled"), who: TRAY_LINE, action: toAssemble.length ? (can(ctx, R.assemble) ? <button className="ops-primary" onClick={() => save((db) => toAssemble.reduce((d, t) => scanAssemble(d, t.id, "", t.items, actor)[0], db), tr("Ready trays scanned and assembled"))}>{tr("Scan & assemble all")} · {toAssemble.length}</button> : <SwitchStep ctx={ctx} role={TRAY_LINE} verb="assemble" screen="Trays & Distribution" />) : null },
    { done: !toVerify.length && !toAssemble.length && !waitingBatch.length, label: toVerify.length ? `${toVerify.length} ${tr("trays to verify against the diet order")}` : tr("Trays verified"), who: "Nutrition Supervisor", action: toVerify.length ? (can(ctx, R.verifyTray) ? <button className="ops-primary" onClick={() => save((db) => setTray(db, toVerify.map((t) => t.id), "Verified", actor), tr("Assembled trays verified against the diet orders"))}>{tr("Verify all")} · {toVerify.length}</button> : <SwitchStep ctx={ctx} role="Nutrition Supervisor" verb="verify" screen="Trays & Distribution" />) : null },
    { done: false, label: canDispatch ? tr("Ready to dispatch") : tr("Dispatch the trolley"), who: TRAY_LINE, action: canDispatch && !can(ctx, R.dispatch) ? <SwitchStep ctx={ctx} role={TRAY_LINE} verb="dispatch" screen="Trays & Distribution" /> : null },
  ]
  /** Per-tray actions, shared by the table (web) and the bed cards (phone). */
  const actions = (t: Tray, block: string) => (
    <>
                    {t.status === "Planned" && can(ctx, R.assemble) && <button disabled={Boolean(block) && !block.startsWith("Allergy")} title={block} onClick={() => setScan({ tray: t.id, label: "", items: t.items })}>{tr("Scan & assemble")}</button>}
                    {t.status === "Not served" && !t.nurseAck && ctx.role === WARD_NURSE && <button onClick={() => save((db) => nurseAcknowledge(db, t.id, actor), `${t.room} ${tr("acknowledged")}`)}>{tr("Acknowledge undelivered")}</button>}
                    {t.nurseAck && <small>{tr("Nurse acknowledged")} · {t.nurseAck.by}</small>}
                    {["Delivered", "Collected"].includes(t.status) && !t.feedback && can(ctx, R.distribute) && <button onClick={() => setFb({ tray: t.id, temp: "Good", taste: "Good", qty: "Good" })}>{tr("Feedback")}</button>}
                    {t.status === "Assembled" && can(ctx, R.verifyTray) && <button disabled={Boolean(block)} title={block} onClick={() => save((db) => setTray(db, [t.id], "Verified", actor), `${t.room} ${tr("verified")}`)}>{tr("Verify")}</button>}
                    {t.status === "Dispatched" && can(ctx, R.distribute) && (
                      <>
                        <button onClick={() => save((db) => setTray(db, [t.id], "Delivered", actor), `${t.room} ${tr("delivered")}`)}>{tr("Delivered")}</button>
                        <Select value={reason[t.id] || ""} onChange={(e) => setReason({ ...reason, [t.id]: e.target.value })} aria-label={tr("Reason")}><option value="">{tr("Not served…")}</option>{TTT_REASONS.map((x) => <option key={x}>{x}</option>)}</Select>
                        <button disabled={!reason[t.id]} onClick={() => save((db) => setTray(db, [t.id], "Not served", actor, { reason: reason[t.id] }), `${t.room} ${tr("not served")}`)}>{tr("Save")}</button>
                      </>
                    )}
      {["Delivered", "Collected"].includes(t.status) && !t.returned && can(ctx, R.collect) && <button onClick={() => setRet({ tray: t.id, values: Object.fromEntries(t.items.map((id) => [id, 0])) })}>{tr("Returned portions")}</button>}
      {t.returned && Object.values(t.returned).some((v) => v > 0) && <small>{tr("Returned")}: {Object.entries(t.returned).filter(([, v]) => v > 0).map(([id, v]) => `${recipeOf(id)?.name} ${v === 1 ? tr("all") : tr("half")}`).join(", ")}</small>}
    </>
  )
  const late = trolley.status === "Arrived" && trolley.arriveAt && Date.now() - new Date(trolley.arriveAt).getTime() > COLLECT_MIN * 60000
  return (
    <div className="hs-dash">
      <MealTabs op={op} meal={meal} setMeal={setMeal} />
      <div className="forms-filter">
        {WARDS.map((w) => {
          const tl = cat.trolleys.find((t) => t.opId === op.id && t.meal === meal && t.ward === w)
          return <button key={w} className={ward === w ? "active" : ""} onClick={() => setWard(w)}>{w} · {tr(tl?.status || "Loading")}</button>
        })}
      </div>
      <article className="ops-panel">
        <div className="eng-head">
          <div>
            <h2>{trolley.ref} · {ward} · {tr(meal)}</h2>
            <small className="ops-muted">{tr("Dispatch")}: {hm(trolley.dispatchAt)}{trolley.dispatchTemp ? ` · ${trolley.dispatchTemp} °C` : ""} · {tr("Arrival")}: {hm(trolley.arriveAt)}{trolley.arriveTemp ? ` · ${trolley.arriveTemp} °C` : ""} · {tr("Collected")}: {hm(trolley.collectedAt)}</small>
            {late && <p className="ct-block"><Icon name="alert" size={14} /> {tr("Collection overdue — distribution staff alerted")} ({COLLECT_MIN} min · <Pending />)</p>}
          </div>
          <b className={`m-pill ${tone(trolley.status === "Collected" ? "Closed" : trolley.status, Boolean(late))}`}>{tr(trolley.status)}</b>
        </div>
        {steps.length > 0 && (
          <ol className="ct-guide">
            {steps.map((st, i) => (
              <li key={i} className={st.done ? "done" : steps.findIndex((x) => !x.done) === i ? "current" : ""}>
                <span>{st.done ? <Icon name="check" size={12} /> : i + 1}</span>
                <div><strong>{st.label}</strong><small>{tr(st.who)}</small></div>
                {!st.done && st.action && <div className="ct-guide-act">{st.action}</div>}
              </li>
            ))}
          </ol>
        )}
        {otherBlock.length > 0 && <p className="ct-block"><Icon name="alert" size={14} /> {otherBlock.length} {tr("trays blocked — see the reason under each tray (diet change, allergy, NPO)")}</p>}
        <div className="eng-actions ct-trolley">
          {trolley.status === "Loading" && can(ctx, R.dispatch) && (
            <>
              <label className="ct-temp">{tr("Hot food at dispatch")}<input inputMode="decimal" value={temp} onChange={(e) => setTemp(e.target.value)} aria-label={tr("Hot food temperature at dispatch (°C)")} /><span>°C</span></label>
              <button className="ops-primary" disabled={!canDispatch} title={canDispatch ? "" : tr("Every oral tray must be verified first")} onClick={() => save((db) => setTray(setTrolley({ status: "Dispatched", dispatchAt: new Date().toISOString(), dispatchTemp: temp, porter: ctx.person })(db), oral.map((t) => t.id), "Dispatched", actor, { trolleyId: trolley.id }), `${trolley.ref} ${tr("dispatched")}`)}>{tr("Dispatch trolley")}</button>
            </>
          )}
          {trolley.status === "Dispatched" && can(ctx, R.distribute) && (
            <>
              <input inputMode="decimal" value={temp} onChange={(e) => setTemp(e.target.value)} aria-label={tr("Hot food temperature at the ward (°C)")} />
              <button className="ops-primary" onClick={() => {
                const arrived = { ...trolley, status: "Arrived" as const, arriveAt: new Date().toISOString(), arriveTemp: temp }
                updateCatering(setTrolley({ status: "Arrived", arriveAt: arrived.arriveAt, arriveTemp: temp }))
                const rec = fileDispatchRecord(arrived, actor)
                ctx.onToast(`${trolley.ref} ${tr("arrived")} · CCP-CF-04 ${rec.ref}`)
              }}>{tr("Arrived on ward")}</button>
            </>
          )}
          {trolley.status === "Arrived" && can(ctx, R.collect) && (
            <>
              <button onClick={() => save((db) => setTray(db, oral.filter((t) => t.status === "Dispatched").map((t) => t.id), "Delivered", actor), tr("Remaining trays marked delivered"))} disabled={!oral.some((t) => t.status === "Dispatched")}>{tr("Mark remaining trays delivered")}</button>
              <button className="ops-primary" disabled={oral.some((t) => t.status === "Dispatched")} title={tr("Record each tray as delivered or not served first")} onClick={() => {
                let db = updateCatering((x) => setTray(setTrolley({ status: "Collected", collectedAt: new Date().toISOString() })(x), oral.filter((t) => t.status === "Delivered").map((t) => t.id), "Collected", actor))
                const rec = fileTrolleyRecord(db, db.trolleys.find((x) => x.id === trolley.id)!, actor)
                db = updateCatering(setTrolley({ tttRecordId: rec.id }))
                ctx.onToast(`${trolley.ref} ${tr("collected")} · F&N-TTT ${rec.ref}`)
              }}>{tr("Collect trays")}</button>
            </>
          )}
          {trolley.tttRecordId && <button onClick={() => openRecord({ type: "form", id: trolley.tttRecordId! })}>F&N-TTT</button>}
        </div>
        <p className="ops-muted">{tr("Dispatching a trolley does not mark patients as served: each tray is recorded delivered or not served on the ward.")}</p>
        {ctx.mobile ? (
          <div className="ct-traycards">
            {trays.map((t) => {
              const p = cat.patients.find((x) => x.id === t.patientId)
              const block = ["Planned", "Assembled"].includes(t.status) ? trayBlocker(cat, forms.records, t) : ""
              return (
                <article key={t.id} className={`ct-traycard ${["Delivered", "Collected"].includes(t.status) ? "done" : t.status === "Not served" ? "bad" : ""}`}>
                  <header><strong>{t.room}</strong><b className={`m-pill ${["Not served", "Cancelled"].includes(t.status) ? "bad" : t.status === "Not eligible" ? "" : ["Delivered", "Collected", "Verified"].includes(t.status) ? "ok" : "warn"}`}>{tr(t.status)}</b></header>
                  <div className="ct-tc-diet">{dietOf(t.dietId)?.name}{p?.allergies.length ? <b className="m-pill bad">{tr("Allergy")}: {p.allergies.join(", ")}</b> : null}{p?.isolation ? <b className="m-pill warn">{tr("ISO")}</b> : null}</div>
                  <small>{t.items.map((i) => recipeOf(i)?.name).join(", ") || "—"}</small>
                  {t.flag && <small className="eng-flag">{tr(t.flag)}</small>}
                  {t.reason && <small>{t.reason}</small>}
                  {block && <small className="eng-flag">{block}</small>}
                  {t.status === "Dispatched" && can(ctx, R.distribute) ? (
                    <div className="ct-tc-big">
                      <button className="ops-primary" onClick={() => save((db) => setTray(db, [t.id], "Delivered", actor), `${t.room} ${tr("delivered")}`)}><Icon name="check" size={16} /> {tr("Delivered")}</button>
                      <div className="ct-tc-reasons">{TTT_REASONS.map((x) => <button key={x} onClick={() => save((db) => setTray(db, [t.id], "Not served", actor, { reason: x }), `${t.room} ${tr("not served")}`)}>{tr("Not served")} · {tr(x)}</button>)}</div>
                    </div>
                  ) : <div className="ct-tc-acts">{actions(t, block)}</div>}
                </article>
              )
            })}
          </div>
        ) : <div className="forms-table-wrap"><table className="hs-table">
          <thead><tr><th>{tr("Room")}</th><th>{tr("Diet")}</th><th>{tr("Items")}</th><th>{tr("Status")}</th><th /></tr></thead>
          <tbody>
            {trays.map((t) => {
              const p = cat.patients.find((x) => x.id === t.patientId)
              const block = ["Planned", "Assembled"].includes(t.status) ? trayBlocker(cat, forms.records, t) : ""
              return (
                <tr key={t.id}>
                  <td><strong>{t.room}</strong><small>{p?.mrn}{p?.isolation ? ` · ${tr("Isolation")}` : ""}{p?.allergies.length ? ` · ${tr("Allergy")}: ${p.allergies.join(", ")}` : ""}</small></td>
                  <td>{dietOf(t.dietId)?.name}{t.flag && <small className="eng-flag">{tr(t.flag)}</small>}</td>
                  <td><small>{t.items.map((i) => recipeOf(i)?.name).join(", ") || "—"}</small>{menuDayFor(cat, t.date, t.meal) && t.items.length > 0 && <small className="ct-from">{selectionOf(cat, t.date, t.meal, t.patientId)?.status === "Selected" ? tr("patient's choice") : tr("diet default")}</small>}{t.feedback && <small>{tr("Feedback")}: {tr("temperature")} {tr(t.feedback.temp)} · {tr("taste")} {tr(t.feedback.taste)} · {tr("quantity")} {tr(t.feedback.qty)}</small>}</td>
                  <td><b className={`m-pill ${["Not served", "Cancelled"].includes(t.status) ? "bad" : t.status === "Not eligible" ? "" : ["Delivered", "Collected", "Verified"].includes(t.status) ? "ok" : "warn"}`}>{tr(t.status)}</b>{t.reason && <small>{t.reason}</small>}{block && <small className="eng-flag">{block}</small>}</td>
                  <td className="ct-inline">{actions(t, block)}</td>
                </tr>
              )
            })}
          </tbody>
        </table></div>}
      </article>
      {ret && (() => {
        const t = cat.trays.find((x) => x.id === ret.tray)!
        return (
          <Panel title={`${tr("Returned portions")} · ${t.room}`} eyebrow={`${tr(t.meal)} · ${tr("for waste per dish")}`} onClose={() => setRet(null)}>
            {t.items.map((id) => <label key={id} className="hs-field">{recipeOf(id)?.name}<span className="forms-filter">{([[0, "None"], [0.5, "Half"], [1, "All"]] as [number, string][]).map(([v, l]) => <button key={l} className={ret.values[id] === v ? "active" : ""} onClick={() => setRet({ ...ret, values: { ...ret.values, [id]: v } })}>{tr(l)}</button>)}</span></label>)}
            <footer className="eng-actions"><button onClick={() => setRet(null)}>{tr("Cancel")}</button><button className="ops-primary" onClick={() => { save((db) => recordReturned(db, t.id, ret.values, actor), `${t.room} · ${tr("returned portions saved")}`); setRet(null) }}>{tr("Save")}</button></footer>
          </Panel>
        )
      })()}
      {fb && (() => {
        const t = cat.trays.find((x) => x.id === fb.tray)!
        const q = (k: "temp" | "taste" | "qty", label: string) => <label className="hs-field">{tr(label)}<span className="forms-filter">{(["Good", "OK", "Poor"] as Rating[]).map((v) => <button key={v} className={fb[k] === v ? "active" : ""} onClick={() => setFb({ ...fb, [k]: v })}>{tr(v)}</button>)}</span></label>
        return (
          <Panel title={`${tr("Patient feedback")} · ${t.room}`} eyebrow={`${tr(t.meal)} · ${tr("optional, 3 questions")}`} onClose={() => setFb(null)}>
            {q("temp", "Food temperature")}{q("taste", "Taste")}{q("qty", "Quantity")}
            <footer className="eng-actions"><button onClick={() => setFb(null)}>{tr("Cancel")}</button><button className="ops-primary" onClick={() => { save((db) => ({ ...db, trays: db.trays.map((x) => (x.id === t.id ? { ...x, feedback: { temp: fb.temp, taste: fb.taste, qty: fb.qty, by: ctx.person, at: new Date().toISOString(), channel: "Food Server" } } : x)) }), `${t.room} · ${tr("feedback saved")}`); setFb(null) }}>{tr("Save feedback")}</button></footer>
          </Panel>
        )
      })()}
      {scan && (() => {
        const t = cat.trays.find((x) => x.id === scan.tray)!
        const p = cat.patients.find((x) => x.id === t.patientId)!
        const menu = op.sessions.find((x) => x.meal === meal)?.menu || []
        return (
          <Panel title={`${tr("Tray line")} · ${t.room}`} eyebrow={`${p.label} · ${p.mrn} · ${dietOf(p.dietId)?.name}${p.allergies.length ? ` · ${tr("Allergy")}: ${p.allergies.join(", ")}` : ""}`} onClose={() => setScan(null)}>
            <label className="hs-field">{tr("Patient label (scan the MRN)")}<input value={scan.label} placeholder={p.mrn} onChange={(e) => setScan({ ...scan, label: e.target.value, error: "" })} /></label>
            <p className="ops-muted">{tr("Scan each dish label placed on the tray.")}</p>
            <div className="ct-checkline">{menu.map((id) => <label key={id}><input type="checkbox" checked={scan.items.includes(id)} onChange={(e) => setScan({ ...scan, error: "", items: e.target.checked ? [...scan.items, id] : scan.items.filter((x) => x !== id) })} /> {recipeOf(id)?.name}{recipeOf(id)?.allergens.length ? ` (${recipeOf(id)!.allergens.join(", ")})` : ""}</label>)}</div>
            {scan.error && <div className="form-error"><Icon name="alert" size={16} /> {scan.error}</div>}
            <footer className="eng-actions"><button onClick={() => setScan(null)}>{tr("Cancel")}</button><button className="ops-primary" onClick={() => {
              let error = ""
              updateCatering((db) => { const [out, err] = scanAssemble(db, t.id, scan.label, scan.items, actor); error = err; return out })
              if (error) return setScan({ ...scan, error })
              ctx.onToast(`${t.room} ${tr("assembled")}`)
              setScan(null)
            }}>{tr("Confirm scan · assemble")}</button></footer>
          </Panel>
        )
      })()}
    </div>
  )
}

/* ───────────── Patients & Diets ───────────── */
/** Food Server's home: the bedside menu round. */
export function MenuRoundView(ctx: Ctx) {
  return <div className="hs-dash"><SelectionWorklist ctx={ctx} legacy={(meal) => <SelectiveMenu ctx={ctx} meal={meal} />} /></div>
}
export function PatientsView(ctx: Ctx) {
  const [tab, setTab] = useState<"orders" | "menu" | "manual">(ctx.role === FOOD_SERVER ? "menu" : "orders")
  return (
    <div className="hs-dash">
      <Tabs value={tab} onChange={setTab} items={[["orders", "Diet orders"], ["menu", "Selective menu"], ["manual", "Diet manual"]]} />
      <p className="ops-muted">{tr("Synthetic patients only — no HIS integration. Diet changes are made by clinical roles; kitchen roles can't edit diets.")} <Pending /></p>
      {tab === "orders" ? <DietOrders ctx={ctx} /> : tab === "menu" ? <SelectionWorklist ctx={ctx} legacy={(meal) => <SelectiveMenu ctx={ctx} meal={meal} />} /> : <DietManual />}
    </div>
  )
}
function DietOrders({ ctx }: { ctx: Ctx }) {
  const cat = useCatering()
  const [ward, setWard] = useState("All")
  const [openId, setOpenId] = useState<string | null>(null)
  const editor = can(ctx, DIET_EDITORS)
  const list = cat.patients.filter((p) => ward === "All" || p.ward === ward).sort((a, b) => a.room.localeCompare(b.room))
  const open = cat.patients.find((p) => p.id === openId)
  const [admit, setAdmit] = useState(false)
  return (
    <article className="ops-panel">
      <div className="forms-filter">{["All", ...WARDS].map((w) => <button key={w} className={ward === w ? "active" : ""} onClick={() => setWard(w)}>{w === "All" ? tr("All wards") : w}</button>)}{(editor || can(ctx, WARD_FLAGGERS)) && <button className="ct-admit" onClick={() => setAdmit(true)}><Icon name="plus" size={13} /> {tr("Admit a patient")}</button>}</div>
      {admit && <AdmitPanel ctx={ctx} onClose={() => setAdmit(false)} />}
      {ctx.mobile ? (
        <div className="ct-traycards">
          {list.map((p) => (
            <button key={p.id} className="ct-traycard ct-ptcard" onClick={() => setOpenId(p.id)}>
              <header><strong>{p.room}</strong><span>{tr(p.status)}</span></header>
              <div className="ct-tc-diet">{dietOf(p.dietId)?.name}{p.npo && <b className="m-pill bad">NPO</b>}{p.isolation && <b className="m-pill warn">{tr("ISO")}</b>}{p.allergies.map((a) => <b key={a} className="m-pill bad">{tr(a)}</b>)}</div>
              <small>{p.label} · {p.mrn}</small>
            </button>
          ))}
        </div>
      ) : <div className="forms-table-wrap"><table className="hs-table">
        <thead><tr><th>{tr("Patient")}</th><th>{tr("Ward / room")}</th><th>{tr("Authorized diet")}</th><th>{tr("Allergies")}</th><th>{tr("Flags")}</th><th>{tr("Status")}</th></tr></thead>
        <tbody>
          {list.map((p) => (
            <tr className="clickable" key={p.id} onClick={() => setOpenId(p.id)}>
              <td><strong>{p.label}</strong><small>{p.mrn}</small></td>
              <td>{p.ward}<small>{p.room}</small></td>
              <td>{dietOf(p.dietId)?.name}</td>
              <td>{p.allergies.join(", ") || "—"}</td>
              <td>{p.npo && <b className="m-pill bad">NPO</b>} {p.isolation && <b className="m-pill warn">{tr("Isolation")}</b>}</td>
              <td>{tr(p.status)}</td>
            </tr>
          ))}
        </tbody>
      </table></div>}
      {open && <PatientPanel ctx={ctx} p={open} editor={editor} onClose={() => setOpenId(null)} />}
    </article>
  )
}
function PatientPanel({ ctx, p, editor, onClose }: { ctx: Ctx; p: Patient; editor: boolean; onClose: () => void }) {
  const flagger = can(ctx, WARD_FLAGGERS)
  const run = (type: "patient.discharged" | "patient.iso_flagged", payload: Parameters<typeof emit>[1]) => {
    const r = emit(type, payload as never, actorOf(ctx), { type: "patient", id: p.id, ref: p.mrn })
    ctx.onToast(r.error || r.effects.join(" · "))
    if (!r.error) onClose()
  }
  const [diet, setDiet] = useState(p.dietId)
  const [npo, setNpo] = useState(p.npo)
  const [iso, setIso] = useState(p.isolation)
  const [allergies, setAllergies] = useState(p.allergies)
  const [companion, setCompanion] = useState(Boolean(p.companion))
  function save() {
    let effects: string[] = []
    updateCatering((db) => {
      const [out, fx] = changeDiet(db, p.id, { dietId: diet, npo, isolation: iso, allergies }, actorOf(ctx))
      effects = fx
      return companion === Boolean(p.companion) ? out : { ...out, patients: out.patients.map((x) => (x.id === p.id ? { ...x, companion, history: [...x.history, { at: new Date().toISOString(), by: `${ctx.person} (${ctx.role})`, change: companion ? "companion meal ordered" : "companion meal stopped" }] } : x)) }
    })
    ctx.onToast(effects.length ? `${tr("Diet order saved")} · ${tr("demand and trays updated")}: ${effects.join(" · ")}` : tr("Diet order saved"))
    onClose()
  }
  return (
    <Panel title={p.label} eyebrow={`${p.mrn} · ${p.ward} · ${p.room}`} onClose={onClose}>
      <div className="eng-form">
        <label className="hs-field">{tr("Authorized diet")}<Select value={diet} disabled={!editor} onChange={(e) => setDiet(e.target.value)}>{DIETS.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></label>
        <label className="hs-field">{tr("Allergies")}
          <span className="ct-checkline">{ALLERGENS.map((a) => <label key={a}><input type="checkbox" disabled={!editor} checked={allergies.includes(a)} onChange={(e) => setAllergies(e.target.checked ? [...allergies, a] : allergies.filter((x) => x !== a))} /> {a}</label>)}</span>
        </label>
        <label className="reg-toggle"><input type="checkbox" disabled={!editor} checked={npo} onChange={(e) => setNpo(e.target.checked)} /> {tr("NPO / fasting — no oral tray")}</label>
        <label className="reg-toggle"><input type="checkbox" disabled={!editor} checked={iso} onChange={(e) => setIso(e.target.checked)} /> {tr("Isolation")}</label>
        <label className="reg-toggle"><input type="checkbox" disabled={!editor} checked={companion} onChange={(e) => setCompanion(e.target.checked)} /> {tr("Companion meal (separate selection)")}</label>
      </div>
      <FormulaOrderBox ctx={ctx} p={p} />
      {foodConfig().patientQr && p.status === "Admitted" && <p className="ct-note"><Icon name="link" size={13} /> {tr("Bed QR link")}: <a href={patientLink(p)} target="_blank" rel="noreferrer">{p.room} · {tr("open the patient menu page")}</a></p>}
      {p.history.length > 0 && <ol className="eng-steps">{p.history.map((h, i) => <li key={i}><strong>{h.change}</strong><small>{h.by} · {when(h.at)}</small></li>)}</ol>}
      <footer className="eng-actions">
        {flagger && p.status === "Admitted" && !editor && <button onClick={() => { updateCatering((db) => changeDiet(db, p.id, { npo: !p.npo }, actorOf(ctx))[0]); ctx.onToast(p.npo ? tr("NPO lifted") : tr("NPO flagged · no oral tray")); onClose() }}>{p.npo ? tr("Lift NPO") : tr("Flag NPO")}</button>}
        {flagger && p.status === "Admitted" && <button onClick={() => run("patient.iso_flagged", { patientId: p.id, isolation: !p.isolation })}>{p.isolation ? tr("Lift isolation") : tr("Flag isolation (ISO)")}</button>}
        {flagger && <TransferBox ctx={ctx} p={p} onDone={onClose} />}
        {flagger && p.status === "Admitted" && <button className="hx-danger" onClick={() => run("patient.discharged", { patientId: p.id })}>{tr("Discharge")}</button>}
        {editor ? <button className="ops-primary" onClick={save}>{tr("Save diet order")}</button> : !flagger && <span className="ops-muted">{tr("Only the Clinical Dietitian changes a diet order; the Ward Nurse flags NPO, isolation and discharge")}</span>}
      </footer>
    </Panel>
  )
}
/** Bedside round without approved menu options: record the reason a menu was not collected. */
function SelectiveMenu({ ctx, meal }: { ctx: Ctx; meal: Meal }) {
  const cat = useCatering()
  const date = todayIso()
  const [ward, setWard] = useState(WARDS[1])
  const editor = can(ctx, R.menu)
  const session = { meal, menu: CYCLE[cycleDay(date)][meal], demand: [], final: false }
  const patients = cat.patients.filter((p) => p.ward === ward)
  const sel = (p: Patient) => cat.selections.find((s) => s.date === date && s.meal === meal && s.patientId === p.id)
  const upsert = (p: Patient, patch: Partial<Selection>) => updateCatering((db) => {
    const cur = db.selections.find((s) => s.date === date && s.meal === meal && s.patientId === p.id)
    const base: Selection = cur || { id: crypto.randomUUID(), date, meal, patientId: p.id, status: "Pending", items: [] }
    const nextSel = { ...base, ...patch, by: ctx.person, at: new Date().toISOString() }
    return { ...db, selections: cur ? db.selections.map((s) => (s.id === cur.id ? nextSel : s)) : [...db.selections, nextSel] }
  })
  const exceptions = patients.map((p) => ({ p, s: sel(p) })).filter(({ p, s }) => s?.status === "Declined" || s?.status === "Not distributed" || p.npo || p.status !== "Admitted")
  function fileSmr() {
    const rows = exceptions.filter(({ s, p }) => s?.status === "Not distributed" || p.npo)
    if (!rows.length) return ctx.onToast(tr("No exceptions to file"))
    const values: Record<string, string> = {}
    rows.forEach(({ p, s }, r) => Object.entries({ patient: p.label, file: p.mrn, reason: p.npo ? "NPO" : s?.reason || "Others", notes: s?.notes || "" }).forEach(([k, v]) => (values[`0:${r}:${k}`] = v)))
    const rec = fileFormRecord("selective-menu", { hospital: FACILITY, ward, date }, values, { 0: rows.map(({ p }) => p.room) }, actorOf(ctx))
    ctx.onToast(`F&N-SMR ${rec.ref} ${tr("filed")}`)
  }
  return (
    <article className="ops-panel">
      <div className="eng-head">
        <div className="forms-filter">{WARDS.map((w) => <button key={w} className={ward === w ? "active" : ""} onClick={() => setWard(w)}>{w}</button>)}</div>
        {editor && <button onClick={fileSmr}>{tr("File exceptions on F&N-SMR")}</button>}
      </div>
      <div className="forms-table-wrap"><table className="hs-table m-cardtable">
        <thead><tr><th>{tr("Patient")}</th><th>{tr("Diet")}</th><th>{tr("Choices allowed for the diet")}</th><th>{tr("Status")}</th></tr></thead>
        <tbody>
          {patients.map((p) => {
            const s = sel(p)
            const eligible = p.status === "Admitted" && !p.npo
            const options = trayItems({ ...cat, selections: [] }, p, session, date)
            const status = !eligible ? "Not eligible" : s?.status || "Pending"
            return (
              <tr key={p.id}>
                <td className="m-ct-head"><strong>{p.room}</strong><small>{p.mrn}</small></td>
                <td data-label={tr("Diet")}>{dietOf(p.dietId)?.name}</td>
                <td data-label={tr("Choices")}>
                  {eligible ? (
                    <span className="ct-checkline">{options.map((id) => <label key={id}><input type="checkbox" disabled={!editor} checked={s?.status === "Selected" && s.items.includes(id)} onChange={(e) => upsert(p, { status: "Selected", items: e.target.checked ? [...(s?.status === "Selected" ? s.items : []), id] : (s?.items || []).filter((x) => x !== id), reason: undefined })} /> {recipeOf(id)?.name}</label>)}</span>
                  ) : <small>{p.npo ? tr("NPO — excluded, not a missed service") : tr("Discharged — excluded")}</small>}
                </td>
                <td>
                  <b className={`m-pill ${status === "Selected" ? "ok" : status === "Pending" ? "warn" : status === "Not eligible" ? "" : "bad"}`}>{tr(status)}</b>
                  {s?.reason && <small>{s.reason}{s.reviewedBy ? ` · ${tr("reviewed by")} ${s.reviewedBy}` : ""}</small>}
                  {editor && eligible && (
                    <span className="ct-inline">
                      <button onClick={() => upsert(p, { status: "Declined", items: [], reason: "Declined by patient" })}>{tr("Declined")}</button>
                      <Select value="" onChange={(e) => e.target.value && upsert(p, { status: "Not distributed", items: [], reason: e.target.value })} aria-label={tr("Not distributed")}><option value="">{tr("Not distributed…")}</option>{SMR_REASONS.map((r) => <option key={r}>{r}</option>)}</Select>
                    </span>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table></div>
      {exceptions.length > 0 && (
        <>
          <h3>{tr("Exceptions for supervisor review")}</h3>
          <ol className="eng-steps">
            {exceptions.map(({ p, s }) => (
              <li key={p.id} className={s?.reviewedBy ? "ok" : "warn"}>
                <strong>{p.room} · {p.npo ? "NPO" : p.status !== "Admitted" ? tr(p.status) : `${tr(s!.status)} · ${s!.reason}`}</strong>
                <small>{s?.by ? `${s.by} · ${when(s.at!)}` : tr("Automatic")}{s?.reviewedBy ? ` · ${tr("reviewed by")} ${s.reviewedBy}` : ""}</small>
                {s && !s.reviewedBy && ctx.role === "Nutrition Supervisor" && <span className="ct-inline"><button onClick={() => upsert(p, { reviewedBy: ctx.person })}>{tr("Mark reviewed")}</button></span>}
              </li>
            ))}
          </ol>
        </>
      )}
    </article>
  )
}
function DietManual() {
  return (
    <article className="ops-panel">
      <p className="ops-muted">{tr("The 19 diets of the Food Evaluation Form (F&N-FEF), each with its Meal Traceability (F&N-MT) row. Allows / excludes and the menu rules are samples.")} <Pending /></p>
      <div className="forms-table-wrap"><table className="hs-table">
        <thead><tr><th>{tr("Diet")}</th><th>F&N-MT</th><th>{tr("Texture")}</th><th>{tr("Allows")}</th><th>{tr("Excludes")}</th><th>{tr("Menu dishes allowed")}</th></tr></thead>
        <tbody>
          {DIETS.map((d) => (
            <tr key={d.id}>
              <td><strong>{d.name}</strong><small>{[d.lowSalt && "low salt", d.diabetic && "diabetic", d.renal && "renal", d.pediatric && "pediatric"].filter(Boolean).join(" · ")}</small></td>
              <td>{d.mtRow}</td><td>{tr(d.texture)}</td><td>{d.allows}</td><td>{d.excludes}</td>
              <td>{RECIPES.filter((r) => allowed(r, d)).length}/{RECIPES.length}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </article>
  )
}

/* ───────────── Menus & Recipes ───────────── */
export function MenusView(ctx: Ctx) {
  const [tab, setTab] = useState<"options" | "cycle">("options")
  return (
    <div className="hs-dash">
      <Tabs value={tab} onChange={setTab} items={[["options", "Menu options"], ["cycle", "Cycle menu & recipes"]]} />
      {tab === "options" ? <MenuOptionsBuilder {...ctx} /> : <CycleAndRecipes />}
    </div>
  )
}
function CycleAndRecipes() {
  const [openId, setOpenId] = useState<string | null>(null)
  const r = RECIPES.find((x) => x.id === openId)
  const today = cycleDay(todayIso())
  return (
    <div className="hs-dash">
      <p className="ops-muted"><Pending text={SAMPLE} /> {tr("Cycle length, dishes, portions and recipes are placeholders until KFMC supplies the approved cycle menu, standard recipes and allergen list.")}</p>
      <article className="ops-panel">
        <h2>{tr("Cycle menu")} · {CYCLE.length} {tr("days")} · v1</h2>
        <div className="forms-table-wrap">
          <table className="hs-table">
            <thead><tr><th>{tr("Day")}</th>{MEALS.map((m) => <th key={m}>{tr(m)}</th>)}</tr></thead>
            <tbody>
              {CYCLE.map((d, i) => (
                <tr key={i} className={i === today ? "ct-today" : ""}>
                  <td><strong>{tr("Day")} {i + 1}</strong>{i === today && <small>{tr("Today")}</small>}</td>
                  {MEALS.map((m) => <td key={m}><span className="ct-chips">{d[m].map((id) => <button key={id} onClick={() => setOpenId(id)}>{recipeOf(id)?.name}</button>)}</span></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>
      <article className="ops-panel">
        <h2>{tr("Standard recipes")}</h2>
        <div className="ct-recipes">
          {RECIPES.map((x) => (
            <button key={x.id} className="ct-card" onClick={() => setOpenId(x.id)}>
              <strong>{x.name}</strong>
              <small>{tr(x.category)} · {x.portion} · v{x.version}</small>
              <span className="ct-checks">{x.checks.map((c, i) => <i key={i} className="passed">{templateById(c.formId)?.code} · {c.row}</i>)}</span>
            </button>
          ))}
        </div>
      </article>
      {r && (
        <Panel title={r.name} eyebrow={`${tr("Standard recipe")} · v${r.version} · ${tr(SAMPLE)}`} onClose={() => setOpenId(null)}>
          <KV rows={[["Category", tr(r.category)], ["Portion", r.portion], ["Texture", tr(r.texture)], ["Allergens", r.allergens.join(", ") || "—"], ["Method", r.method], ["Diets allowed", DIETS.filter((d) => allowed(r, d)).map((d) => d.name).join(", ")]]} />
          <h3>{tr("Ingredients per portion")}</h3>
          <div className="forms-table-wrap"><table className="hs-table"><tbody>{r.ingredients.map((g) => <tr key={g.item}><td>{g.item}</td><td>{g.perPortion} {g.unit}</td><td><small>{ITEM_HOME[g.item]?.location}</small></td></tr>)}</tbody></table></div>
          <h3>{tr("Required checks (batch release gate)")}</h3>
          <ol className="eng-steps">{r.checks.map((c, i) => <li key={i}><strong>{templateById(c.formId)?.code} · {c.row}</strong><small>{templateById(c.formId)?.title}</small></li>)}</ol>
        </Panel>
      )}
    </div>
  )
}

/* ───────────── Stores & Inventory ───────────── */
export function StoresView(ctx: Ctx) {
  const cat = useCatering()
  const engine = useEngine()
  const [tab, setTab] = useState<"stock" | "receive" | "moves" | "exceptions" | "reorder">(() => (sessionStorage.getItem("kfmc-stores-tab") as "receive" | "reorder" | null) || "stock")
  useEffect(() => sessionStorage.removeItem("kfmc-stores-tab"), [])
  const low = belowMinimum(cat).length
  const [loc, setLoc] = useState("All")
  const date = todayIso()
  const live = cat.stock.filter((l) => l.qty > 0 && !["Used", "Discarded", "Rejected"].includes(l.status))
  const exceptions = cat.stock.filter((l) => l.status === "Quarantined" || l.status === "Rejected" || (l.status === "Accepted" && l.qty > 0 && l.expiry < date))
  const locations = [...new Set(live.map((l) => l.location))]
  return (
    <div className="hs-dash">
      <div className="ui-kpis">
        <Metric label={tr("Usable lots")} value={live.filter((l) => usable(l, date)).length} note={tr("Accepted and in date")} icon="box" active={tab === "stock"} onClick={() => setTab("stock")} />
        <Metric label={tr("On hold / rejected")} value={exceptions.length} note={tr("Quarantined, rejected or expired")} icon="alert" active={tab === "exceptions"} onClick={() => setTab("exceptions")} />
        <Metric label={tr("Expiring in 3 days")} value={live.filter((l) => l.status === "Accepted" && l.expiry >= date && l.expiry <= new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)).length} note={tr("Issue these first (FEFO)")} icon="clock" onClick={() => setTab("stock")} />
        <Metric label={tr("Movements today")} value={cat.movements.filter((m) => m.at.slice(0, 10) === date).length} note={tr("Received, issued, held, released")} icon="activity" active={tab === "moves"} onClick={() => setTab("moves")} />
      </div>
      <Tabs value={tab} onChange={setTab} items={[["stock", "Stock"], ["receive", "Receiving"], ["reorder", "Reorder", low], ["moves", "Movements"], ["exceptions", "Exceptions", exceptions.length]]} />
      {tab === "reorder" && <ReorderView ctx={ctx} />}
      {tab === "stock" && (
        <article className="ops-panel">
          <div className="forms-filter">{["All", ...locations].map((l) => <button key={l} className={loc === l ? "active" : ""} onClick={() => setLoc(l)}>{l === "All" ? tr("All locations") : l}</button>)}</div>
          <div className="forms-table-wrap"><table className="hs-table">
            <thead><tr><th>{tr("Lot")}</th><th>{tr("Item")}</th><th>{tr("Location")}</th><th>{tr("Quantity")}</th><th>{tr("Expiry")}</th><th>{tr("Status")}</th></tr></thead>
            <tbody>
              {live.filter((l) => loc === "All" || l.location === loc).sort((a, b) => a.item.localeCompare(b.item) || a.expiry.localeCompare(b.expiry)).map((l) => (
                <tr key={l.id}>
                  <td><strong>{l.ref}</strong><small>{l.supplier}</small></td><td>{l.item}<small>{tr(l.kind)}</small></td><td>{l.location}</td><td>{+l.qty.toFixed(2)} {l.unit}</td>
                  <td className={l.expiry < date ? "eng-late" : ""}>{l.expiry}</td>
                  <td><b className={`m-pill ${l.status === "Accepted" && l.expiry >= date ? "ok" : "bad"}`}>{l.expiry < date && l.status === "Accepted" ? tr("Expired — blocked") : tr(l.status)}</b></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </article>
      )}
      {tab === "receive" && <Receiving ctx={ctx} />}
      {tab === "moves" && (
        <article className="ops-panel">
          <div className="forms-table-wrap"><table className="hs-table">
            <thead><tr><th>{tr("Time")}</th><th>{tr("Lot")}</th><th>{tr("Movement")}</th><th>{tr("Quantity")}</th><th>{tr("Note")}</th><th>{tr("By")}</th></tr></thead>
            <tbody>{cat.movements.slice(0, 200).map((m) => <tr key={m.id}><td>{when(m.at)}</td><td><strong>{m.ref}</strong><small>{m.item}</small></td><td>{tr(m.kind)}</td><td>{+m.qty.toFixed(2)}</td><td>{m.note}</td><td>{m.by}</td></tr>)}</tbody>
          </table></div>
          {!cat.movements.length && <Empty title={tr("No movements yet")} text={tr("Receiving, FEFO issues to production and quarantine decisions appear here.")} />}
        </article>
      )}
      {tab === "exceptions" && (
        <article className="ops-panel">
          <p className="ops-muted">{tr("Quarantined and expired lots can't be issued to production. A lot held by an NCR is released only after the NCR is closed.")}</p>
          <div className="forms-table-wrap"><table className="hs-table">
            <thead><tr><th>{tr("Lot")}</th><th>{tr("Item")}</th><th>{tr("Reason")}</th><th>NCR</th><th>{tr("Status")}</th><th /></tr></thead>
            <tbody>
              {exceptions.map((l) => {
                const ncr = engine.ncrs.find((n) => n.id === l.ncrId)
                const blocked = ncr && ncrOpen(ncr)
                return (
                  <tr key={l.id}>
                    <td><strong>{l.ref}</strong><small>{l.location}</small></td><td>{l.item}<small>{+l.qty.toFixed(2)} {l.unit} · {tr("expiry")} {l.expiry}</small></td><td>{l.reason || (l.expiry < date ? tr("Expired") : "—")}</td>
                    <td>{ncr ? <button className="eng-link" onClick={() => openRecord({ type: "ncr", id: ncr.id })}>{ncr.ref} · {tr(ncr.status)}</button> : "—"}</td>
                    <td><b className="m-pill bad">{l.expiry < date && l.status === "Accepted" ? tr("Expired — blocked") : tr(l.status)}</b></td>
                    <td className="ct-inline">
                      {can(ctx, R.lots) && l.status === "Quarantined" && <button disabled={Boolean(blocked) || l.expiry < date} title={blocked ? tr("Close the NCR first") : ""} onClick={() => { updateCatering((db) => decideLot(db, l.id, true, actorOf(ctx), "Released after product assessment")); ctx.onToast(`${l.ref} ${tr("released")}`) }}>{tr("Release")}</button>}
                      {can(ctx, R.lots) && l.status !== "Rejected" && <button onClick={() => { updateCatering((db) => decideLot(db, l.id, false, actorOf(ctx), "Discarded")); ctx.onToast(`${l.ref} ${tr("discarded")}`) }}>{tr("Discard")}</button>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table></div>
          {!exceptions.length && <Empty title={tr("No exceptions")} text={tr("All stock is accepted and in date.")} />}
        </article>
      )}
    </div>
  )
}
function Receiving({ ctx }: { ctx: Ctx }) {
  const cat = useCatering()
  const date = todayIso()
  const plus = (d: number) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10)
  const blank = (item = "Chicken breast"): ReceiptLine => ({ item, qty: 20, temp: "3", expiry: plus(5), prod: date, supplier: "Al-Watania Poultry" })
  const [lines, setLines] = useState<ReceiptLine[]>([blank(), { ...blank("Mixed vegetables"), supplier: "Al-Watania Farms", temp: "4" }])
  const [time, setTime] = useState(new Date().toTimeString().slice(0, 5))
  const allowedToReceive = can(ctx, R.receive)
  const set = (i: number, patch: Partial<ReceiptLine>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  function submit() {
    const rec = receiveDelivery(lines, date, time, actorOf(ctx))
    syncPlanTasks(loadForms().records)
    const bad = lines.filter((l) => (ITEM_HOME[l.item].kind !== "Dry" && Number(l.temp) > 5) || l.expiry < date).length
    ctx.onToast(`${rec ? `OPRP-RF-01 ${rec.ref} · ` : ""}${lines.length - bad} ${tr("lots accepted")}${bad ? ` · ${bad} ${tr("on hold / rejected with NCR")}` : ""}`)
    setLines([blank()])
  }
  return (
    <article className="ops-panel">
      <h2>{tr("Receive a delivery")}</h2>
      <div className="ct-expected">
        <small>{tr("Expected today")}:</small>
        {EXPECTED_DELIVERIES.map((d) => {
          const got = deliveryReceived(cat, date, d.supplier)
          return <button key={d.id} className={got ? "done" : ""} disabled={got} onClick={() => setLines(d.items.map((item) => ({ ...blank(item), supplier: d.supplier, temp: ITEM_HOME[item].kind === "Dry" ? "" : "3", qty: ITEM_HOME[item].unit === "pcs" ? 180 : 20 })))}>{got ? <Icon name="check" size={12} /> : null} {d.time} · {d.supplier}{got ? ` · ${tr("received")}` : ""}</button>
        })}
      </div>
      <p className="ops-muted">{tr("Chilled items are recorded on OPRP-RF-01. Received above 5 °C → quarantined with an NCR; expired → rejected. Dry items are booked into stock (record them on F&N-DRY-RC).")}</p>
      <div className="forms-table-wrap"><table className="hs-table ct-receive">
        <thead><tr><th>{tr("Item")}</th><th>{tr("Supplier")}</th><th>{tr("Quantity")}</th><th>{tr("Received temp")} °C</th><th>{tr("Expiry")}</th><th /></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}>
              <td><Select value={l.item} onChange={(e) => set(i, { item: e.target.value })}>{Object.keys(ITEM_HOME).map((x) => <option key={x}>{x}</option>)}</Select></td>
              <td><input value={l.supplier} onChange={(e) => set(i, { supplier: e.target.value })} /></td>
              <td><input inputMode="decimal" value={l.qty} onChange={(e) => set(i, { qty: Number(e.target.value) || 0 })} /> <small>{ITEM_HOME[l.item].unit}</small></td>
              <td>{ITEM_HOME[l.item].kind === "Dry" ? "—" : <input inputMode="decimal" className={Number(l.temp) > 5 ? "hs-invalid" : ""} value={l.temp} onChange={(e) => set(i, { temp: e.target.value })} />}</td>
              <td><input type="date" className={l.expiry < date ? "hs-invalid" : ""} value={l.expiry} onChange={(e) => set(i, { expiry: e.target.value })} /></td>
              <td><button className="eng-link" onClick={() => setLines(lines.filter((_, j) => j !== i))}>×</button></td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <footer className="eng-actions">
        <label className="ct-time">{tr("Time")} <input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
        <button onClick={() => setLines([...lines, blank("Fish fillet")])}><Icon name="plus" size={13} /> {tr("Add line")}</button>
        {allowedToReceive ? <button className="ops-primary" disabled={!lines.length} onClick={submit}>{tr("Record delivery")}</button> : <span className="ops-muted">{tr("Recorded by the Food Storekeeper")}</span>}
      </footer>
    </article>
  )
}

/* ───────────── Food Safety Monitoring Centre ───────────── */
const CENTRE: [string, string, (cat: string) => boolean][] = [
  ["ccp", "CCP", (c) => c === "CCP records"],
  ["oprp", "OPRP", (c) => c === "OPRP records"],
  ["hygiene", "Hygiene", (c) => ["Hygiene", "Cleaning", "Monitoring"].includes(c)],
  ["quality", "Food quality", (c) => ["Patient meals", "Inspection"].includes(c)],
]
export function MonitoringCentre(ctx: Ctx) {
  const [forms] = useForms()
  const engine = useEngine()
  const [tab, setTab] = useState("ccp")
  const [days, setDays] = useState(1)
  const since = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10)
  const food = forms.records.filter((r) => templateOf(r)?.dept === "food" && r.status !== "Draft" && (r.header.date || r.createdAt.slice(0, 10)) >= since)
  const verify = food.filter((r) => r.status === "In review" && ["Food Safety Specialist", "Food Safety Section"].some((x) => templateOf(r)!.chain[r.step]?.roles.includes(x)))
  const deviations = engine.ncrs.filter((n) => n.dept === "food" && (ncrOpen(n) || n.createdAt.slice(0, 10) >= since))
  const inspections = food.filter((r) => r.templateId === "ward-inspection")
  const items: [string, string, number][] = [...CENTRE.map(([k, l, f]) => [k, l, food.filter((r) => f(templateOf(r)!.category)).length] as [string, string, number]), ["inspections", "Ward inspections", inspections.length], ["deviations", "Deviations", deviations.filter(ncrOpen).length], ["verification", "Verification", verify.length]]
  const list = tab === "verification" ? verify : food.filter((r) => CENTRE.find(([k]) => k === tab)?.[2](templateOf(r)!.category))
  return (
    <div className="hs-dash">
      <div className="eng-head">
        <Tabs value={tab} onChange={setTab} items={items} />
        <Select value={String(days)} onChange={(e) => setDays(Number(e.target.value))} aria-label={tr("Period")}><option value="1">{tr("Today")}</option><option value="3">{tr("Last 3 days")}</option><option value="7">{tr("Last 7 days")}</option></Select>
      </div>
      <article className="ops-panel">
        {tab === "inspections" ? (
          <div className="forms-table-wrap"><table className="hs-table">
            <thead><tr><th>{tr("Record")}</th><th>{tr("Ward")}</th><th>{tr("Inspector")}</th><th>{tr("Findings routed")}</th><th>{tr("Status")}</th></tr></thead>
            <tbody>
              {inspections.map((r) => {
                const x = routedItems(engine, r.id)
                return (
                  <tr className="clickable" key={r.id} onClick={() => openRecord({ type: "form", id: r.id })}>
                    <td><strong>{r.ref}</strong><small>{when(r.createdAt)}</small></td>
                    <td>{r.header.ward}</td>
                    <td>{r.createdBy}</td>
                    <td>{x.total ? <><b className={`m-pill ${x.closed === x.total ? "ok" : "warn"}`}>{x.closed}/{x.total} {tr("closed")}</b><small>{[x.tasks.length && `${x.tasks.length} ${tr("tasks")}`, x.ncrs.length && `${x.ncrs.length} NCR`, x.requests.length && `${x.requests.length} ${tr("requests")}`].filter(Boolean).join(" · ")}</small></> : <small>{tr("No findings")}</small>}</td>
                    <td><b className={`m-pill ${toneOf(r.status)}`}>{tr(r.status)}</b></td>
                  </tr>
                )
              })}
            </tbody>
          </table></div>
        ) : tab === "deviations" ? (
          <div className="forms-table-wrap"><table className="hs-table">
            <thead><tr><th>NCR</th><th>{tr("Finding")}</th><th>{tr("Owner")}</th><th>{tr("Status")}</th></tr></thead>
            <tbody>{deviations.map((n) => <tr className="clickable" key={n.id} onClick={() => openRecord({ type: "ncr", id: n.id })}><td><strong>{n.ref}</strong><small className={`eng-sev ${n.severity}`}>{tr(n.severity)}</small></td><td>{n.description}<small>{n.location}</small></td><td>{n.assignee || n.ownerRole}</td><td><b className={`m-pill ${tone(n.status)}`}>{tr(n.status)}</b></td></tr>)}</tbody>
          </table></div>
        ) : (
          <div className="forms-table-wrap"><table className="hs-table">
            <thead><tr><th>{tr("Record")}</th><th>{tr("Form")}</th><th>{tr("Details")}</th><th>{tr("Readings")}</th><th>{tr("Status")}</th></tr></thead>
            <tbody>
              {list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((r) => {
                const t = templateOf(r)!
                const issues = issuesOf(t, r)
                return (
                  <tr className="clickable" key={r.id} onClick={() => openRecord({ type: "form", id: r.id })}>
                    <td><strong>{r.ref}</strong><small>{when(r.createdAt)} · {r.createdBy}</small></td>
                    <td>{t.code}<small>{t.title}</small></td>
                    <td><small>{t.header.map((h) => r.header[h.key]).filter(Boolean).join(" · ")}</small></td>
                    <td>{issues.length ? <b className="m-pill bad">{issues.length} {tr("out of limit")}</b> : <b className="m-pill ok">{tr("Within limit")}</b>}</td>
                    <td><b className={`m-pill ${toneOf(r.status)}`}>{tr(r.status)}</b><small>{r.status === "In review" ? t.chain[r.step]?.title : ""}</small></td>
                  </tr>
                )
              })}
            </tbody>
          </table></div>
        )}
        {(tab === "deviations" ? !deviations.length : tab === "inspections" ? !inspections.length : !list.length) && <Empty title={tr("Nothing in this period")} text={tr("Records appear here as they are submitted.")} />}
      </article>
      {void ctx}
    </div>
  )
}

/* ───────────── Equipment & Calibration ───────────── */
export function EquipmentRegister({ ctx }: { ctx: Ctx }) {
  const [forms] = useForms()
  const engine = useEngine()
  const cat = useCatering()
  const date = todayIso()
  const month = new Date().toLocaleDateString("en", { month: "long", year: "numeric" })
  const rooms = templateById("oprp-02")!.header[0].options || []
  const latest = (id: string, f: (r: FormRecord) => boolean = () => true) => forms.records.filter((r) => r.templateId === id && r.status !== "Draft" && f(r)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  const cal = latest("thermo-cal")
  const custody = latest("thermo-ack")
  const calT = templateById("thermo-cal")!
  return (
    <div className="hs-dash">
      {["Food Safety Specialist", "Food Safety Team", "Head Chef", "Food Safety Section", "Diet Technician", "Maintenance Technician"].includes(ctx.role) && <SensorPanel ctx={ctx} />}
      <article className="ops-panel">
        <h2>{tr("Cold rooms and freezers")}</h2>
        <div className="forms-table-wrap"><table className="hs-table">
          <thead><tr><th>{tr("Unit")}</th><th>{tr("Today's readings")} (OPRP-RF-02)</th><th>{tr("Work orders")}</th><th>{tr("Stock on hold")}</th></tr></thead>
          <tbody>
            {rooms.map((room) => {
              const rec = latest("oprp-02", (r) => r.header.unit === room && r.header.date === date)
              const issues = rec ? issuesOf(templateOf(rec)!, rec) : []
              const wos = engine.requests.filter((r) => r.location.startsWith(room) && srOpen(r))
              const held = cat.stock.filter((l) => l.location === room && l.status === "Quarantined")
              return (
                <tr className="clickable" key={room} onClick={() => rec && openRecord({ type: "form", id: rec.id })}>
                  <td><strong>{room}</strong></td>
                  <td>{rec ? <><b className={`m-pill ${issues.length ? "bad" : "ok"}`}>{issues.length ? `${issues.length} ${tr("out of limit")}` : tr("Within limit")}</b><small>{rec.ref} · {tr(rec.status)}</small></> : <small>{tr("Not recorded today")}</small>}</td>
                  <td>{wos.map((w) => <button key={w.id} className="eng-link" onClick={(e) => { e.stopPropagation(); openRecord({ type: "request", id: w.id }) }}>{w.ref} · {tr(w.status)}</button>)}{!wos.length && "—"}</td>
                  <td>{held.length ? <b className="m-pill bad">{held.length} {tr("lots")}</b> : "—"}</td>
                </tr>
              )
            })}
          </tbody>
        </table></div>
      </article>
      <article className="ops-panel">
        <h2>{tr("Thermometers · calibration and custody")}</h2>
        <div className="forms-table-wrap"><table className="hs-table">
          <thead><tr><th>{tr("Thermometer")}</th><th>{tr("Last calibration")} (ATT:06)</th><th>{tr("Result")}</th><th>{tr("Custody")} (ATT:06A)</th></tr></thead>
          <tbody>
            {calT.sections[0].rows.map((row, r) => {
              const bad = cal ? calT.sections[0].columns.some((c) => cal.values[`0:${r}:${c.key}`] && issuesOf(calT, cal).some((x) => x.r === r)) : false
              const idx = row.startsWith("Thermometer") ? templateById("thermo-ack")!.sections[0].rows.indexOf(`Thermometer ${row.match(/\d+/)?.[0]}`) : -1
              const person = idx >= 0 ? custody?.values[`0:${idx}:person`] : undefined
              return <tr key={row}><td><strong>{row}</strong></td><td>{cal ? `${cal.header.date} · ${cal.ref}` : tr("No calibration record")}</td><td>{cal ? <b className={`m-pill ${bad ? "bad" : "ok"}`}>{bad ? tr("Out of tolerance") : tr("Within tolerance")}</b> : "—"}</td><td>{person || "—"}</td></tr>
            })}
          </tbody>
        </table></div>
        <p className="ops-muted">{tr("Calibration tolerance")}: <Pending /></p>
      </article>
      <article className="ops-panel">
        <h2>{tr("Planned preventive maintenance")} · {month}</h2>
        <div className="forms-table-wrap"><table className="hs-table">
          <thead><tr><th>{tr("Area")}</th><th>{tr("Equipment")}</th><th>{tr("Planned")}</th><th>{tr("This month's record")}</th></tr></thead>
          <tbody>
            {ppmAreas.map((a) => {
              const rec = latest("ppm", (r) => r.header.area === `${a.code} · ${a.name}` && r.header.month === month)
              return <tr className="clickable" key={a.code} onClick={() => rec ? openRecord({ type: "form", id: rec.id }) : openRecord({ type: "start", id: "ppm", header: { area: `${a.code} · ${a.name}`, month } })}><td><strong>{a.code} · {a.name}</strong></td><td>{a.equipment.length}</td><td>{tr("1st week")}</td><td>{rec ? <b className={`m-pill ${rec.status === "Approved" ? "ok" : "warn"}`}>{rec.ref} · {tr(rec.status)}</b> : <b className="m-pill">{tr("Not recorded")}</b>}</td></tr>
            })}
          </tbody>
        </table></div>
      </article>
    </div>
  )
}

/* ───────────── Daily Catering Report ───────────── */
type Line = { key: string; label: string; value: string; tone: "ok" | "warn" | "bad" | ""; rows: { text: string; sub?: string; open?: () => void }[] }
export function CateringReport(ctx: Ctx) {
  const cat = useCatering()
  const engine = useEngine()
  const [forms] = useForms()
  const [date, setDate] = useState(todayIso())
  const [openKey, setOpenKey] = useState<string | null>(null)
  const op = operationFor(cat, date)
  const lines: Line[] = useMemo(() => {
    if (!op) return []
    const trays = cat.trays.filter((t) => t.opId === op.id)
    const oral = trays.filter((t) => !["Not eligible", "Cancelled"].includes(t.status))
    const served = oral.filter((t) => ["Delivered", "Collected"].includes(t.status))
    const notServed = oral.filter((t) => t.status === "Not served")
    const batches = cat.batches.filter((b) => b.opId === op.id)
    const tasks = engine.tasks.filter((t) => t.correlation === op.id)
    const openTasks = tasks.filter((t) => !taskDone(t.status))
    const missing = batches.flatMap((b) => batchChecks(forms.records, b).filter((c) => c.state === "missing").map((c) => ({ b, c })))
    const lateForms = tasks.filter((t) => t.formId && !taskDone(t.status) && isOverdue(t.due, false))
    const ncrs = engine.ncrs.filter((n) => n.dept === "food" && n.createdAt.slice(0, 10) === date)
    const waste = forms.records.find((r) => r.templateId === "food-waste" && r.header.date === date)
    const kg = waste ? Number(waste.values["0:0:total"] || 0) : 0
    const recs = forms.records.filter((r) => templateOf(r)?.dept === "food" && (r.header.date || r.createdAt.slice(0, 10)) === date)
    const sels = cat.selections.filter((x) => x.date === date && !x.companion)
    const eligibleSel = sels.filter((x) => x.status !== "Not eligible")
    const chosenSel = eligibleSel.filter((x) => x.status === "Selected")
    const defSel = eligibleSel.filter((x) => x.status === "Default")
    const notColl = sels.filter((x) => x.reason && x.status !== "Selected" && x.status !== "Not eligible")
    const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "—")
    const dishCount = new Map<string, number>()
    chosenSel.forEach((x) => x.items.forEach((id) => dishCount.set(id, (dishCount.get(id) || 0) + 1)))
    const top = [...dishCount.entries()].sort((a, b) => b[1] - a[1])
    const reasons = new Map<string, number>()
    notColl.forEach((x) => reasons.set(x.reason!, (reasons.get(x.reason!) || 0) + 1))
    const fbTrays = trays.filter((t) => t.feedback)
    const ward = (id: string) => cat.patients.find((p) => p.id === id)?.ward || ""
    const trayRow = (t: Tray) => ({ text: `${t.meal} · ${t.ward} · ${t.room} · ${dietOf(t.dietId)?.name}`, sub: `${t.status}${t.reason ? ` · ${t.reason}` : ""}`, open: () => ctx.onNavigate("Trays & Distribution") })
    return [
      { key: "meals", label: "Meals served vs planned", value: `${served.length} / ${oral.length}`, tone: served.length === oral.length && oral.length ? "ok" : "warn", rows: oral.map(trayRow) },
      { key: "notserved", label: "Not served (with reason)", value: String(notServed.length), tone: notServed.length ? "warn" : "ok", rows: notServed.map(trayRow) },
      { key: "excluded", label: "Not eligible / cancelled (not missed service)", value: String(trays.length - oral.length), tone: "", rows: trays.filter((t) => !oral.includes(t)).map(trayRow) },
      ...((): Line[] => {
        const c = costSummary(cat, date)
        const w = wasteByDish(cat, date)
        const flagged = w.filter((x) => x.flagged)
        const sar = (n: number) => `SAR ${n.toFixed(2)}`
        return [
          { key: "cost", label: "Food cost (issued ingredients)", value: c.total ? `${sar(c.total)} · ${sar(c.perPatientDay)} ${tr("per patient-day")}` : tr("No ingredients issued yet"), tone: "", rows: [...c.perMeal.filter((m) => m.cost).map((m) => ({ text: `${tr(m.meal)} · ${sar(m.cost)}`, sub: `${m.trays} ${tr("trays")} · ${sar(m.perTray)} ${tr("per tray")}` })), ...c.perDish.map((d) => ({ text: `${d.dish} · ${tr(d.meal)}`, sub: `${d.ref} · ${d.qty} ${tr("portions")} · ${sar(d.cost)} · ${sar(d.perPortion)} ${tr("per portion")}`, open: () => ctx.onNavigate("Production Board") }))] },
          { key: "dishwaste", label: "Waste per dish (returned + not served)", value: w.length ? `${flagged.length} ${tr("over")} ${foodConfig().wastePct}%` : "—", tone: flagged.length ? "bad" : "ok", rows: w.map((x) => ({ text: `${x.dish} · ${x.wastePct}%${x.flagged ? ` · ${tr("menu review")}` : ""}`, sub: `${tr("produced")} ${x.produced} · ${tr("chosen")} ${x.chosen} · ${tr("served")} ${x.served} · ${tr("returned")} ${x.returned} · ${tr("not served")} ${x.notServed}` })) },
        ]
      })(),
      ...(sels.length ? ([
        { key: "selrate", label: "Menu selection rate", value: `${chosenSel.length} / ${eligibleSel.length} · ${pct(chosenSel.length, eligibleSel.length)}`, tone: chosenSel.length / Math.max(1, eligibleSel.length) >= 0.8 ? "ok" : "warn", rows: WARDS.map((w) => { const all = eligibleSel.filter((x) => ward(x.patientId) === w); const c = all.filter((x) => x.status === "Selected").length; return { text: w, sub: `${c} / ${all.length} chosen · ${pct(c, all.length)}`, open: () => ctx.onNavigate("Patients & Diets") } }) },
        { key: "defaults", label: "Diet defaults applied", value: `${defSel.length} · ${pct(defSel.length, eligibleSel.length)}`, tone: defSel.length ? "warn" : "ok", rows: defSel.map((x) => { const p = cat.patients.find((q) => q.id === x.patientId); return { text: `${x.meal} · ${p?.ward} · ${p?.room}`, sub: `${x.reason || "—"} · ${x.items.map((id) => recipeOf(id)?.name).join(", ")}`, open: x.smrRecordId ? () => openRecord({ type: "form", id: x.smrRecordId! }) : undefined } }) },
        { key: "top", label: "Top chosen dishes", value: top[0] ? `${recipeOf(top[0][0])?.name} · ${top[0][1]}` : "—", tone: "", rows: top.map(([id, n]) => ({ text: recipeOf(id)?.name || id, sub: `${n} choices` })) },
        { key: "reasons", label: "Reasons for not collected", value: String(notColl.length), tone: notColl.length ? "warn" : "ok", rows: [...reasons.entries()].map(([r, n]) => ({ text: r, sub: `${n} patients` })) },
        { key: "feedback", label: "Patient feedback", value: fbTrays.length ? `${fbTrays.length} trays · ${tr("taste")} ${pct(fbTrays.filter((t) => t.feedback!.taste === "Good").length, fbTrays.length)} ${tr("good")}` : "—", tone: "", rows: fbTrays.map((t) => ({ text: `${t.meal} · ${t.ward} · ${t.room}`, sub: `temperature ${t.feedback!.temp} · taste ${t.feedback!.taste} · quantity ${t.feedback!.qty}` })) },
      ] as Line[]) : []),
      { key: "batches", label: "Batches released", value: `${batches.filter((b) => b.status === "Released").length} / ${batches.length}`, tone: batches.every((b) => b.status === "Released") && batches.length ? "ok" : "warn", rows: batches.map((b) => ({ text: `${b.meal} · ${b.ref} · ${recipeOf(b.recipeId)?.name}`, sub: b.status === "Released" ? `Released by ${b.releasedBy}` : releaseBlocker(forms.records, b) || b.status, open: () => ctx.onNavigate("Production Board") })) },
      { key: "missing", label: "Missing readings", value: String(missing.length + lateForms.length), tone: missing.length + lateForms.length ? "bad" : "ok", rows: [...missing.map(({ b, c }) => ({ text: `${b.meal} · ${recipeOf(b.recipeId)?.name} · ${c.code} ${c.check.row}`, sub: c.detail, open: () => ctx.onNavigate("Production Board") })), ...lateForms.map((t) => ({ text: t.title, sub: `${t.role} · ${t.ref} · overdue`, open: () => openRecord({ type: "task", id: t.id }) }))] },
      { key: "tasks", label: "Open tasks of the plan", value: `${openTasks.length} / ${tasks.length}`, tone: openTasks.length ? "warn" : "ok", rows: openTasks.map((t) => ({ text: t.title, sub: `${t.ref} · ${t.role} · ${t.status}`, open: () => openRecord({ type: "task", id: t.id }) })) },
      { key: "findings", label: "Findings (NCRs raised)", value: `${ncrs.length} · ${ncrs.filter(ncrOpen).length} open`, tone: ncrs.some(ncrOpen) ? "bad" : "ok", rows: ncrs.map((n) => ({ text: `${n.ref} · ${n.description}`, sub: `${n.severity} · ${n.status}`, open: () => openRecord({ type: "ncr", id: n.id }) })) },
      { key: "waste", label: "Food waste", value: waste ? `${kg} kg · ${served.length ? (kg / served.length).toFixed(2) : "—"} kg / meal served` : "Not recorded", tone: waste ? "" : "warn", rows: waste ? [{ text: `${waste.ref} · F&N-FW`, sub: `${kg} kg total`, open: () => openRecord({ type: "form", id: waste.id }) }] : [] },
      { key: "approvals", label: "Approval status of today's records", value: `${recs.filter((r) => r.status === "Approved").length} approved · ${recs.filter((r) => r.status === "In review").length} in review · ${recs.filter((r) => r.status === "Returned").length} returned`, tone: recs.some((r) => r.status === "Returned") ? "bad" : "", rows: recs.map((r) => ({ text: `${r.ref} · ${templateOf(r)?.code} · ${templateOf(r)?.title}`, sub: r.status, open: () => openRecord({ type: "form", id: r.id }) })) },
    ]
  }, [cat, engine, forms, date])
  useEffect(() => alertWaste(cat, date), [cat, date])
  const line = lines.find((l) => l.key === openKey)
  return (
    <div className="hs-dash">
      <div className="forms-toolbar">
        <label className="ct-time">{tr("Date")} <input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        {op && <span className="ops-muted">{op.ref} · {op.kitchen} · {op.contractor}</span>}
      </div>
      {op && (
        <article className="ops-panel ct-verify">
          {op.verified ? (
            <p><b className="m-pill ok">{tr("Verified by KFMC")}</b> {op.verified.by} · {when(op.verified.at)} · {Object.values(op.verified.counts).flat().reduce((a, b) => a + b, 0)} {tr("meals served — used for the monthly extract")}</p>
          ) : (
            <div className="eng-head">
              <div>
                <strong>{tr("Verify the day")}</strong>
                <small className="ops-muted"> · {tr("freezes the meals served")} ({Object.values(servedCounts(cat, op)).flat().reduce((a, b) => a + b, 0)}) {tr("as the verified count for the monthly extract")}</small>
                {verifyBlocker(cat, op) && <p className="ct-block"><Icon name="alert" size={14} /> {verifyBlocker(cat, op)}</p>}
              </div>
              {ctx.role === VERIFIER ? <button className="ops-primary" disabled={Boolean(verifyBlocker(cat, op))} onClick={() => { const err = verifyDay(op.id, actorOf(ctx)); ctx.onToast(err || tr("Day verified")) }}>{tr("Verify the day")}</button> : <span className="ops-muted">{tr("Verified by the KFMC Food Safety Section")}</span>}
            </div>
          )}
        </article>
      )}
      {!op ? <Empty title={tr("No operation on this date")} text={tr("The report is built from the Daily Catering Operation and its records.")} /> : (
        <article className="ops-panel">
          <div className="forms-table-wrap"><table className="hs-table ct-report">
            <tbody>
              {lines.map((l) => (
                <tr className="clickable" key={l.key} onClick={() => setOpenKey(l.key)}>
                  <td><strong>{tr(l.label)}</strong></td>
                  <td><b className={`m-pill ${l.tone}`}>{l.value}</b></td>
                  <td><span className="eng-go">{tr("Show records")} <Icon name="arrow" size={13} /></span></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </article>
      )}
      {line && (
        <Panel title={tr(line.label)} eyebrow={`${tr("Daily Catering Report")} · ${date}`} onClose={() => setOpenKey(null)}>
          {line.rows.length ? line.rows.map((r, i) => (
            <button key={i} className="eng-linkrow" onClick={() => { setOpenKey(null); r.open?.() }}>
              <span><strong>{r.text}</strong>{r.sub && <small>{r.sub}</small>}</span><Icon name="arrow" size={14} />
            </button>
          )) : <p className="ops-muted">{tr("No records.")}</p>}
        </Panel>
      )}
    </div>
  )
}

/** Which catering screens a role sees (no empty routes). */
export const cateringScreens = (role: string): string[] => foodScreens(role)
