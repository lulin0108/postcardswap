const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {chromium}=require('playwright')
const html=fs.readFileSync(path.join(__dirname,'../dist/admin.html'))
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
const origin='https://ps.test',token='test-admin-'.repeat(4)
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined})
 try{
  for(const width of [1280,360]){
   const p=await browser.newPage({viewport:{width,height:820}})
   p.setDefaultTimeout(10000)
   const errors=[],events=[],done=[]
   p.on('pageerror',e=>errors.push(e.message))
   let items=['review','report','review','report'].map((kind,i)=>({
    id:'id'+i,kind,createdAt:Date.now(),reason:kind==='review'?'uncertain':'privacy',count:1,video:false
   }))
   await p.route('**/*',async route=>{
    const r=route.request(),url=new URL(r.url())
    if(url.origin!==origin||url.search||url.hash){errors.push('Unexpected URL');return route.abort()}
    if(url.pathname==='/admin')return route.fulfill({body:html,contentType:'text/html; charset=utf-8'})
    if(!url.pathname.startsWith('/api/admin/'))return route.fulfill({status:404})
    if(r.headers().authorization!=='Bearer '+token)return route.fulfill({status:401})
    const [id,action]=url.pathname.slice('/api/admin/'.length).split('/')
    events.push([id,action])
    if(id==='queue')return route.fulfill({json:{items,quota:{bytes:1300,cards:1,maxCards:40,maxBytes:52428800},turnstile:true,ai:true}})
    if(!items.some(x=>x.id===id))return route.fulfill({status:404})
    if(action==='resolve'){
     assert.equal(r.method(),'POST')
     done.push(r.postDataJSON().decision);items=items.filter(x=>x.id!==id)
     return route.fulfill({json:{ok:true}})
    }
    if(action)return route.fulfill({body:png,contentType:'image/png'})
    return route.fulfill({json:{from:'<img src=x>',to:'private-recipient',place:'福州',date:'2026',note:'<script>alert(1)</script>',overlay:true,ink:true,video:false}})
   })
   await p.goto(origin+'/admin')
   assert.equal(events.length,0)
   await p.fill('#token','wrong');await p.click('#enter');await p.waitForSelector('#authError:visible')
   assert.equal(await p.inputValue('#token'),'')
   await p.fill('#token',token);await p.click('#enter');await p.waitForSelector('#desk:visible')
   assert.equal(events.length,1)
   assert.equal(await p.evaluate(()=>Object.keys(localStorage).length+Object.keys(sessionStorage).length),0)
   assert(!await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth))
   const open=async()=>{await p.locator('#queue button').first().click();await p.waitForSelector('#card:visible')}
   const confirm=async(id,yes=true)=>{
    p.once('dialog',d=>yes?d.accept():d.dismiss())
    await p.click('#'+id)
    if(yes)await p.waitForSelector('#refresh:enabled')
   }
   await open()
   assert.equal(events.length,2)
   assert.equal(await p.locator('#media img').count(),0)
   assert.equal(await p.locator('#text img,#text script').count(),0)
   assert(!(await p.innerText('#text')).includes('private-recipient'))
   assert(await p.isDisabled('#approve'))
   await p.click('#reveal');await p.waitForSelector('#approve:enabled')
   assert.equal(await p.locator('#media img').count(),3)
   assert.equal(events.length,5)
   assert(!await p.evaluate(()=>document.querySelector('dialog').scrollWidth>document.querySelector('dialog').clientWidth))
   await p.click('#hide');assert.equal(await p.locator('#media img').count(),0)
   await confirm('approve',false);assert.equal(done.length,0)
   await confirm('approve');await open()
   assert(!await p.isVisible('#approve'))
   await confirm('remove',false);assert.equal(done.length,1)
   await confirm('remove');await open()
   await confirm('reject');await open();await confirm('dismiss')
   await p.waitForSelector('.empty')
   assert.deepEqual(done,['approve','remove','reject','dismiss'])
   await p.click('#logout')
   assert(await p.isVisible('#login'));assert.equal(await p.inputValue('#token'),'')
   assert.equal(await p.locator('#queue li').count(),0)
   assert.deepEqual(errors,[])
   await p.close();console.log('Admin privacy, auth, disposition and viewport OK',width)
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)})
