import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

test('portable workflow checks Git changes, annotates errors and clears corrected code',t=>{
  const root=fileURLToPath(new URL('../',import.meta.url));
  execFileSync(process.execPath,['scripts/build-workflow.mjs','--check'],{cwd:root});
  const yaml=readFileSync(join(root,'public/bugreplay-preflight.yml'),'utf8');
  const run=yaml.split('        run: |\n')[1].replace(/^          /gm,'');
  const dir=mkdtempSync(join(tmpdir(),'br-check-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const git=(...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8'}).trim();
  function commit(){
    git('add','-A');
    git('-c','user.name=Test','-c','user.email=test@example.org','commit','-qm','fixture');
  }
  git('init','-q');
  const write=(name,text)=>writeFileSync(join(dir,name),text);
  write('existing.js','null.ignored');
  write('removed.js','null.ignored');
  commit();
  const base=git('rev-parse','HEAD');
  rmSync(join(dir,'removed.js'));
  write('shop.js','const product=null;\nproduct.price;');
  write('checkout.html','<script>\nJSON.parse(text);</script>');
  write('strange,:%\n::error::.mjs','const = ;');
  write('huge.js',' '.repeat(131073));
  symlinkSync('existing.js',join(dir,'link.js'));
  write('notes.txt','null.ignored');
  commit();
  const summary=join(dir,'.git/summary');
  const check=()=>execFileSync('bash',['-c',run.replace('npm ci --ignore-scripts --no-audit --no-fund','ln -s "$DEPS" node_modules')],{
    cwd:dir,encoding:'utf8',env:{...process.env,GITHUB_WORKSPACE:dir,BASE_SHA:base,
      GITHUB_STEP_SUMMARY:summary,DEPS:join(root,'node_modules'),RUNNER_TEMP:join(dir,'.git')}});
  const output=check();
  assert.match(output,/file=shop.js,line=2.*price/);
  assert.match(output,/file=checkout.html,line=2.*JSON parsing/);
  assert.match(output,/strange%2C%3A%25%0A/);
  assert.doesNotMatch(output,/^::error|ignored/m);
  assert.match(output,/3 changed files checked · 3 findings · 2 files skipped/);
  assert.match(readFileSync(summary,'utf8'),/optional chaining/);
  write('shop.js','const product=null;\nproduct?.price;');
  write('checkout.html','<script>try { JSON.parse(text); } catch {}</script>');
  write('strange,:%\n::error::.mjs','export const n=1;');
  commit();
  assert.match(check(),/3 changed files checked · 0 findings/);
});
