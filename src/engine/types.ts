/** All dates inside the engine are whole calendar days counted from the program start (day 0). */

export const RESOURCES = ["power", "liquid", "air", "space", "network"] as const;
export type Resource = (typeof RESOURCES)[number];

export type Capacity = Record<Resource, number>;

export interface Site {
  id: string;
  name: string;
  city: string;
  /** Areas on the same campus can take each other's older projects. */
  campus: string;
  /** True for a working site. False while it is still being built. */
  open: boolean;
  /** The densest rack this area can power and cool. */
  maxKwPerRack: number;
  /** Usable capacity after redundancy, not nameplate. */
  capacity: Capacity;
}

/**
 * planned: approved, not running yet. active: running and in full use.
 * sustaining: older work kept alive with minimal needs. waiting: on hold, holds no capacity.
 */
export type Stage = "planned" | "active" | "sustaining" | "waiting";
export type Priority = 1 | 2 | 3;

export interface Project {
  id: string;
  siteId: string;
  name: string;
  owner: string;
  stage: Stage;
  /** 1 is the most important. */
  priority: Priority;
  racks: number;
  /** Racks that hold space, power and cooling but do no work. Included in `racks`. */
  idleRacks: number;
  /** Fewest racks a sustaining project can run on. */
  minRacks: number;
  kwPerRack: number;
  /** Share of rack heat removed by liquid, 0 to 1. The rest needs air cooling. */
  liquidShare: number;
  portsPerRack: number;
  /** Must sit in one place, so it can't be split between sites. */
  singleCluster: boolean;
  needBy: number;
}

export const WORKSTREAMS = ["Facility", "Power", "Cooling", "Network", "Commissioning"] as const;
export type Workstream = (typeof WORKSTREAMS)[number];
export type ReportedStatus = "green" | "amber" | "red";

export interface Task {
  id: string;
  siteId: string;
  name: string;
  workstream: Workstream;
  owner: string;
  /** Optimistic, most likely and pessimistic duration in days. */
  low: number;
  likely: number;
  high: number;
  predecessors: string[];
  /** Finish day in the approved baseline. */
  plannedFinish: number;
  reported: ReportedStatus;
  actualStart: number | null;
  actualFinish: number | null;
  /** Commissioning level (L1 to L5) this task completes, if any. */
  gate: 1 | 2 | 3 | 4 | 5 | null;
  /** build: opening the site. room: freeing or adding capacity. delivery: racks going live for a project. */
  kind: "build" | "room" | "delivery";
  /** For deliveries: which project gets how many racks. */
  projectId: string | null;
  racks: number | null;
}

export interface Plan {
  /** ISO date of day 0. */
  startDate: string;
  /** Status date, as a day number. */
  today: number;
  sites: Site[];
  projects: Project[];
  tasks: Task[];
}

/** Who may decide to shrink or move a project that is already running. */
export const LIVE_POLICIES = ["owner", "site", "never"] as const;
export type LivePolicy = (typeof LIVE_POLICIES)[number];

/** Ways to free capacity, from least to most disruptive. They are tried in this order. */
export const LEVERS = ["reclaim", "consolidate", "relocate", "hold"] as const;
export type Lever = (typeof LEVERS)[number];

/** What decides between options that all work. */
export const GOALS = ["onTime", "reuse", "continuity"] as const;
export type Goal = (typeof GOALS)[number];

/** Low, likely and high duration. */
export type Days = [number, number, number];

export interface LeverRule {
  use: boolean;
  days: Days;
  /** Longest interruption for the project, in days. */
  pause: number;
}
export interface EquipmentRule {
  /** Capacity one unit adds. */
  size: number;
  order: Days;
  install: Days;
}

/** Everything an organization can set for itself. No planning number is fixed in the engine. */
export interface Rules {
  livePolicy: LivePolicy;
  /** Share of power and cooling kept free as a safety margin. */
  reserve: number;
  goal: Goal;
  /** Chance of being on time that counts as on time. */
  confidence: number;
  levers: Record<Lever, LeverRule>;
  /** Estimates for one step on one project, by `stepKey`. They replace the general ones. */
  steps: Record<string, Pick<LeverRule, "days" | "pause">>;
  equipment: Record<Resource, EquipmentRule>;
  /** Racking, cabling and testing a delivery. */
  deliveryDays: Days;
  /** A task that reports green is flagged when its forecast is later than plan by more than this. */
  lateDays: number;
}

/** Starting values only. They are illustrative, and every one can be changed in the app. */
export const DEFAULT_RULES: Rules = {
  livePolicy: "owner",
  reserve: 0.1,
  goal: "onTime",
  confidence: 0.8,
  levers: {
    reclaim: { use: true, days: [4, 7, 14], pause: 0 },
    consolidate: { use: true, days: [14, 21, 40], pause: 2 },
    relocate: { use: true, days: [20, 30, 50], pause: 3 },
    hold: { use: true, days: [0, 0, 0], pause: 0 },
  },
  steps: {},
  equipment: {
    power: { size: 250, order: [90, 130, 200], install: [14, 21, 35] },
    liquid: { size: 300, order: [60, 85, 130], install: [10, 14, 25] },
    air: { size: 100, order: [40, 55, 80], install: [7, 10, 18] },
    space: { size: 10, order: [30, 45, 70], install: [10, 15, 25] },
    network: { size: 256, order: [45, 60, 100], install: [4, 7, 12] },
  },
  deliveryDays: [7, 10, 18],
  lateDays: 7,
};
