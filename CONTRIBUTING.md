# Contributing

Use English for code, documentation, and UI text. Keep the extension compatible with the GNOME versions listed in `extension/metadata.json`; add versions only after native testing.

1. Create a branch for a focused change.
2. Update docs and `config/config.example.json` when configuration changes. Bundled defaults live in `extension/backend/config.json`; the two default files must match.
3. Run the Python tests and JavaScript syntax checks from the README.
4. For UI changes, run the isolated native GNOME test and review the screenshots for clipping, keyboard focus, and scroll behavior.
5. Describe the issue, resulting behavior, and tests in your pull request.

Keep chat usable without voice dependencies or a particular inference engine. Treat model and web output as data. Do not add automatic desktop command execution or hidden network services. Avoid logging prompts, audio, or access tokens. Do not commit personal configs, models, recordings, build products, or test logs.

The extension runs inside GNOME Shell: clean up actors, timers, processes, and signal handlers during disable. Preserve the session transcript and unsent drafts during incremental updates.

No universal model compatibility is assumed. When reporting a backend issue, include server/version, model ID, non-secret generation settings, Python version, GNOME version, and a minimal reproduction. Redact private prompts and credentials.

Contributions are provided under the repository's MIT license. You retain copyright to your contributions.
