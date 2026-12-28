import type { ResourceUse } from "@/engine/capacity";
import { RESOURCE_META } from "@/engine/capacity";
import { percentile, type Forecast } from "@/engine/schedule";
import type { Level } from "@/engine/status";
import type { Task } from "@/engine/types";
import { longDate, monthTicks, number, percent, shortDate } from "./format";

const LEVEL = {
  good: { mark: "✓", box: "bg-good-soft text-good" },
  warning: { mark: "!", box: "bg-warning-soft text-warning" },
  critical: { mark: "✕", box: "bg-critical-soft text-critical" },
};

export function Status({ level, children }: { level: Level; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-sm font-semibold ${LEVEL[level].box}`}>
      <span aria-hidden>{LEVEL[level].mark}</span>
      {children}
    </span>
  );
}

const GATES = ["Factory tests", "Installation checks", "Start-up", "Performance tests", "Integrated test"];

/** Commissioning levels drawn like breakers on a power line: closed when passed, open when not. */
export function GateLine({ tasks }: { tasks: Task[] }) {
  const passed = GATES.map((_, i) => tasks.some((t) => t.gate === i + 1 && t.actualFinish !== null));
  const count = passed.filter(Boolean).length;
  return (
    <div role="img" aria-label={`${count} of 5 commissioning levels passed`} className="w-full max-w-72">
      <svg viewBox="0 0 280 44" className="block w-full">
        <line x1="0" y1="14" x2="14" y2="14" stroke="var(--muted)" strokeWidth="2" />
        {passed.map((ok, i) => {
          const x = 14 + i * 52;
          const color = ok ? "var(--good)" : "var(--muted)";
          return (
            <g key={i} stroke={color} strokeWidth="2" fill={ok ? color : "var(--panel)"}>
              <title>{`L${i + 1} ${GATES[i]}: ${ok ? "passed" : "not passed"}`}</title>
              <line x1={x + 4} y1="14" x2={x + 26} y2={ok ? 14 : 3} />
              <line x1={x + 30} y1="14" x2={x + 52} y2="14" />
              <circle cx={x + 2} cy="14" r="3.5" />
              <circle cx={x + 28} cy="14" r="3.5" />
              <text x={x + 15} y="38" textAnchor="middle" fontSize="13" fontWeight={ok ? 700 : 500} stroke="none" fill={ok ? "var(--ink)" : "var(--muted)"}>{`L${i + 1}`}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export interface Axis {
  startDate: string;
  from: number;
  to: number;
}
const place = (axis: Axis, n: number) => `${Math.min(100, Math.max(0, ((n - axis.from) / (axis.to - axis.from)) * 100))}%`;

/** Date range on a shared axis: bar = 8 in 10 outcomes, dot = the required confidence, vertical line = need date. */
export function RangeStrip({ axis, forecast, needBy, label, confidence }: { axis: Axis; forecast: Forecast; confidence: number; needBy: number | null; label: string }) {
  const { p10, p50, p90 } = forecast;
  const sure = percentile(forecast.samples, confidence);
  const text = `${label}: even odds by ${longDate(axis.startDate, p50)}, ${percent(confidence)} confidence by ${longDate(axis.startDate, sure)}. Likely range ${shortDate(axis.startDate, p10)} to ${shortDate(axis.startDate, p90)}.`;
  return (
    <div className="group relative h-8" tabIndex={0} role="img" aria-label={text}>
      <div className="absolute inset-x-0 top-1/2 h-px bg-line" />
      <div className="slide absolute top-1/2 h-2.5 -translate-y-1/2 rounded bg-accent opacity-45" style={{ left: place(axis, p10), width: `calc(${place(axis, p90)} - ${place(axis, p10)})` }} />
      {needBy !== null && <div className="slide absolute inset-y-0 w-0.5 -translate-x-1/2 bg-ink" style={{ left: place(axis, needBy) }} />}
      <div className="slide absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel bg-accent" style={{ left: place(axis, sure) }} />
      <div className="pointer-events-none absolute bottom-full left-0 z-10 hidden w-72 max-w-full rounded-md bg-ink px-3 py-2 text-sm text-page group-hover:block group-focus:block">{text}</div>
    </div>
  );
}

export function AxisLabels({ axis }: { axis: Axis }) {
  return (
    <div className="relative h-5 text-xs text-muted" aria-hidden>
      {monthTicks(axis.startDate, axis.from, axis.to).map((t) => (
        <span key={t.at} className="absolute -translate-x-1/2" style={{ left: place(axis, t.at) }}>{t.label}</span>
      ))}
    </div>
  );
}

export function RangeKey({ confidence }: { confidence: number }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
      <li className="flex items-center gap-2"><span className="h-2.5 w-6 rounded bg-accent opacity-45" />8 in 10 outcomes</li>
      <li className="flex items-center gap-2"><span className="size-3 rounded-full bg-accent" />{percent(confidence)} confidence</li>
      <li className="flex items-center gap-2"><span className="h-4 w-0.5 bg-ink" />Need date</li>
    </ul>
  );
}

/** Capacity bars. The dark tick is the planning limit. When `before` is given, the light tick shows earlier usage. */
export function CapacityBars({ use, before }: { use: ResourceUse[]; before?: ResourceUse[] }) {
  const shown = use.map((u, i) => ({ ...u, before: before?.[i].share })).filter((u) => u.capacity > 0 || u.used > 0);
  const scale = Math.max(1, ...shown.map((u) => (Number.isFinite(u.share) ? u.share : 1))) * 1.02;
  const at = (share: number) => `${(Math.min(share, scale) / scale) * 100}%`;
  return (
    <div>
      <dl className="grid gap-3">
        {shown.map((u) => {
          const { label, unit } = RESOURCE_META[u.resource];
          const over = u.shortage > 0;
          return (
            <div key={u.resource}>
              <div className="flex flex-wrap justify-between gap-x-3 text-sm">
                <dt>{label}</dt>
                <dd className={over ? "font-semibold text-critical" : "text-muted"}>
                  {over ? `✕ ${number(u.shortage)} ${unit} over the limit` : `${number(u.used)} of ${number(u.capacity)} ${unit}`}
                </dd>
              </div>
              <div className="relative mt-1 h-2.5" aria-hidden>
                <div className="absolute inset-y-0 left-0 rounded bg-track" style={{ width: at(1) }} />
                <div className={`slide absolute inset-y-0 left-0 rounded ${over ? "bg-critical" : "bg-accent"}`} style={{ width: at(u.share) }} />
                {u.capacity > 0 && <div className="absolute -inset-y-1 w-0.5 bg-ink" style={{ left: at(u.limit / u.capacity) }} />}
                {u.before !== undefined && Math.abs(u.before - u.share) > 0.005 && <div className="absolute inset-y-0 w-0.5 bg-panel" style={{ left: at(u.before) }} />}
              </div>
            </div>
          );
        })}
      </dl>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
        <li className="flex items-center gap-2"><span className="h-4 w-0.5 bg-ink" />Planning limit</li>
        {before && <li className="flex items-center gap-2"><span className="relative h-2.5 w-6 rounded bg-muted"><span className="absolute inset-y-0 left-1/2 w-0.5 bg-panel" /></span>Before this request</li>}
      </ul>
    </div>
  );
}
