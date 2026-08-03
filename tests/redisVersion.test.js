import {
  compareVersions,
  redisCompatibility,
  redisVersionFromInfo,
} from "../src/lib/redisVersion.js";

describe("Redis version compatibility", () => {
  test("extracts the server version from INFO output", () => {
    expect(
      redisVersionFromInfo(
        "# Server\r\nredis_version:6.0.16\r\nredis_mode:standalone\r\n",
      ),
    ).toBe("6.0.16");
    expect(redisVersionFromInfo("# Server\r\n")).toBeNull();
  });

  test("compares semantic numeric version components", () => {
    expect(compareVersions("6.0.16", "6.2.0")).toBeLessThan(0);
    expect(compareVersions("6.2.0", "6.2.0")).toBe(0);
    expect(compareVersions("6", "6.0.0")).toBe(0);
    expect(compareVersions("7.0.1", "6.2.0")).toBeGreaterThan(0);
  });

  test("classifies BullMQ compatibility boundaries", () => {
    expect(redisCompatibility("4.9.9", "5.0.0", "6.2.0")).toBe("unsupported");
    expect(redisCompatibility("6.0.16", "5.0.0", "6.2.0")).toBe(
      "upgrade-recommended",
    );
    expect(redisCompatibility("6.2.0", "5.0.0", "6.2.0")).toBe("supported");
  });
});
