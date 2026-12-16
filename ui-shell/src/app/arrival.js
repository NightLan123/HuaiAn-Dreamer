/* Settings are applied only by explicit actions. No API keys in browser storage. */
(function(win){
  const esc = x => win.PsychViz.escape(String(x ?? ''));
  const by = id => document.getElementById(id);
  const shell = () => win.__HUAIAN_PHASE20_SHELL__;
  const profile = () => shell().getActiveEnvelopes().characterProfile?.data;
  const protocols = {ollama:'本地 Ollama',chat_completions:'OpenAI 兼容',responses:'OpenAI Responses',anthropic:'Anthropic',gemini:'Gemini',azure_chat:'Azure OpenAI'};
  const footer = '<div id="arrivalNote" role="status" aria-live="polite"></div>';
  function view(env,type){
    const p=env.characterProfile?.data||{}, c=p.config||{}, setup=type==='setup';
    const title=setup?'快速连接':'完整备份';
    const body=setup?`
      <div class="arr-grid">
        <label>服务类型<select id="arrProvider">${Object.entries(protocols).map(([id,name])=>`<option value="${id}" ${id===c.provider?'selected':''}>${name}</option>`).join('')}</select></label>
        <label>模型名称<input id="arrModel" value="${esc(c.model)}" placeholder="按服务商提供的名称填写"></label>
        <label class="arr-full">服务地址<input id="arrUrl" type="url" value="${esc(c.base_url)}" placeholder="填写包含版本路径的接口地址"></label>
        <label class="arr-full">API 密钥<input type="password" id="arrKey" autocomplete="new-password" placeholder="${c.has_api_key?'已保存，地址相同可留空保留':'本地模型一般留空'}"></label>
      </div>
      <p class="arr-hint">密钥保存在本机配置文件中，未加密。更换服务商请重新填写。保存会把对话模型的连接复制给 PMM-A，PMM-B 共用 A。<button data-arr="advanced">分开设置 ↗</button></p>
      <label class="arr-choice"><input type="checkbox" id="arrBudget" ${c.economy?'checked':''}><span><b>经济模式</b><small>缩短送入模型的历史节选，保留本地原始记录。可能漏掉较早的细节。</small></span></label>
      <div class="arr-actions"><button class="arr-primary" data-arr="save">保存共用连接</button><button data-arr="budget">仅保存经济模式</button></div>
      <div id="arrNext" hidden><button data-arr="chat">进入会客室 →</button><button data-arr="probe">测试对话模型（可能计费）</button></div>`:`
      <p>带走「${esc(p.name)}」的聊天记录、记忆、关系、模型参数和执行记录。只含这位角色，不含连接密钥。压缩文件没有加密，请妥善保管。</p>
      <div class="arr-actions"><button class="arr-primary" data-arr="download">下载压缩备份</button><button data-arr="roles">人格包与角色管理 →</button></div>
      <hr><label class="arr-file">从文件恢复<input id="arrFile" type="file" accept=".json,.gz,application/json,application/gzip"></label>
      <p class="arr-hint">支持旧版 JSON 和新版 JSON.GZ，原文上限 128 MB。选择文件只读取摘要，确认后再校验并写入。</p>
      <div id="arrPreview" hidden><p></p><button class="arr-primary" data-arr="restore"></button></div>`;
    return {title,badgeText:p.name||'本机',badgeClass:'live',html:`<section class="arr" data-owner="${esc(p.id)}"><div class="arr-top"><b>${setup?'一处填写，三处使用':'把相处的日子留下来'}</b><small>${setup?'保存时不会发送测试请求':'每份档案只对应一个身份'}</small></div>${body}${footer}</section>`};
  }
  let busy=false;
  async function handle(action){
    const root=document.querySelector('#shellModalBody .arr');
    if(!root||busy)return;
    const owner=root.dataset.owner, api=shell(), a=api.pmmAdapter, note=by('arrivalNote');
    if(action==='advanced'||action==='chat'||action==='roles'){
      api.closeModal();
      if(action==='advanced'){api.switchMode('developer');api.switchDevNav('model_cfg');}
      else if(action==='roles')api.openModal('persona_manager');
      else {api.switchMode('user');api.switchUserNav('parlor');}
      return;
    }
    if(!api.guardWrite('arrival',{feedbackEl:note}).allowed)return;
    function valid(){if(!owner||owner!==profile()?.id||!root.isConnected)throw new Error('当前角色已变化，请重新打开。');}
    const show=(msg,bad=false)=>{note.textContent=msg;note.classList.toggle('bad',bad);note.scrollIntoView?.({block:'nearest'});};
    busy=true;
    root.querySelectorAll('button,input,select').forEach(b=>b.disabled=true);
    try {
      valid();
      show('正在处理…');
      if(!a.bootstrapped)await a.bootstrap();
      if(!a.csrfToken)throw new Error('请刷新页面以连接本地服务。');
      const headers={'X-CSRF-Token':a.csrfToken,'X-App-Client-Version':a.clientVersion,'X-HuaiAn-Persona':owner};
      async function request(url,body,download=false){
        valid();
        const response=await fetch(url,{method:body?'POST':'GET',headers,body,signal:AbortSignal.timeout(180000)});
        if(!response.ok)throw new Error((await response.json()).error||'操作未完成');
        return download?response.blob():response.json();
      }
      if(action==='save'||action==='budget'){
        let patch={persona_id:owner,economy:by('arrBudget').checked,only_budget:action==='budget'};
        if(action==='save'){
          Object.assign(patch,{provider:by('arrProvider').value,base_url:by('arrUrl').value.trim(),model:by('arrModel').value.trim(),api_key:by('arrKey').value.trim()||null});
          if(!patch.model||!patch.base_url)throw new Error('先填写服务地址和模型名称。');
          const c=profile().config;
          if((c.pmm?.api?.model||!c.pmm281?.b_share_a)&&!confirm('将覆盖 PMM-A 的原连接，并让 B 共用 A。继续保存？')){show('已取消，原配置未变。');return;}
        }
        const result=await a.postJson('/api/quick-setup',patch,30000);
        if(result.status!=='success')throw new Error(result.error||'未保存');
        valid();by('arrKey').value='';
        if(action==='save')by('arrNext').hidden=false;
        show(action==='budget'?'经济模式已'+(patch.economy?'开启':'关闭')+'，连接未变。':'配置已保存，尚未测试。可以直接开始对话。');
        await api.tryHydrateFromLiveServer(undefined,{forceFullRefresh:true});
        if(profile()?.id===owner&&by('arrKey'))by('arrKey').placeholder=profile()?.config?.has_api_key?'已保存，地址相同可留空保留':'本地模型一般留空';
      } else if(action==='probe'){
        const answer=await request('/api/test-model','{}');
        show(answer.ok?'对话模型测试通过。':'未确认连接，请检查配置。',!answer.ok);
      } else if(action==='download'){
        const blob=await request('/api/export?gzip=1&persona_id='+encodeURIComponent(owner),undefined,true);
        valid();
        const url=URL.createObjectURL(blob),link=document.createElement('a');
        link.href=url;link.download='HuaiAn_'+owner.slice(0,8)+'_'+Date.now()+'.json'+(blob.type.includes('gzip')?'.gz':'');
        document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
        show('已生成备份 · '+(blob.size/1e6).toFixed(2)+' MB，请在下载目录确认。');
      } else if(action==='inspect'||action==='restore'){
        const file=by('arrFile').files[0],preview=by('arrPreview');
        if(action==='inspect'){
          preview.hidden=true;delete preview.dataset.hash;
          if(!file){show('');return;}
          if(file.size>128000000)throw new Error('文件超过 128 MB。');
          const info=await request('/api/restore/inspect',file);valid();
          preview.dataset.hash=info.sha256;
          const stamp=new Date(info.exported_at*1000);
          preview.querySelector('p').textContent=`「${info.name}」 · ${info.messages} 条消息 · ${info.memories} 条记忆 · ${stamp.toLocaleString('zh-CN')}。${info.overwrite?'将替换当前聊天和人格状态，原状态会先保存至本机。':'恢复为独立角色并切换，原角色保留。'}`;
          preview.querySelector('button').textContent=info.overwrite?'确认覆盖当前角色':'确认恢复为新角色';
          preview.hidden=false;show('已读取摘要。恢复时将执行完整校验。');
        }else{
          if(!file||!preview.dataset.hash)throw new Error('请先选取文件。');
          headers['X-HuaiAn-Digest']=preview.dataset.hash;
          const result=await request('/api/restore',file);
          if(!result.ok)throw new Error('恢复未完成');
          location.reload();
        }
      }
    }catch(e){show(['TimeoutError','TypeError'].includes(e.name)?'连接中断或超时。请刷新并核对角色与记录，避免重复操作。':e.message,true);}
    finally{busy=false;root.querySelectorAll('button,input,select').forEach(b=>b.disabled=false);}
  }
  document.addEventListener('click',e=>{const b=e.target.closest('[data-arr]');if(b)handle(b.dataset.arr);});
  document.addEventListener('change',e=>{
    if(e.target.id==='arrFile')handle('inspect');
    if(e.target.id==='arrProvider'){
      const address=by('arrUrl'),local='http://127.0.0.1:11434';
      if(address.value===local&&e.target.value!=='ollama')address.value='';
      if(!address.value&&e.target.value==='ollama')address.value=local;
      by('arrKey').value='';
    }
  });
  document.addEventListener('input',e=>{
    if(e.target.id==='arrUrl'&&by('arrKey'))by('arrKey').value='';
    if(e.target.closest('.arr-grid')&&by('arrNext')){
      by('arrNext').hidden=true;
      by('arrivalNote').textContent='';
    }
  });
  win.Arrival={view,busy:()=>busy};
})(window);
