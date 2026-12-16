(function(win){
  'use strict';
  const shell=()=>win.__HUAIAN_PHASE20_SHELL__;
  const by=id=>document.getElementById(id);
  const esc=x=>win.PsychViz.escape(String(x??''));
  const modes=['安静倾听','轻松幽默','坦率直接','好奇健谈','温和克制','善于追问'];
  const questions=['如何称呼','相处方式','确认设定'];
  const params=new URLSearchParams(location.search);
  let busy=false;
  function wizard(env){
    const p=env.characterProfile?.data||{};
    return {title:'新建角色',badgeClass:'live',badgeText:'本地创建',html:`<section class="arr meet" data-author="${esc(p.id)}">
      <ol>${questions.map((v,i)=>`<li ${i?'':'aria-current="step"'}>0${i+1}　${v}</li>`).join('')}</ol>
      <div data-leaf="0">
        <div class="arr-top"><b>先认识一下吧。</b><small>取一个你愿意喊出口的名字。</small></div>
        <div class="arr-grid">
          <label>角色名字<input id="meetName" maxlength="60" placeholder="例如，槐夏" required></label>
          <label>角色如何自称<input id="meetSelf" maxlength="60" value="我" required></label>
        </div>
        <label>背景与日常 · 选填<textarea id="meetSeed" rows="4" maxlength="8000" placeholder="住在河边的小镇，喜欢在傍晚散步，随身带着一本速写簿。"></textarea></label>
      </div>
      <div data-leaf="1" hidden>
        <label>希望对方怎样与你交流？</label>
        <div class="arr-actions">${modes.map(v=>`<button type="button" data-trait="${v}" aria-pressed="false">${v}</button>`).join('')}</div>
        <label>说话习惯或偏好 · 选填<textarea id="meetVoice" rows="4" maxlength="3800" placeholder="我说累了的时候，先陪我聊两句。除非我主动问，否则不用列建议清单。"></textarea></label>
        <p class="arr-hint">这些会写入初始人格设定。信任程度、情绪和长期特征仍需从互动中观察。</p>
      </div>
      <div data-leaf="2" hidden>
        <div class="arr-top"><b id="meetTitle"></b><small id="meetRef"></small></div>
        <div class="meet-review"><b>背景与日常</b><p id="meetBackground"></p><b>初始人格</b><p id="meetCharacter"></p></div>
        <p class="arr-hint">新角色会沿用「${esc(p.name)}」的模型连接和经济模式，使用独立记忆。QQ 与主动联系默认关闭。创建不调用模型。</p>
      </div>
      <div id="meetFeedback" role="status"></div>
      <div class="arr-actions"><button type="button" data-step="-1">返回角色列表</button><button type="button" class="arr-primary" data-step="1">下一步 →</button></div>
    </section>`};
  }
  function draft(root){
    const selected=[...root.querySelectorAll('[data-trait][aria-pressed=true]')].map(b=>b.dataset.trait);
    return {expected_active:root.dataset.author,name:by('meetName').value.trim(),seed:by('meetSeed').value.trim(),
      character:{self_reference:by('meetSelf').value.trim(),initial_personality:[selected.join('、'),by('meetVoice').value.trim()].filter(Boolean).join('\n')}};
  }
  async function change(btn){
    if(busy)return;
    const root=btn.closest('.meet'),api=shell(),note=by('meetFeedback');
    const n=Number(root.querySelector('[data-leaf]:not([hidden])').dataset.leaf)+Number(btn.dataset.step);
    const body=draft(root);
    note.textContent='';
    if(n<0){api.openModal('persona_manager');return;}
    if(!body.name||!body.character.self_reference){
      note.textContent='请填写名字和自称。';by(!body.name?'meetName':'meetSelf').focus();return;
    }
    if(n===3){
      const owner=api.getActiveEnvelopes().characterProfile?.data;
      if(!api.guardWrite('new_friend',{feedbackEl:note}).allowed)return;
      if(owner?.id!==body.expected_active){note.textContent='当前角色已变化，请重新打开引导。';return;}
      if(!root.dataset.request)root.dataset.request=crypto.randomUUID();
      body.creation_id=root.dataset.request;
      busy=true;
      root.querySelectorAll('button').forEach(b=>b.disabled=true);
      note.textContent='正在保存独立档案…';
      try{
        const r=await api.pmmAdapter.postJson('/api/persona/new',body,60000);
        if(r.status!=='success')throw new Error(r.error||'未能确认创建结果');
        const updated=await api.tryHydrateFromLiveServer(undefined,{forceFullRefresh:true});
        if(!updated.persona_id||updated.persona_id!==r.data.identity?.id)throw new Error('已保存，页面未同步');
        busy=false;api.closeModal();api.switchMode('user');await api.switchUserNav('parlor');
        by('inputParlorMessage')?.focus();
      }catch(e){note.textContent=e.message+'。请先核对角色列表，避免重复创建。';}
      finally{busy=false;root.querySelectorAll('button').forEach(b=>b.disabled=false);}
      return;
    }
    root.querySelectorAll('[data-leaf]').forEach(el=>el.hidden=Number(el.dataset.leaf)!==n);
    root.querySelectorAll('li').forEach((el,i)=>el.setAttribute('aria-current',i===n?'step':'false'));
    by('meetTitle').textContent=body.name;by('meetRef').textContent='自称 · '+body.character.self_reference;
    by('meetBackground').textContent=body.seed||'暂时留白';
    by('meetCharacter').textContent=body.character.initial_personality||'暂时留白';
    root.querySelector('[data-step="-1"]').textContent=n?'上一步':'返回角色列表';
    root.querySelector('[data-step="1"]').textContent=n===2?'创建并开始对话':'下一步 →';
    by('shellModalBody').scrollTop=0;
    root.querySelector('[data-leaf]:not([hidden]) :is(input,button)')?.focus();
  }
  document.addEventListener('click',e=>{
    const chip=e.target.closest('[data-trait]');
    if(chip?.closest('.meet'))chip.setAttribute('aria-pressed',String(chip.getAttribute('aria-pressed')!=='true'));
    const step=e.target.closest('[data-step]');
    if(step?.closest('.meet'))change(step);
    if(e.target.closest('#haMini')){
      const api=shell(),link=new URL('/',location.origin);
      link.searchParams.set('mini','1');
      const s=api.getParlorState().session_id;
      if(s)link.hash=new URLSearchParams({sid:s,owner:api.getActiveEnvelopes().characterProfile?.data?.id}).toString();
      const child=win.open(link,'huaianMini','popup,width=440,height=720,resizable=yes');
      if(child)child.focus();else by('parlorSendStatus').textContent='浏览器拦截了小窗，请允许本机页面打开弹窗。';
    }
    if(e.target.closest('#miniBack')){
      document.documentElement.classList.remove('mini');
      history.replaceState(null,'','/');
      shell().switchUserNav('observe');
    }
  });
  function start(){
    if(params.get('mini')!=='1')return;
    const api=shell(),p=api.getActiveEnvelopes().characterProfile?.data;
    if(!p?.id)return;
    document.documentElement.classList.add('mini');
    api.switchUserNav('parlor');
  }
  win.Companion={wizard,start,busy:()=>busy};
})(window);
