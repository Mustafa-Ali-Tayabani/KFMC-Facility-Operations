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
/**
 * KPI card (KFMC theme): label top-start, tinted icon tile top-end, big value, optional breakdown bar,
 * and a trend chip ("+3.3%" vs the previous period). `featured` tints the card for the one KPI that leads the page.
 */
export type TileTone = "blue" | "green" | "gold" | "red" | "grey"
export function KpiCard({ label, value, unit, prev, goodWhen = "up", target, segments, icon, onClick, hint, featured, tile = "blue", period = "vs last period" }: { label: string; value: number | string; unit?: string; prev?: number; goodWhen?: "up" | "down"; target?: string; segments?: Segment[]; icon?: IconName; onClick?: () => void; hint?: string; featured?: boolean; tile?: TileTone; period?: string }) {
  const n = typeof value === "number" ? value : Number(String(value).replace(/[^\d.-]/g, ""))
  const delta = prev !== undefined && Number.isFinite(n) ? (prev === 0 ? (n === 0 ? 0 : 100) : ((n - prev) / Math.abs(prev)) * 100) : undefined
  const dir = delta === undefined || Math.abs(delta) < 0.05 ? "flat" : (delta > 0) === (goodWhen === "up") ? "good" : "bad"
  const total = segments?.reduce((s, x) => s + x.value, 0) || 0
  return (
    <button type="button" className={`ui-kpi ${featured ? "featured" : ""}`} onClick={onClick} title={hint || tr("Show these records")}>
      <span className="ui-kpi-head">
        <span className="ui-kpi-label">{tr(label)}</span>
        {icon && <span className={`ui-tile ${featured ? "solid" : tile}`}><Icon name={icon} size={20} /></span>}
      </span>
      <span className="ui-kpi-value">{typeof value === "number" ? value.toLocaleString("en-US") : value}{unit && <small>{unit}</small>}</span>
      {segments && total > 0 && (
        <>
          <span className="ui-stack" aria-hidden>{segments.filter((s) => s.value).map((s) => <i key={s.label} className={s.tone} style={{ width: `${(s.value / total) * 100}%` }} />)}</span>
          <span className="ui-legend">{segments.map((s) => <span key={s.label} style={{ ["--c" as string]: `var(--${s.tone === "mute" ? "line" : s.tone + "-600"})` }}>{tr(s.label)} {s.value}</span>)}</span>
        </>
      )}
      {(target || delta !== undefined) && (
        <span className="ui-kpi-foot">
          {target ? <span className="ui-kpi-target">{tr("Target")} {target.split(" · ").map((x) => tr(x)).join(" · ")}</span> : <span />}
          {delta !== undefined && <span className="ui-trend-wrap"><span className={`ui-trend-chip ${dir}`}>{delta > 0 ? "+" : delta < 0 ? "−" : "±"}{Math.abs(delta).toFixed(1)}%</span><small>{tr(period)}</small></span>}
        </span>
      )}
    </button>
  )
}

/** Highlight card: the user's next step, with a status chip, title, when/where line and two buttons. */
export function HighlightCard({ chip, chipTone = "info", title, lines, icon = "calendar", primary, secondary }: { chip: string; chipTone?: Tone; title: string; lines: { icon: IconName; text: string }[]; icon?: IconName; primary: { label: string; onClick: () => void }; secondary?: { label: string; onClick: () => void } }) {
  return (
    <article className="ui-highlight">
      <span className="ui-highlight-art"><Icon name={icon} size={28} /></span>
      <div className="ui-highlight-body">
        <StatusBadge status={chip} tone={chipTone} />
        <h2>{title}</h2>
        <p>{lines.map((l, i) => <span key={i}><Icon name={l.icon} size={16} />{l.text}</span>)}</p>
      </div>
      <div className="ui-highlight-actions">
        {secondary && <Button kind="secondary" onClick={secondary.onClick}>{secondary.label}</Button>}
        <Button kind="primary" onClick={primary.onClick}>{primary.label}</Button>
      </div>
    </article>
  )
}

/** Stat tile with a status word (Normal / High / Low): readings such as cold-room temperatures. */
export function StatTile({ label, value, unit, status, tone, icon = "activity", onClick }: { label: string; value: string | number; unit?: string; status: string; tone: Tone; icon?: IconName; onClick?: () => void }) {
  return (
    <button type="button" className="ui-stat" onClick={onClick}>
      <span className={`ui-tile ${tone === "bad" ? "red" : tone === "warn" ? "gold" : tone === "ok" ? "green" : "blue"}`}><Icon name={icon} size={18} /></span>
      <span className="ui-stat-label">{tr(label)}</span>
      <span className="ui-stat-value">{value}{unit && <small>{unit}</small>}</span>
      <span className={`ui-stat-status ${tone}`}>{tr(status)}</span>
    </button>
  )
}

/** Panel: white card with a title row and an optional action (View all link, filter pill or menu). */
export function Panel({ title, action, children, className = "" }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`ui-panel ${className}`}>
      <header className="ui-panel-head"><h2>{tr(title)}</h2>{action}</header>
      {children}
    </section>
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
/** "Needs you now": the first item is the highlight card (your next step), the rest follow as small cards. */
export function NeedsYouNow({ items }: { items: Need[] }) {
  const [first, ...rest] = items
  return (
    <section aria-label={tr("Needs you now")} className="ui-needs-wrap">
      <div className="ui-section-title"><h2>{tr("Needs you now")}</h2>{items.length > 0 && <StatusBadge status="Pending" tone="warn" label={`${items.length} ${tr("waiting")}`} />}</div>
      {first ? (
        <>
          <HighlightCard chip={first.tone === "bad" ? "Overdue" : "Due today"} chipTone={first.tone === "bad" ? "bad" : "warn"} title={first.title} icon={first.tone === "bad" ? "alert" : "clipboard"}
            lines={[...(first.text ? [{ icon: "report" as IconName, text: first.text }] : []), { icon: "clock" as IconName, text: first.due ? new Date(first.due).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : tr("Today") }]}
            primary={{ label: first.action, onClick: first.onClick }} />
          {rest.length > 0 && (
            <div className="ui-needs">
              {rest.map((n) => (
                <article key={n.key} className={`ui-need ${n.tone || ""}`}>
                  <span className={`ui-tile ${n.tone === "bad" ? "red" : "gold"}`}><Icon name={n.tone === "bad" ? "alert" : "clipboard"} size={18} /></span>
                  <div><strong>{n.title}</strong>{n.text && <p>{n.text}</p>}{n.due && <SlaChip due={n.due} />}</div>
                  <Button kind="secondary" compact onClick={n.onClick}>{n.action}</Button>
                </article>
              ))}
            </div>
          )}
        </>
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

/** "You have 3 approvals and 1 overdue task today", with singular forms and the zero cases. */
export const homeSentence = (a: number, o: number) =>
  !a && !o ? tr("Nothing is waiting for you today")
  : !o ? tr(a === 1 ? "You have 1 item waiting for you today" : "You have {a} items waiting for you today", { a })
  : !a ? tr(o === 1 ? "You have 1 overdue task today" : "You have {o} overdue tasks today", { o })
  : tr("You have {a} items waiting and {o} overdue tasks today", { a, o }).replace(/^You have 1 items/, "You have 1 item").replace(/ 1 overdue tasks/, " 1 overdue task")
