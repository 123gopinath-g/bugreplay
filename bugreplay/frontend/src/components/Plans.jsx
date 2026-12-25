import React,{useState,useEffect} from 'react';
import {api} from '../api/client';
import {Check,RefreshCw} from 'lucide-react';
export default function Plans(){
 const [busy,setBusy]=useState(false);
 async function action(path){
   if(path==='cancel'&&!window.confirm('Stop renewal at the end of this billing cycle?'))return;
   setBusy(true);
   try{
    const result=await api.post('/billing/'+path,{tier:chosen});
    if(result.data.url)window.location.assign(result.data.url);
    else await load();
   }catch(e){warn(e.response?.data?.error||'Unable to confirm billing. Refresh before retrying.');}
   finally{setBusy(false);}
 }
 const [data,setData]=useState(null),[chosen,pick]=useState(''),[error,warn]=useState('');
 async function load(plan){
   try{
    const {data:info}=plan?await api.post('/auth/subscription/preview',{plan}):await api.get('/auth/subscription');
    setData(info);pick(info.plan.id);warn('');
   }catch{warn('Could not load plan. Try again.');}
 }
 useEffect(()=>{load();},[]);
 if(!data)return <p>{error||'Loading usage…'}</p>;
 const current=data.plan,selected=data.plans.find(p=>p.id===chosen)||current;
 return <section className="membership">
   <div className="between"><h2>Monthly usage</h2><button aria-label="Refresh usage" onClick={()=>load()}><RefreshCw size={17}/></button></div>
   <div className="usage"><b>{data.used.toLocaleString()}</b> / {current.limit.toLocaleString()} reports</div>
   <progress max={current.limit} value={data.used}/>
   <p>{data.remaining.toLocaleString()} remaining · Resets {data.reset.slice(0,10)} UTC</p>
   {!data.remaining&&<p role="alert">New reports paused until reset or upgrade.</p>}
   <div className="tiers">{data.plans.map(p=><button key={p.id} aria-pressed={p.id===chosen} onClick={()=>pick(p.id)}>{p.name}</button>)}</div>
   <div className="benefits">
    <div><Check/> {selected.limit.toLocaleString()} reports per month</div>
    <div><Check/> All projects combined</div>
    <div><Check/> Session replay and diagnostics</div>
   </div>
   {data.checkout&&data.billing?.pending ? <>
     <p>{data.billing.tier} · {data.billing.stopping?'Renewal cancelled':data.billing.status}</p>
     {data.billing.url&&<a href={data.billing.url} className="btn">Continue checkout</a>}
     <button className="btn" disabled={busy} onClick={()=>action('sync')}>Check payment</button>
     {data.billing.status==='active'&&!data.billing.stopping&&<button className="btn" disabled={busy} onClick={()=>action('cancel')}>Stop renewal</button>}
   </> : <button className="btn btn-primary planBtn" disabled={busy||chosen===current.id||(!data.preview&&(!data.checkout||chosen==='free'))} onClick={()=>data.preview?load(selected.id):action('checkout')}>
    {chosen===current.id?'Current plan':data.preview?'Preview '+selected.name:data.checkout?'Subscribe':'Checkout unavailable'} · ₹{selected.price}/month
   </button>}
   <p>{error||(data.preview?'Preview only. No payments are collected.':data.checkout?'Razorpay · Up to 12 monthly payments. Stop renewal in Settings.':'Billing is offline.')}</p>
 </section>
}
