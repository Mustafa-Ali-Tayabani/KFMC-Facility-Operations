/**
 * Round 4 (support) screens: the penalty and adjustment lines shown on a monthly extract, and the
 * effective-dated Support Services settings with their history.
 */
import { useEffect, useState } from "react"
import Select from "./Select"
import { PendingBadge } from "./ui"
import { t as tr } from "./i18n"
import { can } from "./permissions"
import { loadPenaltyLines } from "./ss-ops"
import { addAdjustment, loadAdjustments, removeAdjustment, type AdjContract } from "./ss-r4-adjust"
import { SETTING_DEFS, VAT_LABEL, addSettingVersion, confirmSettingVersion, historyOf, isMoney, showValue, today } from "./ss-r4-settings"
import { SETTING_KEYS, settingOn, ssBaseConfig, type SettingKey } from "./ss-config"

const sar = (n: number) => `SAR ${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const signed = (n: number) => `${n > 0 ? "+" : "−"}${sar(n)}`
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })

/** Re-render when extract lines or settings change anywhere (penalty lines, adjustments, versions). */
export function useSupportTick() {
  const [, set] = useState(0)
  useEffect(() => {
    const f = () => set((n) => n + 1)
    const ev = ["kfmc-ss", "kfmc-engine", "storage"]
    ev.forEach((e) => window.addEventListener(e, f))
    return () => ev.forEach((e) => window.removeEventListener(e, f))
  }, [])
}

/* ───────────── Penalty and adjustment lines on an extract ───────────── */
export function ExtractLinesPanel({ contractId, month, role, person, approved, onToast }: { contractId: AdjContract; month: string; role: string; person: string; approved: boolean; onToast?: (m: string) => void }) {
  useSupportTick()
  const [amount, setAmount] = useState("")
  const [reason, setReason] = useState("")
  const [why, setWhy] = useState<Record<string, string>>({})
  const actor = { role, person }
  const lines = loadPenaltyLines().filter((l) => l.contractId === contractId && l.month === month && l.status !== "Cancelled")
  const adjustments = loadAdjustments().filter((a) => a.contractId === contractId && a.month === month)
  const editor = can(role, "create", "ss.adjustments") && !approved
  const deducted = (l: (typeof lines)[0]) => l.status === "Confirmed" && l.basis === "Confirmed"
  const add = () => {
    const [a, err] = addAdjustment({ contractId, month, amount: Number(amount), reason }, actor)
    if (!a) return onToast?.(tr(err))
    onToast?.(`${a.ref} · ${tr("Adjustment line added")}`)
    setAmount("")
    setReason("")
  }
  const remove = (id: string) => {
    const err = removeAdjustment(id, actor, why[id] || "")
    onToast?.(err ? tr(err) : tr("Adjustment line removed"))
  }
  return (
    <article className="ops-panel ss-r4-lines" data-testid="extract-lines">
      <h2>{tr("Penalty and adjustment lines")}</h2>
      <p className="ops-muted">{tr("Confirmed penalty lines priced from a confirmed rule (or entered by hand) are deducted. Adjustment lines change the amount before VAT; the Accountant or the Director adds them, with a reason, before the final approval.")}</p>
      <h3>{tr("Penalty lines")}</h3>
      <div className="forms-table-wrap"><table className="hs-table compact">
        <thead><tr><th>{tr("Ref")}</th><th>{tr("Item")}</th><th>{tr("Amount")}</th><th>{tr("Status")}</th><th>{tr("On this extract")}</th></tr></thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id}>
              <td>{l.ref}</td><td>{l.item}</td>
              <td>{sar(l.amount)}{l.basis !== "Confirmed" && <> <PendingBadge /></>}</td>
              <td>{tr(l.status)}</td>
              <td>{deducted(l) ? <b className="m-pill ok">{tr("Deducted")}</b> : <span className="ops-muted">{tr(l.status === "Draft" ? "Not deducted until confirmed" : l.status === "Waived" ? "Waived" : "Not deducted (rule pending)")}</span>}</td>
            </tr>
          ))}
          {!lines.length && <tr><td colSpan={5} className="ops-muted">{tr("No penalty lines this month.")}</td></tr>}
        </tbody>
      </table></div>
      <h3>{tr("Adjustment lines")}</h3>
      <div className="forms-table-wrap"><table className="hs-table compact">
        <thead><tr><th>{tr("Ref")}</th><th>{tr("Reason")}</th><th>{tr("Amount")}</th><th>{tr("Added by")}</th><th /></tr></thead>
        <tbody>
          {adjustments.map((a) => (
            <tr key={a.id} className={a.status === "Removed" ? "ss-r4-removed" : ""}>
              <td>{a.ref}</td>
              <td>{a.reason}{a.removed && <small>{tr("Removed")} · {a.removed.by} · {a.removed.reason}</small>}</td>
              <td className={a.amount < 0 ? "ss-r4-neg" : "ss-r4-pos"}>{signed(a.amount)}</td>
              <td>{a.by}<small>{tr(a.role)} · {when(a.at)}</small></td>
              <td className="hs-nowrap">
                {editor && a.status === "Active" && <>
                  <input placeholder={tr("Reason")} value={why[a.id] || ""} onChange={(e) => setWhy({ ...why, [a.id]: e.target.value })} aria-label={tr("Reason")} />
                  <button disabled={!(why[a.id] || "").trim()} onClick={() => remove(a.id)}>{tr("Remove")}</button>
                </>}
              </td>
            </tr>
          ))}
          {!adjustments.length && <tr><td colSpan={5} className="ops-muted">{tr("No adjustment lines.")}</td></tr>}
        </tbody>
      </table></div>
      {editor && (
        <div className="ss-r4-addrow">
          <label className="hs-field">{tr("Amount (SAR, negative to reduce)")}<input type="number" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          <label className="hs-field">{tr("Reason")}<input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <button className="ops-primary" disabled={!Number(amount) || !reason.trim()} onClick={add}>+ {tr("Add adjustment line")}</button>
        </div>
      )}
      {approved && <p className="ops-muted">{tr("The extract is approved — its figures are locked.")}</p>}
    </article>
  )
}

/* ───────────── Effective-dated settings ───────────── */
export function EffectiveSettings({ role, person, onToast }: { role: string; person: string; onToast: (m: string) => void }) {
  useSupportTick()
  const edit = can(role, "edit", "ss.settings")
  const confirm = can(role, "approve", "ss.settings")
  const actor = { role, person }
  const base = ssBaseConfig()
  const day = today()
  const [open, setOpen] = useState<SettingKey | "">("")
  const [form, setForm] = useState({ value: "", from: day, reason: "" })
  const start = (k: SettingKey) => { setOpen(k); setForm({ value: String(settingOn(k, day).value), from: day, reason: "" }) }
  const save = (k: SettingKey) => {
    const err = addSettingVersion(k, form.value, form.from, form.reason, actor)
    if (err) return onToast(tr(err))
    onToast(tr("New version saved · Pending KFMC confirmation"))
    setOpen("")
  }
  return (
    <section className="ss-r4-settings" data-testid="ss-settings-versions">
      <h3>{tr("Values with an effective date")}</h3>
      <p className="ops-muted">{tr("Each change is a new version with an effective-from date. The value in force on a date is the latest version effective on or before it. Every change is logged with the reason.")}</p>
      {SETTING_KEYS.map((k) => {
        const now = settingOn(k, day)
        const hist = historyOf(k)
        const pending = !now.version || now.version.status !== "Confirmed"
        return (
          <article key={k} className="ss-r4-setting">
            <div className="ss-r4-setting-head">
              <div>
                <strong>{tr(SETTING_DEFS[k].label)}</strong>
                <span>{tr("In force today")}: <b>{tr(showValue(k, now.value))}</b>{pending && <> <PendingBadge what={tr(SETTING_DEFS[k].label)} /></>}</span>
                {now.pendingLater && <small className="eng-flag">{tr("Pending version not applied to money")}: {tr(showValue(k, now.pendingLater.value))} · {tr("effective")} {now.pendingLater.effectiveFrom}</small>}
              </div>
              {edit && open !== k && <button onClick={() => start(k)}>{tr("New version")}</button>}
            </div>
            {open === k && (
              <div className="ss-r4-addrow">
                <label className="hs-field">{tr("New value")}
                  {SETTING_DEFS[k].kind === "vat"
                    ? <Select value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })}>{Object.entries(VAT_LABEL).map(([v, l]) => <option key={v} value={v}>{tr(l)}</option>)}</Select>
                    : <input type="number" min={SETTING_DEFS[k].min ?? 0} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />}
                </label>
                <label className="hs-field">{tr("Effective from")}<input type="date" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} /></label>
                <label className="hs-field">{tr("Reason")}<input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></label>
                <button onClick={() => setOpen("")}>{tr("Cancel")}</button>
                <button className="ops-primary" disabled={!form.reason.trim() || !form.from} onClick={() => save(k)}>{tr("Save version")}</button>
                {isMoney(k) && <small className="ops-muted">{tr("Changes an amount paid: a new version is applied only after KFMC confirms it.")}</small>}
              </div>
            )}
            <div className="forms-table-wrap"><table className="hs-table compact">
              <thead><tr><th>{tr("Effective from")}</th><th>{tr("Value")}</th><th>{tr("Status")}</th><th>{tr("Changed by")}</th><th>{tr("Reason")}</th><th /></tr></thead>
              <tbody>
                {hist.map((v) => (
                  <tr key={v.id} className={now.version?.id === v.id ? "ss-r4-inforce" : ""}>
                    <td>{v.effectiveFrom}{now.version?.id === v.id && <small>{tr("In force")}</small>}</td>
                    <td>{tr(showValue(k, v.value))}</td>
                    <td>{v.status === "Confirmed" ? <><b className="m-pill ok">{tr("Confirmed")}</b>{v.confirmed && <small>{v.confirmed.by}</small>}</> : <PendingBadge what={tr(SETTING_DEFS[k].label)} />}</td>
                    <td>{v.by}<small>{tr(v.role)} · {when(v.at)}</small></td>
                    <td>{v.reason}</td>
                    <td>{confirm && v.status !== "Confirmed" && <button onClick={() => { const err = confirmSettingVersion(v.id, actor); onToast(err ? tr(err) : tr("Confirmed by KFMC")) }}>{tr("Mark confirmed by KFMC")}</button>}</td>
                  </tr>
                ))}
                <tr className={!now.version ? "ss-r4-inforce" : ""}>
                  <td>{tr("Baseline")}{!now.version && <small>{tr("In force")}</small>}</td>
                  <td>{tr(showValue(k, base[k]))}</td>
                  <td><PendingBadge what={tr(SETTING_DEFS[k].label)} /></td>
                  <td colSpan={3} className="ops-muted">{tr("Sample value set before effective dates were used")}</td>
                </tr>
              </tbody>
            </table></div>
          </article>
        )
      })}
    </section>
  )
}
