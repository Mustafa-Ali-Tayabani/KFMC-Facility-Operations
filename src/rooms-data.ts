/**
 * Housekeeping area register and room readiness (package 5): every ward with its risk level,
 * shift pattern and checklist; patient rooms with their status; and the simulated discharge event
 * that cancels meals, creates terminal-cleaning (and, when IPC asks, UV) tasks, and holds the room
 * until the cleaning is verified and an authorized nurse confirms it ready.
 *
 * Discharge / admission are a "Simulate event" button — there is no HIS / ADT integration.
 * Risk levels, cleaning times and the UV rule are samples — Pending KFMC confirmation.
 */
import { useEffect, useState } from "react"
import { templateById, type FormRecord } from "./forms-data"
import { audit, ensureRequest, ensureTask, loadEngine, notify, setTaskStatus, taskDone, updateEngine, type Actor, type EngineDb, type TaskStatus } from "./engine"
import { BASE_WARDS, FACILITY, changeDiet, loadCatering, setTray, updateCatering, type Patient } from "./catering-data"

export const NURSE = "Charge Nurse"
export const IPC = "Infection Control Practitioner"
export const UV_TECH = "Disinfection Technician"
/** Roles that only use the room screens of the Housekeeping workspace. */
export const ROOM_ROLES = [NURSE, IPC]

export type Risk = "Critical" | "General" | "Public"
export type Area = { ward: string; hospital: string; floor: string; risk: Risk; pattern: "3-shift" | "2-shift"; frequency: string; checklist: string; terminal: string }
/** Area register (sample — risk scale and frequencies Pending KFMC). */
export const AREAS: Area[] = [
  { ward: "ICU", hospital: FACILITY, floor: "Floor 2", risk: "Critical", pattern: "3-shift", frequency: "Every shift", checklist: "HK-DC-01", terminal: "HK-TC-01" },
  { ward: "Ward 4A", hospital: FACILITY, floor: "Floor 4", risk: "General", pattern: "3-shift", frequency: "Every shift", checklist: "HK-DC-01", terminal: "HK-TC-02" },
  { ward: "Ward 4B", hospital: FACILITY, floor: "Floor 4", risk: "General", pattern: "2-shift", frequency: "Every shift", checklist: "HK-DC-01", terminal: "HK-TC-02" },
  { ward: "Ward 5A", hospital: FACILITY, floor: "Floor 5", risk: "General", pattern: "2-shift", frequency: "Every shift", checklist: "HK-DC-01", terminal: "HK-TC-02" },
  { ward: "OPD Lobby", hospital: FACILITY, floor: "Ground", risk: "Public", pattern: "2-shift", frequency: "Every 2 hours", checklist: "HK-DC-02", terminal: "—" },
  { ward: "Ward 3A", hospital: FACILITY, floor: "Floor 3", risk: "General", pattern: "3-shift", frequency: "Every shift", checklist: "HK-DC-01", terminal: "HK-TC-02" },
  { ward: "Ward 3B", hospital: FACILITY, floor: "Floor 3", risk: "General", pattern: "2-shift", frequency: "Every shift", checklist: "HK-DC-01", terminal: "HK-TC-02" },
  { ward: "Ward 5B", hospital: FACILITY, floor: "Floor 5", risk: "General", pattern: "2-shift", frequency: "Every shift", checklist: "HK-DC-01", terminal: "HK-TC-02" },
  { ward: "Ward 6A", hospital: FACILITY, floor: "Floor 6", risk: "General", pattern: "3-shift", frequency: "Every shift", checklist: "HK-DC-01", terminal: "HK-TC-02" },
  { ward: "Ward 6B", hospital: FACILITY, floor: "Floor 6", risk: "General", pattern: "2-shift", frequency: "Every shift", checklist: "HK-DC-01", terminal: "HK-TC-02" },
  { ward: "Emergency Waiting", hospital: FACILITY, floor: "Ground", risk: "Public", pattern: "3-shift", frequency: "Every 2 hours", checklist: "HK-DC-02", terminal: "—" },
  { ward: "Maternity Lobby", hospital: "Maternity Hospital", floor: "Ground", risk: "Public", pattern: "2-shift", frequency: "Every 2 hours", checklist: "HK-DC-02", terminal: "—" },
  { ward: "Children's Clinics", hospital: "Children's Hospital", floor: "Floor 1", risk: "Public", pattern: "2-shift", frequency: "Every 2 hours", checklist: "HK-DC-02", terminal: "—" },
  { ward: "Rehab Gym", hospital: "Rehabilitation Hospital", floor: "Ground", risk: "Public", pattern: "2-shift", frequency: "Every 2 hours", checklist: "HK-DC-02", terminal: "—" },
]
export const areaOf = (ward: string) => AREAS.find((a) => a.ward === ward)

