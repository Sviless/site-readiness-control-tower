import type { Metadata } from "next";
import { RequestDesk } from "@/components/request-desk";
import { requireWorkspace } from "../../session";

export const metadata: Metadata = { title: "Capacity request" };

export default async function RequestPage() {
  const { plan, version, rules } = await requireWorkspace();
  return <RequestDesk key={version} plan={plan} version={version} savedRules={rules} />;
}
