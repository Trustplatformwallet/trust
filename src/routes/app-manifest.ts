import { createFileRoute } from "@tanstack/react-router";

/**
 * Dynamic web app manifest, served from the shared site content so that the
 * name/icon used when installing to a home screen reflect what the admin set in
 * the control panel — the static public/manifest.webmanifest could only ever
 * carry the default "Aurex". Referenced first by `<link rel="manifest">` in
 * __root, so the browser prefers it over the platform's host-derived manifest.
 */
async function siteContent(): Promise<Record<string, unknown>> {
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const rows = await sql<{ data: Record<string, unknown> }>`
      select data from app_state where id = 'site'
    `;
    return rows[0]?.data ?? {};
  } catch {
    return {};
  }
}

export const Route = createFileRoute("/app-manifest")({
  server: {
    handlers: {
      GET: async () => {
        const site = await siteContent();
        const brand = typeof site.brandName === "string" && site.brandName.trim() ? site.brandName.trim() : "Aurex";
        const hasLogo = typeof site.logo === "string" && site.logo.startsWith("data:image");
        const icons = hasLogo
          ? [
              { src: "/app-icon", sizes: "192x192", type: "image/jpeg", purpose: "any" },
              { src: "/app-icon", sizes: "512x512", type: "image/jpeg", purpose: "any" },
              { src: "/app-icon", sizes: "512x512", type: "image/jpeg", purpose: "maskable" },
            ]
          : [
              { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
              { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
              { src: "/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
            ];
        const manifest = {
          id: "/",
          name: brand,
          short_name: brand,
          description: typeof site.tagline === "string" && site.tagline.trim() ? site.tagline.trim() : "Self-custody crypto wallet.",
          start_url: "./",
          scope: "./",
          display: "standalone",
          orientation: "portrait-primary",
          background_color: "#07080A",
          theme_color: "#07080A",
          lang: "en",
          icons,
        };
        return new Response(JSON.stringify(manifest, null, 2), {
          headers: {
            "content-type": "application/manifest+json; charset=utf-8",
            "cache-control": "no-cache",
          },
        });
      },
    },
  },
});
