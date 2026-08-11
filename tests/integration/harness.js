import { spawn } from "node:child_process";
import net from "node:net";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

/**
 * A real MongoDB and a real Redis, for the duration of one test file.
 *
 * Started per suite rather than once for the whole run, because Jest workers
 * do not share a process and a global fixture would need a lock file and a
 * cleanup path for every way a run can be killed. Starting `mongod` costs
 * about a second; that is cheaper than the class of bug this catches.
 *
 * Both listen on an ephemeral port chosen by the kernel, so a run can never
 * collide with a developer's own MongoDB or Redis — or with a second Jest
 * worker.
 */

/** @returns {Promise<number>} a port nothing is listening on */
async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/**
 * Start a private `redis-server`.
 *
 * `--save ""` and `--appendonly no` keep it entirely in memory: a test run
 * should not leave an `.rdb` behind, and should not be slowed down by fsyncs
 * for data nobody will read again.
 *
 * @returns {Promise<{port: number, stop: () => Promise<void>}>}
 */
export async function startRedis() {
  const port = await freePort();
  const child = spawn(
    "redis-server",
    [
      "--port",
      String(port),
      "--save",
      "",
      "--appendonly",
      "no",
      "--bind",
      "127.0.0.1",
      "--daemonize",
      "no",
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );

  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("redis-server did not start in time")),
      15_000,
    );
    child.stdout.on("data", (chunk) => {
      if (String(chunk).includes("Ready to accept connections")) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`redis-server exited with ${code}`));
    });
  });

  return {
    port,
    async stop() {
      child.kill("SIGTERM");
      await new Promise((resolve) => child.on("exit", resolve));
    },
  };
}

/**
 * Start a private MongoDB and connect Mongoose to it.
 *
 * @returns {Promise<{uri: string, stop: () => Promise<void>}>}
 */
export async function startMongo() {
  const server = await MongoMemoryServer.create();
  const uri = server.getUri("wa-scheduler-test");
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });

  return {
    uri,
    async stop() {
      await mongoose.disconnect();
      await server.stop();
    },
  };
}

/**
 * Empty every collection between tests.
 *
 * Dropping the *database* would also drop the indexes Mongoose built on
 * connect, and half of what these tests exist to check is that those indexes
 * behave — a unique constraint that silently stopped being enforced would then
 * look like a passing test.
 */
export async function clearCollections() {
  const { collections } = mongoose.connection;
  await Promise.all(
    Object.values(collections).map((collection) => collection.deleteMany({})),
  );
}

/**
 * Make sure every index declared on a model actually exists.
 *
 * Mongoose builds indexes in the background and does not wait, so a test that
 * asserts a unique constraint can otherwise race the index that enforces it
 * and fail intermittently — the worst kind of test.
 *
 * @param {...import("mongoose").Model} models
 */
export async function ensureIndexes(...models) {
  await Promise.all(models.map((model) => model.createIndexes()));
}

export default { startMongo, startRedis, clearCollections, ensureIndexes };
