import { racksThatFit, RESOURCE_META, siteUse, type ResourceUse } from "./capacity";
import { makeRoom, type Action } from "./room";
import { equipmentName, stepRule } from "./rules";
import { chanceBy, forecast, percentile, type Forecast } from "./schedule";
import type { Days, EquipmentRule, Goal, Lever, Plan, Priority, Project, Resource, Rules, Task, Workstream } from "./types";

interface ExpansionUnit extends EquipmentRule {
  resource: Resource;
  name: string;
  owner: string;
  workstream: Workstream;
}

const SUPPLIER: Record<Resource, { owner: string; workstream: Workstream }> = {
  power: { owner: "Power lead", workstream: "Power" },
  liquid: { owner: "Cooling lead", workstream: "Cooling" },
  air: { owner: "Cooling lead", workstream: "Cooling" },
  space: { owner: "Facility lead", workstream: "Facility" },
  network: { owner: "Network lead", workstream: "Network" },
};

interface Needs {
  racks: number;
  kwPerRack: number;
  liquidShare: number;
  needBy: number;
}
export type Request =
  | ({ type: "new"; name: string; priority: Priority; portsPerRack: number; singleCluster: boolean } & Needs)
  | ({ type: "change"; projectId: string } & Needs);

export interface Delivery {
  racks: number;
  siteId: string;
  label: string;
  forecast: Forecast;
}

export type OptionKind = "absorb" | "room" | "hold" | "mix" | "expand" | "shift";

export interface Affected {
  lever: Lever;
  projectId: string;
  project: string;
  owner: string;
  text: string;
  /** Days the project may be interrupted, inside an agreed window. */
  pause: number;
  needsApproval: boolean;
}

export interface Option {
  kind: OptionKind;
  title: string;
  steps: string[];
  feasible: boolean;
  why?: string;
  /** Racks that go into capacity the organization already has. The rest wait for new equipment. */
  reused: number;
  deliveries: Delivery[];
  /** Racks ready by the need date with the required confidence. */
  onTime: number;
  /** Day by which every rack is ready, with the required confidence. */
  allReady: number;
  owners: string[];
  affected: Affected[];
  /** Smallest share of any resource left free at the site afterwards. */
  headroom: { share: number; resource: Resource };
  plan: Plan;
}

export interface Assessment {
  siteId: string;
  before: Project | null;
  after: Project;
  /** Racks that have to go live. For a running project that grows, only the extra ones. */
  needed: number;
  fits: number;
  limit: Resource;
  useBefore: ResourceUse[];
  use: ResourceUse[];
  /** Set when the site can't host these racks at all. */
  blocked: string | null;
  options: Option[];
  recommended: OptionKind | null;
  reason: string;
}

export function handoverId(plan: Plan, siteId: string) {
  return plan.tasks.find((t) => t.siteId === siteId && t.gate === 5)?.id ?? null;
}

export const siteTasks = (plan: Plan, siteId: string) => plan.tasks.filter((t) => t.siteId === siteId);

const units = (count: number, unit: ExpansionUnit) => `${count} × ${unit.name}${count > 1 ? "s" : ""}`;
type Added = { unit: ExpansionUnit; count: number }[];

function newTask(plan: Plan, task: Pick<Task, "id" | "siteId" | "name" | "workstream" | "owner" | "predecessors" | "kind"> & Partial<Task>, days: Days): Task {
  return { low: days[0], likely: days[1], high: days[2], plannedFinish: plan.today + days[1], reported: "green", actualStart: null, actualFinish: null, gate: null, projectId: null, racks: null, ...task };
}

/** Builds the project as it would look if the request were accepted at this site. */
export function requestedProject(plan: Plan, request: Request, siteId: string | null, prefix: string): { before: Project | null; after: Project } {
  const { racks, kwPerRack, liquidShare, needBy } = request;
  if (request.type === "new") {
    if (!siteId) throw new Error("Choose a site for the new project");
    return {
      before: null,
      after: {
        id: `${prefix}-project`, siteId, name: request.name, owner: "Requesting team", stage: "planned", priority: request.priority,
        racks, idleRacks: 0, minRacks: racks, kwPerRack, liquidShare, portsPerRack: request.portsPerRack, singleCluster: request.singleCluster, needBy,
      },
    };
  }
  const before = plan.projects.find((p) => p.id === request.projectId);
  if (!before) throw new Error("That project is not in the plan");
  return {
    before,
    after: {
      ...before, racks, kwPerRack, liquidShare, needBy,
      idleRacks: Math.min(before.idleRacks, racks),
      minRacks: Math.min(before.minRacks, racks),
      stage: before.stage === "waiting" ? "planned" : before.stage,
    },
  };
}

