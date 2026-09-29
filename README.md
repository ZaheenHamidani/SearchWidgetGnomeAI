# Desktop App Search

A compact GNOME desktop search bar with conversations powered by your own local AI server.

Search apps and enabled GNOME search providers, then ask your model a question without opening another application. Follow-ups use a dedicated reply field below a scrollable conversation, so earlier messages stay available while you read and write.

![Conversation and reply composer](docs/images/conversation.png)

## Features

- Native GNOME Shell interface; no browser or Electron runtime.
- Desktop search with Up/Down selection, Enter to open, and grouped results.
- Local AI streaming, Markdown, code blocks, links, tables, and mathematical notation.
- Session conversation history, separate reply composer, draft preservation, and resume after dismissal.
- Configurable endpoint, model, system prompt, generation settings, and context limits.
- Optional offline speech transcription with faster-whisper.
- Adjustable width, vertical position, and maximum panel heights.

**Compatibility:** tested on GNOME Shell 46, including an isolated Wayland session. Other GNOME versions are not declared supported yet. This is a GNOME extension, not a widget for KDE, Cinnamon, Windows, or macOS. Search results depend on the providers installed and enabled on your system; a calculator or file search provider is not bundled.

## Requirements

| Component | Requirement |
| --- | --- |
| Desktop | GNOME Shell 46; Ubuntu 24.04 is a suitable starting point |
| Chat bridge | Python 3.10+; standard library only, no pip packages required |
| Local inference | A running server exposing `/v1/chat/completions`; bring your own model |
| Model discovery | `/v1/models`, required only if `ai.model` is empty or you use the `models` command |
| Voice, optional | FFmpeg, a PulseAudio-compatible recording source, and faster-whisper in a Python virtual environment |
| Development, optional | Git, Node.js for syntax checks, and GNOME Shell for native UI tests |

GPU requirements and model licenses depend on your inference server and chosen model. The extension does not bundle model weights, download an LLM, start an inference server, or change its GPU settings.

## Install from source

Download or clone this repository, open a terminal in its root, and check your desktop:

```bash
gnome-shell --version
python3 --version
```

On Ubuntu 24.04, if needed:

```bash
sudo apt update
sudo apt install python3 gnome-shell-extension-prefs
```

Install **without sudo**:

```bash
python3 scripts/install.py --dry-run
python3 scripts/install.py
```

The installer copies the extension to:

```text
~/.local/share/gnome-shell/extensions/desktop-app-search@local/
```

It creates your configuration here only if it does not already exist:

```text
~/.config/desktop-app-search/config.json
```

`XDG_DATA_HOME` and `XDG_CONFIG_HOME` are respected. Updates back up the previous extension and preserve your configuration. No desktop session is restarted and no inference server is launched.

**Log out and back in**, then enable the extension:

```bash
gnome-extensions enable desktop-app-search@local
gnome-extensions info desktop-app-search@local
```

