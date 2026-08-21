import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { LOGIN_WINDOW_MS, type ScenarioCode } from "@/lib/auth-config";

interface LoginWindowState {
  hydrated: boolean;
  startedAt: number | null;
  lockedScenario: ScenarioCode | null;
  ensureStarted: () => void;
  startForClient: () => void;
  reset: () => void;
  lockScenario: (code: ScenarioCode) => void;
  clearLockedScenario: () => void;
}

export const useLoginWindow = create<LoginWindowState>()(
  persist(
    (set, get) => ({
      hydrated: false,
      startedAt: null,
      lockedScenario: null,
      ensureStarted: () => {
        if (!get().startedAt) set({ startedAt: Date.now() });
      },
      // The 3-minute window belongs to the CLIENT's sign-in, so it only begins
      // when the client engages (their email is entered) — never on a bare page
      // visit or an admin sign-in. If the previous window already elapsed, a new
      // client attempt starts a fresh one instead of being locked out.
      startForClient: () => {
        const cur = get().startedAt;
        if (!cur || Date.now() - cur >= LOGIN_WINDOW_MS) set({ startedAt: Date.now() });
      },
      reset: () => set({ startedAt: Date.now() }),
      lockScenario: (code) => set({ lockedScenario: code }),
      clearLockedScenario: () => set({ lockedScenario: null }),
    }),
    {
      // The window is shared across devices via the server (see src/lib/sync.ts)
      // and seeded into SSR, so it is NOT cached in localStorage — a stale local
      // copy would otherwise flash on load and fight the server value.
      name: "aurex-login-window-v2",
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      merge: (persisted, current) => ({
        ...current,
        ...((persisted as object) ?? {}),
      }),
      partialize: () => ({}),
      onRehydrateStorage: () => () => {
        useLoginWindow.setState({ hydrated: true });
      },
    },
  ),
);

export function remainingMs(startedAt: number | null, now = Date.now()) {
  if (!startedAt) return LOGIN_WINDOW_MS;
  return Math.max(0, LOGIN_WINDOW_MS - (now - startedAt));
}

export function formatCountdown(ms: number) {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
