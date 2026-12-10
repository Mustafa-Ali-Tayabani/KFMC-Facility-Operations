/**
 * Chart card (KFMC theme): title, caption, an optional filter pill, chart / table toggle, empty state.
 * Line, bar, donut and gauge load the chart library lazily; funnel and progress list are plain HTML.
 * Every chart has a table view and a legend, which the palette check requires.
 */
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react"
import { t as tr } from "../i18n"
import Icon from "../Icon"
import { PendingBadge } from "./index"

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

/**
 * Chart card (polish A8): title, caption, optional Pending badge and filter pill, one ⋯ menu
 * (View as table / View as chart, Open list). No data → one centred empty state, no axes or target line.
 * The legend lists only the series that have data.
 */
export default function ChartCard({ title, caption, spec, onOpen, action, foot, tall, pending, empty: emptyText = "No data for this period yet." }: { title: string; caption?: string; spec: ChartSpec; onOpen?: () => void; action?: ReactNode; foot?: ReactNode; tall?: boolean; pending?: boolean; empty?: string }) {
  const [table, setTable] = useState(false)
  const [menu, setMenu] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    const close = (e: MouseEvent | KeyboardEvent) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setMenu(false) }
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close)
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close) }
  }, [menu])
  const has = (s: string) => spec.data.some((d) => Number(d[s]))
  // Comparison (dashed) series such as a target line never count as data on their own.
  const real = spec.series.filter((s) => !spec.dashed?.includes(s))
  const empty = !spec.data.length || !real.some(has)
  const shown: ChartSpec = { ...spec, series: spec.series.filter((s) => spec.dashed?.includes(s) || has(s) || spec.kind === "gauge") }
  const html = spec.kind === "funnel" || spec.kind === "progress"
  return (
    <article className={`ui-chart kind-${spec.kind} ${tall ? "tall" : ""} ${empty ? "is-empty" : ""}`}>
      <div className="ui-chart-head">
        <div><h3>{tr(title)}{pending && <> <PendingBadge what={title} /></>}</h3>{caption && <small>{tr(caption)}</small>}</div>
        <span className="ui-chart-actions">
          {action}
          {!empty && (
            <div className="ui-rowmenu" ref={ref}>
              <button type="button" aria-label={tr("Chart options")} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="more" size={18} /></button>
              {menu && (
                <div className="ui-menu" role="menu">
                  <button role="menuitem" onClick={() => { setTable(!table); setMenu(false) }}><Icon name={table ? "chart" : "grid"} size={16} />{tr(table ? "View as chart" : "View as table")}</button>
                  {onOpen && <button role="menuitem" onClick={() => { setMenu(false); onOpen() }}><Icon name="arrow" size={16} />{tr("Open list")}</button>}
                </div>
              )}
            </div>
          )}
        </span>
      </div>
      {empty ? <div className="ui-chart-empty"><Icon name="chart" size={24} /><p>{tr(emptyText)}</p></div>
        : table ? (
          <div className="forms-table-wrap"><table className="hs-table compact"><thead><tr><th>{tr(spec.kind === "line" || spec.kind === "bar" ? "Period" : "Item")}</th>{shown.series.map((s) => <th key={s}>{tr(s)}</th>)}</tr></thead>
            <tbody>{spec.data.map((d) => <tr key={String(d.x)}><td>{tr(String(d.x))}</td>{shown.series.map((s) => <td key={s}>{d[s] === undefined ? "—" : Number(d[s]).toLocaleString("en-US")}{spec.unit && d[s] !== undefined ? ` ${spec.unit.trim()}` : ""}</td>)}</tr>)}</tbody></table></div>
        ) : html ? (spec.kind === "funnel" ? <Funnel spec={shown} /> : <Progress spec={shown} />)
        : (
          <div className="ui-chart-body" role="img" aria-label={`${tr(title)}: ${shown.series.map((x) => tr(x)).join(", ")}`}>
            <Suspense fallback={<div className="ui-skel ui-skel-chart" />}><ChartBody spec={shown} /></Suspense>
          </div>
        )}
      {foot && !table && !empty && <div className="ui-chart-foot">{foot}</div>}
    </article>
  )
}
