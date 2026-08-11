/**
 * JSX for Jest only.
 *
 * Vite compiles the client for the browser and needs none of this; Jest cannot
 * parse JSX at all without a transform, which is why the `client` project is
 * the only one that uses it. Deliberately narrow: the automatic runtime so no
 * file needs a React import it does not otherwise have, and *no* module
 * transform, because the suite runs as real ESM under
 * `--experimental-vm-modules`. Turning ESM into CommonJS here would break
 * `jest.unstable_mockModule`, which every existing test relies on.
 */
module.exports = {
  presets: [["@babel/preset-react", { runtime: "automatic" }]],
};
