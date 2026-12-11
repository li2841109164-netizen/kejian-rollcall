import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../password/worker.mjs';

test('accounts, recovery, saved history and concurrent edits with the real worker and SQLite schema',async()=>{
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../password/schema.sql',import.meta.url),'utf8'));
  const DB={prepare(sql){
    const prep=db.prepare(sql);
    return {args:[],bind(...args){this.args=args.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v);return this;},
      first(){return prep.get(...this.args);},all(){return {results:prep.all(...this.args)};},
      run(){return {meta:prep.run(...this.args)};}};
  }};
  async function request(op,data={},token){
    const headers={'Content-Type':'application/json'};if(token)headers.Authorization='Bearer '+token;
    const res=await worker.fetch(new Request('https://example.test/api/'+op,{method:'POST',headers,body:JSON.stringify(data)}),{DB});
    return res.json();
  }
  const credentials={username:'测试老师a',password:'test-only-password'};
  const a=await request('register',credentials);assert.ok(a.token);assert.equal(a.recovery.length,40);
  const b=await request('register',{...credentials,username:'另一位老师'});assert.ok(b.token);
  const data={version:1,classes:{c1:{label:'测试班',students:[{no:'01',name:'示例'}]}},jobs:[]};
  const save={expectedUid:a.user.id,state:data,revision:0};
  assert.equal((await request('save',save,a.token)).revision,1);
  assert.equal((await request('save',save,a.token)).revision,1);
  assert.equal((await request('save',{...save,state:{...data,classes:{}}},a.token)).error,'CONFLICT');
  assert.equal((await request('read',{expectedUid:a.user.id},b.token)).error,'SESSION');
  assert.equal((await request('read',{expectedUid:b.user.id},b.token)).revision,0);
  const other=await request('login',credentials);assert.deepEqual((await request('read',{expectedUid:a.user.id,sessionToken:other.token})).state,data);
  const renamed=await request('profile',{username:'陈老师',name:'陈老师'},a.token);assert.equal(renamed.user.username,'陈老师');
  const changed=await request('password',{current:credentials.password,password:'new-test-password'},a.token);assert.ok(changed.token);
  assert.equal((await request('me',{},other.token)).error,'SESSION');
  assert.equal((await request('login',{...credentials,username:'陈老师'})).error,'CREDENTIALS');
  const reset=await request('recover',{username:'陈老师',recovery:a.recovery,password:'recovered-pass'});assert.ok(reset.token);assert.notEqual(reset.recovery,a.recovery);
  assert.equal((await request('read',{expectedUid:a.user.id},reset.token)).revision,1);
  assert.equal((await request('recover',{username:'陈老师',recovery:a.recovery,password:'no-reuse-test'})).error,'CREDENTIALS');
  await request('logout',{},reset.token);assert.equal((await request('me',{},reset.token)).error,'SESSION');
  db.close();
});
