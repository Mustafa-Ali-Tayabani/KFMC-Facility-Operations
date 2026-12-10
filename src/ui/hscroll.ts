/**
 * Scroll affordances (polish A3). Tab bars and chip rows that don't fit get a fade edge with a round arrow;
 * wide tables get an edge shadow and sticky first / action columns. Classes only — no DOM is moved, so
 * React keeps owning every node. Clicking the arrow area scrolls the row by most of its width.
 */
const ROWS = ".forms-tabs, .ops-content .forms-filter, .eng-tabs, .issue-tabs, .task-tabs, .ui-scroll-row"
const TABLES = ".forms-table-wrap"
const seen = new WeakSet<Element>()

function bgOf(el: Element): string {
  for (let e: Element | null = el; e; e = e.parentElement) {
    const c = getComputedStyle(e).backgroundColor
    if (c && c !== "transparent" && !/rgba\(\d+, \d+, \d+, 0\)/.test(c)) return c
  }
  return "#fff"
}
function update(el: HTMLElement) {
  const rtl = getComputedStyle(el).direction === "rtl"
  const max = el.scrollWidth - el.clientWidth
  const pos = Math.abs(el.scrollLeft)
  const start = max > 2 && pos > 2
  const end = max > 2 && pos < max - 2
  el.classList.toggle("can-start", start)
  el.classList.toggle("can-end", end)
  if (el.matches(TABLES)) el.classList.toggle("is-wide", max > 2)
  void rtl
}
function attach(el: HTMLElement) {
  if (seen.has(el)) return
  seen.add(el)
  if (el.matches(ROWS)) {
    el.classList.add("ui-hscroll")
    el.style.setProperty("--hs-bg", bgOf(el.parentElement || el))
    el.addEventListener("click", (e) => {
      const r = el.getBoundingClientRect()
      const rtl = getComputedStyle(el).direction === "rtl"
      const x = (e as MouseEvent).clientX
      const nearStart = rtl ? x > r.right - 44 : x < r.left + 44
      const nearEnd = rtl ? x < r.left + 44 : x > r.right - 44
      const step = el.clientWidth * 0.7 * (rtl ? -1 : 1)
      if (nearEnd && el.classList.contains("can-end") && (e.target === el)) { el.scrollBy({ left: step, behavior: "smooth" }); e.stopPropagation() }
      else if (nearStart && el.classList.contains("can-start") && (e.target === el)) { el.scrollBy({ left: -step, behavior: "smooth" }); e.stopPropagation() }
    }, true)
  }
  el.addEventListener("scroll", () => update(el), { passive: true })
  new ResizeObserver(() => update(el)).observe(el)
  update(el)
}
function scan(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>(`${ROWS}, ${TABLES}`).forEach(attach)
}
export function installScrollAffordances() {
  scan()
  let queued = false
  new MutationObserver(() => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => { queued = false; scan(); document.querySelectorAll<HTMLElement>(`${ROWS}, ${TABLES}`).forEach(update) })
  }).observe(document.body, { childList: true, subtree: true })
  // A10: soft shadow under the sticky top bar only once the page has scrolled.
  const onScroll = () => document.documentElement.classList.toggle("ui-scrolled", window.scrollY > 4)
  window.addEventListener("scroll", onScroll, { passive: true })
  onScroll()
}
