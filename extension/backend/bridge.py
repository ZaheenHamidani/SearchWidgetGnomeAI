#!/usr/bin/env python3
"""Portable chat/voice bridge. Chat uses only the Python standard library."""
import argparse
import copy
import ipaddress
import json
import math
import os
from pathlib import Path
import sys
import urllib.error
import urllib.parse
import urllib.request
from image_bridge import validate_config as validate_image_config

HERE = Path(__file__).resolve().parent


def config_path():
    explicit = os.environ.get('DESKTOP_APP_SEARCH_CONFIG')
    if explicit:
        return Path(explicit).expanduser()
    return Path(os.environ.get('XDG_CONFIG_HOME', Path.home() / '.config')) / 'desktop-app-search/config.json'


def load_config(path=None):
    defaults = json.loads((HERE / 'config.json').read_text())
    explicit_path = path is not None or bool(os.environ.get('DESKTOP_APP_SEARCH_CONFIG'))
    path = Path(path) if path is not None else config_path()
    if path.exists():
        supplied = json.loads(path.read_text())
        if not isinstance(supplied, dict) or supplied.keys() - defaults.keys():
            raise ValueError('Config must contain only ai, voice, widget, and image sections.')
        for section, values in supplied.items():
            if not isinstance(values, dict) or values.keys() - defaults[section].keys():
                raise ValueError(f'Unknown setting or invalid section: {section}')
            defaults[section].update(values)
    elif explicit_path:
        raise ValueError(f'Config file does not exist: {path}')
    validate(defaults)
    return defaults


def validate(config):
    validate_image_config(config['image'])
    ai, voice, widget = (config[name] for name in ('ai', 'voice', 'widget'))
    for group, key in [(ai, 'base_url'), (ai, 'model'), (ai, 'api_key_env'), (ai, 'system_prompt'),
                       (voice, 'model'), (voice, 'device'), (voice, 'compute_type'), (voice, 'input_source')]:
        if not isinstance(group[key], str):
            raise ValueError(f'{key} must be a string.')
    for group, key in [(ai, 'allow_remote'), (ai, 'stream'), (voice, 'enabled')]:
        if not isinstance(group[key], bool):
            raise ValueError(f'{key} must be true or false.')
    limits = [(ai, 'temperature', 0, 2, False), (ai, 'top_p', 0, 1, False),
              (ai, 'max_tokens', 1, 1048576, True), (ai, 'timeout_seconds', 1, 3600, False),
              (ai, 'history_turns', 0, 1000, True), (ai, 'history_characters', 0, 10000000, True),
              (voice, 'cpu_threads', 1, 256, True), (voice, 'beam_size', 1, 20, True),
              (voice, 'max_seconds', 1, 600, True), (widget, 'width', 360, 1400, True),
              (widget, 'top_offset', 0, 300, True), (widget, 'results_height', 100, 1000, True),
              (widget, 'conversation_height', 100, 1000, True)]
    for group, key, low, high, integer in limits:
        value = group[key]
        if (isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value)
                or integer and not isinstance(value, int) or not low <= value <= high):
            raise ValueError(f'{key} must be {"an integer" if integer else "a number"} between {low} and {high}.')
    if voice['language'] is not None and not isinstance(voice['language'], str):
        raise ValueError('voice.language must be null or a language code.')
    url = urllib.parse.urlsplit(ai['base_url'])
    if (url.scheme not in ('http', 'https') or not url.hostname or url.username or url.password
            or url.query or url.fragment):
        raise ValueError('base_url must be an HTTP(S) API URL without credentials, query, or fragment.')
    _ = url.port  # Validate a supplied port before reporting a valid configuration.
    # Only explicit loopback addresses are accepted by default; do not trust DNS resolution.
    try:
        local = ipaddress.ip_address(url.hostname).is_loopback
    except ValueError:
        local = url.hostname == 'localhost'
    if not local and not ai['allow_remote']:
        raise ValueError('Non-loopback server requires ai.allow_remote=true. Prompts will be sent to that server.')
    if not isinstance(ai['extra_body'], dict):
        raise ValueError('extra_body must be an object.')
    reserved = {'model', 'messages', 'stream', 'temperature', 'top_p', 'max_tokens', 'tools', 'tool_choice'}
    if reserved.intersection(ai['extra_body']):
        raise ValueError('extra_body cannot override core chat fields or enable tools.')


def recent_history(history, ai):
    if not isinstance(history, list):
        history = []
    kept, size = [], 0
    if not ai['history_turns'] or not ai['history_characters']:
        return kept
    for turn in reversed(history):
        if not isinstance(turn, dict) or not all(isinstance(turn.get(k), str) for k in ('user', 'assistant')):
            continue
        cost = len(turn['user']) + len(turn['assistant'])
        # Keep complete, contiguous recent turns. Never silently truncate a message.
        if len(kept) >= ai['history_turns'] or size + cost > ai['history_characters']:
            break
        kept.append({'user': turn['user'], 'assistant': turn['assistant']})
        size += cost
    return list(reversed(kept))


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError('API redirects are not followed. Set base_url to the final API address.')


