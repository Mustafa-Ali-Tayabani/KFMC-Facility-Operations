/**
 * Demo data: Support Services (Round 3 brief §1.2). Runs last, so it reads the other departments'
 * records (housing requests, discharges, findings) and links its work orders to them.
 *
 * Everything goes through the domain functions with the clock frozen at the moment of each step:
 * ensureRequest / patchRequest (work orders), ensureNcr / patchNcr (findings), addPenaltyLine /
 * setLineStatus, requestApproval / decideApproval (waivers), signExtract (catering extract),
 * signHk (housekeeping extract), escalationSweep (escalations). Only the master baseline (contract
 * dates, contractor document expiry dates) is written directly, relative to the demo day.
 *
 * - 40 work orders: 18 PPM orders for this month + 22 raised by every department over six months.
 * - 12 findings (1 critical), 6 open at every stage and 6 closed.
 * - Catering and housekeeping extracts for six months: four approved, last month in review, this month a draft.
 * - 5 penalty lines (Draft, Confirmed, Waived, Cancelled) and 3 waivers (approved, rejected, pending).
 * - Contractor documents: 1 expired, 3 expiring.
 * - 6 escalations of the findings at levels 1–3.
 */
import { coverageCheck, countCheck, datesCheck, equalCheck, fkCheck, statusCheck, type Check } from "./checks"
import { freezeAt } from "./clock"
import type { SeedCtx } from "./context"
import { accountFor } from "../departments"
import {
  ensureNcr, ensureRequest, loadEngine, notify, patchNcr, patchRequest, responseDueOf, updateEngine,
  type Actor, type EngineDb, type EngineDept, type Ncr, type ServiceRequest, type Severity, type SourceRef, type SrStatus, type NcrStatus,
} from "../engine"
import { ensurePpmOrders } from "../ppm"
import { loadMaster, createRow, expiringDocs, docStage, type ContractorDoc, type SSMaster } from "../ss-master"
import { addPenaltyLine, loadPenaltyLines, setLineStatus, setDeskExtra, unassignedPastSla, type PenaltyLine } from "../ss-ops"
import {
  HK_CHAIN, decideApproval, docAlerts, escalationSweep, loadApprovals, loadHk, redList, requestApproval, saveHk, seedContracts, signHk,
  type Contract, type HkExtract,
} from "../ss-data"
import { DEPT_HEAD } from "../ss-config"
import { cateringScoresFromLive } from "../ss-data"
import { VERIFIED_CATEGORIES, VERIFIED_HOSPITAL, criteria, extractChain, loadExtract, signExtract, type Extract } from "../MonthlyExtract"
import { verifiedDays } from "../certification"
import { loadForms } from "../forms-data"
import { loadHousing, unitName } from "../housing-data"
import { loadRooms } from "../rooms-data"

const FOOD_KEY = "kfmc-food-extract-v2"
const MASTER_KEY = "kfmc-ss-master-v1"
const CONTRACTS_KEY = "kfmc-contracts-v1"
const ESC_KEY = "kfmc-escalations-v1"
/** Opens the catering extract screen on this month (set only for the food-extract guide scenario). */
const EXTRACT_MONTH_KEY = "kfmc-extract-month"
const H = 3600000

const SR_STATUSES: SrStatus[] = ["New", "Assigned", "In Progress", "Completed", "Verified", "Closed", "Reopened"]
const NCR_STATUSES: NcrStatus[] = ["Open", "Assigned", "Under Correction", "Pending Verification", "Closed", "Reopened"]
const LINE_STATUSES: PenaltyLine["status"][] = ["Draft", "Confirmed", "Waived", "Cancelled"]
/** Findings raised by Support Services / Quality (other departments' findings come from their forms). */
const isMineNcr = (n: Ncr) => /^(qa|ss-finding):/.test(n.key)
/** Work orders created by this seeder (PPM orders and the department requests). */
const isMineWo = (r: ServiceRequest, month = new Date().toISOString().slice(0, 7)) => (r.key.startsWith("ppm:") && r.key.endsWith(`:${month}`)) || r.key.startsWith("demo-wo:")

const who = (role: string): Actor => ({ role, person: accountFor(role)?.person || role })
const COORD = who("Support Coordinator")
const TECH = who("Support Technician")
const QUALITY = who("Quality / Infection Control Officer")
const DIRECTOR = who("Support Services Director")
const ACCOUNTANT = who("Support Services Accountant")
const CONTRACT_ADMIN = who("Contract Administrator")

