// Browser SDK. Initialise once per page and project.
(function (w) {
  if (w.BugReplay) return;
  let pageSession;
  let config, active = false, generation = 0, started = 0;
  const send = w.fetch.bind(w);
  const interactions = [];
  function setConsent(granted) {
    generation++;
    interactions.length = 0;
    started = Date.now();
    active = !!config && granted === true;
    // Ephemeral, per consent period. No cookies or persistent visitor IDs.
    pageSession = undefined;
    if(active)try{pageSession=w.crypto?.randomUUID?.();}catch{}
  }
  const id = v => typeof v==='string' && /^[a-zA-Z_$][\w$]{0,47}$/.test(v) &&
    !/password|secret|token|authorization|cookie|api_?key|^br_live_|^AIza|\d{7}/i.test(v) ? v : '';
  function fileName(url){
    try {
      const u=new URL(url);
      if(u.origin!==w.location.origin) return '';
      const base=u.pathname.split('/').pop();
      return /^[a-zA-Z0-9_.-]{1,85}\.(?:html?|m?js|jsx|tsx?|vue)$/i.test(base) &&
        !/token|secret|password|br_live_|\d{7}/i.test(base) ? base : '';
    } catch {return '';}
  }
  function environment(){
    const ua=w.navigator?.userAgent||'';
    const browser=/Edg\//.test(ua)?'Edge':/Firefox|FxiOS/.test(ua)?'Firefox':/Chrome|CriOS/.test(ua)?'Chrome':/Safari/.test(ua)?'Safari':'Unknown';
    const os=/Android/.test(ua)?'Android':/iPhone|iPad/.test(ua)?'iOS':/Windows/.test(ua)?'Windows':/Macintosh/.test(ua)?'macOS':/Linux/.test(ua)?'Linux':'Unknown';
    return {browser,os,viewport:w.innerWidth+'x'+w.innerHeight};
  }
  // Extract an identifier only when a single inline function contains one simple property read.
  // Never send source text, local values, or the actual HTML.
  function candidate(fn,prop,url){
    if(!fn || !prop || !w.document || url!==w.location.href.split('#')[0]) return '';
    const matches=[];
    for(const script of Array.from(w.document.scripts).slice(0,50)){
      if(script.src) continue;
      const text=script.textContent;
      if(text.length>32000) continue;
      for(const m of text.matchAll(/\bfunction\s+([\w$]+)\s*\([^()]*\)\s*\{([^{}]*)\}/g)){
        if(m[1]!==fn || /['"`]|\/\/|\/\*/.test(m[2])) continue;
        for(const read of m[2].matchAll(/(?:^|[^\w$.])([\w$]+)\.([\w$]+)/g)){
          if(read[2]===prop) matches.push(id(read[1]));
        }
      }
    }
    return matches.length===1?matches[0]:'';
  }
  // Recognize a narrow, immutable inline declaration. Return only its type.
  function bindingHint(fn,symbol,url){
    if(!fn||!symbol||!w.document||url!==w.location.href.split('#')[0])return '';
    const found=[];
    for(const script of Array.from(w.document.scripts).slice(0,50)){
      if(script.src||script.textContent.length>32000)continue;
      for(const m of script.textContent.matchAll(/\bfunction\s+([\w$]+)\s*\([^()]*\)\s*\{([^{}]*)\}/g)){
        if(m[1]!==fn)continue;
        const assignment=m[2].match(/^\s*const\s+([\w$]+)\s*=\s*(null|-?\d+(?:\.\d+)?)\s*;\s*return\s+([\w$]+)(?:\.[\w$]+|\(\))\s*;?\s*$/);
        found.push(assignment&&assignment[1]===symbol&&assignment[3]===symbol?
          (assignment[2]==='null'?'null':'number'):'');
      }
    }
    return found.length===1?found[0]:'';
  }
  function capture(e,rejected=false){
    if(!active) return;
    try {
      const err=(rejected?e.reason:e.error)||{};
      const title=['TypeError','SyntaxError','RangeError','ReferenceError','URIError'].includes(err.name)?err.name:
        rejected?'Unhandled rejection':'JavaScript error';
      const raw=typeof err.message==='string'?err.message.slice(0,300):'';
      const read=raw.match(/^Cannot read properties of (null|undefined) \(reading ['"]([\w$]+)['"]\)$/);
      const symbol=raw.match(/^([\w$]+) (is not defined|is not a function)$/);
      const property=id(read?.[2]);
      let message=title;
      if(property || id(symbol?.[1]) || /^(Failed to fetch|Maximum call stack size exceeded|Invalid array length)$/.test(raw)) message+=': '+raw;
      // A parser error may quote the payload. Keep the operation, drop its input.
      if(title==='SyntaxError' && (/^(?:\s*at\s+)?JSON\.parse(?:\s|@|$)/m.test(String(err.stack||'').split('\n').slice(1,3).join('\n')) ||
         /not valid JSON|JSON\.parse|end of JSON input|in JSON at position/i.test(raw))){
        message='SyntaxError: JSON parsing failed';
      }
      const frames=[];
      for(const line of (typeof err.stack==='string'?err.stack.slice(0,5000):'').split('\n').slice(0,16)){
        const m=line.match(/^\s*(?:at\s+)?(?:async\s+)?(?:([\w$.]+)(?:\s+\(|@))?(https?:\/\/[^\s]+):(\d+):(\d+)\)?$/);
        if(!m || !fileName(m[2])) continue;
        frames.push({fn:id(m[1]?.split('.').pop()),url:m[2],line:+m[3],column:+m[4]});
        if(frames.length===6) break;
      }
      const url=e.filename||frames[0]?.url;
      const file=fileName(url);
      const first=frames.find(f=>f.url===url&&(!e.lineno||f.line===e.lineno));
      const fn=first?.fn||'';
      const source={file,line:e.lineno||first?.line,column:e.colno||first?.column,fn,property,
        variable:candidate(fn,property,url),kind:rejected?'promise':'error'};
      const stackTrace=frames.map(f=>'at '+(f.fn||'anonymous')+' ('+fileName(f.url)+':'+f.line+':'+f.column+')').join('\n');
      source.bindingHint=bindingHint(fn,source.variable||id(symbol?.[1]),url);
      void report({title,errorMessage:message,source,stackTrace});
    }catch{void report({title:rejected?'Unhandled rejection':'JavaScript error'});}
  }
  async function report({title, errorMessage,source,stackTrace,failedRequest, severity = 'medium'} = {}) {
    if (!active) return {skipped:true};
    try {
      const response = await send(config.endpoint, {
        method:'POST', credentials:'omit',
        headers:{'Content-Type':'application/json','x-bugreplay-key':config.apiKey},
        body:JSON.stringify({
          consentGranted:true, pageSession, title:title || 'Browser error', errorMessage:errorMessage||title||'Browser error',source,stackTrace,
          consoleLogs:errorMessage?[{level:'error',message:errorMessage,timestampMs:Date.now()-started}]:[],
          page:'/'+fileName(w.location.href), severity, failedRequest, interactions,
          networkLogs:failedRequest ? [failedRequest] : [],
          environment:environment(),
          replayDurationMs:Date.now()-started, reporter:'BugReplay Web SDK'
        })
      });
      if (!response.ok) return {error:'HTTP '+response.status};
      return await response.json();
    } catch { return {error:'Report unavailable'}; }
  }
  // Only shape, position and control category. Never capture DOM content.
  function layout(){
    try{
      const tags=['button','a','input','select','textarea','img','h1','h2','p','nav'];
      const result=[];
      const pct=(x,size)=>Math.round(Math.max(0,Math.min(100,100*x/size))*10)/10;
      const width=w.innerWidth,height=w.innerHeight;
      if(!width||!height)return [];
      const nodes=w.document.querySelectorAll(tags.join(','));
      for(let i=0;i<Math.min(nodes.length,250)&&result.length<60;i++){
        const node=nodes[i];
        if(node.closest('[data-br-private], [hidden], [aria-hidden="true"]'))continue;
        const r=node.getBoundingClientRect();
        if(r.width<2||r.height<2||r.right<=0||r.bottom<=0||r.left>=width||r.top>=height)continue;
        result.push([tags.indexOf(node.tagName.toLowerCase()),pct(r.left,width),pct(r.top,height),pct(r.right,width),pct(r.bottom,height)]);
      }
      return result;
    }catch{return [];}
  }
  // Explicit setup check without SDK interactions, page session or environment fields.
  async function checkConnection(){
    if(!config || !/\/bugs\/ingest\/[^/]+$/.test(new URL(config.endpoint).pathname))return false;
    try{
      const result=await send(config.endpoint,{
        method:'POST',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
        headers:{'Content-Type':'application/json','x-bugreplay-key':config.apiKey},
        body:JSON.stringify({connectionCheck:true})
      });
      return result.ok && (await result.json()).connected===true;
    }catch{return false;}
  }
  function init(options = {}) {
    if (!options.apiKey || !options.endpoint) throw new Error('Project key and endpoint required');
    const first = !config;
    config = {apiKey:options.apiKey,
      routes:new Set((Array.isArray(options.publicPaths)?options.publicPaths:[]).filter(path=>
        typeof path==='string'&&/^\/[a-z-]+(?:\/[a-z-]+)*$/.test(path)&&path.length<=80)),
      endpoint:new URL(options.endpoint,w.location.href).href};
    setConsent(options.consentGranted);
    if(options.setupCheck===true && w.location.hash==='#bugreplay-check' &&
        w.confirm('Check this site’s BugReplay connection? This sends a setup request without recording a report.')){
      checkConnection().then(ok=>w.alert(ok?
        'BugReplay connected. No report was created.':
        'Connection failed. Check the saved website, project key and network access.'));
    }
    if (!first) return;
    w.addEventListener('click', e => {
      if (!active) return;
      const tag = String(e.target?.tagName || '').toLowerCase();
      const action=e.target?.closest?.('[data-br-private]')?null:
        e.target?.closest?.('[data-br-action]')?.getAttribute('data-br-action');
      const label=['Buy now','Calculate total','Load catalog','Submit order','Apply coupon','Save','Sign in','Continue'].includes(action)?action:'';
      const target = ['button','a','input','select','label','div'].includes(tag) ? tag : 'element';
      if(interactions.length>=8)delete interactions[interactions.length-8].layout;
      interactions.push({layout:layout(),type:'click',target:label||target,selector:target,timestampMs:Date.now()-started,
        x:Math.round(100*e.clientX/Math.max(w.innerWidth,1)),y:Math.round(100*e.clientY/Math.max(w.innerHeight,1))});
      if (interactions.length > 40) interactions.shift();
    },true);
    w.addEventListener('error', e=>capture(e));
    w.addEventListener('unhandledrejection', e=>capture(e,true));
    w.fetch = async function(input,init) {
      if (!active) return send(input,init);
      const current = generation, start = Date.now();
      // Capture only the immediate named caller of a direct, approved public GET.
      // Do not send the stack, source text, query string or any response body.
      let source;
      if (typeof input==='string' && init===undefined && config.routes.has(input)) {
        try {
          const frames=String(new Error().stack||'').split('\n');
          const caller=frames[frames[0].includes('@')?1:2]||'';
          const m=caller.match(/^\s*(?:at\s+)?(?:async\s+)?([\w$]+)(?:\s+\(|@)(https?:\/\/[^\s]+):(\d+):(\d+)\)?$/);
          if(m && id(m[1]) && fileName(m[2])) {
            source={fn:m[1],file:fileName(m[2]),line:Number(m[3]),column:Number(m[4])};
          }
        } catch { /* Caller metadata is optional. */ }
      }
      const response = await send(input,init);
      if (current === generation && response.status >= 400) {
        try {
          const url = new URL(input?.url || input,w.location.href);
          if (url.href !== config.endpoint) {
            const verb = String(init?.method || input?.method || 'GET').toUpperCase();
            const method = ['GET','POST','PUT','DELETE','PATCH','HEAD'].includes(verb) ? verb : 'OTHER';
            void report({title:method+' HTTP '+response.status,severity:response.status>=500?'high':'medium',
              source:method==='GET' && url.origin===w.location.origin && !response.redirected ? source : undefined,
              failedRequest:{method,url:url.origin===w.location.origin&&config.routes.has(url.pathname)?url.pathname:'[redacted]',status:response.status,durationMs:Date.now()-start,timestampMs:Date.now()-started}});
          }
        } catch { /* Diagnostics must never break the host request. */ }
      }
      return response;
    };
  }
  // Dedicated test pages opt in explicitly. No visitor instrumentation or API key required.
  function registerFixCheck(dashboard,key,run){
    if(w.parent===w || w.location.hash!=='#bugreplay-retest' || typeof run!=='function' ||
       typeof dashboard!=='string' || !/^https?:\/\//.test(dashboard) || new URL(dashboard).origin!==dashboard ||
       typeof key!=='string' || !/^(?:cls_[a-f0-9]{10}|practice-checkout)$/.test(key))return;
    async function receive(event){
      const data=event.data;
      if(event.source!==w.parent || event.origin!==dashboard || data?.type!=='br:check' || data.key!==key ||
         typeof data.id!=='string' || !/^[a-f0-9-]{36}$/.test(data.id))return;
      w.removeEventListener('message',receive);
      let outcome='inconclusive';
      try{
        const result=await run();
        if(result===true)outcome='passed';
        if(result===false)outcome='failed';
      }catch{outcome='failed';}
      w.parent.postMessage({type:'br:result',key,id:data.id,outcome},dashboard);
    }
    w.addEventListener('message',receive);
  }
  w.BugReplay = {init,setConsent,report,checkConnection,registerFixCheck};
})(window);
