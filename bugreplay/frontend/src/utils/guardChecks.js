import {parse} from 'acorn';

// Interpret only the operations emitted by the supported browser fixes. No eval,
// dynamic imports, source-defined callbacks, network or access to real globals.
function expect(value) {
  if (!value) throw Error('Guard checks failed. Review this change manually.');
}

function statements(text, allowAwaitOutsideFunction=false) {
  return parse(text, {ecmaVersion:'latest', allowReturnOutsideFunction:true, allowAwaitOutsideFunction}).body;
}

const named = (node, name) => node?.type === 'Identifier' && node.name === name;
const method = (node, object, name) => node?.type === 'MemberExpression' &&
  !node.computed && !node.optional && named(node.object,object) && named(node.property,name);

function operation(stmt, json, input, key) {
  expect(stmt?.type === 'ReturnStatement');
  const expr = stmt.argument;
  if (!json) {
    expect(method(expr,input,key));
    // The key is a data property on a synthetic null-prototype object.
    return value => value[key];
  }
  expect(expr?.type === 'CallExpression' && !expr.optional && method(expr.callee,'JSON','parse')
    && expr.arguments.length === 1 && named(expr.arguments[0],input));
  return value => JSON.parse(value);
}

function fallback(body) {
  const call = body[0]?.expression;
  expect(body.length === 2 && body[0].type === 'ExpressionStatement' &&
    call?.type === 'CallExpression' && !call.optional && method(call.callee,'window','alert') &&
    call.arguments.length === 1 && call.arguments[0].type === 'Literal' &&
    typeof call.arguments[0].value === 'string' && call.arguments[0].value.trim() &&
    body[1].type === 'ReturnStatement' && body[1].argument === null);
  return alerts => { alerts.push(call.arguments[0].value); };
}

function guarded(body, json, input, key) {
  const first = body[0];
  if (!json) {
    const test = first?.test;
    expect(body.length === 2 && first.type === 'IfStatement' && !first.alternate &&
      test.type === 'BinaryExpression' && test.operator === '==' && named(test.left,input) &&
      test.right.type === 'Literal' && test.right.value === null && first.consequent.type === 'BlockStatement');
    const stop = fallback(first.consequent.body);
    const read = operation(body[1],false,input,key);
    return (value,alerts) => value == null ? stop(alerts) : read(value);
  }
  expect(body.length === 1 && first.type === 'TryStatement' && !first.finalizer &&
    first.block.body.length === 1 && named(first.handler?.param,'error'));
  const read = operation(first.block.body[0],true,input,key);
  const [condition,...rest] = first.handler.body.body;
  const test = condition?.test;
  expect(condition?.type === 'IfStatement' && !condition.alternate &&
    test.type === 'UnaryExpression' && test.operator === '!' &&
    test.argument.type === 'BinaryExpression' && test.argument.operator === 'instanceof' &&
    named(test.argument.left,'error') && named(test.argument.right,'SyntaxError') &&
    condition.consequent.type === 'ThrowStatement' && named(condition.consequent.argument,'error'));
  const stop = fallback(rest);
  return (value,alerts) => {
    try { return read(value); }
    catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      return stop(alerts);
    }
  };
}

