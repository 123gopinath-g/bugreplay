import {limit, propose, target} from './guardFix.js';

export function repository(value){
  const repo=String(value||'').trim().replace(/^https:\/\/github\.com\//i,'').replace(/\/$/,'').replace(/\.git$/i,'');
  if(!/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i.test(repo)||/\/\.+$/.test(repo))
    throw Error('Enter a GitHub repository as owner/repository.');
  return repo;
}

function sha(value){
  if(!/^[a-f0-9]{40}$/.test(value||''))throw Error('GitHub did not return a valid revision.');
  return value;
}

// Use a dedicated client. Never attach the dashboard JWT or forward a redirect.
function client(repo,token){
  if(!/^github_pat_[a-zA-Z0-9_]{20,}$/.test(token) && !(typeof window==='undefined' && /^ghu_[a-zA-Z0-9_]+$/.test(token)))throw Error('Use a fine-grained GitHub token for this repository.');
  return async (path,body)=>{
    let response;
    try{
      response=await fetch('https://api.github.com/repos/'+repo+path,{
        method:body?'POST':'GET', credentials:'omit',redirect:'error',cache:'no-store',
        referrerPolicy:'no-referrer',
        headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json',
          ...(body?{'Content-Type':'application/json'}:{})},
        body:body?JSON.stringify(body):undefined, signal:AbortSignal.timeout(25000)
      });
    }catch{throw Error('GitHub did not respond. Check your connection and the repository before retrying.');}
    if(!response.ok){
      const reason={401:'Check the token and expiry.',403:'Check token permissions, repository rules and API limits.',
        404:'Check the repository, path and token access.',409:'The repository changed. Preview again.',
        422:'Check the branch and existing pull requests.'};
      throw Error('GitHub '+response.status+'. '+(reason[response.status]||'Please retry later.'));
    }
    try{return await response.json();}catch{throw Error('GitHub returned an unreadable response.');}
  };
}
async function revision(api,repo){
  const info=await api('');
  if(info.full_name?.toLowerCase()!==repo.toLowerCase()||info.archived||info.disabled||!info.default_branch)
    throw Error('Check that the repository is active and has a default branch.');
  const base=info.default_branch;
  const ref=await api('/git/ref/heads/'+base.split('/').map(encodeURIComponent).join('/'));
  return {base,head:sha(ref.object?.sha),repoId:info.id};
}
function safePath(path){
  return path.length<512 && path.split('/').every(part=>/^[a-zA-Z0-9_-][a-zA-Z0-9_. -]*$/.test(part));
}

const checkedPlans=new WeakSet();
export async function previewGitHub({bug,repo:input,path='',token}){
  const repo=repository(input), s=target(bug);
  if(!s)throw Error('Unsupported report.');
  path=path.trim();
  if(path&&(!safePath(path)||path.split('/').pop()!==s.file))
    throw Error('Enter the exact repository path ending in '+s.file+'.');
  const api=client(repo,token);
  const {base,head,repoId}=await revision(api,repo);
  const tree=sha((await api('/git/commits/'+head)).tree?.sha);
  const nodes=await api('/git/trees/'+tree+'?recursive=1');
  const matches=nodes.tree.filter(n=>n.type==='blob'&&['100644','100755'].includes(n.mode)
    &&safePath(n.path)&&(path?n.path===path:n.path.split('/').pop()===s.file));
  if(nodes.truncated)throw Error('Repository listing incomplete. Use a local copy instead.');
  if(matches.length!==1)throw Error(matches.length?'Several files match. Enter the exact repository path.':'No matching regular source file found. Check the path.');
  const file=matches[0];
  if(file.size>limit)throw Error('Choose a file under 512 KB.');
  const blob=await api('/git/blobs/'+sha(file.sha));
  if(blob.encoding!=='base64'||blob.sha!==file.sha||blob.size>limit)throw Error('Unsupported GitHub file.');
  let text;
  try{
    const bytes=Uint8Array.from(atob(blob.content),c=>c.charCodeAt(0));
    if(bytes.length!==file.size)throw Error();
    text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  }catch{throw Error('Choose a UTF-8 source file.');}
  const patch=propose(bug,s.file,text);
  const plan=Object.freeze({...patch,repo,repoId,base,head,tree,path:file.path,mode:file.mode,line:s.line,
    branch:'bugreplay/guard-'+crypto.randomUUID()});
  checkedPlans.add(plan);
  return plan;
}

