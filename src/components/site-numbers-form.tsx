"use client";
import { useState, useTransition } from "react";
import { updateSiteNumbers } from "@/app/actions";
import { RESOURCE_META } from "@/engine/capacity";
import { RESOURCES, type Plan, type Priority, type Project, type Site } from "@/engine/types";
import { NumberField } from "./number-field";

export function SiteNumbersForm({ plan, version }: { plan: Plan; version: number }) {
  const [sites, setSites] = useState(plan.sites);
  const [projects, setProjects] = useState(plan.projects);
  const [error, setError] = useState("");
  const [saving, startSaving] = useTransition();
  const changed = JSON.stringify([sites, projects]) !== JSON.stringify([plan.sites, plan.projects]);
  const setSite = (id: string, part: Partial<Site>) => setSites((all) => all.map((s) => (s.id === id ? { ...s, ...part } : s)));
  const setProject = (id: string, part: Partial<Project>) => setProjects((all) => all.map((p) => (p.id === id ? { ...p, ...part } : p)));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    startSaving(async () => {
      const result = await updateSiteNumbers({
        version,
        sites: sites.map(({ id, maxKwPerRack, capacity }) => ({ id, maxKwPerRack, capacity })),
        projects: projects.map(({ id, priority, stage, idleRacks, minRacks }) => ({ id, priority, stage, idleRacks, minRacks })),
      });
      if (result.error) setError(result.error);
    });
  }

  return (
    <form onSubmit={submit} className="mt-6 grid gap-6">
      <section className="panel overflow-x-auto p-5">
        <h2 className="text-xl">What each site can carry</h2>
        <table className="mt-3 w-full min-w-[52rem] text-left text-sm [&_td]:py-1.5">
          <thead className="text-muted"><tr>{["Site", "Most power per rack (kW)", ...RESOURCES.map((r) => `${RESOURCE_META[r].label}${r === "space" || r === "network" ? "" : ` (${RESOURCE_META[r].unit})`}`)].map((h) => <th key={h} className="py-2 pr-4 align-bottom font-semibold">{h}</th>)}</tr></thead>
          <tbody>
            {sites.map((s) => (
              <tr key={s.id} className="border-t border-line">
                <th scope="row" className="py-2 pr-4 font-semibold">{s.name}</th>
                <td className="pr-4"><NumberField live wide label={`${s.name}, most power per rack in kW`} min={1} value={s.maxKwPerRack} onCommit={(n) => setSite(s.id, { maxKwPerRack: n })} /></td>
                {RESOURCES.map((r) => (
                  <td key={r} className="pr-4"><NumberField live wide label={`${s.name}, ${RESOURCE_META[r].label}`} max={1_000_000} value={s.capacity[r]} onCommit={(n) => setSite(s.id, { capacity: { ...s.capacity, [r]: n } })} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel overflow-x-auto p-5">
        <h2 className="text-xl">What each project needs</h2>
        <table className="mt-3 w-full min-w-[52rem] text-left text-sm [&_td]:py-1.5">
          <thead className="text-muted"><tr>{["Project", "Racks", "Stage", "Priority", "Idle racks", "Fewest racks it can run on"].map((h) => <th key={h} className="py-2 pr-4 align-bottom font-semibold">{h}</th>)}</tr></thead>
          <tbody>
            {projects.map((p) => (
              <tr key={p.id} className="border-t border-line">
                <th scope="row" className="py-2 pr-4 font-semibold">{p.name}</th>
                <td className="pr-4">{p.racks}</td>
                <td className="pr-4">
                  {p.stage === "active" || p.stage === "sustaining" ? (
                    <select className="field" aria-label={`${p.name}, stage`} value={p.stage} onChange={(e) => setProject(p.id, { stage: e.target.value as Project["stage"] })}>
                      <option value="active">Running</option><option value="sustaining">Sustaining</option>
                    </select>
                  ) : p.stage === "planned" ? "Planned" : "On hold"}
                </td>
                <td className="pr-4">
                  <select className="field" aria-label={`${p.name}, priority`} value={p.priority} onChange={(e) => setProject(p.id, { priority: Number(e.target.value) as Priority })}>
                    <option value={1}>1</option><option value={2}>2</option><option value={3}>3</option>
                  </select>
                </td>
                <td className="pr-4"><NumberField live label={`${p.name}, idle racks`} max={p.racks} value={p.idleRacks} onCommit={(n) => setProject(p.id, { idleRacks: n })} /></td>
                <td>{p.stage === "sustaining" ? <NumberField live label={`${p.name}, fewest racks it can run on`} min={1} max={p.racks} value={p.minRacks} onCommit={(n) => setProject(p.id, { minRacks: n })} /> : <span className="text-muted">Only for sustaining</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-4 text-sm text-muted">Priority 1 is the highest. Only sustaining projects can be consolidated or moved.</p>
      </section>

      {error && <p role="alert" className="font-semibold text-critical">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-main" disabled={saving || !changed}>{saving ? "Saving…" : "Save site numbers"}</button>
        <button type="button" className="btn" disabled={saving || !changed} onClick={() => { setSites(plan.sites); setProjects(plan.projects); setError(""); }}>Undo changes</button>
      </div>
    </form>
  );
}
