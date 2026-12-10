/**
 * Improvement pass 2, section A:
 *  - Today: the landing screen of every catering web role — 3–6 action cards, each one action with its due time,
 *    built from the same tasks, sign-offs and records as My forms today.
 *  - My ward: the Ward Nurse's home — beds, diets and flags, today's tray per meal, and what to acknowledge.
 *  - DayTracker: the Daily Operation steps with owner, due time and status (overdue steps alert their owner).
 */
import { useEffect, useMemo, useState, type ReactNode } from "react"
import Icon, { type IconName } from "./Icon"
import { useForms } from "./FormsModule"
import { foodScreens } from "./food-menu"
import { alertOverdueSteps, dayTracker, type DayStep } from "./catering-forms"
import {
  EXPECTED_DELIVERIES,
  MEALS,
  WARDS,
  cutoffClosed,
  deliveryReceived,
  dietOf,
  menuDayFor,
  nurseAcknowledge,
  operationFor,
  selectionOf,
  todayIso,
  updateCatering,
  useCatering,
  type CateringDb,
  type Meal,
} from "./catering-data"
import { VERIFIER, verifyBlocker, verifyDay } from "./certification"
import { ncrOpen, taskDone, useEngine, type EngineDb, type Task } from "./engine"
import { Empty, RecordPanel, collectApprovals, nudgeRole, useOpenTarget, useScheduledTasks, type Ctx } from "./SharedViews"
import { feedsToAck, feedsFor, belowMinimum, ackFeed } from "./catering-extra"
import { t as tr } from "./i18n"
import { HighlightCard, KpiCard, StatTile, StatusBadge, Panel, RowMenu } from "./ui"
import ChartCard from "./ui/Charts"
import { issuesOf, templateOf } from "./forms-data"
import { recipeOf } from "./catering-data"

/** HH:MM, with "yesterday" / "tomorrow" when the time is not today (e.g. the breakfast cut-off the evening before). */
const hm = (d?: Date | string) => {
  if (!d) return ""
  const x = new Date(d)
  const day = Math.round((new Date(x.toDateString()).getTime() - new Date(new Date().toDateString()).getTime()) / 86400000)
  return `${day === -1 ? `${tr("yesterday")} ` : day === 1 ? `${tr("tomorrow")} ` : ""}${x.toTimeString().slice(0, 5)}`
}

/* ───────────── Day tracker ───────────── */
export function useOverdueAlerts(date: string) {
  useEffect(() => {
    alertOverdueSteps(date)
    const t = window.setInterval(() => alertOverdueSteps(date), 60000)
    return () => window.clearInterval(t)
  }, [date])
}
export function DayTracker({ ctx, cat, date }: { ctx: Ctx; cat: CateringDb; date: string }) {
  const steps = dayTracker(cat, date)
  const current = steps.findIndex((s) => s.status !== "Done")
  return (
    <article className="ops-panel ct-tracker">
      <div className="eng-head">
        <h2>{tr("Today's steps")}</h2>
        <small className="ops-muted">{tr("Owner · due time · status — an overdue step alerts its owner")}</small>
      </div>
      <ol className="ui-hstepper ui-scroll-row">
        {steps.map((s, i) => (
          <li key={s.key} className={`${s.status.toLowerCase()} ${i === current ? "current" : ""}`} title={`${tr(s.label)}${s.meal ? ` · ${tr(s.meal)}` : ""} — ${s.detail}`}>
            <div className="ui-hstep-top">
              <span className="n">{s.status === "Done" ? <Icon name="check" size={13} /> : i + 1}</span>
              <i className="bar" aria-hidden />
            </div>
            <div className="ui-hstep-title"><strong>{tr(s.label)}</strong>{s.status === "Overdue" && ctx.role !== s.owner && <span className="ui-hstep-menu"><RowMenu label={tr("Step actions")} items={[{ label: tr("Notify"), icon: "bell", onClick: () => nudgeRole(ctx, s.owner, `${tr(s.label)}${s.meal ? ` · ${tr(s.meal)}` : ""} — ${s.detail}`, { type: "operation", id: operationFor(cat, date)?.id || date }) }]} /></span>}</div>
            {s.meal && <small>{tr(s.meal)}</small>}
            <small className="owner">{tr(s.owner)}{ctx.role === s.owner ? ` · ${tr("you")}` : ""}</small>
            <em>{s.status === "Done" ? tr("Done") : `${s.status === "Overdue" ? tr("Overdue") : tr("Due")} ${hm(s.due)}`}</em>
          </li>
        ))}
      </ol>
    </article>
  )
}

