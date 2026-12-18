/** Arabic for the Round 4 (fixes) additions. Merged like i18n-demo-ar.ts (existing keys win). */
import { addPatterns } from "./i18n"
import { UI_AR } from "./i18n-ui-ar"

export const R4_FIXES_AR: Record<string, string> = {
  // Housekeeping overview: Open NCRs split, staff on shift now.
  "{n} checklist · {n} inspection": "{n} من قوائم التحقق · {n} من التفتيش",
  "Staff on shift · {n}": "الموظفون في المناوبة · {n}",
  "+{n} more": "+{n} آخرون",
  "Day shift": "وردية النهار",
  "No housekeeping staff on shift right now.": "لا يوجد موظفو تدبير منزلي في المناوبة الآن.",
}

for (const [k, v] of Object.entries(R4_FIXES_AR)) if (!(k in UI_AR)) UI_AR[k] = v
addPatterns([])
