import type { Plan, Project, ReportedStatus, Site, Task, Workstream } from "./types";
import type { Request } from "./request";

/** Entirely fictional program: invented sites, platforms, quantities and dates. */

const sites: Site[] = [
  { id: "qro", name: "Bajío Main Hall", city: "Querétaro", campus: "bajio", open: true, maxKwPerRack: 140, capacity: { power: 2400, liquid: 1500, air: 1100, space: 90, network: 3600 } },
  { id: "anx", name: "Bajío Annex", city: "Querétaro", campus: "bajio", open: true, maxKwPerRack: 10, capacity: { power: 400, liquid: 0, air: 380, space: 40, network: 1200 } },
  { id: "phx", name: "Mesa 2", city: "Phoenix", campus: "mesa", open: false, maxKwPerRack: 140, capacity: { power: 3600, liquid: 2400, air: 1300, space: 80, network: 3072 } },
  { id: "dub", name: "Liffey 1", city: "Dublin", campus: "liffey", open: false, maxKwPerRack: 20, capacity: { power: 1200, liquid: 0, air: 1100, space: 70, network: 2048 } },
];

const base = { idleRacks: 0, singleCluster: false, needBy: 0 };
const projects: Project[] = [
  { ...base, id: "kestrel", siteId: "qro", name: "Kestrel GPU training", owner: "AI platform team", stage: "active", priority: 1, racks: 10, minRacks: 10, kwPerRack: 110, liquidShare: 0.8, portsPerRack: 72, singleCluster: true },
  { ...base, id: "heron", siteId: "qro", name: "Heron general compute", owner: "Compute team", stage: "active", priority: 2, racks: 24, idleRacks: 5, minRacks: 19, kwPerRack: 16, liquidShare: 0, portsPerRack: 32 },
  { ...base, id: "merlin", siteId: "qro", name: "Merlin legacy platform", owner: "Sustaining team", stage: "sustaining", priority: 3, racks: 20, idleRacks: 4, minRacks: 8, kwPerRack: 9, liquidShare: 0, portsPerRack: 24 },
  { ...base, id: "wren", siteId: "qro", name: "Wren regression testing", owner: "Quality team", stage: "sustaining", priority: 3, racks: 14, idleRacks: 2, minRacks: 5, kwPerRack: 8, liquidShare: 0, portsPerRack: 24 },
  { ...base, id: "robin", siteId: "anx", name: "Robin lab tools", owner: "Lab operations", stage: "sustaining", priority: 3, racks: 10, minRacks: 10, kwPerRack: 6, liquidShare: 0, portsPerRack: 16 },
  { ...base, id: "condor", siteId: "phx", name: "Condor GPU training", owner: "AI platform team", stage: "planned", priority: 1, racks: 14, minRacks: 14, kwPerRack: 110, liquidShare: 0.8, portsPerRack: 72, singleCluster: true, needBy: 290 },
  { ...base, id: "osprey", siteId: "phx", name: "Osprey storage", owner: "Storage team", stage: "planned", priority: 3, racks: 24, minRacks: 24, kwPerRack: 12, liquidShare: 0, portsPerRack: 24, needBy: 270 },
  { ...base, id: "egret", siteId: "dub", name: "Egret web services", owner: "Web team", stage: "planned", priority: 2, racks: 44, minRacks: 44, kwPerRack: 16, liquidShare: 0, portsPerRack: 32, needBy: 205 },
];

type Row = {
  key: string;
  name: string;
  ws: Workstream;
  owner: string;
  days: [number, number, number];
  after: string[];
  gate?: Task["gate"];
};

