import React,{useRef,useState} from 'react';
import {scan,priorReport,maxSize} from '../utils/preflight';

const example = `function checkout() {
  const product = null;
  return product.price;
}
function total() { return 500 - discountAmount; }
function catalog(text) { return JSON.parse(text); }
function order() { return fetch('/orders'); }
function applyCoupon() {
  const coupon = 20;
  return coupon();
}`;
const corrected = `function checkout(product) {
  if (product == null) return;
  return product.price;
}
function total(discountAmount = 0) { return 500 - discountAmount; }
function catalog(text) {
  try { return JSON.parse(text); }
  catch { return []; }
}
async function order() {
  try {
    const response = await fetch('/orders');
    if (!response.ok) return null;
    return response;
  } catch { return null; }
}
function applyCoupon() {
  const coupon = 20;
  return coupon;
}`;

export default function Preflight({projectId,bugs,open}) {
  const [text,setText]=useState(''), [file,setFile]=useState('');
  const [error,setError]=useState(''), [results,setResults]=useState(null);
  const version=useRef(0), picker=useRef(null), editor=useRef(null);
  function change(value,name='') {
    version.current++;
    setText(value); setFile(name); setError(''); setResults(null);
  }
  function check(value,name) {
    change(value,name);
    try { setResults(scan(value,name)); }
    catch (e) { setError(e instanceof RangeError ? 'Too complex to check. Try a smaller section.' : e.message); }
  }
  async function read(event) {
    const selected=event.target.files[0];
    if (!selected) return;
    event.target.value='';
    const token=++version.current;
    setResults(null);
    if (!/\.(m?js|html?)$/i.test(selected.name) || selected.size>maxSize) {
      setError('Choose a JS, MJS or HTML file up to 128 KB. Your previous text is unchanged.');
      return;
    }
    try {
      const value=await selected.text();
      if (token===version.current) check(value,selected.name);
    } catch { if (token===version.current) setError('Could not read this file.'); }
  }
  function jump(line) {
    const el=editor.current;
    const lines=el.value.split(/\r\n?|\n|\u2028|\u2029/);
    const start=lines.slice(0,line-1).reduce((sum,s)=>sum+s.length+1,0);
    el.focus(); el.setSelectionRange(start,start+lines[line-1].length);
    el.scrollTop=Math.max(0,(line-3)*21);
  }
  const row={display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'};
  return <section className="panel" data-br-private="" style={{display:'grid',gap:12,gridTemplateColumns:'minmax(0,1fr)',overflowWrap:'anywhere'}}>
    <h2>Preflight · Check before deploying</h2>
    <div>Paste JavaScript or open a JS, MJS or HTML file up to 128 KB. Only inline scripts are checked in HTML.
      Your code stays in this tab and is never run. Closing the panel clears it.</div>
    <div style={row}>
      <input hidden type="file" accept=".js,.mjs,.html,.htm" ref={picker} onChange={read}/>
      <button className="btn" onClick={()=>picker.current.click()}>Open file</button>
      {!file && (!text || text===example || text===corrected) && <>
        <button className="btn" onClick={()=>check(example,'')}>Try example</button>
        <button className="btn" onClick={()=>check(corrected,'')}>Try corrected example</button>
      </>}
      {text&&<button className="btn" onClick={()=>change('')}>Clear</button>}
    </div>
    <details>
      <summary style={{cursor:'pointer'}}>Check pull requests automatically on GitHub</summary>
      <p>Download and review this workflow once per repository. Add it as <code>.github/workflows/bugreplay-preflight.yml</code> on the default branch with GitHub Actions enabled.</p>
      <a className="btn" href="/bugreplay-preflight.yml" download="bugreplay-preflight.yml">Download GitHub workflow</a>
      <p>Open or update a pull request, then look under Checks → BugReplay Preflight. Warnings include suggestions and allow merging. The workflow checks up to 100 changed JS, MJS or inline HTML files. Findings can include older code.</p>
      <p>Runs on GitHub and uses Actions minutes. No BugReplay token required. Project history stays in the dashboard. Replace the workflow to update its rules.</p>
    </details>
    <textarea aria-label="JavaScript or HTML source" className="input" ref={editor} spellCheck={false}
      autoComplete="off" autoCorrect="off" autoCapitalize="off" wrap="off" placeholder="Paste code here"
      style={{width:'100%',minHeight:170,resize:'vertical',font:'13px/21px monospace'}}
      value={text} onChange={e=>change(e.target.value,file)}/>
    <div style={row}>
      <button className="btn btn-primary" disabled={!text.trim()} onClick={()=>check(text,file)}>Check code</button>
      <span>{file ? file+' · Comparing with loaded resolved and verified reports' : 'Open a named file to check for possible repeat bugs.'}</span>
    </div>
    {error&&<div role="alert">{error}</div>}
    {results&&<>
      <strong role="status">{results.length ? results.length+' to review'+(results.length>50?' · Showing the first 50':'') : 'No matching issues found'}</strong>
      <div>Checks syntax, some missing values and declarations, calls on literals, JSON parsing and direct fetch calls. Other scripts or callers may handle these cases. Run your tests before deploying.</div>
      {results.slice(0,50).map((item,i)=>{
        const prior=priorReport(item,file,bugs,projectId);
        return <article key={i} style={{borderTop:'1px solid var(--border)',paddingTop:12}}>
          <div style={row}>
            <button className="btn" onClick={()=>jump(item.line)}>Line {item.line}</button>
            <strong>{item.title}</strong>
            <small>{['syntax','missing','call'].includes(item.rule)?'Likely error':'Review hint'}{item.fn?' · '+item.fn+'()':''}</small>
          </div>
          <p>{item.tip}</p>
          {prior&&<button className="btn" onClick={()=>open(prior.id)}>Possible repeat · Inspect {prior.code}</button>}
        </article>;
      })}
    </>}
  </section>;
}
