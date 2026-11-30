import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The Compose file is the deployment's network boundary: which ports the host
 * publishes, and which services stay reachable only on the private Compose
 * network. These tests read the file as text — there is no YAML parser in the
 * dependency tree worth adding for a handful of lines — and pin the shape
 * that keeps MongoDB and Redis (which run without authentication here)
 * unreachable from outside the Compose network.
 */

const composePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../compose.yaml",
);
const compose = fs.readFileSync(composePath, "utf8");

/** The indented block of one top-level service, up to the next service. */
function serviceBlock(name) {
  const start = compose.indexOf(`\n  ${name}:`);
  if (start === -1)
    throw new Error(`service ${name} not found in compose.yaml`);
  const rest = compose.slice(start + 1);
  const next = rest.search(/\n {2}[a-z]+:/);
  return next === -1 ? rest : rest.slice(0, next);
}

describe("compose.yaml network boundary", () => {
  test("the API port is published on APP_BIND_ADDRESS (loopback by default)", () => {
    expect(compose).toContain(
      `"\${APP_BIND_ADDRESS:-127.0.0.1}:\${APP_PORT:-3000}:3000"`,
    );
    // Unpinned, and the old loopback-literal form: either would silently
    // change which host address the API is reachable on.
    expect(compose).not.toMatch(/- "\$\{APP_PORT:-3000\}:3000"/);
    expect(compose).not.toContain(`"127.0.0.1:\${APP_PORT:-3000}:3000"`);
  });

  test("the API is the only service that publishes a port", () => {
    expect(compose.match(/^\s+ports:/gm)).toHaveLength(1);
    expect(serviceBlock("api")).toMatch(/^\s+ports:/m);
  });

  test("MongoDB and Redis publish no ports", () => {
    // A `ports:` mapping line, not the word in a comment: the comment above
    // the mongodb service names the directive it forbids.
    expect(serviceBlock("mongodb")).not.toMatch(/^\s+ports:/m);
    expect(serviceBlock("redis")).not.toMatch(/^\s+ports:/m);
  });

  test("the container binds all interfaces so the published port can reach it", () => {
    // Docker forwards a published port to the container's own address, so a
    // loopback bind inside the container would make the API unreachable
    // through the mapping above. Host exposure stays loopback-only by
    // default because the mapping itself is pinned to APP_BIND_ADDRESS.
    expect(compose).toMatch(/HOST: 0\.0\.0\.0/);
    // APP_BIND_ADDRESS is the bind address that actually takes effect, so
    // it must be set alongside HOST — setting HOST alone would no longer
    // be enough to reach the container.
    expect(compose).toMatch(/APP_BIND_ADDRESS: 0\.0\.0\.0/);
  });
});
