import { PendingBadge } from "./ui"
/**
 * Patient Menu Selection (selective menu): menu options per cycle day and meal (Head Chef builds,
 * Clinical Dietitian approves), the live selection worklist per ward × meal with the cut-off, the
 * choice panel used on the Food Server round / by the Ward Nurse / for a Dietitian override, the
 * optional patient QR page, and the cut-off settings. Menus and times are samples — Pending KFMC.
 */
import { toneOf } from "./ui/status"
import { useEffect, useState, type ReactNode } from "react"
import Icon from "./Icon"
import Select from "./Select"
import { Panel, when, type Ctx } from "./SharedViews"
import { t as tr, getLang, setLang } from "./i18n"
import { demoMode } from "./ss-config"
import { audit, notify, openRecord, updateEngine, type Actor } from "./engine"
import { foodConfig, saveFoodConfig, defaultCutoffs } from "./food-config"
import { closeMenuRound } from "./catering-forms"
import {
  CHOOSERS,
  COURSES,
  CYCLE,
  DIETS,
  MEALS,
  MENU_APPROVER,
  MENU_BUILDER,
  NOT_COLLECTED,
  RAMADAN_MEALS,
  RECIPES,
  SAMPLE,
  WARDS,
  allowed,
  courseOfRecipe,
  cutoffApplied,
  cutoffAt,
  cutoffClosed,
  cycleDay,
  defaultsFor,
  dietOf,
  menuDayFor,
  menuDraft,
  operationFor,
  optionsFor,
  recipeOf,
  saveSelection,
  selectionOf,
  setCutoffOverride,
  todayIso,
  updateCatering,
  useCatering,
  type CateringDb,
  type MenuCourse,
  type MenuDay,
  type Meal,
  type Rating,
  type Patient,
  type Selection,
} from "./catering-data"

