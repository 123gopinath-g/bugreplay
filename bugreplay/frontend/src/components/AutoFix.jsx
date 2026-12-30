import GuardResults from './GuardResults';
import QuickFix from './QuickFix';
import GitHubFix from './GitHubFix';
import React,{useRef,useState} from 'react';
import {target,httpFailure,missingName,numericCall,isJsonFailure,demo,propose,limit} from '../utils/guardFix';

export default function AutoFix({bug,defaultRepo}){
  const source=target(bug);
  const [active,setActive]=useState(false);
  const [github,setGithub]=useState(false);
  const [plan,setPlan]=useState(null);
  const [note,setNote]=useState('');
  const [busy,setBusy]=useState(false);
  const input=useRef();
  if(!source)return null;
  const json=isJsonFailure(bug);
  const http=httpFailure(bug);
  const missing=missingName(bug);
  const numeric=numericCall(bug);
  const sample=source.file==='accuracy.html'&&source.fn==='checkout'&&source.property==='price';
  async function choose(file){
    if(!file)return;
    setBusy(true);setPlan(null);setNote('');
    try{
      if(file.size>limit)throw Error('Select a UTF-8 file under 512 KB.');
      const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
      setPlan({...propose(bug,file.name,text),name:file.name});
    }catch(e){setNote(e instanceof TypeError?'Choose a UTF-8 source file.':e.message);}
    finally{setBusy(false);}
  }
  function approve(){
    const url=URL.createObjectURL(new Blob([plan.fixed],{type:'application/octet-stream'}));
    const link=document.createElement('a');
    link.href=url;link.download=plan.name.replace(/(\.[^.]+)$/,'.fixed$1');
    link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
    setNote(http?'Download requested. Test an HTTP failure and a successful response. Verify the caller handles undefined.':missing?'Download requested. Verify the intended parameter and test normal and zero inputs.':numeric?'Download requested. Verify the returned number and the calculation in the caller.':json?'Download requested. Test malformed and valid JSON before marking this report verified.':'Download requested. Run the copy with missing and valid data before marking this report verified.');
  }
  const btn={display:'flex',flexWrap:'wrap',gap:8};
  return <section className="card card-pad">
    <h2 style={{fontSize:16,marginTop:0}}>AutoFix · {plan?.kind==='array'?'Missing array item':http?'Failed GET request':missing?'Undefined variable':numeric?'Number called as a function':json?'Invalid JSON':'Missing data'}</h2>
    <QuickFix http={http} missing={missing} numeric={numeric} json={json} id={bug.id} onActive={setActive}/>
    {http&&<p>Check for a direct GET followed by a JSON read. Failed responses will show an alert and return undefined without retrying. Confirm the caller can skip the error body.</p>}
    {missing&&<p>Check whether <code>{missing}</code> is a misspelled parameter. Only a single case change or adjacent letter swap is supported. No default value will be added.</p>}
    {active?null:github?<GitHubFix bug={bug} defaultRepo={defaultRepo} close={()=>setGithub(false)}/>:!plan?<><p>Preview a fix for <code>{source.fn}()</code> in <code>{source.file}</code> at line {source.line}. Local files stay in your browser.</p>
    <div style={btn}>
      {sample&&<button className="btn btn-primary" disabled={busy} onClick={()=>{setNote('');setPlan({...demo(),name:'checkout.js',sample:true});}}>Try checkout example</button>}
      <button className="btn" disabled={busy} onClick={()=>input.current.click()}>Choose source file</button>
      <button className="btn" disabled={busy} onClick={()=>{setNote("");setGithub(true);}}>Fix with GitHub</button>
      <input ref={input} type="file" hidden accept=".js,.mjs,.html,.htm" onChange={e=>{choose(e.target.files[0]);e.target.value='';}}/>
    </div></>:<>
      <p>{plan.sample?'Practice copy with a product parameter. The live test stays unchanged.':'Matched '+plan.name+' at line '+source.line+'.'}</p>
      <strong>Before</strong><pre className="code-block">{plan.before}</pre>
      <strong>After</strong><pre className="code-block">{plan.after}</pre>
      {plan.kind==='array'||http?null:missing?<p>Confirm that <code>{plan.replacement}</code> is the intended input.</p>:numeric?<p>Only the empty parentheses are removed. Confirm the caller expects a number.</p>:json?<p>Malformed JSON will show an alert and return undefined. Check that the caller stops safely and investigate the data source.</p>:<p>Missing {plan.obj} data will show an alert and return undefined. Check the caller stops safely. This does not restore missing data.</p>}
      <GuardResults checks={plan.checks}/>
      <p>Your original file stays unchanged.</p>
      <div style={btn}>
        <button className="btn btn-primary" onClick={approve}>Approve &amp; download copy</button>
        <button className="btn" onClick={()=>{setPlan(null);setNote('');}}>Cancel</button>
      </div>
    </>}
    <div role="status" style={{marginTop:10}}>{note}</div>
  </section>;
}
