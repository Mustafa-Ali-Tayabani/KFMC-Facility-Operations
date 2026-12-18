/** Arabic for the Round 4 (support) additions. Merged like i18n-demo-ar.ts (existing keys win). */
import { addPatterns } from "./i18n"
import { UI_AR } from "./i18n-ui-ar"

export const R4_SUPPORT_AR: Record<string, string> = {
  // Service desk SLA from the service catalogue + SLA targets
  "SLA targets": "أهداف مستوى الخدمة",
  "Default hours": "الساعات الافتراضية",
  "Response due": "موعد الاستجابة",
  "The Service Desk takes each new request's response and resolution targets from here: the active catalogue category of the request, then the SLA target row for that category and the request's priority. Without a matching row, the fixed hours apply (Urgent 2 h, High 8 h, Normal 48 h). Requests already raised keep their targets.":
    "يأخذ مكتب الخدمة أهداف الاستجابة والحل لكل طلب جديد من هنا: فئة الطلب النشطة في الكتالوج، ثم صف هدف مستوى الخدمة لتلك الفئة وأولوية الطلب. وعند عدم وجود صف مطابق تُطبق الساعات الثابتة (عاجل ساعتان، مرتفع 8 ساعات، عادي 48 ساعة). وتحتفظ الطلبات المسجلة سابقًا بأهدافها.",
  // Extract penalty and adjustment lines
  "Penalty and adjustment lines": "بنود الغرامات والتسويات",
  "Confirmed penalty lines priced from a confirmed rule (or entered by hand) are deducted. Adjustment lines change the amount before VAT; the Accountant or the Director adds them, with a reason, before the final approval.":
    "تُخصم بنود الغرامات المؤكدة المسعّرة من قاعدة مؤكدة (أو المدخلة يدويًا). وتغيّر بنود التسوية المبلغ قبل ضريبة القيمة المضافة، ويضيفها المحاسب أو المدير مع ذكر السبب قبل الاعتماد النهائي.",
  "Penalty lines": "بنود الغرامات",
  "Adjustment lines": "بنود التسوية",
  "On this extract": "في هذا المستخلص",
  "Deducted": "مخصوم",
  "Not deducted until confirmed": "لا يُخصم حتى التأكيد",
  "Not deducted (rule pending)": "غير مخصوم (القاعدة بانتظار التأكيد)",
  "Waived": "مُعفى",
  "Added by": "أضافه",
  "Removed": "محذوف",
  "Remove": "حذف",
  "No adjustment lines.": "لا توجد بنود تسوية.",
  "Amount (SAR, negative to reduce)": "المبلغ (ريال، بالسالب للتخفيض)",
  "Add adjustment line": "إضافة بند تسوية",
  "Adjustment line added": "تمت إضافة بند التسوية",
  "Adjustment line removed": "تم حذف بند التسوية",
  "The extract is approved — its figures are locked.": "المستخلص معتمد — أرقامه مقفلة.",
  "The extract is approved — its figures are locked": "المستخلص معتمد — أرقامه مقفلة",
  "Only the Support Services Accountant or Director can add adjustment lines": "يضيف بنود التسوية محاسب الخدمات المساندة أو مديرها فقط",
  "Only the Support Services Accountant or Director can remove adjustment lines": "يحذف بنود التسوية محاسب الخدمات المساندة أو مديرها فقط",
  "Enter an amount (positive or negative), not zero": "أدخل مبلغًا (موجبًا أو سالبًا) غير الصفر",
  "Confirmed penalty lines (Penalties & Waivers)": "بنود الغرامات المؤكدة (الغرامات والإعفاءات)",
  "Confirmed penalty lines": "بنود الغرامات المؤكدة",
  "Adjustment lines (+ / −)": "بنود التسوية (+ / −)",
  "Due to contractor after deductions and adjustments (a + adjustments − b)": "المستحق للمتعهد بعد الحسومات والتسويات (أ + التسويات − ب)",
  "Due after deductions and adjustments": "المستحق بعد الحسومات والتسويات",
  "a + adjustments − b": "أ + التسويات − ب",
  "adjustments": "التسويات",
  "Catering penalty lines deducted": "بنود غرامات الإعاشة المخصومة",
  "Confirmed lines on the catering extract": "البنود المؤكدة في مستخلص الإعاشة",
  // Effective-dated settings
  "Values with an effective date": "قيم بتاريخ سريان",
  "Each change is a new version with an effective-from date. The value in force on a date is the latest version effective on or before it. Every change is logged with the reason.":
    "كل تغيير نسخة جديدة بتاريخ سريان. والقيمة السارية في تاريخ ما هي أحدث نسخة يبدأ سريانها في ذلك التاريخ أو قبله. ويُسجَّل كل تغيير مع سببه.",
  "In force today": "السارية اليوم",
  "In force": "سارية",
  "Pending version not applied to money": "نسخة بانتظار التأكيد لا تُطبق على المبالغ",
  "effective": "تسري من",
  "New version": "نسخة جديدة",
  "New value": "القيمة الجديدة",
  "Effective from": "تاريخ السريان",
  "Save version": "حفظ النسخة",
  "Changes an amount paid: a new version is applied only after KFMC confirms it.": "يغيّر مبلغًا مدفوعًا: لا تُطبق النسخة الجديدة إلا بعد تأكيد مدينة الملك فهد الطبية.",
  "Value": "القيمة",
  "Changed by": "غيّرها",
  "Mark confirmed by KFMC": "تأكيد من مدينة الملك فهد الطبية",
  "Confirmed by KFMC": "مؤكد من مدينة الملك فهد الطبية",
  "Baseline": "القيمة الأساسية",
  "Sample value set before effective dates were used": "قيمة نموذجية حُددت قبل استخدام تواريخ السريان",
  "New version saved · Pending KFMC confirmation": "تم حفظ النسخة الجديدة · بانتظار تأكيد مدينة الملك فهد الطبية",
  "Waivers above this also need the Executive Director (SAR)": "الإعفاءات التي تتجاوز هذا المبلغ تحتاج أيضًا إلى المدير التنفيذي (ريال)",
  "Fines deducted before VAT (VAT on a − b)": "الغرامات تُخصم قبل الضريبة (الضريبة على أ − ب)",
  "Fines deducted after VAT (VAT on a)": "الغرامات تُخصم بعد الضريبة (الضريبة على أ)",
  "Only the Support Services Director changes these settings": "يغيّر هذه الإعدادات مدير الخدمات المساندة فقط",
  "Only the Support Services Director confirms settings": "يؤكد الإعدادات مدير الخدمات المساندة فقط",
  "A reason is required for every change to a setting": "يلزم ذكر سبب لكل تغيير في الإعدادات",
  "Choose the effective-from date": "اختر تاريخ السريان",
  "Choose a VAT base": "اختر أساس الضريبة",
  "Nothing changed — the value in force on that date is the same": "لم يتغير شيء — القيمة السارية في ذلك التاريخ هي نفسها",
  "Already confirmed": "مؤكد مسبقًا",
  "Enter a number of at least {n}": "أدخل رقمًا لا يقل عن {n}",
}

for (const [k, v] of Object.entries(R4_SUPPORT_AR)) if (!(k in UI_AR)) UI_AR[k] = v
addPatterns([
  [/^Adjustment (ADJ-\d+) · (.+)$/, "بند تسوية $1 · $2"],
  [/^(ADJ-\d+) · Adjustment line added$/, "$1 · تمت إضافة بند التسوية"],
  [/^Moved to (\d{4}-\d{2})$/, "نُقل إلى $1"],
  [/^The (\d{4}-\d{2}) extract is already approved$/, "مستخلص $1 معتمد مسبقًا"],
])