/** A small evidence photo (data URL, like the camera input produces). */
const photo = (label: string, tint: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="160" height="120"><rect width="160" height="120" fill="${tint}"/><text x="80" y="64" font-family="sans-serif" font-size="12" text-anchor="middle" fill="#fff">${label}</text></svg>`)}`

export function seedSupportDemo(ctx: SeedCtx): void {
  const { rng } = ctx
  const [ty, tm] = ctx.today.split("-").map(Number)
  /** Month i of the six (0 = five months ago, 5 = the demo month), YYYY-MM. */
  const month = (i: number) => new Date(Date.UTC(ty, tm - 1 - (5 - i), 1)).toISOString().slice(0, 7)
  const MONTHS = [0, 1, 2, 3, 4, 5].map(month)
  const dayOffset = (date: string) => {
    const [y, m, d] = date.split("-").map(Number)
    const [a, b, c] = ctx.today.split("-").map(Number)
    return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(a, b - 1, c)) / 86400000)
  }
  const lastDay = (m: string) => { const [y, mm] = m.split("-").map(Number); return `${m}-${String(new Date(Date.UTC(y, mm, 0)).getUTCDate()).padStart(2, "0")}` }
  const onDate = (date: string, hhmm: string) => ctx.ms(dayOffset(date), hhmm)
  /** Nothing completed may be dated after today 11:20 (the demo clock starts at 11:30). */
  const CAP = ctx.ms(0, "11:20")
  const at = (ms: number) => freezeAt(Math.min(ms, CAP))
  /** n moments spread evenly between a and b (b capped). */
  const spread = (a: number, b: number, n: number) => { const end = Math.max(a, Math.min(b, CAP)); return Array.from({ length: n }, (_, i) => Math.round((a + ((end - a) * (i + 1)) / (n + 1)) / 60000) * 60000) }
  const dayIn = (m: string, d: number, hhmm: string) => {
    const dim = Number(lastDay(m).slice(8))
    const date = `${m}-${String(Math.min(d, dim)).padStart(2, "0")}`
    return Math.min(onDate(date, hhmm), ctx.ms(-1, hhmm))
  }

  /* ───────────── Master baseline: contracts and contractor documents relative to the demo day ───────────── */
  const iso = (offset: number) => ctx.day(offset)
  const firstOfMonth = (monthsAgo: number) => new Date(Date.UTC(ty, tm - 1 - monthsAgo, 1)).toISOString().slice(0, 10)
  const endOfMonth = (monthsAhead: number) => new Date(Date.UTC(ty, tm + monthsAhead, 0)).toISOString().slice(0, 10)
  ctx.setTime(-60, "08:00")
  const master: SSMaster = loadMaster()
  const dates: Record<string, [string, string]> = { catering: [firstOfMonth(29), endOfMonth(18)], housekeeping: [firstOfMonth(23), endOfMonth(12)], pest: [firstOfMonth(21), iso(17)], maintenance: [firstOfMonth(23), endOfMonth(36)] }
  master.contracts = master.contracts.map((c) => (dates[c.id] ? { ...c, start: dates[c.id][0], end: dates[c.id][1] } : c))
  // The expired document blocks Zahran's next extract. Early in the month (before last month's
  // housekeeping extract could have been submitted) the pest contractor's document is the expired one.
  const zahranExpired = Number(ctx.today.slice(8, 10)) >= 7
  const DOCS: [string, ContractorDoc["type"], number][] = [
    ["smeh", "CR", 240], ["smeh", "Tax", 20], ["smeh", "GOSI", 120], ["smeh", "Guarantee letter", 410], ["smeh", "Chamber", 200],
    ["zahran", "CR", 300], ["zahran", "Tax", 200], ["zahran", "GOSI", zahranExpired ? -5 : 60],
    ["pest", "CR", zahranExpired ? 150 : -5], ["pest", "GOSI", 75], ["pest", "Insurance", 12],
    ["maint", "CR", 500], ["maint", "GOSI", 6], ["maint", "Insurance", 200],
  ]
  master.docs = DOCS.map(([contractorId, type, days], i) => ({ id: `d-${contractorId}-${type}`.replace(/\W+/g, "-"), contractorId, type, number: `${type.slice(0, 3).toUpperCase()}-${7101 + i * 113}`, issue: iso(days - 365), expiry: iso(days), fileName: `${type}.pdf` }))
  localStorage.setItem(MASTER_KEY, JSON.stringify(master))
  // The contracts register (Contracts screen, Director dashboard) shows the same documents.
  const LONG: Record<ContractorDoc["type"], string> = { CR: "Commercial registration", Tax: "Tax certificate", GOSI: "GOSI certificate", Chamber: "Chamber of Commerce registration", "Guarantee letter": "Guarantee letter", Insurance: "Insurance certificate" }
  const contractOf: Record<string, string> = { catering: "smeh", housekeeping: "zahran", pest: "pest", maintenance: "maint" }
  const register: Contract[] = seedContracts().map((c) => ({
    ...c,
    start: dates[c.id]?.[0] || c.start,
    end: dates[c.id]?.[1] || c.end,
    documents: master.docs.filter((d) => d.contractorId === contractOf[c.id]).map((d) => ({ type: LONG[d.type], number: d.number, expiry: d.expiry })),
  }))
  localStorage.setItem(CONTRACTS_KEY, JSON.stringify(register))
  // Contract history: the previous catering term (closed on renewal), an expired pest term and a pest renewal in draft.
  const addContract = (offset: number, rec: Record<string, unknown>) => {
    ctx.setTime(offset, "10:00")
    const err = createRow("contracts", rec, CONTRACT_ADMIN)
    if (err) throw new Error(`support seed: contract ${rec.title_en}: ${err}`)
  }
  const base = { paymentTerms: "Monthly extract, 30 days", vatRule: "15% on net of fines", execThreshold: 1000000 }
  addContract(-58, { ...base, number: "15017220", contractorId: "smeh", dept: "Catering", title_en: "Cooked catering contract (previous term)", title_ar: "عقد الإعاشة المطهية (الفترة السابقة)", start: firstOfMonth(65), end: iso(dayOffset(dates.catering[0]) - 1), value: 34800000, status: "Closed", linkedForms: "F&N forms" })
  addContract(-57, { ...base, number: "PC-2023-014", contractorId: "pest", dept: "Pest", title_en: "Pest control service agreement (previous term)", title_ar: "اتفاقية مكافحة الآفات (الفترة السابقة)", start: firstOfMonth(45), end: iso(dayOffset(dates.pest[0]) - 1), value: 420000, paymentTerms: "Monthly", vatRule: "15%", status: "Expired", linkedForms: "Pest sighting log" })
  addContract(-3, { ...base, number: "PC-2027-002", contractorId: "pest", dept: "Pest", title_en: "Pest control service agreement — renewal", title_ar: "اتفاقية مكافحة الآفات — تجديد", start: iso(18), end: endOfMonth(24), value: 510000, paymentTerms: "Monthly", vatRule: "15%", status: "Draft", linkedForms: "Pest sighting log" })

  /* ───────────── Findings (12): six open at every stage, six closed ───────────── */
  type FindingPlan = { at: number; dept: "food" | "housekeeping" | "support"; sev: Severity; location: string; text: string; final: NcrStatus; assignee: string; correction: string; by: "qa" | "ss" }
  const FINDINGS: FindingPlan[] = [
    { at: ctx.ms(-4, "07:40"), dept: "food", sev: "Critical", location: "Main Kitchen · Blast chiller 2", text: "Blast chiller 2 did not bring cooked rice below 5 °C within 90 minutes (reading 11 °C); batch held", final: "Open", assignee: "Head Chef", correction: "", by: "qa" },
    { at: ctx.ms(-5, "10:15"), dept: "housekeeping", sev: "Major", location: "Ward 5A · Dirty utility room", text: "Clinical waste bags above three-quarters full and not sealed", final: "Assigned", assignee: "Supervisor", correction: "", by: "qa" },
    { at: ctx.ms(-1, "09:30"), dept: "support", sev: "Minor", location: "Admin Building · Corridor B2", text: "Emergency exit sign light not working", final: "Under Correction", assignee: "Support Technician", correction: "", by: "ss" },
    { at: ctx.ms(-2, "13:05"), dept: "food", sev: "Major", location: "Main Kitchen · Dry store", text: "Opened flour sacks stored on the floor without lids", final: "Pending Verification", assignee: "Food Safety Team", correction: "Flour moved to lidded bins on racks 15 cm above the floor; store staff briefed", by: "qa" },
    { at: ctx.ms(-6, "11:20"), dept: "housekeeping", sev: "Major", location: "ICU · Isolation room ICU-04", text: "High-touch surfaces failed the ATP swab after terminal cleaning", final: "Reopened", assignee: "Team Leader", correction: "Room re-cleaned with chlorine 1,000 ppm and re-swabbed", by: "qa" },
    { at: ctx.ms(0, "08:45"), dept: "housekeeping", sev: "Minor", location: "Ward 3B · Visitors' toilet", text: "Paper towel and soap dispensers empty during the morning round", final: "Open", assignee: "Supervisor", correction: "", by: "ss" },
    { at: dayIn(MONTHS[3], 9, "10:00"), dept: "food", sev: "Major", location: "Ward 4A · Pantry", text: "Patient snack fridge at 9 °C, no temperature log for two days", final: "Closed", assignee: "Food Safety Team", correction: "Fridge thermostat replaced; daily log restarted and checked by the nurse in charge", by: "qa" },
    { at: dayIn(MONTHS[2], 16, "09:10"), dept: "housekeeping", sev: "Minor", location: "Outpatients · Waiting area", text: "Floor not dried after mopping, no wet-floor sign", final: "Closed", assignee: "Supervisor", correction: "Wet-floor signs issued to every cleaner trolley; toolbox talk held", by: "ss" },
    { at: dayIn(MONTHS[1], 21, "11:30"), dept: "support", sev: "Major", location: "Main Hospital · Loading bay", text: "Loading bay dock leveller out of service without a lock-out tag", final: "Closed", assignee: "Support Technician", correction: "Lock-out tag fitted; leveller repaired by the maintenance contractor", by: "ss" },
    { at: dayIn(MONTHS[4], 12, "14:00"), dept: "housekeeping", sev: "Major", location: "Ward 6A · Room 6A-09", text: "Discharge room released without the bed frame cleaned", final: "Closed", assignee: "Team Leader", correction: "Bed frame cleaned and room re-inspected; checklist step made mandatory", by: "qa" },
    { at: dayIn(MONTHS[0], 14, "10:30"), dept: "food", sev: "Minor", location: "Main Kitchen · Hand-wash station 3", text: "Hand-wash sink used to store utensils", final: "Closed", assignee: "Head Chef", correction: "Utensils removed; sink labelled hand-wash only", by: "qa" },
    { at: dayIn(MONTHS[4], 24, "09:20"), dept: "housekeeping", sev: "Major", location: "Ward 4B · Sluice room", text: "Bedpan washer cycle log not filled for the night shift", final: "Closed", assignee: "Supervisor", correction: "Night-shift log filled from the machine memory; reminder added to the shift checklist", by: "ss" },
  ]
  const findings: Ncr[] = []
  FINDINGS.forEach((f, i) => {
    const raiser = f.by === "qa" ? QUALITY : DIRECTOR
    at(f.at)
    const key = `${f.by === "qa" ? "qa" : "ss-finding"}:${rng.uuid()}`
    let n!: Ncr
    updateEngine((e) => {
      const [x, next] = ensureNcr(e, {
        key, dept: f.dept, source: { kind: "manual", id: key, ref: f.by === "qa" ? "Quality finding" : "Support Services finding", label: `Finding by ${raiser.role}` },
        location: f.location, category: f.by === "qa" ? "Quality / infection control" : "Inspection finding", severity: f.sev, description: f.text,
        ownerRole: DEPT_HEAD[f.dept], verifierRoles: f.by === "qa" ? [QUALITY.role] : [DIRECTOR.role, QUALITY.role],
      }, raiser)
      n = x
      return next
    })
    if (i % 3 === 0) updateEngine((e) => patchNcr(e, n.id, { evidence: [photo(`Finding ${n.ref}`, "#B42318")] }, raiser, "Evidence added"))
    findings.push(n)
    if (f.final === "Open") return
    const owner = who(DEPT_HEAD[f.dept])
    const doer = who(f.assignee)
    let t = f.at + 1.5 * H
    at(t)
    updateEngine((e) => notify(patchNcr(e, n.id, { status: "Assigned", assignee: f.assignee }, owner, `Assigned to ${f.assignee}`), f.assignee, "ncr", `${n.ref} assigned to you · ${n.description}`, { type: "ncr", id: n.id }))
    if (f.final === "Assigned") return
    t += 2 * H
    at(t)
    updateEngine((e) => patchNcr(e, n.id, { status: "Under Correction", containment: "Area isolated until corrected" }, doer, "Correction started"))
    if (f.final === "Under Correction") return
    t += 4 * H
    at(t)
    updateEngine((e) => {
      const next = patchNcr(e, n.id, { status: "Pending Verification", correction: f.correction, evidence: [...(e.ncrs.find((x) => x.id === n.id)?.evidence || []), photo("After correction", "#027A48")] }, doer, "Sent for verification")
      return n.verifierRoles.reduce((d, r) => notify(d, r, "approval", `${n.ref} is waiting for your verification · ${n.description}`, { type: "ncr", id: n.id }), next)
    })
    if (f.final === "Pending Verification") return
    t += 18 * H
    at(t)
    const verifier = who(n.verifierRoles[0])
    if (f.final === "Reopened") {
      const comment = "Repeat ATP swab still above 150 RLU on the bed rails — clean again and re-swab"
      updateEngine((e) => notify(patchNcr(e, n.id, { status: "Reopened", decision: { by: verifier.person, role: verifier.role, at: new Date().toISOString(), result: "Reopened", comment } }, verifier, "Reopened", comment), n.ownerRole, "returned", `${n.ref} reopened by ${verifier.role}: ${comment}`, { type: "ncr", id: n.id }))
    } else {
      const comment = "Checked on site — correction effective"
      updateEngine((e) => notify(patchNcr(e, n.id, { status: "Closed", decision: { by: verifier.person, role: verifier.role, at: new Date().toISOString(), result: "Closed", comment } }, verifier, "Verified and closed", comment), n.ownerRole, "ncr", `${n.ref} verified and closed by ${verifier.role}`, { type: "ncr", id: n.id }))
    }
  })
  const F = (i: number) => findings[i]

  /* ───────────── Work orders: sources from the other departments' records ───────────── */
  const housing = loadHousing()
  const hReqs = [...housing.requests.filter((q) => q.currentUnitId && q.maintenance?.length), ...housing.requests.filter((q) => q.currentUnitId && !q.maintenance?.length)]
  const housingSource = (i: number): { source?: SourceRef; location: string } => {
    const q = hReqs[i % Math.max(1, hReqs.length)]
    return q ? { source: { kind: "housing", id: q.id, ref: q.ref, label: `Housing ${q.kind.toLowerCase()}` }, location: unitName(housing, q.currentUnitId) } : { location: "Staff housing · Building 7" }
  }
  const discharges = loadRooms().events
  const roomSource = (i: number, fallback: Ncr): { source: SourceRef; location: string; ncrId?: string } => {
    const ev = discharges[i % Math.max(1, discharges.length)]
    return ev ? { source: { kind: "event", id: ev.id, ref: ev.ref, label: "Room turnover" }, location: `${ev.ward} · ${ev.room}` } : { source: { kind: "ncr", id: fallback.id, ref: fallback.ref }, location: fallback.location, ncrId: fallback.id }
  }
  const ncrSource = (n: Ncr) => ({ source: { kind: "ncr", id: n.id, ref: n.ref } as SourceRef, location: n.location, ncrId: n.id })
  const manual = (location: string) => ({ source: { kind: "manual", id: "", ref: "Raised by hand" } as SourceRef, location })

  type WoPlan = {
    at: number; from: EngineDept; kind?: ServiceRequest["kind"]; category: string; priority: ServiceRequest["priority"]; title: string; description: string
    where: { source?: SourceRef; location: string; ncrId?: string }; requester: string; final: SrStatus
    /** Hours from raise to completion. */
    hours?: number; external?: string; rating?: number; evidence?: boolean; photo?: boolean; cost?: number
  }
  const runWo = (p: WoPlan): ServiceRequest => {
    const req = who(p.requester)
    at(p.at)
    let sr!: ServiceRequest
    updateEngine((e) => {
      const [x, next] = ensureRequest(e, {
        key: `demo-wo:${rng.uuid()}`, kind: p.kind || "Work order", fromDept: p.from, toDept: "support", location: p.where.location, category: p.category, priority: p.priority,
        title: p.title, description: p.description, requesterRole: req.role, requester: req.person, source: p.where.source, ncrId: p.where.ncrId,
        evidence: p.evidence ? [photo(p.title.slice(0, 22), "#475467")] : [],
      }, req)
      sr = x
      return next
    })
    return progressWo(sr, p.final, p.at, { hours: p.hours, external: p.external, rating: p.rating, photo: p.photo, cost: p.cost, requester: req })
  }
  const change = (sr: ServiceRequest, patch: Partial<ServiceRequest>, actor: Actor, action: string, comment = "", extra?: (db: EngineDb) => EngineDb) =>
    updateEngine((db) => { const next = patchRequest(db, sr.id, patch, actor, action, comment); return extra ? extra(next) : next })
  /** Moves a work order through the desk steps, the way the Service Desk buttons do. */
  const progressWo = (sr: ServiceRequest, final: SrStatus, start: number, o: { hours?: number; external?: string; rating?: number; photo?: boolean; cost?: number; requester?: Actor; assignAt?: number }): ServiceRequest => {
    const requester = o.requester || who(sr.requesterRole)
    const fin = () => loadEngine().requests.find((r) => r.id === sr.id)!
    if (final === "New") return fin()
    const urgent = sr.priority === "Urgent"
    let t = o.assignAt ?? start + (urgent ? 0.3 : 1) * H
    at(t)
    change(sr, { status: "Assigned", assignee: o.external ? undefined : TECH.role, external: o.external }, COORD, `Assigned to ${o.external || TECH.role}`, "", (db) => (o.external ? db : notify(db, TECH.role, "request", `${sr.ref} assigned to you · ${sr.title}`, { type: "request", id: sr.id })))
    if (final === "Assigned") return fin()
    const doer = o.external ? COORD : TECH
    t += (urgent ? 0.2 : 0.75) * H
    at(t)
    change(sr, { status: "In Progress" }, doer, "Work started")
    if (o.cost) {
      t += 0.5 * H
      at(t)
      const approval = requestApproval({ key: `wo-cost:${sr.id}`, kind: "High-value maintenance", dept: sr.fromDept === "housing" || sr.fromDept === "food" || sr.fromDept === "housekeeping" ? sr.fromDept : "support", title: `${sr.ref} · ${sr.title}`, detail: "Work order cost above SAR 20,000", amount: o.cost, payload: { key: sr.id } }, doer).id
      setDeskExtra(fin(), { cost: o.cost, costApproval: approval }, doer, "Repair cost recorded", "Above the threshold — sent to the Director")
    }
    if (final === "In Progress") return fin()
    t = Math.max(t + 0.25 * H, start + (o.hours ?? 6) * H)
    at(t)
    const note = sr.category === "Pest control" ? "Inspection and gel bait treatment done; monitoring traps placed" : sr.category === "Preventive maintenance" ? "PPM checklist completed for every item in the area; PPM form filed" : "Fault found and repaired; tested with the user"
    change(sr, { status: "Completed", completion: { by: o.external ? `${o.external} (recorded by ${COORD.person})` : TECH.person, at: new Date(Math.min(t, CAP)).toISOString(), note, photo: o.photo ? photo(`${sr.ref} done`, "#027A48") : undefined } }, doer, "Completed", note, (db) => {
      let next = notify(db, sr.ownerRole, "approval", `${sr.ref} completed · verify the work`, { type: "request", id: sr.id })
      if (sr.ncrId) next = notify(next, sr.requesterRole, "ncr", `${sr.ref} repair completed. The linked NCR is still open until it is re-verified.`, { type: "ncr", id: sr.ncrId })
      return next
    })
    if (final === "Completed") return fin()
    t += 2 * H
    at(t)
    if (final === "Reopened") {
      change(sr, { status: "Reopened" }, COORD, "Reopened", "Leak returned after one hour — check the drain line again")
      return fin()
    }
    change(sr, { status: "Verified" }, COORD, "Work verified", "", (db) => notify(db, sr.requesterRole, "approval", `${sr.ref} verified by Support Services · confirm and close`, { type: "request", id: sr.id }))
    if (final === "Verified") return fin()
    t += 3 * H
    at(t)
    if (o.rating) setDeskExtra(fin(), { rating: o.rating, ratingNote: o.rating >= 4 ? "Quick and tidy" : "Took too long" }, requester, "Repair rated", `${o.rating}/5`)
    change(sr, { status: "Closed" }, o.rating ? requester : COORD, o.rating ? "Confirmed and closed" : "Closed")
    return fin()
  }

  // Department work orders over six months (the scorecards' trend: SLA met or missed, ratings).
  const M = MONTHS
  const PLANS: WoPlan[] = [
    { at: dayIn(M[0], 6, "09:15"), from: "housing", category: "Building maintenance", priority: "Normal", title: "AC not cooling in the bedroom", description: "Evacuation inspection: split AC blowing warm air.", where: housingSource(0), requester: "Housing Coordinator", final: "Closed", hours: 30, rating: 4, photo: true },
    { at: dayIn(M[0], 18, "14:40"), from: "food", category: "Pest control", priority: "High", title: "Cockroach sighting in the dry store", description: "Two cockroaches seen behind the rice racks.", where: ncrSource(F(10)), requester: "Food Safety Specialist", final: "Closed", hours: 6, external: "Rashid Pest Control" },
    { at: dayIn(M[1], 4, "08:20"), from: "housekeeping", category: "Building maintenance", priority: "High", title: "Broken bed rail after discharge", description: "Bed rail latch broken, found during discharge cleaning.", where: roomSource(0, F(9)), requester: "Supervisor", final: "Closed", hours: 6, photo: true },
    { at: dayIn(M[1], 13, "10:05"), from: "support", category: "Equipment repair", priority: "Normal", title: "Loading bay dock leveller", description: "Dock leveller stuck in the raised position.", where: ncrSource(F(8)), requester: "Support Coordinator", final: "Closed", hours: 70, external: "Facility maintenance contractor" },
    { at: dayIn(M[1], 22, "16:30"), from: "housing", category: "Pest control", priority: "High", title: "Ants in the kitchen cabinet", description: "Resident reports ants in the kitchen cabinets.", where: housingSource(1), requester: "Housing Coordinator", final: "Closed", hours: 7, external: "Rashid Pest Control", rating: 5 },
    { at: dayIn(M[2], 3, "06:50"), from: "food", category: "Equipment repair", priority: "Urgent", title: "Combi oven 3 error E34", description: "Combi oven 3 stops mid-cycle with error E34 before breakfast.", where: manual("Main Kitchen · Hot line"), requester: "Head Chef", final: "Closed", hours: 1.5, evidence: true },
    { at: dayIn(M[2], 11, "11:10"), from: "housing", category: "Building maintenance", priority: "Normal", title: "Bathroom tap dripping", description: "Evacuation inspection: bathroom tap and shower mixer damaged.", where: housingSource(2), requester: "Housing Coordinator", final: "Closed", hours: 26, rating: 5 },
    { at: dayIn(M[2], 25, "09:40"), from: "housekeeping", category: "Pest control", priority: "Normal", title: "Fly activity near waste holding area", description: "Flies around the central waste holding room.", where: ncrSource(F(7)), requester: "Supervisor", final: "Closed", hours: 60, external: "Rashid Pest Control" },
    { at: dayIn(M[3], 7, "13:20"), from: "housekeeping", category: "Building maintenance", priority: "Normal", title: "Ceiling tile stained above the nurse station", description: "Water-stained ceiling tile, possible leak above.", where: roomSource(1, F(9)), requester: "Supervisor", final: "Closed", hours: 66 },
    { at: dayIn(M[3], 15, "10:00"), from: "food", category: "Pest control", priority: "Normal", title: "Monthly bait station check overdue", description: "Bait stations in the receiving area not checked this month.", where: ncrSource(F(6)), requester: "Food Safety Specialist", final: "Closed", hours: 30, external: "Rashid Pest Control" },
    { at: dayIn(M[3], 23, "18:10"), from: "housing", category: "Building maintenance", priority: "High", title: "Front door lock jammed", description: "Resident cannot lock the front door.", where: housingSource(3), requester: "Housing Coordinator", final: "Closed", hours: 7, rating: 3 },
    { at: dayIn(M[4], 5, "07:30"), from: "food", category: "Equipment repair", priority: "High", title: "Tray line conveyor belt slipping", description: "Conveyor belt slips under load during lunch plating.", where: manual("Main Kitchen · Tray line"), requester: "Head Chef", final: "Closed", hours: 5, photo: true },
    { at: dayIn(M[4], 14, "12:00"), from: "support", category: "Building maintenance", priority: "Normal", title: "Meeting room blinds broken", description: "Two roller blinds will not lower.", where: manual("Admin Building · Meeting room 2"), requester: "Contract Administrator", final: "Closed", hours: 28, rating: 4 },
    { at: dayIn(M[4], 26, "15:45"), from: "housekeeping", category: "Pest control", priority: "High", title: "Rodent droppings in the linen store", description: "Droppings found behind the clean linen shelves.", where: ncrSource(F(11)), requester: "Supervisor", final: "Closed", hours: 7, external: "Rashid Pest Control", photo: true },
    // This month: one of every open stage.
    { at: ctx.ms(-2, "07:55"), from: "housekeeping", kind: "Service request", category: "Building maintenance", priority: "High", title: "Shower drain blocked in a discharged room", description: "Shower drain blocked; room cannot be released after discharge cleaning.", where: roomSource(2, F(5)), requester: "Supervisor", final: "New", evidence: true },
    { at: ctx.ms(-6, "09:00"), from: "food", category: "Equipment repair", priority: "High", title: "Dishwasher rinse water leaking", description: "Rinse section leaking onto the floor; wet-floor signs placed.", where: manual("Main Kitchen · Pot wash"), requester: "Head Chef", final: "Reopened", hours: 5 },
    { at: Number(ctx.today.slice(8, 10)) > 1 ? ctx.ms(-1, "10:30") : ctx.ms(0, "07:30"), from: "food", category: "Pest control", priority: "Normal", title: "Quarterly fumigation of the main kitchen", description: "Fumigation planned for the weekend; coordinate with the kitchen closure.", where: manual("Main Kitchen"), requester: "Food Safety Specialist", final: "Assigned", external: "Rashid Pest Control" },
    { at: ctx.ms(-4, "08:05"), from: "food", category: "Equipment repair", priority: "Urgent", title: "Blast chiller 2 not reaching temperature", description: "Critical finding: blast chiller 2 cannot pull cooked food below 5 °C in 90 minutes. Compressor replacement quoted.", where: ncrSource(F(0)), requester: "Food Safety Specialist", final: "In Progress", evidence: true, cost: 24500 },
    { at: ctx.ms(-2, "11:40"), from: "housekeeping", category: "Building maintenance", priority: "Normal", title: "Paper towel dispenser broken", description: "Dispenser cover broken in the visitors' toilet.", where: ncrSource(F(5)), requester: "Supervisor", final: "Completed", hours: 20, photo: true },
    { at: ctx.ms(-3, "09:20"), from: "support", category: "Furniture", priority: "Normal", title: "Office chairs for the service desk", description: "Two broken chairs to replace at the service desk.", where: manual("Support Services · Service desk"), requester: "Contract Administrator", final: "Verified", hours: 30 },
    { at: ctx.ms(-9, "10:20"), from: "housing", category: "Pest control", priority: "High", title: "Bed bugs reported in the bedroom", description: "Resident reports bites; bed bug signs on the mattress seams.", where: housingSource(5), requester: "Housing Coordinator", final: "Closed", hours: 6, external: "Rashid Pest Control", rating: 5, photo: true },
    { at: ctx.ms(-1, "13:10"), from: "housing", category: "Building maintenance", priority: "Normal", title: "Water heater not working", description: "Evacuation inspection: water heater element failed.", where: housingSource(4), requester: "Housing Coordinator", final: "In Progress" },
  ]
  // Guide scenario "Work order from any department": the only unassigned item is the one the user raises.
  const wos = PLANS.map((p) => runWo(ctx.scenario === "ss-workorder" ? { ...p, final: p.final === "New" ? "Assigned" : p.final === "Reopened" ? "In Progress" : p.final } : p))

  // This month's PPM orders (the boot would create them anyway): most done in the first week.
  const ppmMonth = M[5]
  const ppmStart = onDate(`${ppmMonth}-01`, "06:00")
  at(ppmStart)
  ensurePpmOrders(ppmMonth)
  const ppm = loadEngine().requests.filter((r) => r.key.startsWith(`ppm:`) && r.key.endsWith(`:${ppmMonth}`) && r.status === "New").sort((a, b) => a.key.localeCompare(b.key))
  const ppmFinal: SrStatus[] = ppm.map((_, i) => (i < 14 ? "Closed" : i < 16 ? "Verified" : i < 17 ? "Completed" : i < 18 ? "In Progress" : "Assigned"))
  const slots = spread(ppmStart, onDate(`${ppmMonth}-07`, "15:00"), Math.max(1, ppm.length))
  ppm.forEach((sr, i) => progressWo(sr, ppmFinal[i], slots[i] - 8 * H, { assignAt: Math.max(ppmStart + 0.5 * H, slots[i] - 7 * H), hours: 6, external: i % 3 === 0 ? "Facility maintenance contractor" : undefined, photo: i % 4 === 0 }))
  void wos

  /* ───────────── Catering extracts: four approved, last month at the Head of F&N, this month a draft ───────────── */
  const saveFood = (e: Extract) => {
    const all = JSON.parse(localStorage.getItem(FOOD_KEY) || "{}")
    localStorage.setItem(FOOD_KEY, JSON.stringify({ ...all, [e.month]: e }))
  }
  /** "Pull verified days" (Contractor Accountant): verified tray counts, approved staff-meal counts, live scorecard. */
  const pull = (e: Extract, person: string): Extract => {
    const daily = structuredClone(e.daily)
    const vdays = verifiedDays(e.month)
    vdays.forEach((v) => VERIFIED_CATEGORIES.forEach((c) => (daily[VERIFIED_HOSPITAL][c][v.day - 1] = [...(v.counts[c] || [0, 0, 0])])))
    loadForms().records.filter((r) => r.templateId === "staff-meals" && r.status === "Approved" && (r.header.date || "").startsWith(e.month)).forEach((r) => {
      const d = Number(r.header.date.slice(8, 10)) - 1
      const m = { Breakfast: 0, Lunch: 1, Dinner: 2 }[r.header.meal as "Lunch"] ?? 1
      const total = Object.entries(r.values).filter(([k]) => k.endsWith(":count")).reduce((n, [, v]) => n + (Number(v) || 0), 0)
      if (daily[VERIFIED_HOSPITAL].duty?.[d]) daily[VERIFIED_HOSPITAL].duty[d][m] = total
    })
    const live = cateringScoresFromLive(e.month, criteria.map((c) => c.max))
    return { ...e, daily, scores: live.scores, scoreBasis: live.basis, pulled: { at: new Date().toISOString(), by: person, days: vdays.map((v) => v.day) } }
  }
  const signFood = (m: string, steps: number, from: number, to: number) => {
    const times = spread(from, to, 7)
    // Counts are loaded at the start of the window (the app's month helpers mix local and UTC dates late at night).
    at(from)
    let e: Extract = { ...loadExtract(m), status: "Draft", step: 0, signatures: [] }
    if (steps === 0) return saveFood(e)
    e = pull(e, who(extractChain[0].roles[0]).person)
    for (let i = 0; i < steps && e.status !== "Approved"; i++) {
      at(times[i])
      const a = who(extractChain[e.step].roles[0])
      const [next, err] = signExtract(e, a.role, a.person)
      if (err) throw new Error(`support seed: catering extract ${m} step ${e.step}: ${err}`)
      e = next
      saveFood(e)
    }
    saveFood(e)
  }
  const scenarioFood = ctx.scenario === "food-extract"
  M.slice(0, 4).forEach((m) => signFood(m, 7, onDate(lastDay(m), "10:00") + 24 * H, onDate(lastDay(m), "10:00") + 13 * 24 * H))
  signFood(M[4], scenarioFood ? 0 : 3, onDate(lastDay(M[4]), "10:00"), Math.min(onDate(lastDay(M[4]), "10:00") + 5 * 24 * H, CAP))
  signFood(M[5], 0, ctx.ms(0, "07:00"), 0)
  if (scenarioFood) localStorage.setItem(EXTRACT_MONTH_KEY, M[4])

  /* ───────────── Housekeeping (Zahran) extracts: same months ───────────── */
  const signHkMonth = (m: string, steps: number, from: number, to: number) => {
    const times = spread(from, to, 5)
    at(times[0])
    const shortfall = (n: number) => Math.max(0, n - rng.int(0, Math.max(1, Math.round(n * 0.04))))
    let e: HkExtract = { ...loadHk(m), status: "Draft", step: 0, signatures: [], score: undefined, attendanceVerified: undefined, checklistVerified: undefined }
    e = { ...e, manpower: e.manpower.map((x) => ({ ...x, actual: shortfall(x.required) })) }
    saveHk(e)
    for (let i = 0; i < steps && e.status !== "Approved"; i++) {
      at(times[i])
      const a = who(HK_CHAIN[e.step].roles[0])
      if (e.step === 1) e = { ...e, attendanceVerified: { by: a.person, at: new Date().toISOString() }, checklistVerified: { by: a.person, at: new Date().toISOString() } }
      const [next, err] = signHk(e, a)
      if (err) throw new Error(`support seed: HK extract ${m} step ${e.step}: ${err}`)
      e = next
      saveHk(e)
    }
  }

  /* ───────────── Penalty lines (5) and waivers (3) ───────────── */
  const NOV = M[4]
  const lineAt = (d: number, hhmm: string) => dayIn(NOV, d, hhmm)
  const draftLine = (t: number, spec: Parameters<typeof addPenaltyLine>[0], actor: Actor): PenaltyLine => {
    at(t)
    const [line, err] = addPenaltyLine(spec, actor)
    if (!line) throw new Error(`support seed: penalty line: ${err}`)
    return line
  }
  const hkHead = who(DEPT_HEAD.housekeeping)
  const fnHead = who(DEPT_HEAD.food)
  const L1 = draftLine(lineAt(25, "10:00"), { contractId: "housekeeping", source: "Finding", ncr: loadEngine().ncrs.find((n) => n.id === F(9).id), item: `${F(9).ref} · Discharge room released without the bed frame cleaned`, amount: 1500, month: NOV, reason: "Repeat finding on discharge cleaning this month" }, QUALITY)
  const L2 = draftLine(lineAt(26, "11:00"), { contractId: "catering", source: "Rule", ruleCode: "CAT-02", item: "Major finding not corrected in time · ward pantry fridge", amount: 0, month: NOV, reason: "Correction closed 3 days after the due time" }, ACCOUNTANT)
  const L3 = draftLine(lineAt(27, "09:30"), { contractId: "housekeeping", source: "Manual", item: "Night-shift cleaner shortage · Ward 5B, 4 shifts", amount: 3000, month: NOV, reason: "Attendance roster shows 4 uncovered night shifts" }, ACCOUNTANT)
  const L5 = draftLine(lineAt(28, "12:15"), { contractId: "catering", source: "Finding", ncr: loadEngine().ncrs.find((n) => n.id === F(3).id), item: `${F(3).ref} · Opened flour sacks stored on the floor`, amount: 1000, month: NOV, reason: "Dry store finding" }, QUALITY)
  // Confirm / cancel by the Support Services Accountant.
  at(lineAt(29, "09:00"))
  ;[L1, L2, L3].forEach((l) => { const err = setLineStatus(l.id, "Confirmed", ACCOUNTANT, ""); if (err) throw new Error(err) })
  setLineStatus(L5.id, "Cancelled", ACCOUNTANT, "Already deducted as an operational fine on the catering extract")
  // Waivers: approved (L1), rejected (L2), pending at the Accountant (L3).
  const waiver = (l: PenaltyLine, t: number, dept: "food" | "housekeeping", why: string, requester: Actor) => {
    at(t)
    return requestApproval({ key: `pl-waiver:${l.id}`, kind: "Penalty waiver", dept, title: `${l.ref} · ${l.item}`, detail: `${l.contractId} extract ${l.month} · ${why}`, amount: l.amount, payload: { lineId: l.id, month: l.month } }, requester)
  }
  const decide = (id: string, t: number, actor: Actor, action: "approve" | "reject", comment = "") => {
    at(t)
    const err = decideApproval(id, actor, action, comment)
    if (err) throw new Error(`support seed: waiver: ${err}`)
  }
  const w0 = onDate(lastDay(NOV), "13:00")
  const steps3 = spread(w0, Math.min(w0 + 8 * 24 * H, CAP), 9)
  const W1 = waiver(L1, steps3[0], "housekeeping", "Bed frame was cleaned within 30 minutes of the finding", who("Zahran Contract Accountant"))
  const W2 = waiver(L2, steps3[1], "food", "Late correction caused by a spare part delay", who("Contractor Project Manager"))
  const W3 = waiver(L3, steps3[2], "housekeeping", "Two of the four shifts were covered by an agency cleaner", who("Zahran Contract Accountant"))
  decide(W1.id, steps3[3], hkHead, "approve", "Recommended — corrected immediately")
  decide(W2.id, steps3[4], fnHead, "approve", "Recommended")
  decide(W3.id, steps3[5], hkHead, "approve", "Recommended — agency cover confirmed")
  decide(W1.id, steps3[6], ACCOUNTANT, "approve", "Amount checked")
  decide(W2.id, steps3[6] + 10 * 60000, ACCOUNTANT, "approve", "Amount checked")
  decide(W1.id, steps3[7], DIRECTOR, "approve", "Waived — first occurrence")
  decide(W2.id, steps3[8], DIRECTOR, "reject", "Spare parts are the contractor's responsibility — penalty stands")
  // A draft line for this month (skipped in the penalty scenario so the user's line is the only draft).
  if (ctx.scenario !== "ss-penalty") {
    const wo = loadEngine().requests.find((r) => r.status === "In Progress" && r.priority === "Urgent" && r.key.startsWith("demo-wo:"))
    draftLine(ctx.ms(-1, "15:30"), { contractId: "maintenance", source: "Rule", ruleCode: "MT-01", item: `${wo?.ref || "Work order"} · past resolution target`, amount: 0, month: M[5], reason: "Resolution target missed by 3 days" }, ACCOUNTANT)
  }

  // Housekeeping extracts after the penalty lines, so last month's deduction includes the confirmed line.
  M.slice(0, 4).forEach((m) => signHkMonth(m, 5, onDate(lastDay(m), "10:00") + 24 * H, onDate(lastDay(m), "10:00") + 10 * 24 * H))
  signHkMonth(NOV, 2, onDate(lastDay(NOV), "10:00"), Math.min(onDate(lastDay(NOV), "10:00") + 4 * 24 * H, CAP))
  at(ctx.ms(0, "07:05"))
  saveHk({ ...loadHk(M[5]), status: "Draft", step: 0, signatures: [] })

  /* ───────────── Escalations: one sweep at the end of the morning ───────────── */
  at(ctx.ms(0, "11:15"))
  escalationSweep()
}

