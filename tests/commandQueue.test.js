import { jest } from "@jest/globals";

const queues = new Map();

jest.unstable_mockModule("bullmq", () => ({
  Queue: class {
    constructor(name, options) {
      this.name = name;
      this.options = options;
      this.add = jest
        .fn()
        .mockImplementation((jobName, data, options) =>
          Promise.resolve({ id: options.jobId, name: jobName, data }),
        );
      this.close = jest.fn().mockResolvedValue(undefined);
      queues.set(name, this);
    }

    on() {}
  },
  QueueEvents: class {
    on() {}
    waitUntilReady() {
      return Promise.resolve();
    }
    close() {
      return Promise.resolve();
    }
  },
}));

jest.unstable_mockModule("uuid", () => ({ v4: () => "job-id" }));
jest.unstable_mockModule("../src/config/redis.js", () => ({
  bullMqConnectionOptions: () => ({
    connection: {},
    skipVersionCheck: true,
  }),
}));
jest.unstable_mockModule("../src/lib/commandAuth.js", () => ({
  createSignedCommand: (command, _timestamp, data) => ({ command, data }),
}));
jest.unstable_mockModule("../src/lib/logger.js", () => ({
  createLogger: () => ({ error: jest.fn() }),
}));

const { addWorkerCommand, closeCommandQueue } = await import(
  "../src/queues/commandQueue.js"
);
const { COMMANDS } = await import("../src/events/channels.js");

describe("durable command queue routing", () => {
  afterAll(async () => {
    await closeCommandQueue();
  });

  test("keeps long contact validation off the session control queue", async () => {
    await addWorkerCommand(COMMANDS.VALIDATE_CONTACTS, {
      contactIds: ["contact-id"],
    });
    await addWorkerCommand(COMMANDS.LOGOUT);

    expect(queues.get("worker-contact-validation").add).toHaveBeenCalledWith(
      COMMANDS.VALIDATE_CONTACTS,
      expect.any(Object),
      expect.any(Object),
    );
    expect(queues.get("worker-commands").add).toHaveBeenCalledWith(
      COMMANDS.LOGOUT,
      expect.any(Object),
      expect.any(Object),
    );
    expect(queues.get("worker-contact-validation").options).toMatchObject({
      skipVersionCheck: true,
    });
    expect(queues.get("worker-commands").options).toMatchObject({
      skipVersionCheck: true,
    });
  });
});
