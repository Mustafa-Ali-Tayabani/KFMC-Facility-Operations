/**
 * Support Services Management screens (review & build brief, section 3): Command Dashboard with the
 * red list, Approvals Inbox, Compliance & Non-conformities, Contracts master, Monthly Extracts (catering
 * and Housekeeping), Contractor scorecards, read-only department views with comments, the monthly
 * management pack, the Executive Summary and the Support Services settings.
 */
import { useEffect, useMemo, useState } from "react"
import Icon from "./Icon"
import Select from "./Select"
import { FindingPenalty, PenaltyLinesPanel } from "./SSOpsViews"
import { can } from "./permissions"
import { EmptyState, KpiCard, NeedsYouNow, PendingBadge, RowMenu, SectionTitle, StatusBadge, toneOf, type Need } from "./ui"
import ChartCard from "./ui/Charts"
import { t as tr } from "./i18n"
import { Drill, type Row } from "./GlobalViews"
import { ensureNcr, loadEngine, ncrOpen, openRecord, responseDueOf, updateEngine, useEngine, type Ncr } from "./engine"
import { allTemplates, issuesOf, loadForms, templateOf, type FormRecord } from "./forms-data"
import { loadHousing, isLive, stagesFor } from "./housing-data"
import { overdueRequests, slaOf, unitBuckets } from "./housing-rules"
import { monthKpis } from "./certification"
import { load as loadOps } from "./operations-data"
import { loadCatering } from "./catering-data"
import { extractChain, extractTotals, loadExtract, certificateDoc } from "./MonthlyExtract"
import { PrintButton, type PrintDoc } from "./HousingExtras"
import { foodConfig, setFoodConfig } from "./food-config"
import { loadEvents } from "./events"
import { CONTRACT_ADMIN, DEPT_HEAD, EXEC_DIRECTOR, QUALITY_OFFICER, SS_ACCOUNTANT, SS_DIRECTOR, ZAHRAN_ACCOUNTANT, ssConfig } from "./ss-config"
import {
  HK_CHAIN, closedMonth, contractorScore, hkFigures, currentRoles, vatBaseFor, decideApproval, docAlerts, docState, execAction, execNotes, hkChecklistCompletion, hkTotals, lastDayOf, loadApprovals, loadContracts, loadHk, openRed, periodBlocker, redList, returnHk, saveContract, saveHk, signHk,
  type Contract, type HkExtract, type RedItem, type SSApproval,
} from "./ss-data"
import { RecordPanel, type Ctx } from "./SharedViews"
import { docBlockerFor, expiringDocs, loadMaster } from "./ss-master"
import { loadPenaltyLines, newestDraftMonth } from "./ss-ops"
import { adjustmentsFor } from "./ss-r4-adjust"
import { EffectiveSettings, ExtractLinesPanel } from "./ss-r4-views"
import { setSwitch } from "./ss-r4-settings"

const sar = (n: number) => `SAR ${Math.round(n).toLocaleString("en")}`
const month0 = () => new Date().toISOString().slice(0, 7)
const stamp = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
const DEPT_LABEL: Record<string, string> = { food: "Catering", housekeeping: "Housekeeping", housing: "Housing", support: "Support services" }
/** Re-render when Support Services data changes anywhere. */
function useTick() {
  const [, set] = useState(0)
  useEffect(() => {
    const f = () => set((n) => n + 1)
    ;["kfmc-ss", "kfmc-engine", "kfmc-events", "storage"].forEach((e) => window.addEventListener(e, f))
    return () => ["kfmc-ss", "kfmc-engine", "kfmc-events", "storage"].forEach((e) => window.removeEventListener(e, f))
  }, [])
}

/* ───────────── Role menus (section 2) ───────────── */
export function ssNav(role: string): { label: string; items: string[] }[] | null {
  const depts = { label: "Department views", items: ["HK Forms", "HK Operations", "Food Forms", "Food KPIs", "Housing", "Housing Requests"] }
  const reports = { label: "Reports", items: ["Management Pack", "Daily Summaries", "Daily Report"] }
  switch (role) {
    case SS_ACCOUNTANT:
      return [{ label: "Overview", items: ["Dashboard"] }, { label: "Finance", items: ["Approvals Inbox", "Extracts", "Extract", "HK Extract", "Penalties", "Payment Certificates"] }, { label: "Contracts", items: ["Contracts", "Scorecards"] }, { label: "Reports", items: ["Management Pack"] }]
    case SS_DIRECTOR:
      return [{ label: "Overview", items: ["Dashboard", "Approvals Inbox", "Compliance & NCs", "Escalations"] }, { label: "Contractors", items: ["Scorecards", "Contracts", "Extracts", "Extract", "HK Extract"] }, depts, reports, { label: "Administration", items: ["SS Settings", "Audit Log"] }]
    case EXEC_DIRECTOR:
      return [{ label: "Overview", items: ["Dashboard", "Approvals Inbox"] }, { label: "Monthly review", items: ["Extracts", "Extract", "HK Extract", "Management Pack", "Scorecards"] }]
    case QUALITY_OFFICER:
      return [{ label: "Quality", items: ["Dashboard", "Compliance & NCs"] }, { label: "Records (read only)", items: ["HK Forms", "Food Forms", "Housing"] }]
    case CONTRACT_ADMIN:
      return [{ label: "Contracts", items: ["Dashboard", "Contracts", "Scorecards", "Extracts"] }]
    case ZAHRAN_ACCOUNTANT:
      return [{ label: "Zahran contract", items: ["HK Extract"] }]
    default:
      return null
  }
}

/* ───────────── Command Dashboard (Director) ───────────── */
type Card = { dept: string; title: string; sub: string; parts: { label: string; rows: Row[] }[] }
const recordRow = (r: FormRecord): Row => ({ text: `${r.ref || "draft"} · ${templateOf(r)?.code} · ${templateOf(r)?.title}`, sub: `${r.createdBy} · ${templateOf(r)?.chain[r.step]?.title || ""}`, status: r.status, open: () => openRecord({ type: "form", id: r.id }) })
export function deptCards(): Card[] {
  const forms = loadForms().records
  const formCard = (dept: "food" | "housekeeping", title: string): Card => {
    const recs = forms.filter((r) => templateOf(r)?.dept === dept)
    const statuses = ["Draft", "In review", "Returned", "Rejected", "Approved"] as const
    return { dept, title, sub: `${recs.length} records`, parts: statuses.map((s) => ({ label: s === "In review" ? "Awaiting sign-off" : s, rows: recs.filter((r) => r.status === s).map(recordRow) })) }
  }
  const h = loadHousing()
  const b = unitBuckets(h.units)
  const unitRows = (test: (u: typeof h.units[number]) => boolean) => h.units.filter(test).map((u): Row => ({ text: `${h.groups.find((g) => g.id === u.group)?.code} · ${u.building} · ${u.unit}`, sub: `${u.use} · ${u.type}`, status: u.status }))
  return [
    formCard("housekeeping", "Housekeeping · Zahran"),
    formCard("food", "Catering · Dar Al-Moadat"),
    {
      dept: "housing", title: "Housing · all groups", sub: `${b.total} units`,
      parts: [
        { label: "Occupied", rows: unitRows((u) => isLive(u) && u.status === "Occupied") },
        { label: "Vacant", rows: unitRows((u) => isLive(u) && ["Vacant", "Ready", "Make-ready", "Vacant – pending check-out"].includes(u.status)) },
        { label: "Reserved", rows: unitRows((u) => isLive(u) && u.status === "Reserved") },
        { label: "Under maintenance", rows: unitRows((u) => isLive(u) && ["Under maintenance", "Blocked"].includes(u.status)) },
        { label: "Other use", rows: unitRows((u) => !isLive(u)) },
      ],
    },
  ]
}
const lastMonths = (n: number) => Array.from({ length: n }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (n - 1 - i)); return d.toISOString().slice(0, 7) })
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString("en-GB", { month: "short" })
type Drilled = { title: string; rows: Row[] } | null
const toneFor = (label: string) => (label === "Awaiting sign-off" ? "warn" : label === "Vacant" ? "mute" : label === "Other use" ? "mute" : toneOf(label))
/** One KPI card per department plus the red list (UI redesign §6). Each card drills into its records. */
export function DeptKpis({ onDrill }: { onDrill: (d: Drilled) => void }) {
  const cards = deptCards()
  const red = redList()
  const critical = red.filter((x) => x.critical)
  const setDrill = onDrill
  return (
    <div className="ui-kpis">
          {cards.map((c) => {
            const total = c.parts.reduce((n, p) => n + p.rows.length, 0)
            const occ = c.dept === "housing" ? c.parts.find((p) => p.label === "Occupied")?.rows.length || 0 : 0
            const live = c.dept === "housing" ? total - (c.parts.find((p) => p.label === "Other use")?.rows.length || 0) : 0
            return (
              <KpiCard key={c.dept} label={c.title} icon={c.dept === "housing" ? "building" : c.dept === "food" ? "meal" : "clipboard"}
                value={c.dept === "housing" ? (live ? Math.round((occ / live) * 100) : 0) : total} unit={c.dept === "housing" ? `% ${tr("occupied")}` : tr("records")}
                target={c.dept === "housing" ? "90% · Pending KFMC confirmation" : undefined}
                segments={c.parts.map((p) => ({ label: p.label, value: p.rows.length, tone: toneFor(p.label) }))}
                onClick={() => setDrill({ title: c.title, rows: c.parts.flatMap((p) => p.rows) })} />
            )
          })}
          <KpiCard label={tr("Red list")} icon="alert" value={red.length} unit={tr("items")} goodWhen="down" target={tr("0 critical")}
            segments={[{ label: "Critical", value: critical.length, tone: "bad" }, { label: "Other", value: red.length - critical.length, tone: "warn" }]}
            onClick={() => setDrill({ title: tr("Red list"), rows: red.map(redRow) })} />
        </div>
  )
}
/** The one contractor score every screen shows (A9): housekeeping uses the extract's score (frozen once signed), the others the live scorecard. */
export const scoreFor = (id: string, month: string): number => (id === "zahran" ? hkFigures(month).score : contractorScore(id, month).score)