export function checkGuard({before,after,obj,kind,replacement}, key) {
  const json = kind === 'json';
  const original = statements(before,kind==='http');
  expect(original.length === 1);
  if (kind==='array') {
    const next=statements(after);
    expect(original[0].type==='ReturnStatement' && next.length===1 && next[0].type==='ReturnStatement' &&
      next[0].argument?.type==='ChainExpression');
    function indexed(expr,optional){
      expect(expr?.type==='MemberExpression' && !expr.computed && expr.optional===optional && named(expr.property,key));
      const item=expr.object;
      expect(item.type==='MemberExpression' && item.computed && item.optional===optional && named(item.object,obj));
      return item.property;
    }
    const prior=indexed(original[0].argument,false);
    const current=indexed(next[0].argument.expression,true);
    expect((prior.type==='Literal' && Number.isSafeInteger(prior.value) && prior.value>=0 &&
      current.type==='Literal' && prior.value===current.value) ||
      (prior.type==='Identifier' && named(current,prior.name)));
    const index=prior.type==='Literal'?prior.value:1;
    const list=value=>({__proto__:null,[index]:value});
    const read=items=>items?.[index]?.[key];
    for(const input of [null,undefined,[],list(null),list(undefined)]){
      let reproduced=false;
      try { void input[index][key]; } catch(error){ reproduced=error instanceof TypeError; }
      expect(reproduced && read(input)===undefined);
    }
    for(const value of [0,false,'',null,125]){
      const input=list({__proto__:null,[key]:value});
      expect(read(input)===input[index][key]);
    }
    return Object.freeze({kind,total:10});
  }
  if (kind==='http') {
    const awaited=original[0].argument?.type==='AwaitExpression';
    const read=stmt=>{
      const arg=stmt?.argument;
      const call=awaited && arg?.type==='AwaitExpression'?arg.argument:arg;
      return stmt?.type==='ReturnStatement' && (arg?.type==='AwaitExpression')===awaited &&
        call?.type==='CallExpression' && !call.optional && !call.arguments.length && method(call.callee,obj,'json');
    };
    const body=statements(after,true);
    const guard=body[0];
    expect(read(original[0]) && body.length===2 && read(body[1]) && guard.type==='IfStatement' &&
      !guard.alternate && guard.test.type==='UnaryExpression' && guard.test.operator==='!' &&
      method(guard.test.argument,obj,'ok') && guard.consequent.type==='BlockStatement');
    const stop=fallback(guard.consequent.body);
    const samples=[200,201,400,404,429,500,503];
    for(const status of samples){
      const alerts=[];
      let reads=0;
      const response={ok:status>=200 && status<300,json(){reads++;return 0;}};
      const value=!response.ok?stop(alerts):response.json();
      expect(status<300 ? value===0 && reads===1 && !alerts.length :
        value===undefined && !reads && alerts.length===1);
    }
    return Object.freeze({kind,total:samples.length});
  }
  if (kind==='parameter') {
    const next=statements(after);
    expect(next.length===1 && original[0].type==='ReturnStatement' && next[0].type==='ReturnStatement');
    const operand=stmt=>{
      const expr=stmt.argument;
      if(expr?.type==='BinaryExpression')return [expr.left,expr.right];
      return [expr];
    };
    const old=operand(original[0]);
    const index=old.findIndex(n=>named(n,obj));
    expect(index>=0 && replacement!==obj && named(operand(next[0])[index],replacement));
    expect(after===before.slice(0,old[index].start)+replacement+before.slice(old[index].end));
    return Object.freeze({kind,total:2});
  }
  if (kind==='number') {
    const call=original[0].argument;
    const next=statements(after);
    expect(original[0].type==='ReturnStatement' && call?.type==='CallExpression' &&
      !call.optional && named(call.callee,obj) && call.arguments.length===0 &&
      next.length===1 && next[0].type==='ReturnStatement' && named(next[0].argument,obj));
    return Object.freeze({kind:'number',total:2});
  }
  const prior = operation(original[0],json,obj,key);
  const next = guarded(statements(after),json,obj,key);
  const invalid = json ? ['{"items":','[1,]','<html>'] : [null,undefined];
  const valid = json ? ['0','false','null','""','[]','{"items":[1]}'] :
    [0,false,'',125].map(value => ({__proto__:null,[key]:value}));
  for (const input of invalid) {
    let reproduced = false;
    try { prior(input); } catch (e) { reproduced = e instanceof (json ? SyntaxError : TypeError); }
    const alerts = [];
    expect(reproduced && next(input,alerts) === undefined && alerts.length === 1);
  }
  for (const input of valid) {
    const alerts = [];
    expect(JSON.stringify(next(input,alerts)) === JSON.stringify(prior(input)) && !alerts.length);
  }
  return Object.freeze({
    total:invalid.length + valid.length,
    recovered:json ? 'Truncated JSON, trailing comma and HTML' : 'Null and undefined inputs',
    preserved:json ? 'Zero, false, null, empty string, array and object' : 'Zero, false, empty string and positive number'
  });
}
