import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { Toaster } from "sonner";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { PersistHydrate } from "@/components/persist-hydrate";
import { CloudSync } from "@/components/cloud-sync";
import { loadCloudState } from "@/lib/cloud-state";
import { seedFromCloud } from "@/lib/sync";
import { useWallet } from "@/lib/store";
import { useSite } from "@/lib/site-store";
import { useLoginWindow } from "@/lib/login-window";
import { PwaRegister } from "@/components/pwa-register";
import { BrandHead } from "@/components/brand-head";
import appCss from "../styles.css?url";

const APP_NAME = "Aurex";
const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false } },
});

export const Route = createRootRoute({
  // Read the shared state on the server so the very first HTML already carries
  // the admin's content (no flash of default/stale content before sync lands).
  loader: async () => {
    try {
      const state = await loadCloudState();
      return state && typeof state === "object" ? state : {};
    } catch {
      return {};
    }
  },
  // Reflect the admin's custom brand/logo in the installable-app identity so the
  // home-screen name/icon match the control panel (not the built-in default).
  head: ({ loaderData }) => {
    const site =
      loaderData && typeof loaderData === "object"
        ? ((loaderData as { site?: Record<string, unknown> }).site ?? undefined)
        : undefined;
    const brand =
      typeof site?.brandName === "string" && site.brandName.trim() ? site.brandName.trim() : APP_NAME;
    const hasLogo = typeof site?.logo === "string" && site.logo.startsWith("data:image");
    const appleIcon = hasLogo ? "/app-icon" : "/apple-touch-icon.png";
    return {
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
        { title: brand },
        { name: "description", content: "Aurex — one wallet, every chain, your keys." },
        { name: "theme-color", content: "#07080A" },
        { name: "apple-mobile-web-app-capable", content: "yes" },
        { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
        { name: "apple-mobile-web-app-title", content: brand },
        { name: "mobile-web-app-capable", content: "yes" },
      ],
      links: [
        { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
        { rel: "stylesheet", href: appCss },
        // Dynamic manifest first so the browser prefers it for install.
        { rel: "manifest", href: "/app-manifest" },
        { rel: "manifest", href: "/__grok/manifest.webmanifest" },
        { rel: "apple-touch-icon", sizes: "180x180", href: appleIcon },
        { rel: "preconnect", href: "https://fonts.googleapis.com" },
        { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
        {
          rel: "stylesheet",
          href: "https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Manrope:wght@400;500;600;700&family=Sora:wght@500;600;700&display=swap",
        },
      ],
    };
  },
  component: RootDocument,
});

function RootDocument() {
  const cloud = Route.useLoaderData();
  // Seed synchronously on first render (SSR + hydration) so children paint the
  // synced content immediately; runs once, before the sync engine takes over.
  useState(() => {
    // On the client, restore per-device flags (sign-in, role, hide-balances)
    // BEFORE seeding shared slices — otherwise the seed's setState makes the
    // persist middleware write back the default signed-out state and wipe the
    // saved session. On the server these are no-ops (no localStorage).
    if (typeof window !== "undefined") {
      void useWallet.persist.rehydrate();
      void useSite.persist.rehydrate();
      void useLoginWindow.persist.rehydrate();
    }
    seedFromCloud(cloud ?? {});
    return null;
  });
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <PreviewHostBridge />
        <AuthProvider>
          <QueryClientProvider client={queryClient}>
            <PersistHydrate />
            <CloudSync />
            <BrandHead />
            <PwaRegister />
            <Outlet />
            <Toaster
              theme="dark"
              position="top-center"
              toastOptions={{
                style: {
                  background: "#181b22",
                  color: "#f4f6f8",
                  border: "1px solid rgb(244 246 248 / 0.1)",
                },
              }}
            />
          </QueryClientProvider>
        </AuthProvider>
        <Scripts />
      </body>
    </html>
  );
}
