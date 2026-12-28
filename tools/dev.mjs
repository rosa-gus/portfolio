import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "vite";

const host = "127.0.0.1";
const frontendPort = 5173;
const backendPort = 8081;
const reloadPort = 7331;
const origin = `http://${host}:${frontendPort}`;
const backendAddress = `${host}:${backendPort}`;
const isolated = process.platform !== "win32";
const publicAssets = `${resolve("web/assets").replaceAll("\\", "/")}/`;

const vite = await createServer({
  appType: "custom",
  optimizeDeps: { entries: ["web/scripts/main.ts"] },
  plugins: [{
    name: "portfolio-public-assets-reload",
    hotUpdate({ file, modules }) {
      if (this.environment.name !== "client" || modules.length > 0) return;
      if (!file.startsWith(publicAssets) || file.startsWith(`${publicAssets}projects/`)) return;
      this.environment.hot.send({ type: "full-reload" });
    },
  }],
  server: {
    host,
    port: frontendPort,
    strictPort: true,
    fs: { allow: [resolve("web"), resolve("node_modules")] },
    proxy: {
      "^/(?:\\?|$|case(?:/|$)|article(?:/|$)|_templ/reload/)": `http://${host}:${reloadPort}`,
      "^/(?!@|web/|node_modules/)": {
        target: `http://${host}:${reloadPort}`,
        bypass(request) {
          if (!request.headers.accept?.includes("text/html")) return request.url;
        },
      },
    },
  },
});

const templateCache = mkdtempSync(join(tmpdir(), "portfolio-templ-"));
process.once("exit", () => rmSync(templateCache, { recursive: true, force: true }));

try {
  await vite.listen();
} catch (error) {
  await vite.close();
  throw error;
}

const templ = spawn("npm", [
  "run", "--silent", "generate", "--", "--watch",
  "--proxy", `http://${backendAddress}`,
  "--proxybind", host,
  "--proxyport", String(reloadPort),
  "--open-browser=false",
  "--log-level", "warn",
  "--watch-pattern", String.raw`\.(go|templ)$|/go\.(mod|sum)$|/internal/portfolio/data/.*\.(json|md)$|/web/assets/projects/|/web/assets/cerejeira@card\.png$|/tools/(image_dimensions|contact_card)\.py$`,
  "--ignore-pattern", String.raw`/(\.git|node_modules|bin|public|web/dist)(/|$)|_templ\.go$|/image-dimensions\.json$`,
  "--cmd", "npm run --silent dev:server",
], {
  detached: isolated,
  env: {
    ...process.env,
    SITE_ADDR: backendAddress,
    SITE_ORIGIN: origin,
    TEMPL_DEV_MODE_ROOT: templateCache,
  },
  stdio: "inherit",
});

let stopping = false;

function stopTempl() {
  if (templ.pid === undefined || templ.exitCode !== null || templ.signalCode !== null) return;
  try {
    process.kill(isolated ? -templ.pid : templ.pid, "SIGTERM");
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
}

async function shutdown() {
  stopping = true;
  stopTempl();
  await vite.close();
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
process.prependOnceListener("exit", stopTempl);
templ.once("error", (error) => {
  console.error(error);
  process.exitCode = 1;
  void shutdown();
});
templ.once("exit", (code) => {
  if (stopping) return;
  process.exitCode = code || 1;
  void shutdown();
});

vite.printUrls();
