// Dedicated collection: never include account credentials in project or report responses.
const mongoose=require('mongoose');
const {db}=require('../db');
const memory=new Map();
const collection=()=>db.getMode()==='mongo'?mongoose.connection.collection('fixSettings'):null;
let indexing;
function save(key,data){
  if(memory.size>10000)throw Error('Local preview limit reached');
  memory.set(key,structuredClone({...data,_id:key}));
}
async function get(key){
  const c=collection();
  const row=c?await c.findOne({_id:key}):structuredClone(memory.get(key));
  if(row?.expires && row.expires<=new Date()){await remove(key);return null;}
  return row;
}
async function put(key,data){
  const c=collection();
  if(!c)return save(key,data);
  if(data.expires){
    indexing??=c.createIndex({expires:1},{expireAfterSeconds:0});
    await indexing;
  }
  await c.replaceOne({_id:key},{...data,_id:key},{upsert:true});
}
async function remove(key){
  const c=collection();
  if(c)await c.deleteOne({_id:key});else memory.delete(key);
}
async function insert(key,data){
  const c=collection();
  if(!c){if(memory.has(key))return false;save(key,data);return true;}
  try{await c.insertOne({...data,_id:key});return true;}
  catch(e){if(e.code===11000)return false;throw e;}
}
async function replace(key,revision,data){
  const c=collection();
  if(!c){if(memory.get(key)?.revision!==revision)return false;save(key,data);return true;}
  return (await c.replaceOne({_id:key,revision},{...data,_id:key})).matchedCount===1;
}
module.exports={get,put,remove,insert,replace};
