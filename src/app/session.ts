import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { getDb } from "@/db/client";
import { loadWorkspace } from "@/db/workspace";

export const COOKIE = "workspace";

export async function workspaceId(): Promise<string | null> {
  const parsed = z.uuid().safeParse((await cookies()).get(COOKIE)?.value);
  return parsed.success ? parsed.data : null;
}

export const requireWorkspace = cache(async () => {
  const id = await workspaceId();
  const workspace = id ? await loadWorkspace(await getDb(), id) : null;
  if (!workspace) redirect("/");
  return workspace;
});
