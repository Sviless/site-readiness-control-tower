import { describe, expect, it } from "vitest";
import { chanceBy, forecast, percentile, sortTasks, triangular } from "@/engine/schedule";
import type { Task } from "@/engine/types";

function task(id: string, days: number, predecessors: string[] = [], extra: Partial<Task> = {}): Task {
  return { id, siteId: "s", name: id, workstream: "Power", owner: "x", low: days, likely: days, high: days, predecessors, plannedFinish: 0, reported: "green", actualStart: null, actualFinish: null, gate: null, kind: "build", projectId: null, racks: null, ...extra };
}

describe("schedule", () => {
  it("adds up a chain and waits for the slowest branch", () => {
    const f = forecast([task("a", 5), task("b", 3, ["a"]), task("c", 10, ["a"]), task("d", 2, ["b", "c"])], "d", 100, 50);
    expect(f.p50).toBe(117);
    expect(f.tasks.c.criticality).toBe(1);
    expect(f.tasks.b.criticality).toBe(0);
  });
  it("keeps real dates, and running work can't finish in the past", () => {
    const f = forecast([task("a", 5, [], { actualStart: 0, actualFinish: 9 }), task("b", 3, ["a"], { actualStart: 9 }), task("c", 4, ["b"])], "c", 50, 50);
    expect(f.tasks.a.finish50).toBe(9);
    expect(f.tasks.b.finish50).toBe(51);
    expect(f.p50).toBe(55);
  });
  it("rejects loops and missing predecessors", () => {
    expect(() => sortTasks([task("a", 1, ["b"]), task("b", 1, ["a"])])).toThrow(/loop/);
    expect(() => sortTasks([task("a", 1, ["zz"])])).toThrow(/missing/);
  });
  it("samples a triangular distribution with the right mean and limits", () => {
    const n = 20000;
    const xs = Array.from({ length: n }, (_, i) => triangular((i + 0.5) / n, 10, 20, 60));
    expect(xs.reduce((a, b) => a + b) / n).toBeCloseTo(30, 1);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(10);
    expect(Math.max(...xs)).toBeLessThanOrEqual(60);
  });
  it("is repeatable and calibrated", () => {
    const tasks = [task("a", 5, [], { low: 5, likely: 9, high: 30 })];
    const f = forecast(tasks, "a", 0);
    expect(forecast(tasks, "a", 0).samples).toEqual(f.samples);
    expect(chanceBy(f.samples, percentile(f.samples, 0.8))).toBeCloseTo(0.8, 2);
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2);
  });
});
