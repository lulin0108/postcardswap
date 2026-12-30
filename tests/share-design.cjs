// Local-only Playwright regression for the print preview and the JPEG a reader receives.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {crc32}=require('node:zlib')
const {chromium}=require('playwright')
const origin='https://ps.test'
const html=fs.readFileSync(path.resolve(__dirname,'../dist/index.html'))

// Fixture checksum of the 29×29 row-major binary matrix independently decoded
// as https://ps.test/ (no card fragment). Look for
// finder squares in actual JPEG pixels, independent of the footer position.
const siteMatrix=1730359958
async function inspect(src){
  const img=new Image()
  img.src=src
  await img.decode()
  const c=document.createElement('canvas'),w=c.width=img.naturalWidth,h=c.height=img.naturalHeight
  const g=c.getContext('2d')
  g.drawImage(img,0,0)
  const rgba=g.getImageData(0,0,w,h).data
  const dark=(x,y)=>{
    const i=4*(y*w+x)
    return rgba[i]+2*rgba[i+1]+rgba[i+2]<512
  }
  const found=[]
  for(let y=1;y<h;y++){
    for(let x=0;x<w;){
      if(!dark(x,y)){x++;continue}
      const left=x++
      while(x<w&&dark(x,y))x++
      const step=(x-left)/7
      if(step<4||!Number.isInteger(step)||left+29*step>w||y+29*step>h||dark(left,y-1))continue
      const at=(u,v)=>dark(left+u*step+(step>>1),y+v*step+(step>>1))
      const finder=(u,v)=>at(u,v)&&!at(u+1,v+1)&&at(u+3,v+3)&&!at(u+5,v+5)&&at(u+6,v+6)
      if(!finder(0,0)||!finder(22,0)||!finder(0,22))continue
      let bits=''
      for(let v=0;v<29;v++)for(let u=0;u<29;u++)bits+=at(u,v)?'1':'0'
      found.push(bits)
    }
  }
  return {w,h,found}
}
async function checkImage(p,src,qr,frontOnly){
  assert(src.startsWith('data:image/jpeg;base64,'),'Expected a local JPEG')
  const {w,h,found}=await p.evaluate(inspect,src)
  assert.equal(w,1552)
  if(frontOnly)assert(h>0&&h<2230,'Only the face should be exported')
  else assert.equal(h,2230)
  assert.deepEqual(found.map(bits=>crc32(bits)),qr?[siteMatrix]:[],'Website QR in rendered pixels')
}

