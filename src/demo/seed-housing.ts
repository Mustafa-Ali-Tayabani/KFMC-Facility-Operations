/**
 * Demo data: housing (Round 3 brief §1.2).
 *
 * Starts from the Housing base seed (loadHousing: 869 units, residents, the request samples) and
 * extends it by driving the app's own service functions with the clock frozen at each moment, so
 * every request, movement, audit line, notice, engine task and staff-meal entitlement is what the
 * screens would have produced:
 *  - a 9th housing group (Group 40, single-male bed spaces) built through the master-data functions;
 *  - six months of completed accommodations, relocations and evacuations (movements, HR handshake,
 *    make-ready cycles and the staff-meal entitlements they start and end);
 *  - open requests at every stage of the three workflows, with one returned, one rejected, one on
 *    the waiting list and one eligibility override waiting for the Support Services Director;
 *  - a 15-row waiting list, 3 months of utility bills (2 residents unpaid), 6 make-ready units,
 *    8 maintenance requests in every status and documents (2 expiring, 1 expired).
 * Guide scenarios (ctx.scenario) adjust the state so step 1 of the walkthrough is clean.
 */
import { freezeAt } from "./clock"
import { coverageCheck, countCheck, datesCheck, equalCheck, fkCheck, statusCheck, type Check } from "./checks"
import type { SeedCtx } from "./context"
import { personName } from "./names"
import {
  R_ADMIN, R_COORD, R_HPRR, R_HR, R_MAINT, R_PLAN, R_RESIDENT, R_SUP,
  currentSigners, daysOverdue, defaultDue, docTypes, hrState, isLive, loadHousing, otherReasons, residentState, saveHousing, stagesFor, templateFor, unitName, unitStatuses,
  technicians, type BillLine, type DocType, type HousingDb, type HousingRequest, type MaintCategory, type Movement, type PlanDecision, type RequestKind, type Resident, type Unit, type UnitKind, type UtilityBill, type WaitingEntry,
} from "../housing-data"
import {
  MAKE_READY_ITEMS, answerQuery, approve, assignMaint, assignUnit, checkoutUnit, completeMakeReady, confirmMaint, countersignHandover, createMaint, declineUnit, editMovement,
  evacEndorse, evacInspect, fixMaint, hrReply, importBills, planWaiting, rejectRequest, residentHandover, returnRequest, sendToHR, submitRequest, uploadDoc,
  type Actor, type Out,
} from "../housing-service"
import { availability, consistencyProblems, defaultProcess, docStatus, eligibility, unitBuckets, unitChoices } from "../housing-rules"
import { M, addBuilding, addGroup, addUnit, isActive, roomNamed, setUnitState, um, unitNamed, type GroupMaster } from "../housing-master"
import { loadEntitlements } from "../events"
import { patchRequest, setTaskStatus, updateEngine, type ServiceRequest } from "../engine"
import { loadApprovals } from "../ss-data"

/* ───────────── People who sign (the housing demo accounts) ───────────── */
const COORD: Actor = { role: R_COORD, person: "Hessa Al-Dossary" }
const SUP: Actor = { role: R_SUP, person: "Mansour Al-Ghamdi" }
const PLAN: Actor = { role: R_PLAN, person: "Bandar Al-Rashid" }
const HPRR: Actor = { role: R_HPRR, person: "Dr. Mona Al-Saud" }
const ADMIN: Actor = { role: R_ADMIN, person: "Abdulrahman Al-Shehri" }
const MAINT: Actor = { role: R_MAINT, person: "Yasser Al-Harthi" }
const HR: Actor = { role: R_HR, person: "Nadia Al-Mutairi" }
const HK: Actor = { role: "Supervisor", person: "Faisal Al-Harbi" }
const DESK: Actor = { role: "Support Coordinator", person: "Noura Al-Faraj" }
const LINA = "Lina Haddad"
const STAFF_NAMES = new Set([COORD, SUP, PLAN, HPRR, ADMIN, MAINT, HR, HK, DESK].map((a) => a.person))
const ENT_KEY = "kfmc-meal-entitlements-v1"
const ENT_SEEDED = "kfmc-meal-entitlements-seeded"

/** Domain calls that failed while seeding (should stay empty; reported by the checks). */
let seedErrors: string[] = []

type Draft = Parameters<typeof submitRequest>[2]

