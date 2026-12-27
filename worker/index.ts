interface Env {
  ASSETS: Fetcher;
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  GOOGLE_MAPS_BROWSER_API_KEY?: string;
}

const GOOGLE_MAPS_HOSTS = new Set([
  "maps.app.goo.gl",
  "goo.gl",
  "google.com",
  "www.google.com",
  "maps.google.com",
  "maps.google.co.in",
  "www.google.co.in",
]);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/config") {
      // These are public browser credentials only. Never expose a Supabase service-role key.
      // Google Maps browser keys must be restricted by HTTP referrer and enabled APIs.
      return Response.json(
        {
          url: env.VITE_SUPABASE_URL ?? "",
          anonKey: env.VITE_SUPABASE_PUBLISHABLE_KEY ?? env.VITE_SUPABASE_ANON_KEY ?? "",
          googleMapsApiKey: env.GOOGLE_MAPS_BROWSER_API_KEY ?? "",
        },
        {
          headers: {
            "Cache-Control": "no-store",
            "Content-Type": "application/json; charset=utf-8",
          },
        },
      );
    }

    if (url.pathname === "/api/maps/resolve") {
      const raw = url.searchParams.get("url") ?? "";
      try {
        if (raw.length > 2048) throw new Error("The Maps link is too long.");
        const source = new URL(raw);
        if (source.protocol !== "https:" || !["maps.app.goo.gl", "goo.gl"].includes(source.hostname.toLowerCase())) {
          throw new Error("Only Google Maps short links can be expanded.");
        }

        const response = await fetch(source.toString(), {
          method: "GET",
          redirect: "follow",
          headers: { "User-Agent": "Mozilla/5.0 (compatible; HoneybadgerAdmin/1.0)" },
        });
        const resolved = new URL(response.url || source.toString());
        await response.body?.cancel();
        if (!GOOGLE_MAPS_HOSTS.has(resolved.hostname.toLowerCase())) {
          throw new Error("The short link did not resolve to a Google Maps destination.");
        }
        if (!response.ok) throw new Error("Google Maps returned HTTP " + response.status + ".");

        return Response.json(
          { resolvedUrl: resolved.toString() },
          { headers: { "Cache-Control": "no-store" } },
        );
      } catch (error: any) {
        return Response.json(
          { error: error?.message || "Could not expand this Google Maps link." },
          { status: 400, headers: { "Cache-Control": "no-store" } },
        );
      }
    }

    return env.ASSETS.fetch(request);
  },
};