/* ───────────── Today ───────────── */
type Card = { key: string; icon: IconName; title: string; detail: string; due?: Date; late?: boolean; action: string; run: () => void }
const STEP_ICON: Record<string, IconName> = { create: "calendar", demand: "people", release: "sparkles", issue: "box", cook: "grid", verify: "shield", trays: "arrow", deliver: "arrow" }

function buildCards(ctx: Ctx, cat: CateringDb, engine: EngineDb, approvals: number, openPanel: (type: "task" | "ncr", id: string) => void): Card[] {
  const role = ctx.role
  const date = todayIso()
  const menu = foodScreens(role)
  const go = (screen: string) => () => (menu.includes(screen) ? ctx.onNavigate(screen) : undefined)
  const op = operationFor(cat, date)
  const cards: Card[] = []
  const now = Date.now()
  // 1 · Daily Operation steps this role owns.
  dayTracker(cat, date).filter((s: DayStep) => s.owner === role && s.status !== "Done" && menu.includes(s.screen) && ["create", "demand", "release", "cook"].includes(s.key)).forEach((s) => {
    const title = s.key === "create" ? tr("Start today's kitchen day") : s.key === "demand" ? `${tr(s.meal!)} ${tr("demand — finalize")}` : s.key === "release" ? tr("Release today's plan") : `${tr(s.meal!)} · ${tr("cook the batches")}`
    cards.push({ key: `step-${s.key}`, icon: STEP_ICON[s.key], title, detail: s.detail, due: s.due, late: s.status === "Overdue", action: tr("Open Daily Operation"), run: go(s.screen) })
  })
  const batches = cat.batches.filter((b) => b.date === date)
  if (role === VERIFIER && op && !op.verified) {
    const block = verifyBlocker(cat, op)
    cards.push({ key: "verify-day", icon: "shield", title: tr("Verify the day"), detail: block ? tr(block) : tr("All trays are closed — confirm the served counts for the extract"), late: false, action: block ? tr("Not ready yet") : tr("Verify the day"), run: () => { if (block) return ctx.onToast(tr(block)); const err = verifyDay(op.id, { role: ctx.role, person: ctx.person }); ctx.onToast(err ? tr(err) : tr("Day verified")) } })
  }
  if (role === "Food Safety Specialist") {
    const wait = batches.filter((b) => b.status === "Awaiting Verification")
    if (wait.length) cards.push({ key: "verify", icon: "shield", title: `${wait.length} ${tr(wait.length === 1 ? "batch waiting for your verification" : "batches waiting for your verification")}`, detail: wait.slice(0, 3).map((b) => `${b.ref} · ${b.meal}`).join(" · "), due: dayTracker(cat, date).find((s) => s.key === "verify")?.due, action: tr("Open Production Board"), run: go("Production Board") })
  }
  if (role === "Food Storekeeper") {
    const issue = engine.tasks.filter((t) => t.key.startsWith("issue:") && t.role === role && !taskDone(t.status)).sort((a, b) => a.due.localeCompare(b.due))
    if (issue.length) cards.push({ key: "issue", icon: "box", title: `${issue.length} ${tr(issue.length === 1 ? "batch needs its ingredients issued" : "batches need their ingredients issued")}`, detail: [...new Set(issue.map((t) => t.title.split(" · ").pop()))].join(" · "), due: new Date(issue[0].due), action: tr("Open Production Board"), run: go("Production Board") })
    const due = EXPECTED_DELIVERIES.filter((d) => !deliveryReceived(cat, date, d.supplier))
    if (op && due.length) cards.push({ key: "recv", icon: "box", title: `${due.length} ${tr(due.length === 1 ? "delivery to receive" : "deliveries to receive")}`, detail: due.map((d) => `${d.time} ${d.supplier}`).join(" · "), due: new Date(`${date}T${due[0].time}:00`), action: tr("Open receiving"), run: () => { sessionStorage.setItem("kfmc-stores-tab", "receive"); go("Stores & Inventory")() } })
  }
  if (["Food Storekeeper", "Head Chef"].includes(role)) {
    const low = belowMinimum(cat)
    if (low.length) cards.push({ key: "low", icon: "alert", title: `${low.length} ${tr(low.length === 1 ? "item below its reorder minimum" : "items below their reorder minimum")}`, detail: low.slice(0, 3).map((l) => `${l.item} ${l.onHand}/${l.min} ${l.unit}`).join(" · "), action: tr("Open stores"), run: () => { sessionStorage.setItem("kfmc-stores-tab", "reorder"); go("Stores & Inventory")() } })
  }
  if (role === "Head Chef") {
    const ready = batches.filter((b) => b.status !== "Released" && b.status !== "Awaiting Verification" && b.issued.length)
    if (ready.length) cards.push({ key: "cookready", icon: "grid", title: `${ready.length} ${tr(ready.length === 1 ? "batch ready to cook" : "batches ready to cook")}`, detail: tr("Ingredients issued"), action: tr("Open Production Board"), run: go("Production Board") })
    const returned = (cat.menuDays || []).filter((m) => m.status === "Returned")
    if (returned.length) cards.push({ key: "menuret", icon: "menu", title: `${returned.length} ${tr("menu days returned by the Clinical Dietitian")}`, detail: returned[0].comment || "", action: tr("Open Menus & Recipes"), run: go("Menus & Recipes") })
  }
  if (role === "Clinical Dietitian") {
    const sub = (cat.menuDays || []).filter((m) => m.status === "Submitted")
    if (sub.length) cards.push({ key: "menuapp", icon: "menu", title: `${sub.length} ${tr(sub.length === 1 ? "menu day to approve" : "menu days to approve")}`, detail: sub.map((m) => `${tr("Day")} ${m.cycleDay + 1} ${tr(m.meal)}`).join(" · "), action: tr("Open Menus & Recipes"), run: go("Menus & Recipes") })
  }
  const trays = op ? cat.trays.filter((t) => t.opId === op.id && !["Not eligible", "Cancelled"].includes(t.status)) : []
  if (role === "Diet Technician" && op?.status === "Released") {
    const toAssemble = trays.filter((t) => t.status === "Planned")
    const meal = toAssemble[0]?.meal
    if (meal) cards.push({ key: "assemble", icon: "arrow", title: `${toAssemble.filter((t) => t.meal === meal).length} ${tr(meal)} ${tr("trays to assemble")}`, detail: tr("Scan each patient and dish label at the tray line"), due: dayTracker(cat, date).find((s) => s.key === "trays")?.due, action: tr("Open Trays"), run: go("Trays & Distribution") })
  }
  if (["Diet Technician", "Formula Room Technician", "Clinical Dietitian"].includes(role)) {
    const feeds = feedsFor(cat, date).filter((f) => (role === "Diet Technician" ? f.status === "Prepared" : role === "Formula Room Technician" ? f.status === "To prepare" : false))
    if (feeds.length) cards.push({ key: "feeds", icon: "clipboard", title: `${feeds.length} ${tr(role === "Diet Technician" ? "formula feeds to check" : "formula feeds to prepare and label")}`, detail: feeds.slice(0, 3).map((f) => `${f.time} ${f.room} · ${f.product}`).join(" · "), due: new Date(`${date}T${feeds[0].time}:00`), action: tr("Open formula feeds"), run: () => { sessionStorage.setItem("kfmc-trays-tab", "formula"); go("Trays & Distribution")() } })
  }
  if (role === "Nutrition Supervisor" && op) {
    const toVerify = trays.filter((t) => t.status === "Assembled")
    if (toVerify.length) cards.push({ key: "vtrays", icon: "check", title: `${toVerify.length} ${tr("trays to verify against the diet order")}`, detail: [...new Set(toVerify.map((t) => `${t.meal} · ${t.ward}`))].slice(0, 3).join(" · "), action: tr("Open Trays"), run: go("Trays & Distribution") })
    const open = MEALS.find((m) => menuDayFor(cat, date, m) && !cutoffClosed(cat, date, m))
    if (open) {
      const pts = cat.patients.filter((p) => p.status === "Admitted" && !p.npo)
      const chosen = pts.filter((p) => selectionOf(cat, date, open, p.id)?.status === "Selected").length
      const rate = pts.length ? Math.round((chosen / pts.length) * 100) : 0
      if (rate < 80) cards.push({ key: "chase", icon: "people", title: `${tr(open)} ${tr("menu round")} · ${rate}%`, detail: `${chosen}/${pts.length} ${tr("patients have chosen — target 80%")}`, action: tr("Chase the Food Server"), run: () => nudgeRole(ctx, "Food Server", `${tr("Chase the menu round")} · ${tr(open)} · ${rate}%`) })
    }
  }
  // 2 · Sign-offs, corrective actions and the next form tasks — the same data as My forms today.
  if (approvals && menu.includes("My Approvals")) cards.push({ key: "sign", icon: "inbox", title: `${approvals} ${tr(approvals === 1 ? "record waiting for your signature" : "records waiting for your signature")}`, detail: tr("Sign, return or verify"), action: tr("Open sign-offs"), run: go("My Approvals") })
  const ncrs = engine.ncrs.filter((n) => ncrOpen(n) && n.status !== "Pending Verification" && (n.assignee ? n.assignee === role : n.ownerRole === role))
  if (ncrs.length) cards.push({ key: "ncr", icon: "alert", title: `${ncrs.length} ${tr(ncrs.length === 1 ? "corrective action to close" : "corrective actions to close")}`, detail: ncrs[0].description, due: new Date(ncrs[0].due), late: new Date(ncrs[0].due).getTime() < now, action: tr("Open"), run: () => (menu.includes("Corrective Actions") ? ctx.onNavigate("Corrective Actions") : openPanel("ncr", ncrs[0].id)) })
  const grouped = /^(issue|recv|batch|trays):/
  engine.tasks
    .filter((t: Task) => t.role === role && (!t.assignee || t.assignee === ctx.person) && !taskDone(t.status) && !grouped.test(t.key) && !t.key.endsWith(":parent") && t.due.slice(0, 10) <= date)
    .sort((a, b) => a.due.localeCompare(b.due))
    .slice(0, 4)
    .forEach((t) => cards.push({ key: t.id, icon: t.formId ? "clipboard" : "tasks", title: [...new Set(t.title.replace(/^(Readiness|Receiving|Storage|Production|Ward inspection|Collection & sanitation|Daily summary|Menu distribution|Food evaluation|Tray line & dispatch) · /, "").split(" · "))].join(" · "), detail: [t.location !== "—" && !t.title.includes(t.location) ? t.location : "", t.note || ""].filter(Boolean).join(" · "), due: new Date(t.due), late: new Date(t.due).getTime() < now, action: t.formId ? tr(t.recordId ? "Open the form" : "Fill the form") : tr("Open task"), run: () => openPanel("task", t.id) }))
  const seen = new Set<string>()
  return cards
    .filter((c) => (seen.has(c.key) ? false : (seen.add(c.key), true)))
    .map((c) => ({ ...c, late: c.late ?? (c.due ? c.due.getTime() < now : false) }))
    .sort((a, b) => Number(b.late) - Number(a.late) || (a.due?.getTime() ?? Infinity) - (b.due?.getTime() ?? Infinity))
    .slice(0, 6)
}

