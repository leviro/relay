/**
 * Three kinds of test, three environments, one runner.
 *
 * They are separated as Jest *projects* rather than by naming convention
 * because they genuinely need different environments and different setup, and
 * a single flat config forced the lowest common denominator: `testEnvironment:
 * "node"`, which no React component can render in, and no transform, which no
 * JSX file can be parsed by. That is why this repository had 763 backend tests
 * and not one component test.
 *
 *  - **unit** — the bulk of it. Node environment, no transform (the source is
 *    already ESM), external boundaries mocked. Fast enough to run on every
 *    save.
 *  - **integration** — a real MongoDB (`mongodb-memory-server`) and a real
 *    Redis, started per worker. Slower, and the only place a query, an index or
 *    a BullMQ job is exercised against the real thing rather than a stand-in
 *    that agrees with whatever the code does.
 *  - **client** — jsdom plus Testing Library, for the React pages.
 *
 * `--experimental-vm-modules` is what makes ESM work at all here; it is in the
 * npm scripts rather than here because Jest cannot set its own Node flags.
 */

/** Everything that is a test double, a fixture or the runner itself. */
const NOT_PRODUCTION_CODE = [
  "!**/node_modules/**",
  "!src/index.js",
  "!src/worker.js",
];

export default {
  // Reported together, so `npm test -- --coverage` covers all three layers.
  collectCoverageFrom: [
    "src/**/*.js",
    "client/src/**/*.{js,jsx}",
    "!client/src/main.jsx",
    "!client/src/locales/**",
    ...NOT_PRODUCTION_CODE,
  ],
  coverageDirectory: "coverage",
  coverageReporters: ["text-summary", "lcov", "json-summary"],

  /**
   * A floor, not a target.
   *
   * Set just under what the suite actually achieves today, so it catches a
   * real drop rather than failing on noise, and raised deliberately as coverage
   * grows — which is the only way a threshold stays meaningful. Picking a
   * round aspirational number instead would either fail the build on day one or
   * (worse) be quietly lowered the first time it did.
   *
   * The global figures exclude files that have a threshold of their own below,
   * so they read a little under the summary `npm run test:coverage` prints.
   */
  coverageThreshold: {
    global: {
      statements: 33,
      branches: 27,
      functions: 25,
      lines: 34,
    },
    // The modules an operator's messages and credentials pass through. These
    // are held far higher than the repository average on purpose.
    "./src/lib/redactSecrets.js": { statements: 95, branches: 90, lines: 95 },
    "./src/lib/fileSignature.js": { statements: 90, branches: 85, lines: 90 },
    // Every webhook this app sends is signed here and addressed through a
    // pinned IP. Both halves fail silently when they break — a delivery with
    // no signature is accepted by a receiver that does not check, and an
    // unpinned request reaches whatever DNS says a millisecond later.
    "./src/services/webhooks.js": { statements: 85, branches: 80, lines: 85 },
    "./src/lib/agentRequest.js": { statements: 90, branches: 85, lines: 90 },
    // The one credential in this app that travels inside a URL, and the one
    // provider with a multi-step protocol whose steps fail quietly.
    "./src/services/storage/googleDrive.js": {
      statements: 90,
      branches: 75,
      lines: 90,
    },
    "./src/services/sessionVersion.js": {
      statements: 90,
      branches: 80,
      lines: 90,
    },
    "./src/services/compose/": { statements: 90, branches: 85, lines: 90 },
  },

  projects: [
    {
      displayName: "unit",
      testEnvironment: "node",
      transform: {},
      moduleFileExtensions: ["js", "mjs"],
      testMatch: ["<rootDir>/tests/**/*.test.js"],
      testPathIgnorePatterns: ["<rootDir>/tests/integration/"],
      setupFilesAfterEnv: ["<rootDir>/tests/setup.js"],
    },
    {
      displayName: "integration",
      testEnvironment: "node",
      transform: {},
      moduleFileExtensions: ["js", "mjs"],
      testMatch: ["<rootDir>/tests/integration/**/*.test.js"],
      setupFilesAfterEnv: ["<rootDir>/tests/integration/setup.js"],
      // A real database and a real Redis are slower than a stand-in, and a
      // mongod that has to be downloaded on a cold CI runner is slower still.
      testTimeout: 60_000,
      // One database per worker; running them in parallel would have suites
      // dropping collections underneath each other.
      maxWorkers: 1,
    },
    {
      displayName: "client",
      testEnvironment: "jsdom",
      testEnvironmentOptions: { customExportConditions: [""] },
      transform: {
        "^.+\\.[jt]sx?$": ["babel-jest", { configFile: "./babel.config.cjs" }],
      },
      moduleFileExtensions: ["js", "jsx", "mjs"],
      // `"type": "module"` makes Jest treat `.js` as ESM already; `.jsx` it
      // does not know about, and without this every component file is parsed
      // as CommonJS and fails on its first `import`.
      extensionsToTreatAsEsm: [".jsx"],
      testMatch: ["<rootDir>/client/tests/**/*.test.jsx"],
      setupFilesAfterEnv: ["<rootDir>/client/tests/setup.jsx"],
      moduleNameMapper: {
        // Vite resolves these; Jest has to be told.
        "\\.(css|less|scss)$": "<rootDir>/client/tests/styleStub.cjs",
      },
    },
  ],
};
