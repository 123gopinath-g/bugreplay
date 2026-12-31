import React,{useEffect,useState} from 'react';
import {api} from '../api/client';
import {Users,RefreshCw} from 'lucide-react';

const message=e=>e.response?.data?.error||'Unable to update the team. Refresh and try again.';
const row={display:'flex',alignItems:'center',gap:10,flexWrap:'wrap'};
const panel={marginBottom:16,overflowWrap:'anywhere'};
const when=value=>new Date(value).toLocaleString();

export default function Team({user,initial,linkedBug,open,invite,clearInvite}){
  const [projects,setProjects]=useState([]);
  const [id,setId]=useState(initial);
  const [note,setNote]=useState('');
  const [busy,setBusy]=useState(false);
  const [reload,setReload]=useState(0);
  useEffect(()=>{
    let active=true;
    api.get('/team').then(({data})=>{
      if(!active)return;
      setProjects(data.projects);
      if(linkedBug && !data.projects.some(p=>p.id===initial)){
        setNote('Project unavailable. Sign in with the account that received this alert.');
        setId('');
      }else setId(old=>data.projects.some(p=>p.id===old)?old:data.projects[0]?.id||'');
    }).catch(()=>{if(active)setNote('Could not load projects. Try refreshing.');});
    return ()=>{active=false;};
  },[reload]);
  async function join(){
    setBusy(true);
    try{
      await api.post('/team/'+invite[1]+'/accept',{token:invite[2]});
      setId(invite[1]);clearInvite();setReload(n=>n+1);setNote('Invitation accepted.');
    }catch{setNote('Check that you signed in with the invited email. The link may also be expired or already used.');}
    finally{setBusy(false);}
  }
  return <>
    <h1 style={row}><Users/> Team</h1>
    {invite && <section className="card card-pad" style={panel}>
      <h2>Project invitation</h2>
      <p>Signed in as {user.email}. Accept only if you expected this invitation. Your name will be visible to the team.</p>
      <div style={row}><button disabled={busy} className="btn btn-primary" onClick={join}>Accept invitation</button>
      <button disabled={busy} className="btn" onClick={clearInvite}>Dismiss</button></div>
    </section>}
    <p role="status">{note}</p>
    <div style={{...row,marginBottom:16}}>
      <select aria-label="Team project" className="select" style={{width:'min(100%,360px)'}} value={id} onChange={e=>{setId(e.target.value);setNote('');}}>
        {!id && <option value="">Select a project</option>}
        {projects.map(p=><option value={p.id} key={p.id}>{p.name} · {p.role}</option>)}
      </select>
      {projects.length===0 && <span>Create a project or accept an email invitation to get started.</span>}
    </div>
    {projects.some(p=>p.id===id) && <Board linkedBug={initial===id?linkedBug:null} key={id} id={id} user={user} open={open}/>}
  </>;
}

