This is a Blood package (`package.blood` + `.blood` files).
Run `blood guide` for syntax/laws, `blood guide std` for typed stdlib signatures, and `blood guide list` for all topics.
Run `blood check` and `blood test` after edits (both auto-sync disk).

## Layout

- `src/`: the package. `main.blood`, `cli.blood` and `config.blood`, then `server/`, `codex/`, `auth/`, `video/` and `json/`. Blood tests sit beside their source as `*_tests.blood`.
- `tests/`: Node tests. `unit/` reports the Blood tests, `e2e/` builds the program and starts it, `repo/` checks the repo, `helpers/` is shared code.
- `scripts/smoke.mjs`: check of a running server.
- `docs/`: [API](docs/api.md), [configuration](docs/configuration.md), [architecture](docs/architecture.md).

## Commands

- `make check`, `make lint`, `make test`, or `make ci` for all three in order. On a fresh clone run `make check` before `make lint`.
- `make build` compiles `bin/codex-video-api`. Its commands: `serve`, `login`, `status`, `help`.
- More in [CONTRIBUTING.md](CONTRIBUTING.md).
