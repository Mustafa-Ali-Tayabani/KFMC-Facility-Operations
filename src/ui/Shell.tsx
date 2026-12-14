/**
 * App shell pieces shared by every department (UI redesign §4): the grouped, collapsible sidebar with
 * an icon rail, the slim top bar's user menu, and the DEMO chip that replaces the yellow banner.
 * Remembered choices live under kfmc-ui-* keys (kept by "Reset demo data", which clears kfmc-* data only on purpose).
 */
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react"
import Icon, { type IconName } from "../Icon"
import { getLang, setLang, t as tr } from "../i18n"
import { demoMode } from "../ss-config"
import { resetDemo } from "../SharedViews"
import { advanceClock, clockOffset } from "../demo/clock"
import { NetSwitch } from "../TopbarTools"

const read = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) || "null") ?? d } catch { return d } }
const write = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v))

/** Rail (collapsed sidebar) state, remembered per browser. */
export function useRail(): [boolean, () => void] {
  const [rail, setRail] = useState(() => read("kfmc-ui-rail", false))
  return [rail, () => { write("kfmc-ui-rail", !rail); setRail(!rail) }]
}

export type NavGroup = { label: string; items: string[] }
export function SideNav({ groups, active, onSelect, labelOf, iconOf, badgeOf, badTone, rail, onToggleRail, footer, user }: {
  groups: NavGroup[]; active: string; onSelect: (k: string) => void; labelOf: (k: string) => string; iconOf: (k: string) => IconName
  badgeOf: (k: string) => number; badTone?: (k: string) => boolean; rail: boolean; onToggleRail: () => void; footer?: ReactNode; user?: ReactNode
}) {
  const [closed, setClosed] = useState<Record<string, boolean>>(() => read("kfmc-ui-nav", {}))
  const toggle = (label: string) => { const next = { ...closed, [label]: !closed[label] }; setClosed(next); write("kfmc-ui-nav", next) }
  // The active item is always visible, never hidden behind the user card (polish A3).
  const navRef = useRef<HTMLElement>(null)
  // Centre the active item inside the nav only; scrollIntoView would also scroll the page.
  useEffect(() => {
    const nav = navRef.current, el = nav?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!nav || !el) return
    const n = nav.getBoundingClientRect(), e = el.getBoundingClientRect()
    nav.scrollTop += e.top - n.top - (n.height - e.height) / 2
  }, [active])
  return (
    <>
      <button type="button" className="ui-rail-toggle" aria-label={rail ? tr("Expand menu") : tr("Collapse menu")} title={rail ? tr("Expand menu") : tr("Collapse menu")} onClick={onToggleRail}><Icon name={rail ? "expand" : "collapse"} size={18} /></button>
      <nav ref={navRef} aria-label={tr("Main menu")}>
        {groups.map((g) => {
          const isClosed = closed[g.label] && !g.items.includes(active)
          return (
            <div className="ops-nav-group" key={g.label}>
              {groups.length > 1 && (
                <button type="button" className="ui-nav-head" aria-expanded={!isClosed} onClick={() => toggle(g.label)}>
                  {tr(g.label)} <Icon name="down" size={14} />
                </button>
              )}
              <div className="ui-nav-items" hidden={isClosed}>
                {g.items.map((key) => {
                  const n = badgeOf(key)
                  return (
                    <button key={key} className={active === key ? "selected" : ""} aria-current={active === key ? "page" : undefined} title={rail ? labelOf(key) : undefined} onClick={() => onSelect(key)}>
                      <span><Icon name={iconOf(key)} size={20} /></span>
                      <span className="ui-nav-text">{labelOf(key)}</span>
                      {n > 0 && <b className={badTone?.(key) ? "bad" : ""} aria-label={`${n} ${tr("waiting")}`}>{n}</b>}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </nav>
      <div className="ops-sidebar-foot">
        {user}
        {!rail && <small>{footer ?? `${tr("Developed by QBS")} · v4.0`}</small>}
      </div>
    </>
  )
}

function usePopover(): [boolean, (v: boolean) => void, React.RefObject<HTMLSpanElement | null>] {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close)
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close) }
  }, [open])
  return [open, setOpen, ref]
}


/** Demo-only menu items: Load scenario… (opens the guide's scenarios), Advance time and Reset. */
function DemoTools({ close }: { close: () => void }) {
  const advance = (ms: number) => { advanceClock(ms); window.location.reload() }
  const shifted = clockOffset() !== 0
  return (
    <>
      <button role="menuitem" onClick={() => { close(); window.dispatchEvent(new CustomEvent("kfmc-guide")) }}><Icon name="book" size={16} />{tr("Load scenario…")}</button>
      <div className="ui-menu-row" role="group" aria-label={tr("Advance time")}>
        <span><Icon name="clock" size={16} />{tr("Advance time")}</span>
        <button type="button" onClick={() => advance(3600e3)}>{tr("+1 h")}</button>
        <button type="button" onClick={() => advance(86400e3)}>{tr("+1 day")}</button>
      </div>
      {shifted && <small className="ui-menu-note">{tr("Demo time")}: {new Date().toLocaleString(getLang() === "ar" ? "ar-SA-u-ca-gregory" : "en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</small>}
      <button role="menuitem" className="danger" onClick={resetDemo}><Icon name="reset" size={16} />{tr("Reset demo data")}</button>
    </>
  )
}
export type RoleGroup = { stage: string; accounts: { role: string }[] }
/** DEMO chip next to the logo: explanation, Reset demo data, connection simulator and the role switcher. Hidden when DEMO_MODE is off. */
export function DemoChip({ role, roleGroups, onRoleChange }: { role: string; roleGroups: RoleGroup[]; onRoleChange: (r: string) => void }) {
  const [open, setOpen, ref] = usePopover()
  if (!demoMode()) return null
  return (
    <span className="ui-pop-wrap" ref={ref}>
      <button type="button" className="ui-demo-chip" aria-expanded={open} onClick={() => setOpen(!open)}>{tr("DEMO")}</button>
      {open && (
        <div className="ui-menu ui-demo-pop" role="dialog" aria-label={tr("Demo mode")}>
          <header><strong>{tr("Demo mode")}</strong><small>{tr("Data is stored in this browser only. Testers on other devices don't see these changes.")}</small></header>
          <RoleSwitch role={role} roleGroups={roleGroups} onRoleChange={onRoleChange} />
          <label><small>{tr("Connection (simulate offline)")}</small><NetSwitch /></label>
          <div className="ui-menu-sep" />
          <DemoTools close={() => setOpen(false)} />
        </div>
      )}
    </span>
  )
}
function RoleSwitch({ role, roleGroups, onRoleChange }: { role: string; roleGroups: RoleGroup[]; onRoleChange: (r: string) => void }) {
  return (
    <label>
      <small>{tr("Switch role (demo only)")}</small>
      <select className="ui-select" aria-label={tr("Switch role (demo only)")} value={role} onChange={(e) => onRoleChange(e.target.value)}>
        {roleGroups.map((g, i) => <optgroup key={g.stage} label={`${i + 1} · ${tr(g.stage)}`}>{g.accounts.map((a) => <option key={a.role} value={a.role}>{tr(a.role)}</option>)}</optgroup>)}
      </select>
    </label>
  )
}

const initials = (p: string) => p.replace(/^(Dr\.|Eng\.|Chef) /, "").split(" ").map((s) => s[0]).slice(0, 2).join("")
/** Avatar → name, role, department, Switch role and Reset (demo only), Mobile view, Sign out. */
/** `card` is the sidebar user card (avatar, name, role, ⌄) whose menu opens upward; the default is the compact avatar button. */
export function UserMenu({ person, role, dept, roleGroups, onRoleChange, onSignOut, extra, card }: { person: string; role: string; dept: string; roleGroups: RoleGroup[]; onRoleChange: (r: string) => void; onSignOut: () => void; extra?: { label: string; icon: IconName; onClick: () => void }[]; card?: boolean }) {
  const [open, setOpen, ref] = usePopover()
  return (
    <span className={`ui-pop-wrap ${card ? "ui-user-card" : ""}`} ref={ref}>
      <button type="button" className={card ? "ui-user-btn" : "ui-avatar-btn"} aria-haspopup="menu" aria-expanded={open} aria-label={`${person} · ${tr("Account")}`} title={card ? `${person} · ${tr(role)}` : undefined} onClick={() => setOpen(!open)}>
        <span className="ui-avatar">{initials(person)}</span>
        {card && <span className="ui-user-text"><strong>{person}</strong><small>{tr(role)}</small></span>}
        <Icon name="down" size={14} />
      </button>
      {open && (
        <div className={`ui-menu ${card ? "up" : ""}`} role="menu">
          <header><strong>{person}</strong><small>{tr(role)}</small><small>{tr(dept)}</small></header>
          {demoMode() && <RoleSwitch role={role} roleGroups={roleGroups} onRoleChange={(r) => { setOpen(false); onRoleChange(r) }} />}
          {extra?.map((x) => <button key={x.label} role="menuitem" onClick={() => { setOpen(false); x.onClick() }}><Icon name={x.icon} size={16} />{tr(x.label)}</button>)}
          {demoMode() && <DemoTools close={() => setOpen(false)} />}
          <button role="menuitem" data-bilingual onClick={() => { setOpen(false); setLang(getLang() === "ar" ? "en" : "ar") }}><Icon name="globe" size={16} />{tr("Language")} · {getLang() === "ar" ? "English" : "العربية"}</button>
          <div className="ui-menu-sep" />
          <button role="menuitem" className="danger" onClick={onSignOut}><Icon name="logout" size={16} />{tr("Sign out")}</button>
        </div>
      )}
    </span>
  )
}

export function Crumbs({ parts }: { parts: string[] }) {
  return (
    <div className="ui-crumbs" aria-label={tr("Breadcrumb")}>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i > 0 && <Icon name="chevron" size={14} />}
          {i === parts.length - 1 ? <strong aria-current="page">{p}</strong> : <span>{p}</span>}
        </Fragment>
      ))}
    </div>
  )
}
