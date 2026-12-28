const {chromium}=require("playwright"),assert=require("node:assert/strict")
process.chdir(require("node:path").resolve(__dirname,".."))
;(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined})
try{
for(const phone of [false,true]){
const p=await browser.newPage({locale:"zh-CN",viewport:phone?{width:390,height:844}:{width:1440,height:940},hasTouch:phone,isMobile:phone,reducedMotion:'reduce'})
const errors=[];p.on('pageerror',e=>{console.log(e.message);errors.push(e.message)})
p.setDefaultTimeout(5000);await p.goto(require('node:url').pathToFileURL(require('node:path').resolve('dist/index.html')).href)
const q=s=>p.locator(s).first(),click=s=>q(s)[phone?'tap':'click']()
const shot=async name=>{if(process.env.SNAPSHOTS)await p.screenshot({path:'../PostcardSwap-'+name+(phone?'-mobile':'')+'.png'})}
const cdp=phone?await p.context().newCDPSession(p):null

const tab=k=>click('[data-jmode="'+k+'"]')
const pick=i=>click('[data-pick="'+i+'"]')
const range=async (sel,v)=>q(sel).evaluate((el,v)=>{el.value=v;for(let ev of ['input','change'])el.dispatchEvent(new Event(ev))},v)
async function drag(sel,dx,dy){
 const b=await q(sel).boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2
 if(phone){
 for(let i=0;i<=5;i++)await cdp.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:[{x:x+dx*i/5,y:y+dy*i/5}]})
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await p.waitForTimeout(65)
 }else{await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+dx,y+dy,{steps:5});await p.mouse.up()}
}
async function place(w,angle,x,y){
 await range('#pieceSize',w);await range('#pieceAngle',angle)
 const a=await p.evaluate(()=>pieceList(draft.lines[0]).at(-1))
 const b=await q('.board').boundingBox()
 await drag('.decal.on',(x-a.x)*b.width/1440,(y-a.y)*b.height/960)
 const end=await p.evaluate(()=>pieceList(draft.lines[0]).at(-1))
 assert(Math.abs(end.x-x)<9&&Math.abs(end.y-y)<9,JSON.stringify(end))
}
assert.equal(await p.evaluate(()=>soundMode),2)
const dimensions=await p.evaluate(()=>Promise.all(samples.map(async card=>{
 const im=new Image();im.src=card.src;await im.decode()
 return [im.naturalWidth,im.naturalHeight]
})))
assert.equal(dimensions.length,7)
assert(dimensions.every(([w,h])=>w>=1440&&h>=960))
await click('#write')
await p.waitForFunction(()=>context.state==='running'&&!!rainLoop)
await click('.studio .soundBtn')
await p.waitForFunction(()=>soundMode===0&&!rainLoop&&context.state==='suspended')
await p.reload()
await click('#write')
assert.equal(await p.evaluate(()=>soundMode===0&&!context),true)
await click('.studio .soundBtn')
await p.waitForFunction(()=>soundMode===2&&!!rainLoop)
for(const mode of [1,2]){
 await q('.studio .soundSelect').selectOption(String(mode))
 await p.waitForFunction(v=>soundMode===v&&!!rainLoop===(v===2),mode)
}
await click('.choices button')
await p.fill('#from','Lexie');await p.fill('#to','未来的我')
await p.fill('#note','今天在海边坐了很久，\n还捡到一颗很像心脏的小石头。\n\n寄一片蓝色给你。')
await click('#frontTab')
await tab('tape');assert.equal(await p.locator('[data-pick]').count(),6)
await pick(0);await place(418,-23,124,74)
await click('#undo');assert(await p.evaluate(()=>pieceList(draft.lines[0])[0].x>400))
await click('#redo');await tab('sticker');assert.equal(await p.locator('[data-pick]').count(),12)
await pick(8);await place(302,-17,170,783)
await click('#copyItem');await click('#removeItem')
await pick(2);await place(212,-8,741,172)
await tab('stamp');await click('#craftPost');await p.waitForSelector('#pressStamp:enabled')
await p.evaluate(async()=>{
 const file=new File([await (await fetch(samples[1].src)).blob()],'pic.webp',{type:'image/webp'})
 const transfer=new DataTransfer();transfer.items.add(file)
 const el=document.querySelector('#postFile');el.files=transfer.files;el.dispatchEvent(new Event('change'))
})
await p.waitForSelector('#pressStamp:enabled');await range('#cropZoom',114)
await drag('#cropArt',18,6);await p.fill('#postCaption','AIR MAIL')
await click('[data-frame="1"]');await click('#keepStamp');await shot('stamp')
await click('#pressStamp');await p.waitForSelector('.decal:nth-child(4).on');await place(242,8,1265,195)
await tab('sticker');await p.evaluate(()=>document.querySelector('#pop').scrollTop=0)
await p.waitForTimeout(200);await shot('journal')
await click('#backTab');await pick(1);await p.waitForSelector('.decal.on')
await drag('.grow',10,10);assert(await p.evaluate(()=>pieceList(draft.lines[1])[0].w>300))
await tab('stamp');await click('[data-book="0"]');await p.waitForSelector('.decal:nth-child(2).on')
assert.equal(await p.evaluate(()=>draft.cuts.length),1)
await click('#finish');await p.waitForSelector('#copyDesign')
assert.deepEqual(await p.evaluate(async()=>{
 const x=mine[0],h=await createFile(x).text()
 let jpg=new Image();jpg.src=await poster(x);await jpg.decode()
 return [x.localDrawing.lines.map(l=>pieceList(l).length),jpg.width,h.includes(x.frontArt),h.includes(x.backArt),h.includes(x.localDrawing.cuts[0]),h.includes(samples[1].src)]
}),[[4,2],1552,true,true,false,false])
await click('.x');await p.reload();await p.waitForFunction(()=>mine.length===1)
await click('#album');await click('[data-tab="1"]');await click('[data-out="0"]');await click('#copyDesign')
await click('#frontTab');await tab('stamp');assert.equal(await p.locator('.decal').count(),4)
assert.equal(await p.locator('[data-book]').count(),1)
p.once('dialog',d=>d.accept());await click('[data-forget]')
assert.equal(await p.locator('[data-book]').count(),0);assert.equal(await p.locator('.decal').count(),4)
await click('#finish');await p.waitForFunction(()=>mine.length===2)
assert(await p.evaluate(()=>mine[0].frontArt===mine[1].frontArt))
assert.deepEqual(errors,[]);await p.close();console.log(phone?'Touch OK':'Mouse OK')
}
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)})
