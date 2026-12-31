# Contributing

## Setup

You need:

- Blood toolchain 0.0.28
- `ffmpeg` and `ffprobe`
- On Linux, `clang` and `lld`
- Node (CI uses 24) and `make`

On a fresh clone, run `make check` before `make lint`. `check` fetches the dependencies and `lint` does not.

## Make targets

| Target | What it does |
| --- | --- |
| `make help` | Lists the targets (default). |
| `make check` | Type-checks the package. |
| `make test` | Runs the Blood tests, then the Node tests. |
| `make lint` | Lints the package. |
| `make build` | Writes `bin/codex-video-api`. |
| `make serve` | Starts the server. |
| `make smoke` | Checks a running server. |
| `make ci` | Runs `check`, `lint` and `test` in that order. |

To use other programs, pass `BLOOD` or `NODE`: `make test BLOOD=/path/to/blood`.

## Tests

| Kind | Where |
| --- | --- |
| Blood tests | Beside their source, as `*_tests.blood` |
| Node wrappers that report the Blood tests | `tests/unit` |
| Black-box tests that start `./run.sh` | `tests/e2e` |
| Checks of the repo itself (layout, lint, make, CI, docs) | `tests/repo` |
| Shared test code | `tests/helpers` |

Run one Node test file with `node --test tests/repo/docs.test.mjs`.

## Smoke check

`make smoke` runs `scripts/smoke.mjs` against a running server. It checks routes and key handling without a model call.

| Variable | Default | Purpose |
| --- | --- | --- |
| `CODEX_VIDEO_URL` | `http://127.0.0.1:54650` | The server to check. |
| `CODEX_VIDEO_KEY` | the contents of `data/api/api_key` | The key the script sends. It does not set the server's key. |
| `VIDEO` | `clips/sample.mp4` in the repo | A clip to send as well. |

When the clip exists, the script sends it to the model. That needs a login and spends one turn.

Set `CODEX_VIDEO_URL` if the server uses another port or address, and `CODEX_VIDEO_KEY` if it uses another data folder.
