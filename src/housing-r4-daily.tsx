/**
 * Round 4 · the Daily Report and dashboard tables read the hierarchy codes:
 * Site → Group → Building (code and name), counting active units only.
 */
import { Fragment, useState } from "react"
import { t as tr } from "./i18n"
import type { HousingDb } from "./housing-data"
import { unitBuckets } from "./housing-rules"
import { CodeName, NameText, activeUnitsOf, activeUnitsOfGroup, hierarchy, groupNamed } from "./housing-r4-names"

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
type B = ReturnType<typeof unitBuckets>
const Cells = ({ x }: { x: B }) => (
  <>
    <td>{x.staff}</td><td>{x.occupied}</td><td>{x.vacant}</td><td>{x.reserved}</td><td>{x.maintenance}</td><td>{x.other}</td>
    <td><span className="hs-bar"><i style={{ width: `${pct(x.occupied, x.staff)}%` }} /></span>{pct(x.occupied, x.staff)}%</td>
  </>
)
const HEAD = ["Staff", "Occupied", "Vacant", "Reserved", "Maint.", "Other use", "Occupancy"]

/** Dashboard: occupancy by Site → Group, each group opening to its buildings. */
export function HierarchyOccupancy({ db }: { db: HousingDb }) {
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const tree = hierarchy(db)
  const all = unitBuckets(db.units)
  return (
    <div className="forms-table-wrap"><table className="hs-table compact hx-occ hr4-tree" data-testid="hr4-occ">
      <thead><tr><th>{tr("Code")}</th><th>{tr("Name")}</th>{HEAD.map((h) => <th key={h}>{tr(h)}</th>)}</tr></thead>
      <tbody>
        {tree.map(({ site, groups }) => (
          <Fragment key={site.id}>
            <tr className="hr4-site"><td><strong>{site.code}</strong></td><td><NameText x={site} /></td><Cells x={unitBuckets(groups.flatMap((g) => activeUnitsOfGroup(db, g.group.id)))} /></tr>
            {groups.map(({ group, buildings }) => (
              <Fragment key={group.id}>
                <tr className="hr4-group clickable" onClick={() => setOpen((o) => ({ ...o, [group.id]: !o[group.id] }))}>
                  <td><button type="button" className="hr4-caret" aria-expanded={!!open[group.id]} aria-label={tr("Show buildings")}>{open[group.id] ? "▾" : "▸"}</button><strong>{group.id}</strong></td>
                  <td><NameText x={groupNamed(group)} /></td>
                  <Cells x={unitBuckets(activeUnitsOfGroup(db, group.id))} />
                </tr>
                {open[group.id] && buildings.map((b) => (
                  <tr key={b.id} className="hr4-building"><td>{b.code}</td><td><NameText x={b} /> <small>{tr(b.designation)}</small></td><Cells x={unitBuckets(activeUnitsOf(db, b.id))} /></tr>
                ))}
              </Fragment>
            ))}
          </Fragment>
        ))}
        <tr className="hx-total"><td colSpan={2}><strong>{tr("Total")}</strong></td><Cells x={all} /></tr>
      </tbody>
    </table></div>
  )
}

/** Daily Report: one line per building of the chosen group. */
export function BuildingSummary({ db, groupId }: { db: HousingDb; groupId: string }) {
  const node = hierarchy(db).flatMap((s) => s.groups).find((g) => g.group.id === groupId)
  if (!node) return null
  return (
    <div className="forms-table-wrap"><table className="hs-table compact hx-occ" data-testid="hr4-buildings">
      <thead><tr><th>{tr("Building code")}</th><th>{tr("Building")}</th><th>{tr("Designation")}</th>{HEAD.map((h) => <th key={h}>{tr(h)}</th>)}</tr></thead>
      <tbody>
        {node.buildings.map((b) => <tr key={b.id}><td><strong>{b.code}</strong></td><td><NameText x={b} /></td><td>{tr(b.designation)}</td><Cells x={unitBuckets(activeUnitsOf(db, b.id))} /></tr>)}
        <tr className="hx-total"><td colSpan={3}><CodeName code={node.group.id} x={groupNamed(node.group)} /></td><Cells x={unitBuckets(activeUnitsOfGroup(db, groupId))} /></tr>
      </tbody>
    </table></div>
  )
}
