"""Offline transport, setup and persistence acceptance. No live credentials."""
import gzip
import json
import os
import sys
import unittest
import urllib.request
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from offline_turn_probe import isolated, MockModel, ROOT
from test_veranda_runtime import local_server, wait_job
from persona import portable, prompt_compiler
from persona.qq import QQBridge
from persona.server import Runtime
from persona.data_guard import remember_data_directory
import run


def facts(app):
    return (app.store.meta('identity')['id'], app.store.meta('state')['turn_count'],
            app.store.rows('SELECT id,session_id,role,content,turn_id FROM messages ORDER BY id'),
            app.store.rows('SELECT id,scope,person,kind,content,evidence FROM memories ORDER BY id'),
            sorted(r['call_id'] for r in app.engine.journal.token_calls()),
            app.store.meta('pmm283_expression_drive')['model']['sha256'],
            app.store.meta('pmm_checkpoint'), app.store.meta('pmm_profile'))


class LocalTests(unittest.TestCase):
    def test_pointer(self):
        with isolated() as app,patch.dict(os.environ,PERSONA_DATA_DIR=''):
            home=app.subjects.root
            remember_data_directory(home)
            with patch.object(sys,'argv',['run.py','--worker','--no-browser']),patch('persona.server.serve',return_value=0) as serve:
                self.assertEqual(run.main(),0)
                self.assertEqual(serve.call_args.args[0],home.resolve())
                pointer=Path(os.environ['HUAIAN_DATA_HOME'])/'.huai_an_dreamer'/'data-location.json'
                pointer.write_text('{}')
                self.assertEqual(run.main(),2)
                self.assertEqual(serve.call_count,1)

    def test_setup(self):
        with isolated() as app,local_server(app) as api,patch('persona.provider.request_json',side_effect=MockModel()) as calls:
            app.config.update({'model':''})
            sid=app.store.session()
            owner=app.subjects.catalog['active']
            turn=dict(session_id=sid,text='今天过得怎么样？',client_event_id='same',persona_id=owner)
            with self.assertRaises(HTTPError):api('/api/chat',turn)
            self.assertFalse(app.engine.journal.token_calls())
            cfg=dict(persona_id=owner,provider='chat_completions',model='demo',base_url='http://127.0.0.1:1',api_key='offline_marker',economy=True)
            self.assertNotIn('offline_marker',json.dumps(api('/api/quick-setup',cfg)))
            self.assertEqual(calls.call_count,0)
            self.assertEqual(app.config.get()['pmm']['api']['api_key'],cfg['api_key'])
            self.assertTrue(app.config.get()['pmm281']['b_share_a'])
            job=wait_job(api,api('/api/chat',turn)['job_id'])
            self.assertEqual(job['status'],'done')
            self.assertFalse(job['result']['warning'])
            count=calls.call_count
            again=wait_job(api,api('/api/chat',turn)['job_id'])
            self.assertEqual(again['result']['turn_id'],job['result']['turn_id'])
            self.assertEqual(count,calls.call_count)
            self.assertNotIn('offline_marker',json.dumps(api('/api/export')))
            api('/api/quick-setup',dict(cfg,api_key=None,base_url='http://localhost:1'))
            self.assertFalse(app.config.get()['pmm']['api']['api_key'])
            with self.assertRaises(HTTPError):api('/api/quick-setup',dict(cfg,persona_id='wrong'))
            self.assertFalse(prompt_compiler.economic())

    def test_bounded_decode(self):
        with patch.object(portable,'MAX_JSON',100):
            for raw in [gzip.compress(b'A'*200),gzip.compress(b'{}')+b'junk',gzip.compress(b'{}')[:-3],b'{}']:
                with self.assertRaises(ValueError):portable.decode(raw)

    def test_cross_instance_25_turns(self):
        with isolated() as src,patch('persona.provider.request_json',side_effect=MockModel()),patch.object(QQBridge,'start',return_value=None):
            sid=src.store.session()
            for i in range(25):
                r=src.engine.turn(sid,'今天过得怎么样？',turn_context={'sources':[f'web:{sid}:{i}']})
                self.assertFalse(r.get('warning'))
            expected=facts(src)
            with local_server(src):
                request=urllib.request.Request(f'http://127.0.0.1:{src.port}/api/export?gzip=1',
                    headers={'Cookie':f'persona_session_{src.port}={src.token}'})
                with urllib.request.urlopen(request,timeout=30) as response:
                    zipped=response.read()
            raw=gzip.decompress(zipped)
            self.assertGreater(len(raw),25_000_000)
            print('backup bytes',len(raw),len(zipped),'messages, memories, calls',*[len(v) for v in expected[2:5]],flush=True)
            dest=src.subjects.root.parent/'other'
            other=Runtime(dest,ROOT)
            try:
                with local_server(other) as api:
                    info=api('/api/restore/inspect',zipped)
                    self.assertFalse(info['overwrite'])
                    with self.assertRaises(HTTPError):api('/api/restore',zipped[:-5])
                    self.assertNotEqual(other.subjects.catalog['active'],expected[0])
                    self.assertTrue(api('/api/restore',zipped)['ok'])
                    self.assertTrue(expected==facts(other))
                    self.assertTrue(api('/api/restore/inspect',raw)['overwrite'])
                    self.assertTrue(api('/api/restore',raw)['ok'])
                    self.assertTrue(expected==facts(other))
                    self.assertTrue(list((other.store.directory/'backups').glob('before_restore*')))
            finally:other.close()
            restored=Runtime(dest,ROOT)
            try:self.assertTrue(expected==facts(restored))
            finally:restored.close()