/* ───────────── Checks ───────────── */
export function checkSupportDemo(): Check[] {
  const e = loadEngine()
  const m = loadMaster()
  const mineWo = e.requests.filter((r) => isMineWo(r))
  const mineNcr = e.ncrs.filter(isMineNcr)
  const lines = loadPenaltyLines()
  const waivers = loadApprovals().filter((a) => a.kind === "Penalty waiver")
  const now = Date.now()
  const today = new Date(now)
  const months = Array.from({ length: 6 }, (_, i) => new Date(Date.UTC(today.getFullYear(), today.getMonth() - 5 + i, 1)).toISOString().slice(0, 7))
  const food = months.map((x) => loadExtract(x))
  const hk = months.map((x) => loadHk(x))
  const docs = m.docs.map((d) => docStage(d))
  const esc: Record<string, number> = JSON.parse(localStorage.getItem(ESC_KEY) || "{}")
  const mineEsc = mineNcr.filter((n) => esc[`nc:${n.id}`]).map((n) => esc[`nc:${n.id}`])
  const housing = loadHousing()
  const rooms = loadRooms()
  const forms = loadForms()
  const sourceIds = new Set<string>([...e.ncrs.map((n) => n.id), ...e.requests.map((r) => r.id), ...e.tasks.map((t) => t.id), ...housing.requests.map((q) => q.id), ...housing.maintenance.map((x) => x.id), ...rooms.events.map((x) => x.id), ...forms.records.map((r) => r.id)])
  const breached = (r: ServiceRequest) => ["New", "Assigned", "In Progress", "Reopened"].includes(r.status) && new Date(r.slaDue).getTime() < now
  const done = (r: ServiceRequest) => ["Completed", "Verified", "Closed"].includes(r.status)
  const stages = (list: { status: string; step: number }[]) => list.map((x) => `${x.status}@${x.step}`).join(", ")
  const scoreMonths = (cat: (r: ServiceRequest) => boolean) => months.filter((x) => e.requests.some((r) => r.createdAt.startsWith(x) && cat(r))).length
  const maintCat = (r: ServiceRequest) => ["Equipment repair", "Preventive maintenance", "Building maintenance"].includes(r.category)
  const openByStatus = SR_STATUSES.filter((s) => s !== "Closed").reduce((n, s) => n + e.requests.filter((r) => r.status === s).length, 0)
  const expiringByHand = m.docs.filter((d) => Math.round((new Date(d.expiry).getTime() - now) / 86400000) <= 30).length

  return [
    // Volumes
    countCheck("Support work orders (PPM + departments)", mineWo.length, 40, 40),
    countCheck("Work orders on the desk, all sources", e.requests.length, 40),
    countCheck("Work orders unassigned", mineWo.filter((r) => !r.assignee && !r.external).length, 1),
    countCheck("Work orders past SLA", mineWo.filter(breached).length, 1),
    countCheck("Work orders with evidence", mineWo.filter((r) => r.evidence.length || r.completion?.photo).length, 3),
    countCheck("Departments raising work orders", new Set(mineWo.map((r) => r.fromDept)).size, 4, 4),
    countCheck("Findings (Quality / Support)", mineNcr.length, 12, 12),
    countCheck("Critical findings", mineNcr.filter((n) => n.severity === "Critical").length, 1, 1),
    countCheck("Work orders timed from the SLA targets (service catalogue)", mineWo.filter((r) => r.slaId).length, 1),
    countCheck("Penalty lines", lines.length, 5, 5),
    countCheck("Penalty waivers", waivers.length, 3, 3),
    countCheck("Expired contractor documents", docs.filter((s) => s === "Expired").length, 1, 1),
    countCheck("Expiring contractor documents (≤ 30 days)", docs.filter((s) => s !== "Expired" && s !== "Valid").length, 3, 3),
    countCheck("Escalations of the findings", mineEsc.length, 6, 6),
    countCheck("Escalation levels used", new Set(mineEsc).size, 3, 3),
    countCheck("Contractors (bilingual)", m.contractors.filter((c) => c.name_en && c.name_ar).length, 4, 4),
    countCheck("Months with maintenance work orders (scorecard trend)", scoreMonths(maintCat), 6, 6),
    countCheck("Months with pest control work orders (scorecard trend)", scoreMonths((r) => r.category === "Pest control"), 6, 6),
    { name: "Catering extracts: 4 approved, last month at the Head of F&N, this month draft", ok: food.slice(0, 4).every((x) => x.status === "Approved") && food[4].status === "In review" && food[4].step === 3 && food[5].status === "Draft" && food[5].step === 0, detail: stages(food) },
    { name: "Housekeeping extracts: 4 approved, last month in review, this month draft", ok: hk.slice(0, 4).every((x) => x.status === "Approved") && hk[4].status === "In review" && hk[5].status === "Draft", detail: stages(hk) },
    { name: "Approved extracts have a payment certificate (all signatures)", ok: food.slice(0, 4).every((x) => x.signatures.length >= 6) && hk.slice(0, 4).every((x) => x.signatures.length >= 4), detail: food.map((x) => x.signatures.length).join("/") },
    // Coverage
    coverageCheck("Work orders", mineWo.map((r) => r.status), SR_STATUSES),
    coverageCheck("Findings", mineNcr.map((n) => n.status), NCR_STATUSES),
    coverageCheck("Penalty lines", lines.map((l) => l.status), LINE_STATUSES),
    coverageCheck("Waivers", waivers.map((a) => a.status), ["Approved", "Rejected", "Pending"]),
    coverageCheck("Extracts", [...food, ...hk].map((x) => x.status), ["Draft", "In review", "Approved"]),
    coverageCheck("Contractor documents", docs, ["Expired", "7 days", "14 days", "30 days", "Valid"]),
    coverageCheck("Contracts", m.contracts.map((c) => c.status), ["Active", "Draft", "Closed", "Expired"]),
    // Status strings
    statusCheck("Work orders", e.requests.map((r) => r.status)),
    statusCheck("Findings", e.ncrs.map((n) => n.status)),
    statusCheck("Penalty lines", lines.map((l) => l.status)),
    statusCheck("Approvals", loadApprovals().map((a) => a.status)),
    statusCheck("Extracts", [...food, ...hk].map((x) => x.status)),
    statusCheck("Contractor documents", docs),
    statusCheck("Contracts and contractors", [...m.contracts.map((c) => c.status), ...m.contractors.map((c) => c.status)]),
    // Foreign keys
    fkCheck("Work order → source record", mineWo, (r) => (r.source && r.source.kind !== "manual" && r.source.kind !== "schedule" ? r.source.id : undefined), (k) => sourceIds.has(k)),
    fkCheck("Work order → finding", e.requests, (r) => r.ncrId, (k) => e.ncrs.some((n) => n.id === k)),
    fkCheck("Work order → SLA target", e.requests, (r) => r.slaId, (k) => m.slas.some((x) => x.id === k)),
    fkCheck("Contract → contractor", m.contracts, (c) => c.contractorId, (k) => m.contractors.some((c) => c.id === k)),
    fkCheck("Penalty line → contract", lines, (l) => l.contractId, (k) => m.contracts.some((c) => c.id === k)),
    fkCheck("Penalty line → rule", lines, (l) => (l.ruleCode ? `${l.contractId}|${l.ruleCode}` : undefined), (k) => m.penalties.some((p) => `${p.contractId}|${p.code}` === k)),
    fkCheck("Penalty line → finding", lines, (l) => l.ncrId, (k) => e.ncrs.some((n) => n.id === k)),
    fkCheck("Waiver → penalty line", waivers, (a) => String(a.payload.lineId || ""), (k) => lines.some((l) => l.id === k)),
    fkCheck("Contractor document → contractor", m.docs, (d) => d.contractorId, (k) => m.contractors.some((c) => c.id === k)),
    // Dates
    datesCheck("Work orders", e.requests, done, (r) => r.completion?.at, now),
    datesCheck("Findings", e.ncrs, (n) => n.status === "Closed", (n) => n.decision?.at, now),
    datesCheck("Extract signatures", [...food, ...hk].flatMap((x) => x.signatures), () => true, (s) => s.at, now),
    datesCheck("Work orders raised", e.requests, () => true, (r) => r.createdAt, now),
    // Dashboard figures against straight filters
    equalCheck("Open work orders (Director dashboard)", e.requests.filter((r) => r.status !== "Closed").length, openByStatus),
    equalCheck("Unassigned past target (red list)", redList().filter((x) => x.kind === "Unassigned past response target").length, e.requests.filter((r) => (r.status === "New" || r.status === "Reopened") && new Date(responseDueOf(r)).getTime() < now).length),
    equalCheck("Unassigned past target (domain helper)", unassignedPastSla().length, e.requests.filter((r) => (r.status === "New" || r.status === "Reopened") && new Date(responseDueOf(r)).getTime() < now).length),
    equalCheck("Contractor documents expiring (Director dashboard)", docAlerts().length, expiringByHand),
    equalCheck("Documents & Expiry list", expiringDocs().length, expiringByHand),
    equalCheck("Extracts waiting (Director dashboard)", months.slice(-3).filter((x) => { const c = loadExtract(x); return c.status !== "Approved" && c.signatures.length > 0 }).length + months.slice(-3).filter((x) => { const h = loadHk(x); return h.status !== "Approved" && h.signatures.length > 0 }).length, [...food, ...hk].filter((x) => x.status === "In review").length),
  ]
}
