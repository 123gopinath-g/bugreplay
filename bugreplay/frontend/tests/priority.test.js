import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {createServer} from 'vite';
import {renderToStaticMarkup} from 'react-dom/server';
import {rankClusters} from '../src/utils/priority.js';

const base={projectId:'p',fingerprint:'a',unresolvedCount:4,count:4,severity:'medium',openReports24h:4,
  openSessions24h:1,openRisk24h:50000,impact:{sessions:1,amount:50000,rule:{currency:'INR',step:'Checkout',unitMinor:100000,rateBps:5000}},
  affectedPages:['/store'],affectedBrowsers:[],bugIds:[],lead:{id:'1',code:'BUG-1'},sampleBugCode:'BUG-2',
  title:'Checkout failed',lastSeen:new Date().toISOString()};
test('example scores 66, caps at 100 and leaves data intact',()=>{
  const [c]=rankClusters([base]);
  assert.deepEqual(c.priority.points,{severity:25,reports:12,sessions:4,business:10,risk:15});
  assert.equal(c.priority.score,66);
  assert.equal(base.priority,undefined);
  assert.equal(rankClusters([{...base,severity:'high',openReports24h:100,openSessions24h:99}])[0].priority.score,100);
  assert.equal(rankClusters([{severity:'low',unresolvedCount:1}])[0].priority.score,10);
});
test('risk stays within currency, project and practice boundaries and ignores closed estimates',()=>{
  const bigger={...base,openRisk24h:500000};
  const ranked=rankClusters([{...bigger,fingerprint:'closed',unresolvedCount:0},
    {...bigger,fingerprint:'practice',practice:true},{...bigger,fingerprint:'other',projectId:'other'},
    {...bigger,fingerprint:'USD',impact:{rule:{currency:'USD'}}},base]);
  assert.equal(ranked.find(c=>c.fingerprint==='a').priority.points.risk,15);
  assert.equal(ranked.at(-2).fingerprint,'practice');
  assert.equal(ranked.at(-1).priority,null);
  const [large,small]=rankClusters([base,{...bigger,fingerprint:'large',openRisk24h:150000}]);
  assert.equal(large.priority.points.risk,15);
  assert.equal(small.priority.points.risk,5);
});
test('overview and clusters show actionable explanations and hide closed groups from recommendations',async t=>{
  const vite=await createServer({server:{middlewareMode:true,hmr:false},appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
  t.after(()=>vite.close());
  const {PrioritySummary}=await vite.ssrLoadModule('/src/components/Priority.jsx');
  const {default:Clusters}=await vite.ssrLoadModule('/src/components/ClustersView.jsx');
  const render=(component,clusters)=>renderToStaticMarkup(React.createElement(component,{clusters}));
  const practice={...base,practice:true,title:'Demo',fingerprint:'demo'};
  const summary=render(PrioritySummary,[practice,base]);
  assert.match(summary,/What to fix first/);
  assert.doesNotMatch(summary,/Demo/);
  assert.match(summary,/Inspect BUG-1/);
  assert.match(render(PrioritySummary,[practice]),/Practice priorities/);
  assert.equal(render(PrioritySummary,[{...base,unresolvedCount:0}]),'');
  const view=render(Clusters,[base]);
  for(const phrase of ['Smart priority','Why this score','Priority 66/100','₹500','Inspect BUG-1'])assert.ok(view.includes(phrase),phrase);
});
