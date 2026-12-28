import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { listDecisions } from "@/db/workspace";
import { longDate } from "@/components/format";
import { requireWorkspace } from "../../session";

export const metadata: Metadata = { title: "Decisions" };

export default async function Decisions() {
  const { id, plan } = await requireWorkspace();
  const log = await listDecisions(await getDb(), id);
  const reused = log.reduce((n, d) => n + d.snapshot.reused, 0);
  return (
    <>
      <h1 className="text-3xl">Decisions</h1>
      {reused > 0 && <p className="mt-2 text-lg"><strong>{reused} racks</strong> approved so far without waiting for new equipment.</p>}
      {log.length === 0 ? (
        <div className="panel mt-6 max-w-prose p-6">
          <p>No decisions yet. When you approve a capacity request, it is recorded here with the reason, the projects affected and the options you turned down.</p>
          <Link href="/request" className="btn btn-main mt-4">Make a capacity request</Link>
        </div>
      ) : (
        <ol className="mt-6 grid gap-4">
          {log.map(({ number, title, rationale, snapshot: s, createdAt }, i) => {
            return (
              <li key={number} className="panel p-5">
                <p className="text-sm text-muted">Decision {log.length - i}, {createdAt.toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "UTC" })}</p>
                <h2 className="mt-1 text-xl">{title}</h2>
                <p className="mt-1">{s.project} at {s.siteName}. {s.request}, needed by {longDate(plan.startDate, s.needBy)}.</p>
                <p className="mt-4 max-w-prose whitespace-pre-wrap break-words text-lg">{rationale}</p>
                <ul className="mt-3 list-disc pl-5">{s.steps.map((x) => <li key={x}>{x}</li>)}</ul>
                {s.affected.some((a) => a.needsApproval) && <p className="mt-3 text-sm"><span className="text-muted">Needs sign-off from:</span> {[...new Set(s.affected.filter((a) => a.needsApproval).map((a) => a.owner))].join(", ")}</p>}
                {s.owners.length > 0 && <p className="mt-1 text-sm"><span className="text-muted">Who has to act:</span> {s.owners.join(", ")}</p>}
                {s.changedRules && s.changedRules.length > 0 && (
                  <details className="mt-1 text-sm"><summary className="cursor-pointer"><span className="text-muted">Planning numbers changed from the starting values:</span> {s.changedRules.length}</summary><ul className="mt-1 list-disc pl-5">{s.changedRules.map((x) => <li key={x}>{x}</li>)}</ul></details>
                )}
                {s.costNote && <p className="mt-1 text-sm break-words"><span className="text-muted">Cost or savings:</span> {s.costNote}</p>}
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[36rem] text-left text-sm">
                    <thead className="text-muted"><tr>{["Option", "On time", "All ready by", "In existing capacity"].map((h) => <th key={h} className="py-2 pr-4 font-semibold">{h}</th>)}</tr></thead>
                    <tbody>
                      {s.options.map((o) => (
                        <tr key={o.title} className={`border-t border-line ${o.chosen ? "font-semibold" : ""}`}>
                          <td className="py-2 pr-4">{o.chosen ? "✓ " : ""}{o.title}</td>
                          {o.feasible ? (
                            <><td className="pr-4">{o.onTime} of {s.needed} racks</td><td className="pr-4">{longDate(plan.startDate, o.allReady)}</td><td className="pr-4">{o.reused} of {s.needed} racks</td></>
                          ) : <td colSpan={3} className="text-muted">Not possible</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
