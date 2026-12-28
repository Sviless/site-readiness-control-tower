import type { Task } from "./types";

export const RUNS = 1500;

/** Small seeded generator (mulberry32), so the same plan always gives the same forecast. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function triangular(u: number, low: number, likely: number, high: number) {
  if (high <= low) return low;
  const cut = (likely - low) / (high - low);
  return u < cut
    ? low + Math.sqrt(u * (high - low) * (likely - low))
    : high - Math.sqrt((1 - u) * (high - low) * (high - likely));
}

/** Predecessors first. Throws on a loop or an unknown predecessor, because no forecast is valid then. */
export function sortTasks(tasks: Task[]): Task[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const state = new Map<string, "open" | "done">();
  const sorted: Task[] = [];
  const visit = (task: Task) => {
    if (state.get(task.id) === "done") return;
    if (state.get(task.id) === "open") throw new Error(`Dependency loop at "${task.name}"`);
    state.set(task.id, "open");
    for (const id of task.predecessors) {
      const before = byId.get(id);
      if (!before) throw new Error(`"${task.name}" depends on a missing task`);
      visit(before);
    }
    state.set(task.id, "done");
    sorted.push(task);
  };
  tasks.forEach(visit);
  return sorted;
}

export interface TaskForecast {
  start50: number;
  finish50: number;
  finish80: number;
  /** Share of simulations in which this task sat on the path that set the handover date. */
  criticality: number;
}

export interface Forecast {
  /** Sorted finish days of the milestone, one per simulation. */
  samples: number[];
  p10: number;
  p50: number;
  p90: number;
  tasks: Record<string, TaskForecast>;
}

export function percentile(sorted: number[], p: number) {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
}

export function chanceBy(samples: number[], day: number) {
  return samples.length ? samples.filter((s) => s <= day).length / samples.length : 0;
}

/**
 * Monte Carlo forecast of `milestoneId`.
 * Finished tasks keep their real dates, running tasks can't finish before tomorrow,
 * and unstarted tasks can't start before today. Each task has its own random stream,
 * so two versions of a plan differ only because of the change, not because of luck.
 */
export function forecast(tasks: Task[], milestoneId: string, today: number, runs = RUNS): Forecast {
  const order = sortTasks(tasks);
  const index = new Map(order.map((t, i) => [t.id, i]));
  const target = index.get(milestoneId);
  if (target === undefined) throw new Error("Milestone is not in the plan");
  const preds = order.map((t) => t.predecessors.map((id) => index.get(id)!));
  const random = order.map((t) => rng(hash(t.id)));

  const starts = order.map(() => new Float64Array(runs));
  const finishes = order.map(() => new Float64Array(runs));
  const critical = new Uint32Array(order.length);
  const driver = new Int32Array(order.length);

  for (let run = 0; run < runs; run++) {
    for (let i = 0; i < order.length; i++) {
      const task = order[i];
      const u = random[i]();
      if (task.actualFinish !== null) {
        starts[i][run] = task.actualStart ?? task.actualFinish;
        finishes[i][run] = task.actualFinish;
        driver[i] = -1;
        continue;
      }
      const duration = triangular(u, task.low, task.likely, task.high);
      if (task.actualStart !== null) {
        starts[i][run] = task.actualStart;
        finishes[i][run] = Math.max(today + 1, task.actualStart + duration);
        driver[i] = -1;
        continue;
      }
      let start = today;
      driver[i] = -1;
      for (const p of preds[i]) {
        if (finishes[p][run] > start) {
          start = finishes[p][run];
          driver[i] = p;
        }
      }
      starts[i][run] = start;
      finishes[i][run] = start + duration;
    }
    for (let i = target; i !== -1; i = driver[i]) {
      if (order[i].actualFinish === null) critical[i]++;
    }
  }

  const result: Record<string, TaskForecast> = {};
  order.forEach((task, i) => {
    const f = finishes[i].slice().sort();
    const s = starts[i].slice().sort();
    result[task.id] = {
      start50: percentile(Array.from(s), 0.5),
      finish50: percentile(Array.from(f), 0.5),
      finish80: percentile(Array.from(f), 0.8),
      criticality: critical[i] / runs,
    };
  });
  const samples = Array.from(finishes[target].slice().sort());
  return {
    samples,
    p10: percentile(samples, 0.1),
    p50: percentile(samples, 0.5),
    p90: percentile(samples, 0.9),
    tasks: result,
  };
}
