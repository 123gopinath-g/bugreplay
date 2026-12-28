import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

test('grouped views show known sessions and keep an older open issue visible',async t=>{
  const vite=await createServer({server:{middlewareMode:true,hmr:false},appType:'custom',
    optimizeDeps:{noDiscovery:true,include:[]}});
  t.after(()=>vite.close());
  const {default:Clusters}=await vite.ssrLoadModule('/src/components/ClustersView.jsx');
  const {default:Overview}=await vite.ssrLoadModule('/src/components/Overview.jsx');
  const now=new Date().toISOString();
  const items=['verified','unresolved'].map((status,i)=>({id:String(i),title:'Checkout',code:'B'+i,
    status,projectId:'p',fingerprint:'x',severity:i?'high':'low',createdAt:now}));
  const html=renderToStaticMarkup(React.createElement(Clusters,{clusters:[{...items[0],
    count:2,pageSessions:1,untrackedCount:1,bugIds:items,affectedPages:[],affectedBrowsers:[],firstSeen:now,lastSeen:now}]}));
  for(const phrase of ['1 repeat report across 1 group','1 page session','1 report without session data','View all 2 reports'])
    assert.ok(html.includes(phrase),phrase);
  Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null},configurable:true});
  t.after(()=>{delete globalThis.localStorage;});
  const {ImpactSummary,Impact}=await vite.ssrLoadModule('/src/components/Impact.jsx');
  const cluster={fingerprint:'sample',practice:true,affectedPages:['/check.html'],impact:{sessions:1,amount:50000,
    rule:{currency:'INR',unitMinor:100000,rateBps:5000,alerts:false}}};
  const summary=renderToStaticMarkup(React.createElement(ImpactSummary,{clusters:[cluster]}));
  assert.match(summary,/Practice/);
  assert.match(summary,/₹500/);
  const detail=renderToStaticMarkup(React.createElement(Impact,{cluster}));
  assert.match(detail,/50% conversion/);
  assert.match(detail,/Edit estimate/);
  assert.equal(renderToStaticMarkup(React.createElement(ImpactSummary,{clusters:[]})),'');
  const overview=renderToStaticMarkup(React.createElement(Overview,{user:{id:'a'},project:{id:'p'},stats:{},bugs:items}));
  for(const phrase of ['×2','1 open','level high'])assert.ok(overview.includes(phrase),phrase);
});
