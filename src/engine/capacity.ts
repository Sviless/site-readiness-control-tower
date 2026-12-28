import { RESOURCES, type Capacity, type Project, type Resource, type Site } from "./types";

export const RESOURCE_META: Record<Resource, { label: string; unit: string }> = {
  power: { label: "Power", unit: "kW" },
  liquid: { label: "Liquid cooling", unit: "kW" },
  air: { label: "Air cooling", unit: "kW" },
  space: { label: "Rack positions", unit: "racks" },
  network: { label: "Network ports", unit: "ports" },
};

const RESERVED: Resource[] = ["power", "liquid", "air"];

/** Capacity that may be planned: power and cooling keep a safety reserve. */
export function plannable(site: Site, resource: Resource, reserve: number) {
  return site.capacity[resource] * (RESERVED.includes(resource) ? 1 - reserve : 1);
}

/** What one rack of this project consumes. */
export function perRack(p: Project): Capacity {
  return {
    power: p.kwPerRack,
    liquid: p.kwPerRack * p.liquidShare,
    air: p.kwPerRack * (1 - p.liquidShare),
    space: 1,
    network: p.portsPerRack,
  };
}

export function siteLoad(siteId: string, projects: Project[]): Capacity {
  const total: Capacity = { power: 0, liquid: 0, air: 0, space: 0, network: 0 };
  for (const p of projects) {
    if (p.siteId !== siteId || p.stage === "waiting") continue;
    const unit = perRack(p);
    for (const r of RESOURCES) total[r] += unit[r] * p.racks;
  }
  return total;
}

export interface ResourceUse {
  resource: Resource;
  used: number;
  capacity: number;
  /** Limit after the safety reserve. */
  limit: number;
  shortage: number;
  share: number;
}

const EPSILON = 1e-6;

export function siteUse(site: Site, projects: Project[], reserve: number): ResourceUse[] {
  const load = siteLoad(site.id, projects);
  return RESOURCES.map((resource) => {
    const used = load[resource];
    const capacity = site.capacity[resource];
    const limit = plannable(site, resource, reserve);
    return {
      resource,
      used,
      capacity,
      limit,
      shortage: used - limit > EPSILON ? used - limit : 0,
      share: capacity > 0 ? used / capacity : used > 0 ? Infinity : 0,
    };
  });
}

/** How many racks of `project` fit next to `others`, and which resource stops the next one. */
export function racksThatFit(site: Site, project: Project, others: Project[], reserve: number): { racks: number; limit: Resource } {
  const load = siteLoad(site.id, others);
  const unit = perRack(project);
  let racks = Infinity;
  let limit: Resource = "space";
  for (const r of RESOURCES) {
    if (unit[r] <= 0) continue;
    const fit = Math.max(0, Math.floor((plannable(site, r, reserve) - load[r]) / unit[r] + EPSILON));
    if (fit < racks) {
      racks = fit;
      limit = r;
    }
  }
  return { racks, limit };
}
