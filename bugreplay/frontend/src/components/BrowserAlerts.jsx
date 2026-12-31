import React, {useEffect, useState} from 'react';
import NotificationSettings from './NotificationSettings';
import {Bell} from 'lucide-react';
import {api} from '../api/client';

const supported=window.isSecureContext && 'serviceWorker' in navigator &&
  'PushManager' in window && 'Notification' in window;
async function current(){
  const registration=await navigator.serviceWorker.getRegistration('/');
  return registration?.pushManager.getSubscription();
}
export async function disableAlerts(){
  if(!supported) return;
  const sub=await current();
  if(!sub) return;
  const unregister=api.post('/alerts/unsubscribe',{endpoint:sub.endpoint},{timeout:3000});
  const results=await Promise.allSettled([unregister,sub.unsubscribe()]);
  if(results.every(r=>r.status==='rejected')) throw Error('Unable to disconnect');
}

export default function BrowserAlerts({confirmation,clearConfirmation}){
  const [enabled,setEnabled]=useState(false);
  const [busy,setBusy]=useState(true);
  const [note,setNote]=useState('');
  useEffect(()=>{
    if(!supported)return;
    let alive=true;
    navigator.serviceWorker.getRegistration('/').then(r=>r?.update()).catch(()=>{});
    current().then(async sub=>{
      if(!sub)return;
      const result=await api.post('/alerts/status',{endpoint:sub.endpoint});
      if(alive)setEnabled(result.data.enabled);
    }).catch(()=>setNote('Could not check this browser. Refresh to retry.'))
      .finally(()=>{if(alive)setBusy(false);});
    return ()=>{alive=false;};
  },[]);
  async function change(action){
    setBusy(true);
    setNote('');
    try{
      if(action==='off'){
        await disableAlerts();
        setEnabled(false);
        setNote('Alerts are off on this browser.');
      }else if(action==='test'){
        const sub=await current();
        if(!sub){setEnabled(false);setNote('Enable alerts again on this browser.');return;}
        await api.post('/alerts/test',{endpoint:sub.endpoint});
        setNote('Test sent. Check your device notifications.');
      }else{
        if(await Notification.requestPermission()!=='granted'){
          setNote('Allow notifications in your browser’s site settings, then try again.');
          return;
        }
        const {data}=await api.get('/alerts/key');
        await navigator.serviceWorker.register('/alerts-sw.js');
        const registration=await navigator.serviceWorker.ready;
        const old=await current();
        if(old)await old.unsubscribe();
        const sub=await registration.pushManager.subscribe({
          userVisibleOnly:true,applicationServerKey:data.publicKey
        });
        try{await api.post('/alerts/subscribe',sub.toJSON());}
        catch(error){await sub.unsubscribe();throw error;}
        setEnabled(true);
        setNote('Alerts are on. Send a test to check delivery.');
      }
    }catch(err){
      setNote(err.response?.data?.error || 'Could not update alerts. Check site permissions and try again.');
    }finally{setBusy(false);}
  }
  return <>
    <NotificationSettings enabled={enabled} confirmation={confirmation} clearConfirmation={clearConfirmation}/>
    <section className="card card-pad" style={{marginBottom:20}}>
    <h2 style={{display:'flex',gap:10,alignItems:'center',fontSize:18,margin:0}}><Bell size={20}/>Browser alerts · this device</h2>
    <p style={{color:'var(--text-secondary)'}}>Get notified on this device when an SDK report arrives in any of your projects, even with the dashboard tab closed. Matching errors are grouped for five minutes.</p>
    {supported?<div style={{display:'flex',gap:10,flexWrap:'wrap'}}>
      <button className={enabled?'btn':'btn btn-primary'} disabled={busy} onClick={()=>change(enabled?'off':'on')}>
        {enabled?'Turn off alerts':'Enable alerts'}
      </button>
      {enabled&&<button className="btn" disabled={busy} onClick={()=>change('test')}>Send test</button>}
    </div>:<p>Open the HTTPS dashboard in a browser that supports Web Push.</p>}
    <div role="status" style={{marginTop:8}}>{note}</div>
  </section></>;
}
