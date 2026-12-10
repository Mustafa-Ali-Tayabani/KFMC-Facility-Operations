/** Chart card (UI redesign §5 "Charts"): title, caption, chart / table toggle, empty state. The chart library loads lazily. */
import { lazy, Suspense, useState } from "react"
import { t as tr } from "../i18n"

const ChartBody = lazy(() => import("./ChartBody"))
export type ChartSpec = { kind: "line" | "bar"; data: Record<string, number | string>[]; series: string[]; unit?: string; domain?: [number, number] }

export default function ChartCard({ title, caption, spec, onOpen }: { title: string; caption?: string; spec: ChartSpec; onOpen?: () => void }) {
  const [table, setTable] = useState(false)
  const empty = !spec.data.length || spec.data.every((d) => spec.series.every((s) => !Number(d[s])))
  return (
    <article className="ui-chart">
      <div className="ui-chart-head">
        <div><h3>{tr(title)}</h3>{caption && <small>{tr(caption)}</small>}</div>
        <span className="ui-chart-tabs">
          <button type="button" aria-pressed={!table} onClick={() => setTable(false)}>{tr("Chart")}</button>
          <button type="button" aria-pressed={table} onClick={() => setTable(true)}>{tr("Table")}</button>
          {onOpen && <button type="button" onClick={onOpen}>{tr("Open list")}</button>}
        </span>
      </div>
      {empty ? <div className="ui-chart-empty">{tr("No data for this period yet.")}</div>
        : table ? (
          <div className="forms-table-wrap"><table className="hs-table compact"><thead><tr><th>{tr("Period")}</th>{spec.series.map((s) => <th key={s}>{s}</th>)}</tr></thead>
            <tbody>{spec.data.map((d) => <tr key={String(d.x)}><td>{d.x}</td>{spec.series.map((s) => <td key={s}>{Number(d[s]).toLocaleString("en-US")}{spec.unit ? ` ${spec.unit}` : ""}</td>)}</tr>)}</tbody></table></div>
        ) : (
          <div className="ui-chart-body" role="img" aria-label={`${tr(title)}: ${spec.series.join(", ")}`}>
            <Suspense fallback={<div className="ui-skel ui-skel-chart" />}><ChartBody spec={spec} /></Suspense>
          </div>
        )}
    </article>
  )
}
