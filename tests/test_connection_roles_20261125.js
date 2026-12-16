// Offline transport checks; no browser, network, model or user storage.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const c = { console, performance, AbortController, Response, setTimeout, clearTimeout, MockAdapter: class {} };
c.window = c;
vm.createContext(c);
for (const file of ['contracts/DataEnvelope.js', 'adapters/ModelAdapter.js', 'adapters/ConnectionAdapter.js', 'adapters/PMMAdapter.js', 'visualizations/PersonaManager.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'ui-shell/src', file), 'utf8'), c, { filename: file });
}
(async () => {
  const a = new c.PMMAdapter();
  c.fetch = async () => new Response('', { status: 200 });
  let r = await a.bootstrap();
  assert.equal(r.error_code, 'INVALID_RESPONSE'); assert.equal(r.http_status, 200);
  c.fetch = async () => new Response('<html>expired</html>', { status: 401 });
  r = await a.fetchJson('/api/state'); assert.equal(r.error_code, 'HTTP_401');
  c.fetch = async () => { throw new TypeError('unreachable'); };
  assert.equal((await a.bootstrap()).error_code, 'NETWORK_ERROR');
  c.fetch = async (_, { signal }) => ({ ok: true, status: 200, headers: new Headers(),
    json: () => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))) });
  assert.equal((await a.fetchJson('/api/state', 15)).error_code, 'TIMEOUT');
  let requests = [];
  c.fetch = async (url, options) => { requests.push(options.method); return new Response('{}'); };
  a.bootstrapped = false;
  assert.equal((await a.postJson('/api/persona/new', { name: 'synthetic' })).error_code, 'INVALID_RESPONSE');
  assert.deepEqual(requests, ['GET']); // no mutation after a failed handshake
  // Exercise the actual management UI and HTTP adapter, not a reimplementation
  // of the conversion. A numeric value larger than JS safe integers is intentional.
  const raw = '{"format":"persona-package/2.3","profile":{"id":"one","name":"Test"},"p":[0.0,1.0,963457531096233461]}';
  let uploaded, blob;
  const role = {id:'one', name:'Test', personas_catalog:[]};
  const services = {adapter:a, profile:()=>role, context:()=>({}), isCurrent:()=>true, guard:()=>true,
    setBusy:()=>{}, changed:async()=>true};
  c.document={querySelector:()=>({dataset:{personaManager:'one'}}),getElementById:id=>id==='managerPersonaScope'?{value:'continuity'}:null,
    createElement:()=>({click(){},remove(){}}), body:{appendChild(){}}};
  c.Blob=Blob; c.URL={createObjectURL:b=>{blob=b;return 'test';},revokeObjectURL:()=>{}};
  c.confirm=()=>true;
  a.bootstrapped=true; a.csrfToken='test'; a.clientVersion='2.8.3-dev';
  c.fetch=async (url,options)=>{
    if (options.method==='GET') return new Response(raw);
    uploaded=options.body;
    return new Response('{"ok":true}');
  };
  await c.PersonaManager.click({closest:()=>({hasAttribute:key=>key==='data-persona-export'})},services);
  assert.equal(await blob.text(),raw);
  await c.PersonaManager.change({id:'managerPersonaFile',files:[blob]},services);
  assert.equal(uploaded,raw);
  assert.notEqual(JSON.stringify(JSON.parse(raw)),uploaded);
  assert(!JSON.stringify(a.callLog).includes('963457531096233461'));
  c.fetch=async()=>new Response('{"error":"gone"}',{status:404});
  assert.equal((await a.pollJobUntilDone('missing')).status,'missing');
  console.log('PASS: raw package roundtrip including large integer and float types, job expiry');
  let active = 0, peak = 0;
  a.bootstrap = async () => c.DataEnvelopeFactory.live({ csrf: 'synthetic' }, '/api/bootstrap');
  a.fetchJson = async ep => {
    if (ep === '/api/health') return c.DataEnvelopeFactory.live({ ok: true }, ep);
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, 1)); active--;
    return c.DataEnvelopeFactory.error(ep, 'synthetic timeout', 'TIMEOUT', 0);
  };
  r = await a.fetchAllLiveContracts();
  assert.equal(r.error_endpoints_count, 17); assert.equal(r.backend_reachable, true); assert.equal(peak, 4);
  a.bootstrap = async () => c.DataEnvelopeFactory.error('/api/bootstrap', 'synthetic', 'TIMEOUT', 0);
  r = await a.fetchAllLiveContracts();
  assert.equal(r.envelopes, null); assert.equal(r.backend_reachable, true);
  const html = c.PersonaManager.render({ characterProfile: { data: { id: 'a', name: '<script>', personas_catalog: [{ id: 'a', name: '<script>' }, { id: 'b', name: 'B' }], personas_trash: [{ id: 'c', name: 'C' }] } } });
  assert(!html.includes('<script>')); assert(html.includes('data-persona-restore="c"'));
  assert(!html.includes('data-persona-archive="a"')); assert(html.includes('data-persona-archive="b"')); assert(html.includes('managerPersonaFile'));
  const page = fs.readFileSync(path.join(root, 'ui-shell/index.html'), 'utf8');
  assert(page.indexOf('PersonaManager.js') < page.indexOf('phase20Controller.js'));
  console.log('PASS: response classification, body deadline, handshake write guard, bounded reads, role manager rendering and script wiring');
})().catch(err => { console.error(err); process.exitCode = 1; });
