import { PendingBadge } from "./ui"
/**
 * Support Services operations screens (build prompt, part 3): the one Support sidebar built from the
 * permission matrix, penalty lines (from rules, findings or by hand) with waivers, and the
 * "Raise finding" / "Create work order" bar on the read-only department views.
 */
import { useEffect, useState } from "react"
import Select from "./Select"
import { can } from "./permissions"
import { ensureNcr, ensureRequest, updateEngine, type Ncr } from "./engine"
import { loadMaster } from "./ss-master"
import { addPenaltyLine, contractForDept, loadPenaltyLines, setLineStatus, type PenaltyLine } from "./ss-ops"
import { requestApproval } from "./ss-data"
import { DEPT_HEAD, SS_DIRECTOR } from "./ss-config"
import type { Ctx } from "./SharedViews"
import { t as tr } from "./i18n"

function useTick() {
  const [, set] = useState(0)
  useEffect(() => {
    const f = () => set((n) => n + 1)
    ;["kfmc-ss", "kfmc-engine", "storage"].forEach((e) => window.addEventListener(e, f))
    return () => ["kfmc-ss", "kfmc-engine", "storage"].forEach((e) => window.removeEventListener(e, f))
  }, [])
}
const sar = (n: number) => `SAR ${Math.round(n).toLocaleString("en-US")}`

/* ───────────── One sidebar for every Support role ───────────── */
/** OVERVIEW · OPERATIONS · CONTRACTORS · FINANCE · DEPARTMENTS · REPORTS · ADMIN — each item only when the matrix lets the role view it. */
export function supportNav(role: string): { label: string; items: string[] }[] | null {
  const v = (r: string) => can(role, "view", r)
  const any = ["ss.desk", "ss.findings", "ss.contracts", "ss.extracts", "ss.departments", "ss.reports", "ss.audit"].some(v)
  if (!any) return null
  const contractor = role === "Zahran Contract Accountant" || role === "Contractor Accountant"
  if (contractor) return [{ label: "Overview", items: ["My Work"] }, { label: "Operations", items: ["Service Desk", "Findings"] }, { label: "Finance", items: ["HK Extract"] }]
  const groups = [
    { label: "Overview", items: ["Dashboard", "My Work", "Calendar"] },
    { label: "Operations", items: [v("ss.desk") && "Service Desk", v("ss.findings") && "Findings", v("ss.escalations") && "Escalations"] },
    { label: "Contractors", items: [v("ss.contractors") && "Contractors", v("ss.contracts") && "Contracts", v("ss.contracts") && "Scorecards", v("ss.docs") && "Documents & Expiry"] },
    { label: "Finance", items: [v("ss.extracts") && "Extracts", v("ss.extracts") && role !== "Zahran Contract Accountant" && "Extract", v("ss.extracts") && "HK Extract", (v("ss.penalties.lines") || v("ss.waivers")) && "Penalties", v("ss.certificates") && "Payment Certificates"] },
    { label: "Departments", items: v("ss.departments") ? ["HK Forms", "HK Operations", "Food Forms", "Food KPIs", "Housing", "Housing Requests"] : [] },
    { label: "Reports", items: v("ss.reports") ? ["Management Pack", "Daily Summaries"] : [] },
    { label: "Admin", items: [v("ss.prices") && "Master Data", v("ss.settings") && "SS Settings", v("ss.audit") && "Audit Log"] },
  ]
  return groups.map((g) => ({ label: g.label, items: g.items.filter(Boolean) as string[] })).filter((g) => g.items.length)
}
/** Older screen names still used by links and dashboards open their new home. */
export const SUPPORT_ALIAS: Record<string, string> = { "Approvals Inbox": "My Work", "Compliance & NCs": "Findings", "Corrective Actions": "Findings", "My Tasks": "My Work", "My Approvals": "My Work" }

