/**
 * One role × action matrix (build prompt, part 0 rule 5): view / create / edit / deactivate / approve
 * per resource. Screens and menus ask `can(role, action, resource)`; nothing is hard-coded per screen.
 */
export type Action = "view" | "create" | "edit" | "deactivate" | "approve"
const DIR = "Support Services Director"
const EXEC = "Executive Director of Operations"
const ACC = "Support Services Accountant"
const CA = "Contract Administrator"
const QO = "Quality / Infection Control Officer"
const CO = "Support Coordinator"
const TECH = "Support Technician"
const CONTRACTOR_ROLES = ["Contractor Accountant", "Zahran Contract Accountant", "Pest Control Contractor", "Maintenance Technician", "Contractor Project Manager"]
const SUPPORT = [DIR, EXEC, ACC, CA, QO, CO, TECH]
const ALL = "*"
type Rule = Partial<Record<Action, string[]>>
const MASTER: Rule = { view: [DIR, EXEC, ACC, CA, QO, CO], create: [CA, DIR], edit: [CA, DIR], deactivate: [CA, DIR], approve: [DIR, CA] }
export const MATRIX: Record<string, Rule> = {
  // Support Services master data (part 3.4)
  "ss.contractors": MASTER, "ss.contracts": MASTER, "ss.prices": MASTER, "ss.manpower": MASTER, "ss.penalties": MASTER, "ss.kpis": MASTER,
  "ss.slas": { ...MASTER, view: [...SUPPORT] }, "ss.docs": { ...MASTER, view: [DIR, EXEC, ACC, CA, QO, CO] }, "ss.catalogue": { ...MASTER, view: [...SUPPORT] }, "ss.teams": { ...MASTER, edit: [CA, DIR, CO], create: [CA, DIR, CO], view: [...SUPPORT] },
  // Operations
  "ss.desk": { view: [...SUPPORT, ...CONTRACTOR_ROLES], create: [ALL], edit: [CO, DIR], approve: [DIR] },
  "ss.desk.assign": { edit: [CO, DIR] },
  "ss.desk.work": { edit: [TECH, "Maintenance Technician", "Pest Control Contractor", CO] },
  "ss.findings": { view: [DIR, EXEC, QO, CO, CA, ...CONTRACTOR_ROLES], create: [QO, DIR, CO, CA], edit: [QO, DIR], approve: [QO, DIR] },
  "ss.escalations": { view: [DIR, EXEC, CO, QO] },
  // Finance
  "ss.extracts": { view: [DIR, EXEC, ACC, CA, "Zahran Contract Accountant", "Contractor Accountant"], approve: [DIR, EXEC, ACC] },
  "ss.penalties.lines": { view: [DIR, EXEC, ACC, CA], create: [ACC, DIR], approve: [DIR, EXEC] },
  "ss.waivers": { view: [DIR, EXEC, ACC], create: [ALL], approve: [DIR, EXEC] },
  "ss.certificates": { view: [DIR, EXEC, ACC] },
  // Adjustment lines on an extract: Accountant or Director, before final approval
  "ss.adjustments": { view: [DIR, EXEC, ACC, CA, "Zahran Contract Accountant", "Contractor Accountant"], create: [ACC, DIR], deactivate: [ACC, DIR] },
  // Admin
  // Effective-dated settings: the Director adds versions and marks them confirmed by KFMC
  "ss.settings": { view: [DIR, CA], edit: [DIR], approve: [DIR] },
  "ss.audit": { view: [DIR, EXEC, QO, CA] },
  "ss.reports": { view: [DIR, EXEC, ACC, CA, QO] },
  "ss.departments": { view: [DIR, EXEC, QO, CO] },
}
export function can(role: string, action: Action, resource: string): boolean {
  const r = MATRIX[resource]?.[action]
  return Boolean(r && (r.includes(ALL) || r.includes(role)))
}
/** Every role × resource × action, for the matrix screen. */
export const matrixRows = () => Object.entries(MATRIX).map(([resource, rule]) => ({ resource, rule }))
export const SUPPORT_ROLES = SUPPORT
