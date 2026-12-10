/**
 * Support Services configuration (review & build brief): demo shortcuts, the optional roles, the
 * finance choices KFMC still has to confirm, and the escalation thresholds.
 */
export type SSConfig = {
  /** Demo shortcuts: the role switcher and every "Switch to … & sign". Off in production. */
  demoMode: boolean
  qualityOfficer: boolean
  contractAdmin: boolean
  /** Fines deducted before VAT (VAT on the net) or after VAT (VAT on the gross). Pending KFMC Finance. */
  vatBase: "fines-before-vat" | "fines-after-vat"
  /** Open non-conformities older than this many days go on the Director's red list. */
  ncDays: number
  /** Maintenance / repair cost above which the Director must approve (SAR). */
  maintenanceThreshold: number
  /** Penalty waivers at or below this amount count as low risk (bulk approve). */
  lowRiskAmount: number
  /** Waivers above this amount also need the Executive Director (SAR). Pending KFMC confirmation. */
  execWaiverThreshold: number
}
const KEY = "kfmc-ss-config"
export const defaultSSConfig: SSConfig = { demoMode: true, qualityOfficer: true, contractAdmin: true, vatBase: "fines-before-vat", ncDays: 3, maintenanceThreshold: 20000, lowRiskAmount: 2000, execWaiverThreshold: 10000 }
export function ssConfig(): SSConfig {
  try {
    return { ...defaultSSConfig, ...JSON.parse(localStorage.getItem(KEY) || "{}") }
  } catch {
    return defaultSSConfig
  }
}
export function setSSConfig(patch: Partial<SSConfig>, reload = true) {
  localStorage.setItem(KEY, JSON.stringify({ ...ssConfig(), ...patch }))
  if (reload) window.location.reload()
}
export const demoMode = () => ssConfig().demoMode

export const SS_ACCOUNTANT = "Support Services Accountant"
export const SS_DIRECTOR = "Support Services Director"
export const EXEC_DIRECTOR = "Executive Director of Operations"
export const QUALITY_OFFICER = "Quality / Infection Control Officer"
export const CONTRACT_ADMIN = "Contract Administrator"
export const ZAHRAN_ACCOUNTANT = "Zahran Contract Accountant"
/** Department heads: who is asked for an explanation and who receives escalations. */
export const DEPT_HEAD: Record<string, string> = { food: "KFMC Head of F&N Section", housekeeping: "Housekeeping Section Head", housing: "Housing Admin. Chairperson", support: "Support Coordinator" }