class Client:
    def __init__(self, ai):
        self.ai = ai
        self.http = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())

    def open(self, path, payload=None):
        headers = {'Content-Type': 'application/json', 'Accept': 'text/event-stream, application/json'}
        token = os.environ.get(self.ai['api_key_env']) if self.ai['api_key_env'] else None
        if token:
            headers['Authorization'] = 'Bearer ' + token
        data = None if payload is None else json.dumps(payload).encode('utf-8')
        request = urllib.request.Request(self.ai['base_url'].rstrip('/') + path, data=data, headers=headers)
        try:
            return self.http.open(request, timeout=self.ai['timeout_seconds'])
        except urllib.error.HTTPError as error:
            # Do not echo arbitrary server responses or credentials into the widget.
            raise RuntimeError(f'AI server returned HTTP {error.code}. Check the model, endpoint, authentication, and server log.') from error
        except urllib.error.URLError as error:
            raise RuntimeError('Cannot reach the AI server. Start it and check ai.base_url.') from error

    def models(self):
        with self.open('/models') as response:
            data = json.load(response)
        return [item['id'] for item in data.get('data', []) if isinstance(item.get('id'), str)]

    def complete(self, message, history, emit):
        model = self.ai['model']
        if not model:
            models = self.models()
            if len(models) != 1:
                raise ValueError('Set ai.model to a model ID from the models command (auto-selection requires exactly one model).')
            model = models[0]
        messages = [{'role': 'system', 'content': self.ai['system_prompt']}]
        for turn in history:
            messages += [{'role': 'user', 'content': turn['user']}, {'role': 'assistant', 'content': turn['assistant']}]
        messages.append({'role': 'user', 'content': message})
        payload = copy.deepcopy(self.ai['extra_body'])
        payload.update(model=model, messages=messages, stream=self.ai['stream'],
                       temperature=self.ai['temperature'], top_p=self.ai['top_p'], max_tokens=self.ai['max_tokens'])
        emit('status', text='Thinking…')
        with self.open('/chat/completions', payload) as response:
            if not self.ai['stream'] or 'application/json' in response.headers.get('Content-Type', ''):
                data = json.load(response)
                if data.get('error'):
                    raise RuntimeError('The AI server reported an error. Check its log.')
                answer = data['choices'][0]['message']
                if answer.get('tool_calls'):
                    raise RuntimeError('This backend supports chat only; model tool calls are not executed.')
                text = answer.get('content') or ''
                if not isinstance(text, str) or not text.strip():
                    raise RuntimeError('The model returned no answer text. Check the model or token limit.')
                emit('delta', text=text)
                return text
            chunks, complete = [], False
            for raw in response:
                line = raw.decode('utf-8').strip()
                if not line.startswith('data:'):
                    continue
                value = line[5:].strip()
                if value == '[DONE]':
                    complete = True
                    break
                data = json.loads(value)
                if data.get('error'):
                    raise RuntimeError('The AI server reported a streaming error. Check its log.')
                choices = data.get('choices') or []
                if not choices:
                    continue
                choice = choices[0]
                delta = choice.get('delta') or {}
                if delta.get('tool_calls'):
                    raise RuntimeError('This backend supports chat only; model tool calls are not executed.')
                text = delta.get('content') or ''
                if text:
                    if not isinstance(text, str):
                        raise RuntimeError('Unsupported response format: expected text content.')
                    chunks.append(text)
                    emit('delta', text=text)
                if choice.get('finish_reason') is not None:
                    complete = True
            if not complete:
                raise RuntimeError('The response stream ended before completion. Please retry.')
            text = ''.join(chunks)
            if not text.strip():
                raise RuntimeError('The model returned no answer text. Check its reasoning mode or token limit.')
            return text


def transcribe(path, voice):
    if not voice['enabled']:
        raise ValueError('Voice input is disabled. Set voice.enabled=true to use it.')
    try:
        from faster_whisper import WhisperModel
    except ImportError as error:
        raise RuntimeError('Voice dependency missing. Run scripts/setup-voice.sh from the repository.') from error
    cache = Path(os.environ.get('XDG_CACHE_HOME', Path.home() / '.cache')) / 'desktop-app-search/voice-models'
    model = WhisperModel(voice['model'], device=voice['device'], compute_type=voice['compute_type'],
                         cpu_threads=voice['cpu_threads'], download_root=str(cache))
    segments, _ = model.transcribe(str(path), language=voice['language'], beam_size=voice['beam_size'],
                                  vad_filter=True, condition_on_previous_text=False)
    return ' '.join(segment.text.strip() for segment in segments).strip()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=['chat', 'models', 'check-config', 'transcribe'])
    parser.add_argument('audio', nargs='?', type=Path)
    parser.add_argument('--stream', action='store_true', help='Emit the widget JSON-lines protocol')
    args = parser.parse_args()

    def emit(kind, **data):
        if args.stream:
            print(json.dumps({'type': kind, **data}, ensure_ascii=False), flush=True)

    try:
        config = load_config()
        if args.command == 'check-config':
            print(f'Configuration valid: {config_path()} (bundled defaults when absent)')
        elif args.command == 'models':
            print(json.dumps(Client(config['ai']).models(), indent=2))
        elif args.command == 'transcribe':
            if args.audio is None or not args.audio.is_file():
                raise ValueError('Provide an existing audio file.')
            print(transcribe(args.audio, config['voice']))
        else:
            incoming = json.load(sys.stdin)
            message = incoming.get('message')
            if not isinstance(message, str) or not message.strip():
                raise ValueError('Please enter a message.')
            history = recent_history(incoming.get('history'), config['ai'])
            answer = Client(config['ai']).complete(message.strip(), history, emit)
            if args.stream:
                emit('done', response=answer, history_used=history)
            else:
                print(json.dumps({'response': answer, 'history_used': history}, ensure_ascii=False))
        return 0
    except Exception as error:
        if args.stream:
            emit('error', error=str(error))
        else:
            print(str(error), file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
