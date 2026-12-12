/**
 * Round 3 · Part 2 — demo flows written once as data. Drives the in-app Guide panel and the printable guide.
 * Button names are the real labels in the build (shown in **bold**). `doneWhen` ticks a step automatically:
 *   "event:<bus event type>"  — a cross-department event (event-log.ts)
 *   "toast:<text>"            — the confirmation toast the screen shows (substring, case-insensitive)
 * Several matchers can be joined with "|".
 */
import type { DeptId } from "./departments"

export type GuideStep = {
  id: string
  role: string
  app: "web" | "mobile"
  /** Page key in the role's menu (the #hash route). */
  screen: string
  tab?: string
  doEn: string
  doAr: string
  expectEn: string
  expectAr: string
  doneWhen?: string
}
export type GuideScenario = {
  id: string
  dept: DeptId
  titleEn: string
  titleAr: string
  minutes: number
  /** "fresh": Start clears this browser's demo data so the walkthrough starts from the seeded state. */
  seedState: "fresh" | "current"
  goalEn: string
  goalAr: string
  noticeEn: string
  noticeAr: string
  steps: GuideStep[]
}

const s = (id: string, role: string, app: "web" | "mobile", screen: string, doEn: string, doAr: string, expectEn: string, expectAr: string, doneWhen?: string, tab?: string): GuideStep =>
  ({ id, role, app, screen, doEn, doAr, expectEn, expectAr, doneWhen, tab })

