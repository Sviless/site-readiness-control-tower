import { boolean, date, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { DEFAULT_RULES, type LivePolicy, type Priority, type ReportedStatus, type Rules, type Stage, type Task, type Workstream } from "@/engine/types";

/** Splits the site rules into the columns of a workspace row. */
export function rulesToRow({ livePolicy, reserve, ...planning }: Rules) {
  return { livePolicy, reserve, planning };
}
type Planning = Omit<Rules, "livePolicy" | "reserve">;

/** One private copy of the program per visitor. Deleting it removes everything below it. */
export const workspaces = pgTable("workspaces", {
  id: uuid("id").primaryKey(),
  startDate: date("start_date").notNull(),
  /** Goes up with every approved change, so nobody approves against an outdated plan. */
  version: integer("version").notNull().default(1),
  livePolicy: text("live_policy").$type<LivePolicy>().notNull(),
  reserve: doublePrecision("reserve_share").notNull(),
  /** Durations, equipment sizes and the other planning numbers. */
  planning: jsonb("planning").$type<Planning>().notNull().default(rulesToRow(DEFAULT_RULES).planning),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("workspaces_created_idx").on(t.createdAt)]);

const workspaceId = () => uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" });

export const sites = pgTable("sites", {
  workspaceId: workspaceId(),
  id: text("id").notNull(),
  position: integer("position").notNull(),
  name: text("name").notNull(),
  city: text("city").notNull(),
  campus: text("campus").notNull(),
  open: boolean("is_open").notNull(),
  maxKwPerRack: doublePrecision("max_kw_per_rack").notNull(),
  power: doublePrecision("power_kw").notNull(),
  liquid: doublePrecision("liquid_kw").notNull(),
  air: doublePrecision("air_kw").notNull(),
  space: integer("rack_positions").notNull(),
  network: integer("network_ports").notNull(),
}, (t) => [primaryKey({ columns: [t.workspaceId, t.id] })]);

export const projects = pgTable("projects", {
  workspaceId: workspaceId(),
  id: text("id").notNull(),
  position: integer("position").notNull(),
  siteId: text("site_id").notNull(),
  name: text("name").notNull(),
  owner: text("owner").notNull(),
  stage: text("stage").$type<Stage>().notNull(),
  priority: integer("priority").$type<Priority>().notNull(),
  racks: integer("racks").notNull(),
  idleRacks: integer("idle_racks").notNull(),
  minRacks: integer("min_racks").notNull(),
  kwPerRack: doublePrecision("kw_per_rack").notNull(),
  liquidShare: doublePrecision("liquid_share").notNull(),
  portsPerRack: integer("ports_per_rack").notNull(),
  singleCluster: boolean("single_cluster").notNull(),
  needBy: integer("need_by_day").notNull(),
}, (t) => [primaryKey({ columns: [t.workspaceId, t.id] })]);

export const tasks = pgTable("tasks", {
  workspaceId: workspaceId(),
  id: text("id").notNull(),
  position: integer("position").notNull(),
  siteId: text("site_id").notNull(),
  name: text("name").notNull(),
  workstream: text("workstream").$type<Workstream>().notNull(),
  owner: text("owner").notNull(),
  low: integer("low_days").notNull(),
  likely: integer("likely_days").notNull(),
  high: integer("high_days").notNull(),
  predecessors: text("predecessors").array().notNull(),
  plannedFinish: integer("planned_finish_day").notNull(),
  reported: text("reported_status").$type<ReportedStatus>().notNull(),
  actualStart: integer("actual_start_day"),
  actualFinish: integer("actual_finish_day"),
  gate: integer("gate").$type<1 | 2 | 3 | 4 | 5>(),
  kind: text("kind").$type<Task["kind"]>().notNull(),
  projectId: text("project_id"),
  racks: integer("racks"),
}, (t) => [primaryKey({ columns: [t.workspaceId, t.id] })]);

export interface DecisionSnapshot {
  siteName: string;
  project: string;
  request: string;
  needed: number;
  needBy: number;
  steps: string[];
  /** Racks placed in existing capacity. */
  reused: number;
  /** Entered by the approver, using their organization's own way of counting. Empty if not given. */
  costNote: string;
  /** Rules that differed from the starting values. Missing on decisions made before rules could be changed. */
  changedRules?: string[];
  owners: string[];
  affected: { text: string; owner: string; pause: number; needsApproval: boolean }[];
  options: { title: string; feasible: boolean; reused: number; onTime: number; allReady: number; chosen: boolean }[];
}

/** What was decided, why, and which alternatives were on the table. Never edited afterwards. */
export const decisions = pgTable("decisions", {
  workspaceId: workspaceId(),
  number: integer("number").notNull(),
  title: text("title").notNull(),
  rationale: text("rationale").notNull(),
  snapshot: jsonb("snapshot").$type<DecisionSnapshot>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.workspaceId, t.number] })]);
