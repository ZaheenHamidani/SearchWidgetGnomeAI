# Validation

## Desktop island update — 2026-10-12

Validated with Python 3.14, Node.js, and GNOME Shell 50.1. Both native sessions loaded source from this repository in temporary extension directories, rather than using the personally installed extensions.

| Check | Result | Reproduction |
| --- | --- | --- |
| Python backend, image runner, installer, and packaging suite | 16 tests passed | `python3 -m unittest discover -s tests -v` |
| Image request routing | 14 cases passed | `node tests/test_image_routing.mjs` |
| Standalone search, conversations, image UI, and lifecycle | 54 native checks passed on GNOME 50 | `python3 tests/run-gnome-smoke.py` |
| Island layout, hover, expansion, battery, search, conversation draft, and restoration | 84 native checks passed on GNOME 50 | `python3 tests/run-island-smoke.py` |
| JavaScript syntax | Search, Markdown, image routing, island, and island test driver passed | `node --input-type=module --check < FILE` |
| Distribution | Both ZIPs built; metadata/UUID, license, charging SVG, and runtime isolation checked | `python3 scripts/package.py` and Python suite |
| Documentation | Local Markdown file links resolve; new screenshots visually reviewed | README and gallery |

The [island check report](validation/island-gnome50.json) records the checks and geometry. Temporary logs and screenshots remain under ignored `qa/`; selected public PNGs are in `docs/images/`. The island gallery uses native captures with a stock GNOME dark theme and teal accent. External search providers are disabled to exclude personal paths, network subtitles are replaced with example labels, and conversation replies plus battery charging/threshold fixtures are simulated.

Island checks verified asynchronous result resizing without hiding the input, hover/keyboard ownership, clock centering, charging geometry, selected-day calendar layout, media/notification placement, maximized-window spacing, and disable/re-enable restoration. A separate deterministic conversation checks the merged reply composer and retained draft. Optional install/update/uninstall checks confirm that the companion preserves search and its config. The stock theme test confirms no dependency on the original personal theme.

Standalone search declares GNOME 46 and 50 based on the earlier GNOME 46 validation below and the current GNOME 50 native run. Island Panel declares GNOME 50 only. GNOME 47–49, multi-monitor layouts, and non-default scaling have not been validated for this update. Native CI requires a GNOME environment and runs locally; GitHub Actions runs Python tests, syntax checks, image routing, and both builds.

The Python 3.14 run passed with a resource-cleanup warning from an existing HTTP-error test. Model weights are not required for these checks. Real inference, voice recording, calendar-account sync, notification delivery, and hardware-specific quick settings still require manual integration checks with the chosen services and hardware.

## Earlier standalone validation — 2026-09-30

The repository was validated on 2026-09-30 with Python 3.12 and GNOME Shell 46.

- 14 Python tests passed: configuration, context budgeting, a real loopback HTTP connection to a mock completion server, streamed/non-streamed responses, model selection, authentication, incomplete streams, redirects, tool-call rejection, CLI protocol, and isolated install/update/uninstall, image progress parsing, real subprocess image protocol, failure handling, and durable worker completion after frontend exit.
- 54 native GNOME checks passed in a separate headless Wayland session: top-panel icon clicks, outside-click/Escape dismissal, hidden background completion without focus stealing, search, keyboard navigation, multi-turn rendering, retained drafts, resume, streamed failure/reset handling, read-position preservation, image request routing, progress rendering, saved-image previews, image retry states, and lifecycle cleanup.
- 14 image-routing cases passed, including the exact realistic-landscape request, multiple visual modifiers, Spanish requests, and questions/code requests that remain in text chat. The native search-bar path also verifies the exact request routes to the image bridge.
- JavaScript syntax, JSON files, documentation links, and distribution archive contents were verified.
- README screenshots show the actual GNOME widget with deterministic test messages.

A separate real image integration check used the existing personal Z-Image-Turbo runner at 1024×1024 and 8 steps. It streamed all 8 denoising steps, decoded 49 tiles, saved a PNG, and verified exact Local AI/companion restoration before emitting completion. The runner reported image-generation time of 312.49s. This hardware check does not bundle or install the personal GPU-restoration runner in the portable repository.

The automated suites do not run a real LLM or validate every server/model combination. The example provider configurations follow upstream documentation. Voice transcription and microphone/GPU combinations require manual testing with the chosen hardware and models. That earlier run covered GNOME 46; the update above adds tested GNOME 50 support for standalone search.

To reproduce the checks, use the Development commands in the README. Temporary native test outputs are excluded from Git.
