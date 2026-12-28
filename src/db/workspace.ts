import { randomUUID } from "node:crypto";
import { asc, desc, eq, lt } from "drizzle-orm";
import { assess, type OptionKind, type Request } from "@/engine/request";
import { changedRules } from "@/engine/rules";
import { samplePlan } from "@/engine/sample";
import { DEFAULT_RULES, type Capacity, type Plan, type Project, type Rules } from "@/engine/types";
import type { Database } from "./client";
import { decisions, projects, rulesToRow, sites, tasks, workspaces, type DecisionSnapshot } from "./schema";

const DAY = 86_400_000;
export const KEEP_DAYS = 30;

export interface Workspace {
  id: string;
  version: number;
  plan: Plan;
  rules: Rules;
}

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export class PlanChangedError extends Error {}
export class NotFeasibleError extends Error {}

/** Prefix for tasks added by the next decision. The preview and the approval must use the same one. */
export const changePrefix = (version: number) => `c${version}`;

async function writePlan(tx: Tx, workspaceId: string, plan: Plan) {
  const siteRows = plan.sites.map((s, position) => ({ workspaceId, id: s.id, position, name: s.name, city: s.city, campus: s.campus, open: s.open, maxKwPerRack: s.maxKwPerRack, ...s.capacity }));
  const projectRows = plan.projects.map((d, position) => ({ workspaceId, position, ...d }));
  const taskRows = plan.tasks.map((t, position) => ({ workspaceId, position, ...t }));
  await tx.delete(sites).where(eq(sites.workspaceId, workspaceId));
  await tx.delete(projects).where(eq(projects.workspaceId, workspaceId));
  await tx.delete(tasks).where(eq(tasks.workspaceId, workspaceId));
  await tx.insert(sites).values(siteRows);
  await tx.insert(projects).values(projectRows);
  await tx.insert(tasks).values(taskRows);
}

export async function createWorkspace(db: Database, now = new Date()): Promise<string> {
  const id = randomUUID();
  const plan = samplePlan(now);
  await db.transaction(async (tx) => {
    await tx.delete(workspaces).where(lt(workspaces.createdAt, new Date(now.getTime() - KEEP_DAYS * DAY)));
    await tx.insert(workspaces).values({ id, startDate: plan.startDate, ...rulesToRow(DEFAULT_RULES) });
    await writePlan(tx, id, plan);
  });
  return id;
}

export async function deleteWorkspace(db: Database, id: string) {
  await db.delete(workspaces).where(eq(workspaces.id, id));
}

async function readWorkspace(db: Database | Tx, id: string, now: Date, lock = false): Promise<Workspace | null> {
  const query = db.select().from(workspaces).where(eq(workspaces.id, id));
  const [row] = lock ? await query.for("update") : await query;
  if (!row) return null;
  // One at a time: a transaction has a single connection.
  const siteRows = await db.select().from(sites).where(eq(sites.workspaceId, id)).orderBy(asc(sites.position));
  const projectRows = await db.select().from(projects).where(eq(projects.workspaceId, id)).orderBy(asc(projects.position));
  const taskRows = await db.select().from(tasks).where(eq(tasks.workspaceId, id)).orderBy(asc(tasks.position));
  return {
    id,
    version: row.version,
    rules: { livePolicy: row.livePolicy, reserve: row.reserve, ...row.planning },
    plan: {
      startDate: row.startDate,
      today: Math.floor((now.getTime() - Date.parse(`${row.startDate}T00:00:00Z`)) / DAY),
      sites: siteRows.map(({ id, name, city, campus, open, maxKwPerRack, power, liquid, air, space, network }) => ({ id, name, city, campus, open, maxKwPerRack, capacity: { power, liquid, air, space, network } })),
      projects: projectRows.map(({ workspaceId: _w, position: _p, ...d }) => d),
      tasks: taskRows.map(({ workspaceId: _w, position: _p, ...t }) => t),
    },
  };
}

export const loadWorkspace = (db: Database, id: string, now = new Date()) => readWorkspace(db, id, now);

export async function listDecisions(db: Database, id: string) {
  return db.select().from(decisions).where(eq(decisions.workspaceId, id)).orderBy(desc(decisions.number));
}

export async function saveRules(db: Database, id: string, rules: Rules) {
  await db.update(workspaces).set(rulesToRow(rules)).where(eq(workspaces.id, id));
}

export interface SiteNumbers {
  version: number;
  sites: { id: string; maxKwPerRack: number; capacity: Capacity }[];
  projects: Pick<Project, "id" | "priority" | "stage" | "idleRacks" | "minRacks">[];
}
export class InvalidNumbersError extends Error {}

