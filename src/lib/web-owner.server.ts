import {
  getCookie,
  setCookie,
  deleteCookie,
  getRequest,
} from "@tanstack/react-start/server";
import { tokenSchema } from "./rally-schema";
import { RallyError } from "./rally-error";

function cookie(id: string) {
  const local = ["localhost", "127.0.0.1"].includes(
    new URL(getRequest().url).hostname,
  );
  return {
    name: (local ? "" : "__Host-") + "rally-" + id,
    options: {
      httpOnly: true,
      secure: !local,
      sameSite: "lax" as const,
      path: "/",
    },
  };
}

export function remember(id: string, token: string) {
  const { name, options } = cookie(id);
  setCookie(name, token, { ...options, maxAge: 90 * 86400 });
}
export function forget(id: string) {
  const { name, options } = cookie(id);
  deleteCookie(name, options);
}
export function webOwner(id: string, userId: string | null) {
  const parsed = tokenSchema.safeParse(getCookie(cookie(id).name));
  if (parsed.success) return { creatorToken: parsed.data, expectedId: id };
  if (userId) return { id };
  throw new RallyError(
    "unauthorized",
    "Open this Rally in the browser that created it or sign in to your account.",
    401,
  );
}
