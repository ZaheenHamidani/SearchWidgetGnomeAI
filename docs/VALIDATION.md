# Validation

The initial repository was validated on 2026-09-29 with Python 3.12 and GNOME Shell 46.

- 10 Python tests passed: configuration, context budgeting, a real loopback HTTP connection to a mock completion server, streamed/non-streamed responses, model selection, authentication, incomplete streams, redirects, tool-call rejection, CLI protocol, and isolated install/update/uninstall.
- 39 native GNOME checks passed in a separate headless Wayland session: search, keyboard navigation, multi-turn rendering, retained drafts, resume, streamed failure/reset handling, read-position preservation, and lifecycle cleanup.
- JavaScript syntax, JSON files, documentation links, and distribution archive contents were verified.
- README screenshots show the actual GNOME widget with deterministic test messages.

These checks do not run a real LLM or validate every server/model combination. The example provider configurations follow upstream documentation. Voice transcription and microphone/GPU combinations require manual testing with the chosen hardware and models. Only GNOME 46 is currently declared supported.

To reproduce the checks, use the Development commands in the README. Temporary native test outputs are excluded from Git.
