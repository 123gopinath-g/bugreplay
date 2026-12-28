import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {createServer} from 'vite';
import {renderToStaticMarkup} from 'react-dom/server';

test('regression history presents evidence and handles removed reports',async t=>{
  const vite=await createServer({server:{middlewareMode:true,hmr:false},appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
  t.after(()=>vite.close());
  const {RegressionHistory}=await vite.ssrLoadModule('/src/components/BugDetailView.jsx');
  const render=previous=>renderToStaticMarkup(React.createElement(RegressionHistory,{previous}));
  const html=render({code:'BUG-1',status:'verified',verificationNotes:'Checked zero',
    aiDiagnosis:{summary:'Missing product',suggestedFix:'Guard checkout'}});
  for (const phrase of ['BUG-1','verified','Checked zero','Missing product','Guard checkout','Review'])assert.ok(html.includes(phrase));
  assert.match(render(),/unavailable/);
  const {default:Overview}=await vite.ssrLoadModule('/src/components/Overview.jsx');
  Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null},configurable:true});
  t.after(()=>{delete globalThis.localStorage;});
  const report={id:'a',projectId:'p',code:'BUG-2',status:'unresolved',regressionOf:'old',
    createdAt:new Date().toISOString(),severity:'medium',title:'Checkout'};
  const overview=status=>renderToStaticMarkup(React.createElement(Overview,{
    user:{id:'user'},project:{id:'p'},stats:{},bugs:[{...report,status}]}));
  assert.match(overview('unresolved'),/>Regressions</);
  assert.match(overview('unresolved'),/>Regression</);
  assert.doesNotMatch(overview('verified'),/>Regression</);
});
