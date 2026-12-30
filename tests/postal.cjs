// Browser regression for delivery, mailbox and postmarks. No live Worker or external requests.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const origin='https://ps.test'
const html=fs.readFileSync(path.resolve(__dirname,'../dist/index.html'))
const env={
  CARDS:require('./mock-kv.cjs')(),CARD_LIMIT:{async limit(){return {success:true}}},
  ASSETS:{fetch(){return new Response(html,{headers:{'Content-Type':'text/html;charset=utf-8'}})}},
  TURNSTILE_SITE_KEY:'mock-site',TURNSTILE_SECRET_KEY:'mock-server'
}
;(async()=>{
  const worker=(await import('../worker.mjs')).default
  env.SAFETY=await require('./mock-desk.cjs')()
  const errors=[],deliveries=[]
  let verified=0
  global.fetch=async(url,{body})=>{
    assert.equal(url,'https://challenges.cloudflare.com/turnstile/v0/siteverify')
    assert.equal(body.get('response'),'mock-client-token')
    assert.equal(body.get('secret'),env.TURNSTILE_SECRET_KEY)
    verified++
    return Response.json({success:true,hostname:'ps.test',action:'upload'})
  }
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined})
  async function visit(url,width,reducedMotion,locale){
    const p=await browser.newPage({viewport:{width,height:880},locale,reducedMotion})
    p.setDefaultTimeout(18000)
    p.on('pageerror',e=>errors.push(e.message))
    await p.route('**/*',r=>r.abort())
    await p.route('https://challenges.cloudflare.com/**',r=>r.fulfill({
      contentType:'application/javascript',
      body:"window.turnstile={ready:f=>f(),remove:()=>{},render:(el,opt)=>{setTimeout(()=>opt.callback('mock-client-token'),10);return 'widget'}}"
    }))
    await p.route(origin+'/**',async route=>{
      const r=route.request(),headers=await r.allHeaders(),body=r.postDataBuffer()
      if(body)headers['content-length']=String(body.length)
      const req=new Request(r.url(),{method:r.method(),headers,body:body||undefined})
      if(req.url.endsWith('/deliver'))deliveries.push({url:r.url(),data:r.postDataJSON()})
      const res=await worker.fetch(req,env)
      if(!res.ok)errors.push(req.method+' '+new URL(req.url).pathname+' '+res.status)
      await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())})
    })
    // Observe even an accidentally short-lived send overlay in reduced motion mode.
    await p.addInitScript(()=>{
      window.sawSendScene=false
      new MutationObserver(changes=>{
        for(const change of changes)for(const node of change.addedNodes){
          if(node.matches?.('.ps-scene')||node.querySelector?.('.ps-scene'))window.sawSendScene=true
        }
      }).observe(document,{subtree:true,childList:true})
    })
    await p.goto(url)
    await p.waitForFunction(()=>service.online)
    return p
  }
  async function author(p){
    await p.waitForFunction(()=>mine[0]?.ownerToken)
    return p.evaluate(()=>({key:mine[0].key,token:mine[0].ownerToken}))
  }
  const inbox=(card,token)=>worker.fetch(new Request(origin+'/api/cards/'+card.key+'/replies',{
    method:'POST',headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{})},body:'{}'
  }),env)
  try{
    const sender=await visit(origin,1280,'no-preference','en-US')
    await sender.click('#write')
    await sender.locator('.choices button').first().click()
    const stamps=sender.locator('.stampGrid button:not(.noneStamp)')
    assert.equal(await stamps.count(),16)
    assert.equal(await stamps.evaluateAll(nodes=>new Set(nodes.map(n=>n.innerHTML)).size),16)
    await stamps.last().click()
    await sender.fill('#to','小桃')
    await sender.fill('#from','Lexie')
    await sender.fill('#note','Paris at dusk')
    await sender.click('#finish')
    await sender.click('[data-method="1"]')
    assert.equal(await sender.locator('#deliverReply').count(),0)
    assert.equal(await sender.locator('#letterInvite').count(),0)
    await sender.click('#gen')
    await sender.waitForSelector('.ps-scene')
    const stamped=await sender.getAttribute('.ps-scene .ps-imprint','aria-label')
    assert.match(stamped,/^\d\d [A-Z]{3,4} \d{4}$/)
    await sender.waitForSelector('.ps-scene',{state:'hidden'})
    const parent=await author(sender)
    const link=await sender.inputValue('#url')
    assert.equal(link,origin+'/#card/'+parent.key)
    assert.equal(await sender.isChecked('#public'),false)
    console.log('16 stamps, animated send and private link OK')

    const invitation=async (p,card,readLink)=>{
      const posts=verified
      await p.click('#letterInvite')
      await p.waitForSelector('#printDialog[open] #printPreview')
      const src=await p.getAttribute('#printPreview','src')
      const proof=await p.evaluate(async ({key,readLink})=>{
        const x=mine.find(item=>item.key===key)
        const bits=postalQrRows(readLink)
        const proof=await privateEnvelopePoster({...x,note:'changed',from:'OTHER',to:'OTHER',src:'',ownerToken:''},bits)
        const ok=proof===document.querySelector('#printPreview').src
        return {ok, width:document.querySelector('#printDialog').scrollWidth<=document.querySelector('#printDialog').clientWidth}
      },{key:card.key,readLink})
      assert.deepEqual(proof,{ok:true,width:true})
      const [file]=await Promise.all([p.waitForEvent('download'),p.click('#saveProof')])
      assert.equal(file.suggestedFilename(),'PostcardSwap-Letter.jpg')
      assert.equal(fs.readFileSync(await file.path(),'base64'),src.split(',')[1])
      assert.equal(verified,posts)
      await p.click('#printClose')
      assert.equal(await p.isChecked('#public'),false)
    }
    await invitation(sender,parent,link)
    console.log('Private envelope download, read URL, stationery and privacy OK')
    const friend=await visit(link,390,'reduce','zh-CN')
    await friend.waitForSelector('.ps-open-art .ps-mailart')
    assert.equal(await friend.locator('.ps-mailart').evaluate(el=>el.getAnimations({subtree:true}).length),0)
    await friend.click('.ps-open-art')
    await friend.waitForSelector('#current .ps-imprint')
    assert.equal(await friend.getAttribute('#current .ps-imprint','aria-label'),stamped)
    assert.deepEqual(await friend.evaluate(()=>[guest.stamp,guest.note]),[15,'Paris at dusk'])
    await friend.click('#write')
    assert.equal(await friend.inputValue('#to'),'Lexie')
    await friend.fill('#from','小桃')
    await friend.fill('#note','新年见！')
    await friend.click('#finish')
    await friend.waitForSelector('#deliverReply')
    await friend.click('#gen')
    await friend.waitForSelector('#url')
    const reply=await author(friend)
    assert.notEqual(reply.key,parent.key)
    await invitation(friend,reply,origin+'/#card/'+reply.key)
    assert.equal(await friend.inputValue('#url'),origin+'/#card/'+reply.key)
    assert.equal(await friend.isChecked('#public'),false)
    assert.deepEqual(deliveries,[])
    assert.deepEqual((await (await inbox(parent,parent.token)).json()).replies,[])
    console.log('Illustration opens card, mobile postmark and link-only reply OK')

    const sent=friend.waitForResponse(r=>r.url().endsWith('/deliver'))
    await friend.click('#deliverReply')
    assert((await sent).ok())
    assert.deepEqual(deliveries,[{url:origin+'/api/cards/'+reply.key+'/deliver',data:{parent:parent.key,consent:true}}])
    assert.equal(verified,2)
    assert.equal(await friend.evaluate(()=>window.sawSendScene),false)
    for(const token of [null,reply.token])assert.equal((await inbox(parent,token)).status,403)
    const replies=(await (await inbox(parent,parent.token)).json()).replies
    assert.deepEqual(replies.map(x=>x.key),[reply.key])
    const read=await (await worker.fetch(new Request(origin+'/api/cards/'+reply.key),env)).text()
    const secrets=[parent.key,parent.token,reply.token,'Paris at dusk']
    assert(!secrets.some(secret=>read.includes(secret)))
    const clean=await friend.evaluate(async secrets=>{
      const file=await createFile(mine[0]).text()
      const draft=decodeURIComponent(mailDraft(mine[0],'friend@example.org'))
      return !secrets.some(secret=>file.includes(secret)||draft.includes(secret))
    },secrets)
    assert(clean,'Reply exposes original card or private token')
    assert.deepEqual((await (await worker.fetch(new Request(origin+'/api/gallery'),env)).json()).ids,[])
    console.log('Explicit delivery, owner-only access, privacy and reduced motion OK')

    await sender.reload()
    await sender.waitForFunction(()=>service.online&&mine[0]?.ownerToken)
    await sender.click('#mailbox')
    const box=sender.locator('#pop[data-kind="mailbox"]')
    await box.waitFor()
    assert.match(await box.locator('.ps-reply em').innerText(),/New/)
    await box.locator('.ps-reply').click()
    await sender.waitForSelector('.ps-mailart')
    await sender.click('#openCard')
    await sender.waitForSelector('.is-opening .ps-mailart,.ps-mailart.is-opening')
    await sender.waitForFunction(()=>!document.querySelector('#pop').open&&guest?.note==='新年见！')
    await sender.click('#current .sheet')
    assert((await sender.innerText('#current .note')).includes('新年见！'))
    await sender.click('#mailbox')
    assert.match(await box.locator('.ps-reply em').innerText(),/Read/)
    assert.deepEqual(errors,[])
    console.log('Inbox survives reload, open button, animation, reply message and read status OK')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
