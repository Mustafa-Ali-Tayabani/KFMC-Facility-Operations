/**
 * Room Readiness (package 5): room board by ward, simulated discharge / admission, terminal
 * cleaning and UV tasks, the readiness gate, the area register and the discharge log.
 */
import { useEffect, useState } from "react"
import Icon from "./Icon"
import { useForms } from "./FormsModule"
import { OPEN_EVENT, openRecord, takeOpen, useEngine } from "./engine"
import { useCatering, dietOf } from "./catering-data"
import { Empty, KV, Metric, Panel, tone, when, type Ctx } from "./SharedViews"
import { AREAS, IPC, NURSE, areaOf, cleaningTasks, confirmReady, readyBlocker, reportDamage, requestUv, roomStatus, simulateAdmission, simulateDischarge, syncRoomTasks, useRooms, type Room, type RoomStatus } from "./rooms-data"
import { duration } from "./FormsModule"
import { t as tr } from "./i18n"
import { emit } from "./events"

const statusTone: Record<RoomStatus, string> = { Occupied: "", "Discharged – cleaning pending": "bad", "Cleaning in progress": "warn", "Cleaned – awaiting verification": "warn", "Verified – awaiting nurse": "warn", Ready: "ok" }
export default function RoomsView(ctx: Ctx) {
  const rooms = useRooms()
  const engine = useEngine()
  const cat = useCatering()
  const [forms] = useForms()
  const [tab, setTab] = useState<"rooms" | "register" | "log">("rooms")
  const [openId, setOpenId] = useState<string | null>(null)
  const [filter, setFilter] = useState<RoomStatus | "All">("All")
  useEffect(() => syncRoomTasks(forms.records), [forms])
  useEffect(() => {
    const consume = () => {
      const t = takeOpen(["operation"])
      const ev = t && rooms.events.find((e) => e.id === t.id)
      if (ev) setOpenId(ev.room)
    }
    consume()
    window.addEventListener(OPEN_EVENT, consume)
    return () => window.removeEventListener(OPEN_EVENT, consume)
  }, [rooms.events.length])
  const status = (r: Room) => roomStatus(r, rooms.events.find((e) => e.id === r.eventId), engine)
  const count = (s: RoomStatus[]) => rooms.rooms.filter((r) => s.includes(status(r))).length
  const done = rooms.events.filter((e) => e.readyAt)
  const avg = done.length ? done.reduce((n, e) => n + (new Date(e.readyAt!).getTime() - new Date(e.at).getTime()) / 60000, 0) / done.length : 0
  const open = rooms.rooms.find((r) => r.id === openId)
  return (
    <div className="hs-dash">
      <div className="ops-metrics">
        <Metric label={tr("Occupied")} value={count(["Occupied"])} note={tr("Patients in rooms")} icon="people" active={filter === "Occupied"} onClick={() => setFilter(filter === "Occupied" ? "All" : "Occupied")} />
        <Metric label={tr("Awaiting cleaning")} value={count(["Discharged – cleaning pending", "Cleaning in progress"])} note={tr("Discharged, terminal cleaning not done")} icon="clock" active={filter === "Discharged – cleaning pending"} onClick={() => setFilter(filter === "Discharged – cleaning pending" ? "All" : "Discharged – cleaning pending")} />
        <Metric label={tr("Awaiting verification")} value={count(["Cleaned – awaiting verification", "Verified – awaiting nurse"])} note={tr("Supervisor check or nurse confirmation")} icon="shield" active={filter === "Cleaned – awaiting verification"} onClick={() => setFilter(filter === "Cleaned – awaiting verification" ? "All" : "Cleaned – awaiting verification")} />
        <Metric label={tr("Ready")} value={count(["Ready"])} note={done.length ? `${tr("Discharge to ready")}: ${duration(avg)}` : tr("Confirmed ready for the next patient")} icon="check" active={filter === "Ready"} onClick={() => setFilter(filter === "Ready" ? "All" : "Ready")} />
      </div>
      <div className="forms-tabs" role="tablist">
        {([["rooms", "Rooms"], ["register", "Area register"], ["log", "Discharges"]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>{tr(l)}{k === "log" && rooms.events.length ? ` · ${rooms.events.length}` : ""}</button>)}
      </div>
      <p className="ops-muted">{tr("Discharge and admission are simulated events — no HIS / ADT integration.")} {tr("Risk levels, cleaning times and the UV rule")}: <b className="ct-pending">{tr("Pending KFMC confirmation")}</b></p>
      {tab === "rooms" && AREAS.filter((a) => a.risk !== "Public").map((a) => {
        const list = rooms.rooms.filter((r) => r.ward === a.ward && (filter === "All" || status(r) === filter || (filter === "Discharged – cleaning pending" && status(r) === "Cleaning in progress") || (filter === "Cleaned – awaiting verification" && status(r) === "Verified – awaiting nurse"))).sort((x, y) => x.id.localeCompare(y.id))
        if (!list.length) return null
        return (
          <article key={a.ward} className="ops-panel">
            <div className="eng-head"><h2>{a.ward}</h2><small className="ops-muted">{tr(a.risk)} · {a.pattern} · {a.terminal} {tr("on discharge")}</small>
              {/* Food v2 §5.1: a cleaner or guard who sees uncollected trays tells Food. */}
              <button className="hs-link" onClick={() => { const r = emit("trays.uncollected", { ward: a.ward, note: `seen by ${ctx.person}` }, { role: ctx.role, person: ctx.person }, { type: "ward", id: a.ward, ref: a.ward }); ctx.onToast(r.effects.join(" · ")) }}>{tr("Report uncollected trays")}</button>
            </div>
            <div className="rm-grid">
              {list.map((r) => {
                const s = status(r)
                const p = cat.patients.find((x) => x.room === r.id && x.status === "Admitted")
                return (
                  <button key={r.id} className={`rm-card ${statusTone[s]}`} onClick={() => setOpenId(r.id)}>
                    <strong>{r.id}{r.isolation && <b className="m-pill warn">{tr("Isolation")}</b>}</strong>
                    <small>{p ? `${p.mrn} · ${dietOf(p.dietId)?.name}` : "—"}</small>
                    <b className={`m-pill ${statusTone[s]}`}>{tr(s)}</b>
                  </button>
                )
              })}
            </div>
          </article>
        )
      })}
      {tab === "register" && (
        <article className="ops-panel">
          <div className="forms-table-wrap"><table className="hs-table">
            <thead><tr><th>{tr("Area")}</th><th>{tr("Floor")}</th><th>{tr("Risk level")}</th><th>{tr("Shift pattern")}</th><th>{tr("Cleaning frequency")}</th><th>{tr("Daily checklist")}</th><th>{tr("Discharge checklist")}</th><th>{tr("Rooms")}</th></tr></thead>
            <tbody>{AREAS.map((a) => <tr key={a.ward}><td><strong>{a.ward}</strong><small>{a.hospital}</small></td><td>{a.floor}</td><td><b className={`m-pill ${a.risk === "Critical" ? "bad" : a.risk === "General" ? "warn" : ""}`}>{tr(a.risk)}</b></td><td>{a.pattern}</td><td>{a.frequency}</td><td>{a.checklist}</td><td>{a.terminal}</td><td>{rooms.rooms.filter((r) => r.ward === a.ward).length || "—"}</td></tr>)}</tbody>
          </table></div>
        </article>
      )}
      {tab === "log" && (
        <article className="ops-panel">
          {rooms.events.length ? (
            <div className="forms-table-wrap"><table className="hs-table">
              <thead><tr><th>{tr("Event")}</th><th>{tr("Room")}</th><th>{tr("Patient")}</th><th>{tr("Cleaning")}</th><th>{tr("Ready")}</th></tr></thead>
              <tbody>
                {rooms.events.map((e) => {
                  const tasks = cleaningTasks(engine, e)
                  return (
                    <tr className="clickable" key={e.id} onClick={() => setOpenId(e.room)}>
                      <td><strong>{e.ref}</strong><small>{when(e.at)} · {e.by}</small></td>
                      <td>{e.room}<small>{e.ward}{e.isolation ? ` · ${tr("Isolation")}` : ""}</small></td>
                      <td>{e.mrn}<small>{e.cancelledTrays} {tr("meals cancelled")}</small></td>
                      <td>{tasks.filter((t) => t.status === "Verified").length}/{tasks.length} {tr("verified")}<small>{e.uv ? `UV · ${e.uv.by}` : ""}</small></td>
                      <td>{e.readyAt ? <>{when(e.readyAt)}<small>{duration((new Date(e.readyAt).getTime() - new Date(e.at).getTime()) / 60000)} · {e.readyBy}</small></> : "—"}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table></div>
          ) : <Empty title={tr("No discharges yet")} text={tr("Use Simulate discharge on an occupied room.")} />}
        </article>
      )}
      {open && <RoomPanel ctx={ctx} room={open} status={status(open)} onClose={() => setOpenId(null)} />}
    </div>
  )
}

function RoomPanel({ ctx, room, status, onClose }: { ctx: Ctx; room: Room; status: RoomStatus; onClose: () => void }) {
  const rooms = useRooms()
  const engine = useEngine()
  const cat = useCatering()
  const [reason, setReason] = useState("")
  const [damage, setDamage] = useState("")
  const actor = { role: ctx.role, person: ctx.person }
  const ev = rooms.events.find((e) => e.id === room.eventId)
  const p = cat.patients.find((x) => x.room === room.id && x.status === "Admitted")
  const area = areaOf(room.ward)!
  const block = readyBlocker(room, ev, engine)
  const run = (fn: () => string, ok: string) => {
    const err = fn()
    ctx.onToast(err || ok)
  }
  const evTasks = ev ? engine.tasks.filter((t) => t.correlation === ev.id) : []
  const evRequests = ev ? engine.requests.filter((r) => r.correlation === ev.id) : []
  const timeline = ev ? engine.audit.filter((a) => a.recordId === ev.id || a.recordId === ev.patientId || evTasks.some((t) => t.id === a.recordId)).reverse() : []
  return (
    <Panel title={`${tr("Room")} ${room.id}`} eyebrow={`${room.ward} · ${tr(area.risk)} · ${area.terminal}`} onClose={onClose} wide>
      <div className="eng-flow">{(["Occupied", "Discharged – cleaning pending", "Cleaning in progress", "Cleaned – awaiting verification", "Verified – awaiting nurse", "Ready"] as RoomStatus[]).map((s, i, all) => <span key={s} className={s === status ? "current" : all.indexOf(status) > i ? "done" : ""}>{tr(s)}</span>)}</div>
      {p && <KV rows={[["Patient", `${p.label} · ${p.mrn}`], ["Diet", dietOf(p.dietId)?.name || ""], ["Isolation", p.isolation ? tr("Yes") : tr("No")]]} />}
      {ev && (
        <>
          <KV rows={[["Discharge", `${ev.ref} · ${when(ev.at)} · ${ev.by}`], ["Patient", `${ev.patientLabel} · ${ev.mrn}`], ["Catering", `${ev.cancelledTrays} ${tr("future meals cancelled")}`], ["UV disinfection", ev.uv ? `${tr("Requested by")} ${ev.uv.by} · ${ev.uv.reason}` : ev.isolation ? tr("Isolation room — Infection Control decides") : tr("Not needed (non-isolation)")], ["Ready", ev.readyAt ? `${when(ev.readyAt)} · ${ev.readyBy}` : ""]]} />
          <h3>{tr("Tasks from this discharge")}</h3>
          {evTasks.map((t) => (
            <button key={t.id} className="eng-linkrow" onClick={() => openRecord({ type: "task", id: t.id })}>
              <Icon name={t.dept === "food" ? "box" : "sparkles"} size={15} />
              <span><strong>{t.ref} · {t.title}</strong><small>{t.role} · {t.dept === "food" ? tr("Catering") : tr("Housekeeping")}</small></span>
              <b className={`m-pill ${tone(t.status)}`}>{tr(t.status)}</b>
            </button>
          ))}
          {evRequests.map((r) => (
            <button key={r.id} className="eng-linkrow" onClick={() => openRecord({ type: "request", id: r.id })}>
              <Icon name="wrench" size={15} /><span><strong>{r.ref} · {r.title}</strong><small>{r.category}</small></span><b className={`m-pill ${tone(r.status)}`}>{tr(r.status)}</b>
            </button>
          ))}
        </>
      )}
      {room.state === "Turnover" && block && <p className="ct-block"><Icon name="alert" size={14} /> {tr("Room ready blocked")}: {block}</p>}
      <footer className="eng-actions">
        {room.state === "Occupied" && (ctx.role === NURSE ? <button className="ops-primary" onClick={() => run(() => simulateDischarge(room.id, actor), `${tr("Discharge recorded")} · ${room.id}`)}>{tr("Simulate discharge")} <small>({tr("no HIS integration")})</small></button> : <span className="ops-muted">{tr("Discharge is recorded by the charge nurse")}</span>)}
        {ev && room.state === "Turnover" && ev.isolation && !ev.uv && ctx.role === IPC && (
          <>
            <input placeholder={tr("Reason (e.g. C. difficile, MDRO)")} value={reason} onChange={(e) => setReason(e.target.value)} />
            <button disabled={!reason.trim()} onClick={() => run(() => requestUv(ev.id, reason, actor), tr("UV disinfection requested"))}>{tr("Request UV disinfection")}</button>
          </>
        )}
        {ev && room.state === "Turnover" && ctx.role !== NURSE && ctx.role !== IPC && (
          <>
            <input placeholder={tr("Damage found (e.g. broken bed rail)")} value={damage} onChange={(e) => setDamage(e.target.value)} />
            <button disabled={!damage.trim()} onClick={() => { reportDamage(ev.id, damage, actor); setDamage(""); ctx.onToast(tr("Work order sent to Support")) }}>{tr("Report damage")}</button>
          </>
        )}
        {room.state === "Turnover" && ctx.role === NURSE && <button className="ops-primary" disabled={Boolean(block)} title={block} onClick={() => run(() => confirmReady(room.id, actor), `${room.id} ${tr("confirmed ready")}`)}>{tr("Confirm room ready")}</button>}
        {room.state === "Turnover" && ctx.role !== NURSE && <span className="ops-muted">{tr("Room readiness is confirmed by the charge nurse")}</span>}
        {room.state === "Ready" && ctx.role === NURSE && <button onClick={() => run(() => simulateAdmission(room.id, actor), `${tr("Admission recorded")} · ${room.id}`)}>{tr("Simulate admission")}</button>}
      </footer>
      {timeline.length > 0 && <ol className="eng-timeline">{timeline.map((a) => <li key={a.id}><time>{when(a.at)}</time><div><strong>{a.ref} · {a.action}</strong>{(a.from || a.to) && <em> {a.from || "—"} → {a.to || "—"}</em>}<small>{a.actor} · {a.role}{a.comment ? ` · ${a.comment}` : ""}</small></div></li>)}</ol>}
    </Panel>
  )
}
