const origins=new Set([
  'https://steady-plover-h2jh.here.now','https://li2841109164-netizen.github.io',
  'https://kejian-class-rollcall.moderntamarind32.chatgpt.site','https://kejian-teacher-accounts.moderntamarind32.chatgpt.site'
]);
const empty=()=>({version:1,classes:{},jobs:[]});
const enc=new TextEncoder(), now=()=>Math.floor(Date.now()/1000);
const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
const random=n=>hex(crypto.getRandomValues(new Uint8Array(n)));
const digest=async str=>hex(await crypto.subtle.digest('SHA-256',enc.encode(str)));
function fail(code,status=400){throw Object.assign(new Error(code),{status});}
function handle(value){
  const text=String(value||'').normalize('NFKC').trim();
  if(!/^[\p{L}\p{N}_-]{2,32}$/u.test(text))fail('USERNAME');
  return {username:text,key:text.toLowerCase()};
}
function newPassword(v){if(typeof v!=='string'||v.length<8||v.length>128)fail('PASSWORD_RULE');}
async function verifier(pass,salt){
  const key=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:100000,salt:enc.encode(salt)},key,256));
}
function equal(a,b){if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
const profile=u=>({id:u.id,username:u.username,name:u.name});
async function throttle(db,bucket,max,seconds){
  const t=now();
  const r=await db.prepare('INSERT INTO auth_limits(bucket,hits,until_ts) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN until_ts<=? THEN 1 ELSE hits+1 END, until_ts=CASE WHEN until_ts<=? THEN excluded.until_ts ELSE until_ts END WHERE until_ts<=? OR hits<?').bind(bucket,t+seconds,t,t,t,max).run();
  if(!r.meta.changes)fail('RATE',429);
}
async function session(db,u){
  const token=random(32);
  await db.prepare('INSERT INTO sessions(digest,teacher,generation,expires) VALUES(?,?,?,?)').bind(await digest(token),u.id,u.generation,now()+30*86400).run();
  return {user:profile(u),token};
}
async function authenticate(db,request,body){
  const token=(request.headers.get('Authorization')||'').match(/^Bearer ([0-9a-f]{64})$/)?.[1]||body.sessionToken;
  if(typeof token!=='string'||!/^[0-9a-f]{64}$/.test(token))fail('SESSION',401);
  const hash=await digest(token);
  const u=await db.prepare('SELECT t.* FROM sessions s JOIN teachers t ON s.teacher=t.id AND s.generation=t.generation WHERE s.digest=? AND s.expires>?').bind(hash,now()).first();
  if(!u)fail('SESSION',401);
  return {u,hash};
}
async function credentials(db,request,op,body){
  const {username,key}=handle(body.username);
  const ip=request.headers.get('CF-Connecting-IP')||'shared';
  await throttle(db,'ip:'+op+':'+await digest(ip),op==='register'?24:90,900);
  await throttle(db,'name:'+op+':'+await digest(key),op==='register'?8:18,900);
  if(op==='register'){
    newPassword(body.password);
    const u={id:crypto.randomUUID(),username,name:'',generation:1},salt=random(16),recovery=random(20);
    const inserted=await db.prepare('INSERT INTO teachers(id,username,handle,salt,verifier,recovery) VALUES(?,?,?,?,?,?) ON CONFLICT(handle) DO NOTHING')
      .bind(u.id,username,key,salt,await verifier(body.password,salt),await digest(recovery)).run();
    if(!inserted.meta.changes)fail('TAKEN',409);
    return {...await session(db,u),recovery};
  }
  const u=await db.prepare('SELECT * FROM teachers WHERE handle=?').bind(key).first();
  if(op==='login'){
    if(typeof body.password!=='string'||body.password.length>128)fail('CREDENTIALS',401);
    const derived=await verifier(body.password,u?.salt||'missing-account-dummy-salt');
    if(!u||!equal(derived,u.verifier))fail('CREDENTIALS',401);
    return session(db,u);
  }
  const candidate=String(body.recovery||'').trim().toLowerCase();
  if(!/^[0-9a-f]{40}$/.test(candidate)||!u||!equal(await digest(candidate),u.recovery))fail('CREDENTIALS',401);
  newPassword(body.password);
  const salt=random(16),recovery=random(20);
  const updated=await db.prepare('UPDATE teachers SET verifier=?,salt=?,recovery=?,generation=generation+1 WHERE id=? AND generation=? AND recovery=?')
    .bind(await verifier(body.password,salt),salt,await digest(recovery),u.id,u.generation,u.recovery).run();
  if(!updated.meta.changes)fail('CREDENTIALS',401);
  return {...await session(db,{...u,generation:u.generation+1}),recovery};
}
function checkState(s){
  if(!s||s.version!==1||!s.classes||typeof s.classes!=='object'||Array.isArray(s.classes)||!Array.isArray(s.jobs))fail('INVALID');
  const roster=a=>Array.isArray(a)&&a.length>0&&a.every(v=>v&&typeof v.no==='string'&&typeof v.name==='string');
  for(const [k,c] of Object.entries(s.classes))if(!/^[a-zA-Z][\w-]{0,80}$/.test(k)||Object.hasOwn(Object.prototype,k)||!c||typeof c.label!=='string'||!roster(c.students))fail('INVALID');
  for(const j of s.jobs)if(!j||typeof j.key!=='string'||!Object.hasOwn(s.classes,j.cid)||typeof j.title!=='string'||!roster(j.students)||!Array.isArray(j.done))fail('INVALID');
}
async function history(db,u,op,b){
  if(b.expectedUid!==u.id)fail('SESSION',401);
  if(op==='read'){
    const row=await db.prepare('SELECT revision,payload FROM histories WHERE teacher=?').bind(u.id).first();
    if(!row)return {revision:0,state:empty()};
    const data=new Blob([new Uint8Array(row.payload)]).stream().pipeThrough(new DecompressionStream('gzip'));
    return {revision:row.revision,state:await new Response(data).json()};
  }
  checkState(b.state);
  const rev=b.revision;if(!Number.isSafeInteger(rev)||rev<0)fail('INVALID');
  const raw=JSON.stringify(b.state);if(enc.encode(raw).length>3*1024*1024)fail('SIZE',413);
  const packed=await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  if(packed.byteLength>1900000)fail('SIZE',413);
  const hash=await digest(raw);
  const query=rev===0?db.prepare('INSERT INTO histories(teacher,revision,digest,payload) VALUES(?,1,?,?) ON CONFLICT(teacher) DO NOTHING').bind(u.id,hash,packed):
    db.prepare('UPDATE histories SET revision=revision+1,digest=?,payload=? WHERE teacher=? AND revision=?').bind(hash,packed,u.id,rev);
  if(!(await query.run()).meta.changes){
    const current=await db.prepare('SELECT revision,digest FROM histories WHERE teacher=?').bind(u.id).first();
    if(current?.revision!==rev+1||current.digest!==hash)fail('CONFLICT',409);
  }
  return {revision:rev+1};
}
async function action(db,r,op,b){
  if(['register','login','recover'].includes(op))return credentials(db,r,op,b);
  const {u,hash}=await authenticate(db,r,b);
  if(op==='me')return {user:profile(u)};
  if(op==='logout'){await db.prepare('DELETE FROM sessions WHERE digest=?').bind(hash).run();return {ok:true};}
  if(op==='read'||op==='save')return history(db,u,op,b);
  if(op==='profile'){
    const {username,key}=handle(b.username),name=String(b.name||'').trim();
    if(name.length>48)fail('INVALID');
    const result=await db.prepare('UPDATE OR IGNORE teachers SET username=?,handle=?,name=? WHERE id=? AND generation=?').bind(username,key,name,u.id,u.generation).run();
    if(!result.meta.changes)fail('TAKEN',409);
    return {user:profile({...u,username,name})};
  }
  if(op==='password'){
    newPassword(b.password);await throttle(db,'pwd:'+u.id,12,900);
    if(typeof b.current!=='string'||b.current.length>128||!equal(await verifier(b.current,u.salt),u.verifier))fail('CREDENTIALS',401);
    const salt=random(16);
    const result=await db.prepare('UPDATE teachers SET salt=?,verifier=?,generation=generation+1 WHERE id=? AND generation=?').bind(salt,await verifier(b.password,salt),u.id,u.generation).run();
    if(!result.meta.changes)fail('SESSION',401);
    return session(db,{...u,generation:u.generation+1});
  }
  fail('NOT_FOUND',404);
}
export default {async fetch(r,env){
  const origin=r.headers.get('Origin'),path=new URL(r.url).pathname;
  const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff'};
  if(origin&&origins.has(origin))Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Max-Age':'600'});
  const json=(obj,status=200)=>new Response(JSON.stringify(obj),{status,headers});
  if(r.method==='GET'&&path==='/')return Response.redirect('https://kejian-class-rollcall.moderntamarind32.chatgpt.site/',302);
  if(origin&&!origins.has(origin))return json({error:'ORIGIN'},403);
  if(r.method==='OPTIONS')return new Response(null,{status:204,headers});
  try{
    if(r.method==='GET'&&path==='/api/health'){
      await env.DB.prepare('SELECT id FROM teachers LIMIT 0').all();return json({service:'kejian-accounts',ready:true});
    }
    if(!path.startsWith('/api/')||r.method!=='POST')fail('NOT_FOUND',404);
    if(!/^application\/json(?:;|$)/i.test(r.headers.get('Content-Type')||''))fail('INVALID',415);
    const max=path==='/api/save'?3300000:4096;
    if(Number(r.headers.get('Content-Length'))>max)fail('SIZE',413);
    const reader=r.body?.getReader();if(!reader)fail('INVALID');
    let size=0;const chunks=[];
    try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();fail('SIZE',413);}chunks.push(value);}}finally{reader.releaseLock();}
    let b;try{b=await new Response(new Blob(chunks)).json();}catch{fail('INVALID');}
    if(!b||typeof b!=='object'||Array.isArray(b))fail('INVALID');
    return json(await action(env.DB,r,path.slice(5),b));
  }catch(e){return json({error:e.status?e.message:'UNAVAILABLE'},e.status||503);}
}};
