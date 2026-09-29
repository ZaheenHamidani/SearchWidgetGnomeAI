#!/usr/bin/env python3
"""Exercise the widget in an isolated headless GNOME session, never the user's session."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

source = Path(__file__).resolve().parents[1]
root = Path(tempfile.mkdtemp(prefix='desktop-search-qa-'))
for name in ('data', 'config', 'cache', 'runtime'):
    (root / name).mkdir(mode=0o700)
extensions = root / 'data/gnome-shell/extensions'
target = extensions / 'desktop-app-search@local'
target.mkdir(parents=True)
shutil.copytree(source / 'extension', target, dirs_exist_ok=True)
driver = extensions / 'desktop-search-qa@local'
driver.mkdir()
(driver / 'metadata.json').write_text(json.dumps({'uuid': driver.name, 'name': 'Isolated widget QA', 'description': 'Temporary smoke test', 'shell-version': ['46'], 'version': 1}))
shutil.copy2(source / 'tests/runtime-smoke.js', driver / 'extension.js')
env = os.environ.copy()
env.update(XDG_DATA_HOME=str(root / 'data'), XDG_CONFIG_HOME=str(root / 'config'), XDG_CACHE_HOME=str(root / 'cache'), XDG_RUNTIME_DIR=str(root / 'runtime'), GSETTINGS_BACKEND='keyfile', GNOME_SHELL_SESSION_MODE='user', LIBGL_ALWAYS_SOFTWARE='1', DESKTOP_SEARCH_QA_OUTPUT=str(source / 'qa'))
for key in ('DBUS_SESSION_BUS_ADDRESS', 'WAYLAND_DISPLAY', 'DISPLAY'):
    env.pop(key, None)
subprocess.run(['gsettings', 'set', 'org.gnome.shell', 'enabled-extensions', "['desktop-app-search@local', 'desktop-search-qa@local']"], env=env, check=True)
subprocess.run(['gsettings', 'set', 'org.gnome.desktop.interface', 'enable-animations', 'false'], env=env, check=True)
subprocess.run(['gsettings', 'set', 'org.gnome.desktop.background', 'picture-uri', ''], env=env, check=True)
subprocess.run(['gsettings', 'set', 'org.gnome.desktop.background', 'primary-color', '#202331'], env=env, check=True)
(source / 'qa').mkdir(exist_ok=True)
(source / 'qa/report.json').unlink(missing_ok=True)
with (source / 'qa/gnome-shell.log').open('w') as log:
    try:
        result = subprocess.run(['dbus-run-session', '--', 'gnome-shell', '--headless', '--wayland', '--no-x11', '--virtual-monitor=1280x800', '--mode=user'], env=env, stdout=log, stderr=subprocess.STDOUT, timeout=45)
    except subprocess.TimeoutExpired:
        print('GNOME test timed out; see qa/gnome-shell.log')
report = source / 'qa/report.json'
if report.exists():
    print(report.read_text())
    raise SystemExit(0 if json.loads(report.read_text())['ok'] else 1)
print((source / 'qa/gnome-shell.log').read_text()[-7000:])
raise SystemExit(1)
