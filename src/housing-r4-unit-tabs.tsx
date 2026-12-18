/**
 * Round 4 · editable unit-detail tabs. Each action reuses the existing housing function and its
 * role check, and every change lands in the housing audit (who, when, old → new, reason):
 *  - Rooms & beds: add / edit / deactivate rooms (Planning Unit Head, Housing Admin. Chairperson,
 *    Housing Supervisor) — saveRoom / setRoomActive in housing-master.ts.
 *  - Maintenance: Under maintenance / Blocked / Back in service with a reason (setUnitState), raise a
 *    maintenance request for the unit, and the Maintenance Supervisor's assign / fix steps.
 *  - Requests: the Housing Coordinator starts a relocation or evacuation for the resident through
 *    the normal request form (Form 8.5 / 8.3).
 *  - Utilities: enter a month's reading and charge through saveBill (Coordinator, Supervisor).
 * The Housing Coordinator and other roles without master-data rights see the tabs read-only.
 */
import { useState } from "react"
import Icon from "./Icon"
import Select from "./Select"
import { t as tr } from "./i18n"
import { R_MAINT, billTotal, maintCategories, technicians, utilityTypes, type HousingDb, type MaintCategory, type RequestKind, type Unit } from "./housing-data"
import { can } from "./housing-rules"
import { assignMaint, fixMaint, saveBill, type Actor, type Out } from "./housing-service"
import { canMaster, roomNamed, saveRoom, setRoomActive, setUnitState, um, type RoomType } from "./housing-master"
import { canRaiseMaint, closeNoResidentMaint, raiseUnitMaint } from "./housing-r4-unit"
import { NameText } from "./housing-r4-names"
import { ErrorLine, stamp, useApply } from "./HousingExtras"
import { NewRequest } from "./HousingViews"

type Save = (db: HousingDb, msg: string) => void
type Run = (c: (d: HousingDb) => string, msg: string) => string
const ROOM_TYPES: RoomType[] = ["Bedroom", "Living", "Maid's room"]
const SLOTS = ["Morning (8–12)", "Afternoon (12–4)", "Evening (4–8)", "Any time"]

