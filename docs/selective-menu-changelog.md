# Catering — Patient Menu Selection (selective menu)

All dishes, cut-off times, the buffer % and the patient data are samples (**Pending KFMC confirmation**).

## 1. Menu options builder — Done
- **Menus & Recipes → Menu options**: one menu day per cycle day × meal, grouped by course (Main, Side, Soup/Salad, Dessert, Drink), each with "choose N".
- Each dish chip shows its texture, how many diets may have it, its allergens, and a ★ default.
- A diet coverage table shows the options each diet sees in each course.
- The Head Chef can save a draft and submit it. The Clinical Dietitian approves it, or returns it with a comment. Both steps send notifications.
- Patients are offered only approved days. The screen is labelled "Sample — pending KFMC menu".

## 2. Who chooses — Done
- **Food Server**: menu round on mobile. Bed cards show only the dishes allowed for the patient's diet that are free of the patient's allergens.
- **Ward Nurse**: can choose on behalf of the patient.
- **Clinical Dietitian**: override after the cut-off, with a required clinical reason.
- **Patient QR page** (`#patient-menu?room=…&mrn=…`): behind the "Patient self-service" flag in Food Settings, with an EN/AR toggle.
- **Partial**: the bed link is shown, but no QR image is generated.

## 3. Cut-off and what follows
- **Done**: cut-offs per meal are set in Food Settings (Breakfast 20:00 the evening before, Lunch 10:00, Dinner 15:00, Iftar/Sahoor). Selections lock after the cut-off.
- **Done**: when a meal reaches its cut-off:
  - patients with no choice get the diet default;
  - the not-collected reason is filed on F&N-SMR, one record per ward;
  - the Nutrition Supervisor is notified.
- **Done**:
  - A diet change after the cut-off replaces any dish no longer allowed with the course default. The Food Server and Nutrition Supervisor are notified.
  - NPO or discharge removes the selection ("Not eligible").
- **Partial**:
  - The default is one dish per course, filtered by diet. It is not a separate default menu per diet.
  - Companion meals have their own selection and are counted in demand and batches, but they get no separate tray.
- **Deferred**: new admissions after the cut-off, because the portal has no admission feature yet.

## 4. Live selection worklist — Done
- **Patients & Diets → Selective menu** shows per meal:
  - a cut-off countdown;
  - per-ward counters with a progress bar against the 80% target;
  - a table with Bed, Patient, Diet, Allergies, Status, Chosen dishes, Chosen by and Time.
- The Nutrition Supervisor can chase a ward.
- Kitchen roles have read-only access.
- In demo mode, "Reach the cut-off now" and "Reopen the round" let you run the flow without waiting for the clock.

## 5. Demand and production — Done
- Daily Operation shows demand **by diet** and **by dish**.
- Finalize stays disabled until the menu round has closed.
- Batches are the finalized counts plus the buffer %.
- Production cards show "from N patient choices + M defaults".

## 6. Trays and tray line
- **Done**:
  - Each tray carries only that patient's dishes.
  - The tray-line scan checks the selection, diet and allergies. A mismatch blocks the tray and opens a corrective action: Critical for an allergy, otherwise Major.
- **Done**: optional 3-question feedback per tray (temperature, taste, quantity), recorded by the Food Server.
- **Done**: the daily report adds:
  - selection rate;
  - % of diet defaults;
  - top chosen dishes;
  - not-collected reasons;
  - not served per dish;
  - patient feedback.
- **Partial**:
  - Waste per dish uses portions not served as a proxy. No plate-waste weighing is captured.
  - Feedback does not yet feed the inspection or evaluation forms.
- Extract counts are unchanged.

## 7. Roles — Done
- The menu round is done by the Food Server and Nutrition Supervisor.
- The Ward Nurse can choose on behalf of a patient.
- The Clinical Dietitian approves menus and can override.
- The Head Chef builds the menu options.
- Kitchen roles (Head Chef, Diet Technician and others) can never change a diet or a selection.

## 8. Events and audit — Done
- New events: `menu.selected`, `menu.defaulted`, `menu.cutoff_reached` and `menu.selection_invalidated`.
- When the plan is released, each selection is linked to its tray, and the audit log records it as "Selections linked".

## Arabic / RTL — Done
All new strings are in `i18n-ui-ar.ts`, and the patient page has its own EN/AR toggle.
