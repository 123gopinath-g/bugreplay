const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const config = require('../src/config');
const {buildHeuristicDiagnosis: diagnose, analyzeBugWithAI} = require('../src/utils/aiDebugger');

test('null receiver and missing identifier preserve names without inventing a discount', () => {
  const d = diagnose({errorMessage:"TypeError: Cannot read properties of null (reading 'price')",
    source:{fn:'checkout',property:'price',variable:'product',bindingHint:'null'}});
  assert.match(d.possibleCause,/product to null/);
  const ref = diagnose({errorMessage:'ReferenceError: discountAmount is not defined',source:{fn:'calculateTotal'}});
  assert.match(ref.summary,/discountAmount.*calculateTotal/);
  assert.doesNotMatch(ref.codeSnippet,/= 0/);
});

test('JSON parser evidence is required to classify a syntax error as invalid JSON', () => {
  const d = diagnose({errorMessage:'SyntaxError: JSON parsing failed',source:{fn:'loadCatalog'}});
  assert.match(d.summary,/JSON parsing failed in loadCatalog/);
  assert.match(d.codeSnippet,/JSON.parse/);
  assert.equal(diagnose({errorMessage:'SyntaxError'}).category,'Syntax error');
});

test('numeric call explanation requires a type hint', () => {
  const bug = {errorMessage:'TypeError: coupon is not a function'};
  assert.doesNotMatch(diagnose(bug).possibleCause,/number/);
  assert.match(diagnose({...bug,source:{bindingHint:'number'}}).possibleCause,/coupon is a number/);
});

test('model guesses cannot replace GET evidence, server uncertainty or example code', async t => {
  const old = config.geminiApiKey;
  config.geminiApiKey = 'mock';
  t.after(()=>{config.geminiApiKey=old;});
  const result = {summary:'POST',possibleCause:'DB offline',suggestedFix:'Check logs',codeSnippet:'app.post()'};
  t.mock.method(axios,'post',async (_,body)=>{
    assert.ok(!JSON.stringify(body).includes('/orders'));
    return {data:{candidates:[{content:{parts:[{text:JSON.stringify(result)}]}}]}};
  });
  const d = await analyzeBugWithAI({failedRequest:{method:'GET',url:'/orders',status:500}});
  assert.match(d.summary,/GET .*orders.*500/);
  assert.equal(d.confidence,'Low');
  assert.doesNotMatch(d.possibleCause,/DB offline/);
  assert.match(d.codeSnippet,/response\.ok/);
  assert.equal(d.geminiNote,'Check logs');
  assert.ok(d.verification);
});
