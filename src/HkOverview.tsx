/**
 * Housekeeping Operations Dashboard, top section (KFMC theme §5):
 * KPIs, completion by ward, discharge-clean turnaround, approvals waiting and staff on shift.
 * Every figure comes from the same records the rest of the module uses.
 */
import { useMemo } from "react"
import type { Database } from "./operations-data"
import { isOverdue, ncrOpen, taskDone, useEngine } from "./engine"
import { useForms } from "./FormsModule"
import { collectApprovals } from "./SharedViews"
import { KpiCard, Panel, StatusBadge } from "./ui"
import ChartCard from "./ui/Charts"
import { t as tr } from "./i18n"

const dayIso = (offset = 0) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)
const initials = (name: string) => name.split(" ").map((p) => p[0]).slice(0, 2).join("")

export default function HkOverview({ db, role, onNavigate, visible }: { db: Database; role: string; onNavigate: (m: string) => void; visible: string[] }) {
  const engine = useEngine()
  const [forms] = useForms()
  const go = (m: string) => (visible.includes(m) ? () => onNavigate(m) : undefined)
  const tasks = db.records.Tasks || []
  const zones = db.records["Shift Planning"] || []
  const staff = db.records["Staff & Roster"] || []

  const dueOn = (d: string) => tasks.filter((x) => (x.due || "").startsWith(d))
  const doneOf = (list: typeof tasks) => list.filter((x) => x.status === "Completed").length
  const today = dueOn(dayIso()), yesterday = dueOn(dayIso(-1))
  const discharge = engine.tasks.filter((x) => x.dept === "housekeeping" && x.key.startsWith("discharge:"))
  const awaiting = discharge.filter((x) => !taskDone(x.status))
  const lateRooms = awaiting.filter((x) => isOverdue(x.due, false)).length
  const ncrs = engine.ncrs.filter((n) => n.dept === "housekeeping" && ncrOpen(n))
  const covered = zones.filter((z) => z.assignedStaff.length >= z.requiredCount).length
  const coverage = zones.length ? Math.round((covered / zones.length) * 100) : 0

  // Completion by ward: share of today's tasks completed per location (most tasks first).
  const byWard = useMemo(() => {
    const m = new Map<string, { n: number; done: number }>()
    for (const x of today) { const k = x.location || "—"; const v = m.get(k) || { n: 0, done: 0 }; v.n++; if (x.status === "Completed") v.done++; m.set(k, v) }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 6).map(([k, v]) => ({ x: `${k} · ${v.done}/${v.n}`, Completed: Math.round((v.done / v.n) * 100) }))
  }, [today])

  // Discharge-clean turnaround: average minutes from the discharge to the room being done, last 7 days.
  const turnaround = useMemo(() => [-6, -5, -4, -3, -2, -1, 0].map((o) => {
    const d = dayIso(o)
    const list = discharge.filter((x) => x.done && x.createdAt.startsWith(d))
    const row: Record<string, string | number> = { x: new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" }), Target: 120 }
    if (list.length) row.Minutes = Math.round(list.reduce((n, x) => n + (new Date(x.done!.at).getTime() - new Date(x.createdAt).getTime()) / 60000, 0) / list.length)
    return row
  }), [discharge])

  const approvals = collectApprovals(engine, forms.records, role, onNavigate)
  const onShift = staff.filter((p) => p.status !== "Unavailable")

  return (
    <div className="ui-dash hk-overview">
      <div className="ui-kpis">
        <KpiCard featured label="Checklists completed today" icon="check" value={doneOf(today)} unit={`/ ${today.length}`} prev={doneOf(yesterday)} period="vs yesterday" onClick={go("Tasks")} />
        <KpiCard label="Rooms awaiting readiness" icon="bed" tile={lateRooms ? "red" : "blue"} value={awaiting.length} goodWhen="down" hint={lateRooms ? `${lateRooms} ${tr("overdue")}` : undefined} onClick={go("Tasks")} />
        <KpiCard label="Open NCRs" icon="alert" tile="gold" value={ncrs.length} goodWhen="down" onClick={go("Corrective Actions")} />
        <KpiCard label="Shift coverage" icon="people" tile="green" value={`${coverage}%`} target="90% · Pending KFMC confirmation" hint={`${covered} / ${zones.length} ${tr("zones covered")}`} onClick={go("Shift Planning")} />
      </div>
      <div className="ui-grid-2">
        <ChartCard title="Completion by ward" caption="Today's tasks completed, by location" onOpen={go("Tasks")}
          spec={{ kind: "progress", series: ["Completed"], data: byWard }} />
        <ChartCard title="Discharge-clean turnaround" caption="Average minutes from discharge to room done · target 120 (Pending KFMC confirmation)"
          spec={{ kind: "line", series: ["Minutes", "Target"], dashed: ["Target"], unit: " min", domain: [0, 180], data: turnaround }}
          foot={turnaround.some((r) => r.Minutes !== undefined) ? undefined : <span>{tr("No discharge cleans completed in the last 7 days.")}</span>} />
      </div>
      <div className="ui-grid-3">
        <Panel title="Approvals" className="ui-span-2" action={approvals.length > 0 && go("My Approvals") && <button type="button" className="ui-link" onClick={go("My Approvals")}>{tr("View all")}</button>}>
          {approvals.length ? (
            <div className="forms-table-wrap"><table className="hs-table compact">
              <thead><tr><th>{tr("Record")}</th><th>{tr("Step")}</th><th>{tr("Status")}</th><th><span className="ui-visually-hidden">{tr("Actions")}</span></th></tr></thead>
              <tbody>{approvals.slice(0, 5).map((a) => (
                <tr key={a.key}>
                  <td><strong>{a.ref}</strong><br /><small className="ops-muted">{a.title}</small></td>
                  <td>{a.step || "—"}</td>
                  <td><StatusBadge status={a.overdue ? "Overdue" : "Waiting"} tone={a.overdue ? "bad" : "warn"} /></td>
                  <td className="ui-action-cell"><button type="button" className="ui-btn secondary compact" onClick={a.onOpen}>{tr("Review")}</button></td>
                </tr>
              ))}</tbody>
            </table></div>
          ) : <p className="ops-muted">{tr("Nothing is waiting for your signature.")}</p>}
        </Panel>
        <Panel title="Staff on shift" action={go("Shift Planning") && <button type="button" className="ui-link" onClick={go("Shift Planning")}>{tr("View all")}</button>}>
          <ul className="ui-people">
            {onShift.slice(0, 6).map((p) => (
              <li key={p.id} className="ui-person">
                <span className="ui-avatar" aria-hidden="true">{initials(p.title)}</span>
                <div><strong>{p.title}</strong><small>{tr(p.category || "—")} · {(p.location || "").split(" · ")[0]}</small></div>
                <StatusBadge status={p.status} />
              </li>
            ))}
          </ul>
          {onShift.length > 6 && <small className="ops-muted">+{onShift.length - 6} {tr("more")}</small>}
        </Panel>
      </div>
    </div>
  )
}
