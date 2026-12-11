/* Uses the existing bilingual page, roster validator, backup exporter and dialog. */
(function () {
  'use strict';
  const button=document.getElementById('accountButton'),status=document.getElementById('accountStatus');
  let provider=null,user=null,sync=null,loading=false,ready=false;
  let mode='login',recoveryKey='',sequence=0,working=false;
  const words={
    loading:L('正在读取账号历史','Loading account history'),saved:L('已同步到账号','Saved to your account'),
    pending:L('等待同步','Waiting to sync'),saving:L('正在同步','Syncing'),
    offline:L('同步中断，请在账号中重试','Sync interrupted. Open Account to retry.'),
    size:L('记录超出单次同步容量，请先导出备份','Records exceed the sync limit. Export a backup.'),
    conflict:L('另一台设备更新了记录，请在账号中核对','Another device made changes. Review them in Account.')
  };
  const field=(id,label,type='text',attrs='')=>'<label class="label" for="'+id+'">'+label+'</label><input class="field" id="'+id+'" type="'+type+'" '+attrs+'>';
  const command=(id,label,primary=false)=>'<button type="button" class="'+(primary?'btn':'softbtn')+'" data-account="'+id+'">'+label+'</button>';
  const submit=label=>'<button type="submit" class="btn">'+label+'</button>';
  const toolsRow=content=>'<div class="accountActions">'+content+'</div>';
  const passwordField=(id,label,fresh=false)=>field(id,label,'password','autocomplete="'+(fresh?'new-password':'current-password')+'" '+(fresh?'minlength="8" ':'')+'maxlength="128" required');
  const usernameField=()=>field('accountUsername',L('用户名','Username'),'text','autocomplete="username" autocapitalize="none" minlength="2" maxlength="32" required');
  function textFor(phase){return words[phase]||'';}
  function paint(){
    button.textContent=user?(user.name||user.username||L('我的账号','My account')):L('登录','Sign in');

    button.title=L('个人账号','Account');button.disabled=loading;
    const note=user?(textFor(sync?.phase)||words.loading):'';
    status.textContent=note;status.hidden=!note;
    if(user&&$('#saveState'))$('#saveState').textContent=note;
    if(user&&sync&&!sync.durable&&sync.dirty)status.textContent=L('本页有未同步记录，请保持页面打开并导出备份。','Unsynced changes are only in this tab. Keep it open and export a backup.');
  }
  function feedback(value){const target=$('#accountFeedback');if(target)target.textContent=value;}
  function show(content){
    showModal('account',L('个人账号','Account'),content+'<p id="accountFeedback" role="status" aria-live="polite"></p>','users-round');
  }
  function errorMessage(e){
    const messages={
      USERNAME:L('用户名可用 2 至 32 个中英文字母、数字、下划线或短横线。','Use 2–32 letters, numbers, underscores or hyphens for the username.'),
      TAKEN:L('这个用户名已有人使用，请换一个。','That username is taken. Choose another.'),
      PASSWORD_RULE:L('密码长度须为 8 至 128 个字符。','Use a password between 8 and 128 characters.'),
      CREDENTIALS:L('验证未通过，请核对用户名、密码或恢复码。','Verification failed. Check your username, password or recovery code.'),
      RATE:L('尝试次数过多，请稍后再试。','Too many attempts. Please try again later.'),
      SESSION:L('登录已过期，请重新登录。','Your session expired. Please sign in again.')
    };
    return messages[e?.message]||L('连接未完成，请检查网络并重试。','Could not connect. Check your connection and retry.');
  }
  function paintDialog(){
    if(!ready){show('<p>'+L('正在读取账号…','Loading account…')+'</p>');return;}
    if(user){if(recoveryKey)return recoveryDialog();dashboard();return;}
    const reg=mode==='register',recover=mode==='recover';
    const title=reg?L('创建账号','Create account'):recover?L('重设密码','Reset password'):L('登录','Sign in');
    const help=reg?L('取一个用户名并设置密码。注册后请保存恢复码，以便忘记密码时找回账号。','Choose a username and password. Save the recovery code after registration in case you forget your password.'):
      recover?L('输入用户名和注册时保存的恢复码，再设置新密码。','Enter your username and saved recovery code, then choose a new password.'):
      L('在不同设备登录同一账号，即可查看自己的班级和作业历史。','Sign in to the same account on any device to see your classes and homework history.');
    show('<form data-account-form="login"><p class="hint">'+help+'</p>'+usernameField()+
      (recover?field('accountRecovery',L('恢复码','Recovery code'),'text','autocomplete="off" autocapitalize="none" maxlength="40" required'):'')+
      passwordField('accountPassword',reg||recover?L('设置密码（至少 8 位）','Choose a password (8+ characters)'):L('密码','Password'),reg||recover)+toolsRow(submit(title))+
      toolsRow(mode==='login'?command('register',L('创建新账号','Create account'))+command('recover',L('忘记密码','Forgot password')):command('signin',L('返回登录','Back to sign in')))+'</form>');
  }
  function recoveryDialog(){
    show('<label class="label" for="recoveryKey">'+L('保存你的个人恢复码','Save your recovery code')+'</label><p class="hint">'+L('忘记密码时，凭用户名和此恢复码可找回账号。请保存到自己的密码管理器，或抄下来。','Use this code and your username to recover your account. Save it in your password manager or write it down.')+'</p>'+
      '<input id="recoveryKey" class="field" readonly value="'+esc(recoveryKey)+'">'+toolsRow(command('copyRecovery',L('复制恢复码','Copy recovery code'))+command('ackRecovery',L('已保存，进入课笺','Saved, open Kejian'),true)));
  }
  function dashboard(){
    const accountLabel=user.username;
    const actions=sync?.phase==='conflict'
      ? command('export',L('导出本页修改','Export this tab’s changes'))+command('reviewCloud',L('读取云端版本','Use cloud version'))
      : command('refresh',L('立即同步','Sync now'));
    const guest=guestData();
    show('<p>'+esc(accountLabel)+' · '+esc(textFor(sync?.phase))+'</p>'+toolsRow(actions)+
      '<form data-account-form="profile">'+field('accountName',L('显示名称（可用中文）','Display name'),'text','maxlength="48" value="'+esc(user.name)+'"')+
      field('accountUsername',L('登录用户名','Sign-in username'),'text','autocomplete="username" maxlength="32" value="'+esc(user.username)+'"')+
      toolsRow(submit(L('保存名称','Save names')))+'</form>'+
      toolsRow(command('password',L('修改密码','Change password')))+
      (guest&&Object.keys(guest.classes).length?toolsRow(command('import',L('从本机导入已有记录','Import this device’s records'))):'')+
      toolsRow(command('logout',L('退出账号','Sign out'))));
  }
  function guestData(){
    try{const raw=localStorage.getItem(KEY);if(!raw)return null;const data=JSON.parse(raw);return validState(data)?data:null;}catch{return null;}
  }
  function install(data,keepView=false){
    closeDialog();state=data;undo=null;restoreData=null;storageWarning='';
    if(!keepView){chosen={};activeClass='';search='';filter='all';view='work';}
    render();paint();
  }
  async function activate(identity){
    const token=++sequence;
    loading=true;button.disabled=true;document.getElementById('layout').inert=true;
    try{
      const incoming=window.createKejianSync({id:identity.id,call:provider.call,valid:validState,changed:paint,apply:data=>{
        if(token!==sequence)return;
        const sameAccount=user?.id===identity.id;
        user=identity;sync=incoming;install(data,sameAccount);
      }});
      try{await incoming.open();}catch(e){incoming.stop();throw e;}
      if(token===sequence){user=identity;sync=incoming;paint();}
    }finally{loading=false;document.getElementById('layout').inert=false;paint();}
  }
  function guest(){
    sequence++;sync?.stop();sync=null;user=null;recoveryKey='';mode='login';
    lastDisk=null;storageWarning='';const local=readState(),warning=storageWarning;
    install(local);storageWarning=warning;restoreSelection();render();paint();
  }
  function passwordDialog(){
    show('<form data-account-form="password">'+passwordField('currentPassword',L('当前密码','Current password'))+
      passwordField('accountPassword',L('新密码（至少 8 位）','New password (8+ characters)'),true)+
      toolsRow(submit(L('保存新密码','Save password'))+command('back',L('返回账号','Back to account')))+'</form>');
  }
  function reviewImport(){
    const data=guestData();if(!data)return;
    show('<p>'+L('确认这些本机记录属于当前账号后再导入。','Import only if these device records belong to this account.')+'</p><p>'+
      esc(dataSummary(data))+'</p>'+toolsRow(command('confirmImport',L('确认导入到此账号','Import into this account'),true)+command('back',L('取消','Cancel'))));
  }
  function dataSummary(data){const n=Object.keys(data.classes).length,m=data.jobs.length;return L(n+' 个班级、'+m+' 份作业',n+' classes, '+m+' assignments');}
  function mergeGuest(){
    const data=guestData();if(!data)return;
    const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    const merged=JSON.parse(JSON.stringify(state));
    for(const [key,item] of Object.entries(data.classes)){
      if(merged.classes[key]&&!same(merged.classes[key],item))return feedback(L('有同一班级的不同版本。为保留两份数据，本次未导入。请先分别导出备份。','Two versions of a class were found. Export both backups before resolving the difference.'));
      merged.classes[key]=item;
    }
    const ids=new Map(merged.jobs.map(j=>[j.key,j]));
    for(const j of data.jobs){
      if(ids.has(j.key)&&!same(ids.get(j.key),j))return feedback(L('同一作业有不同版本，本次未导入。可先分别导出备份。','An assignment has two versions. Export both backups before resolving the difference.'));
      if(!ids.has(j.key))merged.jobs.push(j);
    }
    state=merged;persist();closeDialog();render();paint();
  }
  async function act(key){
    if(['signin','register','recover'].includes(key)){mode=key==='signin'?'login':key;paintDialog();return;}
    if(key==='back'){paintDialog();return;}
    if(key==='login'){
      const data={username:$('#accountUsername').value.trim(),password:$('#accountPassword').value};
      if(mode==='recover')data.recovery=$('#accountRecovery').value.trim();
      const answer=await provider.enter(mode,data);
      recoveryKey=answer.recovery||'';
      if(recoveryKey)try{sessionStorage.setItem('kejian.recovery.'+answer.user.id,recoveryKey);}catch{}
      await activate(answer.user);mode='login';
      if(recoveryKey)recoveryDialog();else closeDialog();return;
    }
    if(!user)return;
    if(key==='copyRecovery'){
      const el=$('#recoveryKey');el.focus();el.select();
      try{await navigator.clipboard.writeText(recoveryKey);feedback(L('已复制。','Copied.'));}
      catch{feedback(L('已选中恢复码，可长按复制。','Code selected. Press and hold to copy.'));}return;
    }
    if(key==='ackRecovery'){
      try{sessionStorage.removeItem('kejian.recovery.'+user.id);}catch{}
      recoveryKey='';closeDialog();return;
    }
    if(key==='profile'){
      user=await provider.profile($('#accountName').value.trim(),$('#accountUsername').value.trim());
      paint();dashboard();feedback(L('名称已保存。','Names saved.'));return;
    }
    if(key==='password'){passwordDialog();return;}
    if(key==='savePassword'){
      await provider.password($('#currentPassword').value,$('#accountPassword').value);
      dashboard();feedback(L('密码已更新。','Password updated.'));return;
    }
    if(key==='import'){reviewImport();return;}
    if(key==='confirmImport'){mergeGuest();return;}
    if(key==='export'){downloadBackup();return;}
    if(key==='reviewCloud'){
      show('<p>'+L('读取云端版本将放弃本页未同步的修改。可以先导出本页备份。','Using the cloud version discards unsynced edits in this tab. You can export a copy first.')+'</p>'+
        toolsRow(command('export',L('导出本页备份','Export this tab'))+command('confirmCloud',L('确认使用云端版本','Confirm cloud version'))+command('back',L('取消','Cancel'))));return;
    }
    if(key==='refresh'||key==='confirmCloud'){await sync.refresh(key==='confirmCloud');dashboard();return;}
    if(key==='logout'||key==='confirmLogout'){
      if(key==='logout'&&sync.dirty){
        await sync.flush();
        if(sync.dirty){
          show('<p>'+L('本页还有未同步记录。可以返回继续同步，或先导出备份。确认退出会清除此标签页未同步的修改。','Changes in this tab have not synced. Return to retry or export a backup. Confirming sign-out clears those unsynced changes.')+'</p>'+
            toolsRow(command('back',L('返回账号','Back to account'))+command('export',L('导出备份','Export backup'))+command('confirmLogout',L('清除本页修改并退出','Discard tab edits and sign out'))));
          return;
        }
      }
      const layout=document.getElementById('layout');layout.inert=true;
      try{await provider.logout();try{sessionStorage.removeItem('kejian.recovery.'+user.id);}catch{}if(key==='confirmLogout')sync.discardLocal();guest();}finally{layout.inert=false;}
    }
  }
  async function run(key){
    if(working)return;
    working=true;
    const form=$('#modal');form.setAttribute('aria-busy','true');
    try{await act(key);}catch(e){feedback(errorMessage(e));}finally{working=false;form.removeAttribute('aria-busy');}
  }
  button.addEventListener('click',paintDialog);
  document.addEventListener('click',e=>{const b=e.target.closest('[data-account]');if(b)run(b.dataset.account);});
  document.addEventListener('submit',e=>{
    const mode=e.target.dataset.accountForm;if(!mode)return;e.preventDefault();
    run(mode==='password'?'savePassword':mode);
  });
  window.addEventListener('beforeunload',e=>{if(sync?.dirty){e.preventDefault();e.returnValue='';}});
  window.addEventListener('online',()=>sync?.flush());
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&sync&&!dialogType)sync.refresh().catch(()=>{});
  });
  async function setup(){
    ready=false;
    try{
      provider=window.createKejianProvider();
      const identity=await provider.restore();
      if(identity){try{recoveryKey=sessionStorage.getItem('kejian.recovery.'+identity.id)||'';}catch{}await activate(identity);}
    }catch{if(user)paint();}finally{ready=true;paint();if(dialogType==='account')paintDialog();}
  }
  window.KejianAccount={get active(){return !!user;},save(data){sync.save(data);paint();},paint};
  paint();setup();
})();