export function seedHousingDemo(ctx: SeedCtx): void {
  seedErrors = []
  const rng = ctx.rng
  const housingScenario = !!ctx.scenario?.startsWith("housing-")

  /* ── Clock: one slot per step, in order, inside the working day (today: before the demo starts at 11:30) ── */
  const slots = new Map<number, number>()
  const tick = (day: number) => {
    const n = slots.get(day) || 0
    slots.set(day, n + 1)
    const mins = day >= 0 ? Math.min(8 * 60 + 5 + n * 9, 11 * 60 + 20) : Math.min(8 * 60 + 10 + n * 23, 17 * 60 + 30)
    freezeAt(ctx.ms(day, `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`))
  }

  /* ── Base seed, relative to today ── */
  ctx.setTime(0, "07:30")
  let db: HousingDb = loadHousing()
  db.bills = [] // rebuilt at the end: 3 months, 2 residents unpaid
  const run = (label: string, out: Out | string): boolean => {
    if (typeof out === "string") {
      if (out) seedErrors.push(`${label}: ${out}`)
      return !out
    }
    if (out.error) {
      seedErrors.push(`${label}: ${out.error}`)
      return false
    }
    db = out.db
    return true
  }
  const req = (id: string) => db.requests.find((q) => q.id === id)
  const res = (id?: string) => db.residents.find((r) => r.id === id)
  const unit = (id?: string) => db.units.find((u) => u.id === id)
  const nameCount = (name: string) => db.residents.filter((r) => r.name === name).length
  /** The resident signs on the mobile app when the name is unique; otherwise the Coordinator signs on their behalf. */
  const asResident = (r: Resident): Actor => (nameCount(r.name) === 1 ? { role: R_RESIDENT, person: r.name } : COORD)
  const mobile = () => `05${rng.int(10000000, 99999999)}`
  const lina = db.residents.find((r) => r.name === LINA)!
  const q5Leaver = req("q5")?.residentId

  // Everyone housed today already eats in the cafeteria (same record the Cafeteria screen's first load
  // writes); later move-ins and exits change it through the housing.movement_completed event.
  localStorage.setItem(ENT_KEY, JSON.stringify(db.residents.filter((r) => r.unitId).map((r) => ({ kfmcId: r.kfmcId, name: r.name, from: r.arrival, source: "Housing masterlist (initial load)" }))))
  localStorage.setItem(ENT_SEEDED, "1")

  /* ── People ── */
  let empNo = 51780000
  const taken = new Set<string>()
  const newPerson = (o: { gender: "Male" | "Female"; married?: boolean; family?: number; position: string; department: string; arrivalDay: number }): Resident => {
    let n = personName(rng, o.gender === "Male" ? "M" : "F")
    while (nameCount(n.name_en) || taken.has(n.name_en) || STAFF_NAMES.has(n.name_en)) n = personName(rng, o.gender === "Male" ? "M" : "F")
    taken.add(n.name_en)
    empNo += 11 + rng.int(0, 6)
    return {
      id: `R-${rng.uuid().slice(0, 8)}`, kfmcId: String(empNo), name: n.name_en, position: o.position, department: o.department, nationality: "Saudi", gender: o.gender,
      marital: o.married ? "Married" : "Single", mobile: mobile(), email: `${n.name_en.toLowerCase().replace(/[^a-z]+/g, ".")}@example.kfmc`, arrival: ctx.day(o.arrivalDay),
      contract: rng.pick(["MOH direct", "Operation contract", "Locum"]), family: o.married ? o.family || 3 : undefined,
    }
  }
  /** Housed residents nobody else in the demo uses yet (unique name, no request, movement, waiting row, repair or document). */
  const busy = () => new Set([...db.requests.map((q) => q.residentId), ...db.waiting.map((w) => w.residentId || ""), ...db.movements.map((m) => m.residentId), ...db.maintenance.map((m) => m.residentId), ...db.inspections.map((i) => i.residentId), ...db.docs.map((d) => d.residentId), ...taken])
  const pickHoused = (beforeDay: number, test: (r: Resident, u: Unit) => boolean = () => true): Resident | undefined => {
    const b = busy()
    const pool = db.residents.filter((r) => {
      const u = unit(r.unitId)
      return u && u.status === "Occupied" && isLive(u) && r.name !== LINA && nameCount(r.name) === 1 && !b.has(r.id) && r.arrival <= ctx.day(beforeDay - 30) && test(r, u)
    })
    const r = pool.length ? rng.pick(pool) : undefined
    if (r) taken.add(r.id)
    else seedErrors.push(`no housed resident free for day ${beforeDay}`)
    return r
  }
  const docNo = (t: DocType) => `${t === "Iqama" ? "2" : t === "Passport" ? "P" : "F"}${rng.int(100000000, 999999999)}`
  const uploadDocs = (r: Resident, day: number, family: boolean, iqamaDays = rng.int(120, 700)) => {
    const types: DocType[] = family ? ["Iqama", "Family card", "Marriage certificate"] : ["Iqama"]
    types.forEach((t, i) => {
      tick(day)
      run(`upload ${t} ${r.name}`, uploadDoc(db, COORD, r.id, { type: t, number: docNo(t), expiry: ctx.day(i === 0 ? iqamaDays : 400 + rng.int(0, 900)), fileName: `${t.toLowerCase().replace(/\s/g, "-")}-${r.kfmcId}.pdf` }))
    })
  }

  /* ── Engine side of a make-ready: Housekeeping cleans the unit before the checklist is signed ── */
  const cleanForMakeReady = (mrId: string) =>
    updateEngine((e) => {
      const t = e.tasks.find((x) => x.key === `housing:makeready:${mrId}:clean`)
      if (!t || t.status === "Completed") return e
      const n = setTaskStatus(e, t.id, "Completed", HK, "Unit cleaned for make-ready")
      return { ...n, tasks: n.tasks.map((x) => (x.id === t.id ? { ...x, done: { by: HK.person, at: new Date().toISOString(), note: "Deep clean done · kitchen and bathroom sanitised" } } : x)) }
    })
  const finishMakeReady = (unitId: string, day: number) => {
    const u = unit(unitId)
    if (!u?.makeReady) return seedErrors.push(`make-ready ${unitId}: none in progress`) && false
    tick(day)
    cleanForMakeReady(u.makeReady.id)
    tick(day)
    return run(`make-ready ${u.makeReady.ref}`, completeMakeReady(db, MAINT, unitId, {
      checklist: Object.fromEntries(MAKE_READY_ITEMS.map((i) => [i, { ok: true }])),
      meters: { electricity: String(rng.int(11000, 48000)), water: String(rng.int(120, 960)) },
      keys: 3,
      photos: [{ name: "living-area.jpg" }, { name: "bathroom.jpg" }],
    }))
  }

  /* ── Accommodation / relocation (Form 8.5 → 8.15 → make-ready → handover) ── */
  const STEP_DAYS = [0, 1, 2, 4, 5, 6, 8, 9, 9]
  const submit = (kind: RequestKind, r: Resident, day: number, extra: Partial<HousingRequest>, newResident?: Resident, actor: Actor = COORD): string | undefined => {
    tick(day)
    const before = new Set(db.requests.map((q) => q.id))
    if (!run(`submit ${kind} · ${r.name}`, submitRequest(db, actor, { kind, residentId: r.id, ...extra } as Draft, newResident))) return
    return db.requests.find((q) => !before.has(q.id))?.id
  }
  const pickUnit = (q: HousingRequest, r: Resident): Unit | undefined => {
    const c = unitChoices(db, q, r, false)
    const best = c.filter((x) => x.score === c[0]?.score).slice(0, 4)
    return best.length ? rng.pick(best).u : undefined
  }
  type Opts = { plan?: PlanDecision; note?: string; days?: number[] }
  /** Signs the request forward until it reaches `toStage` (8 = completed). */
  const advance = (id: string | undefined, start: number, toStage: number, o: Opts = {}) => {
    const days = o.days || STEP_DAYS
    for (let guard = 0; id && guard < 12; guard++) {
      const q = req(id)
      if (!q || q.status !== "In progress" || q.stage >= toStage) return
      const r = res(q.residentId)!
      const signed = q.stage === 7 && !!q.handover?.residentSign
      if (signed && toStage <= 7) return
      const day = start + days[signed ? 8 : q.stage]
      const label = `${q.ref} stage ${q.stage}`
      if (q.stage === 6) {
        if (!finishMakeReady(q.assignment!.unitId, day)) return
        continue
      }
      tick(day)
      let ok = false
      if (q.stage === 1) ok = run(label, approve(db, SUP, q, { note: q.kind === "Relocation" ? "Resident can be relocated" : "Resident can be accommodated" }))
      else if (q.stage === 2) {
        const plan = o.plan || (q.kind === "Relocation" ? "Relocate" : "Accommodate")
        const u = plan === "Accommodate" || plan === "Relocate" ? pickUnit(q, r) : undefined
        if ((plan === "Accommodate" || plan === "Relocate") && !u) return seedErrors.push(`${label}: no eligible unit`)
        ok = run(label, approve(db, PLAN, q, { plan, unitId: u?.id, note: o.note }))
      } else if (q.stage === 3) ok = run(label, approve(db, HPRR, q, {}))
      else if (q.stage === 4) {
        ok = run(label, assignUnit(db, COORD, q, {
          reference: q.ref.replace("HR", q.kind === "Relocation" ? "REL" : "ACC"), workOrder: String(18900000 + rng.int(1000, 99999)), housingType: "Inside",
          processType: defaultProcess(db, q, r), unitId: q.planUnitId!, arrivalDate: ctx.day(day + 4), arrivalTime: "10:00", contractType: r.contract,
          familyMembers: r.marital === "Married" || q.statedMarital === "Married" ? q.statedFamily || r.family || 2 : 1, domestic: "None",
          emergencyName: personName(rng).name_en, emergencyMobile: mobile(),
        }))
      } else if (q.stage === 5) ok = run(label, approve(db, ADMIN, q, { note: "Approved" }))
      else if (q.stage === 7 && !signed) {
        const u = unit(q.assignment!.unitId)!
        ok = run(label, residentHandover(db, asResident(r), q, {
          pledge: true, received: ctx.day(day), unf: { noFurniture: !u.furnished, noAppliances: false, notes: u.furnished ? "" : "Resident brings own furniture" },
          items: templateFor(u).map(([room, item]) => ({ room, item, condition: "Good" as const })), meters: { electricity: String(rng.int(11000, 48000)), water: String(rng.int(120, 960)) }, keys: 3, photos: [{ name: "check-in-living.jpg" }, { name: "check-in-bath.jpg" }],
        }))
      } else if (signed) ok = run(label, countersignHandover(db, SUP, q, SUP.person))
      if (!ok) return
    }
  }
  const accommodate = (r: Resident, day: number, group: string, kind: UnitKind, toStage: number, o: Opts & { family?: number } = {}) => {
    const g = db.groups.find((x) => x.id === group)
    const married = r.marital === "Married"
    const id = submit("Accommodation", r, day, {
      workingHours: rng.pick(["Shifts", "Day shifts only", "On-call"] as const), acceptOther: true, reasons: [otherReasons],
      otherReason: `New arrival — ${r.position}, ${r.department}${married ? ` · married — family of ${r.family}` : ""}`,
      requiredGroup: group, requiredKind: kind, requiredUnit: `${kind} · ${g?.code} · ${g?.hospital}`,
      statedMarital: married ? "Married" : undefined, statedFamily: married ? r.family : undefined,
    }, r)
    if (!id) return
    uploadDocs(r, day, married || kind === "Family flat" || kind === "Villa", o.family)
    advance(id, day, toStage, o)
    return id
  }
  const RELOC_REASONS = ["The need for a ground floor unit", "The need for a higher floor unit", "Share with specific partner", "Not bonding with the neighbour", "Distance between the unit and entertainment facilities"]
  const relocate = (r: Resident | undefined, day: number, toStage: number, o: Opts & { iqamaDays?: number } = {}) => {
    if (!r) return
    const u = unit(r.unitId)!
    const reason = rng.pick(RELOC_REASONS)
    uploadDocs(r, day, r.marital === "Married", o.iqamaDays)
    const id = submit("Relocation", r, day, { workingHours: "Shifts", acceptOther: true, reasons: [reason], otherReason: "", requiredGroup: u.group, requiredUnit: `${reason.replace(/^The need for a /, "")} · same group` }, undefined, asResident(r))
    advance(id, day, toStage, o)
    return id
  }

  /* ── Evacuation (Form 8.3) ── */
  const evacuate = (r: Resident | undefined, day: number, toStage: number, o: { exitType?: "Exit" | "Live-Out"; damage?: boolean; mrDoneDay?: number } = {}) => {
    if (!r) return
    const id = submit("Evacuation", r, day, { lastWorkingDay: ctx.day(day + 10), flightDate: ctx.day(day + 14), maximo: String(18900000 + rng.int(1000, 99999)) }, undefined, asResident(r))
    const unitId = r.unitId!
    const days = [0, 2, 3, 4]
    for (let guard = 0; id && guard < 5; guard++) {
      const q = req(id)
      if (!q || q.status !== "In progress" || q.stage >= toStage) break
      tick(day + days[q.stage])
      const label = `${q.ref} stage ${q.stage}`
      let ok = false
      if (q.stage === 1) {
        const u = unit(unitId)!
        const items = templateFor(u).map(([room, item], i) => ({ room, item, condition: (o.damage && i === 1 ? "Damaged" : "Good") as "Damaged" | "Good" }))
        ok = run(label, evacInspect(db, MAINT, q, { items, meters: { electricity: String(rng.int(11000, 48000)), water: String(rng.int(120, 960)) }, keys: o.damage ? 2 : 3, photos: [{ name: "check-out.jpg" }], extraMaintenance: [], extraMissing: [], extraDamage: 0 }))
      } else if (q.stage === 2) ok = run(label, approve(db, SUP, q, { note: "No outstanding bills" }))
      else if (q.stage === 3) ok = run(label, evacEndorse(db, asResident(r), q, { exitType: o.exitType || "Exit", keys: o.damage ? 2 : 3, endorsed: true }))
      if (!ok) break
    }
    if (o.mrDoneDay !== undefined && req(id || "")?.status === "Completed") finishMakeReady(unitId, o.mrDoneDay)
    return id
  }

  /* ════════════ 1 · Master data: the 9th housing group (opened ~6 months ago) ════════════ */
  tick(-178)
  run("add Group 40", addGroup(db, PLAN, "S-KFMC", { code: "G40", name_en: "Group 40", name_ar: "مجموعة 40", address: "KFMC Main Campus · North staff towers", housingSupervisor: SUP.person, maintSupervisor: MAINT.person }))
  tick(-178)
  run("add Block A", addBuilding(db, PLAN, "G40", { suffix: "A", name_en: "Block A", name_ar: "المبنى أ", designation: "Single Male", floors: 3, yearBuilt: 2025, lift: true }))
  for (let f = 0; f < 3; f++)
    for (let i = 1; i <= 4; i++) {
      tick(-177)
      run(`add unit G40 ${f}${i}`, addUnit(db, PLAN, `F-G40-A-${f}`, { label: `${f + 1}0${i}`, type: "Bed-space room", bedrooms: 1, bathrooms: 1, area: 34, maxOcc: 2, furnished: true, use: "Staff", beds: 2 }))
    }
  // Two units out of use: structural survey (Blocked).
  const vacantStaff = (group: string) => db.units.filter((u) => u.group === group && u.status === "Vacant" && isLive(u) && isActive(um(u)))
  ;[vacantStaff("G28")[20], vacantStaff("G36")[12]].forEach((u, i) => {
    if (!u) return
    tick(-46 + i)
    run(`block ${u.id}`, setUnitState(db, PLAN, u.id, { status: "Blocked" }, i ? "Water ingress from the roof — waiting for the contractor's assessment" : "Structural crack in the bedroom wall — engineering survey"))
  })

  /* ════════════ 2 · Six months of completed work (historic refs HR-YYYY-03xx) ════════════ */
  const seqAfterBase = Math.max(db.seq, ...db.requests.map((q) => Number(q.ref.slice(-4)) || 0))
  db.seq = 300
  const male = (pos: string, dept: string, arrivalDay: number) => newPerson({ gender: "Male", position: pos, department: dept, arrivalDay })
  const female = (pos: string, dept: string, arrivalDay: number) => newPerson({ gender: "Female", position: pos, department: dept, arrivalDay })
  const movesFromFlows: string[] = []
  const trackMoves = <T,>(f: () => T): T => {
    const before = new Set(db.movements.map((m) => m.id))
    const out = f()
    db.movements.filter((m) => !before.has(m.id)).forEach((m) => movesFromFlows.push(m.id))
    return out
  }
  trackMoves(() => {
    accommodate(male("Staff Nurse", "ER", -168), -168, "G40", "Bed space", 8)
    evacuate(pickHoused(-160)!, -160, 4, { exitType: "Exit", mrDoneDay: -152 })
    accommodate(male("Staff Nurse", "OR", -157), -157, "G40", "Bed space", 8)
    accommodate(female("Nursing Specialist", "NICU", -150), -150, "G38", "Single room", 8)
    const c9 = relocate(pickHoused(-140, (_, u) => u.group === "G34")!, -140, 8)
    const c9old = req(c9 || "")?.currentUnitId
    accommodate(male("Respiratory Therapist", "ICU", -131), -131, "G40", "Bed space", 8)
    evacuate(pickHoused(-122)!, -122, 4, { exitType: "Live-Out", damage: true, mrDoneDay: -114 })
    accommodate(male("Dialysis Technician", "Dialysis", -150), -118, "G40", "Bed space", 8)
    accommodate(newPerson({ gender: "Male", married: true, family: 3, position: "Resident Doctor", department: "OPD", arrivalDay: -112 }), -112, "G30", "Family flat", 8)
    accommodate(male("Nursing Specialist", "ICU", -103), -102, "G40", "Bed space", 8)
    evacuate(pickHoused(-95)!, -95, 4, { exitType: "Exit", mrDoneDay: -87 })
    accommodate(female("Lab Technician", "Laboratory", -93), -93, "G34", "Bed space", 8)
    const c10 = relocate(pickHoused(-80, (_, u) => u.group === "G26")!, -80, 8)
    const c10old = req(c10 || "")?.currentUnitId
    accommodate(male("Pharmacist", "Pharmacy", -140), -71, "G40", "Bed space", 8)
    evacuate(pickHoused(-60)!, -60, 4, { exitType: "Exit", damage: true, mrDoneDay: -52 })
    accommodate(male("Radiology Technician", "Radiology", -49), -49, "G28", "Bed space", 8)
    evacuate(pickHoused(-35)!, -35, 4, { exitType: "Live-Out", mrDoneDay: -27 })
    accommodate(male("Physiotherapist", "OPD", -28), -28, "G40", "Bed space", 8)
    const c11 = relocate(pickHoused(-20, (_, u) => u.group === "G38")!, -20, 8)
    const c11old = req(c11 || "")?.currentUnitId
    evacuate(pickHoused(-9)!, -9, 4, { exitType: "Exit", damage: true }) // unit stays in make-ready
    // Check-out inspections of the units the relocated residents left; the older two finished make-ready.
    ;[[c9old, -137 + 9, -137 + 13], [c10old, -80 + 11, -80 + 15], [c11old, -20 + 13, undefined]].forEach(([unitId, co, mr]) => {
      if (!unitId) return
      tick(co as number)
      if (!run(`check-out ${unitId}`, checkoutUnit(db, SUP, unitId as string, { items: templateFor(unit(unitId as string)!).map(([room, item]) => ({ room, item, condition: "Good" as const })), meters: { electricity: String(rng.int(11000, 48000)), water: String(rng.int(120, 960)) }, keys: 3, photos: [{ name: "check-out.jpg" }], extraMaintenance: [], extraMissing: [], extraDamage: 0 }))) return
      if (mr !== undefined) finishMakeReady(unitId as string, mr as number)
    })
  })
  db.seq = Math.max(seqAfterBase, db.seq)

  /* ════════════ 3 · Open requests, every stage (recent refs) ════════════ */
  // The demo resident's earlier relocation (q1) closes with "keep current unit", so her own requests in the guide start clean.
  advance("q1", 0, 8, { plan: "Keep current unit", note: "No ground-floor vacancy in Group 34 this quarter", days: [0, 0, 0, 0, 0, 0, 0, 0, 0] })

  // Submitted in date order, so the HR-YYYY-04xx refs follow the submission dates.
  // Accommodation put on the waiting list (no villa free).
  const n12 = accommodate(newPerson({ gender: "Male", married: true, family: 5, position: "Consultant", department: "ER", arrivalDay: -40 }), -30, "G01", "Villa", 3, { plan: "Not available – waiting list", note: "No villa free in Group 1 — earliest turnover in about 6 weeks" })
  if (n12) advance(n12, -30, 4)
  // Unit declined by the resident at handover (waiting list · rejected by resident).
  const n13 = accommodate(female("Staff Nurse", "MW", -27), -26, "G38", "Single room", 7, { days: [0, 1, 2, 4, 6, 8, 11, 13, 13] })
  if (n13) {
    const q = req(n13)!
    tick(-13)
    run("decline n13", declineUnit(db, asResident(res(q.residentId)!), q, "The room is on the far side of the compound from the maternity wing; I prefer to wait for Block 38-A."))
  }
  // Relocation rejected by the HPRR Chairperson.
  const n15 = relocate(pickHoused(-21, (_, u) => u.group === "G26")!, -21, 3)
  if (n15) {
    tick(-17)
    run("reject n15", rejectRequest(db, HPRR, req(n15)!, "Second relocation within 6 months — not supported by the housing policy."))
  }
  relocate(pickHoused(-18, (_, u) => u.group === "G32")!, -18, 7, { days: [0, 1, 2, 4, 6, 8, 12, 15, 15] }) // stage 7 · handover
  // Rejected at planning.
  const n2 = accommodate(female("Medical Secretary", "Quality", -16), -15, "G34", "Bed space", 2)
  if (n2) {
    tick(-12)
    run("reject n2", rejectRequest(db, PLAN, req(n2)!, "Locum contract under 3 months — housing allowance applies instead of a unit (housing policy 4.2)."))
  }
  relocate(pickHoused(-15, (_, u) => u.group === "G34")!, -15, 6, { days: [0, 1, 2, 4, 6, 12, 14, 15, 15] }) // stage 6 · make-ready in progress
  relocate(pickHoused(-13, (_, u) => u.group === "G28")!, -13, 5, { days: [0, 1, 2, 4, 7, 8, 9, 10, 10] }) // stage 5 · final approval
  relocate(pickHoused(-11, (_, u) => u.group === "G38")!, -11, 4) // stage 4 · assignment
  // At HPRR approval with an eligibility override waiting for the SS Director.
  const n3 = accommodate(male("Anaesthesia Technician", "OR", -10), -9, "G40", "Bed space", 3)
  if (n3 && !housingScenario) {
    const q = req(n3)!
    const r = res(q.residentId)!
    const alt = unitChoices(db, q, r, true).find((x) => x.issues.length && x.u.group === "G30" && x.u.status === "Vacant")?.u
    tick(-2)
    if (alt) run("override n3", approve(db, HPRR, q, { unitId: alt.id, overrideReason: "Arrives with his widowed mother as a dependant (family card being updated) — temporary family flat for 6 months" }))
    else seedErrors.push("override n3: no ineligible vacant unit")
  }
  // Returned for correction (accommodation, back at stage 1 · submitted).
  const n1 = accommodate(newPerson({ gender: "Male", married: true, family: 4, position: "Consultant", department: "ICU", arrivalDay: -7 }), -6, "G30", "Family flat", 1)
  if (n1) {
    tick(-5)
    run("return n1", returnRequest(db, SUP, req(n1)!, "Family card shows 3 dependants, the form says 4 — correct the family size and attach the updated family card."))
  }
  // Evacuation at housing clearance.
  evacuate(pickHoused(-6)!, -6, 2)
  // Relocation returned by Planning to the Supervisor.
  const n10 = relocate(pickHoused(-5, (_, u) => u.group === "G36")!, -5, 2)
  if (n10) {
    tick(-3)
    run("return n10", returnRequest(db, PLAN, req(n10)!, "Required group is Group 36 but the reason is the distance to the main hospital — confirm the group the resident wants."))
  }
  relocate(pickHoused(-4, (_, u) => u.group === "G34")!, -4, 2, { iqamaDays: 24 }) // stage 2 · Planning (iqama expiring)
  // Planned from the waiting list (a sheet row): new request at assignment.
  const wl = db.waiting.find((w) => w.action === "Pending" && !w.requestId && res(w.residentId)?.unitId && w.residentId !== q5Leaver)
  const wr = res(wl?.residentId)
  const target = wr && db.units.filter((u) => isLive(u) && isActive(um(u)) && u.id !== wr.unitId && !availability(db, u) && !eligibility(db, undefined, wr, u).length).sort((a, b) => Number(b.group === unit(wr.unitId)?.group) - Number(a.group === unit(wr.unitId)?.group))[0]
  if (wl && target) {
    tick(-2)
    run("plan waiting", planWaiting(db, PLAN, wl.id, target.id))
  } else seedErrors.push("waiting list: no row to plan")
  relocate(pickHoused(-1, (_, u) => u.group === "G26")!, -1, 1) // stage 1 · Supervisor

  /* ════════════ 4 · Maintenance: 8 requests, every status ════════════ */
  const raiseMaint = (r: Resident | undefined, day: number, category: MaintCategory, description: string, to: "Submitted" | "Assigned" | "Fixed" | "Closed", steps: number[]) => {
    if (!r) return
    tick(day)
    const actor: Actor = { role: R_RESIDENT, person: r.name }
    if (!run(`maintenance ${r.name}`, createMaint(db, actor, { category, description, slot: rng.pick(["Morning (8–12)", "Afternoon (12–4)", "Evening (4–8)"]), photos: [{ name: "fault.jpg" }] }))) return
    const m = db.maintenance[0]
    const wo = (patch: Partial<ServiceRequest>, action: string) => updateEngine((e) => { const sr = e.requests.find((x) => x.key === `housing-maint:${m.id}`); return sr ? patchRequest(e, sr.id, patch, DESK, action) : e })
    const technician = technicians.find((t) => t.toLowerCase().includes(category.toLowerCase().slice(0, 4))) || technicians[0]
    if (to === "Submitted") return
    tick(steps[0])
    if (!run(`assign ${m.ref}`, assignMaint(db, MAINT, m.id, technician))) return
    wo({ status: "Assigned", assignee: technician }, "Assigned")
    if (to === "Assigned") return
    tick(steps[1])
    if (!run(`fix ${m.ref}`, fixMaint(db, MAINT, m.id, "Part replaced and tested with the resident"))) return
    wo({ status: "Completed", completion: { by: technician, at: new Date().toISOString(), note: "Part replaced and tested" } }, "Completed")
    if (to === "Fixed") return
    tick(steps[2])
    if (!run(`confirm ${m.ref}`, confirmMaint(db, actor, m.id, true, 4, "Fixed on the first visit."))) return
    wo({ status: "Closed" }, "Closed · resident confirmed")
  }
  raiseMaint(pickHoused(-20)!, -20, "Plumbing", "Water heater leaking under the tank.", "Closed", [-19, -17, -16])
  raiseMaint(pickHoused(-2)!, -2, "Electrical", "Two sockets in the bedroom have no power.", "Assigned", [-1])
  raiseMaint(pickHoused(-5)!, -5, "AC", "Living-room split unit drips water onto the floor.", "Fixed", [-4, -1])

  /* ════════════ 5 · Movement Log: register status and the HR handshake ════════════ */
  const flowMoves = db.movements.filter((m) => movesFromFlows.includes(m.id)).sort((a, b) => a.date.localeCompare(b.date))
  const age = (m: Movement) => Math.round((Date.parse(ctx.today) - Date.parse(m.date)) / 86400000)
  flowMoves.forEach((m, i) => {
    const a = age(m)
    if (a < 4) return // not sent yet
    tick(-a + 1)
    if (!run(`send REF# ${m.refNo}`, sendToHR(db, COORD, [m.id]))) return
    if (a < 9) return // sent, waiting for HR
    tick(-a + 3)
    const queried = i === flowMoves.length - 4 || i === 3
    run(`HR REF# ${m.refNo}`, hrReply(db, HR, [m.id], queried ? "Queried" : "Acknowledged", queried ? "Payroll shows a different start date — please confirm the date received." : ""))
    if (queried && i === 3) {
      tick(-a + 4)
      run(`answer REF# ${m.refNo}`, answerQuery(db, COORD, m.id, "Date confirmed from the signed 8.6 — the payroll start date is the contract date."))
    }
  })
  const unsent = db.movements.filter((m) => !m.sentToHR && m.status === "COMP" && !movesFromFlows.includes(m.id) && m.type !== "Exit" && m.type !== "Live-Out")[0]
  if (unsent) {
    tick(-1)
    run("cannot accommodate", editMovement(db, COORD, unsent.id, { status: "Cannot accommodate" }))
  }

  /* ════════════ 6 · Waiting list: 15 rows ════════════ */
  const SHEET = ["Upper floor to ground floor", "Family flat request", "Request for inside villa", "From Group 26 to Group 34", "Single room instead of bed space", "Same building as spouse", "Closer to the main hospital"]
  for (let i = 0; db.waiting.length < 15 && i < 20; i++) {
    const r = pickHoused(-20 - i * 6)
    if (!r) break
    const done = i === 2
    const g = db.groups.find((x) => x.id === unit(r.unitId)?.group)
    const row: WaitingEntry = { id: `W-${rng.uuid().slice(0, 8)}`, workOrder: String(18800000 + rng.int(1000, 99999)), residentId: r.id, name: r.name, empNo: r.kfmcId, currentUnit: unitName(db, r.unitId), hireDate: r.arrival, requestType: SHEET[i % SHEET.length], action: done ? "Done" : "Pending", score: rng.int(4, 18), unitPlan: done ? unitName(db, r.unitId) : "", unitPlanId: done ? r.unitId : undefined, addedAt: ctx.day(-20 - i * 6), hospital: g?.hospital }
    db.waiting = [...db.waiting, row]
  }

  /* ════════════ 7 · Utilities: 3 months, 2 residents unpaid ════════════ */
  const monthOf = (k: number) => { const [y, m] = ctx.today.split("-").map(Number); return new Date(Date.UTC(y, m - 1 - k, 1)).toISOString().slice(0, 7) }
  const monthEnd = (month: string) => { const [y, m] = month.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) }
  const [m1, m2, m3] = [monthOf(1), monthOf(2), monthOf(3)]
  const housedSince = (r: Resident) => db.movements.filter((m) => m.residentId === r.id && m.to !== "—").map((m) => m.date).sort()[0] || r.arrival
  const housed = db.residents.filter((r) => r.unitId).sort((a, b) => a.id.localeCompare(b.id))
  const unpaid = new Set([lina.id, q5Leaver].filter(Boolean) as string[])
  const linesFor = (i: number, j: number): BillLine[] => {
    const kwh = 450 + ((i * 37 + j * 11) % 780)
    const m3v = 4 + ((i * 13 + j * 7) % 7)
    const out: BillLine[] = [{ type: "electricity", reading: kwh, amount: Math.round(kwh * 0.18) }, { type: "water", reading: m3v, amount: m3v * 6 }, { type: "sewage", reading: m3v, amount: m3v * 2 }]
    if (i % 3 === 0) out.push({ type: "gas", reading: 6 + (i % 9), amount: (6 + (i % 9)) * 1.5 })
    return out
  }
  // The two older months: statement lines already on file, paid by payroll deduction on the 25th of the next month.
  ;[m3, m2].forEach((month, j) => {
    const next = j === 0 ? m2 : m1
    housed.forEach((r, i) => {
      if (housedSince(r) > monthEnd(month)) return
      const keepUnpaid = month === m2 && r.id === q5Leaver
      const b: UtilityBill = { id: `B-${r.id}-${month}`, unitId: r.unitId!, residentId: r.id, month, lines: linesFor(i, 2 - j), due: defaultDue(month), source: "Seed", ...(keepUnpaid ? {} : { paid: { at: `${next}-25T07:00:00.000Z`, by: "Payroll deduction" } }) }
      db.bills.push(b)
    })
  })
  // Last month: the utility statement imported by the Housing Coordinator.
  const dom = Number(ctx.today.slice(8, 10))
  const importDay = dom >= 6 ? -(dom - 4) : -1
  tick(importDay)
  // Lina's statement is due after the demo day (an agreed payment date when the usual 15th has passed), so one bill is unpaid but not yet overdue.
  const linaDue = defaultDue(m1) > ctx.today ? defaultDue(m1) : ctx.day(10)
  const csv = ["month,unit,type,consumption,amount,due", ...housed.filter((r) => housedSince(r) <= monthEnd(m1)).flatMap((r) => linesFor(housed.indexOf(r), 0).map((l) => `${m1},${r.unitId},${l.type},${l.reading ?? ""},${l.amount},${r.id === lina.id ? linaDue : defaultDue(m1)}`))].join("\n")
  const imp = importBills(db, COORD, csv)
  if (imp.problems.length) seedErrors.push(`bill import: ${imp.problems.slice(0, 3).join(" · ")}`)
  run("bill import", imp)
  const paidAt = new Date(Math.min(ctx.ms(importDay + 2, "07:00"), ctx.ms(0, "07:00"))).toISOString()
  db.bills = db.bills.map((b) => (b.month === m1 && !unpaid.has(b.residentId) && !b.paid ? { ...b, paid: { at: paidAt, by: "Payroll deduction" } } : b))

  /* ════════════ 8 · Guide scenarios ════════════ */
  if (ctx.scenario === "housing-repair") {
    // Lina's earlier AC repair is confirmed, so the only repair she rates in the walkthrough is the new one.
    const m = db.maintenance.find((x) => x.residentId === lina.id && x.status === "Fixed")
    if (m) {
      tick(0)
      run("confirm Lina's repair", confirmMaint(db, { role: R_RESIDENT, person: LINA }, m.id, true, 5, "Cooling is back to normal."))
    }
  }
  if (ctx.scenario === "housing-accommodation") {
    // The HR inbox starts empty, so the walkthrough's new movement is the one to acknowledge.
    const sent = db.movements.filter((m) => hrState(m) === "Sent").map((m) => m.id)
    if (sent.length) {
      tick(-1)
      run("acknowledge sent", hrReply(db, HR, sent, "Acknowledged"))
    }
  }

  /* ── Tidy: newest first; notices older than 3 days already read ── */
  const old = new Date(ctx.ms(-3, "00:00")).toISOString()
  db.audit = [...db.audit].sort((a, b) => b.at.localeCompare(a.at))
  db.notices = [...db.notices].sort((a, b) => b.at.localeCompare(a.at)).map((n) => (n.at < old ? { ...n, read: true } : n))
  ctx.setTime(0, "08:00")
  saveHousing(db)
}