/* ───────────── Rooms & beds ───────────── */
type RoomDraft = { id: string; name_en: string; name_ar: string; type: RoomType; shared: boolean; beds: number; reason: string }
const blankRoom: RoomDraft = { id: "", name_en: "", name_ar: "", type: "Bedroom", shared: false, beds: 1, reason: "" }
export function RoomsTab({ unit, actor, run }: { unit: Unit; actor: Actor; run: Run }) {
  const x = um(unit)
  const rooms = x.roomList || []
  const canEdit = canMaster(actor.role, "edit", "room")
  const canOff = canMaster(actor.role, "deactivate", "room")
  const [draft, setDraft] = useState<RoomDraft | null>(null)
  const [off, setOff] = useState<{ id: string; reason: string } | null>(null)
  const [err, setErr] = useState("")
  const save = () => {
    if (!draft) return
    const e = run((d) => saveRoom(d, actor, unit.id, draft.id, { name_en: draft.name_en, name_ar: draft.name_ar, type: draft.type, shared: draft.shared, beds: Number(draft.beds) }, draft.reason), tr(draft.id ? "Room updated" : "Room added"))
    setErr(e)
    if (!e) setDraft(null)
  }
  return (
    <>
      <div className="forms-table-wrap"><table className="hs-table compact" data-testid="hr4-rooms">
        <thead><tr><th>{tr("Room")}</th><th>{tr("Type")}</th><th>{tr("Shared")}</th><th>{tr("Beds")}</th><th>{tr("Status")}</th>{(canEdit || canOff) && <th aria-label={tr("Actions")} />}</tr></thead>
        <tbody>
          {rooms.map((r) => (
            <tr key={r.id} className={r.active ? "" : "hm-off"}>
              <td><NameText x={roomNamed(r)} /></td><td>{tr(r.type)}</td><td>{r.shared ? tr("Yes") : tr("No")}</td><td>{r.beds}</td>
              <td>{r.active ? tr("Active") : <b className="m-pill mute">{tr("Deactivated")}</b>}</td>
              {(canEdit || canOff) && (
                <td className="hr4-row-actions">
                  {canEdit && <button type="button" onClick={() => { setErr(""); setOff(null); setDraft({ id: r.id, ...roomNamed(r), type: r.type, shared: r.shared, beds: r.beds, reason: "" }) }}>{tr("Edit")}</button>}
                  {canOff && <button type="button" onClick={() => { setErr(""); setDraft(null); setOff({ id: r.id, reason: "" }) }}>{tr(r.active ? "Deactivate" : "Reactivate")}</button>}
                </td>
              )}
            </tr>
          ))}
          {!rooms.length && <tr><td colSpan={6} className="ops-muted">{tr("No rooms recorded — single-space unit.")}</td></tr>}
        </tbody>
      </table></div>
      {canEdit && !draft && <div className="hm-actions"><button type="button" onClick={() => { setErr(""); setOff(null); setDraft({ ...blankRoom }) }}><Icon name="plus" size={14} /> {tr("Add room")}</button></div>}
      {draft && (
        <div className="hm-state hr4-form" data-testid="hr4-room-form">
          <h3>{tr(draft.id ? "Edit room" : "Add room")}</h3>
          <div className="hs-form-grid">
            <label className="hs-field">{tr("Name (English)")}<input value={draft.name_en} onChange={(e) => setDraft({ ...draft, name_en: e.target.value })} placeholder="Bedroom 3" /></label>
            <label className="hs-field">{tr("Name (Arabic)")}<input dir="rtl" value={draft.name_ar} onChange={(e) => setDraft({ ...draft, name_ar: e.target.value })} /></label>
            <label className="hs-field">{tr("Type")}<Select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value as RoomType })}>{ROOM_TYPES.map((t) => <option key={t} value={t}>{tr(t)}</option>)}</Select></label>
            <label className="hs-field">{tr("Beds")}<input type="number" min={0} max={8} value={draft.beds} onChange={(e) => setDraft({ ...draft, beds: Number(e.target.value) })} /></label>
            <label className="hs-check"><input type="checkbox" checked={draft.shared} onChange={(e) => setDraft({ ...draft, shared: e.target.checked })} /> {tr("Shared")}</label>
            <label className="hs-field">{tr("Reason (required)")}<input value={draft.reason} onChange={(e) => setDraft({ ...draft, reason: e.target.value })} /></label>
          </div>
          <div className="forms-editor-foot"><button type="button" onClick={() => setDraft(null)}>{tr("Cancel")}</button><button type="button" className="ops-primary" disabled={!draft.reason.trim() || !draft.name_en.trim()} onClick={save}>{tr("Save changes")}</button></div>
        </div>
      )}
      {off && (
        <div className="hm-state hr4-form">
          <h3>{tr(rooms.find((r) => r.id === off.id)?.active ? "Deactivate room" : "Reactivate room")}</h3>
          <label className="hs-field">{tr("Reason (required)")}<input value={off.reason} onChange={(e) => setOff({ ...off, reason: e.target.value })} /></label>
          <div className="forms-editor-foot"><button type="button" onClick={() => setOff(null)}>{tr("Cancel")}</button><button type="button" className="ops-primary" disabled={!off.reason.trim()} onClick={() => { const r = rooms.find((y) => y.id === off.id); const e = run((d) => setRoomActive(d, actor, unit.id, off.id, !r?.active, off.reason), tr("Saved")); setErr(e); if (!e) setOff(null) }}>{tr("Apply")}</button></div>
        </div>
      )}
      {err && <p className="form-error">{err}</p>}
      {!canEdit && <p className="ops-muted">{tr("View only — rooms are changed by the Planning Unit Head, the Housing Admin. Chairperson or the Housing Supervisor.")}</p>}
    </>
  )
}

