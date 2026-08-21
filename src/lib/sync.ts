import {
  CLOUD_KEYS,
  loadCloudState,
  saveCloudState,
  type CloudKey,
  type CloudSlice,
  type CloudState,
} from "@/lib/cloud-state";
import { SITE_DEFAULTS, useSite, type SiteContent } from "@/lib/site-store";
import { useLoginWindow } from "@/lib/login-window";
import { useWallet } from "@/lib/store";

/**
 * Client-side cross-device sync engine.
 *
 * Mirrors the persisted slice of three zustand stores into the shared
 * `app_state` document (via `@/lib/cloud-state`) and back, so an admin's
 * control-panel edits appear on every browser and device:
 *
 *   - pull:  poll the server; when a slice differs from what this device shows,
 *            apply it to the store (server is the source of truth).
 *   - push:  when the local slice changes, debounce a write to the server.
 *
 * Conflict handling is last-write-wins, guarded by a short "suppress" window so
 * an in-flight poll can't clobber a field the user is actively editing. Only the
 * shared slices are synced — per-device concerns (`authenticated`, `role`,
 * `hideBalances`) stay in `localStorage` so signing in on one device does not
 * sign in another. Server-durable state needs a real database (`DATABASE_URL` /
 * Neon); the in-memory PGLite fallback resets on restart.
 */

const DEBOUNCE_MS = 600;
const POLL_MS = 3000;
// Long enough to cover the debounce plus a server round-trip, so a poll landing
// mid-edit does not overwrite the value the user just typed.
const SUPPRESS_MS = 3000;

/** True only while `applyRemote` writes to a store, so its `subscribe` fires do not echo back as pushes. */
let applyingRemote = false;

/** Last JSON this device pushed or applied per key — dedupes redundant writes. */
const lastPushedJson: Record<CloudKey, string | null> = {
  site: null,
  wallet: null,
  login: null,
};

/** Wall-clock until which pulls must not overwrite a locally-edited slice. */
const suppressUntil: Record<CloudKey, number> = { site: 0, wallet: 0, login: 0 };

const pushTimers: Record<CloudKey, ReturnType<typeof setTimeout> | null> = {
  site: null,
  wallet: null,
  login: null,
};

/** A local, pre-serialization view of a slice (kept loose; the wire type is stricter). */
type LocalSlice = Record<string, unknown>;

/** The site slice: every persisted field (the store's own methods excluded). */
function sitePayload(): LocalSlice {
  const { hydrated, patch, reset, ...content } = useSite.getState();
  void hydrated;
  void patch;
  void reset;
  return content;
}

/** The wallet slice: only the shared parts (auth/role/view prefs stay local). */
function walletPayload(): LocalSlice {
  const s = useWallet.getState();
  return {
    addresses: s.addresses,
    holdings: s.holdings,
    transactions: s.transactions,
    profile: s.profile,
    scenario: s.scenario,
  };
}

/** The login-window slice: the shared access-window timer + locked scenario. */
function loginPayload(): LocalSlice {
  const s = useLoginWindow.getState();
  return { startedAt: s.startedAt, lockedScenario: s.lockedScenario };
}

function payloadFor(key: CloudKey): LocalSlice {
  if (key === "site") return sitePayload();
  if (key === "wallet") return walletPayload();
  return loginPayload();
}

/** Merge a server slice into its store without triggering an echo push. */
function applyRemote(key: CloudKey, data: CloudSlice): void {
  applyingRemote = true;
  try {
    if (key === "site") {
      // Fold onto defaults so a slice written by an older schema stays complete.
      useSite.setState({ ...SITE_DEFAULTS, ...(data as Partial<SiteContent>) });
    } else if (key === "wallet") {
      // Shallow-merge: only the shared keys are present, so auth/role/hide stay.
      useWallet.setState(data as Partial<ReturnType<typeof useWallet.getState>>);
    } else {
      useLoginWindow.setState(data as Partial<ReturnType<typeof useLoginWindow.getState>>);
    }
  } finally {
    applyingRemote = false;
  }
}

