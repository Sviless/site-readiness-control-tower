import { describe, expect, it } from "vitest";
import { perRack, racksThatFit, siteLoad, siteUse } from "@/engine/capacity";
import { assess, placements, type Option, type Request } from "@/engine/request";
import { SAMPLE_REQUEST, samplePlan } from "@/engine/sample";
import { arrivals, hiddenDelays } from "@/engine/status";
import { forecast } from "@/engine/schedule";
import { changedRules, withDay } from "@/engine/rules";
import { DEFAULT_RULES, type Plan, type Project, type Rules, type Site } from "@/engine/types";

const plan = samplePlan(new Date("2026-06-01T12:00:00Z"));
const rules = DEFAULT_RULES;
const grow = (projectId: string, racks: number, needBy = 200, p = plan): Request => {
  const { kwPerRack, liquidShare } = p.projects.find((x) => x.id === projectId)!;
  return { type: "change", projectId, racks, kwPerRack, liquidShare, needBy };
};
const pick = (request: Request, kind: string, site: string | null = "qro", r: Rules = rules, p: Plan = plan): Option | undefined => assess(p, request, r, site).options.find((o) => o.kind === kind);
const project = (p: Plan, id: string) => p.projects.find((x) => x.id === id)!;

describe("capacity", () => {
  const site: Site = { id: "s", name: "S", city: "", campus: "c", open: true, maxKwPerRack: 200, capacity: { power: 1000, liquid: 500, air: 400, space: 20, network: 1000 } };
  const p: Project = { ...plan.projects[0], id: "a", siteId: "s", racks: 4, kwPerRack: 100, liquidShare: 0.8, portsPerRack: 50 };

  it("splits rack heat between liquid and air", () => {
    expect(perRack(p).liquid).toBeCloseTo(80);
    expect(perRack(p).air).toBeCloseTo(20);
  });
  it("finds the first resource to run out, and keeps the reserve free", () => {
    expect(racksThatFit(site, p, [], 0)).toEqual({ racks: 6, limit: "liquid" }); // 500 / 80
    expect(racksThatFit(site, p, [], 0.2).racks).toBe(5); // 400 / 80
    expect(racksThatFit(site, { ...p, id: "b" }, [p], 0).racks).toBe(2); // 180 / 80
  });
  it("ignores projects on hold", () => {
    expect(siteLoad("s", [{ ...p, stage: "waiting" }]).power).toBe(0);
  });
});

