// The bearer session is scoped to this browser tab. A new device signs in again.
window.createKejianProvider = function () {
  'use strict';
  const proxy=location.hostname==='steady-plover-h2jh.here.now';
  const base=proxy?'/teacher-api/':'https://kejian-teacher-accounts.moderntamarind32.chatgpt.site/api/';
  const key='kejian.teacher.session.v2';
  let token='';
  try{token=sessionStorage.getItem(key)||'';}catch{}
  function keep(value){
    token=value;
    try{if(value)sessionStorage.setItem(key,value);else sessionStorage.removeItem(key);}catch{}
  }
  async function call(path,data={}){
    const headers={'Content-Type':'application/json'};
    if(token){if(proxy)data={...data,sessionToken:token};else headers.Authorization='Bearer '+token;}
    const response=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(data),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'});
    const answer=await response.json();
    if(!response.ok||answer.error)throw Error(answer.error||'NETWORK');
    return answer;
  }
  async function enter(path,data){const answer=await call(path,data);keep(answer.token);return answer;}
  return {
    async restore(){
      if(!token)return null;
      try{return (await call('me')).user;}catch(e){if(e.message==='SESSION'){keep('');return null;}throw e;}
    },
    enter,
    async profile(name,username){return (await call('profile',{name,username})).user;},
    async password(current,password){await enter('password',{current,password});},
    async logout(){
      try{await call('logout');}catch(e){if(e.message!=='SESSION')throw e;}
      keep('');
    },
    call:(action,expectedUid,extra)=>call(action,{expectedUid,...extra})
  };
};
