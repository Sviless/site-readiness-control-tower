import { beforeAll, describe, expect, it } from "vitest";
import { openLocalDatabase, type Database } from "@/db/client";
import { approveRequest, changePrefix, createWorkspace, listDecisions, loadWorkspace, saveNumbers, saveRules } from "@/db/workspace";
import { assess } from "@/engine/request";
import { SAMPLE_REQUEST, SAMPLE_TODAY, samplePlan } from "@/engine/sample";
import { DEFAULT_RULES } from "@/engine/types";

const now = new Date("2026-06-01T12:00:00Z");
const approval = { request: SAMPLE_REQUEST, siteId: "qro", rules: DEFAULT_RULES, option: "room" as const, rationale: "No new equipment needed.", costNote: "Our estimate: 40 hours" };
let db: Database;
beforeAll(async () => {
  db = await openLocalDatabase();
});

describe("workspace", () => {
  it("round-trips the sample plan and rules unchanged", async () => {
    const id = await createWorkspace(db, now);
    const w = (await loadWorkspace(db, id, now))!;
    expect(w.plan).toEqual(samplePlan(now));
    expect(w.rules).toEqual(DEFAULT_RULES);
    const custom = { ...DEFAULT_RULES, livePolicy: "never" as const, reserve: 0.2, confidence: 0.9, steps: { "reclaim-wren": { days: [1, 2, 3] as [number, number, number], pause: 1 } } };
    await saveRules(db, id, custom);
    expect((await loadWorkspace(db, id, now))!.rules).toEqual(custom);
  });
  it("moves the status date forward with the calendar", async () => {
    const id = await createWorkspace(db, now);
    expect((await loadWorkspace(db, id, new Date("2026-06-04T01:00:00Z")))!.plan.today).toBe(SAMPLE_TODAY + 3);
  });
  it("applies an approved option exactly as previewed, and logs it", async () => {
    const id = await createWorkspace(db, now);
    const before = (await loadWorkspace(db, id, now))!;
    const preview = assess(before.plan, SAMPLE_REQUEST, DEFAULT_RULES, "qro", changePrefix(1)).options.find((o) => o.kind === "room")!;
    await approveRequest(db, id, { version: 1, ...approval }, now);
    const after = (await loadWorkspace(db, id, now))!;
    expect(after.version).toBe(2);
    expect(after.plan).toEqual(preview.plan);
    const [log] = await listDecisions(db, id);
    expect(log.snapshot.reused).toBe(preview.reused);
    expect(log.snapshot.costNote).toBe(approval.costNote);
    expect(log.snapshot.options.filter((o) => o.chosen)).toHaveLength(1);
  });
  it("refuses outdated, impossible or unknown requests and leaves the plan alone", async () => {
    const id = await createWorkspace(db, now);
    await expect(approveRequest(db, id, { version: 9, ...approval }, now)).rejects.toThrow(/changed/);
    await expect(approveRequest(db, id, { version: 1, ...approval, siteId: "dub" }, now)).rejects.toThrow(/can't be delivered/);
    await expect(approveRequest(db, id, { version: 1, ...approval, siteId: "nope" }, now)).rejects.toThrow(/no longer/);
    expect((await loadWorkspace(db, id, now))!.plan).toEqual(samplePlan(now));
    expect(await listDecisions(db, id)).toHaveLength(0);
  });
  it("saves site and project numbers, and refuses ones that contradict each other", async () => {
    const id = await createWorkspace(db, now);
    const { plan } = (await loadWorkspace(db, id, now))!;
    const input = { version: 1, sites: plan.sites.map((s) => ({ ...s, capacity: { ...s.capacity, air: 2000 } })), projects: plan.projects.map((p) => (p.id === "wren" ? { ...p, minRacks: 7, racks: 999 } : p)) };
    await expect(saveNumbers(db, id, { ...input, projects: input.projects.map((p) => ({ ...p, idleRacks: 500 })) }, now)).rejects.toThrow(/idle/);
    await expect(saveNumbers(db, id, { ...input, projects: input.projects.map((p) => (p.id === "wren" ? { ...p, minRacks: 13 } : p)) }, now)).rejects.toThrow(/minimum/);
    await expect(saveNumbers(db, id, { ...input, projects: input.projects.map((p) => (p.id === "condor" ? { ...p, stage: "active" as const } : p)) }, now)).rejects.toThrow(/stage/);
    await saveNumbers(db, id, input, now);
    const after = (await loadWorkspace(db, id, now))!;
    expect(after.version).toBe(2);
    expect(after.plan.sites.every((s) => s.capacity.air === 2000)).toBe(true);
    expect(after.plan.projects.find((p) => p.id === "wren")).toMatchObject({ minRacks: 7, racks: 14 });
    await expect(saveNumbers(db, id, input, now)).rejects.toThrow(/changed/);
  });
  it("keeps visitors apart and accepts a second request", async () => {
    const [a, b] = [await createWorkspace(db, now), await createWorkspace(db, now)];
    await approveRequest(db, a, { version: 1, ...approval }, now);
    await approveRequest(db, a, { version: 2, ...approval, option: "expand", request: { ...SAMPLE_REQUEST, name: "Second", racks: 20 } }, now);
    expect(await listDecisions(db, a)).toHaveLength(2);
    expect((await loadWorkspace(db, b, now))!.plan).toEqual(samplePlan(now));
  });
});