describe("landing an unplanned project", () => {
  it("makes room with idle racks and older projects before adding equipment", () => {
    const a = assess(plan, SAMPLE_REQUEST, rules, "qro");
    expect(a.fits).toBeLessThan(a.needed);
    expect(a.recommended).toBe("room");
    const room = a.options.find((o) => o.kind === "room")!;
    expect(room.onTime).toBe(16);
    expect(room.reused).toBe(16);
    expect(a.options.find((o) => o.kind === "expand")!.reused).toBe(a.fits);
    expect(room.affected.every((x) => ["heron", "merlin", "wren"].includes(x.projectId))).toBe(true);
  });
  it("never touches more projects than needed", () => {
    const { plan: next, affected } = pick(SAMPLE_REQUEST, "room")!;
    const site = next.sites.find((s) => s.id === "qro")!;
    // Undoing any single step must leave the site over its limit.
    for (const { projectId } of affected) {
      const undone = next.projects.map((p) => (p.id === projectId ? project(plan, projectId) : p));
      expect(siteUse(site, undone, rules.reserve).some((u) => u.shortage > 0)).toBe(true);
    }
  });
  it("leaves active work running at full size and only trims its idle racks", () => {
    for (const racks of [16, 26, 40]) {
      for (const o of assess(plan, { ...SAMPLE_REQUEST, racks }, rules, "qro").options) {
        expect(project(o.plan, "kestrel")).toEqual(project(plan, "kestrel"));
        const heron = project(o.plan, "heron");
        expect(heron.racks - heron.idleRacks).toBe(19);
        expect(heron.siteId).toBe("qro");
        for (const p of o.plan.projects.filter((x) => x.stage === "sustaining")) expect(p.racks).toBeGreaterThanOrEqual(p.minRacks);
      }
    }
  });
  it("follows the site's rule about running projects", () => {
    const never = assess(plan, SAMPLE_REQUEST, { ...rules, livePolicy: "never" }, "qro");
    expect(never.options.flatMap((o) => o.affected).every((x) => x.pause === 0)).toBe(true);
    expect(pick(SAMPLE_REQUEST, "room")!.affected.some((x) => x.pause > 0 && x.needsApproval)).toBe(true);
    expect(pick(SAMPLE_REQUEST, "room", "qro", { ...rules, livePolicy: "site" })!.affected.some((x) => x.needsApproval)).toBe(false);
  });
  it("moves older projects to the lower-density area when trimming isn't enough", () => {
    const mix = pick({ ...SAMPLE_REQUEST, racks: 26 }, "mix")!;
    expect(project(mix.plan, "merlin").siteId).toBe("anx");
    expect(mix.deliveries.map((d) => d.label)).toEqual(["Fits today", "After making room", "After expanding"]);
  });
  it("every feasible option delivers all racks and respects limits at every site", () => {
    const cases: [Request, string | null][] = [
      ...[1, 16, 26, 40, 70].flatMap((racks) => ["qro", "phx"].map((s): [Request, string] => [{ ...SAMPLE_REQUEST, racks, priority: 1 }, s])),
      [grow("heron", 40), null], [grow("kestrel", 14), null], [grow("condor", 26, 290), null], [grow("egret", 60, 205), null], [grow("merlin", 5), null],
    ];
    for (const [request, site] of cases) {
      const a = assess(plan, request, rules, site);
      expect(a.options.length).toBeGreaterThan(0);
      for (const o of a.options.filter((x) => x.feasible)) {
        expect(o.deliveries.reduce((n, d) => n + d.racks, 0)).toBe(a.needed);
        for (const s of o.plan.sites) expect(siteUse(s, o.plan.projects, rules.reserve).every((u) => u.shortage === 0), `${o.kind} ${s.id}`).toBe(true);
        expect(new Set(o.plan.tasks.map((t) => t.id)).size).toBe(o.plan.tasks.length);
        expect(new Set(o.plan.projects.map((p) => p.id)).size).toBe(o.plan.projects.length);
      }
    }
  });
  it("pauses only lower-priority planned work, and frees its capacity", () => {
    const o = pick({ ...SAMPLE_REQUEST, racks: 40, priority: 1 }, "hold", "phx");
    expect(o).toBeDefined();
    expect(project(o!.plan, "osprey").stage).toBe("waiting");
    expect(pick({ ...SAMPLE_REQUEST, racks: 40, priority: 3 }, "hold", "phx")).toBeUndefined();
  });
  it("counts only racks that wait for new equipment as not reused", () => {
    const a = assess(plan, { ...SAMPLE_REQUEST, racks: 26 }, rules, "qro");
    for (const o of a.options.filter((x) => x.feasible)) {
      const waiting = o.deliveries.filter((d) => d.label === "After expanding").reduce((n, d) => n + d.racks, 0);
      expect(o.reused).toBe(a.needed - waiting);
    }
    expect(pick({ ...SAMPLE_REQUEST, racks: 26 }, "mix")!.reused).toBeGreaterThan(a.fits);
  });
  it("turns away racks that are too dense for a site", () => {
    const a = assess(plan, SAMPLE_REQUEST, rules, "dub");
    expect(a.blocked).toMatch(/20 kW/);
    expect(a.options).toHaveLength(0);
  });
  it("ranks sites with the best first", () => {
    const list = placements(plan, SAMPLE_REQUEST, rules);
    expect(list[0].siteId).toBe("qro");
    expect(list.slice(-2).every((p) => p.best === null)).toBe(true);
  });
});

describe("changing an existing project", () => {
  it("delivers only the extra racks of a running project", () => {
    const a = assess(plan, grow("kestrel", 14), rules, null);
    expect(a.needed).toBe(4);
  });
  it("won't split a running cluster between sites", () => {
    expect(pick(grow("kestrel", 14), "shift", null)!.feasible).toBe(false);
  });
  it("absorbs a reduction with nothing to deliver", () => {
    const a = assess(plan, grow("merlin", 5), rules, null);
    expect(a.recommended).toBe("absorb");
    expect(a.needed).toBe(0);
  });
  it("makes later requests wait for room that is still being made", () => {
    const next = pick(SAMPLE_REQUEST, "room")!.plan;
    const a = assess(next, grow("kestrel", 11, 300, next), rules, null, "later");
    const delivery = a.options[0].plan.tasks.find((t) => t.id === "later-deliver-1")!;
    expect(delivery.predecessors.some((id) => id.startsWith("req-"))).toBe(true);
  });
});