/* ───────────── Catering ───────────── */
const lunch: GuideScenario = {
  id: "food-lunch", dept: "food", minutes: 25, seedState: "fresh",
  titleEn: "One lunch, menu to bed", titleAr: "وجبة غداء واحدة من القائمة حتى السرير",
  goalEn: "Follow one lunch from the approved menu options to the tray at the bed, with every food-safety check signed.",
  goalAr: "تتبّع وجبة غداء واحدة من خيارات القائمة المعتمدة حتى وصول الصينية إلى السرير مع توقيع كل فحوص سلامة الغذاء.",
  noticeEn: "Each role only sees its own step. The plan, batches and trays are linked, so every tray can be traced back to its batch and readings.",
  noticeAr: "كل دور يرى خطوته فقط. الخطة والدفعات والصواني مترابطة، لذلك يمكن تتبع كل صينية إلى دفعتها وقراءاتها.",
  steps: [
    s("menu", "Head Chef", "web", "Menus & Recipes", "Open the **Options** tab, choose **Start from the cycle menu**, then **Submit for approval**.", "افتح تبويب **الخيارات**، واختر **البدء من قائمة الدورة**، ثم **إرسال للاعتماد**.", "The options show Submitted and the Clinical Dietitian is notified.", "تظهر الخيارات بحالة مُرسلة ويتم إشعار أخصائي التغذية العلاجية.", "toast:Submitted to the Clinical Dietitian", "options"),
    s("approve", "Clinical Dietitian", "web", "Menus & Recipes", "Review the options and press **Approve**.", "راجع الخيارات واضغط **اعتماد**.", "“Menu options approved — offered to patients”.", "«تم اعتماد خيارات القائمة — متاحة للمرضى».", "toast:Menu options approved", "options"),
    s("start", "Head Chef", "web", "Daily Operation", "Pick **Lunch** and press **Start today**.", "اختر **الغداء** واضغط **بدء اليوم**.", "Today's Daily Catering Operation is created.", "يتم إنشاء عملية الإعاشة اليومية لليوم.", "toast:Daily Catering Operation created"),
    s("round", "Food Server", "mobile", "Menu Round", "Tap a bed, choose a dish and press **Save choice**. For a patient who is away, use **Not collected…** then **Save reason**.", "اضغط على سرير واختر طبقًا ثم **حفظ الاختيار**. للمريض الغائب استخدم **لم يتم الجمع…** ثم **حفظ السبب**.", "The bed shows the saved choice; the round counter goes up.", "يظهر الاختيار المحفوظ على السرير ويزداد عداد الجولة.", "event:menu.selected|toast:selection saved"),
    s("cutoff", "Food Server", "mobile", "Menu Round", "Press **Reach the cut-off now** (demo shortcut for the lunch cut-off time).", "اضغط **الوصول إلى وقت الإغلاق الآن** (اختصار تجريبي لوقت إغلاق الغداء).", "The round closes; patients who did not choose get their diet default.", "تُغلق الجولة ويحصل من لم يختر على الوجبة الافتراضية لحميته.", "event:menu.cutoff_reached"),
    s("demand", "Diet Technician", "web", "Daily Operation", "Press **Load demand**, check the counts, then **Finalize demand**.", "اضغط **تحميل الطلب**، وراجع الأعداد، ثم **اعتماد الطلب**.", "“Demand finalized · Meal Traceability record filed”.", "«تم اعتماد الطلب · تم حفظ سجل تتبع الوجبات».", "toast:Demand finalized"),
    s("release", "Head Chef", "web", "Daily Operation", "Press **Release plan**.", "اضغط **إصدار الخطة**.", "“Plan released” with the production tasks created.", "«تم إصدار الخطة» مع إنشاء مهام الإنتاج.", "toast:Plan released"),
    s("issue", "Food Storekeeper", "web", "Production Board", "Open a batch card and press **Issue ingredients (FEFO)**.", "افتح بطاقة دفعة واضغط **صرف المكونات (الأقرب انتهاءً أولًا)**.", "“Ingredients issued first-expiry-first-out”.", "«تم صرف المكونات حسب الأقرب انتهاءً».", "toast:Ingredients issued"),
    s("cook", "Head Chef", "web", "Production Board", "Open the batch, press **Start preparing**, then **Cooked · send for verification**.", "افتح الدفعة واضغط **بدء التحضير**، ثم **تم الطهي · إرسال للتحقق**.", "The batch moves to Awaiting Verification.", "تنتقل الدفعة إلى بانتظار التحقق.", "toast:Awaiting Verification"),
    s("fss", "Food Safety Specialist", "web", "Production Board", "Enter the core temperature and press **Release batch**.", "أدخل درجة الحرارة الداخلية واضغط **إصدار الدفعة**.", "The batch shows Released.", "تظهر الدفعة بحالة صادرة.", "toast:Released"),
    s("assemble", "Diet Technician", "web", "Trays & Distribution", "Press **Scan & assemble**, then **Confirm scan · assemble** for each tray (or **Scan & assemble all**).", "اضغط **مسح وتجميع** ثم **تأكيد المسح · تجميع** لكل صينية (أو **مسح وتجميع الكل**).", "Each tray shows Assembled.", "تظهر كل صينية بحالة مجمّعة.", "toast:assembled", "trays"),
    s("verify", "Nutrition Supervisor", "web", "Trays & Distribution", "Check the trays and press **Verify** (or **Verify all**).", "راجع الصواني واضغط **تحقق** (أو **تحقق من الكل**).", "The trays show Verified.", "تظهر الصواني بحالة تم التحقق.", "toast:verified", "trays"),
    s("dispatch", "Diet Technician", "web", "Trays & Distribution", "Enter **Hot food at dispatch** (°C) and press **Dispatch trolley**.", "أدخل **حرارة الطعام الساخن عند الإرسال** (°م) واضغط **إرسال العربة**.", "The trolley is dispatched with its temperature recorded.", "يتم إرسال العربة مع تسجيل حرارتها.", "toast:dispatched", "trays"),
    s("deliver", "Food Server", "mobile", "Trays & Distribution", "Press **Arrived on ward**, then **Delivered** or **Not served** for each bed. Add **Feedback**, then **Collect trays**.", "اضغط **الوصول إلى الجناح** ثم **تم التسليم** أو **لم تُقدَّم** لكل سرير. أضف **ملاحظات** ثم **جمع الصواني**.", "Each bed shows Delivered or Not served; the trolley is collected.", "يظهر كل سرير بحالة تم التسليم أو لم تُقدَّم ويتم جمع العربة.", "toast:delivered|toast:collected", "trays"),
    s("ack", "Ward Nurse", "mobile", "Trays & Distribution", "For a tray that was not served, press **Acknowledge undelivered**.", "للصينية التي لم تُقدَّم اضغط **تأكيد عدم التسليم**.", "The tray shows Acknowledged; the lunch is closed.", "تظهر الصينية بحالة تم التأكيد وتُغلق وجبة الغداء.", "toast:acknowledged", "trays"),
  ],
}
const receiving: GuideScenario = {
  id: "food-receiving", dept: "food", minutes: 8, seedState: "current",
  titleEn: "Receiving a delivery", titleAr: "استلام توريد",
  goalEn: "Receive a supplier delivery with temperatures and expiry dates, then have it signed by food safety.",
  goalAr: "استلام توريد من مورد مع درجات الحرارة وتواريخ الانتهاء، ثم توقيعه من سلامة الغذاء.",
  noticeEn: "A chilled line above 5 °C or past its expiry is put on hold and opens a finding automatically.",
  noticeAr: "أي صنف مبرد فوق 5 °م أو منتهي الصلاحية يُوقف ويُفتح له ملاحظة تلقائيًا.",
  steps: [
    s("record", "Food Storekeeper", "web", "Stores & Inventory", "On the **Receive** tab pick today's expected delivery, check each line (°C, expiry) and press **Record delivery**.", "في تبويب **الاستلام** اختر التوريد المتوقع اليوم، وراجع كل صنف (°م والصلاحية) واضغط **تسجيل التوريد**.", "An OPRP-RF-01 record is filed with the lots accepted.", "يُحفظ سجل OPRP-RF-01 مع الدفعات المقبولة.", "toast:lots accepted", "receive"),
    s("fso", "Food Safety Officer", "web", "My Approvals", "Open the receiving record and press **Sign · Food safety officer**.", "افتح سجل الاستلام واضغط **توقيع · مسؤول سلامة الغذاء**.", "The record moves to the Food Safety Section.", "ينتقل السجل إلى قسم سلامة الغذاء."),
    s("section", "Food Safety Section", "web", "My Approvals", "Open the record and press **Sign · Nutrition in-charge**.", "افتح السجل واضغط **توقيع · مسؤول التغذية**.", "The receiving record is Approved.", "يصبح سجل الاستلام معتمدًا."),
  ],
}
const finding: GuideScenario = {
  id: "food-finding", dept: "food", minutes: 10, seedState: "current",
  titleEn: "Failed reading → finding → correction", titleAr: "قراءة غير مطابقة ← ملاحظة ← تصحيح",
  goalEn: "Show that an out-of-limit reading cannot be ignored: it becomes a finding that must be corrected and verified.",
  goalAr: "إظهار أن القراءة خارج الحد لا يمكن تجاهلها: تتحول إلى ملاحظة يجب تصحيحها والتحقق منها.",
  noticeEn: "Send for verification stays disabled until a repeat reading is within the limit.",
  noticeAr: "يبقى زر الإرسال للتحقق معطلًا حتى تكون القراءة المكررة ضمن الحد.",
  steps: [
    s("submit", "Head Chef", "web", "My Tasks", "Open a temperature form from **My forms today**, enter one reading outside the limit and submit it.", "افتح نموذج حرارة من **نماذجي اليوم**، وأدخل قراءة خارج الحد وأرسل النموذج.", "A finding is raised for the out-of-limit reading.", "تُفتح ملاحظة للقراءة خارج الحد."),
    s("correct", "Head Chef", "web", "Today", "On the **corrective actions to close** card press **Open**, then **Start correction**, record a repeat reading within the limit and press **Send for verification**.", "في بطاقة **إجراءات تصحيحية للإغلاق** اضغط **فتح** ثم **بدء التصحيح**، وسجّل قراءة مكررة ضمن الحد ثم اضغط **إرسال للتحقق**.", "The finding is sent to the verifier.", "تُرسل الملاحظة إلى المتحقق.", "toast:under correction|toast:sent to"),
    s("close", "Food Safety Specialist", "web", "Corrective Actions", "Open the finding, add a comment and press **Verify & close**.", "افتح الملاحظة وأضف تعليقًا واضغط **تحقق وإغلاق**.", "The finding is verified and closed.", "يتم التحقق من الملاحظة وإغلاقها.", "toast:verified and closed"),
  ],
}
const extract: GuideScenario = {
  id: "food-extract", dept: "food", minutes: 15, seedState: "current",
  titleEn: "Month end: extract to payment certificate", titleAr: "نهاية الشهر: من المستخلص إلى شهادة الدفع",
  goalEn: "Sign the monthly catering extract through every signer until the payment certificate is issued.",
  goalAr: "توقيع مستخلص الإعاشة الشهري من جميع الموقعين حتى إصدار شهادة الدفع.",
  noticeEn: "Each signature is made by its own role. The counts must match the verified days, and the Executive Director signs only above the threshold.",
  noticeAr: "كل توقيع يتم بدوره الخاص. يجب أن تطابق الأعداد الأيام المتحقق منها، ويوقّع المدير التنفيذي فقط فوق الحد.",
  steps: [
    s("prepare", "Contractor Accountant", "web", "Extract", "Press **Pull verified days**, check the lines and press **Sign as Prepared by**.", "اضغط **سحب الأيام المتحقق منها**، وراجع البنود واضغط **توقيع كمُعد**.", "The extract moves to the Contractor Project Manager.", "ينتقل المستخلص إلى مدير مشروع المقاول.", "toast:signed"),
    s("submit", "Contractor Project Manager", "web", "Extract", "Press **Sign as Submitted by**.", "اضغط **توقيع كمُقدِّم**.", "The extract is submitted; the Support Services Accountant and Director are notified.", "يُقدَّم المستخلص ويتم إشعار محاسب ومدير الخدمات المساندة.", "event:extract.submitted"),
    s("counts", "Food Safety Section", "web", "Extract", "Check the counts against the verified days and press **Sign as Counts verified**.", "طابق الأعداد مع الأيام المتحقق منها واضغط **توقيع كتحقق من الأعداد**.", "The extract moves to the Head of F&N.", "ينتقل المستخلص إلى رئيس قسم الأغذية والتغذية.", "toast:signed"),
    s("certify", "KFMC Head of F&N Section", "web", "Extract", "Press **Sign as Certified**.", "اضغط **توقيع كمُصادِق**.", "The completion certificate is issued; the extract goes to Support Services.", "تصدر شهادة الإنجاز وينتقل المستخلص إلى الخدمات المساندة.", "toast:signed"),
    s("check", "Support Services Accountant", "web", "Extract", "Check the totals and press **Sign as Checked**.", "راجع الإجماليات واضغط **توقيع كمُدقِّق**.", "The extract moves to the Support Services Director.", "ينتقل المستخلص إلى مدير الخدمات المساندة.", "toast:signed"),
    s("director", "Support Services Director", "web", "Extract", "Press **Sign as Approved**.", "اضغط **توقيع كمعتمِد**.", "Below the threshold the extract is approved and the payment certificate appears; above it, it goes to the Executive Director.", "تحت الحد يُعتمد المستخلص وتظهر شهادة الدفع؛ فوقه ينتقل إلى المدير التنفيذي.", "toast:Extract"),
    s("exec", "Executive Director of Operations", "web", "Extract", "Only above the threshold: press **Sign as Approved**.", "فقط فوق الحد: اضغط **توقيع كمعتمِد**.", "The payment certificate is issued and the month is locked.", "تصدر شهادة الدفع ويُقفل الشهر.", "toast:approved"),
  ],
}

