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

export function target(bug){
  const s=bug.source;
  const error=String(bug.errorMessage||'').match(/Cannot read properties of (?:null|undefined) \(reading ['"]([\w$]+)['"]\)/);
  if(!s || (!numericCall(bug)&&!isJsonFailure(bug)&&(!error||s.property!==error[1])) || !identifier.test(s.fn||'') ||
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

function checkBindings(program,fn,json){
  const reserved=new Set(json?['JSON','SyntaxError','window']:['window']);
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
  const stmt=fn.body.body.find(n=>n.type==='ReturnStatement'&&n.loc.start.line===line);
  const m=stmt?.argument;
  const json=isJsonFailure(bug);
  if(!stmt||stmt.loc.end.line!==line)throw Error(mismatch);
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
