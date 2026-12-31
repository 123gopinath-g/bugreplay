import {checkGuard} from './guardChecks.js';
import {parse} from 'acorn';
import {parse as html} from 'parse5';

export const limit = 512 * 1024;
const mismatch = 'The file and report do not match a supported return statement. Check the filename, line and function.';
const identifier = /^[a-zA-Z_$][\w$]{0,47}$/;
export const isJsonFailure=bug=>bug.errorMessage==='SyntaxError: JSON parsing failed';
export function numericCall(bug){
  const name=/^TypeError: ([a-zA-Z_$][\w$]{0,47}) is not a function$/.exec(bug.errorMessage)?.[1];
  const s=bug.source;
  if(!name || !s || s.bindingHint!=='number' || (s.variable && s.variable!==name))return null;
  return name;
}

export function missingName(bug){
  const name=/^ReferenceError: ([a-zA-Z_$][\w$]{4,47}) is not defined$/.exec(bug.errorMessage)?.[1];
  const s=bug.source;
  if(!name || ['arguments','undefined','Infinity','NaN'].includes(name) || !s || s.property || s.bindingHint || (s.variable && s.variable!==name))return null;
  return name;
}

// Only a single case error or adjacent letter swap in an unused parameter.
// Do not infer a discount, add a default, or search outside this function.
function typoMatch(a,b){
  if(a.length!==b.length || a===b)return false;
  const diff=[];
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])diff.push(i);
  const [i,j]=diff;
  if(diff.length===1)return a.toLowerCase()===b.toLowerCase();
  return diff.length===2 && j===i+1 && /^[a-zA-Z]{2}$/.test(a.slice(i,j+1)) &&
    a[i]===b[j] && a[j]===b[i];
}

function parameterEdit(program,fn,stmt,name,code){
  const refuse=()=>{throw Error('No unambiguous parameter typo found. Check the declaration and caller manually.');};
  const body=fn.body.body.filter(n=>!n.directive);
  const params=fn.params.map(p=>p.name);
  if(body.length!==1 || body[0]!==stmt || fn.async || new Set(params).size!==params.length ||
     fn.params.some(p=>p.type!=='Identifier'||!identifier.test(p.name)||code.slice(p.start,p.end)!==p.name))refuse();
  const expr=stmt.argument;
  const terms=expr?.type==='BinaryExpression' && ['+','-','*','/'].includes(expr.operator)
    ? [expr.left,expr.right] : [expr];
  const target=terms.find(t=>t?.type==='Identifier'&&t.name===name);
  if(!target || code.slice(target.start,target.end)!==name ||
     terms.some(t=>t!==target && !(t.type==='Literal'&&Number.isFinite(t.value)) &&
       !(t.type==='Identifier'&&params.includes(t.name))))refuse();
  const candidates=params.filter(p=>typoMatch(name,p));
  if(candidates.length!==1 || terms.some(t=>t.name===candidates[0]) ||
      ['arguments','eval','undefined','Infinity','NaN'].includes(candidates[0]))refuse();
  // A second occurrence anywhere in this script could be a real binding or import.
  const pending=[program];
  while(pending.length){
    const n=pending.pop();
    if(n!==target && n.type==='Identifier' && n.name===name)refuse();
    for(const value of Object.values(n)){
      if(Array.isArray(value)){
        for(const child of value)if(child?.type)pending.push(child);
      }else if(value?.type)pending.push(value);
    }
  }
  return {target,replacement:candidates[0]};
}

export function httpFailure(bug){
  const r=bug.failedRequest;
  for(const text of [bug.title,bug.errorMessage]){
    const reported=/^([A-Z]+) HTTP (\d{3})$/.exec(text || '');
    if(reported && (reported[1]!==r?.method || Number(reported[2])!==r?.status))return false;
  }
  return r?.method==='GET' && Number.isInteger(r.status) && r.status>=400 && r.status<=599 &&
    typeof r.url==='string' && r.url.length<=80 && /^\/[a-z-]+(?:\/[a-z-]+)*$/.test(r.url);
}

