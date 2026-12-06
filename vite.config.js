import { createRequire } from "node:module";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const require = createRequire(import.meta.url);

/**
 * In production there is only one port: Express serves the built SPA out of
 * `public/app`, so the browser talks to the API's own origin and nothing has
 * to be proxied.
 *
 * `vite dev` is the exception — it serves the SPA itself on a second port, and
 * without a proxy every `/api` call would leave that origin and be blocked by
 * CORS. So both ports are read from the same `.env` the server uses (`envDir`
 * is the repo root, not `client/`, because that is where the file lives).
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const apiPort = Number(env.PORT) || 3000;
  const clientPort = Number(env.CLIENT_DEV_PORT) || 5173;
  const apiOrigin = `http://${env.HOST || "localhost"}:${apiPort}`;

  return {
    root: "client",
    base: "/app/",
    envDir: process.cwd(),
    plugins: [react()],
    define: {
      "import.meta.env.RELAY_BUILD_INFO": JSON.stringify({
        version:
          process.env.RELAY_BUILD_VERSION || require("./package.json").version,
        baileys: require("baileys/package.json").version,
        express: require("express/package.json").version,
      }),
    },
    server: {
      port: clientPort,
      proxy: {
        "/api": { target: apiOrigin, changeOrigin: true },
        // Socket.IO starts as HTTP and upgrades; without `ws` the handshake
        // proxies and the upgrade does not, which reads as "realtime silently
        // stopped working" rather than as a proxy problem.
        "/socket.io": { target: apiOrigin, changeOrigin: true, ws: true },
        "/docs": { target: apiOrigin, changeOrigin: true },
      },
    },
    build: {
      outDir: "../public/app",
      emptyOutDir: true,
    },
  };
});