/* ───────────── Housing ───────────── */
const accommodation: GuideScenario = {
  id: "housing-accommodation", dept: "housing", minutes: 20, seedState: "fresh",
  titleEn: "Accommodation, request to keys", titleAr: "السكن: من الطلب حتى المفاتيح",
  goalEn: "Take one accommodation request through the five signatures, make-ready, key handover and the movement to HR.",
  goalAr: "تمرير طلب سكن واحد عبر التوقيعات الخمسة والتجهيز وتسليم المفاتيح والحركة إلى الموارد البشرية.",
  noticeEn: "Every signature is stamped with name and time on the official form, and the movement reaches HR without re-typing.",
  noticeAr: "كل توقيع يُختم بالاسم والوقت على النموذج الرسمي، وتصل الحركة إلى الموارد البشرية دون إعادة إدخال.",
  steps: [
    s("create", "Housing Coordinator", "web", "Requests", "Press **+ Accommodation**, fill the resident's details and press **Sign & submit**.", "اضغط **+ سكن**، واملأ بيانات الساكن ثم **توقيع وإرسال**.", "The request is submitted and the Housing Supervisor is notified.", "يُرسل الطلب ويتم إشعار مشرف الإسكان.", "toast:submitted"),
    s("recommend", "Housing Supervisor", "web", "Requests", "Open the request and press **Recommend**.", "افتح الطلب واضغط **توصية**.", "Recommended; the Planning Unit Head is notified.", "تمت التوصية ويتم إشعار رئيس وحدة التخطيط.", "toast:recommended"),
    s("plan", "Planning Unit Head", "web", "Requests", "Choose **Accommodate**, pick a unit and press **Sign recommendation**.", "اختر **تسكين**، وحدد وحدة واضغط **توقيع التوصية**.", "The request shows Accommodate with the planned unit.", "يظهر الطلب بحالة تسكين مع الوحدة المخططة.", "toast:Accommodate"),
    s("hprr", "HPRR Dept. Chairperson", "web", "Requests", "Press **Approve**.", "اضغط **اعتماد**.", "Approved; the Housing Coordinator assigns the unit.", "تم الاعتماد ويقوم منسق الإسكان بتخصيص الوحدة.", "toast:approved"),
    s("assign", "Housing Coordinator", "web", "Requests", "Complete Form 8.15 and press **Assign unit · send for final approval**.", "أكمل النموذج 8.15 واضغط **تخصيص الوحدة · إرسال للاعتماد النهائي**.", "The unit is assigned and sent for final approval.", "يتم تخصيص الوحدة وإرسالها للاعتماد النهائي.", "toast:unit assigned"),
    s("admin", "Housing Admin. Chairperson", "web", "Requests", "Press **Approve & send copies**.", "اضغط **اعتماد وإرسال النسخ**.", "Approved; a make-ready task goes to the Maintenance Supervisor.", "تم الاعتماد وتُرسل مهمة تجهيز إلى مشرف الصيانة.", "toast:make-ready"),
    s("ready", "Maintenance Supervisor", "web", "Unit Work", "On **Make-ready**, tick the checklist, add photos and press **Unit ready · sign checklist**.", "في **التجهيز** حدد بنود القائمة وأضف الصور ثم اضغط **الوحدة جاهزة · توقيع القائمة**.", "The unit is ready and the handover is unlocked.", "تصبح الوحدة جاهزة ويُفتح التسليم.", "toast:handover unlocked"),
    s("keys", "Resident", "mobile", "Requests", "Open the request, tick the pledge and press **Sign & receive keys**.", "افتح الطلب، وحدد التعهد ثم اضغط **توقيع واستلام المفاتيح**.", "Signed; the Housing Supervisor countersigns.", "تم التوقيع ويقوم مشرف الإسكان بالتوقيع المقابل.", "toast:countersign"),
    s("countersign", "Housing Supervisor", "web", "Requests", "Press **Countersign & complete**.", "اضغط **توقيع مقابل وإكمال**.", "Completed; the resident is moved in and the Movement Log has a new entry.", "اكتمل الطلب وتم تسكين الساكن وأُضيف قيد في سجل الحركات.", "event:housing.movement_completed"),
    s("tohr", "Housing Coordinator", "web", "Movements", "Press **Send to HR** on the new movement.", "اضغط **إرسال إلى الموارد البشرية** على الحركة الجديدة.", "“1 name sent to HR”.", "«تم إرسال اسم واحد إلى الموارد البشرية».", "toast:sent to HR"),
    s("hr", "HR / Recruitment Office", "web", "HR Inbox", "Under **To acknowledge**, press **Acknowledge**.", "في **بانتظار التأكيد** اضغط **تأكيد**.", "“1 record acknowledged”.", "«تم تأكيد سجل واحد».", "toast:acknowledged"),
  ],
}
const relocation: GuideScenario = {
  id: "housing-override", dept: "housing", minutes: 12, seedState: "current",
  titleEn: "Relocation with a rule override", titleAr: "نقل سكن مع تجاوز قاعدة",
  goalEn: "Show that a unit outside the rules can only be given with an override approved by the Support Services Director.",
  goalAr: "إظهار أن الوحدة المخالفة للقواعد لا تُمنح إلا بتجاوز يعتمده مدير الخدمات المساندة.",
  noticeEn: "Planning cannot choose an ineligible unit; only the HPRR Chairperson can request the override, and the reason is logged.",
  noticeAr: "لا يمكن للتخطيط اختيار وحدة غير مؤهلة؛ فقط رئيس قسم HPRR يطلب التجاوز ويُسجَّل السبب.",
  steps: [
    s("request", "Resident", "mobile", "Dashboard", "Press **Request relocation**, fill the reason and press **Sign & submit**.", "اضغط **طلب نقل**، واكتب السبب ثم **توقيع وإرسال**.", "The request is submitted to the Housing Supervisor.", "يُرسل الطلب إلى مشرف الإسكان.", "toast:submitted"),
    s("recommend", "Housing Supervisor", "web", "Requests", "Open the request and press **Recommend**.", "افتح الطلب واضغط **توصية**.", "Recommended; the Planning Unit Head is notified.", "تمت التوصية ويتم إشعار رئيس وحدة التخطيط.", "toast:recommended"),
    s("plan", "Planning Unit Head", "web", "Requests", "Choose **Relocate**, pick an eligible unit and press **Sign recommendation**.", "اختر **نقل**، وحدد وحدة مؤهلة ثم **توقيع التوصية**.", "The request goes to the HPRR Chairperson.", "ينتقل الطلب إلى رئيس قسم HPRR.", "toast:Relocate"),
    s("override", "HPRR Dept. Chairperson", "web", "Requests", "Tick **Show all (override)**, pick a unit marked Blocked, write the override reason and press **Request override from the SS Director**.", "حدد **عرض الكل (تجاوز)**، واختر وحدة محظورة، واكتب سبب التجاوز ثم **طلب تجاوز من مدير الخدمات المساندة**.", "The override request is sent to the Support Services Director.", "يُرسل طلب التجاوز إلى مدير الخدمات المساندة.", "event:override.requested"),
    s("ssd", "Support Services Director", "web", "My Work", "In **My Work**, open the override and press **Approve**.", "في **أعمالي** افتح التجاوز واضغط **اعتماد**.", "Approved; the HPRR Chairperson is notified.", "تم الاعتماد ويتم إشعار رئيس قسم HPRR.", "toast:approved"),
    s("again", "HPRR Dept. Chairperson", "web", "Requests", "Select the same unit and reason again and press **Request override from the SS Director**.", "اختر نفس الوحدة والسبب مرة أخرى واضغط **طلب تجاوز من مدير الخدمات المساندة**.", "The request is approved with an Override pill and goes to the Housing Coordinator.", "يُعتمد الطلب مع شارة تجاوز وينتقل إلى منسق الإسكان.", "toast:approved"),
  ],
}
const evacuation: GuideScenario = {
  id: "housing-evacuation", dept: "housing", minutes: 15, seedState: "current",
  titleEn: "Evacuation with damage and an unpaid bill", titleAr: "إخلاء مع تلفيات وفاتورة غير مدفوعة",
  goalEn: "Show that a resident cannot be cleared while a utility bill is unpaid, and how a damage charge is waived.",
  goalAr: "إظهار أنه لا يمكن إخلاء طرف الساكن مع وجود فاتورة غير مدفوعة، وكيف يتم الإعفاء من قيمة التلفيات.",
  noticeEn: "The clearance stays blocked with the reason on screen until the bill is paid; the damage value travels with the movement to HR.",
  noticeAr: "يبقى إخلاء الطرف محظورًا مع ظهور السبب حتى تُدفع الفاتورة، وتنتقل قيمة التلفيات مع الحركة إلى الموارد البشرية.",
  steps: [
    s("request", "Resident", "mobile", "Dashboard", "Press **Evacuate my unit** and **Sign & submit**.", "اضغط **إخلاء وحدتي** ثم **توقيع وإرسال**.", "The Maintenance Supervisor is notified to inspect.", "يتم إشعار مشرف الصيانة بالفحص.", "toast:submitted"),
    s("inspect", "Maintenance Supervisor", "web", "Unit Work", "On **Evacuation inspections (8.3)** mark an item **Damaged** and press **Sign inspection**.", "في **فحوص الإخلاء (8.3)** حدد عنصرًا **تالف** واضغط **توقيع الفحص**.", "The request shows the damage value in SAR.", "يظهر الطلب مع قيمة التلفيات بالريال.", "toast:inspected"),
    s("blocked", "Housing Supervisor", "web", "Requests", "Open the request: **Sign clearance** is disabled.", "افتح الطلب: زر **توقيع إخلاء الطرف** معطل.", "A red banner says it is not cleared until the utility bill is paid.", "يظهر شريط أحمر بأنه لن يتم إخلاء الطرف حتى تُدفع الفاتورة."),
    s("pay", "Housing Supervisor", "web", "Utilities", "Filter **Unpaid** and press **Mark paid** on the resident's bill.", "صفِّ **غير مدفوع** واضغط **تحديد كمدفوع** على فاتورة الساكن.", "The bill is marked paid.", "يتم تحديد الفاتورة كمدفوعة.", "toast:marked paid"),
    s("clear", "Housing Supervisor", "web", "Requests", "Open the request and press **Sign clearance**.", "افتح الطلب واضغط **توقيع إخلاء الطرف**.", "The request is cleared.", "يتم إخلاء الطرف.", "toast:cleared"),
    s("endorse", "Resident", "mobile", "Requests", "Tick the endorsement and press **Sign & complete**.", "حدد الإقرار واضغط **توقيع وإكمال**.", "Completed; the unit goes to make-ready and the clearance travels with the movement.", "اكتمل الطلب وتنتقل الوحدة إلى التجهيز ويُرسل إخلاء الطرف مع الحركة.", "event:housing.movement_completed"),
    s("waiver", "HPRR Dept. Chairperson", "web", "Requests", "Open the closed request, write the reason and press **Request waiver from the SS Director**.", "افتح الطلب المغلق واكتب السبب ثم **طلب إعفاء من مدير الخدمات المساندة**.", "The waiver is sent to the Support Services Director.", "يُرسل الإعفاء إلى مدير الخدمات المساندة.", "event:override.requested"),
    s("approve", "Support Services Director", "web", "My Work", "In **My Work**, open the waiver and press **Approve**.", "في **أعمالي** افتح الإعفاء واضغط **اعتماد**.", "The clearance reads “waived by the SS Director” and HR is notified.", "يظهر في إخلاء الطرف «تم الإعفاء من مدير الخدمات المساندة» ويتم إشعار الموارد البشرية.", "toast:approved"),
  ],
}
const repair: GuideScenario = {
  id: "housing-repair", dept: "housing", minutes: 8, seedState: "current",
  titleEn: "Resident repair request", titleAr: "طلب إصلاح من الساكن",
  goalEn: "A resident reports a fault, the Service Desk fixes it and the resident confirms and rates the work.",
  goalAr: "يبلغ الساكن عن عطل، ويصلحه مكتب الخدمة، ثم يؤكد الساكن ويقيّم العمل.",
  noticeEn: "The Housing request and the Service Desk work order stay linked; the rating feeds the maintenance contractor's score.",
  noticeAr: "يبقى طلب الإسكان وأمر العمل في مكتب الخدمة مترابطين، ويدخل التقييم في درجة مقاول الصيانة.",
  steps: [
    s("report", "Resident", "mobile", "Maintenance", "Press **New maintenance request**, pick a category and press **Submit**.", "اضغط **طلب صيانة جديد**، واختر الفئة ثم **إرسال**.", "A work order appears in the Service Desk.", "يظهر أمر عمل في مكتب الخدمة.", "event:maintenance.requested"),
    s("assign", "Support Coordinator", "web", "Service Desk", "Press **Assign** on the work order, choose the technician and press **Assign**.", "اضغط **إسناد** على أمر العمل، واختر الفني ثم **إسناد**.", "The work order is assigned.", "يتم إسناد أمر العمل.", "toast:assigned to"),
    s("fix", "Support Technician", "mobile", "Service Desk", "Press **Start work**, describe what was done and press **Complete**.", "اضغط **بدء العمل**، واكتب ما تم ثم **إكمال**.", "Completed and sent for verification; the Housing request is updated.", "اكتمل وأُرسل للتحقق وتم تحديث طلب الإسكان.", "toast:completed"),
    s("rate", "Resident", "mobile", "Maintenance", "Give stars and press **Confirm fixed & close**.", "امنح النجوم واضغط **تأكيد الإصلاح والإغلاق**.", "The request is closed.", "يُغلق الطلب.", "toast:closed"),
  ],
}