async function run(browser,width,locale){
  const mobile=width<600,errors=[],unexpected=[]
  const p=await browser.newPage({locale,hasTouch:mobile,viewport:{width,height:mobile?812:900},
    serviceWorkers:'block',reducedMotion:'reduce',timezoneId:'Asia/Shanghai'})
  p.setDefaultTimeout(18000)
  p.on('pageerror',e=>errors.push(e.message))
  await p.clock.setFixedTime(new Date('2026-12-31T12:00:00+08:00'))
  await p.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url())
    if(req.method()==='GET'&&url.origin===origin){
      if(url.pathname==='/')return route.fulfill({body:html,contentType:'text/html;charset=utf-8'})
      if(url.pathname==='/api/status')return route.fulfill({json:{online:true,verification:'enabled'}})
      if(url.pathname==='/api/gallery')return route.fulfill({json:{ids:[]}})
      if(url.pathname==='/favicon.ico')return route.fulfill({status:204})
    }
    unexpected.push(req.method()+' '+url.origin+url.pathname)
    return route.abort()
  })
  const press=selector=>mobile?p.tap(selector):p.click(selector)
  async function fits(selector){
    const excess=await p.locator(selector).evaluate(el=>el.scrollWidth-el.clientWidth)
    assert(excess<=1,selector+' overflows horizontally by '+excess+'px')
  }
  async function preview(qr,frontOnly){
    await press('#previewPrint')
    await p.waitForSelector('#printDialog[open] #printPreview')
    const src=await p.locator('#printPreview').evaluate(async img=>{
      await img.decode()
      return img.currentSrc
    })
    await fits('#printDialog')
    await checkImage(p,src,qr,frontOnly)
    await press('#printClose')
    return src
  }
  async function download(qr,frontOnly){
    const [file]=await Promise.all([p.waitForEvent('download'),press('#image')])
    assert.match(file.suggestedFilename(),/\.jpe?g$/i)
    const src='data:image/jpeg;base64,'+fs.readFileSync(await file.path()).toString('base64')
    await checkImage(p,src,qr,frontOnly)
    return src
  }

  await p.goto(origin+'/?src=friend#not-a-card')
  await p.waitForFunction(()=>service.online)
  await press(mobile?'#newYear':'#write')
  if(!mobile)await p.locator('.choices button').first().click()
  await p.fill('#to','收件人小满')
  await p.fill('#from','署名小桃')
  await p.fill('#note','海边的晚霞，只有我们看见。')
  await press('#finish')
  await p.waitForSelector('#pop[data-kind="ready"] #previewPrint')
  await fits('#pop')
  assert(await p.isChecked('#showQr'))
  assert(!await p.isChecked('#frontOnly'))
  assert(!await p.isChecked('#public'))
  const full=await preview(true,false)
  assert(full===await download(true,false),'Full download disagrees with preview')
  await press('#showQr')
  await preview(false,false)
  const [offline]=await Promise.all([p.waitForEvent('download'),press('#export')])
  const pageHtml=fs.readFileSync(await offline.path(),'utf8')
  assert(pageHtml.includes('class="sp-site"'))
  assert(pageHtml.includes('href="'+origin+'/"'))
  assert(!pageHtml.includes('src=friend'))
  assert(!pageHtml.includes('viewBox="0 0 37 37"'))
  await press('#frontOnly')
  assert(!await p.isVisible('#export'),'A front-only export should not offer a file containing both sides')
  await download(false,true)
  await press('#showQr')
  const face=await preview(true,true)
  assert(face===await download(true,true),'Front-only download disagrees with preview')
  const checks=await p.evaluate(async face=>{
    const first=mine[0]
    const other=makeCard({...structuredClone(first.localDrawing),src:first.src,
      to:'An unrelated recipient',from:'Someone else',note:'A completely different back.'})
    const front={qr:true,frontOnly:true},full={qr:true,frontOnly:false}
    return {
      differentBack:first.backArt!==other.backArt,
      fullChanged:await poster(first,full)!==await poster(other,full),
      identicalFront:face===await poster(other,front),
      stillPrivate:!first.key&&!first.public&&!first.gallery
    }
  },face)
  assert.deepEqual(checks,{differentBack:true,fullChanged:true,identicalFront:true,stillPrivate:true})
  assert.deepEqual(unexpected,[],'Preview and download must stay local')
  assert.equal(await p.locator('meta[property="og:image"]').getAttribute('content'),
    origin+'/share-postcard.jpg')
  const wrap=await p.evaluate(()=>{
    guest={...mine[0],id:'demo',key:'f'.repeat(32)}
    showLetter(guest)
    return packing(guest)
  })
  const illustration=p.locator('.ps-open-art .sp-envelope')
  assert.equal(await illustration.getAttribute('data-wrap'),wrap.envelope)
  assert.equal(await illustration.getAttribute('data-seal'),wrap.wax)
  await press(mobile?'.ps-open-art':'#openCard')
  await p.waitForSelector('#spTurn:visible')
  await fits('#spMore')
  await press('#spTurn')
  await p.waitForSelector('#current .sheet.turned')
  await press('#spCode')
  await p.waitForSelector('#inviteDialog[open] svg[viewBox="0 0 37 37"]')
  await press('#inviteDialog .x')
  await press('#spWrite')
  await p.waitForSelector('#to')
  for(const field of ['to','note','from'])assert.equal(await p.inputValue('#'+field),'')
  assert.deepEqual(unexpected,[],'Opening and writing a new card should not upload anything')
  assert.deepEqual(errors,[])
  await p.close()
  console.log(locale,width,'preview, local export, private back, QR switch, unseal, flip and new card OK')
}

;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined})
  try{
    await run(browser,375,'zh-CN')
    await run(browser,1280,'en-US')
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1})
