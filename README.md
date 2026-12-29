# Desktop App Search

Native GNOME desktop search and local AI conversations, with a Rust-powered desktop island on GNOME 50.

Keep application search, your local assistant, the clock, calendar, battery, and system controls within reach. **Island Panel** brings them into a centered black bezel at the top of the desktop; opening a control expands that same surface around its contents. Desktop App Search also works on its own.

![Desktop island with application search](docs/images/island-search.png)

[Install](#install-from-source) · [Enable the island](#desktop-island-gnome-50) · [Screenshot gallery](docs/SCREENSHOTS.md) · [Use cases](#use-cases)

## Two ways to use it

| | Standalone search | Search + Island Panel |
| --- | --- | --- |
| Desktop | GNOME Shell 46 or 50 | GNOME Shell 50 |
| Entry point | Search icon on the right of the top bar | Search icon in the centered island |
| Search and local AI | Applications, enabled search providers, conversations | Same features in the expanding surface |
| Clock and calendar | Existing GNOME layout | Time pill and native calendar with selected-day events |
| System controls | Existing GNOME layout | Wi-Fi networks, battery gauge, and native quick settings |
| Installation | Search extension | Two separately installable extensions |

## Use cases

### Launch an app while you work

Open search and type an app name such as `Calculator`. Use the arrow keys to choose a result and press Enter. With the relevant GNOME search providers enabled, you can also find files and settings.

![Calculator in the island’s application search results](docs/images/island-search.png)

### Ask your local model and follow up later

With your local model server running, type a question and choose **Local AI** or press Ctrl+Enter. Read the streamed answer, then use the reply field to ask a follow-up. You can dismiss the popup and come back to the conversation and your draft during the same session.

![Local AI conversation with a follow-up draft in the reply field](docs/images/island-conversation.png)

### Check your calendar between tasks

Hover over the clock and select a day to see events from calendars you’ve connected to GNOME.

![Expanded GNOME calendar with the selected day and its events below](docs/images/island-calendar.png)

### Join Wi-Fi or check battery status

Hover over Wi-Fi to see nearby networks and select one to connect. Hover over the battery to see charging details and open GNOME’s system controls.

| Available Wi-Fi networks | Battery and system controls |
| --- | --- |
| ![Expanded Wi-Fi menu with sample network names](docs/images/island-wifi.png) | ![Expanded GNOME quick settings with battery status](docs/images/island-controls.png) |

### Generate an image and check its progress

Configure a local image runner, then enter a prompt such as `/image a lighthouse at dusk`. You can dismiss search while it runs, then reopen it to check progress or view the saved PNG.

![Local image generation showing sampling progress in standalone search](docs/images/image-progress.png)

The screenshots show GNOME test sessions across releases. The Wi-Fi capture shows the current Rust island with anonymized network names. Other island captures show an earlier layout, and the AI conversation uses a scripted demo reply.

[More everyday workflows](docs/USE_CASES.md) · [Screenshot gallery](docs/SCREENSHOTS.md)

## Features

- Native GNOME Shell interface; no browser or Electron runtime.
- GNOME 50 Rust island with animated search, live Wi-Fi networks, the native calendar, system controls, and battery status.
- Desktop search with Up/Down selection, Enter to open, and grouped results.
- Local AI streaming, Markdown, code blocks, links, tables, and mathematical notation.
- Session conversation history, separate reply composer, draft preservation, and resume after dismissal.
- Configurable endpoint, model, system prompt, generation settings, and context limits.
- Optional local image generation with reported step progress, sampling-time estimates, saved PNGs, and inline previews.
- Optional offline speech transcription with faster-whisper.
- Adjustable width, vertical position, and maximum panel heights.

**Compatibility:** standalone search has been tested on GNOME Shell 46 and 50 in isolated Wayland sessions. Island Panel supports **GNOME Shell 50 only**. This is a GNOME extension; search results depend on installed and enabled providers, and a calculator or file search provider is not bundled. See [validation details](docs/VALIDATION.md).

## Requirements

| Component | Requirement |
| --- | --- |
| Desktop | GNOME Shell 46 or 50 for search; GNOME 50 for Island Panel |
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

In standalone mode, click the search icon on the right of the GNOME top bar to open the centered widget above your applications. Click outside, click the icon again, or press Escape to dismiss it. Reopening restores the same view, conversation, reading position, and draft. It also closes when entering Overview, locking the screen, or switching workspaces. Avoid enabling two copies simultaneously.

## Desktop island (GNOME 50)

On GNOME 50, install the island alongside Desktop App Search to use the centered search control. Run **without sudo**:

```bash
python3 scripts/install.py --island --dry-run
python3 scripts/install.py --island
```

Log out and back in, then enable both:

```bash
gnome-extensions enable desktop-app-search@local
gnome-extensions enable island-panel@zaheen.local
```

With both extensions enabled, the island replaces the standalone top-bar search button. It opens the same app and file search, conversations, and local AI tools. Existing island installs keep their UUID and the installer backs up the previous version. Disable any separately installed personal search or island extension before enabling the public pair.

Hover over the magnifier for search, the Wi-Fi icon for available networks, the centered 24-hour clock for the calendar, or the battery for system controls. Typing in search or opening it by click or keyboard keeps it open when the pointer leaves. The plug and lightning icons show external power and charging. Screen-sharing and microphone indicators remain at the right edge.

The island reserves 32 logical pixels above maximized windows. It runs inside GNOME Shell with the bundled WebAssembly build and uses the stock GNOME widgets and theme.

To return to standalone search:

```bash
gnome-extensions disable island-panel@zaheen.local
```

To remove the companion's files after disabling it:

```bash
python3 scripts/uninstall.py --island
```

See [docs/ISLAND.md](docs/ISLAND.md) for architecture, installation paths, backups, and limitations, and [docs/USE_CASES.md](docs/USE_CASES.md) for everyday workflows.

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

## Optional local image generation

![Image generation progress](docs/images/image-progress.png)

Image generation is disabled by default and does not require a text-model request. Send **Generate a realistic image of a lighthouse**, **Genera una imagen de un faro**, or **/image a lighthouse**. Questions such as “How do I generate an image?” remain text chat.

Install an image inference engine and compatible model separately. Configure a local runner that accepts `--prompt`, `--steps`, and `--output`, writes a PNG to the requested path, and exits successfully after any required service restoration. The widget passes arguments directly as an array, without a shell. For Z-Image-Turbo, use the stable-diffusion.cpp engine and diffusion, Qwen text encoder, and VAE files compatible with your build. Model weights are not included.

Add this section to your user configuration, replacing the runner path:

```json
{
  "image": {
    "enabled": true,
    "command": ["python3", "/absolute/path/to/generate-z-image.py"],
    "steps": 8,
    "output_directory": "~/Pictures/Local AI",
    "timeout_seconds": 900
  }
}
```

`image.command` may include fixed runner options, such as `--seed` and `42`, if supported by your script. Resolution, sampler, model files, GPU selection, and memory/offload settings belong to that runner. Use your tested configuration. The original personal setup uses Z-Image-Turbo at 1024×1024, 8 steps, Euler/CFG 1, Radeon Vulkan, CPU text encoding and weight storage, tiled VAE, and a runner that pauses/restores Local AI to free GPU memory. A runner without that pause/restore behavior should be configured for the memory available alongside your other models.

The bridge reads stable-diffusion.cpp's real `step/total - s/it` or `it/s` progress, including carriage-return updates. Tensor-loading counters are excluded. The bar reserves room for decoding and restoration, reaching 100% only when the runner exits successfully and its PNG is verified. The remaining-time label estimates **sampling only**; preparation, decoding, and restoration take additional time. Runners without compatible progress output show preparation until they finish.

The progress bar stays above the reply composer while you read earlier messages. Closing the popup lets generation continue without reopening it or stealing focus. Jobs run independently of the frontend, so disabling the extension lets the runner finish its restoration; the saved PNG remains available, while the in-memory conversation resets. Only one image job runs at a time. A timeout sends SIGTERM to the runner and allows its cleanup to finish; the runner must handle that signal and restore any services it paused.

Outputs appear inline with **Open image** and their saved path. Failed generation preserves the submitted prompt for retry and keeps earlier messages. Generated image turns stay in the UI but are excluded from text-model history; this integration does not provide image editing or image understanding.

Image prompts and logs are retained under `$XDG_CACHE_HOME/desktop-app-search/image-jobs/` (normally `~/.cache/desktop-app-search/image-jobs/`) for diagnostics. Delete completed job directories when no longer needed. Saved images stay in the configured output directory.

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
| Open / close | Search icon in the GNOME top bar |
| Dismiss | Click outside or Escape |
| Reopen the session | Resume conversation icon beside Local AI |
| Start fresh | New conversation |
| Copy answer | Copy latest reply |

AI generation continues while the popup is hidden without reopening it. Dismissing while recording finishes the recording and lets transcription complete.

The reply field stays outside the transcript's scrolling area. Streaming preserves your reading position when you scroll up. Drafts typed during generation are preserved. History is in memory only and ends when the extension is disabled, the desktop session ends, or you choose New conversation.

## Privacy and scope

Prompts and selected previous turns are sent to the configured endpoint. The default endpoint is loopback; there is no telemetry or built-in cloud service. A local endpoint can still be backed by a remotely hosted model, depending on your server configuration.

This distributable backend provides **text chat, optional transcription, and an optional configured local image runner**. It does not expose shell execution, browser automation, model-selected filesystem tools, or the custom tool gateway from the original personal setup. GNOME search and app launching are separate desktop features. Follow your model's own licensing terms; model weights and third-party dependencies are not covered by this project's license.

## Updates, packaging, and uninstall

After updating the repository, run `python3 scripts/install.py` again and log out/back in. Existing settings are retained; previous extension files are saved under `~/.local/share/desktop-app-search/backups/`.

Build a distributable extension archive:

```bash
python3 scripts/package.py
```

The two ZIPs in `dist/` contain runtime files and the license: `desktop-app-search@local.shell-extension.zip` for search and `island-panel@zaheen.local.shell-extension.zip` for the GNOME 50 island. Install search first if you want it inside the island. Alternatively install that ZIP with `gnome-extensions install --force PATH_TO_ZIP`, then log out/back in and enable it. A ZIP installation uses bundled defaults if no user config exists; copy `config/config.example.json` to the user config path to customize them.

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
- **Island opens Activities instead of search:** enable `desktop-app-search@local`; the personal extension UUID is not used by this public companion.
- **Missing island controls:** hardware and GNOME services determine available toggles; check the native GNOME controls first.
- **Conflicting top-panel layout:** disable other extensions that relocate the clock or quick settings.
- **Unsupported GNOME version:** do not just edit `shell-version` and assume it works. GNOME Shell APIs require testing and sometimes porting.
- **Extension error:** use `gnome-extensions info desktop-app-search@local` and inspect `journalctl --user -b`. Review logs for personal data before sharing them.

## Development

```bash
python3 -m unittest discover -s tests -v
node --input-type=module --check < extension/extension.js
node --input-type=module --check < extension/markdown.js
node --input-type=module --check < extension/image-request.js
node tests/test_image_routing.mjs
node --input-type=module --check < island-panel/extension.js
node --input-type=module --check < tests/island-smoke.js
python3 tests/run-gnome-smoke.py
# GNOME 50 only:
python3 tests/run-island-smoke.py
```

The Python suite uses a temporary loopback server and temporary install directories; it does not need model weights. Both native commands run separate headless sessions, never replacing your live desktop. Search checks support GNOME 46/50; island checks require GNOME 50. It exercises native keyboard input and multi-turn UI behavior with simulated AI events. Native test logs/screenshots go to ignored `qa/`. The Python suite also verifies real subprocess image events, progress parsing, overlap rejection, failure handling, and detached worker completion. Native checks simulate image events and validate the progress bar and preview. Real image/voice model and GPU combinations require testing with the chosen hardware.

See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), and [CHANGELOG.md](CHANGELOG.md). GitHub Actions runs backend/installer tests, JavaScript syntax checks, and both ZIP builds; native GNOME UI tests run locally.

## License

[MIT](LICENSE). Contributions are welcome. This repository is an independent community project, not affiliated with GNOME, llama.cpp, Ollama, or LM Studio.