/* ───────────── Catering overview (KFMC theme §5): KPIs, meal flow, holding temperatures, recent batches ───────────── */
function CateringOverview({ ctx, cat, records }: { ctx: Ctx; cat: CateringDb; records: { templateId: string; rev?: number; status: string; header: Record<string, string>; createdAt: string; values: Record<string, string> }[] }) {
  const date = todayIso()
  const screens = foodScreens(ctx.role)
  const go = (k: string) => (screens.includes(k) ? () => ctx.onNavigate(k) : undefined)
  const trays = cat.trays.filter((t) => t.date === date && !["Not eligible", "Cancelled"].includes(t.status))
  const sels = cat.selections.filter((x) => x.date === date && x.status !== "Not eligible")
  const chosen = sels.filter((x) => x.status === "Selected").length
  const batches = cat.batches.filter((b) => b.date === date)
  const released = batches.filter((b) => b.status === "Released").length
  const today = records.filter((r) => r.status !== "Draft" && (r.header.date || r.createdAt).startsWith(date))
  const within = (list: typeof today) => list.filter((r) => { const t = templateOf(r as never); return t ? !issuesOf(t, r as never).length : true }).length
  const ccp = today.filter((r) => /^(ccp|oprp)-/.test(r.templateId))
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 100)
  const at = (st: string[]) => trays.filter((t) => st.includes(t.status)).length
  const flow = [
    { x: "Planned", Trays: trays.length },
    { x: "Chosen", Trays: Math.min(trays.length, chosen + sels.filter((x) => x.status === "Default").length) },
    { x: "Cooked", Trays: trays.length && batches.length ? Math.round(trays.length * (released / batches.length)) : 0 },
    { x: "Dispatched", Trays: at(["Dispatched", "Delivered", "Collected"]) },
    { x: "Delivered", Trays: at(["Delivered", "Collected"]) },
  ]
  const returned = trays.filter((t) => t.status === "Not served").length
  const hold = (id: string, label: string, icon: IconName) => {
    const list = today.filter((r) => r.templateId === id)
    const ok = within(list)
    const tone = !list.length ? "mute" : ok === list.length ? "ok" : "bad"
    return <StatTile label={label} icon={icon} value={list.length ? `${ok}/${list.length}` : "—"} unit={list.length ? tr("records within limit") : undefined} status={!list.length ? "No record yet today" : ok === list.length ? "Within limit" : "Out of limit"} tone={tone} onClick={go("Monitoring Centre") || go("Forms")} />
  }
  return (
    <>
      <div className="ui-kpis">
        <KpiCard featured label="Trays planned" icon="meal" value={trays.length} hint={tr("Oral trays for today's meals")} onClick={go("Trays & Distribution")} />
        <KpiCard label="Patient choices collected" icon="people" tile="green" value={sels.length ? `${pct(chosen, sels.length)}%` : "—"} hint={sels.length ? `${chosen} / ${sels.length}` : tr("Menu round not started")} onClick={go("Patients & Diets")} />
        <KpiCard label="Batches released" icon="check" tile="gold" value={`${released}/${batches.length}`} onClick={go("Production Board")} />
        <KpiCard label="Records within limit" icon="shield" tile={within(ccp) < ccp.length ? "red" : "blue"} value={ccp.length ? `${pct(within(ccp), ccp.length)}%` : "—"} hint={`${within(ccp)} / ${ccp.length} ${tr("CCP / OPRP records today")}`} onClick={go("Monitoring Centre")} />
      </div>
      <div className="ui-grid-3">
        <ChartCard title="Meal flow" caption="Today's oral trays at each stage" onOpen={go("Trays & Distribution")}
          spec={{ kind: "funnel", series: ["Trays"], data: flow }}
          foot={<><span className={`ui-trend-chip ${returned ? "bad" : "flat"}`}>{pct(returned, trays.length || 1) === 0 && !returned ? "0%" : `${Math.round((returned / Math.max(1, trays.length)) * 100)}%`}</span><span>{tr("returned or not served")}</span></>} />
        <div className="ui-col">
          {hold("oprp-02", "Cold room", "box")}
          {hold("ccp-03", "Hot holding", "meal")}
        </div>
        <Panel title="Recent batches" action={go("Production Board") && <button type="button" className="ui-link" onClick={go("Production Board")}>{tr("View all")}</button>}>
          {batches.length ? (
            <div className="forms-table-wrap"><table className="hs-table compact">
              <thead><tr><th>{tr("Batch")}</th><th>{tr("Meal")}</th><th>{tr("Status")}</th></tr></thead>
              <tbody>{[...batches].sort((a, b) => (b.releasedAt || "").localeCompare(a.releasedAt || "")).slice(0, 5).map((b) => (
                <tr key={b.id}><td><strong>{b.ref}</strong><br /><small className="ops-muted">{recipeOf(b.recipeId)?.name || b.recipeId} · {b.qty}</small></td><td>{tr(b.meal)}</td><td><StatusBadge status={b.status} /></td></tr>
              ))}</tbody>
            </table></div>
          ) : <p className="ops-muted">{tr("No batches planned yet today. They appear once the Daily Operation is released.")}</p>}
        </Panel>
      </div>
    </>
  )
}

