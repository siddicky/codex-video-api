# Changelog

## Unreleased

### Changed

- The program is one compiled file, `bin/codex-video-api`, that `make build` writes. `run.sh` is gone: use `codex-video-api serve`, `login` or `status`. `make serve` builds and starts it.
- The key and the login are in `~/.codex-video-api`. Before, they were in `data/api` in the repo, which is no longer read. To keep them, move the folder: `mv data/api ~/.codex-video-api`.
- A relative `CODEX_VIDEO_DATA_DIR` is resolved from the folder you start the program in. Before, it was the repo folder.
- `login` refuses a redirect whose `state` is wrong or missing, also for a pasted URL.
- A failed login no longer prints the reply of the token service.
- A failed token refresh logs the HTTP status or a fixed text, not the reply of the token service or the transport error.
- In a reply from Codex that is not 200, content type included, the server's access token is replaced with `[redacted]`.
- `CODEX_VIDEO_HOST` accepts any IPv4 address or `localhost`. Before, every value other than `0.0.0.0` meant 127.0.0.1. Now an invalid value stops `serve` with status 1.
- An unknown command prints the usage text and exits with status 2. Before, it started the server.
- `login` and `status` do not need a valid listen address: only `serve` checks `CODEX_VIDEO_HOST`.
- `help` and an unknown command no longer create an API key.
- The server's Codex headers win over the same headers from a client.
- The `user-agent` sent to Codex follows `CODEX_VERSION`.
- `check.mjs` moved to `scripts/smoke.mjs`.
- The license is MIT. Before, the project was unlicensed.

### Added

- `help`, `--help` and `-h`.
- A `Makefile` and a CI workflow.
- Documentation under `docs/`, and a contributing guide.

### Fixed

- The temp folder of a video is also removed when the video cannot be expanded.
- A login that cannot be saved is reported as a failed login.

## 0.1.0

First version.

- `POST /v1/responses` answers questions about videos by sending frames to ChatGPT Codex.
- A successful reply is normally one JSON `response`, or SSE with `"stream": true`.
- `GET /v1/models` and `GET /health`.
- `serve`, `login` and `status` commands.
