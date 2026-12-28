"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db/client";
import { approveRequest, createWorkspace, deleteWorkspace, InvalidNumbersError, KEEP_DAYS, loadWorkspace, NotFeasibleError, PlanChangedError, saveNumbers, saveRules } from "@/db/workspace";
import { GOALS, LIVE_POLICIES } from "@/engine/types";
import { COOKIE, workspaceId } from "./session";

async function startWorkspace() {
  const id = await createWorkspace(await getDb());
  (await cookies()).set(COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: KEEP_DAYS * 86_400,
  });
}

export async function openDemo() {
  const id = await workspaceId();
  if (!id || !(await loadWorkspace(await getDb(), id))) await startWorkspace();
  redirect("/request");
}

export async function resetDemo() {
  const id = await workspaceId();
  if (id) await deleteWorkspace(await getDb(), id);
  await startWorkspace();
  redirect("/overview");
}

const count = z.int().min(0).max(1000);
const days = z.tuple([count, count, count]).refine(([low, likely, high]) => low <= likely && likely <= high, "Durations must go from low to high.");
const step = z.object({ days, pause: count });
const lever = step.extend({ use: z.boolean() });
const equipment = z.object({ size: z.int().min(1).max(100_000), order: days, install: days });
const rules = z.object({
  livePolicy: z.enum(LIVE_POLICIES),
  reserve: z.number().min(0).max(0.4),
  goal: z.enum(GOALS),
  confidence: z.number().min(0.5).max(0.95),
  levers: z.object({ reclaim: lever, consolidate: lever, relocate: lever, hold: lever }),
  steps: z.record(z.string().max(80), step).refine((s) => Object.keys(s).length <= 200, "Too many project estimates."),
  equipment: z.object({ power: equipment, liquid: equipment, air: equipment, space: equipment, network: equipment }),
  deliveryDays: days,
  lateDays: count,
});

/** Site rules stay in place for the visitor's next requests. */
export async function updateRules(input: z.input<typeof rules>) {
  const parsed = rules.safeParse(input);
  const id = await workspaceId();
  if (parsed.success && id) await saveRules(await getDb(), id, parsed.data);
}

const amount = z.int().min(0).max(1_000_000);
const siteNumbers = z.object({
  version: z.int().positive(),
  sites: z.array(z.object({
    id: z.string().max(60),
    maxKwPerRack: z.number().min(1).max(1000),
    capacity: z.object({ power: amount, liquid: amount, air: amount, space: amount, network: amount }),
  })).max(50),
  projects: z.array(z.object({
    id: z.string().max(60),
    priority: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    stage: z.enum(["planned", "active", "sustaining", "waiting"]),
    idleRacks: amount,
    minRacks: amount,
  })).max(200),
});

export async function updateSiteNumbers(input: z.input<typeof siteNumbers>): Promise<{ error?: string }> {
  const parsed = siteNumbers.safeParse(input);
  if (!parsed.success) return { error: "One of the numbers isn't valid. Check them and save again." };
  const id = await workspaceId();
  if (!id) return { error: "This demo has expired. Open a new one from the home page." };
  try {
    await saveNumbers(await getDb(), id, parsed.data);
  } catch (error) {
    if (error instanceof PlanChangedError || error instanceof InvalidNumbersError) return { error: error.message };
    console.error(error);
    return { error: "The numbers weren't saved. Try again." };
  }
  revalidatePath("/", "layout");
  return {};
}

const needs = {
  racks: z.int().min(1).max(200),
  kwPerRack: z.number().min(1).max(250),
  liquidShare: z.number().min(0).max(1),
  needBy: z.int().min(-500).max(3000),
};
const approval = z.object({
  version: z.int().positive(),
  option: z.enum(["absorb", "room", "hold", "mix", "expand", "shift"]),
  rationale: z.string().trim().min(1, "Write a short reason first.").max(600, "Keep the reason under 600 characters."),
  costNote: z.string().trim().max(200, "Keep the cost note under 200 characters."),
  siteId: z.string().max(60).nullable(),
  rules,
  request: z.discriminatedUnion("type", [
    z.object({
      type: z.literal("new"),
      name: z.string().trim().min(1, "Give the project a name first.").max(60, "Keep the project name under 60 characters."),
      priority: z.union([z.literal(1), z.literal(2), z.literal(3)]),
      portsPerRack: z.int().min(0).max(500),
      singleCluster: z.boolean(),
      ...needs,
    }),
    z.object({ type: z.literal("change"), projectId: z.string().max(60), ...needs }),
  ]),
});

export async function approve(input: z.input<typeof approval>): Promise<{ error: string } | void> {
  const parsed = approval.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const id = await workspaceId();
  if (!id) return { error: "This demo has expired. Open a new one from the home page." };
  try {
    await approveRequest(await getDb(), id, parsed.data);
  } catch (error) {
    if (error instanceof PlanChangedError || error instanceof NotFeasibleError) return { error: error.message };
    console.error(error);
    return { error: "The decision wasn't saved. Try again." };
  }
  revalidatePath("/", "layout");
  redirect("/decisions");
}
