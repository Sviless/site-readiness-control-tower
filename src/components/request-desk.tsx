"use client";
import { useDeferredValue, useMemo, useRef, useState, useTransition } from "react";
import { approve, updateRules } from "@/app/actions";
import { RESOURCE_META } from "@/engine/capacity";
import { assess, placements, type Option, type Request } from "@/engine/request";
import { GOAL_LABEL, POLICY_LABEL, stepKey } from "@/engine/rules";
import { SAMPLE_REQUEST } from "@/engine/sample";
import { percentile } from "@/engine/schedule";
import { GOALS, LEVERS, LIVE_POLICIES, type Goal, type LivePolicy, type Plan, type Priority, type Project, type Rules } from "@/engine/types";
import { dayFromIso, isoDate, longDate, percent } from "./format";
import { AxisLabels, CapacityBars, RangeKey, RangeStrip, Status, type Axis } from "./marks";
import { PlanningNumbers } from "./planning-numbers";

type NewRequest = Request & { type: "new" };
type ChangeRequest = Request & { type: "change" };

const fromProject = (p: Project): ChangeRequest => ({ type: "change", projectId: p.id, racks: p.racks, kwPerRack: p.kwPerRack, liquidShare: p.liquidShare, needBy: p.needBy });
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Number.isFinite(n) ? n : min));

function Dial({ label, value, min, max, unit, was, onChange }: { label: string; value: number; min: number; max: number; unit: string; was?: number; onChange: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-semibold">{label}</span>
        <span className="flex items-center gap-2 text-sm text-muted">
          <input
            type="number" inputMode="numeric" min={min} max={max} aria-label={`${label} (${unit})`} className="field w-20 text-right" value={draft ?? value}
            onChange={(e) => {
              setDraft(e.target.value);
              const n = Number(e.target.value);
              if (e.target.value !== "" && n >= min && n <= max) onChange(Math.round(n));
            }}
            onBlur={() => {
              if (draft !== null && draft !== "") onChange(clamp(Math.round(Number(draft)), min, max));
              setDraft(null);
            }}
          />
          <span className="w-9">{unit}</span>
        </span>
      </div>
      <input type="range" min={min} max={max} value={value} aria-label={label} className="mt-1 block h-6 w-full" onChange={(e) => { setDraft(null); onChange(Number(e.target.value)); }} />
      {was !== undefined && was !== value && <p className="text-sm text-muted">Now {was}</p>}
    </div>
  );
}

