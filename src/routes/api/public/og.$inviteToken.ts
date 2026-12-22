import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/og/$inviteToken")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const { proxyOgImage } = await import("@/lib/og-proxy.server");
        return proxyOgImage(request, params.inviteToken, {
          supabaseUrl: process.env["SUPABASE_URL"],
          secret: process.env["OG_RENDER_SECRET"],
          reserve: async () => {
            const { reserve } = await import("@/lib/limits.server");
            await reserve(request, "image");
          },
        });
      },
    },
  },
});