/** Corrects site limits and project details. Rack counts and power change through a capacity request instead. */
export async function saveNumbers(db: Database, id: string, input: SiteNumbers, now = new Date()) {
  return db.transaction(async (tx) => {
    const workspace = await readWorkspace(tx, id, now, true);
    if (!workspace) throw new PlanChangedError("This demo has expired. Open a new one from the home page.");
    if (workspace.version !== input.version) throw new PlanChangedError("The plan changed since you opened this page. Reload and enter your changes again.");
    const { plan } = workspace;
    const projects = plan.projects.map((p) => {
      const next = input.projects.find((x) => x.id === p.id);
      if (!next) return p;
      const running = (stage: Project["stage"]) => stage === "active" || stage === "sustaining";
      if (next.stage !== p.stage && !(running(p.stage) && running(next.stage))) throw new InvalidNumbersError(`${p.name} isn't running, so its stage can't be changed here.`);
      if (next.idleRacks > p.racks) throw new InvalidNumbersError(`${p.name} has ${p.racks} racks, so it can't have ${next.idleRacks} idle.`);
      if (next.stage === "sustaining" && next.minRacks > p.racks - next.idleRacks) throw new InvalidNumbersError(`${p.name} uses ${p.racks - next.idleRacks} racks, so its minimum can't be ${next.minRacks}.`);
      return { ...p, priority: next.priority, stage: next.stage, idleRacks: next.idleRacks, minRacks: Math.min(p.racks, next.minRacks) };
    });
    const sites = plan.sites.map((s) => {
      const next = input.sites.find((x) => x.id === s.id);
      return next ? { ...s, maxKwPerRack: next.maxKwPerRack, capacity: next.capacity } : s;
    });
    await writePlan(tx, id, { ...plan, sites, projects });
    await tx.update(workspaces).set({ version: workspace.version + 1 }).where(eq(workspaces.id, id));
  });
}

/** Plain summary of what was asked for, kept with the decision. */
function describe(request: Request, before: Plan["projects"][number] | null): string {
  const size = `${request.racks} racks at ${request.kwPerRack} kW, ${Math.round(request.liquidShare * 100)}% liquid cooled`;
  return before ? `${before.racks} racks at ${before.kwPerRack} kW became ${size}` : `New project: ${size}`;
}

/**
 * Applies an option to the plan and records the decision, or does neither.
 * Everything is worked out again here: numbers sent by the browser are never trusted.
 */
export async function approveRequest(
  db: Database,
  id: string,
  input: { version: number; request: Request; siteId: string | null; rules: Rules; option: OptionKind; rationale: string; costNote: string },
  now = new Date(),
) {
  return db.transaction(async (tx) => {
    const workspace = await readWorkspace(tx, id, now, true);
    if (!workspace) throw new PlanChangedError("This demo has expired. Open a new one from the home page.");
    if (workspace.version !== input.version) throw new PlanChangedError("The plan changed since you opened this page. Reload and check the options again.");
    const { plan } = workspace;
    const { request, rules } = input;
    if (request.type === "change" ? !plan.projects.some((p) => p.id === request.projectId) : !plan.sites.some((s) => s.id === input.siteId)) {
      throw new NotFeasibleError("That project or site is no longer in the plan.");
    }
    const result = assess(plan, request, rules, input.siteId, changePrefix(workspace.version));
    const chosen = result.options.find((o) => o.kind === input.option);
    if (!chosen?.feasible) throw new NotFeasibleError("That option can't be delivered for this request.");
    const snapshot: DecisionSnapshot = {
      siteName: plan.sites.find((s) => s.id === result.siteId)!.name,
      project: result.after.name,
      request: describe(request, result.before),
      needed: result.needed,
      needBy: result.after.needBy,
      steps: chosen.steps,
      reused: chosen.reused,
      costNote: input.costNote,
      changedRules: changedRules(rules, (p) => plan.projects.find((x) => x.id === p)?.name ?? "a removed project"),
      owners: chosen.owners,
      affected: chosen.affected.map(({ text, owner, pause, needsApproval }) => ({ text, owner, pause, needsApproval })),
      options: result.options.map((o) => ({ title: o.title, feasible: o.feasible, reused: o.reused, onTime: o.onTime, allReady: Math.round(o.allReady), chosen: o === chosen })),
    };
    await writePlan(tx, id, chosen.plan);
    await tx.insert(decisions).values({ workspaceId: id, number: workspace.version, title: chosen.title, rationale: input.rationale, snapshot });
    await tx.update(workspaces).set({ version: workspace.version + 1, ...rulesToRow(rules) }).where(eq(workspaces.id, id));
    return workspace.version;
  });
}
