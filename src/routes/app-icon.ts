import { createFileRoute } from "@tanstack/react-router";

/**
 * The install icon: the admin's uploaded logo (stored as a data URL in the
 * shared site content) decoded to raw image bytes, or a redirect to the default
 * icon when no logo is set. Referenced by the dynamic manifest and the
 * apple-touch-icon so a custom logo shows on the home screen.
 */
export const Route = createFileRoute("/app-icon")({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        try {
          const { getSql } = await import("@/lib/db");
          const sql = await getSql();
          const rows = await sql<{ data: Record<string, unknown> }>`
            select data from app_state where id = 'site'
          `;
          const logo = rows[0]?.data?.logo;
          if (typeof logo === "string") {
            const match = logo.match(/^data:([^;,]+)?(;base64)?,([\s\S]*)$/);
            if (match) {
              const mime = match[1] || "image/jpeg";
              const bytes = match[2]
                ? Buffer.from(match[3], "base64")
                : Buffer.from(decodeURIComponent(match[3]), "utf8");
              return new Response(new Uint8Array(bytes), {
                headers: { "content-type": mime, "cache-control": "no-cache" },
              });
            }
          }
        } catch {
          // fall through to the default icon
        }
        return new Response(null, {
          status: 302,
          headers: { location: new URL("/icon-512.png", request.url).toString() },
        });
      },
    },
  },
});
