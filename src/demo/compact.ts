/**
 * Keeps the generated demo well inside the browser's localStorage quota (~5M characters in Chrome
 * and Safari), so the presenter's own clicks never hit a full store. Runs at the end of seedDemo.
 * Nothing visible is lost:
 * - Housekeeping register rows drop fields that equal the defaults operations-data load() puts back.
 * - Audit trails older than 10 days keep the last 2 entries per record (the newest timeline stays whole).
 * - Housing keeps its newest 300 audit lines and every unread notice plus the newest 150 read ones.
 */
import { item } from "../operations-data"

const AUDIT_FULL_DAYS = 10
const read = (k: string) => {
  try {
    return JSON.parse(localStorage.getItem(k) || "null")
  } catch {
    return null
  }
}
const write = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v))

/** Fields always kept: identity, time-based defaults and fields load() derives differently. */
const KEEP = new Set(["id", "title", "due", "sla", "createdAt", "category", "assignedStaff", "materials"])
function compactOps() {
  const db = read("kfmc-operations-v1")
  if (!db?.records) return
  const d = item("") as unknown as Record<string, unknown>
  const defaults = Object.fromEntries(Object.entries(d).filter(([k]) => !KEEP.has(k)).map(([k, v]) => [k, JSON.stringify(v)]))
  for (const module of Object.keys(db.records)) {
    db.records[module] = (db.records[module] as Record<string, unknown>[]).map((row) => {
      const out: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(row)) if (!(k in defaults) || JSON.stringify(v) !== defaults[k]) out[k] = v
      return out
    })
  }
  write("kfmc-operations-v1", db)
}

type AuditLike = { at: string; recordId?: string; ref?: string }
/** Newest first or oldest first, the result keeps the input order. */
function thinAudit<T extends AuditLike>(list: T[], now: number): T[] {
  const cutoff = now - AUDIT_FULL_DAYS * 86400e3
  const seen = new Map<string, number>()
  const order = list.map((a, i) => ({ a, i })).sort((x, y) => (y.a.at || "").localeCompare(x.a.at || ""))
  const keep = new Set<number>()
  for (const { a, i } of order) {
    if (new Date(a.at).getTime() >= cutoff) { keep.add(i); continue }
    const key = a.recordId || a.ref || ""
    const n = seen.get(key) || 0
    if (n < 2) { keep.add(i); seen.set(key, n + 1) }
  }
  return list.filter((_, i) => keep.has(i))
}
function compactEngine(now: number) {
  const db = read("kfmc-engine-v1")
  if (!db?.audit) return
  db.audit = thinAudit(db.audit, now)
  write("kfmc-engine-v1", db)
}
function compactHousing() {
  const db = read("kfmc-housing-v4")
  if (!db) return
  const newest = <T extends { at: string }>(xs: T[]) => [...xs].sort((a, b) => (b.at || "").localeCompare(a.at || ""))
  if (Array.isArray(db.audit)) db.audit = newest(db.audit).slice(0, 300)
  if (Array.isArray(db.notices)) {
    const sorted = newest(db.notices as { at: string; read?: boolean }[])
    const unread = sorted.filter((n) => !n.read)
    const read_ = sorted.filter((n) => n.read).slice(0, 150)
    db.notices = newest([...unread, ...read_])
  }
  write("kfmc-housing-v4", db)
}

export function compactDemo(now: number) {
  compactOps()
  compactEngine(now)
  compactHousing()
}
export function storageSize(): number {
  return Object.keys(localStorage).reduce((n, k) => n + k.length + (localStorage.getItem(k) || "").length, 0)
}
