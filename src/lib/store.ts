import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import {
  ADMIN_ACCOUNT,
  CLIENT_ACCOUNT,
  type ScenarioCode,
  type UserRole,
} from "@/lib/auth-config";
import { generateAddress } from "@/lib/addresses";
import { COINS, STARTER_HOLDINGS, getCoin } from "@/lib/coins";
import { remainingMs, useLoginWindow } from "@/lib/login-window";

export type TxType = "send" | "receive" | "swap" | "buy";
export type TxStatus = "pending" | "confirmed" | "failed";

export interface Holding {
  id: string;
  amount: number;
}

export interface Transaction {
  id: string;
  hash: string;
  type: TxType;
  status: TxStatus;
  timestamp: number;
  symbol: string;
  coinId: string;
  amount: number;
  usdValue: number;
  fromAddress?: string;
  toAddress?: string;
  toSymbol?: string;
  toCoinId?: string;
  toAmount?: number;
  fee: number;
  feeSymbol: string;
  note?: string;
}

export interface Profile {
  firstName: string;
  lastName: string;
  email: string;
  address: string;
  phone: string;
  nationalId: string;
  licensePhoto: string | null;
}

export interface WalletAddresses {
  [chain: string]: string;
}

export type LoginError = "invalid" | "expired" | "scenario";

interface WalletState {
  hydrated: boolean;
  authenticated: boolean;
  role: UserRole | null;
  scenario: ScenarioCode | null;
  hideBalances: boolean;
  addresses: WalletAddresses;
  holdings: Holding[];
  transactions: Transaction[];
  profile: Profile;
  login: (
    email: string,
    password: string,
    scenario?: ScenarioCode | null,
  ) => { ok: true } | { ok: false; error: LoginError };
  logout: () => void;
  toggleHideBalances: () => void;
  setProfile: (profile: Profile) => void;
  clearScenario: () => void;
  setHolding: (coinId: string, amount: number) => void;
  credit: (coinId: string, amount: number) => void;
  debit: (coinId: string, amount: number) => boolean;
  addTx: (tx: Omit<Transaction, "id" | "hash" | "timestamp" | "status"> & { status?: TxStatus }) => Transaction;
  simulateIncoming: (coinId: string, amount: number) => Transaction | null;
  send: (opts: {
    coinId: string;
    amount: number;
    toAddress: string;
    usdValue: number;
  }) => { ok: true; tx: Transaction } | { ok: false; error: string };
  swap: (opts: {
    fromId: string;
    toId: string;
    fromAmount: number;
    toAmount: number;
    usdValue: number;
  }) => { ok: true; tx: Transaction } | { ok: false; error: string };
  buy: (opts: {
    coinId: string;
    amount: number;
    usdValue: number;
  }) => { ok: true; tx: Transaction } | { ok: false; error: string };
}

function makeAddresses(): WalletAddresses {
  const out: WalletAddresses = {};
  for (const coin of COINS) {
    if (!out[coin.chain]) out[coin.chain] = generateAddress(coin.kind);
  }
  return out;
}

