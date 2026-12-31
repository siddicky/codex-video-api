# API

The server speaks plain HTTP. It listens on `127.0.0.1:54650` unless [configured](configuration.md) otherwise.

## Routes

| Method | Path | Key needed | Purpose |
| --- | --- | --- | --- |
| `POST` | `/v1/responses` | yes | One model call. Videos in the request are replaced with frames. |
| `GET` | `/v1/models` | yes | Lists `gpt-6.2-sol`, `gpt-6.3-astra` and `gpt-6-luna`. The list is fixed in the code. |
| `GET` | `/health` | no | `{"status":"ok","chatgpt":{"expires_in_s":N}}`. `N` is the seconds left on the saved login, 0 when there is none or it has expired. |

Send the key as `x-api-key: KEY` or as `Authorization: Bearer KEY`. When a request has an `x-api-key` header, only that header is checked.

There is no `/v1/chat/completions` and no `/v1/messages`.

## Videos

A video is a content block of a message in the `input` list:

```json
{"type": "input_file", "filename": "clip.mp4", "file_data": "data:video/mp4;base64,..."}
```

The block is replaced when its `type` is `input_file` and its `file_data` starts with `data:video/`. It has to be a base64 data URL. Each frame is sent as an image with a text label that holds the frame number and an estimate of its time in the video. Other blocks are passed on unchanged.

Each video gets its own temp folder.

`input` must be a list of messages. A bare string, which the public Responses API accepts, is refused by the Codex backend with `Input must be a list`.

## What the server changes in a request

Body:

- Sets `"stream": true` on the call to Codex, because the Codex backend only accepts streamed calls.
- Removes `max_output_tokens` and `max_completion_tokens`, because the backend rejects them. The server sets no cap on the output tokens; a reply from Codex can be at most 64 MiB.
- Replaces video blocks with frames.
- Does not add `store`. Send `"store": false` yourself, because the backend rejects calls without it.
- Does not turn a string `input` into a list.

Headers:

- The server sets `content-type`, `accept`, `authorization`, `chatgpt-account-id`, `originator`, `version`, `user-agent` and `session_id` itself. Its values win over the client's.
- These client headers are not passed on: `x-api-key`, `authorization`, `host`, `content-length`, `accept-encoding`, `connection`, `keep-alive`, `transfer-encoding`, `te`, `trailer`, `upgrade`, and those that start with `proxy-` or `x-forwarded-`.
- Other client headers, `cookie` included, are passed on to Codex by name. A repeated header is sent once.

## Replies

Without `"stream": true`, when Codex answers 200, the server returns, as JSON, the `response` member of the first event in the SSE text that holds the exact text `"type":"response.completed"`. If the server finds no such event, or cannot read a `response` member from it, you get the SSE text as it is.

With `"stream": true` a successful reply is SSE, and all of it arrives only once the model has finished. The server passes on what Codex sent and does not check that it is SSE.

For a reply from Codex that is not 200, the status and body are passed on, and the content type too, or `application/json` when Codex names none. This holds with or without `"stream": true`. The one change: every copy of the server's current access token in it, or in the content type, is replaced with `[redacted]`.

## Errors

The errors in this table have an OpenAI-shaped JSON body: `{"error":{"message":"...","type":"invalid_request_error","code":null}}`.

| Status | Meaning |
| --- | --- |
| 400 | The server cannot read the body as a JSON object, or a video could not be expanded. The message says why. |
| 401 | Missing or wrong API key (`invalid x-api-key`). |
| 404 | No such route or method. |
| 502 | The call to Codex failed (a reply over 64 MiB included), or a refreshed login could not be saved. |
| 503 | Not logged in, or the login was rejected on refresh. Run `codex-video-api login`. |

Because replies from Codex that are not 200 are passed on, a 400 or 401 can also come from Codex.

A request that the HTTP layer itself refuses gets a plain text body, for example status 413 for a body over 128 MiB.

## Limits

- **No audio.** The model gets frames only, so anything carried only by sound, speech or music is lost.
- Frames are 300 px tall, with the width in proportion.
- Frames are taken at 2 frames per second, and at a lower rate for clips longer than 32 s.
- The lower rate is meant to keep a video to 64 frames. The server works it out from the duration that `ffprobe` reports and gives `ffmpeg` no hard limit. When `ffprobe` reports no duration, the rate does not drop, and a wrong duration can give more than 64 frames.
- A request body can be at most 128 MiB. Base64 adds a third, so one video can be about 95 MiB.
- A video must be in a format that your `ffmpeg` can decode.
- A reply from Codex can be at most 64 MiB. A larger one gives status 502.
- Replies are buffered, with or without `"stream": true`. Allow minutes in your client timeout for long answers.
- Token refresh is untested. On a request, the server refreshes a login that is within 48 hours of expiry. That path has not run against the real service. If it fails, run `codex-video-api login` again.
- This is not an OpenAI API account. It uses a ChatGPT subscription through the Codex backend. It may break when OpenAI changes the client protocol, and it may be against the plan's terms.
- It is tied to one Codex CLI version. The headers and login parameters copy Codex CLI 0.180.0. A new CLI version may need changes in `src/config.blood` (version), `src/codex/models.blood` (client name and user agent), `src/codex/request.blood` (headers), and `src/auth/login.blood`, `src/auth/redirect.blood` and `src/auth/token_client.blood` (login parameters).