You can also enable **Desktop App Search** in the GNOME Extensions application. GNOME caches extension JavaScript, so source updates require another login; toggling the extension alone does not reliably load new code. See the [GNOME development guide](https://gjs.guide/extensions/development/creating.html#enabling-the-extension).

The widget is visible on an uncovered desktop. It hides when a window overlaps it, during Overview, on the lock screen, or in fullscreen. If it seems absent, minimize overlapping windows first. Avoid enabling two copies of the search widget simultaneously.

## Connect your local model

Edit the `ai` section of your user configuration. Each request reloads AI settings, so endpoint/model/generation changes take effect on the next message. Start a **New conversation** when changing models or system prompts to avoid mixing earlier answers into a different model's context.

### llama.cpp

Start an installed `llama-server` with a GGUF model you already own or have downloaded:

```bash
llama-server --model /absolute/path/to/model.gguf \
  --host 127.0.0.1 --port 8080 --ctx-size 8192
```

Use `http://127.0.0.1:8080/v1` as `ai.base_url`. Leave `ai.model` empty only when the server lists exactly one model; otherwise use its explicit ID. CPU/GPU offloading, threads, model files, and context capacity are server settings: consult the [llama.cpp server documentation](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md). Example config: [examples/llama-cpp.json](examples/llama-cpp.json).

### Ollama

Install Ollama separately. Start `ollama serve` if its service is not already running, then download/select a local model:

```bash
ollama pull YOUR_MODEL_TAG
ollama list
```

Replace `YOUR_MODEL_TAG` with your chosen model tag. Set:

```json
{
  "ai": {
    "base_url": "http://127.0.0.1:11434/v1",
    "model": "YOUR_MODEL_TAG"
  }
}
```

Choose a locally installed model if you want local processing; some server/model configurations can route requests elsewhere. Ollama supports a subset of the [OpenAI-compatible API](https://docs.ollama.com/api/openai-compatibility). Its model context capacity is configured in Ollama, separately from the widget's history limit. Example: [examples/ollama.json](examples/ollama.json).

### LM Studio

Load a local model and start the server in LM Studio's Developer tab. Set `ai.base_url` to `http://127.0.0.1:1234/v1` and `ai.model` to the model ID listed by that server. See [LM Studio's compatibility documentation](https://lmstudio.ai/docs/developer/openai-compat) and [examples/lm-studio.json](examples/lm-studio.json).

### Verify the connection

From this repository:

```bash
python3 extension/backend/bridge.py check-config
python3 extension/backend/bridge.py models
printf '%s\n' '{"message":"Say hello in one sentence.","history":[]}' \
  | python3 extension/backend/bridge.py chat --stream
```

A successful streaming request emits JSON lines ending with a `done` event. No OpenAI account or OpenAI Python SDK is needed. The protocol is used to connect to your own server. Compatibility examples are based on the providers' documented APIs; automated backend tests use a local mock server, not every provider/model combination.

## Configuration

See the complete [example configuration](config/config.example.json). Missing sections/settings inherit bundled defaults; JSON does not allow comments. Provider examples are partial configurations, not complete replacements for personal settings you want to keep.

| Setting | Default | Purpose |
| --- | --- | --- |
| `ai.base_url` | `http://127.0.0.1:8080/v1` | API prefix, including `/v1`; omit `/chat/completions` |
| `ai.model` | empty | Exact server model ID; empty discovers exactly one model |
| `ai.temperature` | `0.7` | Generation variability, accepted range 0–2 |
| `ai.top_p` | `0.9` | Sampling probability cutoff, 0–1 |
| `ai.max_tokens` | `2048` | Maximum generated tokens per reply |
| `ai.timeout_seconds` | `180` | HTTP socket timeout; increase for slow models |
| `ai.stream` | `true` | Set false for servers without streaming support |
| `ai.history_turns` | `8` | Maximum previous user/assistant pairs sent to the model; 0 sends none |
| `ai.history_characters` | `24000` | Additional character budget for complete prior exchanges |
| `ai.system_prompt` | helpful chat assistant | Instructions prepended to each request |
| `ai.extra_body` | `{}` | Additional provider-specific request fields |
| `ai.api_key_env` | `DESKTOP_APP_SEARCH_API_KEY` | Name of environment variable holding an optional bearer token |
| `ai.allow_remote` | `false` | Explicit opt-in for a non-loopback endpoint, including a LAN server |
| `widget.width` | `560` | Width in logical pixels; clamped to the screen |
| `widget.top_offset` | `50` | Offset from the monitor top, respecting the desktop work area |
| `widget.results_height` | `380` | Maximum search viewport height |
| `widget.conversation_height` | `360` | Maximum conversation viewport height |

The history budget is measured in characters, **not model tokens**. Leave room for the system prompt, current question, and generated answer within the server's context window. Reduce history/max_tokens if your server rejects the request as too long. The visible transcript retains all exchanges for the widget session even when older turns are excluded from model context.

`extra_body` is for fields supported by your server, for example `{"seed": 42}`. llama.cpp-specific sampling or template settings may not work in Ollama or LM Studio. It cannot override core request fields or enable tools. For a reasoning model, configure its answer/reasoning behavior using that server's documented settings and allow an adequate token budget; reasoning-only responses are not shown as answers.

An optional token must be present in the **GNOME session's environment**, not only an unrelated terminal. For CLI diagnostics you can export it in that terminal. Do not store credentials in tracked example files. `DESKTOP_APP_SEARCH_CONFIG=/absolute/path/config.json` selects an alternate config; for the widget, that variable likewise must exist in the GNOME session environment.

AI settings reload with each request. Widget and voice UI settings load when the extension is enabled; log out/back in to apply them reliably. The configuration validator reports invalid or unknown settings rather than silently using a mistyped parameter.

## Optional voice input

On Ubuntu:

```bash
sudo apt install ffmpeg python3-venv
bash scripts/setup-voice.sh
```

This creates a voice-only environment at `~/.local/share/desktop-app-search/voice-venv/` and installs [faster-whisper](https://github.com/SYSTRAN/faster-whisper). In your configuration set `voice.enabled` to `true`, then log out and back in to show the microphone.

| Voice setting | Default | Purpose |
| --- | --- | --- |
| `enabled` | `false` | Show microphone and enable transcription |
| `model` | `base` | Whisper model name or path to a compatible local model |
| `device` | `cpu` | Inference device; GPU setups require compatible CTranslate2/CUDA libraries |
| `compute_type` | `int8` | Transcription compute precision |
| `cpu_threads` | `4` | CPU worker threads |
| `beam_size` | `3` | Transcription beam size |
| `language` | `null` | Automatic detection; use a code such as `en` to fix the language |
| `input_source` | `default` | PulseAudio source used by FFmpeg |
| `max_seconds` | `60` | Maximum recording duration, 1–600 seconds |

Click the microphone to start, click it again to finish, review the transcript, and send it. FFmpeg records through PulseAudio or PipeWire's PulseAudio compatibility service. Audio is saved temporarily and deleted after transcription. The first use of a named Whisper model may download weights; use an existing local model path for an offline setup. Voice weights are cached under `~/.cache/desktop-app-search/voice-models/`.

## Keyboard and conversations

| Action | Control |
| --- | --- |
| Search | Type in the top field |
| Select/open result | Up/Down, then Enter |
| Send initial AI query | Local AI button or Ctrl+Enter |
| Continue conversation | Reply field below messages, then Enter / Ctrl+Enter / Send |
| Dismiss | Escape |
| Reopen the session | Resume conversation icon beside Local AI |
| Start fresh | New conversation |
| Copy answer | Copy latest reply |

The reply field stays outside the transcript's scrolling area. Streaming preserves your reading position when you scroll up. Drafts typed during generation are preserved. History is in memory only and ends when the extension is disabled, the desktop session ends, or you choose New conversation.

## Privacy and scope

Prompts and selected previous turns are sent to the configured endpoint. The default endpoint is loopback; there is no telemetry or built-in cloud service. A local endpoint can still be backed by a remotely hosted model, depending on your server configuration.

This distributable backend provides **text chat and optional transcription**. It does not expose shell execution, browser automation, filesystem tools, or the custom tool gateway from the original personal setup. GNOME search and app launching are separate desktop features. Follow your model's own licensing terms; model weights and third-party dependencies are not covered by this project's license.

## Updates, packaging, and uninstall

After updating the repository, run `python3 scripts/install.py` again and log out/back in. Existing settings are retained; previous extension files are saved under `~/.local/share/desktop-app-search/backups/`.

Build a distributable extension archive:

```bash
python3 scripts/package.py
```

The ZIP in `dist/` contains only runtime extension files. Alternatively install that ZIP with `gnome-extensions install --force PATH_TO_ZIP`, then log out/back in and enable it. A ZIP installation uses bundled defaults if no user config exists; copy `config/config.example.json` to the user config path to customize them.

To uninstall:

```bash
gnome-extensions disable desktop-app-search@local
python3 scripts/uninstall.py
```

The uninstall script removes only this extension. Config, cached models, voice environment, and backups are retained. Finish any current conversation before disabling or logging out because history is not persisted.

## Troubleshooting

- **Cannot reach AI server:** start the server and verify its port/API prefix with the `models` command. The extension does not start it for you.
- **HTTP 400/404:** verify `model`, `/v1` URL, and supported request fields. Remove unsupported `extra_body` options.
- **HTTP 401:** check the bearer-token environment variable in the process/session making the request.
- **No answer text:** increase the token limit or adjust the model's reasoning mode according to the server documentation.
- **No microphone:** enable voice, install its dependencies, and restart the session. Check your default audio input in GNOME Settings.
- **Old UI after an update:** log out/back in; GNOME caches JavaScript modules.
- **Unsupported GNOME version:** do not just edit `shell-version` and assume it works. GNOME Shell APIs require testing and sometimes porting.
- **Extension error:** use `gnome-extensions info desktop-app-search@local` and inspect `journalctl --user -b`. Review logs for personal data before sharing them.

## Development

```bash
python3 -m unittest discover -s tests -v
node --input-type=module --check < extension/extension.js
node --input-type=module --check < extension/markdown.js
python3 tests/run-gnome-smoke.py
```

The Python suite uses a temporary loopback server and temporary install directories; it does not need model weights. The last command requires GNOME 46 and runs a separate headless session, never replacing your live desktop. It exercises native keyboard input and multi-turn UI behavior with simulated AI events. Native test logs/screenshots go to ignored `qa/`. Voice model/GPU combinations require manual testing.

See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), and [CHANGELOG.md](CHANGELOG.md). GitHub Actions runs backend/installer tests, JavaScript syntax checks, and ZIP packaging; native GNOME UI tests run locally.

## License

[MIT](LICENSE). Contributions are welcome. This repository is an independent community project, not affiliated with GNOME, llama.cpp, Ollama, or LM Studio.
