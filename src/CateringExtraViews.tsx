/**
 * Screens for catering improvement pass 2 (sections B–D): formula feeds, admission / transfer, reorder and
 * purchase suggestions, food-handler roster with certificate and training expiry, and the cold-room sensor feed.
 */
import { useEffect, useState } from "react"
import Icon from "./Icon"
import Select from "./Select"
import {
  ALLERGENS,
  DIETS,
  WARDS,
  changeDiet,
  dietOf,
  todayIso,
  updateCatering,
  useCatering,
  type Patient,
} from "./catering-data"
import {
  FEED_STEPS,
  FORMULA_PRODUCTS,
  FORMULA_ROOM,
  FORMULA_ROUTES,
  FREQUENCIES,
  admitPatient,
  advanceFeed,
  alertBelowMinimum,
  alertStaffExpiry,
  daysTo,
  ensureFeeds,
  feedsFor,
  foodStaff,
  orderFormula,
  sensorSweep,
  setOnDuty,
  staffBlocked,
  staffExtra,
  stockLines,
  stopFormula,
} from "./catering-extra"
import { foodConfig, saveFoodConfig } from "./food-config"
import { openRecord } from "./engine"
import { Empty, NotifyRole, Panel, type Ctx } from "./SharedViews"
import { t as tr } from "./i18n"

const actorOf = (ctx: Ctx) => ({ role: ctx.role, person: ctx.person })
const Pending = () => <b className="ct-pending">{tr("Pending KFMC confirmation")}</b>

