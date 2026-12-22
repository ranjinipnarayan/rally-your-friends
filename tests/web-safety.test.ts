import { afterEach, expect, it, vi } from "vitest";
import { rememberReturn, consumeReturn } from "../src/lib/login-return";
import { remember, webOwner, forget } from "../src/lib/web-owner.server";
import { reserve } from "../src/lib/limits.server";

const server = vi.hoisted(() => ({
  getRequest: () => new Request("https://rally-your-friends.com/"),
  getCookie: vi.fn(),
  setCookie: vi.fn(),
  deleteCookie: vi.fn(),
}));
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-start/server", () => server);
vi.mock("../src/integrations/supabase/client.server", () => ({
  supabaseAdmin: { rpc },
}));
const id = "11111111-1111-4111-8111-111111111111";
const token = "a".repeat(32);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it("uses host-only HttpOnly guest cookies, validates the Rally binding and clears on claim", () => {
  remember(id, token);
  const name = "__Host-rally-" + id;
  expect(server.setCookie).toHaveBeenCalledWith(name, token, {
    secure: true,
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    maxAge: 90 * 86400,
  });
  server.getCookie.mockReturnValueOnce(token);
  expect(webOwner(id, null)).toEqual({ expectedId: id, creatorToken: token });
  expect(server.getCookie).toHaveBeenCalledWith(name);
  expect(() => webOwner(id, null)).toThrow();
  expect(webOwner(id, "user")).toEqual({ id });
  forget(id);
  expect(server.deleteCookie).toHaveBeenCalledWith(
    name,
    expect.objectContaining({ secure: true, path: "/" }),
  );
});
it("accepts only short-lived local UUID destinations and consumes each once", () => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: store.get.bind(store),
    setItem: store.set.bind(store),
    removeItem: store.delete.bind(store),
  });
  for (const path of [
    "//other.example",
    "/m/" + token,
    "/m/" + id + "?private=1",
  ]) {
    rememberReturn(path);
    expect(store.size).toBe(0);
    expect(consumeReturn()).toBe("/my-rallies");
  }
  rememberReturn("/m/" + id);
  expect(consumeReturn()).toBe("/m/" + id);
  expect(consumeReturn()).toBe("/my-rallies");
  rememberReturn("/m/" + id);
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 901000);
  expect(consumeReturn()).toBe("/my-rallies");
});
it("passes a digest to the shared counter and fails closed on denial or database error", async () => {
  const request = new Request("https://example.com", {
    headers: { "cf-connecting-ip": "192.0.2.1" },
  });
  rpc
    .mockResolvedValueOnce({ data: true })
    .mockResolvedValueOnce({ data: false })
    .mockResolvedValueOnce({ error: {} });
  await reserve(request, "guest");
  expect(rpc).toHaveBeenCalledWith("reserve_rally_request", {
    p_bucket: "guest",
    p_subject: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  await expect(reserve(request, "guest")).rejects.toMatchObject({
    status: 429,
  });
  await expect(reserve(request, "guest")).rejects.toMatchObject({
    status: 503,
  });
});
