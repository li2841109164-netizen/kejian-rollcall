'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');

const empty=()=>({version:1,classes:{},jobs:[]});
const data=name=>({version:1,classes:{math:{label:name,students:[{no:'01',name:'示例学生'}]}},jobs:[]});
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