/* ───────────── B.9 Formula feeds ───────────── */
export function useFeeds(date: string) {
  useEffect(() => { updateCatering((db) => ensureFeeds(db, date)) }, [date])
}
export function FormulaFeeds({ ctx }: { ctx: Ctx }) {
  const cat = useCatering()
  const date = todayIso()
  useFeeds(date)
  const [ward, setWard] = useState("All")
  const feeds = feedsFor(cat, date).filter((f) => ward === "All" || f.ward === ward)
  const orders = (cat.formula || []).filter((o) => o.status === "Active")
  const next = (role: string) => feeds.filter((f) => FEED_STEPS[f.status].role.includes(role)).length
  const act = (id: string) => {
    let err = ""
    updateCatering((db) => { const [out, e] = advanceFeed(db, id, actorOf(ctx)); err = e; return out })
    ctx.onToast(err || tr("Feed updated"))
  }
  return (
    <div className="hs-dash">
      <article className="ops-panel">
        <div className="eng-head">
          <div>
            <h2>{tr("Formula feeds today")} · {feeds.length}</h2>
            <small className="ops-muted">{tr("Clinical Dietitian orders → Formula Room prepares and labels → Diet Technician checks → delivered to the ward → Ward Nurse acknowledges.")} <Pending /></small>
          </div>
          {next(ctx.role) > 0 && <b className="m-pill warn">{next(ctx.role)} {tr("for you")}</b>}
        </div>
        <div className="forms-filter">{["All", ...WARDS].map((w) => <button key={w} className={ward === w ? "active" : ""} onClick={() => setWard(w)}>{w === "All" ? tr("All wards") : w}</button>)}</div>
        {!feeds.length && <Empty title={tr("No formula feeds today")} text={tr("The Clinical Dietitian orders a feed from the patient's diet order (Patients & Diets).")} />}
        <div className="ct-feeds">
          {feeds.map((f) => {
            const step = FEED_STEPS[f.status]
            const mine = step.role.includes(ctx.role)
            return (
              <article key={f.id} className={`ct-feed ${f.status === "Received" ? "done" : ""}`}>
                <header><strong>{f.time} · {f.room}</strong><b className={`m-pill ${f.status === "Received" ? "ok" : f.status === "To prepare" ? "" : "warn"}`}>{tr(f.status)}</b></header>
                <span>{f.product}</span>
                <small>{f.volumeMl} mL · {tr(f.route)} · {f.ward}</small>
                {f.label && <small className="ct-label"><Icon name="clipboard" size={12} /> {f.label}</small>}
                {step.next && (mine ? <button className="ops-primary" onClick={() => act(f.id)}>{tr(step.verb)}</button> : <div className="ct-feed-who"><small>{tr("Next")}: {tr(step.verb)} · {tr(step.role[0])}</small><NotifyRole ctx={ctx} role={step.role[0]} what={`${tr(step.verb)} · ${tr("formula feed")} ${f.room} ${f.time}`} /></div>)}
              </article>
            )
          })}
        </div>
      </article>
      {ctx.role !== FORMULA_ROOM && orders.length > 0 && (
        <article className="ops-panel">
          <h2>{tr("Active formula orders")}</h2>
          <div className="forms-table-wrap"><table className="hs-table">
            <thead><tr><th>{tr("Order")}</th><th>{tr("Patient")}</th><th>{tr("Product")}</th><th>{tr("Volume")}</th><th>{tr("Frequency")}</th><th>{tr("Route")}</th></tr></thead>
            <tbody>{orders.map((o) => { const p = cat.patients.find((x) => x.id === o.patientId); return <tr key={o.id}><td><strong>{o.ref}</strong><small>{o.by}</small></td><td>{p?.room}<small>{p?.ward}</small></td><td>{o.product}</td><td>{o.volumeMl} mL</td><td>{tr(o.frequency)}<small>{o.times.join(" · ")}</small></td><td>{tr(o.route)}</td></tr> })}</tbody>
          </table></div>
        </article>
      )}
    </div>
  )
}
/** In the patient's diet order: the Clinical Dietitian orders or stops a formula feed. */
export function FormulaOrderBox({ ctx, p }: { ctx: Ctx; p: Patient }) {
  const cat = useCatering()
  const active = (cat.formula || []).find((o) => o.patientId === p.id && o.status === "Active")
  const dietitian = ctx.role === "Clinical Dietitian"
  const [open, setOpen] = useState(false)
  const [product, setProduct] = useState(FORMULA_PRODUCTS[0])
  const [volume, setVolume] = useState("250")
  const [frequency, setFrequency] = useState("Every 6 h")
  const [route, setRoute] = useState<(typeof FORMULA_ROUTES)[number]>("NG tube")
  if (!active && !dietitian) return null
  return (
    <div className="ct-formula-box">
      <strong><Icon name="clipboard" size={14} /> {tr("Formula / enteral feed")}</strong>
      {active ? (
        <p>{active.ref} · {active.product} · {active.volumeMl} mL · {tr(active.frequency)} ({active.times.join(", ")}) · {tr(active.route)} <small>{tr("by")} {active.by}</small></p>
      ) : !open && <p className="ops-muted">{tr("No formula order.")}</p>}
      {dietitian && !open && <div className="eng-actions">{active && <button onClick={() => { updateCatering((db) => stopFormula(db, active.id, actorOf(ctx))); ctx.onToast(tr("Formula order stopped")) }}>{tr("Stop")}</button>}<button onClick={() => setOpen(true)}>{active ? tr("Change order") : tr("Order a formula feed")}</button></div>}
      {open && (
        <div className="eng-form">
          <label className="hs-field">{tr("Product")}<Select value={product} onChange={(e) => setProduct(e.target.value)}>{FORMULA_PRODUCTS.map((x) => <option key={x}>{x}</option>)}</Select></label>
          <label className="hs-field">{tr("Volume per feed (mL)")}<input inputMode="numeric" value={volume} onChange={(e) => setVolume(e.target.value)} /></label>
          <label className="hs-field">{tr("Frequency")}<Select value={frequency} onChange={(e) => setFrequency(e.target.value)}>{Object.keys(FREQUENCIES).map((x) => <option key={x} value={x}>{tr(x)} · {FREQUENCIES[x].join(", ")}</option>)}</Select></label>
          <label className="hs-field">{tr("Route")}<Select value={route} onChange={(e) => setRoute(e.target.value as typeof route)}>{FORMULA_ROUTES.map((x) => <option key={x} value={x}>{tr(x)}</option>)}</Select></label>
          <div className="eng-actions"><button onClick={() => setOpen(false)}>{tr("Cancel")}</button><button className="ops-primary" onClick={() => {
            let err = ""
            updateCatering((db) => { const [out, e] = orderFormula(db, { patientId: p.id, product, volumeMl: Number(volume), frequency, route }, actorOf(ctx)); err = e; return out })
            ctx.onToast(err || tr("Formula ordered · Formula Room tasks created"))
            if (!err) setOpen(false)
          }}>{tr("Save order")}</button></div>
        </div>
      )}
    </div>
  )
}

