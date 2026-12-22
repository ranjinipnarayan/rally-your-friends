import { PGlite } from "@electric-sql/pglite";
import { readdir, readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const db = new PGlite();
beforeAll(async () => {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid PRIMARY KEY);`);
  const folder = new URL("../supabase/migrations/", import.meta.url);
  for (const name of (await readdir(folder))
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    await db.exec(await readFile(new URL(name, folder), "utf8"));
  }
});
afterAll(() => db.close());

describe("fresh database migrations", () => {
  it("creates all seven application tables with RLS", async () => {
    const { rows } = await db.query<{
      relname: string;
      relrowsecurity: boolean;
    }>(
      `SELECT relname, relrowsecurity FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'`,
    );
    expect(rows).toHaveLength(7);
    expect(rows.every((r) => r.relrowsecurity)).toBe(true);
  });
  it("reserves exactly 150 of 200 concurrent attempts", async () => {
    const results = await Promise.all(
      Array.from({ length: 200 }, () =>
        db.query<{ allowed: boolean }>(
          "SELECT public.reserve_places_request() AS allowed",
        ),
      ),
    );
    expect(results.filter((r) => r.rows[0]?.allowed)).toHaveLength(150);
    expect(
      (
        await db.query<{ requests: number }>(
          "SELECT requests FROM private.places_request_budget",
        )
      ).rows[0]?.requests,
    ).toBe(150);
  });
  it("keeps previous-day usage separate from today's allowance", async () => {
    await db.exec(`UPDATE private.places_request_budget SET day = day - 1`);
    expect(
      (
        await db.query<{ allowed: boolean }>(
          "SELECT public.reserve_places_request() AS allowed",
        )
      ).rows[0]?.allowed,
    ).toBe(true);
    const { rows } = await db.query<{ requests: number }>(
      "SELECT requests FROM private.places_request_budget ORDER BY day",
    );
    expect(rows.map((r) => r.requests)).toEqual([150, 1]);
  });
  it.each(["anon", "authenticated"])(
    "denies %s reservation and counter access",
    async (role) => {
      await db.exec(`SET ROLE ${role}`);
      try {
        await expect(
          db.query("SELECT public.reserve_places_request()"),
        ).rejects.toThrow(/permission denied/);
        await expect(
          db.query("SELECT * FROM private.places_request_budget"),
        ).rejects.toThrow(/permission denied/);
        await expect(
          db.query(
            "SELECT public.reserve_rally_request('guest', repeat('a',64))",
          ),
        ).rejects.toThrow(/permission denied/);
        await expect(
          db.query("SELECT * FROM public.rally_page(null)"),
        ).rejects.toThrow(/permission denied/);
        await expect(db.query("SELECT * FROM public.rallies")).rejects.toThrow(
          /permission denied/,
        );
      } finally {
        await db.exec("RESET ROLE");
      }
    },
  );
  it("allows the service role to reserve without granting direct counter access", async () => {
    await db.exec("SET ROLE service_role");
    try {
      expect(
        (
          await db.query<{ allowed: boolean }>(
            "SELECT public.reserve_places_request() AS allowed",
          )
        ).rows[0]?.allowed,
      ).toBe(true);
      await expect(
        db.query("UPDATE private.places_request_budget SET requests = 1"),
      ).rejects.toThrow(/permission denied/);
    } finally {
      await db.exec("RESET ROLE");
    }
  });
});

it("persists separate hourly quotas and expires old counters and tombstones", async () => {
  const reserve = async (bucket: string) =>
    (
      await db.query<{ ok: boolean }>(
        "select public.reserve_rally_request($1,repeat('a',64)) as ok",
        [bucket],
      )
    ).rows[0]!.ok;
  await db.exec("set role service_role");
  try {
    for (let n = 0; n < 10; n++) expect(await reserve("guest")).toBe(true);
    expect(await reserve("guest")).toBe(false);
    expect(await reserve("reply")).toBe(true);
    expect(await reserve("unknown")).toBe(false);
    await db.exec(`update private.request_windows set starts=now()-interval '4 hours';
      insert into public.deleted_rallies values ('old','former',now()-interval '31 days'),('recent','last',now());
      select private.cleanup_rally_data();`);
    expect(
      (await db.query("select * from private.request_windows")).rows,
    ).toHaveLength(0);
    expect(
      (await db.query("select * from public.deleted_rallies")).rows,
    ).toHaveLength(1);
    expect(await reserve("guest")).toBe(true);
  } finally {
    await db.exec("reset role");
  }
});
