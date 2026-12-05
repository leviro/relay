import http from "node:http";
import { jest } from "@jest/globals";
import { pinnedLookup, requestThroughAgent } from "../src/lib/agentRequest.js";
import { resolvePublicDestination } from "../src/lib/ssrfGuard.js";

/**
 * Closing the DNS-rebinding window.
 *
 * The guard resolved the destination and refused private answers, and then
 * `fetch` resolved the same hostname again, on its own, to open the socket.
 * Whoever controls a hostname's DNS can answer differently the second time, so
 * the check and the connection were about two different addresses.
 *
 * The fix is that the guard now hands back the addresses it approved and the
 * request dials one of *those*. What has to stay true — and is what these
 * tests pin — is that the hostname still travels in `Host` (and so in SNI), or
 * every virtual host and every certificate would break.
 */

describe("pinnedLookup", () => {
  const approved = [
    { address: "93.184.216.34", family: 4 },
    { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
  ];

  /** Run a lookup asynchronously and capture its callback arguments. */
  const runLookup = (entries, hostname, options) =>
    new Promise((resolve) => {
      let synchronous = true;
      pinnedLookup(entries)(hostname, options, (...args) => {
        resolve({ args, synchronous });
      });
      synchronous = false;
    });

  test("answers asynchronously with an approved address instead of resolving", async () => {
    const { args, synchronous } = await runLookup(approved, "example.com", {});
    expect(synchronous).toBe(false);
    expect(args).toEqual([null, "93.184.216.34", 4]);
  });

  test("honours the family the socket has already committed to", async () => {
    const { args, synchronous } = await runLookup(approved, "example.com", {
      family: 6,
    });
    expect(synchronous).toBe(false);
    expect(args).toEqual([null, "2606:2800:220:1:248:1893:25c8:1946", 6]);
  });

  test("answers the list form when Node asks for all of them", async () => {
    const { args, synchronous } = await runLookup(approved, "example.com", {
      all: true,
    });
    expect(synchronous).toBe(false);
    expect(args).toEqual([null, approved]);
  });

  test("fails asynchronously rather than falling back to a real resolution", async () => {
    // Falling through to DNS here is the whole bug: it would connect to
    // whatever the name says *now*, which nobody checked.
    const { args, synchronous } = await runLookup(
      [{ address: "93.184.216.34", family: 4 }],
      "example.com",
      { family: 6 },
    );
    expect(synchronous).toBe(false);
    expect(args[0]).toBeInstanceOf(Error);
    expect(args[1]).toBeUndefined();
  });
});

describe("a pinned request", () => {
  /** @type {import("node:http").Server} */
  let server;
  let received;
  let port;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      received = { host: req.headers.host, url: req.url, method: req.method };
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("ok");
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = server.address().port;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  test("connects to the pinned address while the name travels in Host", async () => {
    const response = await requestThroughAgent(
      `http://pinned.example.invalid:${port}/hook`,
      {
        method: "POST",
        body: "{}",
        headers: { "Content-Type": "application/json", "Content-Length": "2" },
        lookup: pinnedLookup([{ address: "127.0.0.1", family: 4 }]),
        timeoutMs: 5000,
      },
    );

    expect(response.statusCode).toBe(200);
    expect(received.method).toBe("POST");
    expect(received.url).toBe("/hook");
    // Not rewritten to the IP: a virtual host and a TLS certificate both need
    // the name, which is why pinning happens at the socket and not in the URL.
    expect(received.host).toBe(`pinned.example.invalid:${port}`);
  });

  test("the pin decides where the socket goes, not the hostname", async () => {
    // Same URL, same listening port, an address from TEST-NET-1 that routes
    // nowhere. If the request still reached the server, the pin was being
    // ignored and the name resolved independently — which is the bug.
    //
    // This also covers the subtler form: Node pools sockets by host:port, the
    // *name* rather than the address, and a reused keep-alive socket never
    // calls `lookup` at all. Before `singleRequest` opted pinned requests out
    // of the pool, this request was answered over the socket the test above
    // had left open.
    const lookup = jest.fn(pinnedLookup([{ address: "192.0.2.1", family: 4 }]));

    await expect(
      requestThroughAgent(`http://pinned.example.invalid:${port}/hook`, {
        method: "POST",
        body: "{}",
        lookup,
        timeoutMs: 1500,
      }),
    ).rejects.toThrow();
    expect(lookup).toHaveBeenCalled();
  }, 10_000);
});

describe("what the guard approves", () => {
  test("a public literal is returned as its own address", async () => {
    await expect(
      resolvePublicDestination("https://93.184.216.34/hook"),
    ).resolves.toMatchObject({
      hostname: "93.184.216.34",
      addresses: [{ address: "93.184.216.34", family: 4 }],
    });
  });

  test("a private literal is still refused", async () => {
    await expect(
      resolvePublicDestination("http://169.254.169.254/latest/meta-data/"),
    ).rejects.toThrow(/private address/);
  });

  test("a name that will not resolve is refused, not assumed public", async () => {
    await expect(
      resolvePublicDestination("https://nothing.example.invalid/hook"),
    ).rejects.toThrow(/resolve/);
  });
});
