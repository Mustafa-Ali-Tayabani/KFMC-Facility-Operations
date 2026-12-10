import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import Icon, { type IconName } from "../Icon"
import { t as tr } from "../i18n"

/**
 * One tab system (Round 3, part 3).
 * - line:      sections of a page. Sits in a white panel header; a straight 3px indicator slides to the active tab.
 * - segmented: view switches inside a card (List · Board, Breakfast · Lunch · Dinner). Max 4 segments.
 * - vertical:  settings / master data with many sections. Left list, content on the right (use <VerticalTabs>).
 * Every variant: role="tablist", arrow keys / Home / End, the active tab scrolled into view, never wraps or cuts a label.
 * Filter chips (All · Open · Overdue) are not tabs — they keep the chip style (.forms-filter).
 */
export type TabItem<K extends string = string> = { key: K; label: string; count?: number; overdue?: boolean; icon?: IconName; disabled?: boolean }
type Variant = "line" | "segmented" | "vertical"

/** Keeps a page's active tab in the URL: #Page?tab=key — Refresh and Back return to it. */
/** One value kept in the hash query (`#Page?name=value`); removed from the URL when it equals the fallback. */
export function useHashParam(name: string, fallback: string, valid: (v: string) => boolean = () => true): [string, (v: string) => void] {
  const read = () => {
    const v = new URLSearchParams(window.location.hash.split("?")[1] || "").get(name)
    return v && valid(v) ? v : fallback
  }
  const [value, setValue] = useState(read)
  useEffect(() => {
    const sync = () => setValue(read())
    window.addEventListener("hashchange", sync)
    window.addEventListener("popstate", sync)
    return () => { window.removeEventListener("hashchange", sync); window.removeEventListener("popstate", sync) }
  })
  const set = (v: string) => {
    setValue(v)
    const [page, q = ""] = window.location.hash.slice(1).split("?")
    const params = new URLSearchParams(q)
    if (v === fallback) params.delete(name)
    else params.set(name, v)
    const qs = params.toString()
    window.history.replaceState(window.history.state, "", `#${page}${qs ? `?${qs}` : ""}`)
  }
  return [value, set]
}

/** Active tab kept in the URL (`#Page?tab=key`), so refresh and shared links open the same tab. */
export function useTabParam<K extends string>(keys: readonly K[], fallback: K, name = "tab"): [K, (k: K) => void] {
  return useHashParam(name, fallback, (v) => keys.includes(v as K)) as unknown as [K, (k: K) => void]
}

export default function Tabs<K extends string>({ items, value, onChange, variant = "line", label, className = "" }: {
  items: (TabItem<K> | [K, string, number?])[]; value: K; onChange: (k: K) => void; variant?: Variant; label?: string; className?: string
}) {
  const list = items.map((i) => (Array.isArray(i) ? { key: i[0], label: i[1], count: i[2] } : i)) as TabItem<K>[]
  const ref = useRef<HTMLDivElement>(null)
  const [bar, setBar] = useState<{ left: number; width: number } | null>(null)

  // Slide the straight indicator under the active tab (line variant) and keep the active tab in view.
  useLayoutEffect(() => {
    const row = ref.current
    const el = row?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!row || !el) return
    if (variant === "line") setBar({ left: el.offsetLeft, width: el.offsetWidth })
    const r = row.getBoundingClientRect(), b = el.getBoundingClientRect()
    // Scroll the row only (never the page): scrollIntoView would also move the window vertically.
    if (variant !== "vertical" && b.left < r.left) row.scrollLeft -= r.left - b.left + 24
    else if (variant !== "vertical" && b.right > r.right) row.scrollLeft += b.right - r.right + 24
  }, [value, variant, list.length, list.map((i) => i.label + (i.count ?? "")).join("|")])
  useEffect(() => {
    if (variant !== "line") return
    const ro = new ResizeObserver(() => { const el = ref.current?.querySelector<HTMLElement>('[aria-selected="true"]'); if (el) setBar({ left: el.offsetLeft, width: el.offsetWidth }) })
    if (ref.current) ro.observe(ref.current)
    return () => ro.disconnect()
  }, [variant])

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const enabled = list.filter((i) => !i.disabled)
    const at = enabled.findIndex((i) => i.key === value)
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl"
    const fwd = variant === "vertical" ? "ArrowDown" : rtl ? "ArrowLeft" : "ArrowRight"
    const back = variant === "vertical" ? "ArrowUp" : rtl ? "ArrowRight" : "ArrowLeft"
    let next = -1
    if (e.key === fwd) next = (at + 1) % enabled.length
    else if (e.key === back) next = (at - 1 + enabled.length) % enabled.length
    else if (e.key === "Home") next = 0
    else if (e.key === "End") next = enabled.length - 1
    if (next < 0) return
    e.preventDefault()
    onChange(enabled[next].key)
    requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus())
  }

  return (
    <div ref={ref} role="tablist" aria-label={label ? tr(label) : undefined} aria-orientation={variant === "vertical" ? "vertical" : "horizontal"}
      className={`ui-tabs ${variant} ${variant !== "vertical" ? "ui-scroll-row" : ""} ${className}`} onKeyDown={onKey}>
      {list.map((i) => (
        <button key={i.key} type="button" role="tab" aria-selected={i.key === value} tabIndex={i.key === value ? 0 : -1} disabled={i.disabled}
          className={i.key === value ? "active" : ""} onClick={() => onChange(i.key)}>
          {i.icon && <Icon name={i.icon} size={15} />}
          <span>{tr(i.label)}</span>
          {i.count ? <b className={`ui-tab-count ${i.overdue ? "bad" : ""}`}>{i.count}</b> : null}
        </button>
      ))}
      {variant === "line" && bar && <i className="ui-tab-bar" aria-hidden style={{ left: bar.left, width: bar.width }} />}
    </div>
  )
}

/** Vertical tabs: list on the left (right in RTL), the active section's content beside it. */
export function VerticalTabs<K extends string>({ items, value, onChange, label, children }: { items: (TabItem<K> | [K, string, number?])[]; value: K; onChange: (k: K) => void; label?: string; children: ReactNode }) {
  return (
    <div className="ui-vtabs">
      <Tabs variant="vertical" items={items} value={value} onChange={onChange} label={label} />
      <div className="ui-vtabs-panel" role="tabpanel">{children}</div>
    </div>
  )
}