/** Contractor score and extract net payable, last six months (UI redesign §5 charts). */
export function TrendCharts({ ctx }: { ctx: Ctx }) {
  const months = useMemo(() => lastMonths(6), [])
  const scores = useMemo(() => months.map((m) => ({ x: monthLabel(m), "Dar Al-Moadat": scoreFor("smeh", m), Zahran: scoreFor("zahran", m), "Pest control": scoreFor("pest", m), Maintenance: scoreFor("maint", m) })), [months])
  const extracts = useMemo(() => months.map((m) => ({ x: monthLabel(m), Catering: Math.round(extractTotals(loadExtract(m)).net), Housekeeping: Math.round(hkFigures(m).net) })), [months])
  return (
    <section className="ui-charts">
      <ChartCard title="Contractor score by month" caption="Out of 100 · from live records · housekeeping uses the extract's score" spec={{ kind: "line", data: scores, series: ["Dar Al-Moadat", "Zahran", "Pest control", "Maintenance"], domain: [0, 100] }} onOpen={() => ctx.onNavigate("Scorecards")} />
      <ChartCard title="Extract net payable by month" caption="SAR · catering and housekeeping contracts" spec={{ kind: "line", data: extracts, series: ["Catering", "Housekeeping"], unit: "SAR" }} onOpen={() => ctx.onNavigate("Extracts")} />
    </section>
  )
}
/** The Director's own waiting work: approvals by kind, critical risks, unassigned work orders. One list for the greeting, the badge and the cards. */
export function directorNeeds(role: string, onNavigate: (m: string) => void, drill: (title: string, rows: Row[]) => void = () => {}): Need[] {
  const red = redList()
  const inbox = myInbox(role)
  const critical = red.filter((x) => x.critical)
  const unassigned = red.filter((x) => x.kind === "Unassigned past response target")
  const byKind = [...new Set(inbox.map((x) => x.kind))]
  return [
    ...(critical.length ? [{ key: "crit", title: `${critical.length} ${tr(critical.length === 1 ? "critical risk" : "critical risks")}`, text: critical[0].text, tone: "bad" as const, action: tr("Review risks"), onClick: () => drill(tr("Critical risks"), critical.map(redRow)), count: critical.length, overdue: critical.length }] : []),
    ...(unassigned.length ? [{ key: "un", title: `${unassigned.length} ${tr(unassigned.length === 1 ? "work order unassigned past target" : "work orders unassigned past target")}`, text: tr("Nobody assigned yet"), tone: "bad" as const, action: tr("Assign work orders"), onClick: () => onNavigate("Service Desk"), count: unassigned.length, overdue: unassigned.length }] : []),
    ...byKind.map((k) => { const list = inbox.filter((x) => x.kind === k); return { key: `in-${k}`, title: `${list.length} × ${tr(k)}`, text: list.slice(0, 2).map((x) => x.ref).join(" · "), tone: "warn" as const, action: tr("Review"), onClick: () => onNavigate("My Work"), count: list.length } }),
  ]
}
export function CommandDashboard({ ctx }: { ctx: Ctx }) {
  useTick()
  const [drill, setDrill] = useState<{ title: string; rows: Row[] } | null>(null)
  const red = redList()
  const needs = directorNeeds(ctx.role, ctx.onNavigate, (title, rows) => setDrill({ title, rows }))
  const k = ssdFigures()
  return (
    <div className="ui-dash">
      <NeedsYouNow items={needs} />
      <div className="ui-kpis">
        <KpiCard featured label="Open work orders" icon="wrench" value={k.openWo} prev={k.openWoWeek} goodWhen="down" period="vs last week" onClick={() => ctx.onNavigate("Service Desk")} />
        <KpiCard label="Open findings" icon="alert" tile="red" value={k.openNcr} prev={k.openNcrWeek} goodWhen="down" period="vs last week" onClick={() => ctx.onNavigate("Inspections & Findings")} />
        <KpiCard label="Extracts waiting" icon="wallet" tile="blue" value={k.extractsWaiting} onClick={() => ctx.onNavigate("Extracts")} hint={tr("Catering and housekeeping extracts started but not approved, last 3 months")} />
        <KpiCard label="Contractor documents expiring" icon="report" tile="gold" value={k.docs} goodWhen="down" onClick={() => ctx.onNavigate("Documents & Expiry")} />
      </div>
      <div className="ui-grid-3">
        <ChartCard title="Contractor score by month" caption="Catering and housekeeping · out of 100 · dashed line: target 90" pending action={<span className="ui-filter-pill">{tr("Last 6 months")}</span>} onOpen={() => ctx.onNavigate("Scorecards")}
          spec={{ kind: "line", series: ["Catering", "Housekeeping", "Target"], dashed: ["Target"], domain: [0, 100], data: k.compliance }} />
        <ChartCard title="Contractor score" caption="Average of the four contracts this month · out of 100" onOpen={() => ctx.onNavigate("Scorecards")}
          spec={{ kind: "gauge", series: ["Score"], data: [{ x: "This month", Score: k.score }], domain: [0, 100], target: 90 }}
          foot={k.score !== k.scorePrev ? <><span className={`ui-trend-chip ${k.score >= k.scorePrev ? "good" : "bad"}`}>{k.score >= k.scorePrev ? "+" : "−"}{Math.abs(k.score - k.scorePrev)} {tr("pts")}</span><span>{tr("vs last month")}</span></> : undefined} />
        <ChartCard title="Occupancy by housing group" caption="Occupied staff units" onOpen={() => ctx.onNavigate("Housing")}
          spec={{ kind: "donut", series: ["Units"], centre: "occupied units", data: k.occupancy }} />
      </div>
      <section className="ui-panel">
        <header className="ui-panel-head"><h2>{tr("Red list")} <small className="ui-panel-sub">{tr("for the organisation")}</small></h2><span className="ui-panel-actions"><StatusBadge status="Critical" tone={red.length ? "bad" : "ok"} label={`${red.length} ${tr(red.length === 1 ? "item" : "items")}`} />{red.length > 5 && <button type="button" className="ui-link" onClick={() => ctx.onNavigate("Escalations")}>{tr("View all")}</button>}</span></header>
        {red.length ? <RedTable items={red.slice(0, 5)} ctx={ctx} /> : <EmptyState icon="check" text="Nothing on the red list." />}
      </section>
      {drill && <Drill title={drill.title} rows={drill.rows} onClose={() => setDrill(null)} />}
    </div>
  )
}

/** Figures for the Director dashboard (KFMC theme §5): all computed from the live records. */
function ssdFigures() {
  const e = loadEngine()
  const weekAgo = new Date(Date.now() - 7 * 86400e3).toISOString()
  const wo = e.requests
  const openWo = wo.filter((r) => r.status !== "Closed").length
  const openWoWeek = wo.filter((r) => r.createdAt < weekAgo && !(r.status === "Closed" && (r.completion?.at || "") < weekAgo)).length
  const openNcr = e.ncrs.filter(ncrOpen).length
  const openNcrWeek = e.ncrs.filter((n) => n.createdAt < weekAgo && !(n.status === "Closed" && (n.decision?.at || "") < weekAgo)).length
  const months = lastMonths(6)
  const recent = months.slice(-3)
  const extractsWaiting = recent.filter((m) => { const x = loadExtract(m); return x.status !== "Approved" && x.signatures.length > 0 }).length
    + recent.filter((m) => { const x = loadHk(m); return x.status !== "Approved" && x.signatures.length > 0 }).length
  const docs = docAlerts().length
  // Compliance: each contractor's monthly score (live records) against the target line.
  const m0 = months[5], m1 = months[4]
  const compliance = months.map((m) => ({ x: monthLabel(m), Catering: scoreFor("smeh", m), Housekeeping: scoreFor("zahran", m), Target: 90 }))
  const scoreOf = (m: string) => Math.round((scoreFor("smeh", m) + scoreFor("zahran", m) + scoreFor("pest", m) + scoreFor("maint", m)) / 4)
  const score = scoreOf(m0), scorePrev = scoreOf(m1)
  const cat = scoreFor("smeh", m0) - scoreFor("smeh", m1)
  const scoreNote = `${tr("Catering")} ${cat >= 0 ? tr("up") : tr("down")} ${Math.abs(cat)} ${tr("pts")}`
  const h = loadHousing()
  const byGroup = h.groups.map((g) => ({ x: g.code || g.id, Units: h.units.filter((u) => u.group === g.id && isLive(u) && u.status === "Occupied").length })).filter((g) => g.Units > 0).sort((a, b) => b.Units - a.Units)
  const occupancy = [...byGroup.slice(0, 4), ...(byGroup.length > 4 ? [{ x: "Other groups", Units: byGroup.slice(4).reduce((n, g) => n + g.Units, 0) }] : [])]
  // Extract flow: how many monthly extracts (both contracts) reached each step.
  // Every month has a draft extract per contract ("Prepared"); later stages count the signed steps.
  const all = months.flatMap((m) => [loadExtract(m), loadHk(m)])
  const reached = (k: number) => all.filter((x) => x.status === "Approved" || x.step >= k).length
  const funnel = [["Prepared", 0], ["Confirmed", 2], ["Verified", 3], ["Certified", 4]].map(([x, k]) => ({ x: String(x), Extracts: reached(Number(k)) })).concat([{ x: "Approved", Extracts: all.filter((x) => x.status === "Approved").length }])
  const findings = (["food", "housekeeping", "housing", "support"] as const).map((d) => ({ x: DEPT_LABEL[d], Open: e.ncrs.filter((n) => n.dept === d && ncrOpen(n)).length, Closed: e.ncrs.filter((n) => n.dept === d && !ncrOpen(n)).length }))
  return { openWo, openWoWeek, openNcr, openNcrWeek, extractsWaiting, docs, compliance, score, scorePrev, scoreNote, occupancy, funnel, findings }
}
const redRow = (x: RedItem): Row => ({ text: x.text, sub: `${DEPT_LABEL[x.dept] || x.dept} · ${x.sub}`, status: x.critical ? "Critical" : x.kind, bad: x.critical, open: x.target ? () => openRed(x) : undefined })
function RedTable({ items, ctx }: { items: RedItem[]; ctx: Ctx }) {
  return (
    <div className="forms-table-wrap"><table className="hs-table compact">
      <thead><tr><th>{tr("Severity")}</th><th>{tr("Item")}</th><th>{tr("Department")}</th><th>{tr("Age")}</th><th><span className="ui-visually-hidden">{tr("Actions")}</span></th></tr></thead>
      <tbody>
        {items.map((x) => (
          <tr key={x.key}>
            <td><StatusBadge status={x.critical ? "Critical" : "Overdue"} tone={x.critical ? "bad" : "warn"} label={tr(x.critical ? "Critical" : "Attention")} /></td>
            <td><button className="hs-link" onClick={() => openRed(x)} disabled={!x.target}>{x.text}</button><small>{tr(x.kind)} · {x.sub}</small></td>
            <td>{tr(DEPT_LABEL[x.dept] || x.dept)}</td>
            <td className="hs-nowrap">{x.ageDays ? `${x.ageDays} ${tr(x.ageDays === 1 ? "day" : "days")}` : tr("Today")}</td>
            <td><ExecBar ctx={ctx} target={{ type: x.target?.type || "operation", id: x.target?.id || x.key, ref: x.text.split(" · ")[0], dept: x.dept }} compact /></td>
          </tr>
        ))}
      </tbody>
    </table></div>
  )
}
/** Comment / ask for an explanation / escalate (executives can act on any record). */
export function ExecBar({ ctx, target, compact }: { ctx: Ctx; target: { type: string; id: string; ref: string; dept: string }; compact?: boolean }) {
  const [mode, setMode] = useState<"" | "Comment" | "Explanation requested" | "Escalated">("")
  const [text, setText] = useState("")
  const notes = execNotes(target.id)
  if (!mode)
    return (
      <span className="ss-execbar">
        {!compact && notes.length > 0 && <small>{notes.length} {tr("note(s)")}</small>}
        <RowMenu items={[{ label: "Comment", icon: "report", onClick: () => setMode("Comment") }, { label: "Ask for explanation", icon: "inbox", onClick: () => setMode("Explanation requested") }, { label: "Escalate", icon: "trend", danger: true, onClick: () => setMode("Escalated") }]} />
      </span>
    )
  return (
    <span className="ss-execbar open">
      <input autoFocus placeholder={mode === "Comment" ? tr("Comment") : mode === "Escalated" ? tr("Why escalate?") : `${tr("Question for")} ${DEPT_HEAD[target.dept] || SS_DIRECTOR}`} value={text} onChange={(e) => setText(e.target.value)} />
      <button className="ops-primary" onClick={() => { const err = execAction(target, { role: ctx.role, person: ctx.person }, mode, text); ctx.onToast(err || `${tr(mode)} · ${target.ref}${mode === "Comment" ? "" : ` → ${DEPT_HEAD[target.dept] || SS_DIRECTOR}`}`); if (!err) { setMode(""); setText("") } }}>{tr("Send")}</button>
      <button onClick={() => setMode("")}>{tr("Cancel")}</button>
    </span>
  )
}

