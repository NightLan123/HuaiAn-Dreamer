"""Local regressions. Models, sessions, profiles and data are synthetic."""
from contextlib import contextmanager
from http.server import ThreadingHTTPServer
from unittest.mock import patch
import copy
import json
import os
import subprocess
import threading
import time
import unittest
import urllib.error
import urllib.request

from offline_turn_probe import isolated, MockModel
from persona.common import VERSION
from persona.server import Handler
from persona.packages import validate_pack, export_continuity
from persona import prompt_compiler as pc
from persona.registry import FIELDS
from persona.token_ledger import aggregate, normalized_usage


@contextmanager
def local_server(app):
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
        server.app = app
        app.port = server.server_port
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        def request(path, body=None):
            headers = {'Cookie': f'persona_session_{app.port}={app.token}',
                       'X-CSRF-Token': app.token, 'X-App-Client-Version': VERSION, 'Content-Type':'application/json'}
            data = body if isinstance(body,bytes) else None if body is None else json.dumps(body).encode()
            with urllib.request.urlopen(urllib.request.Request(f'http://127.0.0.1:{app.port}'+path,
                                        data=data, headers=headers), timeout=8) as resp:
                return json.load(resp)
        try:
            yield request
        finally:
            server.shutdown()
            thread.join()


def wait_job(request, jid):
    for _ in range(200):
        job = request('/api/jobs/'+jid)
        if job['status'] in ('done','error'):
            return job
        time.sleep(.04)
    raise AssertionError('local job did not settle')


