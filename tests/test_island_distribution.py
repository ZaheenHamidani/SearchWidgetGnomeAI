"""Check optional installation isolation and independently installable archives."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[1]

class IslandDistributionTests(unittest.TestCase):
    def test_island_update_uninstall_preserves_search_and_config(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            env = dict(os.environ, XDG_DATA_HOME=str(root/'data'), XDG_CONFIG_HOME=str(root/'config'))
            def run(script, *args):
                return subprocess.run([sys.executable, str(ROOT/'scripts'/script), *args],
                                      env=env, check=True, capture_output=True)
            run('install.py', '--island', '--dry-run')
            self.assertFalse((root/'data').exists())
            run('install.py')
            settings = root/'config/desktop-app-search/config.json'
            settings.write_text('{"ai":{"model":"preserve-model"}}')
            run('install.py', '--island')
            run('install.py', '--island')
            extensions = root/'data/gnome-shell/extensions'
            island = extensions/'island-panel@desktop-app-search'
            self.assertTrue((island/'island.wasm').is_file())
            self.assertEqual(json.loads((island/'metadata.json').read_text())['shell-version'], ['50'])
            self.assertEqual(len(list((root/'data/desktop-app-search/backups/island-panel@desktop-app-search').iterdir())), 1)
            run('uninstall.py', '--island')
            self.assertFalse(island.exists())
            self.assertTrue((extensions/'desktop-app-search@local/backend/bridge.py').is_file())
            self.assertEqual(json.loads(settings.read_text())['ai']['model'], 'preserve-model')

    def test_archives_have_matching_uuid_and_runtime_assets(self):
        subprocess.run([sys.executable, str(ROOT/'scripts/package.py')], check=True, capture_output=True)
        for uuid in ['desktop-app-search@local', 'island-panel@desktop-app-search']:
            with zipfile.ZipFile(ROOT/'dist'/f'{uuid}.shell-extension.zip') as archive:
                self.assertEqual(json.loads(archive.read('metadata.json'))['uuid'], uuid)
                self.assertIn('LICENSE', archive.namelist())
                self.assertIn('extension.js', archive.namelist())
                self.assertFalse(any('qa/' in name or '__pycache__' in name for name in archive.namelist()))
                if uuid.startswith('island'):
                    self.assertIn('island.wasm', archive.namelist())
                    self.assertIn(b'desktop-app-search@local', archive.read('island.wasm'))
                    self.assertNotIn(b'desktop-app-search@zaheen.local', archive.read('island.wasm'))
