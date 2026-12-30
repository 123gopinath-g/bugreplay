import GuardResults from './GuardResults';
import React,{useRef,useState} from 'react';
import {previewGitHub,publishGitHub,repository} from '../utils/githubFix';

function initialRepo(value){
  try{return repository(value);}catch{return '';}
}

export default function GitHubFix({bug,defaultRepo,close}){
  const [repo,setRepo]=useState(()=>initialRepo(defaultRepo));
  const [path,setPath]=useState('');
  const [plan,setPlan]=useState(null);
  const [busy,setBusy]=useState(false);
  const [note,setNote]=useState('');
  const [result,setResult]=useState(null);
  const input=useRef(null);
  const secret=useRef('');
  const running=useRef(false);
  React.useEffect(()=>()=>{secret.current='';},[]);
  function clear(){
    secret.current='';
    if(input.current)input.current.value='';
  }
  React.useEffect(()=>{
    if(!plan||busy||result)return;
    const timer=setTimeout(()=>{
      secret.current='';
      setPlan(null);
      setNote('Review expired after five minutes. Preview again before approving.');
    },300000);
    return ()=>clearTimeout(timer);
  },[plan,busy,result]);
  async function run(){
    if(running.current || result)return;
    running.current=true;
    setBusy(true);setNote('');
    try{
      if(!plan){
        secret.current=input.current.value.trim();
        input.current.value='';
        setPlan(await previewGitHub({bug,repo,path,token:secret.current}));
      }else{
        setResult(await publishGitHub(plan,secret.current));
        clear();
      }
    }catch(e){
      clear();setPlan(null);
      setNote(e.message);
    }finally{running.current=false;setBusy(false);}
  }
  return <div style={{overflowWrap:'anywhere',display:'grid',gap:12,minWidth:0,gridTemplateColumns:'minmax(0,1fr)'}}>
    <strong>GitHub pull request</strong>
    {result?<div role="status">
      <p>{result.manual?'Branch created. '+result.reason:'Pull request created. Review and test it on GitHub.'}</p>
      <a className="btn btn-primary" target="_blank" rel="noreferrer" href={result.url}>{result.manual?'Compare branch on GitHub':'Review pull request'}</a>
    </div>:plan?<div>
      <strong>{plan.repo}</strong>
      <p><code>{plan.path}</code> · line {plan.line}<br/>Base <code>{plan.base} @ {plan.head.slice(0,10)}</code><br/>New branch <code>{plan.branch}</code></p>
      <strong>Before</strong><pre className="code-block">{plan.before}</pre>
      <strong>After</strong><pre className="code-block">{plan.after}</pre>
      {plan.kind!=='array' && plan.kind!=='parameter' && plan.kind!=='number' && <p>The guard {plan.kind==='json'?'handles malformed JSON, ':''}shows a browser alert and returns undefined. Check that the caller stops safely. </p>}
      <GuardResults checks={plan.checks}/>
      {plan.path.endsWith('accuracy.html')&&<p style={{color:'var(--warning)'}}>This lab intentionally triggers an error. Merging the fix could disable the test. Use a practice repository.</p>}
      <p>Approval creates a branch, a commit and a pull request. Repository workflows may run. You control the merge.</p>
    </div>:<>
      <label>GitHub repository<input className="input" placeholder="owner/repository" value={repo} onChange={e=>setRepo(e.target.value)} disabled={busy}/></label>
      <label>File path (optional)<input className="input" placeholder={'Find '+bug.source.file+' automatically'} value={path} onChange={e=>setPath(e.target.value)} disabled={busy}/></label>
      <div data-br-private="">
        <label>Fine-grained GitHub token<input className="input" type="password" ref={input} autoComplete="off" spellCheck={false} disabled={busy} placeholder="github_pat_…"/></label>
        <p>Use a <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">short-lived token</a> for just this repository. Give Contents and Pull requests read and write access. The token goes directly to GitHub and is kept in memory for this review only.</p>
      </div>
    </>}
    {note&&<div role="alert">{note}</div>}
    <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
      {!result&&<button className="btn btn-primary" disabled={busy} onClick={run}>
        {busy?(plan?'Creating pull request…':'Checking source…'):plan?'Approve & open pull request':'Preview GitHub fix'}
      </button>}
      <button className="btn" disabled={busy} onClick={()=>{clear();close();}}>{result?'Done':'Cancel'}</button>
    </div>
  </div>;
}
