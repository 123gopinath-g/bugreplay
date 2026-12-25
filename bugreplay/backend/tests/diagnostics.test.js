const test=require('node:test');
const assert=require('node:assert/strict');
const config=require('../src/config');
const axios=require('axios');
const {buildHeuristicDiagnosis,analyzeBugWithAI}=require('../src/utils/aiDebugger');
const {computeFingerprint}=require('../src/utils/clustering');
const bug={title:'TypeError',errorMessage:"TypeError: Cannot read properties of null (reading 'price')",source:{fn:'checkout',property:'price',variable:'product',line:17,file:'index.html'}};
test('offline diagnosis follows observed properties, not just error type',()=>{
 const d=buildHeuristicDiagnosis(bug);
 assert.match(d.summary,/price.*null.*checkout/);
 assert.match(d.codeSnippet,/product == null/);
 assert.equal(buildHeuristicDiagnosis({title:'TypeError'}).confidence,'Low');
 assert.equal(buildHeuristicDiagnosis({errorMessage:'TypeError: foo is not a function'}).category,'Non-callable value');
 assert.notEqual(computeFingerprint(bug).fingerprint,computeFingerprint({...bug,source:{...bug.source,line:32}}).fingerprint);
});
test('Gemini response validation, minimized prompt and failure fallback', async t=>{
 const old=config.geminiApiKey;
 config.geminiApiKey='fake-for-testing';
 t.after(()=>{config.geminiApiKey=old;});
 let text='{}';
 const send=t.mock.method(axios,'post',async(url,body,opts)=>{
   assert.ok(!url.includes(config.geminiApiKey));
   assert.equal(opts.headers['x-goog-api-key'],config.geminiApiKey);
   assert.ok(!JSON.stringify(body).includes('PRIVATE-LOG'));
   assert.ok(JSON.stringify(body).includes('product'));
   return {data:{candidates:[{content:{parts:[{text}]}}]}};
 });
 assert.equal((await analyzeBugWithAI(bug)).provider,'heuristic-fallback');
 text=JSON.stringify({summary:'Sample diagnosis',possibleCause:'Example',suggestedFix:'Test again',codeSnippet:''});
 const ai=await analyzeBugWithAI({...bug,consoleLogs:[{message:'PRIVATE-LOG'}]});
 assert.match(ai.provider,/^gemini:/);
 send.mock.mockImplementation(async()=>{throw new Error(config.geminiApiKey);});
 const fallback=await analyzeBugWithAI(bug);
 assert.equal(fallback.provider,'heuristic-fallback');
 assert.ok(!JSON.stringify(fallback).includes(config.geminiApiKey));
});
