const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs")
process.chdir(require("node:path").resolve(__dirname,".."))
const memory=new Map(),sent=[]
const env={POST_KEY:'test-owner',MAIL_FROM:'mail@example.test',SITE_URL:'https://ps.test',
EMAIL:{async send(msg){sent.push(msg);return {messageId:'local'}}},
ASSETS:{fetch(){return new Response(fs.readFileSync('dist/index.html'),{headers:{'Content-Type':'text/html;charset=utf-8'}})}},
CARDS:{async put(k,d){memory.set(k,await new Response(d).arrayBuffer())},async get(k){if(!memory.has(k))return null;let r=new Response(memory.get(k));r.size=memory.get(k).byteLength;return r},async delete(k){memory.delete(k)},async list({prefix}){return {objects:[...memory.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))}}}}
;(async()=>{
const worker=(await import('../worker.mjs')).default
const b=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined})
const pages=[],errors=[]
async function browser(url,w,language='en-US'){
let p=await b.newPage({locale:language,viewport:{width:w,height:w>500?920:844},reducedMotion:'reduce'});pages.push(p)
p.setDefaultTimeout(6000);p.on('pageerror',e=>errors.push(e.message))
await p.route('https://ps.test/**',async route=>{
let r=route.request(),headers=await r.allHeaders(),body=r.postDataBuffer()
if(body)headers['content-length']=String(body.length)
let req=new Request(r.url(),{method:r.method(),headers,body:body||undefined})
let resp=await worker.fetch(req,env);if(!resp.ok)console.log(req.method,new URL(r.url()).pathname,resp.status,await resp.clone().text())
await route.fulfill({status:resp.status,headers:Object.fromEntries(resp.headers),body:Buffer.from(await resp.arrayBuffer())})
})
await p.goto(url);return p}
try{
let origin='https://ps.test/'
let unauthorized=await worker.fetch(new Request(origin+'api/cards',{method:'POST'}),env)
assert.equal(unauthorized.status,403)
let p=await browser(origin,1400);await p.waitForFunction(()=>service.online)
const click=async s=>p.locator(s).first().click()
assert.equal(await p.evaluate(()=>locale),'en')
await p.click('header .langSwitch');await p.reload();await p.waitForFunction(()=>service.online)
assert.equal(await p.evaluate(()=>locale),'zh')
await p.click('header .langSwitch')
assert.equal(await p.evaluate(()=>locale),'en')
await click('#write');await click('.choices button');const board=await p.locator('#inkCanvas').boundingBox()
await p.mouse.move(board.x+30,board.y+70);await p.mouse.down();await p.mouse.move(board.x+120,board.y+105,{steps:13});await p.mouse.up()
await click('#undo');assert(await p.isDisabled('#undo'));await click('#redo')
await click('[data-jmode="sticker"]');await click('[data-pick="2"]');await p.waitForSelector('.decal.on')
await click('[data-jmode="stamp"]');await click('#craftPost');await p.waitForSelector('#pressStamp:enabled');await click('#pressStamp');await p.waitForSelector('.decal:nth-child(2)')
await click('[data-font="2"]');await click('[data-letter="1"]');await p.fill('#to','收件人小桃');await p.fill('#note','一起看海 <3 ! 换一张');await p.fill('#from','小李');await click('#finish');await click('[data-method="1"]')
await click('#gen');await p.fill('#key','test-owner');await click('#gen')
await p.waitForSelector('#url');let link=await p.inputValue('#url')
assert(link.startsWith(origin+'#card/'));assert.equal(memory.size,4)
let guest=await browser(link,390,'zh-CN');await guest.waitForSelector('#openCard')
assert.equal(await guest.innerText('#openCard'),'拆开看看')
await guest.click('#pop .langSwitch')
assert.equal(await guest.innerText('#openCard'),'Open postcard')
assert((await guest.innerText('.letterOpen')).includes('收件人小桃'))
await guest.click('#openCard');await guest.waitForFunction(()=>document.querySelector('#current img').naturalWidth>0)
await guest.waitForFunction(()=>document.querySelector('.letterArt img')?.naturalWidth===1440&&document.querySelector('#current .thumbPaint')?.naturalWidth===1440)
assert.equal(await guest.evaluate(async()=>{let a=document.querySelector('#current .thumbPaint'),c=document.createElement('canvas');c.width=1440;c.height=960;let g=c.getContext('2d');g.drawImage(a,0,0);return g.getImageData(1170,345,1,1).data[3]}),255)
await guest.click('#current .sheet');assert((await guest.locator('#current .note').innerText()).includes('<3 ! 换一张'));assert.equal(await guest.evaluate(()=>other.length),0)
console.log('Link opened in separate browser; unlisted by default')
await click('[data-method="2"]');await p.fill('#email','demo@example.org')
p.once('dialog',d=>d.dismiss());await click('#deliver');assert.equal(sent.length,0)
p.once('dialog',d=>d.accept());await click('#deliver');await p.waitForFunction(()=>document.querySelector('.sendpanel').textContent.includes('has accepted'));assert.equal(sent.length,1);assert(sent[0].text.includes(link));assert(sent[0].subject.includes('postcard'))
console.log('Mail confirmed once to mock transport')
await click('#public');assert.equal(memory.size,4);await click('#apply');await p.waitForFunction(()=>mine[0]?.gallery)
let stranger=await browser(origin,390);await stranger.waitForFunction(()=>other.length===1)
let entry=await stranger.evaluate(()=>other[0]);assert.equal(entry.to,'');assert(entry.backArt.includes('/gallery/'));assert(!JSON.stringify(entry).includes('收件人小桃'));assert(!JSON.stringify(entry).includes('demo@example.org'));assert(!JSON.stringify(entry).includes(link.split('/').pop()))
await click('#public');await click('#apply');await p.waitForFunction(()=>!mine[0].gallery)
assert.equal(memory.size,4);assert.equal((await worker.fetch(new Request(origin+entry.src.slice(1)),env)).status,404)
await click('[data-method="1"]');p.once('dialog',d=>d.accept());await click('#revoke');await p.waitForSelector('#gen')
assert.equal(memory.size,0);assert.equal((await worker.fetch(new Request(origin+'api/cards/'+link.split('/').pop()),env)).status,404)
console.log('Public view, hidden recipient, unpublish, revoke OK');assert.deepEqual(errors,[])
}finally{console.log(errors);await b.close()}
})().catch(e=>{console.error(e);process.exit(1)})
