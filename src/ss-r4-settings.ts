/**
 * Support Services settings with an effective date (build prompt, part 3): every change is a new
 * version with an effective-from date; the value in force on a date is the latest version with
 * effectiveFrom on or before it. Each change is written to the engine audit (who, when, old → new,
 * reason). Versions stay "Pending KFMC confirmation" until the Director marks them confirmed; a
 * pending version of a money setting (the VAT base) is never applied to an amount.
 */
import { audit, updateEngine, type Actor } from "./engine"
import { can } from "./permissions"
import { MONEY_SETTINGS, SETTINGS_KEY, setSSConfig, settingOn, settingVersions, ssBaseConfig, type SSConfig, type SettingKey, type SettingVersion } from "./ss-config"

const now = () => new Date().toISOString()
export const today = () => now().slice(0, 10)

export const SETTING_DEFS: Record<SettingKey, { label: string; kind: "number" | "vat"; min?: number }> = {
  vatBase: { label: "VAT base", kind: "vat" },
  ncDays: { label: "Red list: open non-conformities older than (days)", kind: "number", min: 1 },
  maintenanceThreshold: { label: "Maintenance cost needing the Director (SAR)", kind: "number", min: 0 },
  lowRiskAmount: { label: "Low-risk penalty waiver up to (SAR)", kind: "number", min: 0 },
  execWaiverThreshold: { label: "Waivers above this also need the Executive Director (SAR)", kind: "number", min: 0 },
}
export const VAT_LABEL: Record<string, string> = { "fines-before-vat": "Fines deducted before VAT (VAT on a − b)", "fines-after-vat": "Fines deducted after VAT (VAT on a)" }
export const showValue = (key: SettingKey, v: unknown) => (key === "vatBase" ? VAT_LABEL[String(v)] || String(v) : typeof v === "number" && key !== "ncDays" ? `SAR ${v.toLocaleString("en-US")}` : String(v))
export const isMoney = (key: SettingKey) => MONEY_SETTINGS.includes(key)

const save = (list: SettingVersion[]) => { localStorage.setItem(SETTINGS_KEY, JSON.stringify(list)); window.dispatchEvent(new Event("kfmc-ss")) }
const ref = (key: SettingKey) => `Setting · ${SETTING_DEFS[key].label}`

/** Versions of one setting, newest effective date first. */
export const historyOf = (key: SettingKey) => settingVersions().filter((v) => v.key === key).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || b.at.localeCompare(a.at))

export function addSettingVersion(key: SettingKey, raw: string, effectiveFrom: string, reason: string, actor: Actor): string {
  if (!can(actor.role, "edit", "ss.settings")) return "Only the Support Services Director changes these settings"
  if (!reason.trim()) return "A reason is required for every change to a setting"
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) return "Choose the effective-from date"
  const def = SETTING_DEFS[key]
  let value: string | number = raw
  if (def.kind === "number") {
    value = Number(raw)
    if (raw.trim() === "" || !Number.isFinite(value) || value < (def.min ?? 0)) return `Enter a number of at least ${def.min ?? 0}`
  } else if (!(raw in VAT_LABEL)) return "Choose a VAT base"
  const old = settingOn(key, effectiveFrom).value
  if (String(old) === String(value) && !settingVersions().some((v) => v.key === key && v.effectiveFrom === effectiveFrom)) return "Nothing changed — the value in force on that date is the same"
  const v: SettingVersion = { id: crypto.randomUUID(), key, value, effectiveFrom, status: "Pending", by: actor.person, role: actor.role, at: now(), reason: reason.trim() }
  save([...settingVersions(), v])
  updateEngine((e) => audit(e, actor, "operation", `setting:${key}`, ref(key), `New version effective ${effectiveFrom}`, { from: showValue(key, old), to: `${showValue(key, value)} · Pending KFMC confirmation`, comment: reason.trim() }))
  return ""
}
export function confirmSettingVersion(id: string, actor: Actor): string {
  if (!can(actor.role, "approve", "ss.settings")) return "Only the Support Services Director confirms settings"
  const list = settingVersions()
  const v = list.find((x) => x.id === id)
  if (!v) return "Not found"
  if (v.status === "Confirmed") return "Already confirmed"
  const before = settingOn(v.key, v.effectiveFrom).value
  save(list.map((x) => (x.id === id ? { ...x, status: "Confirmed", confirmed: { by: actor.person, role: actor.role, at: now() } } : x)))
  updateEngine((e) => audit(e, actor, "operation", `setting:${v.key}`, ref(v.key), `Version effective ${v.effectiveFrom} confirmed by KFMC`, { from: `Pending · in force ${showValue(v.key, before)}`, to: `Confirmed · ${showValue(v.key, v.value)}`, comment: v.reason }))
  return ""
}

/** The on/off switches are not effective-dated, but every change is still audited. */
type Switch = "demoMode" | "qualityOfficer" | "contractAdmin"
const SWITCH_LABEL: Record<Switch, string> = { demoMode: "DEMO_MODE", qualityOfficer: "Optional role: Quality / Infection Control Officer", contractAdmin: "Optional role: Contract Administrator" }
export function setSwitch(key: Switch, value: boolean, actor: Actor) {
  if (!can(actor.role, "edit", "ss.settings")) return
  const old = ssBaseConfig()[key]
  if (old === value) return
  updateEngine((e) => audit(e, actor, "operation", `setting:${key}`, `Setting · ${SWITCH_LABEL[key]}`, "Changed", { from: old ? "On" : "Off", to: value ? "On" : "Off" }))
  setSSConfig({ [key]: value } as Partial<SSConfig>)
}
