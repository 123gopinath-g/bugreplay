import React,{useState} from 'react';
import {Check,Copy} from 'lucide-react';
import {api} from '../api/client';
import {siteOrigin,siteSnippet} from '../utils/siteSetup';

export default function SiteSetup({project,base,onOrigin}){
  const [site,setSite]=useState(project.sdkOrigin||'');
  const [saved,setSaved]=useState(project.sdkOrigin||'');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [copied,setCopied]=useState(false);
  const snippet=siteSnippet(base,project);
  const path='/projects/'+encodeURIComponent(project.id)+'/sdk-origin';
  async function save(remove){
    let origin='';
    if(!remove){
      try{origin=siteOrigin(site);}
      catch{return setMessage('Enter a complete HTTPS address or a local address such as http://localhost:5173.');}
    }
    if(saved && origin!==saved && !window.confirm('Stop accepting this project’s website snippet from '+saved+'?'))return;
    setBusy(true);
    try{
      await api.put(path,{origin});
      onOrigin(project.id,origin);
      setSaved(origin);setSite(origin);setCopied(false);
      setMessage(origin?'Site saved. Only the origin is stored.':'Website disconnected.');
    }catch{setMessage('Could not save the site. Check your connection and try again.');}
    finally{setBusy(false);}
  }
  async function copy(){
    try{
      await navigator.clipboard.writeText(snippet);
      setCopied(true);setMessage('Snippet copied. Paste it into your website and reload it.');
    }catch{setMessage('Select and copy the snippet manually.');}
  }
  return <section className="card card-pad" style={{marginBottom:16,overflowWrap:'anywhere'}}>
    <h2 style={{marginTop:0}}>Connect a website · {project.name}</h2>
    <form onSubmit={e=>{e.preventDefault();save(false);}}>
      <label className="field-label" htmlFor="sdk-site">1. Website address</label>
      <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
        <input className="input" id="sdk-site" style={{flex:'1 1 235px'}} required type="url" disabled={busy}
          value={site} onChange={e=>{setSite(e.target.value);setMessage('');}} placeholder="https://example.com"/>
        <button className="btn btn-primary" disabled={busy}>Save website</button>
        {saved&&<button className="btn" type="button" disabled={busy} onClick={()=>save(true)}>Disconnect website</button>}
      </div>
    </form>
    <p>Use one site per project. Include the port for localhost. Paths and query strings are discarded.</p>
    <div role="status" aria-live="polite">{busy?'Saving website settings…':message}</div>
    {saved&&site===saved&&<>
      <h3>2. Add the snippet</h3>
      <p>This uses the project’s public reporting key. Keep private credentials out of your website.</p>
      <p>Paste once inside <code>&lt;head&gt;</code>, before your app scripts. For React with Vite, use the root <code>index.html</code>. Save and reload or deploy your changes.</p>
      <button className="btn btn-primary" onClick={copy}>{copied?<Check size={15}/>:<Copy size={15}/>}{copied?'Copied':'Copy snippet'}</button>
      <pre className="code-block">{snippet}</pre>
      <h3>3. Check the connection</h3>
      <p>Open your site and confirm the check in the new tab. A successful check validates the SDK, origin and project key. It uses no report quota and does not enable capture.</p>
      <a className="btn" href={saved+'/#bugreplay-check'} target="_blank" rel="noopener noreferrer">Check connection ↗</a>
      <details style={{marginTop:12}}><summary>No prompt?</summary>
        <p>Check the snippet is on the homepage, the deployed site matches {saved} exactly and your security policy allows scripts and connections to {base.origin}. If your router uses the URL fragment, run <code>await window.BugReplay.checkConnection()</code> in the browser console on the page where you installed the SDK. A successful check returns true.</p>
      </details>
      <h3>4. Connect visitor consent</h3>
      <p>Capture starts off. In your consent handler, call <code>window.BugReplay?.setConsent(true)</code> after opt-in and <code>window.BugReplay?.setConsent(false)</code> on withdrawal. Restore the visitor’s current choice on each load.</p>
    </>}
  </section>;
}