/* ───────────── Approvals Inbox (all roles of the brief) ───────────── */
type InboxItem = { key: string; kind: string; dept: string; ref: string; title: string; detail: string; since: string; lowRisk: boolean; approval?: SSApproval; open?: () => void }
export function myInbox(role: string): InboxItem[] {
  const out: InboxItem[] = []
  loadApprovals().filter((a) => currentRoles(a).includes(role)).forEach((a) => out.push({ key: a.id, kind: a.kind, dept: a.dept, ref: a.ref, title: a.title, detail: `${a.chain[a.step].label} · ${a.detail}${a.amount ? ` · SAR ${a.amount.toLocaleString()}` : ""} · requested by ${a.createdBy} (${a.createdByRole})`, since: a.log[a.log.length - 1].at, lowRisk: a.lowRisk, approval: a }))
  const m = month0()
  const months = [m, ...Array.from({ length: 3 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i - 1); return d.toISOString().slice(0, 7) })]
  months.forEach((mm) => {
    const ex = loadExtract(mm)
    if (ex.status !== "Approved" && ex.signatures.length && extractChain[ex.step]?.roles.includes(role)) out.push({ key: `cat-${mm}`, kind: "Catering extract", dept: "food", ref: `Extract ${mm}`, title: `Catering extract ${mm} · ${sar(extractTotals(ex).net)}`, detail: extractChain[ex.step].label, since: ex.signatures[ex.signatures.length - 1]?.at || "", lowRisk: false, open: () => void 0 })
    const hk = loadHk(mm)
    if (hk.status !== "Approved" && hk.signatures.length && HK_CHAIN[hk.step]?.roles.includes(role)) out.push({ key: `hk-${mm}`, kind: "Housekeeping extract", dept: "housekeeping", ref: `HK extract ${mm}`, title: `Housekeeping extract ${mm} · ${sar(hkTotals(hk).net)}`, detail: HK_CHAIN[hk.step].label, since: hk.signatures[hk.signatures.length - 1]?.at || "", lowRisk: false })
  })
  return out.sort((a, b) => a.since.localeCompare(b.since))
}
export function SSApprovalsInbox({ ctx, embedded }: { ctx: Ctx; embedded?: boolean }) {
  useTick()
  const items = myInbox(ctx.role)
  const [picked, setPicked] = useState<string[]>([])
  const [comment, setComment] = useState<Record<string, string>>({})
  const decide = (a: SSApproval, action: "approve" | "return" | "reject") => {
    const err = decideApproval(a.id, { role: ctx.role, person: ctx.person }, action, comment[a.id] || "")
    ctx.onToast(err || `${a.ref} · ${action === "approve" ? tr("approved") : action === "return" ? tr("returned") : tr("rejected")}`)
  }
  const bulk = items.filter((x) => x.approval && x.lowRisk && picked.includes(x.key))
  if (embedded && !items.some((x) => x.approval)) return null
  return (
    <article className="ops-panel hs-flush">
      <div className="forms-toolbar">
        <strong>{embedded ? tr("Support Services approvals") : `${items.length} ${tr("waiting for my signature")}`}</strong>
        {bulk.length > 0 && <button className="ops-primary" onClick={() => { bulk.forEach((x) => decide(x.approval!, "approve")); setPicked([]) }}>{tr("Approve selected")} · {bulk.length}</button>}
        <span className="ops-muted">{tr("Bulk approve is offered only for low-risk items (HR unlocks, small penalty waivers).")}</span>
      </div>
      <div className="forms-table-wrap"><table className="hs-table">
        <thead><tr><th /><th>{tr("Item")}</th><th>{tr("Department")}</th><th>{tr("Step")}</th><th>{tr("Since")}</th><th>{tr("Decision")}</th></tr></thead>
        <tbody>
          {items.filter((x) => !embedded || x.approval).map((x) => (
            <tr key={x.key}>
              <td>{x.approval && x.lowRisk && <input type="checkbox" aria-label={`Select ${x.ref}`} checked={picked.includes(x.key)} onChange={(e) => setPicked(e.target.checked ? [...picked, x.key] : picked.filter((k) => k !== x.key))} />}</td>
              <td><strong>{x.ref} · {tr(x.kind)}</strong><small>{x.title}</small>{x.lowRisk && <b className="m-pill">{tr("Low risk")}</b>}</td>
              <td>{tr(DEPT_LABEL[x.dept] || x.dept)}</td>
              <td><small>{x.detail}</small></td>
              <td className="hs-nowrap">{x.since ? stamp(x.since) : "—"}</td>
              <td className="ss-decide">
                {x.approval ? (
                  <>
                    <input placeholder={tr("Comment (required to return or reject)")} value={comment[x.key] || ""} onChange={(e) => setComment({ ...comment, [x.key]: e.target.value })} />
                    <button className="ops-primary" onClick={() => decide(x.approval!, "approve")}>{x.approval.step === x.approval.chain.length - 1 ? tr("Approve") : tr("Recommend")}</button>
                    <button disabled={!comment[x.key]?.trim()} onClick={() => decide(x.approval!, "return")}>{tr("Return")}</button>
                    <button className="hx-danger" disabled={!comment[x.key]?.trim()} onClick={() => decide(x.approval!, "reject")}>{tr("Reject")}</button>
                  </>
                ) : <button className="ops-primary" onClick={() => ctx.onNavigate(x.kind === "Catering extract" ? "Extract" : "HK Extract")}>{tr("Open & sign")}</button>}
              </td>
            </tr>
          ))}
          {!items.length && <tr><td colSpan={6} className="ops-muted">{tr("Nothing waiting for you.")}</td></tr>}
        </tbody>
      </table></div>
    </article>
  )
}

