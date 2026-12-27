const crypto=require('node:crypto');
const store=require('./store');
const config=require('../config');
const random=()=>crypto.randomBytes(32).toString('base64url');
const hash=value=>crypto.createHash('sha256').update(value).digest('base64url');
function settings(){
  const {GITHUB_APP_CLIENT_ID:id,GITHUB_APP_CLIENT_SECRET:secret,GITHUB_APP_SLUG:slug}=process.env;
  const origin=process.env.AUTOFIX_ORIGIN||process.env.RENDER_EXTERNAL_URL;
  if(!id||!secret||!slug||!/^[-a-zA-Z0-9]+$/.test(slug)||!origin)return null;
  try{
    const u=new URL(origin);
    if(u.protocol!=='https:'&&!(u.hostname==='localhost'&&!config.production))return null;
    return {id,secret,redirect:u.origin+'/',install:'https://github.com/apps/'+slug+'/installations/new'};
  }catch{return null;}
}
function cipherKey(){
  return crypto.hkdfSync('sha256',config.jwtSecret,settings().secret,'github-app-credentials-v1',32);
}
function seal(owner,data){
  const iv=crypto.randomBytes(12);
  const cipher=crypto.createCipheriv('aes-256-gcm',cipherKey(),iv);
  cipher.setAAD(Buffer.from(owner));
  const body=Buffer.concat([cipher.update(JSON.stringify(data)),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),body]).toString('base64');
}
function unseal(owner,box){
  const data=Buffer.from(box,'base64');
  const decipher=crypto.createDecipheriv('aes-256-gcm',cipherKey(),data.subarray(0,12));
  decipher.setAAD(Buffer.from(owner));
  decipher.setAuthTag(data.subarray(12,28));
  return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]));
}
async function api(token,path){
  const response=await fetch('https://api.github.com'+path,{headers:{Authorization:'Bearer '+token,
    Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error('GitHub access unavailable');
  return response.json();
}
async function grant(params){
  const {id,secret}=settings();
  const response=await fetch('https://github.com/login/oauth/access_token',{
    method:'POST',headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(12000),
    body:new URLSearchParams({client_id:id,client_secret:secret,...params})});
  const data=await response.json();
  if(!response.ok||!data.access_token||!data.refresh_token||!Number.isFinite(data.expires_in))
    throw Error('Expiring GitHub App credentials required');
  return {access:data.access_token,refresh:data.refresh_token,until:Date.now()+data.expires_in*1000};
}
async function start(user,project){
  const {id,redirect}=settings();
  const state=random(),verifier=random();
  await store.put('oauth:'+hash(state),{owner:user.id,project,verifier,expires:new Date(Date.now()+600000)});
  const params=new URLSearchParams({client_id:id,redirect_uri:redirect,state,
    code_challenge:hash(verifier),code_challenge_method:'S256'});
  return {state,url:'https://github.com/login/oauth/authorize?'+params};
}
async function connect(user,{state,code,project}){
  if(typeof state!=='string'||typeof code!=='string'||!code)throw Error('Invalid return');
  const key='oauth:'+hash(state);
  const pending=await store.get(key);
  if(pending?.owner!==user.id||pending.project!==project)throw Error('Expired authorization');
  await store.remove(key);
  const data=await grant({code,code_verifier:pending.verifier,redirect_uri:settings().redirect});
  const profile=await api(data.access,'/user');
  if(!Number.isSafeInteger(profile.id))throw Error('Invalid account');
  await store.put('account:'+user.id,{github:profile.id,login:profile.login,version:user.version||0,
    box:seal(user.id,data),revision:random(),session:random()});
}
const refreshing=new Map();
async function access(owner,session){
  const key='account:'+owner;
  const account=await store.get(key);
  if(!account||account.session!==session)throw Error('Reconnect');
  const data=unseal(owner,account.box);
  if(data.until>Date.now()+120000)return data.access;
  if(!refreshing.has(session))refreshing.set(session,(async()=>{
    const fresh=await grant({grant_type:'refresh_token',refresh_token:data.refresh});
    const saved=await store.replace(key,account.revision,{...account,revision:random(),box:seal(owner,fresh)});
    if(!saved)throw Error('Connection changed');
    return fresh.access;
  })().finally(()=>refreshing.delete(session)));
  return refreshing.get(session);
}
async function repos(owner,session){
  const token=await access(owner,session);
  const result=[];
  const {installations}=await api(token,'/user/installations?per_page=100');
  for(const inst of installations){
    if(inst.suspended_at||!Number.isSafeInteger(inst.id))continue;
    for(let page=1;page<=10;page++){
      const {repositories}=await api(token,'/user/installations/'+inst.id+'/repositories?per_page=100&page='+page);
      for(const r of repositories)if(r.permissions?.push&&!r.archived&&!r.disabled)
        result.push({id:r.id,name:r.full_name});
      if(repositories.length<100)break;
    }
  }
  return result;
}
module.exports={settings,api,start,connect,access,repos,hash,random};
