import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "../integrations/supabase/auth-middleware";

import type { NextAction, RallyStatus } from "./rally-shared";

export type SavedRally = {
  id: string;

  inviteToken: string;
  publicUrl: string;
  activity: string;
  time: string | null;
  location: string | null;
  status: RallyStatus;
  nextAction: NextAction;
  /** @deprecated Compatibility field; always null. Use DELETE to remove a Rally. */
  archivedAt: null;
  responseCount: number;
  section: "needs_you" | "active" | "past";
};

export const saveRally = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ id: z.string().uuid() }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const { limitWeb } = await import("./web-limits.server");
    await limitWeb("read", context.userId);
    const { saveToAccount } = await import("./rally.server");
    const { webOwner, forget } = await import("./web-owner.server");
    const lookup = webOwner(data.id, context.userId);
    if (!lookup.creatorToken)
      throw new Error("Open this Rally in the browser that created it.");
    const result = await saveToAccount(
      lookup.creatorToken,
      context.userId,
      data.id,
    );
    forget(data.id);
    return result;
  });

export const getSavedState = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ id: z.string().uuid() }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const { limitWeb } = await import("./web-limits.server");
    await limitWeb("read", context.userId);
    const { savedState } = await import("./rally.server");
    return savedState(data.id, context.userId);
  });

export const listMyRallies = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ cursor: z.string().uuid().optional() }).parse(input),
  )
  .handler(async ({ context, data }) => {
    const { limitWeb } = await import("./web-limits.server");
    await limitWeb("read", context.userId);
    const { listPlans } = await import("./rally.server");
    return listPlans(context.userId, data.cursor);
  });
