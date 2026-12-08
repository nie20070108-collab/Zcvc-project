import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createQuestionCategoriesRouter, createQuestionsRouter } from '../dist/modules/quiz/questions.js';

function invoke(router, method, path, req = {}) {
  const layer = router.stack.find(x => x.route?.path === path && x.route.methods[method]);
  assert.ok(layer);
  return new Promise((resolve, reject) => {
    const res = { locals: {}, code: 200, status(n) { this.code=n; return this; }, setHeader() {}, json(body) { resolve({status:this.code, body}); } };
    layer.route.stack[0].handle({params:{id:'1'},query:{},...req},res,reject);
  });
}
function fixture({ exists=true, inUse=false, count=2 } = {}) {
  const calls=[];
  const tx={
    $queryRaw: async strings => strings.join('').includes('question_categories') ? (exists ? [{id:1n}] : []) : Array.from({length:count}, (_,i)=>({id:BigInt(i+1)})),
    competitionQuestion: { count: async () => inUse ? 1 : 0 },
    question: { delete: async () => calls.push('question'), deleteMany: async () => calls.push('questions') },
    questionCategory: { delete: async () => calls.push('bank') },
    auditLog: { create: async data => calls.push(data.data.action) }
  };
  return { calls, db: { $transaction: async fn => fn(tx) } };
}
const allowed=async()=>1n;
test('bank deletion refuses references without deleting anything', async () => {
  const {db,calls}=fixture({inUse:true});
  const res=await invoke(createQuestionCategoriesRouter(db,allowed),'delete','/:id');
  assert.equal(res.status,409);assert.equal(res.body.error.code,'QUESTION_IN_USE');assert.deepEqual(calls,[]);
});
test('bank deletion removes questions and records audit', async () => {
  const {db,calls}=fixture();
  const res=await invoke(createQuestionCategoriesRouter(db,allowed),'delete','/:id');
  assert.equal(res.status,200);assert.deepEqual(calls,['questions','bank','QUESTION_CATEGORY_DELETE']);
});
test('referenced questions cannot be deleted', async () => {
  const {db,calls}=fixture({inUse:true});
  const res=await invoke(createQuestionsRouter(db,allowed),'delete','/:id');
  assert.equal(res.status,409);assert.deepEqual(calls,[]);
});
test('question deletion writes an audit record', async () => {
  const {db,calls}=fixture();
  const res=await invoke(createQuestionsRouter(db,allowed),'delete','/:id');
  assert.equal(res.status,200);assert.deepEqual(calls,['question','QUESTION_DELETE']);
});
test('delete requires write authorization', async () => {
  const {db,calls}=fixture();
  let write;
  const router=createQuestionsRouter(db,async (_req,res,isWrite)=>{write=isWrite;res.status(403).json({error:'forbidden'});return null;});
  const res=await invoke(router,'delete','/:id');
  assert.equal(write,true);assert.equal(res.status,403);assert.deepEqual(calls,[]);
});
test('malformed category filter is rejected', async () => {
  const {db}=fixture();
  const res=await invoke(createQuestionsRouter(db,allowed),'get','/',{query:{categoryId:'invalid'}});
  assert.equal(res.status,400);
});
