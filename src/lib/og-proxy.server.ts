const TOKEN_RE = /^[a-z0-9]{16,64}$/;

export async function proxyOgImage(
  request: Request,
  token: string,
  options: {
    supabaseUrl: string | undefined;
    secret: string | undefined;
    fetcher?: typeof fetch;
    reserve?: () => Promise<void>;
  },
): Promise<Response> {
  const fallback = () =>
    new Response(null, {
      status: 302,
      headers: {
        Location: new URL("/og.png", request.url).href,
        "Cache-Control": "no-store",
      },
    });
  if (!TOKEN_RE.test(token) || !options.supabaseUrl || !options.secret)
    return fallback();
  try {
    await options.reserve?.();
    // Only the validated token is forwarded. No caller-supplied URL or headers.
    const endpoint = new URL(
      `${options.supabaseUrl.replace(/\/$/, "")}/functions/v1/og-image`,
    );
    endpoint.searchParams.set("token", token);
    const response = await (options.fetcher ?? fetch)(endpoint, {
      headers: { "X-Rally-Render-Secret": options.secret },
      signal: AbortSignal.timeout(10000),
      redirect: "manual",
    });
    if (
      !response.ok ||
      !response.headers.get("content-type")?.startsWith("image/png")
    )
      return fallback();
    // Consume inside the timeout/error boundary, so interrupted renders fall back.
    const png = await response.arrayBuffer();
    const signature = new Uint8Array(png, 0, Math.min(png.byteLength, 8));
    if ([137, 80, 78, 71, 13, 10, 26, 10].some((b, i) => signature[i] !== b))
      return fallback();
    const result = new Response(png, {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
    return result;
  } catch {
    console.error("Share image renderer unavailable");
    return fallback();
  }
}
