# Configuration

## Variables

The server is configured with environment variables. An empty value counts as unset.

| Variable | Default | Purpose |
| --- | --- | --- |
| `CODEX_VIDEO_PORT` | `54650` | Listen port. A value that is not a number means the default. |
| `CODEX_VIDEO_HOST` | `localhost` (127.0.0.1) | Listen address: an IPv4 address or `localhost`. Anything else stops `serve` with status 1 and a one-line message. |
| `CODEX_VIDEO_DATA_DIR` | `~/.codex-video-api` | Folder for the API key and the ChatGPT login. |
| `CODEX_VERSION` | `0.180.0` | Codex version sent to the backend. |
| `CODEX_UPSTREAM` | `https://chatgpt.com` | Base URL of the Codex backend. Login and token refresh always go to `auth.openai.com`. |

## Commands

`codex-video-api` takes one command:

| Command | What it does |
| --- | --- |
| `serve` (default) | Runs the server. |
| `login` | Signs in to ChatGPT and saves the login. |
| `status` | Shows how long the saved login is valid. |
| `help`, `--help`, `-h` | Prints the usage text. |

An unknown command prints the usage text and exits with status 2.

## Login

`codex-video-api login` prints a URL. Open it in a browser on the same machine: after you sign in, the browser is sent to `http://localhost:1455/auth/callback`, where the command is waiting. If a request arrives there without a code, the command asks you to paste the redirect URL. A redirect whose `state` is wrong or missing is refused.

The browser page says `Login complete` even when the login then fails, so read the terminal. A login that fails after the redirect arrives prints `chatgpt login failed: ...` and still exits with status 0. If port 1455 is already in use, the command stops with `blood failure: std.sys.IoError` and status 1.

The server signs in with the Codex CLI's OAuth client ID. It keeps its own login and does not read or change the Codex CLI's files.

## Files

The default data folder is `.codex-video-api` in the home folder that `HOME` names. If neither `HOME` nor `CODEX_VIDEO_DATA_DIR` is set, a command that needs the folder stops with status 1. A relative `CODEX_VIDEO_DATA_DIR` is resolved from the folder you start the program in.

| File | Contents | Created by |
| --- | --- | --- |
| `api_key` | The key that clients send. | The first `serve`, `login` or `status`. |
| `chatgpt.json` | Your ChatGPT access and refresh tokens. | `login`. Rewritten on token refresh. |

To use your own key, write it to `api_key` and restart the server.

While a video is read, it and its frames are in a `/tmp/codex-video-*` folder. The folder is removed when the frames have been read or reading them failed, which is before the call to Codex. A failed removal is not reported. So a folder can stay behind after a crash of the program itself during a video, or after a failed removal.

## Security notes

- The key and login files, and a data folder that the program creates, are readable by their owner only. A data folder that exists keeps its permissions.
- The server speaks plain HTTP. With a listen address other than the local one, the key and the videos cross the network unencrypted.
- Whatever host `CODEX_UPSTREAM` names receives your ChatGPT login token.
- `/health` needs no key and shows how long the login is still valid.
