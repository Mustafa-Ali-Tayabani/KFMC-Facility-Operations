/**
 * Style page at #UI (UI redesign §12): every component and state on one page so reviewers can check
 * tokens, tones and RTL without walking the app. Shown only while DEMO_MODE is on.
 */
import { useState } from "react"
import Icon, { type IconName } from "../Icon"
import { getLang, setLang } from "../i18n"
import ChartCard from "./Charts"
import { Button, EmptyState, KpiCard, NeedsYouNow, RowMenu, SectionTitle, SlaChip, StatusBadge, Stepper, type Tone } from "./index"

const TONES: Tone[] = ["ok", "warn", "bad", "info", "mute"]
const SAMPLE_STATUS: Record<Tone, string> = { ok: "Approved", warn: "Awaiting sign-off", bad: "Overdue", info: "In progress", mute: "Draft" }
const ICONS: IconName[] = ["home", "inbox", "calendar", "clipboard", "tasks", "wrench", "alert", "shield", "building", "people", "meal", "bed", "wallet", "chart", "report", "bell", "search", "settings", "arrow", "chevron"]
const hours = (h: number) => new Date(Date.now() + h * 3600e3)

export default function StyleGuide() {
  const [lang, setL] = useState(getLang())
  const [drawer, setDrawer] = useState(false)
  const [toast, setToast] = useState(false)
  const months = ["Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
  return (
    <div className="ops-shell ui-guide-page">
      <main className="ops-content">
        <header className="ops-heading">
          <div>
            <span className="eyebrow">KFMC Facility Operations · demo only</span>
            <h1>UI style page</h1>
            <p>Every shared component and state, from <code>src/ui</code>. Switch language to check right-to-left.</p>
          </div>
          <Button onClick={() => { const n = lang === "ar" ? "en" : "ar"; setLang(n); setL(n) }}>{lang === "ar" ? "EN" : "ع"}</Button>
        </header>
        <div className="ui-guide">
          <section>
            <SectionTitle title="Colour tokens" />
            <div className="ui-row">
              {["brand-900", "brand-700", "brand-600", "brand-100", "brand-050", "ink-900", "ink-700", "ink-500", "line", "canvas"].map((c) => (
                <span key={c} className="ui-swatch"><i style={{ background: `var(--${c})` }} />{c}</span>
              ))}
            </div>
            <div className="ui-row">
              {["housekeeping", "housing", "catering", "support"].map((d) => <span key={d} className="ui-swatch"><i style={{ background: `var(--dept-${d})` }} />dept-{d}</span>)}
            </div>
          </section>

          <section>
            <SectionTitle title="Type scale" />
            <div className="ui-type">
              <h1>Page title 24/32</h1><h2>Section 18/26</h2><h3>Card title 15/22</h3><p>Body 14/22 — the quick inspection closed on time.</p><small>Caption 12/16</small><strong className="ui-kpi-value">1,284</strong>
            </div>
          </section>

          <section>
            <SectionTitle title="Buttons" />
            <div className="ui-row">
              <Button kind="primary" icon="check">Approve</Button>
              <Button>Return</Button>
              <Button kind="tertiary">Cancel</Button>
              <Button kind="danger">Reject</Button>
              <Button kind="primary" loading>Saving</Button>
              <Button disabled disabledReason="Only the Food Safety Specialist can sign this step">Disabled</Button>
              <Button compact>Compact</Button>
            </div>
          </section>

          <section>
            <SectionTitle title="Status badge · five tones" />
            <div className="ui-row">{TONES.map((t) => <StatusBadge key={t} status={SAMPLE_STATUS[t]} />)}</div>
            <SectionTitle title="SLA chip" />
            <div className="ui-row"><SlaChip due={hours(5)} /><SlaChip due={hours(0.5)} /><SlaChip due={hours(-30)} /><SlaChip due={hours(-1)} done /></div>
          </section>

          <section>
            <SectionTitle title="Needs you now" />
            <NeedsYouNow items={[
              { key: "a", title: "3 × Forms to sign", text: "FN-1001 · FN-1005", tone: "warn", action: "Review", onClick: () => setToast(true) },
              { key: "b", title: "1 × Corrective actions", text: "1 overdue · NCR-0004", tone: "bad", action: "Open corrective actions", onClick: () => setToast(true) },
            ]} />
            <NeedsYouNow items={[]} />
          </section>

          <section>
            <SectionTitle title="KPI cards" />
            <div className="ui-kpis">
              <KpiCard label="Occupancy" icon="building" value={86} unit="%" prev={81} target="90% · Pending KFMC" segments={[{ label: "Occupied", value: 86, tone: "ok" }, { label: "Vacant", value: 14, tone: "mute" }]} />
              <KpiCard label="Overdue tasks" icon="clock" value={4} prev={7} goodWhen="down" segments={[{ label: "Overdue", value: 4, tone: "bad" }, { label: "On time", value: 22, tone: "ok" }]} />
              <KpiCard label="Forms filed" icon="clipboard" value={128} prev={140} segments={[{ label: "Approved", value: 90, tone: "ok" }, { label: "Awaiting sign-off", value: 30, tone: "warn" }, { label: "Returned", value: 8, tone: "bad" }]} />
              <KpiCard label="Waiting list" icon="people" value={5} />
            </div>
          </section>

          <section className="ui-charts">
            <ChartCard title="Line chart" caption="Synthetic data" spec={{ kind: "line", series: ["Catering", "Housekeeping"], data: months.map((x, i) => ({ x, Catering: 80 + i * 2, Housekeeping: 70 + ((i * 7) % 15) })), domain: [0, 100] }} />
            <ChartCard title="Bar chart" caption="Synthetic data" spec={{ kind: "bar", series: ["Move-ins", "Move-outs"], data: months.map((x, i) => ({ x, "Move-ins": 3 + (i % 4), "Move-outs": 1 + (i % 3) })) }} />
            <ChartCard title="Empty chart" spec={{ kind: "bar", series: ["Units"], data: [] }} />
          </section>

          <section>
            <SectionTitle title="Workflow stepper" />
            <Stepper steps={[
              { label: "Prepared", who: "Contractor accountant", state: "done" },
              { label: "Submitted", who: "Project manager", state: "done" },
              { label: "Counts verified", state: "current" },
              { label: "Certified", state: "waiting" },
              { label: "Approved", state: "waiting" },
            ]} />
            <Stepper vertical steps={[
              { label: "Request raised", who: "Resident", at: "10 Dec, 09:12", state: "done" },
              { label: "Coordinator review", state: "returned" },
              { label: "Unit allocated", state: "waiting" },
            ]} />
          </section>

          <section>
            <SectionTitle title="Data table" />
            <div className="forms-table-wrap">
              <table className="hs-table">
                <thead><tr><th>Ref</th><th>Title</th><th>Status</th><th>Due</th><th><span className="ui-visually-hidden">Actions</span></th></tr></thead>
                <tbody>
                  {[["WO-0018", "Insect traps · Main kitchen", "In progress", 3], ["NCR-0004", "Chiller out of limit", "Overdue", -5], ["FN-1001", "Final internal temperature", "Awaiting sign-off", 20]].map(([r, t, s, h]) => (
                    <tr key={r as string} className="clickable" onClick={() => setDrawer(true)}>
                      <td><strong>{r}</strong></td><td>{t}</td><td><StatusBadge status={s as string} /></td><td><SlaChip due={hours(h as number)} /></td>
                      <td><RowMenu items={[{ label: "Open", onClick: () => setDrawer(true) }, { label: "Assign", onClick: () => setToast(true) }, { label: "Cancel", danger: true, onClick: () => setToast(true) }]} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <SectionTitle title="Empty state and skeleton" />
            <EmptyState icon="check" text="Nothing on the red list." />
            <div className="ui-skel ui-skel-row" />
          </section>

          <section>
            <SectionTitle title="Icons · Lucide 18px, stroke 1.75" />
            <div className="ui-row">{ICONS.map((n) => <span key={n} className="ui-swatch"><Icon name={n} />{n}</span>)}</div>
          </section>
        </div>
      </main>
      {drawer && (
        <div className="ops-modal-backdrop" onClick={() => setDrawer(false)}>
          <div className="ops-modal" role="dialog" aria-modal="true" aria-label="Record drawer" onClick={(e) => e.stopPropagation()}>
            <header><div><span className="eyebrow">WO-0018</span><h2>Insect traps · Main kitchen</h2></div><button aria-label="Close" onClick={() => setDrawer(false)}><Icon name="close" /></button></header>
            <div className="forms-tabs"><button className="active">Details</button><button>Workflow</button><button>History</button><button>Attachments</button></div>
            <p>Record drawer: right side (left in Arabic), 560px; tabs Details · Workflow · History · Attachments.</p>
            <footer><Button onClick={() => setDrawer(false)}>Close</Button><Button kind="primary">Assign</Button></footer>
          </div>
        </div>
      )}
      {toast && <div className="ops-toast" role="status" aria-live="polite" onAnimationEnd={() => setTimeout(() => setToast(false), 4000)}>Saved · <button className="ui-btn tertiary compact" onClick={() => setToast(false)}>Undo</button></div>}
    </div>
  )
}
