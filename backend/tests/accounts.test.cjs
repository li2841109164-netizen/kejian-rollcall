'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {handle}=require('../functions/kejian-account/store');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');

function storage(){
  const rows=new Map();
  return {where(query){
    const matches=()=>{const row=rows.get(query._id);return row&&Object.keys(query).every(k=>row[k]===query[k])?row:null;};
    return {limit(){return this;},async get(){const row=matches();return {data:row?[row]:[]};},
      async update(patch){const row=matches();if(row)Object.assign(row,patch);return {updated:row?1:0};}};
  },async add(row){if(rows.has(row._id))throw Error('duplicate');rows.set(row._id,row);return {id:row._id};}};
}
const empty=()=>({version:1,classes:{},jobs:[]});
const data=name=>({version:1,classes:{math:{label:name,students:[{no:'01',name:'示例学生'}]}},jobs:[]});
const caller=(uid,db)=>(action,extra={})=>handle({action,expectedUid:uid,...extra},{uid,isAnonymous:false},db);
test('scope every operation to provider identity and reject guest and mismatched uid',async()=>{
  const db=storage(),a=caller('A',db),b=caller('B',db);
  assert.equal((await a('save',{state:data('甲班'),revision:0})).revision,1);
  assert.deepEqual((await b('read',{uid:'A'})).state,empty());
  assert.equal((await b('save',{expectedUid:'A',revision:1,state:data('乙班')})).error,'SESSION');
  assert.equal((await handle({action:'read',expectedUid:'A'},{uid:'A',isAnonymous:true},db)).error,'AUTH');
  assert.deepEqual((await a('read')).state,data('甲班'));
});
test('concurrent edits preserve the winning revision; dropped-response retry is idempotent',async()=>{
  const call=caller('A',storage());
  const initial={state:data('first'),revision:0};
  await Promise.all([call('save',initial),call('save',initial)]);
  const [a,b]=await Promise.all(['edit1','edit2'].map(name=>call('save',{state:data(name),revision:1})));
  assert.deepEqual(new Set([a.revision||a.error,b.revision||b.error]),new Set([2,'CONFLICT']));
  assert.equal((await call('save',{state:data('too large'+'x'.repeat(3*1024*1024)),revision:2})).error,'SIZE');
  assert.equal((await call('save',{state:{},revision:2})).error,'INVALID');
  assert.equal((await call('read')).revision,2);
});
test('pending account edits survive a failed request and reload; stale device must explicitly resolve',async()=>{
  const memory=new Map(),ctx={window:{},queueMicrotask,sessionStorage:{getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)}};
  vm.runInNewContext(readFileSync(require.resolve('../../account/sync.js'),'utf8'),ctx);
  let current={revision:0,state:empty()},applied=null,online=false;
  const options={id:'A',valid:s=>s?.version===1,changed(){},apply:s=>{applied=s;},async call(op,uid,arg){
    assert.equal(uid,'A');if(op==='read')return current;if(!online)throw Error('offline');
    if(arg.revision!==current.revision)throw Error('CONFLICT');current={revision:current.revision+1,state:arg.state};return {revision:current.revision};
  }};
  let sync=ctx.window.createKejianSync(options);await sync.open();sync.save(data('draft'));await sync.flush();
  assert.equal(sync.phase,'offline');assert.equal(memory.size,1);sync.stop();
  current={revision:1,state:data('other device')};
  sync=ctx.window.createKejianSync(options);await sync.open();assert.equal(sync.phase,'conflict');assert.equal(applied.classes.math.label,'draft');
  online=true;await sync.refresh();assert.equal(current.state.classes.math.label,'other device');
  await sync.refresh(true);assert.equal(applied.classes.math.label,'other device');assert.equal(memory.size,0);
  sync.save(data('new'));await sync.flush();assert.equal(sync.phase,'saved');assert.equal(current.revision,2);
});
