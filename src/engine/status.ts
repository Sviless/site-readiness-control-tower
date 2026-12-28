import { handoverId, siteTasks } from "./request";
import { chanceBy, forecast, type Forecast } from "./schedule";
import type { Plan, Project, Task } from "./types";

export interface Mismatch {
  task: Task;
  daysLate: number;
  criticality: number;
}

/**
 * Work that reports green although the forecast has it finishing clearly after its planned date.
 * Only work that is running or free to start counts: later tasks just inherit the delay.
 */
export function hiddenDelays(tasks: Task[], result: Forecast, lateDays: number): Mismatch[] {
  const finished = new Set(tasks.filter((t) => t.actualFinish !== null).map((t) => t.id));
  return tasks
    .filter((t) => t.actualFinish === null && t.reported === "green" && result.tasks[t.id])
    .filter((t) => t.actualStart !== null || t.predecessors.every((id) => finished.has(id)))
    .map((task) => ({
      task,
      daysLate: Math.round(result.tasks[task.id].finish50 - task.plannedFinish),
      criticality: result.tasks[task.id].criticality,
    }))
    .filter((m) => m.daysLate > lateDays)
    .sort((a, b) => b.criticality - a.criticality || b.daysLate - a.daysLate);
}

export type Level = "good" | "warning" | "critical";
export const levelOf = (chance: number, confidence: number): Level => (chance >= confidence ? "good" : chance >= 0.5 ? "warning" : "critical");

export interface Arrival {
  project: Project;
  racks: number;
  forecast: Forecast;
  chance: number;
  level: Level;
}

/** Every batch of racks still to go live at a site, each judged against its own need date. */
export function arrivals(plan: Plan, siteId: string, confidence: number): Arrival[] {
  const tasks = siteTasks(plan, siteId);
  const handover = handoverId(plan, siteId);
  return plan.projects
    .filter((p) => p.siteId === siteId && p.stage !== "waiting")
    .flatMap((project) => {
      const deliveries = tasks.filter((t) => t.kind === "delivery" && t.projectId === project.id && t.actualFinish === null);
      const batches = deliveries.length
        ? deliveries.map((t) => ({ racks: t.racks ?? 0, milestone: t.id }))
        : project.stage === "planned" && handover ? [{ racks: project.racks, milestone: handover }] : [];
      return batches.map(({ racks, milestone }) => {
        const result = forecast(tasks, milestone, plan.today);
        const chance = chanceBy(result.samples, project.needBy);
        return { project, racks, forecast: result, chance, level: levelOf(chance, confidence) };
      });
    });
}
