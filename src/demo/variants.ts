/**
 * Data states for the UI checks (Round 3 §5.2): besides the seeded demo,
 * - empty:  a new deployment — master data and settings, but no transactions, people or patients;
 * - stress: the seeded demo with 500 rows in the long lists and 80-character names.
 * Both start from seedDemo() and rewrite the stores, so they share its ids, dates and clock.
 */
import { seedDemo, DEMO_SEED } from "./seed"

type Json = Record<string, unknown>
const read = (k: string): Json | null => {
  try {
    return JSON.parse(localStorage.getItem(k) || "null")
  } catch {
    return null
  }
}
const write = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v))
function edit(k: string, f: (d: Json) => void) {
  const d = read(k)
  if (!d) return
  f(d)
  write(k, d)
}
const empty = (d: Json, fields: string[]) => fields.forEach((f) => Array.isArray(d[f]) && (d[f] = []))

export type DataState = "seeded" | "empty" | "stress"

/** A new deployment: configuration and master data stay, every record list is empty. */
export function emptyDemo() {
  seedDemo(DEMO_SEED)
  edit("kfmc-housing-v4", (d) => {
    empty(d, ["residents", "movements", "requests", "waiting", "notices", "bills", "inspections", "docs", "maintenance", "audit", "turnarounds", "inventory"])
    d.units = (d.units as Json[]).map((u) => {
      const { residentId: _r, since: _s, reservedFor: _f, reservedRef: _x, ...rest } = u
      return { ...rest, status: "Vacant" }
    })
  })
  write("kfmc-meal-entitlements-v1", [])
  edit("kfmc-engine-v1", (d) => empty(d, ["tasks", "ncrs", "requests", "notes", "audit"]))
  edit("kfmc-catering-v1", (d) => empty(d, ["patients", "stock", "movements", "operations", "batches", "trays", "trolleys", "selections", "formula", "feeds", "cutoffDone"]))
  edit("kfmc-dept-forms-v2", (d) => empty(d, ["records"]))
  edit("kfmc-rooms-v1", (d) => empty(d, ["rooms", "events"]))
  edit("kfmc-operations-v1", (d) => {
    const records = d.records as Record<string, unknown[]>
    Object.keys(records).forEach((m) => (records[m] = []))
    empty(d, ["activity", "planHistory", "notifications"])
    d.roster = {}
    d.generated = true
  })
  ;["kfmc-events-v1", "kfmc-ss-approvals-v1", "kfmc-ss-penalty-lines-v1"].forEach((k) => write(k, []))
  ;["kfmc-escalations-v1", "kfmc-ss-desk-extra-v1", "kfmc-food-extract-v2", "kfmc-hk-extract-v1"].forEach((k) => write(k, {}))
  localStorage.setItem("kfmc-demo-seeded", JSON.stringify({ seed: DEMO_SEED, state: "empty" }))
}

/** Long, realistic name parts (a name is never translated), so the label reaches 80 characters. */
const FILL = "Al-Mutairi Al-Qahtani Al-Shammari Al-Ghamdi Al-Zahrani Al-Dosari Al-Harbi Al-Otaibi Al-Subaie"
/** Pads a label to exactly 80 characters. */
// " — " keeps the original text a separate piece, so the Arabic translator still recognises it.
export const long80 = (s: string) => (s.length >= 77 ? s : `${s} — ${FILL}`.slice(0, 80).trim())

const HISTORY = ["history", "steps", "log", "comments", "timeline", "audit", "photos", "evidence", "signatures", "events", "trail"]
/** Grows a list to `n` rows by copying its rows with new ids / refs and long names. */
function grow(list: Json[], n: number, rename: (x: Json, i: number) => Json): Json[] {
  if (!list.length) return list
  const out = list.map((x, i) => rename(x, i))
  for (let i = list.length; i < n; i++) {
    const src = list[i % list.length]
    const copy: Json = { ...src, id: `${String(src.id)}-s${i}` }
    // Copies keep only their last two history entries: the stress case is about row count and long names.
    for (const k of HISTORY) if (Array.isArray(copy[k]) && (copy[k] as unknown[]).length > 2) copy[k] = (copy[k] as unknown[]).slice(-2)
    if (typeof src.ref === "string") copy.ref = `${src.ref}-S${i}`
    out.push(rename(copy, i))
  }
  return out
}

/** The seeded demo with 500-row lists and 80-character names. */
export function stressDemo() {
  seedDemo(DEMO_SEED)
  const N = 500
  edit("kfmc-engine-v1", (d) => {
    d.tasks = grow(d.tasks as Json[], N, (x) => ({ ...x, title: long80(String(x.title || "Task")), location: long80(String(x.location || "Area")) }))
    d.requests = grow(d.requests as Json[], N, (x) => ({ ...x, title: long80(String(x.title || "Work order")), requester: long80(String(x.requester || "Requester")) }))
    d.ncrs = (d.ncrs as Json[]).map((x) => ({ ...x, description: long80(String(x.description || "Finding")) }))
    // Old audit lines are not part of the stress case and would only fill the browser's storage.
    d.audit = (d.audit as Json[]).slice(0, 200)
    d.notes = (d.notes as Json[]).slice(0, 100)
  })
  edit("kfmc-housing-v4", (d) => {
    const residents = d.residents as Json[]
    // Copies are residents without a unit, so unit occupancy stays consistent.
    d.residents = grow(residents, N, (x, i) => ({ ...x, name: long80(String(x.name || "Resident")), ...(i >= residents.length ? { unitId: undefined, kfmcId: `S-${i}` } : {}) }))
    d.requests = grow(d.requests as Json[], N, (x) => x)
    d.audit = (d.audit as Json[]).slice(0, 100)
    d.notices = (d.notices as Json[]).slice(0, 60)
    d.bills = (d.bills as Json[]).filter((b) => String(b.month) >= String((d.bills as Json[]).map((x) => x.month).sort().slice(-1)[0]))
  })
  edit("kfmc-dept-forms-v2", (d) => {
    // The last 10 days of checklists (the seeded 31 days would not fit next to the 500-row lists).
    const since = new Date(Date.now() - 10 * 86400e3).toISOString()
    d.records = (d.records as Json[]).filter((x) => String(x.createdAt || "") >= since).map((x) => ({ ...x, remarks: long80(String(x.remarks || "Remarks")) }))
  })
  edit("kfmc-catering-v1", (d) => {
    d.patients = (d.patients as Json[]).map((p) => ({ ...p, label: long80(String(p.label)) }))
    // Only today's tray-level detail: past days keep their verified counts.
    const today = String(JSON.parse(localStorage.getItem("kfmc-demo-seeded") || "{}").today || "")
    for (const k of ["trays", "selections", "trolleys", "batches"]) d[k] = (d[k] as Json[]).filter((x) => !x.date || x.date === today)
  })
  edit("kfmc-operations-v1", (d) => {
    const r = d.records as Record<string, Json[]>
    if (r.Tasks) r.Tasks = grow(r.Tasks, N, (x) => ({ ...x, title: long80(String(x.title)) }))
    if (r["Staff & Roster"]) r["Staff & Roster"] = r["Staff & Roster"].map((x) => ({ ...x, title: long80(String(x.title)) }))
  })
  localStorage.setItem("kfmc-demo-seeded", JSON.stringify({ seed: DEMO_SEED, state: "stress" }))
}

export function loadDataState(state: DataState) {
  if (state === "empty") emptyDemo()
  else if (state === "stress") stressDemo()
  else seedDemo(DEMO_SEED)
}
