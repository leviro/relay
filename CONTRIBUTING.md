# Contributing to Leviro Relay

## Project status

**Community-driven · PRs Welcome · MIT Licensed**

Leviro has ended active commercial development. Support comes from the
community. Bug fixes, documentation improvements, and focused feature pull
requests are welcome. Reviews happen as time allows, with no guaranteed
maintenance or committed roadmap. Forks are welcome under the MIT License.

## Issues and support

- Open a bug report for a reproducible behavior in Relay. Include the version,
  how you installed it, and the steps you followed.
- Use a feature proposal to discuss an idea. Implementation is up to volunteers
  who choose to submit a pull request.
- For installation and troubleshooting, start with the [documentation site](https://relay.leviro.net).
  Individual setup help and response times are outside the project's scope.
- Report security vulnerabilities privately using [SECURITY.md](SECURITY.md).

## How to contribute

1. Fork the repository and create a focused branch from `main`.
2. Keep the change small and on one topic. Do not bundle unrelated
   refactoring, dependency upgrades, or feature work into the same pull request.
3. Follow the existing code style and architecture. The two-process
   split (API server and worker, sharing state only through MongoDB and
   Redis) and the guidance in `AGENTS.md` still apply.
4. Include appropriate tests for behaviour you change, and run the
   relevant checks before opening a pull request:
   `npm run lint`, the affected test suites, and `npm run build` where
   applicable. Do not weaken tests or lower coverage requirements to
   make CI pass.
5. Update documentation when your change affects setup, configuration,
   or user-visible behaviour.
6. In your pull request, describe what changed, why, and how you tested
   it.

## What not to do

- Do not include credentials, real session data, personal contacts, or
  real account identifiers in issues, pull requests, or test fixtures.
- Do not report security vulnerabilities in a public issue — see
  `SECURITY.md` for private reporting.
- Do not claim affiliation with Meta, WhatsApp, or Telegram, and do not
  present unofficial WhatsApp connectivity as officially supported.

## License

By contributing, you agree that your contributions will be licensed
under the same MIT License as the project. Preserve applicable
third-party copyrights and notices.
