import type { Metadata } from "next";
import Link from "next/link";
import { siteUse } from "@/engine/capacity";
import { handoverId, siteTasks } from "@/engine/request";
import { forecast, percentile } from "@/engine/schedule";
import { arrivals, hiddenDelays } from "@/engine/status";
import type { Stage } from "@/engine/types";
import { AxisLabels, CapacityBars, GateLine, RangeKey, RangeStrip, Status, type Axis } from "@/components/marks";
import { chanceText, longDate, percent } from "@/components/format";
import { requireWorkspace } from "../../session";

export const metadata: Metadata = { title: "Overview" };

const STAGE: Record<Stage, string> = { active: "Running", sustaining: "Sustaining", planned: "Planned", waiting: "On hold" };

export default async function Overview() {
  const { plan, rules } = await requireWorkspace();
  const rows = plan.sites.map((site) => {
    const tasks = siteTasks(plan, site.id);
    const handover = handoverId(plan, site.id);
    return {
      site, tasks,
      projects: plan.projects.filter((p) => p.siteId === site.id && p.stage !== "waiting"),
      arriving: arrivals(plan, site.id, rules.confidence),
      hidden: handover ? hiddenDelays(tasks, forecast(tasks, handover, plan.today), rules.lateDays) : [],
    };
  });
  const arriving = rows.flatMap((r) => r.arriving);
  const days = arriving.flatMap((a) => [a.forecast.p10, a.forecast.p90, percentile(a.forecast.samples, rules.confidence), a.project.needBy]);
  const axis: Axis = { startDate: plan.startDate, from: Math.min(...days) - 12, to: Math.max(...days) + 12 };
  const safe = arriving.filter((a) => a.level === "good").length;
  const hidden = rows.flatMap((r) => r.hidden.map((m) => ({ ...m, site: r.site })));
  const waiting = plan.projects.filter((p) => p.stage === "waiting");
  const idle = plan.projects.filter((p) => p.stage !== "waiting").reduce((n, p) => n + p.idleRacks, 0);

  return (
    <>
      <h1 className="text-3xl">{safe} of {arriving.length} upcoming deliveries are likely to be on time</h1>
      <p className="mt-2 max-w-prose text-muted">
        Likely means a chance of {percent(rules.confidence)} or more. {idle > 0 ? `${idle} idle racks across all sites could be reclaimed.` : "No idle racks are left to reclaim."}
      </p>
      <div className="mt-5"><RangeKey confidence={rules.confidence} /></div>

      <div className="mt-4 grid gap-4">
        {rows.map((r) => (
          <section key={r.site.id} className="panel grid gap-x-10 gap-y-6 p-5 lg:grid-cols-[1fr_18rem]">
            <div className="min-w-0">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-xl">{r.site.name}</h2>
                  <p className="text-sm text-muted">{r.site.city}, {r.site.open ? "in operation" : "being built"}, racks up to {r.site.maxKwPerRack} kW</p>
                </div>
                {!r.site.open && <GateLine tasks={r.tasks} />}
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[30rem] text-left text-sm">
                  <thead className="text-muted"><tr>{["Project", "Stage", "Priority", "Racks", "Idle"].map((h) => <th key={h} className="py-1.5 pr-4 font-semibold">{h}</th>)}</tr></thead>
                  <tbody>
                    {r.projects.map((p) => (
                      <tr key={p.id} className="border-t border-line">
                        <td className="py-1.5 pr-4 font-semibold">{p.name}</td><td className="pr-4">{STAGE[p.stage]}</td><td className="pr-4">{p.priority}</td><td className="pr-4">{p.racks}</td><td>{p.idleRacks || "None"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {r.arriving.length > 0 && (
                <div className="mt-6 grid gap-4">
                  {r.arriving.map((a, i) => (
                    <div key={i}>
                      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                        <strong>{a.racks} racks for {a.project.name}</strong>
                        <Status level={a.level}>{chanceText(a.chance)} chance by {longDate(plan.startDate, a.project.needBy)}</Status>
                        <span className="text-muted">{percent(rules.confidence)} confidence by {longDate(plan.startDate, percentile(a.forecast.samples, rules.confidence))}</span>
                      </p>
                      <RangeStrip axis={axis} forecast={a.forecast} needBy={a.project.needBy} label={a.project.name} confidence={rules.confidence} />
                    </div>
                  ))}
                  <AxisLabels axis={axis} />
                </div>
              )}
            </div>
            <CapacityBars use={siteUse(r.site, plan.projects, rules.reserve)} />
          </section>
        ))}
      </div>

      {waiting.length > 0 && (
        <section className="mt-10">
          <h2 className="text-2xl">On hold until there is capacity</h2>
          <ul className="mt-3 grid gap-2">{waiting.map((p) => <li key={p.id}><strong>{p.name}</strong>, {p.racks} racks, was needed by {longDate(plan.startDate, p.needBy)}. Owner: {p.owner}.</li>)}</ul>
        </section>
      )}

      <section className="mt-10">
        <h2 className="text-2xl">Reported green, forecast late</h2>
        {hidden.length === 0 ? <p className="mt-2 text-muted">Nothing here. Every task that reports green is forecast within {rules.lateDays} days of its plan.</p> : (
          <>
            <p className="mt-2 max-w-prose text-muted">Ask about these first. The owner reports no problem, but the task is heading for more than {rules.lateDays} days past its plan.</p>
            <div className="panel mt-4 overflow-x-auto">
              <table className="w-full min-w-[44rem] text-left text-sm">
                <thead className="text-muted"><tr>{["Task", "Site", "Owner", "Forecast vs plan", "Sets the opening date"].map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr></thead>
                <tbody>
                  {hidden.map((m) => (
                    <tr key={m.task.id} className="border-t border-line">
                      <td className="px-4 py-3 font-semibold">{m.task.name}</td>
                      <td className="px-4 py-3"><Link className="underline underline-offset-4" href={`/schedule?site=${m.site.id}`}>{m.site.name}</Link></td>
                      <td className="px-4 py-3">{m.task.owner}</td><td className="px-4 py-3">{m.daysLate} days late</td><td className="px-4 py-3">in {percent(m.criticality)} of forecasts</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </>
  );
}
