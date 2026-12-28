import test from 'node:test';
import assert from 'node:assert/strict';
import {siteOrigin,siteSnippet} from '../src/utils/siteSetup.js';
test('website origin strips private paths and accepts HTTPS or local development',()=>{
  assert.equal(siteOrigin(' https://EXAMPLE.org/orders?private=value#test '),'https://example.org');
  assert.equal(siteOrigin('http://localhost:5173/app'),'http://localhost:5173');
  for(const input of ['https://*.example.org','https://me:password@example.org','file:///a','javascript:alert(1)','http://example.org'])
    assert.throws(()=>siteOrigin(input));
});
test('snippet escapes script delimiters and leaves visitor consent disabled',()=>{
  const snippet=siteSnippet(new URL('https://demo.test/api/'),{id:'project',apiKey:'</script><script>oops'});
  assert.equal(snippet.match(/<script/g).length,2);
  assert.match(snippet,/consentGranted: false/);
  assert.match(snippet,/demo.test\/api\/bugs\/ingest\/project/);
});
