import React,{useEffect,useState} from 'react';
import {Mail} from 'lucide-react';
import {api} from '../api/client';

export default function NotificationSettings({enabled,confirmation,clearConfirmation}){
  const [prefs,setPrefs]=useState(null);
  const [note,setNote]=useState('');
  const [busy,setBusy]=useState(false);
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    let active=true;
    api.get('/alerts/preferences').then(({data})=>{if(active)setPrefs(data);})
      .catch(()=>{if(active)setNote('Could not load notification preferences.');});
    return ()=>{active=false;};
  },[attempt]);

  async function change(action){
    setBusy(true);setNote('');
    try{
      if(action==='request'){
        await api.post('/alerts/email/request');
        setNote('Check your account inbox. The confirmation link expires in 30 minutes.');
      }else if(action==='confirm'){
        await api.post('/alerts/email/confirm',{token:confirmation});
        setPrefs({...prefs,emailAlerts:true});
        clearConfirmation();
        setNote('Email alerts enabled.');
      }else if(action==='test'){
        await api.post('/alerts/email/test');
        setNote('Test email sent. Check your inbox and spam folder.');
      }else if(action==='off'){
        await api.delete('/alerts/email');
        if(confirmation)clearConfirmation();
        setPrefs({...prefs,emailAlerts:false});
        setNote('Email alerts disabled.');
      }else if(action==='team'){
        setPrefs({...prefs,teamPush:!prefs.teamPush});
        const {data}=await api.put('/alerts/team-push',{enabled:!prefs.teamPush});
        setPrefs({...prefs,...data});
        setNote(data.teamPush?'Team alerts enabled for subscribed browsers.':'Team alerts disabled for all browsers.');
      }
    }catch(error){
      if(action==='team')setPrefs(prefs);
      setNote(error.response?.status===429?'Too many requests. Try again later.':
        error.response?.data?.error||'Could not change alerts. Check your connection and retry.');
    }finally{setBusy(false);}
  }
  const button=(action,label,primary=false)=><button className={primary?'btn btn-primary':'btn'}
    disabled={busy} onClick={()=>change(action)}>{label}</button>;
  return <section className="card card-pad" style={{marginBottom:20}}>
    <h2 style={{display:'flex',gap:10,alignItems:'center',fontSize:18,margin:0}}><Mail size={20}/>Email and team alerts</h2>
    <p>Get email for new SDK reports on projects you own, bugs assigned to you and resolutions by others on bugs you own or are assigned. Matching alerts are grouped for five minutes. Up to 20 alert emails per hour.</p>
    {prefs && <>
      <div style={{display:'flex',flexWrap:'wrap',gap:10,alignItems:'center'}}>
        <strong>Email · {prefs.emailAlerts?'On':'Off'}</strong>
        {confirmation?<>{button('confirm','Confirm email alerts',true)}<button disabled={busy} className="btn" onClick={clearConfirmation}>Dismiss</button></>:
          prefs.emailAlerts?<>{button('test','Send test email')}{button('off','Turn off email')}</>:
          prefs.configured?button('request','Enable email alerts',true):<span>Email delivery unavailable</span>}
      </div>
      <p><label><input type="checkbox" checked={prefs.teamPush} disabled={busy} onChange={()=>change('team')}/> Send assignment and resolution alerts to my subscribed browsers</label></p>
      <small>On your phone, open this page in a supported browser and enable browser alerts below. {enabled?'This device is subscribed.':'This device is not subscribed.'}</small>
    </>}
    <p role="status">{note}</p>
    {!prefs && note && <button className="btn" onClick={()=>{setNote('');retry(n=>n+1);}}>Retry</button>}
  </section>;
}
