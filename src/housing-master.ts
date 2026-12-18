/**
 * Housing master data as a hierarchy (build prompt, part 2):
 *   Site / Hospital → Housing Group → Building (designation) → Floor → Unit → Room → Bed space
 *
 * The allocatable record stays `Unit` (db.units): a flat, villa, studio or single room — or, in
 * bed-space housing, one bed. Bed-space apartments are `Flat` records that hold their beds, so a bed
 * is allocated, not the whole apartment, and the apartment reads "Partially occupied (2/4)".
 * Families / Single Male / Single Female is a designation on the Building, not a separate group.
 * Occupancy rolls up bed → room → unit → floor → building → group → site from the same records the
 * Daily Report, dashboards and Management Pack read.
 */
import type { HousingDb, HousingGroup, Unit, UnitStatus } from "./housing-data"

export type Designation = "Families" | "Single Male" | "Single Female" | "Mixed staff" | "Guest"
export const designations: Designation[] = ["Families", "Single Male", "Single Female", "Mixed staff", "Guest"]
export type MasterUnitType = "Villa" | "Family flat" | "Studio" | "Single room" | "Bed-space room"
export const masterUnitTypes: MasterUnitType[] = ["Villa", "Family flat", "Studio", "Single room", "Bed-space room"]

export type Site = { id: string; code: string; name_en: string; name_ar: string; city: string; region: string; contact: string; active: boolean }
export type Building = { id: string; code: string; name_en: string; name_ar: string; groupId: string; designation: Designation; floors: number; yearBuilt?: number; lift: boolean; active: boolean }
export type Floor = { id: string; code: string; buildingId: string; number: number; label: string; name_en: string; name_ar: string; accessible: boolean; active: boolean }
/** A bed-space apartment: its beds are the allocatable units. */
export type Flat = { id: string; code: string; label: string; name_en: string; name_ar: string; buildingId: string; floorId: string; bedrooms: number; bathrooms: number; area: number; furnished: boolean; notes?: string; active: boolean }
export type RoomType = "Bedroom" | "Living" | "Maid's room"
export type Room = { id: string; label: string; name_en?: string; name_ar?: string; type: RoomType; shared: boolean; beds: number; active: boolean }
export type InventoryItem = { id: string; unitId: string; item: string; qty: number; condition: "Good" | "Fair" | "Damaged" | "Missing"; tag: string }
export type MasterKind = "site" | "group" | "building" | "floor" | "unit" | "flat" | "room" | "bed"

/** Extra fields the hierarchy adds to the existing records (all optional so older data still loads). */
export type UnitMaster = {
  code?: string; buildingId?: string; floorId?: string; flatId?: string; roomLabel?: string; bedLabel?: string
  bathrooms?: number; area?: number; maxOcc?: number; meters?: { electricity?: string; water?: string; gas?: string }; notes?: string
  roomList?: Room[]; active?: boolean; name_en?: string; name_ar?: string
}
export type GroupMaster = { siteId?: string; name_en?: string; name_ar?: string; address?: string; gps?: string; housingSupervisor?: string; maintSupervisor?: string; active?: boolean }

const SITE_AR: Record<string, string> = {
  "KFMC Main Campus": "المدينة الطبية - المقر الرئيسي", "Rimah Hospital": "مستشفى رماح", "Al-Ghat Hospital": "مستشفى الغاط", "King Khalid Hospital, Majmaah": "مستشفى الملك خالد بالمجمعة",
  "Tumair General Hospital": "مستشفى تمير العام", "Hotat Sudair Hospital": "مستشفى حوطة سدير", "Artawiya Hospital": "مستشفى الأرطاوية", "Zulfi Hospital": "مستشفى الزلفي",
}
const SITE_CODE: Record<string, [string, string, string]> = {
  "KFMC Main Campus": ["KFMC", "Riyadh", "Riyadh"], "Rimah Hospital": ["RIM", "Rimah", "Riyadh"], "Al-Ghat Hospital": ["GHT", "Al-Ghat", "Riyadh"], "King Khalid Hospital, Majmaah": ["MJM", "Majmaah", "Riyadh"],
  "Tumair General Hospital": ["TUM", "Tumair", "Riyadh"], "Hotat Sudair Hospital": ["HTS", "Hotat Sudair", "Riyadh"], "Artawiya Hospital": ["ART", "Al-Artawiya", "Riyadh"], "Zulfi Hospital": ["ZUL", "Al-Zulfi", "Riyadh"],
}
const ord = (n: number) => (n === 0 ? "Ground" : `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`)
const floorNo = (f: string) => (f.startsWith("Ground") ? 0 : parseInt(f) || 0)
const tail = (s: string) => s.split(/[-\s]/).filter(Boolean).pop() || s
const desigOf = (k: HousingGroup["kind"] | string, unitType: string): Designation =>
  k === "Families" ? "Families" : k === "Single Female" ? "Single Female" : unitType === "Office" ? "Mixed staff" : "Mixed staff"

