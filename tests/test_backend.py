import copy
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = Path(__file__).resolve().parents[1]
BRIDGE = ROOT / 'extension/backend/bridge.py'
sys.path.insert(0, str(BRIDGE.parent))
spec = importlib.util.spec_from_file_location('bridge', BRIDGE)
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)
DEFAULTS = json.loads((BRIDGE.parent / 'config.json').read_text())


class ConfigTests(unittest.TestCase):
    def test_defaults_match_public_example(self):
        self.assertEqual(DEFAULTS, json.loads((ROOT / 'config/config.example.json').read_text()))
        bridge.validate(copy.deepcopy(DEFAULTS))

    def test_partial_config_and_bad_keys(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'settings.json'
            path.write_text(json.dumps({'ai': {'temperature': 0.2}}))
            self.assertEqual(bridge.load_config(path)['ai']['temperature'], 0.2)
            self.assertEqual(bridge.load_config(path)['widget']['width'], 560)
            path.write_text(json.dumps({'ai': {'temperatur': 0.2}}))
            with self.assertRaises(ValueError):
                bridge.load_config(path)

    def test_ranges_and_remote_opt_in(self):
        for section, key, value in [('ai','temperature',-1), ('ai','max_tokens',True),
                                    ('voice','max_seconds',0), ('widget','width',10),
                                    ('ai','extra_body',{'messages':[]}), ('ai','extra_body',{'tools':[]})]:
            config = copy.deepcopy(DEFAULTS)
            config[section][key] = value
            with self.subTest(key=key), self.assertRaises(ValueError):
                bridge.validate(config)
        config = copy.deepcopy(DEFAULTS)
        config['ai']['base_url'] = 'http://192.0.2.10:8080/v1'
        with self.assertRaises(ValueError):
            bridge.validate(config)
        config['ai']['allow_remote'] = True
        bridge.validate(config)
        config['ai']['base_url'] = 'http://secret:password@localhost/v1'
        with self.assertRaises(ValueError):
            bridge.validate(config)

    def test_history_keeps_complete_recent_turns_and_limits_size(self):
        ai = dict(DEFAULTS['ai'], history_turns=2, history_characters=20)
        turns = [{'user':str(i), 'assistant':'ok'} for i in range(5)]
        self.assertEqual(bridge.recent_history(turns, ai), turns[-2:])
        self.assertEqual(bridge.recent_history(turns, dict(ai, history_turns=0)), [])
        self.assertEqual(bridge.recent_history(turns, dict(ai, history_characters=2)), [])
        self.assertEqual(bridge.recent_history('invalid', ai), [])


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.end_headers()
        self.wfile.write(json.dumps({'data': [{'id':x} for x in self.server.models]}).encode())

    def do_POST(self):
        self.server.received = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        self.server.authorization = self.headers.get('Authorization')
        if self.server.mode == 'http-error':
            self.send_response(401)
            self.end_headers()
            self.wfile.write(b'private server diagnostic should not be exposed')
            return
        if self.server.mode == 'redirect':
            self.send_response(307)
            self.send_header('Location', 'http://example.invalid/v1/chat/completions')
            self.end_headers()
            return
        self.send_response(200)
        streaming = self.server.received['stream']
        self.send_header('Content-Type', 'text/event-stream' if streaming else 'application/json')
        self.end_headers()
        if not streaming:
            self.wfile.write(json.dumps({'choices':[{'message':{'content':'Hello world'}}]}).encode())
            return
        if self.server.mode == 'tool':
            events = [{'choices':[{'delta':{'tool_calls':[{'function':{'name':'exec'}}]}}]}]
        elif self.server.mode == 'error':
            events = [{'error':{'message':'Simulated server failure'}}]
        else:
            events = [{'choices':[{'delta':{'reasoning_content':'not answer text','content': 'Hello '}}]},
                      {'choices':[{'delta':{'content':'world'}}]}]
        for event in events:
            self.wfile.write(('data: ' + json.dumps(event) + '\n\n').encode())
        if self.server.mode != 'truncated':
            self.wfile.write(b'data: [DONE]\n\n')


class IntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def setUp(self):
        self.server.mode = 'normal'
        self.server.models = ['test-local-model']
        self.ai = dict(DEFAULTS['ai'], base_url=f'http://127.0.0.1:{self.server.server_port}/v1',
                       temperature=0.25, extra_body={'seed':42})
        self.events = []

    def emit(self, kind, **data):
        self.events.append({'type':kind, **data})

    def test_real_http_stream_payload_context_and_model_discovery(self):
        history = [{'user':'First question', 'assistant':'First answer'}]
        answer = bridge.Client(self.ai).complete('Next question', history, self.emit)
        self.assertEqual(answer, 'Hello world')
        self.assertEqual(''.join(e['text'] for e in self.events if e['type']=='delta'), answer)
        self.assertEqual(self.server.received['model'], 'test-local-model')
        self.assertEqual(self.server.received['temperature'], 0.25)
        self.assertEqual(self.server.received['seed'], 42)
        self.assertEqual([m['role'] for m in self.server.received['messages']], ['system','user','assistant','user'])

    def test_non_streaming_compatibility(self):
        answer = bridge.Client(dict(self.ai, stream=False)).complete('Hi', [], self.emit)
        self.assertEqual(answer, 'Hello world')

    def test_multiple_models_require_explicit_choice(self):
        self.server.models = ['one','two']
        with self.assertRaisesRegex(ValueError, 'Set ai.model'):
            bridge.Client(self.ai).complete('Hi', [], self.emit)
        self.assertEqual(bridge.Client(dict(self.ai, model='two')).complete('Hi', [], self.emit), 'Hello world')

    def test_errors_incomplete_streams_and_tools(self):
        for mode in ['http-error','truncated','tool','error','redirect']:
            self.server.mode = mode
            with self.subTest(mode=mode), self.assertRaises((RuntimeError, ValueError)) as caught:
                bridge.Client(self.ai).complete('Hi', [], self.emit)
            self.assertNotIn('private server diagnostic', str(caught.exception))

    def test_cli_emits_widget_protocol(self):
        with tempfile.TemporaryDirectory() as temp:
            config = Path(temp) / 'settings.json'
            config.write_text(json.dumps({'ai':self.ai}))
            env = dict(os.environ, DESKTOP_APP_SEARCH_CONFIG=str(config), DESKTOP_APP_SEARCH_API_KEY='test-token')
            result = subprocess.run([sys.executable, str(BRIDGE), 'chat', '--stream'],
                                    input=json.dumps({'message':'Hi','history':[]}), capture_output=True, text=True, env=env)
            self.assertEqual(result.returncode, 0, result.stderr)
            events = [json.loads(line) for line in result.stdout.splitlines()]
            self.assertEqual(events[-1], {'type':'done','response':'Hello world','history_used':[]})
            self.assertEqual(self.server.authorization, 'Bearer test-token')
            self.assertNotIn('test-token', result.stdout + result.stderr)
            result = subprocess.run([sys.executable, str(BRIDGE), 'chat', '--stream'],
                                    input='{"message":""}', capture_output=True, text=True, env=env)
            self.assertEqual(result.returncode, 1)
            self.assertEqual(json.loads(result.stdout)['type'], 'error')


class InstallTests(unittest.TestCase):
    def test_install_update_backup_and_uninstall_preserve_config(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            env = dict(os.environ, XDG_DATA_HOME=str(root/'data'), XDG_CONFIG_HOME=str(root/'config'))
            install = [sys.executable, str(ROOT/'scripts/install.py')]
            subprocess.run(install+['--dry-run'], env=env, check=True, capture_output=True)
            self.assertFalse((root/'data').exists())
            subprocess.run(install, env=env, check=True, capture_output=True)
            config = root/'config/desktop-app-search/config.json'
            config.write_text('{"ai":{"model":"keep-my-model"}}')
            subprocess.run(install, env=env, check=True, capture_output=True)
            self.assertEqual(json.loads(config.read_text())['ai']['model'], 'keep-my-model')
            self.assertEqual(len(list((root/'data/desktop-app-search/backups').iterdir())), 1)
            target = root/'data/gnome-shell/extensions/desktop-app-search@local'
            self.assertTrue((target/'backend/bridge.py').exists())
            subprocess.run([sys.executable, str(ROOT/'scripts/uninstall.py')], env=env, check=True, capture_output=True)
            self.assertFalse(target.exists())
            self.assertTrue(config.exists())


if __name__ == '__main__':
    unittest.main()