export function TodayView(ctx: Ctx) {
  useScheduledTasks(ctx.role, ctx.dept)
  const cat = useCatering()
  const engine = useEngine()
  const [forms] = useForms()
  const date = todayIso()
  useOverdueAlerts(date)
  const [panel, setPanel] = useState<{ type: "task" | "ncr"; id: string } | null>(null)
  useOpenTarget(["task"], (id) => setPanel({ type: "task", id }))
  useOpenTarget(["ncr"], (id) => setPanel({ type: "ncr", id }))
  const approvals = useMemo(() => collectApprovals(engine, forms.records, ctx.role, ctx.onNavigate).length, [engine, forms, ctx.role])
  const cards = buildCards(ctx, cat, engine, approvals, (type, id) => setPanel({ type, id }))
  // Managers and the food-safety roles see the overview; front-line roles keep the plain action list.
  const showOverview = ["Head Chef", "Food Safety Specialist", "Nutrition Supervisor", "Clinical Dietitian", "KFMC Head of F&N Section", "Food Safety Officer", "Food Safety Section", "Asst. Project Manager", "Contractor Project Manager"].includes(ctx.role)
  return (
    <div className="hs-dash td">
      {cards[0] && <HighlightCard chip={cards[0].late ? tr("Overdue") : tr("Next step")} chipTone={cards[0].late ? "bad" : "info"} icon={cards[0].icon} title={cards[0].title}
        lines={[...(cards[0].detail ? [{ icon: "clipboard" as IconName, text: cards[0].detail }] : []), ...(cards[0].due ? [{ icon: "clock" as IconName, text: cards[0].late ? `${tr("was due")} ${hm(cards[0].due)}` : `${tr("Due")} ${hm(cards[0].due)}` }] : [])]}
        primary={{ label: cards[0].action, onClick: cards[0].run }} />}
      {showOverview && <CateringOverview ctx={ctx} cat={cat} records={forms.records} />}
      {cards.length > 1 ? (
        <div className="td-cards">
          {cards.slice(1).map((c) => (
            <article key={c.key} className={`ops-panel td-card ${c.late ? "late" : ""}`}>
              <span className="td-icon"><Icon name={c.icon} size={18} /></span>
              <div className="td-body">
                <strong>{c.title}</strong>
                {c.detail && <small>{c.detail}</small>}
              </div>
              <div className="td-foot">
                {c.due && <em>{c.late ? `${tr("Overdue")} · ${tr("was due")} ${hm(c.due)}` : `${tr("Due")} ${hm(c.due)}`}</em>}
                <button onClick={c.run}>{c.action} <Icon name="arrow" size={13} /></button>
              </div>
            </article>
          ))}
        </div>
      ) : !cards.length ? (
        <article className="ops-panel"><Empty title={tr("All clear")} text={tr("New work appears here as soon as it is due: forms, sign-offs, batches, trays and deliveries.")} /></article>
      ) : null}
      {panel && <RecordPanel type={panel.type} id={panel.id} ctx={ctx} onClose={() => setPanel(null)} />}
    </div>
  )
}