function hexId(): string {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

function txHash(): string {
  const a = new Uint8Array(32);
  crypto.getRandomValues(a);
  return `0x${Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

const emptyProfile = (email = ""): Profile => ({
  firstName: "",
  lastName: "",
  email,
  address: "",
  phone: "",
  nationalId: "",
  licensePhoto: null,
});

export const useWallet = create<WalletState>()(
  persist(
    (set, get) => ({
      hydrated: false,
      authenticated: false,
      role: null,
      scenario: null,
      hideBalances: false,
      addresses: {},
      holdings: STARTER_HOLDINGS.map((h) => ({ ...h })),
      transactions: [],
      profile: emptyProfile(),
      login: (email, password, scenario) => {
        const e = email.trim().toLowerCase();
        const p = password;

        if (e === ADMIN_ACCOUNT.email.toLowerCase() && p === ADMIN_ACCOUNT.password) {
          set((s) => ({
            authenticated: true,
            role: "admin",
            addresses: Object.keys(s.addresses).length ? s.addresses : makeAddresses(),
          }));
          return { ok: true };
        }

        if (e === CLIENT_ACCOUNT.email.toLowerCase() && p === CLIENT_ACCOUNT.password) {
          const left = remainingMs(useLoginWindow.getState().startedAt);
          if (left <= 0) return { ok: false, error: "expired" };
          const windowState = useLoginWindow.getState();
          const chosen = windowState.lockedScenario ?? get().scenario ?? scenario ?? null;
          if (!chosen) return { ok: false, error: "scenario" };
          windowState.lockScenario(chosen);
          set((s) => ({
            authenticated: true,
            role: "client",
            scenario: chosen,
            addresses: Object.keys(s.addresses).length ? s.addresses : makeAddresses(),
            profile: {
              ...s.profile,
              email: s.profile.email || CLIENT_ACCOUNT.email,
            },
          }));
          return { ok: true };
        }

        return { ok: false, error: "invalid" };
      },
      logout: () => set({ authenticated: false, role: null }),
      toggleHideBalances: () => set((s) => ({ hideBalances: !s.hideBalances })),
      setProfile: (profile) => set({ profile }),
      clearScenario: () => {
        useLoginWindow.getState().clearLockedScenario();
        set({ scenario: null });
      },
      setHolding: (coinId, amount) => {
        const n = Number(amount);
        const value = Number.isFinite(n) && n > 0 ? n : 0;
        set((s) => {
          const holdings = s.holdings.filter((h) => h.id !== coinId);
          if (value > 0) holdings.push({ id: coinId, amount: value });
          return { holdings };
        });
      },
      credit: (coinId, amount) => {
        if (amount <= 0) return;
        set((s) => {
          const holdings = s.holdings.map((h) => ({ ...h }));
          const i = holdings.findIndex((h) => h.id === coinId);
          if (i >= 0) holdings[i] = { ...holdings[i], amount: holdings[i].amount + amount };
          else holdings.push({ id: coinId, amount });
          return { holdings };
        });
      },
      debit: (coinId, amount) => {
        const h = get().holdings.find((x) => x.id === coinId);
        if (!h || h.amount + 1e-12 < amount) return false;
        set((s) => ({
          holdings: s.holdings
            .map((x) => (x.id === coinId ? { ...x, amount: Math.max(0, x.amount - amount) } : x))
            .filter((x) => x.amount > 1e-12),
        }));
        return true;
      },
      addTx: (partial) => {
        const tx: Transaction = {
          ...partial,
          id: hexId(),
          hash: txHash(),
          timestamp: Date.now(),
          status: partial.status ?? "confirmed",
        };
        set((s) => ({ transactions: [tx, ...s.transactions].slice(0, 200) }));
        return tx;
      },
      simulateIncoming: (coinId, amount) => {
        const coin = getCoin(coinId);
        if (!coin || amount <= 0) return null;
        get().credit(coinId, amount);
        return get().addTx({
          type: "receive",
          coinId,
          symbol: coin.symbol,
          amount,
          usdValue: 0,
          toAddress: get().addresses[coin.chain],
          fromAddress: generateAddress(coin.kind),
          fee: 0,
          feeSymbol: coin.symbol,
          note: "Incoming transfer",
        });
      },
      send: ({ coinId, amount, toAddress, usdValue }) => {
        const coin = getCoin(coinId);
        if (!coin) return { ok: false, error: "unknown_asset" };
        const fee = coin.fee;
        const total = amount + fee;
        const holding = get().holdings.find((h) => h.id === coinId);
        if (!holding || holding.amount < total) return { ok: false, error: "insufficient" };
        get().debit(coinId, total);
        const tx = get().addTx({
          type: "send",
          coinId,
          symbol: coin.symbol,
          amount,
          usdValue,
          fromAddress: get().addresses[coin.chain],
          toAddress,
          fee,
          feeSymbol: coin.symbol,
        });
        return { ok: true, tx };
      },
      swap: ({ fromId, toId, fromAmount, toAmount, usdValue }) => {
        const from = getCoin(fromId);
        const to = getCoin(toId);
        if (!from || !to) return { ok: false, error: "unknown_asset" };
        if (fromId === toId) return { ok: false, error: "same_asset" };
        const fee = fromAmount * 0.003;
        const holding = get().holdings.find((h) => h.id === fromId);
        if (!holding || holding.amount + 1e-12 < fromAmount) return { ok: false, error: "insufficient" };
        get().debit(fromId, fromAmount);
        get().credit(toId, toAmount);
        const tx = get().addTx({
          type: "swap",
          coinId: fromId,
          symbol: from.symbol,
          amount: fromAmount,
          usdValue,
          toCoinId: toId,
          toSymbol: to.symbol,
          toAmount,
          fee,
          feeSymbol: from.symbol,
        });
        return { ok: true, tx };
      },
      buy: ({ coinId, amount, usdValue }) => {
        const coin = getCoin(coinId);
        if (!coin) return { ok: false, error: "unknown_asset" };
        get().credit(coinId, amount);
        const tx = get().addTx({
          type: "buy",
          coinId,
          symbol: coin.symbol,
          amount,
          usdValue,
          fee: usdValue * 0.0149,
          feeSymbol: "USD",
          note: "Card purchase",
        });
        return { ok: true, tx };
      },
    }),
    {
      // Shared wallet data (balances, profile, activity, scenario, addresses) is
      // synced through the server (src/lib/sync.ts) and seeded into SSR, so it is
      // NOT cached in localStorage — that stale cache is what flashed old content
      // on load. Only per-device concerns persist locally: whether THIS device is
      // signed in, its role, and the hide-balances toggle.
      name: "aurex-wallet-v2",
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      merge: (persisted, current) => ({
        ...current,
        ...((persisted as object) ?? {}),
      }),
      partialize: (s) => ({
        authenticated: s.authenticated,
        role: s.role,
        hideBalances: s.hideBalances,
      }),
      onRehydrateStorage: () => () => {
        const s = useWallet.getState();
        let role = s.role;
        if (s.authenticated && !role) {
          role = s.profile.email.toLowerCase() === ADMIN_ACCOUNT.email.toLowerCase() ? "admin" : "client";
        }
        useWallet.setState({ hydrated: true, role });
      },
    },
  ),
);

export function holdingAmount(holdings: Holding[], coinId: string): number {
  return holdings.find((h) => h.id === coinId)?.amount ?? 0;
}
