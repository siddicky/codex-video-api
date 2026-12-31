# codex-video-api

Serves ChatGPT Codex **video understanding** as an API.

Send a video to `POST /v1/responses` with your ChatGPT OAuth token, and the model answers questions about what is in it. The proxy extracts frames with ffmpeg, sends them to the Codex backend the same way `codex exec --image` does, and returns the answer in OpenAI Responses API shape.

## What it does

1. Receives an OpenAI Responses API request containing a video as an `input_file` with a base64 data URL.
2. Decodes the video, measures it with `ffprobe`, and extracts PNG frames with `ffmpeg`.
3. Replaces the video with those frames, each tagged with its timestamp in the video.
4. Forwards the request to `chatgpt.com/backend-api/codex/responses` using your ChatGPT login.
5. Returns the reply as one JSON object, or as an SSE stream when the request sets `"stream": true`.

**Video understanding is frames, not the video file.** The model sees sampled still images. It does not hear audio, so anything carried only by sound, speech or music is lost.

| Setting | Value |
| --- | --- |
| Frame size | 300 px tall, width kept in proportion |
| Frame rate | 2 frames per second |
| Frame cap | 64 frames per video, so the rate drops for clips longer than 32 s |
| Request body cap | 128 MiB |
| Video formats | Any that your `ffmpeg` decodes |
| Temp files | Written to `/tmp/codex-video-*`, removed after the frames are read |

## Routes

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/v1/responses` | One model call. Videos in `input_file` blocks are expanded to frames. |
| `GET` | `/v1/models` | Lists `gpt-6.2-sol`, `gpt-6.3-astra` and `gpt-6-luna`. |
| `GET` | `/health` | `{"status":"ok","chatgpt":{"expires_in_s":...}}` |

Concurrent video requests are safe. Each one extracts its frames in its own temp directory.

There is no `/v1/chat/completions` and no `/v1/messages`.

## Requirements

- Blood toolchain 0.0.28 (`blood`)
- `ffmpeg` and `ffprobe` on the server's `PATH`
- A ChatGPT plan with Codex access. The login is the Codex CLI's own OAuth login. This was tested on a Pro plan.
- Node for `check.mjs` only

## Setup

```sh
./run.sh login     # prints a URL. Open it, sign in to ChatGPT, and the token is saved
./run.sh status    # shows when the token expires
./run.sh serve     # starts on 127.0.0.1:54650
```

The API key is created on first start and printed nowhere. Read it from `data/api/api_key`, or set `CODEX_VIDEO_KEY`.

Token files live in `data/api/` and hold your ChatGPT login. The folder is gitignored.

## Send a video

```sh
VIDEO_B64=$(base64 < clip.mp4 | tr -d '\n')
curl -s http://127.0.0.1:54650/v1/responses \
  -H "x-api-key: $(cat data/api/api_key)" \
  -H "content-type: application/json" \
  -d '{
    "model": "gpt-6.2-sol",
    "store": false,
    "input": [{
      "role": "user",
      "content": [
        {"type": "input_file", "filename": "clip.mp4",
         "file_data": "data:video/mp4;base64,'"${VIDEO_B64}"'"},
        {"type": "input_text", "text": "Describe what happens in this video."}
      ]
    }]
  }'
```

Without `"stream"`, the reply is one JSON `response` object and nothing arrives until the model finishes. With `"stream": true`, the reply is SSE.

```sh
# stream
curl -N http://127.0.0.1:54650/v1/responses -H "x-api-key: $(cat data/api/api_key)" \
  -H "content-type: application/json" \
  -d '{"model":"gpt-6.2-sol","store":false,"stream":true,
       "input":[{"role":"user","content":[{"type":"input_text","text":"hello"}]}]}'
```

`x-api-key` or `Authorization: Bearer` both work.

`input` must be a list of messages. A bare string, which the public Responses API accepts, is refused upstream with `Input must be a list`.

## What the proxy changes in your request

- Sets `"stream": true` on the upstream call, because the Codex backend only accepts streamed calls. For a non-streaming request it waits for the final `response.completed` event and returns the response object from it.
- Removes `max_output_tokens` and `max_completion_tokens`, because the backend rejects them. Output length is not capped.
- Does not add `store`. Send `"store": false` yourself, because upstream rejects calls without it.
- Does not convert `input`. It must be a list of messages, as above.
- Sends the headers Codex CLI 0.180.0 sends, so the backend accepts the call as a Codex client.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `CODEX_VIDEO_PORT` | `54650` | Listen port |
| `CODEX_VIDEO_HOST` | `127.0.0.1` | Listen address |
| `CODEX_VIDEO_DATA_DIR` | `data/api` | Where the API key and login token are stored |
| `CODEX_VERSION` | `0.180.0` | Codex version sent upstream |
| `CODEX_UPSTREAM` | `https://chatgpt.com` | Upstream host |

## Check a running server

```sh
node check.mjs                                   # routes and auth. No model call
VIDEO=clip.mp4 node check.mjs                    # also sends one video, spends one turn
```

## Limits and known issues

- **Token refresh is untested.** The proxy refreshes the token when it is within 48 hours of expiry. That path has never run. If refresh fails, run `./run.sh login` again.
- **Buffered calls are slow to arrive.** A non-streaming reply is held until the model finishes, so allow minutes in your client timeout for long answers.
- **Not a real OpenAI account.** This uses a ChatGPT subscription through the Codex backend. It may break when OpenAI changes the client protocol, and it may be against the plan's terms.
- **No audio.** Frames only.
- **Ties to one CLI version.** The headers and login parameters copy Codex CLI 0.180.0. A new CLI version may need `oauth.blood` and `models.blood` updated.
- **Errors come back as OpenAI-shaped JSON** with status 400 (bad body or video), 401 (bad key), 502 (upstream failed), 503 (not logged in).

## Development

```sh
blood check     # type and service wiring
blood test      # unit tests
blood lint
```

This is a Blood package. See `AGENTS.md` and run `blood guide` for the language.

## License

Unlicensed. For personal use.
