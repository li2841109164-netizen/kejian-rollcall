// Account data is separate from the shared device's guest roster. Only unsent edits
// are kept in this tab, under the authenticated UID, for recovery after a reload.
(function () {
  'use strict';
  window.createKejianSync = function ({id, call, valid, changed, apply}) {
    const key='kejian.account.pending.v1.'+id;
    let revision=0, pending=null, active=true, busy=null, phase='loading', queued=false, durable=true;
    function report(next){phase=next;if(active)changed();}
    function remember(){
      try {
        if(pending) sessionStorage.setItem(key,JSON.stringify({revision,state:pending}));
        else sessionStorage.removeItem(key);
        durable=true;
      } catch {durable=false;}
    }
    function check(record) {
      if(!Number.isSafeInteger(record?.revision)||record.revision<0||!valid(record.state))throw Error('INVALID');
      return record;
    }
    async function open(){
      const record=check(await call('read',id));
      if(!active)return;
      let raw;
      try{raw=sessionStorage.getItem(key);}catch{}
      if(raw){
        const draft=check(JSON.parse(raw));
        if(JSON.stringify(draft.state)!==JSON.stringify(record.state)){
          revision=draft.revision;pending=draft.state;
          report(draft.revision===record.revision?'pending':'conflict');apply(pending);
          if(phase==='pending')queueMicrotask(flush);
          return;
        }
      }
      revision=record.revision;pending=null;remember();report('saved');apply(record.state);
    }
    async function send(){
      while(active&&pending){
        const sending=pending;
        const saved=await call('save',id,{revision,state:sending});
        if(!active)return;
        if(saved.revision!==revision+1)throw Error('INVALID');
        revision=saved.revision;
        if(pending===sending)pending=null;
        remember();
      }
    }
    function flush(){
      if(!active||!pending||phase==='conflict')return busy;
      if(busy){queued=true;return busy;}
      report('saving');
      busy=send().then(()=>{if(active)report('saved');}).catch(e=>{
        if(active)report(e.message==='CONFLICT'?'conflict':e.message==='SIZE'?'size':'offline');
      }).finally(()=>{
        busy=null;
        if(queued&&active&&pending&&phase==='saved')queueMicrotask(flush);
        queued=false;
      });
      return busy;
    }
    function save(data){
      pending=JSON.parse(JSON.stringify(data));remember();
      if(phase!=='conflict'){report('pending');flush();}else changed();
    }
    async function refresh(discard=false){
      if(busy)await busy;
      if(!active)return;
      if(pending&&!discard){if(phase!=='conflict')await flush();return;}
      const baseline=revision,draft=pending;
      const record=check(await call('read',id));
      if(!active||busy||baseline!==revision||draft!==pending)return;
      if(record.revision===revision&&!discard)return;
      revision=record.revision;pending=null;remember();report('saved');apply(record.state);
    }
    return {open,save,flush,refresh,stop(){active=false;},discardLocal(){active=false;pending=null;remember();},get phase(){return phase;},get dirty(){return !!pending;},get durable(){return durable;}};
  };
})();
