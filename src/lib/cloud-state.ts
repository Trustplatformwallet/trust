import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSql } from "@/lib/db";

/**
 * Cross-device sync for the shared demo state (sign-in is OFF).
 *
 * The whole app runs on a single shared document so an admin's control-panel
 * edits show up on every device: three singleton rows in `app_state`
 * (`site` / `wallet` / `login`), each holding the persisted slice of the
 * matching zustand store as JSON. There are no accounts, so the rows are
 * unowned and these functions carry NO `authMiddleware` — the dev user that
 * `authMiddleware` resolves is preview-only and would reject every visitor once
 * deployed (see `.grok/references/data-and-auth.md`). The client-side engine
 * that calls these lives in `src/lib/sync.ts`.
 */

/** The keys of the shared documents — one per synced store. */
export const CLOUD_KEYS = ["site", "wallet", "login"] as const;
export type CloudKey = (typeof CLOUD_KEYS)[number];

/** A JSON-serializable value — the server-fn boundary must be provably serializable. */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** A single stored slice: the persisted JSON object owned by the matching store. */
export type CloudSlice = { [key: string]: JsonValue };

/** The full shared state, keyed by store; a key is absent until first written. */
export type CloudState = Partial<Record<CloudKey, CloudSlice>>;

const saveInput = z.object({
  key: z.enum(CLOUD_KEYS),
  // The slice shape is owned by each store; validate only that it is an object.
  data: z.record(z.string(), z.unknown()),
});

/** Read every shared slice at once (missing keys are simply omitted). */
export const loadCloudState = createServerFn({ method: "GET" }).handler(
  async (): Promise<CloudState> => {
    const sql = await getSql();
    const rows = await sql<{ id: CloudKey; data: CloudSlice }>`
      select id, data from app_state where id in ('site', 'wallet', 'login')
    `;
    const out: CloudState = {};
    for (const row of rows) out[row.id] = row.data;
    return out;
  },
);

/** Upsert one shared slice. Last write wins (one admin / one client model). */
export const saveCloudState = createServerFn({ method: "POST" })
  .validator((input: unknown) => saveInput.parse(input))
  .handler(async ({ data: { key, data } }): Promise<{ ok: true }> => {
    const sql = await getSql();
    await sql`
      insert into app_state (id, data, updated_at)
      values (${key}, ${JSON.stringify(data)}::jsonb, now())
      on conflict (id) do update set data = excluded.data, updated_at = now()
    `;
    return { ok: true };
  });
