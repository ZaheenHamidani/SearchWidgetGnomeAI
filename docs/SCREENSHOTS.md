# Screenshot gallery

The island captures below show this repository running in a separate GNOME Shell 50 Wayland session with the stock dark theme and teal accent, at 1280×800. No separate theme is required. External search providers are disabled to exclude personal file paths; network subtitles use sample labels. Conversation text is a deterministic UI-test response. Battery charging and threshold images use simulated UPower states. These are native UI captures, not design mockups.

## Compact desktop island

Search, clock, and battery share a centered surface while the surrounding panel is transparent.

![Compact island](images/island-desktop.png)

## Application search

The surface grows around results and retains the input and keyboard guidance.

![Application search](images/island-search.png)

## Local AI conversation

The reply composer stays beneath the conversation. This demonstration uses a simulated reply, without running a model.

![Conversation and reply composer](images/island-conversation.png)

## Calendar

GNOME's calendar and selected-day event area stay together. This isolated session has no connected calendar accounts.

![Calendar](images/island-calendar.png)

## System controls

Native quick settings, media, and notifications occupy the expanded controls surface. Available toggles depend on hardware and services; this session has no notifications or active media.

![System controls](images/island-controls.png)

## Charging and battery thresholds

The clock stays centered while the lightning bolt appears beside the gauge. These states are simulated for reproducible visual checks.

![Charging at 57 percent](images/island-charging.png)

| Amber at 40% | Red at 20% |
| --- | --- |
| ![Amber battery](images/island-battery-40.png) | ![Red battery](images/island-battery-20.png) |

## Standalone search

The original standalone GNOME 46 test captures remain available. They show deterministic search/chat/image-progress fixtures and the standalone palette, rather than the island layout.

![Standalone search](images/search.png)

![Standalone conversation](images/conversation.png)

![Optional image progress](images/image-progress.png)

To regenerate island captures, run `python3 tests/run-island-smoke.py` on GNOME 50 and review `qa/island/*.png` before copying selected images into `docs/images/`. Source and evidence are described in [VALIDATION.md](VALIDATION.md).