export type RoomStatus = "Occupied" | "Discharged – cleaning pending" | "Cleaning in progress" | "Cleaned – awaiting verification" | "Verified – awaiting nurse" | "Ready"
export type Room = { id: string; ward: string; isolation: boolean; state: "Occupied" | "Turnover" | "Ready"; eventId?: string; readyAt?: string; readyBy?: string }
export type Discharge = {
  id: string
  ref: string
  room: string
  ward: string
  patientId?: string
  patientLabel: string
  mrn: string
  isolation: boolean
  at: string
  by: string
  uv?: { by: string; at: string; reason: string }
  readyAt?: string
  readyBy?: string
  cancelledTrays: number
}
export type RoomsDb = { rooms: Room[]; events: Discharge[]; seq: number }

const KEY = "kfmc-rooms-v1"
const EVENT = "kfmc-rooms"
function seed(): RoomsDb {
  const cat = loadCatering()
  const rooms: Room[] = cat.patients.map((p) => ({ id: p.room, ward: p.ward, isolation: p.isolation, state: p.status === "Admitted" ? "Occupied" : "Ready" }))
  BASE_WARDS.forEach((w) => {
    const prefix = w === "ICU" ? "ICU" : w.replace("Ward ", "")
    const id = `${prefix}-06`
    if (!rooms.some((r) => r.id === id)) rooms.push({ id, ward: w, isolation: false, state: "Ready" })
  })
  return { rooms, events: [], seq: 0 }
}
export function loadRooms(): RoomsDb {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || "null")
    if (d?.rooms) return d
  } catch {
    /* seed */
  }
  const d = seed()
  localStorage.setItem(KEY, JSON.stringify(d))
  return d
}
export function updateRooms(f: (d: RoomsDb) => RoomsDb): RoomsDb {
  const n = f(loadRooms())
  localStorage.setItem(KEY, JSON.stringify(n))
  window.dispatchEvent(new Event(EVENT))
  return n
}
export function useRooms(): RoomsDb {
  const [db, setDb] = useState(loadRooms)
  useEffect(() => {
    const sync = () => setDb(loadRooms())
    const st = (e: StorageEvent) => e.key === KEY && sync()
    window.addEventListener(EVENT, sync)
    window.addEventListener("storage", st)
    sync()
    return () => {
      window.removeEventListener(EVENT, sync)
      window.removeEventListener("storage", st)
    }
  }, [])
  return db
}

