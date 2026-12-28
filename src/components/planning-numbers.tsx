"use client";
import { RESOURCE_META } from "@/engine/capacity";
import { EQUIPMENT_LABEL, LEVER_LABEL, withDay } from "@/engine/rules";
import { DEFAULT_RULES, LEVERS, RESOURCES, type Days, type EquipmentRule, type Lever, type LeverRule, type Rules } from "@/engine/types";
import { NumberField } from "./number-field";

function DaysFields({ label, value, onChange }: { label: string; value: Days; onChange: (d: Days) => void }) {
  return (
    <span className="flex gap-1">
      {(["shortest", "likely", "longest"] as const).map((name, i) => (
        <NumberField key={name} label={`${label}, ${name} days`} value={value[i]} onCommit={(n) => onChange(withDay(value, i, n))} />
      ))}
    </span>
  );
}

const Head = ({ cells }: { cells: string[] }) => (
  <thead className="text-muted"><tr>{cells.map((c, i) => <th key={i} className="py-2 pr-4 align-bottom font-semibold">{c}</th>)}</tr></thead>
);

export function PlanningNumbers({ rules, steps, onChange }: { rules: Rules; steps: { key: string; lever: Lever; project: string }[]; onChange: (part: Partial<Rules>) => void }) {
  const setLever = (l: Lever, part: Partial<LeverRule>) => onChange({ levers: { ...rules.levers, [l]: { ...rules.levers[l], ...part } } });
  const setEquipment = (r: keyof Rules["equipment"], part: Partial<EquipmentRule>) => onChange({ equipment: { ...rules.equipment, [r]: { ...rules.equipment[r], ...part } } });
  const { levers, equipment, deliveryDays, lateDays } = DEFAULT_RULES;

  return (
    <div className="mt-3 text-sm">
      <p className="max-w-prose text-muted">These are starting values, not facts. Change any of them and the options above update. Durations are in days: shortest, likely, longest. Your numbers are kept for the next request, and work you already approved keeps its dates.</p>

      <h3 className="mt-6 text-base">Making room</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-left [&_td]:py-1.5">
          <Head cells={["Step", "Duration", "Longest interruption (days)"]} />
          <tbody>
            {LEVERS.map((l) => {
              const rule = rules.levers[l];
              return (
                <tr key={l} className="border-t border-line">
                  <td className="py-2 pr-4">
                    <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-accent" checked={rule.use} onChange={(e) => setLever(l, { use: e.target.checked })} />{LEVER_LABEL[l]}</label>
                  </td>
                  {l === "hold" ? <td colSpan={2} className="text-muted">Takes effect at once</td> : (
                    <>
                      <td className="pr-4"><DaysFields label={LEVER_LABEL[l]} value={rule.days} onChange={(days) => setLever(l, { days })} /></td>
                      <td><NumberField label={`${LEVER_LABEL[l]}, longest interruption in days`} value={rule.pause} onCommit={(pause) => setLever(l, { pause })} /></td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {steps.length > 0 && (
        <>
          <h3 className="mt-6 text-base">For one project only</h3>
          <p className="mt-1 max-w-prose text-muted">Steps from the options above. Enter an estimate here when a project needs more or less time than usual.</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left [&_td]:py-1.5">
              <Head cells={["Project and step", "Duration", "Longest interruption (days)", ""]} />
              <tbody>
                {steps.map(({ key, lever, project }) => {
                  const own = rules.steps[key];
                  const { days, pause } = own ?? rules.levers[lever];
                  const set = (part: Partial<Pick<LeverRule, "days" | "pause">>) => onChange({ steps: { ...rules.steps, [key]: { days, pause, ...part } } });
                  const name = `${project}, ${LEVER_LABEL[lever]}`;
                  return (
                    <tr key={key} className="border-t border-line">
                      <td className="py-2 pr-4">{project}<br /><span className="text-muted">{LEVER_LABEL[lever]}</span></td>
                      <td className="pr-4"><DaysFields label={name} value={days} onChange={(d) => set({ days: d })} /></td>
                      <td className="pr-4"><NumberField label={`${name}, longest interruption in days`} value={pause} onCommit={(n) => set({ pause: n })} /></td>
                      <td>{own ? <button type="button" className="underline underline-offset-4" onClick={() => onChange({ steps: Object.fromEntries(Object.entries(rules.steps).filter(([k]) => k !== key)) })}>Use the general value</button> : <span className="text-muted">General value</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h3 className="mt-6 text-base">Adding equipment</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[42rem] text-left [&_td]:py-1.5">
          <Head cells={["Unit", "Capacity each", "Order", "Install"]} />
          <tbody>
            {RESOURCES.map((r) => {
              const e = rules.equipment[r];
              return (
                <tr key={r} className="border-t border-line">
                  <td className="py-2 pr-4">{EQUIPMENT_LABEL[r]}</td>
                  <td className="pr-4"><span className="flex items-center gap-2"><NumberField wide label={`${EQUIPMENT_LABEL[r]}, ${RESOURCE_META[r].unit} each`} min={1} max={100_000} value={e.size} onCommit={(size) => setEquipment(r, { size })} />{RESOURCE_META[r].unit}</span></td>
                  <td className="pr-4"><DaysFields label={`Order ${EQUIPMENT_LABEL[r]}`} value={e.order} onChange={(order) => setEquipment(r, { order })} /></td>
                  <td><DaysFields label={`Install ${EQUIPMENT_LABEL[r]}`} value={e.install} onChange={(install) => setEquipment(r, { install })} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h3 className="mt-6 text-base">Everything else</h3>
      <div className="mt-2 grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><span>Rack and test a delivery</span><DaysFields label="Rack and test a delivery" value={rules.deliveryDays} onChange={(d) => onChange({ deliveryDays: d })} /></div>
        <div className="flex flex-wrap items-center justify-between gap-2"><span>On the overview, flag green tasks forecast later than this many days</span><NumberField label="Days late before a green task is flagged" value={rules.lateDays} onCommit={(n) => onChange({ lateDays: n })} /></div>
      </div>
      <button type="button" className="btn mt-6" onClick={() => onChange({ levers, equipment, deliveryDays, lateDays, steps: {} })}>Go back to the starting values</button>

      <h3 className="mt-8 text-base">How it decides</h3>
      <ul className="mt-2 grid max-w-prose list-disc gap-1 pl-5 text-muted">
        <li>Steps to make room are tried from top to bottom, lowest-priority projects first, and only as many as needed.</li>
        <li>Active projects keep every rack they use. Only their idle racks can be reclaimed.</li>
        <li>The suggestion follows what matters most to you. The other goals break ties. Cost is not part of it.</li>
        <li>Forecasts come from 1,500 simulations. Tasks vary independently, so a shared shock such as a region-wide supply problem would widen the ranges.</li>
      </ul>
    </div>
  );
}
