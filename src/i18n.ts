/**
 * English / Arabic switch (D6). `t()` translates interface text, `tf()` translates form content
 * (titles, sections, readings, items). Switching language re-renders the whole app with a
 * right-to-left layout. Stored values (answers, statuses, options) always stay in English.
 */
import { UI_AR } from "./i18n-ui-ar"
import { FORM_AR } from "./i18n-forms-ar"

export type Lang = "en" | "ar"
const KEY = "kfmc-lang"
let current: Lang = typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "ar" ? "ar" : "en"

export const getLang = () => current
export const isAr = () => current === "ar"
export function applyLang(l: Lang = current) {
  document.documentElement.lang = l
  document.documentElement.dir = l === "ar" ? "rtl" : "ltr"
  if (l === "ar") startDomTranslation()
  else stopDomTranslation()
}
export function setLang(l: Lang) {
  current = l
  localStorage.setItem(KEY, l)
  applyLang(l)
  window.dispatchEvent(new Event("kfmc-lang"))
}

const fill = (s: string, p?: Record<string, string | number>) => (p ? s.replace(/\{(\w+)\}/g, (_, k) => String(p[k] ?? `{${k}}`)) : s)

/** Interface text. Keys are the English text; {placeholders} are filled from params. */
export function t(en: string, params?: Record<string, string | number>): string {
  if (current !== "ar") return fill(en, params)
  return fill(UI_AR[en] ?? en, params)
}

