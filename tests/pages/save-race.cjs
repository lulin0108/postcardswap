'use strict'
// Test a slow sample fetch and a slow IndexedDB read-back, not just the happy path.
// All transport stays local. No access to user databases or the real service.
const assert=require('node:assert/strict'),{chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path')
const root=path.resolve(process.env.SITE_DIR||path.join(__dirname,'../../pages'))
const site='https://lulin0108.github.io/postcardswap/'
const opts={locale:'zh-CN',timezoneId:'Asia/Shanghai',viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'}
const first={to:'小猫甲',from:'虚构邮局',note:'第一版留言'},second={to:'小猫乙',from:'虚构邮局',note:'第二封留言'}
async function fill(p,names){
 for(const [key,value] of Object.entries(names))await p.fill('#'+key,value)
}
async function ready(p,names){
 await p.waitForSelector('#pop[data-kind=ready] #makeLetter')
 assert.match(await p.innerText('.sendpic .muted'),/已存入/)
 assert.equal(await p.textContent('.ministage .note'),names.note)
 assert((await p.textContent('.ministage .addressLine')).includes(names.to))
}
async function run(b,sub,mode){
 const sample=mode==='scene'||mode==='timeout'
 const errors=[],ctx=await b.newContext(opts)
 ctx.setDefaultTimeout(9000)
 let signal,proceed,hit=false
 const held=new Promise(r=>signal=r),release=new Promise(r=>proceed=r)
 await ctx.addInitScript(()=>Object.defineProperty(navigator,'doNotTrack',{get:()=>'1'}))
 await ctx.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),f=path.resolve(root,url.pathname.slice('/postcardswap/'.length)+(url.pathname.endsWith('/')?'index.html':''))
   if(req.method()==='GET'&&url.href.startsWith(site)&&f.startsWith(root+path.sep)&&fs.existsSync(f)){
    if(sample&&!hit&&req.resourceType()==='fetch'&&/scene-[1-7]\.webp/.test(url.pathname)){
     hit=true;signal();await release
     return route.fulfill(mode==='timeout'?{path:f}:{status:503,body:''})
    }
    return route.fulfill({path:f})
   }
   errors.push(req.method()+' '+url.pathname);return route.abort()
 })
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message))
 if(!sample)await p.addInitScript(()=>{
   // Delay only the app's first completion callback after an actual save and read.
   const proto=IDBTransaction.prototype,desc=Object.getOwnPropertyDescriptor(proto,'oncomplete')
   const read=IDBObjectStore.prototype.get,add=IDBObjectStore.prototype.add,put=IDBObjectStore.prototype.put
   let wrote=false
   const gate=new WeakSet()
   for(const [key,original] of [['add',add],['put',put]])IDBObjectStore.prototype[key]=function(...args){
     if(this.name==='cards')wrote=true
     return original.apply(this,args)
   }
   IDBObjectStore.prototype.get=function(...args){
     if(wrote&&this.name==='cards'&&!window.releaseRead)gate.add(this.transaction)
     return read.apply(this,args)
   }
   Object.defineProperty(proto,'oncomplete',{...desc,set(done){
     if(typeof done!=='function')return desc.set.call(this,done)
     return desc.set.call(this,function(...args){
       if(!gate.has(this)||window.releaseRead)return done.apply(this,args)
       window.releaseRead=()=>done.apply(this,args)
     })
   }})
 })
 try{
   await p.goto(site+sub)
   await p.click('#write');await p.click('.choices button:nth-child(2)')
   await fill(p,first)
   await p.click('#finish')
   if(sample){
      let timer
      try{await Promise.race([held,new Promise((_,no)=>timer=setTimeout(()=>no(Error('No sample fetch')),6000))])}
      finally{clearTimeout(timer)}
   }else await p.waitForFunction(()=>typeof window.releaseRead==='function')
   const unlocked=await p.evaluate(()=>['#to','#from','#note','#reset','.choices button','#finish'].filter(s=>{
     const el=document.querySelector(s);return el&&!el.closest('[inert]')&&!el.matches(':disabled')&&!el.readOnly
   }))
   assert.deepEqual(unlocked,[],'Pending save accepts edits that can be silently dropped: '+unlocked.join(' '))
   assert(await p.isDisabled('#pop .dhead .x'),'Close still enabled')
   await p.mouse.click(1,1)
   assert(await p.isVisible('#pop[data-kind=make] #note'),'Backdrop closed an in-flight save')
   await p.keyboard.press('Escape')
   assert(await p.isVisible('#pop[data-kind=make] #note'),'Escape closed an in-flight save')
   if(sample){
     if(mode==='timeout'){
       await p.waitForFunction(()=>/超时/.test(document.querySelector('#fail')?.innerText),null,{timeout:23000})
       proceed()
     }else{
       proceed()
       await p.waitForFunction(()=>/样图加载失败/.test(document.querySelector('#fail')?.innerText))
     }
     assert(await p.isEnabled('#pop .dhead .x'),'Close not restored')
     assert.equal(await p.inputValue('#to'),first.to)
     assert.equal(await p.inputValue('#note'),first.note)
     await fill(p,second)
     await p.click('#finish')
     await ready(p,second)
   }else if(mode==='reopen'){
     // Simulate a system close while the original read-back is still pending.
     await p.evaluate(()=>document.querySelector('#pop').close())
     await p.waitForSelector('#pop #finish',{state:'detached'})
     await p.click('#write')
     await fill(p,second)
     await p.evaluate(()=>window.releaseRead())
     await p.click('#finish')
     await ready(p,second)
   }else{
     await p.evaluate(()=>window.releaseRead())
     await ready(p,first)
     await p.click('#copyDesign')
     assert.equal(await p.inputValue('#to'),first.to)
     await fill(p,second)
     await p.click('#finish')
     await ready(p,second)
   }
   await p.reload()
   await p.click('#catMail')
   const n=sample?1:2
   await p.waitForFunction(n=>document.querySelectorAll('#pop .mailPiece').length===n,n)
   const notes=[]
   for(let i=0;i<n;i++){
     await p.locator('#pop .mailPiece [data-i]').nth(i).click()
     await p.waitForSelector('#makeLetter')
     notes.push(await p.textContent('.ministage .note'))
     await p.click('#pop [data-act=mine]')
     await p.waitForSelector('#retryShelf')
   }
   assert.deepEqual(notes.sort(),(sample?[second.note]:[first.note,second.note]).sort())
   assert.deepEqual(errors,[])
   console.log('PASS',sub||'home',mode,'pending save, continued editing, verified after reload')
 }finally{proceed();await ctx.close()}
}
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--disable-background-networking']})
 try{
  for(const sub of ['','preview/'])for(const mode of ['scene','storage','reopen','timeout']){
    try{await run(b,sub,mode)}catch(e){console.error('FAIL',sub||'home',mode,e.message.slice(0,280));process.exitCode=1}
  }
 }finally{await b.close()}
})()
