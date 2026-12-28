import {parse} from 'acorn';
import {parse as parseHtml} from 'parse5';

export const maxSize = 128 * 1024;
const isFunction = n => /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(n.type);
const property = n => n.computed ? n.property.type === 'Literal' ? n.property.value : null : n.property.name;
const globals = new Set('window document navigator location history console fetch JSON Math undefined NaN Infinity arguments globalThis self localStorage sessionStorage performance crypto screen'.split(' '));

function scripts(text, file) {
  if (!/\.html?$/i.test(file) && (file || !text.trimStart().startsWith('<'))) {
    return [{code:text, offset:0, mode:/\.mjs$/i.test(file) ? 'module' : 'auto'}];
  }
  const stack = [parseHtml(text,{sourceCodeLocationInfo:true})], result = [];
  while (stack.length) {
    const node = stack.pop();
    if (node.tagName === 'script') {
      const attrs = Object.fromEntries(node.attrs.map(a=>[a.name,a.value]));
      const type = (attrs.type || '').trim().toLowerCase();
      if ('src' in attrs || !/^(module|(?:text|application)\/(?:java|ecma)script)?$/.test(type)) continue;
      const loc = node.sourceCodeLocation;
      const code = text.slice(loc.startTag.endOffset,loc.endTag?.startOffset);
      if (code.trim()) result.push({code,offset:loc.startTag.endLine-1,mode:type || 'script'});
    } else {
      for (const child of node.childNodes || []) stack.push(child);
    }
  }
  if (!result.length) throw Error('No inline JavaScript found. Open the external JavaScript file separately.');
  return result.reverse();
}

function parseScript({code,mode}) {
  const read = sourceType => parse(code,{ecmaVersion:'latest',locations:true,sourceType});
  if (mode === 'module') return read('module');
  try { return read('script'); }
  catch (error) {
    if (mode !== 'auto') throw error;
    try { return read('module'); } catch { throw error; }
  }
}

function bind(scope, pattern, init=null) {
  if (!pattern) return;
  switch (pattern.type) {
    case 'Identifier': scope.names.set(pattern.name,init); break;
    case 'RestElement': bind(scope,pattern.argument); break;
    case 'AssignmentPattern': bind(scope,pattern.left); break;
    case 'ObjectPattern': for (const p of pattern.properties) bind(scope,p.value || p); break;
    case 'ArrayPattern': for (const p of pattern.elements) bind(scope,p); break;
  }
}
function lookup(scope,name) {
  for (let s=scope;s;s=s.parent) if (s.names.has(name)) return s.names.get(name);
  return undefined;
}

// Gather declarations before checking uses. Only infer values for immutable bindings.
function collect(n, parent, scope, caught, rows, offset) {
  if (['FunctionDeclaration','ClassDeclaration'].includes(n.type)) bind(scope,n.id);
  if (isFunction(n)) {
    scope = {parent:scope,names:new Map(),fn:n.id?.name || parent.id?.name || '',boundary:true};
    caught = false;
    bind(scope,n.id);
    for (const param of n.params) bind(scope,param);
  } else if (/^(BlockStatement|CatchClause|For(In|Of)?Statement|SwitchStatement|ClassExpression)$/.test(n.type)) {
    scope = {parent:scope,names:new Map(),fn:scope.fn};
    bind(scope,n.param || n.id);
  }
  if (n.type === 'VariableDeclaration') {
    let owner = scope;
    if (n.kind === 'var') while (!owner.boundary) owner = owner.parent;
    for (const d of n.declarations) bind(owner,d.id,n.kind === 'const' ? d.init : null);
  }
  if (n.type === 'ImportDeclaration') for (const spec of n.specifiers) bind(scope,spec.local);
  rows.push({n,parent,scope,caught,line:n.loc.start.line+offset});
  for (const [key,value] of Object.entries(n)) {
    for (const child of Array.isArray(value) ? value : [value]) {
      if (child?.type) collect(child,n,scope,caught || Boolean(key==='block' && n.handler),rows,offset);
    }
  }
}