class RuntimeTests(unittest.TestCase):
    def test_chat_receipt_inflight_join_persisted_replay_and_owner(self):
        fake = MockModel()
        started, release = threading.Event(), threading.Event()
        def pause(*args, **kwargs):
            started.set()
            if not release.wait(6):
                raise AssertionError('duplicate submit blocked')
            return fake(*args, **kwargs)
        with isolated() as app, local_server(app) as req, patch('persona.provider.request_json', side_effect=pause):
            owner = app.subjects.catalog['active']
            sid = req('/api/session', {'persona_id':owner})['id']
            body = dict(session_id=sid, persona_id=owner, client_event_id='one', text='今天过得怎么样？')
            jid = req('/api/chat', body)['job_id']
            try:
                self.assertTrue(started.wait(3))
                self.assertEqual({'job_id':jid,'joined':True},req('/api/chat',body))
                with self.assertRaises(urllib.error.HTTPError) as conflict:
                    req('/api/chat',{**body,'text':'changed'})
                self.assertEqual(conflict.exception.code,400)
            finally:
                release.set()
            job = wait_job(req, jid)
            self.assertEqual('done',job['status'],job.get('error'))
            result = job['result']
            self.assertEqual(4,len(fake.calls))
            self.assertEqual(result['token_usage']['total_tokens'],600)
            ledger = req('/api/token-ledger?limit=50&turn_id='+result['turn_id'])
            self.assertEqual(4,ledger['total'])
            self.assertEqual(4,len({r['call_id'] for r in ledger['calls']}))
            self.assertEqual([r[0] for r in fake.calls], [r['task_name'] for r in sorted(ledger['calls'],key=lambda r:r['started_at'])])
            replay = wait_job(req,req('/api/chat',body)['job_id'])
            self.assertTrue(replay['result']['replayed'])
            self.assertEqual(result['turn_id'],replay['result']['turn_id'])
            self.assertEqual(4,len(fake.calls))
            self.assertEqual(['user','assistant'],[r['role'] for r in req('/api/messages?session='+sid)])
            req('/api/persona/new',{'name':'Synthetic B'})
            for path,data,code in [('/api/jobs/'+jid,None,404),('/api/chat',body,409),
                    ('/api/session',{'persona_id':owner},409),('/api/messages?session='+sid+'&persona_id='+owner,None,409)]:
                with self.assertRaises(urllib.error.HTTPError) as err:
                    req(path,data)
                self.assertEqual(code,err.exception.code)
            self.assertEqual(4,len(fake.calls))

    def test_deliberation_success_failure_and_default_skip(self):
        for mode in ('normal','fail','skip'):
            with self.subTest(mode=mode), isolated() as app:
                model=MockModel()
                if mode!='skip':
                    model.answers['understanding']['semantic']={'complexity':0.8}
                if mode=='fail':
                    model.answers['internal_discussion']={'schema':'invalid'}
                with patch('persona.provider.request_json',side_effect=model):
                    r=app.engine.turn(app.store.session(),'图书馆和公园，周末你更想去哪边？')
                discussion=r['trace']['proposal_discussion']
                self.assertEqual({'normal':'completed','fail':'failed','skip':'not_called'}[mode],discussion['b_status'])
                calls=app.engine.journal.token_calls(r['turn_id'])
                self.assertEqual(len(calls),len(model.calls))
                self.assertEqual(mode=='fail','PMM-B' in r['warning'])
                self.assertEqual(mode!='skip',any(c['component_role']=='PMM-B' for c in calls))

    def test_unavailable_appraisal_reports_fallback_and_retry(self):
        model=MockModel()
        model.answers['event_appraisal']='invalid'
        with isolated() as app, patch('persona.provider.request_json',side_effect=model):
            result=app.engine.turn(app.store.session(),'今天过得怎么样？')
            self.assertIn('PMM-A',result['warning'])
            self.assertTrue(result['reply'])
            self.assertEqual(['understanding','event_appraisal','event_appraisal','reply_generation','feedback'],
                             [s for s,_ in model.calls])
            self.assertEqual(5,len(app.engine.journal.token_calls(result['turn_id'])))

    def test_failed_feedback_is_visible_and_counted(self):
        model=MockModel()
        model.answers['feedback']='malformed'
        with isolated() as app, local_server(app) as req, patch('persona.provider.request_json',side_effect=model):
            sid=req('/api/session',{})['id']
            result=wait_job(req,req('/api/chat',dict(session_id=sid,text='你好',client_event_id='retry'))['job_id'])['result']
            self.assertTrue(result['warning'])
            self.assertTrue(result['reply'])
            self.assertEqual(['understanding','reply_generation','feedback','feedback'],[c[0] for c in model.calls])
            self.assertEqual(1,result['token_usage']['retries'])
            self.assertEqual(600,result['token_usage']['total_tokens'])

    def test_full_package_after_turn_via_two_http_servers(self):
        model=MockModel()
        with isolated() as app, local_server(app) as req, patch('persona.provider.request_json',side_effect=model):
            app.engine.turn(app.store.session(),'今天过得怎么样？')
            pack=req('/api/persona/export?scope=continuity')
            owner=app.subjects.catalog['active']
            self.assertEqual(owner,pack['profile']['id'])
            validate_pack(pack)
        with isolated() as app, local_server(app) as req:
            imported=req('/api/persona/import',json.dumps(pack,ensure_ascii=False).encode())
            self.assertEqual(owner,imported['identity']['id'])
            exported=req('/api/persona/export?scope=continuity')
            self.assertEqual(pack['expressive_drive']['model']['sha256'],exported['expressive_drive']['model']['sha256'])
            self.assertEqual(pack['pmm281'],exported['pmm281'])

    def test_legacy_js_float_roundtrip_and_tamper(self):
        with isolated() as app:
            source=export_continuity(app.engine)
            old=json.loads(subprocess.check_output(['node','-e',
                'process.stdout.write(JSON.stringify(JSON.parse(require("fs").readFileSync(0,"utf8"))))'],
                input=json.dumps(source).encode()))
            untouched=copy.deepcopy(old)
            self.assertIs(type(old['expressive_drive']['model']['parameters']['W_theta'][0][0]),int)
            meta=validate_pack(old)[0]
            self.assertIs(type(meta['pmm283_expression_drive']['model']['parameters']['W_theta'][0][0]),float)
            self.assertEqual(json.dumps(old),json.dumps(untouched))
            drive=old['expressive_drive']['model']
            drive['parameters']['W_theta'][0][0]=0.123456
            with self.assertRaisesRegex(ValueError,'表达欲模型摘要校验失败'):
                validate_pack(old)
            model=next(iter(untouched['pmm281']['pmm281_affect_models']['versions'].values()))
            model['kappa_n'][0]=0.123456
            with self.assertRaisesRegex(ValueError,'情绪模型'):
                validate_pack(untouched)


