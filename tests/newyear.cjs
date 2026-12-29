// PostcardSwap seasonal UI. Local browser and Worker only, no external requests.
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const fs=require('node:fs'),path=require('node:path')
const origin='https://ps.test'
const html=fs.readFileSync(path.resolve(__dirname,'../dist/index.html'))
const env={
  CARDS:require('./mock-kv.cjs')(),
  CARD_LIMIT:{async limit(){return {success:true}}},
  ASSETS:{fetch(){return new Response(html,{headers:{'Content-Type':'text/html;charset=utf-8'}})}},
  TURNSTILE_SITE_KEY:'mock-site',TURNSTILE_SECRET_KEY:'mock-server'
}

;(async()=>{
  const worker=(await import('../worker.mjs')).default
  env.SAFETY=await require('./mock-desk.cjs')()
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined})
  const errors=[],posts=[]
  let challenges=0
  global.fetch=async(url,{body})=>{
    assert.equal(url,'https://challenges.cloudflare.com/turnstile/v0/siteverify')
    assert.equal(body.get('response'),'local-test-token')
    assert.equal(body.get('secret'),env.TURNSTILE_SECRET_KEY)
    challenges++
    return Response.json({success:true,hostname:'ps.test',action:'upload'})
  }
  async function visit(time,width,locale='zh-CN',url=origin,reducedMotion='reduce'){
    const p=await browser.newPage({
      locale,reducedMotion,timezoneId:'Asia/Shanghai',hasTouch:width<600,
      viewport:{width,height:width<600?730:900}
    })
    p.setDefaultTimeout(18000)
    p.on('pageerror',e=>errors.push(e.message))
    await p.clock.setFixedTime(new Date(time+'+08:00'))
    await p.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url())
      if(url.origin==='https://challenges.cloudflare.com')return route.fulfill({
        contentType:'application/javascript',
        body:"window.turnstile={ready:f=>f(),remove:()=>{},render:(el,opts)=>{setTimeout(()=>opts.callback('local-test-token'),10);return 'widget'}}"
      })
      if(url.origin!==origin)return route.abort()
      const headers=await req.allHeaders(),body=req.postDataBuffer()
      if(body)headers['content-length']=String(body.length)
      if(req.method()==='POST')posts.push(url.pathname)
      const res=await worker.fetch(new Request(url,{method:req.method(),headers,body:body||undefined}),env)
      if(!res.ok)errors.push(req.method()+' '+url.pathname+' '+res.status)
      await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())})
    })
    await p.goto(url)
    await p.waitForFunction(()=>service.online)
    return p
  }
  async function fits(p,selector){
    const overflow=await p.locator(selector).evaluate(el=>el.scrollWidth-el.clientWidth)
    assert(overflow<=1,selector+' overflows horizontally by '+overflow+'px')
  }
  // An old editor rule constrained every SVG to a 20px toolbar icon.
  // Check the rendered artwork itself, not just the surrounding tap target.
  async function artwork(p,selector,count,minWidth,minHeight){
    const sizes=await p.locator(selector).evaluateAll(nodes=>nodes.map(el=>{
      const {width,height}=el.getBoundingClientRect()
      return [width,height]
    }))
    assert.equal(sizes.length,count,selector)
    for(const [w,h] of sizes){
      assert(w>=minWidth&&h>=minHeight,selector+' unexpectedly small at '+w+'×'+h)
    }
  }
  async function upload(p){
    const count=posts.length
    await p.click('#finish')
    await p.waitForSelector('#pop[data-kind="ready"]')
    if(!await p.isVisible('#gen'))await p.click('[data-method="1"]')
    assert.equal(posts.length,count,'Finishing a draft must not upload it')
    await p.click('#gen')
    await p.waitForSelector('#url')
    assert(!await p.isChecked('#public'))
    const link=await p.inputValue('#url')
    assert.match(link,/^https:\/\/ps\.test\/#card\/[a-f0-9]{32}$/)
    const res=await worker.fetch(new Request(origin+'/api/cards/'+link.split('/').pop()),env)
    assert.equal(res.status,200)
    return {link,meta:await res.json()}
  }
  try{
    const p=await visit('2026-12-31T00:15',320)
    await p.waitForSelector('#newYear')
    await fits(p,'html')
    const zh=await p.innerText('#newYear')
    assert(zh.trim())
    await p.tap('#newYear')
    await p.waitForSelector('#pop[data-kind="make"]')
    const stamps=p.locator('.stampGrid button')
    assert.equal(await stamps.nth(4).getAttribute('aria-pressed'),'true')
    await fits(p,'#pop')
    const scroll=()=>p.locator('#pop').evaluate(el=>el.scrollTop)
    await stamps.nth(5).evaluate(el=>el.scrollIntoView({block:'center'}))
    const before=await scroll()
    assert(before>40,'Expected a scrollable mobile editor')
    await stamps.nth(5).tap()
    assert.equal(await stamps.nth(5).getAttribute('aria-pressed'),'true')
    assert(await scroll()>40,'Choosing a stamp jumped back to the top')
    await p.tap('#tryPress')
    await p.waitForSelector('.studio .ps-imprint',{state:'attached'})
    assert.equal(await p.getAttribute('.studio .ps-imprint','aria-label'),'31 DEC 2026')
    await artwork(p,'.ny-proof .ps-imprint',1,90,44)
    // Pick a non-default stamp so a fresh seasonal preset can't fake reuse.
    await stamps.nth(6).tap()
    await p.waitForSelector('.studio .ps-imprint',{state:'detached'})
    await p.tap('#pop [data-envelope="rose"]')
    await p.tap('#pop [data-wax="green"]')
    await artwork(p,'.ny-picker [data-envelope] svg.ps-cover',4,42,26)
    await artwork(p,'.ny-picker [data-wax] svg.ps-wax',4,32,32)
    await artwork(p,'.ny-pack[data-wrap="rose"][data-seal="green"] svg.ps-cover',1,170,108)
    await artwork(p,'.ny-pack .ps-cover-wax',1,29,29)
    await p.fill('#to','小桃')
    await p.fill('#note','把这一年的晚霞分一半给你。')
    await p.fill('#from','Lexie')
    assert(await p.evaluate(()=>!!draft.src))
    assert.deepEqual(posts,[])
    assert.equal(challenges,0)
    assert.equal(env.CARDS.memory.size,0)
    const {link,meta}=await upload(p)
    assert.deepEqual([meta.envelope,meta.wax,meta.season,meta.stamp,meta.date],
      ['rose','green','ny2027',6,'31 DEC 2026'])
    await fits(p,'#pop')
    await p.tap('#writeNext')
    await p.waitForSelector('#pop[data-kind="make"] .ny-season')
    await p.waitForSelector('.ny-pack[data-wrap="rose"][data-seal="green"]')
    assert.equal(await stamps.nth(6).getAttribute('aria-pressed'),'true')
    for(const id of ['to','note','from','place'])assert.equal(await p.inputValue('#'+id),'')
    assert(await p.evaluate(()=>!draft.src&&!draft.replyParent&&!replyFor&&!draft.key&&!draft.ownerToken))
    assert.equal(await p.locator('.ny-proof img,.ny-proof video,#url').count(),0)
    assert.deepEqual(posts,['/api/cards'])
    assert.equal(challenges,1)
    await p.close()
    console.log('Touch stamp switching, local-only preview, stationery, private sharing and clean repeat draft OK')

    // The event may have ended when the recipient opens their card.
    for(const [width,lang,target,motion] of [[360,'en-US','#openCard','reduce'],[1180,'zh-CN','.ps-open-art','no-preference']]){
      const guest=await visit('2027-01-05T00:01',width,lang,link,motion)
      await guest.waitForSelector('.ps-incoming [data-wrap="rose"][data-seal="green"] svg.ps-cover')
      await fits(guest,'#pop')
      assert(!await guest.isVisible('#newYear'))
      assert.equal(await guest.innerText('#openCard'),lang==='zh-CN'?'拆开看看':'Open postcard')
      await guest.click(target)
      await guest.waitForSelector('#current .ps-imprint')
      assert.equal(await guest.getAttribute('#current .ps-imprint','aria-label'),'31 DEC 2026')
      assert.equal(await guest.evaluate(()=>guest.note),meta.note)
      await guest.close()
    }
    console.log('Time-limited entry, lasting cover and postmark, both open controls OK')

    const ordinary=await visit('2026-12-24T00:01',1200,'en-US')
    await ordinary.waitForSelector('#newYear')
    assert.notEqual(await ordinary.innerText('#newYear'),zh)
    await ordinary.click('#write')
    await ordinary.fill('#note','An ordinary postcard')
    const regular=await upload(ordinary)
    assert(!Object.hasOwn(regular.meta,'season'))
    await ordinary.close()
    for(const [date,active] of [['2026-12-23',false],['2027-01-04',true],['2027-01-05',false]]){
      const edge=await visit(date+'T23:59',390,'en-US',origin+'/#newyear')
      assert.equal(await edge.isVisible('#newYear'),active)
      assert.equal(await edge.isVisible('#pop[data-kind="make"] .ny-season'),active)
      if(active){
        assert.equal(await edge.getAttribute('.ny-pack','data-wrap'),'midnight')
        assert.equal(await edge.getAttribute('.ny-pack','data-seal'),'gold')
        assert.equal(await edge.locator('.stampGrid button').nth(4).getAttribute('aria-pressed'),'true')
      }
      await fits(edge,'html')
      await edge.close()
    }
    assert.deepEqual(posts,['/api/cards','/api/cards'])
    assert.equal(challenges,2)
    assert.deepEqual((await (await worker.fetch(new Request(origin+'/api/gallery'),env)).json()).ids,[])
    assert.deepEqual(errors,[])
    console.log('Ordinary cards, local start/end boundaries, seasonal deep links and private defaults OK')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
