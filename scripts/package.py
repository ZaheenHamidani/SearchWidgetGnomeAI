#!/usr/bin/env python3
"""Build separate, runtime-only GNOME archives for search and the optional island."""
from pathlib import Path
import zipfile

root = Path(__file__).resolve().parents[1]
for directory, uuid in [('extension', 'desktop-app-search@local'),
                        ('island-panel', 'island-panel@desktop-app-search')]:
    out = root / 'dist' / f'{uuid}.shell-extension.zip'
    out.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(out, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        archive.write(root / 'LICENSE', 'LICENSE')
        for path in sorted((root / directory).rglob('*')):
            if path.is_file() and path.suffix in {'.js', '.css', '.json', '.py', '.svg', '.wasm'} and '__pycache__' not in path.parts:
                archive.write(path, path.relative_to(root / directory))
    print(out)
