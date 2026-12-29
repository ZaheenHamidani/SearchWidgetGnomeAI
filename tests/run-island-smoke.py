#!/usr/bin/env python3
"""Verify repository search + Island Panel in an isolated, stock GNOME 50 session."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

source = Path(__file__).resolve().parents[1]
if not subprocess.check_output(['gnome-shell', '--version'], text=True).split()[-1].startswith('50.'):
    raise SystemExit('Island checks require GNOME Shell 50.')
out = source / 'qa/island'
out.mkdir(parents=True, exist_ok=True)
shutil.copy2(source / 'tests/island-window.py', out / 'window.py')
with tempfile.TemporaryDirectory(prefix='island-panel-qa-') as temp:
    root = Path(temp)
    for directory in ('data', 'config', 'cache', 'runtime'):
        (root / directory).mkdir(mode=0o700)
    extensions = root / 'data/gnome-shell/extensions'
    for directory, uuid in [('extension', 'desktop-app-search@local'),
                            ('island-panel', 'island-panel@desktop-app-search')]:
        shutil.copytree(source / directory, extensions / uuid)
    driver = extensions / 'island-qa@local'
    driver.mkdir()
    shutil.copy2(source / 'tests/island-smoke.js', driver / 'extension.js')
    (driver / 'metadata.json').write_text(json.dumps({'uuid': driver.name, 'name': 'Island QA',
        'description': 'Isolated verification', 'shell-version': ['50']}))
    env = os.environ.copy()
    env.update(HOME=str(root), XDG_DATA_HOME=str(root / 'data'), XDG_CONFIG_HOME=str(root / 'config'),
        XDG_CACHE_HOME=str(root / 'cache'), XDG_RUNTIME_DIR=str(root / 'runtime'),
        GSETTINGS_BACKEND='keyfile', GDK_BACKEND='wayland', GNOME_SHELL_SESSION_MODE='user',
        LIBGL_ALWAYS_SOFTWARE='1', ISLAND_QA_OUTPUT=str(out))
    for key in ('DISPLAY', 'WAYLAND_DISPLAY', 'DBUS_SESSION_BUS_ADDRESS', 'DESKTOP_APP_SEARCH_CONFIG'):
        env.pop(key, None)
    enabled = ['desktop-app-search@local', 'island-panel@desktop-app-search', 'island-qa@local']
    for schema, key, value in [('org.gnome.shell', 'enabled-extensions', str(enabled)),
        ('org.gnome.desktop.search-providers', 'disable-external', 'true'),
        ('org.gnome.desktop.interface', 'accent-color', 'teal'),
        ('org.gnome.desktop.interface', 'color-scheme', 'prefer-dark'),
        ('org.gnome.desktop.background', 'picture-uri', ''),
        ('org.gnome.desktop.background', 'picture-uri-dark', ''),
        ('org.gnome.desktop.background', 'primary-color', '#202331')]:
        subprocess.run(['gsettings', 'set', schema, key, value], env=env, check=True)
    (out / 'report.json').unlink(missing_ok=True)
    with (out / 'shell.log').open('w') as log:
        try:
            subprocess.run(['dbus-run-session', '--', 'gnome-shell', '--headless', '--wayland',
                '--no-x11', '--virtual-monitor=1280x800', '--mode=user'],
                env=env, stdout=log, stderr=subprocess.STDOUT, timeout=45)
        except subprocess.TimeoutExpired:
            pass
    report = out / 'report.json'
    if not report.exists():
        print((out / 'shell.log').read_text()[-5000:])
        raise SystemExit(1)
    data = json.loads(report.read_text())
    errors = [line for line in (out / 'shell.log').read_text().splitlines()
              if 'Gjs-CRITICAL' in line or 'JS ERROR' in line]
    if errors:
        data.update(ok=False, shell_errors=errors)
        report.write_text(json.dumps(data, indent=2))
    print(json.dumps(data, indent=2))
    raise SystemExit(0 if data.get('ok') else 1)