/* ───────────── B.11 Admission and transfer ───────────── */
export function AdmitPanel({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const [ward, setWard] = useState(WARDS[1])
  const [room, setRoom] = useState("")
  const [diet, setDiet] = useState(DIETS[0].id)
  const [allergies, setAllergies] = useState<string[]>([])
  const [err, setErr] = useState("")
  return (
    <Panel title={tr("Admit a patient")} eyebrow={tr("Synthetic patient · in production this comes from the HIS")} onClose={onClose}>
      <div className="eng-form">
        <label className="hs-field">{tr("Ward")}<Select value={ward} onChange={(e) => setWard(e.target.value)}>{WARDS.map((w) => <option key={w}>{w}</option>)}</Select></label>
        <label className="hs-field">{tr("Room / bed")}<input value={room} placeholder="4A-09" onChange={(e) => setRoom(e.target.value)} /></label>
        <label className="hs-field">{tr("Authorized diet")}<Select value={diet} onChange={(e) => setDiet(e.target.value)}>{DIETS.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></label>
        <label className="hs-field">{tr("Allergies")}<span className="ct-checkline">{ALLERGENS.map((a) => <label key={a}><input type="checkbox" checked={allergies.includes(a)} onChange={(e) => setAllergies(e.target.checked ? [...allergies, a] : allergies.filter((x) => x !== a))} /> {tr(a)}</label>)}</span></label>
      </div>
      {err && <div className="form-error"><Icon name="alert" size={16} /> {err}</div>}
      <p className="ops-muted">{tr("After the plan is released, the new patient's tray is added to every meal not yet dispatched, the batch counts follow, and the Food Server and Head Chef are alerted.")}</p>
      <footer className="eng-actions"><button onClick={onClose}>{tr("Cancel")}</button><button className="ops-primary" onClick={() => {
        let e = ""
        updateCatering((db) => { const [out, x] = admitPatient(db, { label: "", ward, room, dietId: diet, allergies }, actorOf(ctx)); e = x; return out })
        if (e) return setErr(e)
        ctx.onToast(`${tr("Admitted")} · ${ward} ${room}`)
        onClose()
      }}>{tr("Admit")}</button></footer>
    </Panel>
  )
}
export function TransferBox({ ctx, p, onDone }: { ctx: Ctx; p: Patient; onDone: () => void }) {
  const [ward, setWard] = useState(p.ward)
  const [room, setRoom] = useState(p.room)
  const [open, setOpen] = useState(false)
  if (p.status !== "Admitted") return null
  if (!open) return <button onClick={() => setOpen(true)}>{tr("Transfer to another bed")}</button>
  return (
    <div className="ct-transfer">
      <Select value={ward} onChange={(e) => setWard(e.target.value)} aria-label={tr("Ward")}>{WARDS.map((w) => <option key={w}>{w}</option>)}</Select>
      <input value={room} onChange={(e) => setRoom(e.target.value)} aria-label={tr("Room / bed")} />
      <button className="ops-primary" disabled={ward === p.ward && room === p.room} onClick={() => {
        let fx: string[] = []
        updateCatering((db) => { const [out, e] = changeDiet(db, p.id, { ward, room }, actorOf(ctx)); fx = e; return out })
        ctx.onToast(`${tr("Transferred")} · ${ward} ${room}${fx.length ? ` · ${fx.join(" · ")}` : ""}`)
        onDone()
      }}>{tr("Transfer")}</button>
    </div>
  )
}

/* ───────────── C.12 Reorder minimums and purchase suggestions ───────────── */
export function ReorderView({ ctx }: { ctx: Ctx }) {
  const cat = useCatering()
  useEffect(() => alertBelowMinimum(cat), [cat])
  const lines = stockLines(cat)
  const low = lines.filter((l) => l.onHand < l.min)
  return (
    <article className="ops-panel">
      <div className="eng-head">
        <div>
          <h2>{tr("Reorder and purchase suggestions")}</h2>
          <small className="ops-muted">{tr("Suggested purchase = the next 3 days of cycle menus for today's patients + the reorder minimum − usable stock.")} <Pending /></small>
        </div>
        <b className={`m-pill ${low.length ? "bad" : "ok"}`}>{low.length ? `${low.length} ${tr("below minimum")}` : tr("All above minimum")}</b>
      </div>
      <div className="forms-table-wrap"><table className="hs-table">
        <thead><tr><th>{tr("Item")}</th><th>{tr("Usable stock")}</th><th>{tr("Reorder minimum")}</th><th>{tr("Need · next 3 days")}</th><th>{tr("Suggested purchase")}</th></tr></thead>
        <tbody>
          {lines.sort((a, b) => Number(b.onHand < b.min) - Number(a.onHand < a.min) || b.suggested - a.suggested).map((l) => (
            <tr key={l.item}>
              <td><strong>{l.item}</strong></td>
              <td>{l.onHand} {l.unit}{l.onHand < l.min && <small className="eng-flag">{tr("Below minimum")}</small>}</td>
              <td>{l.min} {l.unit}</td>
              <td>{l.need3d} {l.unit}</td>
              <td>{l.suggested ? <b className="m-pill warn">{l.suggested} {l.unit}</b> : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {ctx.role === "Food Storekeeper" && low.length > 0 && <p className="ops-muted">{tr("The Food Storekeeper and Head Chef were alerted for each item below its minimum.")}</p>}
    </article>
  )
}

/* ───────────── D.15 Food-handling roster ───────────── */
export function StaffRoster() {
  const [staff] = useState(foodStaff)
  const [extra, setExtra] = useState(() => staffExtra(staff))
  useEffect(() => alertStaffExpiry(staff), [staff])
  const pill = (d?: string) => { const n = daysTo(d); return <b className={`m-pill ${n <= 0 ? "bad" : n <= 7 ? "bad" : n <= 30 ? "warn" : "ok"}`}>{n <= 0 ? tr("Expired") : n <= 30 ? `${n} ${tr("days")}` : tr("Valid")}</b> }
  return (
    <article className="ops-panel">
      <div className="eng-head">
        <div>
          <h2>{tr("Food-handling roster · today")}</h2>
          <small className="ops-muted">{tr("Alerts at 30, 7 and 0 days before a health certificate or food-hygiene training expires. Expired staff are blocked from food-handling tasks.")} <Pending /></small>
        </div>
      </div>
      <div className="forms-table-wrap"><table className="hs-table">
        <thead><tr><th>{tr("Name")}</th><th>{tr("Shift")}</th><th>{tr("Health certificate")}</th><th>{tr("Training")}</th><th>{tr("Food handling today")}</th></tr></thead>
        <tbody>
          {staff.map((p) => {
            const x = extra[p.id]
            const blocked = staffBlocked(p, x)
            return (
              <tr key={p.id} className={blocked ? "ct-blocked" : ""}>
                <td><strong>{p.title}</strong><small>{p.code} · {tr(p.category)}</small></td>
                <td>{tr(p.location)}</td>
                <td>{pill(p.idExpiry)}<small>{p.idExpiry}</small></td>
                <td>{pill(x?.trainingExpiry)}<small>{x?.trainingExpiry}</small></td>
                <td>{blocked ? <b className="m-pill bad">{tr("Blocked — renew first")}</b> : <label className="reg-toggle"><input type="checkbox" checked={x?.onDuty !== false} onChange={(e) => { setOnDuty(p.id, e.target.checked); setExtra(staffExtra(staff)) }} /> {x?.onDuty !== false ? tr("On duty") : tr("Off")}</label>}</td>
              </tr>
            )
          })}
        </tbody>
      </table></div>
    </article>
  )
}

/* ───────────── D.16 Cold-room sensor feed ───────────── */
export function useSensorFeed() {
  useEffect(() => {
    if (!foodConfig().sensorFeed) return
    sensorSweep()
    const t = window.setInterval(() => sensorSweep(), 5 * 60000)
    return () => window.clearInterval(t)
  }, [])
}
export function SensorPanel({ ctx }: { ctx: Ctx }) {
  const [on, setOn] = useState(foodConfig().sensorFeed)
  const [last, setLast] = useState("")
  useSensorFeed()
  const sweep = (breach?: string) => {
    const r = sensorSweep(breach)
    setLast(`${r.written} ${tr("readings written")}${r.breaches.length ? ` · ${tr("breach")}: ${r.breaches.join(", ")}` : ""}`)
    ctx.onToast(r.breaches.length ? `${tr("Sensor breach")} · ${r.breaches.join(", ")}` : `${r.written} ${tr("sensor readings written")}`)
  }
  return (
    <article className="ops-panel ct-sensor">
      <div className="eng-head">
        <div>
          <h2><Icon name="activity" size={16} /> {tr("Sensor feed (cold rooms and stores)")}</h2>
          <small className="ops-muted">{tr("When on, sensors fill the current reading on OPRP-RF-02 and the room-temperature record for every unit; a reading over the limit opens the corrective action and alerts Food Safety and Maintenance. Simulated in the demo.")} <Pending /></small>
        </div>
        <label className="reg-toggle"><input type="checkbox" checked={on} onChange={(e) => { saveFoodConfig({ sensorFeed: e.target.checked }); setOn(e.target.checked); if (e.target.checked) sweep() }} /> {on ? tr("On") : tr("Off")}</label>
      </div>
      {on && (
        <div className="eng-actions">
          <button onClick={() => sweep()}>{tr("Read sensors now")}</button>
          <button className="hx-danger" onClick={() => sweep("Cold Room 3 – Fish")}>{tr("Demo: Cold Room 3 breach")}</button>
          {last && <small className="ops-muted">{last}</small>}
        </div>
      )}
    </article>
  )
}
export const openForm = (id: string) => openRecord({ type: "form", id })
export const dietName = (id: string) => dietOf(id)?.name || id
