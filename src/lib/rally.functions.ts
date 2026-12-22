import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { optionalSupabaseAuth } from "../integrations/supabase/auth-middleware";
import {
  createRallySchema,
  responseSchema,
  tokenSchema,
  updateRallySchema,
} from "./rally-schema";

export const createRally = createServerFn({ method: "POST" })
  .middleware([optionalSupabaseAuth])
  .inputValidator((data: unknown) => createRallySchema.parse(data))
  .handler(async ({ data, context }) => {
    const { createPlan } = await import("./rally.server");
    const { remember } = await import("./web-owner.server");
    const { limitWeb } = await import("./web-limits.server");
    await limitWeb(context.userId ? "account" : "guest", context.userId);
    const result = await createPlan(data, context.userId);
    if (!context.userId) remember(result.id, result.creatorToken);
    return { id: result.id };
  });

export const getInviteView = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) =>
    z.object({ inviteToken: tokenSchema }).parse(data),
  )
  .handler(async ({ data }) => {
    const { inviteView } = await import("./rally.server");
    const { limitWeb } = await import("./web-limits.server");
    await limitWeb("read");
    return inviteView(data.inviteToken);
  });

export const getMyResponse = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) =>
    z
      .object({ inviteToken: tokenSchema, responseId: z.string().uuid() })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { myResponse } = await import("./rally.server");
    const { limitWeb } = await import("./web-limits.server");
    await limitWeb("read");
    return myResponse(data.inviteToken, data.responseId);
  });

export const submitResponse = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    responseSchema.extend({ inviteToken: tokenSchema }).parse(data),
  )
  .handler(async ({ data }) => {
    const { respond } = await import("./rally.server");
    const { inviteToken, ...response } = data;
    const { limitWeb } = await import("./web-limits.server");
    await limitWeb("reply");
    return respond(inviteToken, response);
  });

// Only old bookmarks contain a capability. Exchange it in a POST, then replace the URL.
export const importBookmark = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => tokenSchema.parse(input))
  .handler(async ({ data }) => {
    const { limitWeb } = await import("./web-limits.server");
    await limitWeb("read");
    const { legacyOwner } = await import("./rally.server");
    const { remember } = await import("./web-owner.server");
    const row = await legacyOwner(data);
    if (!row) return null;
    if (!row.user_id) remember(row.id, data);
    return row.id;
  });

const id = z.string().uuid();
export const getCreatorView = createServerFn({ method: "POST" })
  .middleware([optionalSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ id, cursor: id.optional() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { organizerView } = await import("./rally.server");
    const { webOwner } = await import("./web-owner.server");
    const { limitWeb } = await import("./web-limits.server");
    await limitWeb("read", context.userId);
    return organizerView(
      context.userId,
      webOwner(data.id, context.userId),
      data.cursor,
    );
  });

export const updateRally = createServerFn({ method: "POST" })
  .middleware([optionalSupabaseAuth])
  .inputValidator((input: unknown) =>
    updateRallySchema.extend({ id }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { limitWeb } = await import("./web-limits.server");
    await limitWeb("read", context.userId);
    const { managePlan } = await import("./rally.server");
    const { webOwner } = await import("./web-owner.server");
    const { id, ...patch } = data;
    await managePlan(context.userId, webOwner(id, context.userId), patch);
  });

export const deleteRally = createServerFn({ method: "POST" })
  .middleware([optionalSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id }).parse(input))
  .handler(async ({ data, context }) => {
    const { limitWeb } = await import("./web-limits.server");
    await limitWeb("read", context.userId);
    const { deletePlan } = await import("./rally.server");
    const { webOwner, forget } = await import("./web-owner.server");
    const result = await deletePlan(
      context.userId,
      webOwner(data.id, context.userId),
    );
    forget(data.id);
    return result;
  });
