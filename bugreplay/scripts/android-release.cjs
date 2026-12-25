const {spawnSync}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const env=process.env;
for(const name of ['BR_STORE_FILE','BR_STORE_PASSWORD','BR_KEY_ALIAS','BR_KEY_PASSWORD','VITE_API_URL'])
 if(!env[name])throw new Error('Missing '+name);
if(!path.isAbsolute(env.BR_STORE_FILE)||!fs.existsSync(env.BR_STORE_FILE))throw new Error('Missing upload keystore');
const api=new URL(env.VITE_API_URL);
if(api.protocol!=='https:'||api.username||api.password||api.search||api.hash||!api.pathname.endsWith('/api'))throw new Error('Set a public HTTPS API ending in /api');
process.chdir(path.resolve(__dirname,'../frontend'));
const win=process.platform==='win32';
function run(cmd,args,sign=false){
 const settings={...env};
 if(!sign)for(const k of Object.keys(settings))if(k.startsWith('BR_'))delete settings[k];
 const result=spawnSync(cmd,args,{env:settings,stdio:'inherit',shell:win});
 if(result.status!==0)throw new Error('Build failed at '+cmd);
}
run('npm',['ci']);
run('npm',['run','build']);
run('npx',['--no-install','cap','sync','android']);
process.chdir('android');
if(!win)fs.chmodSync('gradlew',0o755);
run(win?'gradlew.bat':'./gradlew',[':app:bundleRelease','--no-daemon'],true);
