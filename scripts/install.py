#!/usr/bin/env python3
"""Install the extension for the current user; preserve existing config and back up updates."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import tempfile

ROOT = Path(__file__).resolve().parents[1]
UUID = 'desktop-app-search@local'


def locations():
    data = Path(os.environ.get('XDG_DATA_HOME', Path.home() / '.local/share')).expanduser()
    config = Path(os.environ.get('XDG_CONFIG_HOME', Path.home() / '.config')).expanduser()
    return data, config


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()
    if os.geteuid() == 0:
        raise SystemExit('Run this installer as your desktop user, without sudo.')
    data, config = locations()
    target = data / 'gnome-shell/extensions' / UUID
    settings = config / 'desktop-app-search/config.json'
    print(f'Extension: {target}\nConfig: {settings}')
    if args.dry_run:
        print('Dry run: no files changed. Existing config will be preserved.')
        return
    if target.is_symlink():
        raise SystemExit('Refusing to replace a symlink. Remove or relocate it explicitly first.')
    if target.exists() and json.loads((target / 'metadata.json').read_text()).get('uuid') != UUID:
        raise SystemExit('Existing directory is not this extension; no files changed.')
    target.parent.mkdir(parents=True, exist_ok=True)
    staging = Path(tempfile.mkdtemp(prefix='.desktop-app-search-', dir=target.parent))
    backup = None
    try:
        shutil.copytree(ROOT / 'extension', staging, dirs_exist_ok=True,
                        ignore=shutil.ignore_patterns('__pycache__', '*.pyc'))
        shutil.copy2(ROOT / 'LICENSE', staging / 'LICENSE')
        if target.exists():
            stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
            backup = data / 'desktop-app-search/backups' / stamp
            backup.parent.mkdir(parents=True, exist_ok=True)
            target.rename(backup)
        try:
            staging.rename(target)
        except OSError:
            if backup is not None:
                backup.rename(target)
            raise
    finally:
        if staging.exists():
            shutil.rmtree(staging)
    settings.parent.mkdir(parents=True, exist_ok=True)
    try:
        with settings.open('x') as output:
            output.write((ROOT / 'config/config.example.json').read_text())
        settings.chmod(0o600)
        print('Created default config. Edit it to select your local server and model.')
    except FileExistsError:
        print('Existing config preserved.')
    if backup:
        print(f'Previous extension backed up to: {backup}')
    print(f'Log out and back in, then run: gnome-extensions enable {UUID}')
    print('No server was started and the running desktop extension was not reloaded.')


if __name__ == '__main__':
    main()
