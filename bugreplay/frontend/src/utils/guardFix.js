import {parse} from 'acorn';
import {parse as html} from 'parse5';

export const limit = 512 * 1024;
const mismatch = 'The file and report do not match a supported return statement. Check the filename, line and function.';
const identifier = /^[a-zA-Z_$][\w$]{0,47}$/;
export function target(bug){
  const s=bug.source;
  const error=String(bug.errorMessage||'').match(/Cannot read properties of (?:null|undefined) \(reading ['"]([\w$]+)['"]\)/);
  if(!error || !s || s.property!==error[1] || !identifier.test(s.fn||'') ||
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

// Only modify a direct return inside one top-level named function.
// No generated code or identifiers from the report are inserted into the file.
export function propose(bug,name,text){
  const s=target(bug);
  if(!s||name!==s.file||text.length>limit)throw Error(mismatch);
  const [start,end,module]=scriptRange(text,s);
  const code=text.slice(start,end);
  const line=s.line-(text.slice(0,start).match(/\r\n?|\n/g)||[]).length;
  const funcs=read(code,module).body.map(n=>n.declaration||n)
    .filter(n=>n.type==='FunctionDeclaration'&&n.id?.name===s.fn&&!n.generator);
  if(funcs.length!==1)throw Error(mismatch);
  const fn=funcs[0];
  const stmt=fn.body.body.find(n=>n.type==='ReturnStatement'&&n.loc.start.line===line);
  const m=stmt?.argument;
  if(m?.type!=='MemberExpression'||m.computed||m.object.type!=='Identifier'||
     m.property.type!=='Identifier'||m.property.name!==s.property||
     (s.variable&&s.variable!==m.object.name)||stmt.loc.end.line!==line)throw Error(mismatch);
  const obj=m.object.name;
  const bound=fn.params.some(p=>p.type==='Identifier'&&p.name===obj)||
    fn.body.body.some(n=>n.type==='VariableDeclaration'&&n.end<=stmt.start&&
      n.declarations.some(d=>d.id.type==='Identifier'&&d.id.name===obj));
  if(!bound||!identifier.test(obj))throw Error(mismatch);
  const at=start+stmt.start;
  const indent=text.slice(text.lastIndexOf('\n',at-1)+1,at);
  if(!/^[ \t]*$/.test(indent))throw Error(mismatch);
  const nl=text.includes('\r\n')?'\r\n':'\n';
  const add=['if ('+obj+' == null) {','  window.alert("Data unavailable. Please try again.");','  return;','}'];
  const insertion=add.join(nl+indent)+nl+indent;
  read(code.slice(0,stmt.start)+insertion+code.slice(stmt.start),module);
  const before=code.slice(stmt.start,stmt.end);
  return {before,after:[...add,before].join('\n'),fixed:text.slice(0,at)+insertion+text.slice(at),obj};
}

export const example='function checkout(product) {\n  return product.price;\n}\n';
export function demo(){
  return propose({source:{file:'checkout.js',line:2,fn:'checkout',variable:'product',property:'price'},
    errorMessage:"Cannot read properties of null (reading 'price')"},'checkout.js',example);
}
