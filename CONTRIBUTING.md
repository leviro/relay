# Contributing to Leviro Relay

## Project status

Leviro Relay is **deprecated and no longer under active development**.
Community contributions are welcome on a best-effort basis. Forks are
permitted under the MIT License, and pull requests may be reviewed when
maintainers or community members have time. The owner is not obligated to
maintain the project or to accept any contribution.

## How to contribute

1. Fork the repository and create a focused branch from `main`.
2. Keep the change small and on one topic. Do not bundle unrelated
   refactoring, dependency upgrades, or feature work into a sunset fix.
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