function inspect({n,parent,scope,caught,line},emit) {
  const warn = (rule,title,tip,detail='') => emit({rule,title,tip,detail,line,fn:scope.fn});
  const free = name => lookup(scope,name) === undefined;
  if (n.type === 'MemberExpression' && !n.optional) {
    const obj = n.object;
    const value = obj.type === 'Identifier' ? lookup(scope,obj.name) : obj;
    const key = property(n);
    if (key != null && ((value?.type==='Literal' && value.value===null) ||
        (value?.name==='undefined' && free('undefined')) || (obj.name==='undefined' && free('undefined')))) {
      warn('missing','Cannot read '+key+' from missing data','Check the value before reading this property or use optional chaining.',String(key));
    }
  }
  if (n.type === 'CallExpression') {
    const c = n.callee;
    const init = lookup(scope,c.name);
    if (c.type==='Identifier' && init?.type==='Literal' && !(n.optional && init.value===null)) {
      warn('call',c.name+' is not callable','Use the value directly or supply a function.',c.name);
    }
    if (!caught && c.type==='MemberExpression' && c.object.name==='JSON' && free('JSON') && property(c)==='parse') {
      warn('json','JSON parsing may throw','Handle malformed input with try/catch or verify the caller handles it.');
    }
    if (c.name==='fetch' && free('fetch') && ['ReturnStatement','ExpressionStatement','ArrowFunctionExpression'].includes(parent.type)) {
      warn('http','Fetch response passed on unchecked','Confirm the caller handles network errors and checks response.ok for HTTP failures.');
    }
  }
  // Restrict missing-name hints to direct expression reads, excluding keys and binding patterns.
  if (n.type==='Identifier' && !globals.has(n.name) && !(n.name in globalThis) && free(n.name) &&
      (['BinaryExpression','ReturnStatement','LogicalExpression'].includes(parent.type) ||
       (parent.type==='CallExpression' && parent.callee===n) ||
       (parent.type==='MemberExpression' && parent.object===n))) {
    warn('name',n.name+' has no visible declaration','Check the spelling, imports and globals supplied by other scripts.',n.name);
  }
}

export function scan(text,file='') {
  if (!text.trim()) throw Error('Enter JavaScript to check.');
  if (new TextEncoder().encode(text).length > maxSize) throw Error('Choose a file up to 128 KB.');
  const shared = {names:new Map(),fn:'',boundary:true};
  const rows=[], findings=[];
  for (const script of scripts(text,file)) {
    let tree;
    try { tree=parseScript(script); }
    catch (error) {
      if (!error.loc) throw error;
      findings.push({rule:'syntax',line:script.offset+error.loc.line,title:'JavaScript syntax error',
        tip:error.message.replace(/ \(\d+:\d+\)$/,'')+'. Fix the syntax and check again. This script was skipped.'});
      continue;
    }
    const root = tree.sourceType==='module' ? {...shared,parent:shared,names:new Map()} : shared;
    collect(tree,null,root,false,rows,script.offset);
  }
  for (const row of rows) inspect(row,item=>findings.push(item));
  return findings.sort((a,b)=>a.line-b.line);
}

export function priorReport(item,file,bugs,projectId) {
  if (!file || !item.fn || !projectId) return;
  return bugs.find(b=>{
    const src=b.source;
    if (b.projectId!==projectId || !['verified','resolved'].includes(b.status) ||
        src?.file!==file || src.fn!==item.fn) return false;
    const msg=b.errorMessage || '';
    switch (item.rule) {
      case 'missing': return src.property===item.detail && /Cannot read properties of (null|undefined)/.test(msg);
      case 'json': return msg==='SyntaxError: JSON parsing failed';
      case 'call': return msg==='TypeError: '+item.detail+' is not a function';
      case 'name': return msg==='ReferenceError: '+item.detail+' is not defined';
      default: return false;
    }
  });
}