function Board({id,user,open,linkedBug}){
  const base='/team/'+id;
  const [board,setBoard]=useState(null);
  const [email,setEmail]=useState('');
  const [busy,setBusy]=useState(false);
  const [note,setNote]=useState('');
  const [mine,setMine]=useState(false);
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    let active=true;
    let pending=false;
    async function read(){
      if(pending || document.hidden)return;
      pending=true;
      try{
        const {data}=await api.get(base);
        if(active)setBoard(data);
      }catch(e){
        if(active){
          if(e.response?.status===404)setBoard(null);
          setNote('Could not load the team. Check your connection and project access.');
        }
      }finally{pending=false;}
    }
    read();
    const timer=setInterval(read,15000);
    document.addEventListener('visibilitychange',read);
    return ()=>{
      active=false;clearInterval(timer);
      document.removeEventListener('visibilitychange',read);
    };
  },[base,refresh]);
  async function send(path,data,success){
    setBusy(true);setNote('');
    try{
      await api.post(base+path,data);
      setNote(success);
      return true;
    }catch(e){setNote(message(e));return false;}
    finally{setRefresh(n=>n+1);setBusy(false);}
  }
  const owner=board?.role==='owner';
  const bugs=board?.bugs.filter(b=>!mine||b.assignedTo===user.id)||[];
  const ready=!!board;
  useEffect(()=>{
    if(ready && linkedBug)document.getElementById('team-'+linkedBug)?.scrollIntoView({block:'center'});
  },[ready,linkedBug]);
  return <>
    <div style={{...row,marginBottom:16}}>
      <button className="btn" disabled={busy} onClick={()=>{setNote('');setRefresh(n=>n+1);}}><RefreshCw size={15}/> Refresh team</button>
      <span role="status">{note||'Updates every 15 seconds'}</span>
    </div>
    {board && <>
      <section className="card card-pad" style={panel}>
        <h2 style={{marginTop:0}}>People · {board.people.length}</h2>
        <p>Members can read bug titles, comment and change status. Owners manage access, assign bugs and verify fixes.</p>
        {owner && <form style={row} onSubmit={async e=>{
          e.preventDefault();
          if(await send('/invite',{email},'Invitation sent. Link expires in 48 hours.'))setEmail('');
        }}>
          <input type="email" aria-label="Teammate email" className="input" placeholder="developer@example.com" required maxLength={254}
            style={{maxWidth:340}} value={email} disabled={busy} onChange={e=>setEmail(e.target.value)}/>
          <button className="btn btn-primary" disabled={busy}>Invite by email</button>
        </form>}
        {board.people.map(p=><div key={p.id} style={{...row,marginTop:14}}>
          <strong>{p.name}{p.id===user.id?' (you)':''}</strong><span className="badge badge-neutral">{p.role}</span>{p.email}
          {owner && p.role==='member' && <button className="btn btn-sm" disabled={busy} onClick={()=>{
            if(window.confirm('Remove '+p.email+' and clear their assignments?'))send('/remove',{id:p.id},'Member removed.');
          }}>Remove</button>}
        </div>)}
        {board.invites.map(i=><div key={i.email} style={{...row,marginTop:14}}>
          {i.email} · Pending until {when(i.until)}
          <button className="btn btn-sm" disabled={busy} onClick={()=>send('/remove',{email:i.email},'Invitation revoked.')}>Revoke</button>
        </div>)}
      </section>
      <div style={row}><h2>Bug board · {bugs.length}</h2>
        <label><input type="checkbox" checked={mine} onChange={e=>setMine(e.target.checked)}/> Assigned to me</label>
      </div>
      {bugs.length===0 && <p>{mine?'No bugs assigned to you.':'No reports in this project yet.'}</p>}
      {linkedBug && !board.bugs.some(b=>b.id===linkedBug) && <p>This report is no longer available.</p>}
      {bugs.map(b=><Card linked={b.id===linkedBug} key={b.id} bug={b} owner={owner} people={board.people} open={open} busy={busy}
        save={(action,value)=>send('/bugs/'+b.id,{action,value},b.code+' updated.')}/>)}
    </>}
  </>;
}

function Card({bug:b,linked,owner,people,open,busy,save}){
  const [draft,setDraft]=useState('');
  const assigned=people.find(p=>p.id===b.assignedTo);
  return <article id={'team-'+b.id} className="card card-pad" style={linked?{...panel,borderColor:'var(--accent)'}:panel}>
    {linked && <p className="badge badge-neutral">From your alert</p>}
    <div style={row}><strong>{b.code} · {b.title}</strong><span className={'badge badge-'+b.severity}>{b.severity}</span>
      {owner && <button className="btn btn-sm" onClick={()=>open(b.id)}>Inspect report</button>}
    </div>
    <div style={{...row,margin:'16px 0'}}>
      {owner?<label style={{maxWidth:'100%'}}>Assigned to
        <select style={{maxWidth:'100%'}} className="select" disabled={busy} value={assigned?.id||''} onChange={e=>save('assign',e.target.value||null)}>
          <option value="">Unassigned</option>
          {people.map(p=><option key={p.id} value={p.id}>{p.name} · {p.email}</option>)}
        </select></label>:<strong>{assigned?'Assigned to '+assigned.name:'Unassigned'}</strong>}
      <label>Status
        <select className="select" disabled={busy||b.status==='verified'} value={b.status} onChange={e=>save('status',e.target.value)}>
          <option value="unresolved">Unresolved</option><option value="in_progress">In progress</option>
          <option value="resolved">Resolved</option>{b.status==='verified' && <option value="verified">Verified</option>}
        </select>
      </label>
    </div>
    {b.resolvedBy && <p>Resolved by {b.resolvedBy.name} · {when(b.closedAt)}</p>}
    <details><summary style={{cursor:'pointer'}}>Comments · {b.comments.length}</summary>
      {b.comments.map((c,i)=><div key={i} style={{margin:'14px 0',whiteSpace:'pre-wrap'}}>
        <strong>{c.author.name}</strong> · {when(c.at)}<br/>{c.text}
      </div>)}
      <form onSubmit={async e=>{e.preventDefault();if(await save('comment',draft))setDraft('');}}>
        <textarea className="textarea" aria-label="Team comment" placeholder="Leave a note for the team. Omit secrets and personal data."
          disabled={busy} maxLength={1000} value={draft} onChange={e=>setDraft(e.target.value)} style={{margin:'12px 0'}}/>
        <button className="btn btn-primary" disabled={busy||!draft.trim()}>Add comment</button>
      </form>
    </details>
  </article>;
}
