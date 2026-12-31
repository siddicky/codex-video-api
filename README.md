# codex-video-api

ChatGPT's [Video Understanding](https://help.openai.com/en/articles/20001708-analyze-uploaded-videos-with-video-understanding) as an API.

In ChatGPT Work and Codex you can attach a video and ask what happens in it. This server lets your own code do that: send a video and a question to `POST /v1/responses` with an OpenAI SDK or plain HTTP, and get the answer in the shape of the OpenAI Responses API. It uses your ChatGPT login, not an OpenAI API key.

For example, you can ask:

- "Summarize what happens and include timestamps for the key moments."
- "What changes on screen between 00:10 and 00:20?"

It does not call OpenAI's own video feature. The server takes still frames from the video with ffmpeg and sends them to the Codex backend, the same way `codex exec --image` does. That makes it different in three ways:

- There is no audio, so it cannot tell you what is said.
- The model sees about 2 frames per second, and fewer for clips longer than 32 seconds, so it can miss brief events.
- A video can be about 95 MB. In ChatGPT the limit is 512 MB.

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

## Use it from an SDK

Any SDK that supports the Responses API and a custom base URL should work. One that only uses `/v1/chat/completions` does not, because the server has no such route. With the OpenAI SDK for Python:

```python
import base64
from pathlib import Path
from openai import OpenAI

key = (Path.home() / ".codex-video-api/api_key").read_text().strip()
client = OpenAI(base_url="http://127.0.0.1:54650/v1", api_key=key)
clip = base64.b64encode(Path("clip.mp4").read_bytes()).decode()
response = client.responses.create(
    model="gpt-6.3-astra",
    store=False,  # required
    input=[{"role": "user", "content": [  # has to be a list, not a string
        {"type": "input_file", "filename": "clip.mp4", "file_data": f"data:video/mp4;base64,{clip}"},
        {"type": "input_text", "text": "Describe what happens in this video."},
    ]}],
)
print(response.output_text)
```

## Example

The same request over HTTP, with curl. The body goes through a pipe because a video can be too large for a command-line argument.

```sh
{
  printf '{"model":"gpt-6.3-astra","store":false,"input":[{"role":"user","content":['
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