/* ───────────── Penalty lines ───────────── */
export function PenaltyLineForm({ ctx, ncr, contractId: fixedContract, onClose }: { ctx: Ctx; ncr?: Ncr; contractId?: string; onClose: () => void }) {
  const m = loadMaster()
  const [contractId, setContractId] = useState(fixedContract || (ncr ? contractForDept(ncr.dept) : "housekeeping"))
  const rules = m.penalties.filter((p) => p.contractId === contractId)
  const [rule, setRule] = useState("")
  const [item, setItem] = useState(ncr ? `${ncr.ref} · ${ncr.description}` : "")
  const [amount, setAmount] = useState("")
  const [reason, setReason] = useState("")
  const r = rules.find((x) => x.code === rule)
  const [err, setErr] = useState("")
  const save = () => {
    const [line, msg] = addPenaltyLine({ contractId, source: ncr ? "Finding" : rule ? "Rule" : "Manual", ruleCode: rule || undefined, item, amount: Number(amount), ncr, reason }, { role: ctx.role, person: ctx.person })
    if (!line) return setErr(msg)
    ctx.onToast(`${line.ref} drafted on the ${line.month} extract`)
    onClose()
  }
  return (
    <div className="ops-modal-backdrop" onClick={onClose}>
      <section className="ops-modal hs-panel" onClick={(e) => e.stopPropagation()} data-testid="pl-form">
        <header><div><span className="eyebrow">{ncr ? `${tr("Finding")} ${ncr.ref}` : tr("Penalties & Waivers")}</span><h2>{tr("Draft a penalty line")}</h2></div><button onClick={onClose}>×</button></header>
        <label className="hs-field">{tr("Contract")}<Select value={contractId} onChange={(e) => { setContractId(e.target.value); setRule("") }} disabled={Boolean(fixedContract)}>{m.contracts.filter((c) => c.status === "Active").map((c) => <option key={c.id} value={c.id}>{c.title_en}</option>)}</Select></label>
        <label className="hs-field">{tr("Penalty rule")}<Select value={rule} onChange={(e) => setRule(e.target.value)}><option value="">{tr("No rule — enter the amount")}</option>{rules.map((p) => <option key={p.id} value={p.code}>{p.code} · {p.description} · {sar(p.amount)}{p.status === "Pending" ? ` · ${tr("Pending KFMC confirmation")}` : ""}</option>)}</Select></label>
        <label className="hs-field">{tr("Item")}<input value={item} onChange={(e) => setItem(e.target.value)} /></label>
        {!r && <label className="hs-field">{tr("Amount (SAR)")}<input type="number" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>}
        {r?.status === "Pending" && <p className="eng-blocker">{tr("This rule is Pending KFMC confirmation: the line is shown on the extract but not deducted.")}</p>}
        <label className="hs-field">{tr("Reason")}<textarea value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        {err && <p className="eng-blocker">{tr(err)}</p>}
        <footer className="hs-foot"><button onClick={onClose}>{tr("Cancel")}</button><button className="ops-primary" disabled={!item.trim() || !reason.trim() || (!r && !(Number(amount) > 0))} onClick={save}>{tr("Draft line")}</button></footer>
      </section>
    </div>
  )
}
/** The penalty line for a finding, or a button to draft one. */
export function FindingPenalty({ ctx, ncr }: { ctx: Ctx; ncr: Ncr }) {
  const [open, setOpen] = useState(false)
  const line = loadPenaltyLines().find((l) => l.ncrId === ncr.id && l.status !== "Cancelled")
  if (line) return <small>{line.ref} · {sar(line.amount)} · {tr(line.status)} · {line.month}</small>
  if (!can(ctx.role, "create", "ss.penalties.lines") && !can(ctx.role, "approve", "ss.findings")) return null
  return <>{<button className="hs-link" onClick={() => setOpen(true)}>{tr("Penalty line")}</button>}{open && <PenaltyLineForm ctx={ctx} ncr={ncr} onClose={() => setOpen(false)} />}</>
}
export function PenaltyLinesPanel({ ctx, month }: { ctx: Ctx; month: string }) {
  useTick()
  const [adding, setAdding] = useState(false)
  const [reason, setReason] = useState<Record<string, string>>({})
  const lines = loadPenaltyLines().filter((l) => l.month === month)
  const actor = { role: ctx.role, person: ctx.person }
  const approve = can(ctx.role, "create", "ss.penalties.lines")
  const act = (l: PenaltyLine, status: PenaltyLine["status"]) => { const e = setLineStatus(l.id, status, actor, reason[l.id] || ""); ctx.onToast(e || `${l.ref} ${status.toLowerCase()}`) }
  const waive = (l: PenaltyLine) => {
    const why = reason[l.id] || ""
    if (!why.trim()) return ctx.onToast(tr("A reason is required"))
    const dept = l.contractId === "catering" ? "food" : l.contractId === "housekeeping" ? "housekeeping" : "support"
    const a = requestApproval({ key: `pl-waiver:${l.id}`, kind: "Penalty waiver", dept, title: `${l.ref} · ${l.item}`, detail: `${l.contractId} extract ${l.month} · ${why}`, amount: l.amount, payload: { lineId: l.id, month: l.month } }, actor)
    ctx.onToast(`${a.ref} · waiver requested (${a.chain.map((c) => c.roles.join("/")).join(" → ")})`)
  }
  return (
    <article className="ops-panel" data-testid="pl-panel">
      <div className="hm-listhead"><h2>{tr("Penalty lines")} · {month}</h2>{approve && <button className="ops-primary" onClick={() => setAdding(true)}>+ {tr("Manual penalty line")}</button>}</div>
      <p className="ops-muted">{tr("Confirmed lines priced from a confirmed rule (or entered by hand) are deducted on the contract's extract. Pending rules are shown, never deducted.")}</p>
      <div className="forms-table-wrap"><table className="hs-table compact">
        <thead><tr><th>{tr("Ref")}</th><th>{tr("Contract")}</th><th>{tr("Item")}</th><th>{tr("Source")}</th><th>{tr("Amount")}</th><th>{tr("Status")}</th><th /></tr></thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id}>
              <td>{l.ref}</td><td>{l.contractId}</td>
              <td>{l.item}<small>{l.log[l.log.length - 1].comment}</small></td>
              <td>{tr(l.source)}{l.ruleCode ? ` · ${l.ruleCode}` : ""}{l.ncrRef ? ` · ${l.ncrRef}` : ""}</td>
              <td>{sar(l.amount)}{l.basis !== "Confirmed" && <> <PendingBadge /></>}</td>
              <td><b className={`m-pill ${l.status === "Confirmed" ? "ok" : l.status === "Draft" ? "warn" : ""}`}>{tr(l.status)}</b></td>
              <td className="hs-nowrap">
                {(l.status === "Draft" || l.status === "Confirmed") && <input placeholder={tr("Reason")} value={reason[l.id] || ""} onChange={(e) => setReason({ ...reason, [l.id]: e.target.value })} />}
                {approve && l.status === "Draft" && <button onClick={() => act(l, "Confirmed")}>{tr("Confirm")}</button>}
                {approve && l.status === "Draft" && <button onClick={() => act(l, "Cancelled")}>{tr("Cancel line")}</button>}
                {l.status === "Confirmed" && <button onClick={() => waive(l)}>{tr("Request waiver")}</button>}
              </td>
            </tr>
          ))}
          {!lines.length && <tr><td colSpan={7} className="ops-muted">{tr("No penalty lines this month.")}</td></tr>}
        </tbody>
      </table></div>
      {adding && <PenaltyLineForm ctx={ctx} onClose={() => setAdding(false)} />}
    </article>
  )
}

