import {rankClusters} from './priority.js';

export const topics=[
  ['priority','What should I fix today?'],
  ['features','Which features have the most problems?'],
  ['stability','Is my app becoming more stable?'],
  ['regressions','Which bugs keep coming back?'],
  ['revenue','How much revenue is at risk?']
];

export function classify(question) {
  const q=question.toLowerCase();
  if (/\b(revenue|money|sales|loss|losses|financial|cost|income)\b/.test(q)) return 'revenue';
  if (/\b(regressions?|recur\w*|return\w*|resurfac\w*|reopen\w*|back|again|repeatedly|failed fixes)\b/.test(q)) return 'regressions';
  if (/\b(stab\w*|unstable|trend\w*|improv\w*|better|worse|week\w*|reliable|reliability)\b/.test(q)) return 'stability';
  if (/\b(features?|pages?|screens?|routes?|hotspots?|modules?|areas?|where)\b/.test(q)) return 'features';
  if (/\b(priorit\w*|urgent|critical|first|today|most important|should i fix|should we fix)\b/.test(q)) return 'priority';
  return 'unknown';
}

const plural=(n,word)=>n+' '+word+(n===1?'':'s');
const day=86400000;
const timestamp=b=>new Date(b.createdAt).getTime();
const ref=b=>({id:b.id,code:b.code});
const area=c=>c.impact?.rule?.step && c.impact.rule.step!=='Other'?c.impact.rule.step:null;

export function answer({projectId,clusters=[],bugs=[],topic,practice,now=Date.now()}) {
  const groups=clusters.filter(c=>c.projectId===projectId && Boolean(c.practice)===practice);
  const byGroup=new Map(groups.map(c=>[c.fingerprint,c]));
  const reports=bugs.filter(b=>b.projectId===projectId && byGroup.has(b.fingerprint))
    .sort((a,b)=>timestamp(b)-timestamp(a));
  if (!topics.some(([id])=>id===topic)) return {text:'Choose a suggested question or rephrase yours around one of these five topics.'};
  if (!reports.length) return {text:'No matching reports in this view. Try switching between live and practice data.'};
  const ranked=rankClusters(groups).filter(c=>c.priority);
  if (topic==='priority') {
    return {
      text:ranked.length?'Start with '+(ranked[0].lead?.code||ranked[0].sampleBugCode)+'. '+plural(ranked.length,'open group')+' ranked by smart priority.':'No open groups to fix.',
      rows:ranked.slice(0,3).map(c=>({
        ...ref(c.lead||{id:c.sampleBugId,code:c.sampleBugCode}),
        label:c.title+' · '+(area(c)||c.affectedPages[0]||'Unknown page'),
        detail:c.priority.score+'/100 · '+c.severity+' severity · '+c.unresolvedCount+' open'+(c.regression?' · Regression':'')
      }))
    };
  }
  if (topic==='features') {
    const counts=new Map();
    for (const b of reports) {
      const step=area(byGroup.get(b.fingerprint));
      const key=step?'Step · '+step:'Page · '+(b.page||'Unknown');
      if (!counts.has(key)) counts.set(key,{...ref(b),label:key,count:0,groups:new Set()});
      const row=counts.get(key);
      row.count++;
      row.groups.add(b.fingerprint);
    }
    const rows=[...counts.values()].sort((a,b)=>b.count-a.count);
    return {text:rows[0].label+' leads with '+rows[0].count+' of '+plural(reports.length,'report')+'. Counts include closed reports and repeats. Unlabelled features use page paths.',
      rows:rows.slice(0,5).map(r=>({...ref(r),label:r.label,detail:plural(r.count,'report')+' · '+plural(r.groups.size,'group')}))};
  }
  if (topic==='stability') {
    const age=b=>now-timestamp(b);
    const current=reports.filter(b=>age(b)>=0 && age(b)<7*day);
    const prior=reports.filter(b=>age(b)>=7*day && age(b)<14*day);
    const delta=current.length-prior.length;
    const trend=!reports.some(b=>age(b)>=14*day)?'Limited history. Wait for two full weeks of monitoring before comparing.':
      delta===0?'Recorded volume was unchanged.':'The last 7 days had '+Math.abs(delta)+(delta>0?' more ':' fewer ')+(Math.abs(delta)===1?'report':'reports')+' than the preceding week.';
    return {text:trend+' Traffic and monitoring coverage can change, so volume alone cannot confirm stability.',
      rows:[current,prior].map((list,i)=>({...(list.length?ref(list[0]):{}),label:i?'Previous 7 days':'Last 7 days',detail:plural(list.length,'report')}))};
  }
  if (topic==='regressions') {
    const counts=new Map();
    for (const b of reports) {
      if (!b.regressionOf) continue;
      if (!counts.has(b.fingerprint)) counts.set(b.fingerprint,{...ref(b),label:b.title+' · '+b.page,episodes:new Set()});
      counts.get(b.fingerprint).episodes.add(b.regressionOf);
    }
    const rows=[...counts.values()].sort((a,b)=>b.episodes.size-a.episodes.size);
    return {text:rows.length?plural(rows.length,'group')+' returned after closure. '+rows.filter(r=>r.episodes.size>1).length+' returned more than once. A match cannot prove a fix failed.':'No returns after closure recorded in this view.',
      rows:rows.slice(0,5).map(r=>({...ref(r),label:r.label,detail:plural(r.episodes.size,'return')}))};
  }
  const estimated=ranked.filter(c=>Number.isSafeInteger(c.openRisk24h)&&c.impact?.rule);
  const rows=estimated.sort((a,b)=>a.impact.rule.currency.localeCompare(b.impact.rule.currency)||b.openRisk24h-a.openRisk24h);
  return {text:!ranked.length?'No open groups.':!rows.length?'No current estimate. Set an estimate in Clusters and capture a tracked open session within 24 hours.':
    'Estimates cover '+rows.length+' of '+ranked.length+' open groups over 24 hours. Actual losses are unknown. Groups can share sessions, so amounts are shown separately by currency.',
    rows:rows.map(c=>({...ref(c.lead||{id:c.sampleBugId,code:c.sampleBugCode}),label:area(c)||c.affectedPages[0]||c.title,
      amount:c.openRisk24h,currency:c.impact.rule.currency,detail:plural(c.openSessions24h,'tracked session')}))};
}
