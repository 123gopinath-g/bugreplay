import React,{useState} from 'react';
import {Sparkles} from 'lucide-react';
import {api} from '../api/client';
import {money} from './Impact';
import {topics,classify,answer} from '../utils/intelligence';

const row={display:'flex',flexWrap:'wrap',alignItems:'center',gap:8};

export function Answer({result,open}) {
  return <div aria-live="polite" style={{overflowWrap:'anywhere'}}>
    <p>{result.text}</p>
    <div style={{maxHeight:300,overflowY:'auto'}}>
      {result.rows?.map(r=><div key={r.id||r.label} style={{...row,borderTop:'1px solid var(--border)',padding:'10px 0'}}>
        <div style={{flex:'1 1 200px',minWidth:0}}>
          <strong>{r.label}</strong>
          <div style={{marginTop:4,color:'var(--text-secondary)'}}>
            {r.currency && <b>{money(r.amount,r.currency)} {r.currency} · </b>}{r.detail}
          </div>
        </div>
        {r.id && <button type="button" className="btn" onClick={()=>open(r.id)}>Inspect {r.code}</button>}
      </div>)}
    </div>
  </div>;
}

export default function Intelligence({projectId,clusters=[],bugs,open,go}) {
  const [practice,setPractice]=useState(()=>clusters.some(c=>c.practice)&&!clusters.some(c=>!c.practice));
  const [question,setQuestion]=useState('');
  const [gemini,setGemini]=useState(false);
  const [busy,setBusy]=useState(false);
  const [topic,setTopic]=useState('priority');
  const [engine,setEngine]=useState('Project reports');
  function choose(id) {
    setQuestion('');
    setEngine('Project reports');
    setTopic(id);
  }
  async function ask(e) {
    e.preventDefault();
    if (busy || !question.trim()) return;
    let intent=null;
    if (gemini) {
      setBusy(true);
      try {
        const {data}=await api.post('/bugs/intelligence',{projectId,question:question.trim()});
        intent=data.intent;
      } catch { intent=null; }
      finally {setBusy(false);}
    }
    setTopic(intent||classify(question));
    setEngine(intent?'Question interpreted by Gemini':gemini?'Gemini unavailable · Local matching':'Local matching');
  }
  const result=answer({projectId,clusters,bugs,topic,practice});
  return <section className="panel" style={{display:'grid',gap:14,gridTemplateColumns:'minmax(0,1fr)'}}>
    <div style={{...row,justifyContent:'space-between'}}>
      <h2><Sparkles size={17}/> AI Bug Intelligence</h2>
      <select aria-label="Report scope" value={practice?'practice':'live'} onChange={e=>setPractice(e.target.value==='practice')}>
        <option value="live">Live reports</option><option value="practice">Practice reports</option>
      </select>
    </div>
    <div style={row}>{topics.map(([id,label])=><button type="button" disabled={busy} key={id}
      className={'btn'+(topic===id?' btn-primary':'')} style={{whiteSpace:'normal',height:'auto'}}
      aria-pressed={topic===id} onClick={()=>choose(id)}>{label}</button>)}</div>
    <form onSubmit={ask} data-br-private="">
      <div style={row}>
        <input className="input" style={{flex:'1 1 220px',minWidth:0}} aria-label="Ask about your project"
          placeholder="Ask about one of these five topics" value={question} disabled={busy}
          maxLength={240} autoComplete="off" onChange={e=>setQuestion(e.target.value)}/>
        <button className="btn btn-primary" disabled={busy||!question.trim()}>{busy?'Checking…':'Ask'}</button>
      </div>
      <label style={{...row,marginTop:10}}><input type="checkbox" checked={gemini} disabled={busy}
        onChange={e=>setGemini(e.target.checked)}/>Use Gemini to interpret my typed question</label>
      <small>Optional. Only the question goes to Gemini when you click Ask. Leave out secrets and personal data.</small>
    </form>
    <div>
      <strong>{topics.find(([id])=>id===topic)?.[1]||'Question outside supported topics'}</strong>
      <div style={{marginTop:4,color:'var(--text-secondary)'}}>{practice?'Practice':'Live'} · {engine} · Calculated from this project</div>
      {busy?<p role="status">Interpreting question…</p>:<Answer result={result} open={open}/>}
      {!busy && topic==='revenue' && <button className="btn" onClick={()=>go('clusters')}>Manage estimates</button>}
    </div>
  </section>;
}
