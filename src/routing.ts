/**
 * Finding routing (package 4): one inspection, many owners. Each non-conforming answer on the
 * Ward Inspection Checklist (F&N-WIC-2025) goes to the department that fixes it — a catering
 * distribution or labelling task, a Housekeeping cleaning task, a food safety NCR, a Support work
 * order or a pest-control request. Each item closes on its own; the inspection shows how many are
 * closed. The owner of each finding is a sample routing table — Pending KFMC confirmation.
 */
import type { EngineDept } from "./engine"

export type Route = "distribution" | "catering" | "labelling" | "housekeeping" | "ncr" | "support" | "pest"
export const routeInfo: Record<Route, { label: string; dept: EngineDept; role: string; kind: "task" | "ncr" | "request" }> = {
  distribution: { label: "Catering distribution task", dept: "food", role: "Diet Technician", kind: "task" },
  catering: { label: "Catering task", dept: "food", role: "Nutrition Supervisor", kind: "task" },
  labelling: { label: "Catering labelling task", dept: "food", role: "Nutrition Supervisor", kind: "task" },
  housekeeping: { label: "Housekeeping cleaning task", dept: "housekeeping", role: "Supervisor", kind: "task" },
  ncr: { label: "Food safety NCR", dept: "food", role: "Food Safety Specialist", kind: "ncr" },
  support: { label: "Support work order", dept: "support", role: "Support Coordinator", kind: "request" },
  pest: { label: "UV & fumigation request (Housekeeping)", dept: "housekeeping", role: "Supervisor", kind: "task" },
}

/** Row of F&N-WIC-2025 → who fixes it (sample routing, Pending KFMC). */
export const WIC_ROUTES: Record<string, { route: Route; action: string }> = {
  "Waste and unwanted items removed from the pantry?": { route: "housekeeping", action: "Remove waste and unwanted items from the ward pantry" },
  "Cabinet in the pantry has nutrition formula?": { route: "catering", action: "Restock nutrition formula in the pantry cabinet" },
  "All compartments of the cabinet clean from food waste?": { route: "housekeeping", action: "Clean the pantry cabinet compartments" },
  "Floor and table of the pantry properly cleaned?": { route: "housekeeping", action: "Clean the pantry floor and table" },
  "Microwave / hot & cold waiting trolley / fridge properly cleaned?": { route: "housekeeping", action: "Clean the microwave, waiting trolley and fridge" },
  "Hot and cold waiting trolley in condition? (N/A if not provided)": { route: "support", action: "Repair the hot and cold waiting trolley" },
  "Fridge has food items not belonging to patients?": { route: "catering", action: "Remove food that does not belong to patients from the ward fridge" },
  "Fridge has items without patient information / date of storing?": { route: "labelling", action: "Label every item in the ward fridge with patient information and date" },
  "Food in the fridge has spoiled items?": { route: "ncr", action: "Discard spoiled / expired food and assess how it was stored" },
  "Moving trolley observed with patient meals undistributed?": { route: "distribution", action: "Distribute the meals left on the moving trolley" },
  "Hot and cold moving trolley parked in designated area?": { route: "distribution", action: "Park the moving trolley in the designated area" },
  "Used patient trays observed uncollected?": { route: "distribution", action: "Collect the used patient trays" },
  "Any pest observed in the pantry / patient room?": { route: "pest", action: "Pest-control treatment of the pantry / patient room" },
  "Fridge temperature regularly recorded?": { route: "support", action: "Check the ward fridge: temperature not recorded / fridge running warm" },
  "Food waste from patient trays observed in the ward garbage?": { route: "distribution", action: "Return tray food waste to the kitchen, not the ward garbage" },
}
/** Forms whose findings are routed instead of raising one NCR per row. */
export const ROUTED_FORMS: Record<string, Record<string, { route: Route; action: string }>> = { "ward-inspection": WIC_ROUTES }
