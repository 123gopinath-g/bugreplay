const fs=require('node:fs');
const path=require('node:path');
const net=require('node:net');
const {spawnSync}=require('node:child_process');
const {createInterface}=require('node:readline/promises');
process.chdir(path.join(__dirname,'..'));

function checkPort(port){
  return new Promise((resolve,reject)=>{
    const server=net.createServer();
    server.once('error',()=>reject(new Error('Port '+port+' is unavailable. Stop the old server with Ctrl+C in its terminal and retry.')));
    server.listen(port,"127.0.0.1",()=>server.close(resolve));
  });
}
function run(cmd,args,shell=false){
  const result=spawnSync(cmd,args,{stdio:'inherit',shell});
  if(result.status!==0)throw new Error('Command stopped. Check the message above and retry.');
}
async function main(){
  await checkPort(4000);
  const rel='backend/data/bugreplay-db.json';
  if(!fs.existsSync(rel)){
    const rl=createInterface({input:process.stdin,output:process.stdout});
    try{
      const candidates=[String.raw`D:\BugReplay-V4\bugreplay`,String.raw`D:\BugReplay-V3\bugreplay`,String.raw`D:\bugreplay`];
      const found=[];
      for(const folder of candidates){
        const filename=path.join(folder,rel);
        if(!fs.existsSync(filename))continue;
        try{
          const data=JSON.parse(fs.readFileSync(filename,'utf8'));
          if(!Array.isArray(data.projects)||!Array.isArray(data.bugs))continue;
          const projects=data.projects.map(p=>String(p.name).replace(/[\x00-\x1f]/g,' '));
          found.push({folder,projects,count:data.bugs.length,time:fs.statSync(filename).mtimeMs,
             match:projects.includes('Gfornex Technologies')});
        }catch{console.log('Skipped unreadable file in '+folder);}
      }
      found.sort((a,b)=>Number(b.match)-Number(a.match)||b.time-a.time);
      found.forEach((x,i)=>console.log((i+1)+'. '+x.folder+' | '+x.projects.join(', ')+' | '+x.count+' reports'));
      const choice=(await rl.question((found.length?'Enter copies #1. Or choose a number, ':'')+'Paste an old project folder or type NEW to start fresh: ')).trim().replace(/^"|"$/g,'');
      if(choice.toUpperCase()!=='NEW'){
        const source=found[Number(choice||1)-1]?.folder||choice;
        if(!source)throw new Error('No database selected. No changes made.');
        run(process.execPath,['import-local.cjs',source]);
      }
    }finally{rl.close();}
  }
  const windows=process.platform==='win32';
  const npm=windows?'npm.cmd':'npm';
  if(!fs.existsSync('backend/node_modules/.package-lock.json'))
    run(npm,['ci','--prefix','backend','--omit=dev','--no-audit','--no-fund'],windows);
  const url='http://127.0.0.1:4000';
  process.env.APP_ORIGIN=url;
  process.env.PORT='4000';
  const config=require('../backend/src/config');
  if(config.mongodbUri||config.production)throw new Error('This launcher is for local JSON only. Use the server entry point for MongoDB.');
  const server=await require('../backend/src/index').start();
  server.once('listening',()=>{
    console.log('Open '+url+' and keep this window open. Ctrl+C stops BugReplay.');
    if(windows)spawnSync('explorer.exe',[url],{stdio:'ignore'});
  });
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
