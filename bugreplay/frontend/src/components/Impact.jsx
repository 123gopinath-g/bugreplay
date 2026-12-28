import React,{useState} from 'react';

export function money(amount,currency){
  return new Intl.NumberFormat(currency==='INR'?'en-IN':'en-US',{
    style:'currency',currency,minimumFractionDigits:0,maximumFractionDigits:2
  }).format(amount/100);
}

export function ImpactSummary({clusters=[],go}){
  const tracked=clusters.filter(c=>c.impact?.rule);
  if(!tracked.length)return null;
  return <section className="panel" style={{marginBottom:16,padding:18,overflowWrap:'anywhere'}}>
    <div className="bar" style={{flexWrap:'wrap',gap:8}}>
      <h2>Estimated revenue at risk · 24h</h2>
      <button className="btn" onClick={()=>go('clusters')}>Manage estimates</button>
    </div>
    {tracked.map(c=><div key={c.fingerprint} style={{display:'flex',gap:12,flexWrap:'wrap',justifyContent:'space-between',padding:'12px 0',borderBottom:'1px solid var(--border)'}}>
      <span>{c.practice?'Practice · ':''}{c.impact.rule.step && c.impact.rule.step!=='Other'?c.impact.rule.step:c.title} · {c.affectedPages[0]} · {c.sampleBugCode}</span>
      <strong>{c.impact.amount===null?'No tracked sessions':money(c.impact.amount,c.impact.rule.currency)+' · '+c.impact.sessions+' page session'+(c.impact.sessions===1?'':'s')}</strong>
    </div>)}
    <p style={{marginBottom:0}}>These estimates assume the error blocks conversion. Actual losses are unknown. Groups can overlap, so avoid adding them together.</p>
  </section>;
}

export function Impact({cluster,save}){
  const {rule,sessions,amount}=cluster.impact;
  const [editing,edit]=useState(false);
  const [busy,setBusy]=useState(false);
  const [note,setNote]=useState('');
  const [step,setStep]=useState(rule?.step||'Other');
  const [currency,setCurrency]=useState(rule?.currency||'INR');
  const [unit,setUnit]=useState(rule?String(rule.unitMinor/100):'');
  const [rate,setRate]=useState(rule?String(rule.rateBps/100):'');
  const [alerts,setAlerts]=useState(rule?.alerts||false);
  const unitMinor=Math.round(Number(unit)*100),rateBps=Math.round(Number(rate)*100);
  const valid=unit!==''&&rate!==''&&unitMinor>0&&unitMinor<=1e10&&rateBps>=0&&rateBps<=10000;
  async function apply(value){
    setBusy(true);setNote('');
    try{
      await save(cluster.sampleBugId,value);
      edit(false);
      setNote(value?'Estimate saved.':'Estimate removed.');
    }catch{setNote('Could not confirm the change. Refresh and check this group.');}
    finally{setBusy(false);}
  }
  function reset(){
    setUnit(rule?String(rule.unitMinor/100):'');setRate(rule?String(rule.rateBps/100):'');
    setStep(rule?.step||'Other');setCurrency(rule?.currency||'INR');setAlerts(rule?.alerts||false);setNote('');
  }
  return <div style={{marginTop:14}}>
    {rule&&<div style={{borderLeft:'3px solid var(--accent)',paddingLeft:12,marginBottom:10}}>
      <strong>{cluster.practice?'Practice · ':''}{rule.step && rule.step!=='Other'?rule.step+' · ':''}Estimated revenue at risk · 24h</strong>
      <div style={{fontSize:22,fontWeight:700}}>{amount===null?'No tracked sessions':money(amount,rule.currency)}</div>
      <div>{sessions} tracked page {sessions===1?'session':'sessions'} × {money(rule.unitMinor,rule.currency)} × {rule.rateBps/100}% conversion</div>
      {cluster.unknown24h>0&&<div>Excluded {cluster.unknown24h} reports without session data.</div>}
      <small>Assumes each conversion was blocked. Actual losses are unknown.</small>
    </div>}
    {!editing?<button className="btn btn-sm" onClick={()=>{reset();edit(true);}}>{rule?'Edit estimate':'Estimate impact'}</button>:
    <form style={{padding:16,border:'1px solid var(--border)',borderRadius:14}} onSubmit={e=>{e.preventDefault();if(valid)apply({step,currency,unitMinor,rateBps,alerts});}}>
      <strong>{cluster.practice?'Practice · ':''}Business impact · last 24 hours</strong>
      <p>Use your normal conversion rate for this step. Each tracked page session counts once for this group, even after multiple errors. Reloads can start new sessions.</p>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,150px),1fr))',gap:12}}>
        <label>Business step<select className="input" value={step} onChange={e=>setStep(e.target.value)}>
          {['Checkout','Payment','Subscription','Other'].map(name=><option key={name}>{name}</option>)}
        </select></label>
        <label>Currency<select className="input" value={currency} onChange={e=>setCurrency(e.target.value)}>
          {['INR','USD','EUR','GBP'].map(c=><option key={c}>{c}</option>)}
        </select></label>
        <label>Average order value<input type="number" className="input" required min="0.01" max="100000000" step="0.01" placeholder="e.g. 1000" value={unit} onChange={e=>setUnit(e.target.value)}/></label>
        <label>Conversion rate (%)<input className="input" required type="number" min="0" max="100" step="0.01" placeholder="e.g. 25" value={rate} onChange={e=>setRate(e.target.value)}/></label>
      </div>
      <p role="status">{!sessions?'No tracked page sessions in the last 24 hours. Save settings for future reports.':valid?
        sessions+' × '+money(unitMinor,currency)+' × '+rateBps/100+'% = '+money(Number((BigInt(sessions)*BigInt(unitMinor)*BigInt(rateBps)+5000n)/10000n),currency)+' estimated at risk':
        'Enter both values to preview the estimate.'}</p>
      <label><input type="checkbox" checked={alerts} onChange={e=>setAlerts(e.target.checked)}/> Show the step and estimate in future browser alerts for this group. It may appear on the lock screen.</label>
      <div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:12}}>
        <button className="btn btn-primary" disabled={busy||!valid}>Save estimate</button>
        <button type="button" className="btn" disabled={busy} onClick={()=>edit(false)}>Cancel</button>
        {rule&&<button type="button" className="btn" disabled={busy} onClick={()=>apply(null)}>Remove estimate</button>}
      </div>
    </form>}
    {note&&<p role="status">{note}</p>}
  </div>;
}
