import React,{useEffect,useState} from 'react';
import {api} from '../api/client';

export default function QuickFix({id,onActive,json,numeric,missing,http}){
  const [state,set]=useState(null);
  useEffect(()=>{
    let active=true;
    const check=()=>api.get('/autofix/report/'+id).then(({data})=>{if(active)set(data);}).catch(()=>{});
    check();
    window.addEventListener('focus',check);
    return ()=>{active=false;window.removeEventListener('focus',check);};
  },[id]);
  useEffect(()=>{
    onActive(!!state && !['off','review','expired'].includes(state.status));
    if(state?.status!=='working')return;
    const timer=setInterval(()=>api.get('/autofix/report/'+id).then(({data})=>{
      if(data.status!=='ready')set(data);
    }).catch(()=>{}),4000);
    return ()=>clearInterval(timer);
  },[state?.status,id,onActive]);
  async function answer(decision){
    set({status:'working'});
    try{
      const result=await api.post('/autofix/report/'+id,{decision,revision:state.revision},{timeout:90000});
      set(result.data);
    }catch{set({status:'review'});}
  }
  if(!state||state.status==='off')return null;
  const labels={working:'Checking the source and opening a pull request…',review:'Check GitHub before trying a manual fix. AutoFix could not confirm a pull request.',
    declined:'AutoFix declined. The report stays open.',expired:'Connection changed. Refresh the report.'};
  return <div style={{marginBottom:16,overflowWrap:'anywhere'}} role="status">
    {state.status==='ready'?<>
      <p>Open a pull request in <strong>{state.repo}</strong> to {http?'check the HTTP response before parsing JSON':missing?'check for a parameter typo and propose a correction':numeric?'return the number directly':json?'handle malformed JSON':'guard this property read'}? {missing?'Review the intended parameter.':numeric?'Confirm the caller expects a number.':'The fix shows an alert and returns early.'} Review it before merging.</p>
      <button className="btn btn-primary" onClick={()=>answer('yes')}>Yes, open PR</button>{' '}
      <button className="btn" onClick={()=>answer('no')}>No</button>
    </>:state.url?<a className="btn btn-primary" target="_blank" rel="noreferrer" href={state.url}>
      {state.status==='opened'?'Review pull request':'Finish pull request on GitHub'}</a>:labels[state.status]}
  </div>;
}
