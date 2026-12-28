import Link from "next/link";
import { longDate } from "@/components/format";
import { Nav } from "@/components/nav";
import { resetDemo } from "../actions";
import { requireWorkspace } from "../session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { plan } = await requireWorkspace();
  return (
    <>
      <header className="border-b border-line bg-panel">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-8 gap-y-2 px-5 py-3">
          <Link href="/overview" className="font-bold">Site Readiness</Link>
          <Nav />
          <p className="ml-auto text-sm text-muted">Status on {longDate(plan.startDate, plan.today)}</p>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-5 py-8">{children}</main>
      <footer className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 pb-10 text-sm text-muted">
        <p>Fictional demo data. Dates count calendar days.</p>
        <form action={resetDemo}><button className="btn">Reset the demo</button></form>
      </footer>
    </>
  );
}