const TEMPLATE: Row[] = [
  { key: "lease", name: "Colocation contract and due diligence", ws: "Facility", owner: "Site selection lead", days: [25, 35, 55], after: [] },
  { key: "design", name: "Design freeze", ws: "Facility", owner: "Facility lead", days: [20, 28, 40], after: ["lease"] },
  { key: "ups", name: "Buy switchgear and UPS", ws: "Power", owner: "Power lead", days: [85, 105, 160], after: ["design"] },
  { key: "cdu", name: "Buy coolant distribution units", ws: "Cooling", owner: "Cooling lead", days: [60, 80, 120], after: ["design"] },
  { key: "net", name: "Buy core network", ws: "Network", owner: "Network lead", days: [45, 60, 95], after: ["design"] },
  { key: "rows", name: "Build rack rows and containment", ws: "Facility", owner: "Facility lead", days: [25, 35, 50], after: ["design"] },
  { key: "l1", name: "Factory acceptance tests", ws: "Commissioning", owner: "Commissioning lead", days: [4, 6, 12], after: ["ups"], gate: 1 },
  { key: "elec", name: "Install power chain", ws: "Power", owner: "Power lead", days: [18, 24, 38], after: ["l1", "rows"] },
  { key: "mech", name: "Install cooling loop", ws: "Cooling", owner: "Cooling lead", days: [16, 22, 34], after: ["cdu", "rows"] },
  { key: "cable", name: "Install network and cabling", ws: "Network", owner: "Network lead", days: [12, 18, 28], after: ["net", "rows"] },
  { key: "l2", name: "Installation checks", ws: "Commissioning", owner: "Commissioning lead", days: [3, 5, 9], after: ["elec", "mech", "cable"], gate: 2 },
  { key: "l3", name: "Equipment start-up", ws: "Commissioning", owner: "Commissioning lead", days: [5, 7, 12], after: ["l2"], gate: 3 },
  { key: "l4", name: "Functional performance tests", ws: "Commissioning", owner: "Commissioning lead", days: [6, 9, 15], after: ["l3"], gate: 4 },
  { key: "l5", name: "Integrated systems test and handover", ws: "Commissioning", owner: "Commissioning lead", days: [5, 8, 14], after: ["l4"], gate: 5 },
];

type Progress = Record<string, [start: number, finish: number | null]>;
const progress: Record<string, { offset: number; done: Progress; reported: Record<string, ReportedStatus> }> = {
  phx: {
    offset: 22,
    done: { lease: [22, 60], design: [60, 95], ups: [97, null], cdu: [99, null], rows: [100, null] },
    reported: { rows: "amber" },
  },
  dub: {
    offset: -45,
    done: { lease: [-45, -12], design: [-12, 15], ups: [15, 116], cdu: [15, 90], net: [18, 78], rows: [20, 56], l1: [116, null], mech: [90, 113], cable: [78, 97] },
    reported: { elec: "amber" },
  },
};

function buildTasks(siteId: string): Task[] {
  const { offset, done, reported } = progress[siteId];
  const planned = new Map<string, number>();
  return TEMPLATE.map((row) => {
    const start = Math.max(offset, ...row.after.map((k) => planned.get(k)!));
    const plannedFinish = start + row.days[1];
    planned.set(row.key, plannedFinish);
    const actual = done[row.key];
    return {
      id: `${siteId}-${row.key}`,
      siteId,
      name: row.name,
      workstream: row.ws,
      owner: row.owner,
      low: row.days[0],
      likely: row.days[1],
      high: row.days[2],
      predecessors: row.after.map((k) => `${siteId}-${k}`),
      plannedFinish,
      reported: reported[row.key] ?? "green",
      actualStart: actual?.[0] ?? null,
      actualFinish: actual?.[1] ?? null,
      gate: row.gate ?? null,
      kind: "build",
      projectId: null,
      racks: null,
    };
  });
}

export const SAMPLE_TODAY = 120;

/** The status date is always "today", so the demo never looks out of date. */
export function samplePlan(now = new Date()): Plan {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - SAMPLE_TODAY));
  return {
    startDate: start.toISOString().slice(0, 10),
    today: SAMPLE_TODAY,
    sites,
    projects,
    tasks: sites.filter((s) => !s.open).flatMap((s) => buildTasks(s.id)),
  };
}

/** The opening example: a project nobody planned for needs space in a working hall. */
export const SAMPLE_REQUEST: Request & { type: "new" } = {
  type: "new", name: "Falcon AI inference", priority: 1, racks: 16, kwPerRack: 30, liquidShare: 0.4, portsPerRack: 48, singleCluster: false, needBy: SAMPLE_TODAY + 75,
};
