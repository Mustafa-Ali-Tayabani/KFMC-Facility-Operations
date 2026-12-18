/**
 * Calendar extras (Round 4): Ramadan banner, staff coverage row, shift swap dialog, recurring event
 * editor and the "this event / whole series" choice. Data and storage are in calendar-extras.ts.
 */
import { useMemo, useState } from "react"
import Icon from "./Icon"
import Tabs from "./ui/Tabs"
import { PendingBadge } from "./ui"
import { t as tr, getLang } from "./i18n"
import {
  RAMADAN_HOURS, coverage, effectiveCell, isoDay, loadSwaps, requestSwap, roleOf, saveCoverageReq,
  type CoverageHour, type Freq, type ReminderLead, type RosterData, type Series, type ShiftSpan, type Swap,
} from "./calendar-extras"

const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(getLang() === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", o)
const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`

/* ───────────── Ramadan ───────────── */
export function RamadanBanner({ on, suggest, onTurnOn, onDismiss, onTurnOff }: { on: boolean; suggest: boolean; onTurnOn: () => void; onDismiss: () => void; onTurnOff: () => void }) {
  if (on) return (
    <p className="cal-xnote cal-ramadan-note" role="status">
      <Icon name="clock" size={14} />
      <span><b>{tr("Ramadan hours")}</b> · {tr("Day staff")} {RAMADAN_HOURS.Day.start}–{RAMADAN_HOURS.Day.end} · {tr("Shifts")} {(["Morning", "Afternoon", "Night"] as const).map((s) => `${RAMADAN_HOURS[s].start}–${RAMADAN_HOURS[s].end}`).join(" · ")}</span>
      <PendingBadge what="Ramadan hours" />
      <button type="button" className="cal-xlink" onClick={onTurnOff}>{tr("Turn off")}</button>
    </p>
  )
  if (!suggest) return null
  return (
    <p className="cal-xnote cal-ramadan-note" role="status">
      <Icon name="sparkles" size={14} />
      <span>{tr("These dates fall in Ramadan. Show Ramadan working hours?")}</span>
      <button type="button" className="cal-xlink" onClick={onTurnOn}>{tr("Use Ramadan hours")}</button>
      <button type="button" className="cal-xlink mute" onClick={onDismiss}>{tr("Not now")}</button>
    </p>
  )
}

/* ───────────── Coverage ───────────── */
export function CoverageRow({ data, swaps, day, ramadan, custom, onCustom, onHour }: {
  data: RosterData; swaps: Swap[]; day: Date; ramadan: boolean; custom: Record<string, number>; onCustom: (v: Record<string, number>) => void; onHour?: (h: number) => void
}) {
  const roles = useMemo(() => {
    const n = new Map<string, number>()
    data.people.forEach((p) => { if (data.roster[p.name]) n.set(p.role, (n.get(p.role) || 0) + 1) })
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([r]) => r)
  }, [data])
  const [role, setRole] = useState(() => (roles.includes("Cleaner") ? "Cleaner" : roles[0] || ""))
  if (!roles.length) return <p className="cal-xnote">{tr("No roster for this department yet.")}</p>
  const hours: CoverageHour[] = coverage(data, swaps, role, day, ramadan, custom)
  const gaps = hours.filter((h) => h.on < h.required)
  const fromShifts = role === "Cleaner" && data.shifts.some((s) => s.required > 0)
  return (
    <section className="cal-cover" aria-label={tr("Staff coverage")}>
      <header>
        <strong>{tr("Staff coverage")}</strong>
        <select value={role} onChange={(e) => setRole(e.target.value)} aria-label={tr("Role")}>{roles.map((r) => <option key={r} value={r}>{tr(r)}</option>)}</select>
        <span className={`cal-cover-sum ${gaps.length ? "bad" : "ok"}`}>{gaps.length ? tr("{n} hours short", { n: gaps.length }) : tr("Fully covered")}</span>
        {fromShifts
          ? <small>{tr("Required from Shift Management")}{ramadan && <> <PendingBadge what="Ramadan hours" /></>}</small>
          : <label className="cal-cover-req"><small>{tr("Required per hour")}</small><input type="number" min={0} max={50} value={custom[role] ?? 1} onChange={(e) => onCustom({ ...custom, [role]: Math.max(0, Number(e.target.value) || 0) })} /><PendingBadge what="Required per hour" /></label>}
      </header>
      <div className="cal-cover-scroll">
        <div className="cal-cover-grid">
          {hours.map((h) => (
            <button type="button" key={h.hour} className={`cal-cover-h ${h.on < h.required ? "gap" : ""} ${!h.required && !h.on ? "idle" : ""}`}
              title={`${String(h.hour).padStart(2, "0")}:00 · ${tr("On shift")} ${h.on} / ${tr("Required")} ${h.required}`} onClick={() => onHour?.(h.hour)}>
              <small>{String(h.hour).padStart(2, "0")}</small><b>{h.on}</b><em>/{h.required}</em>
            </button>
          ))}
        </div>
      </div>
    </section>
  )
}
export const persistCoverage = saveCoverageReq

/* ───────────── Shift swap ───────────── */
export function SwapDialog({ shift, data, swaps, actor, onClose, onDone }: {
  shift: ShiftSpan; data: RosterData; swaps: Swap[]; actor: { person: string; role: string; dept: string }; onClose: () => void; onDone: (s: Swap) => void
}) {
  const role = roleOf(data, actor.person)
  const options = data.people.filter((p) => p.role === role && p.name !== actor.person && data.roster[p.name]).map((p) => {
    const cell = effectiveCell(data, swaps, p.name, shift.day)?.title || "Off"
    return { name: p.name, cell }
  }).filter((o) => !/leave/i.test(o.cell) && o.cell !== shift.title).sort((a, b) => Number(b.cell === "Off") - Number(a.cell === "Off") || a.name.localeCompare(b.name))
  const [to, setTo] = useState("")
  const [note, setNote] = useState("")
  const pick = options.find((o) => o.name === to)
  const dup = swaps.some((s) => s.status === "Pending" && s.date === shift.day && (s.from === actor.person || s.to === actor.person))
  const submit = () => {
    if (!pick || dup) return
    const s = requestSwap({ date: shift.day, from: actor.person, to: pick.name, role, dept: actor.dept, fromShift: shift.title, toShift: pick.cell, note: note.trim() }, actor)
    onDone(s)
  }
  return (
    <div className="ops-modal-backdrop" onClick={onClose}>
      <section role="dialog" aria-label={tr("Request shift swap")} className="ops-modal cal-dialog" onClick={(ev) => ev.stopPropagation()}>
        <h3>{tr("Request shift swap")}</h3>
        <p className="cal-xmeta">{fmt(shift.start, { weekday: "long", day: "numeric", month: "long" })} · {tr(shift.title)} {hm(shift.start)}–{hm(shift.end)}</p>
        <label>{tr("Colleague (same role)")}
          <select value={to} onChange={(e) => setTo(e.target.value)} autoFocus>
            <option value="">{tr("Choose a colleague")}</option>
            {options.map((o) => <option key={o.name} value={o.name}>{o.name} · {tr(o.cell)}</option>)}
          </select>
        </label>
        {pick && <p className="cal-xnote">{pick.cell === "Off"
          ? tr("{name} works your shift; you are off that day.", { name: pick.name })
          : tr("You take {name}'s {shift} shift; they take yours.", { name: pick.name, shift: tr(pick.cell) })}</p>}
        <label>{tr("Note for the supervisor")}<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {dup && <p className="cal-warn"><Icon name="alert" size={14} /> {tr("There is already a pending swap for this day.")}</p>}
        {!options.length && <p className="cal-warn"><Icon name="alert" size={14} /> {tr("No colleague with the same role is free to swap.")}</p>}
        <footer><button type="button" onClick={onClose}>{tr("Cancel")}</button><button type="button" className="ops-primary" disabled={!pick || dup} onClick={submit}>{tr("Send request")}</button></footer>
      </section>
    </div>
  )
}
export const freshSwaps = loadSwaps

/* ───────────── Recurring event editor ───────────── */
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6]
const wdName = (i: number) => fmt(new Date(2026, 0, 4 + i), { weekday: "short" })
export type EventMode = "new" | "series" | "occurrence"
export function EventDialog({ value, mode, canTeam, onChange, onSave, onClose, onAsTask }: {
  value: Series; mode: EventMode; canTeam: boolean; onChange: (s: Series) => void; onSave: () => void; onClose: () => void; onAsTask?: () => void
}) {
  const s = value
  const set = (p: Partial<Series>) => onChange({ ...s, ...p })
  const occ = mode === "occurrence"
  const valid = s.title.trim() && s.startDate && s.time && (s.ends !== "on" || (s.until && s.until >= s.startDate)) && (s.ends !== "after" || (s.count || 0) >= 1) && (s.freq !== "weekly" || s.weekdays.length > 0)
  const heading = mode === "new" ? "New event" : occ ? "Edit this event" : "Edit series"
  return (
    <div className="ops-modal-backdrop" onClick={onClose}>
      <section role="dialog" aria-label={tr(heading)} className="ops-modal cal-dialog cal-evdialog" onClick={(ev) => ev.stopPropagation()}>
        <h3>{tr(heading)}</h3>
        {mode === "new" && onAsTask && <Tabs variant="segmented" label="Item type" value="event" onChange={(k) => k === "task" && onAsTask()} items={[["task", "Task"], ["event", "Event"]]} />}
        <label>{tr("Title")}<input autoFocus value={s.title} onChange={(e) => set({ title: e.target.value })} placeholder={tr("For example: Weekly team huddle")} /></label>
        <label>{tr("Where")}<input value={s.where} onChange={(e) => set({ where: e.target.value })} /></label>
        <div className="cal-xrow">
          <label>{tr("Date")}<input type="date" value={s.startDate} onChange={(e) => e.target.value && set({ startDate: e.target.value })} /></label>
          <label>{tr("Start")}<input type="time" value={s.time} onChange={(e) => e.target.value && set({ time: e.target.value })} /></label>
          <label>{tr("Length")}<select value={s.mins} onChange={(e) => set({ mins: Number(e.target.value) })}>{[15, 30, 45, 60, 90, 120, 180, 240, 480].map((m) => <option key={m} value={m}>{m < 60 ? tr("{n} min", { n: m }) : tr("{n} h", { n: m / 60 })}</option>)}</select></label>
        </div>
        {!occ && (
          <>
            {canTeam && <div className="cal-xfield"><span>{tr("Who sees it")}</span><Tabs variant="segmented" label="Who sees it" value={s.visibility} onChange={(v) => set({ visibility: v })} items={[["personal", "Only me"], ["team", "My team"]]} /></div>}
            <div className="cal-xrow">
              <label>{tr("Repeat")}<select value={s.freq} onChange={(e) => { const f = e.target.value as Freq; set({ freq: f, weekdays: f === "weekly" && !s.weekdays.length ? [new Date(`${s.startDate}T00:00:00`).getDay()] : s.weekdays }) }}>
                {([["none", "Does not repeat"], ["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"]] as const).map(([k, l]) => <option key={k} value={k}>{tr(l)}</option>)}
              </select></label>
              <label>{tr("Reminder")}<ReminderSelect value={s.reminder} onChange={(r) => set({ reminder: r })} /></label>
            </div>
            {s.freq === "weekly" && (
              <div className="cal-xfield"><span>{tr("On")}</span>
                <div className="forms-filter cal-chips cal-wd" role="group" aria-label={tr("Weekdays")}>
                  {WEEKDAYS.map((d) => <button key={d} type="button" aria-pressed={s.weekdays.includes(d)} className={s.weekdays.includes(d) ? "active" : ""} onClick={() => set({ weekdays: s.weekdays.includes(d) ? s.weekdays.filter((x) => x !== d) : [...s.weekdays, d].sort() })}>{wdName(d)}</button>)}
                </div>
              </div>
            )}
            {s.freq !== "none" && (
              <div className="cal-xrow">
                <label>{tr("Ends")}<select value={s.ends} onChange={(e) => set({ ends: e.target.value as Series["ends"], until: s.until || isoDay(new Date(new Date(`${s.startDate}T00:00:00`).getTime() + 30 * 86400000)), count: s.count || 10 })}>
                  {([["never", "Never"], ["on", "On date"], ["after", "After a number of times"]] as const).map(([k, l]) => <option key={k} value={k}>{tr(l)}</option>)}
                </select></label>
                {s.ends === "on" && <label>{tr("End date")}<input type="date" min={s.startDate} value={s.until || ""} onChange={(e) => set({ until: e.target.value })} /></label>}
                {s.ends === "after" && <label>{tr("Times")}<input type="number" min={1} max={500} value={s.count || 1} onChange={(e) => set({ count: Math.max(1, Number(e.target.value) || 1) })} /></label>}
              </div>
            )}
          </>
        )}
        <footer><button type="button" onClick={onClose}>{tr("Cancel")}</button><button type="button" className="ops-primary" disabled={!valid} onClick={onSave}>{tr(mode === "new" ? "Add event" : "Save")}</button></footer>
      </section>
    </div>
  )
}
export function ReminderSelect({ value, onChange, id }: { value: ReminderLead; onChange: (r: ReminderLead) => void; id?: string }) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value as ReminderLead)} aria-label={tr("Reminder")}>
      {([["none", "No reminder"], ["15m", "15 min before"], ["1h", "1 hour before"], ["1d", "1 day before"]] as const).map(([k, l]) => <option key={k} value={k}>{tr(l)}</option>)}
    </select>
  )
}

/** "This event or the whole series?" for editing or deleting a recurring event. */
export function SeriesChoice({ action, onPick, onClose }: { action: "edit" | "delete"; onPick: (which: "one" | "all") => void; onClose: () => void }) {
  return (
    <div className="ops-modal-backdrop" onClick={onClose}>
      <section role="dialog" aria-label={tr(action === "edit" ? "Edit recurring event" : "Delete recurring event")} className="ops-modal cal-dialog" onClick={(ev) => ev.stopPropagation()}>
        <h3>{tr(action === "edit" ? "Edit recurring event" : "Delete recurring event")}</h3>
        <div className="cal-xchoice">
          <button type="button" onClick={() => onPick("one")}><b>{tr("This event")}</b><small>{tr("Other dates stay as they are.")}</small></button>
          <button type="button" onClick={() => onPick("all")}><b>{tr("All events in the series")}</b><small>{tr(action === "edit" ? "Changes every date, keeps single-date edits." : "Removes every date of this event.")}</small></button>
        </div>
        <footer><button type="button" onClick={onClose}>{tr("Cancel")}</button></footer>
      </section>
    </div>
  )
}
