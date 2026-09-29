#!/usr/bin/env python3
"""Build a GNOME extension archive containing only runtime files."""
from pathlib import Path
import zipfile

root = Path(__file__).resolve().parents[1]
out = root / 'dist/desktop-app-search@local.shell-extension.zip'
out.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(out, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
    archive.write(root / 'LICENSE', 'LICENSE')
    for path in sorted((root / 'extension').rglob('*')):
        if path.is_file() and path.suffix in {'.js', '.css', '.json', '.py'} and '__pycache__' not in path.parts:
            archive.write(path, path.relative_to(root / 'extension'))
print(out)
