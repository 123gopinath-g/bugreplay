// Copy only the existing local JSON database before the first launch.
// No running server, API keys or network access required.
const fs=require('node:fs');
const path=require('node:path');
const old=process.argv[2];
if(!old) throw new Error('Pass the previous bugreplay folder as the argument.');
const rel='backend/data/bugreplay-db.json';
const source=path.resolve(old,rel),dest=path.resolve(__dirname,rel);
if(!fs.existsSync(source))throw new Error('No local database found. Check the old folder or your MongoDB configuration.');
if(fs.existsSync(dest))throw new Error('A database already exists in this copy. Nothing was overwritten.');
const bytes=fs.readFileSync(source);
const data=JSON.parse(bytes);
for(const field of ['users','projects','bugs']){
  if(!Array.isArray(data[field]))throw new Error('Unrecognized database format. No changes made.');
}
fs.mkdirSync(path.dirname(dest),{recursive:true});
fs.writeFileSync(dest,bytes,{flag:'wx',mode:0o600});
if(!fs.readFileSync(dest).equals(bytes))throw new Error('Verification failed. Keep the old folder.');
console.log('Imported '+data.projects.length+' projects and '+data.bugs.length+' reports. Original unchanged.');