/* ───────────── Compliance & Non-conformities (one list) ───────────── */
type NcRow = { id: string; type: string; dept: string; ref: string; text: string; owner: string; due: string; action: string; evidence: number; state: string; age: number; open: () => void }
function ncRows(): NcRow[] {
  const e = loadEngine()
  const age = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000))
  const rows: NcRow[] = e.ncrs.map((n: Ncr) => ({ id: n.id, type: "ncr", dept: n.dept, ref: n.ref, text: n.description, owner: n.ownerRole, due: n.due, action: n.correction || n.containment || "—", evidence: n.evidence.length + n.repeats.length, state: n.status === "Closed" ? `Closed · verified by ${n.decision?.by || "KFMC"}` : n.status === "Pending Verification" ? `Waiting for ${n.verifierRoles.join(" / ")}` : n.status, age: age(n.createdAt), open: () => openRecord({ type: "ncr", id: n.id }) }))
  const h = loadHousing()
  overdueRequests(h).forEach((q) => {
    const s = slaOf(h, q)!
    rows.push({ id: q.id, type: "housing", dept: "housing", ref: q.ref, text: `SLA breach · ${stagesFor(q.kind)[q.stage].label} · ${q.kind}`, owner: stagesFor(q.kind)[q.stage].roles.join(" / "), due: s.due.toISOString(), action: "—", evidence: 0, state: s.label, age: s.overdue, open: () => openRecord({ type: "housing", id: q.id }) })
  })
  return rows.sort((a, b) => Number(a.state.startsWith("Closed")) - Number(b.state.startsWith("Closed")) || b.age - a.age)
}
export function ComplianceNCView({ ctx }: { ctx: Ctx }) {
  useTick()
  const [dept, setDept] = useState("All")
  const [state, setState] = useState<"open" | "all">("open")
  const [raising, setRaising] = useState(false)
  const [f, setF] = useState({ dept: "food", location: "", description: "", severity: "Major" })
  const rows = ncRows().filter((r) => (dept === "All" || r.dept === dept) && (state === "all" || !r.state.startsWith("Closed")))
  const canRaise = can(ctx.role, "create", "ss.findings")
  return (
    <div className="ops-panel hs-flush">
      <div className="forms-toolbar">
        <div className="forms-filter">{["All", "food", "housekeeping", "housing", "support"].map((d) => <button key={d} className={dept === d ? "active" : ""} onClick={() => setDept(d)}>{d === "All" ? tr("All departments") : tr(DEPT_LABEL[d])}</button>)}</div>
        <Select value={state} onChange={(e) => setState(e.target.value as "open")} aria-label={tr("Status")}><option value="open">{tr("Open")}</option><option value="all">{tr("All")}</option></Select>
        {canRaise && <button className="ops-primary" onClick={() => setRaising(true)}>+ {tr("Raise a finding")}</button>}
      </div>
      <div className="forms-table-wrap"><table className="hs-table">
        <thead><tr><th>{tr("Non-conformity")}</th><th>{tr("Department")}</th><th>{tr("Owner")}</th><th>{tr("Due")}</th><th>{tr("Corrective action")}</th><th>{tr("Evidence")}</th><th>{tr("Verification")}</th><th>{tr("Penalty")}</th><th /></tr></thead>
        <tbody>
          {rows.slice(0, 200).map((r) => (
            <tr key={r.type + r.id}>
              <td><button className="hs-link" onClick={r.open}>{r.ref}</button><small>{r.text}</small><small>{r.age} {tr(r.age === 1 ? "day" : "days")}</small></td>
              <td>{tr(DEPT_LABEL[r.dept] || r.dept)}</td>
              <td>{r.owner}</td>
              <td className="hs-nowrap">{r.due ? stamp(r.due) : "—"}</td>
              <td><small>{r.action}</small></td>
              <td>{r.evidence}</td>
              <td><small>{r.state}</small></td>
              <td>{r.type === "ncr" && r.dept !== "housing" && (() => { const n = loadEngine().ncrs.find((x) => x.id === r.id); return n ? <FindingPenalty ctx={ctx} ncr={n} /> : null })()}</td>
              <td><ExecBar ctx={ctx} target={{ type: r.type, id: r.id, ref: r.ref, dept: r.dept }} compact /></td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={9} className="ops-muted">{tr("No non-conformities.")}</td></tr>}
        </tbody>
      </table></div>
      {raising && (
        <div className="ops-modal-backdrop" onClick={() => setRaising(false)}>
          <section className="ops-modal hs-panel" onClick={(e) => e.stopPropagation()}>
            <header><div><span className="eyebrow">{tr("Quality / Infection Control")}</span><h2>{tr("Raise a finding")}</h2></div><button onClick={() => setRaising(false)}>×</button></header>
            <label className="hs-field">{tr("Department")}<Select value={f.dept} onChange={(e) => setF({ ...f, dept: e.target.value })}>{["food", "housekeeping", "support"].map((d) => <option key={d} value={d}>{DEPT_LABEL[d]}</option>)}</Select></label>
            <label className="hs-field">{tr("Location")}<input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></label>
            <label className="hs-field">{tr("Finding")}<textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
            <label className="hs-field">{tr("Severity")}<Select value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })}>{["Critical", "Major", "Minor"].map((s) => <option key={s}>{s}</option>)}</Select></label>
            <footer className="hs-foot"><button onClick={() => setRaising(false)}>{tr("Cancel")}</button><button className="ops-primary" disabled={!f.description.trim() || !f.location.trim()} onClick={() => {
              const key = `qa:${crypto.randomUUID()}`
              updateEngine((e) => ensureNcr(e, { key, dept: f.dept as "food", source: { kind: "manual", id: key, ref: "Quality finding", label: `Finding by ${ctx.role}` }, location: f.location, category: "Quality / infection control", severity: f.severity as "Major", description: f.description, ownerRole: DEPT_HEAD[f.dept] || SS_DIRECTOR, verifierRoles: [ctx.role] }, { role: ctx.role, person: ctx.person })[1])
              ctx.onToast(tr("Finding raised · owner notified")); setRaising(false)
            }}>{tr("Raise")}</button></footer>
          </section>
        </div>
      )}
    </div>
  )
}

/* ───────────── Escalations ───────────── */
export function EscalationsView({ ctx }: { ctx: Ctx }) {
  useTick()
  const types = ["signoff.overdue", "nc.opened", "nc.overdue", "evacuation.breach", "extract.submitted", "override.requested"]
  const list = loadEvents().filter((e) => types.includes(e.type))
  return (
    <div className="hs-dash">
      <article className="ops-panel">
        <span className="eyebrow">{tr("Escalation path")}</span>
        <p className="ops-muted">{tr("Signer overdue → their supervisor → department head → Support Services Director (red list) → Executive Director when critical (food safety, infection control) or an evacuation is over 30 days.")}</p>
        <RedTable items={redList()} ctx={ctx} />
      </article>
      <article className="ops-panel">
        <span className="eyebrow">{tr("Event bus")}</span>
        <div className="forms-table-wrap"><table className="hs-table compact"><thead><tr><th>{tr("When")}</th><th>{tr("Event")}</th><th>{tr("Summary")}</th><th>{tr("Notified")}</th></tr></thead>
          <tbody>{list.slice(0, 120).map((e) => <tr key={e.id}><td className="hs-nowrap">{stamp(e.at)}</td><td><b className="m-pill">{e.type}</b></td><td>{e.summary}</td><td><small>{e.effects.join(" · ")}</small></td></tr>)}
            {!list.length && <tr><td colSpan={4} className="ops-muted">{tr("No escalations yet.")}</td></tr>}</tbody></table></div>
      </article>
    </div>
  )
}

/* ───────────── Contracts master ───────────── */
export function ContractsView({ ctx }: { ctx: Ctx }) {
  useTick()
  const [list, setList] = useState<Contract[]>(loadContracts)
  const [edit, setEdit] = useState<Contract | null>(null)
  const alerts = docAlerts()
  const editor = ssConfig().contractAdmin ? ctx.role === CONTRACT_ADMIN : ctx.role === SS_DIRECTOR
  return (
    <div className="hs-dash">
      {alerts.length > 0 && <div className="hs-alert"><Icon name="alert" size={17} /><div><strong>{alerts.length} {tr("contractor document(s) expired or expiring within 30 days")}</strong><small>{alerts.map((a) => `${a.c.contractor}: ${a.d.type} ${a.state === "Expired" ? "expired" : `in ${a.days} days`}`).join(" · ")}</small></div></div>}
      <div className="ss-contracts">
        {list.map((c) => (
          <article key={c.id} className="ops-panel">
            <span className="eyebrow">{c.contractor}</span>
            <h2>{c.name}</h2>
            <dl className="hs-dl">
              <dt>{tr("Contract no.")}</dt><dd>{c.number}</dd>
              <dt>{tr("Value")}</dt><dd>{sar(c.value)}</dd>
              <dt>{tr("Period")}</dt><dd>{c.start} → {c.end}</dd>
              <dt>{tr("Price list")}</dt><dd>{c.priceList}</dd>
              <dt>{tr("Penalty table")}</dt><dd>{c.penaltyTable}</dd>
              <dt>{tr("Monthly extract")}</dt><dd>{c.extract ? <button className="hs-link" onClick={() => ctx.onNavigate(c.extract === "catering" ? "Extract" : "HK Extract")}>{tr("Open")}</button> : tr("Not set up — Pending KFMC")}</dd>
            </dl>
            <div className="forms-table-wrap"><table className="hs-table compact"><thead><tr><th>{tr("Document")}</th><th>{tr("Number")}</th><th>{tr("Expiry")}</th></tr></thead>
              <tbody>{c.documents.map((d) => { const s = docState(d); return <tr key={d.type}><td>{tr(d.type)}</td><td>{d.number}</td><td><b className={`m-pill ${s.state === "Valid" ? "ok" : s.state === "Expiring" ? "warn" : "bad"}`}>{s.state === "Expiring" ? `${tr("Expires in")} ${s.days} ${tr("days")}` : tr(s.state)}</b><small>{d.expiry}</small></td></tr> })}</tbody></table></div>
            {editor && <button onClick={() => setEdit(structuredClone(c))}>{tr("Edit contract")}</button>}
          </article>
        ))}
      </div>
      {!editor && <p className="ops-muted">{tr("Read only —")} {ssConfig().contractAdmin ? CONTRACT_ADMIN : SS_DIRECTOR} {tr("keeps the contracts master.")}</p>}
      {edit && (
        <div className="ops-modal-backdrop" onClick={() => setEdit(null)}>
          <section className="ops-modal hs-panel" onClick={(e) => e.stopPropagation()}>
            <header><div><span className="eyebrow">{edit.contractor}</span><h2>{edit.name}</h2></div><button onClick={() => setEdit(null)}>×</button></header>
            <div className="hs-form-grid">
              <label className="hs-field">{tr("Contract no.")}<input value={edit.number} onChange={(e) => setEdit({ ...edit, number: e.target.value })} /></label>
              <label className="hs-field">{tr("Value")} (SAR)<input type="number" value={edit.value} onChange={(e) => setEdit({ ...edit, value: Number(e.target.value) || 0 })} /></label>
              <label className="hs-field">{tr("Start")}<input type="date" value={edit.start} onChange={(e) => setEdit({ ...edit, start: e.target.value })} /></label>
              <label className="hs-field">{tr("End")}<input type="date" value={edit.end} onChange={(e) => setEdit({ ...edit, end: e.target.value })} /></label>
              {edit.documents.map((d, i) => <label key={d.type} className="hs-field">{d.type} · {tr("expiry")}<input type="date" value={d.expiry} onChange={(e) => setEdit({ ...edit, documents: edit.documents.map((x, j) => (j === i ? { ...x, expiry: e.target.value } : x)) })} /></label>)}
            </div>
            <footer className="hs-foot"><button onClick={() => setEdit(null)}>{tr("Cancel")}</button><button className="ops-primary" onClick={() => { const err = saveContract(edit, { role: ctx.role, person: ctx.person }); ctx.onToast(err || tr("Contract saved")); if (!err) { setList(loadContracts()); setEdit(null) } }}>{tr("Save")}</button></footer>
          </section>
        </div>
      )}
    </div>
  )
}

