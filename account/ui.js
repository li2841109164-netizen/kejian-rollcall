/* Uses the existing bilingual page, roster validator, backup exporter and dialog. */
(function () {
  'use strict';
  const button=document.getElementById('accountButton'),status=document.getElementById('accountStatus');
  let provider=null,user=null,sync=null,loading=false,ready=false,challenge=null,waitUntil=0;
  let passwordMode=false,setupError=false,sequence=0,working=false;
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
  const codeField=()=>field('accountCode',L('六位短信验证码','6-digit SMS code'),'text','inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required');
  const newPassword=()=>field('accountPassword',L('新密码（至少 8 位）','New password (at least 8 characters)'),'password','autocomplete="new-password" minlength="8" maxlength="64" required');
  function textFor(phase){return words[phase]||'';}
  function paint(){
    button.textContent=user?(user.name||user.username||L('我的账号','My account')):L('登录','Sign in');
    if(ready&&!provider)button.textContent=L('本机模式','Device mode');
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
    const msg=String(e?.code||'')+' '+String(e?.message||'');
    if(/SESSION|AUTH|expired.token|not.authenticated/i.test(msg))return L('登录状态已失效，请重新登录。','Your session expired. Please sign in again.');
    if(/rate|frequent|limit|captcha|too_many/i.test(msg))return L('验证请求受限，请稍后再试，或完成服务商的人机验证。','Verification is limited. Complete the provider check or try again later.');
    if(/otp|code|password|credential|verification/i.test(msg))return L('验证未通过，请检查手机号、密码或短信验证码。','Verification failed. Check the phone number, password or SMS code.');
    return L('操作未完成，请检查网络后重试。','Could not complete the request. Check your connection and retry.');
  }
  function paintDialog(){
    if(!ready){show('<p>'+L('正在连接账号服务…','Connecting to the account service…')+'</p>');return;}
    if(!provider){show('<p>'+L('手机号登录暂未开通。你可以继续在本机登记作业和查看历史。','Phone sign-in is not available yet. You can keep recording and viewing homework on this device.')+'</p>'+ (setupError?toolsRow(command('reload',L('重试连接','Retry connection'))):''));return;}
    if(user){dashboard();return;}
    const phone=challenge?.phone||'';
    const help=passwordMode?'':('<p class="hint">'+L('首次验证将创建账号。登录后，新建的班级和作业会保存到个人账号。','Your first verification creates an account. New classes and homework are saved to that account.')+'</p>');
    const loginMode=passwordMode?L('用短信验证码登录','Use an SMS code'):L('用密码登录','Use a password');
    show('<form data-account-form="login">'+help+'<label class="label" for="accountPhone">'+L('中国大陆手机号','Mainland China mobile number')+'</label>'+
      '<div class="accountPhone"><span>+86</span><input id="accountPhone" inputmode="tel" type="tel" autocomplete="tel-national" required maxlength="11" pattern="1[3-9][0-9]{9}" value="'+esc(phone)+'"></div>'+
      (passwordMode?field('accountPassword',L('密码','Password'),'password','required autocomplete="current-password" maxlength="64"'):
        toolsRow(command('send',L('获取验证码','Send code')))+codeField())+
      toolsRow(submit(passwordMode?L('登录','Sign in'):L('验证并登录 / 注册','Verify & sign in or register'))+command('mode',loginMode))+'</form>');
    timerLabel();
  }
  function dashboard(){
    const masked=user.phone.replace(/(\d{3})\d{4}(\d{4})$/,'$1••••$2');
    const actions=sync?.phase==='conflict'
      ? command('export',L('导出本页修改','Export this tab’s changes'))+command('reviewCloud',L('读取云端版本','Use cloud version'))
      : command('refresh',L('立即同步','Sync now'));
    const guest=guestData();
    show('<p>'+esc(masked)+' · '+esc(textFor(sync?.phase))+'</p>'+toolsRow(actions)+
      '<form data-account-form="profile">'+field('accountName',L('显示名称（可用中文）','Display name'),'text','maxlength="48" required value="'+esc(user.name)+'"')+
      field('accountUsername',L('登录用户名（字母、数字、短横线或下划线）','Username (letters, digits, hyphen or underscore)'),'text','autocomplete="username" maxlength="32" value="'+esc(user.username)+'"')+
      toolsRow(submit(L('保存名称','Save names')))+'</form>'+
      toolsRow(command('password',L('设置或修改密码','Set or change password')))+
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
    sequence++;sync?.stop();sync=null;user=null;challenge=null;waitUntil=0;passwordMode=false;
    lastDisk=null;storageWarning='';const local=readState(),warning=storageWarning;
    install(local);storageWarning=warning;restoreSelection();render();paint();
  }
  function timerLabel(){
    const b=document.querySelector('[data-account="send"],[data-account="passwordSend"]');
    if(!b)return;
    const left=Math.ceil((waitUntil-Date.now())/1000);
    b.disabled=working||left>0;
    if(left>0){b.textContent=L(left+' 秒后可重发','Resend in '+left+'s');setTimeout(()=>{if(b.isConnected)timerLabel();},700);}
    else b.textContent=L('获取验证码','Send code');
  }
  function passwordDialog(){
    challenge=null;
    show('<form data-account-form="password"><p>'+L('验证绑定的手机号后设置新密码。','Verify your linked phone to set a new password.')+'</p>'+
      toolsRow(command('passwordSend',L('获取验证码','Send code')))+codeField()+newPassword()+
      toolsRow(submit(L('保存新密码','Save new password'))+command('back',L('返回账号','Back to account')))+'</form>');timerLabel();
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
    if(key==='mode'){passwordMode=!passwordMode;challenge=null;paintDialog();return;}
    if(key==='reload'){await setup();paintDialog();return;}
    if(key==='back'){challenge=null;paintDialog();return;}
    if(key==='send'){
      if(Date.now()<waitUntil)return;
      const f=$('#accountPhone');if(!f.reportValidity())return;
      const phone=f.value;challenge=null;
      const verify=await provider.send('+86'+phone);
      challenge={phone,verify};waitUntil=Date.now()+60000;timerLabel();feedback(L('验证码已发送。','Code sent.'));return;
    }
    if(key==='login'){
      const phone=$('#accountPhone').value;
      let identity;
      if(passwordMode)identity=await provider.passwordLogin('+86'+phone,$('#accountPassword').value);
      else{
        if(challenge?.phone!==phone)return feedback(L('请先为当前手机号获取验证码。','Request a code for this phone number first.'));
        identity=await challenge.verify($('#accountCode').value);
      }
      challenge=null;await activate(identity);closeDialog();return;
    }
    if(!user)return;
    if(key==='profile'){
      const name=$('#accountName').value.trim(),handle=$('#accountUsername').value.trim();
      if(!name || ((handle||user.username)&&(!/^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,30}[A-Za-z0-9])?$/.test(handle)||/^\d+$/.test(handle))))
        return feedback(L('请填写显示名称，用户名不能全为数字，首尾须是字母或数字。','Enter a display name and a username with a letter or separator and alphanumeric ends.'));
      user=await provider.profile(name,handle);paint();dashboard();feedback(L('名称已保存。','Names saved.'));return;
    }
    if(key==='password'){passwordDialog();return;}
    if(key==='passwordSend'){
      if(Date.now()<waitUntil)return;
      challenge={verifyPassword:await provider.passwordCode()};waitUntil=Date.now()+60000;timerLabel();feedback(L('验证码已发送到绑定的手机。','Code sent to your linked phone.'));return;
    }
    if(key==='savePassword'){
      if(!challenge?.verifyPassword)return feedback(L('请先获取短信验证码。','Request a code first.'));
      await challenge.verifyPassword($('#accountCode').value,$('#accountPassword').value);challenge=null;dashboard();feedback(L('密码已更新。','Password updated.'));return;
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
      try{await provider.logout();if(key==='confirmLogout')sync.discardLocal();guest();}finally{layout.inert=false;}
    }
  }
  async function run(key){
    if(working)return;
    working=true;
    const form=$('#modal');form.setAttribute('aria-busy','true');
    try{await act(key);}catch(e){feedback(errorMessage(e));}finally{working=false;form.removeAttribute('aria-busy');timerLabel();}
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
    ready=false;setupError=false;
    try{
      if(location.protocol==='file:')return;
      const response=await fetch('./account/config.json',{cache:'no-cache'});if(!response.ok)throw Error();
      const config=await response.json();if(!config.envId)return;
      if(!window.KejianCloudbase)await new Promise((resolve,reject)=>{
        const el=document.createElement('script');el.src='./account/cloudbase.js';el.onload=resolve;el.onerror=reject;document.head.append(el);
      });
      provider=window.createKejianProvider(window.KejianCloudbase,config);
      const identity=await provider.restore();if(identity)await activate(identity);
    }catch{setupError=true;if(user)paint();}finally{ready=true;paint();if(dialogType==='account')paintDialog();}
  }
  window.KejianAccount={get active(){return !!user;},save(data){sync.save(data);paint();},paint};
  paint();setup();
})();