/* ───────────── Housekeeping ───────────── */
const daily: GuideScenario = {
  id: "hk-daily", dept: "housekeeping", minutes: 15, seedState: "current",
  titleEn: "Daily cleaning: shift plan to signed checklist", titleAr: "التنظيف اليومي: من خطة المناوبة إلى القائمة الموقعة",
  goalEn: "Plan the shift, have a cleaner finish a task with photos, then sign the official checklist up the chain to KFMC.",
  goalAr: "تخطيط المناوبة، وإنجاز عامل النظافة لمهمة بالصور، ثم توقيع القائمة الرسمية عبر السلسلة حتى المدينة.",
  noticeEn: "Cleaners prove their work with photos; the official checklist carries four named signatures, from Team Leader to the KFMC Section Head.",
  noticeAr: "يثبت عمال النظافة عملهم بالصور، وتحمل القائمة الرسمية أربعة توقيعات بالأسماء من قائد الفريق حتى رئيس القسم في المدينة.",
  steps: [
    s("plan", "Supervisor", "web", "Shift Planning", "Press **New shift plan**, check coverage, then **Review & publish** and **Publish to handhelds**.", "اضغط **خطة مناوبة جديدة**، وراجع التغطية ثم **مراجعة ونشر** و**نشر إلى الأجهزة**.", "The plan is Published and sent to the workers' phones.", "تُنشر الخطة وتُرسل إلى هواتف العمال.", "toast:published"),
    s("task", "Cleaner", "mobile", "Dashboard", "Open a task, press **Verify & start task**, **Take photo** for each step, then **Submit for review**.", "افتح مهمة واضغط **تحقق وابدأ المهمة**، ثم **التقاط صورة** لكل خطوة، ثم **إرسال للمراجعة**.", "The task shows Awaiting review.", "تظهر المهمة بحالة بانتظار المراجعة.", "toast:Pending review"),
    s("accept", "Supervisor", "web", "Photo Review", "Check the photos and press **Accept task**.", "راجع الصور واضغط **قبول المهمة**.", "The task is Completed and the cleaner is notified.", "تكتمل المهمة ويتم إشعار العامل.", "toast:Completed|toast:accepted"),
    s("checklist", "Team Leader", "web", "Official Checklists", "On **Today**, open the ward checklist, fill it and press **Submit**.", "في **اليوم** افتح قائمة الجناح واملأها ثم اضغط **إرسال**.", "The checklist is submitted to the Supervisor.", "تُرسل القائمة إلى المشرف.", "toast:submitted to Supervisor"),
    s("checked", "Supervisor", "web", "Official Checklists", "On **My sign-offs**, open it and press **Sign · Checked by**.", "في **توقيعاتي** افتحها واضغط **توقيع · تم الفحص بواسطة**.", "Signed and sent to the General Supervisor.", "تم التوقيع والإرسال إلى المشرف العام.", "toast:signed"),
    s("reviewed", "General Supervisor", "web", "Official Checklists", "Press **Sign · Reviewed by**.", "اضغط **توقيع · تمت المراجعة بواسطة**.", "Signed and sent to the Housekeeping Section Head.", "تم التوقيع والإرسال إلى رئيس قسم النظافة.", "toast:signed"),
    s("approved", "Housekeeping Section Head", "web", "Official Checklists", "Press **Sign · Approved by**.", "اضغط **توقيع · تم الاعتماد بواسطة**.", "“Approved — full chain signed”.", "«معتمد — اكتملت سلسلة التوقيعات».", "toast:approved"),
  ],
}
const discharge: GuideScenario = {
  id: "hk-discharge", dept: "housekeeping", minutes: 12, seedState: "current",
  titleEn: "Discharge to ready room", titleAr: "من خروج المريض إلى غرفة جاهزة",
  goalEn: "Turn a discharged room into a verified, ready room, with UV for isolation rooms.",
  goalAr: "تحويل غرفة بعد خروج المريض إلى غرفة جاهزة ومتحقق منها، مع الأشعة فوق البنفسجية لغرف العزل.",
  noticeEn: "The nurse cannot confirm the room ready until the clean is verified; Catering cancels the patient's next meals at discharge.",
  noticeAr: "لا يمكن للممرضة تأكيد جاهزية الغرفة قبل التحقق من التنظيف، وتلغي الإعاشة وجبات المريض التالية عند الخروج.",
  steps: [
    s("discharge", "Charge Nurse", "web", "Room Readiness", "Pick a room and press **Simulate discharge (no HIS integration)**.", "اختر غرفة واضغط **محاكاة الخروج (بدون ربط HIS)**.", "The room shows Discharged – cleaning pending; a terminal-clean task is created.", "تظهر الغرفة بحالة خرج – بانتظار التنظيف وتُنشأ مهمة تنظيف نهائي.", "toast:Discharge recorded"),
    s("uv", "Infection Control Practitioner", "web", "Room Readiness", "For an isolation room, write the reason and press **Request UV disinfection**.", "لغرفة العزل، اكتب السبب واضغط **طلب التطهير بالأشعة فوق البنفسجية**.", "A UV task goes to the Disinfection Technician.", "تُرسل مهمة الأشعة إلى فني التطهير.", "toast:UV disinfection requested"),
    s("clean", "Team Leader", "web", "Official Checklists", "Open the terminal-clean form for the room and press **Submit**.", "افتح نموذج التنظيف النهائي للغرفة واضغط **إرسال**.", "The room shows Cleaned – awaiting verification.", "تظهر الغرفة بحالة نُظفت – بانتظار التحقق.", "toast:submitted"),
    s("uvdone", "Disinfection Technician", "web", "Official Checklists", "Open the HK-UV-01 form, fill the cycle and press **Submit**.", "افتح نموذج HK-UV-01، واملأ الدورة ثم اضغط **إرسال**.", "The UV record goes to the Supervisor.", "يُرسل سجل الأشعة إلى المشرف.", "toast:submitted"),
    s("verify", "Supervisor", "web", "Official Checklists", "On **My sign-offs**, press **Sign · Checked by**.", "في **توقيعاتي** اضغط **توقيع · تم الفحص بواسطة**.", "The room shows Verified – awaiting nurse.", "تظهر الغرفة بحالة تم التحقق – بانتظار الممرضة.", "toast:signed"),
    s("ready", "Charge Nurse", "web", "Room Readiness", "Press **Confirm room ready**.", "اضغط **تأكيد جاهزية الغرفة**.", "The room shows Ready.", "تظهر الغرفة بحالة جاهزة.", "toast:confirmed ready"),
  ],
}
const returned: GuideScenario = {
  id: "hk-returned", dept: "housekeeping", minutes: 6, seedState: "current",
  titleEn: "Returned checklist and correction", titleAr: "إعادة قائمة وتصحيحها",
  goalEn: "A signer returns a checklist with a comment; the owner corrects and resubmits it.",
  goalAr: "يعيد الموقّع القائمة مع تعليق، ويصححها صاحبها ويعيد إرسالها.",
  noticeEn: "The earlier version is kept, so the audit trail shows what was changed and why.",
  noticeAr: "يتم الاحتفاظ بالنسخة السابقة، فيظهر سجل التدقيق ما تم تغييره ولماذا.",
  steps: [
    s("return", "Supervisor", "web", "Official Checklists", "On **My sign-offs**, open a checklist, write a comment and press **Return**.", "في **توقيعاتي** افتح قائمة واكتب تعليقًا ثم اضغط **إعادة**.", "Returned for correction; a correction task is created for the owner.", "أُعيدت للتصحيح وأُنشئت مهمة تصحيح لصاحبها.", "toast:returned"),
    s("fix", "Team Leader", "web", "Official Checklists", "Open the Returned checklist, press **Correct & resubmit**, fix it and press **Submit**.", "افتح القائمة المعادة واضغط **تصحيح وإعادة الإرسال**، ثم صححها واضغط **إرسال**.", "Resubmitted to the Supervisor; the correction task is completed.", "أُعيد إرسالها إلى المشرف واكتملت مهمة التصحيح.", "toast:submitted to Supervisor"),
  ],
}

