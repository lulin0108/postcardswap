'use strict'
// Exercise both on-device stores from the sender's UI, without using the mail service.
const {chromium}=require('playwright')
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const newDir=path.resolve(process.env.SITE_DIR||path.join(__dirname,'../../pages'))
const oldDir=process.env.OLD_SITE_DIR?path.resolve(process.env.OLD_SITE_DIR):newDir
const home='https://lulin0108.github.io/postcardswap/'
const entries=['','preview/'],dbs=['postcardswap-pages-1','postcardswap-preview-pages-1']
const labels=['测试旧卡一','测试旧卡二'],errors=[]
const recover=i=>home+entries[i]+'?recover=1'
const pieces=p=>p.locator('#pop .mailPiece')
const card=(p,i)=>pieces(p).filter({hasText:labels[i]})
const again=p=>p.getByRole('button',{name:/重新查找/})

async function write(p,i){
  await p.goto(home+entries[i])
  await p.click('#write')
  await p.click('#pop .choices button')
  await p.fill('#place',labels[i])
  await p.fill('#from','虚构邮差')
  await p.fill('#to','测试员'+i)
  await p.fill('#note','原留言'+i)
  await p.click('#finish')
  await p.waitForSelector('#pop[data-kind=ready] :is(#previewPrint,#makeLetter)')
}

async function context(browser,seed=false){
  const ctx=await browser.newContext({viewport:{width:390,height:844},locale:'zh-CN',isMobile:true,hasTouch:true,
    reducedMotion:'reduce',serviceWorkers:'block',timezoneId:'Asia/Shanghai',
    userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1'})
  ctx.setDefaultTimeout(20000)
  let root=seed?oldDir:newDir
  await ctx.addInitScript(()=>Object.defineProperty(navigator,'doNotTrack',{get:()=>'1'}))
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url())
    const file=path.resolve(root,url.pathname.slice(new URL(home).pathname.length)+(url.pathname.endsWith('/')?'index.html':''))
    if(req.method()==='GET'&&req.url().startsWith(home)&&file.startsWith(root+path.sep)&&fs.existsSync(file))return route.fulfill({path:file})
    errors.push(req.method()+' '+url.pathname)
    return route.abort()
  })
  ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)))
  if(seed){
    const p=await ctx.newPage()
    for(const i of [0,1]){
      await write(p,i)
      assert.match(await p.innerText('.sendpic .muted'),/已存入/)
    }
    await p.close()
    root=newDir
    assert.deepEqual(errors,[])
    console.log('PASS',oldDir===newDir?'current':'legacy','UI saved one card in each store')
  }
  return ctx
}

// Fail a single database, or all local writes. Leave real IndexedDB intact for the retry.
async function fault(p,mode,db){
  await p.addInitScript(({mode,db})=>{
    window.injections=[]
    const methods={read:['count','openCursor'],open:['open'],write:['put','add']}[mode]
    for(const method of methods){
      const proto=mode==='open'?IDBFactory.prototype:IDBObjectStore.prototype
      const fn=proto[method]
      proto[method]=function(...args){
        const name=mode==='open'?args[0]:this.transaction.db.name
        if((!db||name===db)&&!sessionStorage.getItem('qa.recovered')){
          window.injections.push(method)
          throw new DOMException('Simulated local database error',mode==='write'?'QuotaExceededError':'UnknownError')
        }
        return fn.apply(this,args)
      }
    }
  },{mode,db})
}

async function release(p,mode){
  const injected=await p.evaluate(()=>{
    sessionStorage.setItem('qa.recovered','1')
    return window.injections
  })
  assert(injected.length,'fault injection did not run')
  if(mode==='read')assert.deepEqual([...new Set(injected)].sort(),['count','openCursor'])
}

async function status(p,pattern){
  const el=p.locator('#recoveryStatus').filter({hasText:pattern})
  await el.waitFor()
  return (await el.innerText()).trim().replace(/\s+/g,' ')
}

async function both(p){
  await card(p,0).waitFor()
  await card(p,1).waitFor()
  const text=await status(p,/官网\s*1\s*张/)
  assert.match(text,/扫码页\s*1\s*张/)
  assert.doesNotMatch(text,/失败/)
  assert.equal(await pieces(p).count(),2)
}

async function checkReady(p,i){
  await p.waitForSelector('#pop[data-kind=ready] #makeLetter:enabled')
  assert.equal(await p.textContent('#pop .ministage .note'),'原留言'+i)
  assert.deepEqual(errors,[])
}

async function photo(p,i){
  await card(p,i).locator('[data-i] img').first().click()
  await checkReady(p,i)
}

async function read(ctx,sub,mode='normal'){
  const p=await ctx.newPage(),failed=mode==='read'?sub:1-sub
  try{
    if(mode!=='normal')await fault(p,mode,dbs[failed])
    await p.goto(recover(sub))
    if(mode!=='normal'){
      await card(p,1-failed).waitFor()
      await status(p,/读取失败/)
      assert.equal(await pieces(p).count(),1)
      await release(p,mode)
      await again(p).click()
    }
    await both(p)
    await photo(p,mode==='normal'?1-sub:failed)
    console.log('PASS',entries[sub]||'home',mode,'found both cards, photo opens matching message and send control')
  }catch(e){
    console.error('FAIL',entries[sub]||'home',mode,await p.locator('#ttl,#recoveryStatus,.empty,.pcLocal').allInnerTexts().catch(()=>[]))
    throw e
  }finally{await p.close()}
}

async function empty(ctx,sub){
  const p=await ctx.newPage()
  try{
    await p.goto(recover(sub))
    await again(p).waitFor()
    await status(p,/\S/)
    assert.equal(await pieces(p).count(),0)
    await again(p).click()
    await again(p).waitFor()
    const s=await status(p,/\S/)
    assert.equal(await pieces(p).count(),0)
    assert.deepEqual(errors,[])
    console.log('PASS',entries[sub]||'home','empty retry',s)
  }finally{await p.close()}
}

async function writeFailure(browser,sub){
  const ctx=await context(browser),p=await ctx.newPage()
  try{
    await fault(p,'write')
    await write(p,sub)
    await p.waitForSelector('#retryLocal')
    await checkReady(p,sub)
    await p.click('#pop [data-act=mine]')
    await photo(p,sub)
    await release(p,'write')
    await p.click('#retryLocal')
    await p.locator('.sendpic .muted').filter({hasText:/已存入/}).waitFor()
    await checkReady(p,sub)
    await p.close()
    const q=await ctx.newPage()
    await q.goto(recover(1-sub))
    await card(q,sub).waitFor()
    assert.equal(await pieces(q).count(),1)
    await photo(q,sub)
    assert.equal(await q.locator('#retryLocal').isVisible(),false)
    console.log('PASS',entries[sub]||'home','unsaved card browsable, saved on retry, reopened from other entry')
  }catch(e){
    if(!p.isClosed())console.error('FAIL write',sub,await p.locator('#ttl,.sendpic .muted,#log,#recoveryStatus').allTextContents().catch(()=>[]))
    throw e
  }finally{await ctx.close()}
}

;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--disable-background-networking']})
  try{
    const seeded=await context(browser,true)
    for(const sub of [0,1])for(const mode of ['normal','read','open'])await read(seeded,sub,mode)
    await seeded.close()
    const blank=await context(browser)
    for(const sub of [0,1])await empty(blank,sub)
    await blank.close()
    for(const sub of [0,1])await writeFailure(browser,sub)
    assert.deepEqual(errors,[])
    console.log('PASS recovery without external requests')
  }finally{await browser.close()}
})().catch(e=>{console.error(e,errors);process.exitCode=1})
