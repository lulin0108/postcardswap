const assert=require('node:assert/strict')
const mock=require('./mock-kv.cjs')
const fs=require('node:fs')
process.chdir(require('node:path').resolve(__dirname,'..'))
;(async()=>{
 const cfg=JSON.parse(fs.readFileSync('wrangler.jsonc','utf8'))
 assert.deepEqual(cfg.kv_namespaces.map(x=>x.binding),['CARDS'])
 assert(!cfg.r2_buckets)
 const worker=(await import('../worker.mjs')).default
 const kv=mock(),env={CARDS:kv,POST_KEY:'test-owner'}
 const origin='https://ps.test',auth={Origin:origin,Authorization:'Bearer test-owner'}
 const send=(p,init)=>worker.fetch(new Request(origin+'/api/'+p,init),env)
 const post=(p,data)=>send(p,{method:'POST',headers:auth,body:JSON.stringify(data)})
 const meta={place:'Fuzhou',date:'15 DEC',note:'hello',from:'Me',to:'private recipient',stamp:2}
 const body=new Uint8Array([0,1,2,3,4,5,6,7,8,9])
 const upload=(extra={})=>send('cards',{method:'POST',body,headers:{...auth,'X-Card':encodeURIComponent(JSON.stringify(meta)),'Content-Type':'video/mp4','Content-Length':'10',...extra}})
 assert.equal((await worker.fetch(new Request(origin+'/api/status'),{CARDS:kv})).status,503)
 assert.equal((await send('status')).status,200)
 assert.equal((await upload({Origin:'https://elsewhere.test'})).status,403)
 assert.equal((await upload({'Content-Length':String(25*1024*1024+1)})).status,400)
 const put=kv.put
 kv.put=(k,v)=>{if(k.startsWith('cards/'))throw Error('KV PUT failed: 429');return put(k,v)}
 assert.equal((await upload()).status,429)
 assert.equal(kv.memory.size,0)
 kv.put=put
 const {key}=await (await upload()).json(),path='cards/'+key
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
 const visibility=path+'/visibility',grant={publish:true,consent:true}
 assert.equal((await post(visibility,{publish:true})).status,400)
 assert.deepEqual((await (await send('gallery')).json()).ids,[])
 kv.put=(k,v)=>{if(k.startsWith('gallery/'))throw Error('storage unavailable');return put(k,v)}
 assert.equal((await post(visibility,grant)).status,503)
 assert.deepEqual((await (await send('gallery')).json()).ids,[])
 kv.put=put
 const publish=async()=>{const r=await post(visibility,grant);assert.equal(r.status,200);return (await r.json()).gallery}
 const alias=await publish()
 assert.equal(await publish(),alias)
 assert.notEqual(alias,key)
 assert.deepEqual((await (await send('gallery')).json()).ids,[alias])
 assert.equal((await (await send('gallery/'+alias)).json()).to,'')
 assert.equal((await post(visibility,{publish:false})).status,200)
 assert.equal((await send('gallery/'+alias+'/media')).status,404)
 assert.equal((await send(path)).status,200)
 const again=await publish()
 assert.notEqual(again,alias)
 assert.equal((await post(path+'/revoke',{})).status,200)
 assert.equal(kv.memory.size,0)
 assert.equal((await send('gallery/'+again)).status,404)
 assert.equal((await send(path+'/media')).status,404)
 console.log('KV config, access, cleanup, quota, streaming, consent, retry and revocation OK')
})().catch(e=>{console.error(e);process.exit(1)})