/* ───────────── Support Services ───────────── */
const workOrder: GuideScenario = {
  id: "ss-workorder", dept: "executive", minutes: 10, seedState: "current",
  titleEn: "Work order from any department", titleAr: "أمر عمل من أي قسم",
  goalEn: "Raise a request, assign it, complete it with evidence, verify it and let the requester rate it.",
  goalAr: "رفع طلب وإسناده وإنجازه بالأدلة والتحقق منه ثم تقييمه من مقدم الطلب.",
  noticeEn: "Response times and ratings feed the contractor scorecard automatically.",
  noticeAr: "تدخل أوقات الاستجابة والتقييمات في بطاقة أداء المقاول تلقائيًا.",
  steps: [
    s("raise", "Supervisor", "web", "Service Desk", "Press **New request**, choose **Support Services** under **Send to**, describe the problem and press **Send request**.", "اضغط **طلب جديد**، واختر **الخدمات المساندة** في **إرسال إلى**، وصف المشكلة ثم **إرسال الطلب**.", "“Request sent to Support Services”.", "«تم إرسال الطلب إلى الخدمات المساندة».", "toast:Request sent"),
    s("assign", "Support Coordinator", "web", "Service Desk", "Press **Assign** on the new item, choose a technician and press **Assign**.", "اضغط **إسناد** على البند الجديد، واختر فنيًا ثم **إسناد**.", "The work order is assigned.", "يتم إسناد أمر العمل.", "toast:assigned to"),
    s("complete", "Support Technician", "mobile", "Service Desk", "Press **Start work**, describe what was done, add a photo and press **Complete**.", "اضغط **بدء العمل**، واكتب ما تم وأضف صورة ثم **إكمال**.", "Completed and sent for verification.", "اكتمل وأُرسل للتحقق.", "toast:completed"),
    s("verify", "Support Coordinator", "web", "Service Desk", "Press **Verify work**.", "اضغط **التحقق من العمل**.", "Verified; the requester is asked to confirm.", "تم التحقق ويُطلب من مقدم الطلب التأكيد.", "toast:verified"),
    s("rate", "Supervisor", "web", "Service Desk", "Give stars and press **Rate & close**.", "امنح النجوم واضغط **تقييم وإغلاق**.", "The work order is closed.", "يُغلق أمر العمل.", "toast:closed"),
    s("score", "Support Services Director", "web", "Scorecards", "Open **Scorecards** and find the maintenance contractor.", "افتح **بطاقات الأداء** وابحث عن مقاول الصيانة.", "“Completed within SLA” and the repair rating include the new work order.", "يتضمن «مكتمل ضمن مستوى الخدمة» وتقييم الإصلاح أمر العمل الجديد."),
  ],
}
const penalty: GuideScenario = {
  id: "ss-penalty", dept: "executive", minutes: 8, seedState: "current",
  titleEn: "Finding to penalty line", titleAr: "من الملاحظة إلى بند الغرامة",
  goalEn: "Raise a finding on a contractor and turn it into a penalty line on the month's extract.",
  goalAr: "تسجيل ملاحظة على مقاول وتحويلها إلى بند غرامة في مستخلص الشهر.",
  noticeEn: "A confirmed penalty line is deducted on the extract; a waiver needs the Support Services Director.",
  noticeAr: "يُخصم بند الغرامة المؤكد من المستخلص، ويحتاج الإعفاء إلى مدير الخدمات المساندة.",
  steps: [
    s("raise", "Quality / Infection Control Officer", "web", "Findings", "Press **+ Raise a finding**, fill it and press **Raise**.", "اضغط **+ تسجيل ملاحظة**، واملأها ثم **تسجيل**.", "“Finding raised · owner notified”.", "«تم تسجيل الملاحظة · تم إشعار المسؤول».", "toast:Finding raised"),
    s("line", "Quality / Infection Control Officer", "web", "Findings", "In the Penalty column press **Penalty line**, then **Draft line**.", "في عمود الغرامة اضغط **بند غرامة** ثم **مسودة البند**.", "A draft penalty line is added to this month's extract.", "يُضاف بند غرامة كمسودة إلى مستخلص هذا الشهر.", "toast:drafted"),
    s("confirm", "Support Services Accountant", "web", "Penalties", "Open the line and press **Confirm**.", "افتح البند واضغط **تأكيد**.", "The line is Confirmed and deducted on the extract.", "يصبح البند مؤكدًا ويُخصم من المستخلص.", "toast:confirmed"),
  ],
}
const docs: GuideScenario = {
  id: "ss-docs", dept: "executive", minutes: 6, seedState: "current",
  titleEn: "Contract and documents", titleAr: "العقد والمستندات",
  goalEn: "Add a contract and a contractor document, and see the expiry alert.",
  goalAr: "إضافة عقد ومستند للمقاول، ومشاهدة تنبيه انتهاء الصلاحية.",
  noticeEn: "An expired document blocks the contractor's extract submission, with the reason shown.",
  noticeAr: "المستند المنتهي يمنع تقديم مستخلص المقاول مع إظهار السبب.",
  steps: [
    s("contract", "Contract Administrator", "web", "Contracts", "Press **Add contract**, fill it and press **Add**.", "اضغط **إضافة عقد**، واملأه ثم **إضافة**.", "The contract is added.", "تمت إضافة العقد.", "toast:Added"),
    s("doc", "Contract Administrator", "web", "Documents & Expiry", "Press **Add document**, choose a file, set an expiry date within 10 days and press **Add**.", "اضغط **إضافة مستند**، واختر ملفًا وحدد تاريخ انتهاء خلال 10 أيام ثم **إضافة**.", "The document appears under Expiring within 14 days.", "يظهر المستند ضمن «ينتهي خلال 14 يومًا».", "toast:Added"),
    s("alert", "Contract Administrator", "web", "Documents & Expiry", "Look at the **Expiry alert** column.", "انظر إلى عمود **تنبيه الانتهاء**.", "It shows “Expires in N days”; once expired, the extract submission is blocked.", "يظهر «ينتهي خلال N أيام»، وبعد انتهائه يُمنع تقديم المستخلص."),
  ],
}

export const SCENARIOS: GuideScenario[] = [daily, discharge, returned, lunch, receiving, finding, extract, accommodation, relocation, evacuation, repair, workOrder, penalty, docs]
export const scenariosFor = (dept: DeptId) => SCENARIOS.filter((x) => x.dept === dept)
