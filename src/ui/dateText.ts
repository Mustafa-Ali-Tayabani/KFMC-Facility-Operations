import { fmtDate, fmtTime } from "./index"
import { arOf, isAr } from "../i18n"

/**
 * Display-layer date formatting (polish round 2, A6). Many records keep dates as ISO strings
 * ("2026-12-10", "2026-12-10T13:39") and several screens print them as-is. Rather than leave
 * any raw ISO date on screen, this rewrites visible text nodes to "10 Dec 2026" / "10 Dec 2026, 13:39".
 * In Arabic mode it also shows housing group codes as words ("Group 38" → "المجموعة 38").
 * Inputs, code blocks and anything under [data-raw] are left alone; stored data is never changed.
 */
const ISO = /\b(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?\b/g
const SKIP = "script, style, textarea, input, select, option, code, pre, [contenteditable], [data-raw]"

function fix(node: Text) {
  const v = node.nodeValue
  if (!v) return
  const iso = v.length >= 10 && /\d{4}-\d{2}-\d{2}/.test(v)
  const group = /\bGroup \d/.test(v) && isAr()
  if (!iso && !group) return
  const el = node.parentElement
  if (!el || el.closest(SKIP)) return
  // Arabic mode: translate the English first (the screen translator skips text that already holds Arabic,
  // so rewriting "Group 38" or a date first would leave the rest of the sentence in English).
  const ar = isAr() && !/[\u0600-\u06FF]/.test(v) ? arOf(v.trim()) : null
  const src = ar ? v.replace(v.trim(), ar) : v
  let next = !iso ? src : src.replace(ISO, (all, d: string, t?: string) => {
    const date = new Date(`${d}T${t || "00:00"}`)
    if (isNaN(date.getTime())) return all
    const d2 = fmtDate(date).replace(/ /g, "\u00a0") // a date never breaks across lines
    return t ? `${d2}, ${fmtTime(date)}` : d2
  })
  if (group) next = next.replace(/\bGroup (\d+)/g, "المجموعة $1")
  if (next !== v) node.nodeValue = next
}

function walk(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) return fix(root as Text)
  if (!(root instanceof Element) || root.closest(SKIP)) return
  const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = it.nextNode(); n; n = it.nextNode()) fix(n as Text)
}

export function installDateText(root: HTMLElement = document.body) {
  walk(root)
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === "characterData") fix(m.target as Text)
      else m.addedNodes.forEach(walk)
    }
  }).observe(root, { childList: true, subtree: true, characterData: true })
}
