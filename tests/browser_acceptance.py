"""Optional QA with local Chromium, Playwright and disposable profiles."""
import tempfile
from pathlib import Path
from unittest.mock import patch
from playwright.sync_api import sync_playwright,expect
from offline_turn_probe import isolated, MockModel
from test_veranda_runtime import local_server
from persona.qq import QQBridge
import os,shutil

def snap(page,name):
    if os.getenv('QA_DIR'):
        page.screenshot(path=str(Path(os.environ['QA_DIR'])/(name+'.png')))

def run():
    model=MockModel()
    with isolated() as app,local_server(app),patch.object(QQBridge,'start',return_value=None),patch('persona.provider.request_json',side_effect=model),sync_playwright() as pw,tempfile.TemporaryDirectory() as tmp:
        app.config.update({'model':'','pmm':{'api':{'model':''}}})
        browser=pw.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox'])
        p=browser.new_page(viewport={'width':1366,'height':860},accept_downloads=True)
        p.set_default_timeout(10000)
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e.stack)))
        p.on('response',lambda r:print('HTTP',r.status,r.url) if r.status>=400 else None)
        url=f'http://127.0.0.1:{app.port}/'
        click=p.click
        try:
            p.goto(url)
            p.wait_for_selector('#haSetup button')
            snap(p,'home')
            click('#haSetup button')
            p.wait_for_selector('#arrKey')
            snap(p,'connect')
            p.fill('#arrModel','offline')
            p.fill('#arrUrl','http://127.0.0.1:1')
            p.fill('#arrKey','synthetic_marker')
            p.check('#arrBudget')
            click('[data-arr=save]')
            expect(p.locator('[data-arr=chat]')).to_be_enabled()
            assert app.config.get()['economy'] and not model.calls
            click('[data-arr=chat]')
            p.fill('#inputParlorMessage','今天过得怎么样？')
            click('#btnSendParlorChat')
            expect(p.locator('#parlorChatHistoryBox')).to_contain_text('今天过得挺好。')
            snap(p,'chat')
            click('.user-nav-item[data-user-nav=observe]')
            click('.ha-actions [data-open-modal=persona_manager]')
            click('[data-open-modal=backup]')
            with p.expect_download() as download:click('[data-arr=download]')
            f=Path(tmp)/'test.json.gz'
            download.value.save_as(f)
            p.set_input_files('#arrFile',f)
            expect(p.locator('#arrPreview p')).to_contain_text('2 条消息')
            snap(p,'backup')
            with p.expect_response('**/api/restore') as restored:click('[data-arr=restore]')
            assert restored.value.ok
            p.wait_for_load_state('networkidle')
            assert len(app.store.rows('select id from messages'))==2
            assert not errors,errors
            print('PASS setup, chat, export, inspect, restore')
            p.wait_for_selector('#userShellViewport:not([data-starting])')
            click('.ha-actions .ha-primary')
            with p.expect_popup() as popup: click('#haMini')
            mini=popup.value
            mini.set_viewport_size({'width':410,'height':680})
            expect(mini.locator('#parlorChatHistoryBox')).to_contain_text('今天过得挺好。')
            mini.wait_for_timeout(320)
            snap(mini,'mini')
            assert mini.locator('body').evaluate('b=>b.scrollWidth<=innerWidth')
            mini.fill('#inputParlorMessage','周末打算做什么？')
            mini.click('#btnSendParlorChat')
            expect(mini.locator('#parlorChatHistoryBox')).to_contain_text('周末打算做什么？')
            click('#btnRefreshParlorMessages')
            expect(p.locator('#parlorChatHistoryBox')).to_contain_text('周末打算做什么？')
            mini.close()
            click('.user-nav-item[data-user-nav=observe]')
            click('.ha-actions [data-open-modal=persona_manager]')
            p.wait_for_selector('[data-open-modal=new_friend]')
            snap(p,'roles')
            count=len(model.calls)
            click('[data-open-modal=new_friend]')
            p.fill('#meetName','槐夏')
            p.fill('#meetSeed','住在河边的小镇，喜欢在傍晚散步。')
            snap(p,'meet')
            click('[data-step="1"]')
            click('[data-trait="温和克制"]')
            p.fill('#meetVoice','先听我慢慢讲。')
            click('[data-step="1"]')
            expect(p.locator('#meetCharacter')).to_contain_text('温和克制')
            click('[data-step="-1"]')
            expect(p.locator('#meetVoice')).to_have_value('先听我慢慢讲。')
            click('[data-step="1"]')
            snap(p,'review')
            click('[data-step="1"]')
            expect(p.locator('#inputParlorMessage')).to_be_visible()
            assert app.engine.profile()['name']=='槐夏'
            assert '温和克制' in app.engine.profile()['character']['initial_personality']
            assert not app.store.rows('select id from messages')
            assert len(model.calls)==count
            assert not app.config.get()['qq']['enabled']
            assert app.config.get()['economy']
            p.set_viewport_size({'width':375,'height':730})
            p.wait_for_timeout(250)
            snap(p,'mobile')
            click('.parlor-quiet-button[data-open-modal=quick_setup]')
            p.wait_for_selector('#arrKey')
            snap(p,'mobileSetup')
            assert p.locator('body').evaluate('b=>b.scrollWidth<=innerWidth')
            assert not errors,errors
            print('PASS popup chat in both windows, profile wizard, role isolation and mobile')
        except Exception:
            snap(p,'issue')
            print(errors,p.locator('body').inner_text()[-700:])
            raise
        finally:browser.close()

if __name__=='__main__':run()