/** Equipment names in the PPM plan follow a few patterns ("Sink # 09", "HOT & COLD TROLLY # 12"…). */
const equipmentWords: [RegExp, string][] = [
  [/^hot & cold trolly/i, "عربة ساخن وبارد"],
  [/^bain marie w\/ warmer/i, "بان ماري مع مدفأة"],
  [/^hot bain marie/i, "بان ماري ساخن"],
  [/^cold bain marie/i, "بان ماري بارد"],
  [/^plate warmer/i, "مدفأة أطباق"],
  [/^trayline conveyor/i, "سير خط الصواني"],
  [/^display chiller/i, "مبرد عرض"],
  [/^cafeteria display chiller/i, "مبرد عرض الكافيتيريا"],
  [/^cafeteria\s+chiller/i, "مبرد الكافيتيريا"],
  [/^salad cabinet chiller/i, "مبرد خزانة السلطات"],
  [/^bakery blast chiller/i, "مبرد سريع للمخبز"],
  [/^kitchen blast chiller/i, "مبرد سريع للمطبخ"],
  [/^bakery chiller/i, "مبرد المخبز"],
  [/^formula chiller/i, "مبرد الحليب الصناعي"],
  [/^cold room/i, "غرفة تبريد"],
  [/^freezer room/i, "غرفة تجميد"],
  [/^shelves stainless/i, "رفوف ستانلس"],
  [/^shelf/i, "رف"],
  [/^wall shelf/i, "رف حائطي"],
  [/^wall cabinet/i, "خزانة حائطية"],
  [/^male\s+wash basin area/i, "منطقة المغاسل (رجال)"],
  [/^female wash basin area/i, "منطقة المغاسل (نساء)"],
  [/^wash basin/i, "مغسلة أيدي"],
  [/^sink/i, "حوض"],
  [/^counter table/i, "طاولة كاونتر"],
  [/^display table/i, "طاولة عرض"],
  [/^table/i, "طاولة"],
  [/^exhaust hood/i, "شفاط"],
  [/^hood/i, "شفاط"],
  [/^knife sterilizer/i, "معقم سكاكين"],
  [/^air shower machine/i, "جهاز الدش الهوائي"],
  [/^air curtain/i, "ستارة هوائية"],
  [/^tissue dispenser/i, "موزع مناديل"],
  [/^ppe/i, "معدات الوقاية الشخصية"],
  [/^boiler machine/i, "جهاز غلاية"],
  [/^b[o]?l?ier|^boiler/i, "غلاية"],
  [/^tilting pan/i, "قدر قلاب"],
  [/^hot plate with oven/i, "موقد مع فرن"],
  [/^hot plates for oven/i, "مواقد للفرن"],
  [/^convection oven/i, "فرن الحمل الحراري"],
  [/^pastry oven/i, "فرن المعجنات"],
  [/^microwave oven/i, "فرن مايكروويف"],
  [/^oven/i, "فرن"],
  [/^deep fryer|^electric fryer/i, "مقلاة"],
  [/^flat griller/i, "شواية مسطحة"],
  [/^food warmer/i, "مدفأة طعام"],
  [/^heated cabinet/i, "خزانة تسخين"],
  [/^ice maker/i, "صانعة ثلج"],
  [/^blender/i, "خلاط"],
  [/^electric mixer/i, "عجانة كهربائية"],
  [/^dough s[h]?eeter machine/i, "فرادة العجين"],
  [/^chickpeas mixer/i, "خلاط الحمص"],
  [/^salad cutting machine|^salad cutter/i, "قطاعة السلطات"],
  [/^vegetables cutting machine/i, "قطاعة الخضار"],
  [/^vegetable washer and dryer/i, "غسالة ومجففة الخضار"],
  [/^potato peeler/i, "مقشرة البطاطس"],
  [/^onion peeler/i, "مقشرة البصل"],
  [/^garlic peeler/i, "مقشرة الثوم"],
  [/^grinn?der and maixing meat machine/i, "مفرمة وخلاطة اللحم"],
  [/^meat saw/i, "منشار اللحم"],
  [/^mixing & marinating meat/i, "خلاطة تتبيل اللحم"],
  [/^waste disposer/i, "جهاز التخلص من النفايات"],
  [/^pot wash machine/i, "غسالة القدور"],
  [/^spoon dispenser/i, "موزع الملاعق"],
  [/^clan?ing machine/i, "آلة التنظيف"],
  [/^pump machine/i, "مضخة"],
  [/^hydro systems machine/i, "جهاز الأنظمة المائية"],
  [/^insect traps/i, "مصائد الحشرات"],
]
function equipment(s: string): string | null {
  for (const [re, ar] of equipmentWords) {
    const m = s.match(re)
    if (m) {
      const rest = s.slice(m[0].length).replace(/\s*#\s*/, " ").trim()
      return `${ar}${rest ? ` ${rest.replace(/\(small\)/i, "(صغيرة)")}` : ""}`
    }
  }
  return null
}
/** Clock times in form rows ("5:00 AM", "1:00 PM"). */
const clock = (s: string) => {
  const m = s.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  return m ? `${m[1]}:${m[2]} ${m[3].toUpperCase() === "AM" ? "ص" : "م"}` : null
}

/** Form content: template-specific Arabic label → shared dictionary → equipment / time rules → English. */
export function tf(en: string | undefined, overrides?: Record<string, string>): string {
  if (!en) return ""
  if (current !== "ar") return en
  return overrides?.[en] || dynamic()[en] || FORM_AR[en] || clock(en) || equipment(en) || en
}

/** Labels supplied at run time by the form registry: Arabic form titles and each form's own Arabic labels. */
let arProvider: () => Record<string, string> = () => ({})
let arCache: Record<string, string> | null = null
export function setArProvider(fn: () => Record<string, string>) {
  arProvider = fn
  arCache = null
}
const dynamic = () => (arCache ??= arProvider())
export const refreshAr = () => (arCache = null)

const MONTHS: Record<string, string> = { January: "يناير", February: "فبراير", March: "مارس", April: "أبريل", May: "مايو", June: "يونيو", July: "يوليو", August: "أغسطس", September: "سبتمبر", October: "أكتوبر", November: "نوفمبر", December: "ديسمبر", Jan: "يناير", Feb: "فبراير", Mar: "مارس", Apr: "أبريل", Jun: "يونيو", Jul: "يوليو", Aug: "أغسطس", Sep: "سبتمبر", Sept: "سبتمبر", Oct: "أكتوبر", Nov: "نوفمبر", Dec: "ديسمبر" }
const DAYS: Record<string, string> = { Sunday: "الأحد", Monday: "الاثنين", Tuesday: "الثلاثاء", Wednesday: "الأربعاء", Thursday: "الخميس", Friday: "الجمعة", Saturday: "السبت", Sun: "الأحد", Mon: "الاثنين", Tue: "الثلاثاء", Wed: "الأربعاء", Thu: "الخميس", Fri: "الجمعة", Sat: "السبت" }
/** Dates printed by the app ("Wednesday, 2 December", "02 Dec 2026, 14:05", "December 2026"). */
function dateText(s: string): string | null {
  const words = s.match(/[A-Za-z]+/g)
  if (!words || !words.every((w) => MONTHS[w] || DAYS[w] || /^(AM|PM|am|pm)$/.test(w))) return null
  return s.replace(/[A-Za-z]+/g, (w) => MONTHS[w] || DAYS[w] || (/^am$/i.test(w) ? "ص" : "م"))
}

/** Sentences with a number or name in them. Each pattern's groups fill $1, $2… in the Arabic. */
const PATTERNS: [RegExp, string][] = []
export function addPatterns(list: [RegExp, string][]) {
  PATTERNS.push(...list)
}
function pattern(s: string): string | null {
  for (const [re, ar] of PATTERNS) {
    const m = s.match(re)
    if (m) return ar.replace(/\$(\d)/g, (_, i) => arOf(m[Number(i)] || "") || m[Number(i)] || "")
  }
  return null
}

const direct = (s: string): string | null => UI_AR[s] || dynamic()[s] || FORM_AR[s] || clock(s) || equipment(s) || dateText(s) || pattern(s) || null
/** "9 overdue" → the "{n} overdue" entry, numbers put back in order. */
function numbered(s: string): string | null {
  const nums: string[] = []
  const key = s.replace(/\d{4}-\d{2}-\d{2}|\d+(?:[.,:/]\d+)*/g, (m) => (nums.push(m), "{n}"))
  if (!nums.length) return null
  const ar = UI_AR[key] || FORM_AR[key]
  if (!ar) return null
  let i = 0
  return ar.replace(/\{n\}/g, () => nums[i++] ?? "")
}
const piece = (s: string) => direct(s) || numbered(s)
const SEP = /( · | — | → |, |: )/
/** A part with no translation of its own: "first; second" → each side on its own. */
function semi(core: string): string | null {
  if (!core.includes("; ")) return null
  const sides = core.split("; ").map((x) => piece(x.trim()) || segmentedPlain(x.trim()))
  return sides.some(Boolean) ? core.split("; ").map((x, i) => sides[i] || x).join("؛ ") : null
}
function segmentedPlain(s: string): string | null {
  const parts = s.split(SEP)
  if (parts.length < 3) return null
  let hit = false
  const out = parts.map((p, i) => {
    if (i % 2) return p === ", " ? "، " : p === " → " ? " ← " : p
    const lead = p.match(/^\s*/)![0]
    const core = p.trim()
    const ar = core && /[A-Za-z]/.test(core) ? piece(core) || semi(core) : null
    if (ar) hit = true
    return ar ? lead + ar : p
  })
  return hit ? out.join("") : null
}
/** "CCP-RF-03 · Lunch · FN-1002": translate each part that has a translation, keep codes and names. */
function segmented(s: string): string | null {
  return segmentedPlain(s) || semi(s)
}

/** Arabic for any English text shown on screen, or null when there is none. */
export function arOf(en: string): string | null {
  const s = en.trim()
  if (!s || !/[A-Za-z]/.test(s)) return null
  // Several lines (a note with a line break): each line on its own.
  if (s.includes("\n")) {
    const lines = s.split("\n").map((l) => (l.trim() ? arOf(l) : null))
    return lines.some(Boolean) ? s.split("\n").map((l, i) => lines[i] ?? l).join("\n") : null
  }
  const whole = piece(s) || segmented(s)
  if (whole) return whole
  // Fragments between other text: "· Kitchen", "waiting ·", "by Joy Santos"
  const m = s.match(/^([·—,:(]\s*)?(.*?)(\s*[·—,:)])?$/)
  if (m && (m[1] || m[3])) {
    const mid = piece(m[2]) || segmented(m[2])
    if (mid) return `${m[1] || ""}${mid}${m[3] || ""}`
  }
  return null
}

/*
 * Screen translation. Rather than wrap every string in thousands of lines, an observer swaps any
 * text node, placeholder, tooltip or label whose English is in the dictionary for its Arabic. It never
 * touches inputs, typed values or anything inside [translate="no"], so stored data stays in English.
 */
const ATTRS = ["placeholder", "title", "aria-label"]
const SKIP = "script,style,textarea,input,[contenteditable],[translate='no'],.ss-search"
let observer: MutationObserver | null = null
/** Text the translator wrote itself — never translated again, so a result can't loop. */
const written = new WeakMap<Node, string>()
const ARABIC = /[\u0600-\u06FF]/
const screenAr = (v: string) => (ARABIC.test(v) ? null : arOf(v))
function translateNode(node: Node) {
  if (node.nodeType === Node.TEXT_NODE) {
    const parent = node.parentElement
    if (!parent || parent.closest(SKIP)) return
    const v = node.nodeValue || ""
    if (written.get(node) === v) return
    const ar = screenAr(v)
    if (ar) {
      const next = v.replace(v.trim(), ar)
      written.set(node, next)
      node.nodeValue = next
    }
    return
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return
  const el = node as Element
  if (el.closest(SKIP) && !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return
  const translateAttrs = (e: Element) => {
    for (const a of ATTRS) {
      const v = e.getAttribute(a)
      const ar = v && screenAr(v)
      if (ar) e.setAttribute(a, ar)
    }
  }
  translateAttrs(el)
  el.querySelectorAll("[placeholder],[title],[aria-label]").forEach(translateAttrs)
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) translateNode(n)
}
function startDomTranslation() {
  if (observer || typeof MutationObserver === "undefined") return
  translateNode(document.body)
  observer = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === "characterData") translateNode(m.target)
      else if (m.type === "attributes") translateNode(m.target)
      else m.addedNodes.forEach(translateNode)
    }
  })
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS })
}
function stopDomTranslation() {
  observer?.disconnect()
  observer = null
}
/** Whether an Arabic form label is available without falling back to English (for the admin's missing list). */
export const hasFormAr = (en: string, overrides?: Record<string, string>) => Boolean(overrides?.[en] || FORM_AR[en] || clock(en) || equipment(en))
export const formArDefault = (en: string) => FORM_AR[en] || clock(en) || equipment(en) || ""