/** Bring any stored housing data up to the hierarchy. Idempotent: runs on every load. */
export function normalizeMaster(db: HousingDb): HousingDb {
  const d = db as HousingDb & { sites?: Site[]; buildings?: Building[]; floors?: Floor[]; flats?: Flat[]; masterVersion?: number }
  if (!((d.masterVersion || 0) >= 2 && d.sites && d.buildings && d.floors && d.flats)) buildHierarchy(db)
  // Version 3: floors, flats, units and rooms carry name_en / name_ar like the rest of the hierarchy.
  fillNames(db)
  d.masterVersion = 3
  return db
}
function buildHierarchy(db: HousingDb): void {
  const d = db as HousingDb & { sites?: Site[]; buildings?: Building[]; floors?: Floor[]; flats?: Flat[]; inventory?: InventoryItem[]; masterVersion?: number }
  const groupKind: Record<string, string> = {}
  d.groups.forEach((g) => (groupKind[g.id] = g.kind))
  // 1 · Merge the two "Group 38" records into one group with designated buildings.
  const merge: Record<string, string> = {}
  const byCode = new Map<string, HousingGroup>()
  const groups: HousingGroup[] = []
  d.groups.forEach((g) => {
    const first = byCode.get(g.code)
    if (first) merge[g.id] = first.id
    else {
      const base = g.hospital.split(" · ")[0]
      const id = d.groups.filter((x) => x.code === g.code).length > 1 ? g.id.replace(/[A-Z]$/, "") : g.id
      if (id !== g.id) merge[g.id] = id
      const ng = { ...g, id, hospital: base, hospitalAr: SITE_AR[base] || g.hospitalAr.split(" · ")[0] } as HousingGroup & GroupMaster
      byCode.set(g.code, ng)
      groups.push(ng)
    }
  })
  const gid = (id?: string) => (id && merge[id]) || id
  // 2 · Sites from the hospitals.
  const sites: Site[] = []
  groups.forEach((g) => {
    const m = g as HousingGroup & GroupMaster
    let s = sites.find((x) => x.name_en === g.hospital)
    if (!s) {
      const [code, city, region] = SITE_CODE[g.hospital] || [g.hospital.slice(0, 3).toUpperCase(), "", "Riyadh"]
      s = { id: `S-${code}`, code, name_en: g.hospital, name_ar: SITE_AR[g.hospital] || "", city, region, contact: "", active: true }
      sites.push(s)
    }
    m.siteId = s.id
    m.name_en = m.name_en || g.code
    m.name_ar = m.name_ar || `مجموعة ${g.code.replace(/\D+/g, "")}`
    m.active = m.active ?? true
    m.housingSupervisor = m.housingSupervisor || "Housing Supervisor"
    m.maintSupervisor = m.maintSupervisor || "Maintenance Supervisor"
  })
  // 3 · Buildings and floors from the units; bed-space apartments become flats.
  const buildings: Building[] = []
  const floors: Floor[] = []
  const flats: Flat[] = []
  const codes = new Set<string>()
  const bKey = new Map<string, Building>()
  const uniq = (c: string) => { let x = c, i = 2; while (codes.has(x)) x = `${c}${i++}`; codes.add(x); return x }
  d.units.forEach((u0) => {
    const u = u0 as Unit & UnitMaster
    const oldGroup = u.group
    u.group = gid(u.group)!
    const g = groups.find((x) => x.id === u.group)!
    let b = bKey.get(`${g.id}|${oldGroup}|${u.building}`)
    if (!b) {
      const des = desigOf(groupKind[oldGroup], u.type)
      const sfx = des === "Single Female" && groups.find((x) => x.id === g.id) && d.groups.some((x) => x.code === g.code && x.id !== oldGroup) ? "S" : ""
      const code = uniq(`${g.id}-${sfx}${tail(u.building)}`)
      b = { id: `B-${code}`, code, name_en: u.building === g.id || u.building === "Villas" ? (u.building === "Villas" ? "Villas" : `Block ${tail(u.building)}`) : `Block ${u.building}`, name_ar: `مبنى ${u.building}`, groupId: g.id, designation: des, floors: 1, lift: false, active: true }
      buildings.push(b)
      bKey.set(`${g.id}|${oldGroup}|${u.building}`, b)
    }
    const fn = u.type === "Villa" ? 0 : floorNo(u.floor)
    let f = floors.find((x) => x.buildingId === b!.id && x.number === fn)
    if (!f) {
      const label = u.type === "Villa" ? "Ground + 1st" : ord(fn)
      f = { id: `F-${b.code}-${fn}`, code: `${b.code}-${fn}`, buildingId: b.id, number: fn, label, ...floorNames(fn, label), accessible: fn === 0, active: true }
      floors.push(f)
      b.floors = Math.max(b.floors, floors.filter((x) => x.buildingId === b!.id).length)
      b.lift = b.floors > 2
    }
    u.buildingId = b.id
    u.floorId = f.id
    u.active = u.active ?? true
    if (u.type === "Bed space") {
      const [apt, bed] = u.unit.split("-")
      const fid = `FL-${b.code}-${apt}`
      let fl = flats.find((x) => x.id === fid)
      if (!fl) {
        fl = { id: fid, code: `${f.code}-${apt}`, label: `Flat ${apt}`, ...flatNames(`Flat ${apt}`), buildingId: b.id, floorId: f.id, bedrooms: Math.max(1, Math.ceil(u.capacity / 2)), bathrooms: Math.max(1, Math.ceil(u.capacity / 3)), area: 40 + u.capacity * 14, furnished: u.furnished, active: true }
        flats.push(fl)
      }
      const idx = "ABCDEF".indexOf(bed || "A")
      u.flatId = fl.id
      u.bedLabel = `Bed ${bed || "A"}`
      u.roomLabel = `Bedroom ${Math.floor(Math.max(0, idx) / 2) + 1}`
      u.code = `${fl.code}-${bed || "A"}`
    } else u.code = u.code || `${f.code}-${u.unit}`
    if (!u.roomList && u.type !== "Bed space" && u.type !== "Office") {
      const n = Math.max(1, u.rooms)
      u.roomList = [
        ...(u.type === "Flat" || u.type === "Villa" ? [{ id: `${u.id}-L`, label: "Living room", type: "Living" as RoomType, shared: false, beds: 0, active: true }] : []),
        ...Array.from({ length: u.type === "Room" || u.type === "Studio" ? 1 : n }, (_, i) => ({ id: `${u.id}-R${i + 1}`, label: `Bedroom ${i + 1}`, type: "Bedroom" as RoomType, shared: u.capacity > 1, beds: u.type === "Room" || u.type === "Studio" ? Math.max(1, u.capacity) : 2, active: true })),
      ]
    }
    u.bathrooms = u.bathrooms ?? (u.type === "Villa" ? 3 : u.type === "Flat" ? Math.max(1, u.rooms - 1) : 1)
    u.area = u.area ?? (u.type === "Villa" ? 320 : u.type === "Flat" ? 70 + u.rooms * 25 : u.type === "Studio" ? 36 : u.type === "Office" ? 30 : 22)
    u.meters = u.meters || { electricity: `E-${u.id.replace(/[^A-Z0-9]/gi, "").slice(-8)}`, water: `W-${u.id.replace(/[^A-Z0-9]/gi, "").slice(-8)}` }
  })
  // 4 · Move every reference to a merged group.
  d.requests.forEach((q) => { if (q.requiredGroup) q.requiredGroup = gid(q.requiredGroup) })
  d.settings.rules = d.settings.rules.map((r) => ({ ...r, groups: [...new Set(r.groups.map((x) => gid(x)!))] }))
  d.groups = groups
  d.sites = d.sites?.length ? d.sites : sites
  d.buildings = buildings
  d.floors = floors
  d.flats = flats
  d.inventory = d.inventory || []
  d.masterVersion = 2
}

