/**
 * One status → tone map for the whole app (UI redesign §5 "Status badge"). Every status string
 * from every department resolves to one of five tones; unknown strings fall back to `mute`.
 */
export type Tone = "ok" | "warn" | "bad" | "info" | "mute"

const OK = ["Approved", "Completed", "Complete", "Closed · verified", "Verified", "Within limit", "Ready", "Released", "Delivered", "Collected", "Done", "Acknowledged", "Occupied", "Available", "Active", "Confirmed", "Paid", "Valid", "Selected", "Chosen", "Cleared", "Pass", "Passed", "Fixed", "Submitted on time", "Accepted", "Cleaned", "Signed", "Live-In", "New arrival", "On time", "Present", "Synced", "Planned", "Filed", "Recorded", "Good"]
const WARN = ["Awaiting", "Awaiting verification", "Awaiting Verification", "Awaiting sign-off", "Pending", "Pending KFMC", "Pending KFMC confirmation", "Pending Verification", "Due soon", "Reserved", "Make-ready", "Vacant – pending check-out", "Returned", "Sent", "Default", "Diet default", "Waiting list", "Recommended", "Queued", "Expiring", "30 days", "14 days", "7 days", "Relocation", "Partially occupied", "Loading", "Late", "Fair", "Draft line", "Under correction", "Under Correction", "Unpaid"]
const BAD = ["Overdue", "Rejected", "Out of limit", "Critical", "Breached", "SLA breached", "Expired", "Reopened", "Not served", "Not collected", "Queried", "Blocked", "Under maintenance", "Out of Service", "Declined", "Rejected by resident", "Failed", "Fail", "Missing", "Exit", "Live-Out", "Cancelled by resident", "Poor", "Damaged", "Suspended", "Waived", "Cannot accommodate"]
const INFO = ["In progress", "In Progress", "Submitted", "Assigned", "Open", "New", "Dispatched", "Preparing", "To prepare", "Cooking", "Issued", "Started", "Scheduled", "Raised", "Cleaning in progress", "Under review", "In review", "Requested"]
const MUTE = ["Draft", "Closed", "Inactive", "Cancelled", "Not eligible", "Vacant", "Deactivated", "Archived", "Not started", "—", "Other use", "None", "Not sent"]

/** Housekeeping registers (shift plan, roster, stock ledger): same tones the task list already gives them. */
OK.push("Covered", "On duty", "Posted", "Balanced")
WARN.push("On break", "High load", "Overstaffed")
BAD.push("Understaffed")
INFO.push("Reported", "In Use", "Ordered")
MUTE.push("Off duty", "On leave", "Off shift", "Logged", "Paused")
/** Catering: patients, stock lots, tray line and trolleys, menu selections, formula feeds. */
OK.push("Admitted", "Received", "Checked")
WARN.push("Not distributed")
BAD.push("Quarantined")
INFO.push("Assembled", "Arrived", "Prepared", "Planning")
MUTE.push("Discharged", "Transferred", "Discarded", "Used", "Stopped")

const map = new Map<string, Tone>()
;([[OK, "ok"], [WARN, "warn"], [BAD, "bad"], [INFO, "info"], [MUTE, "mute"]] as [string[], Tone][]).forEach(([list, t]) => list.forEach((s) => map.set(s.toLowerCase(), t)))

export function toneOf(status: string | undefined | null, overdue = false): Tone {
  if (overdue) return "bad"
  if (!status) return "mute"
  const s = String(status).trim().toLowerCase()
  const hit = map.get(s)
  if (hit) return hit
  // Prefix and keyword rules for composed statuses ("Overdue by 2 working days", "Partially occupied (1/4)", "Waiting for …").
  if (/overdue|breach|expired|rejected|out of limit|critical|blocked|not served|failed/.test(s)) return "bad"
  if (/^closed|verified|approved|completed|delivered|ready|released/.test(s)) return "ok"
  if (/pending|awaiting|waiting|due |returned|partially|reserved|make-ready|expir/.test(s)) return "warn"
  if (/progress|assigned|submitted|open|dispatched|new/.test(s)) return "info"
  return "mute"
}

/** True when the StatusBadge map (or one of its keyword rules) knows this status; unknown strings would fall back to grey. */
export function knownStatus(status: string): boolean {
  const s = String(status).trim().toLowerCase()
  return map.has(s) || /overdue|breach|expired|rejected|out of limit|critical|blocked|not served|failed|^closed|verified|approved|completed|delivered|ready|released|pending|awaiting|waiting|due |returned|partially|reserved|make-ready|expir|progress|assigned|submitted|open|dispatched|new/.test(s)
}

/** SLA chip tone and text: info when there's time, warn inside the last hour, bad when overdue. */
export function slaOf(due: string | Date | undefined, done = false): { tone: Tone; text: string } | null {
  if (!due) return null
  const ms = new Date(due).getTime() - Date.now()
  if (done) return { tone: "ok", text: "Done" }
  const abs = Math.abs(ms)
  const d = Math.floor(abs / 86400e3), h = Math.floor((abs % 86400e3) / 3600e3)
  const span = abs < 3600e3 ? `${Math.max(1, Math.round(abs / 60e3))}m` : abs < 86400e3 ? `${Math.round(abs / 3600e3)}h` : h ? `${d}d ${h}h` : `${d}d`
  if (ms < 0) return { tone: "bad", text: `Overdue ${span}` }
  return { tone: ms < 3600e3 ? "warn" : "info", text: `Due in ${span}` }
}
