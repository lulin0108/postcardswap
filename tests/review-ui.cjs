// Local browser + real Worker routes. Only storage, verification and AI are mocked.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {chromium}=require('playwright')
const mock=require('./mock-desk.cjs')
const kv=require('./mock-kv.cjs')
const origin='https://ps.test'
const html=fs.readFileSync(path.join(__dirname,'../dist/index.html'))
const challenge="window.turnstile={remove(){},render(el,opt){if(opt.action!=='upload')throw Error('bad widget');setTimeout(()=>opt.callback('local-test-token'),5);return 'test'}}"

async function exercise(browser,worker,cancel){
 const gate=Promise.withResolvers(),tasks=[],errors=[]
 let reviews=0,uploads=0
 const env={
  CARDS:kv(),SAFETY:await mock(),CARD_LIMIT:{async limit(){return {success:true}}},
  TURNSTILE_SITE_KEY:'local-test-site',TURNSTILE_SECRET_KEY:'local-test-secret',
  ASSETS:{fetch(){return new Response(html,{headers:{'Content-Type':'text/html;charset=utf-8'}})}},
  AI:{async run(model,input){
   reviews++
   assert(!JSON.stringify(input.state).includes('Private recipient'))
   await gate.promise
   return mock.scores(input.questions)
  }}
 }
 const ctx={waitUntil(promise){tasks.push(promise)}}
 const p=await browser.newPage({locale:cancel?'zh-CN':'en-US',viewport:{width:cancel?390:1400,height:900},reducedMotion:'reduce'})
 p.setDefaultTimeout(12000)
 p.on('pageerror',e=>errors.push(e.message))
 // Capture the actual button action without changing the system clipboard.
 await p.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{async writeText(s){window.copiedURL=s}}}))
 await p.route('**/*',async route=>{
  const r=route.request(),url=new URL(r.url())
  if(url.origin==='https://challenges.cloudflare.com')return route.fulfill({contentType:'application/javascript',body:challenge})
  if(url.origin!==origin)return route.abort()
  const headers=await r.allHeaders(),body=r.postDataBuffer()
  if(body)headers['content-length']=String(body.length)
  if(url.pathname==='/api/cards'&&r.method()==='POST')uploads++
  const resp=await worker.fetch(new Request(r.url(),{method:r.method(),headers,body:body||undefined}),env,ctx)
  if(!resp.ok)errors.push(url.pathname+' '+resp.status)
  await route.fulfill({status:resp.status,headers:Object.fromEntries(resp.headers),body:Buffer.from(await resp.arrayBuffer())})
 })
 const gallery=async()=>(await (await worker.fetch(new Request(origin+'/api/gallery'),env,ctx)).json()).ids
 const state=review=>p.locator('#reviewStatus[data-review="'+review+'"]')
 const status=key=>p.waitForResponse(origin+'/api/cards/'+key+'/status')
 const reopen=async(key,review)=>{
  await p.click('#pop [data-act="close"]')
  await p.click('#album')
  await p.click('[data-tab="1"]')
  const refresh=status(key)
  await p.click('[data-out="0"]')
  assert.equal((await (await refresh).json()).review,review)
  await state(review).waitFor({state:'attached'})
  await p.waitForSelector('#public:enabled')
 }
 try{
  await p.goto(origin+'/')
  await p.waitForFunction(()=>service.online)
  await p.click('#write')
  await p.locator('.choices button').first().click()
  await p.fill('#to','Private recipient')
  await p.fill('#from','Lexie')
  await p.fill('#note','Last light in Paris.')
  await p.click('#finish')
  assert.equal(await p.isChecked('#public'),false)
  await p.check('#public')
  assert.equal(uploads,0)
  const submission=p.waitForResponse(r=>r.url().endsWith('/visibility'))
  await p.click('#apply')
  const response=await submission
  assert.equal(response.status(),202)
  assert.deepEqual(await response.json(),{review:'pending',gallery:null,checking:true})
  await state('pending').waitFor()
  await p.waitForSelector('#url')
  const url=await p.inputValue('#url'),key=url.split('/').at(-1)
  assert.match(key,/^[0-9a-f]{32}$/)
  assert.equal(url,origin+'/#card/'+key)
  await p.click('#copy:enabled')
  assert.equal(await p.evaluate(()=>window.copiedURL),url)
  assert.equal((await worker.fetch(new Request(origin+'/api/cards/'+key),env,ctx)).status,200)
  assert.deepEqual(await gallery(),[])
  assert.equal(tasks.length,1)
  assert.equal(reviews,1)
  if(cancel){
   await reopen(key,'pending')
   assert(await p.isChecked('#public'))
   await p.uncheck('#public')
   await p.click('#apply')
   await state('private').waitFor({state:'attached'})
   gate.resolve()
   await tasks[0]
   assert.deepEqual(await gallery(),[])
   await reopen(key,'private')
   assert(!await p.isChecked('#public'))
   assert.equal(await p.evaluate(()=>mine[0].gallery),null)
  }else{
   // No manual refresh: the panel must update itself after AI finishes.
   const poll=status(key)
   gate.resolve()
   await tasks[0]
   assert.equal((await (await poll).json()).review,'approved')
   await state('approved').waitFor()
   assert.equal(await p.inputValue('#url'),url)
   const alias=await p.evaluate(()=>mine[0].gallery)
   assert(alias&&alias!==key)
   assert.deepEqual(await gallery(),[alias])
   await reopen(key,'approved')
   assert(await p.isChecked('#public'))
  }
  assert.equal(uploads,1)
  assert.equal(tasks.length,1)
  assert.equal(reviews,1)
  assert.deepEqual(errors,[])
 }finally{
  gate.resolve()
  await Promise.all(tasks)
  await p.close()
 }
}

;(async()=>{
 const worker=(await import('../worker.mjs')).default
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined})
 const real=global.fetch
 global.fetch=async (url,{body})=>{
  assert.equal(url,'https://challenges.cloudflare.com/turnstile/v0/siteverify')
  assert.equal(body.get('response'),'local-test-token')
  assert.equal(body.get('secret'),'local-test-secret')
  return Response.json({success:true,hostname:'ps.test',action:'upload'})
 }
 try{
  await exercise(browser,worker,false)
  await exercise(browser,worker,true)
  console.log('Review UI OK: private copy during AI, automatic approval, reopen, withdrawal in flight')
 }finally{global.fetch=real;await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