const actorOf = (ctx: Ctx): Actor => ({ role: ctx.role, person: ctx.person })
const Pending = ({ text = "Pending KFMC confirmation" }: { text?: string }) => <PendingBadge what={text === "Pending KFMC confirmation" ? undefined : tr(text)} />
const hhmm = (d: Date) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
function left(ms: number) {
  const m = Math.max(0, Math.round(ms / 60000))
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`
}
/** Re-renders every 30 s for the cut-off countdown. */
function useTick() {
  const [, setN] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setN((n) => n + 1), 30000)
    return () => clearInterval(id)
  }, [])
}
/** When a meal's cut-off passes on the clock, close its round once (defaults + F&N-SMR). */
export function useCutoffWatcher(ctx: Ctx, cat: CateringDb, date = todayIso()) {
  useEffect(() => {
    ;[...MEALS, ...RAMADAN_MEALS].forEach((m) => {
      if (menuDayFor(cat, date, m) && cutoffClosed(cat, date, m) && !cutoffApplied(cat, date, m)) {
        const n = closeMenuRound(date, m, actorOf(ctx))
        if (n) ctx.onToast(`${tr(m)} ${tr("menu round closed")} · ${n} ${tr("on the diet default")}`)
      }
    })
  }, [cat, date])
}

/* ───────────── Menu options builder (Menus & Recipes) ───────────── */
function fromCycle(day: number, meal: Meal): MenuCourse[] {
  const ids = CYCLE[day][meal]
  return COURSES.map((course) => {
    const dishes = ids.filter((id) => courseOfRecipe(recipeOf(id)!) === course)
    return { course, choose: 1, dishes, defaultDish: dishes[0] }
  }).filter((c) => c.dishes.length)
}
export function MenuOptionsBuilder(ctx: Ctx) {
  const cat = useCatering()
  const today = cycleDay(todayIso())
  const [day, setDay] = useState(today)
  const [ramadan, setRamadan] = useState(false)
  const [meal, setMeal] = useState<Meal>("Lunch")
  const [draft, setDraft] = useState<MenuCourse[] | null>(null)
  const [comment, setComment] = useState("")
  useEffect(() => setDraft(null), [day, meal])
  const md = menuDraft(cat, day, meal)
  const builder = ctx.role === MENU_BUILDER
  const approver = ctx.role === MENU_APPROVER
  const courses = draft || md?.courses || []
  const meals = ramadan ? RAMADAN_MEALS : MEALS
  const save = (patch: Partial<MenuDay>, text: string) => {
    updateCatering((db) => {
      const cur = menuDraft(db, day, meal)
      const base: MenuDay = cur || { id: crypto.randomUUID(), cycleDay: day, meal, courses: [], status: "Draft", history: [] }
      const next: MenuDay = { ...base, ...patch, history: [...base.history, { at: new Date().toISOString(), by: `${ctx.person} (${ctx.role})`, text }] }
      let out: CateringDb = { ...db, menuDays: cur ? (db.menuDays || []).map((m) => (m.id === cur.id ? next : m)) : [...(db.menuDays || []), next] }
      // Demo: a menu approved after today's cut-off keeps the round open until someone closes it.
      if (patch.status === "Approved" && demoMode() && day === today && cutoffClosed(out, todayIso(), meal) && !cutoffApplied(out, todayIso(), meal)) out = setCutoffOverride(out, todayIso(), meal, "open")
      return out
    })
    updateEngine((e) => audit(e, actorOf(ctx), "operation", `menu:${day}:${meal}`, `Menu day ${day + 1} ${meal}`, text, { comment: patch.comment }))
  }
  const edit = (i: number, patch: Partial<MenuCourse>) => setDraft(courses.map((c, j) => (j === i ? { ...c, ...patch } : c)))
  const toggleDish = (course: (typeof COURSES)[number], id: string) => {
    const i = courses.findIndex((c) => c.course === course)
    if (i < 0) return setDraft([...courses, { course, choose: 1, dishes: [id], defaultDish: id }].sort((a, b) => COURSES.indexOf(a.course) - COURSES.indexOf(b.course)))
    const c = courses[i]
    const dishes = c.dishes.includes(id) ? c.dishes.filter((x) => x !== id) : [...c.dishes, id]
    setDraft(dishes.length ? courses.map((x, j) => (j === i ? { ...x, dishes, defaultDish: dishes.includes(x.defaultDish || "") ? x.defaultDish : dishes[0] } : x)) : courses.filter((_, j) => j !== i))
  }
  const editing = builder && draft !== null
  const problems = courses.filter((c) => c.choose > c.dishes.length).map((c) => `${c.course}: choose ${c.choose} of ${c.dishes.length}`)
  return (
    <div className="hs-dash">
      <p className="ops-muted"><Pending text={SAMPLE} /> {tr("The Head Chef builds the options per cycle day and meal; the Clinical Dietitian approves them. Only an approved menu day is offered to patients.")}</p>
      <article className="ops-panel">
        <div className="eng-head">
          <div className="forms-filter">
            <Select value={String(day)} onChange={(e) => setDay(Number(e.target.value))} aria-label={tr("Cycle day")}>{CYCLE.map((_, i) => <option key={i} value={i}>{tr("Day")} {i + 1}{i === today ? ` · ${tr("Today")}` : ""}</option>)}</Select>
            {meals.map((m) => <button key={m} className={meal === m ? "active" : ""} onClick={() => setMeal(m)}>{tr(m)}{menuDraft(cat, day, m)?.status === "Approved" ? " ✓" : ""}</button>)}
            <label className="hs-check"><input type="checkbox" checked={ramadan} onChange={(e) => { setRamadan(e.target.checked); setMeal(e.target.checked ? "Iftar" : "Lunch") }} /> {tr("Ramadan")}</label>
          </div>
          <b className={`m-pill ${md?.status === "Approved" ? "ok" : md?.status === "Returned" ? "bad" : md ? "warn" : ""}`}>{tr(md?.status || "Not built")}</b>
        </div>
        {md?.status === "Returned" && md.comment && <p className="ct-block"><Icon name="alert" size={14} /> {tr("Returned")}: {md.comment}</p>}
        {!courses.length && !editing && (
          <div className="forms-empty">
            <strong>{tr("No menu options for this day and meal yet")}</strong>
            <span>{builder ? tr("Start from the cycle menu, then adjust the dishes per course.") : tr("The Head Chef builds the options.")}</span>
            {builder && <button className="ops-primary" onClick={() => setDraft(fromCycle(day, meal))}>{tr("Start from the cycle menu")}</button>}
          </div>
        )}
        {(courses.length > 0 || editing) && (
          <div className="ct-courses">
            {COURSES.map((course) => {
              const i = courses.findIndex((c) => c.course === course)
              const c = courses[i]
              const pool = RECIPES.filter((r) => courseOfRecipe(r) === course || c?.dishes.includes(r.id))
              if (!c && !editing) return null
              return (
                <section key={course} className={`ct-course ${c ? "" : "empty"}`}>
                  <header>
                    <strong>{tr(course)}</strong>
                    {c && (editing ? <label className="ct-choose">{tr("choose")}<input type="number" min={1} max={c.dishes.length || 1} value={c.choose} onChange={(e) => edit(i, { choose: Math.max(1, Number(e.target.value) || 1) })} />{tr("of")} {c.dishes.length}</label> : <small>{tr("choose")} {c.choose} {tr("of")} {c.dishes.length}</small>)}
                  </header>
                  {!pool.length && <small className="ops-muted">{tr("No dishes of this course in the recipe list yet")} · <Pending text={SAMPLE} /></small>}
                  <div className="ct-opts">
                    {pool.filter((r) => editing || c?.dishes.includes(r.id)).map((r) => {
                      const on = Boolean(c?.dishes.includes(r.id))
                      const diets = DIETS.filter((d) => allowed(r, d)).length
                      return (
                        <span key={r.id} className={`ct-opt ${on ? "on" : ""}`}>
                          <button disabled={!editing} onClick={() => toggleDish(course, r.id)}>
                            <strong>{r.name}</strong>
                            <small>{tr(r.texture)} · {diets}/{DIETS.length} {tr("diets")}{r.allergens.length ? ` · ${r.allergens.join(", ")}` : ""}</small>
                          </button>
                          {on && <button className={`ct-star ${c!.defaultDish === r.id ? "on" : ""}`} disabled={!editing} title={tr("Default when the patient does not choose")} onClick={() => edit(i, { defaultDish: r.id })}>★</button>}
                        </span>
                      )
                    })}
                  </div>
                </section>
              )
            })}
          </div>
        )}
        {courses.length > 0 && (
          <details className="ct-coverage">
            <summary>{tr("Diet coverage — options each diet sees per course")}</summary>
            <div className="forms-table-wrap"><table className="hs-table compact">
              <thead><tr><th>{tr("Diet")}</th>{courses.map((c) => <th key={c.course}>{tr(c.course)}</th>)}<th>{tr("Default tray")}</th></tr></thead>
              <tbody>
                {DIETS.map((d) => {
                  const p = { dietId: d.id, allergies: [] } as unknown as Patient
                  const fake: MenuDay = { id: "", cycleDay: day, meal, courses, status: "Draft", history: [] }
                  const opts = optionsFor(p, fake)
                  return (
                    <tr key={d.id}>
                      <td>{d.name}</td>
                      {courses.map((c) => { const n = opts.find((o) => o.course === c.course)?.dishes.length || 0; return <td key={c.course}><b className={`m-pill ${n ? "" : c.course === "Main" ? "bad" : "warn"}`}>{n}</b></td> })}
                      <td><small>{defaultsFor(p, fake).map((id) => recipeOf(id)?.name).join(", ") || "—"}</small></td>
                    </tr>
                  )
                })}
              </tbody>
            </table></div>
          </details>
        )}
        {problems.length > 0 && <p className="ct-block"><Icon name="alert" size={14} /> {problems.join(" · ")}</p>}
        <footer className="eng-actions">
          {builder && !editing && courses.length > 0 && <button onClick={() => setDraft(courses)}>{tr("Edit options")}</button>}
          {editing && <button onClick={() => setDraft(null)}>{tr("Cancel")}</button>}
          {editing && <button disabled={!courses.length || problems.length > 0} onClick={() => { save({ courses, status: "Draft" }, md?.status === "Approved" ? "Edited — approval withdrawn" : "Draft saved"); setDraft(null); ctx.onToast(tr("Menu options saved as draft")) }}>{tr("Save draft")}</button>}
          {builder && courses.length > 0 && md?.status !== "Submitted" && md?.status !== "Approved" && <button className="ops-primary" disabled={problems.length > 0} onClick={() => {
            save({ courses, status: "Submitted", comment: undefined }, "Submitted for approval")
            updateEngine((e) => notify(e, MENU_APPROVER, "task", `Menu options for day ${day + 1} ${meal} submitted by the Head Chef — approve or return`, { type: "operation", id: `menu:${day}:${meal}` }))
            setDraft(null)
            ctx.onToast(tr("Submitted to the Clinical Dietitian"))
          }}>{tr("Submit for approval")}</button>}
          {approver && md?.status === "Submitted" && (
            <>
              <input className="ct-comment" value={comment} placeholder={tr("Comment (required to return)")} onChange={(e) => setComment(e.target.value)} />
              <button disabled={!comment.trim()} onClick={() => { save({ status: "Returned", comment }, `Returned: ${comment}`); updateEngine((e) => notify(e, MENU_BUILDER, "task", `Menu options day ${day + 1} ${meal} returned: ${comment}`, { type: "operation", id: `menu:${day}:${meal}` })); setComment(""); ctx.onToast(tr("Returned to the Head Chef")) }}>{tr("Return")}</button>
              <button className="ops-primary" onClick={() => { save({ status: "Approved", comment: comment || undefined }, "Approved per diet"); setComment(""); ctx.onToast(tr("Menu options approved — offered to patients")) }}><Icon name="check" size={14} /> {tr("Approve")}</button>
            </>
          )}
          {!builder && !approver && <span className="ops-muted">{tr("Built by the Head Chef · approved by the Clinical Dietitian")}</span>}
        </footer>
        {md && md.history.length > 0 && <ol className="eng-timeline">{md.history.slice().reverse().map((h, i) => <li key={i}><time>{when(h.at)}</time><div><strong>{tr(h.text)}</strong><small>{h.by}</small></div></li>)}</ol>}
      </article>
    </div>
  )
}

/* ───────────── Selection worklist (Patients & Diets → Selective menu) ───────────── */
type RowStatus = "Selected" | "Default" | "Not collected" | "NPO" | "Discharged" | "Pending"
function rowStatus(p: Patient, s: Selection | undefined, companion: boolean): RowStatus {
  if (p.status !== "Admitted") return "Discharged"
  if (p.npo && !companion) return "NPO"
  if (s?.status === "Selected") return "Selected"
  if (s?.status === "Default") return "Default"
  if (s?.status === "Not distributed" || s?.status === "Declined") return "Not collected"
  return "Pending"
}
const tone = (s: RowStatus) => toneOf(s)
/** Wards below this share of patients chosen can be chased by the Nutrition Supervisor (sample). */
const TARGET = 80

export function SelectionWorklist({ ctx, legacy }: { ctx: Ctx; legacy: (meal: Meal) => ReactNode }) {
  const cat = useCatering()
  useTick()
  useCutoffWatcher(ctx, cat)
  const date = todayIso()
  const op = operationFor(cat, date)
  const meals = op?.ramadan ? RAMADAN_MEALS : MEALS
  const [meal, setMeal] = useState<Meal>(() => (sessionStorage.getItem("kfmc-sm-meal") as Meal) || "Lunch")
  const allWards = ["Nutrition Supervisor", "Clinical Dietitian"].includes(ctx.role)
  const [ward, setWard] = useState(() => sessionStorage.getItem("kfmc-sm-ward") || (allWards ? "All" : WARDS[1]))
  const [open, setOpen] = useState<{ id: string; companion: boolean } | null>(null)
  const pick = (m: Meal) => { sessionStorage.setItem("kfmc-sm-meal", m); setMeal(m) }
  const pickWard = (w: string) => { sessionStorage.setItem("kfmc-sm-ward", w); setWard(w) }
  const md = menuDayFor(cat, date, meal)
  const closed = cutoffClosed(cat, date, meal)
  const at = cutoffAt(date, meal)
  const rows = cat.patients
    .filter((p) => ward === "All" || p.ward === ward)
    .sort((a, b) => a.ward.localeCompare(b.ward) || a.room.localeCompare(b.room))
    .flatMap((p) => [{ p, companion: false }, ...(p.companion ? [{ p, companion: true }] : [])])
    .map(({ p, companion }) => { const s = selectionOf(cat, date, meal, p.id, companion); return { p, companion, s, status: rowStatus(p, s, companion) } })
  const stats = WARDS.map((w) => {
    const list = cat.patients.filter((p) => p.ward === w && p.status === "Admitted" && !p.npo).map((p) => rowStatus(p, selectionOf(cat, date, meal, p.id), false))
    const chosen = list.filter((s) => s === "Selected").length
    return { ward: w, total: list.length, chosen, defaults: list.filter((s) => s === "Default").length, notCollected: list.filter((s) => s === "Not collected").length, pct: list.length ? Math.round((chosen / list.length) * 100) : 100 }
  })
  const chase = (w: string, pct: number) => {
    updateEngine((e) => notify(e, "Food Server", "sla", `${w} ${meal} menu round at ${pct}% — complete the selections before the cut-off at ${hhmm(at)}`, { type: "operation", id: date }))
    ctx.onToast(`${tr("Food Server chased")} · ${w}`)
  }
  const openRow = rows.find((r) => r.p.id === open?.id && r.companion === open?.companion)
  return (
    <article className="ops-panel ct-sm">
      <div className="eng-head">
        <div className="forms-filter">{meals.map((m) => <button key={m} className={meal === m ? "active" : ""} onClick={() => pick(m)}>{tr(m)}</button>)}</div>
        {md && (
          <span className={`ct-cutoff ${closed ? "closed" : ""}`}>
            <Icon name="clock" size={14} /> {closed ? `${tr("Locked")} · ${tr("cut-off")} ${hhmm(at)}` : `${tr("Cut-off in")} ${left(at.getTime() - Date.now())} · ${hhmm(at)}`}{cat.cutoffOverride?.[`${date}|${meal}`] === "open" && !closed ? ` · ${tr("demo: kept open")}` : ""}
            <Pending />
          </span>
        )}
      </div>
      {!md ? (
        <>
          <details className="ui-banner-details warn">
            <summary><Icon name="alert" size={14} /> <span>{tr("No approved menu options for this meal")}</span><b>{tr("Details")}</b></summary>
            <p>{tr("Each tray gets every cycle-menu dish allowed for the diet. The Head Chef builds the options in Menus & Recipes → Menu options; the Clinical Dietitian approves.")}</p>
          </details>
          {legacy(meal)}
        </>
      ) : (
        <>
          <div className="ct-wardstats">
            {(allWards ? [{ ward: "All" } as { ward: string }] : []).concat(stats).map((st) => {
              const s = stats.find((x) => x.ward === st.ward)
              return (
                <button key={st.ward} className={`ct-wardstat ${ward === st.ward ? "active" : ""}`} onClick={() => pickWard(st.ward)}>
                  <strong>{st.ward === "All" ? tr("All wards") : st.ward}</strong>
                  {s ? <small>{s.chosen}/{s.total} {tr("chosen")} · {s.defaults} {tr("default")} · {s.notCollected} {tr("not collected")}</small> : <small>{stats.reduce((n, x) => n + x.chosen, 0)}/{stats.reduce((n, x) => n + x.total, 0)} {tr("chosen")}</small>}
                  {s && <i className="ct-bar"><span style={{ width: `${s.pct}%` }} className={s.pct >= TARGET ? "ok" : ""} /></i>}
                </button>
              )
            })}
          </div>
          {ctx.role === "Nutrition Supervisor" && !closed && stats.filter((s) => s.pct < TARGET).length > 0 && (
            <p className="ct-note">{tr("Below target")} ({TARGET}%): {stats.filter((s) => s.pct < TARGET).map((s) => <button key={s.ward} className="eng-link" onClick={() => chase(s.ward, s.pct)}>{s.ward} {s.pct}% · {tr("chase")}</button>)}</p>
          )}
          {demoMode() && (
            <div className="ct-note ct-demo">
              {tr("Demo")}:
              {!closed ? <button onClick={() => { updateCatering((db) => setCutoffOverride(db, date, meal, "closed")); const n = closeMenuRound(date, meal, actorOf(ctx)); ctx.onToast(`${tr(meal)} ${tr("menu round closed")} · ${n} ${tr("on the diet default")}`) }}>{tr("Reach the cut-off now")}</button>
                : <button onClick={() => { updateCatering((db) => setCutoffOverride(db, date, meal, "open")); ctx.onToast(tr("Menu round reopened (demo)")) }}>{tr("Reopen the round")}</button>}
            </div>
          )}
          {ctx.mobile ? (
            <div className="ct-beds">
              {rows.map(({ p, companion, s, status }) => (
                <button key={p.id + companion} className="ct-bed" onClick={() => setOpen({ id: p.id, companion })}>
                  <span><strong>{p.room}{companion ? ` · ${tr("Companion")}` : ""}</strong><b className={`m-pill ${tone(status)}`}>{tr(status)}</b></span>
                  <small>{companion ? tr("Normal diet") : dietOf(p.dietId)?.name}{p.allergies.length && !companion ? ` · ⚠ ${p.allergies.join(", ")}` : ""}</small>
                  <small>{s?.items.length ? s.items.map((id) => recipeOf(id)?.name).join(", ") : s?.reason || "—"}</small>
                </button>
              ))}
            </div>
          ) : (
            <div className="forms-table-wrap"><table className="hs-table">
              <thead><tr><th>{tr("Bed")}</th><th>{tr("Patient")}</th><th>{tr("Diet")}</th><th>{tr("Allergies")}</th><th>{tr("Status")}</th><th>{tr("Chosen dishes")}</th><th>{tr("Chosen by")}</th><th>{tr("Time")}</th></tr></thead>
              <tbody>
                {rows.map(({ p, companion, s, status }) => (
                  <tr key={p.id + companion} className="clickable" onClick={() => setOpen({ id: p.id, companion })}>
                    <td><strong>{p.room}</strong>{companion && <small>{tr("Companion")}</small>}</td>
                    <td>{p.label}<small>{p.mrn}</small></td>
                    <td>{companion ? tr("Normal diet") : dietOf(p.dietId)?.name}</td>
                    <td>{companion ? "—" : p.allergies.join(", ") || "—"}</td>
                    <td><b className={`m-pill ${tone(status)}`}>{tr(status)}</b>{s?.reason && status !== "Selected" && <small>{s.reason}</small>}{s?.invalidated && <small className="eng-flag">{s.invalidated}</small>}</td>
                    <td><small>{s?.items.map((id) => recipeOf(id)?.name).join(", ") || "—"}</small></td>
                    <td><small>{s?.by ? `${s.by}` : "—"}{s?.channel ? ` · ${tr(s.channel)}` : ""}</small></td>
                    <td><small>{s?.at ? when(s.at) : "—"}</small>{s?.smrRecordId && <button className="eng-link" onClick={(e) => { e.stopPropagation(); openRecord({ type: "form", id: s.smrRecordId! }) }}>F&N-SMR</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </>
      )}
      {openRow && md && <ChoosePanel ctx={ctx} p={openRow.p} companion={openRow.companion} meal={meal} md={md} closed={closed} onClose={() => setOpen(null)} />}
    </article>
  )
}

/** One bed: the options allowed for this patient's diet and allergies, per course. */
function ChoosePanel({ ctx, p, companion, meal, md, closed, onClose }: { ctx: Ctx; p: Patient; companion: boolean; meal: Meal; md: MenuDay; closed: boolean; onClose: () => void }) {
  const cat = useCatering()
  const date = todayIso()
  const s = selectionOf(cat, date, meal, p.id, companion)
  const [items, setItems] = useState<string[]>(s?.status === "Selected" ? s.items : [])
  const [reason, setReason] = useState("")
  const [notes, setNotes] = useState("")
  const [error, setError] = useState("")
  const channel = CHOOSERS[ctx.role]
  const override = channel === "Dietitian override"
  const canChoose = Boolean(channel) && (!closed || override) && p.status === "Admitted" && (!p.npo || companion)
  const opts = optionsFor(p, md, companion)
  const defaults = defaultsFor(p, md, companion)
  const toggle = (course: MenuCourse, id: string) => {
    const inCourse = items.filter((x) => course.dishes.includes(x))
    if (items.includes(id)) return setItems(items.filter((x) => x !== id))
    if (course.choose === 1) return setItems([...items.filter((x) => !course.dishes.includes(x)), id])
    if (inCourse.length < course.choose) setItems([...items, id])
  }
  const run = (patch: Parameters<typeof saveSelection>[4], done: string) => {
    let err = ""
    updateCatering((db) => { const [out, e] = saveSelection(db, date, meal, p.id, { ...patch, companion }, actorOf(ctx)); err = e; return e ? db : out })
    if (err) return setError(err)
    ctx.onToast(done)
    onClose()
  }
  return (
    <Panel title={`${p.room}${companion ? ` · ${tr("Companion")}` : ""} · ${tr(meal)}`} eyebrow={`${p.label} · ${p.mrn} · ${companion ? tr("Normal diet") : dietOf(p.dietId)?.name}${!companion && p.allergies.length ? ` · ⚠ ${tr("Allergy")}: ${p.allergies.join(", ")}` : ""}`} onClose={onClose}>
      {channel === "Nurse on behalf" && <p className="ct-note">{tr("Choosing on behalf of a patient who can't choose.")}</p>}
      {override && closed && <p className="ct-note">{tr("After the cut-off only a clinical override is possible — give the reason.")}</p>}
      {!channel && <p className="ct-note">{tr("Read only — the Food Server, Ward Nurse or Clinical Dietitian records the choice. Kitchen roles can't change a selection.")}</p>}
      {channel && closed && !override && <p className="ct-note"><Icon name="clock" size={14} /> {tr("Locked after the cut-off")} ({hhmm(cutoffAt(date, meal))}).</p>}
      {p.npo && !companion ? <p className="ct-note">{tr("NPO — no oral tray, no selection.")}</p> : (
        <div className="ct-choose-list">
          {opts.map((c) => (
            <section key={c.course}>
              <header><strong>{tr(c.course)}</strong><small>{tr("choose")} {c.choose}</small></header>
              <div className="ct-opts">
                {c.dishes.map((id) => {
                  const r = recipeOf(id)!
                  return (
                    <button key={id} className={`ct-opt pick ${items.includes(id) ? "on" : ""}`} disabled={!canChoose} onClick={() => toggle(c, id)}>
                      <strong>{r.name}</strong>
                      <small>{r.portion}{defaults.includes(id) ? ` · ${tr("default")}` : ""}{r.allergens.length ? ` · ${r.allergens.join(", ")}` : ""}</small>
                    </button>
                  )
                })}
              </div>
            </section>
          ))}
          <small className="ops-muted">{tr("Only dishes allowed for this diet and free of the patient's allergens are shown.")} {md.courses.reduce((n, c) => n + c.dishes.length, 0) - opts.reduce((n, c) => n + c.dishes.length, 0)} {tr("hidden")}.</small>
        </div>
      )}
      {override && <label className="hs-field">{tr("Clinical reason for the override")}<input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={tr("e.g. swallowing assessment — soft texture only")} /></label>}
      {error && <div className="form-error"><Icon name="alert" size={16} /> {error}</div>}
      {s && <p className="ops-muted">{tr("Current")}: {tr(s.status)}{s.items.length ? ` · ${s.items.map((id) => recipeOf(id)?.name).join(", ")}` : ""}{s.by ? ` · ${s.by} · ${tr(s.channel || "")}` : ""}</p>}
      <footer className="eng-actions">
        {canChoose && !(p.npo && !companion) && (
          <>
            <Select value={reason} onChange={(e) => setReason(e.target.value)} aria-label={tr("Not collected — reason")}><option value="">{tr("Not collected…")}</option>{NOT_COLLECTED.map((r) => <option key={r}>{r}</option>)}</Select>
            <button disabled={!reason} onClick={() => run({ status: reason === "Declined" ? "Declined" : "Not distributed", reason, notes }, `${p.room} · ${tr("not collected")} · ${tr(reason)}`)}>{tr("Save reason")}</button>
            <button className="ops-primary" disabled={!items.length} onClick={() => run({ status: "Selected", items, notes }, `${p.room} · ${tr("selection saved")}`)}>{tr("Save choice")}</button>
          </>
        )}
      </footer>
    </Panel>
  )
}

/* ───────────── Patient self-service (QR on the bed) ───────────── */
/** Link printed as a QR code on the bed: tied to the bed and the MRN; no login. */
export const patientLink = (p: Patient) => `${window.location.origin}${window.location.pathname}#patient-menu?room=${encodeURIComponent(p.room)}&mrn=${encodeURIComponent(p.mrn)}`
export function PatientMenuPage() {
  const cat = useCatering()
  useTick()
  const q = new URLSearchParams(window.location.hash.split("?")[1] || "")
  const p = cat.patients.find((x) => x.room === q.get("room") && x.mrn === q.get("mrn"))
  const date = todayIso()
  const meals = (operationFor(cat, date)?.ramadan ? RAMADAN_MEALS : MEALS).filter((m) => menuDayFor(cat, date, m))
  const [meal, setMeal] = useState<Meal | null>(null)
  const [items, setItems] = useState<string[]>([])
  const [msg, setMsg] = useState("")
  const [, setLangTick] = useState(0)
  const m = meal || meals.find((x) => !cutoffClosed(cat, date, x)) || meals[0]
  const md = m ? menuDayFor(cat, date, m) : undefined
  const s = p && m ? selectionOf(cat, date, m, p.id) : undefined
  useEffect(() => setItems(s?.status === "Selected" ? s.items : []), [m, s?.at])
  const lang = getLang()
  const page = (body: ReactNode) => (
    <main className="pm-page" dir={lang === "ar" ? "rtl" : "ltr"}>
      <header><strong>{tr("Your meal")}</strong><button data-bilingual onClick={() => { setLang(lang === "ar" ? "en" : "ar"); setLangTick((n) => n + 1) }}>{lang === "ar" ? "English" : "العربية"}</button></header>
      {body}
    </main>
  )
  if (!foodConfig().patientQr) return page(<p>{tr("Patient self-service is switched off.")}</p>)
  if (!p || p.status !== "Admitted") return page(<p>{tr("This bed link is not valid. Please ask the food server.")}</p>)
  if (p.npo) return page(<p>{tr("You are fasting (NPO) — no meal is served. Please ask your nurse.")}</p>)
  if (!m || !md) return page(<p>{tr("The menu for today is not open yet.")}</p>)
  const closed = cutoffClosed(cat, date, m)
  const opts = optionsFor(p, md)
  return page(
    <>
      <p className="pm-who">{p.room} · {dietOf(p.dietId)?.name}</p>
      <PatientFeedback patientId={p.id} />
      <div className="forms-filter">{meals.map((x) => <button key={x} className={m === x ? "active" : ""} onClick={() => setMeal(x)}>{tr(x)}</button>)}</div>
      <p className="ops-muted">{closed ? `${tr("Locked")} · ${tr("cut-off")} ${hhmm(cutoffAt(date, m))}` : `${tr("Choose before")} ${hhmm(cutoffAt(date, m))}`}</p>
      {opts.map((c) => (
        <section key={c.course} className="pm-course">
          <h3>{tr(c.course)} <small>· {tr("choose")} {c.choose}</small></h3>
          {c.dishes.map((id) => (
            <button key={id} className={`ct-opt pick ${items.includes(id) ? "on" : ""}`} disabled={closed} onClick={() => setItems(items.includes(id) ? items.filter((x) => x !== id) : c.choose === 1 ? [...items.filter((x) => !c.dishes.includes(x)), id] : items.filter((x) => c.dishes.includes(x)).length < c.choose ? [...items, id] : items)}>
              <strong>{recipeOf(id)?.name}</strong>
            </button>
          ))}
        </section>
      ))}
      {msg && <p className="ct-note">{msg}</p>}
      {!closed && <button className="ops-primary pm-save" disabled={!items.length} onClick={() => {
        let err = ""
        updateCatering((db) => { const [out, e] = saveSelection(db, date, m, p.id, { status: "Selected", items, channel: "Patient (QR)" }, { role: "Patient", person: `Patient ${p.room}` }); err = e; return e ? db : out })
        setMsg(err || tr("Thank you — your choice is saved."))
      }}>{tr("Save my choice")}</button>}
      {s?.status === "Selected" && <p className="ops-muted">{tr("Saved")}: {s.items.map((id) => recipeOf(id)?.name).join(", ")}</p>}
    </>,
  )
}

/** After a meal is delivered the patient can rate it (temperature, taste, quantity) from the bed link. */
function PatientFeedback({ patientId }: { patientId: string }) {
  const cat = useCatering()
  const t = cat.trays.filter((x) => x.date === todayIso() && x.patientId === patientId && ["Delivered", "Collected"].includes(x.status) && !x.feedback && !x.companion).sort((a, b) => b.history[b.history.length - 1].at.localeCompare(a.history[a.history.length - 1].at))[0]
  const [v, setV] = useState<Record<"temp" | "taste" | "qty", Rating>>({ temp: "Good", taste: "Good", qty: "Good" })
  if (!t) return null
  const q = (k: "temp" | "taste" | "qty", label: string) => <label className="hs-field">{tr(label)}<span className="forms-filter">{(["Good", "OK", "Poor"] as Rating[]).map((r) => <button key={r} className={v[k] === r ? "active" : ""} onClick={() => setV({ ...v, [k]: r })}>{tr(r)}</button>)}</span></label>
  return (
    <section className="pm-feedback">
      <h3>{tr("How was your")} {tr(t.meal)}?</h3>
      {q("temp", "Food temperature")}{q("taste", "Taste")}{q("qty", "Quantity")}
      <button className="ops-primary" onClick={() => updateCatering((db) => ({ ...db, trays: db.trays.map((x) => (x.id === t.id ? { ...x, feedback: { ...v, by: `Patient ${t.room}`, at: new Date().toISOString(), channel: "Patient (QR)" } } : x)) }))}>{tr("Send")}</button>
    </section>
  )
}

/* ───────────── Food Settings: cut-offs, buffer, patient QR ───────────── */
export function MenuSettings({ edit }: { edit: boolean }) {
  const [c, setC] = useState(foodConfig())
  const put = (patch: Partial<typeof c>) => { saveFoodConfig(patch); setC(foodConfig()) }
  return (
    <article className="ops-panel">
      <span className="eyebrow">{tr("Pending KFMC confirmation")}</span>
      <h2>{tr("Selective menu")}</h2>
      <div className="forms-table-wrap"><table className="hs-table compact">
        <thead><tr><th>{tr("Meal")}</th><th>{tr("Cut-off")}</th><th>{tr("Evening before")}</th><th>{tr("Cooking starts")}</th></tr></thead>
        <tbody>
          {[...MEALS, ...RAMADAN_MEALS].map((m) => {
            const v = c.cutoffs[m] || defaultCutoffs[m]
            return (
              <tr key={m}>
                <td>{tr(m)}</td>
                <td><input type="time" disabled={!edit} value={v.time} onChange={(e) => put({ cutoffs: { ...c.cutoffs, [m]: { ...v, time: e.target.value } } })} /></td>
                <td><input type="checkbox" disabled={!edit} checked={Boolean(v.dayBefore)} onChange={(e) => put({ cutoffs: { ...c.cutoffs, [m]: { ...v, dayBefore: e.target.checked } } })} /></td>
                <td><input type="time" disabled={!edit} value={c.cookStart[m] || ""} onChange={(e) => put({ cookStart: { ...c.cookStart, [m]: e.target.value } })} /></td>
              </tr>
            )
          })}
        </tbody>
      </table></div>
      <label className="hs-field">{tr("Production buffer on top of the selections (%)")}<input type="number" min={0} max={50} disabled={!edit} value={c.bufferPct} onChange={(e) => put({ bufferPct: Math.max(0, Number(e.target.value) || 0) })} /></label>
      <label className="hs-field">{tr("Issue ingredients this many minutes before cooking starts")}<input type="number" min={0} max={240} disabled={!edit} value={c.issueLeadMin} onChange={(e) => put({ issueLeadMin: Math.max(0, Number(e.target.value) || 0) })} /></label>
      <label className="hs-field">{tr("Kitchen day started by")}<input type="time" disabled={!edit} value={c.createBy} onChange={(e) => put({ createBy: e.target.value })} /></label>
      <label className="hs-field">{tr("Waste above this % of a dish flags it for menu review")}<input type="number" min={5} max={100} disabled={!edit} value={c.wastePct} onChange={(e) => put({ wastePct: Math.max(5, Number(e.target.value) || 30) })} /></label>
      <label className="hs-check"><input type="checkbox" disabled={!edit} checked={c.patientQr} onChange={(e) => put({ patientQr: e.target.checked })} /> {tr("Patients may choose their own meal from a QR code on the bed (no login; bed + MRN)")}</label>
    </article>
  )
}
