import { getRequest } from "@tanstack/react-start/server";
import { reserve } from "./limits.server";

export function limitWeb(
  bucket: Parameters<typeof reserve>[1],
  user?: string | null,
) {
  return reserve(getRequest(), bucket, user);
}
