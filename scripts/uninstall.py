#!/usr/bin/env python3
"""Remove only this extension's installed files; retain configuration, models, and backups."""
import argparse
import json
from pathlib import Path
import shutil
from install import UUID, locations


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()
    data, _ = locations()
    target = data / 'gnome-shell/extensions' / UUID
    if target.is_symlink():
        raise SystemExit('Refusing to remove a symlink; manage it explicitly.')
    if not target.exists():
        print('Extension is not installed.')
        return
    if json.loads((target / 'metadata.json').read_text()).get('uuid') != UUID:
        raise SystemExit('Directory is not this extension; nothing removed.')
    print(f'Remove: {target}')
    if not args.dry_run:
        shutil.rmtree(target)
        print('Removed. Config, voice environment, cached models, and backups were retained.')
        print('If the extension is still running, log out and back in.')


if __name__ == '__main__':
    main()
