'use strict'
// Test local durability after commit and after a full browser restart. All origins are intercepted.
const {chromium}=require('playwright')
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const root=path.resolve(process.env.SITE_DIR||path.join(__dirname,'../../pages'))
const home='https://lulin0108.github.io/postcardswap/'
const entries=[home,home+'preview/'],recover=i=>entries[i]+'?recover=1'
const names={place:'测试岛',from:'虚构邮局',to:'测试员',note:'星星 & 海鸥 <测试> QA 7581'}
const errors=[]
const cards=p=>p.locator('#pop .mailPiece')

async function session(browser,profile){
  const options={locale:'zh-CN',timezoneId:'Asia/Shanghai',viewport:{width:390,height:844},
    isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block',acceptDownloads:true,
    userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1'}
  const ctx=profile?await chromium.launchPersistentContext(profile,{...options,...launch}):await browser.newContext(options)
  ctx.setDefaultTimeout(20000)
  await ctx.addInitScript(()=>Object.defineProperty(navigator,'doNotTrack',{get:()=>'1'}))
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url())
    const file=path.resolve(root,url.pathname.slice(new URL(home).pathname.length)+(url.pathname.endsWith('/')?'index.html':''))
    if(req.method()==='GET'&&req.url().startsWith(home)&&file.startsWith(root+path.sep)&&fs.existsSync(file))return route.fulfill({path:file})
    errors.push(req.method()+' '+url.pathname)
    await route.abort()
  })
  ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)))
  return ctx
}

// Commit the real write. For one verification per attempt, throw or read an absent key.
// Record complete in capture phase, ahead of the app's transaction.oncomplete callback.
async function simulate(p,mode){
  await p.addInitScript(mode=>{
    const proto=IDBObjectStore.prototype,read=proto.get
    const state=window.qaVault={writes:0,commits:0,checks:[],failNext:true}
    for(const method of ['add','put']){
      const save=proto[method]
      proto[method]=function(...args){
        if(this.name==='cards'){
          state.writes++
          this.transaction.addEventListener('complete',()=>state.commits++,{capture:true,once:true})
        }
        return save.apply(this,args)
      }
    }
    proto.get=function(key){
      if(this.name==='cards'&&state.writes){
        const fail=state.failNext
        state.checks.push({key,writes:state.writes,commits:state.commits,fail})
        if(fail){
          state.failNext=false
          if(mode==='throw')throw new DOMException('Simulated verification error','UnknownError')
          return read.call(this,'qa-absent-key')
        }
      }
      return read.call(this,key)
    }
  },mode)
}

async function compose(p,i){
  await p.goto(entries[i])
  await p.click('#write')
  await p.setInputFiles('#file',path.join(root,'scene-4.webp'))
  await p.waitForFunction(()=>draft?.src?.startsWith('data:image/jpeg')&&document.querySelector('#fail').textContent==='')
  for(const [k,v] of Object.entries(names))await p.fill('#'+k,v)
  await p.click('#finish')
}

async function ready(p,saved){
  await p.waitForSelector('#pop[data-kind=ready] #makeLetter:enabled')
  if(saved)await p.locator('.sendpic .muted').filter({hasText:/已存入/}).waitFor()
  else await p.waitForSelector('#retryLocal:enabled')
  assert.equal(await p.locator('#retryLocal').isVisible(),!saved)
  assert.equal((await p.innerText('.sendpic .muted')).includes('已存入'),saved)
  assert.equal(await p.textContent('#pop .ministage .note'),names.note)
  assert.deepEqual(errors,[])
}

async function flip(p){
  const sheet=p.locator('#pop .ministage .sheet')
  await sheet.click()
  await p.waitForSelector('#pop .ministage .sheet.turned[aria-pressed=true]')
  assert.equal(await sheet.locator('.note').textContent(),names.note)
  const address=await sheet.locator('.addressLine').textContent()
  for(const name of [names.from,names.to])assert(address.includes(name))
  for(const sel of ['.photo img','.letterArt img']){
    const size=await sheet.locator(sel).first().evaluate(async im=>{await im.decode();return im.naturalWidth})
    assert(size>300,'missing image on '+sel)
  }
  await sheet.click()
  await p.waitForSelector('#pop .ministage .sheet[aria-pressed=false]')
}