/* ───────────── Extracts (all contracts), payment certificates, penalties ───────────── */
export function ExtractsHub({ ctx }: { ctx: Ctx }) {
  useTick()
  const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); return d.toISOString().slice(0, 7) })
  return (
    <div className="ops-panel hs-flush">
      <div className="forms-table-wrap"><table className="hs-table">
        <thead><tr><th>{tr("Month")}</th><th>{tr("Catering · Dar Al-Moadat")}</th><th>{tr("Housekeeping · Zahran")}</th><th>{tr("Period")}</th></tr></thead>
        <tbody>
          {months.map((m) => {
            const c = loadExtract(m)
            const h = loadHk(m)
            return (
              <tr key={m}>
                <td><strong>{m}</strong></td>
                <td><button className="hs-link" onClick={() => ctx.onNavigate("Extract")}>{c.status}</button><small>{c.status === "Approved" ? tr("Approved") : extractChain[c.step]?.label} · {sar(extractTotals(c).net)}</small></td>
                <td><button className="hs-link" onClick={() => ctx.onNavigate("HK Extract")}>{h.status}</button><small>{h.status === "Approved" ? tr("Approved") : HK_CHAIN[h.step]?.label} · {sar(hkTotals(h).net)}</small></td>
                <td><small>{periodBlocker(m) ? `${tr("Open until")} ${lastDayOf(m)}` : tr("Closed — can be submitted")}</small></td>
              </tr>
            )
          })}
        </tbody>
      </table></div>
      <p className="ops-muted hx-pad">{tr("Pest control and maintenance contracts have no monthly extract yet.")} <PendingBadge /></p>
    </div>
  )
}
export function PaymentCertificates() {
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); return d.toISOString().slice(0, 7) })
  const rows = months.flatMap((m) => [{ m, kind: "Catering", e: loadExtract(m) as { status: string }, doc: certificateDoc(loadExtract(m)), net: extractTotals(loadExtract(m)).net }, { m, kind: "Housekeeping", e: loadHk(m) as { status: string }, doc: hkCertificate(loadHk(m)), net: hkTotals(loadHk(m)).net }]).filter((x) => x.e.status === "Approved")
  return (
    <div className="ops-panel">
      <p className="ops-muted">{tr("Approved extracts with their payment certificate, ready for Finance.")}</p>
      <div className="forms-table-wrap"><table className="hs-table"><thead><tr><th>{tr("Month")}</th><th>{tr("Contract")}</th><th>{tr("Net payable")}</th><th /></tr></thead>
        <tbody>{rows.map((x) => <tr key={x.m + x.kind}><td>{x.m}</td><td>{tr(x.kind)}</td><td>{sar(x.net)}</td><td><PrintButton doc={x.doc} /></td></tr>)}
          {!rows.length && <tr><td colSpan={4} className="ops-muted">{tr("No approved extracts yet.")}</td></tr>}</tbody></table></div>
    </div>
  )
}
export function PenaltiesView({ ctx }: { ctx: Ctx }) {
  useTick()
  // Opens on the newest month with draft penalty lines (so a line just drafted is in view), else the last closed month.
  const [m, setM] = useState(() => newestDraftMonth() || closedMonth())
  const c = extractTotals(loadExtract(m))
  const h = hkFigures(m)
  const waivers = loadApprovals().filter((a) => a.kind === "Penalty waiver")
  return (
    <div className="hs-dash">
      <div className="forms-toolbar"><input type="month" value={m} onChange={(e) => setM(e.target.value)} aria-label={tr("Month")} /><span className="ops-muted">{tr("Same figures as the extract, the scorecard and the management pack for this month.")}</span></div>
      <div className="ops-metrics">
        <div className="ops-panel"><small>{tr("Catering fines shown")}</small><strong>{sar(c.pendingFines)}</strong><b>{c.applied ? tr("applied") : tr("not deducted until KFMC confirms the formulas")}</b></div>
        <div className="ops-panel"><small>{tr("Housekeeping performance deduction")}</small><strong>{sar(h.performance)}</strong><b>{tr("Scorecard")} {h.score}/100</b></div>
        <div className="ops-panel"><small>{tr("Catering penalty lines deducted")}</small><strong>{sar(c.penaltyLines)}</strong><b>{tr("Confirmed lines on the catering extract")}</b></div>
        <div className="ops-panel"><small>{tr("Housekeeping penalties")}</small><strong>{sar(h.penalties)}</strong><b>{tr("Recorded on the extract")}</b></div>
      </div>
      <article className="ops-panel">
        <h2>{tr("Penalty waivers and disputes")}</h2>
        <div className="forms-table-wrap"><table className="hs-table compact"><thead><tr><th>{tr("Ref")}</th><th>{tr("Item")}</th><th>{tr("Amount")}</th><th>{tr("Step")}</th><th>{tr("Status")}</th></tr></thead>
          <tbody>{waivers.map((a) => <tr key={a.id}><td>{a.ref}</td><td>{a.title}<small>{a.detail}</small></td><td>{sar(a.amount || 0)}</td><td>{a.status === "Pending" ? a.chain[a.step].label : "—"}</td><td><b className={`m-pill ${a.status === "Approved" ? "ok" : a.status === "Pending" ? "warn" : "bad"}`}>{tr(a.status)}</b></td></tr>)}
            {!waivers.length && <tr><td colSpan={5} className="ops-muted">{tr("No waivers requested.")}</td></tr>}</tbody></table></div>
      </article>
      <PenaltyLinesPanel ctx={ctx} month={m} />
      <SSApprovalsInbox ctx={ctx} embedded />
    </div>
  )
}

