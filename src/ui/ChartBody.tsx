/** Recharts bodies (loaded lazily by ChartCard). One axis, thin marks, hairline grid, tooltip on hover. */
import { Bar, BarChart, CartesianGrid, LabelList, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import type { ChartSpec } from "./Charts"

const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"]
const fmt = (n: number) => (Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 10000 ? `${Math.round(n / 1000).toLocaleString("en-US")}K` : n.toLocaleString("en-US"))

function Tip({ active, payload, label, unit }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string; unit?: string }) {
  if (!active || !payload?.length) return null
  return (
    <div className="ui-chart-tip">
      <strong>{label}</strong>
      {payload.map((p) => <span key={p.name}><i style={{ background: p.color }} />{p.name}: {p.value?.toLocaleString("en-US")}{unit ? ` ${unit}` : ""}</span>)}
    </div>
  )
}

export default function ChartBody({ spec }: { spec: ChartSpec }) {
  const axis = { tickLine: false, axisLine: false, tick: { fontSize: 12 } }
  if (spec.kind === "bar") {
    const key = spec.series[0]
    return (
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={spec.data} margin={{ top: 20, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="x" {...axis} />
          <YAxis {...axis} tickFormatter={fmt} width={52} />
          <Tooltip cursor={{ fill: "var(--brand-050)" }} content={<Tip unit={spec.unit} />} />
          <Bar dataKey={key} name={key} fill={SERIES[0]} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
            <LabelList dataKey={key} position="top" formatter={(v: unknown) => fmt(Number(v))} style={{ fontSize: 12, fill: "var(--ink-700)" }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    )
  }
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={spec.data} margin={{ top: 12, right: 16, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--grid)" />
        <XAxis dataKey="x" {...axis} />
        <YAxis {...axis} domain={spec.domain || ["auto", "auto"]} tickFormatter={fmt} width={52} />
        <Tooltip content={<Tip unit={spec.unit} />} />
        {spec.series.length > 1 && <Legend iconType="plainline" wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />}
        {spec.series.map((s, i) => <Line key={s} type="linear" dataKey={s} name={s} stroke={SERIES[i % 4]} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, stroke: "#fff", fill: SERIES[i % 4] }} activeDot={{ r: 5 }} isAnimationActive={false} />)}
      </LineChart>
    </ResponsiveContainer>
  )
}
