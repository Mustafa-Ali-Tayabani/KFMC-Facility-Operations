/**
 * Shared master the department seeders agree on: 4 hospitals, 14 wards / areas (rooms-data AREAS),
 * and 120 inpatient beds across the 9 Main Hospital wards (catering WARDS).
 * Bed ids follow the app's format: "ICU-01", "4A-07", "6B-13".
 */
import { WARDS } from "../catering-data"
import { hospitals } from "../forms-data"
import { AREAS } from "../rooms-data"

export const HOSPITALS = hospitals
export const DEMO_AREAS = AREAS
const BEDS_PER_WARD: Record<string, number> = { ICU: 12, "Ward 4A": 14, "Ward 4B": 14, "Ward 5A": 14, "Ward 3A": 14, "Ward 3B": 13, "Ward 5B": 13, "Ward 6A": 13, "Ward 6B": 13 }
export const wardPrefix = (ward: string) => (ward === "ICU" ? "ICU" : ward.replace("Ward ", ""))
export type Bed = { ward: string; room: string }
/** The 120 inpatient beds, ward by ward. */
export const BEDS: Bed[] = WARDS.flatMap((ward) => Array.from({ length: BEDS_PER_WARD[ward] || 0 }, (_, i) => ({ ward, room: `${wardPrefix(ward)}-${String(i + 1).padStart(2, "0")}` })))
/** Admitted patients the catering seeder creates (114), so that after the 6 discharges the housekeeping seeder runs there are 108 inpatients. */
export const ADMITTED_BEFORE_DISCHARGES = 114
export const INPATIENTS = 108
export const DISCHARGES = 6