/* ───────────── Cleaning tasks and the readiness gate ───────────── */
export const cleaningTasks = (e: EngineDb, ev: Discharge) => e.tasks.filter((t) => t.correlation === ev.id && t.key.startsWith("discharge:") && t.dept === "housekeeping" && t.status !== "Cancelled")
/** A cleaning record counts as verified once the Supervisor has checked it (chain step 2). */
const verifiedRec = (r: FormRecord) => r.status === "Approved" || (r.status === "In review" && r.step >= 2)
export function roomStatus(room: Room, ev: Discharge | undefined, e: EngineDb): RoomStatus {
  if (room.state === "Occupied") return "Occupied"
  if (room.state === "Ready" || !ev) return "Ready"
  const tasks = cleaningTasks(e, ev)
  if (tasks.length && tasks.every((t) => t.status === "Verified")) return "Verified – awaiting nurse"
  if (tasks.length && tasks.every((t) => taskDone(t.status))) return "Cleaned – awaiting verification"
  if (tasks.some((t) => t.status === "In Progress" || t.status === "Completed" || t.status === "Verified")) return "Cleaning in progress"
  return "Discharged – cleaning pending"
}
/** Why the nurse can't confirm the room ready yet, or "". */
export function readyBlocker(room: Room, ev: Discharge | undefined, e: EngineDb): string {
  if (room.state !== "Turnover" || !ev) return ""
  const open = cleaningTasks(e, ev).filter((t) => t.status !== "Verified")
  return open.length ? `Waiting for verified cleaning: ${open.map((t) => `${t.ref} ${t.title.split(" · ")[0]} (${t.status})`).join(", ")}` : ""
}
/** Discharge cleaning tasks follow their checklist records: submitted → Completed, Supervisor-checked → Verified. */
export function syncRoomTasks(records: FormRecord[]) {
  const e = loadEngine()
  const rooms = loadRooms()
  const changes: [string, TaskStatus, string][] = []
  e.tasks.filter((t) => t.key.startsWith("discharge:") && t.formId && t.status !== "Cancelled").forEach((t) => {
    const ev = rooms.events.find((x) => x.id === t.correlation)
    if (!ev) return
    const roomKey = t.formId === "hk-uv-fumigation" ? null : "room"
    const rec = records
      .filter((r) => r.templateId === t.formId && r.status !== "Draft" && r.createdAt >= ev.at && (roomKey ? r.header.room === ev.room : r.header.location === ev.ward || (r.extraRows[0] || []).includes(ev.room)))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
    const draft = records.some((r) => r.templateId === t.formId && r.status === "Draft" && r.createdAt >= ev.at && (roomKey ? r.header.room === ev.room : true))
    const status: TaskStatus = rec ? (verifiedRec(rec) ? "Verified" : rec.status === "Returned" ? "In Progress" : "Completed") : draft ? "In Progress" : "Assigned"
    if (status !== t.status) changes.push([t.id, status, rec ? `${rec.ref} ${rec.status}` : ""])
  })
  // The discharged patient's tray task closes when no delivered tray is left in the room.
  const cat = loadCatering()
  e.tasks.filter((t) => t.key.endsWith(":tray") && t.key.startsWith("discharge:") && !taskDone(t.status)).forEach((t) => {
    const ev = rooms.events.find((x) => x.id === t.correlation)
    if (ev && !cat.trays.some((x) => x.patientId === ev.patientId && x.status === "Delivered")) changes.push([t.id, "Completed", "Tray collected"])
  })
  if (changes.length) updateEngine((db) => changes.reduce((d, [id, s, n]) => setTaskStatus(d, id, s, { role: "System", person: "System" }, n), db))
}

