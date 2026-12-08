/**
 * Prefill hooks for new form records: a module can register what a form starts with (values, extra rows, remarks),
 * e.g. patient tray feedback feeding the Patient Meals Daily Inspection and the Food Evaluation Form (pass 2, B.10).
 */
export type Prefill = { values: Record<string, string>; extraRows: Record<number, string[]>; remarks?: string }
type Hook = (templateId: string, header: Record<string, string>) => Prefill | null
const hooks: Hook[] = []
export const registerPrefill = (h: Hook) => { hooks.push(h) }
export function prefillFor(templateId: string, header: Record<string, string>): Prefill | null {
  for (const h of hooks) {
    const p = h(templateId, header)
    if (p) return p
  }
  return null
}
