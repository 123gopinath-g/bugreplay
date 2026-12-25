import React,{useState} from 'react';
import {api} from '../api/client';

export default function Recovery({token,back}){
  const [value,setValue]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [done,setDone]=useState(false);
  async function submit(e){
    e.preventDefault();
    setBusy(true);
    try {
      if(token){
        await api.post('/auth/reset-password',{token,password:value});
        localStorage.removeItem('bugreplay_token');
        setMessage('Password changed. Sign in with your new password.');
      } else {
        const {data}=await api.post('/auth/forgot-password',{email:value});
        setMessage(data.local?'If this account exists, check your local backend terminal for a link. No email was sent.':data.message);
      }
      setDone(true);
      setValue('');
    } catch(err){setMessage(err.response?.data?.error || 'Please try again.');}
    finally {setBusy(false);}
  }
  return <div className="auth-page" style={{display:'grid',gridTemplateColumns:'1fr',placeItems:'center'}}>
    <div className="auth-card">
      <h2>{token?'Choose a new password':'Forgot password?'}</h2>
      {!done && <form onSubmit={submit}>
        <label>{token?'New password (10–128 characters)':'Account email'}
          <input className="input" value={value} onChange={e=>setValue(e.target.value)} required
            type={token?'password':'email'} minLength={token?10:1} maxLength={token?128:254}
            autoComplete={token?'new-password':'email'}/>
        </label>
        <p>Reset links expire after 15 minutes and work once.</p>
        <button className="btn btn-primary" disabled={busy}>{token?'Save password':'Send reset link'}</button>
      </form>}
      <p role="status">{message}</p>
      <button className="btn btn-ghost" onClick={back}>Back to sign in</button>
    </div>
  </div>;
}
