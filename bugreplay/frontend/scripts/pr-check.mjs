import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {scan,maxSize} from './preflight.mjs';

const git = (...args) => execFileSync('git',args,{encoding:'utf8',maxBuffer:16*1024*1024});
const base = process.env.BASE_SHA;
if (!/^[a-f0-9]{40}$/.test(base || '')) throw Error('Missing pull request base');
const changes = git('diff','--raw','--no-abbrev','-z','--no-renames','--diff-filter=AMT',base,'HEAD','--').split('\0');
const escape = s => s.replaceAll('%','%25').replaceAll('\r','%0D').replaceAll('\n','%0A')
  .replaceAll(':','%3A').replaceAll(',','%2C');
const safe = s => s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e]/g,' ').slice(0,250);
const details = [];
let checked=0, skipped=0, count=0;
function report(path,line,title,tip) {
  count++;
  if (count<=10) console.log('::warning file='+escape(path)+',line='+line+',title=BugReplay Preflight::'+escape(safe(title)+' — '+safe(tip)));
  if (count<=50) details.push(safe(path)+':'+line+' — '+safe(title)+' — '+safe(tip));
}
for (let i=0;i+1<changes.length;i+=2) {
  const [,mode,,sha]=changes[i].split(' ');
  const path=changes[i+1];
  if (!/\.(m?js|html?)$/i.test(path)) continue;
  if (!/^100(644|755)$/.test(mode) || checked>=100 || Number(git('cat-file','-s',sha))>maxSize) {
    skipped++;
    continue;
  }
  // Use Git objects only. Never import a pull request file or follow a symlink.
  const text=git('cat-file','blob',sha);
  if (text.includes('\0') || text.includes('\ufffd')) { skipped++; continue; }
  try {
    const items=text.trim() ? scan(text,path) : [];
    checked++;
    for (const item of items) report(path,item.line,item.title,item.tip);
  } catch (error) {
    if (error instanceof RangeError || error.message.startsWith('No inline JavaScript')) skipped++;
    else throw error;
  }
}
const label=(n,word)=>n+' '+word+(n===1?'':'s');
const totals=label(checked,'changed file')+' checked · '+label(count,'finding')+' · '+label(skipped,'file')+' skipped';
if (skipped) console.log('::notice::Some files were skipped. See the job summary for limits.');
console.log(totals);
const summary=['## BugReplay Preflight',totals,'',
  'Advisory only. Findings cover whole changed files and may include existing issues. Check the code and run your tests.',
  'Up to 100 JS, MJS or inline HTML files, 128 KB each. Links, unsupported text and HTML without scripts are skipped. Syntax errors stop analysis of that script.',
  '',...details.map(s=>'    '+s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')),
  count>50?'\nShowing the first 50 findings.':'',''].join('\n');
appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary);
