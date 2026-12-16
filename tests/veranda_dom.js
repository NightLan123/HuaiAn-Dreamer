/* Optional development dependency: jsdom 26. No browser, external services or stored user data. */
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const base = path.resolve(__dirname, '../ui-shell');
const data = JSON.parse(fs.readFileSync(0, 'utf8'));
const dom = new JSDOM(fs.readFileSync(path.join(base,'index.html'),'utf8'), {
  url:'https://unit.invalid/',runScripts:'outside-only',pretendToBeVisual:true
});
const w = dom.window, doc = w.document;
const q = s => doc.querySelector(s), all = s => [...doc.querySelectorAll(s)];
let errors = [], requests = [];
w.matchMedia = () => ({ matches:false,addEventListener(){} });
w.scrollTo = () => {};
w.ResizeObserver = class { observe(){} disconnect(){} };
w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
w.addEventListener('error', e => errors.push(e.message));
w.fetch = async (url, opts) => {
  requests.push([opts.method, url]);
  if (opts.method !== 'GET' || !Object.hasOwn(data, url)) return new Response('{}', {status:404});
  return new Response(JSON.stringify(data[url]));
};
for (const script of all('script[src]')) {
  const file = path.join(base, script.getAttribute('src'));
  w.eval(fs.readFileSync(file,'utf8')+'\n//# sourceURL='+path.basename(file));
}
const api = w.__HUAIAN_PHASE20_SHELL__;
const drain = () => new Promise(r => setImmediate(r));
const type = (field, text) => { field.value = text; field.dispatchEvent(new w.Event('input',{bubbles:true})); };
const click = sel => { assert.ok(q(sel),sel); q(sel).click(); };
async function run() {
  await drain(); await drain();
  const live = api.getActiveEnvelopes();
  assert.equal(live.overall_status, 'live');
  assert.equal(live.ok_endpoints_count, 17);
  api.pollingScheduler.stop();
  assert(!doc.querySelector('[aria-busy=true]'));
  assert(!requests.some(r=>r[1].startsWith('/api/messages')));
  assert(!/null|undefined|rows=/.test(q('#observeHomeView').textContent), 'no raw empty-state strings');
  console.log('PASS: initial dashboard and lazy history');
  const originalMood = q('#userMoodHeadline').textContent;
  api.setDomainFault('emotion','network_error');
  assert.notEqual(q('#userMoodHeadline').textContent,originalMood);
  api.setDomainFault('emotion','normal');
  assert.equal(q('#userMoodHeadline').textContent,originalMood);
  click('#userRoleDataBtn'); await drain();
  assert(q('#userShellViewport').inert); assert(!q('#shellModalBackdrop').hidden);
  click('#shellModalCloseBtn'); await drain();
  assert(!q('#userShellViewport').inert); assert(q('#shellModalBackdrop').hidden);
  const audioTest = { oscillators:0, closed:false };
  w.AudioContext=class {
    constructor(){ this.state='running'; this.currentTime=0; }
    async resume(){} async close(){ audioTest.closed=true; }
    createOscillator(){audioTest.oscillators++;return {frequency:{},connect(gain){return gain},start(){},stop(){}};}
    createGain(){return {connect(){},gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}}};}
  };
  click('[data-ha-sound]');await drain();
  assert.equal(audioTest.oscillators,9);assert(all('[data-ha-sound]').every(b=>b.getAttribute('aria-pressed')==='true'));
  click('[data-ha-sound]');await drain();assert(audioTest.closed);
  console.log('PASS: module failure/recovery, modal state and audio control logic (stub only)');
  click('[data-ha-group=mind]'); assert(!q('[data-ha-section=mind]').hidden);
  click('[data-ha-group=all]'); assert(all('[data-ha-section]').every(x=>!x.hidden));
  click('#haEnlarge'); assert(q('#haImmersive').open); click('#haImmersive [data-ha-close]');
  click('#globalSearchInput'); type(q('#haQuery'),'会客室');
  assert.match(q('#haMatches').textContent,/会客室/);
  q('#haQuery').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  await drain();
  assert(q('#inputParlorMessage')); click('#haFocusChat'); await drain();
  assert.equal(q('#haFocusChat').getAttribute('aria-pressed'),'true');
  type(q('#inputParlorMessage'),'保留我的草稿'); click('#btnFillParlorDemoText');
  assert.equal(q('#inputParlorMessage').value,'保留我的草稿');
  await api.switchUserNav('observe'); await api.switchUserNav('parlor');
  assert.equal(q('#inputParlorMessage').value,'保留我的草稿');
  console.log('PASS: dashboard filters, immersive control, keyboard search, conversation focus and draft protection');
  for(const mode of ['user','developer']){
    api.switchMode(mode);
    const isUser = mode === 'user';
    const pages = all(isUser ? '#userNav [data-user-nav]' : '#devNav [data-dev-nav]');
    for(const el of pages){
      const page = isUser ? el.dataset.userNav : el.dataset.devNav;
      if (isUser) await api.switchUserNav(page); else api.switchDevNav(page);
      await drain();
      const panel = q(isUser?'#userSubpageContainer':'#devSubpageContainer');
      if(!['overview','observe'].includes(page)) {
        assert.equal(panel.dataset.page,page);
        assert(panel.querySelector('[data-layout-card]'),page);
        assert(!panel.hidden,page);
      }
      assert.equal(errors.length,0,errors.join(' / '));
    }
    console.log('PASS:',mode,pages.length,'navigation targets');
  }
  api.switchDevNav('overview');
  const llm = q('[data-layout-card=dev_srv_llm]'), initial = llm.querySelector('.dev-service-sub').textContent;
  const grid = llm.parentElement;
  api.toggleLayoutEditMode(true); grid.appendChild(llm);
  await api.tryHydrateFromLiveServer(undefined,{preserveSubpageDom:true});
  assert.equal(grid.lastElementChild,llm);assert.equal(llm.querySelector('.dev-service-sub').textContent, initial);
  api.saveCurrentLayout();api.toggleLayoutEditMode(false);
  api.switchDevNav('model_cfg'); api.switchDevNav('overview');
  assert.equal(grid.lastElementChild,llm);
  console.log('PASS: reordered services still bind by ID, layout survives a refresh and save');
  api.switchMode('user'); await api.switchUserNav('observe');
  let owner='A', fail=false;
  const messages = [];
  api.pmmAdapter.fetchAllLiveContracts = async () => {
    const env = structuredClone(live);
    env.characterProfile.data.config.model = "offline";
    Object.assign(env.characterProfile.data, {id:owner,name:owner,sessions:[{id:'same',scope:'private:web:owner'}]});
    env.memories.data.items = [{id:'m',scope:'private:web:owner',content:'麦田 <img src=x> '+owner}];
    env.memories.status='success';
    env.experiences.data.visual_items=[{id:'t',scope:'private:web:owner',text:'one',reply:'晚霞',actual_parts:[],usage:[]}];
    env.experiences.status='success';
    return { ok:true,envelopes:env,backend_reachable:true };
  };
  api.pmmAdapter.fetchSessionMessages = async id => {
    messages.push(id);
    return fail ? {ok:false,error:'synthetic'} : {ok:true,messages:[{role:'assistant',content:'message-'+owner}]};
  };
  await api.tryHydrateFromLiveServer(); assert.equal(messages.length,0);
  click('#globalSearchInput'); type(q('#haQuery'),'麦田'); assert(!q('#haMatches img'));
  click('#haMatches button'); await drain(); assert.equal(q('#inputSubpageMemSearch').value,'麦田');
  click('#globalSearchInput');type(q('#haQuery'),'晚霞');click('#haMatches button');await drain();
  assert.equal(q('#lifeExperienceSearch').value,'晚霞'); assert(q('.life-event'));
  await api.switchUserNav('parlor'); assert.match(q('#parlorChatHistoryBox').textContent,/message-A/);
  type(q('#inputParlorMessage'),'draft-A');
  await api.tryHydrateFromLiveServer(undefined,{preserveSubpageDom:true}); assert.equal(q('#inputParlorMessage').value,'draft-A');
  const history = api.pmmAdapter.fetchSessionMessages;
  let resolveOld;
  api.pmmAdapter.fetchSessionMessages = () => new Promise(resolve=>{resolveOld=resolve});
  const oldRequest = api.switchUserNav('parlor');
  await api.switchUserNav('growth');
  resolveOld({ok:true,messages:[{role:'user',content:'late'}]});await oldRequest;
  assert.equal(q('#userSubpageContainer').dataset.page,'growth');
  api.pmmAdapter.fetchSessionMessages = history;await api.switchUserNav('parlor');
  assert.match(q('#parlorChatHistoryBox').textContent,/message-A/);
  console.log('PASS: delayed chat read cannot replace a later navigation');
  owner='B'; fail=true;
  await api.tryHydrateFromLiveServer();
  assert.doesNotMatch(q('#parlorChatHistoryBox').textContent,/message-A/);assert.equal(q('#inputParlorMessage').value,'');
  fail=false; await api.tryHydrateFromLiveServer();
  assert.match(q('#parlorChatHistoryBox').textContent,/message-B/);
  owner='A'; await api.tryHydrateFromLiveServer(); assert.equal(q('#inputParlorMessage').value,'draft-A');
  const pmm = api.pmmAdapter;
  let ids = [];
  pmm.sendChatMessage = async (sid, text, eid, persona) => {
    assert.equal(persona, 'A'); assert.equal(sid,'same'); assert.equal(text,'draft-A');
    ids.push(eid); return {ok:true,job_id:'job'};
  };
  pmm.pollJobUntilDone = async () => ({ok:false,status:'timeout',error:'timeout'});
  click('#btnSendParlorChat'); await drain(); await drain();
  assert.equal(ids.length,1); assert(q('#btnSendParlorChat').disabled);
  assert(!q('#btnResumeParlorJob').hidden);
  pmm.pollJobUntilDone = async () => ({ok:false,status:'missing',error:'任务已过期'});
  click('#btnResumeParlorJob'); await drain(); await drain();
  assert(!q('#btnSendParlorChat').disabled); assert.equal(q('#inputParlorMessage').value,'draft-A');
  assert.match(q('#parlorSendStatus').textContent,/过期/);
  pmm.pollJobUntilDone = async () => ({ok:true,status:'done',result:{action:'reply',reply:'已收到',
    token_usage:{calls:4,total_tokens:600,retries:1},warning:'合成反馈失败'}});
  click('#btnSendParlorChat'); await drain(); await drain();
  assert.equal(ids.length,2); assert.equal(ids[0],ids[1]); assert.equal(q('#inputParlorMessage').value,'');
  assert.match(q('#parlorSendStatus').textContent,/合成反馈失败.*4 次.*重试.*600 Token/);
  assert.match(w.ParlorView.receiptText({action:'silence',reply:''}),/沉默/);
  assert.match(w.ParlorView.receiptText({reply:'1',token_usage:{calls:2,total_tokens:null,unknown_counts:{total_tokens:1},known_subtotals:{total_tokens:20}}}),/已知 20 Token.*1 次未报告/);
  assert.doesNotMatch(w.ParlorView.receiptText({reply:'1',replayed:true,token_usage:{calls:2,total_tokens:50}}),/50 Token/);
  assert.match(w.ParlorView.statusText({status:'failed',error:'合成错误'}),/合成错误/);
  console.log('PASS: expired job recovery, same-event retry, warning, silence, incomplete usage and replay');
  await api.switchDataSourceMode('mock');assert.equal(api.getParlorState().messages.length,0);
  assert.equal(api.guardWrite('smoke').allowed,false);
  assert(!requests.some(r=>r[0]!=='GET')); assert.deepEqual(errors,[]);
  console.log('PASS: record search, escaped results, same session ID in two roles, failed history, mock write guard');
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>w.close());
