/**
 * Event log of the cross-department event bus. Kept separate from the handlers (events.ts) so the
 * catering data layer can log menu events without importing the handlers.
 */
import type { Actor } from "./engine"

export type EventType =
  | "patient.discharged" | "patient.iso_flagged" | "ward.pantry_issue" | "trays.uncollected" | "pest.sighted"
  | "housing.movement_completed" | "maintenance.requested" | "extract.submitted"
  | "signoff.overdue" | "nc.opened" | "nc.overdue" | "evacuation.breach" | "override.requested"
  | "menu.selected" | "menu.defaulted" | "menu.cutoff_reached" | "menu.selection_invalidated"
  | "step.overdue" | "formula.ordered" | "formula.delivered" | "patient.admitted" | "patient.transferred" | "stock.below_min" | "staff.cert_expiring" | "sensor.breach" | "waste.flagged"
export type Source = { type: string; id: string; ref: string }
export type BusEvent = { id: string; type: EventType; at: string; by: string; role: string; summary: string; source?: Source; effects: string[] }
const KEY = "kfmc-events-v1"
export const loadEvents = (): BusEvent[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]")
  } catch {
    return []
  }
}
export function record(ev: BusEvent) {
  localStorage.setItem(KEY, JSON.stringify([ev, ...loadEvents()].slice(0, 400)))
  window.dispatchEvent(new Event("kfmc-events"))
}
/** For events raised inside another transaction (form routing): log what already happened. */
export function logEvent(type: EventType, summary: string, actor: Actor, effects: string[], source?: Source) {
  record({ id: crypto.randomUUID(), type, at: new Date().toISOString(), by: actor.person, role: actor.role, summary, source, effects })
}

