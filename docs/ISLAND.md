# Island Panel

Island Panel is the GNOME Shell 50 panel companion to Desktop App Search. It runs inside Shell, sharing GNOME's native widgets rather than starting another panel process.

## Install, update, and remove

From the repository root, run without sudo:

```bash
python3 scripts/install.py
python3 scripts/install.py --island
```

Log out and back in, then enable `desktop-app-search@local` and `island-panel@zaheen.local` with `gnome-extensions enable UUID`. Enable search first. The installers copy files only; they do not change the running session's enabled-extension list. Use `--dry-run` to inspect destinations without writing anything.

| Component | Source | User installation | Metadata |
| --- | --- | --- | --- |
| Search | `extension/` | `$XDG_DATA_HOME/gnome-shell/extensions/desktop-app-search@local/` | GNOME 46, 50 |
| Island | `island-panel/` | `$XDG_DATA_HOME/gnome-shell/extensions/island-panel@zaheen.local/` | GNOME 50 |

`XDG_DATA_HOME` defaults to `~/.local/share`. Search settings live under `$XDG_CONFIG_HOME/desktop-app-search/config.json`, defaulting to `~/.config/desktop-app-search/config.json`. Installing the island does not create or change these settings. Updates back up the replaced island under `$XDG_DATA_HOME/desktop-app-search/backups/island-panel@zaheen.local/TIMESTAMP/`. Search updates retain their existing backup location.

The companion uses the same UUID as the original personal island. An existing island installation is backed up and replaced. The public search UUID differs from the personal search UUID: disable the personal search copy, install the public search, and configure it using the README's portable examples. The personal backend and tool gateway are not imported.

`python3 scripts/package.py` builds two independent extension ZIPs with metadata at the archive root, runtime assets, and the MIT license. The island archive includes `island.wasm` and the search, plug, and charging icons. Install each desired ZIP with `gnome-extensions install --force PATH_TO_ZIP`, then log out/back in and enable it.

Disable the island before removing its files:

```bash
gnome-extensions disable island-panel@zaheen.local
python3 scripts/uninstall.py --island
```

Search remains installed, along with its configuration, voice environment, models, and backups. Disabling the island restores the original clock, quick settings, media/notification positions, styles, and search icon. To roll back an island update, disable it, restore the extension files from its backup directory to its installation directory, and log out/back in before re-enabling.

## Interaction and appearance

The 180 × 26 island combines search and Wi-Fi to the left of the centered 24-hour clock, with power and battery on the right. A transparent 32-pixel panel reserves space above maximized windows.

| Control | Contents |
| --- | --- |
| Search | App and file search and local AI, with Activities as a fallback |
| Wi-Fi | Nearby networks supplied by GNOME and NetworkManager |
| Clock | Native calendar and events from connected accounts |
| Battery | Native quick settings and battery details |

Hover opens a popup. Moving away dismisses hover-opened popups after a short delay. Typing, clicking search, or using Enter or Space on the focused search control keeps it open until dismissed. Wi-Fi scans run while its view is open. The plug indicates external power and the lightning bolt indicates charging.

## Implementation and limits

The Rust code in `island-panel/src/` implements interaction and layout. The GJS adapter loads it from `island.wasm` and provides access to GNOME Shell widgets. To rebuild the checked-in binary, install Rust and run `rustup target add wasm32-unknown-unknown`, then run `scripts/build-island.sh` from the repository root. The packaged extension runs without a Rust installation.

This integration uses private GNOME Shell widget fields and private methods of the bundled search extension. Treat the two components as a matched source release. GNOME API changes require native tests, not just editing version metadata. Island Panel is not declared compatible with GNOME 46, 47, 48, or 49. Other extensions that relocate the clock, quick settings, or panel can conflict. Multi-monitor and non-default scale configurations need further manual validation.

The stock GNOME theme is sufficient. The original personal desktop used a separate theme; it is not packaged here. Accounts, connected calendars, notifications, network settings, inference engines, and model weights are not created by the island. Available sound, brightness, Bluetooth, and network controls depend on GNOME services and hardware. Fullscreen and window decorations follow the existing desktop behavior.

## Reproduce native checks and captures

```bash
python3 tests/run-island-smoke.py
```

Requires GNOME Shell 50, `dbus-run-session`, and Python with PyGObject/GTK 4 for the maximized-window check. It creates a temporary extension directory and settings backend, starts a headless Wayland session with the stock theme, and reads source from this repository. It does not enable or modify extensions in your live desktop session.

`qa/island/report.json` records results; PNGs and logs stay under ignored `qa/island/`. Tests cover layout, expansion/clipping, hover ownership, asynchronous application results, conversation rendering, battery states, privacy-indicator handling, maximized-window spacing, and disable/re-enable restoration. Battery threshold/charging fixtures and conversation replies are simulated; screenshots anonymize network subtitles and disable external search providers. Real AI generation, transcription, calendar accounts, notification delivery, and hardware toggles require their own integration checks.