/* ───────────── Department views: raise a finding or a work order ───────────── */
const DEPT_OF: Record<string, "food" | "housekeeping" | "housing"> = { "HK Forms": "housekeeping", "HK Operations": "housekeeping", "Food Forms": "food", "Food KPIs": "food", Housing: "housing", "Housing Requests": "housing" }
export function DeptActionBar({ ctx, screen }: { ctx: Ctx; screen: string }) {
  const dept = DEPT_OF[screen]
  const [mode, setMode] = useState<"" | "finding" | "wo">("")
  const [f, setF] = useState({ location: "", text: "", level: "Major" })
  if (!dept) return null
  const actor = { role: ctx.role, person: ctx.person }
  const finding = can(ctx.role, "create", "ss.findings") && dept !== "housing"
  const wo = can(ctx.role, "create", "ss.desk")
  const save = () => {
    if (mode === "finding") {
      const key = `ss-finding:${crypto.randomUUID()}`
      updateEngine((e) => ensureNcr(e, { key, dept, source: { kind: "manual", id: key, ref: "Support Services finding", label: `Raised by ${ctx.role} from ${screen}` }, location: f.location, category: "Inspection finding", severity: f.level as "Major", description: f.text, ownerRole: DEPT_HEAD[dept] || SS_DIRECTOR, verifierRoles: [ctx.role, "Quality / Infection Control Officer", SS_DIRECTOR] }, actor)[1])
      ctx.onToast(tr("Finding raised · owner notified"))
    } else {
      const key = `ss-wo:${crypto.randomUUID()}`
      updateEngine((e) => ensureRequest(e, { key, kind: "Work order", fromDept: "support", toDept: dept === "housing" ? "support" : dept, location: f.location, category: dept === "housing" ? "Building maintenance" : "Equipment repair", priority: f.level === "Critical" ? "Urgent" : f.level === "Major" ? "High" : "Normal", title: f.text.slice(0, 80), description: f.text, requesterRole: ctx.role, requester: ctx.person, source: { kind: "manual", id: key, ref: screen } }, actor)[1])
      ctx.onToast(tr("Work order created on the Service Desk"))
    }
    setMode(""); setF({ location: "", text: "", level: "Major" })
  }
  if (!finding && !wo) return null
  return (
    <div className="ss-deptbar">
      <span className="ops-muted">{tr("Read-only department view")}</span>
      {finding && <button onClick={() => setMode("finding")}>{tr("Raise finding")}</button>}
      {wo && <button onClick={() => setMode("wo")}>{tr("Create work order")}</button>}
      {mode && (
        <div className="ops-modal-backdrop" onClick={() => setMode("")}>
          <section className="ops-modal hs-panel" onClick={(e) => e.stopPropagation()}>
            <header><div><span className="eyebrow">{tr(screen)}</span><h2>{mode === "finding" ? tr("Raise finding") : tr("Create work order")}</h2></div><button onClick={() => setMode("")}>×</button></header>
            <label className="hs-field">{tr("Location")}<input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></label>
            <label className="hs-field">{mode === "finding" ? tr("Finding") : tr("What needs doing")}<textarea value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></label>
            <label className="hs-field">{mode === "finding" ? tr("Severity") : tr("Priority")}<Select value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}>{["Critical", "Major", "Minor"].map((s) => <option key={s} value={s}>{mode === "finding" ? tr(s) : tr(s === "Critical" ? "Urgent" : s === "Major" ? "High" : "Normal")}</option>)}</Select></label>
            <footer className="hs-foot"><button onClick={() => setMode("")}>{tr("Cancel")}</button><button className="ops-primary" disabled={!f.location.trim() || !f.text.trim()} onClick={save}>{tr("Save")}</button></footer>
          </section>
        </div>
      )}
    </div>
  )
}
