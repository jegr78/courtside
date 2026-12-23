import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { VitePWA, type VitePWAOptions } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";
import packageJson from "./package.json" with { type: "json" };

// Code reachable only through the administration router goes to assets/admin/, which the precache leaves out.
function administrationChunks(): Plugin {
  const administrationOnly = new Set<string>();
  return {
    name: "courtside-administration-chunks",
    apply: "build",
    buildEnd() {
      const ids = Array.from(this.getModuleIds());
      const isRoot = (id: string) => /\/src\/views\/AdminRoutes\.tsx$/.test(id)
        || ids.some((parent) => /\/src\/views\/adminPages\.ts$/.test(parent)
          && this.getModuleInfo(parent)?.dynamicallyImportedIds.includes(id));
      const member = new Set<string>();
      const pending = ids.filter((id) => this.getModuleInfo(id)?.isEntry);
      while (pending.length > 0) {
        const id = pending.pop();
        if (id === undefined) break;
        if (member.has(id) || isRoot(id)) continue;
        member.add(id);
        const info = this.getModuleInfo(id);
        pending.push(...(info?.importedIds ?? []), ...(info?.dynamicallyImportedIds ?? []));
      }
      administrationOnly.clear();
      for (const id of ids) if (!member.has(id)) administrationOnly.add(id);
    },
    outputOptions(options) {
      return {
        ...options,
        chunkFileNames: (chunk) => chunk.moduleIds.length > 0 && chunk.moduleIds.every((id) => administrationOnly.has(id))
          ? "assets/admin/[name]-[hash].js" : "assets/[name]-[hash].js"
      };
    }
  };
}

type PersonalBookingsPlugins = NonNullable<NonNullable<NonNullable<NonNullable<
  VitePWAOptions["workbox"]>["runtimeCaching"]>[number]["options"]>["plugins"]>;

// Inline functions only: Workbox copies each plugin's source into the service worker.
const personalBookingsPlugins: PersonalBookingsPlugins = [{
  handlerWillStart: async ({ state }) => {
    const control = await caches.open("courtside-personal-bookings-control");
    const markerUrl = new URL("/.courtside/personal-bookings-generation", self.location.origin).href;
    // The page reads its three views at once, and each would otherwise write a generation of its own.
    state.generation = await navigator.locks.request("courtside-personal-bookings-generation", async () => {
      const marker = await control.match(markerUrl);
      if (marker) return marker.text();
      const generation = crypto.randomUUID();
      await control.put(markerUrl, new Response(generation));
      return generation;
    });
  },
  cacheKeyWillBeUsed: ({ request }) => {
    const key = new URL(`${new URL(request.url).pathname}?limit=50`, request.url);
    return Promise.resolve(new Request(key, request));
  },
  cachedResponseWillBeUsed: async ({ cacheName, cachedResponse, state }) => {
    if (!cachedResponse) return null;
    const cachedAt = Number(cachedResponse.headers.get("x-courtside-cached-at"));
    const age = Date.now() - cachedAt;
    const control = await caches.open("courtside-personal-bookings-control");
    const marker = await control.match(new URL(
      "/.courtside/personal-bookings-generation", self.location.origin).href);
    const generation = marker ? await marker.text() : undefined;
    if (generation === state.generation
      && cachedResponse.headers.get("x-courtside-cache-generation") === generation
      && Number.isFinite(age) && age >= 0 && age <= 7 * 24 * 60 * 60 * 1_000) {
      return cachedResponse;
    }
    await caches.delete(cacheName);
    return null;
  },
  cacheWillUpdate: async ({ response, state }) => {
    if (response.status !== 200) return null;
    const body: unknown = await response.clone().json();
    const page = body as {
      items: Array<Record<string, unknown>>;
      refreshedAt?: string;
      timeZone?: string;
      courts?: unknown[];
      clubName?: string;
    };
    const control = await caches.open("courtside-personal-bookings-control");
    const marker = await control.match(new URL("/.courtside/personal-bookings-generation", self.location.origin).href);
    const generation = marker ? await marker.text() : "initial";
    if (state.generation !== generation) return null;
    const offlinePage = Array.isArray(body) ? body.map((door: Record<string, unknown>) => ({
      accessPointName: door.accessPointName,
      code: door.code
    })) : {
      items: page.items.map((booking) => ({
        id: booking.id,
        seriesId: booking.seriesId,
        courtIds: booking.courtIds,
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
        cardLabel: booking.cardLabel,
        cardColor: booking.cardColor,
        status: booking.status,
        access: booking.access
      })),
      refreshedAt: page.refreshedAt,
      timeZone: page.timeZone,
      courts: page.courts,
      clubName: page.clubName,
      kept: true
    };
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    headers.set("x-courtside-cached-at", String(Date.now()));
    headers.set("x-courtside-cache-generation", String(state.generation));
    return new Response(JSON.stringify(offlinePage), {
      status: response.status, statusText: response.statusText, headers
    });
  },
  cacheDidUpdate: async ({ cacheName, request, state }) => {
    const control = await caches.open("courtside-personal-bookings-control");
    const marker = await control.match(new URL("/.courtside/personal-bookings-generation", self.location.origin).href);
    const generation = marker ? await marker.text() : "initial";
    if (state.generation === generation) return;
    await (await caches.open(cacheName)).delete(request);
  }
}];

