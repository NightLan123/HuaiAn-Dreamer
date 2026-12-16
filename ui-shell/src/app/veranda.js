/* Display-only controls for both workspaces. No fetches, model calls or persisted search history. */
(function (win) {
  'use strict';
  const byId = id => document.getElementById(id);
  const all = sel => [...document.querySelectorAll(sel)];
  const finder = byId('haFinder'), query = byId('haQuery'), list = byId('haMatches');
  const shell = () => win.__HUAIAN_PHASE20_SHELL__;
  const escape = win.escapeHtml;
  const narrow = win.matchMedia('(max-width: 900px)');
  let context, menuButton, index = 0, matches = [];
  const localTime = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  function clock() {
    const date = new Date(), hour = date.getHours();
    const greeting = hour < 5 ? '夜深了' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
    byId('haDate').textContent = date.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });
    byId('haClock').textContent = localTime.format(date);
    byId('haGreeting').textContent = greeting + '，欢迎回来。';
  }
  clock();
  function alignClock() {
    win.setTimeout(() => { if (!document.hidden) clock(); alignClock(); }, 60020 - Date.now() % 60000);
  }
  alignClock();
  const audioButtons = all('[data-ha-sound]');
  let audio, chimeTimer, enabled = false;
  // Glass-like partials. No sound until the visitor explicitly turns it on.
  function ring() {
    clearTimeout(chimeTimer);
    if (!enabled || document.hidden || !audio || audio.state !== 'running') return;
    const now = audio.currentTime, notes = [987.77, 1174.66, 1479.98, 1760];
    const n = Math.floor(Math.random() * 3);
    [0, .19, .56].forEach((offset, i) => {
      const t = now + offset + Math.random() * .085;
      const pitch = notes[(n + [0,1,0][i]) % notes.length] * (1 + Math.random() * .004);
      [1, 2.67, 4.16].forEach((ratio, j) => {
        const wave = audio.createOscillator(), gain = audio.createGain();
        wave.frequency.value = pitch * ratio;
        gain.gain.setValueAtTime(.00001, t);
        gain.gain.exponentialRampToValueAtTime(.023 / ((i + 1) * (j + 1)), t + .008);
        gain.gain.exponentialRampToValueAtTime(.00001, t + 2.9 / (j + 1));
        wave.connect(gain).connect(audio.destination);
        wave.start(t); wave.stop(t + 3);
      });
    });
    chimeTimer = win.setTimeout(ring, 9500 + Math.random() * 14500);
  }
  async function toggleChime() {
    clearTimeout(chimeTimer);
    audioButtons.forEach(b => b.disabled = true);
    try {
      if (enabled) { enabled = false; await audio.close(); audio = null; }
      else {
        audio = new (win.AudioContext || win.webkitAudioContext)();
        await audio.resume(); enabled = true; ring();
      }
      for (const b of audioButtons) {
        b.setAttribute('aria-pressed', String(enabled));
        b.title = enabled ? '关闭风铃声' : '开启风铃声';
        b.setAttribute('aria-label', b.title);
        b.querySelector('span').textContent = enabled ? '风铃已开' : '风铃';
        b.disabled = false;
      }
    } catch {
      enabled = false;
      for (const b of audioButtons) b.querySelector('span').textContent = '声音不可用';
    }
  }
  document.addEventListener('visibilitychange', async () => {
    if (!document.hidden) clock();
    if (!enabled || !audio) return;
    clearTimeout(chimeTimer);
    if (document.hidden) await audio.suspend().catch(() => {});
    else { await audio.resume().catch(() => {}); ring(); }
  });
  function menu(button) {
    if (menuButton) {
      menuButton.closest('header').parentElement.classList.remove('ha-open');
      menuButton.setAttribute('aria-expanded', 'false');
    }
    menuButton = button;
    if (button) {
      button.closest('header').parentElement.classList.add('ha-open');
      button.setAttribute('aria-expanded', 'true');
      byId(button.getAttribute('aria-controls')).querySelector('button.active,button')?.focus();
    }
  }
  narrow.addEventListener('change', () => menu(null));
  const pageIndex = all('#userNav [data-user-nav], #devNav [data-dev-nav]').map(b => ({
    mode: b.dataset.devNav ? 'developer' : 'user', page: b.dataset.devNav || b.dataset.userNav,
    label: b.textContent.trim(), category: b.dataset.devNav ? '开发' : '陪伴'
  }));
  const aliases = { parlor: '聊天 消息 对话 chat', model_cfg: 'API key 设置 大模型 配置', role_info: '角色 导出 导入 创建 切换', run_state: 'token 用量', persona_set: '人格 68 HEXACO' };
  function results(env, term) {
    const q = term.trim().toLowerCase();
    if (!q) return ['parlor','memories','psych_state','model_cfg','role_info','run_state'].map(p => pageIndex.find(x => x.page === p)).filter(Boolean);
    const test = v => String(v ?? '').toLowerCase().includes(q);
    const rows = pageIndex.filter(p => test(p.label) || test(p.page) || test(aliases[p.page]));
    function add(data, category, page, format, field) {
      let count = 0;
      for (const item of data || []) {
        const label = String(format(item) || '').trim();
        if (!test(label)) continue;
        rows.push({ label, category, page, mode: 'user', field });
        if (++count >= 8) break;
      }
    }
    add(env.memories?.data?.items, '记忆', 'memories', m => m.content, '#inputSubpageMemSearch');
    add(env.experiences?.data?.visual_items, '经历', 'experiences', t => [t.text,t.reply,...(t.actual_parts || [])].filter(Boolean).join(' · '), '#lifeExperienceSearch');
    add(env.personality?.data?.editable_constructs, '构念', 'persona_analysis', c => [c.name_zh,c.id].filter(Boolean).join(' · '), '[data-pv-search]');
    return rows;
  }
  function highlight(next) {
    if (!matches.length) return;
    index = (next + matches.length) % matches.length;
    [...list.children].forEach((el, i) => el.classList.toggle('ha-selected', i === index));
    list.children[index]?.scrollIntoView?.({ block: 'nearest' });
    query.setAttribute('aria-activedescendant', 'haRow' + index);
  }
  function search() {
    const term = query.value.trim();
    matches = results(shell().getActiveEnvelopes(), term);
    byId('haMatchInfo').textContent = !term ? '常用页面' : matches.length ? '找到以下匹配项 · 每类记录最多展示 8 条' : '没有匹配项，试试更短的关键词。';
    list.innerHTML = matches.map((m, i) => {
      const start = Math.max(0, m.label.toLowerCase().indexOf(term.toLowerCase()) - 20);
      const text = (start ? '…' : '') + m.label.slice(start, start + 105) + (m.label.length > start + 105 ? '…' : '');
      return '<button type="button" id="haRow' + i + '" data-hit="' + i + '"><small>' + m.category +
        '</small><span>' + escape(text) + '</span><b aria-hidden="true">↗</b></button>';
    }).join('');
    query.removeAttribute('aria-activedescendant');
    highlight(0);
  }
  function openFinder() {
    if (document.querySelector('dialog[open],.viz-drawer-backdrop:not([hidden])') || shell().getCurrentOpenModalKey() || document.body.classList.contains('layout-edit-active')) return;
    menu(null); finder.showModal(); search(); query.focus();
  }
  function resetFinder() { query.value = ''; matches = []; list.replaceChildren(); }
  finder.addEventListener('close', resetFinder);
  query.addEventListener('input', search);
  query.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (['ArrowDown','ArrowUp','Enter'].includes(e.key)) {
      e.preventDefault();
      if (e.key === 'Enter') list.children[index]?.click();
      else highlight(index + (e.key === 'ArrowDown' ? 1 : -1));
    }
  });
  list.addEventListener('click', async e => {
    const hit = matches[e.target.closest('[data-hit]')?.dataset.hit];
    if (!hit) return;
    const term = query.value.trim(), owner = context;
    finder.close();
    const api = shell();
    if (byId('userShellViewport').hidden !== (hit.mode === 'developer')) api.switchMode(hit.mode);
    if (hit.mode === 'developer') api.switchDevNav(hit.page);
    else await api.switchUserNav(hit.page);
    if (owner !== context || !hit.field) return;
    const input = document.querySelector('#userSubpageContainer ' + hit.field);
    if (input) {
      // The finder searches all records already returned for this role. A prior
      // page filter must not silently discard the selected hit.
      if (hit.page === 'memories') {
        win.MemoryGraphView.handleChange({id:'selectMemoryScope',value:'*'});
        win.MemoryGraphView.handleChange({id:'selectMemoryNodeType',value:'all'});
        const reset = document.querySelector('#userSubpageContainer [data-mem-filter="all"]');
        if (reset) win.MemoryGraphView.handleClick(reset);
      } else if (hit.page === 'experiences') {
        const reset = document.querySelector('#userSubpageContainer [data-life-action="clear-experience"]');
        if (reset) win.LifeViews.handleClick(reset);
      } else if (hit.page === 'persona_analysis') {
        win.PersonalityView.reset(win.PersonalityView.getState().persona);
        const parent = input.closest('.pv-controls');
        for (const select of parent.querySelectorAll('select')) select.selectedIndex = 0;
      }
      input.value = term; input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    }
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b?.matches('.ha-menu')) { menu(menuButton ? null : b); return; }
    if (menuButton && (b || !e.target.closest('nav'))) menu(null);
    if (b?.matches('[data-ha-group]')) {
      const group = b.dataset.haGroup;
      for (const tab of all('[data-ha-group]')) tab.setAttribute('aria-pressed', String(tab === b));
      for (const section of all('[data-ha-section]')) section.hidden = group !== 'all' && section.dataset.haSection !== group;
    }
    if (b?.matches('[data-ha-sound]')) toggleChime();
    if (b?.matches('#haEnlarge')) { clock(); byId('haImmersive').showModal(); }
    if (b?.matches('[data-ha-close]')) b.closest('dialog').close();
    if (b?.matches('#globalSearchInput,#devTopSearchBtn')) openFinder();
    if (b?.matches('#haRefresh')) {
      b.disabled = true; b.setAttribute('aria-busy', 'true');
      shell().pollingScheduler.tick('manual').finally(() => {
        b.removeAttribute('aria-busy');
        b.disabled = shell().getActiveEnvelopes().mode === 'mock';
      });
    }
  });
  document.addEventListener('keydown', e => {
    if (e.isComposing || e.defaultPrevented) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openFinder(); }
    if (e.key === 'Escape' && !menuButton && !document.querySelector('dialog[open],.viz-drawer-backdrop:not([hidden])') && !shell().getCurrentOpenModalKey() && byId('userShellViewport').classList.contains('ha-focus-chat') && !byId('userShellViewport').hidden) byId('haFocusChat')?.click();
    if (e.key === 'Escape' && menuButton) { menuButton.focus(); menu(null); }
    if (['Enter',' '].includes(e.key) && e.target.matches('[data-ha-action]')) { e.preventDefault(); e.target.click(); }
  });
  for (const el of all('.card-title-group[data-user-nav], .card-title-group[data-open-modal], #userMoodBadgePill, .card-connection-status, .dev-service-card')) {
    el.tabIndex = 0; el.dataset.haAction = ''; el.setAttribute('role', 'button');
  }
  function sync(env, key, sessionId) {
    if (context !== key) {
      if (finder.open) finder.close();
      resetFinder(); context = key;
    }
    const profile = env.characterProfile?.data;
    if (finder.open) search();
    byId('haTalk').textContent = sessionId && env.mode === 'live' ? '继续对话' : '进入会客室';
    const badge = byId('userTopSourceBadge');
    const isMock = env.mode === 'mock', error = env.overall_status === 'error', partial = env.overall_status === 'partial';
    badge.textContent = isMock ? 'MOCK · 演示' : error ? '读取失败' : partial ? '部分数据不可用' : '本地记录';
    if (!error) badge.title = isMock ? '演示数据与真实档案隔离' : '本地接口读取成功 ' + env.ok_endpoints_count + ' / ' + env.total_endpoints_count;
    const last = new Date(env.fetched_at);
    byId('haLastRead').textContent = !isMock && !error && Number.isFinite(last.getTime()) ? localTime.format(last) + ' 读取' : '';
    const refresh = byId('haRefresh');
    if (!refresh.hasAttribute('aria-busy')) refresh.disabled = isMock;
    const needsModel = !isMock && profile?.config && !String(profile.config.model || '').trim();
    const partialSetup = !isMock && profile?.config?.pmm281?.mode==='full' && !profile.config.pmm?.api?.model;
    byId('haSetup').hidden = !needsModel && !partialSetup;
    if (partialSetup) byId('haSetupText').textContent = '对话模型已填写，心理评价还缺少连接。';
    if (needsModel) byId('haSetupText').textContent = '第一次来？填一组模型信息就能开始对话。';
    const role = byId('userRoleDataBtn');
    role.title = (profile?.name || '角色') + ' · 切换角色';
  }
  win.Veranda = { sync, results, closeMenu: () => menu(null) };
})(window);
