# Catering — improvement pass 2

All times, prices, minimums, products and thresholds are samples (**Pending KFMC confirmation**). They can be changed in Food Settings.

## A. Fix and simplify

**1. Storekeeper tasks — Done**
- **Issue tasks:** Release plan creates one "Issue ingredients · dish · meal" task per batch.
  - Each one goes to the Food Storekeeper's My forms today and Today.
  - Due = the meal's cooking start minus the issue lead time (60 min). Both are set in Food Settings.
  - "Issue ingredients (FEFO)" on the batch closes the task.
- **Receiving tasks:** each expected delivery becomes a receiving task. The sample supplier schedule is Al-Watania Poultry 07:00, Al-Watania Farms 07:30 and Gulf Dairy Co. 08:00.
  - Receiving offers a one-tap "Expected today" fill for each delivery.
  - Recording the delivery closes its task.

**2. Role menus — Done**
- Each catering role sees only the screens in the table. Calendar and Service Desk stay for every web role.
- Any other route redirects to the role's home screen, whether typed in the address bar or left in the hash.
- Food Safety Records is off most menus, but a record opened from Today, a task, a sign-off or a notification still opens.
- The Food Safety Section keeps Forms (the form builder), because it is the form administrator.
- The Food Safety Section verifies the day from a "Verify the day" card on Today, since the Catering Report is not on its menu.
- **Partial:** Maintenance Technician, Pest Control Contractor and Contractor Accountant have no "Today" in the table, so they land on their first screen.

**3. Ward Nurse "My ward" — Done**
- Each bed card shows the diet, allergies, NPO / ISO / companion flags, and today's tray status and menu choice per meal.
- "Trays to acknowledge" lists trays that were not served, plus delivered formula feeds.
- The HACCP overview is gone for this role. The nurse's tabs are My ward · Trays · Patients.

**4. "Today" home — Done**
- Every catering web role lands on Today: up to 6 cards, overdue first, each with one action, its due time and a button.
- Cards come from the same tasks, sign-offs, corrective actions and records as My forms today. Examples:
  - "Lunch demand — finalize";
  - "4 batches waiting for your verification";
  - "3 deliveries to receive";
  - "1 item below its reorder minimum";
  - "Cold-room reading · due 13:00".
- Tasks and corrective actions open in place for roles whose menu has no My forms today or Corrective Actions.

**5. Daily Operation tracker — Done**
- Eight steps, each with its owner, due time and status:
  - Create — Head Chef
  - Demand — Diet Technician
  - Release — Head Chef
  - Issue — Storekeeper
  - Cook — Head Chef
  - Verify / release — Food Safety Specialist
  - Trays — Diet Technician
  - Deliver — Food Server
- Per-meal steps follow the first meal that isn't done yet.
- An overdue step turns red and notifies its owner once. It is logged as `step.overdue`, and anyone else can press "Notify".

**6. Blocked reasons without role switching — Done**
- The reason text stays on batch and tray cards.
- Outside DEMO_MODE, "Switch to <role> & …" is gone everywhere: catering, forms, extract, housing and housekeeping.
- In its place, "Notify <role>" creates a task for that role or raises it to Urgent, and sends a notification.

**7. Mobile — Done**
- On the phone, Patients & Diets, Trays and My ward show one card per bed or tray.
- The Food Server gets a large "Delivered" button and one-tap "Not served · reason" buttons.
- At 390 px there is no horizontal scrolling.
- **Partial:** one-tap buttons only, no swipe gestures.

## B. Patient meal flow

**8. Patient Menu Selection — Done** (previous change; see `selective-menu-changelog.md`).

**9. Formula / enteral feeds — Done**
- The Clinical Dietitian orders a feed from the patient's diet order: product, volume, frequency and route.
- Each feed time becomes a Formula Room task. The new "Formula Room Technician" role (sample account) prepares and prints the label.
- The Diet Technician checks the feed. It must be a different person from the one who prepared it.
- The feed is delivered to the ward, and the Ward Nurse acknowledges it on My ward.
- Feeds appear in Trays & Distribution → Formula feeds.
- **Pending KFMC:** the product list, the times and whether the Formula Room is a separate post.

**10. Tray feedback — Done**
- Three ratings per tray (temperature, taste, quantity), given by the Food Server or by the patient on the bed QR page.
- Feedback pre-fills the Patient Meals Daily Inspection (rooms, MRN, diet, ISO, meal OK, comments) and the taste column of the Food Evaluation Form.
- It also appears in the Daily Catering Report.

**11. Late changes — Done**
- After release:
  - admission (new "Admit a patient") adds the patient's trays to the meals not yet dispatched;
  - transfer (new) moves the tray to the new ward and bed;
  - NPO, discharge and diet changes (existing) also change the patient's trays.
- Batch counts follow, and the Food Server, Head Chef and Diet Technician are alerted.
- **Partial:** in the demo, admissions are entered by hand; in production they would come from the HIS.

## C. Stores, cost, waste

**12. Reorder — Done**
- Stores & Inventory → Reorder shows usable stock, the reorder minimum and the need for the next 3 days of cycle menus × today's patients.
- It suggests a purchase quantity.
- An item below its minimum alerts the Storekeeper and Head Chef once a day.

**13. Cost per meal — Done**
- Issued lots × unit cost give the cost per batch and per portion.
- The Daily Catering Report shows cost per meal type, per tray and per patient-day.
- **Pending KFMC:** unit costs are sample prices.

**14. Waste per dish — Done**
- At collection, returned portions are recorded per dish (none, half or all).
- The report compares produced, chosen, served, returned and not served.
- A dish above the waste % (default 30) is flagged and goes to the Head Chef and Clinical Dietitian for menu review.
- **Partial:** returns are counted in portions; there is no weighing scale.

## D. Food safety automation

**15. Staff certificates and training — Done**
- The Staff Register gains a food-handling roster for today, with health-certificate and training expiry.
- Alerts go out at 30, 7 and 0 days, to the Food Safety Specialist and Head Chef.
- Expired staff are blocked from being put on duty.
- **Partial:** training dates are samples. The block applies to the catering roster, not the housekeeping shift planner.

**16. Sensor feed — Done (simulated)**
- When switched on in Equipment & Calibration, a sweep every 5 minutes writes the current slot's reading:
  - on OPRP-RF-02 for every cold room;
  - on the room-temperature record for every store.
- A reading over the limit opens the form's corrective action, alerts Food Safety and Maintenance, and is logged as `sensor.breach`.
- "Demo: Cold Room 3 breach" shows this.
- **Deferred:** a real sensor integration.

## Also in this change
- The Daily Operation start screen explains the day in 5 steps, with a waiting state for every role other than Head Chef.
- New events: `step.overdue`, `formula.ordered`, `formula.delivered`, `patient.admitted`, `patient.transferred`, `stock.below_min`, `staff.cert_expiring`, `sensor.breach`, `waste.flagged`.
- Arabic / RTL for every new screen.
