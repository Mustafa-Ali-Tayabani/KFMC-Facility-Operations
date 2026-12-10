/**
 * Recharts bodies (loaded lazily by ChartCard). KFMC theme: smooth 2.5px lines with a soft area fill,
 * dashed comparison series, dotted grid, white rounded tooltip, a highlight band on hover; rounded bars;
 * donut with rounded segment ends and the total in the centre; semi-circle gauge against a target.
 */
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { t as tr } from "../i18n"
import { SERIES_VARS, type ChartSpec } from "./Charts"

const fmt = (n: number) => (Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 10000 ? `${Math.round(n / 1000).toLocaleString("en-US")}K` : n.toLocaleString("en-US"))

function Tip({ active, payload, label, unit }: { active?: boolean; payload?: { name: string; value: number; color: string; payload?: { x?: string } }[]; label?: string; unit?: string }) {
  if (!active || !payload?.length) return null
  return (
    <div className="ui-chart-tip">
      <strong>{label ?? payload[0]?.payload?.x}</strong>
      {payload.map((p) => <span key={p.name}><i style={{ background: p.color }} />{tr(p.name)}: {p.value?.toLocaleString("en-US")}{unit ? ` ${unit}` : ""}</span>)}
    </div>
  )
}

function Donut({ spec }: { spec: ChartSpec }) {
  const key = spec.series[0]
  const rows = spec.data.map((d) => ({ name: tr(String(d.x)), value: Number(d[key]) || 0 }))
  const total = rows.reduce((s, r) => s + r.value, 0)
  return (
    <div className="ui-donut">
      <div className="ui-donut-plot">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={rows} dataKey="value" nameKey="name" innerRadius="68%" outerRadius="100%" paddingAngle={2} cornerRadius={8} stroke="none" isAnimationActive={false}>
              {rows.map((r, i) => <Cell key={r.name} fill={SERIES_VARS[i % SERIES_VARS.length]} />)}
            </Pie>
            <Tooltip content={<Tip unit={spec.unit} />} />
          </PieChart>
        </ResponsiveContainer>
        <span className="ui-donut-centre"><strong>{total.toLocaleString("en-US")}</strong><small>{tr(spec.centre || "Total")}</small></span>
      </div>
      <ul className="ui-donut-legend">
        {rows.map((r, i) => <li key={r.name} style={{ ["--c" as string]: SERIES_VARS[i % SERIES_VARS.length] }}><span>{r.name}</span><strong>{r.value.toLocaleString("en-US")}</strong><small>{total ? Math.round((r.value / total) * 100) : 0}%</small></li>)}
      </ul>
    </div>
  )
}

function Gauge({ spec }: { spec: ChartSpec }) {
  const key = spec.series[0]
  const v = Number(spec.data[0]?.[key]) || 0
  const [lo, hi] = spec.domain || [0, 100]
  const filled = Math.max(0, Math.min(hi - lo, v - lo))
  const tone = spec.target !== undefined && v < spec.target ? "var(--warn)" : "var(--ok)"
  return (
    <div className="ui-gauge">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={[{ v: filled }, { v: hi - lo - filled }]} dataKey="v" startAngle={180} endAngle={0} cy="85%" innerRadius="120%" outerRadius="150%" cornerRadius={10} stroke="none" isAnimationActive={false}>
            <Cell fill="var(--kfmc-blue-600)" /><Cell fill="var(--kfmc-blue-100)" />
          </Pie>
        </PieChart>
      </ResponsiveContainer>
      <span className="ui-gauge-centre"><strong>{v.toLocaleString("en-US")}{spec.unit ? <small>{spec.unit}</small> : null}</strong>{spec.target !== undefined && <small style={{ color: tone }}>{tr("Target")} {spec.target}</small>}</span>
    </div>
  )
}

export default function ChartBody({ spec }: { spec: ChartSpec }) {
  const axis = { tickLine: false, axisLine: false, tick: { fontSize: 12, fill: "var(--ink-500)" } }
  const grid = <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="2 4" />
  if (spec.kind === "donut") return <Donut spec={spec} />
  if (spec.kind === "gauge") return <Gauge spec={spec} />
  if (spec.kind === "bar") {
    const many = spec.series.length > 1
    return (
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={spec.data} margin={{ top: 20, right: 8, left: 0, bottom: 0 }}>
          {grid}
          <XAxis dataKey="x" {...axis} interval={0} tickFormatter={(v: string) => tr(v)} />
          <YAxis {...axis} tickFormatter={fmt} width={52} allowDecimals={false} />
          <Tooltip cursor={{ fill: "var(--kfmc-blue-050)" }} content={<Tip unit={spec.unit} />} />
          {many && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 8 }} formatter={(v: string) => tr(v)} />}
          {spec.series.map((s, i) => (
            <Bar key={s} dataKey={s} name={s} stackId={spec.stacked ? "a" : undefined} fill={SERIES_VARS[i % SERIES_VARS.length]} maxBarSize={28}
              radius={spec.stacked ? (i === spec.series.length - 1 ? [8, 8, 0, 0] : [0, 0, 0, 0]) : [8, 8, 8, 8]} isAnimationActive={false}>
              {!many && <LabelList dataKey={s} position="top" formatter={(v: unknown) => fmt(Number(v))} style={{ fontSize: 12, fill: "var(--ink-700)" }} />}
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>
    )
  }
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={spec.data} margin={{ top: 12, right: 16, left: 0, bottom: 0 }}>
        <defs>
          {spec.series.map((s, i) => (
            <linearGradient key={s} id={`ui-fill-${i}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={SERIES_VARS[i % SERIES_VARS.length]} stopOpacity={0.18} />
              <stop offset="100%" stopColor={SERIES_VARS[i % SERIES_VARS.length]} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>
        {grid}
        <XAxis dataKey="x" {...axis} />
        <YAxis {...axis} domain={spec.domain || ["auto", "auto"]} tickFormatter={fmt} width={52} />
        <Tooltip content={<Tip unit={spec.unit} />} cursor={{ stroke: "var(--kfmc-blue-100)", strokeWidth: 28 }} />
        {spec.series.length > 1 && <Legend iconType="plainline" wrapperStyle={{ fontSize: 12, paddingTop: 8 }} formatter={(v: string) => tr(v)} />}
        {spec.series.map((s, i) => {
          const dashed = spec.dashed?.includes(s)
          const c = SERIES_VARS[i % SERIES_VARS.length]
          return (
            <Area key={s} type="monotone" connectNulls dataKey={s} name={s} stroke={c} strokeWidth={2.5} strokeDasharray={dashed ? "6 5" : undefined}
              fill={dashed ? "transparent" : `url(#ui-fill-${i})`} dot={{ r: 3, strokeWidth: 0, fill: c }} activeDot={{ r: 5, strokeWidth: 2, stroke: "#fff", fill: c }} isAnimationActive={false} />
          )
        })}
      </AreaChart>
    </ResponsiveContainer>
  )
}