export default defineConfig({
  define: {
    __COURTSIDE_APP_VERSION__: JSON.stringify(packageJson.version)
  },
  build: {
    minify: "oxc",
    sourcemap: false
  },
  plugins: [
    react(),
    tailwindcss(),
    administrationChunks(),
    VitePWA({
      manifest: false,
      registerType: "prompt",
      workbox: {
        globIgnores: ["**/node_modules/**/*", "assets/admin/**"],
        navigateFallback: "/index.html",
        runtimeCaching: [
          {
            // The page asks for the kept copy once it knows the connection carries nothing.
            urlPattern: ({ request, url }) => request.method === "GET" && request.headers.has("X-Courtside-Kept-Copy")
              && ["/api/my/bookings", "/api/my/participations", "/api/my/door-codes"].includes(url.pathname),
            handler: "CacheOnly",
            options: {
              cacheName: "courtside-personal-bookings",
              plugins: personalBookingsPlugins
            }
          },
          {
            urlPattern: ({ request, url }) => request.method === "GET" && !url.searchParams.has("cursor")
              && ((url.pathname === "/api/my/bookings" && (url.searchParams.get("view") ?? "UPCOMING") === "UPCOMING")
                || url.pathname === "/api/my/participations" || url.pathname === "/api/my/door-codes"),
            handler: "NetworkFirst",
            options: {
              networkTimeoutSeconds: 5,
              cacheName: "courtside-personal-bookings",
              plugins: personalBookingsPlugins
            }
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith("/api/"),
            handler: "NetworkOnly"
          }
        ]
      }
    })
  ],
  server: {
    host: "127.0.0.1",
    proxy: {
      "/api": "http://localhost:8080",
      "/actuator": "http://localhost:8080",
      "/manifest.webmanifest": "http://localhost:8080"
    }
  },
  test: {
    execArgv: ["--no-experimental-webstorage"],
    environment: "jsdom",
    environmentOptions: { jsdom: { url: "http://localhost" } },
    maxWorkers: 2,
    testTimeout: 0,
    hookTimeout: 0,
    include: ["src/**/*.test.{ts,tsx}", "e2e/**/*.test.ts"],
    setupFiles: ["./src/test/setup.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov"],
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/test/**", "src/api/schema.d.ts"],
      thresholds: {
        statements: 89,
        branches: 85,
        functions: 86,
        lines: 92
      }
    }
  }
});
