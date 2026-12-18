import UITabs, { useTabParam } from "./ui/Tabs"
/**
 * Monthly catering extract (المستخلص الشهري) for contract 16019447, modelled on the
 * client's 15-sheet workbook: daily meal counts per hospital, contract prices, utilities,
 * performance evaluation, maintenance & equipment fines, operational fines, attachments
 * index and the payment certificate with its six-step sign-off.
 */
import { foodConfig } from "./food-config"
import { docBlockerFor } from "./ss-master"
import { cateringScoresFromLive, periodBlocker, requestApproval, vatOf, vatBaseFor, lastDayOf } from "./ss-data"
import { appliedTotal } from "./ss-ops"
import { adjustmentTotal, adjustmentsFor } from "./ss-r4-adjust"
import { ExtractLinesPanel, useSupportTick } from "./ss-r4-views"
import { PrintButton, type PrintDoc } from "./HousingExtras"
import { loadForms } from "./forms-data"
import { emit } from "./events"
import { useEffect, useState, type ReactNode } from "react"
import Icon from "./Icon"
import { StatusBadge, Stepper, PendingBadge, TableWrap } from "./ui"
import { accountFor } from "./departments"
import { isAr, t as tr, tf } from "./i18n"
import { VERIFIER, monthKpis, verifiedDays } from "./certification"

export const mealCategories = [
  { key: "duty", label: "On-duty staff", ar: "مناوبين", prices: [12, 23, 27] },
  { key: "patients", label: "Regular patients", ar: "مرضى عادي", prices: [12, 26, 26] },
  { key: "water", label: "Water", ar: "مياه", prices: [3, 6.5, 6.5] },
  { key: "children", label: "Children", ar: "أطفال", prices: [6, 17, 13] },
  { key: "special", label: "Special diets", ar: "حميات خاصة", prices: [14, 28, 28] },
  { key: "companions", label: "Companions", ar: "مرافقين", prices: [10, 32, 27] },
]
export const extractHospitals = [
  { key: "main", label: "Main Hospital", ar: "المستشفى الرئيسي" },
  { key: "maternity", label: "Maternity Hospital", ar: "مستشفى الولادة" },
  { key: "children", label: "Children's Hospital", ar: "مستشفى الأطفال" },
  { key: "rehab", label: "Rehabilitation Hospital", ar: "مستشفى التأهيل" },
]
const meals = ["Breakfast", "Lunch", "Dinner"]
/** Performance fines table (جدول الغرامات الخاص بمستوى الأداء): 18 criteria with their maximum score. */
export const criteria: { en: string; ar: string; max: number }[] = [
  { en: "Contractor responds to the supervision section's instructions and coordinates with it", ar: "الاستجابة لتعليمات قسم الإشراف والتنسيق معه", max: 5 },
  { en: "Job descriptions and duty rosters are available", ar: "وصف وظيفي وجدول مناوبة", max: 5 },
  { en: "Staff carry ID cards and wear the official uniform", ar: "بطاقة التعريف والزي الرسمي", max: 5 },
  { en: "Hygiene rules followed (gloves, head cover, nails, hair…)", ar: "الالتزام بالشروط والقواعد الصحية", max: 8 },
  { en: "Staff not assigned to duties outside their job", ar: "عدم القيام بمهام غير المهام الوظيفية", max: 5 },
  { en: "Department policies and regulations followed", ar: "اتباع السياسات والأنظمة الخاصة بالقسم", max: 5 },
  { en: "No staff replaced without prior notice and KFMC approval", ar: "استبدال الأيدي العاملة دون إخطار مسبق", max: 5 },
  { en: "Complete staff files (health certificates, iqama copies…)", ar: "ملفات منسوبي المتعهد كاملة", max: 5 },
  { en: "No shortage of contractor tools and equipment", ar: "نقص في الأدوات والمعدات", max: 8 },
  { en: "No kitchen equipment out of order", ar: "معدات وأجهزة متوقفة عن العمل", max: 6 },
  { en: "Use of disinfectants and cleaning materials", ar: "استعمال المطهرات ومواد النظافة", max: 6 },
  { en: "Hygienic assets for cleaning and food transport to wards", ar: "الأصول الصحية لأعمال النظافة ونقل الغذاء", max: 5 },
  { en: "Food preparation methods to and from the patient (storage, preparation)", ar: "طرق إعداد الطعام شاملة التخزين والتحضير", max: 6 },
  { en: "Safe waste disposal", ar: "التخلص من النفايات بصورة آمنة", max: 6 },
  { en: "Meals served as chosen by the patient or companion", ar: "تقديم الوجبة حسب اختيار المريض", max: 5 },
  { en: "Meals served per the diet prescribed by the specialist", ar: "تقديم الوجبة حسب الحمية المحددة", max: 5 },
  { en: "Transport assets used to carry meals to wards", ar: "استخدام الأصول لنقل الوجبات إلى الأجنحة", max: 5 },
  { en: "Meal trays collected 45 minutes after serving", ar: "تجميع الصواني بعد 45 دقيقة من تقديمها", max: 5 },
]
export const kwhMeters = ["GH4 ERB-B3", "GH4 DB-B3", "GH4 DB-B7", "GH3 EDB-B5", "GH3 EDB-B6", "GH4 EPP-R2", "GH4 SMDB-L-KIT"]
const waterMeters = ["Cold water meter", "Hot water supply meter", "Hot water return meter"]
/** Form 12 — attachments index of the extract. */
export const attachmentsIndex = [
  "Expense statement", "Main hospital statement", "Maternity hospital statement", "Rehabilitation hospital statement", "Children's hospital statement",
  "Total meals statement (Form 19)", "Manpower evaluation statement", "Water bill statement", "Electricity bill statement", "Water & electricity invoice",
  "Penalties statement (Form 21)", "Payroll sheet", "Certificate letter (Mashhad)", "Tax certificate", "Commercial register", "Guarantee letter",
  "Chamber of commerce registration", "GOSI certificate",
]
/** Food v2 §2.8: prepare → submit → verify counts → certify → check → approve → (above the threshold) executive approval. */
export const extractChain = [
  { short: "Prepared", label: "Prepared by · Contractor accountant", ar: "محاسب المتعهد", roles: ["Contractor Accountant"] },
  { short: "Submitted", label: "Submitted by · Contractor Project Manager", ar: "مدير مشروع المتعهد", roles: ["Contractor Project Manager"] },
  { short: "Counts verified", label: "Counts verified · KFMC Food Safety Section", ar: "قسم سلامة الغذاء", roles: ["Food Safety Section"] },
  { short: "Certified", label: "Certified · KFMC Head of F&N Section (completion & payment certificate)", ar: "رئيس قسم التغذية", roles: ["KFMC Head of F&N Section"] },
  { short: "Checked", label: "Checked · Support Services accountant", ar: "محاسب إدارة الخدمات المساندة", roles: ["Support Services Accountant"] },
  { short: "SS Director approval", label: "Approved · Support Services Director", ar: "مدير إدارة الخدمات المساندة", roles: ["Support Services Director"] },
  { short: "Executive approval", label: "Approved · Executive Director of Operations (above the threshold)", ar: "المدير التنفيذي للتشغيل", roles: ["Executive Director of Operations"] },
]
/** Count verification (step 3): every verified served-meal day must be in the extract with the same counts (or an accepted dispute). */
export function countMismatch(e: Extract): string {
  const v = verifiedDays(e.month)
  const notPulled = v.filter((d) => !(e.pulled?.days || []).includes(d.day))
  if (notPulled.length) return `Counts not verified: ${notPulled.length} verified day(s) are not in the extract`
  const accepted = (e.disputes || []).filter((x) => x.decision?.result === "Accepted")
  const diff = v.flatMap((d) => VERIFIED_CATEGORIES.flatMap((c) => [0, 1, 2].filter((m) => !accepted.some((x) => x.day === d.day && x.category === c && x.meal === m) && (e.daily[VERIFIED_HOSPITAL]?.[c]?.[d.day - 1]?.[m] || 0) !== (d.counts[c]?.[m] || 0)).map((m) => `day ${d.day} ${c} ${["B", "L", "D"][m]}`)))
  return diff.length ? `Counts differ from the served-meal records: ${diff.slice(0, 4).join(", ")}${diff.length > 4 ? ` +${diff.length - 4}` : ""}` : ""
}
/** One extract signature, enforced here rather than in the button: right role, gates passed, executive step only above the threshold. */
export function signExtract(e: Extract, role: string, person: string, gate = ""): [Extract, string] {
  if (e.status === "Approved") return [e, "The extract is already approved"]
  const step = extractChain[e.step]
  if (!step?.roles.includes(role)) return [e, `Waiting for ${step?.label} — ${role} can't sign out of order`]
  if (gate) return [e, gate]
  if (e.step <= 1) {
    const p = periodBlocker(e.month) || (e.step === 0 ? docBlockerFor("catering") : "")
    if (p) return [e, p]
  }
  if (e.step === 2) {
    const m = countMismatch(e)
    if (m) return [e, m]
  }
  const amount = extractTotals(e).net
  const skipExec = e.step + 1 === extractChain.length - 1 && amount <= foodConfig().execThreshold
  const done = e.step + 1 >= extractChain.length || skipExec
  const next: Extract = { ...e, step: e.step + 1, status: done ? "Approved" : "In review", signatures: [...e.signatures, { step: e.step, label: step.label, name: person, at: new Date().toISOString(), action: "Signed" }] }
  if (e.step === 1) emit("extract.submitted", { month: e.month, amount, by: person }, { role, person }, { type: "extract", id: e.month, ref: `Extract ${e.month}` })
  return [next, ""]
}
const CONTRACTOR = ["Contractor Accountant", "Contractor Project Manager"]
const KFMC_FOOD = ["Food Safety Section"]
const PRICE_EDITORS = ["Food Safety Section", "Support Services Accountant", "Support Services Director"]

