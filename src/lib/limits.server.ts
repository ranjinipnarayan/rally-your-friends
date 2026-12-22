import { supabaseAdmin } from "../integrations/supabase/client.server";
import { RallyError } from "./rally-error";

export async function digest(value: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

type Bucket =
  "guest" | "account" | "reply" | "places" | "email" | "image" | "read";

export async function reserve(
  request: Request,
  bucket: Bucket,
  account?: string | null,
) {
  // Cloudflare supplies this header. Never accept an identity from the request body.
  const subject = account
    ? "user:" + account
    : "ip:" + (request.headers.get("cf-connecting-ip") ?? "unknown");
  const { data, error } = await supabaseAdmin.rpc("reserve_rally_request", {
    p_bucket: bucket,
    p_subject: await digest(bucket + ":" + subject),
  });
  if (error || data == null)
    throw new RallyError("unavailable", "Please try again later.", 503);
  if (data !== true)
    throw new RallyError(
      "rate_limited",
      "Too many requests. Please try again later.",
      429,
    );
}
