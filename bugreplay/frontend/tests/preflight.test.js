import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {scan,priorReport,maxSize} from '../src/utils/preflight.js';
import {createServer} from 'vite';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

test('finds all five intentional lab errors at original HTML lines',()=>{
  const code=readFileSync(new URL('../public/accuracy.html',import.meta.url),'utf8');
  assert.deepEqual(scan(code,'accuracy.html').filter(i=>i.line<=41).map(i=>[i.rule,i.line]),
    [['missing',26],['name',29],['json',34],['http',37],['call',41]]);
});

test('uses lexical declarations, respects optional access and catch boundaries',()=>{
  assert.deepEqual(scan(`
    import { discount } from './shop.js';
    const product=null;
    function total({price},product) { return product.price + price - discount; }
    function parse(text){try{return JSON.parse(text)}catch(e){return e.message}}
    product?.price;
    function custom(JSON, fetch){ JSON.parse(''); return fetch(); }
    async function get(){const r=await fetch('/');if(!r.ok)return;return r.text()}
    // missing.price
    const text="JSON.parse(text)";
  `),[]);
  assert.deepEqual(scan('try { function later(){ JSON.parse("") } } catch {}').map(i=>i.rule),['json']);
  assert.deepEqual(scan('const a=undefined; a.price; {const b=1} b();').map(i=>i.rule),['missing','name']);
});

test('does not execute scripts, ignores external and data scripts and reports incomplete inputs',()=>{
  assert.deepEqual(scan(`<script src="/a.js"></script><script type="application/json">{}</script>
    <script>globalThis.__preflightRan=true; const price=10;</script>
    <script>function read(){return price}</script>`),[]);
  assert.equal(globalThis.__preflightRan,undefined);
  assert.throws(()=>scan('<script src="a.js"></script>'),/No inline/);
  assert.throws(()=>scan('a'.repeat(maxSize+1)),/128 KB/);
  assert.throws(()=>scan(' '),/Enter/);
  assert.deepEqual(scan('<html>\n<script>\nconst = 1</script>\n<script>null.price</script>').map(i=>[i.rule,i.line]),
    [['syntax',3],['missing',4]]);
});

test('repeat hints require matching project, status, file, function and error evidence',()=>{
  const [item]=scan('function checkout(){const product=null;return product.price}');
  const bug={projectId:'p',status:'verified',source:{file:'shop.js',fn:'checkout',property:'price'},
    errorMessage:"TypeError: Cannot read properties of null (reading 'price')"};
  assert.equal(priorReport(item,'shop.js',[bug],'p'),bug);
  for(const patch of [{projectId:'q'},{status:'unresolved'},{errorMessage:'other'},
    ...[{file:'other.js'},{fn:'read'},{property:'id'}].map(p=>({source:{...bug.source,...p}}))]){
    assert.equal(priorReport(item,'shop.js',[{...bug,...patch}],'p'),undefined);
  }
});

test('dashboard checker renders and the built-in examples show five and zero findings',async t=>{
  const vite=await createServer({server:{middlewareMode:true,hmr:false},appType:'custom',
    optimizeDeps:{noDiscovery:true,include:[]}});
  t.after(()=>vite.close());
  const {default:Panel}=await vite.ssrLoadModule('/src/components/Preflight.jsx');
  const view=renderToStaticMarkup(React.createElement(Panel,{bugs:[]}));
  for(const phrase of ['Try example','Check code','Open file','data-br-private'])assert.ok(view.includes(phrase));
  const src=readFileSync(new URL('../src/components/Preflight.jsx',import.meta.url),'utf8');
  const samples=[...src.matchAll(/const (?:example|corrected) = `([^`]+)`/g)];
  assert.deepEqual(samples.map(m=>scan(m[1]).length),[5,0]);
});
