import test from 'node:test';
import assert from 'node:assert/strict';
import {answer,classify,topics} from '../src/utils/intelligence.js';
import {createServer} from 'vite';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

const now=Date.now(), day=86400000;
const c={projectId:'p',fingerprint:'f',title:'Checkout',unresolvedCount:1,openSessions24h:1,openReports24h:1,
  severity:'medium',affectedPages:['/shop'],lead:{id:'1',code:'BUG-1'},openRisk24h:50000,impact:{rule:{step:'Checkout',currency:'INR'}}};
const b={projectId:'p',id:'1',code:'BUG-1',page:'/shop',title:'Checkout',fingerprint:'f',createdAt:now,regressionOf:'old'};
const fixture={clusters:[c,{...c,practice:true,fingerprint:'test'},{...c,projectId:'other'}],
  bugs:[b,{...b,id:'2',createdAt:now-day},{...b,id:'3',createdAt:now-8*day,regressionOf:'older'},
    {...b,id:'4',createdAt:new Date(now-15*day).toISOString(),regressionOf:null},{...b,projectId:'other',code:'PRIVATE'},{...b,fingerprint:'test',code:'DEMO'}],
  projectId:'p',practice:false,now};
const ask=(topic,patch)=>answer({...fixture,topic,...patch});
test('five topics support local questions and reject unrelated requests',()=>{
  for(const [key,label] of topics)assert.equal(classify(label),key);
  assert.equal(classify('Which fixes have failed repeatedly?'),'regressions');
  assert.equal(classify('What should we prioritize?'),'priority');
  assert.equal(classify('What is the weather?'),'unknown');
  assert.match(ask('unknown').text,/rephrase/);
});
test('project and practice boundaries apply to every topic',()=>{
  for(const [key] of topics){
    assert.doesNotMatch(JSON.stringify(ask(key)),/PRIVATE|DEMO/);
    assert.match(ask(key,{projectId:'absent'}).text,/No matching/);
  }
  assert.equal(ask('features',{practice:true}).rows[0].code,'DEMO');
  assert.equal(ask('priority').rows[0].id,'1');
  assert.match(ask('features').text,/4 of 4/);
  assert.equal(ask('regressions').rows[0].detail,'2 returns');
  assert.match(ask('priority',{clusters:[{...c,unresolvedCount:0}]}).text,/No open/);
});
test('trend uses adjacent rolling windows and avoids claims with limited history',()=>{
  assert.match(ask('stability').text,/1 more report/);
  assert.match(ask('stability',{bugs:[b]}).text,/Limited history/);
  const result=ask('stability',{bugs:[{...b,createdAt:now-7*day},{...b,createdAt:now-14*day}]});
  assert.deepEqual(result.rows.map(r=>r.detail),['0 reports','1 report']);
});
test('separate estimates distinguish zero from absent values',()=>{
  assert.match(ask('revenue',{clusters:[{...c,openRisk24h:null}]}).text,/No current estimate/);
  const usd={...c,fingerprint:'usd',openRisk24h:0,impact:{rule:{currency:'USD'}},lead:{id:'2'}};
  const result=ask('revenue',{clusters:[usd,c]});
  assert.deepEqual(result.rows.map(r=>[r.currency,r.amount]),[['INR',50000],['USD',0]]);
});
test('intelligence UI renders report links, scope and opt-in',async t=>{
  const vite=await createServer({server:{middlewareMode:true,hmr:false},appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
  t.after(()=>vite.close());
  const {default:Panel,Answer}=await vite.ssrLoadModule('/src/components/Intelligence.jsx');
  const html=renderToStaticMarkup(React.createElement(Panel,fixture));
  assert.match(html,/Inspect BUG-1/);
  assert.match(html,/Use Gemini/);
  assert.doesNotMatch(html,/checked=""/);
  assert.match(renderToStaticMarkup(React.createElement(Answer,{result:ask('revenue')})),/₹500/);
});
