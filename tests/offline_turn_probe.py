"""Measure synthetic model inputs without a provider. Optional js-tiktoken is test-only."""
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch
import json
import os
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


@contextmanager
def isolated():
    with tempfile.TemporaryDirectory() as work, patch.dict(os.environ, {
        'HUAIAN_DATA_HOME': str(Path(work) / '.local-home')
    }):
        from persona.server import Runtime
        app = Runtime(str(Path(work) / 'data'), ROOT, preview=False, headless=False)
        try:
            cfg = dict(model='synthetic', provider='chat_completions', base_url='http://127.0.0.1:1')
            app.config.update({**cfg, 'pmm': {'api': cfg}})
            yield app
        finally:
            app.close()


class MockModel:
    """Keep request content in memory only. Deliberately fake usage for ledger tests."""
    def __init__(self):
        from persona.psychology import ACTIONS, STATE_KEYS
        self.calls = []
        self.answers = {
            'understanding': dict(semantic={}, knowledge_need='none', knowledge_confidence=1, keywords=[]),
            'event_appraisal': dict(action_prior={a: int(a == 'reply') for a in ACTIONS},
                                    appraisal_checks={}, facts=[], evidence_ref='S1'),
            'reply_generation': '今天过得挺好。',
            'feedback': dict(self_appraisal={k: 0.2 for k in STATE_KEYS}, memory_ops=[], relationship_updates=[]),
        }

    def __call__(self, url, payload=None, **kwargs):
        from persona.token_ledger import task
        messages = payload['messages']
        _, stage = task(messages)
        self.calls.append((stage, [m['content'] for m in messages]))
        if stage == 'internal_discussion' and stage not in self.answers:
            # Echo the supplied valid local proposals through the actual B validator.
            answer = json.loads(messages[1]['content'])['base']
        elif stage == 'candidate_inspection':
            ctx = json.loads(messages[-1]['content'])
            answer = dict(compliant=True, failure_code='NONE', spans=[], detected_action=ctx['expected_action'],
                          **{k:ctx[k] for k in ('decision_id', 'decision_revision', 'expected_action')})
        else:
            answer = self.answers[stage]
        text = answer if isinstance(answer, str) else json.dumps(answer, ensure_ascii=False)
        return {'choices': [{'finish_reason': 'stop', 'message': {'content': text}}],
                'usage': {'prompt_tokens': 100, 'completion_tokens': 50, 'total_tokens': 150}}


def benchmark():
    os.environ.pop('HUAIAN_PROMPT_HISTORY',None)
    rows = {}
    short = '今天过得怎么样？'
    for label, inputs in [('greeting', ['你好']), ('short', [short]),
                          ('discussion', ['图书馆和公园，周末你更想去哪边？']),
                          ('long_history', [f'第{i}段。' + '周末我去河边散步，回来的路上经过了图书馆。' * 48
                                            for i in range(10)] + [short])]:
        model = MockModel()
        if label == 'discussion':
            model.answers['understanding']['semantic'] = {'complexity':0.8}
        with isolated() as app, patch('persona.provider.request_json', side_effect=model), \
                patch('socket.socket.connect', side_effect=AssertionError('Network disabled')):
            if '--economy' in sys.argv: app.config.update({'economy':True})
            sid = app.store.session()
            for i, text in enumerate(inputs):
                model.calls.clear()
                r = app.engine.turn(sid, text, turn_context={'sources': [f'web:{sid}:{i}']})
                assert r['action'] == 'reply' and r['reply'] == model.answers['reply_generation'] and not r['warning']
                if i == 0 or i == len(inputs)-1:
                    rows[label if len(inputs) == 1 or i else 'long_first'] = list(model.calls)
    program = """
    const enc = require('js-tiktoken').getEncoding('o200k_base');
    const rows = JSON.parse(require('fs').readFileSync(0, 'utf8'));
    for (const [scenario, calls] of Object.entries(rows)) {
      const counts = calls.map(([stage, texts]) => [stage, texts.reduce((n, t) => n + enc.encode(t).length, 0)]);
      console.log(JSON.stringify({scenario, calls: calls.length, inputs: counts, total:counts.reduce((n,c)=>n+c[1],0)}));
    }"""
    subprocess.run(['node', '-e', program], input=json.dumps(rows), text=True, check=True)


if __name__ == '__main__':
    benchmark()
