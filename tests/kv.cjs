const assert=require('node:assert/strict')
const mock=require('./mock-kv.cjs')
const fs=require('node:fs')
process.chdir(require('node:path').resolve(__dirname,'..'))
;(async()=>{
 const cfg=JSON.parse(fs.readFileSync('wrangler.jsonc','utf8'))
 assert.deepEqual(cfg.kv_namespaces.map(x=>x.binding),['CARDS'])
 assert(!cfg.r2_buckets)
 const worker=(await import('../worker.mjs')).default
 assert.deepEqual(cfg.ratelimits[0].simple,{limit:4,period:60})
 assert.equal(cfg.ratelimits[0].name,'CARD_LIMIT')
 let allow=true
 const kv=mock(),env={SAFETY:await require("./mock-desk.cjs")(),CARDS:kv,CARD_LIMIT:{async limit({key}){
  assert.match(key,/^create:[0-9a-f]{64}$/)
  return {success:allow}
 }}}
 const origin='https://ps.test',auth={Origin:origin}
 const send=(p,init)=>worker.fetch(new Request(origin+'/api/'+p,init),env)
 const post=(p,data,token=ownerToken)=>send(p,{method:'POST',headers:{...auth,...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(data)})
 const meta={place:'Fuzhou',date:'15 DEC',note:'hello',from:'Me',to:'private recipient',stamp:2}
 const body=new Uint8Array([0,0,0,10,102,116,121,112,8,9])
 const upload=(extra={})=>send('cards',{method:'POST',body,headers:{...auth,'X-Card':encodeURIComponent(JSON.stringify(meta)),'Content-Type':'video/mp4','Content-Length':'10',...extra}})
 assert.equal((await worker.fetch(new Request(origin+'/api/status'),{CARDS:kv})).status,503)
 assert.deepEqual(await (await send('status')).json(),{online:true,email:false,sharing:'per-card',safety:'v2',admin:false,ai:false,turnstileSiteKey:'',verification:'unconfigured'})
 assert.equal((await upload({'Content-Type':'image/webp'})).status,400)
 allow=false
 const busy=await upload()
 assert.equal(busy.status,429)
 assert.equal(busy.headers.get('Retry-After'),'60')
 assert.equal(kv.memory.size,0)
 allow=true
 assert.equal((await upload({Origin:'https://elsewhere.test'})).status,403)
 assert.equal((await upload({'Content-Length':String(25*1024*1024+1)})).status,400)
 const put=kv.put
 kv.put=(k,v)=>{if(k.startsWith('cards/'))throw Error('KV PUT failed: 429');return put(k,v)}
 assert.equal((await upload()).status,429)
 assert.equal(kv.memory.size,0)
 kv.put=put
 const {key,ownerToken}=await (await upload()).json(),path='cards/'+key
 assert.match(ownerToken,/^[0-9a-f]{64}$/)
 const stored=await kv.get(path,'json')
 assert.match(stored.ownerHash,/^[0-9a-f]{64}$/)
 assert(!JSON.stringify(stored).includes(ownerToken))
 assert(!/ownerHash|ownerToken/.test(await (await send(path)).text()))
 assert.equal((await post(path+'/email',{address:'demo@example.test',confirm:true})).status,503)
 assert.equal(kv.memory.size,2)
 const media=await send(path+'/media')
 assert.equal(media.headers.get('Content-Type'),'video/mp4')
 assert.deepEqual(new Uint8Array(await media.arrayBuffer()),body)
 for(const [range,lo,hi] of [['0-1',0,1],['3-7',3,7],['6-',6,9],['-3',7,9],['8-100',8,9]]){
  const r=await send(path+'/media',{headers:{Range:'bytes='+range}})
  assert.equal(r.status,206)
  assert.equal(r.headers.get('Content-Range'),'bytes '+lo+'-'+hi+'/10')
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()),body.slice(lo,hi+1))
 }
 assert.equal((await send(path+'/media',{headers:{Range:'bytes=10-'}})).status,416)
 const visibility=path+'/visibility',grant={publish:true,consent:true,policy:'public-v2'}
 const second=await (await upload()).json()
 assert.notEqual(second.ownerToken,ownerToken)
 for(const token of ['',second.ownerToken,key]){
  assert.equal((await post(visibility,grant,token)).status,403)
  assert.equal((await post(path+'/revoke',{},token)).status,403)
 }
 assert.equal((await post('cards/'+second.key+'/revoke',{},second.ownerToken)).status,200)
 assert.equal((await post(visibility,{publish:true})).status,400)
 assert.deepEqual((await (await send('gallery')).json()).ids,[])
 assert.equal((await post(visibility,{publish:true,consent:true})).status,400)
 const pending=await (await post(visibility,grant)).json()
 assert.deepEqual(pending,{gallery:null,review:'pending'})
 assert.deepEqual((await (await send('gallery')).json()).ids,[])
 const admin=env.ADMIN_TOKEN='a'.repeat(40)
 const queue=await (await send('admin/queue',{headers:{Authorization:'Bearer '+admin}})).json()
 assert.equal(queue.items.length,1)
 assert.equal(queue.items[0].reason,'video')
 assert.equal((await post('admin/'+queue.items[0].id+'/resolve',{decision:'approve'},admin)).status,200)
 const publish=async()=>{const r=await post(visibility,grant);assert.equal(r.status,200);return (await r.json()).gallery}
 const alias=await publish()
 assert.equal(await publish(),alias)
 assert.notEqual(alias,key)
 assert.deepEqual((await (await send('gallery')).json()).ids,[alias])
 const publicEntry=await (await send('gallery/'+alias)).json()
 assert.equal(publicEntry.to,'')
 assert(!/ownerToken|ownerHash/.test(JSON.stringify(publicEntry)))
 assert.equal((await post(visibility,{publish:false})).status,200)
 assert.equal((await send('gallery/'+alias+'/media')).status,404)
 assert.equal((await send(path)).status,200)
 const again=await publish()
 assert.notEqual(again,alias)
 assert.equal((await post(path+'/revoke',{})).status,200)
 assert.equal(kv.memory.size,0)
 assert.equal((await send('gallery/'+again)).status,404)
 assert.equal((await send(path+'/media')).status,404)
 const old='cards/'+'9'.repeat(32)
 await kv.put(old,JSON.stringify(meta))
 assert.equal((await post(old+'/revoke',{},'')).status,403)
 assert.equal((await post(old+'/revoke',{})).status,403)
 env.POST_KEY='test-legacy-only'
 assert.equal((await post(old+'/revoke',{},env.POST_KEY)).status,200)
 assert.equal(kv.memory.size,0)
 console.log('No-code creation, per-card controls, limits, cleanup, media, consent and revocation OK')
})().catch(e=>{console.error(e);process.exit(1)})
