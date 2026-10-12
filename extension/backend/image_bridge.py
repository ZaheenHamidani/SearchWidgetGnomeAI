#!/usr/bin/env python3
"""Stream real sd-cli progress via a durable job; frontend exit never interrupts restoration."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import selectors
import signal
import struct
import subprocess
import sys
import time
import uuid


def validate_config(config):
    if not isinstance(config, dict):
        raise ValueError('image must be an object.')
    if not isinstance(config.get('enabled'), bool):
        raise ValueError('image.enabled must be true or false.')
    command = config.get('command')
    if not isinstance(command, list) or any(not isinstance(x, str) or not x for x in command):
        raise ValueError('image.command must be an array of executable/argument strings.')
    if config['enabled'] and not command:
        raise ValueError('Configure image.command with your local image runner.')
    for key, low, high in [('steps', 1, 100), ('timeout_seconds', 30, 3600)]:
        value = config.get(key)
        if type(value) is not int or not low <= value <= high:
            raise ValueError(f'image.{key} must be an integer between {low} and {high}.')
    if not isinstance(config.get('output_directory'), str) or not config['output_directory']:
        raise ValueError('image.output_directory must be a path.')


class Progress:
    def __init__(self, steps):
        self.steps = steps
        self.phase = 'loading'
        self.fraction = 0

    def parse(self, line):
        line = re.sub(r'\x1b\[[0-9;]*[A-Za-z]', '', line)
        if 'Restoring exact Local AI' in line:
            self.phase, self.fraction = 'restoring', .98
            return {'fraction': .98, 'text': 'Restoring Local AI…'}
        if re.search(r'decoding \d+ latents', line):
            self.phase, self.fraction = 'decoding', .90
            return {'fraction': .90, 'text': 'Finishing image · Decoding pixels…'}
        match = re.search(r'\|\s+(\d+)/(\d+)\s+-\s+([\d.]+)(s/it|it/s)', line)
        if not match or self.phase == 'restoring':
            return None  # Tensor-loading byte counters are not denoising steps.
        step, total, speed, unit = match.groups()
        step, total, speed = int(step), int(total), float(speed)
        if total <= 0 or not 0 <= step <= total:
            return None
        if self.phase == 'decoding':
            fraction = .90 + .07 * step / total
            text = f'Finishing image · Tile {step}/{total}'
        elif total == self.steps:
            self.phase = 'sampling'
            fraction = .10 + .80 * step / total
            text = f'Generating image · Step {step}/{total}'
            if speed > 0 and step < total:
                seconds = round((total - step) * (speed if unit == 's/it' else 1 / speed))
                text += f' · ~{seconds // 60}m {seconds % 60:02d}s sampling left'
        else:
            return None
        self.fraction = max(self.fraction, fraction)
        return {'fraction': self.fraction, 'text': text}


def png_dimensions(path):
    with path.open('rb') as source:
        header = source.read(24)
    if len(header) != 24 or header[:8] != b'\x89PNG\r\n\x1a\n' or header[12:16] != b'IHDR':
        raise ValueError('The runner did not produce a PNG image.')
    width, height = struct.unpack('>II', header[16:24])
    if not 1 <= width <= 16384 or not 1 <= height <= 16384:
        raise ValueError('Invalid image dimensions.')
    return width, height


def work(job):
    payload = json.loads((job / 'request.json').read_text())
    cfg, prompt = payload['config'], payload['prompt']
    with (job / 'events.jsonl').open('a', buffering=1) as events:
        def emit(kind, **data):
            events.write(json.dumps({'type': kind, **data}, ensure_ascii=False) + '\n')
        try:
            with (job.parent / 'generation.lock').open('a') as lock:
                try:
                    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    raise RuntimeError('Another image is generating. Wait for it to finish, then retry.')
                output_dir = Path(cfg['output_directory']).expanduser().resolve()
                output_dir.mkdir(parents=True, exist_ok=True)
                image = output_dir / f'z-image-{time.strftime("%Y%m%d-%H%M%S")}-{job.name[:8]}.png'
                args = [os.path.expanduser(x) for x in cfg['command']]
                args += ['--prompt', prompt, '--steps', str(cfg['steps']), '--output', str(image)]
                emit('progress', fraction=0, text=f'Preparing Z-Image · {cfg["steps"]} steps…')
                proc = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                        start_new_session=True)
                tracker, pending, start, timed_out = Progress(cfg['steps']), b'', time.monotonic(), False
                with selectors.DefaultSelector() as selector, (job / 'runner.log').open('wb') as log:
                    selector.register(proc.stdout, selectors.EVENT_READ)
                    while selector.get_map():
                        if not timed_out and time.monotonic() - start > cfg['timeout_seconds']:
                            # Signal the wrapper, allowing its finally block to restore the GPU services.
                            proc.send_signal(signal.SIGTERM)
                            timed_out = True
                            emit('progress', fraction=tracker.fraction, text='Generation timed out · Restoring services…')
                        for key, _ in selector.select(.5):
                            chunk = os.read(key.fileobj.fileno(), 8192)
                            if not chunk:
                                selector.unregister(key.fileobj)
                                break
                            log.write(chunk)
                            pending += chunk
                            records = re.split(rb'[\r\n]', pending)
                            pending = records.pop()
                            for record in records:
                                update = tracker.parse(record.decode('utf-8', errors='replace'))
                                if update:
                                    emit('progress', **update)
                            pending = pending[-16384:]
                code = proc.wait()
                if code or timed_out:
                    raise RuntimeError(f'Image generation failed (exit {code}). Details: {job / "runner.log"}')
                width, height = png_dimensions(image)
                # Completion only after the existing runner has restored Local AI successfully.
                emit('image', path=str(image), width=width, height=height, steps=cfg['steps'])
                emit('done', response=f'Generated image · {cfg["steps"]} steps · {width} × {height}',
                     history_used=[])
        except Exception as error:
            emit('error', error=str(error))
        finally:
            (job / 'finished').touch()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', type=Path)
    parser.add_argument('--worker', type=Path)
    args = parser.parse_args()
    if args.worker:
        work(args.worker)
        return
    try:
        if args.config:
            config = json.loads(args.config.read_text())['image']
        else:
            from bridge import load_config
            config = load_config()['image']
        validate_config(config)
        if not config['enabled']:
            raise ValueError('Local image generation is disabled. Configure the image section first.')
        payload = json.load(sys.stdin)
        prompt = payload.get('prompt')
        if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 16000:
            raise ValueError('Enter an image description of up to 16,000 characters.')
        root = Path(os.environ.get('XDG_CACHE_HOME', Path.home() / '.cache')) / 'desktop-app-search/image-jobs'
        job = root / uuid.uuid4().hex
        job.mkdir(parents=True, mode=0o700)
        (job / 'request.json').write_text(json.dumps({'config': config, 'prompt': prompt}))
        with (job / 'worker.log').open('ab') as log:
            worker = subprocess.Popen([sys.executable, str(Path(__file__).resolve()), '--worker', str(job)],
                                      stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True)
        # This follower can be killed with the extension; the durable worker finishes/restores independently.
        while not (job / 'events.jsonl').exists():
            if worker.poll() is not None:
                raise RuntimeError(f'Image worker could not start. Details: {job / "worker.log"}')
            time.sleep(.1)
        with (job / 'events.jsonl').open() as events:
            while True:
                line = events.readline()
                if line:
                    sys.stdout.write(line)
                    sys.stdout.flush()
                elif (job / 'finished').exists():
                    break
                elif worker.poll() is not None:
                    raise RuntimeError(f'Image worker exited unexpectedly. Details: {job / "worker.log"}')
                else:
                    time.sleep(.1)
    except BrokenPipeError:
        pass
    except Exception as error:
        print(json.dumps({'type': 'error', 'error': str(error)}), flush=True)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