export function RequestDesk({ plan, version, savedRules }: { plan: Plan; version: number; savedRules: Rules }) {
  const prefix = `c${version}`;
  const soonest = plan.today + 1;
  const [fresh, setFresh] = useState<NewRequest>(() => ({ ...SAMPLE_REQUEST, needBy: plan.today + 75, name: plan.projects.some((p) => p.name === SAMPLE_REQUEST.name) ? "New project" : SAMPLE_REQUEST.name }));
  const [edit, setEdit] = useState<ChangeRequest>(() => fromProject(plan.projects[0]));
  const [type, setType] = useState<Request["type"]>("new");
  const [pickedSite, setPickedSite] = useState<string | null>(null);
  const [rules, setRules] = useState(savedRules);

  const input = useMemo(() => ({ request: (type === "new" ? fresh : edit) as Request, rules, pickedSite }), [type, fresh, edit, rules, pickedSite]);
  const calm = useDeferredValue(input);
  const places = useMemo(() => (calm.request.type === "new" ? placements(plan, calm.request, calm.rules, prefix) : null), [plan, calm, prefix]);
  const result = useMemo(() => {
    if (places) return (places.find((p) => p.siteId === calm.pickedSite) ?? places[0]).assessment;
    return assess(plan, calm.request, calm.rules, null, prefix);
  }, [places, plan, calm, prefix]);

  const [chosen, setChosen] = useState<Option | null>(null);
  const [rationale, setRationale] = useState("");
  const [costNote, setCostNote] = useState("");
  const [error, setError] = useState("");
  const [saving, startSaving] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  const numbers = useRef<HTMLDetailsElement>(null);

  const siteName = (id: string) => plan.sites.find((s) => s.id === id)!.name;
  const site = siteName(result.siteId);
  const current = type === "new" ? fresh : edit;
  const existing = type === "change" ? plan.projects.find((p) => p.id === edit.projectId)! : null;
  const same = existing !== null && existing.stage !== "waiting" && JSON.stringify(edit) === JSON.stringify(fromProject(existing));
  const set = (part: Partial<Pick<NewRequest, "racks" | "kwPerRack" | "liquidShare" | "needBy">>) => (type === "new" ? setFresh((r) => ({ ...r, ...part })) : setEdit((r) => ({ ...r, ...part })));
  const changeRules = (part: Partial<Rules>) => {
    const next = { ...rules, ...part };
    setRules(next);
    void updateRules(next);
  };

  const { needBy } = result.after;
  const ends = result.options.flatMap((o) => o.deliveries.flatMap((d) => [d.forecast.p10, d.forecast.p90, percentile(d.forecast.samples, calm.rules.confidence)]));
  const axis: Axis = { startDate: plan.startDate, from: Math.min(...ends, needBy) - 12, to: Math.max(...ends, needBy) + 12 };
  const options = [...result.options].sort((a, b) => Number(b.kind === result.recommended) - Number(a.kind === result.recommended) || Number(b.feasible) - Number(a.feasible));

  // Steps in the options on screen, plus any that already have their own estimate.
  const inUse = result.options.flatMap((o) => o.affected).filter((a) => a.lever !== "hold").map((a) => stepKey(a.lever, a.projectId));
  const steps = [...new Set([...inUse, ...Object.keys(rules.steps)])].flatMap((key) => {
    const lever = LEVERS.find((l) => key.startsWith(`${l}-`));
    const project = lever && plan.projects.find((p) => p.id === key.slice(lever.length + 1));
    return lever && project ? [{ key, lever, project: project.name }] : [];
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!chosen) return;
    setError("");
    startSaving(async () => {
      const response = await approve({ version, request: calm.request, siteId: calm.request.type === "new" ? result.siteId : null, rules: calm.rules, option: chosen.kind, rationale, costNote });
      if (response?.error) setError(response.error);
    });
  }

  const ready = calm === input && !(type === "new" && !fresh.name.trim());

  return (
    <div className="grid gap-8 lg:grid-cols-[20rem_1fr]">
      <div className="grid content-start gap-4">
        <form className="panel grid gap-5 p-5" onSubmit={(e) => e.preventDefault()}>
          <h1 className="text-xl">Who needs capacity?</h1>
          <fieldset className="grid grid-cols-2 gap-1 rounded-md bg-track p-1 text-sm font-semibold">
            <legend className="sr-only">Type of request</legend>
            {([["new", "New project"], ["change", "Existing project"]] as const).map(([value, label]) => (
              <label key={value} className="cursor-pointer rounded px-2 py-2 text-center has-checked:bg-panel has-focus-visible:outline-2 has-focus-visible:outline-accent">
                <input type="radio" name="type" className="sr-only" checked={type === value} onChange={() => setType(value)} />
                {label}
              </label>
            ))}
          </fieldset>
          {type === "new" ? (
            <>
              <label className="grid gap-1 text-sm font-semibold">
                Project name
                <input className="field w-full font-normal" maxLength={60} value={fresh.name} onChange={(e) => setFresh({ ...fresh, name: e.target.value })} />
              </label>
              <label className="grid gap-1 text-sm font-semibold">
                Priority
                <select className="field w-full font-normal" value={fresh.priority} onChange={(e) => setFresh({ ...fresh, priority: Number(e.target.value) as Priority })}>
                  <option value={1}>1, highest</option><option value={2}>2</option><option value={3}>3, lowest</option>
                </select>
              </label>
            </>
          ) : (
            <label className="grid gap-1 text-sm font-semibold">
              Project
              <select className="field w-full font-normal" value={edit.projectId} onChange={(e) => setEdit(fromProject(plan.projects.find((p) => p.id === e.target.value)!))}>
                {plan.projects.map((p) => <option key={p.id} value={p.id}>{p.name}{p.stage === "waiting" ? " (on hold)" : ""}</option>)}
              </select>
            </label>
          )}
          <Dial label="Racks" unit="racks" min={1} max={100} value={current.racks} was={existing?.racks} onChange={(n) => set({ racks: n })} />
          <Dial label="Power per rack" unit="kW" min={2} max={200} value={current.kwPerRack} was={existing?.kwPerRack} onChange={(n) => set({ kwPerRack: n })} />
          <Dial label="Heat removed by liquid" unit="%" min={0} max={100} value={Math.round(current.liquidShare * 100)} was={existing ? Math.round(existing.liquidShare * 100) : undefined} onChange={(n) => set({ liquidShare: n / 100 })} />
          <label className="grid gap-1 text-sm font-semibold">
            Needed by
            <input type="date" required className="field w-full font-normal" value={isoDate(plan.startDate, Math.max(soonest, current.needBy))} min={isoDate(plan.startDate, soonest)} max={isoDate(plan.startDate, plan.today + 1000)}
              onChange={(e) => { if (e.target.value) set({ needBy: clamp(dayFromIso(plan.startDate, e.target.value), soonest, plan.today + 1000) }); }} />
          </label>
          {type === "change" && existing && <button type="button" className="btn" disabled={same} onClick={() => setEdit(fromProject(existing))}>Undo changes</button>}
        </form>

        <form className="panel grid gap-5 p-5" onSubmit={(e) => e.preventDefault()}>
          <h2 className="text-lg">Your rules</h2>
          <label className="grid gap-1 text-sm font-semibold">
            What matters most
            <select className="field w-full font-normal" value={rules.goal} onChange={(e) => changeRules({ goal: e.target.value as Goal })}>
              {GOALS.map((g) => <option key={g} value={g}>{GOAL_LABEL[g]}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Shrinking or moving a running project
            <select className="field w-full font-normal" value={rules.livePolicy} onChange={(e) => changeRules({ livePolicy: e.target.value as LivePolicy })}>
              {LIVE_POLICIES.map((p) => <option key={p} value={p}>{POLICY_LABEL[p]}</option>)}
            </select>
          </label>
          <Dial label="Confidence needed" unit="%" min={50} max={95} value={Math.round(rules.confidence * 100)} onChange={(n) => changeRules({ confidence: n / 100 })} />
          <Dial label="Safety reserve" unit="%" min={0} max={40} value={Math.round(rules.reserve * 100)} onChange={(n) => changeRules({ reserve: n / 100 })} />
          <p className="-mt-3 text-sm text-muted">Power and cooling kept free at every site.</p>
          <button type="button" className="btn" onClick={() => { numbers.current!.open = true; numbers.current!.scrollIntoView({ block: "start" }); }}>Change durations and equipment</button>
        </form>
      </div>

      <div className="min-w-0">
        {places && (
          <section className="mb-10">
            <h2 className="text-2xl">Where it could go</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Site">
              {places.map(({ siteId, assessment: a, best }) => {
                const selected = siteId === result.siteId;
                return (
                  <button key={siteId} type="button" role="radio" aria-checked={selected} disabled={!best} onClick={() => setPickedSite(siteId)}
                    className={`panel p-4 text-left enabled:hover:border-muted ${selected ? "border-2 border-accent" : ""}`}>
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <strong>{siteName(siteId)}</strong>
                      {!best ? <Status level="critical">Can&apos;t host it</Status>
                        : best.onTime === a.needed ? <Status level="good">{best.kind === "absorb" ? "Fits today" : "Fits after changes"}</Status>
                        : <Status level="warning">{best.onTime === 0 ? "Fits, but late" : `${best.onTime} of ${a.needed} on time`}</Status>}
                    </span>
                    <span className="mt-2 block text-sm text-muted">
                      {best ? `All racks by ${longDate(plan.startDate, best.allReady)}. ${best.reused === a.needed ? "No new equipment needed." : `${a.needed - best.reused} of ${a.needed} racks need new equipment.`}` : a.blocked ?? a.reason}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {result.blocked ? <p className="text-lg font-semibold">✕ {result.blocked}</p> : (
          <>
            <section aria-live="polite">
              <h2 className="text-3xl">
                {result.needed === 0 ? `${result.after.name} still fits at ${site}`
                  : result.fits === result.needed ? `All ${result.needed} racks fit at ${site} today`
                  : `${result.fits} of ${result.needed} racks fit at ${site} today`}
              </h2>
              {result.fits < result.needed && <p className="mt-2 text-lg">{RESOURCE_META[result.limit].label} runs out first.</p>}
            </section>
            <div className="panel mt-5 max-w-2xl p-5">
              <h3 className="mb-4">{same ? "Site capacity" : "If nothing else changes at this site"}</h3>
              <CapacityBars use={result.use} before={same ? undefined : result.useBefore} />
            </div>

            {same ? (
              <p className="mt-8 max-w-prose text-lg">This project is on its current plan. Change its racks, power, cooling or date to compare ways to handle it.</p>
            ) : (
              <>
                <h2 className="mt-10 text-2xl">{result.options.length === 1 ? "How to do it" : "Ways to do it"}</h2>
                <p className="mt-2 max-w-prose text-muted">{result.reason}</p>
                <div className="mt-4"><RangeKey confidence={calm.rules.confidence} /></div>
                <ul className="mt-4 grid gap-4">
                  {options.map((o) => (
                    <li key={o.kind} className={`panel p-5 ${o.kind === result.recommended ? "border-2 border-accent" : ""}`}>
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <h3 className="text-lg">
                          {o.title}
                          {o.kind === result.recommended && result.options.length > 1 && <span className="ml-3 rounded bg-accent-soft px-2 py-0.5 text-sm font-semibold">Suggested</span>}
                        </h3>
                        {o.feasible && (
                          <button className={`btn ${o.kind === result.recommended ? "btn-main" : ""}`} disabled={!ready} onClick={() => { setChosen(o); setError(""); dialog.current?.showModal(); }}>Approve this option</button>
                        )}
                      </div>
                      <ul className="mt-1 max-w-prose list-disc pl-5">{o.steps.map((s) => <li key={s}>{s}</li>)}</ul>
                      {o.feasible ? (
                        <>
                          <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-3">
                            {[
                              ["On time", `${o.onTime} of ${result.needed} racks`],
                              ["All ready by", longDate(plan.startDate, o.allReady)],
                              ["In existing capacity", `${o.reused} of ${result.needed} racks`],
                            ].map(([k, v]) => <div key={k}><dt className="text-sm text-muted">{k}</dt><dd className="text-lg font-semibold">{v}</dd></div>)}
                          </dl>
                          {o.deliveries.length > 0 && (
                            <div className="mt-4 grid grid-cols-[8rem_1fr] items-center gap-x-4">
                              {o.deliveries.map((d) => (
                                <div key={d.label} className="contents">
                                  <p className="text-sm leading-tight">{d.label}<br /><span className="text-muted">{d.racks} racks</span></p>
                                  <RangeStrip axis={axis} forecast={d.forecast} needBy={needBy} label={d.label} confidence={calm.rules.confidence} />
                                </div>
                              ))}
                              <span /><AxisLabels axis={axis} />
                            </div>
                          )}
                          <div className="mt-4 border-t border-line pt-4 text-sm">
                            <h4 className="font-semibold">Effect on running and planned work</h4>
                            {o.affected.length === 0 ? <p className="mt-1">No other project is touched.</p> : (
                              <ul className="mt-1 grid gap-1">
                                {o.affected.map((a) => (
                                  <li key={a.text}>
                                    {a.project}: {a.pause > 0 ? `up to ${a.pause} days of interruption in an agreed window` : a.needsApproval ? "loses its place until capacity is free" : "no interruption"}.
                                    {a.needsApproval ? <strong> Needs approval from the {a.owner}.</strong> : <span className="text-muted"> Tell the {a.owner}.</span>}
                                  </li>
                                ))}
                              </ul>
                            )}
                            <p className="mt-2">Tightest resource afterwards at {site}: {RESOURCE_META[o.headroom.resource].label.toLowerCase()}, with {percent(o.headroom.share)} left free.</p>
                          </div>
                        </>
                      ) : <p className="mt-3 font-semibold">✕ Not possible. {o.why}</p>}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}

        <details ref={numbers} id="planning-numbers" className="panel mt-6 p-5">
          <summary className="cursor-pointer font-semibold">Planning numbers</summary>
          <PlanningNumbers rules={rules} steps={steps} onChange={changeRules} />
        </details>
      </div>

      <dialog ref={dialog} className="panel m-auto w-[min(34rem,calc(100vw-2rem))] p-6 text-ink" aria-labelledby="approve-title">
        <form onSubmit={submit} className="grid gap-4">
          <h2 id="approve-title" className="text-xl">Approve: {chosen?.title}</h2>
          {chosen?.affected.some((a) => a.needsApproval) && (
            <p>Agree this first with: <strong>{[...new Set(chosen.affected.filter((a) => a.needsApproval).map((a) => a.owner))].join(", ")}</strong>.</p>
          )}
          <p>This updates the plan and records the decision with the options you compared.</p>
          <label className="grid gap-1 font-semibold">
            Why this option?
            <textarea className="field min-h-28 w-full py-2 font-normal" required maxLength={600} value={rationale} onChange={(e) => setRationale(e.target.value)} />
          </label>
          <label className="grid gap-1 font-semibold">
            Cost or savings (optional)
            <input className="field w-full font-normal" maxLength={200} value={costNote} onChange={(e) => setCostNote(e.target.value)} aria-describedby="cost-hint" />
            <span id="cost-hint" className="text-sm font-normal text-muted">Use your organization&apos;s own figures. It is only kept with the decision.</span>
          </label>
          {error && <p role="alert" className="font-semibold text-critical">{error}</p>}
          <div className="flex flex-wrap justify-end gap-3">
            <button type="button" className="btn" onClick={() => dialog.current?.close()}>Cancel</button>
            <button className="btn btn-main" disabled={saving || !rationale.trim()}>{saving ? "Saving…" : "Approve and update plan"}</button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
