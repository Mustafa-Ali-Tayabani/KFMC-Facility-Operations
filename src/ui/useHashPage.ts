import { useEffect, useRef, useState } from "react"

/**
 * URL routing for a workspace shell (polish round 2, A11).
 * - The page lives in the hash (#Service%20Desk); refresh keeps it.
 * - Changing page pushes a history entry, so Back and Forward work.
 * - hashchange / popstate move the shell to the linked page.
 * - A deep link to a page this role can't open lands on home and reports `denied`.
 */
export function useHashPage(allowed: (page: string) => boolean, home: () => string, alias: (page: string) => string = (p) => p, initial?: () => string | undefined) {
  const read = () => alias(decodeURIComponent(window.location.hash.slice(1).split("?")[0]))
  const [denied, setDenied] = useState(() => { const h = read(); return h && !allowed(h) ? h : "" })
  const [active, setActiveState] = useState(() => { const forced = initial?.(); if (forced) return forced; const h = read(); return h && allowed(h) ? h : home() })
  const first = useRef(true)

  useEffect(() => {
    const url = `#${encodeURIComponent(active)}`
    const [page, query] = window.location.hash.split("?")
    // Same page (first load or refresh): keep its ?tab= so the active tab survives.
    if (first.current || page === url) window.history.replaceState(null, "", page === url && query ? `${url}?${query}` : url)
    else window.history.pushState(null, "", url)
    first.current = false
  }, [active])

  useEffect(() => {
    const sync = () => {
      const h = read()
      if (!h) return
      if (allowed(h)) { setDenied(""); setActiveState(h) }
      else setDenied(h)
    }
    window.addEventListener("hashchange", sync)
    window.addEventListener("popstate", sync)
    return () => { window.removeEventListener("hashchange", sync); window.removeEventListener("popstate", sync) }
  })

  const setActive = (page: string | ((p: string) => string)) => { setDenied(""); setActiveState(page) }
  /** The current page turned out to be off this role's menu: go home and say so. */
  const deny = (page: string) => { setDenied(page); setActiveState(home()) }
  return [active, setActive, denied, () => setDenied(""), deny] as const
}
