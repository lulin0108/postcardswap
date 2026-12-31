'use strict'
// Offline smoke and regression test. No real cards, network requests, or OS clipboard.
const {chromium}=require('playwright')
const {setTimeout:pause}=require('node:timers/promises')
const path=require('node:path'), assert=require('node:assert/strict')
const root=path.resolve(process.env.SITE_DIR||path.join(__dirname,'../../pages'))
const home='https://lulin0108.github.io/postcardswap/'
const rest='https://cfsfflyisosswetaynxz.supabase.co/rest/v1/'
const cors={'access-control-allow-origin':'*','access-control-allow-methods':'POST',
  'access-control-allow-headers':'*','content-type':'application/json'}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const kinds=new Set('editor photo photo_error note address submit invalid render_error local_ok local_error link_try link_ok link_error copy_ok envelope export_click invite_save mail_visit mail_ready mail_open mail_error'.split(' '))
const note='QA-月亮来信',to='模拟收件人',from='模拟寄件人'
async function run(browser,entry,mode,n){
  const label=(entry||'home')+' '+mode
  const ctx=await browser.newContext({locale:'zh-CN',timezoneId:'Asia/Shanghai',serviceWorkers:'block',
    isMobile:true,hasTouch:true,viewport:{width:390,height:844},reducedMotion:'reduce'})
  ctx.setDefaultTimeout(15000)
  const rows=[], errors=[], letters=new Map(), legacy=[]
  let rejectLetter=mode==='normal',rejectScene=mode==='normal',offlineAttempts=0
  await ctx.addInitScript(mode=>{
    if(mode==='dnt')Object.defineProperty(navigator,'doNotTrack',{get:()=>'1'})
    Object.defineProperty(navigator,'clipboard',{value:{
      async writeText(text){window.copiedLetter=text}
    }})
  },mode)
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=req.url()
    const respond=(status,body='')=>route.fulfill({status,headers:cors,body})
    try{
      if(url.startsWith(rest)){
        if(req.method()==='OPTIONS')return await respond(204)
        assert.equal(req.method(),'POST')
        const raw=req.postData(),body=JSON.parse(raw)
        if(url===rest+'rpc/pc_letter_put'){
          if(rejectLetter){rejectLetter=false;return await respond(503,'{}')}
          assert(typeof body.parcel==='string'&&body.parcel.length>1000&&!letters.has(body.box_id),'invalid or repeated simulated letter')
          letters.set(body.box_id,body.parcel)
          return await respond(200,JSON.stringify(new Date(Date.now()+30*86400000).toISOString()))
        }
        if(url===rest+'rpc/pc_letter_get'){
          assert.deepEqual(Object.keys(body),['box_id'])
          return await respond(200,JSON.stringify(letters.get(body.box_id)??null))
        }
        assert(url===rest+'pc_events'||url===rest+'pc_funnel_events','unknown telemetry endpoint')
        for(const token of [note,to,from,'data:image/','https://','#p=']){
          assert(!raw.includes(token)&&!raw.includes(encodeURIComponent(token)),'unexpected private field')
        }
        assert(Array.isArray(body)&&body.length>0,'expected batched metrics')
        for(const row of body){
          assert(uuid.test(row.visitor),'visitor must be a random UUID')
          if(url===rest+'pc_events'){
            assert.deepEqual(Object.keys(row).sort(),['step','visitor'])
            assert(['visit','open','write','save'].includes(row.step))
            legacy.push(row)
          }else{
            assert.deepEqual(Object.keys(row).sort(),['attempt','seq','step','visitor'])
            assert(uuid.test(row.attempt)&&row.attempt!==row.visitor,'expected a separate attempt ID')
            assert(Number.isInteger(row.seq)&&row.seq>=0&&kinds.has(row.step),'unknown step or sequence number')
            rows.push(row)
          }
        }
        if(mode==='offline'){
          if(url===rest+'pc_funnel_events')offlineAttempts++
          return await route.abort('internetdisconnected')
        }
        return await respond(201)
      }
      assert(req.method()==='GET'&&url.startsWith(home),'unexpected external request')
      if(rejectScene&&req.resourceType()==='fetch'&&/scene-[1-7]\.webp/.test(url)){
        rejectScene=false
        return await respond(503)
      }
      const rel=new URL(url).pathname.slice(new URL(home).pathname.length)
      const file=path.resolve(root,rel,rel.endsWith('/')||!rel?'index.html':'')
      assert(file.startsWith(root+path.sep),'unexpected fixture path')
      return await route.fulfill({path:file})
    }catch(e){errors.push(e.message.slice(0,120));await route.abort().catch(()=>{})}
  })
  const p=await ctx.newPage()
  p.on('pageerror',e=>errors.push(e.name))
  p.on('dialog',async d=>{if(d.type()!=='confirm')errors.push('unexpected dialog');await d.accept()})
  const count=step=>rows.filter(r=>r.step===step).length
  async function waitFor(ok,why){
    const end=Date.now()+10000
    while(!ok()&&!errors.length&&Date.now()<end)await pause(50)
    assert.deepEqual(errors,[])
    assert(ok(),why)
  }
  try{
    await p.goto(home+entry+(mode==='check'?'?pscheck=on':''))
    for(let i=1;i<=n;i++){
      await p.click(i===1?'#write':'#writeNext')
      if(i===1&&mode==='normal'){
        await p.click('#finish')
        await p.waitForFunction(()=>!!document.querySelector('#fail')?.textContent)
        await p.setInputFiles('#file',{name:'invalid.txt',mimeType:'text/plain',buffer:Buffer.from(note)})
        await waitFor(()=>count('photo_error')===1,'missing invalid-file metric')
      }
      if(i%2===0)await p.fill('#note',note)
      await p.click('#pop .choices button:nth-child(2)')
      if(i===1)await p.click('#pop .choices button:nth-child(3)')
      await p.fill('#note',note+' '+i)
      await p.fill('#note',note+' '+i+' 改好')
      await p.fill('#to',to)
      await p.fill('#from',from)
      await p.click('#finish')
      if(i===1&&mode==='normal'){
        await waitFor(()=>count('render_error')===1,'missing sample image failure')
        await p.evaluate(()=>{
          const store=IDBObjectStore.prototype,{add,put}=store
          window.restoreWrites=()=>Object.assign(store,{add,put})
          for(const k of ['add','put'])store[k]=()=>{throw new DOMException('full','QuotaExceededError')}
        })
        await p.click('#finish')
        await p.waitForSelector('#retryLocal')
        await waitFor(()=>count('local_error')===1,'missing local storage failure')
        await p.evaluate(()=>{window.restoreWrites()})
        await p.click('#retryLocal')
        await waitFor(()=>count('local_ok')===1,'missing local retry success')
      }
      await p.waitForSelector('#makeLetter')
      assert.match(await p.innerText('.sendpic .muted'),/已存入/)
      assert.equal(await p.textContent('.ministage .note'),note+' '+i+' 改好')
      if(mode!=='normal')continue
      if(i===1){
        await p.click('#makeLetter')
        await p.waitForSelector('#makeLetter:enabled')
        assert.equal(await p.locator('#url').count(),0)
        await waitFor(()=>count('link_error')===1,'missing failed link metric')
      }
      await p.click('#makeLetter')
      await p.waitForSelector('#printPreview')
      if(i===1){
        await p.click('#saveProof')
        await waitFor(()=>count('invite_save')===1,'missing invitation save click')
      }
      await p.click('#printClose')
      await p.click('#copy')
      await p.waitForFunction(()=>window.copiedLetter===document.querySelector('#url')?.value&&!!window.copiedLetter)
      if(i===1)await p.click('#copy')
      await waitFor(()=>count('copy_ok')>=i,'missing copy metric')
    }
    if(mode==='normal'){
      await waitFor(()=>count('envelope')>=n&&count('local_ok')>=n,'missing envelope or local-save metric')
      const attempts=new Set(rows.map(r=>r.attempt)),visitors=new Set(rows.map(r=>r.visitor))
      assert.equal(visitors.size,1,'same browser split into multiple visitors')
      assert.equal(attempts.size,n,'attempts should count cards, not repeated inputs')
      assert(legacy.some(r=>r.step==='write'&&visitors.has(r.visitor)),'daily and per-card visitor mismatch')
      assert.equal(letters.size,n)
      const wanted=['editor','photo','note','address','submit','local_ok','link_try','link_ok','envelope','copy_ok']
      let index=0
      for(const attempt of attempts){
        const group=rows.filter(r=>r.attempt===attempt).sort((a,b)=>a.seq-b.seq)
        assert.equal(new Set(group.map(r=>r.seq)).size,group.length,'sequence number reused')
        const steps=group.map(r=>r.step)
        assert.deepEqual([...steps].sort(),[...wanted,...(!index?['invalid','photo_error','render_error','local_error','link_error','invite_save']:[])].sort(),'missing, unexpected or repeated event')
        assert.equal(steps[0],'editor')
        assert(steps.indexOf('local_ok')<steps.indexOf('link_try'))
        assert(steps.indexOf('link_ok')<steps.indexOf('copy_ok'))
        assert.equal(steps.indexOf('photo')<steps.indexOf('note'),index%2===0,'photo and note order lost')
        index++
      }
      const received=new URL(await p.inputValue('#url'))
      received.pathname=new URL(home+entry).pathname
      assert(received.hash.startsWith('#p='),'missing private link')
      await p.click('[data-method="0"]')
      await p.click('#image')
      await waitFor(()=>count('export_click')===1,'missing local export click')
      assert.equal(rows.filter(r=>r.step==='export_click')[0].attempt,Array.from(attempts).at(-1))
      await p.goto(received.href)
      await p.click('#openCard')
      await p.waitForSelector('.sp-guest #current .sheet')
      await waitFor(()=>count('mail_open')===1,'missing reader-open event')
      await p.goto(received.href.split('#')[0]+'#p=broken')
      await p.waitForSelector('#retryPickup')
      await waitFor(()=>count('mail_error')===1,'missing failed-link event')
      const mail=rows.filter(r=>r.step.startsWith('mail_'))
      const openings=new Set(mail.map(r=>r.attempt))
      assert.equal(openings.size,2,'each private link visit needs an independent attempt')
      assert(mail.every(r=>!attempts.has(r.attempt)),'reader and writer attempt IDs must differ')
      const paths=[...openings].map(id=>mail.filter(r=>r.attempt===id).sort((a,b)=>a.seq-b.seq).map(r=>r.step))
      assert.deepEqual(paths,[['mail_visit','mail_ready','mail_open'],['mail_visit','mail_error']])
      console.log('PASS',label,n,'cards, distinct attempts, retries, copy, opened and broken links, event order and payload')
    }else if(mode==='offline'){
      await waitFor(()=>offlineAttempts>0,'expected simulated analytics outage')
      console.log('PASS',label,'local save while analytics unavailable')
    }else{
      await p.evaluate(()=>window.dispatchEvent(new Event('online')))
      await p.waitForLoadState('networkidle')
      assert.equal(rows.length,0,'unexpected tracking during privacy or QA mode')
      if(mode==='dnt')assert.equal(legacy.length,0)
      console.log('PASS',label,'no funnel events')
    }
    assert.deepEqual(errors,[])
  }finally{await ctx.close()}
}
;(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--disable-background-networking']})
  try{
    for(const entry of ['','preview/'])for(const mode of ['normal','offline','dnt','check']){
      try{await run(b,entry,mode,mode==='normal'?(entry?2:15):1)}
      catch(e){console.error('FAIL',entry||'home',mode,e.stack.replace(/#p=[A-Za-z0-9_-]+/g,'#p=[hidden]').slice(0,520));process.exitCode=1}
    }
  }finally{await b.close()}
})()