/* ───────────── Housekeeping (Zahran) extract ───────────── */
export function hkCertificate(e: HkExtract): PrintDoc {
  const t = hkTotals(e)
  const sig = (i: number) => [...e.signatures].reverse().find((x) => x.step === i && x.action === "Signed")
  return {
    no: `Housekeeping contract · Zahran · ${e.month}${e.status === "Approved" ? "" : " · DRAFT — not approved"}`,
    title: "Monthly Completion & Payment Certificate · Housekeeping",
    titleAr: "شهادة الإنجاز والاستحقاق الشهري · النظافة",
    rows: [
      ["Contract", "العقد", "Housekeeping services · Zahran Company"],
      ["Period", "الفترة", `${e.month}-01 → ${lastDayOf(e.month)}`],
      ["(a) Manpower supplied", "(أ) قيمة العمالة الموردة", sar(t.manpower)],
      ["Manpower shortage (not paid)", "نقص العمالة (غير مدفوع)", sar(t.shortage)],
      ["Performance deduction (scorecard)", "حسم الأداء (بطاقة الأداء)", `${sar(t.performance)} · score ${t.score}/100`],
      ["Penalties", "الغرامات", sar(t.penalties)],
      ["(b) Total deductions", "(ب) إجمالي الحسومات", sar(t.fines)],
      ...adjustmentsFor("housekeeping", e.month).map((a): [string, string, string] => [`Adjustment ${a.ref} · ${a.reason}`, "بند تسوية", `${a.amount > 0 ? "+" : "−"}${sar(Math.abs(a.amount))}`]),
      ...(t.adjustments ? [["Due after deductions and adjustments", "المستحق بعد الحسومات والتسويات", sar(t.due)] as [string, string, string]] : []),
      ["VAT 15%", "ضريبة القيمة المضافة", sar(t.vat)],
      ["Net payable", "صافي المستحق", sar(t.net)],
    ],
    signs: HK_CHAIN.map((s, i) => ({ en: s.label, ar: "", name: sig(i)?.name, date: sig(i) ? new Date(sig(i)!.at).toLocaleDateString("en-GB") : undefined })),
  }
}
export function HkExtractView({ ctx }: { ctx: Ctx }) {
  useTick()
  const [month, setMonth] = useState(closedMonth)
  const [e, setE] = useState<HkExtract>(() => loadHk(month))
  const [comment, setComment] = useState("")
  useEffect(() => setE(loadHk(month)), [month])
  const actor = { role: ctx.role, person: ctx.person }
  const t = hkTotals(e)
  const cc = hkChecklistCompletion(month)
  const draft = e.status === "Draft"
  const contractor = ctx.role === ZAHRAN_ACCOUNTANT && draft
  const head = e.step === 1 && ctx.role === "Housekeeping Section Head" && e.status === "In review"
  const mine = e.status !== "Approved" && HK_CHAIN[e.step]?.roles.includes(ctx.role)
  const save = (next: HkExtract, msg?: string) => { saveHk(next); setE(next); if (msg) ctx.onToast(msg) }
  const prev = (() => { const [y, m] = month.split("-").map(Number); const d = new Date(y, m - 2, 1); return loadHk(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`) })()
  return (
    <div className="fn-extract">
      <div className="forms-toolbar">
        <input type="month" value={month} onChange={(ev) => setMonth(ev.target.value)} aria-label={tr("Month")} />
        <b className={`m-pill ${e.status === "Approved" ? "ok" : e.status === "Draft" ? "" : "warn"}`}>{tr(e.status)}</b>
        <span className="ops-muted">{tr("Housekeeping services contract · Zahran Company")} · {tr("formulas")} <PendingBadge what={tr("formulas")} /></span>
        <PrintButton doc={hkCertificate(e)} label={e.status === "Approved" ? tr("Print / PDF payment certificate") : tr("Print draft certificate")} />
      </div>
      <div className="ops-metrics">
        {[["Manpower (a)", sar(t.manpower), `${e.manpower.reduce((n, x) => n + x.actual, 0)} staff`], ["Deductions (b)", sar(t.fines), `${tr("score")} ${t.score}/100 · ${tr("performance")} ${sar(t.performance)}${t.penalties ? ` · ${tr("penalties")} ${sar(t.penalties)}` : ""}`], ["VAT 15%", sar(t.vat), `${vatBaseFor(month) === "fines-before-vat" ? tr("on a − b") : tr("on a")}${t.adjustments ? ` · ${tr("adjustments")} ${t.adjustments > 0 ? "+" : "−"}${sar(Math.abs(t.adjustments))}` : ""}`], ["Net payable", sar(t.net), `${tr("previous month")} ${sar(hkTotals(prev).net)}`]].map(([l, v, n]) => <div key={l} className="ops-panel fn-metric"><small>{tr(l)}</small><strong>{v}</strong><b>{n}</b></div>)}
      </div>
      <article className="ops-panel">
        <h2>{tr("Manpower statement")}</h2>
        <div className="forms-table-wrap"><table className="hs-table compact">
          <thead><tr><th>{tr("Category")}</th><th>{tr("Required")}</th><th>{tr("Actual")}</th><th>{tr("Monthly rate")}</th><th>{tr("Amount")}</th></tr></thead>
          <tbody>{e.manpower.map((x, i) => <tr key={x.category}><td>{tr(x.category)}</td><td>{x.required}</td><td>{contractor ? <input className="ex-num" type="number" value={x.actual} onChange={(ev) => save({ ...e, manpower: e.manpower.map((y, j) => (j === i ? { ...y, actual: Number(ev.target.value) || 0 } : y)) })} /> : x.actual}</td><td>{sar(x.rate)}</td><td>{sar(x.actual * x.rate)}</td></tr>)}</tbody>
        </table></div>
        <h3>{tr("Penalties")}</h3>
        {e.penalties.map((p) => <div key={p.id} className="hs-rp-line"><span>{p.text}</span><span>{sar(p.amount)}</span></div>)}
        {["Housekeeping Section Head", SS_ACCOUNTANT].includes(ctx.role) && e.status !== "Approved" && <button className="hs-link" onClick={() => { const text = window.prompt(tr("Penalty (violation and form reference)")) || ""; const amount = Number(window.prompt(tr("Amount (SAR)")) || 0); if (text && amount) save({ ...e, penalties: [...e.penalties, { id: crypto.randomUUID(), text, amount }] }, tr("Penalty added")) }}>+ {tr("Add penalty")}</button>}
      </article>
      <ExtractLinesPanel contractId="housekeeping" month={month} role={ctx.role} person={ctx.person} approved={e.status === "Approved"} onToast={ctx.onToast} />
      <article className="ops-panel">
        <h2>{tr("Certification by the Housekeeping Section Head")}</h2>
        <p>{tr("Checklist completion")}: <b>{cc.pct}%</b> · {cc.filed} / {cc.expected} {tr("due checklists filed")} · {tr("contractor score")} {t.score}/100</p>
        <label className="hs-check"><input type="checkbox" disabled={!head} checked={!!e.attendanceVerified} onChange={(ev) => save({ ...e, attendanceVerified: ev.target.checked ? { by: ctx.person, at: new Date().toISOString() } : undefined })} /> {tr("Attendance verified against the roster")}{e.attendanceVerified ? ` · ${e.attendanceVerified.by}` : ""}</label>
        <label className="hs-check"><input type="checkbox" disabled={!head} checked={!!e.checklistVerified} onChange={(ev) => save({ ...e, checklistVerified: ev.target.checked ? { by: ctx.person, at: new Date().toISOString() } : undefined })} /> {tr("Checklist completion verified")}{e.checklistVerified ? ` · ${e.checklistVerified.by}` : ""}</label>
      </article>
      <article className="ops-panel">
        <h2>{tr("Sign-off")}</h2>
        <ol className="forms-chain horizontal">
          {HK_CHAIN.map((s, i) => { const sig = [...e.signatures].reverse().find((x) => x.step === i && x.action === "Signed"); return <li key={s.label} className={sig && i < e.step ? "done" : e.step === i && e.status !== "Approved" ? "current" : ""}><span>{sig && i < e.step ? <Icon name="check" size={13} /> : i + 1}</span><div><strong>{s.label}</strong>{sig && i < e.step && <em>{sig.name}</em>}</div></li> })}
        </ol>
        {mine ? (
          <div className="forms-editor-foot forms-sign">
            {e.step > 0 && <input placeholder={tr("Comment (required to return)")} value={comment} onChange={(ev) => setComment(ev.target.value)} />}
            {e.step > 0 && <button disabled={!comment.trim()} onClick={() => { const [n, err] = returnHk(e, actor, comment); if (err) return ctx.onToast(err); save(n, tr("Returned to the contractor")); setComment("") }}>{tr("Return to contractor")}</button>}
            <button className="ops-primary" onClick={() => { const [n, err] = signHk(e, actor); if (err) return ctx.onToast(err); save(n, n.status === "Approved" ? `HK extract ${month} ${tr("approved")}` : `${tr("Signed")} · ${HK_CHAIN[e.step].label}`) }}><Icon name="check" size={15} /> {tr("Sign as")} {HK_CHAIN[e.step].label}</button>
          </div>
        ) : e.status !== "Approved" ? <p className="ops-muted">{tr("Waiting for")} {HK_CHAIN[e.step].label}{e.step === 0 && (periodBlocker(month) || docBlockerFor("housekeeping")) ? ` · ${periodBlocker(month) || docBlockerFor("housekeeping")}` : ""}</p> : <p className="ops-muted">{tr("Approved and locked.")}</p>}
      </article>
    </div>
  )
}


/* ───────────── My Work: everything waiting for this role, in one list ───────────── */
export function MyWorkView({ ctx }: { ctx: Ctx }) {
  useTick()
  const [open, setOpen] = useState<{ type: "request" | "ncr"; id: string } | null>(null)
  const e = loadEngine()
  const role = ctx.role
  const desk = e.requests.filter((r) => (["New", "Reopened", "Completed"].includes(r.status) && r.ownerRole === role) || (["Assigned", "In Progress"].includes(r.status) && (r.assignee === role || (r.external && r.ownerRole === role))) || (r.status === "Verified" && r.requesterRole === role))
  const findings = e.ncrs.filter((n) => ncrOpen(n) && (n.ownerRole === role || n.assignee === role || (n.status === "Pending Verification" && n.verifierRoles.includes(role))))
  const lines = can(role, "create", "ss.penalties.lines") ? loadPenaltyLines().filter((l) => l.status === "Draft") : []
  return (
    <div className="ss-section">
      <SSApprovalsInbox ctx={ctx} embedded />
      <article className="ops-panel">
        <h2>{tr("Service desk")} · {desk.length}</h2>
        <div className="forms-table-wrap"><table className="hs-table compact"><thead><tr><th>{tr("Request")}</th><th>{tr("Location")}</th><th>{tr("Status")}</th><th>SLA</th></tr></thead>
          <tbody>{desk.map((r) => <tr key={r.id}><td><button className="hs-link" onClick={() => setOpen({ type: "request", id: r.id })}>{r.ref}</button><small>{r.title}</small></td><td>{r.location}</td><td>{tr(r.status)}</td><td className="hs-nowrap">{stamp(["New", "Reopened"].includes(r.status) ? responseDueOf(r) : r.slaDue)}<small>{r.slaId ? tr("SLA targets") : tr("Default hours")}</small></td></tr>)}
            {!desk.length && <tr><td colSpan={4} className="ops-muted">{tr("Nothing waiting.")}</td></tr>}</tbody></table></div>
      </article>
      <article className="ops-panel">
        <h2>{tr("Findings")} · {findings.length}</h2>
        <div className="forms-table-wrap"><table className="hs-table compact"><thead><tr><th>{tr("Finding")}</th><th>{tr("Department")}</th><th>{tr("Status")}</th><th>{tr("Due")}</th></tr></thead>
          <tbody>{findings.map((n) => <tr key={n.id}><td><button className="hs-link" onClick={() => setOpen({ type: "ncr", id: n.id })}>{n.ref}</button><small>{n.description}</small></td><td>{tr(DEPT_LABEL[n.dept] || n.dept)}</td><td>{tr(n.status)}</td><td className="hs-nowrap">{stamp(n.due)}</td></tr>)}
            {!findings.length && <tr><td colSpan={4} className="ops-muted">{tr("Nothing waiting.")}</td></tr>}</tbody></table></div>
      </article>
      {lines.length > 0 && (
        <article className="ops-panel">
          <h2>{tr("Draft penalty lines to confirm")} · {lines.length}</h2>
          <ul className="ss-list">{lines.map((l) => <li key={l.id}><button className="hs-link" onClick={() => ctx.onNavigate("Penalties")}>{l.ref}</button> · {l.contractId} · {l.month} · SAR {l.amount.toLocaleString()} · {l.item}</li>)}</ul>
        </article>
      )}
      {open && <RecordPanel type={open.type} id={open.id} ctx={ctx} onClose={() => setOpen(null)} />}
    </div>
  )
}

/* ───────────── Director: one strip per contractor ───────────── */
export function ContractorStrip({ ctx }: { ctx: Ctx }) {
  useTick()
  const m = loadMaster()
  const month = closedMonth()
  const e = loadEngine()
  const docs = expiringDocs()
  const deptOf: Record<string, string> = { catering: "food", housekeeping: "housekeeping", pest: "support", maintenance: "support" }
  const scoreId: Record<string, string> = { catering: "smeh", housekeeping: "zahran", pest: "pest", maintenance: "maint" }
  return (
    <article className="ops-panel" data-testid="contractor-strip">
      <span className="eyebrow">{tr("Contractors")} · {month}</span>
      <div className="forms-table-wrap"><table className="hs-table compact">
        <thead><tr><th>{tr("Contractor")}</th><th>{tr("Score")}</th><th>{tr("Open findings")}</th><th>{tr("Documents")}</th><th>{tr("Extract")}</th><th>{tr("Penalty lines")}</th></tr></thead>
        <tbody>{m.contracts.filter((c) => c.status === "Active").map((c) => {
          const who = m.contractors.find((x) => x.id === c.contractorId)
          const score = scoreFor(scoreId[c.id] || c.id, month)
          const open = e.ncrs.filter((n) => n.dept === deptOf[c.id] && ncrOpen(n)).length
          const d = docs.filter((x) => x.d.contractorId === c.contractorId)
          const block = docBlockerFor(c.id)
          const ex = c.extract === "catering" ? loadExtract(month).status : c.extract === "housekeeping" ? loadHk(month).status : "—"
          const pl = loadPenaltyLines().filter((l) => l.contractId === c.id && l.month === month && l.status !== "Cancelled")
          return (
            <tr key={c.id}>
              <td><button className="hs-link" onClick={() => ctx.onNavigate("Contractors")}>{who?.name_en || c.contractorId}</button><small>{c.title_en}</small></td>
              <td><button className="hs-link" onClick={() => ctx.onNavigate("Scorecards")}>{score}/100</button></td>
              <td><button className="hs-link" onClick={() => ctx.onNavigate("Findings")}>{open}</button></td>
              <td><button className="hs-link" onClick={() => ctx.onNavigate("Documents & Expiry")}>{block ? tr("Expired — extract blocked") : d.length ? `${d.length} ${tr("expiring")}` : tr("Valid")}</button></td>
              <td>{c.extract ? <button className="hs-link" onClick={() => ctx.onNavigate(c.extract === "catering" ? "Extract" : "HK Extract")}>{tr(ex)}</button> : "—"}</td>
              <td><button className="hs-link" onClick={() => ctx.onNavigate("Penalties")}>{pl.length}</button></td>
            </tr>
          )
        })}</tbody>
      </table></div>
    </article>
  )
}

/* ───────────── Contractor scorecards (live data) ───────────── */
export function ScorecardsView() {
  const [month, setMonth] = useState(closedMonth())
  const list = [["smeh", "Dar Al-Moadat (SMEH) · catering"], ["zahran", "Zahran · housekeeping"], ["pest", "Rashid Pest Control"], ["maint", "Facility maintenance"]] as const
  return (
    <div className="hs-dash">
      <div className="forms-toolbar"><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label={tr("Month")} /><span className="ops-muted">{tr("Scores come from live records. The catering score fills the extract's performance table when the verified counts are pulled; the Zahran score sets the housekeeping performance deduction.")} {tr("Weights and targets")} <PendingBadge what={tr("Weights and targets")} /></span></div>
      <div className="ss-contracts">
        {list.map(([id, name]) => {
          const live = contractorScore(id, month)
          const hk = id === "zahran" ? hkFigures(month) : null
          // Housekeeping: the score the extract uses (frozen when the extract was signed), so every screen shows one number.
          const s = { ...live, score: scoreFor(id, month) }
          return (
            <article key={id} className="ops-panel">
              <span className="eyebrow">{name}</span>
              <h2>{s.score}<small>/100</small></h2>
              <span className="hs-bar"><i style={{ width: `${s.score}%` }} /></span>
              {hk && <small className="ops-muted">{hk.frozen ? tr("Score frozen when the extract was signed") : tr("Live score")} · {tr("deduction")} {sar(hk.performance)} · {tr("checklists")} {hk.checklists.filed} {tr("of")} {hk.checklists.expected}</small>}
              <div className="forms-table-wrap"><table className="hs-table compact"><tbody>{s.parts.map((p) => <tr key={p.label}><td>{tr(p.label)}<small>{p.basis}</small></td><td>{p.value}</td></tr>)}</tbody></table></div>
            </article>
          )
        })}
      </div>
    </div>
  )
}

/* ───────────── Department views ───────────── */
export function HkOperationsView({ ctx }: { ctx: Ctx }) {
  const ops = loadOps()
  const tasks = ops.records.Tasks || []
  const sr = ops.records["Service Requests"] || []
  const staffing = ops.records["Shift Planning"] || []
  const stock = (ops.records.Inventory || []).filter((i) => i.quantity < i.minimum)
  const e = useEngine()
  const by = (list: { status: string }[]) => [...new Set(list.map((x) => x.status))].map((s) => `${list.filter((x) => x.status === s).length} ${s}`).join(" · ")
  return (
    <div className="hs-dash">
      <div className="forms-toolbar"><span className="ops-muted">{tr("Read-only operations summary from the Housekeeping workspace (Zahran).")}</span><ExecBar ctx={ctx} target={{ type: "operation", id: "hk-ops", ref: "Housekeeping operations", dept: "housekeeping" }} /></div>
      <div className="ops-metrics">
        <div className="ops-panel"><small>{tr("Task board")}</small><strong>{tasks.length}</strong><b>{by(tasks)}</b></div>
        <div className="ops-panel"><small>{tr("Service requests")}</small><strong>{sr.length + e.requests.filter((r) => r.toDept === "housekeeping").length}</strong><b>{by(sr)}</b></div>
        <div className="ops-panel"><small>{tr("Shift coverage")}</small><strong>{staffing.filter((x) => x.status === "Understaffed").length}</strong><b>{tr("areas understaffed of")} {staffing.length}</b></div>
        <div className="ops-panel"><small>{tr("Stock alerts")}</small><strong>{stock.length}</strong><b>{stock.slice(0, 3).map((s) => s.title).join(", ") || tr("All above minimum")}</b></div>
      </div>
      <article className="ops-panel">
        <h2>{tr("Staffing and shift coverage")}</h2>
        <div className="forms-table-wrap"><table className="hs-table compact"><thead><tr><th>{tr("Area")}</th><th>{tr("Required")}</th><th>{tr("Assigned")}</th><th>{tr("Status")}</th></tr></thead>
          <tbody>{staffing.map((x) => <tr key={x.id}><td>{x.title}<small>{x.location}</small></td><td>{x.requiredCount}</td><td>{x.assignedStaff.length}</td><td><b className={`m-pill ${x.status === "Covered" ? "ok" : "bad"}`}>{x.status}</b></td></tr>)}</tbody></table></div>
      </article>
    </div>
  )
}
export function FoodKpisView({ ctx }: { ctx: Ctx }) {
  const k = monthKpis(month0())
  const cat = loadCatering()
  const today = new Date().toISOString().slice(0, 10)
  const trays = cat.trays.filter((t) => t.date === today)
  const blocks = loadEngine().audit.filter((a) => a.action === "Tray line scan blocked").length
  return (
    <div className="hs-dash">
      <div className="forms-toolbar"><span className="ops-muted">{tr("Patient-meal KPIs from live records (read only).")}</span><ExecBar ctx={ctx} target={{ type: "operation", id: "food-kpis", ref: "Catering KPIs", dept: "food" }} /></div>
      <div className="ops-metrics">
        {k.map((x) => <div key={x.kpi} className="ops-panel"><small>{tr(x.kpi)}</small><strong>{x.value}</strong><b>{x.detail}</b></div>)}
        <div className="ops-panel"><small>{tr("Today's trays")}</small><strong>{trays.filter((t) => ["Delivered", "Collected"].includes(t.status)).length} / {trays.filter((t) => !["Not eligible", "Cancelled"].includes(t.status)).length}</strong><b>{tr("served / planned")}</b></div>
        <div className="ops-panel"><small>{tr("Diet / allergy incidents blocked")}</small><strong>{blocks}</strong><b>{tr("at the tray line")}</b></div>
      </div>
    </div>
  )
}

/* ───────────── Reports: monthly management pack and daily summaries ───────────── */
function packData(month: string) {
  const forms = loadForms().records.filter((r) => (r.header.date || r.createdAt).startsWith(month))
  const e = loadEngine()
  const h = loadHousing()
  const b = unitBuckets(h.units)
  const cat = extractTotals(loadExtract(month))
  const hk = hkFigures(month)
  const dept = (d: "food" | "housekeeping") => forms.filter((r) => templateOf(r)?.dept === d)
  return [
    ["Housekeeping", "Checklists filed (of due)", `${hk.checklists.filed} of ${hk.checklists.expected}`],
    ["Housekeeping", "Approved", dept("housekeeping").filter((r) => r.status === "Approved").length],
    ["Housekeeping", "Open non-conformities", e.ncrs.filter((n) => n.dept === "housekeeping" && ncrOpen(n)).length],
    ["Housekeeping", "Contractor score", hk.score],
    ["Housekeeping", "Performance deduction (SAR)", Math.round(hk.performance)],
    ["Housekeeping", "Extract net payable (SAR)", Math.round(hk.net)],
    ["Catering", "HACCP records filed", dept("food").length],
    ["Catering", "Open non-conformities", e.ncrs.filter((n) => n.dept === "food" && ncrOpen(n)).length],
    ...monthKpis(month).map((k) => ["Catering", k.kpi, k.value] as [string, string, string]),
    ["Catering", "Contractor score", scoreFor("smeh", month)],
    ["Catering", "Extract net payable (SAR)", Math.round(cat.net)],
    ["Housing", "Units (occupied / vacant / reserved / maintenance / other)", `${b.occupied} / ${b.vacant} / ${b.reserved} / ${b.maintenance} / ${b.other}`],
    ["Housing", "Occupancy of staff units", `${b.staff ? Math.round((b.occupied / b.staff) * 100) : 0}%`],
    ["Housing", "Open requests", h.requests.filter((q) => q.status === "In progress").length],
    ["Housing", "Overdue stages", overdueRequests(h).length],
    ["Housing", "Movements this month / sent to HR", `${h.movements.filter((m) => m.date.startsWith(month)).length} / ${h.movements.filter((m) => m.date.startsWith(month) && m.sentToHR).length}`],
    ["All", "Red-list items now", redList().length],
  ] as [string, string, string | number][]
}
export function ManagementPack() {
  const [month, setMonth] = useState(closedMonth())
  const rows = useMemo(() => packData(month), [month])
  const doc: PrintDoc = { no: `Management pack · ${month}`, title: "Monthly Management Pack · Support Services", titleAr: "التقرير الإداري الشهري · الخدمات المساندة", rows: rows.map(([d, k, v]) => [`${d} · ${k}`, "", String(v)]), signs: [{ en: "Support Services Director", ar: "مدير الخدمات المساندة" }, { en: "Executive Director of Operations", ar: "المدير التنفيذي للتشغيل" }] }
  async function excel() {
    const XLSX = await import("xlsx")
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Department", "Measure", "Value"], ...rows]), "Management pack")
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Kind", "Department", "Item", "Detail", "Age (days)"], ...redList().map((x) => [x.kind, x.dept, x.text, x.sub, x.ageDays])]), "Red list")
    XLSX.writeFile(wb, `Management pack ${month}.xlsx`)
  }
  return (
    <div className="ops-panel">
      <div className="forms-toolbar"><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label={tr("Month")} /><PrintButton doc={doc} /><button onClick={excel}><Icon name="report" size={14} /> {tr("Export (.xlsx)")}</button></div>
      <div className="forms-table-wrap"><table className="hs-table"><thead><tr><th>{tr("Department")}</th><th>{tr("Measure")}</th><th>{tr("Value")}</th></tr></thead><tbody>{rows.map(([d, k, v]) => <tr key={d + k}><td>{tr(d)}</td><td>{tr(k)}</td><td><strong>{v}</strong></td></tr>)}</tbody></table></div>
    </div>
  )
}
export function DailySummaries({ ctx }: { ctx: Ctx }) {
  const today = new Date().toISOString().slice(0, 10)
  const forms = loadForms().records.filter((r) => (r.header.date || r.createdAt.slice(0, 10)) === today)
  const sum = (d: "food" | "housekeeping") => {
    const list = forms.filter((r) => templateOf(r)?.dept === d)
    const due = allTemplates().filter((t) => t.dept === d).length
    return { list, due }
  }
  const cat = loadCatering()
  const trays = cat.trays.filter((t) => t.date === today)
  const e = loadEngine()
  return (
    <div className="hs-dash">
      <div className="forms-toolbar"><span className="ops-muted">{tr("Housekeeping and Food daily summaries. The Housing daily report (Masterlist + Movement) is its own screen.")}</span><button onClick={() => ctx.onNavigate("Daily Report")}>{tr("Housing Daily Report")} →</button></div>
      {(["housekeeping", "food"] as const).map((d) => {
        const s = sum(d)
        return (
          <article key={d} className="ops-panel">
            <h2>{tr(DEPT_LABEL[d])} · {today}</h2>
            <div className="ops-metrics">
              <div className="ops-panel"><small>{tr("Records filed today")}</small><strong>{s.list.length}</strong><b>{s.list.filter((r) => r.status === "Approved").length} {tr("approved")} · {s.list.filter((r) => r.status === "In review").length} {tr("in review")}</b></div>
              <div className="ops-panel"><small>{tr("New non-conformities")}</small><strong>{e.ncrs.filter((n) => n.dept === d && n.createdAt.startsWith(today)).length}</strong><b>{e.ncrs.filter((n) => n.dept === d && ncrOpen(n)).length} {tr("open in total")}</b></div>
              {d === "food" ? <div className="ops-panel"><small>{tr("Meals served today")}</small><strong>{trays.filter((t) => ["Delivered", "Collected"].includes(t.status)).length}</strong><b>{trays.filter((t) => t.status === "Not served").length} {tr("not served")}</b></div> : <div className="ops-panel"><small>{tr("Discharge cleanings today")}</small><strong>{loadEngine().tasks.filter((t) => t.key.startsWith("discharge:") && t.createdAt.startsWith(today)).length}</strong><b>{tr("terminal / discharge tasks")}</b></div>}
            </div>
          </article>
        )
      })}
    </div>
  )
}

/* ───────────── Executive Summary (Executive Director) ───────────── */
export function ExecutiveSummary({ ctx }: { ctx: Ctx }) {
  useTick()
  const [drill, setDrill] = useState<Drilled>(null)
  const red = redList()
  const top = red.slice(0, 5)
  const m = month0()
  const prev = (() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7) })()
  const e = loadEngine()
  const trend = [
    ["Catering extract net", sar(extractTotals(loadExtract(prev)).net), sar(extractTotals(loadExtract(m)).net)],
    ["Housekeeping extract net", sar(hkTotals(loadHk(prev)).net), sar(hkTotals(loadHk(m)).net)],
    ["Non-conformities opened", String(e.ncrs.filter((n) => n.createdAt.startsWith(prev)).length), String(e.ncrs.filter((n) => n.createdAt.startsWith(m)).length)],
    ["Catering contractor score", String(scoreFor("smeh", prev)), String(scoreFor("smeh", m))],
    ["Housekeeping contractor score", String(scoreFor("zahran", prev)), String(scoreFor("zahran", m))],
  ]
  return (
    <div className="hs-dash">
      <DeptKpis onDrill={setDrill} />
      <TrendCharts ctx={ctx} />
      <article className="ops-panel">
        <span className="eyebrow">{tr("Top 5 risks")}</span>
        <RedTable items={top} ctx={ctx} />
        {!top.length && <p className="ops-muted">{tr("No open risks.")}</p>}
      </article>
      <article className="ops-panel">
        <span className="eyebrow">{tr("Month on month")}</span>
        <div className="forms-table-wrap"><table className="hs-table compact"><thead><tr><th /><th>{prev}</th><th>{m}</th></tr></thead><tbody>{trend.map(([l, a, b]) => <tr key={l}><td>{tr(l)}</td><td>{a}</td><td><strong>{b}</strong></td></tr>)}</tbody></table></div>
      </article>
      {drill && <Drill title={drill.title} rows={drill.rows} onClose={() => setDrill(null)} />}
    </div>
  )
}

/* ───────────── Accountant dashboard ───────────── */
export function FinanceDashboard({ ctx }: { ctx: Ctx }) {
  useTick()
  const m = month0()
  const prev = (() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7) })()
  const inbox = myInbox(ctx.role)
  const alerts = docAlerts()
  return (
    <div className="hs-dash">
      <div className="ops-metrics">
        <button className="ops-panel" onClick={() => ctx.onNavigate("Approvals Inbox")}><small>{tr("Finance steps waiting")}</small><strong>{inbox.length}</strong><b>{inbox.map((x) => x.ref).join(" · ") || tr("Nothing waiting")}</b></button>
        <button className="ops-panel" onClick={() => ctx.onNavigate("Extract")}><small>{tr("Catering")} {prev}</small><strong>{sar(extractTotals(loadExtract(prev)).net)}</strong><b>{loadExtract(prev).status}</b></button>
        <button className="ops-panel" onClick={() => ctx.onNavigate("HK Extract")}><small>{tr("Housekeeping")} {prev}</small><strong>{sar(hkTotals(loadHk(prev)).net)}</strong><b>{loadHk(prev).status}</b></button>
        <button className="ops-panel" onClick={() => ctx.onNavigate("Contracts")}><small>{tr("Contractor documents")}</small><strong>{alerts.length}</strong><b>{tr("expired or expiring in 30 days")}</b></button>
      </div>
      <p className="ops-muted">{tr("Current month")} {m}: {periodBlocker(m) || tr("period closed")}</p>
      <SSApprovalsInbox ctx={ctx} />
    </div>
  )
}

/* ───────────── Settings ───────────── */
export function SSSettings({ ctx }: { ctx: Ctx }) {
  useTick()
  const c = ssConfig()
  const f = foodConfig()
  const edit = ctx.role === SS_DIRECTOR
  const actor = { role: ctx.role, person: ctx.person }
  return (
    <div className="ops-panel">
      <h2>{tr("Support Services settings")}</h2>
      <label className="hs-check"><input type="checkbox" disabled={!edit} checked={c.demoMode} onChange={(e) => setSwitch("demoMode", e.target.checked, actor)} /> {tr("DEMO_MODE — role switcher and “Switch to … & sign” shortcuts (must be off in production)")}</label>
      <label className="hs-check"><input type="checkbox" disabled={!edit} checked={c.qualityOfficer} onChange={(e) => setSwitch("qualityOfficer", e.target.checked, actor)} /> {tr("Optional role: Quality / Infection Control Officer")}</label>
      <label className="hs-check"><input type="checkbox" disabled={!edit} checked={c.contractAdmin} onChange={(e) => setSwitch("contractAdmin", e.target.checked, actor)} /> {tr("Optional role: Contract Administrator")}</label>
      <div className="hs-form-grid">
        <label className="hs-field">{tr("Executive Director approval above (SAR)")}<input type="number" disabled={!edit} defaultValue={f.execThreshold} onBlur={(e) => Number(e.target.value) !== f.execThreshold && setFoodConfig({ execThreshold: Number(e.target.value) || 0 })} /></label>
      </div>
      <EffectiveSettings role={ctx.role} person={ctx.person} onToast={ctx.onToast} />
      {!edit && <p className="ops-muted">{tr("Read only — the Support Services Director changes these settings.")}</p>}
      {void EXEC_DIRECTOR}
    </div>
  )
}
