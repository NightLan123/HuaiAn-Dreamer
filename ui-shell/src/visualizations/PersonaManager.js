/* Role lifecycle uses the original package and subject APIs. */
(function (global) {
  'use strict';
  const esc = global.escapeHtml;
  let busy = false;
  function render(env) {
    const p = env.characterProfile?.data || {}, catalog = p.personas_catalog || [], trash = p.personas_trash || [];
    const row=(r,archived=false)=>`<div class="folio-row">
      <i aria-hidden="true">${esc(Array.from(r.name||'客')[0])}</i>
      <div><b>${esc(r.name)}</b><small>${esc((r.id||'').slice(0,8))}</small></div>
      ${archived?`<button type="button" data-persona-restore="${esc(r.id)}">移出回收站</button>`:
      r.id===p.id?'<span>当前角色</span>':`<button type="button" data-switch-persona="${esc(r.id)}">切换</button><button type="button" class="muted" data-persona-archive="${esc(r.id)}">移入回收站</button>`}</div>`;
    return `<div data-persona-manager="${esc(p.id || '')}" class="arr folio">
      <div class="arr-top"><b>${esc(p.name||'未读取')}</b><small>${catalog.length} 位角色 · 每位角色单独保存记忆与对话</small></div>
      <div class="arr-actions">
        <button class="arr-primary" type="button" data-open-modal="new_friend">＋ 新建角色</button>
        <button type="button" data-open-modal="quick_setup">快速连接与经济模式</button>
        <button type="button" data-open-modal="backup">完整备份与恢复</button>
      </div>
      <div class="folio-list">${catalog.map(r=>row(r)).join('')||'角色目录未读取，请刷新。'}</div>
      <div id="personaManagerFeedback" role="status" aria-live="polite"></div>
      <details open><summary>人格包迁移</summary>
        <p class="arr-hint">人格包不含完整聊天记录和密钥。导入将新增角色并切换，沿用当前模型连接。同一身份请直接切换或从回收站恢复。</p>
        <label>导入人格包 · JSON，最大 64 MB<input type="file" id="managerPersonaFile" accept=".json,application/json"></label>
        <div class="folio-export"><select aria-label="导出范围" id="managerPersonaScope"><option value="continuity">连续人格包 · 含学习参数、记忆与关系</option><option value="template">角色模板 · 含筛选后的设定与示范</option></select><button type="button" data-persona-export>导出当前角色</button></div>
        <small>两种文件都可能包含个人资料，请谨慎分享。</small>
      </details>
      <details><summary>回收站 · ${trash.length}</summary>${trash.map(r=>row(r,true)).join('')||'<p>回收站为空。</p>'}</details>
    </div>`;
  }
  function feedback(message, failed = false) {
    const el = document.getElementById('personaManagerFeedback');
    if (el) { el.textContent = message; el.style.color = failed ? '#B83B2A' : '#3E5626'; }
  }
  async function operate(services, endpoint, body, message) {
    if (busy || !services.guard()) return;
    const ctx = services.context();
    busy = true; services.setBusy(true); feedback('正在处理，请稍候…');
    try {
      const result = await services.adapter.postJson(endpoint, body, 60000);
      if (result.status !== 'success') throw new Error(result.error || '操作未完成');
      const refreshed = await services.changed(ctx);
      feedback(refreshed ? message : `${message}；列表暂未刷新成功，请刷新页面后确认，不要重复提交。`);
    } catch (err) {
      const uncertain = /超时|中断|连接失败/.test(err.message);
      feedback(uncertain ? `${err.message}。请先刷新角色目录确认结果，避免重复提交。` : err.message, true);
    } finally { busy = false; services.setBusy(false); }
  }
  async function click(target, services) {
    const button = target.closest('[data-persona-export],[data-persona-archive],[data-persona-restore]');
    if (!button) return false;
    if (busy || button.disabled) return true;
    const p = services.profile(), ctx = services.context();
    if (!p?.id || document.querySelector('[data-persona-manager]')?.dataset.personaManager !== p.id) { feedback('角色目录已变化，请重新打开管理窗口。', true); return true; }
    if (button.hasAttribute('data-persona-export')) {
      if (!services.guard()) return true;
      const scope = document.getElementById('managerPersonaScope').value;
      busy = true; services.setBusy(true); feedback('正在准备导出…');
      try {
        const result = await services.adapter.fetchJson(`/api/persona/export?scope=${encodeURIComponent(scope)}&persona_id=${encodeURIComponent(p.id)}`, 60000);
        if (result.status !== 'success') throw new Error(result.error || '导出失败');
        if (!services.isCurrent(ctx) || result.data?.profile?.id !== p.id) throw new Error('当前角色已变化，未下载可能属于其他角色的文件');
        if (typeof result.rawPackage !== 'string') throw new Error('未收到完整的人格包原文，请刷新页面后重试');
        const url = URL.createObjectURL(new Blob([result.rawPackage], { type: 'application/json;charset=utf-8' }));
        const a = document.createElement('a'); a.href = url;
        a.download = `${(p.name || '角色').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')}_${scope}.json`;
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        feedback('已生成下载文件。');
      } catch (err) { feedback(err.message, true); }
      finally { busy = false; services.setBusy(false); }
    } else {
      const restore = button.hasAttribute('data-persona-restore');
      const id = restore ? button.dataset.personaRestore : button.dataset.personaArchive;
      const row = (restore ? p.personas_trash : p.personas_catalog)?.find(r => r.id === id);
      if (!row) { feedback('角色目录已变化，请重新打开。', true); return true; }
      if (!restore && !global.confirm(`将「${row.name}」移入回收站？\n会停止此角色的后台处理，聊天、记忆和参数保留，可以恢复。`)) return true;
      await operate(services, restore ? '/api/persona/restore' : '/api/persona/delete',
        { id, confirm_name: row.name, expected_active: p.id }, restore ? `已恢复「${row.name}」，可以切换使用。` : `「${row.name}」已移入回收站。`);
    }
    return true;
  }
  async function change(input, services) {
    if (input.id !== 'managerPersonaFile') return false;
    const file = input.files?.[0], ctx = services.context(); input.value = '';
    if (!file || busy) return true;
    try {
      if (file.size > 64000000) throw new Error('文件超过 64 MB');
      const rawPackage = (await file.text()).replace(/^\uFEFF/, '');
      const pack = JSON.parse(rawPackage);
      if (!services.isCurrent(ctx)) throw new Error('当前角色已变化，请重新选择文件');
      if (!pack || typeof pack !== 'object' || !String(pack.format || '').startsWith('persona-package/')) throw new Error('请选择槐安人格包；完整备份不能从此处导入');
      if (!pack.profile?.id || !pack.profile?.name) throw new Error('人格包缺少角色身份或名称');
      const p = services.profile();
      if ([...(p.personas_catalog || []), ...(p.personas_trash || [])].some(r => r.id === pack.profile.id)) throw new Error('此角色已经存在，请切换使用或从回收站恢复；不会覆盖现有角色');
      if (!global.confirm(`导入「${pack.profile.name}」并切换到此角色？`)) return true;
      await operate(services, '/api/persona/import', rawPackage, `已导入并切换到「${pack.profile.name}」。`);
    } catch (err) { feedback(err instanceof SyntaxError ? '文件不是有效的 JSON 人格包。' : err.message, true); }
    return true;
  }
  global.PersonaManager = { render, click, change };
})(window);