export type Penalty = { id: string; violation: string; description: string; deduction: number; fine: number; notes: string }
type Maintenance = { id: string; date: string; equipment: string; repair: string; parts: string; company: string; cost: number }
type EquipmentFine = { id: string; equipment: string; count: number; value: number; violation: string; duration: string; clause: string; amount: number }
export type Extract = {
  month: string
  status: "Draft" | "In review" | "Approved"
  step: number
  signatures: { step: number; label: string; name: string; at: string; action?: "Signed" | "Returned"; comment?: string }[]
  prices: Record<string, number[]>
  /** hospital → category → day (0–30) → [breakfast, lunch, dinner] */
  daily: Record<string, Record<string, number[][]>>
  water: { prev: number; curr: number }[]
  kwh: { prev: number; curr: number; factor: number }[]
  rates: { water: number; kwh: number }
  scores: (number | null)[]
  amountPerPoint: number
  maintenance: Maintenance[]
  equipmentFines: EquipmentFine[]
  penalties: Penalty[]
  otherDeductions: number
  attachments: Record<string, boolean>
  noHousingCertificate: boolean
  /** Package 7: verified daily counts pulled into the extract (days of month), with who pulled them. */
  pulled?: { at: string; by: string; days: number[] }
  /** Contractor disputes of a verified count; KFMC accepts or rejects. */
  disputes?: Dispute[]
  /** Where each performance score came from when the scorecard filled the table. */
  scoreBasis?: string[]
  /** Fines are shown but not deducted until KFMC confirms the formulas (brief: don't auto-penalize). */
  finesConfirmed?: { by: string; at: string }
}
export type Dispute = { id: string; day: number; category: string; meal: number; verified: number; claimed: number; reason: string; by: string; at: string; decision?: { result: "Accepted" | "Rejected"; by: string; at: string; comment: string } }
/** Categories that come from the patient tray records (Main Hospital). */
export const VERIFIED_CATEGORIES = ["patients", "children", "special"]
export const VERIFIED_HOSPITAL = "main"

const extractKey = "kfmc-food-extract-v2"
const daysIn = (month: string) => {
  const [y, m] = month.split("-").map(Number)
  return new Date(y, m, 0).getDate()
}
function seedExtract(month: string): Extract {
  let seed = month.split("-").reduce((a, b) => a + Number(b), 7)
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280), seed / 233280)
  const factor: Record<string, number> = { main: 1, maternity: 0.55, children: 0.45, rehab: 0.3 }
  const perDay: Record<string, number> = { duty: 160, patients: 240, water: 300, children: 60, special: 110, companions: 70 }
  const current = new Date().toISOString().slice(0, 7)
  const lastDay = month === current ? new Date().getDate() : month > current ? 0 : daysIn(month)
  const daily: Extract["daily"] = {}
  extractHospitals.forEach((h) => {
    daily[h.key] = {}
    mealCategories.forEach((c) => {
      daily[h.key][c.key] = Array.from({ length: 31 }, (_, d) =>
        d < lastDay ? [0.85, 1, 0.9].map((f) => Math.round(perDay[c.key] * factor[h.key] * f * (0.9 + rnd() * 0.2))) : [0, 0, 0],
      )
    })
  })
  return {
    month,
    status: "Draft",
    step: 0,
    signatures: [],
    prices: Object.fromEntries(mealCategories.map((c) => [c.key, [...c.prices]])),
    daily,
    water: [{ prev: 41870, curr: 43557 }, { prev: 18342, curr: 19949 }, { prev: 9120, curr: 9800 }],
    kwh: kwhMeters.map((_, i) => ({ prev: 120000 + i * 15000, curr: 120000 + i * 15000 + Math.round(2500 + rnd() * 3000), factor: 1 })),
    rates: { water: 6, kwh: 0.3 },
    scores: criteria.map((c, i) => (i === 8 ? 6 : i === 17 ? 4 : c.max)),
    amountPerPoint: 6270,
    maintenance: [
      { id: "m1", date: `${month}-06`, equipment: "Pot wash machine #01", repair: "Replaced wash pump seal", parts: "Pump seal kit", company: "Contractor maintenance team", cost: 850 },
      { id: "m2", date: `${month}-14`, equipment: "Hot & cold trolley #23", repair: "Thermostat replaced", parts: "Thermostat", company: "Contractor maintenance team", cost: 420 },
    ],
    equipmentFines: [{ id: "e1", equipment: "Wet vacuum (kitchen)", count: 1, value: 3500, violation: "Out of service, not replaced", duration: "6 days", clause: "Equipment availability clause", amount: 600 }],
    penalties: [
      { id: "p1", violation: "Late meal delivery", description: "Lunch trolley reached Ward 3-1 after 13:00 on 3 days (CCP-04 1-hour rule)", deduction: 0, fine: 1500, notes: "Tray & trolley tracking forms" },
      { id: "p2", violation: "Out-of-limit holding temperature", description: "Hot holding below 60 °C — corrective action recorded late", deduction: 0, fine: 1000, notes: "CCP-RF-03" },
    ],
    otherDeductions: 0,
    attachments: Object.fromEntries(attachmentsIndex.map((a, i) => [a, i < 11])),
    noHousingCertificate: false,
  }
}
export function loadExtract(month: string): Extract {
  try {
    const all = JSON.parse(localStorage.getItem(extractKey) || "{}")
    if (all[month]?.daily) return all[month]
  } catch {
    /* reseed */
  }
  return seedExtract(month)
}
function saveExtract(e: Extract) {
  let all: Record<string, Extract> = {}
  try {
    all = JSON.parse(localStorage.getItem(extractKey) || "{}")
  } catch {
    all = {}
  }
  localStorage.setItem(extractKey, JSON.stringify({ ...all, [e.month]: e }))
}

/* ───────────── Calculations ───────────── */
export const hospitalTotals = (e: Extract, h: string) =>
  Object.fromEntries(mealCategories.map((c) => [c.key, [0, 1, 2].map((m) => e.daily[h][c.key].reduce((a, day) => a + (day[m] || 0), 0))]))
export const categoryTotals = (e: Extract) =>
  Object.fromEntries(mealCategories.map((c) => [c.key, [0, 1, 2].map((m) => extractHospitals.reduce((a, h) => a + hospitalTotals(e, h.key)[c.key][m], 0))]))
