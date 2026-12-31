# codex-video-api

An HTTP server that answers questions about videos through ChatGPT Codex.

You send a video to `POST /v1/responses`. The server takes still frames from it with ffmpeg, sends them to the Codex backend with your ChatGPT login, the same way `codex exec --image` does, and returns the answer in the shape of the OpenAI Responses API.

The model sees sampled frames, not the video file. There is no audio.

## Requirements

- Blood toolchain 0.0.28 (`blood`) and `make`, to build the program
- `ffmpeg` and `ffprobe` on the server's `PATH`
- On Linux, `clang` and `lld`
- A ChatGPT plan with Codex access. This was tested on a Pro plan.

## Quick start

```sh
make build                   # compiles bin/codex-video-api
bin/codex-video-api login    # prints a URL to open in a browser on this machine
bin/codex-video-api status   # shows how long the saved login is valid
bin/codex-video-api serve    # listens on 127.0.0.1:54650
```

The program is one file. You can copy it to a folder on your `PATH` and run `codex-video-api` from anywhere.

A failed login can still exit with status 0, so read what it prints.

Clients of the `/v1` routes need the server's API key. If there is none, `serve`, `login` or `status` creates it, by default in `~/.codex-video-api/api_key`, and does not print it. Send it as `x-api-key` or as `Authorization: Bearer`.

## Example

With the server running, ask about `clip.mp4`. The body goes through a pipe because a video can be too large for a command-line argument.

```sh
{
  printf '{"model":"gpt-6.2-sol","store":false,"input":[{"role":"user","content":['
  printf '{"type":"input_file","filename":"clip.mp4","file_data":"data:video/mp4;base64,'
  base64 < clip.mp4 | tr -d '\n'
  printf '"},{"type":"input_text","text":"Describe what happens in this video."}]}]}'
} | curl -q -s --noproxy 127.0.0.1 http://127.0.0.1:54650/v1/responses \
  -H @/dev/fd/3 \
  -H "content-type: application/json" \
  --data-binary @- 3<<KEY
x-api-key: $(cat ~/.codex-video-api/api_key)
KEY
```

The key header goes to curl on file descriptor 3, so the key stays out of the process list, and the request does not go through a proxy.

Without `"stream": true` a successful reply is the JSON `response` that Codex produced. If the server cannot take it out of what Codex sent, you get the SSE text as it is.

With `"stream": true` a successful reply is SSE, and all of it arrives only once the model has finished. The server passes on what Codex sent and does not check that it is SSE. Either way, give your client a timeout of several minutes.

The server's errors that [docs/api.md](docs/api.md#errors) lists in its table are JSON. A reply from Codex that is not 200 is [passed on](docs/api.md#replies).

## Documentation

- [API](docs/api.md): routes, what the server changes in a request, errors and limits
- [Configuration](docs/configuration.md): variables, files and security notes
- [Architecture](docs/architecture.md): request path and module map
- [Contributing](CONTRIBUTING.md): setup, make targets and tests
- [Changelog](CHANGELOG.md)

## License

[MIT](LICENSE)