/* ───────────── Maintenance ───────────── */
export function MaintTab({ db, unit, actor, run, onSave }: { db: HousingDb; unit: Unit; actor: Actor; run: Run; onSave: Save }) {
  const list = db.maintenance.filter((q) => q.unitId === unit.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const maintable = canMaster(actor.role, "maintStatus", "unit")
  const [state, setState] = useState({ status: "", reason: "", err: "" })
  const [raise, setRaise] = useState<{ category: MaintCategory; description: string; slot: string } | null>(null)
  const [step, setStep] = useState<Record<string, { tech: string; note: string }>>({})
  const { error, apply } = useApply(onSave)
  const options = [...(["Under maintenance", "Blocked"].includes(unit.status) ? ["Back in service"] : []), ...(unit.status !== "Under maintenance" ? ["Under maintenance"] : []), ...(unit.status !== "Blocked" && unit.status !== "Occupied" ? ["Blocked"] : [])]
  return (
    <>
      {maintable && (
        <div className="hm-state">
          <h3>{tr("Maintenance status")}</h3>
          <p className="ops-muted">{tr("Under maintenance or Blocked takes the unit out of allocation until it is back in service. A reason is required.")}</p>
          <div className="hs-form-grid">
            <label className="hs-field">{tr("Status")}<Select value={state.status} onChange={(e) => setState({ ...state, status: e.target.value })}><option value="">{tr("No change")}</option>{options.map((s) => <option key={s} value={s}>{tr(s)}</option>)}</Select></label>
            <label className="hs-field">{tr("Reason (required)")}<input value={state.reason} onChange={(e) => setState({ ...state, reason: e.target.value })} /></label>
          </div>
          <button type="button" className="ops-primary" disabled={!state.status || !state.reason.trim()} onClick={() => { const err = run((d) => setUnitState(d, actor, unit.id, { status: state.status as never }, state.reason), tr("Unit updated")); setState({ status: "", reason: "", err }) }}>{tr("Apply")}</button>
          {state.err && <p className="form-error">{state.err}</p>}
        </div>
      )}
      {canRaiseMaint(actor.role) && !raise && <div className="hm-actions"><button type="button" onClick={() => setRaise({ category: "AC", description: "", slot: SLOTS[3] })}><Icon name="plus" size={14} /> {tr("Raise maintenance request")}</button></div>}
      {raise && (
        <div className="hm-state hr4-form" data-testid="hr4-maint-form">
          <h3>{tr("Raise maintenance request")}</h3>
          <div className="hs-form-grid">
            <label className="hs-field">{tr("Category")}<Select value={raise.category} onChange={(e) => setRaise({ ...raise, category: e.target.value as MaintCategory })}>{maintCategories.map((c) => <option key={c} value={c}>{tr(c)}</option>)}</Select></label>
            <label className="hs-field">{tr("Preferred time")}<Select value={raise.slot} onChange={(e) => setRaise({ ...raise, slot: e.target.value })}>{SLOTS.map((s) => <option key={s} value={s}>{tr(s)}</option>)}</Select></label>
            <label className="hs-field hr4-wide">{tr("What is wrong?")}<textarea value={raise.description} onChange={(e) => setRaise({ ...raise, description: e.target.value })} /></label>
          </div>
          <div className="forms-editor-foot"><button type="button" onClick={() => setRaise(null)}>{tr("Cancel")}</button><button type="button" className="ops-primary" disabled={!raise.description.trim()} onClick={() => apply(raiseUnitMaint(db, actor, unit.id, raise), () => setRaise(null))}>{tr("Submit")}</button></div>
        </div>
      )}
      <ErrorLine text={error} />
      {list.length ? (
        <div className="forms-table-wrap"><table className="hs-table compact">
          <thead><tr><th>{tr("Ref")}</th><th>{tr("Problem")}</th><th>{tr("Raised")}</th><th>{tr("Status")}</th>{actor.role === R_MAINT || canMaster(actor.role, "edit", "unit") ? <th aria-label={tr("Actions")} /> : null}</tr></thead>
          <tbody>{list.map((q) => {
            const s = step[q.id] || { tech: q.technician || "", note: "" }
            const set = (p: Partial<typeof s>) => setStep({ ...step, [q.id]: { ...s, ...p } })
            const handle = actor.role === R_MAINT && (q.status === "Submitted" || q.status === "Assigned")
            const close = !q.residentId && q.status === "Fixed" && (actor.role === R_MAINT || canMaster(actor.role, "edit", "unit"))
            return (
              <tr key={q.id}>
                <td><strong>{q.ref}</strong></td>
                <td>{tr(q.category)} · {q.description}{q.technician ? <small>{q.technician}</small> : null}</td>
                <td>{stamp(q.createdAt)}</td>
                <td><b className="m-pill">{tr(q.status)}</b></td>
                {actor.role === R_MAINT || canMaster(actor.role, "edit", "unit") ? (
                  <td className="hr4-row-actions">
                    {handle && <><Select value={s.tech} onChange={(e) => set({ tech: e.target.value })} aria-label={tr("Technician")}><option value="">{tr("Technician")}…</option>{technicians.map((t) => <option key={t} value={t}>{t}</option>)}</Select>
                      <button type="button" disabled={!s.tech || s.tech === q.technician} onClick={() => apply(assignMaint(db, actor, q.id, s.tech))}>{tr(q.technician ? "Reassign" : "Assign")}</button></>}
                    {handle && q.status === "Assigned" && <><input placeholder={tr("What was done")} value={s.note} onChange={(e) => set({ note: e.target.value })} /><button type="button" onClick={() => apply(fixMaint(db, actor, q.id, s.note))}>{tr("Mark fixed")}</button></>}
                    {close && <><input placeholder={tr("How was the fix checked?")} value={s.note} onChange={(e) => set({ note: e.target.value })} /><button type="button" onClick={() => apply(closeNoResidentMaint(db, actor, q.id, s.note))}>{tr("Close request")}</button></>}
                  </td>
                ) : null}
              </tr>
            )
          })}</tbody>
        </table></div>
      ) : <p className="ops-muted">{tr("No maintenance requests for this unit.")}</p>}
    </>
  )
}

/* ───────────── Requests ───────────── */
export function RequestsTab({ db, unit, actor, onSave }: { db: HousingDb; unit: Unit; actor: Actor; onSave: Save }) {
  const reqs = db.requests.filter((q) => q.planUnitId === unit.id || q.assignment?.unitId === unit.id || q.requiredUnitId === unit.id || q.currentUnitId === unit.id)
  const resident = db.residents.find((r) => r.id === unit.residentId) || db.residents.find((r) => r.unitId === unit.id)
  const canCreate = can(actor.role, "request.create.any") && !!resident
  const [kind, setKind] = useState<RequestKind | null>(null)
  return (
    <>
      {canCreate && (
        <div className="hm-actions">
          <button type="button" onClick={() => setKind("Relocation")}><Icon name="plus" size={14} /> {tr("New relocation request")}</button>
          <button type="button" onClick={() => setKind("Evacuation")}><Icon name="plus" size={14} /> {tr("New evacuation request")}</button>
        </div>
      )}
      {reqs.length ? (
        <div className="forms-table-wrap"><table className="hs-table compact"><tbody>{reqs.map((q) => <tr key={q.id}><td><strong>{q.ref}</strong></td><td>{tr(q.kind)} · {db.residents.find((r) => r.id === q.residentId)?.name || ""}</td><td>{tr(q.status)}</td></tr>)}</tbody></table></div>
      ) : <p className="ops-muted">{tr("No requests for this unit.")}</p>}
      {!canCreate && <p className="ops-muted">{tr(resident ? "Requests are started by the Housing Coordinator or the resident." : "No resident — accommodation requests are planned from the waiting list.")}</p>}
      {kind && resident && <NewRequest db={db} kind={kind} actor={actor} me={resident} mobile={false} onClose={() => setKind(null)} onSave={onSave} onOpen={() => setKind(null)} />}
    </>
  )
}

/* ───────────── Utilities ───────────── */
export function UtilitiesTab({ db, unit, actor, onSave }: { db: HousingDb; unit: Unit; actor: Actor; onSave: Save }) {
  const bills = db.bills.filter((q) => q.unitId === unit.id).sort((a, b) => b.month.localeCompare(a.month))
  const types = utilityTypes(db).filter((t) => t.active)
  const canBill = can(actor.role, "bills.edit")
  const occupied = !!(unit.residentId || db.residents.some((r) => r.unitId === unit.id))
  const lastMonth = (() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7) })()
  const [f, setF] = useState({ month: lastMonth, type: types[0]?.key || "electricity", reading: "", amount: "" })
  const { error, apply } = useApply(onSave)
  const t = types.find((x) => x.key === f.type)
  const amount = f.amount !== "" ? Number(f.amount) : f.reading !== "" && t ? Math.round(Number(f.reading) * t.rate * 100) / 100 : 0
  const submit = (): Out => saveBill(db, actor, { unitId: unit.id, month: f.month, lines: [{ type: f.type, reading: f.reading === "" ? undefined : Number(f.reading), amount }] })
  return (
    <>
      {bills.length ? (
        <div className="forms-table-wrap"><table className="hs-table compact">
          <thead><tr><th>{tr("Month")}</th><th>{tr("Charges")}</th><th>{tr("Total")}</th><th>{tr("Status")}</th></tr></thead>
          <tbody>{bills.map((q) => <tr key={q.id}><td><strong>{q.month}</strong></td><td>{q.lines.map((l) => `${tr(types.find((x) => x.key === l.type)?.label || l.type)}${l.reading !== undefined ? ` ${l.reading}` : ""} · SAR ${l.amount}`).join(" · ")}</td><td>SAR {billTotal(q)}</td><td>{q.paid ? tr("Paid") : tr("Unpaid")}</td></tr>)}</tbody>
        </table></div>
      ) : <p className="ops-muted">{tr("No utility bills for this unit.")}</p>}
      {canBill && occupied && (
        <div className="hm-state hr4-form" data-testid="hr4-bill-form">
          <h3>{tr("Add a reading or charge")}</h3>
          <p className="ops-muted">{tr("Saved on the month's bill for the resident. A charge for a type already on an unpaid bill replaces it; paid bills can't change.")}</p>
          <div className="hs-form-grid">
            <label className="hs-field">{tr("Month")}<input type="month" value={f.month} onChange={(e) => setF({ ...f, month: e.target.value })} /></label>
            <label className="hs-field">{tr("Utility")}<Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{types.map((x) => <option key={x.key} value={x.key}>{tr(x.label)}</option>)}</Select></label>
            <label className="hs-field">{tr("Reading")}{t ? ` (${t.unit})` : ""}<input type="number" min={0} value={f.reading} onChange={(e) => setF({ ...f, reading: e.target.value })} /></label>
            <label className="hs-field">{tr("Amount (SAR)")}<input type="number" min={0} value={f.amount} placeholder={f.reading && t ? String(amount) : ""} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
          </div>
          <button type="button" className="ops-primary" disabled={!f.reading && !f.amount} onClick={() => apply(submit(), () => setF({ ...f, reading: "", amount: "" }))}>{tr("Save to bill")}</button>
          <ErrorLine text={error} />
        </div>
      )}
      {canBill && !occupied && <p className="ops-muted">{tr("No resident to bill — readings are recorded at check-in and check-out.")}</p>}
    </>
  )
}
