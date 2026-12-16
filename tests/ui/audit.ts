/**
 * The page checks of Round 3 §5.2, run inside the browser on every role × page × viewport ×
 * language × data state. Returns one line per problem (empty = pass). Console errors are
 * collected by the spec itself.
 */
export type AuditOptions = { lang: "en" | "ar"; mobile: boolean; uiKeys: string[] }

export function auditPage({ lang, mobile, uiKeys }: AuditOptions): string[] {
  const out: string[] = []
  const add = (kind: string, el: Element | null, detail = "") => {
    const where = el ? describe(el) : ""
    out.push(`${kind}${where ? ` @ ${where}` : ""}${detail ? ` — ${detail}` : ""}`)
  }
  function describe(el: Element): string {
    const parts: string[] = []
    for (let e: Element | null = el, i = 0; e && i < 3; e = e.parentElement, i++) {
      const cls = [...e.classList].slice(0, 2).join(".")
      parts.unshift(`${e.tagName.toLowerCase()}${cls ? "." + cls : ""}`)
    }
    const text = (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40)
    return `${parts.join(" > ")}${text ? ` "${text}"` : ""}`
  }
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) return false
    const s = getComputedStyle(el)
    return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05
  }
  /** Print views, the language switch and screen-reader text are out of scope. */
  const SKIP = "script,style,noscript,[data-bilingual],.hx-print,.forms-print,.print-only,.sr-only,.visually-hidden,[aria-hidden='true'],.m-drawer:not(.open),.ui-print"
  const root = document.body

  // 1 · Horizontal page scroll.
  const se = document.scrollingElement || document.documentElement
  if (se.scrollWidth > se.clientWidth + 1) add("horizontal page scroll", null, `${se.scrollWidth} > ${se.clientWidth}`)

  // Text nodes on screen.
  const texts: { node: Text; el: Element }[] = []
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
    const el = n.parentElement
    if (!el || !n.nodeValue?.trim() || el.closest(SKIP) || !visible(el)) continue
    texts.push({ node: n, el })
  }

  // 2 · Text under 12px.
  const small = new Set<Element>()
  for (const { el } of texts) {
    const fs = parseFloat(getComputedStyle(el).fontSize)
    if (fs < 11.5 && !small.has(el)) {
      small.add(el)
      if (small.size <= 5) add("text under 12px", el, `${fs}px`)
    }
  }
  if (small.size > 5) add("text under 12px", null, `${small.size - 5} more elements`)

  // 3 · Language: Arabic in English mode; untranslated UI strings in Arabic mode.
  const AR = /[؀-ۿ]/
  if (lang === "en") {
    for (const { node, el } of texts) if (AR.test(node.nodeValue!)) add("Arabic text in English mode", el)
    document.querySelectorAll("[placeholder],[title],[aria-label]").forEach((e) => {
      if (e.closest(SKIP)) return
      for (const a of ["placeholder", "title", "aria-label"]) {
        const v = e.getAttribute(a)
        if (v && AR.test(v)) add(`Arabic ${a} in English mode`, e, v.slice(0, 40))
      }
    })
  } else {
    const keys = new Set(uiKeys)
    const seen = new Set<string>()
    // Ordinary English words (lower-case runs). Names, codes, units and refs are capitalised or carry digits.
    const SENTENCE = /(^|[^A-Za-z])[a-z]{3,}( [a-z]{2,}){2,}/
    // Short labels: two or more Latin words with at least one ordinary lower-case word ("Add bill", "All months").
    const label = (t: string) => { const w = t.split(/\s+/).filter((x) => /[A-Za-z]/.test(x)); return w.length >= 2 && w.some((x) => /^[a-z]{3,}[.,:;]?$/.test(x)) }
    for (const { node, el } of texts) {
      const t = node.nodeValue!.trim()
      if (seen.has(t)) continue
      // Mixed text: the English left after the Arabic parts are removed must not read as a sentence.
      const rest = AR.test(t) ? t.replace(/[؀-ۿ][؀-ۿ\s\d.,:;()·—\-«»"']*/g, " | ") : ""
      const bad = AR.test(t) ? rest.split(" | ").some((p) => SENTENCE.test(p.trim())) : keys.has(t) || SENTENCE.test(t) || label(t)
      if (bad) {
        seen.add(t)
        add("untranslated in Arabic mode", el, t.slice(0, 200))
      }
    }
  }

  // 4 · Elements sticking out of their card.
  const isCard = (e: Element) => {
    const s = getComputedStyle(e)
    return parseFloat(s.borderTopLeftRadius) >= 8 && s.backgroundColor !== "rgba(0, 0, 0, 0)" && s.backgroundColor !== "transparent" && (e as HTMLElement).offsetWidth >= 120
  }
  let sticking = 0
  root.querySelectorAll<HTMLElement>(".ops-content *, .ops-main *, main *").forEach((el) => {
    if (sticking > 8 || el.closest(SKIP) || !visible(el)) return
    const r = el.getBoundingClientRect()
    for (let p = el.parentElement; p && p !== root; p = p.parentElement) {
      const s = getComputedStyle(p)
      if (/(auto|scroll|hidden|clip)/.test(s.overflowX)) return // clipped or scrollable on purpose
      if (getComputedStyle(el).position === "fixed") return
      if (s.position === "absolute" || s.position === "fixed") return // popovers and menus
      if (isCard(p)) {
        const c = p.getBoundingClientRect()
        const over = Math.max(r.right - c.right, c.left - r.left)
        if (over > 2) {
          sticking++
          add("sticks out of its card", el, `${Math.round(over)}px`)
        }
        return
      }
    }
  })

  // 5 · Ellipsis on titles, descriptions and nav labels (never) and elsewhere (only with a tooltip).
  const truncated = (e: Element) => {
    const s = getComputedStyle(e)
    const he = e as HTMLElement
    return (s.textOverflow === "ellipsis" && he.scrollWidth > he.clientWidth + 1) || (s.webkitLineClamp !== "none" && s.webkitLineClamp !== "" && he.scrollHeight > he.clientHeight + 2)
  }
  root.querySelectorAll("h1, h2, .ops-topbar p, [class*='page-desc'], [class*='subtitle'], .ops-sidebar nav button *, .m-tabbar b").forEach((e) => {
    if (!e.closest(SKIP) && visible(e) && truncated(e)) add("title, description or nav label cut off", e)
  })
  let noTip = 0
  root.querySelectorAll<HTMLElement>("*").forEach((e) => {
    if (noTip > 5 || e.closest(SKIP) || e.matches("h1, h2") || !truncated(e) || !visible(e)) return
    if (e.closest("[title]") || e.querySelector("[title]")) return
    noTip++
    add("ellipsis without a title tooltip", e)
  })

  // 6 · Images that failed to load.
  root.querySelectorAll("img").forEach((img) => {
    if (img.closest(SKIP)) return
    if (img.complete && img.naturalWidth === 0 && img.getAttribute("src")) add("image failed to load", img, img.getAttribute("src")!.slice(0, 60))
  })

  // 7 · Buttons without a label.
  root.querySelectorAll("button, [role='button'], a[href]").forEach((b) => {
    if (b.closest(SKIP) || !visible(b)) return
    const label = (b.textContent || "").trim() || b.getAttribute("aria-label") || b.getAttribute("title") || b.getAttribute("aria-labelledby") || b.querySelector("img[alt]")?.getAttribute("alt")
    if (!label) add("button without a label", b)
  })

  // 8 · Tables: inside a TableWrap; never on a phone.
  root.querySelectorAll("table").forEach((t) => {
    if (t.closest(SKIP) || !visible(t)) return
    if (mobile && window.innerWidth < 768) {
      if (getComputedStyle(t).display === "table") add("table on a phone screen (use a card list)", t)
    }
    else if (!t.closest(".forms-table-wrap, .ui-table-wrap, .cal-scroll")) add("table outside TableWrap", t)
  })

  return out
}