/* ───────────── Events ───────────── */
const hours = (h: number) => new Date(Date.now() + h * 3600000).toISOString()
/** Simulated discharge: Catering cancels meals and collects the tray; Housekeeping cleans; the room waits for verification. */
export function simulateDischarge(roomId: string, actor: Actor): string {
  const rooms = loadRooms()
  const room = rooms.rooms.find((r) => r.id === roomId)!
  const cat = loadCatering()
  const p = cat.patients.find((x) => x.room === roomId && x.status === "Admitted")
  if (!p) return "No admitted patient in this room"
  const area = areaOf(room.ward)!
  const n = rooms.seq + 1
  const ev: Discharge = { id: crypto.randomUUID(), ref: `DIS-${String(n).padStart(4, "0")}`, room: roomId, ward: room.ward, patientId: p.id, patientLabel: p.label, mrn: p.mrn, isolation: p.isolation, at: new Date().toISOString(), by: actor.person, cancelledTrays: 0 }
  // Catering: meals not yet dispatched are cancelled; a delivered tray still in the room is flagged for collection.
  let outstanding = 0
  updateCatering((db) => {
    let [out] = changeDiet(db, p.id, { status: "Discharged" }, actor)
    const left = out.trays.filter((t) => t.patientId === p.id && t.status === "Delivered")
    outstanding = left.length
    if (left.length) out = setTray(out, left.map((t) => t.id), "Delivered", actor, { flag: "Patient discharged — collect the tray" })
    return out
  })
  const cancelled = loadCatering().trays.filter((t) => t.patientId === p.id && t.status === "Cancelled").length
  ev.cancelledTrays = cancelled
  updateEngine((e) => {
    let db = audit(e, actor, "patient", p.id, ev.ref, "Discharge (simulated — no HIS integration)", { comment: `${p.label} · ${p.mrn} · room ${roomId} · ${cancelled} future meal${cancelled === 1 ? "" : "s"} cancelled` })
    const src = { kind: "event" as const, id: ev.id, ref: ev.ref, label: "Patient discharge (simulated)" }
    const terminalId = area.risk === "Critical" ? "hk-terminal-critical" : "hk-terminal-noncritical"
    const t = templateById(terminalId)!
    ;[, db] = ensureTask(db, {
      key: `discharge:${ev.id}:terminal`, title: `${t.code} terminal cleaning · ${roomId} · ${room.ward}`, dept: "housekeeping", location: `${room.ward} · ${roomId}`, source: src, correlation: ev.id,
      formId: terminalId, formHeader: { hospital: area.hospital, area: room.ward, room: roomId, isolationSign: p.isolation ? "Yes" : "No", reason: "Discharge" },
      role: "Team Leader", due: hours(area.risk === "Critical" ? 1 : 2), priority: area.risk === "Critical" ? "Urgent" : "High",
      note: `${area.risk} area → ${t.code}. Verified when the Supervisor checks the checklist.`,
    }, actor)
    if (outstanding) {
      ;[, db] = ensureTask(db, { key: `discharge:${ev.id}:tray`, title: `Collect the tray from ${roomId} · patient discharged`, dept: "food", location: `${room.ward} · ${roomId}`, source: src, correlation: ev.id, role: "Diet Technician", due: hours(1), priority: "High", note: `${outstanding} delivered tray${outstanding === 1 ? "" : "s"} still in the room` }, actor)
    }
    db = notify(db, "Supervisor", "task", `Discharge ${ev.ref}: ${roomId} (${room.ward}) needs ${t.code} terminal cleaning${p.isolation ? " · isolation room" : ""}`, { type: "task", id: db.tasks.find((x) => x.key === `discharge:${ev.id}:terminal`)!.id })
    if (p.isolation) db = notify(db, IPC, "task", `Isolation patient discharged from ${roomId} (${room.ward}) — decide whether UV disinfection is needed`, { type: "operation", id: ev.id })
    return db
  })
  updateRooms((d) => ({ ...d, seq: n, events: [ev, ...d.events], rooms: d.rooms.map((r) => (r.id === roomId ? { ...r, state: "Turnover", eventId: ev.id, isolation: p.isolation } : r)) }))
  return ""
}
/** IPC asks for UV disinfection of an isolation room: task for an authorized disinfection technician only. */
export function requestUv(eventId: string, reason: string, actor: Actor): string {
  if (actor.role !== IPC) return "Only Infection Control can request UV disinfection"
  const ev = loadRooms().events.find((x) => x.id === eventId)!
  if (!ev.isolation) return "UV is requested for isolation rooms only (rule Pending KFMC)"
  updateEngine((e) => {
    let [, db] = ensureTask(e, {
      key: `discharge:${ev.id}:uv`, title: `HK-UV-01 UV disinfection · ${ev.room} · ${ev.ward}`, dept: "housekeeping", location: `${ev.ward} · ${ev.room}`, source: { kind: "event", id: ev.id, ref: ev.ref, label: "UV requested by Infection Control" }, correlation: ev.id,
      formId: "hk-uv-fumigation", formHeader: { hospital: FACILITY, location: ev.ward }, role: UV_TECH, due: hours(2), priority: "High", note: `Requested by ${actor.person} (${actor.role}): ${reason}`,
    }, actor)
    db = audit(db, actor, "operation", ev.id, ev.ref, "UV disinfection requested", { comment: reason })
    return db
  })
  updateRooms((d) => ({ ...d, events: d.events.map((x) => (x.id === eventId ? { ...x, uv: { by: actor.person, at: new Date().toISOString(), reason } } : x)) }))
  return ""
}
export function confirmReady(roomId: string, actor: Actor): string {
  const d = loadRooms()
  const room = d.rooms.find((r) => r.id === roomId)!
  const ev = d.events.find((x) => x.id === room.eventId)
  if (actor.role !== NURSE) return "Room readiness is confirmed by the charge nurse / bed management"
  const block = readyBlocker(room, ev, loadEngine())
  if (block) return block
  const at = new Date().toISOString()
  updateRooms((x) => ({ ...x, rooms: x.rooms.map((r) => (r.id === roomId ? { ...r, state: "Ready", readyAt: at, readyBy: actor.person } : r)), events: x.events.map((e) => (e.id === ev?.id ? { ...e, readyAt: at, readyBy: actor.person } : e)) }))
  updateEngine((e) => audit(e, actor, "operation", ev?.id || roomId, ev?.ref || roomId, "Room confirmed ready", { to: "Ready", comment: roomId }))
  return ""
}
/** Simulated admission into a ready room: a new synthetic patient (normal diet until the dietitian orders one). */
export function simulateAdmission(roomId: string, actor: Actor): string {
  const room = loadRooms().rooms.find((r) => r.id === roomId)!
  if (room.state !== "Ready") return "The room is not ready"
  const n = Math.floor(Math.random() * 9000 + 1000)
  const patient: Patient = { id: crypto.randomUUID(), mrn: `SYN-${n}`, label: `Patient ${roomId}`, hospital: FACILITY, ward: room.ward, room: roomId, dietId: "normal", allergies: [], isolation: false, npo: false, status: "Admitted", history: [{ at: new Date().toISOString(), by: `${actor.person} (${actor.role})`, change: "Admitted (simulated)" }] }
  updateCatering((db) => ({ ...db, patients: [...db.patients.filter((p) => !(p.room === roomId && p.status === "Admitted")), patient] }))
  updateRooms((d) => ({ ...d, rooms: d.rooms.map((r) => (r.id === roomId ? { ...r, state: "Occupied", eventId: undefined, isolation: false } : r)) }))
  updateEngine((e) => audit(e, actor, "patient", patient.id, patient.label, "Admission (simulated — no HIS integration)", { comment: `${patient.mrn} · ${roomId}` }))
  return ""
}
export function reportDamage(eventId: string, text: string, actor: Actor) {
  const ev = loadRooms().events.find((x) => x.id === eventId)!
  updateEngine((e) => ensureRequest(e, { key: `discharge:${ev.id}:damage:${Date.now()}`, kind: "Work order", fromDept: "housekeeping", toDept: "support", source: { kind: "event", id: ev.id, ref: ev.ref, label: "Room turnover" }, correlation: ev.id, location: `${ev.ward} · ${ev.room}`, category: "Building maintenance", priority: "High", title: `Room damage · ${ev.room}: ${text}`, description: `Found during discharge cleaning (${ev.ref}).`, requesterRole: actor.role, requester: actor.person }, actor)[1])
}