export const waterConsumption = (e: Extract) => {
  const used = e.water.map((w) => Math.max(0, w.curr - w.prev))
  return Math.max(0, used[0] + used[1] - used[2])
}
export const kwhConsumption = (e: Extract) => e.kwh.reduce((a, k) => a + Math.max(0, k.curr - k.prev) * (k.factor || 1), 0)
export const criterionFine = (e: Extract, i: number) => {
  const score = e.scores[i]
  if (score === null || score === undefined) return { amount: criteria[i].max * e.amountPerPoint, performance: null as number | null, deduction: 0, fine: 0 }
  const amount = criteria[i].max * e.amountPerPoint
  const performance = Math.min(1, Math.max(0, score / criteria[i].max))
  return { amount, performance, deduction: 1 - performance, fine: amount * (1 - performance) }
}
export const extractTotals = (e: Extract) => {
  const totals = categoryTotals(e)
  let meals = 0
  let cost = 0
  mealCategories.forEach((c) => totals[c.key].forEach((n, i) => ((meals += n), (cost += n * (e.prices[c.key]?.[i] || 0)))))
  const utilities = waterConsumption(e) * e.rates.water + kwhConsumption(e) * e.rates.kwh
  const performance = criteria.reduce((a, _, i) => a + criterionFine(e, i).fine, 0)
  const equipment = e.equipmentFines.reduce((a, f) => a + f.amount, 0)
  const operational = e.penalties.reduce((a, p) => a + p.deduction + p.fine, 0)
  const staff = 0
  const other = e.otherDeductions || 0
  // Fine formulas are not confirmed by KFMC: they are shown, but deducted only once confirmed.
  const pendingFines = performance + equipment + operational
  const applied = e.finesConfirmed ? pendingFines : 0
  // Confirmed penalty lines (Penalties & Waivers) are deducted like on the housekeeping extract.
  const penaltyLines = appliedTotal("catering", e.month)
  // Adjustment lines (Accountant / Director, with a reason) change the amount before VAT.
  const adjustments = adjustmentTotal("catering", e.month)
  const fines = utilities + applied + staff + other + penaltyLines
  const due = cost + adjustments - fines
  // Finance check: VAT base is configurable (fines before or after VAT) — Pending KFMC Finance; the version in force for the month.
  const vat = vatOf(cost + adjustments, fines, e.month).vat
  // Meals backed by verified daily records (pulled days, patient categories, Main Hospital).
  let verifiedMeals = 0
  let verifiedCost = 0
  ;(e.pulled?.days || []).forEach((d) => VERIFIED_CATEGORIES.forEach((c) => [0, 1, 2].forEach((m) => {
    const n = e.daily[VERIFIED_HOSPITAL]?.[c]?.[d - 1]?.[m] || 0
    verifiedMeals += n
    verifiedCost += n * (e.prices[c]?.[m] || 0)
  })))
  return { meals, cost, utilities, performance, equipment, operational, staff, other, penaltyLines, adjustments, fines, due, vat, net: vatOf(cost + adjustments, fines, e.month).net, pendingFines, applied, verifiedMeals, verifiedCost, unverifiedMeals: meals - verifiedMeals, unverifiedCost: cost - verifiedCost }
}
const sar = (n: number) => `SAR ${n.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const int = (n: number) => n.toLocaleString("en")

/* ───────────── UI ───────────── */
type Tab = "certificate" | "meals" | "reconcile" | "kpis" | "prices" | "utilities" | "performance" | "maintenance" | "fines" | "attachments"
function Num({ value, onChange, disabled, wide }: { value: number; onChange: (n: number) => void; disabled?: boolean; wide?: boolean }) {
  if (disabled) return <>{int(value)}</>
  return <input className={`ex-num ${wide ? "wide" : ""}`} type="number" step="any" value={value} onChange={(ev) => onChange(Number(ev.target.value) || 0)} />
}
function Panel({ title, ar, children, note }: { title: string; ar?: string; note?: string; children: ReactNode }) {
  return (
    <article className="ops-panel hs-flush">
      <h2 className="fn-h">{isAr() ? ar || tr(title) : title}</h2>
      {note && <p className="ops-muted ex-note">{note}</p>}
      {children}
    </article>
  )
}

export function MonthlyExtract({ role, person, onToast, onSwitchRole }: { role: string; person: string; onToast?: (m: string) => void; onSwitchRole?: (role: string) => void }) {
  // Opens on this month, or on the month a guide scenario prepared (kfmc-extract-month).
  const [month, setMonth] = useState(() => localStorage.getItem("kfmc-extract-month") || new Date().toISOString().slice(0, 7))
  const [e, setE] = useState<Extract>(() => loadExtract(month))
  // Penalty and adjustment lines live outside the extract record: re-render when they change.
  useSupportTick()
  const [tab, setTab] = useTabParam<Tab>(["certificate", "meals", "reconcile", "kpis", "prices", "utilities", "performance", "maintenance", "fines", "attachments"], "certificate")
  const [hospital, setHospital] = useState(extractHospitals[0].key)
  const [comment, setComment] = useState("")
  useEffect(() => setE(loadExtract(month)), [month])
  const draft = e.status === "Draft"
  const can = (roles: string[]) => draft && roles.includes(role)
  const t = extractTotals(e)
  const days = daysIn(month)
  const update = (next: Extract, msg?: string) => {
    setE(next)
    saveExtract(next)
    if (msg) onToast?.(msg)
  }
  const vdays = verifiedDays(month)
  const openDisputes = (e.disputes || []).filter((x) => !x.decision)
  const notPulled = vdays.filter((v) => !(e.pulled?.days || []).includes(v.day))
  const gate = e.step === 0 && notPulled.length ? `Pull the verified counts first (${notPulled.length} verified day${notPulled.length === 1 ? "" : "s"} not pulled)` : e.step === 2 && openDisputes.length ? `${openDisputes.length} disputed count${openDisputes.length === 1 ? "" : "s"} must be decided first` : ""
  const canSign = e.status !== "Approved" && extractChain[e.step]?.roles.includes(role)
  function pull() {
    const daily = structuredClone(e.daily)
    vdays.forEach((v) => VERIFIED_CATEGORIES.forEach((c) => (daily[VERIFIED_HOSPITAL][c][v.day - 1] = [...(v.counts[c] || [0, 0, 0])])))
    // Accepted disputes keep the claimed count.
    ;(e.disputes || []).filter((x) => x.decision?.result === "Accepted").forEach((x) => (daily[VERIFIED_HOSPITAL][x.category][x.day - 1][x.meal] = x.claimed))
    // Food v2 §2.2: on-duty staff meals come from the approved cafeteria count records (F&N-OSM), not typed.
    const duty = loadForms().records.filter((r) => r.templateId === "staff-meals" && r.status === "Approved" && (r.header.date || "").startsWith(month))
    duty.forEach((r) => {
      const d = Number(r.header.date.slice(8, 10)) - 1
      const m = { Breakfast: 0, Lunch: 1, Dinner: 2 }[r.header.meal as "Lunch"] ?? 1
      const total = Object.entries(r.values).filter(([k]) => k.endsWith(":count")).reduce((n, [, v]) => n + (Number(v) || 0), 0)
      if (daily[VERIFIED_HOSPITAL].duty?.[d]) daily[VERIFIED_HOSPITAL].duty[d][m] = total
    })
    // Contractor scorecard fills the performance-evaluation table from live data (criteria without data keep the full score).
    const live = cateringScoresFromLive(month, criteria.map((c) => c.max))
    update({ ...e, daily, scores: live.scores, scoreBasis: live.basis, pulled: { at: new Date().toISOString(), by: person, days: vdays.map((v) => v.day) } }, `${vdays.length} verified day${vdays.length === 1 ? "" : "s"} pulled into the extract`)
  }
  const sign = () => {
    const step = extractChain[e.step]
    const [next, err] = signExtract(e, role, person, gate)
    if (err) return onToast?.(err)
    update(next, next.status === "Approved" ? `Extract ${month} approved${next.step < extractChain.length ? ` · below the SAR ${foodConfig().execThreshold.toLocaleString()} threshold, no executive approval needed` : ""}` : `Extract ${month} signed · ${step.label}`)
    setComment("")
  }
  const sendBack = () => {
    update({ ...e, step: 0, status: "Draft", signatures: [...e.signatures, { step: e.step, label: extractChain[e.step].label, name: person, at: new Date().toISOString(), action: "Returned", comment }] }, `Extract ${month} returned to the contractor`)
    setComment("")
  }
  const signed = (i: number) => {
    const lastReturn = e.signatures.map((x) => x.action).lastIndexOf("Returned")
    return e.signatures.find((x, idx) => x.step === i && x.action !== "Returned" && idx > lastReturn)
  }

  const tabs: [Tab, string][] = [
    ["certificate", "Payment certificate"],
    ["meals", "Meal counts"],
    ["reconcile", "Reconciliation"],
    ["kpis", "KPIs & SLAs"],
    ["prices", "Contract prices"],
    ["utilities", "Water & electricity"],
    ["performance", "Performance evaluation"],
    ["maintenance", "Maintenance & equipment"],
    ["fines", "Operational fines"],
    ["attachments", "Attachments"],
  ]
  const lastReturn = [...e.signatures].reverse().find((x) => x.action === "Returned")

  return (
    <div className="fn-extract">
      <div className="forms-toolbar">
        <input type="month" value={month} onChange={(ev) => setMonth(ev.target.value)} aria-label="Month" />
        <StatusBadge status={e.status} />
        <span className="ops-muted">{isAr() ? "عقد الإعاشة المطهية · شركة دار المعدات الطبية والعلمية · عقد 16019447" : "Cooked catering contract · Dar Al-Moadat Medical & Scientific Co. · Contract 16019447"}</span>
      </div>
      {e.status === "Approved" && <div className="fx-rev-banner ok"><Icon name="shield" size={15} /> Certified and locked · {e.signatures[e.signatures.length - 1]?.name} · {new Date(e.signatures[e.signatures.length - 1]?.at || Date.now()).toLocaleDateString("en-GB")} — figures can no longer be changed.</div>}
      {draft && lastReturn && <div className="forms-returned"><Icon name="alert" size={15} /> Returned by {lastReturn.name} ({lastReturn.label}): {lastReturn.comment || "no comment"}</div>}
      <Stepper steps={extractChain.map((s, i) => ({ label: isAr() ? s.ar : s.short, title: s.label, who: signed(i)?.name, state: signed(i) ? "done" : e.step === i && e.status !== "Approved" ? (lastReturn && draft && i === 0 ? "returned" : "current") : "waiting" }))} />
      <div className="ops-metrics">
        {[["Meal cost (a)", sar(t.cost), `${int(t.meals)} meals · 4 hospitals`], ["Deductions (b)", sar(t.fines), "Utilities, fines and deductions"], ["Due to contractor", sar(t.due), t.adjustments ? "a + adjustments − b" : "a − b"], ["Net payable", sar(t.net), `incl. 15% VAT ${sar(t.vat)}`]].map(([l, v, n]) => (
          <div key={l} className="ops-panel fn-metric"><small>{l}</small><strong>{v}</strong><b>{n}</b></div>
        ))}
      </div>
      <UITabs value={tab} onChange={setTab} items={tabs.map(([k, l]) => [k, l] as [typeof k, string])} />

      {tab === "certificate" && (
        <>
          <Panel title="Monthly completion & payment certificate" ar="شهادة الإنجاز والاستحقاق الشهري">
            <TableWrap><table className="hs-table compact ex-cert">
              <tbody>
                <tr className="fn-total"><td>{tr("a")}</td><td>Cost of meals supplied (attached statement)</td><td>{sar(t.cost)}</td></tr>
                <tr><td>{tr("b")}</td><td><strong>{tr("Deductions, withholdings and fines")}</strong></td><td /></tr>
                {[
                  ["Water & electricity consumption (attached record)", t.utilities],
                  ["Staff fines & deductions (attendance sheet)", t.staff],
                  ["Service staff performance fine", t.performance, true],
                  ["Equipment & tools fines and deductions", t.equipment, true],
                  ["Operational fines and deductions", t.operational, true],
                  ["Other fines or deductions", t.other],
                ].map(([l, v, formula]) => <tr key={String(l)} className={formula && !e.finesConfirmed ? "ex-pending" : ""}><td /><td>{l}{l === "Staff fines & deductions (attendance sheet)" && <> <PendingBadge what="Scope" /></>}{formula && !e.finesConfirmed && <small>Formula <PendingBadge /> — shown, not deducted</small>}</td><td>{formula && !e.finesConfirmed ? <s>{sar(Number(v))}</s> : sar(Number(v))}</td></tr>)}
                <tr className={t.penaltyLines ? "" : "ss-r4-zero"}><td /><td>{tr("Confirmed penalty lines (Penalties & Waivers)")}</td><td>{sar(t.penaltyLines)}</td></tr>
                <tr className="fn-total"><td /><td>Total deductions (b)</td><td>{sar(t.fines)}</td></tr>
                {t.adjustments !== 0 && <tr><td /><td>{tr("Adjustment lines (+ / −)")}</td><td>{t.adjustments > 0 ? "+" : "−"}{sar(Math.abs(t.adjustments))}</td></tr>}
                <tr><td /><td>{t.adjustments !== 0 ? tr("Due to contractor after deductions and adjustments (a + adjustments − b)") : "Due to contractor after deductions (a − b)"}</td><td>{sar(t.due)}</td></tr>
                <tr><td /><td>{tr("VAT 15%")}</td><td>{sar(t.vat)}</td></tr>
                <tr className="fn-total"><td /><td>{tr("Net payable after VAT")}</td><td>{sar(t.net)}</td></tr>
                <tr><td /><td><strong>Reconciliation</strong> · meals backed by verified daily records</td><td>{int(t.verifiedMeals)} · {sar(t.verifiedCost)}</td></tr>
                <tr><td /><td>Meals on the contractor's statement without a verified record (listed separately)</td><td>{int(t.unverifiedMeals)} · {sar(t.unverifiedCost)}</td></tr>
              </tbody>
            </table></TableWrap>
            {draft && PRICE_EDITORS.includes(role) && (
              <label className="hs-check ex-inline"><input type="checkbox" checked={Boolean(e.finesConfirmed)} onChange={(ev) => update({ ...e, finesConfirmed: ev.target.checked ? { by: person, at: new Date().toISOString() } : undefined }, ev.target.checked ? "Fines applied — KFMC confirmed the formulas" : "Fines shown, not deducted")} /> KFMC has confirmed the fine formulas — deduct the performance, equipment and operational fines</label>
            )}
            {can(PRICE_EDITORS) && (
              <label className="hs-field ex-inline">Other fines or deductions (SAR)<input type="number" value={e.otherDeductions} onChange={(ev) => update({ ...e, otherDeductions: Number(ev.target.value) || 0 })} /></label>
            )}
          </Panel>
          <ExtractLinesPanel contractId="catering" month={month} role={role} person={person} approved={e.status === "Approved"} onToast={onToast} />
          <article className="ops-panel">
            <h2>{tr("Sign-off")}</h2>
            <p className="ops-muted">Signed on the payment certificate and the maintenance sheet. Every step after the contractor accountant reviews; any signer can return the extract to the contractor with a comment.</p>
            <ol className="forms-chain horizontal">
              {extractChain.map((s, i) => {
                const sig = signed(i)
                return (
                  <li key={s.label} className={sig ? "done" : e.step === i && e.status !== "Approved" ? "current" : ""}>
                    <span>{sig ? <Icon name="check" size={13} /> : i + 1}</span>
                    <div><strong>{isAr() ? s.ar : s.label}</strong>{sig && <em>{sig.name}</em>}</div>
                  </li>
                )
              })}
            </ol>
            {canSign ? (
              <div className="forms-editor-foot forms-sign">
                {e.step > 0 && <input placeholder={tr("Comment (required to return)")} value={comment} onChange={(ev) => setComment(ev.target.value)} />}
                {e.step > 0 && <button disabled={!comment.trim()} onClick={sendBack}>{tr("Return to contractor")}</button>}
                {gate && <small className="eng-flag">{gate}</small>}
                <button className="ops-primary" disabled={Boolean(gate)} title={gate} onClick={sign}><Icon name="check" size={15} /> Sign as {extractChain[e.step].label}</button>
              </div>
            ) : e.status !== "Approved" ? (
              <div className="hs-waiting">
                <p className="ops-muted">Waiting for {extractChain[e.step].label}.</p>
                {onSwitchRole && accountFor(extractChain[e.step].roles[0]) && (
                  <button className="forms-switch" onClick={() => { window.history.replaceState(null, "", "#Extract"); onSwitchRole(extractChain[e.step].roles[0]) }}>
                    Switch to {extractChain[e.step].roles[0]} &amp; sign <Icon name="arrow" size={13} />
                  </button>
                )}
              </div>
            ) : null}
          </article>
          <article className="ops-panel">
            <div className="hx-report-head">
              <div><span className="eyebrow">{tr("Finance")}</span><h2>{tr("Payment certificate for Finance")}</h2></div>
              <PrintButton doc={certificateDoc(e)} label={e.status === "Approved" ? tr("Print / PDF payment certificate") : tr("Print draft certificate")} />
            </div>
            <p className="ops-muted">{tr("VAT base")}: {vatBaseFor(month) === "fines-before-vat" ? tr("fines deducted before VAT (VAT on a − b)") : tr("fines deducted after VAT (VAT on a)")} · <PendingBadge /> · {tr("Period")} {month}-01 → {lastDayOf(month)}</p>
            <MonthCompare e={e} />
          </article>
        </>
      )}

      {tab === "meals" && (
        <>
          <Panel title="Daily meal counts" ar="بيان أعداد الوجبات" note={can(CONTRACTOR) ? "The contractor enters each day's counts while the extract is a draft. Totals and cost update automatically." : "Read-only — the contractor enters counts while the extract is a draft."}>
            <div className="forms-filter ex-hosp">
              {extractHospitals.map((h) => <button key={h.key} className={hospital === h.key ? "active" : ""} onClick={() => setHospital(h.key)}>{h.label}</button>)}
            </div>
            <div className="forms-table-wrap">
              <TableWrap><table className="hs-table compact fn-grid ex-daily">
                <thead>
                  <tr><th rowSpan={2}>{tr("Day")}</th>{mealCategories.map((c) => <th key={c.key} colSpan={3}>{isAr() ? c.ar : c.label}</th>)}</tr>
                  <tr>{mealCategories.flatMap((c) => meals.map((m) => <th key={c.key + m}>{m[0]}</th>))}</tr>
                </thead>
                <tbody>
                  {Array.from({ length: days }, (_, d) => (
                    <tr key={d}>
                      <td>{d + 1}</td>
                      {mealCategories.flatMap((c) =>
                        [0, 1, 2].map((m) => (
                          <td key={c.key + m}>
                            <Num value={e.daily[hospital][c.key][d][m]} disabled={!can(CONTRACTOR) || (hospital === VERIFIED_HOSPITAL && VERIFIED_CATEGORIES.includes(c.key) && (e.pulled?.days || []).includes(d + 1))} onChange={(n) => {
                              const daily = structuredClone(e.daily)
                              daily[hospital][c.key][d][m] = n
                              update({ ...e, daily })
                            }} />
                          </td>
                        )),
                      )}
                    </tr>
                  ))}
                  <tr className="fn-total">
                    <td>{tr("Total")}</td>
                    {mealCategories.flatMap((c) => [0, 1, 2].map((m) => <td key={c.key + m}>{int(hospitalTotals(e, hospital)[c.key][m])}</td>))}
                  </tr>
                </tbody>
              </table></TableWrap>
            </div>
          </Panel>
          <Panel title="All hospitals · Form 19" ar="بيان إجمالي الوجبات">
            <div className="forms-table-wrap">
              <TableWrap><table className="hs-table compact fn-grid">
                <thead>
                  <tr><th rowSpan={2}>{tr("Site")}</th>{mealCategories.map((c) => <th key={c.key} colSpan={3}>{c.label}</th>)}</tr>
                  <tr>{mealCategories.flatMap((c) => meals.map((m) => <th key={c.key + m}>{m[0]}</th>))}</tr>
                </thead>
                <tbody>
                  {extractHospitals.map((h) => (
                    <tr key={h.key}><td><strong>{h.label}</strong></td>{mealCategories.flatMap((c) => [0, 1, 2].map((m) => <td key={c.key + m}>{int(hospitalTotals(e, h.key)[c.key][m])}</td>))}</tr>
                  ))}
                  <tr className="fn-total"><td>{tr("Total meals")}</td>{mealCategories.flatMap((c) => [0, 1, 2].map((m) => <td key={c.key + m}>{int(categoryTotals(e)[c.key][m])}</td>))}</tr>
                  <tr><td>{tr("Meal price")}</td>{mealCategories.flatMap((c) => [0, 1, 2].map((m) => <td key={c.key + m}>{e.prices[c.key][m]}</td>))}</tr>
                  <tr className="fn-total"><td>{tr("Cost")}</td>{mealCategories.flatMap((c) => [0, 1, 2].map((m) => <td key={c.key + m}>{int(Math.round(categoryTotals(e)[c.key][m] * e.prices[c.key][m]))}</td>))}</tr>
                </tbody>
              </table></TableWrap>
            </div>
          </Panel>
        </>
      )}

      {tab === "reconcile" && (
        <Reconcile e={e} role={role} person={person} draft={draft} vdays={vdays} notPulled={notPulled.length} onPull={pull} update={update} />
      )}
      {tab === "kpis" && (
        <Panel title="Contract KPIs & SLAs" ar="مؤشرات الأداء" note="Calculated from the month's records for the contract review. KPI definitions and targets: Pending KFMC confirmation.">
          <div className="forms-table-wrap"><table className="hs-table compact">
            <thead><tr><th>KPI</th><th>Value</th><th>Basis</th><th>Target</th></tr></thead>
            <tbody>{monthKpis(month).map((k) => <tr key={k.kpi}><td><strong>{k.kpi}</strong></td><td><b>{k.value}</b></td><td>{k.detail}</td><td><PendingBadge /></td></tr>)}</tbody>
          </table></div>
        </Panel>
      )}
      {tab === "prices" && (
        <Panel title="Contract meal prices" ar="أسعار الوجبات" note="From the client's extract workbook. The currency is not labelled in the file; SAR is assumed. Editable by the Food Safety Section and Support Services while the extract is a draft.">
          <div className="forms-table-wrap"><table className="hs-table compact ex-prices">
            <thead><tr><th>{tr("Category")}</th>{meals.map((m) => <th key={m}>{m}</th>)}</tr></thead>
            <tbody>
              {mealCategories.map((c) => (
                <tr key={c.key}>
                  <td><strong>{isAr() ? c.ar : c.label}</strong></td>
                  {[0, 1, 2].map((m) => (
                    <td key={m}><Num value={e.prices[c.key][m]} disabled={!can(PRICE_EDITORS)} onChange={(n) => update({ ...e, prices: { ...e.prices, [c.key]: e.prices[c.key].map((p, i) => (i === m ? n : p)) } })} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table></div>
        </Panel>
      )}

      {tab === "utilities" && (
        <>
          <Panel title="Water meter record (monthly) · Main kitchen" note="Total = (cold water meter + hot water supply meter) − hot water return meter.">
            <div className="forms-table-wrap"><table className="hs-table compact">
              <thead><tr><th>{tr("Meter")}</th><th>{tr("Previous")}</th><th>{tr("Current")}</th><th>Consumption (m³)</th></tr></thead>
              <tbody>
                {e.water.map((w, i) => (
                  <tr key={i}>
                    <td>{waterMeters[i]}</td>
                    <td><Num wide value={w.prev} disabled={!can(CONTRACTOR)} onChange={(n) => update({ ...e, water: e.water.map((x, j) => (j === i ? { ...x, prev: n } : x)) })} /></td>
                    <td><Num wide value={w.curr} disabled={!can(CONTRACTOR)} onChange={(n) => update({ ...e, water: e.water.map((x, j) => (j === i ? { ...x, curr: n } : x)) })} /></td>
                    <td>{int(Math.max(0, w.curr - w.prev))}</td>
                  </tr>
                ))}
                <tr className="fn-total"><td>{tr("Total consumption")}</td><td /><td /><td>{int(waterConsumption(e))} m³</td></tr>
              </tbody>
            </table></div>
          </Panel>
          <Panel title="kWh meter record (monthly) · Main kitchen">
            <div className="forms-table-wrap"><table className="hs-table compact">
              <thead><tr><th>{tr("Meter")}</th><th>{tr("Previous reading")}</th><th>{tr("Current reading")}</th><th>{tr("Factor")}</th><th>Consumed (kWh)</th></tr></thead>
              <tbody>
                {e.kwh.map((k, i) => (
                  <tr key={i}>
                    <td>Meter #{i + 1} · {kwhMeters[i]}</td>
                    <td><Num wide value={k.prev} disabled={!can(CONTRACTOR)} onChange={(n) => update({ ...e, kwh: e.kwh.map((x, j) => (j === i ? { ...x, prev: n } : x)) })} /></td>
                    <td><Num wide value={k.curr} disabled={!can(CONTRACTOR)} onChange={(n) => update({ ...e, kwh: e.kwh.map((x, j) => (j === i ? { ...x, curr: n } : x)) })} /></td>
                    <td><Num value={k.factor} disabled={!can(CONTRACTOR)} onChange={(n) => update({ ...e, kwh: e.kwh.map((x, j) => (j === i ? { ...x, factor: n } : x)) })} /></td>
                    <td>{int(Math.max(0, k.curr - k.prev) * (k.factor || 1))}</td>
                  </tr>
                ))}
                <tr className="fn-total"><td>{tr("Total")}</td><td /><td /><td /><td>{int(kwhConsumption(e))} kWh</td></tr>
              </tbody>
            </table></div>
          </Panel>
          <Panel title="Consumption deduction" ar="بيان باستهلاك المياه والكهرباء" note="Tariffs are not in the client file; the defaults below are assumptions — confirm the contract rates.">
            <div className="forms-table-wrap"><table className="hs-table compact">
              <thead><tr><th /><th>{tr("Consumption")}</th><th>Rate (SAR)</th><th>{tr("Value")}</th></tr></thead>
              <tbody>
                <tr><td>{tr("a · Water")}</td><td>{int(waterConsumption(e))} m³</td><td><Num value={e.rates.water} disabled={!can(PRICE_EDITORS)} onChange={(n) => update({ ...e, rates: { ...e.rates, water: n } })} /> {tr("/ m³")}</td><td>{sar(waterConsumption(e) * e.rates.water)}</td></tr>
                <tr><td>{tr("b · Electricity")}</td><td>{int(kwhConsumption(e))} kWh</td><td><Num value={e.rates.kwh} disabled={!can(PRICE_EDITORS)} onChange={(n) => update({ ...e, rates: { ...e.rates, kwh: n } })} /> {tr("/ kWh")}</td><td>{sar(kwhConsumption(e) * e.rates.kwh)}</td></tr>
                <tr className="fn-total"><td>{tr("Total deduction")}</td><td /><td /><td>{sar(t.utilities)}</td></tr>
              </tbody>
            </table></div>
          </Panel>
        </>
      )}

      {tab === "performance" && (
        <Panel title="Performance level fines" ar="جدول الغرامات الخاص بمستوى الأداء" note={`Amount per activity = maximum score × SAR ${int(e.amountPerPoint)}. Performance % = score ÷ maximum; deduction % = 100% − performance %; fine = amount × deduction %. Scored by the Food Safety Section while the extract is a draft; leave blank for criteria not evaluated.`}>
          <div className="forms-table-wrap">
            <TableWrap><table className="hs-table compact ex-perf">
              <thead><tr><th>#</th><th>{tr("Activity")}</th><th>{tr("Max")}</th><th>{tr("Score")}</th><th>{tr("Performance")}</th><th>{tr("Deduction")}</th><th>{tr("Amount per activity")}</th><th>{tr("Fine")}</th></tr></thead>
              <tbody>
                {criteria.map((c, i) => {
                  const f = criterionFine(e, i)
                  return (
                    <tr key={i}>
                      <td>{i + 1}</td>
                      <td><strong>{isAr() ? c.ar : c.en}</strong></td>
                      <td>{c.max}</td>
                      <td>
                        {can(KFMC_FOOD) ? (
                          <input className="ex-num" type="number" min={0} max={c.max} value={e.scores[i] ?? ""} onChange={(ev) => update({ ...e, scores: e.scores.map((x, j) => (j === i ? (ev.target.value === "" ? null : Math.min(c.max, Math.max(0, Number(ev.target.value)))) : x)) })} />
                        ) : (e.scores[i] ?? "—")}
                      </td>
                      <td>{f.performance === null ? "—" : `${Math.round(f.performance * 100)}%`}</td>
                      <td>{f.performance === null ? "—" : `${Math.round(f.deduction * 100)}%`}</td>
                      <td>{int(f.amount)}</td>
                      <td className={f.fine ? "ex-bad" : ""}>{sar(f.fine)}</td>
                    </tr>
                  )
                })}
                <tr className="fn-total"><td /><td>{tr("Total performance fine")}</td><td>{criteria.reduce((a, c) => a + c.max, 0)}</td><td>{e.scores.reduce<number>((a, s) => a + (s || 0), 0)}</td><td /><td /><td /><td>{sar(t.performance)}</td></tr>
              </tbody>
            </table></TableWrap>
          </div>
        </Panel>
      )}

      {tab === "maintenance" && (
        <>
          <Panel title="Maintenance & repair of site equipment · Form 10" ar="الصيانة والإصلاح لتجهيزات الموقع">
            <RowsTable
              rows={e.maintenance}
              editable={can(CONTRACTOR)}
              columns={[["date", "Date", "date"], ["equipment", "Equipment"], ["repair", "Repair & maintenance"], ["parts", "Spare parts"], ["company", "Responsible company"], ["cost", "Cost (SAR)", "number"]]}
              onChange={(maintenance) => update({ ...e, maintenance })}
              blank={() => ({ id: crypto.randomUUID(), date: new Date().toISOString().slice(0, 10), equipment: "", repair: "", parts: "", company: "", cost: 0 })}
              total={["cost", "Total cost"]}
            />
          </Panel>
          <Panel title="Equipment fines record" ar="محضر غرامات التجهيزات" note="Entered by the Food Safety Section; the total is deducted on the payment certificate.">
            <RowsTable
              rows={e.equipmentFines}
              editable={can(KFMC_FOOD)}
              columns={[["equipment", "Equipment / tool"], ["count", "Count", "number"], ["value", "Value", "number"], ["violation", "Violation type"], ["duration", "Duration"], ["clause", "Fine clause"], ["amount", "Amount deducted", "number"]]}
              onChange={(equipmentFines) => update({ ...e, equipmentFines })}
              blank={() => ({ id: crypto.randomUUID(), equipment: "", count: 1, value: 0, violation: "", duration: "", clause: "", amount: 0 })}
              total={["amount", "Total deducted"]}
            />
          </Panel>
        </>
      )}

      {tab === "fines" && (
        <Panel title="Penalties & deductions · Form 21" ar="بيان الغرامات والاستقطاعات">
          <RowsTable
            rows={e.penalties}
            editable={can(KFMC_FOOD)}
            columns={[["violation", "Violation"], ["description", "Description"], ["deduction", "Deduction", "number"], ["fine", "Fine", "number"], ["notes", "Notes / form ref"]]}
            onChange={(penalties) => update({ ...e, penalties })}
            blank={() => ({ id: crypto.randomUUID(), violation: "", description: "", deduction: 0, fine: 0, notes: "" })}
            total={["fine", "Total fines (deductions listed separately)"]}
          />
          {CONTRACTOR.includes(role) && e.status !== "Approved" && e.penalties.some((p) => p.fine + p.deduction > 0) && (
            <div className="ex-waivers">
              <strong>{tr("Dispute a penalty / request a waiver")}</strong>
              <small className="ops-muted">{tr("Department head recommends → SS Accountant → SS Director decides. The fine is removed only if approved.")}</small>
              {e.penalties.filter((p) => p.fine + p.deduction > 0).map((p) => (
                <button key={p.id} className="hs-link" onClick={() => { const reason = window.prompt(`Reason for disputing “${p.violation}” (SAR ${p.fine + p.deduction})`) || ""; if (!reason.trim()) return; const a = requestApproval({ key: `waiver:${month}:${p.id}`, kind: "Penalty waiver", dept: "food", title: `${p.violation} · extract ${month}`, detail: reason, amount: p.fine + p.deduction, payload: { month, penaltyId: p.id } }, { role, person }); onToast?.(`${a.ref} sent to the KFMC Head of F&N Section`) }}>{p.violation || "Penalty"} · SAR {(p.fine + p.deduction).toLocaleString()}</button>
              ))}
            </div>
          )}
        </Panel>
      )}

      {tab === "attachments" && (
        <>
          <Panel title="Attachments index · Form 12" ar="فهرس مستخلص الشهر" note="Tick each attachment once it is included in the extract pack.">
            <div className="ex-attach">
              {attachmentsIndex.map((a, i) => (
                <label key={a} className="hs-check">
                  <input type="checkbox" checked={!!e.attachments[a]} disabled={!can(CONTRACTOR)} onChange={(ev) => update({ ...e, attachments: { ...e.attachments, [a]: ev.target.checked } })} />
                  {i + 1}. {a}
                </label>
              ))}
            </div>
            <p className="ops-muted">{attachmentsIndex.filter((a) => e.attachments[a]).length} of {attachmentsIndex.length} attached</p>
          </Panel>
          <Panel title="No-housing certificate" ar="مشهد">
            {isAr() && <p dir="rtl" className="ex-cert-text">يشهد قسم التغذية بمدينة الملك فهد الطبية بأن عمالة متعهد الإعاشة شركة دار المعدات الطبية والعلمية لا تسكن بداخل مدينة الملك فهد الطبية ولا يصرف لهم وجبات مطهية على حساب مدينة الملك فهد الطبية.</p>}
            {!isAr() && <p>{tr("The Nutrition Department certifies that the catering contractor's workforce does not live inside KFMC and receives no cooked meals at KFMC's expense.")}</p>}
            <label className="hs-check">
              <input type="checkbox" checked={e.noHousingCertificate} disabled={!can(KFMC_FOOD)} onChange={(ev) => update({ ...e, noHousingCertificate: ev.target.checked }, ev.target.checked ? "No-housing certificate confirmed" : undefined)} />
              Certified by the Head of Nutrition for {month}
            </label>
          </Panel>
        </>
      )}
    </div>
  )
}

type ColDef = [string, string, ("date" | "number")?]
function RowsTable<T extends { id: string } & Record<string, unknown>>({ rows, editable, columns, onChange, blank, total }: { rows: T[]; editable: boolean; columns: ColDef[]; onChange: (rows: T[]) => void; blank: () => T; total?: [string, string] }) {
  return (
    <div className="forms-table-wrap">
      <TableWrap><table className="hs-table compact ex-rows">
        <thead><tr><th>#</th>{columns.map(([, l]) => <th key={l}>{l}</th>)}{editable && <th />}</tr></thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.id}>
              <td>{i + 1}</td>
              {columns.map(([k, , type]) => (
                <td key={k}>
                  {editable ? (
                    <input className={type === "number" ? "ex-num" : "ex-text"} type={type || "text"} value={String(row[k] ?? "")} onChange={(ev) => onChange(rows.map((r) => (r.id === row.id ? { ...r, [k]: type === "number" ? Number(ev.target.value) || 0 : ev.target.value } : r)))} />
                  ) : type === "number" ? int(Number(row[k]) || 0) : String(row[k] ?? "")}
                </td>
              ))}
              {editable && <td><button className="hs-link" onClick={() => onChange(rows.filter((r) => r.id !== row.id))}>{tr("Remove")}</button></td>}
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={columns.length + 2} className="ops-muted">{tr("No entries this month.")}</td></tr>}
          {total && <tr className="fn-total"><td /><td colSpan={columns.length + (editable ? 1 : 0)}>{total[1]}: SAR {int(rows.reduce((a, r) => a + (Number(r[total[0]]) || 0), 0))}</td></tr>}
        </tbody>
      </table></TableWrap>
      {editable && <button className="forms-addrow-btn" onClick={() => onChange([...rows, blank()])}><Icon name="plus" size={14} /> {tr("Add row")}</button>}
    </div>
  )
}

/* ───────────── Reconciliation (package 7) ───────────── */
function Reconcile({ e, role, person, draft, vdays, notPulled, onPull, update }: { e: Extract; role: string; person: string; draft: boolean; vdays: ReturnType<typeof verifiedDays>; notPulled: number; onPull: () => void; update: (e: Extract, msg?: string) => void }) {
  const t = extractTotals(e)
  const [form, setForm] = useState({ day: String(vdays[0]?.day || ""), category: "patients", meal: "1", claimed: "", reason: "" })
  const contractor = draft && CONTRACTOR.includes(role)
  const pulledDays = e.pulled?.days || []
  const days = daysIn(e.month)
  const unverifiedDays = Array.from({ length: days }, (_, i) => i + 1).filter((d) => !pulledDays.includes(d) && VERIFIED_CATEGORIES.some((c) => (e.daily[VERIFIED_HOSPITAL][c][d - 1] || []).some((n) => n > 0)))
  const label = (c: string) => mealCategories.find((x) => x.key === c)?.label || c
  const decide = (id: string, result: "Accepted" | "Rejected", comment: string) => {
    const d = (e.disputes || []).find((x) => x.id === id)!
    const daily = structuredClone(e.daily)
    if (result === "Accepted") daily[VERIFIED_HOSPITAL][d.category][d.day - 1][d.meal] = d.claimed
    update({ ...e, daily, disputes: (e.disputes || []).map((x) => (x.id === id ? { ...x, decision: { result, by: person, at: new Date().toISOString(), comment } } : x)) }, `Dispute ${result.toLowerCase()} · day ${d.day}`)
  }
  return (
    <>
      <Panel title="Verified daily records" ar="السجلات اليومية المعتمدة" note="Patient meals at the Main Hospital come from the Daily Catering Operations verified by KFMC — not typed. Other hospitals and categories (staff, water, companions) have no digital daily record yet: they stay on the contractor's statement and are listed as unverified.">
        <div className="eng-head">
          <span>{vdays.length} verified day{vdays.length === 1 ? "" : "s"} this month · {pulledDays.length} pulled{e.pulled ? ` by ${e.pulled.by} on ${new Date(e.pulled.at).toLocaleDateString("en-GB")}` : ""}</span>
          {contractor && <button className="ops-primary" disabled={!vdays.length} onClick={onPull}>{notPulled ? `Pull ${notPulled} verified day${notPulled === 1 ? "" : "s"}` : "Pull verified counts again"}</button>}
        </div>
        <div className="forms-table-wrap"><table className="hs-table compact">
          <thead><tr><th>Day</th><th>Operation</th><th>Verified by</th>{VERIFIED_CATEGORIES.map((c) => <th key={c}>{label(c)} B / L / D</th>)}<th>In extract</th></tr></thead>
          <tbody>
            {vdays.map((v) => (
              <tr key={v.day}>
                <td>{v.day}</td><td>{v.ref}</td><td>{v.by}</td>
                {VERIFIED_CATEGORIES.map((c) => <td key={c}>{(v.counts[c] || [0, 0, 0]).join(" / ")}</td>)}
                <td>{pulledDays.includes(v.day) ? <b className="m-pill ok">Pulled</b> : <b className="m-pill warn">Not pulled</b>}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
        {!vdays.length && <p className="ops-muted">No verified days yet — the Food Safety Section verifies each day on the Daily Catering Report.</p>}
      </Panel>
      <Panel title="Reconciliation" ar="المطابقة">
        <TableWrap><table className="hs-table compact ex-cert">
          <tbody>
            <tr className="fn-total"><td>Meals backed by verified records</td><td>{int(t.verifiedMeals)}</td><td>{sar(t.verifiedCost)}</td></tr>
            <tr><td>Main Hospital patient-meal days without a verified record ({unverifiedDays.length})</td><td colSpan={2}><small>{unverifiedDays.slice(0, 31).join(", ") || "—"}</small></td></tr>
            <tr><td>All meals on the statement without a verified record (other hospitals, staff, water, companions, unverified days)</td><td>{int(t.unverifiedMeals)}</td><td>{sar(t.unverifiedCost)}</td></tr>
            <tr><td>Open disputes</td><td colSpan={2}>{(e.disputes || []).filter((x) => !x.decision).length}</td></tr>
          </tbody>
        </table></TableWrap>
      </Panel>
      <Panel title="Disputed counts" ar="الاعتراضات" note="The contractor may dispute a verified count with a reason. The KFMC Food Safety Section accepts (the claimed count is paid) or rejects (the verified count stays). The extract can't pass the Head of Nutrition while a dispute is open.">
        {contractor && pulledDays.length > 0 && (
          <div className="hs-form-grid">
            <label className="hs-field">Day<select value={form.day} onChange={(ev) => setForm({ ...form, day: ev.target.value })}>{pulledDays.map((d) => <option key={d}>{d}</option>)}</select></label>
            <label className="hs-field">Category<select value={form.category} onChange={(ev) => setForm({ ...form, category: ev.target.value })}>{VERIFIED_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}</select></label>
            <label className="hs-field">Meal<select value={form.meal} onChange={(ev) => setForm({ ...form, meal: ev.target.value })}>{meals.map((m, i) => <option key={m} value={i}>{m}</option>)}</select></label>
            <label className="hs-field">Claimed count<input type="number" value={form.claimed} onChange={(ev) => setForm({ ...form, claimed: ev.target.value })} /></label>
            <label className="hs-field">Reason<input value={form.reason} onChange={(ev) => setForm({ ...form, reason: ev.target.value })} placeholder="e.g. 3 late admissions served off the tray list" /></label>
            <button className="ops-primary" disabled={!form.claimed || !form.reason.trim()} onClick={() => {
              const day = Number(form.day), meal = Number(form.meal)
              const verified = e.daily[VERIFIED_HOSPITAL][form.category][day - 1][meal]
              update({ ...e, disputes: [...(e.disputes || []), { id: crypto.randomUUID(), day, category: form.category, meal, verified, claimed: Number(form.claimed), reason: form.reason, by: person, at: new Date().toISOString() }] }, `Count disputed · day ${day}`)
              setForm({ ...form, claimed: "", reason: "" })
            }}>Dispute</button>
          </div>
        )}
        <div className="forms-table-wrap"><table className="hs-table compact">
          <thead><tr><th>Day</th><th>Line</th><th>Verified</th><th>Claimed</th><th>Reason</th><th>Decision</th></tr></thead>
          <tbody>
            {(e.disputes || []).map((x) => (
              <tr key={x.id}>
                <td>{x.day}</td><td>{label(x.category)} · {meals[x.meal]}</td><td>{x.verified}</td><td>{x.claimed}</td><td>{x.reason}<small>{x.by}</small></td>
                <td>{x.decision ? <><b className={`m-pill ${x.decision.result === "Accepted" ? "ok" : "bad"}`}>{x.decision.result}</b><small>{x.decision.by}{x.decision.comment ? ` · ${x.decision.comment}` : ""}</small></> : role === VERIFIER ? (
                  <span className="ct-inline"><button onClick={() => decide(x.id, "Accepted", "Accepted after review")}>Accept</button><button onClick={() => decide(x.id, "Rejected", "Verified count stands")}>Reject</button></span>
                ) : <b className="m-pill warn">Waiting for KFMC</b>}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
        {!(e.disputes || []).length && <p className="ops-muted">No disputes.</p>}
      </Panel>
    </>
  )
}

/* ───────────── Payment certificate (شهادة الإنجاز والاستحقاق) and month comparison ───────────── */
export function certificateDoc(e: Extract): PrintDoc {
  const t = extractTotals(e)
  const sig = (i: number) => [...e.signatures].reverse().find((x) => x.step === i && x.action !== "Returned")
  return {
    no: `Contract 16019447 · ${e.month}${e.status === "Approved" ? "" : " · DRAFT — not approved"}`,
    title: "Monthly Completion & Payment Certificate",
    titleAr: "شهادة الإنجاز والاستحقاق الشهري",
    rows: [
      ["Contract", "العقد", "Cooked catering · Dar Al-Moadat Medical & Scientific Co. · 16019447"],
      ["Period", "الفترة", `${e.month}-01 → ${lastDayOf(e.month)}`],
      ["(a) Cost of meals supplied", "(أ) قيمة الوجبات الموردة", sar(t.cost)],
      ["Meals", "عدد الوجبات", `${int(t.meals)} · ${int(t.verifiedMeals)} backed by verified records`],
      ["Water & electricity", "المياه والكهرباء", sar(t.utilities)],
      ["Fines and deductions (applied)", "الغرامات والحسومات المطبقة", sar(t.applied + t.other)],
      ["Confirmed penalty lines", "بنود الغرامات المؤكدة", sar(t.penaltyLines)],
      ["(b) Total deductions", "(ب) إجمالي الحسومات", sar(t.fines)],
      ...adjustmentsFor("catering", e.month).map((a): [string, string, string] => [`Adjustment ${a.ref} · ${a.reason}`, "بند تسوية", `${a.amount > 0 ? "+" : "−"}${sar(Math.abs(a.amount))}`]),
      [t.adjustments ? "Due after deductions and adjustments" : "Due after deductions (a − b)", t.adjustments ? "المستحق بعد الحسومات والتسويات" : "المستحق بعد الحسومات", sar(t.due)],
      [`VAT 15% (${vatBaseFor(e.month) === "fines-before-vat" ? "on a − b" : "on a"})`, "ضريبة القيمة المضافة 15%", sar(t.vat)],
      ["Net payable", "صافي المستحق", sar(t.net)],
      ["Status", "الحالة", e.status],
    ],
    signs: extractChain.map((s, i) => ({ en: s.label, ar: s.ar, name: sig(i)?.name, date: sig(i) ? new Date(sig(i)!.at).toLocaleDateString("en-GB") : undefined })),
  }
}
const prevMonth = (m: string) => {
  const [y, mm] = m.split("-").map(Number)
  const d = new Date(y, mm - 2, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
}
function MonthCompare({ e }: { e: Extract }) {
  const p = loadExtract(prevMonth(e.month))
  const a = extractTotals(e)
  const b = extractTotals(p)
  const history = Object.values(JSON.parse(localStorage.getItem(extractKey) || "{}") as Record<string, Extract>).sort((x, y) => y.month.localeCompare(x.month))
  const row = (l: string, x: number, y: number, money = true) => <tr key={l}><td>{l}</td><td>{money ? sar(y) : int(y)}</td><td>{money ? sar(x) : int(x)}</td><td className={x - y > 0 ? "up" : x - y < 0 ? "down" : ""}>{x - y >= 0 ? "+" : ""}{money ? sar(x - y) : int(x - y)}{y ? ` (${Math.round(((x - y) / y) * 100)}%)` : ""}</td></tr>
  return (
    <>
      <h3>{tr("Comparison with the previous month")}</h3>
      <div className="forms-table-wrap"><table className="hs-table compact">
        <thead><tr><th /><th>{p.month}</th><th>{e.month}</th><th>{tr("Change")}</th></tr></thead>
        <tbody>{row("Meals", a.meals, b.meals, false)}{row("Cost of meals (a)", a.cost, b.cost)}{row("Deductions (b)", a.fines, b.fines)}{row("Net payable", a.net, b.net)}</tbody>
      </table></div>
      <h3>{tr("History")}</h3>
      <div className="forms-table-wrap"><table className="hs-table compact">
        <thead><tr><th>{tr("Month")}</th><th>{tr("Status")}</th><th>{tr("Net payable")}</th><th>{tr("Last signature")}</th></tr></thead>
        <tbody>{history.map((h) => <tr key={h.month}><td>{h.month}</td><td>{h.status}</td><td>{sar(extractTotals(h).net)}</td><td>{h.signatures[h.signatures.length - 1]?.label || "—"}</td></tr>)}</tbody>
      </table></div>
    </>
  )
}
