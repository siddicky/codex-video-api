# codex-video-api

An HTTP server that answers questions about videos through ChatGPT Codex.

You send a video to `POST /v1/responses`. The server takes still frames from it with ffmpeg, sends them to the Codex backend with your ChatGPT login, the same way `codex exec --image` does, and returns the answer in the shape of the OpenAI Responses API.

The model sees sampled frames, not the video file. There is no audio.

## Requirements

- Blood toolchain 0.0.28 (`blood`)
- `ffmpeg` and `ffprobe` on the server's `PATH`
- On Linux, `clang` and `lld`
- A ChatGPT plan with Codex access. This was tested on a Pro plan.

## Quick start

```sh
./run.sh login     # prints a URL to open in a browser on this machine
./run.sh status    # shows how long the saved login is valid
./run.sh serve     # listens on 127.0.0.1:54650
```

A failed login can still exit with status 0, so read what it prints.

Clients need the server's API key. It is created in `data/api/api_key` the first time you run `serve`, `login` or `status`, and is never printed. Send it as `x-api-key` or as `Authorization: Bearer`.

## Example

With the server running, ask about `clip.mp4`. The body goes through a pipe because a video is too large for a command-line argument.

```sh
{
  printf '{"model":"gpt-6.2-sol","store":false,"input":[{"role":"user","content":['
  printf '{"type":"input_file","filename":"clip.mp4","file_data":"data:video/mp4;base64,'
  base64 < clip.mp4 | tr -d '\n'
  printf '"},{"type":"input_text","text":"Describe what happens in this video."}]}]}'
} | curl -s http://127.0.0.1:54650/v1/responses \
  -H @/dev/fd/3 \
  -H "content-type: application/json" \
  --data-binary @- 3<<KEY
x-api-key: $(cat data/api/api_key)
KEY
```

The key header goes to curl on file descriptor 3, so the key stays out of the process list.

A successful reply is one JSON `response` object. If the server cannot take one out of what Codex sent, you get the SSE text as it is.

With `"stream": true` in the body the reply is SSE, but nothing arrives early: the whole SSE text comes only once the model has finished. Either way, give your client a timeout of several minutes.

## Documentation

- [API](docs/api.md): routes, what the server changes in a request, errors and limits
- [Configuration](docs/configuration.md): variables, files and security notes
- [Architecture](docs/architecture.md): request path and module map
- [Contributing](CONTRIBUTING.md): setup, make targets and tests
- [Changelog](CHANGELOG.md)

## License

[MIT](LICENSE)
