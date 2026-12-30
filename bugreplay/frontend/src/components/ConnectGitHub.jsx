import React,{useState,useEffect} from 'react';
import {Github} from 'lucide-react';
import {api,bugApi} from '../api/client';

export function finishGitHub(){
  const params=new URLSearchParams(location.search);
  const state=params.get('state');
  if(!state||(!params.has('code')&&!params.has('error')))return;
  const key='fix.oauth.'+state;
  const project=sessionStorage.getItem(key);
  sessionStorage.removeItem(key);
  history.replaceState(null,'',location.pathname);
  if(!project||!params.has('code'))return Promise.reject(Error());
  return api.post('/autofix/connect',{state,code:params.get('code'),project}).then(()=>project);
}

export default function ConnectGitHub({project}){
  const [status,setStatus]=useState(null);
  const [choices,setChoices]=useState([]);
  const [selected,select]=useState('');
  const [note,setNote]=useState('');
  const [busy,setBusy]=useState(false);
  const post=async(action,extra={})=>(await api.post('/autofix/'+action,{project:project.id,...extra},{timeout:30000})).data;
  async function update(action){
    setBusy(true);setNote('');
    try{
      if(action==='start'){
        const {url,state}=await post('start');
        sessionStorage.setItem('fix.oauth.'+state,project.id);
        location.assign(url);
        return;
      }
      if(action)await post(action,{repoId:Number(selected)});
      const current=await post('status');
      setStatus(current);setChoices([]);select('');
      if(current.login&&!current.repo){
        const {choices}=await post('repos');
        setChoices(choices);
        if(choices.length===1)select(String(choices[0].id));
        if(!choices.length)setNote('Install the app on a repository you can write to, then refresh the list.');
      }
    }catch{setNote('Could not load GitHub access. Check your installation or reconnect.');}
    finally{setBusy(false);}
  }
  async function practice(kind){
    setBusy(true);
    try{
      const {bug}=await bugApi.ingestBug({
        consentGranted:true,page:'/notification-practice',severity:'medium',
        ...(kind==='array'?{
          title:'TypeError',errorMessage:"TypeError: Cannot read properties of undefined (reading 'price')",
          source:{file:'notification-items.js',fn:'firstPrice',line:3,column:19,property:'price'},
          description:'Simulated empty item list for notification practice.'
        }:kind==='http'?{
          title:'GET HTTP 500',errorMessage:'GET HTTP 500',
          failedRequest:{method:'GET',url:'/orders',status:500},
          source:{file:'notification-orders.js',fn:'ordersExample',line:3,column:26},
          description:'Simulated failed GET before a JSON read.'
        }:kind==='parameter'?{
          title:'ReferenceError',errorMessage:'ReferenceError: discountAmuont is not defined',
          source:{file:'notification-discount.js',fn:'discountExample',line:3,column:16},
          description:'Simulated misspelled discount parameter for notification practice.'
        }:kind==='number'?{
          title:'TypeError',errorMessage:'TypeError: coupon is not a function',
          source:{file:'notification-coupon.js',fn:'couponExample',line:4,column:10,bindingHint:'number',variable:'coupon'},
          description:'Simulated numeric coupon called as a function.'
        }:kind==='json'?{
          title:'SyntaxError',errorMessage:'SyntaxError: JSON parsing failed',
          source:{file:'notification-catalog.js',fn:'catalogExample',line:3,column:15},
          description:'Simulated malformed catalog for notification practice.'
        }:{
          title:'TypeError',
          errorMessage:"TypeError: Cannot read properties of null (reading 'price')",
          source:{file:'notification-checkout.js',fn:'checkoutExample',line:3,column:18,variable:'product',property:'price'},
          description:'Simulated missing product for notification practice.'
        })
      },project.apiKey);
      setNote('Practice report '+bug.code+' saved. Check your notifications or open the report in Overview. Repeated alerts are grouped for five minutes.');
    }catch{setNote('Could not confirm the practice report. Check Overview before retrying.');}
    finally{setBusy(false);}
  }
  useEffect(()=>{if(project)update();},[project?.id]);
  if(!project)return null;
  return <section className="card card-pad" style={{marginBottom:20,overflowWrap:'anywhere'}}>
    <h2 style={{fontSize:18,display:'flex',gap:10,alignItems:'center'}}><Github size={20}/>One-click AutoFix</h2>
    <p>Project · <strong>{project.name}</strong></p>
    {status?.configured===false?<p>GitHub App setup is pending on this server. Browser alerts still work.</p>:
    status&&<>
      <p>Yes opens a pull request for supported cases of missing data, missing array items, malformed JSON, a number called as a function, a misspelled parameter or a failed GET before a JSON read. It never merges. Linked repository names may appear on your lock screen. Enable browser alerts on a private device.</p>
      {status.login&&<p>Connected as <strong>{status.login}</strong>{status.repo&&<> · Enabled for <strong>{status.repo}</strong></>}</p>}
      {status.repo?.toLowerCase()==='123gopinath-g/bugreplay'&&<div>
        <p>Practice on isolated examples. Each alert uses one report and may call Gemini. Choose Yes in the alert to create a real practice PR, then close it without merging.</p>
        <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
          <button className="btn btn-primary" disabled={busy} onClick={()=>practice('missing')}>Practice missing data</button>
          <button className="btn" disabled={busy} onClick={()=>practice('json')}>Practice invalid JSON</button>
          <button className="btn" disabled={busy} onClick={()=>practice('number')}>Practice numeric coupon</button>
          <button className="btn" disabled={busy} onClick={()=>practice('parameter')}>Practice undefined variable</button>
          <button className="btn" disabled={busy} onClick={()=>practice('http')}>Practice API failure</button>
          <button className="btn" disabled={busy} onClick={()=>practice('array')}>Practice array access</button>
        </div>
      </div>}
      {!status.repo&&<p>First <a href={status.install} target="_blank" rel="noreferrer">install the GitHub App</a> on your chosen repository. Return here to authorize GitHub and select the repository.</p>}
      {!!choices.length&&<label>Repository<select className="input" value={selected} disabled={busy} onChange={e=>select(e.target.value)}>
        <option value="">Select a repository</option>{choices.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
      </select></label>}
      <div style={{display:'flex',flexWrap:'wrap',gap:8,marginTop:12}}>
        {!status.login?<button disabled={busy} className="btn btn-primary" onClick={()=>update('start')}>Connect GitHub</button>:<>
          {status.repo?<button disabled={busy} className="btn" onClick={()=>update('disable')}>Disable for this project</button>:<>
            <button disabled={!selected||busy} className="btn btn-primary" onClick={()=>update('enable')}>Enable AutoFix</button>
            <button disabled={busy} className="btn" onClick={()=>update()}>Refresh repositories</button>
          </>}
          <button disabled={busy} className="btn" onClick={()=>{if(confirm('Disconnect GitHub and disable AutoFix for all your projects?'))update('disconnect');}}>Disconnect all projects</button>
        </>}
      </div>
    </>}
    <div role="status">{busy?'Checking GitHub access…':note}</div>
  </section>;
}