// Count persisted records directly, so a de-duplicated view cannot hide double writes.
async function ids(p){
  return p.evaluate(async()=>{
    const all=[]
    for(const {name} of await indexedDB.databases()){
      if(!['postcardswap-pages-1','postcardswap-preview-pages-1'].includes(name))continue
      const db=await new Promise((resolve,reject)=>{
        const req=indexedDB.open(name)
        req.onsuccess=()=>resolve(req.result)
        req.onerror=()=>reject(req.error)
      })
      try{
        const req=db.transaction('cards').objectStore('cards').getAllKeys()
        all.push(...await new Promise((resolve,reject)=>{
          req.onsuccess=()=>resolve(req.result)
          req.onerror=()=>reject(req.error)
        }))
      }finally{db.close()}
    }
    return all
  })
}

async function reopen(p,i){
  await p.goto(recover(i))
  await p.reload()
  await p.waitForSelector('#retryShelf')
  assert.equal(await cards(p).count(),1)
  await cards(p).filter({hasText:names.place}).locator('[data-i] img').first().click()
  await ready(p,true)
  await flip(p)
}

async function writer(browser,i,mode){
  const ctx=await session(browser),p=await ctx.newPage()
  try{
    await simulate(p,mode)
    await compose(p,i)
    await ready(p,false)
    const original=await ids(p)
    assert.equal(original.length,1)
    const first=await p.evaluate(()=>window.qaVault.checks[0])
    assert.deepEqual(first,{key:original[0],commits:1,writes:1,fail:true})
    if(mode==='throw'){
      await p.evaluate(()=>window.qaVault.failNext=true)
      await p.click('#retryLocal')
      await p.waitForFunction(()=>window.qaVault.checks.filter(x=>x.fail).length===2)
      await ready(p,false)
      assert.deepEqual(await ids(p),original)
    }
    await p.click('#retryLocal')
    await ready(p,true)
    assert.deepEqual(await ids(p),original)
    const state=await p.evaluate(()=>window.qaVault)
    assert(state.checks.some(x=>!x.fail&&x.key===original[0]&&x.commits===state.writes))
    await reopen(p,1-i)
    assert.deepEqual(await ids(p),original)
    console.log('PASS',mode,'verified after commit, retried without duplicates, reopened from the other entry')
  }finally{await ctx.close()}
}

const launch={executablePath:process.env.CHROME_PATH||undefined,args:['--disable-background-networking']}
async function restart(){
  const profile=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'postcard-qa-'))
  let ctx
  try{
    const keys=[]
    for(const i of [0,1]){
      ctx=await session(null,profile)
      const p=await ctx.newPage()
      await p.addInitScript(()=>{
        window.persistCalls=0
        // An unavailable persistence grant must not break local saves.
        Object.defineProperty(navigator.storage,'persist',{value:()=>{window.persistCalls++;return Promise.resolve(false)}})
      })
      await compose(p,i)
      await ready(p,true)
      assert.equal(await p.evaluate(()=>window.persistCalls),1)
      const found=await ids(p)
      assert.equal(found.length,i+1)
      keys.push(...found.filter(k=>!keys.includes(k)))
      await ctx.close();ctx=null
    }
    ctx=await session(null,profile)
    const q=await ctx.newPage()
    await q.goto(home)
    await q.click('#catMail')
    await q.waitForSelector('#retryShelf')
    assert.equal(await cards(q).count(),2)
    assert.deepEqual((await ids(q)).sort(),keys.sort())
    for(const i of [0,1]){
      await cards(q).nth(i).locator('[data-i]').click()
      await ready(q,true)
      await flip(q)
      await q.click('[data-act=mine]')
      await q.waitForSelector('#retryShelf')
    }
    assert.deepEqual(errors,[])
    console.log('PASS two cards automatically saved in the same profile, verified both sides after full browser restarts without uploads')
  }finally{
    if(ctx)await ctx.close()
    fs.rmSync(profile,{recursive:true,force:true})
  }
}
;(async()=>{
  const browser=await chromium.launch(launch)
  try{
    for(const [i,mode] of ['throw','empty'].entries())await writer(browser,i,mode)
  }finally{await browser.close()}
  await restart()
  assert.deepEqual(errors,[])
})().catch(e=>{console.error(e,errors);process.exitCode=1})
