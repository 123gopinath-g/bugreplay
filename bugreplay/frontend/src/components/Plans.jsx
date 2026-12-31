import React,{useState,useEffect} from 'react';
import {api} from '../api/client';
import {Check,RefreshCw} from 'lucide-react';

const money=value=>value.toLocaleString('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:0});
const date=value=>new Date(value).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'});

export default function Plans(){
 const [busy,setBusy]=useState(false);
 const [data,setData]=useState(null),[chosen,pick]=useState(''),[error,warn]=useState('');
 async function load(plan){
   try{
    const {data:info}=plan?await api.post('/auth/subscription/preview',{plan}):await api.get('/auth/subscription');
    setData(info);pick(info.plan.id);warn('');
   }catch{warn('Could not load plan. Try again.');}
 }
 useEffect(()=>{
   const refresh=()=>load();
   refresh();
   window.addEventListener('pageshow',refresh);
   return ()=>window.removeEventListener('pageshow',refresh);
 },[]);
 if(!data)return <p>{error||'Loading usage…'} {error&&<button className="btn" onClick={()=>load()}>Retry</button>}</p>;
 const current=data.plan,selected=data.plans.find(p=>p.id===chosen)||current;
 const bill=data.billing;
 async function action(path){
   if(path==='cancel'&&!window.confirm('Stop renewal at the end of this billing cycle?'))return;
   if(path==='checkout'&&!window.confirm((data.test?'Test checkout. No real charge. ':'')+
     selected.name+' · '+money(selected.price)+' per month for up to 12 payments. Continue to Razorpay?'))return;
   setBusy(true);
   try{
    const result=await api.post('/billing/'+path,{tier:chosen});
    if(result.data.url)window.location.assign(result.data.url);
    else await load();
   }catch(e){warn(e.response?.data?.error||'Unable to confirm billing. Refresh before retrying.');}
   finally{setBusy(false);}
 }
 return <section className="membership" style={{minWidth:0,overflowWrap:'anywhere'}}>
   <div className="between"><h2>Monthly usage</h2><button disabled={busy} aria-label="Refresh usage" onClick={()=>load()}><RefreshCw size={17}/></button></div>
   {data.test&&<p role="status"><strong>Razorpay test mode</strong> · No real money will be collected.</p>}
   <div className="usage"><b>{data.used.toLocaleString()}</b> / {current.limit.toLocaleString()} reports</div>
   <progress aria-label="Monthly reports used" max={current.limit} value={data.used}/>
   <p>{current.name} · {data.remaining.toLocaleString()} remaining · Resets {data.reset.slice(0,10)} UTC</p>
   {!data.remaining&&<p role="alert">New reports paused until reset or upgrade.</p>}
   <div className="tiers" style={{flexWrap:'wrap',borderRadius:16}}>{data.plans.map(p=><button style={{minWidth:104}} disabled={busy} key={p.id} aria-pressed={p.id===chosen} onClick={()=>pick(p.id)}>{p.name}<br/>{money(p.price)}/mo</button>)}</div>
   <div className="benefits">
    <div><Check/> {selected.limit.toLocaleString()} reports per month</div>
    <div><Check/> All projects combined</div>
    <div><Check/> Session replay and diagnostics</div>
   </div>
   {data.checkout&&bill?.pending ? <>
     <p><strong>{data.plans.find(p=>p.id===bill.tier)?.name}</strong> · {bill.stopping?'Renewal stopped':bill.status==='created'?'Awaiting payment':bill.status}</p>
     {bill.until&&<p>Paid through {date(bill.until)}</p>}
     <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
       {bill.url&&<a href={bill.url} className="btn btn-primary">Continue checkout</a>}
       <button className="btn" disabled={busy} onClick={()=>action('sync')}>Check payment</button>
       {bill.status==='active'&&!bill.stopping&&<button className="btn" disabled={busy} onClick={()=>action('cancel')}>Stop renewal</button>}
     </div>
   </> : <button className="btn btn-primary planBtn" disabled={busy||chosen===current.id||(!data.preview&&(!data.checkout||chosen==='free'))} onClick={()=>data.preview?load(selected.id):action('checkout')}>
    {chosen===current.id?'Current plan':data.preview?'Preview '+selected.name:data.checkout?data.test?'Test checkout':'Subscribe':'Checkout unavailable'} · {money(selected.price)}/month
   </button>}
   {error&&<p role="alert">{error}</p>}
   <p>{data.preview?'Preview only. No payments are collected.':data.checkout?'Razorpay · Up to 12 monthly payments. Stop renewal in Settings.':'Checkout is unavailable for this account.'}</p>
   <details style={{marginTop:18}}>
     <summary style={{cursor:'pointer'}}>{data.test?'Test payment history':'Payment history'}</summary>
     {!data.charges?.length?<p>No subscription charges recorded yet.</p>:<>
       <p>Latest confirmed charges · Refunds are excluded.</p>
       {data.charges.map(c=><div key={c.id} style={{padding:'10px 0',borderBottom:'1px solid var(--border)'}}>
         <div className="between"><strong>{data.plans.find(p=>p.id===c.tier)?.name}</strong><strong>{money(c.amount/100)}</strong></div>
         <p>{date(c.at)} · {c.id}</p>
       </div>)}
     </>}
   </details>
 </section>;
}