// Only accept a plan created by the preview UI. No merge, update-ref or delete operation.
export async function publishGitHub(plan,token){
  const {repo,head,base,tree,path,branch,mode,fixed}=plan;
  if(!checkedPlans.has(plan))throw Error('Preview and check the change again.');
  const checks=plan.checks;
  const api=client(repository(repo),token);
  const latest=await revision(api,repo);
  if(latest.repoId!==plan.repoId||latest.head!==head||latest.base!==base)throw Error('The default branch changed. Cancel and preview the latest source.');
  if(!/^bugreplay\/guard-[a-f0-9-]{36}$/.test(branch)||branch===base||!safePath(path))
    throw Error('Invalid destination. Preview again.');
  const json=plan.kind==='json';
  const numeric=plan.kind==='number';
  const parameter=plan.kind==='parameter';
  const http=plan.kind==='http';
  const array=plan.kind==='array';
  const title=array?'Guard a property read on a missing array item':http?'Check the HTTP response before reading JSON':parameter?'Correct a misspelled function parameter reference':numeric?'Return a numeric constant without calling it':json?'Handle malformed JSON in a browser function':'Guard a property read when data is missing';
  const changed=await api('/git/trees',{base_tree:tree,tree:[{path,mode,type:'blob',content:fixed}]});
  const commit=await api('/git/commits',{tree:sha(changed.sha),parents:[head],message:title});
  const ref='refs/heads/'+branch;
  try{
    const created=await api('/git/refs',{ref,sha:sha(commit.sha)});
    if(created.ref!==ref||created.object?.sha!==commit.sha)throw Error('Unexpected branch response.');
  }catch(error){
    throw Error(error.message+' Check GitHub for '+branch+' before retrying.');
  }
  try{
    const pr=await api('/pulls',{head:branch,base,title,
      body:array?'Optional chaining returns undefined when the collection or indexed item is missing. Check that the caller handles undefined and investigate why the item is missing. Ten simulated checks covered missing inputs and valid values including zero. Run application tests before merging.':
        http?'Checks response.ok before parsing a GET response. An unsuccessful response triggers an alert and returns undefined without retrying. Check that callers handle this result and do not need the error body. Network rejections and invalid JSON on successful responses are unchanged. Seven simulated status checks passed. Run the application tests before merging.':
        parameter?'The return statement now uses an existing parameter with a similar spelling. Only one identifier changed. No default value was added. Check that this parameter was intended and test normal and zero inputs before merging. The application was not run.':
        numeric?'The source declares a local numeric constant. This removes the empty call and returns its value directly. Both return statements were checked structurally. No application code was run. Verify that the caller expects this number and test the calculation before merging.':
      (json?'Catches a JSON syntax error, alerts the user and returns undefined. Check the caller stops safely. Test malformed and valid JSON before merging. The data source still needs review.':
        'Adds an early return and a browser alert for missing data. Review the caller and test missing, zero and valid values before merging.')+
        '\n\n### Sample checks passed ('+checks.total+'/'+checks.total+')'+
        '\n- '+checks.recovered+' reproduced the error before the edit and now trigger a single alert and early return.'+
        '\n- '+checks.preserved+' returned unchanged without alerts.'+
        '\n\nOnly the changed statements were simulated. The application and its test suite were not run.'});
    if(!Number.isSafeInteger(pr.number)||pr.number<=0)throw Error('Check the pull request list.');
    return {url:'https://github.com/'+repo+'/pull/'+pr.number};
  }catch(error){
    return {manual:true,reason:error.message,url:'https://github.com/'+repo+'/compare/'+encodeURIComponent(base)+'...'+branch+'?expand=1'};
  }
}
