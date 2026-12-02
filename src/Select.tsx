/**
 * Searchable drop-in replacement for <select>.
 * Takes the same <option> / <optgroup> children and calls onChange with { target: { value } },
 * so existing handlers (e.target.value) keep working. Typing filters the options:
 * every word must match, in any order, in English or Arabic (diacritics and alef/teh-marbuta
 * variants are ignored). Arrow keys, Enter and Esc work; the list renders in a portal so it
 * is never clipped by tables, panels or modals.
 */
import { Children, Fragment, isValidElement, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { arOf, isAr, t } from "./i18n"

/** Option text as shown: Arabic when the app is in Arabic and a translation exists (values stay English). */
const shown = (label: string) => (isAr() && arOf(label)) || label

type Opt = { value: string; label: string; group?: string; disabled?: boolean; index: number }
type ChangeEventLike = { target: { value: string; name?: string }; currentTarget: { value: string; name?: string } }
type Props = {
  value?: string | number
  defaultValue?: string | number
  onChange?: (event: ChangeEventLike) => void
  children?: ReactNode
  disabled?: boolean
  className?: string
  style?: CSSProperties
  id?: string
  name?: string
  title?: string
  required?: boolean
  autoFocus?: boolean
  onBlur?: () => void
  "aria-label"?: string
  "aria-invalid"?: boolean
}

const textOf = (n: ReactNode): string =>
  typeof n === "string" || typeof n === "number" ? String(n) : Array.isArray(n) ? n.map(textOf).join("") : isValidElement(n) ? textOf((n.props as { children?: ReactNode }).children) : ""

function collect(children: ReactNode, group: string | undefined, out: Opt[]) {
  Children.forEach(children, (c) => {
    if (!isValidElement(c)) return
    const p = c.props as { value?: string | number; children?: ReactNode; label?: string; disabled?: boolean }
    if (c.type === "option") {
      const label = textOf(p.children)
      out.push({ value: p.value !== undefined ? String(p.value) : label, label, group, disabled: !!p.disabled, index: out.length })
    } else if (c.type === "optgroup") collect(p.children, p.label, out)
    else if (c.type === Fragment) collect(p.children, group, out)
  })
  return out
}

/** Lower-case, strip Latin and Arabic diacritics, unify alef / teh marbuta / alef maqsura, treat punctuation as spaces. */
export const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ًͯ-ٰٟ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[·\-_/,.()|:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()

export function rank(options: Opt[], query: string): Opt[] {
  const q = normalize(query)
  if (!q) return options
  const tokens = q.split(" ")
  return options
    .map((o) => {
      const label = normalize(o.label)
      const hay = `${label} ${normalize(arOf(o.label) || "")} ${normalize(o.group || "")} ${normalize(o.value)}`
      if (!tokens.every((t) => hay.includes(t))) return null
      const words = label.split(" ")
      const score = label.startsWith(q) ? 0 : words.some((w) => w.startsWith(tokens[0])) ? 1 : tokens.every((t) => label.includes(t)) ? 2 : 3
      return { o, score }
    })
    .filter((x): x is { o: Opt; score: number } => !!x)
    .sort((a, b) => a.score - b.score || a.o.index - b.o.index)
    .map((x) => x.o)
}

function Highlight({ text, query }: { text: string; query: string }) {
  const tokens = query.toLowerCase().split(/\s+/).filter((t) => t.length > 0)
  if (!tokens.length) return <>{text}</>
  const lower = text.toLowerCase()
  const marks: [number, number][] = []
  tokens.forEach((t) => {
    const i = lower.indexOf(t)
    if (i >= 0) marks.push([i, i + t.length])
  })
  if (!marks.length) return <>{text}</>
  marks.sort((a, b) => a[0] - b[0])
  const parts: ReactNode[] = []
  let at = 0
  marks.forEach(([s, e], k) => {
    if (s < at) return
    parts.push(text.slice(at, s), <mark key={k}>{text.slice(s, e)}</mark>)
    at = e
  })
  parts.push(text.slice(at))
  return <>{parts}</>
}

export default function Select({ value, defaultValue, onChange, children, disabled, className, style, id, name, title, autoFocus, onBlur, ...aria }: Props) {
  const options = useMemo(() => collect(children, undefined, []), [children])
  const [inner, setInner] = useState(String(defaultValue ?? options[0]?.value ?? ""))
  const current = value !== undefined ? String(value) : inner
  const selected = options.find((o) => o.value === current) || options[0]
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const [pos, setPos] = useState<CSSProperties>({})
  const trigger = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const listId = useId()
  const results = useMemo(() => rank(options, query), [options, query])
  const longest = useMemo(() => Math.min(32, Math.max(4, ...options.map((o) => o.label.length))), [options])

  const place = () => {
    const r = trigger.current?.getBoundingClientRect()
    if (!r) return
    const below = window.innerHeight - r.bottom
    const up = below < 240 && r.top > below
    const maxHeight = Math.max(160, Math.min(340, (up ? r.top : below) - 16))
    const width = Math.min(Math.max(r.width, 240), window.innerWidth - 16)
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8))
    setPos(up ? { left, width, bottom: window.innerHeight - r.top + 4, maxHeight } : { left, width, top: r.bottom + 4, maxHeight })
  }
  const openList = (initial = "") => {
    if (disabled) return
    setQuery(initial)
    setActive(Math.max(0, options.findIndex((o) => o.value === current)))
    place()
    setOpen(true)
  }
  const close = (focusTrigger = true) => {
    setOpen(false)
    setQuery("")
    if (focusTrigger) trigger.current?.focus()
    onBlur?.()
  }
  const choose = (o?: Opt) => {
    if (!o || o.disabled) return
    if (value === undefined) setInner(o.value)
    if (o.value !== current) onChange?.({ target: { value: o.value, name }, currentTarget: { value: o.value, name } })
    close()
  }

  useLayoutEffect(() => {
    if (!open) return
    search.current?.focus()
  }, [open])
  useEffect(() => {
    if (autoFocus) trigger.current?.focus()
  }, [autoFocus])
  useEffect(() => {
    if (!open) return
    const outside = (e: MouseEvent) => {
      const t = e.target as Node
      if (!pop.current?.contains(t) && !trigger.current?.contains(t)) close(false)
    }
    const reposition = (e: Event) => {
      if (pop.current?.contains(e.target as Node)) return
      place()
    }
    document.addEventListener("mousedown", outside)
    window.addEventListener("scroll", reposition, true)
    window.addEventListener("resize", place)
    return () => {
      document.removeEventListener("mousedown", outside)
      window.removeEventListener("scroll", reposition, true)
      window.removeEventListener("resize", place)
    }
  }, [open])
  useEffect(() => setActive(0), [query])
  useEffect(() => {
    if (!open) return
    pop.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" })
  }, [active, open])

  const onTriggerKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
      e.preventDefault()
      openList()
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault()
      openList(e.key)
    }
  }
  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const enabled = results.filter((o) => !o.disabled)
    if (e.key === "ArrowDown") {
      e.preventDefault()
      setActive((a) => Math.min(results.length - 1, a + 1))
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      setActive((a) => Math.max(0, a - 1))
    } else if (e.key === "Enter") {
      e.preventDefault()
      choose(results[active]?.disabled ? enabled[0] : results[active])
    } else if (e.key === "Escape") {
      e.preventDefault()
      close()
    } else if (e.key === "Tab") close(false)
  }

  let lastGroup: string | undefined
  return (
    <>
      <button
        type="button"
        ref={trigger}
        id={id}
        title={title || selected?.label}
        className={`ss-trigger ${className || ""} ${open ? "ss-open" : ""}`}
        style={{ minWidth: `min(100%, calc(${longest}ch * 0.62 + 34px))`, ...style }}
        disabled={disabled}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={aria["aria-label"]}
        aria-invalid={aria["aria-invalid"]}
        onClick={() => (open ? close() : openList())}
        onKeyDown={onTriggerKey}
      >
        <span className="ss-value">{shown(selected?.label ?? "")}</span>
      </button>
      {name && <input type="hidden" name={name} value={current} />}
      {open &&
        createPortal(
          <div className="ss-pop" ref={pop} style={{ position: "fixed", ...pos }} onMouseDown={(e) => e.target !== search.current && e.preventDefault()}>
            <div className="ss-search">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input
                ref={search}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onSearchKey}
                placeholder={t(options.length === 1 ? "Search 1 option…" : "Search {n} options…", { n: options.length })}
                aria-label={t("Search options")}
                aria-controls={listId}
                aria-activedescendant={results[active] ? `${listId}-${active}` : undefined}
              />
              {query && <button type="button" className="ss-clear" onClick={() => { setQuery(""); search.current?.focus() }} aria-label={t("Clear search")}>×</button>}
            </div>
            <ul className="ss-list" id={listId} role="listbox">
              {results.map((o, i) => {
                const header = !query && o.group && o.group !== lastGroup ? o.group : null
                lastGroup = o.group
                return (
                  <li key={`${o.group || ""}-${o.value}-${o.index}`} role="presentation">
                    {header && <div className="ss-group">{header}</div>}
                    <div
                      id={`${listId}-${i}`}
                      data-i={i}
                      role="option"
                      aria-selected={o.value === current}
                      aria-disabled={o.disabled}
                      className={`ss-option ${i === active ? "active" : ""} ${o.value === current ? "selected" : ""} ${o.disabled ? "disabled" : ""}`}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => choose(o)}
                    >
                      <span><Highlight text={shown(o.label) || " "} query={query} /></span>
                      {query && o.group && <small>{o.group}</small>}
                      {o.value === current && <b aria-hidden="true">✓</b>}
                    </div>
                  </li>
                )
              })}
              {!results.length && <li className="ss-empty">{t("No match for “{q}”", { q: query })}</li>}
            </ul>
          </div>,
          document.body,
        )}
    </>
  )
}
