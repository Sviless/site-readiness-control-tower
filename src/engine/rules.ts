import { RESOURCE_META } from "./capacity";
import { DEFAULT_RULES, LEVERS, RESOURCES, type Days, type EquipmentRule, type Goal, type Lever, type LeverRule, type LivePolicy, type Resource, type Rules } from "./types";

export const LEVER_LABEL: Record<Lever, string> = {
  reclaim: "Reclaim idle racks",
  consolidate: "Consolidate an older project",
  relocate: "Move an older project to a lower-density area",
  hold: "Pause a lower-priority plan",
};
export const GOAL_LABEL: Record<Goal, string> = {
  onTime: "Most racks on time",
  reuse: "Using existing capacity",
  continuity: "Disturbing the fewest projects",
};
export const POLICY_LABEL: Record<LivePolicy, string> = {
  owner: "Its owner must approve",
  site: "The site team decides",
  never: "Never allowed",
};
export const EQUIPMENT_LABEL: Record<Resource, string> = {
  power: "Power block",
  liquid: "Coolant unit",
  air: "Air handler",
  space: "Rack row",
  network: "Switch pair",
};

const NAME: Record<Resource, (size: number) => string> = {
  power: (n) => `${n} kW power block`,
  liquid: (n) => `${n} kW coolant unit`,
  air: (n) => `${n} kW air handler`,
  space: (n) => `${n}-rack row`,
  network: (n) => `${n}-port switch pair`,
};
export const equipmentName = (resource: Resource, rule: EquipmentRule) => NAME[resource](rule.size);

export const stepKey = (lever: Lever, projectId: string) => `${lever}-${projectId}`;

/** How long a step takes for one project: its own estimate if it has one, otherwise the general one. */
export const stepRule = (rules: Rules, lever: Lever, projectId: string): Pick<LeverRule, "days" | "pause"> =>
  rules.steps[stepKey(lever, projectId)] ?? rules.levers[lever];

/** Changes one of the three durations and pushes the others along, so they always stay in order. */
export function withDay(days: Days, index: number, value: number): Days {
  return days.map((d, i) => (i === index ? value : i < index ? Math.min(d, value) : Math.max(d, value))) as Days;
}

const span = (d: Days) => `${d[0]} to ${d[2]} days, likely ${d[1]}`;
/** Ignores the order of fields, which the database and validation don't keep. */
const flat = (x: object) => JSON.stringify(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)));
const same = (a: object, b: object) => flat(a) === flat(b);

/** Every number or rule that differs from the starting values, in words. Kept with each decision. */
export function changedRules(rules: Rules, projectName: (id: string) => string): string[] {
  const start = DEFAULT_RULES;
  const out: string[] = [];
  if (rules.goal !== start.goal) out.push(`What matters most: ${GOAL_LABEL[rules.goal].toLowerCase()}`);
  if (rules.livePolicy !== start.livePolicy) out.push(`Shrinking or moving a running project: ${POLICY_LABEL[rules.livePolicy].toLowerCase()}`);
  if (rules.confidence !== start.confidence) out.push(`Confidence needed: ${Math.round(rules.confidence * 100)}%`);
  if (rules.reserve !== start.reserve) out.push(`Safety reserve: ${Math.round(rules.reserve * 100)}%`);
  for (const l of LEVERS) {
    const now = rules.levers[l];
    if (same(now, start.levers[l])) continue;
    out.push(`${LEVER_LABEL[l]}: ${!now.use ? "not used" : `${span(now.days)}, interruption up to ${now.pause} days`}`);
  }
  for (const [key, now] of Object.entries(rules.steps)) {
    const lever = LEVERS.find((l) => key.startsWith(`${l}-`));
    if (lever) out.push(`${LEVER_LABEL[lever]}, only for ${projectName(key.slice(lever.length + 1))}: ${span(now.days)}, interruption up to ${now.pause} days`);
  }
  for (const r of RESOURCES) {
    const now = rules.equipment[r];
    if (same(now, start.equipment[r])) continue;
    out.push(`${EQUIPMENT_LABEL[r]}: ${now.size} ${RESOURCE_META[r].unit}, order ${span(now.order)}, install ${span(now.install)}`);
  }
  if (!same(rules.deliveryDays, start.deliveryDays)) out.push(`Rack and test a delivery: ${span(rules.deliveryDays)}`);
  if (rules.lateDays !== start.lateDays) out.push(`Flag green work forecast more than ${rules.lateDays} days late`);
  return out;
}
