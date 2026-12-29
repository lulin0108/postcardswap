// Real Worker routes and SQLite safety desk with local-only storage.
const assert=require('node:assert/strict')
const mock=require('./mock-desk.cjs')
const kv=require('./mock-kv.cjs')
const origin='https://ps.test'
const admin='stationery-test-'.repeat(3)
const raw={place:'Paris',date:'31 DEC 2026',note:'See you next year!',stamp:4,from:'L',to:'Private recipient'}
const image=new Uint8Array([255,216,255,224,0,0,255,217])
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
;(async()=>{
 const {default:worker}=await import('../worker.mjs')
 const store=kv()
 let writes=0,reads=0
 const env={ADMIN_TOKEN:admin,CARD_LIMIT:{async limit(){return {success:true}}},SAFETY:await mock(),
  CARDS:{...store,put(...args){writes++;return store.put(...args)},get(...args){reads++;return store.get(...args)}}}
 const call=(path,token,data)=>worker.fetch(new Request(origin+'/api/'+path,{
  method:data?'POST':'GET',headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{})},
  ...(data?{body:JSON.stringify(data)}:{})
 }),env)
 async function upload(extra,mult){
  const meta=JSON.stringify({...raw,...extra}),headers={Origin:origin}
  let body=image
  if(mult){
   const form=new FormData()
   form.append('meta',meta)
   form.append('media',new Blob([image],{type:'image/jpeg'}),'photo.jpg')
   form.append('back',new Blob([png],{type:'image/png'}),'back.png')
   const parts=new Response(form)
   headers['Content-Type']=parts.headers.get('Content-Type')
   body=await parts.arrayBuffer()
  }else{
   headers['Content-Type']='image/jpeg'
   headers['X-Card']=encodeURIComponent(meta)
  }
  headers['Content-Length']=String(body.byteLength)
  return worker.fetch(new Request(origin+'/api/cards',{method:'POST',headers,body}),env)
 }
 const style={envelope:'midnight',wax:'gold',season:'ny2027'}
 for(const mult of [false,true]){
  for(const field of Object.keys(style)){
   for(const invalid of [null,0,true,{},[style[field]],'',style[field]+' ','<svg/>','https://ps.test/other']){
    const response=await upload({...style,[field]:invalid},mult)
    assert.equal(response.status,400,field+' must be an exact choice')
   }
  }
 }
 assert.equal(writes,0)
 assert.equal((await (await call('admin/queue',admin)).json()).quota.cards,0)
 async function create(extra,mult){
  const start=writes
  const created=await upload({...extra,replyParent:'private metadata',ownerToken:'untrusted'},mult)
  assert.equal(created.status,201)
  assert.equal(writes-start,mult?3:2,'no additional writes for stationery')
  const {key,ownerToken}=await created.json(),path='cards/'+key
  const stored=await store.get(path,'json')
  assert(!('replyParent' in stored||'ownerToken' in stored))
  const before=reads
  const data=await (await call(path)).json()
  assert.equal(reads-before,1,'one manifest read')
  assert.deepEqual(data,{...raw,...extra,ink:mult,video:false,overlay:false,plain:false})
  return {path,ownerToken,data}
 }
 for(const mult of [false,true]){
  await create({},mult)
  await create({season:'ny2027'},mult)
  await create({envelope:'rose'},mult)
  await create({wax:'green'},mult)
  for(const envelope of ['kraft','pine','midnight','rose']){
   for(const wax of ['red','gold','green','plum'])await create({envelope,wax},mult)
  }
 }
 const card=await create(style,true)
 const permit={publish:true,consent:true,policy:'public-v2'}
 const vis=await call(card.path+'/visibility',card.ownerToken,permit)
 assert.equal((await vis.json()).review,'pending')
 const [ticket]=(await (await call('admin/queue',admin)).json()).items
 const redacted={...card.data,to:''}
 assert.deepEqual(await (await call('admin/'+ticket.id,admin)).json(),redacted)
 assert.equal((await call('admin/'+ticket.id+'/resolve',admin,{decision:'approve'})).status,200)
 const [alias]=(await (await call('gallery')).json()).ids
 assert.deepEqual(await (await call('gallery/'+alias)).json(),redacted)
 assert.deepEqual(await (await call(card.path)).json(),card.data)
 console.log('Stationery allowlist, legacy cards, both upload formats, unchanged storage calls and redacted views OK')
})().catch(e=>{console.error(e);process.exitCode=1})
