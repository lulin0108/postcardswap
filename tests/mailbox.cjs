const assert=require('node:assert/strict')
const mock=require('./mock-desk.cjs')
const kv=require('./mock-kv.cjs')
const origin='https://ps.test'
const image=new Uint8Array([255,216,255,224,0,0,255,217])
const card={place:'Paris',from:'A',to:'Private recipient',date:'31 DEC',note:'Snow.',stamp:15}
const permit={publish:true,consent:true,policy:'public-v2'}
;(async()=>{
 const {default:worker}=await import('../worker.mjs')
 let limited=false
 const env={CARDS:kv(),SAFETY:await mock(),ADMIN_TOKEN:'test-admin-'.repeat(4),POST_KEY:'legacy',
  AI:{async run(model,data){return mock.scores(data.questions)}},
  CARD_LIMIT:{async limit({key}){return {success:!limited||!key.startsWith('deliver:')}}}}
 const db=env.SAFETY.db
 const call=(path,data,auth,site=origin)=>worker.fetch(new Request(origin+'/api/'+path,{
  method:data?'POST':'GET',headers:{Origin:site,...(auth?{Authorization:'Bearer '+auth}:{})},
  ...(data?{body:JSON.stringify(data)}:{})
 }),env)
 const json=async(...args)=>{
  const res=await call(...args)
  assert.equal(res.status,200)
  assert.equal(res.headers.get('Cache-Control'),'no-store')
  return res.json()
 }
 async function make(){
  const res=await worker.fetch(new Request(origin+'/api/cards',{method:'POST',headers:{Origin:origin,
   'Content-Type':'image/jpeg','Content-Length':String(image.length),'X-Card':encodeURIComponent(JSON.stringify(card))},body:image}),env)
  assert.equal(res.status,201)
  const {key,ownerToken:token}=await res.json(),path='cards/'+key
  return {key,path,token,inbox:()=>json(path+'/replies',{},token),
   manage:(action,data={})=>json(path+'/'+action,data,token),
   send:target=>call(path+'/deliver',{parent:target.key,consent:true},token)}
 }
 const dismiss=async decision=>{
  const {items}=await json('admin/queue',null,env.ADMIN_TOKEN)
  assert.equal(items.length,1)
  assert.equal(items[0].kind,'report')
  return json('admin/'+items[0].id+'/resolve',{decision},env.ADMIN_TOKEN)
 }
 const parent=await make(),other=await make(),reply=await make()
 const mail=parent.path+'/replies',send=reply.path+'/deliver'
 const data={parent:parent.key,consent:true}
 assert.deepEqual(await parent.inbox(),{replies:[]})
 for(const auth of [null,other.token,env.POST_KEY,env.ADMIN_TOKEN]){
  assert.equal((await call(mail,{},auth)).status,403)
  assert.equal((await call(send,data,auth)).status,403)
 }
 assert.equal((await call(mail,null,parent.token)).status,404)
 assert.equal((await call(send,data,reply.token,'https://other.test')).status,403)
 for(const invalid of [{},{parent:parent.key},{...data,consent:'true'},{...data,parent:'abc'},{...data,parent:[parent.key]}])
  assert.equal((await call(send,invalid,reply.token)).status,400)
 assert.equal((await reply.send(reply)).status,400)
 assert.equal((await reply.send({key:'a'.repeat(32)})).status,404)
 const legacy={key:'b'.repeat(32)}
 await env.CARDS.put('cards/'+legacy.key,JSON.stringify(card))
 assert.equal((await call('cards/'+legacy.key+'/deliver',data,env.POST_KEY)).status,403)
 assert.equal((await call('cards/'+legacy.key+'/replies',{},env.POST_KEY)).status,403)
 assert.equal((await reply.send(legacy)).status,404)
 const pub=await parent.manage('visibility',permit)
 assert(pub.gallery)
 assert.equal((await reply.send({key:pub.gallery})).status,404)
 assert.equal((await call('gallery/'+pub.gallery+'/replies',{},parent.token)).status,405)
 assert.equal((await call('gallery/'+pub.gallery+'/deliver',data,parent.token)).status,405)
 assert.equal((await call('cards/'+pub.gallery+'/replies',{},parent.token)).status,404)
 assert.deepEqual(await parent.inbox(),{replies:[]})

 // Shared read links and even the reply's own management endpoint carry no inbox data.
 limited=true
 assert.equal((await reply.send(parent)).status,429)
 limited=false
 const start=Date.now()
 const sent=await Promise.all([reply.send(parent),reply.send(parent)])
 for(const res of sent)assert.deepEqual(await res.json(),{delivered:true})
 const first=await parent.inbox()
 const at=first.replies[0].at
 assert(Number.isSafeInteger(at)&&at>=start&&at<=Date.now())
 assert.deepEqual(first,{replies:[{key:reply.key,at}]})
 assert.deepEqual(await reply.inbox(),{replies:[]})
 assert.deepEqual(await other.inbox(),{replies:[]})
 limited=true
 assert.equal((await reply.send(parent)).status,200)
 limited=false
 assert.deepEqual(await parent.inbox(),first)
 assert.equal((await reply.send(other)).status,409)
 for(const out of [await json(parent.path),await json(reply.path),await json('gallery/'+pub.gallery),
  await json('gallery'),await parent.manage('status'),await reply.manage('status')]){
  for(const secret of [parent.key,reply.key,parent.token,reply.token])assert(!JSON.stringify(out).includes(secret))
 }
 const race=await make()
 const both=await Promise.all([race.send(parent),race.send(other)])
 assert.deepEqual(both.map(r=>r.status).sort(),[200,409])
 const winner=both[0].ok?parent:other
 assert.equal((await winner.inbox()).replies[0].key,race.key)
 await race.manage('revoke')
 assert.deepEqual(await parent.inbox(),first)
 assert.deepEqual(await other.inbox(),{replies:[]})

 // Public display is independent of private delivery. Reports hide either
 // end immediately, and only a dismissed complaint can restore that link.
 await parent.manage('visibility',{publish:false})
 assert.deepEqual(await parent.inbox(),first)
 for(const target of [parent,reply]){
  await json(target.path+'/report',{reason:'spam'})
  assert.deepEqual(await parent.inbox(),{replies:[]})
  assert.equal((await reply.send(parent)).status,404)
  await dismiss('dismiss')
  assert.deepEqual(await parent.inbox(),first)
 }
 await json(reply.path+'/report',{reason:'other'})
 await dismiss('remove')
 assert.deepEqual(await parent.inbox(),{replies:[]})
 assert.equal((await reply.send(parent)).status,404)
 const follower=await make(),stored=await env.CARDS.get(parent.path)
 assert.equal((await follower.send(parent)).status,200)
 await parent.manage('revoke')
 await env.CARDS.put(parent.path,stored) // stale KV must never restore access
 assert.equal((await call(mail,{},parent.token)).status,404)
 assert.equal((await other.send(parent)).status,404)
 assert.equal((await follower.send(other)).status,409)
 assert.equal(db.prepare('SELECT count(*) AS n FROM deliveries WHERE parent=?').get(parent.key).n,0)

 // Span two simulated days; the per-inbox cap is independent of upload quotas.
 const batch=[]
 for(let i=0;i<51;i++){
  if(i===25)db.exec("UPDATE totals SET day='2000-01-01'")
  const newReply=await make()
  assert.equal((await newReply.send(other)).status,i<50?200:429)
  batch.push(newReply)
 }
 assert.equal((await batch[0].send(other)).status,200)
 assert.deepEqual((await other.inbox()).replies.map(r=>r.key),batch.slice(0,50).reverse().map(r=>r.key))
 await batch[0].manage('revoke')
 assert.equal((await batch[50].send(other)).status,200)
 assert.equal((await other.inbox()).replies.length,50)
 console.log('Mailbox OK: opt-in, owner access, redaction, retries, races, moderation, removal, limits')
})().catch(e=>{console.error(e);process.exitCode=1})
