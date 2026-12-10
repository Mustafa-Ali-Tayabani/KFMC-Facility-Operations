/**
 * Chart card (KFMC theme): title, caption, an optional filter pill, chart / table toggle, empty state.
 * Line, bar, donut and gauge load the chart library lazily; funnel and progress list are plain HTML.
 * Every chart has a table view and a legend, which the palette check requires.
 */
import { lazy, Suspense, useState, type ReactNode } from "react"
import { t as tr } from "../i18n"

const ChartBody = lazy(() => import("./ChartBody"))
export type ChartKind = "line" | "bar" | "donut" | "gauge" | "funnel" | "progress"
/**
 * Rows are `{ x, [series]: value }`. Line: `dashed` series are comparisons (no fill). Bar: `stacked`.
 * Gauge: one row, `domain` is the scale and `target` the goal. Funnel / progress / donut: one series.
 */
export type ChartSpec = { kind: ChartKind; data: Record<string, number | string>[]; series: string[]; unit?: string; domain?: [number, number]; dashed?: string[]; stacked?: boolean; target?: number; centre?: string }

export const SERIES_VARS = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-5)"]

function Funnel({ spec }: { spec: ChartSpec }) {
  const key = spec.series[0]
  const max = Math.max(1, ...spec.data.map((d) => Number(d[key]) || 0))
  return (
    <ol className="ui-funnel">
      {spec.data.map((d, i) => {
        const v = Number(d[key]) || 0
        const prev = i ? Number(spec.data[i - 1][key]) || 0 : 0
        return (
          <li key={String(d.x)}>
            <span className="ui-funnel-label">{tr(String(d.x))}</span>
            <span className="ui-funnel-track"><i style={{ inlineSize: `${Math.max(4, (v / max) * 100)}%` }} /></span>
            <span className="ui-funnel-value">{v.toLocaleString("en-US")}{i > 0 && prev > 0 && <small>{Math.round((v / prev) * 100)}%</small>}</span>
          </li>
        )
      })}
    </ol>
  )
}
function Progress({ spec }: { spec: ChartSpec }) {
  const key = spec.series[0]
  const max = spec.domain?.[1] ?? 100
  return (
    <ul className="ui-progress">
      {spec.data.map((d) => {
        const v = Number(d[key]) || 0
        return (
          <li key={String(d.x)}>
            <span className="ui-progress-row"><span>{tr(String(d.x))}</span><strong>{v.toLocaleString("en-US")}{spec.unit ?? "%"}</strong></span>
            <span className="ui-progress-track" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={max} aria-label={String(d.x)}><i style={{ inlineSize: `${Math.min(100, (v / max) * 100)}%` }} /></span>
          </li>
        )
      })}
    </ul>
  )
}

export default function ChartCard({ title, caption, spec, onOpen, action, foot, tall }: { title: string; caption?: string; spec: ChartSpec; onOpen?: () => void; action?: ReactNode; foot?: ReactNode; tall?: boolean }) {
  const [table, setTable] = useState(false)
  const empty = !spec.data.length || spec.data.every((d) => spec.series.every((s) => !Number(d[s])))
  const html = spec.kind === "funnel" || spec.kind === "progress"
  return (
    <article className={`ui-chart kind-${spec.kind} ${tall ? "tall" : ""}`}>
      <div className="ui-chart-head">
        <div><h3>{tr(title)}</h3>{caption && <small>{tr(caption)}</small>}</div>
        {action}
        <span className="ui-chart-tabs">
          <button type="button" aria-pressed={!table} onClick={() => setTable(false)}>{tr("Chart")}</button>
          <button type="button" aria-pressed={table} onClick={() => setTable(true)}>{tr("Table")}</button>
          {onOpen && <button type="button" onClick={onOpen}>{tr("Open list")}</button>}
        </span>
      </div>
      {empty ? <div className="ui-chart-empty">{tr("No data for this period yet.")}</div>
        : table ? (
          <div className="forms-table-wrap"><table className="hs-table compact"><thead><tr><th>{tr(spec.kind === "line" || spec.kind === "bar" ? "Period" : "Item")}</th>{spec.series.map((s) => <th key={s}>{tr(s)}</th>)}</tr></thead>
            <tbody>{spec.data.map((d) => <tr key={String(d.x)}><td>{tr(String(d.x))}</td>{spec.series.map((s) => <td key={s}>{Number(d[s]).toLocaleString("en-US")}{spec.unit ? ` ${spec.unit}` : ""}</td>)}</tr>)}</tbody></table></div>
        ) : html ? (spec.kind === "funnel" ? <Funnel spec={spec} /> : <Progress spec={spec} />)
        : (
          <div className="ui-chart-body" role="img" aria-label={`${tr(title)}: ${spec.series.join(", ")}`}>
            <Suspense fallback={<div className="ui-skel ui-skel-chart" />}><ChartBody spec={spec} /></Suspense>
          </div>
        )}
      {foot && !table && <div className="ui-chart-foot">{foot}</div>}
    </article>
  )
}