export function target(bug){
  const s=bug.source;
  const error=String(bug.errorMessage||'').match(/Cannot read properties of (?:null|undefined) \(reading ['"]([\w$]+)['"]\)/);
  if(!s || (bug.failedRequest ? !httpFailure(bug) : !missingName(bug)&&!numericCall(bug)&&!isJsonFailure(bug)&&(!error||s.property!==error[1])) || !identifier.test(s.fn||'') ||
    !Number.isSafeInteger(s.line)||s.line<1|| !/^[\w.-]+\.(?:m?js|html?)$/i.test(s.file||'')) return null;
  return s;
}

function scriptRange(text,s){
  if(!/\.html?$/i.test(s.file))return [0,text.length,/\.mjs$/i.test(s.file)];
  const doc=html(text,{sourceCodeLocationInfo:true});
  const stack=[doc];
  while(stack.length){
    const node=stack.pop();
    if(node.childNodes)for(const child of node.childNodes)stack.push(child);
    if(node.tagName!=='script'||node.attrs.some(a=>a.name==='src'))continue;
    const type=node.attrs.find(a=>a.name==='type')?.value||'';
    const loc=node.sourceCodeLocation;
    if(['','module','text/javascript','application/javascript'].includes(type)&&loc?.endTag&&
        loc.startTag.endLine<=s.line&&loc.endTag.startLine>=s.line){
      return [loc.startTag.endOffset,loc.endTag.startOffset,type==='module'];
    }
  }
  throw Error(mismatch);
}
function read(code,module){
  const options={ecmaVersion:'latest',locations:true};
  if(!module)try{return parse(code,options);}catch{}
  try{return parse(code,{...options,sourceType:'module'});}
  catch{throw Error('Cannot parse this JavaScript. Choose the unmodified JS or HTML file.');}
}

// Reject ambiguous bindings rather than assuming JSON, SyntaxError or window
// are browser globals. Only accept a local name as the sole parse argument.
function jsonInput(call){
  const parser=call?.callee;
  const input=call?.arguments?.[0];
  if(call?.type!=='CallExpression'||call.optional||parser.type!=='MemberExpression'||
    parser.optional||parser.computed||parser.object.name!=='JSON'||parser.property.name!=='parse'||
    call.arguments.length!==1||input?.type!=='Identifier')throw Error(mismatch);
  return input.name;
}

function checkBindings(program,fn,json,http=false){
  const reserved=new Set(json?['JSON','SyntaxError','window']:['window']);
  if(http)reserved.add('fetch');
  for(const item of [...program.body,...fn.body.body]){
    const node=item.declaration||item;
    const names=node.type==='VariableDeclaration'?node.declarations.map(d=>d.id):
      node.type==='ImportDeclaration'?node.specifiers.map(s=>s.local):node.id?[node.id]:[];
    if(names.some(id=>id.type!=='Identifier'||reserved.has(id.name)))throw Error(mismatch);
  }
  if(reserved.has(fn.id.name)||fn.params.some(p=>p.type!=='Identifier'||reserved.has(p.name))||
    fn.body.body.some(n=>!['VariableDeclaration','ReturnStatement','EmptyStatement'].includes(n.type)&&!n.directive))
    throw Error(mismatch);
}

function httpPatch({program,fn,code,line,bug,module,text,start,end}){
  const [declaration,stmt,...rest]=fn.body.body.filter(n=>!n.directive);
  const binding=declaration?.declarations?.[0];
  const call=binding?.init?.argument;
  const obj=binding?.id?.name;
  const expression=stmt?.argument;
  const result=expression?.type==='AwaitExpression'?expression.argument:expression;
  const reader=result?.callee;
  if(!fn.async || rest.length || declaration?.kind!=='const' || declaration.declarations.length!==1 ||
     declaration.loc.start.line!==line || declaration.loc.end.line!==line ||
     binding.id.type!=='Identifier' || !identifier.test(obj) || binding.init?.type!=='AwaitExpression' ||
     call?.type!=='CallExpression' || call.optional || call.callee.type!=='Identifier' ||
     call.callee.name!=='fetch' || call.arguments.length!==1 || call.arguments[0].type!=='Literal' ||
     call.arguments[0].value!==bug.failedRequest.url || stmt?.type!=='ReturnStatement' ||
     stmt.loc.start.line<=line || stmt.loc.end.line!==stmt.loc.start.line ||
     result?.type!=='CallExpression' || result.optional || result.arguments.length ||
     reader?.type!=='MemberExpression' || reader.computed || reader.optional ||
     reader.object.type!=='Identifier' || reader.object.name!==obj || reader.property.name!=='json')throw Error(mismatch);
  checkBindings(program,fn,false,true);
  const indent=code.slice(code.lastIndexOf('\n',stmt.start-1)+1,stmt.start);
  if(!/^[ \t]*$/.test(indent))throw Error(mismatch);
  const nl=code.includes('\r\n')?'\r\n':'\n';
  const before=code.slice(stmt.start,stmt.end);
  const lines=['if (!'+obj+'.ok) {','  window.alert("Request failed. Please try again.");','  return;','}'];
  const updated=code.slice(0,stmt.start)+lines.join(nl+indent)+nl+indent+code.slice(stmt.start);
  read(updated,module);
  const patch={kind:'http',obj,before,after:[...lines,before].join('\n'),
    fixed:text.slice(0,start)+updated+text.slice(end)};
  return {...patch,checks:checkGuard(patch)};
}

// Only a direct indexed read. Insert optional chaining at the existing operators,
// preserving the index and reading the item once, even if it has a getter.
function arrayPatch({fn,stmt,code,module,text,start,end,s}){
  const expr=stmt.argument;
  const item=expr.object;
  const obj=item.object.name;
  const idx=item.property;
  const params=fn.params.map(p=>p.name);
  const body=fn.body.body.filter(n=>!n.directive);
  const declaration=body[0];
  const local=body.length===2 && declaration.kind==='const' && declaration.declarations.length===1 &&
    declaration.declarations[0].id.type==='Identifier' && declaration.declarations[0].id.name===obj &&
    declaration.declarations[0].init?.type==='ArrayExpression';
  if(expr.optional || expr.computed || expr.property.type!=='Identifier' || expr.property.name!==s.property ||
     !identifier.test(s.property) || item.optional || !item.computed || item.object.type!=='Identifier' ||
     !identifier.test(obj) || (s.variable && s.variable!==obj) || s.bindingHint ||
     fn.params.some(p=>p.type!=='Identifier') || new Set(params).size!==params.length ||
     body.at(-1)!==stmt || !(local || (body.length===1 && params.includes(obj))))throw Error(mismatch);
  const literal=idx.type==='Literal' && Number.isSafeInteger(idx.value) && idx.value>=0 && idx.value<4294967295;
  const parameter=idx.type==='Identifier' && identifier.test(idx.name) && idx.name!==obj && params.includes(idx.name);
  if(!literal && !parameter)throw Error(mismatch);
  const bracket=code.slice(item.object.end,idx.start);
  const dot=code.slice(item.end,expr.property.start);
  if(!/^\s*\[\s*$/.test(bracket) || !/^\s*\.\s*$/.test(dot))throw Error(mismatch);
  const before=code.slice(stmt.start,stmt.end);
  const after=code.slice(stmt.start,item.object.end)+bracket.replace('[','?.[')+code.slice(idx.start,item.end)+
    dot.replace('.','?.')+code.slice(expr.property.start,stmt.end);
  const updated=code.slice(0,stmt.start)+after+code.slice(stmt.end);
  read(updated,module);
  const patch={kind:'array',obj,before,after,fixed:text.slice(0,start)+updated+text.slice(end)};
  return {...patch,checks:checkGuard(patch,s.property)};
}

// Only modify a direct return inside one top-level named function.
// No generated code or identifiers from the report are inserted into the file.
export function propose(bug,name,text){
  const s=target(bug);
  if(!s||name!==s.file||text.length>limit)throw Error(mismatch);
  const [start,end,module]=scriptRange(text,s);
  const code=text.slice(start,end);
  const line=s.line-(text.slice(0,start).match(/\r\n?|\n/g)||[]).length;
  const program=read(code,module);
  const funcs=program.body.map(n=>n.declaration||n)
    .filter(n=>n.type==='FunctionDeclaration'&&n.id?.name===s.fn&&!n.generator);
  if(funcs.length!==1)throw Error(mismatch);
  const fn=funcs[0];
  if(httpFailure(bug))return httpPatch({program,fn,code,line,bug,module,text,start,end});
  const stmt=fn.body.body.find(n=>n.type==='ReturnStatement'&&n.loc.start.line===line);
  const m=stmt?.argument;
  const json=isJsonFailure(bug);
  if(!stmt||stmt.loc.end.line!==line)throw Error(mismatch);
  const nameError=missingName(bug);
  if(nameError){
    const {target:token,replacement}=parameterEdit(program,fn,stmt,nameError,code);
    const before=code.slice(stmt.start,stmt.end);
    const after=code.slice(stmt.start,token.start)+replacement+code.slice(token.end,stmt.end);
    const updated=code.slice(0,stmt.start)+after+code.slice(stmt.end);
    read(updated,module);
    const patch={kind:'parameter',obj:nameError,replacement,before,after,
      fixed:text.slice(0,start)+updated+text.slice(end)};
    return {...patch,checks:checkGuard(patch)};
  }
  const numberName=numericCall(bug);
  if(numberName){
    // Verify the actual binding in the selected file, independent of the SDK type hint.
    const body=fn.body.body.filter(n=>!n.directive);
    const declaration=body[0];
    const binding=declaration?.declarations?.[0];
    const init=binding?.init;
    const literal=init?.type==='UnaryExpression' && init.operator==='-' ? init.argument : init;
    if(body.length!==2 || body[1]!==stmt || declaration.kind!=='const' ||
       declaration.declarations.length!==1 || binding.id.type!=='Identifier' ||
       binding.id.name!==numberName || literal?.type!=='Literal' || !Number.isFinite(literal.value) ||
       m?.type!=='CallExpression' || m.optional || m.arguments.length ||
       m.callee.type!=='Identifier' || m.callee.name!==numberName ||
       !/^\(\s*\)$/.test(code.slice(m.callee.end,m.end)))throw Error(mismatch);
    const before=code.slice(stmt.start,stmt.end);
    const after=code.slice(stmt.start,m.callee.end)+code.slice(m.end,stmt.end);
    const updated=code.slice(0,stmt.start)+after+code.slice(stmt.end);
    read(updated,module);
    const patch={kind:'number',obj:numberName,before,after,fixed:text.slice(0,start)+updated+text.slice(end)};
    return {...patch,checks:checkGuard(patch)};
  }
  if(!json && m?.type==='MemberExpression' && m.object.type==='MemberExpression'){
    return arrayPatch({fn,stmt,code,module,text,start,end,s});
  }
  if(!json&&(m?.type!=='MemberExpression'||m.computed||m.object.type!=='Identifier'||
     m.property.type!=='Identifier'||m.property.name!==s.property||
     (s.variable&&s.variable!==m.object.name)))throw Error(mismatch);
  checkBindings(program,fn,json);
  const obj=json?jsonInput(m):m.object.name;
  const bound=fn.params.some(p=>p.type==='Identifier'&&p.name===obj)||
    fn.body.body.some(n=>n.type==='VariableDeclaration'&&n.end<=stmt.start&&
      n.declarations.some(d=>d.id.type==='Identifier'&&d.id.name===obj));
  if(!bound||!identifier.test(obj))throw Error(mismatch);
  const at=start+stmt.start;
  const indent=text.slice(text.lastIndexOf('\n',at-1)+1,at);
  if(!/^[ \t]*$/.test(indent))throw Error(mismatch);
  const nl=text.includes('\r\n')?'\r\n':'\n';
  function checked(patch){
    return {...patch,checks:checkGuard(patch,s.property)};
  }
  if(json){
    const before=code.slice(stmt.start,stmt.end);
    const lines=['try {','  '+before,'} catch (error) {',
      '  if (!(error instanceof SyntaxError)) throw error;',
      '  window.alert("Invalid data. Please try again.");','  return;','}'];
    const replacement=lines.join(nl+indent);
    read(code.slice(0,stmt.start)+replacement+code.slice(stmt.end),module);
    return checked({kind:'json',before,after:lines.join('\n'),obj,
      fixed:text.slice(0,at)+replacement+text.slice(start+stmt.end)});
  }
  const add=['if ('+obj+' == null) {','  window.alert("Data unavailable. Please try again.");','  return;','}'];
  const insertion=add.join(nl+indent)+nl+indent;
  read(code.slice(0,stmt.start)+insertion+code.slice(stmt.start),module);
  const before=code.slice(stmt.start,stmt.end);
  return checked({before,after:[...add,before].join('\n'),fixed:text.slice(0,at)+insertion+text.slice(at),obj});
}

export const example='function checkout(product) {\n  return product.price;\n}\n';
export function demo(){
  return propose({source:{file:'checkout.js',line:2,fn:'checkout',variable:'product',property:'price'},
    errorMessage:"Cannot read properties of null (reading 'price')"},'checkout.js',example);
}