/* ═══════════════════════════ Checks ═══════════════════════════ */
const regLabel = (code?: string) => (code ? ({ COMP: "Completed", CAN: "Cancelled" } as Record<string, string>)[code] || code : undefined)
const billState = (b: UtilityBill) => (b.paid ? "Paid" : daysOverdue(b) > 0 ? "Overdue" : "Unpaid")

export function checkHousingDemo(): Check[] {
  const db = loadHousing()
  const m = M(db)
  const now = Date.now()
  const today = new Date(now).toISOString().slice(0, 10)
  const unitIds = new Set(db.units.map((u) => u.id))
  const resIds = new Set(db.residents.map((r) => r.id))
  const groupIds = new Set(db.groups.map((g) => g.id))
  const housed = db.residents.filter((r) => r.unitId)
  const b = unitBuckets(db.units)
  const open = db.requests.filter((q) => q.status === "In progress")
  const kinds: RequestKind[] = ["Accommodation", "Relocation", "Evacuation"]
  const inLast = (days: number) => db.movements.filter((x) => now - Date.parse(x.date) <= days * 86400000)
  const lastMonths = (n: number) => Array.from({ length: n }, (_, i) => { const d = new Date(now); d.setDate(1); d.setMonth(d.getMonth() - (n - 1 - i)); return d.toISOString().slice(0, 7) })
  const latestDocs = db.residents.flatMap((r) => docTypes.map((t) => docStatus(db, r.id, t)).filter((s) => s.doc))
  const unpaidResidents = new Set(db.bills.filter((x) => !x.paid).map((x) => x.residentId))
  const lastMonth = lastMonths(2)[0]
  const ents = loadEntitlements()
  const active = (kfmcId: string) => ents.some((e) => e.kfmcId === kfmcId && e.from <= today && (!e.to || e.to >= today))
  const override = loadApprovals().filter((a) => a.dept === "housing" && a.kind === "Eligibility override" && a.status === "Pending")
  const flowClosed = db.requests.filter((q) => q.status !== "In progress")

  const checks: Check[] = [
    { name: "Housing: every domain call while seeding succeeded", ok: seedErrors.length === 0, detail: seedErrors.length ? seedErrors.slice(0, 4).join(" | ") : undefined },
    { name: "Housing: units, residents and dashboard buckets reconcile (consistency check)", ok: consistencyProblems(db).length === 0, detail: consistencyProblems(db).slice(0, 3).join(" | ") || undefined },
    // Volumes
    countCheck("Housing units (~870)", db.units.length, 860, 900),
    countCheck("Housing groups", db.groups.length, 9, 9),
    countCheck("Occupied staff units with a resident", housed.length, 250),
    countCheck("Group 40 (new group) units", db.units.filter((u) => u.group === "G40").length, 20),
    countCheck("Housing requests", db.requests.length, 25),
    countCheck("Returned requests (back for correction)", open.filter((q) => q.returned && q.stage < q.returned.from).length, 1),
    countCheck("Rejected requests", db.requests.filter((q) => q.status === "Rejected").length, 1),
    countCheck("Requests on the waiting list", db.requests.filter((q) => q.status === "Waiting list").length, 1),
    countCheck("Eligibility overrides waiting for the SS Director", override.length, 1),
    countCheck("Movements in the last 90 days", inLast(90).length, 30),
    countCheck("Movements sent to HR", db.movements.filter((x) => x.sentToHR).length, 10),
    countCheck("Waiting list rows", db.waiting.length, 15, 15),
    countCheck("Residents with unpaid utility bills", unpaidResidents.size, 2, 2),
    countCheck("Make-ready units", db.units.filter((u) => u.status === "Make-ready").length, 6, 6),
    countCheck("Maintenance requests", db.maintenance.length, 8, 8),
    countCheck("Documents expiring within 30 days", latestDocs.filter((s) => s.state === "Expiring").length, 2, 2),
    countCheck("Expired documents", latestDocs.filter((s) => s.state === "Expired").length, 1, 1),
    // Coverage
    coverageCheck("Unit statuses", db.units.map((u) => u.status), unitStatuses),
    ...kinds.map((k) => coverageCheck(`${k} requests`, db.requests.filter((q) => q.kind === k).map((q) => q.status), k === "Evacuation" ? ["In progress", "Completed"] : ["In progress", "Completed", "Rejected", "Waiting list", "Declined"])),
    ...kinds.map((k) => coverageCheck(`${k} requests in progress: every stage`, open.filter((q) => q.kind === k).map((q) => stagesFor(k)[q.stage]?.label), stagesFor(k).map((s) => s.label).filter((_, i) => i > 0 || k === "Accommodation"))),
    coverageCheck("Movement types", db.movements.map((x) => x.type), ["New arrival", "Live-In", "Relocation", "Live-Out", "Exit"]),
    coverageCheck("Movement register statuses", db.movements.map((x) => x.status), ["COMP", "Pending", "CAN", "Cannot accommodate"]),
    coverageCheck("Movement HR states", db.movements.map(hrState), ["Not sent", "Sent", "Acknowledged", "Queried"]),
    coverageCheck("Movement months (6-month chart)", db.movements.map((x) => x.date.slice(0, 7)), new Date(now).getDate() > 3 ? lastMonths(6) : lastMonths(7).slice(0, 6)),
    coverageCheck("Waiting list actions", db.waiting.map((w) => w.action), ["Pending", "Planned", "Done", "Rejected by resident"]),
    coverageCheck("Maintenance statuses", db.maintenance.map((x) => x.status), ["Submitted", "Assigned", "Fixed", "Closed"]),
    coverageCheck("Utility bill months", db.bills.map((x) => x.month), lastMonths(4).slice(0, 3)),
    coverageCheck("Utility bill states", db.bills.map(billState), ["Paid", "Unpaid", "Overdue"]),
    coverageCheck("Document states", latestDocs.map((s) => s.state), ["Valid", "Expiring", "Expired"]),
    coverageCheck("Resident housing states", db.residents.map((r) => residentState(db, r)), ["Housed", "Awaiting unit", "Live-out", "Exited"]),
    // Status strings
    statusCheck("Units", db.units.map((u) => u.status)),
    statusCheck("Requests", db.requests.map((q) => q.status)),
    statusCheck("Movements (register)", db.movements.map((x) => regLabel(x.status))),
    statusCheck("Movements (type)", db.movements.map((x) => x.type)),
    statusCheck("Movements (HR)", db.movements.map(hrState)),
    statusCheck("Waiting list", db.waiting.map((w) => w.action)),
    statusCheck("Maintenance", db.maintenance.map((x) => x.status)),
    statusCheck("Documents", latestDocs.map((s) => s.state)),
    statusCheck("Utility bills", db.bills.map(billState)),
    // Foreign keys
    fkCheck("Unit → group", db.units, (u) => u.group, (k) => groupIds.has(k)),
    fkCheck("Group → site", db.groups, (g) => (g as typeof g & GroupMaster).siteId || "(none)", (k) => m.sites.some((s) => s.id === k)),
    fkCheck("Unit → building", db.units, (u) => um(u).buildingId || "(none)", (k) => m.buildings.some((x) => x.id === k)),
    fkCheck("Building → group", m.buildings, (x) => x.groupId, (k) => groupIds.has(k)),
    fkCheck("Unit → resident", db.units, (u) => u.residentId, (k) => resIds.has(k)),
    fkCheck("Resident → unit", db.residents, (r) => r.unitId, (k) => unitIds.has(k)),
    fkCheck("Request → resident", db.requests, (q) => q.residentId, (k) => resIds.has(k)),
    fkCheck("Request → unit", db.requests.flatMap((q) => [q.planUnitId, q.assignment?.unitId, q.currentUnitId]), (x) => x, (k) => unitIds.has(k)),
    fkCheck("Movement → resident", db.movements, (x) => x.residentId, (k) => resIds.has(k)),
    fkCheck("Movement → unit", db.movements.flatMap((x) => [x.fromUnitId, x.toUnitId]), (x) => x, (k) => unitIds.has(k)),
    fkCheck("Bill → unit", db.bills, (x) => x.unitId, (k) => unitIds.has(k)),
    fkCheck("Bill → resident", db.bills, (x) => x.residentId, (k) => resIds.has(k)),
    fkCheck("Maintenance → unit", db.maintenance, (x) => x.unitId, (k) => unitIds.has(k)),
    fkCheck("Maintenance → resident", db.maintenance, (x) => x.residentId, (k) => resIds.has(k)),
    fkCheck("Document → resident", db.docs, (x) => x.residentId, (k) => resIds.has(k)),
    fkCheck("Waiting list → resident", db.waiting, (x) => x.residentId, (k) => resIds.has(k)),
    fkCheck("Inspection → unit", db.inspections, (x) => x.unitId, (k) => unitIds.has(k)),
    // Dates
    datesCheck("Closed requests", flowClosed, () => true, (q) => q.log[q.log.length - 1]?.at, now),
    datesCheck("Request steps", db.requests.flatMap((q) => q.log), () => true, (l) => l.at, now),
    datesCheck("Completed movements", db.movements, (x) => x.status === "COMP", (x) => x.date, now),
    datesCheck("Movements sent to HR", db.movements, (x) => !!x.sentToHR, (x) => x.sentToHR, now),
    datesCheck("HR replies", db.movements, (x) => !!x.hr, (x) => x.hr?.at, now),
    datesCheck("Fixed repairs", db.maintenance, (x) => x.status === "Fixed" || x.status === "Closed", (x) => x.fixedAt, now),
    datesCheck("Closed repairs", db.maintenance, (x) => x.status === "Closed", (x) => x.closedAt, now),
    datesCheck("Paid bills", db.bills, (x) => !!x.paid, (x) => x.paid?.at, now),
    datesCheck("Make-ready cycles", db.turnarounds, () => true, (x) => x.done, now),
    datesCheck("Inspections", db.inspections, () => true, (x) => x.at, now),
    datesCheck("Audit trail", db.audit, () => true, (x) => x.at, now),
    // Master data is bilingual
    { name: "Housing master: sites, groups and buildings have English and Arabic names", ok: [...m.sites, ...db.groups.map((g) => g as typeof g & GroupMaster), ...m.buildings].every((x) => !!x.name_en && !!x.name_ar) },
    { name: "Housing master: floors, flats, units and rooms have English and Arabic names", ok: [...m.floors, ...m.flats, ...db.units.map((u) => unitNamed(u)), ...db.units.flatMap((u) => (um(u).roomList || []).map(roomNamed))].every((x) => !!x.name_en && !!x.name_ar) },
    // Dashboard figures = straight filters of the lists
    equalCheck("Occupancy (occupied staff units)", b.occupied, db.units.filter((u) => u.use === "Staff" && isActive(um(u)) && u.status === "Occupied").length),
    equalCheck("Occupied staff units vs housed residents", b.occupied, housed.length),
    equalCheck("Open requests vs requests waiting for a signer", open.length, db.requests.filter((q) => currentSigners(q).length > 0).length),
    equalCheck("Make-ready in progress vs units with a make-ready record", db.units.filter((u) => isLive(u) && u.status === "Make-ready").length, db.units.filter((u) => isLive(u) && !!u.makeReady).length),
    equalCheck("Evacuations due vs open Form 8.3 requests", open.filter((q) => q.kind === "Evacuation").length, db.requests.filter((q) => q.kind === "Evacuation" && q.stage < 4 && q.status === "In progress").length),
    // Cross-module: staff meals come from Housing
    equalCheck("Housed residents with an active staff-meal entitlement", housed.filter((r) => active(r.kfmcId)).length, housed.filter((r) => r.arrival <= today).length),
    { name: "Housing: residents who left (exit / live-out) have no active staff-meal entitlement", ok: db.residents.filter((r) => ["Exited", "Live-out"].includes(residentState(db, r))).every((r) => !active(r.kfmcId)) },
    { name: "Housing: every housed resident billed for last month (housed before it ended)", ok: housed.filter((r) => (db.movements.filter((x) => x.residentId === r.id && x.to !== "—").map((x) => x.date).sort()[0] || r.arrival) < `${lastMonth}-01`).every((r) => db.bills.some((x) => x.residentId === r.id && x.month === lastMonth)) },
  ]
  return checks
}
