# Architecture

One [Blood](../package.blood) package, `codex_video_api`, with its sources under `src/`.

## Request path

For `POST /v1/responses`:

1. `server/serve.blood` accepts the connection and `server/router.blood` picks the route.
2. `server/responses.blood` checks the API key.
3. `video/` finds the video blocks, writes each video to its own temp folder, runs `ffprobe` and `ffmpeg`, and puts the frames where the video was.
4. `codex/body.blood` removes the output caps and sets `"stream": true`.
5. `auth/refresh.blood` loads the saved login and refreshes it when it is close to expiry.
6. `codex/request.blood` builds the call to `/backend-api/codex/responses`, and `server/responses.blood` sends it.
7. For a reply with status 200 to a client that did not ask for a stream, `codex/sse.blood` takes the `response` member of the first event that holds the exact text `"type":"response.completed"` out of the SSE text. When no such event is found or its `response` member cannot be read, the SSE text is passed on as it is.
8. The reply is written back in one piece.

## Module map

Paths are relative to `src/`. Each `*_tests.blood` file sits beside the code it tests.

| File | Job |
| --- | --- |
| `main.blood` | Entry point and command dispatch |
| `cli.blood` | Command parsing, usage text, status text |
| `config.blood` | Environment variables, listen address, data folder, API key file |
| `server/serve.blood` | Listener and event loop |
| `server/router.blood` | Routes |
| `server/responses.blood` | `POST /v1/responses` |
| `server/client_auth.blood` | API key check |
| `server/health.blood` | `GET /health` |
| `server/reply.blood` | HTTP replies and error bodies |
| `codex/request.blood` | Headers and the request to Codex |
| `codex/body.blood` | Body edits |
| `codex/sse.blood` | `response` member of the first `response.completed` event |
| `codex/models.blood` | Model list and Codex client name |
| `auth/login.blood` | The `login` command |
| `auth/pkce.blood` | PKCE values and `state` |
| `auth/redirect.blood` | Redirect listener, pasted URL, `state` check |
| `auth/token_client.blood` | Code exchange and refresh calls |
| `auth/tokens.blood` | Token file |
| `auth/refresh.blood` | Refresh before use |
| `auth/jwt.blood` | Claims of the access token |
| `video/expand.blood` | All videos of one request, temp folders |
| `video/spans.blood` | Finds video blocks |
| `video/ffmpeg.blood` | `ffprobe` and `ffmpeg` calls |
| `video/frames.blood` | Frame rate, frame blocks and labels |
| `json/members.blood` | Edits of top-level JSON members |
