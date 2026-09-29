#!/usr/bin/env bash
set -euo pipefail
if [[ ${EUID} -eq 0 ]]; then
    echo 'Run without sudo, as your desktop user.' >&2
    exit 1
fi
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
venv="${XDG_DATA_HOME:-${HOME}/.local/share}/desktop-app-search/voice-venv"
python3 -m venv "$venv"
"$venv/bin/python" -m pip install -r "$script_dir/../requirements-voice.txt"
printf '%s\n' 'Voice dependencies installed. Set voice.enabled=true in your config, then log out and back in.'
