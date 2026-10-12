# Changelog

## Unreleased

- Optional GNOME 50 Island Panel with centered search, clock, and battery; animated shared surface and hover opening.
- Integrate the public search UUID, preserve conversation controls, and apply the island palette only to merged search.
- Native calendar events, controls, media, notifications, battery thresholds, and charging indicator; restore original layout on disable.
- GNOME 50 compatibility for standalone search, verified in isolated native sessions.
- Separate companion install/update/uninstall option and runtime ZIP with its charging SVG; retain search configuration and backups.
- Screenshot gallery, practical use cases, architecture notes, and reproducible native island checks.

- Recognize visual modifiers before the image noun, including “Generate a realistic image…”; preserve them in the image prompt.
- Optional local image runner with Z-Image-Turbo support, 8-step configuration, real denoising progress, sampling-time estimates, inline previews, and saved PNGs.
- Detached image jobs preserve runner cleanup when the frontend closes; overlapping jobs are rejected.
- English/Spanish image request detection, `/image` command, retained drafts, and retry states.

## 0.1.0 — Initial open-source release

- Top-panel search icon with a centered popup, outside-click/Escape dismissal, and retained conversation, reading position, and drafts.
- Portable GNOME Shell 46 extension with desktop search and a persistent session conversation view.
- Dedicated reply composer, retained drafts, scroll-position preservation, and resume control.
- Standard-library Python backend for configurable chat-completions servers.
- Optional faster-whisper transcription isolated in a user virtual environment.
- JSON configuration for AI generation, history, voice, and widget layout.
- Per-user install/update/uninstall scripts with retained config and update backups.
- MIT license, provider examples, troubleshooting, contribution/security guidance, and tests.

This release uses its own extension UUID and does not install or depend on the original personal tool-execution gateway.
