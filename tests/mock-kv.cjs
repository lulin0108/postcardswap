// Emulate the KV methods and return types used by the Worker.
const assert=require('node:assert/strict')
module.exports=function mockKV(memory=new Map()){
 return {
  memory,
  async put(k,d){
   assert(typeof d==='string'||d instanceof ArrayBuffer)
   const v=await new Response(d).arrayBuffer()
   assert(v.byteLength<=25*1024*1024)
   memory.set(k,v)
  },
  async get(k,type='text'){
   assert(['text','json','stream','arrayBuffer'].includes(type))
   if(!memory.has(k))return null
   const body=new Response(memory.get(k))
   return type==='stream'?body.body:body[type]()
  },
  async delete(k){memory.delete(k)},
  async list({prefix,limit}){
   const keys=[...memory.keys()].filter(k=>k.startsWith(prefix)).sort()
   return {keys:keys.slice(0,limit).map(name=>({name})),list_complete:keys.length<=limit}
  }
 }
}
