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
/** The stored switches and the values in force before any effective-dated version (the baseline). */
export function ssBaseConfig(): SSConfig {
  try {
    return { ...defaultSSConfig, ...JSON.parse(localStorage.getItem(KEY) || "{}") }
  } catch {
    return defaultSSConfig
  }
}
/** Settings in force today: the switches, plus each effective-dated value as of today. */
export function ssConfig(): SSConfig {
  const base = ssBaseConfig()
  const day = new Date().toISOString().slice(0, 10)
  const out = { ...base } as Record<string, unknown>
  SETTING_KEYS.forEach((k) => (out[k] = settingOn(k, day, base).value))
  return out as SSConfig
}

/* ───────────── Effective-dated settings ───────────── */
/** Settings that change with an effective date. Every change is a new version (written by ss-r4-settings, audited). */
export type SettingKey = "vatBase" | "ncDays" | "maintenanceThreshold" | "lowRiskAmount" | "execWaiverThreshold"
export const SETTING_KEYS: SettingKey[] = ["vatBase", "ncDays", "maintenanceThreshold", "lowRiskAmount", "execWaiverThreshold"]
/** Settings that change an amount paid: a version Pending KFMC confirmation is shown but never applied. */
export const MONEY_SETTINGS: SettingKey[] = ["vatBase"]
export type SettingVersion = { id: string; key: SettingKey; value: string | number; effectiveFrom: string; status: "Confirmed" | "Pending"; by: string; role: string; at: string; reason: string; confirmed?: { by: string; role: string; at: string } }
export const SETTINGS_KEY = "kfmc-ss-settings-v1"
export function settingVersions(): SettingVersion[] {
  try {
    const v = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "[]")
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}
/**
 * The value in force on a date: the latest version with effectiveFrom on or before it (for money
 * settings, the latest Confirmed one). Without a version, the baseline value applies.
 */
export function settingOn<K extends SettingKey>(key: K, date: string, base: SSConfig = ssBaseConfig()): { value: SSConfig[K]; version?: SettingVersion; pendingLater?: SettingVersion } {
  const all = settingVersions().filter((v) => v.key === key && v.effectiveFrom <= date).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.at.localeCompare(b.at))
  const usable = MONEY_SETTINGS.includes(key) ? all.filter((v) => v.status === "Confirmed") : all
  const version = usable[usable.length - 1]
  const latest = all[all.length - 1]
  return { value: (version ? version.value : base[key]) as SSConfig[K], version, pendingLater: latest && latest !== version ? latest : undefined }
}
export function setSSConfig(patch: Partial<SSConfig>, reload = true) {
  localStorage.setItem(KEY, JSON.stringify({ ...ssBaseConfig(), ...patch }))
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
