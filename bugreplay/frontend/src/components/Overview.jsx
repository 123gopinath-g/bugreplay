import {PrioritySummary} from './Priority';
import {ImpactSummary} from './Impact';
import React,{useState} from 'react';
import {Search,Bookmark,RefreshCw,ChevronRight,ArrowUpRight,Activity,Layers,AlertTriangle,CircleCheck,SquareTerminal,Filter,Plus,ScanLine} from 'lucide-react';
import {formatRelativeTime} from '../utils/captureSdk';

const Intelligence=React.lazy(()=>import('./Intelligence'));
const Preflight=React.lazy(()=>import('./Preflight'));
const closed=b=>['resolved','verified'].includes(b.status);
const levels=['high','medium','low'];
function MiniTrend({bugs}){
 const now=Date.now(),counts=Array(24).fill(0);
 bugs.forEach(b=>{
   const age=Math.floor((now-Date.parse(b.createdAt))/3600000);
   if(age>=0&&age<24)counts[23-age]++;
 });
 const max=Math.max(1,...counts);
 const path=counts.map((v,i)=>[i*6,42-v*36/max].join(',')).join(' ');
 return <svg className="miniTrend" viewBox="0 0 138 52" role="img" aria-label="Hourly reports in the past 24 hours">
  <polyline points={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"/>
 </svg>
}
function Trend({bugs}){
 const [days,setDays]=useState(7);
 const [point,setPoint]=useState(null);
 const end=new Date();
 const dates=Array.from({length:days},(_,i)=>new Date(end.getFullYear(),end.getMonth(),end.getDate()-days+1+i));
 const totals=dates.map(()=>0);
 const lookup=new Map(dates.map((d,i)=>[d.toDateString(),i]));
 for(const b of bugs){
   const i=lookup.get(new Date(b.createdAt).toDateString());
   if(i!==undefined) totals[i]++;
 }
 const max=Math.ceil(Math.max(4,...totals)/4)*4;


 const indices=days===7?[0,1,2,3,4,5,6]:[0,5,10,15,20,25,29];
 return <section className="panel trend">
   <div className="bar"><h2>Error volume</h2>
    <select aria-label="Chart period" value={days} onChange={e=>{setDays(Number(e.target.value));setPoint(null)}}>
     <option value="7">Last 7 days</option><option value="30">Last 30 days</option>
    </select>
   </div>
   <div className={'bars days'+days} onPointerLeave={()=>setPoint(null)}>
    {dates.map((d,i)=>{
     const label=d.toLocaleDateString('en-US',{month:'short',day:'numeric'});
     const shown=indices.includes(i);
     const count=totals[i],height=count/max*100;
     return <button key={i} className={'column '+(point===i?'focus':'')} aria-label={label+', '+count+' reports'} onFocus={()=>setPoint(i)} onBlur={()=>setPoint(null)} onPointerEnter={()=>setPoint(i)} onClick={()=>setPoint(i)}>
       <i style={{height:height+'%'}}>{days===7&&<b>{count}</b>}</i>
       {shown&&<small>{label}</small>}
       {point===i&&<em style={{left:i<days/3?0:'auto',right:i>days*2/3?0:'auto'}}>{label} · {count}</em>}
     </button>
    })}
   </div>
 </section>
}

export default function Overview({clusters,syncState,user,project,bugs,stats,open,create,refresh,notify,go}){
 const [filter,setFilter]=useState('All'),[query,setQuery]=useState(''),[severity,setSeverity]=useState('all');
 const [selected,select]=useState(null);
 const [asking,setAsking]=useState(false);
 const [checking,setChecking]=useState(false);
 const [busy,setBusy]=useState(false);
 const key='br-fav-'+user.id+'-'+project?.id;
 const [saved,save]=useState(()=>JSON.parse(localStorage.getItem(key)||'[]'));
 const toggle=id=>{const list=saved.includes(id)?saved.filter(x=>x!==id):[...saved,id];save(list);localStorage.setItem(key,JSON.stringify(list));};
 const [grouped,setGrouped]=useState(true);
 const matches=bugs.filter(b=>(severity==='all'||b.severity===severity)&&
  [b.title,b.code,b.page,b.errorMessage].join(' ').toLowerCase().includes(query.trim().toLowerCase())&&
  ({All:true,Open:!closed(b),Regressions:!closed(b)&&!!b.regressionOf,Resolved:closed(b),Saved:saved.includes(b.id),'In progress':b.status==='in_progress'}[filter]));
 const groups=new Map();
 for(const b of matches){
   const id=grouped && b.fingerprint ? JSON.stringify([b.projectId,b.fingerprint]) : b.id;
   if(!groups.has(id))groups.set(id,[]);
   groups.get(id).push(b);
 }
 const rows=Array.from(groups,([id,items])=>{
   const active=items.filter(item=>!closed(item));
   const pool=active.length?active:items;
   const priority=levels.find(level=>pool.some(item=>item.severity===level));
   return {...items[0],groupId:id,items,priority,openCount:active.length};
 });
 const counts=levels.map(l=>bugs.filter(b=>b.severity===l&&!closed(b)).length);
 function apply(f,s='all'){setFilter(f);setSeverity(s);setQuery('');select(null);}
 async function sync(){
  setBusy(true);
  try{await refresh();notify('Reports refreshed');}catch{notify('Could not refresh reports','danger');}
  finally{setBusy(false);}
 }
 return <div className="consoleUI">
  <header className="bar consoleTitle" style={{flexWrap:"wrap",gap:8}}>
   <h1>Overview</h1>{project&&<small className="syncBadge" role="status">{syncState}</small>}
   {project&&<button className="btn btn-primary" aria-expanded={asking} onClick={()=>setAsking(!asking)}>{asking?'Close intelligence':'AI Bug Intelligence'}</button>}
   {project&&<button className="btn" aria-expanded={checking} onClick={()=>setChecking(!checking)}><ScanLine size={15}/>{checking?'Close preflight':'Preflight'}</button>}
   <button className="btn" onClick={sync} disabled={busy}><RefreshCw size={15}/>{busy?'Syncing':'Refresh'}</button>
  </header>
  {asking&&project&&<React.Suspense fallback={<p role="status">Loading project insights…</p>}>
   <Intelligence key={project.id} projectId={project.id} clusters={clusters} bugs={bugs} open={open} go={go}/>
  </React.Suspense>}
  {checking&&project&&<React.Suspense fallback={<p role="status">Loading checker…</p>}>
   <Preflight key={project.id} projectId={project.id} bugs={bugs} open={open}/>
  </React.Suspense>}
  {!project&&<button className="btn btn-primary" onClick={create}><Plus size={16}/>Create your first project</button>}
  <div className="metrics">
   {[[Layers,'Total reports',stats.total,'All','all','blue'],[ScanLine,'Open issues',stats.unresolved,'Open','all','amber'],[AlertTriangle,'High priority',stats.highPriorityOpen,'Open','high','red'],[CircleCheck,'Resolved',stats.resolved,'Resolved','all','green']].map(([Icon,label,value,f,s,c])=>
    <button key={label} className={'metric '+c} onClick={()=>apply(f,s)}>
     <span><Icon/>{label}</span><b>{value}</b>
     {f==='All'&&<MiniTrend bugs={bugs}/>}
    </button>)}
  </div>
  <PrioritySummary clusters={clusters} open={open} go={go}/>
  <ImpactSummary clusters={clusters} go={go}/>
  <div className="graphs">
   <Trend bugs={bugs}/>
   <section className="panel split">
    <h2><Filter/>Open by severity</h2>
    <div className="spectrum">{levels.map((level,i)=><i key={level} className={level} style={{flex:counts[i]}}/>)}</div>
    {levels.map((l,i)=><button key={l} className={'bar level '+l} onClick={()=>apply('Open',l)}><span><i/>{l}</span><b>{counts[i]}</b></button>)}
   </section>
  </div>
  <section className="panel issues">
   <div className="bar tools">
     <h2><SquareTerminal/>Issue log <small>{rows.length}</small></h2>
     <div className="inputs">
      <label><Search size={15}/><input aria-label="Search reports" placeholder="Search errors or ID" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <select aria-label="Severity" value={severity} onChange={e=>setSeverity(e.target.value)}>
        <option value="all">All severities</option>{levels.map(l=><option value={l} key={l}>{l[0].toUpperCase()+l.slice(1)}</option>)}
      </select>
     </div>
   </div>
   <div className="bar groupBar">
     <label><input type="checkbox" checked={grouped} onChange={e=>{select(null);setGrouped(e.target.checked)}}/> Group repeats</label>
     <small>{matches.length} reports{grouped?' · Highest open priority · Latest report first':''}</small>
   </div>
   <div className="logTabs">{['All','Open','Regressions','In progress','Resolved','Saved'].map(f=><button key={f} aria-pressed={filter===f} onClick={()=>setFilter(f)}>{f}</button>)}</div>
   <div className="cols labels"><span>Issue / Endpoint</span><span>Severity</span><span>Status</span><span>Captured</span></div>
   {rows.map(b=><div className={'record '+(selected===b.groupId?'inspected':'')} key={b.groupId}>
    <button className="cols dataRow" aria-expanded={selected===b.groupId} onClick={()=>select(selected===b.groupId?null:b.groupId)}>
     <span className="issueInfo"><ChevronRight size={16}/><span><strong>{b.items.length>1&&<span className="repeatCount">×{b.items.length} </span>}{b.items.some(item=>item.regressionOf&&!closed(item))&&<span className="badge badge-high">Regression</span>} {b.title}</strong><code>{b.code} <u> / </u> {b.page||'/'}</code></span></span>
     <span className={'level '+b.priority}><i/>{b.priority}</span>
     <span className={'state '+(b.openCount?'amber':'green')}>{b.items.length>1?(b.openCount?b.openCount+' open':'Resolved'):b.status==='unresolved'?'Open':b.status.replace('_',' ')}</span>
     <span className="time">{formatRelativeTime(b.createdAt)}</span>
    </button>
    <button aria-label={'Save '+b.code} aria-pressed={saved.includes(b.id)} className="pin" onClick={()=>toggle(b.id)}><Bookmark size={16} fill={saved.includes(b.id)?'currentColor':'none'}/></button>
    {selected===b.groupId&&<div className="inspect">
      {b.items.length>1&&<div className="occurrences">{b.items.map(item=><button className="btn" key={item.id} onClick={()=>open(item)}>{item.code}{item.regressionOf?' · Regression':''} · {item.status.replace('_',' ')}</button>)}</div>}
      <code>{b.errorMessage||b.description||'No error message captured.'}</code>
      <p>{[b.environment?.browser,b.environment?.os,b.environment?.viewport].filter(Boolean).join(' · ')}</p>
      <div><button className="btn btn-primary" onClick={()=>open(b)}>Inspect report <ArrowUpRight size={15}/></button>
      <button className="btn" onClick={()=>open(b,true)}>Replay session</button></div>
    </div>}
   </div>)}
   {!rows.length&&<div className="empty">{!project?'Create a project to receive reports.':bugs.length?<button className="btn" onClick={()=>apply('All')}>No matches · Clear filters</button>:<button className="btn" onClick={()=>go('sdk')}>Connect your website</button>}</div>}
  </section>
 </div>
}
