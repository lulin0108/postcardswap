const assert=require('node:assert/strict')
const mock=require('./mock-desk.cjs')
const kv=require('./mock-kv.cjs')
const origin='https://ps.test'
const token='test-admin-'.repeat(4)
const permit={publish:true,consent:true,policy:'public-v2'}
const image=new Uint8Array([255,216,255,224,0,0,255,217])
const raw={place:'Test town',from:'A',to:'Confidential',date:'15 JAN',note:'Sunny.',stamp:2}
;(async()=>{
 const {default:worker}=await import('../worker.mjs')
 const {desk,limits}=await import('../safety-desk.mjs')
 const {classify,moderate}=await import('../moderation.mjs')
 const env={CARDS:kv(),SAFETY:await mock(),CARD_LIMIT:{async limit(){return {success:true}}}}
 const call=(path,data,auth,ctx)=>worker.fetch(new Request(origin+'/api/'+path,{
  method:data?'POST':'GET',headers:{Origin:origin,...(auth?{Authorization:'Bearer '+auth}:{})},
  ...(data?{body:JSON.stringify(data)}:{})
 }),env,ctx)
 const json=async(p,d,a)=>(await call(p,d,a)).json()
 const queue=()=>json('admin/queue',null,token)
 const resolve=(id,decision)=>call('admin/'+id+'/resolve',{decision},token)
 const upload=(extra={})=>worker.fetch(new Request(origin+'/api/cards',{method:'POST',headers:{Origin:origin,
  'Content-Type':'image/jpeg','Content-Length':String(image.length),'X-Card':encodeURIComponent(JSON.stringify(raw)),...extra},body:image}),env)
 const stampMeta=stamp=>({'X-Card':encodeURIComponent(JSON.stringify({...raw,stamp}))})
 const make=async(stamp=raw.stamp)=>{
  const created=await upload(stampMeta(stamp))
  assert.equal(created.status,201)
  const {key,ownerToken}=await created.json(),path='cards/'+key
  return {key,ownerToken,path,manage:(action,data={})=>json(path+'/'+action,data,ownerToken)}
 }
 assert.equal((await call('admin/queue')).status,503)
 env.ADMIN_TOKEN=token
 assert.equal((await call('admin/queue')).status,401)
 assert.equal((await call('admin/queue',null,'wrong')).status,401)
 env.TURNSTILE_SECRET_KEY='secret'
 assert.equal((await upload()).status,503)
 env.TURNSTILE_SITE_KEY='site'
 assert.equal((await upload()).status,403)
 let answer={success:true,action:'upload',hostname:'ps.test'}
 const real=global.fetch
 global.fetch=async()=>Response.json(answer)
 const headers={'X-Turnstile-Token':'test'}
 answer.hostname='wrong.example';assert.equal((await upload(headers)).status,403)
 answer.hostname='ps.test';answer.action='unrelated';assert.equal((await upload(headers)).status,403)
 answer.action='upload';answer.success=false;assert.equal((await upload(headers)).status,403)
 assert.equal((await queue()).quota.cards,0)
 assert(!JSON.stringify(await json('status')).includes('secret'))
 global.fetch=real
 delete env.TURNSTILE_SECRET_KEY;delete env.TURNSTILE_SITE_KEY
 const quiet=await make()
 assert.equal((await queue()).items.length,0)
 assert.equal((await call('admin/'+quiet.key,null,token)).status,404)
 assert.equal((await quiet.manage('visibility',permit)).review,'pending')
 let list=(await queue()).items
 assert.equal(list[0].reason,'ai_unavailable')
 assert.equal((await quiet.manage('visibility',{publish:false})).review,'private')
 assert.equal((await resolve(list[0].id,'approve')).status,404)
 let calls=0,overrides={}
 env.AI={async run(model,data){
   calls++
   assert.equal(model,'@cf/cloudflare/clef-flash')
   assert.equal(data.images.length,1)
   assert.deepEqual(Buffer.from(data.images[0].base64,'base64'),Buffer.from(image))
   assert(!('to' in data.state))
   assert(!JSON.stringify(data).includes('Confidential'))
   return mock.scores(data.questions,overrides)
 }}
 const approved=await make()
 assert.equal(calls,0)
 const pub=await approved.manage('visibility',permit)
 assert.equal(pub.review,'approved');assert(pub.gallery)
 assert.deepEqual(await approved.manage('visibility',permit),pub)
 assert.equal(calls,1)
 assert.equal((await call('gallery/'+pub.gallery+'/report',{reason:'wrong'})).status,400)
 const abuse='gallery/'+pub.gallery+'/report'
 await Promise.all([json(abuse,{reason:'violence'}),json(abuse,{reason:'violence'})])
 assert.deepEqual((await json('gallery')).ids,[])
 assert.equal((await approved.manage('status')).review,'pending')
 list=(await queue()).items
 assert.equal(list.length,1)
 assert.equal(list[0].kind,'report')
 assert(!JSON.stringify(list).includes(approved.key))
 const ticket=list[0].id
 assert.equal((await call('admin/'+ticket,null,approved.ownerToken)).status,401)
 const details=await json('admin/'+ticket,null,token)
 assert(!details.to&&!details.ownerHash&&!details.ownerToken)
 assert.equal((await call('admin/'+ticket+'/media',null,token)).status,200)
 assert.equal((await resolve(ticket,'approve')).status,400)
 assert.equal((await resolve(ticket,'dismiss')).status,200)
 assert.deepEqual((await json('gallery')).ids,[pub.gallery])
 assert.equal((await call('admin/'+ticket,null,token)).status,404)
 const cached=await env.CARDS.get(approved.path)
 await json(approved.path+'/report',{reason:'harassment'})
 assert.equal((await resolve((await queue()).items[0].id,'remove')).status,200)
 assert.equal((await call(approved.path)).status,404)
 await env.CARDS.put(approved.path,cached)
 assert.equal((await call(approved.path)).status,404,'cached data blocked')
 assert.equal((await call('gallery/'+pub.gallery+'/media')).status,404)
 overrides={violence:0.98}
 const bad=await make()
 assert.equal((await bad.manage('visibility',permit)).review,'rejected')
 assert.equal((await call(bad.path)).status,200)
 assert.deepEqual((await json('gallery')).ids,[])
 overrides={privacy:0.4}
 const maybe=await make()
 assert.equal((await maybe.manage('visibility',permit)).review,'pending')
 const review=(await queue()).items[0]
 assert.equal(review.reason,'privacy')
 assert.equal((await resolve(review.id,'reject')).status,200)
 assert.equal((await maybe.manage('status')).review,'rejected')
 let release,started
 const startedPromise=new Promise(ok=>started=ok)
 env.AI.run=(model,data)=>new Promise(ok=>{release=()=>ok(mock.scores(data.questions));started()})
 const race=await make()
 const waiting=race.manage('visibility',permit)
 await startedPromise
 await race.manage('visibility',{publish:false})
 release();assert.equal((await waiting).review,'private')
 assert.deepEqual((await json('gallery')).ids,[])

 // Production calls receive a real waitUntil context. Hold the model open so
 // the test can verify private delivery before any public decision exists.
 for(const invalid of [-1,16,3.5,'15'])assert.equal((await upload(stampMeta(invalid))).status,400)
 const tasks=[],ctx={waitUntil(task){tasks.push(task)}}
 const apply=(card,data=permit)=>call(card.path+'/visibility',data,card.ownerToken,ctx)
 const checking={review:'pending',gallery:null,checking:true}
 const blockAI=()=>{
  const gate=Promise.withResolvers()
  env.AI.run=async(model,data)=>{await gate.promise;return mock.scores(data.questions)}
  return gate.resolve
 }
 const first=await make(15)
 assert.equal((await apply(first,{publish:true,policy:'public-v2'})).status,400)
 assert.equal(tasks.length,0)
 const allowFirst=blockAI()
 const [a,b]=await Promise.all([apply(first),apply(first)])
 assert.deepEqual([a.status,b.status].sort(),[200,202])
 assert.deepEqual(await a.json(),checking)
 assert.deepEqual(await b.json(),checking)
 assert.equal(tasks.length,1)
 assert.equal((await json(first.path)).stamp,15)
 assert.equal((await call(first.path+'/media')).status,200)
 assert.deepEqual(await first.manage('status'),checking)
 assert.equal((await call(first.path+'/status',{})).status,403)
 assert.deepEqual((await json('gallery')).ids,[])
 assert.deepEqual((await queue()).items,[])
 allowFirst()
 await tasks.shift()
 const live=await first.manage('status')
 assert.equal(live.review,'approved')
 assert.deepEqual((await json('gallery')).ids,[live.gallery])
 assert.equal((await json('gallery/'+live.gallery)).stamp,15)
 await first.manage('visibility',{publish:false})

 // Completion after cancellation, full removal or a manual decision must not
 // recreate a public card. Simulate an interrupted task without sleeping.
 for(const action of ['withdraw','revoke','manual']){
  const card=await make(),unblock=blockAI()
  assert.equal((await apply(card)).status,202)
  if(action==='withdraw')await card.manage('visibility',{publish:false})
  if(action==='revoke')await card.manage('revoke')
  if(action==='manual'){
   env.SAFETY.db.prepare('UPDATE records SET requested=? WHERE k=?').run(Date.now()-46000,card.key)
   assert.deepEqual(await card.manage('status'),{review:'pending',gallery:null})
   const pending=(await queue()).items[0]
   assert.equal(pending.reason,'ai_unavailable')
   assert.equal((await resolve(pending.id,'reject')).status,200)
  }
  unblock()
  await tasks.shift()
  assert.deepEqual((await json('gallery')).ids,[])
  if(action==='revoke')assert.equal((await call(card.path)).status,404)
  else assert.equal((await card.manage('status')).review,action==='manual'?'rejected':'private')
 }
 const outage=await make()
 env.AI.run=async()=>{throw Error('Model unavailable')}
 assert.equal((await apply(outage)).status,202)
 await tasks.shift()
 assert.deepEqual(await outage.manage('status'),{review:'pending',gallery:null})
 assert.equal((await queue()).items[0].reason,'ai_unavailable')
 assert.equal((await call(outage.path)).status,200)
 assert.deepEqual((await json('gallery')).ids,[])

 // Fetch independent layers concurrently; completion order cannot change
 // which image is screened or permit a partially missing layer to pass.
 const layers=new Map(),imagesSeen=[]
 const layered={CARDS:{get(path){const p=Promise.withResolvers();layers.set(path,p);return p.promise}},
  AI:{async run(model,data){imagesSeen.push(data.images);return mock.scores(data.questions)}}}
 const screen=()=>moderate(layered,'test',{type:'image/jpeg',ink:true,overlay:true})
 const check=screen()
 assert.deepEqual([...layers.keys()],['media/test','back/test','front/test'])
 const png=marker=>Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,0,73,69,78,68,0,0,0,marker]).buffer
 layers.get('front/test').resolve(png(1))
 layers.get('back/test').resolve(png(2))
 layers.get('media/test').resolve(image.buffer)
 assert.equal((await check).verdict,'approved')
 assert.deepEqual(imagesSeen[0].map(x=>Buffer.from(x.base64,'base64').at(-1)),[217,2,1])
 for(const value of [null,new ArrayBuffer(4*1024*1024+1)]){
  const held=screen()
  layers.get('media/test').resolve(value)
  layers.get('back/test').resolve(png(2))
  layers.get('front/test').resolve(png(1))
  assert.equal((await held).verdict,'pending')
 }
 assert.equal(imagesSeen.length,1)
 assert.equal(classify({answers:{violence:0}}).verdict,'pending')
 const quota={SAFETY:await mock()}
 const reservations=await Promise.all(Array.from({length:limits.maxCards+5},(_,i)=>desk(quota,'reserve',{key:String(i),video:false,bytes:128})))
 assert.equal(reservations.filter(x=>x.ok).length,limits.maxCards)
 assert.equal(reservations.filter(x=>x.limit==='daily').length,5)
 quota.SAFETY.db.exec("UPDATE totals SET day='2000-01-01'")
 assert.equal((await desk(quota,'reserve',{key:'tomorrow',video:false,bytes:limits.maxBytes})).ok,true)
 assert.equal((await desk(quota,'reserve',{key:'tomorrow2',video:false,bytes:1})).limit,'daily')
 quota.SAFETY.db.exec("UPDATE totals SET stored=800000000,day='2000-01-01'")
 assert.equal((await desk(quota,'reserve',{key:'full',video:false,bytes:1})).limit,'storage')
 console.log('Verification, stamps, asynchronous AI, private delivery, concurrent layers, reports, admin isolation, takedown and quotas OK')
})().catch(e=>{console.error(e);process.exit(1)})