describe("custom planning numbers", () => {
  const { levers } = rules;
  it("uses a project's own estimate instead of the general one", () => {
    const base = pick(SAMPLE_REQUEST, "room")!;
    const slow = pick(SAMPLE_REQUEST, "room", "qro", { ...rules, steps: { "consolidate-merlin": { days: [90, 100, 120], pause: 9 } } })!;
    expect(slow.allReady).toBeGreaterThan(base.allReady + 50);
    expect(slow.affected.find((a) => a.projectId === "merlin")!.pause).toBe(9);
    expect(slow.plan.tasks.find((t) => t.id === "req-reclaim-heron")).toMatchObject({ low: 4, likely: 7, high: 14 });
  });
  it("skips steps that are switched off", () => {
    const none = assess(plan, SAMPLE_REQUEST, { ...rules, levers: { ...levers, reclaim: { ...levers.reclaim, use: false }, consolidate: { ...levers.consolidate, use: false }, relocate: { ...levers.relocate, use: false } } }, "qro");
    expect(none.options.map((o) => o.kind)).toEqual(["expand"]);
    const noCuts = pick({ ...SAMPLE_REQUEST, racks: 26 }, "mix", "qro", { ...rules, levers: { ...levers, consolidate: { ...levers.consolidate, use: false } } })!;
    expect(noCuts.affected.some((a) => a.lever === "consolidate")).toBe(false);
  });
  it("sizes new equipment and dates from the entered values", () => {
    const o = pick(SAMPLE_REQUEST, "expand", "qro", { ...rules, equipment: { ...rules.equipment, air: { size: 500, order: [1, 1, 1], install: [1, 1, 1] }, power: { size: 500, order: [1, 1, 1], install: [1, 1, 1] } } })!;
    expect(o.steps).toContain("Order and install 1 × 500 kW air handler");
    expect(o.onTime).toBe(16);
  });
  it("lets the goal decide the suggestion", () => {
    expect(assess(plan, SAMPLE_REQUEST, { ...rules, goal: "continuity" }, "qro").recommended).toBe("expand");
    expect(assess(plan, SAMPLE_REQUEST, { ...rules, goal: "reuse" }, "qro").recommended).toBe("room");
  });
  it("asks for later dates when more confidence is needed", () => {
    expect(pick(SAMPLE_REQUEST, "room", "qro", { ...rules, confidence: 0.95 })!.allReady).toBeGreaterThan(pick(SAMPLE_REQUEST, "room", "qro", { ...rules, confidence: 0.5 })!.allReady);
  });
  it("keeps durations in order and lists only what changed", () => {
    expect(withDay([4, 7, 14], 0, 20)).toEqual([20, 20, 20]);
    expect(withDay([4, 7, 14], 2, 5)).toEqual([4, 5, 5]);
    expect(changedRules(rules, String)).toEqual([]);
    const { days, pause, use } = levers.consolidate;
    expect(changedRules({ ...rules, levers: { ...levers, consolidate: { pause, days, use } } }, String)).toEqual([]);
    expect(changedRules({ ...rules, confidence: 0.9, steps: { "relocate-wren": { days: [1, 2, 3], pause: 1 } } }, (id) => id.toUpperCase())).toEqual(["Confidence needed: 90%", expect.stringContaining("only for WREN: 1 to 3 days")]);
  });
});

describe("status", () => {
  it("judges each arriving batch against its own project's date", () => {
    expect(arrivals(plan, "phx", 0.8).map((a) => a.project.id)).toEqual(["condor", "osprey"]);
    expect(arrivals(plan, "qro", 0.8)).toHaveLength(0);
    const next = pick(SAMPLE_REQUEST, "expand")!.plan;
    const falcon = arrivals(next, "qro", 0.8);
    expect(falcon.map((a) => a.level)).toEqual(["good", "critical"]);
  });
  it("flags only green work that can be acted on now", () => {
    const tasks = plan.tasks.filter((t) => t.siteId === "phx");
    const found = hiddenDelays(tasks, forecast(tasks, "phx-l5", plan.today), 7);
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((m) => m.task.reported === "green" && m.daysLate > 7 && m.task.gate === null)).toBe(true);
  });
});
