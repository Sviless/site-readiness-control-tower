import type { Metadata } from "next";
import Link from "next/link";
import { handoverId, siteTasks } from "@/engine/request";
import { forecast as runForecast, percentile } from "@/engine/schedule";
import { AxisLabels, GateLine, type Axis } from "@/components/marks";
import { longDate, percent, shortDate } from "@/components/format";
import { requireWorkspace } from "../../session";

export const metadata: Metadata = { title: "Schedule" };

export default async function Schedule({ searchParams }: { searchParams: Promise<{ site?: string | string[] }> }) {
  const { plan, rules } = await requireWorkspace();
  const wanted = (await searchParams).site;
  const site = plan.sites.find((s) => s.id === wanted) ?? plan.sites.find((s) => siteTasks(plan, s.id).length > 0) ?? plan.sites[0];
  const tasks = siteTasks(plan, site.id);
  const tabs = (
    <>
      <h1 className="text-3xl">Schedule</h1>
      <nav className="mt-4 flex flex-wrap gap-2" aria-label="Site">
        {plan.sites.map((s) => (
          <Link key={s.id} href={`/schedule?site=${s.id}`} aria-current={s.id === site.id ? "page" : undefined} className={`btn ${s.id === site.id ? "btn-main" : ""}`}>{s.name}</Link>
        ))}
      </nav>
    </>
  );
  // A site being built is measured against its opening. A working one, against its latest delivery.
  const milestone = handoverId(plan, site.id) ?? tasks.filter((t) => t.kind === "delivery").at(-1)?.id;
  if (!milestone) {
    return <>{tabs}<p className="mt-6 max-w-prose">No work is scheduled here. {site.name} is in operation, and work appears when you approve a capacity request.</p></>;
  }
  const forecast = runForecast(tasks, milestone, plan.today);
  const needDays = plan.projects.filter((p) => p.siteId === site.id && p.stage === "planned").map((p) => p.needBy);
  const needBy = needDays.length ? Math.min(...needDays) : null;
  const axis: Axis = {
    startDate: plan.startDate,
    from: Math.min(...tasks.map((t) => t.actualStart ?? Infinity), plan.today) - 5,
    to: Math.max(...tasks.map((t) => forecast.tasks[t.id].finish80), needBy ?? 0) + 8,
  };
  const at = (n: number) => `${((n - axis.from) / (axis.to - axis.from)) * 100}%`;
  const width = (a: number, b: number) => `${(Math.max(1, b - a) / (axis.to - axis.from)) * 100}%`;

  return (
    <>
      {tabs}
      <div className="mt-6 flex flex-wrap items-center gap-x-10 gap-y-4">
        {!site.open && <GateLine tasks={tasks} />}
        <p>{site.open ? "Latest delivery" : "Site opens"} by <strong>{longDate(plan.startDate, percentile(forecast.samples, rules.confidence))}</strong> with {percent(rules.confidence)} confidence.</p>
      </div>
      <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
        <li className="flex items-center gap-2"><span className="h-2.5 w-6 rounded bg-muted" />Done</li>
        <li className="flex items-center gap-2"><span className="h-2.5 w-6 rounded bg-accent" />Forecast, often sets the date</li>
        <li className="flex items-center gap-2"><span className="h-2.5 w-6 rounded bg-accent opacity-45" />Forecast, rarely sets the date</li>
        <li className="flex items-center gap-2"><span className="h-4 w-1 bg-warning" />Planned finish</li>
        <li className="flex items-center gap-2"><span className="h-4 border-l-2 border-dashed border-muted" />Today</li>
        <li className="flex items-center gap-2"><span className="h-4 w-0.5 bg-ink" />Earliest need date</li>
      </ul>
      <div className="panel mt-4 overflow-x-auto p-5">
        <table className="w-full min-w-[60rem] border-collapse text-left text-sm">
          <thead className="text-muted">
            <tr><th className="w-72 pb-2 font-semibold">Task</th><th className="pb-2 font-semibold"><AxisLabels axis={axis} /></th><th className="w-28 pb-2 pl-5 font-semibold">Finish</th><th className="w-28 pb-2 font-semibold">Sets the date</th></tr>
          </thead>
          <tbody>
            {tasks.map((t) => {
              const f = forecast.tasks[t.id];
              const done = t.actualFinish !== null;
              const start = done ? t.actualStart ?? t.actualFinish! : f.start50;
              const finish = done ? t.actualFinish! : f.finish50;
              return (
                <tr key={t.id} className="border-t border-line">
                  <th scope="row" className="py-2 pr-4 font-semibold">{t.name}{t.gate ? ` (L${t.gate})` : ""}<br /><span className="font-normal text-muted">{t.owner}</span></th>
                  <td className="relative" title={`${t.name}: ${shortDate(plan.startDate, start)} to ${shortDate(plan.startDate, finish)}. Planned finish ${shortDate(plan.startDate, t.plannedFinish)}.`}>
                    <div className="absolute inset-y-0 border-l-2 border-dashed border-muted" style={{ left: at(plan.today) }} />
                    {needBy !== null && <div className="absolute inset-y-0 w-0.5 bg-ink" style={{ left: at(needBy) }} />}
                    <div className={`absolute top-1/2 h-3 -translate-y-1/2 rounded ${done ? "bg-muted" : "bg-accent"} ${!done && f.criticality < 0.3 ? "opacity-45" : ""}`} style={{ left: at(start), width: width(start, finish) }} />
                    <div className="absolute top-1/2 h-5 w-1 -translate-y-1/2 border border-panel bg-warning" style={{ left: at(t.plannedFinish) }} />
                  </td>
                  <td className="pl-5">{shortDate(plan.startDate, finish)}</td>
                  <td>{done ? "Done" : percent(f.criticality)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
