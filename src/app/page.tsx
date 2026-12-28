import { RESOURCE_META } from "@/engine/capacity";
import { assess } from "@/engine/request";
import { SAMPLE_REQUEST, samplePlan } from "@/engine/sample";
import { DEFAULT_RULES } from "@/engine/types";
import { CapacityBars } from "@/components/marks";
import { openDemo } from "./actions";

export const dynamic = "force-dynamic";

export default function Home() {
  const result = assess(samplePlan(), SAMPLE_REQUEST, DEFAULT_RULES, "qro");
  const top = result.options.find((o) => o.kind === result.recommended);
  return (
    <main className="mx-auto grid min-h-dvh max-w-6xl content-center gap-12 px-5 py-12 lg:grid-cols-[1.15fr_1fr] lg:items-center">
      <div>
        <p className="font-semibold text-muted">Site Readiness Control Tower</p>
        <h1 className="mt-3 text-4xl sm:text-5xl">An unplanned project needs space. Where does it fit?</h1>
        <p className="mt-5 max-w-prose text-lg">
          Find room in sites that are already busy. See which running projects are affected, when the racks can go live,
          and how much fits in the capacity you already have.
        </p>
        <form action={openDemo} className="mt-8">
          <button className="btn btn-main min-h-12 px-6 text-base">Open the demo</button>
        </form>
        <p className="mt-4 max-w-prose text-sm text-muted">
          You get a private copy to experiment with. It is deleted after 30 days. Every site, project and date is made up.
        </p>
      </div>
      <section className="panel p-6" aria-label="Example">
        <h2 className="text-xl">A new AI project needs {result.needed} racks</h2>
        <p className="mt-2 text-muted">
          The hall has room for {result.fits} within its safety limits. {RESOURCE_META[result.limit].label} runs out first.
        </p>
        <div className="mt-5"><CapacityBars use={result.use} before={result.useBefore} /></div>
        {top && (
          <div className="mt-6 border-t border-line pt-4">
            <h3>{top.title}</h3>
            <ul className="mt-2 list-disc pl-5">{top.steps.map((s) => <li key={s}>{s}</li>)}</ul>
            <p className="mt-3"><strong>{top.reused} of {result.needed} racks</strong> go into existing capacity, up from {result.fits} today.</p>
          </div>
        )}
      </section>
    </main>
  );
}
