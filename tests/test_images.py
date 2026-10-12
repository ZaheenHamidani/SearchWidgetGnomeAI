import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

BRIDGE = Path(__file__).resolve().parents[1] / 'extension/backend/image_bridge.py'
spec = importlib.util.spec_from_file_location('image_bridge', BRIDGE)
images = importlib.util.module_from_spec(spec)
spec.loader.exec_module(images)


class ImageTests(unittest.TestCase):
    def test_real_progress_format_separates_loading_sampling_and_tiles(self):
        progress = images.Progress(8)
        self.assertIsNone(progress.parse('|########| 8/8 - 12.30MB/s'))
        update = progress.parse('|====>    | 4/8 - 30.00s/it\x1b[K')
        self.assertEqual(update['fraction'], .5)
        self.assertIn('2m 00s sampling left', update['text'])
        self.assertEqual(progress.parse('|==> | 2/8 - 32.0s/it')['fraction'], .5)
        self.assertEqual(progress.parse('[INFO] decoding 1 latents')['fraction'], .9)
        self.assertIn('Tile 4/49', progress.parse('|==> | 4/49 - 2.0it/s')['text'])
        self.assertEqual(progress.parse('Restoring exact Local AI launcher')['fraction'], .98)
        self.assertIsNone(progress.parse('|==> | 8/8 - 30.0s/it'))

    def setup_runner(self, root, delay=.1, fail=False):
        runner = root / 'runner.py'
        runner.write_text('''import argparse, pathlib, struct, time, zlib
p = argparse.ArgumentParser()
p.add_argument('--prompt'); p.add_argument('--steps', type=int); p.add_argument('--output')
a = p.parse_args()
print('Preparing GPU', flush=True)
time.sleep(DELAY)
for i in range(1, a.steps + 1):
    print(f'\\r|====> | {i}/{a.steps} - 0.10s/it', end='', flush=True)
print('\\n[INFO] decoding 1 latents', flush=True)
print('\\r|==> | 1/1 - 2.0it/s', end='', flush=True)
if FAIL: raise SystemExit(7)
def chunk(k,d): return struct.pack('>I',len(d))+k+d+struct.pack('>I',zlib.crc32(k+d))
png = b'\\x89PNG\\r\\n\\x1a\\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',1,1,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(b'\\0\\xaa\\xbb\\xcc'))+chunk(b'IEND',b'')
pathlib.Path(a.output).write_bytes(png)
print('\\nRestoring exact Local AI launcher', flush=True)
time.sleep(.1)
print('Restoration verified', flush=True)
'''.replace('DELAY', repr(delay)).replace('FAIL', repr(fail)))
        config = {'enabled': True, 'command': [sys.executable, str(runner)], 'steps': 8,
                  'output_directory': str(root / 'output'), 'timeout_seconds': 30}
        settings = root / 'config.json'
        settings.write_text(json.dumps({'image': config}))
        env = dict(os.environ, XDG_CACHE_HOME=str(root / 'cache'))
        return [sys.executable, str(BRIDGE), '--config', str(settings)], env

    def test_subprocess_protocol_eight_steps_saved_image_and_restore_before_done(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            args, env = self.setup_runner(root)
            result = subprocess.run(args, input=json.dumps({'prompt': 'a lighthouse; $(touch injected)'}),
                                    text=True, capture_output=True, env=env, timeout=10, check=True)
            events = [json.loads(line) for line in result.stdout.splitlines()]
            self.assertEqual(events[-1]['type'], 'done')
            image = next(e for e in events if e['type'] == 'image')
            self.assertEqual(image['steps'], 8)
            self.assertEqual(images.png_dimensions(Path(image['path'])), (1, 1))
            self.assertFalse((root / 'injected').exists())
            self.assertTrue(any('Step 8/8' in e.get('text', '') for e in events))
            self.assertLess(next(i for i,e in enumerate(events) if 'Restoring' in e.get('text','')),
                            next(i for i,e in enumerate(events) if e['type'] == 'image'))

    def test_frontend_exit_does_not_interrupt_worker_and_overlap_is_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            args, env = self.setup_runner(root, delay=1)
            follower = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                        stderr=subprocess.PIPE, text=True, env=env)
            follower.stdin.write(json.dumps({'prompt': 'test'})); follower.stdin.close()
            self.assertEqual(json.loads(follower.stdout.readline())['type'], 'progress')
            overlap = subprocess.run(args, input=json.dumps({'prompt': 'second'}), env=env,
                                     text=True, capture_output=True, timeout=5)
            self.assertIn('Another image is generating', overlap.stdout)
            follower.kill(); follower.wait()
            follower.stdout.close(); follower.stderr.close()
            deadline = time.monotonic() + 5
            while not list((root / 'output').glob('*.png')) and time.monotonic() < deadline:
                time.sleep(.1)
            jobs = root / 'cache/desktop-app-search/image-jobs'
            while len(list(jobs.glob('*/finished'))) < 2 and time.monotonic() < deadline:
                time.sleep(.1)
            self.assertEqual(len(list(jobs.glob('*/finished'))), 2)
            self.assertEqual(len(list((root / 'output').glob('*.png'))), 1)
            self.assertTrue(any('Restoration verified' in p.read_text() for p in jobs.glob('*/runner.log')))

    def test_runner_failure_and_invalid_config_are_reported(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            args, env = self.setup_runner(root, fail=True)
            result = subprocess.run(args, input=json.dumps({'prompt':'test'}), env=env,
                                    capture_output=True, text=True, timeout=10)
            events = [json.loads(line) for line in result.stdout.splitlines()]
            self.assertEqual(events[-1]['type'], 'error')
            self.assertFalse(any(e['type'] == 'image' for e in events))
        for cfg in [{'enabled':True}, {'enabled':False,'command':'sh'}]:
            with self.assertRaises(ValueError):
                images.validate_config(cfg)


if __name__ == '__main__':
    unittest.main()