class DesktopTests(unittest.TestCase):
    def test_app_window_and_fallback(self):
        from persona import desktop
        with patch.object(desktop,'browser_path',return_value=Path('Edge App.exe')),patch.object(desktop.subprocess,'Popen') as start:
            desktop.open_window(8765,True)
            self.assertEqual(start.call_args.args[0],['Edge App.exe','--app=http://127.0.0.1:8765/?mini=1','--window-size=440,720'])
            desktop.open_window(8765,False)
            self.assertIn('--app=http://127.0.0.1:8765/',start.call_args.args[0])
        with patch.object(desktop,'browser_path',return_value=None),patch.object(desktop.webbrowser,'open') as op:
            desktop.open_window(8123)
            op.assert_called_once_with('http://127.0.0.1:8123/',new=1)
        self.assertEqual(desktop.tray_image().size,(64,64))

    def test_desktop_drain(self):
        from persona import desktop
        from types import SimpleNamespace
        from unittest.mock import Mock
        class Menu:
            SEPARATOR=None
            def __init__(self,*args):self.items=args
        class Icon:
            def __init__(self,name,img,title,menu):self.menu=menu
            def run(self,setup):setup(self)
        fake=SimpleNamespace(Icon=Icon,Menu=Menu,MenuItem=lambda name,action,**kwargs:action)
        runtime=SimpleNamespace(port=8170,reloading=False,reload=Mock())
        with patch.dict(sys.modules,pystray=fake),patch.object(desktop,'open_window') as show:
            icon=desktop.attach(runtime)
            show.assert_called_once_with(8170)
            icon.menu.items[1]()
            show.assert_called_with(8170,True)
            icon.menu.items[-1](icon,None)
            self.assertTrue(runtime.desktop_quit)
            runtime.reload.assert_called_once()

    def test_role_creation(self):
        with isolated() as app,local_server(app) as req,patch.object(QQBridge,'start',return_value=None):
            source=app.engine.profile()['id']
            body=dict(creation_id='one',expected_active=source,name='新角色',seed='日常',
                      character={'self_reference':'我','initial_personality':'安静倾听'})
            role=req('/api/persona/new',body)
            self.assertNotEqual(role['identity']['id'],source)
            self.assertEqual(app.engine.profile()['character'],body['character'])
            self.assertEqual(app.config.get()['persona_seed'],'日常')
            with self.assertRaises(HTTPError):req('/api/persona/new',body)
            self.assertEqual(len(app.subjects.available()),2)

class MigrationTests(unittest.TestCase):
    def test_blank_seed_and_long_name(self):
        with isolated() as app,patch.object(QQBridge,'start',return_value=None):
            name='艾'*60
            app.create_persona(dict(name=name))
            self.assertEqual(app.config.get()['persona_name'],name)
            self.assertEqual(app.engine.profile()['seed'],'')
            self.assertEqual(app.config.get()['persona_seed'],'你叫'+name+'。')

    def test_moved_project(self):
        import tempfile,shutil
        from persona.data_guard import resolve_data_directory,DataGuardError
        with tempfile.TemporaryDirectory() as d:
            before=Path(d)/'source'
            after=Path(d)/'copy'
            app=Runtime(before/'data',ROOT)
            app.close()
            remember_data_directory(before/'data',before/'.local-home',app_root=before)
            shutil.copytree(before,after)
            self.assertEqual(resolve_data_directory(None,after,after/'.local-home'),after/'data')
            pointer=after/'.local-home'/'.huai_an_dreamer'/'data-location.json'
            pointer.write_text(json.dumps(dict(path=str(before/'data'))))
            with self.assertRaises(DataGuardError):resolve_data_directory(None,after,after/'.local-home')
