import { useEffect } from "react";
import { startSync } from "@/lib/sync";

/**
 * Mounts the cross-device sync engine (client-only). Renders nothing; on mount
 * it reconciles the shared `app_state` document with the local stores and keeps
 * them in step, so admin control-panel edits reach every browser and device.
 * Lives in the SSR route tree only — the static SPA build has no server to sync
 * against.
 */
export function CloudSync() {
  useEffect(() => startSync(), []);
  return null;
}
