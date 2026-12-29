// Node 22.13+ SQLite implements the queries used by the real Durable Object.
const {DatabaseSync}=require('node:sqlite')
module.exports=async function mockDesk(){
 const {SafetyDesk}=await import('../safety-desk.mjs')
 const db=new DatabaseSync(':memory:')
 const storage={sql:{exec(sql,...args){
   const rows=db.prepare(sql).all(...args)
   return {toArray:()=>rows}
 }},transactionSync(fn){
   db.exec('BEGIN')
   try{const result=fn();db.exec('COMMIT');return result}
   catch(e){db.exec('ROLLBACK');throw e}
 }}
 const obj=new SafetyDesk({storage})
 return {db,idFromName:name=>name,get:()=>({fetch:(url,init)=>obj.fetch(new Request(url,init))})}
}
module.exports.scores=(questions,overrides={})=>({
 answers:Object.fromEntries(Object.keys(questions).map(k=>[k,{type:'noul',noul:overrides[k]??0.01}]))
})
