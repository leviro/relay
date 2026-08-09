/**
 * `requestThroughAgent` exists because `fetch` ignores `agent`, which turned
 * every "proxied" request to WhatsApp's CDN into a direct one. The first test
 * here is the one that matters: it fails if the agent is not actually used,
 * which is exactly the bug that was invisible before.
 */

import http from "node:http";
import net from "node:net";
import { afterEach, describe, expect, test } from "@jest/globals";
import { contentType, requestThroughAgent } from "../src/lib/agentRequest.js";

/** Servers started by a test, torn down after it. */
const openServers = [];

afterEach(async () => {
  await Promise.all(
    openServers.splice(0).map(
      (server) =>
        new Promise((resolve) => {
          server.close(resolve);
        }),
    ),
  );
});

/**
 * @param {(req: http.IncomingMessage, res: http.ServerResponse) => void} handler
 * @returns {Promise<string>} the server's base URL
 */
function startServer(handler) {
  const server = http.createServer(handler);
  openServers.push(server);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () =>
      resolve(`http://127.0.0.1:${server.address().port}`),
    );
  });
}

/**
 * An agent that records every connection it is asked to open. A real proxy
 * agent is one of these with a different destination; what is being asserted
 * is only that the request goes *through* it.
 */
function countingAgent() {
  const agent = new http.Agent({ keepAlive: false });
  agent.connections = 0;
  agent.createConnection = (options, callback) => {
    agent.connections += 1;
    return net.createConnection(options, callback);
  };
  return agent;
}

describe("requestThroughAgent", () => {
  test("routes the request through the supplied agent", async () => {
    const base = await startServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("through");
    });
    const agent = countingAgent();

    const response = await requestThroughAgent(base, { agent });

    expect(response.statusCode).toBe(200);
    expect(response.body.toString()).toBe("through");
    // The assertion the old `fetch` call would have failed.
    expect(agent.connections).toBe(1);
  });

  test("returns the status, headers and body", async () => {
    const base = await startServer((_req, res) => {
      res.writeHead(404, { "Content-Type": "image/jpeg; charset=binary" });
      res.end("nope");
    });

    const response = await requestThroughAgent(base);

    expect(response.statusCode).toBe(404);
    expect(contentType(response)).toBe("image/jpeg");
  });

  test("follows redirects, and reports the URL that answered", async () => {
    let base;
    base = await startServer((req, res) => {
      if (req.url === "/start") {
        res.writeHead(302, { Location: `${base}/final` });
        res.end();
        return;
      }
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end("payload");
    });

    const response = await requestThroughAgent(`${base}/start`, {
      agent: countingAgent(),
    });

    expect(response.body.toString()).toBe("payload");
    expect(response.url).toBe(`${base}/final`);
  });

  test("stops following after the cap, returning the redirect itself", async () => {
    let base;
    base = await startServer((_req, res) => {
      res.writeHead(302, { Location: `${base}/again` });
      res.end();
    });

    const response = await requestThroughAgent(base, { maxRedirects: 2 });

    expect(response.statusCode).toBe(302);
  });

  test("refuses to follow a redirect to a non-http scheme", async () => {
    const base = await startServer((_req, res) => {
      res.writeHead(302, { Location: "file:///etc/passwd" });
      res.end();
    });

    await expect(requestThroughAgent(base)).rejects.toThrow(
      /Refusing to follow/,
    );
  });

  test("does not follow a redirect for a POST", async () => {
    const base = await startServer((_req, res) => {
      res.writeHead(307, { Location: "http://127.0.0.1:1/elsewhere" });
      res.end();
    });

    const response = await requestThroughAgent(base, {
      method: "POST",
      body: "payload",
    });

    expect(response.statusCode).toBe(307);
  });

  test("sends the request body", async () => {
    let received = "";
    const base = await startServer((req, res) => {
      req.on("data", (chunk) => {
        received += chunk;
      });
      req.on("end", () => {
        res.writeHead(200);
        res.end("ok");
      });
    });

    await requestThroughAgent(base, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: Buffer.from("upload me"),
    });

    expect(received).toBe("upload me");
  });

  test("aborts a body that exceeds the ceiling, rather than buffering it", async () => {
    const base = await startServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "image/jpeg" });
      // Deliberately no content-length: the ceiling has to hold while
      // streaming, since a sender can lie about or omit the declared size.
      res.write(Buffer.alloc(64 * 1024));
      res.write(Buffer.alloc(64 * 1024));
      res.end();
    });

    await expect(
      requestThroughAgent(base, { maxBytes: 16 * 1024 }),
    ).rejects.toMatchObject({ code: "response_too_large" });
  });

  test("gives up at the deadline", async () => {
    const base = await startServer(() => {
      // Never answers.
    });

    await expect(requestThroughAgent(base, { timeoutMs: 150 })).rejects.toThrow(
      /Timed out/,
    );
  });
});
