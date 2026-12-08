/**
 * Catering menus per role (improvement pass 2, A.2): each role sees only these screens; any other route is blocked.
 * Keys: Today · My Tasks = "My forms today" · My Approvals = "Waiting for my signature" · Forms = "Food Safety Records" ·
 * Extract = "Catering Extract" · Catering Report = "Daily Catering Report" · Cafeteria = "Cafeteria & Staff Meals".
 */
export const FOOD_MENU: Record<string, string[]> = {
  "Clinical Dietitian": ["Today", "Patients & Diets", "Menus & Recipes", "Trays & Distribution", "My Approvals", "Corrective Actions"],
  "Ward Nurse": ["My Ward", "Trays & Distribution", "Patients & Diets"],
  "Food Server": ["Menu Round", "Trays & Distribution"],
  "Nutrition Supervisor": ["Today", "Trays & Distribution", "Catering Report", "My Tasks", "Corrective Actions"],
  "Head Chef": ["Today", "Daily Operation", "Production Board", "Menus & Recipes", "My Tasks", "Stores & Inventory", "Equipment & Calibration"],
  "Cafeteria Supervisor": ["Today", "Cafeteria", "My Tasks"],
  "Food Storekeeper": ["Today", "Stores & Inventory", "Production Board", "My Tasks"],
  "Food Safety Team": ["Today", "My Tasks", "Monitoring Centre"],
  "Diet Technician": ["Today", "Daily Operation", "Trays & Distribution", "Equipment & Calibration"],
  "Formula Room Technician": ["Today", "Trays & Distribution", "My Tasks"],
  "Food Safety Specialist": ["Today", "My Approvals", "Production Board", "Corrective Actions", "Monitoring Centre", "Staff Register"],
  "Food Safety Officer": ["Today", "My Approvals", "Stores & Inventory"],
  "Asst. Project Manager": ["Today", "My Approvals", "Catering Report"],
  "Contractor Project Manager": ["Today", "My Approvals", "Extract", "Catering Report"],
  "Food Safety Section": ["Today", "My Approvals", "Forms", "Extract", "Food Settings", "Audit Log"],
  "KFMC Head of F&N Section": ["Today", "My Approvals", "Catering Report", "Extract"],
  "Maintenance Technician": ["My Tasks", "Equipment & Calibration", "Service Desk"],
  "Pest Control Contractor": ["My Tasks"],
  "Contractor Accountant": ["Extract"],
}
/** Screens a catering role may open (any other route is blocked). */
export const foodScreens = (role: string): string[] => FOOD_MENU[role] || []