class PromptTests(unittest.TestCase):
    def test_registry_and_source_fidelity(self):
        grouped=pc._registry_groups(FIELDS)
        actual={k:(label,g['minimum'],g['maximum'],g['construct_kind'],g['feature_temporality'])
                for g in grouped['groups'] for k,label in g['rows']}
        self.assertEqual(actual,{r['id']:tuple(r.get(f) for f in ('name_zh','minimum','maximum','construct_kind','feature_temporality')) for r in FIELDS})
        text='  首行，换行\n第二行   '+('甲乙丙'*500)
        p={'raw_message':{'text':text},'events':[{'quote':text,'evidence_status':'verified_input'}],
           'context_evidence':[{'id':'a','content':'X'*11000}]}
        with patch.dict(os.environ,HUAIAN_PROMPT_HISTORY=''):
            obj=pc.appraisal(dict(input=text,event_packet=p))
            self.assertEqual(text,json.loads(pc.prompt_json(obj))['input'])
            self.assertNotIn('text',obj['event_packet']['raw_message'])
            self.assertTrue(obj['event_packet']['context_evidence'][0]['excerpt'])
            self.assertEqual('X'*11000,p['context_evidence'][0]['content'])

    def test_memory_and_prior_limits(self):
        mem=[dict(id=str(i),source_turn=str(i),person='p',scope='s',kind='episode',
                  content='对方：'+'字'*1200,evidence='字'*800) for i in range(9)]
        protected={'supporting_ids':['1']}
        with patch.dict(os.environ,HUAIAN_PROMPT_HISTORY=''):
            aliases=[mem[0],dict(mem[0],id='1')]
            self.assertIn('1',[x['id'] for x in pc._prompt_memories(aliases,protected)])
            items=pc._prompt_memories(mem,protected)
            self.assertEqual(9,len(items))
            self.assertEqual(mem[1]['content'],items[1]['content'])
            self.assertNotIn('excerpt',items[1])
            self.assertTrue(items[0]['excerpt'])
            for row in items:
                span=row['evidence_in_content']
                self.assertTrue(mem[int(row['id'])]['evidence'].startswith(row['content'][span['start']:span['end_exclusive']]))
            self.assertEqual(mem[0]['content'],pc._prompt_memories(mem,personal=True)[0]['content'])
            row={'prior_interactions':[dict(original_input='a'*1500,actual_reply='b'*500) for i in range(5)]}
            bounded=pc.feedback(row)
            self.assertEqual(2,len(bounded['prior_interactions']))
            self.assertEqual(3,bounded['prior_history_omitted'])
        with patch.dict(os.environ,HUAIAN_PROMPT_HISTORY='extended'):
            self.assertEqual(mem[0]['content'],pc._prompt_memories(mem)[0]['content'])
            self.assertEqual(5,len(pc.feedback(row)['prior_interactions']))

    def test_usage_respects_unknown_and_reasoning_subsets(self):
        a=normalized_usage('chat_completions',{'prompt_tokens':10,'completion_tokens':6,
                'completion_tokens_details':{'reasoning_tokens':5},'prompt_tokens_details':{'cached_tokens':9}})
        self.assertEqual(16,a['total_tokens'])
        summary=aggregate([a,normalized_usage('ollama',{})])
        self.assertIsNone(summary['total_tokens'])
        self.assertEqual(16,summary['known_subtotals']['total_tokens'])
        self.assertEqual(1,summary['unknown_counts']['total_tokens'])
