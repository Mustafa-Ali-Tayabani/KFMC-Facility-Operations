/**
 * Shared UI components (UI redesign §5). Build once, use everywhere: status badge, SLA chip, KPI card,
 * row action menu, "Needs you now" strip, empty state, stepper and button.
 */
import { useEffect, useRef, useState, type ReactNode } from "react"
import Icon, { type IconName } from "../Icon"
import { t as tr } from "../i18n"
import { slaOf, toneOf, type Tone } from "./status"

export { toneOf, slaOf, type Tone }

export function StatusBadge({ status, overdue, tone, label }: { status: string; overdue?: boolean; tone?: Tone; label?: ReactNode }) {
  const t = tone || toneOf(status, overdue)
  return <span className={`ui-badge ${t}`} data-tone={t}>{label ?? tr(status)}</span>
}

export function SlaChip({ due, done }: { due?: string | Date; done?: boolean }) {
  const s = slaOf(due, done)
  if (!s) return null
  return <span className={`ui-sla ${s.tone}`} title={due ? new Date(due).toLocaleString("en-GB") : undefined}><Icon name="clock" size={14} />{tr(s.text.replace(/\d+[mhd]$/, "").trim())} {s.text.match(/\d+[mhd]$/)?.[0]}</span>
}

export function Button({ kind = "secondary", icon, loading, compact, disabledReason, children, ...rest }: { kind?: "primary" | "secondary" | "tertiary" | "danger"; icon?: IconName; loading?: boolean; compact?: boolean; disabledReason?: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...rest} className={`ui-btn ${kind} ${compact ? "compact" : ""} ${rest.className || ""}`} title={rest.disabled && disabledReason ? disabledReason : rest.title} aria-busy={loading || undefined}>
      {loading ? <i className="ui-spin" /> : icon ? <Icon name={icon} size={16} /> : null}
      {children}
    </button>
  )
}

export type Segment = { label: string; value: number; tone: Tone }
/** KPI card: label, big value, trend vs last period, target, optional breakdown bar. The whole card opens the list. */
export function KpiCard({ label, value, unit, prev, goodWhen = "up", target, segments, icon, onClick, hint }: { label: string; value: number | string; unit?: string; prev?: number; goodWhen?: "up" | "down"; target?: string; segments?: Segment[]; icon?: IconName; onClick?: () => void; hint?: string }) {
  const n = typeof value === "number" ? value : Number.NaN
  const delta = prev !== undefined && !Number.isNaN(n) ? (prev === 0 ? (n === 0 ? 0 : 100) : Math.round(((n - prev) / Math.abs(prev)) * 100)) : undefined
  const dir = delta === undefined || delta === 0 ? "flat" : (delta > 0) === (goodWhen === "up") ? "good" : "bad"
  const total = segments?.reduce((s, x) => s + x.value, 0) || 0
  return (
    <button type="button" className="ui-kpi" onClick={onClick} title={hint || tr("Show these records")}>
      <span className="ui-kpi-label">{icon && <Icon name={icon} size={18} />}{tr(label)}</span>
      <span className="ui-kpi-value">{typeof value === "number" ? value.toLocaleString("en-US") : value}{unit && <small>{unit}</small>}</span>
      <span className="ui-kpi-meta">
        {delta !== undefined && <span className={`ui-trend ${dir}`}>{delta > 0 ? "▲" : delta < 0 ? "▼" : "■"} {Math.abs(delta)}% <small>{tr("vs last period")}</small></span>}
        {target && <span>{tr("Target")} {target}</span>}
      </span>
      {segments && total > 0 && (
        <>
          <span className="ui-stack" aria-hidden>{segments.filter((s) => s.value).map((s) => <i key={s.label} className={s.tone} style={{ width: `${(s.value / total) * 100}%` }} />)}</span>
          <span className="ui-legend">{segments.map((s) => <span key={s.label} style={{ ["--c" as string]: `var(--${s.tone === "mute" ? "line" : s.tone + "-600"})` }}>{tr(s.label)} {s.value}</span>)}</span>
        </>
      )}
    </button>
  )
}

/** Row actions behind a ⋯ button. */
export function RowMenu({ items, label = "More actions" }: { items: { label: string; onClick: () => void; danger?: boolean; icon?: IconName }[]; label?: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close)
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close) }
  }, [open])
  if (!items.length) return null
  return (
    <div className="ui-rowmenu" ref={ref}>
      <button type="button" aria-label={tr(label)} aria-haspopup="menu" aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen(!open) }}><Icon name="more" size={18} /></button>
      {open && (
        <div className="ui-menu" role="menu">
          {items.map((it) => <button key={it.label} role="menuitem" className={it.danger ? "danger" : ""} onClick={(e) => { e.stopPropagation(); setOpen(false); it.onClick() }}>{it.icon && <Icon name={it.icon} size={16} />}{tr(it.label)}</button>)}
        </div>
      )}
    </div>
  )
}

export type Need = { key: string; title: string; text?: string; tone?: Tone; due?: string; action: string; onClick: () => void }
/** "Needs you now": the user's own pending actions, first on every dashboard. */
export function NeedsYouNow({ items }: { items: Need[] }) {
  return (
    <section aria-label={tr("Needs you now")}>
      <div className="ui-section-title"><h2>{tr("Needs you now")}</h2>{items.length > 0 && <StatusBadge status="Pending" tone="warn" label={`${items.length} ${tr("waiting")}`} />}</div>
      {items.length ? (
        <div className="ui-needs">
          {items.map((n) => (
            <article key={n.key} className={`ui-need ${n.tone || ""}`}>
              <strong>{n.title}</strong>
              {n.text && <p>{n.text}</p>}
              {n.due && <SlaChip due={n.due} />}
              <Button kind="primary" compact onClick={n.onClick}>{n.action}</Button>
            </article>
          ))}
        </div>
      ) : <div className="ui-caught-up"><Icon name="check" size={18} /> {tr("You're all caught up")} ✓</div>}
    </section>
  )
}

export function EmptyState({ icon = "inbox", text, action }: { icon?: IconName; text: string; action?: ReactNode }) {
  return <div className="ui-empty"><Icon name={icon} size={28} /><p>{tr(text)}</p>{action}</div>
}

/** Workflow stepper: done ✓, current ●, waiting ○, returned ↺. Horizontal on desktop. */
export type Step = { label: string; who?: string; at?: string; state: "done" | "current" | "waiting" | "returned" }
export function Stepper({ steps, vertical }: { steps: Step[]; vertical?: boolean }) {
  return (
    <ol className={`ui-stepper ${vertical ? "vertical" : ""}`}>
      {steps.map((s, i) => (
        <li key={i} className={s.state}>
          <span aria-hidden>{s.state === "done" ? "✓" : s.state === "returned" ? "↺" : i + 1}</span>
          <div><strong>{tr(s.label)}</strong>{s.who && <small>{s.who}</small>}{s.at && <small>{s.at}</small>}</div>
          <em className="ui-visually-hidden">{tr(s.state)}</em>
        </li>
      ))}
    </ol>
  )
}

export function SectionTitle({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="ui-section-title"><h2>{tr(title)}</h2>{children}</div>
}
