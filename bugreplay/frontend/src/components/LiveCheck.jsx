import React,{useState,useRef,useEffect} from 'react';
import {bugApi} from '../api/client';
import {targetCheck,runCheck,latestReturn} from '../utils/liveCheck';

export default function LiveCheck({bug,origin,reports,open,onUpdated}){
  const target=targetCheck(bug,origin,window.location.origin);
  const controller=useRef(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>()=>controller.current?.abort(),[]);
  const later=latestReturn(bug,reports);
  const last=bug.liveCheck;
  const practice=target?.practice;
  async function check(){
    if(busy)return;
    const current=new AbortController();
    controller.current=current;
    setBusy(true);setError('');
    try{
      const outcome=await runCheck(target,current.signal);
      if(current.signal.aborted)return;
      const result=await bugApi.updateBug(bug.id,{liveCheck:{outcome,origin:practice?'practice':target.origin}});
      if(!current.signal.aborted)onUpdated(result.bug);
    }catch{setError('Unable to save this check. Refresh the report and retry.');}
    finally{if(!current.signal.aborted)setBusy(false);}
  }
  return <section className="card card-pad" style={{overflowWrap:'anywhere'}}>
    <h2 style={{fontSize:16,marginTop:0}}>Automatic fix verification</h2>
    {later && <p><strong>Matching error reported again</strong> <button className="btn" onClick={()=>open(later.id)}>Inspect {later.code}</button></p>}
    <div role="status">
      {last?.outcome && <p><strong>Last check · {last.outcome}</strong><br/>{last.origin} · {new Date(last.checkedAt).toLocaleString()}</p>}
      {last?.outcome==='inconclusive' && <p>No conclusive result. Check the registered test and whether the page allows this dashboard to embed it.</p>}
      {error && <p>{error}</p>}
    </div>
    {target ? <>
      {practice ? <p>Practice · Run the deployed checkout with a missing product. The demo deliberately throws until guarded. No purchase or report is created.</p> :
        <><p>Run the registered test on {origin}. Only a boolean assertion can pass. A thrown error or false result fails the check.</p>
        <details><summary>Set up this test</summary>
          <p>Deploy /bugreplay-check.html on your site. Load your app’s read-only test first and replace runMyTest with its function name. Return true only when the expected behavior is confirmed. Allow this dashboard to frame that test page.</p>
          <pre className="code-block">{`<script src="${window.location.origin}/sdk/bugreplay.js"></script>
<script>
BugReplay.registerFixCheck("${window.location.origin}", "${target.key}", () => runMyTest());
</script>`}</pre>
          <p>Use synthetic data. Never submit orders or change live records. The dashboard receives only the check ID and outcome.</p>
        </details></>}
      <button className="btn btn-primary" disabled={busy} onClick={check}>{busy?'Checking…':'Run live check'}</button>
    </> : <p>{['/check.html','/accuracy.html','/notification-practice'].includes(bug.page)?'Use the checkout test under SDK & Extension to try a live check.':'Connect your website under SDK & Extension to register a check.'}</p>}
    <p>Review the result before marking the fix verified. A quiet period alone cannot confirm a fix.</p>
  </section>;
}