function schedulePush(key: CloudKey): void {
  const existing = pushTimers[key];
  if (existing) clearTimeout(existing);
  pushTimers[key] = setTimeout(() => {
    pushTimers[key] = null;
    const data = payloadFor(key);
    const json = JSON.stringify(data);
    if (json === lastPushedJson[key]) return;
    lastPushedJson[key] = json;
    void saveCloudState({ data: { key, data } }).catch(() => {
      // A failed write just means the next change (or the peer's) wins; the
      // poll loop keeps every device eventually consistent regardless.
    });
  }, DEBOUNCE_MS);
}

function onLocalChange(key: CloudKey): void {
  if (applyingRemote) return;
  const json = JSON.stringify(payloadFor(key));
  if (json === lastPushedJson[key]) return;
  suppressUntil[key] = Date.now() + SUPPRESS_MS;
  schedulePush(key);
}

async function pull(seedMissing: boolean): Promise<void> {
  let remote: Awaited<ReturnType<typeof loadCloudState>>;
  try {
    remote = await loadCloudState();
  } catch {
    return;
  }
  // A failed/empty server response must never throw in the poll loop.
  if (!remote || typeof remote !== "object") return;
  const now = Date.now();
  for (const key of CLOUD_KEYS) {
    const data = remote[key];
    if (data) {
      // Compare against what this device currently shows so a stale local
      // rehydrate is reconciled, but never override an active local edit.
      const localJson = JSON.stringify(payloadFor(key));
      const serverJson = JSON.stringify(data);
      if (serverJson !== localJson && now >= suppressUntil[key]) {
        lastPushedJson[key] = serverJson;
        applyRemote(key, data);
      }
    } else if (seedMissing) {
      // Empty server: seed the row from this device so peers have something to
      // read. An admin's later edits overwrite this via last-write-wins.
      const data = payloadFor(key);
      lastPushedJson[key] = JSON.stringify(data);
      void saveCloudState({ data: { key, data } }).catch(() => {});
    }
  }
}

/**
 * Seed the stores from a server snapshot BEFORE first paint (used by the SSR
 * root loader). Because SSR and the first client render both apply this, the
 * initial HTML already carries the shared content — no flash of stale/default
 * content before the poll arrives. Marks each seeded slice as known so the push
 * subscriber does not immediately echo it back.
 */
export function seedFromCloud(state: CloudState): void {
  // Defensive: a transient server hiccup can make the loader resolve to a
  // non-object; never let seeding crash the whole app render.
  if (!state || typeof state !== "object") return;
  for (const key of CLOUD_KEYS) {
    const data = state[key];
    if (!data) continue;
    applyRemote(key, data);
    lastPushedJson[key] = JSON.stringify(payloadFor(key));
  }
}

/**
 * Start syncing. Reconciles from the server once (seeding empty rows), then
 * subscribes for pushes and polls for peers' changes. Returns a disposer.
 */
export function startSync(): () => void {
  let disposed = false;
  const unsubscribers: Array<() => void> = [];
  let interval: ReturnType<typeof setInterval> | null = null;

  void (async () => {
    // Read server truth BEFORE subscribing, so a boot-time rehydrate can't push
    // stale local data over what a peer already wrote.
    await pull(true);
    if (disposed) return;
    unsubscribers.push(
      useSite.subscribe(() => onLocalChange("site")),
      useWallet.subscribe(() => onLocalChange("wallet")),
      useLoginWindow.subscribe(() => onLocalChange("login")),
    );
    interval = setInterval(() => void pull(false), POLL_MS);
  })();

  return () => {
    disposed = true;
    if (interval) clearInterval(interval);
    for (const off of unsubscribers) off();
    for (const key of CLOUD_KEYS) {
      const timer = pushTimers[key];
      if (timer) clearTimeout(timer);
      pushTimers[key] = null;
    }
  };
}
