const destination =
  /^\/m\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const key = "rally-login-return";

export function rememberReturn(path: string) {
  try {
    localStorage.removeItem(key);
    if (destination.test(path))
      localStorage.setItem(
        key,
        JSON.stringify({ path, expires: Date.now() + 900000 }),
      );
  } catch {
    /* Sign-in still works with browser storage disabled. */
  }
}

export function consumeReturn(): string {
  try {
    const raw = localStorage.getItem(key);
    localStorage.removeItem(key);
    if (raw) {
      const { path, expires } = JSON.parse(raw);
      if (
        typeof path === "string" &&
        destination.test(path) &&
        expires > Date.now()
      )
        return path;
    }
  } catch {
    /* Invalid or inaccessible state. */
  }
  return "/my-rallies";
}
