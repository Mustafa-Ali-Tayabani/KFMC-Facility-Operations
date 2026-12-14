/** All demo data checks. */
import type { Check } from "./checks"
import { checkHousingDemo } from "./seed-housing"
import { checkHousekeepingDemo } from "./seed-housekeeping"
import { checkCateringDemo } from "./seed-catering"
import { checkSupportDemo } from "./seed-support"

export function runChecks(): { dept: string; checks: Check[] }[] {
  const run = (dept: string, f: () => Check[]) => {
    try {
      return { dept, checks: f() }
    } catch (e) {
      return { dept, checks: [{ name: "checks ran", ok: false, detail: String((e as Error)?.stack || e) }] }
    }
  }
  return [run("housing", checkHousingDemo), run("housekeeping", checkHousekeepingDemo), run("catering", checkCateringDemo), run("support", checkSupportDemo)]
}