/* ───────────── My ward (Ward Nurse) ───────────── */
const TRAY_TONE = (s?: string) => (!s ? "" : ["Delivered", "Collected", "Verified"].includes(s) ? "ok" : ["Not served", "Cancelled"].includes(s) ? "bad" : s === "Not eligible" ? "" : "warn")
export function MyWardView(ctx: Ctx) {
  const cat = useCatering()
  const date = todayIso()
  const [ward, setWard] = useState(() => sessionStorage.getItem("kfmc-my-ward") || "Ward 4A")
  const pick = (w: string) => { sessionStorage.setItem("kfmc-my-ward", w); setWard(w) }
  const op = operationFor(cat, date)
  const meals: Meal[] = op ? op.sessions.map((s) => s.meal) : MEALS
  const beds = cat.patients.filter((p) => p.ward === ward && p.status === "Admitted").sort((a, b) => a.room.localeCompare(b.room))
  const ackTrays = cat.trays.filter((t) => t.date === date && t.ward === ward && t.status === "Not served" && !t.nurseAck)
  const ackFeeds = feedsToAck(cat, date, ward)
  const actor = { role: ctx.role, person: ctx.person }
  const flags = (p: (typeof beds)[number]): ReactNode[] => [
    p.npo && <b key="npo" className="m-pill bad">NPO</b>,
    p.isolation && <b key="iso" className="m-pill warn">{tr("ISO")}</b>,
    ...p.allergies.map((a) => <b key={a} className="m-pill bad">{tr("Allergy")}: {tr(a)}</b>),
    p.companion && <b key="comp" className="m-pill">{tr("Companion")}</b>,
  ].filter(Boolean)
  return (
    <div className="hs-dash mw">
      <div className="forms-filter mw-wards">{WARDS.map((w) => <button key={w} className={ward === w ? "active" : ""} onClick={() => pick(w)}>{w}</button>)}</div>
      <article className={`ops-panel mw-ack ${ackTrays.length + ackFeeds.length ? "" : "clear"}`}>
        <h2>{tr("Trays to acknowledge")} · {ackTrays.length + ackFeeds.length}</h2>
        {!ackTrays.length && !ackFeeds.length && <small className="ops-muted">{tr("Nothing to acknowledge on this ward.")}</small>}
        {ackTrays.map((t) => (
          <div key={t.id} className="mw-row">
            <div><strong>{t.room} · {tr(t.meal)}</strong><small>{tr("Not served")} — {t.reason || "—"}</small></div>
            <button className="ops-primary" onClick={() => { updateCatering((db) => nurseAcknowledge(db, t.id, actor)); ctx.onToast(`${t.room} ${tr("acknowledged")}`) }}>{tr("Acknowledge")}</button>
          </div>
        ))}
        {ackFeeds.map((f) => (
          <div key={f.id} className="mw-row">
            <div><strong>{f.room} · {tr("Formula feed")} {f.time}</strong><small>{f.product} · {f.volumeMl} mL · {tr(f.route)}</small></div>
            <button className="ops-primary" onClick={() => { updateCatering((db) => ackFeed(db, f.id, actor)); ctx.onToast(`${f.room} · ${tr("feed received")}`) }}>{tr("Received")}</button>
          </div>
        ))}
      </article>
      <div className="mw-beds">
        {beds.map((p) => (
          <article key={p.id} className={`ops-panel mw-bed ${p.npo ? "npo" : ""}`}>
            <header>
              <strong>{p.room}</strong>
              <span>{p.label}</span>
            </header>
            <div className="mw-diet">{dietOf(p.dietId)?.name || p.dietId}</div>
            {flags(p).length > 0 && <div className="mw-flags">{flags(p)}</div>}
            <div className="mw-meals">
              {meals.map((m) => {
                const t = cat.trays.find((x) => x.date === date && x.meal === m && x.patientId === p.id && !x.companion)
                const sel = menuDayFor(cat, date, m) ? selectionOf(cat, date, m, p.id) : undefined
                return (
                  <span key={m} className={`mw-meal ${TRAY_TONE(t?.status)}`}>
                    <small>{tr(m)}</small>
                    <b>{t ? tr(t.status) : op?.status === "Released" ? "—" : tr("Not planned yet")}</b>
                    {sel && <i>{tr(sel.status === "Selected" ? "chosen" : sel.status === "Default" ? "default" : sel.status)}</i>}
                  </span>
                )
              })}
            </div>
          </article>
        ))}
        {!beds.length && <Empty title={tr("No patients on this ward")} text={tr("Admitted patients appear here with their diet order.")} />}
      </div>
    </div>
  )
}