/* ───────────── English / Arabic names for floors, flats, units and rooms (version 3) ───────────── */
const AR_ORD = ["الأرضي", "الأول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس", "السابع", "الثامن", "التاسع", "العاشر"]
const arFloor = (n: number) => AR_ORD[n] || String(n)
/** "1st floor" / "الدور الأول"; villas span "Ground + 1st". */
export function floorNames(n: number, label: string): { name_en: string; name_ar: string } {
  if (label === "Ground + 1st") return { name_en: "Ground + 1st floor", name_ar: "الدور الأرضي + الأول" }
  return { name_en: n === 0 ? "Ground floor" : `${label} floor`, name_ar: `الدور ${arFloor(n)}` }
}
export const flatNames = (label: string) => ({ name_en: label, name_ar: `شقة ${label.replace(/^Flat\s*/, "")}` })
const UNIT_WORD: Record<string, [string, string]> = { Villa: ["Villa", "فيلا"], Flat: ["Flat", "شقة"], Room: ["Room", "غرفة"], Studio: ["Studio", "استوديو"], Office: ["Office", "مكتب"] }
/** "Flat 101", "Room 004", "Bed B · Flat 101" in English and Arabic. */
export function unitNames(u: Pick<Unit, "unit" | "type">): { name_en: string; name_ar: string } {
  if (u.type === "Bed space") {
    const parts = u.unit.split("-")
    const bed = parts.length > 1 ? parts.pop()! : "A"
    const apt = parts.join("-")
    return { name_en: `Bed ${bed} · Flat ${apt}`, name_ar: `سرير ${bed} · شقة ${apt}` }
  }
  const [en, ar] = UNIT_WORD[u.type] || ["Unit", "وحدة"]
  const no = u.type === "Villa" ? u.unit.replace(/^V-/, "") : u.unit
  return { name_en: `${en} ${no}`, name_ar: `${ar} ${no}` }
}
const ROOM_AR: [RegExp, string][] = [[/^Bedroom (\d+)$/, "غرفة نوم $1"], [/^Living room$/, "غرفة المعيشة"], [/^Living$/, "غرفة المعيشة"], [/^Maid's room$/, "غرفة العاملة المنزلية"], [/^Majlis$/, "المجلس"], [/^Kitchen$/, "المطبخ"], [/^Room$/, "الغرفة"]]
/** Arabic for a standard room name; "" when there is no standard translation (shown as missing). */
export function roomAr(en: string): string {
  for (const [re, ar] of ROOM_AR) if (re.test(en.trim())) return en.trim().replace(re, ar)
  return ""
}
/** Fills missing name_en / name_ar from the labels. Idempotent: never overwrites a recorded name. */
export function fillNames(db: HousingDb): void {
  const m = db as Partial<MasterDb>
  ;(m.floors || []).forEach((f) => {
    const n = floorNames(f.number, f.label)
    if (f.name_en === undefined) f.name_en = n.name_en
    if (f.name_ar === undefined) f.name_ar = n.name_ar
  })
  ;(m.flats || []).forEach((f) => {
    const n = flatNames(f.label)
    if (f.name_en === undefined) f.name_en = n.name_en
    if (f.name_ar === undefined) f.name_ar = n.name_ar
  })
  // Units and rooms are many: their standard names are derived on read (unitNamed / roomNamed), so only
  // a name someone records is stored. That keeps the saved data small.
}
/** A unit's English / Arabic name: the recorded one, else derived from its number and type. */
export function unitNamed(u: Unit): { name_en: string; name_ar: string } {
  const x = u as Unit & UnitMaster
  if (x.name_en !== undefined && x.name_ar !== undefined) return { name_en: x.name_en, name_ar: x.name_ar }
  const n = unitNames(u)
  return { name_en: x.name_en ?? n.name_en, name_ar: x.name_ar ?? n.name_ar }
}
/** A room's English / Arabic name: the recorded one, else the label and its standard Arabic. */
export const roomNamed = (r: Room) => ({ name_en: r.name_en ?? r.label, name_ar: r.name_ar ?? roomAr(r.label) })

/* ───────────── Read helpers ───────────── */
export type MasterDb = HousingDb & { sites: Site[]; buildings: Building[]; floors: Floor[]; flats: Flat[]; inventory: InventoryItem[] }
export const M = (db: HousingDb) => db as MasterDb
export const um = (u: Unit) => u as Unit & UnitMaster
export const gm = (g: HousingGroup) => g as HousingGroup & GroupMaster
export const buildingOf = (db: HousingDb, u: Unit) => M(db).buildings.find((b) => b.id === um(u).buildingId)
export const designationOf = (db: HousingDb, u: Unit): Designation | undefined => buildingOf(db, u)?.designation
export const isActive = (x: { active?: boolean }) => x.active !== false

/** Allocatable records under a node. */
export function spacesUnder(db: HousingDb, kind: MasterKind, id: string): Unit[] {
  const m = M(db)
  const live = db.units.filter((u) => isActive(um(u)))
  switch (kind) {
    case "site": { const gs = db.groups.filter((g) => gm(g).siteId === id).map((g) => g.id); return live.filter((u) => gs.includes(u.group)) }
    case "group": return live.filter((u) => u.group === id)
    case "building": return live.filter((u) => um(u).buildingId === id)
    case "floor": return live.filter((u) => um(u).floorId === id)
    case "flat": return live.filter((u) => um(u).flatId === id)
    case "unit": return live.filter((u) => u.id === id)
    default: return m ? [] : []
  }
}
export type Rollup = { total: number; occupied: number; vacant: number; reserved: number; makeReady: number; maintenance: number; blocked: number; other: number; staff: number; pct: number }
export function rollup(units: Unit[]): Rollup {
  const staff = units.filter((u) => u.use === "Staff")
  const n = (s: UnitStatus[]) => staff.filter((u) => s.includes(u.status)).length
  const occupied = n(["Occupied"])
  return {
    total: units.length, staff: staff.length, occupied, vacant: n(["Vacant", "Ready", "Vacant – pending check-out"]), reserved: n(["Reserved"]), makeReady: n(["Make-ready"]),
    maintenance: n(["Under maintenance"]), blocked: n(["Blocked"]), other: units.length - staff.length, pct: staff.length ? Math.round((occupied / staff.length) * 100) : 0,
  }
}
/** "Occupied", "Partially occupied (2/4)" or the bed status for a bed-space apartment. */
export function flatStatus(db: HousingDb, flatId: string): string {
  const beds = spacesUnder(db, "flat", flatId)
  const occ = beds.filter((b) => b.status === "Occupied").length
  if (!beds.length) return "No beds"
  if (occ === beds.length) return "Occupied"
  if (occ > 0) return `Partially occupied (${occ}/${beds.length})`
  if (beds.every((b) => b.status === "Under maintenance" || b.status === "Blocked")) return beds[0].status
  return "Vacant"
}
export const bedStatus = (u: Unit): "Free" | "Reserved" | "Occupied" | "Blocked" =>
  u.status === "Occupied" ? "Occupied" : u.status === "Reserved" ? "Reserved" : ["Under maintenance", "Blocked"].includes(u.status) ? "Blocked" : "Free"

/** Why a node can't be deactivated: occupied units, open requests, make-ready in progress. */
export function deactivateBlockers(db: HousingDb, kind: MasterKind, id: string): string[] {
  const units = kind === "room" || kind === "bed" ? [] : spacesUnder(db, kind, id)
  const out: string[] = []
  units.filter((u) => u.status === "Occupied" && u.use === "Staff").slice(0, 8).forEach((u) => out.push(`${um(u).code || u.unit} is occupied`))
  units.filter((u) => u.status === "Make-ready").slice(0, 5).forEach((u) => out.push(`${um(u).code || u.unit} has a make-ready in progress (${u.makeReady?.ref || ""})`))
  const ids = new Set(units.map((u) => u.id))
  db.requests.filter((q) => q.status === "In progress" && ((q.planUnitId && ids.has(q.planUnitId)) || (q.assignment?.unitId && ids.has(q.assignment.unitId)))).slice(0, 5).forEach((q) => out.push(`Open request ${q.ref}`))
  db.maintenance.filter((x) => ids.has(x.unitId) && x.status !== "Closed").slice(0, 5).forEach((x) => out.push(`Open maintenance ${x.ref}`))
  const more = units.filter((u) => u.status === "Occupied" && u.use === "Staff").length - 8
  if (more > 0) out.push(`…and ${more} more occupied`)
  return out
}

/** Name in the current language; a missing Arabic name falls back to English (shown with a marker by the UI). */
export const nameIn = (x: { name_en: string; name_ar?: string }, lang: "en" | "ar") => (lang === "ar" && x.name_ar ? x.name_ar : x.name_en)

/* ───────────── Create / edit / deactivate (every change audited with a reason) ───────────── */
export type MasterActor = { role: string; person: string }
const R = { PLAN: "Planning Unit Head", ADMIN: "Housing Admin. Chairperson", SUP: "Housing Supervisor", MAINT: "Maintenance Supervisor" }
/** Role × action for housing master data (part 2.4). */
export function canMaster(role: string, action: "create" | "edit" | "deactivate" | "maintStatus" | "editCode", kind: MasterKind): boolean {
  if (role === R.PLAN || role === R.ADMIN) return true
  if (action === "maintStatus") return role === R.MAINT || role === R.SUP
  if (role === R.SUP) return ["unit", "flat", "room", "bed"].includes(kind) && action !== "editCode"
  return false
}
const stamp = () => new Date().toISOString()
function log(db: HousingDb, actor: MasterActor, kind: MasterKind, id: string, ref: string, action: string, from?: string, to?: string, comment?: string) {
  db.audit = [{ id: `ma-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, at: stamp(), by: actor.person, role: actor.role, entity: "master" as never, entityId: id, ref, action: `${kind} · ${action}`, from, to, comment }, ...db.audit]
}
const diff = (a: Record<string, unknown>, b: Record<string, unknown>) => {
  const keys = Object.keys(b).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))
  return [keys.map((k) => `${k}: ${a[k] ?? "—"}`).join(" · "), keys.map((k) => `${k}: ${b[k] ?? "—"}`).join(" · ")]
}
export function codeTaken(db: HousingDb, code: string, exceptId?: string) {
  const m = M(db)
  return [...m.sites, ...db.groups.map((g) => ({ id: g.id, code: g.id })), ...m.buildings, ...m.floors, ...m.flats, ...db.units.map((u) => ({ id: u.id, code: um(u).code || "" }))].some((x) => x.code === code && x.id !== exceptId)
}
type Patch = Record<string, unknown>
/** Generic edit of one node. Returns an error or "". */
export function editMaster(db: HousingDb, actor: MasterActor, kind: MasterKind, id: string, patch: Patch, reason: string): string {
  if (!canMaster(actor.role, "edit", kind)) return `${actor.role} can't edit ${kind}s`
  if (!reason.trim()) return "A reason is required for every change to master data"
  if (typeof patch.code === "string" && !canMaster(actor.role, "editCode", kind)) return "Only the Planning Unit Head or the Housing Admin. Chairperson can change codes"
  if (typeof patch.code === "string" && codeTaken(db, patch.code, id)) return `Code ${patch.code} is already used`
  const list = listOf(db, kind)
  const rec = list.find((x) => x.id === id)
  if (!rec) return "Record not found"
  const [from, to] = diff(rec as Patch, patch)
  if (!to) return "Nothing changed"
  Object.assign(rec, patch)
  if (kind === "site") db.groups.filter((g) => gm(g).siteId === id).forEach((g) => { g.hospital = (rec as Site).name_en; g.hospitalAr = (rec as Site).name_ar })
  log(db, actor, kind, id, String((rec as { code?: string }).code || id), "edited", from, to, reason)
  return ""
}
export function setActive(db: HousingDb, actor: MasterActor, kind: MasterKind, id: string, active: boolean, reason: string): string {
  if (!canMaster(actor.role, "deactivate", kind)) return `${actor.role} can't deactivate ${kind}s`
  if (!reason.trim()) return "A reason is required"
  if (!active) { const b = deactivateBlockers(db, kind, id); if (b.length) return `Can't deactivate — ${b.join(" · ")}` }
  const rec = listOf(db, kind).find((x) => x.id === id) as { active?: boolean; code?: string } | undefined
  if (!rec) return "Record not found"
  rec.active = active
  // Deactivating a container takes its units out of use too (history kept).
  if (!active && kind !== "unit") spacesUnder(db, kind, id).forEach((u) => (um(u).active = false))
  if (active && kind !== "unit") db.units.filter((u) => { const x = um(u); return x.buildingId === id || x.floorId === id || x.flatId === id || u.group === id }).forEach((u) => (um(u).active = true))
  log(db, actor, kind, id, rec.code || id, active ? "reactivated" : "deactivated", active ? "inactive" : "active", active ? "active" : "inactive", reason)
  return ""
}
export function listOf(db: HousingDb, kind: MasterKind): { id: string }[] {
  const m = M(db)
  return kind === "site" ? m.sites : kind === "group" ? db.groups : kind === "building" ? m.buildings : kind === "floor" ? m.floors : kind === "flat" ? m.flats : db.units
}
/** Child kind under a node. */
export const childKind = (kind: MasterKind | "root"): MasterKind | null => ({ root: "site", site: "group", group: "building", building: "floor", floor: "unit", unit: null, flat: null, room: null, bed: null } as Record<string, MasterKind | null>)[kind]

export type NewSite = Omit<Site, "id" | "active">
export function addSite(db: HousingDb, actor: MasterActor, s: NewSite): string {
  if (!canMaster(actor.role, "create", "site")) return "Not permitted"
  if (!s.code.trim() || !s.name_en.trim()) return "Code and English name are required"
  if (codeTaken(db, s.code)) return `Code ${s.code} is already used`
  M(db).sites.push({ ...s, id: `S-${s.code}`, active: true })
  log(db, actor, "site", `S-${s.code}`, s.code, "created", undefined, s.name_en)
  return ""
}
export function addGroup(db: HousingDb, actor: MasterActor, siteId: string, g: { code: string; name_en: string; name_ar: string; address?: string; housingSupervisor?: string; maintSupervisor?: string }): string {
  if (!canMaster(actor.role, "create", "group")) return "Not permitted"
  const site = M(db).sites.find((s) => s.id === siteId)
  if (!site) return "Choose a site"
  const id = g.code.trim().toUpperCase()
  if (!id || !g.name_en.trim()) return "Code and English name are required"
  if (codeTaken(db, id)) return `Code ${id} is already used`
  db.groups.push({ id, code: g.name_en, hospital: site.name_en, hospitalAr: site.name_ar, kind: "Staff", siteId, name_en: g.name_en, name_ar: g.name_ar, address: g.address, housingSupervisor: g.housingSupervisor, maintSupervisor: g.maintSupervisor, active: true } as HousingGroup & GroupMaster)
  log(db, actor, "group", id, id, "created", undefined, g.name_en)
  return ""
}
export function addBuilding(db: HousingDb, actor: MasterActor, groupId: string, b: { suffix: string; name_en: string; name_ar: string; designation: Designation; floors: number; yearBuilt?: number; lift: boolean }): string {
  if (!canMaster(actor.role, "create", "building")) return "Not permitted"
  const code = `${groupId}-${b.suffix.trim().toUpperCase()}`
  if (!b.suffix.trim() || !b.name_en.trim()) return "Code and English name are required"
  if (codeTaken(db, code)) return `Code ${code} is already used`
  const id = `B-${code}`
  M(db).buildings.push({ id, code, name_en: b.name_en, name_ar: b.name_ar, groupId, designation: b.designation, floors: b.floors, yearBuilt: b.yearBuilt, lift: b.lift, active: true })
  for (let i = 0; i < Math.max(1, b.floors); i++) M(db).floors.push({ id: `F-${code}-${i}`, code: `${code}-${i}`, buildingId: id, number: i, label: ord(i), ...floorNames(i, ord(i)), accessible: i === 0, active: true })
  log(db, actor, "building", id, code, "created", undefined, `${b.name_en} · ${b.designation} · ${b.floors} floor(s)`)
  return ""
}
export function addFloor(db: HousingDb, actor: MasterActor, buildingId: string, number: number, accessible: boolean): string {
  if (!canMaster(actor.role, "create", "floor")) return "Not permitted"
  const b = M(db).buildings.find((x) => x.id === buildingId)
  if (!b) return "Building not found"
  const code = `${b.code}-${number}`
  if (codeTaken(db, code)) return `Floor ${ord(number)} already exists in ${b.code}`
  M(db).floors.push({ id: `F-${code}`, code, buildingId, number, label: ord(number), ...floorNames(number, ord(number)), accessible, active: true })
  b.floors = M(db).floors.filter((f) => f.buildingId === b.id).length
  log(db, actor, "floor", `F-${code}`, code, "created", undefined, ord(number))
  return ""
}
export type NewUnit = { label: string; type: MasterUnitType; bedrooms: number; bathrooms: number; area: number; maxOcc: number; furnished: boolean; use: Unit["use"]; beds?: number; meters?: { electricity?: string; water?: string; gas?: string }; notes?: string }
const OLD_TYPE: Record<MasterUnitType, string> = { Villa: "Villa", "Family flat": "Flat", Studio: "Studio", "Single room": "Room", "Bed-space room": "Bed space" }
/** Adds a unit to a floor. A bed-space room creates the flat and one allocatable bed per bed space. */
export function addUnit(db: HousingDb, actor: MasterActor, floorId: string, n: NewUnit): string {
  if (!canMaster(actor.role, "create", "unit")) return "Not permitted"
  const m = M(db)
  const f = m.floors.find((x) => x.id === floorId)
  const b = f && m.buildings.find((x) => x.id === f.buildingId)
  if (!f || !b) return "Choose a floor"
  const label = n.label.trim()
  if (!label) return "Unit number is required"
  const code = `${f.code}-${label}`
  if (codeTaken(db, code)) return `Code ${code} is already used`
  const base = { group: b.groupId, building: b.name_en.replace(/^Block /, ""), floor: f.label, status: "Vacant" as UnitStatus, use: n.use, furnished: n.furnished, since: stamp().slice(0, 10), buildingId: b.id, floorId: f.id, bathrooms: n.bathrooms, area: n.area, meters: n.meters, notes: n.notes, active: true }
  if (n.type === "Bed-space room") {
    const beds = Math.max(1, Math.min(8, n.beds || 2))
    const flatId = `FL-${b.code}-${label}`
    m.flats.push({ id: flatId, code, label: `Flat ${label}`, ...flatNames(`Flat ${label}`), buildingId: b.id, floorId: f.id, bedrooms: n.bedrooms, bathrooms: n.bathrooms, area: n.area, furnished: n.furnished, notes: n.notes, active: true })
    for (let i = 0; i < beds; i++) {
      const L = "ABCDEFGH"[i]
      db.units.push({ ...base, id: `${b.groupId}-${b.code}-${label}-${L}`, unit: `${label}-${L}`, rooms: n.bedrooms, capacity: beds, type: "Bed space", code: `${code}-${L}`, flatId, bedLabel: `Bed ${L}`, roomLabel: `Bedroom ${Math.floor(i / Math.max(1, Math.ceil(beds / Math.max(1, n.bedrooms)))) + 1}`, maxOcc: 1 } as Unit & UnitMaster)
    }
    log(db, actor, "unit", flatId, code, "created", undefined, `Bed-space room · ${beds} beds`)
  } else {
    const id = `${b.groupId}-${b.code}-${label}`
    db.units.push({ ...base, id, unit: label, rooms: n.bedrooms, capacity: n.type === "Villa" || n.type === "Family flat" ? 1 : Math.max(1, n.maxOcc), type: OLD_TYPE[n.type], code, maxOcc: n.maxOcc,
      roomList: Array.from({ length: Math.max(1, n.bedrooms) }, (_, i) => ({ id: `${id}-R${i + 1}`, label: `Bedroom ${i + 1}`, type: "Bedroom" as RoomType, shared: false, beds: 1, active: true })) } as Unit & UnitMaster)
    log(db, actor, "unit", id, code, "created", undefined, `${n.type} · ${n.bedrooms} bedroom(s)`)
  }
  fillNames(db)
  return ""
}
/** Under maintenance / Blocked / use changes are the only manual status edits — reason required, logged. */
export function setUnitState(db: HousingDb, actor: MasterActor, unitId: string, change: { status?: "Under maintenance" | "Blocked" | "Back in service"; use?: Unit["use"] }, reason: string): string {
  if (!canMaster(actor.role, "maintStatus", "unit") && !canMaster(actor.role, "edit", "unit")) return "Not permitted"
  if (!reason.trim()) return "A reason is required"
  const u = db.units.find((x) => x.id === unitId)
  if (!u) return "Unit not found"
  if (change.status) {
    if (change.status === "Back in service") {
      if (!["Under maintenance", "Blocked"].includes(u.status)) return "The unit is not under maintenance or blocked"
      const was = u.status
      u.status = u.heldFrom && u.heldFrom !== "Occupied" ? u.heldFrom : u.residentId ? "Occupied" : "Vacant"
      u.heldFrom = undefined
      u.since = stamp().slice(0, 10)
      log(db, actor, "unit", u.id, um(u).code || u.unit, "status", was, u.status, reason)
    } else {
      if (u.status === "Occupied" && change.status === "Blocked") return "An occupied unit can't be blocked — move the resident first"
      if (u.status === "Reserved") return "The unit is reserved for a request — release the reservation first"
      const was = u.status
      if (u.status !== "Under maintenance" && u.status !== "Blocked") u.heldFrom = u.status
      if (u.status !== "Occupied") u.status = change.status
      else (u as Unit & UnitMaster).notes = `${change.status} (occupied) · ${reason}`
      u.since = stamp().slice(0, 10)
      log(db, actor, "unit", u.id, um(u).code || u.unit, "status", was, u.status === "Occupied" ? `Occupied · ${change.status}` : u.status, reason)
    }
  }
  if (change.use && change.use !== u.use) {
    if (!canMaster(actor.role, "edit", "unit")) return "Only housing planners can change the use"
    if (u.status === "Occupied" && change.use !== "Staff") return "Move the resident before changing the use"
    log(db, actor, "unit", u.id, um(u).code || u.unit, "use", u.use, change.use, reason)
    u.use = change.use
  }
  return ""
}
export function addInventory(db: HousingDb, actor: MasterActor, unitId: string, item: Omit<InventoryItem, "id" | "unitId">): string {
  if (!canMaster(actor.role, "edit", "unit")) return "Not permitted"
  if (!item.item.trim() || item.qty < 1) return "Item and quantity are required"
  const id = `inv-${Date.now()}`
  M(db).inventory.push({ ...item, id, unitId })
  log(db, actor, "unit", unitId, item.tag || item.item, "inventory added", undefined, `${item.qty} × ${item.item} (${item.condition})`)
  return ""
}
export function editInventory(db: HousingDb, actor: MasterActor, id: string, patch: Partial<InventoryItem>, reason: string): string {
  if (!canMaster(actor.role, "edit", "unit")) return "Not permitted"
  if (!reason.trim()) return "A reason is required"
  const it = M(db).inventory.find((x) => x.id === id)
  if (!it) return "Item not found"
  const [from, to] = diff(it as unknown as Patch, patch as Patch)
  Object.assign(it, patch)
  log(db, actor, "unit", it.unitId, it.tag || it.item, "inventory edited", from, to, reason)
  return ""
}
/* ───────────── Rooms & beds inside a unit (audited, reason required) ───────────── */
export type RoomInput = { name_en: string; name_ar: string; type: RoomType; shared: boolean; beds: number }
const bedroomsOf = (u: Unit & UnitMaster) => (u.roomList || []).filter((r) => r.active && r.type === "Bedroom").length
/** Adds a room (roomId empty) or edits one. Keeps the unit's bedroom count in step with its active bedrooms. */
export function saveRoom(db: HousingDb, actor: MasterActor, unitId: string, roomId: string, f: RoomInput, reason: string): string {
  if (!canMaster(actor.role, roomId ? "edit" : "create", "room")) return `${actor.role} can't change rooms`
  if (!reason.trim()) return "A reason is required for every change to master data"
  const u = db.units.find((x) => x.id === unitId) as (Unit & UnitMaster) | undefined
  if (!u) return "Unit not found"
  if (u.type === "Bed space") return "Bed-space rooms are changed through their flat"
  if (!f.name_en.trim()) return "The English room name is required"
  if (!(f.beds >= 0 && f.beds <= 8)) return "Beds must be between 0 and 8"
  const list = (u.roomList = u.roomList || [])
  const before = bedroomsOf(u)
  const clean = { name_en: f.name_en.trim(), name_ar: f.name_ar.trim(), type: f.type, shared: f.shared, beds: Math.round(f.beds) }
  const code = u.code || u.unit
  if (roomId) {
    const r = list.find((x) => x.id === roomId)
    if (!r) return "Room not found"
    const [from, to] = diff(r as unknown as Patch, clean as Patch)
    if (!to) return "Nothing changed"
    Object.assign(r, clean, { label: clean.name_en })
    log(db, actor, "room", unitId, `${code} · ${clean.name_en}`, "edited", from, to, reason)
  } else {
    let i = list.length + 1
    while (list.some((x) => x.id === `${unitId}-R${i}`)) i++
    list.push({ id: `${unitId}-R${i}`, label: clean.name_en, ...clean, active: true })
    log(db, actor, "room", unitId, `${code} · ${clean.name_en}`, "created", undefined, `${clean.name_en} · ${clean.type} · ${clean.beds} bed(s)`, reason)
  }
  syncBedrooms(db, actor, u, before, reason)
  return ""
}
export function setRoomActive(db: HousingDb, actor: MasterActor, unitId: string, roomId: string, active: boolean, reason: string): string {
  if (!canMaster(actor.role, "deactivate", "room")) return `${actor.role} can't deactivate rooms`
  if (!reason.trim()) return "A reason is required"
  const u = db.units.find((x) => x.id === unitId) as (Unit & UnitMaster) | undefined
  const r = u?.roomList?.find((x) => x.id === roomId)
  if (!u || !r) return "Room not found"
  if (r.active === active) return "Nothing changed"
  const before = bedroomsOf(u)
  if (!active && r.type === "Bedroom" && before <= 1 && u.status === "Occupied") return "This is the last bedroom of an occupied unit — move the resident first"
  r.active = active
  log(db, actor, "room", unitId, `${u.code || u.unit} · ${r.name_en || r.label}`, active ? "reactivated" : "deactivated", active ? "inactive" : "active", active ? "active" : "inactive", reason)
  syncBedrooms(db, actor, u, before, reason)
  return ""
}
function syncBedrooms(db: HousingDb, actor: MasterActor, u: Unit & UnitMaster, before: number, reason: string) {
  const after = bedroomsOf(u)
  if (after === before || !after || after === u.rooms) return
  log(db, actor, "unit", u.id, u.code || u.unit, "bedrooms", String(u.rooms), String(after), reason)
  u.rooms = after
}

/** Inventory for a unit: stored items, or the standard list for its type until someone records the real one. */
export function inventoryOf(db: HousingDb, u: Unit): InventoryItem[] {
  const saved = M(db).inventory.filter((x) => x.unitId === u.id)
  if (saved.length) return saved
  const std: [string, number][] = u.type === "Villa" ? [["Bed", 4], ["Wardrobe", 4], ["AC unit", 6], ["Fridge", 1], ["Cooker", 1], ["Washing machine", 1], ["Sofa set", 1]]
    : u.type === "Flat" ? [["Bed", Math.max(1, u.rooms)], ["Wardrobe", Math.max(1, u.rooms)], ["AC unit", u.rooms + 1], ["Fridge", 1], ["Cooker", 1], ["Washing machine", 1]]
    : u.type === "Office" ? [["Desk", 2], ["Chair", 4], ["AC unit", 1]]
    : [["Bed", 1], ["Wardrobe", 1], ["AC unit", 1], ["Mini fridge", 1]]
  return u.furnished || u.type === "Office" ? std.map(([item, qty], i) => ({ id: `std-${u.id}-${i}`, unitId: u.id, item, qty, condition: "Good" as const, tag: `${(um(u).code || u.id).replace(/[^A-Z0-9-]/gi, "")}-${String(i + 1).padStart(2, "0")}` })) : []
}

/* ───────────── Bulk import (Masterlist) ───────────── */
export type ImportRow = { row: number; building: string; floor: string; unit: string; type: string; bedrooms: number; bathrooms: number; area: number; maxOcc: number; furnished: boolean; use: string; beds: number }
export type ImportCheck = { row: ImportRow; error: string }
export function checkImport(db: HousingDb, rows: ImportRow[]): ImportCheck[] {
  const m = M(db)
  const seen = new Set<string>()
  return rows.map((r) => {
    const b = m.buildings.find((x) => x.code === r.building.trim())
    if (!b) return { row: r, error: `Parent building code ${r.building || "(blank)"} not found` }
    const f = m.floors.find((x) => x.buildingId === b.id && x.number === (/^g/i.test(r.floor) ? 0 : parseInt(r.floor)))
    if (!f) return { row: r, error: `Floor ${r.floor} not found in ${b.code}` }
    if (!r.unit) return { row: r, error: "Unit number is missing" }
    const code = `${f.code}-${r.unit}`
    if (codeTaken(db, code) || seen.has(code)) return { row: r, error: `Code ${code} already exists` }
    if (!masterUnitTypes.includes(r.type as MasterUnitType)) return { row: r, error: `Type "${r.type}" is not one of ${masterUnitTypes.join(", ")}` }
    seen.add(code)
    return { row: r, error: "" }
  })
}
export function runImport(db: HousingDb, actor: MasterActor, checks: ImportCheck[]): number {
  const m = M(db)
  let n = 0
  checks.filter((c) => !c.error).forEach(({ row: r }) => {
    const b = m.buildings.find((x) => x.code === r.building.trim())!
    const f = m.floors.find((x) => x.buildingId === b.id && x.number === (/^g/i.test(r.floor) ? 0 : parseInt(r.floor)))!
    if (!addUnit(db, actor, f.id, { label: String(r.unit), type: r.type as MasterUnitType, bedrooms: r.bedrooms || 1, bathrooms: r.bathrooms || 1, area: r.area || 0, maxOcc: r.maxOcc || 1, furnished: r.furnished, use: (r.use || "Staff") as Unit["use"], beds: r.beds })) n++
  })
  log(db, actor, "unit", "import", "Masterlist import", "bulk import", undefined, `${n} unit(s) imported, ${checks.filter((c) => c.error).length} rejected`, "Excel import")
  return n
}
export function bulkSet(db: HousingDb, actor: MasterActor, ids: string[], change: { status?: "Under maintenance" | "Blocked" | "Back in service"; use?: Unit["use"] }, reason: string): { ok: number; errors: string[] } {
  const errors: string[] = []
  let ok = 0
  ids.forEach((id) => { const e = setUnitState(db, actor, id, change, reason); if (e) errors.push(`${um(db.units.find((u) => u.id === id)!)?.code || id}: ${e}`); else ok++ })
  return { ok, errors }
}