/** The chosen goal comes first and the other two break ties, then the earliest finish. */
const bestFirst = (goal: Goal) => (a: Option, b: Option) => {
  const by = { onTime: b.onTime - a.onTime, reuse: b.reused - a.reused, continuity: a.affected.length - b.affected.length };
  return by[goal] || by.onTime || by.reuse || by.continuity || a.allReady - b.allReady;
};

/** Works out whether a request fits at a site and compares every way of making it fit. */
export function assess(plan: Plan, request: Request, rules: Rules, siteId: string | null, prefix = "req"): Assessment {
  const { before, after } = requestedProject(plan, request, siteId, prefix);
  const site = plan.sites.find((s) => s.id === after.siteId);
  if (!site) throw new Error("That site is not in the plan");
  const { reserve, confidence } = rules;
  const others = plan.projects.filter((p) => p.id !== after.id);
  const running = before && (before.stage === "active" || before.stage === "sustaining") ? before.racks : 0;
  const use = siteUse(site, [...others, after], reserve);
  const useBefore = siteUse(site, plan.projects, reserve);
  const { racks: room, limit } = racksThatFit(site, after, others, reserve);
  const allFit = room >= after.racks;
  // Racks already running stay where they are. If they need an upgrade that doesn't fit, all of them count.
  const upgradeOnly = after.racks <= running;
  const base = upgradeOnly && !allFit ? 0 : Math.min(running, after.racks);
  const needed = after.racks - base;
  const newFits = (total: number) => Math.min(needed, Math.max(0, total - base));
  const fits = newFits(room);
  const result = { siteId: site.id, before, after, needed, fits, limit, use, useBefore };

  if (after.kwPerRack > site.maxKwPerRack) {
    const reason = `${site.name} can only power and cool racks up to ${site.maxKwPerRack} kW. These need ${after.kwPerRack} kW.`;
    return { ...result, fits: 0, blocked: reason, options: [], recommended: null, reason };
  }

  const withProject = (projects: Project[], p: Project) => (projects.some((x) => x.id === p.id) ? projects.map((x) => (x.id === p.id ? p : x)) : [...projects, p]);
  const keepOrder = (projects: Project[]) => plan.projects.map((p) => (p.id === after.id ? after : projects.find((x) => x.id === p.id)!));
  const settled = (projects: Project[]) => (before ? keepOrder(projects) : [...projects, after]);

  function build(args: {
    kind: OptionKind; title: string; steps: string[]; projects: Project[]; actions?: Action[]; added?: Added; 
    /** Racks that fit today, that need room made first, and that need new equipment. */
    split: [now: number, afterRoom: number, afterBuying: number]; feasible?: boolean; why?: string;
    elsewhere?: { siteId: string; name: string; racks: number };
  }): Option {
    const { actions = [], added = [], split, elsewhere } = args;
    // A project that isn't running yet gets a fresh set of deliveries. A running one keeps what is on its way.
    const kept = base === 0 && needed > 0 ? plan.tasks.filter((t) => !(t.kind === "delivery" && t.projectId === after.id)) : plan.tasks;
    const work: Task[] = [];
    for (const a of actions) {
      if (a.lever === "hold") continue;
      const earlier = work.filter((t) => t.id.endsWith(`-${a.projectId}`)).map((t) => t.id);
      work.push(newTask(plan, { id: `${prefix}-${a.lever}-${a.projectId}`, siteId: site!.id, name: a.text, workstream: "Facility", owner: a.lever === "reclaim" ? "Capacity manager" : "Migration lead", predecessors: earlier, kind: "room" }, stepRule(rules, a.lever, a.projectId).days));
    }
    const freed = work.map((t) => t.id);
    const installs: string[] = [];
    for (const { unit, count } of added) {
      const buy = `${prefix}-buy-${unit.resource}`;
      const fit = `${prefix}-fit-${unit.resource}`;
      work.push(newTask(plan, { id: buy, siteId: site!.id, name: `Order ${units(count, unit)}`, workstream: unit.workstream, owner: unit.owner, predecessors: [], kind: "room" }, unit.order));
      work.push(newTask(plan, { id: fit, siteId: site!.id, name: `Install ${units(count, unit)}`, workstream: unit.workstream, owner: unit.owner, predecessors: [buy], kind: "room" }, unit.install));
      installs.push(fit);
    }
    const held = new Set(actions.filter((a) => a.lever === "hold").map((a) => a.projectId));
    let tasks = [...kept.filter((t) => !(t.kind === "delivery" && held.has(t.projectId ?? ""))), ...work];

    /** A site still being built opens first, and room-making from earlier decisions has to finish. */
    const opening = (id: string) => {
      const handover = handoverId(plan, id);
      return [...(handover ? [handover] : []), ...plan.tasks.filter((t) => t.siteId === id && t.kind === "room" && t.actualFinish === null).map((t) => t.id)];
    };
    const deliveries: Delivery[] = [];
    const deliver = (n: number, id: string, label: string, projectId: string, after_: string[]) => {
      if (n <= 0) return;
      const task = newTask(plan, { id: `${prefix}-deliver-${deliveries.length + 1}`, siteId: id, name: `Rack and test ${n} racks for ${after.name}`, workstream: "Commissioning", owner: "Deployment lead", predecessors: [...opening(id), ...after_], kind: "delivery", projectId, racks: n }, rules.deliveryDays);
      tasks = [...tasks, task];
      const f = forecast(tasks.filter((t) => t.siteId === id), task.id, plan.today);
      task.plannedFinish = Math.round(f.p50);
      deliveries.push({ racks: n, siteId: id, label, forecast: f });
    };
    const labels = split.filter((n) => n > 0).length > 1 ? ["Fits today", "After making room", "After expanding"] : Array(3).fill(elsewhere ? site!.name : "All racks");
    deliver(split[0], site!.id, labels[0], after.id, []);
    deliver(split[1], site!.id, labels[1], after.id, freed);
    deliver(split[2], site!.id, labels[2], after.id, [...freed, ...installs]);
    if (elsewhere) deliver(elsewhere.racks, elsewhere.siteId, elsewhere.name, elsewhere.siteId === after.siteId || split[0] === 0 ? after.id : `${prefix}-moved`, []);

    const sites = plan.sites.map((s) => {
      if (s.id !== site!.id || added.length === 0) return s;
      const capacity = { ...s.capacity };
      for (const { unit, count } of added) capacity[unit.resource] += unit.size * count;
      return { ...s, capacity };
    });
    const next: Plan = { ...plan, sites, projects: args.projects, tasks };
    const tightest = siteUse(sites.find((s) => s.id === site!.id)!, args.projects, reserve).reduce((a, b) => (b.capacity > 0 && b.share > a.share ? b : a));
    const affected: Affected[] = actions.map((a) => ({
      lever: a.lever, projectId: a.projectId, project: a.projectName, owner: a.owner, text: a.text, pause: stepRule(rules, a.lever, a.projectId).pause,
      needsApproval: a.lever === "hold" || (stepRule(rules, a.lever, a.projectId).pause > 0 && rules.livePolicy === "owner"),
    }));
    return {
      kind: args.kind, title: args.title, steps: args.steps, feasible: args.feasible ?? true, why: args.why,
      reused: split[0] + split[1] + (elsewhere?.racks ?? 0),
      deliveries,
      onTime: deliveries.reduce((n, d) => n + (chanceBy(d.forecast.samples, after.needBy) >= confidence ? d.racks : 0), 0),
      allReady: deliveries.length ? Math.max(...deliveries.map((d) => percentile(d.forecast.samples, confidence))) : plan.today,
      owners: [...new Set(work.map((t) => t.owner))],
      affected,
      headroom: { share: Math.max(0, 1 - tightest.share), resource: tightest.resource },
      plan: next,
    };
  }

  /** Fewest units that cover what is still missing, including the reserve on the new capacity. */
  const missing = (projects: Project[]): Added =>
    siteUse(site, projects, reserve)
      .filter((u) => u.shortage > 0)
      .map((u) => {
        const unit = { ...rules.equipment[u.resource], ...SUPPLIER[u.resource], resource: u.resource, name: equipmentName(u.resource, rules.equipment[u.resource]) };
        const useful = u.resource === "space" || u.resource === "network" ? unit.size : unit.size * (1 - reserve);
        return { unit, count: Math.ceil(u.shortage / useful - 1e-9) };
      });
  const addSteps = (added: Added) => added.map((a) => `Order and install ${units(a.count, a.unit)}`);

  const options: Option[] = [];
  if (allFit) {
    options.push(build({ kind: "absorb", title: "Use the free capacity", steps: ["No other project is affected and no new equipment is needed"], projects: settled(others), split: [needed, 0, 0] }));
  } else {
    const gentle: Lever[] = ["reclaim", "consolidate", "relocate"];
    const soft = makeRoom(plan, site, after, others, rules, gentle);
    const softFits = newFits(soft.fits);
    const steps = soft.actions.map((a) => a.text);
    if (soft.fits >= after.racks) {
      options.push(build({ kind: "room", title: "Make room in the current space", steps, projects: settled(soft.projects), actions: soft.actions, split: [fits, needed - fits, 0] }));
    } else {
      const hard = makeRoom(plan, site, after, others, rules, [...gentle, "hold"]);
      if (hard.fits >= after.racks) {
        options.push(build({ kind: "hold", title: "Make room and pause lower-priority work", steps: hard.actions.map((a) => a.text), projects: settled(hard.projects), actions: hard.actions, split: [fits, needed - fits, 0] }));
      }
      if (soft.actions.length > 0) {
        const projects = settled(soft.projects);
        const added = missing(projects);
        options.push(build({ kind: "mix", title: "Make room, then add only what is missing", steps: [...steps, ...addSteps(added)], projects, actions: soft.actions, added, split: [fits, softFits - fits, needed - softFits] }));
      }
    }
    const all = settled(others);
    const added = missing(all);
    options.push(build({ kind: "expand", title: "Add all the missing capacity", steps: addSteps(added), projects: all, added, split: [fits, 0, needed - fits] }));

    // Another site is compared here for changes. New projects choose their site up front.
    if (before) {
      const overflow = needed - fits;
      const whole = after.singleCluster;
      const moving = whole ? after.racks : overflow;
      const best = plan.sites
        .filter((s) => s.id !== site.id && after.kwPerRack <= s.maxKwPerRack)
        .map((s) => ({ site: s, ...racksThatFit(s, { ...after, siteId: s.id }, others, reserve) }))
        .sort((a, b) => Math.min(b.racks, moving) - Math.min(a.racks, moving) || Number(b.site.open) - Number(a.site.open))[0];
      if (best) {
        const cantSplit = whole && base > 0;
        const enough = best.racks >= moving;
        const staying = whole ? 0 : after.racks - moving;
        const projects = whole || staying === 0
          ? all.map((p) => (p.id === after.id ? { ...after, siteId: best.site.id } : p))
          : withProject(all.map((p) => (p.id === after.id ? { ...after, racks: staying } : p)), { ...after, id: `${prefix}-moved`, siteId: best.site.id, racks: moving, minRacks: moving, idleRacks: 0, stage: "planned" });
        options.push(build({
          kind: "shift",
          title: whole ? `Move it all to ${best.site.name}` : `Send the overflow to ${best.site.name}`,
          steps: [whole ? `Place all ${moving} racks at ${best.site.name}` : `Place ${moving} racks at ${best.site.name}`],
          projects,
          split: [whole ? 0 : fits, 0, 0],
          elsewhere: { siteId: best.site.id, name: best.site.name, racks: moving },
          feasible: !cantSplit && enough,
          why: cantSplit
            ? "This project is already running as one cluster, so its new racks can't sit at another site."
            : enough ? undefined : `${best.site.name} has room for only ${best.racks} of the ${moving} racks. ${RESOURCE_META[best.limit].label} runs out first.`,
        }));
      }
    }
  }

  const ranked = options.filter((o) => o.feasible).sort(bestFirst(rules.goal));
  const top = ranked[0];
  const percentText = `${Math.round(confidence * 100)}%`;
  let reason = "No option can deliver this request as entered.";
  if (top) {
    if (needed === 0) reason = "No new racks are needed, and the site has room.";
    else if (top.onTime === needed) reason = `${top.title}: all ${needed} racks are ready by the need date, with at least ${percentText} confidence.`;
    else if (top.onTime > 0) reason = rules.goal === "onTime" ? `${top.title}: this gets the most racks ready on time, ${top.onTime} of ${needed}.` : `${top.title}: ${top.onTime} of ${needed} racks are ready by the need date.`;
    else reason = `No option is ${percentText} likely to have racks ready by the need date.`;
    if (needed > 0 && ranked.length > 1 && rules.goal === "continuity") reason += " It disturbs the fewest projects.";
    else if (needed > 0 && ranked.length > 1 && rules.goal === "reuse") reason += " It uses the most existing capacity.";
    else if (needed > 0 && ranked[1]?.onTime === top.onTime && ranked[1].reused < top.reused) reason += " It also depends the least on new equipment.";
  }
  return { ...result, blocked: null, options, recommended: top?.kind ?? null, reason };
}

export interface Placement {
  siteId: string;
  assessment: Assessment;
  best: Option | null;
}

/** Tries a new project at every site, best place first. */
export function placements(plan: Plan, request: Request & { type: "new" }, rules: Rules, prefix = "req"): Placement[] {
  return plan.sites
    .map((s) => {
      const assessment = assess(plan, request, rules, s.id, prefix);
      return { siteId: s.id, assessment, best: assessment.options.find((o) => o.kind === assessment.recommended) ?? null };
    })
    .sort((a, b) => {
      if (!a.best || !b.best) return Number(!!b.best) - Number(!!a.best);
      return bestFirst(rules.goal)(a.best, b.best);
    });
}
