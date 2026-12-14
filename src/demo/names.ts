/** Fictional bilingual names for demo people. Any match with a real person is a coincidence. */
import type { Rng } from "./rng"

const MALE: [string, string][] = [["Faisal", "فيصل"], ["Omar", "عمر"], ["Khalid", "خالد"], ["Saad", "سعد"], ["Turki", "تركي"], ["Nawaf", "نواف"], ["Majed", "ماجد"], ["Hamad", "حمد"], ["Yousef", "يوسف"], ["Ibrahim", "إبراهيم"], ["Bandar", "بندر"], ["Rakan", "راكان"], ["Ziyad", "زياد"], ["Anas", "أنس"], ["Hatem", "حاتم"], ["Waleed", "وليد"], ["Sami", "سامي"], ["Adel", "عادل"], ["Rashed", "راشد"], ["Mansour", "منصور"]]
const FEMALE: [string, string][] = [["Noura", "نورة"], ["Sara", "سارة"], ["Hessa", "حصة"], ["Reem", "ريم"], ["Lama", "لمى"], ["Abeer", "عبير"], ["Dalia", "داليا"], ["Hind", "هند"], ["Mona", "منى"], ["Ghada", "غادة"], ["Rana", "رنا"], ["Amal", "أمل"], ["Jawaher", "جواهر"], ["Shahad", "شهد"], ["Asma", "أسماء"], ["Wafa", "وفاء"]]
const FAMILY: [string, string][] = [["Al-Harbi", "الحربي"], ["Al-Qahtani", "القحطاني"], ["Al-Otaibi", "العتيبي"], ["Al-Dosari", "الدوسري"], ["Al-Shehri", "الشهري"], ["Al-Zahrani", "الزهراني"], ["Al-Ghamdi", "الغامدي"], ["Al-Mutairi", "المطيري"], ["Al-Anazi", "العنزي"], ["Al-Subaie", "السبيعي"], ["Al-Shammari", "الشمري"], ["Al-Malki", "المالكي"], ["Al-Juhani", "الجهني"], ["Al-Rashidi", "الرشيدي"], ["Al-Balawi", "البلوي"], ["Al-Asmari", "الأسمري"]]
/** Contractor staff names (fictional). */
const CONTRACT: [string, string][] = [["Ramesh Kumar", "راميش كومار"], ["Joseph Mathew", "جوزيف ماثيو"], ["Ali Hassan", "علي حسن"], ["Mohammed Rafiq", "محمد رفيق"], ["Ahmed Saleh", "أحمد صالح"], ["Bilal Khan", "بلال خان"], ["Arjun Nair", "أرجون ناير"], ["Ruel Santos", "رويل سانتوس"], ["Mark Reyes", "مارك رييس"], ["Tariq Mahmoud", "طارق محمود"], ["Imran Ali", "عمران علي"], ["Suresh Babu", "سوريش بابو"], ["Grace Dela Cruz", "غريس ديلا كروز"], ["Maria Lopez", "ماريا لوبيز"], ["Fatima Begum", "فاطمة بيغوم"], ["Kamal Hossain", "كمال حسين"]]

export type DemoName = { name_en: string; name_ar: string; gender: "M" | "F" }
/** A fictional Saudi name. */
export function personName(r: Rng, gender?: "M" | "F"): DemoName {
  const g = gender || (r.chance(0.55) ? "M" : "F")
  const [fe, fa] = r.pick(g === "M" ? MALE : FEMALE)
  const [le, la] = r.pick(FAMILY)
  return { name_en: `${fe} ${le}`, name_ar: `${fa} ${la}`, gender: g }
}
/** A fictional contractor staff name. */
export function contractorName(r: Rng, n?: number): DemoName {
  const [e, a] = n === undefined ? r.pick(CONTRACT) : CONTRACT[n % CONTRACT.length]
  const suffix = n !== undefined && n >= CONTRACT.length ? ` ${Math.floor(n / CONTRACT.length) + 1}` : ""
  return { name_en: e + suffix, name_ar: a + suffix, gender: /Grace|Maria|Fatima/.test(e) ? "F" : "M" }
}
