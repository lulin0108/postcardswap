'use strict'
/* Exercise the public web UI using only the two local builds and a fake RPC transport. */
const {chromium}=require('playwright')
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const {decoded}=require('./decode.cjs')
const {createHash}=require('node:crypto')
const newDir=path.resolve(process.env.SITE_DIR||path.join(__dirname,'../../pages'))
const oldDir=process.env.OLD_SITE_DIR ? path.resolve(process.env.OLD_SITE_DIR) : newDir
const home='https://lulin0108.github.io/postcardswap/',rest='https://cfsfflyisosswetaynxz.supabase.co/rest/v1/'
const cors={'access-control-allow-origin':'*','access-control-allow-methods':'POST','access-control-allow-headers':'*','content-type':'application/json'}
const ios='Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const android='Mozilla/5.0 (Linux; Android 14; Pixel) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Mobile Safari/537.36 MicroMessenger/8.0.50'
async function signature(p,selector){
  return p.locator(selector).first().evaluate(async im=>{
    await im.decode()
    const c=document.createElement('canvas')
    c.width=96;c.height=64
    const g=c.getContext('2d')
    g.imageSmoothingQuality='high'
    g.drawImage(im,0,0,c.width,c.height)
    return {w:im.naturalWidth,h:im.naturalHeight,pixels:Array.from(g.getImageData(0,0,c.width,c.height).data)}
  })
}
function alike(a,b,which){
  assert(a.w>500&&b.w>500&&a.h>250&&b.h>250,which+' missing')
  const sad=a.pixels.reduce((sum,p,i)=>sum+Math.abs(p-b.pixels[i]),0)/a.pixels.length
  assert(sad<7,which+' different; mean absolute difference '+sad)
  console.log('PASS',which,a.w+'x'+a.h,'→',b.w+'x'+b.h,'MAE',sad.toFixed(3))
}
async function run(browser,qr){
 const sub=qr?'preview/#B':'',tag=qr?'preview':'home'
 const note=oldDir===newDir
   ? '冬日来信，祝你新年快乐！'.repeat(20)+'\n'+'愿你常有好心情。'.repeat(30)+'\n请收下吧！PostQAMsg5987'
   : '冬日来信，祝你新年快乐！ PostQAMsg5987'
 const names={to:'夏兰测试',from:'海鸥测试',note,place:qr?'小岛测试B':'小岛测试A'}
 const forbid=[...Object.values(names),'PostQAMsg5987','data:image/','backArt','localDrawing','frontArt']
 const hidden=s=>{for(const tok of forbid){assert(!s.includes(tok),'unexpected plaintext');assert(!s.includes(encodeURIComponent(tok)),'unexpected encoded plaintext')}}
 let current=oldDir,phase='start',active,postUnavailable=false
 const errors=[],calls=[],objects=new Map(),metrics=[],ctxs=[]
 async function makeCtx(sender){
   const ctx=await browser.newContext({locale:sender?'zh-CN':'en-US',timezoneId:sender?'Asia/Shanghai':'Europe/London',serviceWorkers:'block',hasTouch:true,isMobile:true,viewport:{width:sender?390:360,height:sender?844:760},userAgent:sender||qr?ios:android,reducedMotion:'reduce'})
   ctxs.push(ctx)
   ctx.setDefaultTimeout(20000)
   await ctx.route('**/*',async r=>{
     const req=r.request(),u=new URL(req.url())
     try{
       if(req.url().startsWith(rest)){
         if(req.method()==='OPTIONS')return await r.fulfill({status:204,headers:cors,body:''})
         assert.equal(req.method(),'POST')
         const src=req.postData()
         hidden(src)
         const body=JSON.parse(src)
         if(req.url()===rest+'pc_funnel_events'){
           for(const row of body)assert.deepEqual(Object.keys(row).sort(),['attempt','seq','step','visitor'])
           return await r.fulfill({status:201,headers:cors,body:''})
         }
         if(req.url()===rest+'pc_events'){
           for(const row of body){assert.deepEqual(Object.keys(row).sort(),['step','visitor']);metrics.push(row.step)}
           return await r.fulfill({status:201,headers:cors,body:''})
         }
         const op=req.url().split('rpc/pc_letter_')[1]
         assert(['put','get','drop'].includes(op),'unexpected operation')
         const {box_id,secret_hash,parcel,secret}=body
         assert.match(box_id,/^[0-9a-f]{64}$/)
         calls.push(op)
         let result=null
         if(op==='put'){
           if(postUnavailable)return await r.fulfill({status:503,headers:cors,body:'{}'})
           assert.deepEqual(Object.keys(body).sort(),['box_id','parcel','secret_hash'])
           assert(sender&&secret_hash&&typeof parcel==='string'&&parcel.length>10000)
           assert(!objects.has(box_id),'duplicate PUT')
           assert.match(secret_hash,/^[0-9a-f]{64}$/)
           assert(parcel.length<=4194304&&Buffer.from(parcel,'base64').toString('base64')===parcel,'storage format')
           objects.set(box_id,{parcel,secret_hash})
           result=new Date(Date.now()+30*86400000).toISOString()
         }else if(op==='get'){
           assert.deepEqual(Object.keys(body),['box_id'])
           result=objects.get(box_id)?.parcel??null
         }else{
           assert(sender&&secret)
           assert.match(secret,/^[0-9a-f]{64}$/)
           const digest=createHash('sha256').update(secret).digest('hex')
           result=objects.get(box_id)?.secret_hash===digest&&objects.delete(box_id)
         }
         return await r.fulfill({status:200,headers:cors,body:JSON.stringify(result)})
       }
       assert.equal(req.method(),'GET')
       assert(req.url().startsWith(home),'Unexpected request')
       const file=path.resolve(current,u.pathname.slice(new URL(home).pathname.length)+(u.pathname.endsWith('/')?'index.html':''))
       assert(file.startsWith(current+'/')&&fs.existsSync(file),'Missing file '+u.pathname)
       return await r.fulfill({path:file})
     }catch(e){errors.push(e.message.slice(0,110));await r.abort().catch(()=>{})}
   })
   const p=await ctx.newPage()
   p.on('pageerror',e=>errors.push(e.message.slice(0,180)))
   p.on('dialog',async d=>{if(d.type()!=='confirm')errors.push('Unexpected dialog '+d.type());await d.accept()})
   return p
 }
 try{
   const p=active=await makeCtx(true)
   phase='compose '+tag
   await p.goto(home+sub)
   await p.click('#write')
   await p.waitForSelector('#choose')
   if(qr)await p.click('#pop .choices button:nth-child(2)')
   else{
     await p.setInputFiles('#file',path.join(oldDir,'scene-4.webp'))
     await p.waitForFunction(()=>draft?.src?.startsWith('data:image/jpeg')&&document.querySelector('#fail').textContent==='')
   }
   for(const [k,v] of Object.entries(names))await p.fill('#'+k,v)
   if(oldDir===newDir){
     assert.equal(note.length,500)
     assert.equal(await p.locator('#note').evaluate(el=>el.maxLength),500)
     await p.fill('#note',note+'多')
     assert.equal(await p.textContent('#count'),'500 / 500')
     assert.equal(await p.inputValue('#note'),note)
   }
   await p.click('[data-envelope="'+(qr?'rose':'midnight')+'"]')
   await p.click('#finish')
   if(oldDir===newDir){
     const primary=p.locator('.methods [aria-pressed=true]')
     assert.equal(await primary.innerText(),'发给朋友')
     await p.waitForSelector('#makeLetter')
   }else await p.waitForSelector('#previewPrint')
   assert.match(await p.innerText('.sendpic .muted'),/已存入/)
   assert.equal(await p.textContent('.ministage .note'),note)
   const photo=await signature(p,'.ministage .photo img'),back=await signature(p,'.ministage .letterArt img')
   assert.deepEqual(errors,[])
   assert.deepEqual(calls,[])
   console.log('PASS',tag,'local card saved, no upload',photo.w,photo.h)

   phase='reload and open stored card'
   current=newDir
   // The current build must work directly after writing and via the saved album.
   if(oldDir!==newDir || qr){
     await p.goto(home+sub)
     await p.reload()
     if(await p.isVisible('#pop[open]'))await p.keyboard.press('Escape')
     await p.click('#catMail')
     await p.waitForSelector('#pop .tabs [data-tab="1"].on')
     await p.locator('.mailPiece').filter({hasText:names.place}).locator('[data-out]').click()
   }
   const card=p.locator('.mailPiece').filter({hasText:names.place})
   const send=p.locator('[data-method="1"]')
   assert.equal(await send.getAttribute('aria-pressed'),'true')
   await p.click('[data-method="0"]')
   assert(!await p.isChecked('#showQr'))
   await send.click()
   await p.waitForSelector('#makeLetter')
   assert.deepEqual(calls,[])
   assert((await p.innerText('.sendpanel')).includes('生成分享链接，30 天后失效。拿到收信码或链接的人都能读，请私下发送。'))
   phase='generate invitation'
   await p.click('#makeLetter')
   await p.waitForSelector('#url')
   const link=await p.inputValue('#url'),url=new URL(link)
   assert(link.startsWith(home)&&url.pathname==='/postcardswap/'&&/^#p=[A-Za-z0-9_-]{43}$/.test(url.hash),'expected a private letter URL')
   hidden(link)
   assert.equal(url.searchParams.get('letter'),'zh')
   assert.deepEqual(calls.filter(op=>op==='put'),['put'])
   phase='scan generated invitation'
   await p.waitForSelector('#printPreview')
   const src=await p.getAttribute('#printPreview','src')
   assert(src.startsWith('data:image/jpeg;base64,'))
   const [download]=await Promise.all([p.waitForEvent('download'),p.click('#saveProof')])
   const image=fs.readFileSync(await download.path())
   assert(image.equals(Buffer.from(src.split(',')[1],'base64')),'saved JPEG differs from preview')
   const scanned=decoded(image,1080)
   assert(scanned.length===1&&scanned[0]===link,'generated QR does not match URL')
   const widths=[720,540,480,360]
   for(const width of widths){
     const codes=decoded(image,width,true)
     assert(codes.length===1&&codes[0]===link,'QR changed or unreadable at '+width+'px')
   }
   console.log('PASS',tag,'QR matches link, extra passing widths',widths,'length',link.length,'parcel',Array.from(objects.values())[0].parcel.length)
   phase='new recipient'
   const q=active=await makeCtx(false)
   // The recipient has no sender cookies, album, clipboard or cached key.
   await q.goto(scanned[0])
   await q.waitForSelector('#openCard')
   assert(!await q.isVisible('#spReceipt'))
   assert.equal(await q.evaluate(()=>navigator.language),'en-US')
   assert.match(await q.getAttribute('html','lang'),/^zh/)
   assert.match(await q.innerText('#openCard'),/拆/)
   assert((await q.innerText('#pop')).includes(names.to))
   assert((await q.innerText('#pop')).includes(names.from))
   assert.equal(await q.locator('#pop .ps-open-art').count(),1)
   assert.equal(await q.getAttribute('#pop .sp-envelope','data-wrap'),qr?'rose':'midnight')
   phase='open letter'
   await q.click(qr?'#openCard':'#pop .ps-open-art')
   await q.waitForSelector('.sp-guest #current .sheet')
   assert(!(await q.isVisible('#arrival')))
   assert.equal((await q.textContent('#current .place')).trim(),names.place)
   alike(photo,await signature(q,'#current .photo img'),tag+' photo')
   await q.click('#spTurn')
   await q.waitForSelector('#current .sheet.turned')
   alike(back,await signature(q,'#current .letterArt img'),tag+' written face')
   assert.equal(await q.textContent('#current .note'),names.note)
   if(oldDir===newDir){
     await q.click('#current .readFull')
     assert.equal(await q.textContent('dialog.readingPaper p'),names.note)
     await q.click('dialog.readingPaper button')
     await q.waitForSelector('dialog.readingPaper',{state:'detached'})
   }
   assert((await q.textContent('#current .names')).includes(names.to))
   assert((await q.textContent('#current .names')).includes(names.from))
   phase='save on the recipient device'
   const sentCalls=calls.slice()
   assert.equal(await q.innerText('#spReceipt'),'保存明信片')
   await q.click('#spReceipt')
   async function checkReceipt(front){
     await q.waitForSelector('#printDialog.receivedPrint #printPreview:visible')
     const mode=q.locator('.receiptModes button[aria-pressed=true]')
     assert.equal(await mode.innerText(),front?'仅正面':'正反面长图')
     const image=q.locator('#printPreview')
     const [w,h]=await image.evaluate(async im=>{await im.decode();return [im.naturalWidth,im.naturalHeight]})
     assert(w>=1080 && (front ? h/w>0.75&&h/w<0.83 : h/w>1.48&&h/w<1.56),'bad postcard dimensions')
     const file=Buffer.from((await image.getAttribute('src')).split(',')[1],'base64')
     assert.equal(file.readUInt16BE(0),0xffd8)
     assert.deepEqual(decoded(file,1080),[],'no QR on the saved card')
     if(qr){
       const [saved]=await Promise.all([q.waitForEvent('download'),q.click('#saveProof')])
       assert(fs.readFileSync(await saved.path()).equals(file),'saved the wrong image')
     }else{
       assert(!await q.isVisible('#saveProof'))
       assert.match(await q.innerText('#printDialog'),/长按上图/)
       assert.equal(await image.evaluate(im=>getComputedStyle(im).pointerEvents),'auto')
     }
     return file
   }
   const both=await checkReceipt(false)
   await q.locator('.receiptModes button').last().click()
   const front=await checkReceipt(true)
   assert(!front.equals(both))
   await q.click('#printClose')
   await q.waitForSelector('#printDialog',{state:'detached'})
   assert.deepEqual(calls,sentCalls,'receipt export must stay local')
   assert(await q.isVisible('#current .sheet.turned'))
   console.log('PASS',tag,'received JPG, both sides and front only, no QR or extra letter requests',qr?'download':'WeChat')
   await q.click('#spTurn')
   await q.waitForSelector('#current .sheet:not(.turned)')
   await q.click('#next')
   await q.waitForSelector('#spReceipt',{state:'hidden'})
   await q.click('#prev')
   await q.waitForSelector('#spReceipt:visible')
   assert.deepEqual(errors,[])
   assert.equal(calls.filter(v=>v==='put').length,1)
   assert(calls.includes('get'))
   console.log('PASS',tag,'preview and open from fresh English browser in Chinese, both sides, names, note, no plaintext',calls,metrics)

   phase='revoke'
   active=p
   await p.click('#printClose')
   await p.reload()
   await p.click('#catMail')
   assert.match(await card.locator('.localBadge').innerText(),/已存本机.*已生成收信码/)
   await card.locator('[data-i]').click()
   assert(await p.inputValue('#url')===link,'reopening must reuse this letter link')
   await p.click('#revokeLetter')
   await p.waitForSelector('#makeLetter')
   assert.equal(objects.size,0)
   assert.equal(calls.filter(v=>v==='drop').length,1)
   assert.match(await p.innerText('#log'),/撤回/)
   assert.equal(await p.textContent('.ministage .note'),names.note)
   phase='check local card after revoke'
   await p.click('[data-act="mine"]')
   await p.waitForSelector('#retryShelf')
   assert.match(await card.locator('.localBadge').innerText(),/已存本机.*可生成收信码/)
   await card.locator('[data-i]').click()
   await p.waitForSelector('#makeLetter')
   assert.equal(await p.textContent('.ministage .note'),names.note)
   phase='rescan revoked link'
   active=q
   await q.reload()
   await q.waitForSelector('#retryPickup')
   assert.match(await q.innerText('.pickUp p'),/撤回/)
   assert(!await q.isVisible('#spReceipt'))
   assert.equal(await q.locator('#openCard').count(),0)
   assert(!(await q.innerText('body')).includes(names.note))
   const callCount=calls.length
   phase='stripped fragment'
   await q.goto('about:blank')
   await q.goto(link.split('#')[0])
   await q.waitForSelector('#retryPickup')
   assert.match(await q.innerText('.pickUp p'),/不完整/)
   assert.equal(await q.locator('#openCard').count(),0)
   assert.equal(calls.length,callCount)
   phase='unavailable service must not create a site QR'
   postUnavailable=true
   await p.click('#makeLetter')
   await p.waitForSelector('#makeLetter:enabled')
   assert.match(await p.innerText('#log'),/重试/)
   assert.equal(await p.locator('#url,#printPreview').count(),0)
   assert.equal(await p.textContent('.ministage .note'),names.note)
   assert.equal(objects.size,0)
   assert.deepEqual(errors,[])
   console.log('PASS',tag,'reused URL, revoked while keeping local card, rejected revoked and truncated links, no homepage fallback on send failure',calls)

 }catch(e){
   console.error('FAIL',tag,phase,e.stack.split('\n').slice(0,6).join('\n').slice(0,500),errors,calls)
   if(active&&!active.isClosed())console.error('status',await active.locator('#log,#ttl,#fail').allTextContents().catch(()=>[]))
   process.exitCode=1
 }finally{await Promise.all(ctxs.map(x=>x.close()))}
}
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--disable-background-networking']})
 try{for(const qr of [false,true])await run(browser,qr)}
 finally{await browser.close()}
})()
