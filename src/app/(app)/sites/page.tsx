import type { Metadata } from "next";
import { SiteNumbersForm } from "@/components/site-numbers-form";
import { requireWorkspace } from "../../session";

export const metadata: Metadata = { title: "Site numbers" };

export default async function Sites() {
  const { plan, version } = await requireWorkspace();
  return (
    <>
      <h1 className="text-3xl">Site numbers</h1>
      <p className="mt-2 max-w-prose text-muted">Set what each site can carry and what each project really needs. To change a project&apos;s racks or power, use a capacity request, so the effect on the site is checked first.</p>
      <SiteNumbersForm key={version} plan={plan} version={version} />
    </>
  );
}
