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
/** "Pending" badge for any value KFMC has not confirmed yet: one word, the explanation in the tooltip. */
export function PendingBadge({ what }: { what?: string }) {
  return <span className="ui-badge warn ui-pending" title={what ? `${tr(what)} · ${tr("Value to be confirmed by KFMC")}` : tr("Value to be confirmed by KFMC")}>{tr("Pending")}</span>
}
/** Strips the "Pending KFMC confirmation" wording from a label; returns the clean text and whether it was pending. */
export const splitPending = (text: string) => {
  const pending = /pending kfmc( confirmation)?/i.test(text)
  return { text: text.replace(/\s*[·(—-]?\s*\(?pending kfmc( confirmation)?\)?\s*/gi, " ").replace(/\s*·\s*$/, "").trim(), pending }
}
/**
 * Trend chip rules (polish A6): whole numbers; "New" when the last period was 0; no chip when the base
 * was under 5 items (too small to compare) or when nothing changed.
 */
export function trendOf(value: number, prev: number | undefined, goodWhen: "up" | "down" = "up"): { text: string; dir: "good" | "bad" | "flat" | "new" } | null {
  if (prev === undefined || !Number.isFinite(value)) return null
  if (prev === 0) return value > 0 ? { text: tr("New"), dir: "new" } : null
  if (Math.abs(prev) < 5) return null
  const pct = Math.round(((value - prev) / Math.abs(prev)) * 100)
  if (!pct) return null
  return { text: `${pct > 0 ? "+" : "−"}${Math.abs(pct)}%`, dir: (pct > 0) === (goodWhen === "up") ? "good" : "bad" }
}
/**
 * The one KPI card (KFMC theme, polish A2): label and icon tile on top, value, an optional note,
 * breakdown bar, target and trend chip. `selected` gives the blue ring when the card filters a list.
 */
export function KpiCard({ label, value, unit, prev, goodWhen = "up", target, segments, icon, onClick, hint, featured, tile = "blue", period = "vs last period", selected, note, pending }: { label: string; value: number | string; unit?: string; prev?: number; goodWhen?: "up" | "down"; target?: string; segments?: Segment[]; icon?: IconName; onClick?: () => void; hint?: string; featured?: boolean; tile?: TileTone; period?: string; selected?: boolean; note?: string; pending?: boolean }) {
  const n = typeof value === "number" ? value : Number(String(value).replace(/[^\d.-]/g, ""))
  const trend = trendOf(n, prev, goodWhen)
  const total = segments?.reduce((s, x) => s + x.value, 0) || 0
  const tgt = target ? splitPending(target) : undefined
  const isPending = pending || tgt?.pending
  const shown = value === "" || value === null || value === undefined || value === "—" ? 0 : value
  return (
    <button type="button" className={`ui-kpi ${featured ? "featured" : ""} ${selected ? "selected" : ""}`} aria-pressed={onClick && selected !== undefined ? !!selected : undefined} onClick={onClick} title={hint || tr("Show these records")}>
      <span className="ui-kpi-head">
        <span className="ui-kpi-label">{tr(label)}</span>
        {icon && <span className={`ui-tile ${featured ? "solid" : tile}`}><Icon name={icon} size={20} /></span>}
      </span>
      <span className="ui-kpi-value">{typeof shown === "number" ? shown.toLocaleString("en-US") : shown}{unit && <small>{" "}{unit}</small>}</span>
      {note && <span className="ui-kpi-note">{tr(note)}</span>}
      {segments && total > 0 && (
        <>
          <span className="ui-stack" aria-hidden>{segments.filter((s) => s.value).map((s) => <i key={s.label} className={s.tone} style={{ width: `${(s.value / total) * 100}%` }} />)}</span>
          <span className="ui-legend">{segments.map((s) => <span key={s.label} style={{ ["--c" as string]: `var(--${s.tone === "mute" ? "line" : s.tone + "-600"})` }}>{tr(s.label)} {s.value}</span>)}</span>
        </>
      )}
      {(tgt?.text || trend || isPending) && (
        <span className="ui-kpi-foot">
          <span className="ui-kpi-target">{tgt?.text ? `${tr("Target")} ${tr(tgt.text)}` : ""}{isPending && <PendingBadge what={label} />}</span>
          {trend && <span className="ui-trend-wrap"><span className={`ui-trend-chip ${trend.dir}`}>{trend.text}</span>{trend.dir !== "new" && <small>{tr(period)}</small>}</span>}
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
      <span className="ui-stat-value">{value}{unit && <small>{" "}{unit}</small>}</span>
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

export type Need = { key: string; title: string; text?: string; tone?: Tone; due?: string; action: string; onClick: () => void; count?: number; overdue?: number }
/** How many items the "Needs you now" cards stand for: the greeting and the badge use this same number. */
export const needsTotal = (items: Need[]) => items.reduce((n, x) => n + (x.count ?? 1), 0)
export const needsOverdue = (items: Need[]) => items.reduce((n, x) => n + (x.overdue ?? 0), 0)
/**
 * "Needs you now" (polish A12): one card fills the row; two or three share it in equal widths; more
 * than three show the first three and a "View all" link. Nothing renders when nothing is waiting
 * unless `showEmpty` is set (dashboards), so a task page never says "all caught up" above open work.
 */
export function NeedsYouNow({ items, showEmpty = true, onViewAll }: { items: Need[]; showEmpty?: boolean; onViewAll?: () => void }) {
  if (!items.length && !showEmpty) return null
  const total = needsTotal(items)
  const shown = items.slice(0, 3)
  const [first] = items
  return (
    <section aria-label={tr("Needs you now")} className="ui-needs-wrap">
      <div className="ui-section-title"><h2>{tr("Needs you now")}</h2>{items.length > 0 && <StatusBadge status="Pending" tone="warn" label={`${total} ${tr("waiting")}`} />}{items.length > 3 && onViewAll && <button type="button" className="ui-link" onClick={onViewAll}>{tr("View all")}</button>}</div>
      {items.length === 1 ? (
        <HighlightCard chip={first.tone === "bad" ? "Overdue" : "Due today"} chipTone={first.tone === "bad" ? "bad" : "warn"} title={first.title} icon={first.tone === "bad" ? "alert" : "clipboard"}
          lines={[...(first.text ? [{ icon: "report" as IconName, text: first.text }] : []), { icon: "clock" as IconName, text: first.due ? fmtDateTime(first.due) : tr("Today") }]}
          primary={{ label: first.action, onClick: first.onClick }} />
      ) : items.length ? (
        <div className={`ui-needs n${shown.length}`}>
          {shown.map((n, i) => (
            <article key={n.key} className={`ui-need ${n.tone || ""} ${i === 0 ? "first" : ""}`}>
              <span className={`ui-tile ${n.tone === "bad" ? "red" : "gold"}`}><Icon name={n.tone === "bad" ? "alert" : "clipboard"} size={18} /></span>
              <div><StatusBadge status={n.tone === "bad" ? "Overdue" : "Due today"} tone={n.tone === "bad" ? "bad" : "warn"} /><strong>{n.title}</strong>{n.text && <p>{n.text}</p>}{n.due && <SlaChip due={n.due} />}</div>
              <Button kind={i === 0 ? "primary" : "secondary"} compact onClick={n.onClick}>{n.action}</Button>
            </article>
          ))}
        </div>
      ) : <div className="ui-caught-up"><Icon name="check" size={18} /> {tr("You're all caught up")}</div>}
    </section>
  )
}

/** Every table sits in a TableWrap: horizontal scroll, sticky first / last column, edge shadow (ui/hscroll.ts),
 *  and on phones one card per row with the column header above each value. */
export function TableWrap({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`forms-table-wrap ${className}`.trim()}>{children}</div>
}
export function EmptyState({ icon = "inbox", text, action }: { icon?: IconName; text: string; action?: ReactNode }) {
  return <div className="ui-empty"><Icon name={icon} size={28} /><p>{tr(text)}</p>{action}</div>
}

/** Workflow stepper: done ✓, current ●, waiting ○, returned ↺. Horizontal on desktop. */
export type Step = { label: string; who?: string; at?: string; state: "done" | "current" | "waiting" | "returned" ; title?: string }
export function Stepper({ steps, vertical }: { steps: Step[]; vertical?: boolean }) {
  return (
    <ol className={`ui-stepper ${vertical ? "vertical" : ""}`}>
      {steps.map((s, i) => (
        <li key={i} className={s.state} title={s.title ? tr(s.title) : undefined}>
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

/* ───────────── Dates, times and counts (polish A6): one format everywhere ───────────── */
const isArabic = () => document.documentElement.lang === "ar" || document.documentElement.dir === "rtl"
const loc = () => (isArabic() ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB")
const asDate = (d: string | Date) => (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00`) : new Date(d))
/** "10 Dec 2026" */
export const fmtDate = (d?: string | Date | null) => { if (!d) return "—"; const x = asDate(d); return isNaN(x.getTime()) ? String(d) : x.toLocaleDateString(loc(), { day: "numeric", month: "short", year: "numeric" }).replace(/ /g, "\u00a0") }
/** "13:39" */
export const fmtTime = (d?: string | Date | null) => { if (!d) return "—"; const x = asDate(d); return isNaN(x.getTime()) ? String(d) : x.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }) }
/** "10 Dec 2026, 13:39" */
export const fmtDateTime = (d?: string | Date | null) => (d ? `${fmtDate(d)}, ${fmtTime(d)}` : "—")
/** "1 task", "3 tasks" (English) — the Arabic dictionary carries the counted forms. */
export const plural = (n: number, one: string, many?: string) => `${n.toLocaleString("en-US")} ${tr(n === 1 ? one : many || `${one}s`)}`

/** Date field (polish A6): shows "10 Dec 2026" and opens the browser's calendar; no native date text on screen. */
export function DateField({ value, onChange, min, max, label, className = "" }: { value: string; onChange: (v: string) => void; min?: string; max?: string; label?: string; className?: string }) {
  const ref = useRef<HTMLInputElement>(null)
  const open = () => { const el = ref.current; if (!el) return; try { el.showPicker() } catch { el.focus(); el.click() } }
  return (
    <span className={`ui-datefield ${className}`}>
      <button type="button" onClick={open} aria-label={label ? `${tr(label)}: ${fmtDate(value)}` : fmtDate(value)}><Icon name="calendar" size={16} /><span>{value ? fmtDate(value) : tr("Pick a date")}</span></button>
      <input ref={ref} type="date" tabIndex={-1} aria-hidden="true" value={value} min={min} max={max} onChange={(e) => onChange(e.target.value)} />
    </span>
  )
}

/** Greeting line from the "Needs you now" list: "You have 19 items waiting for you today · 3 overdue". */
export const homeSentence = (total: number, overdue = 0) =>
  !total ? tr("Nothing is waiting for you today")
  : `${tr(total === 1 ? "You have 1 item waiting for you today" : "You have {a} items waiting for you today", { a: total })}${overdue ? ` · ${overdue} ${tr("overdue")}` : ""}`

/** Shown when a link opens a page this role can't see (A11). */
export function NoAccess({ page, onClose }: { page: string; onClose: () => void }) {
  return (
    <div className="ui-noaccess" role="status">
      <Icon name="shield" size={18} />
      <div><strong>{tr("No access")}</strong><span>{tr("Your role can't open “{page}”. You're on your home page instead.", { page: tr(page) })}</span></div>
      <button type="button" className="ui-noaccess-x" aria-label={tr("Close")} onClick={onClose}><Icon name="close" size={16} /></button>
    </div>
  )
}
