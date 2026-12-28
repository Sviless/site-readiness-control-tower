import { perRack, racksThatFit } from "./capacity";
import type { Lever, Plan, Project, Rules, Site } from "./types";

export interface Action {
  lever: Lever;
  projectId: string;
  projectName: string;
  owner: string;
  /** Racks removed, moved or put on hold. */
  racks: number;
  toSiteId: string | null;
  text: string;
}

const swap = (projects: Project[], next: Project) => projects.map((p) => (p.id === next.id ? next : p));

function propose(lever: Lever, p: Project, projects: Project[], plan: Plan, rules: Rules, priority: number): Action | null {
  const base = { lever, projectId: p.id, projectName: p.name, owner: p.owner, toSiteId: null };
  if (lever === "reclaim") {
    return p.idleRacks > 0 ? { ...base, racks: p.idleRacks, text: `Reclaim ${p.idleRacks} idle racks from ${p.name}` } : null;
  }
  if (lever === "hold") {
    return p.stage === "planned" && p.priority > priority ? { ...base, racks: p.racks, text: `Put ${p.name} on hold (${p.racks} racks)` } : null;
  }
  if (p.stage !== "sustaining" || rules.livePolicy === "never") return null;
  if (lever === "consolidate") {
    const cut = p.racks - p.minRacks;
    return cut > 0 ? { ...base, racks: cut, text: `Consolidate ${p.name} from ${p.racks} to ${p.minRacks} racks` } : null;
  }
  const from = plan.sites.find((s) => s.id === p.siteId)!;
  const target = plan.sites.find(
    (s) =>
      s.id !== from.id && s.open && s.campus === from.campus && s.maxKwPerRack < from.maxKwPerRack && p.kwPerRack <= s.maxKwPerRack &&
      racksThatFit(s, { ...p, siteId: s.id }, projects, rules.reserve).racks >= p.racks,
  );
  return target ? { ...base, racks: p.racks, toSiteId: target.id, text: `Move ${p.name} (${p.racks} racks) to ${target.name}` } : null;
}

function apply(projects: Project[], action: Action): Project[] {
  const p = projects.find((x) => x.id === action.projectId)!;
  switch (action.lever) {
    case "reclaim":
      return swap(projects, { ...p, racks: p.racks - p.idleRacks, idleRacks: 0 });
    case "consolidate":
      return swap(projects, { ...p, racks: Math.min(p.racks, p.minRacks), idleRacks: 0 });
    case "relocate":
      return swap(projects, { ...p, siteId: action.toSiteId! });
    case "hold":
      return swap(projects, { ...p, stage: "waiting" });
  }
}

/**
 * Frees capacity at a site for `incoming`, touching as few projects as possible.
 * Works down the levers until it fits, lowest-priority projects first, then drops every step
 * that turned out not to be needed, starting with the most disruptive.
 */
export function makeRoom(plan: Plan, site: Site, incoming: Project, others: Project[], rules: Rules, levers: readonly Lever[]) {
  const fitsWith = (projects: Project[]) => Math.min(incoming.racks, racksThatFit(site, incoming, projects, rules.reserve).racks);
  let projects = others;
  let actions: Action[] = [];
  for (const lever of levers.filter((l) => rules.levers[l].use)) {
    const here = projects
      .filter((p) => p.siteId === site.id && p.stage !== "waiting")
      .sort((a, b) => b.priority - a.priority || perRack(b).power * b.racks - perRack(a).power * a.racks || a.id.localeCompare(b.id));
    for (const { id } of here) {
      if (fitsWith(projects) >= incoming.racks) break;
      const action = propose(lever, projects.find((p) => p.id === id)!, projects, plan, rules, incoming.priority);
      if (!action) continue;
      projects = apply(projects, action);
      actions.push(action);
    }
  }
  const reached = fitsWith(projects);
  for (const action of [...actions].reverse()) {
    const { projects: without, actions: rest } = replay(others, actions.filter((a) => a !== action), plan, rules, incoming.priority);
    if (fitsWith(without) >= reached) {
      projects = without;
      actions = rest;
    }
  }
  return { projects, actions, fits: reached };
}

/** Rebuilds the steps from scratch, because dropping one changes the rack counts of later ones. */
function replay(others: Project[], actions: Action[], plan: Plan, rules: Rules, priority: number) {
  let projects = others;
  const kept: Action[] = [];
  for (const { lever, projectId } of actions) {
    const action = propose(lever, projects.find((p) => p.id === projectId)!, projects, plan, rules, priority);
    if (!action) continue;
    projects = apply(projects, action);
    kept.push(action);
  }
  return { projects, actions: kept };
}
