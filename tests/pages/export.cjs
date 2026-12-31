'use strict'
// Test only the public export. Delivery of the private envelope is tested separately.
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path')
const {decoded}=require('./decode.cjs')
const {chromium}=require('playwright')
const root=path.resolve(process.env.SITE_DIR || path.join(__dirname,'../../pages'))
const legacy=process.env.LEGACY==='1'
const homepage='https://lulin0108.github.io/postcardswap/'
async function test(browser,sub) {
  const errors=[],sessions=[]
  async function newSession(locale){
    const context=await browser.newContext({locale,timezoneId:'Asia/Shanghai',viewport:{width:390,height:844},
      isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block',acceptDownloads:true,
      userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1'})
    sessions.push(context)
    await context.addInitScript(()=>Object.defineProperty(navigator,'doNotTrack',{get:()=>'1'}))
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url())
      const file=path.resolve(root,url.pathname.slice(new URL(homepage).pathname.length)+(url.pathname.endsWith('/')?'index.html':''))
      if(req.method()==='GET'&&req.url().startsWith(homepage)&&file.startsWith(root+path.sep)&&fs.existsSync(file))return route.fulfill({path:file})
      errors.push(req.method()+' '+url.pathname)
      await route.abort()
    })
    const p=await context.newPage()
    p.setDefaultTimeout(20000)
    p.on('pageerror',e=>errors.push(e.message))
    return p
  }
  try{
    const p=await newSession('zh-CN')
    await p.goto(homepage+sub)
    await p.click('#write')
    await p.click('.choices button')
    const phrase='POSTCARD TEST 72539'
    await p.fill('#note',phrase)
    await p.fill('#to','小鸟')
    await p.fill('#from','猫咪')
    await p.click('#finish')
    await p.waitForSelector('.methods [aria-pressed=true]')
    const first=await p.innerText('.methods [aria-pressed=true]')
    if(legacy){
      assert.equal(await p.locator('#makeLetter').count(),0)
      assert.equal(first,'保存到本地')
    }else{
      assert.equal(first,'发给朋友')
      assert.equal(await p.innerText('#makeLetter'),'生成收信码')
      await p.click('[data-method="0"]')
      assert.match(await p.innerText('.printPrefs'),/不能收信/)
    }
    assert.equal(await p.isChecked('#showQr'),legacy)
    await p.check('#frontOnly')
    async function exportJpeg(){
      await p.click('#image')
      await p.waitForSelector('#printPreview')
      const downloaded=p.waitForEvent('download')
      await p.click('#saveProof')
      const file=await downloaded
      const jpeg=fs.readFileSync(await file.path())
      assert.equal(jpeg.readUInt16BE(0),0xffd8)
      await p.click('#printClose')
      return decoded(jpeg)
    }
    if(!legacy){
      assert.deepEqual(await exportJpeg(),[])
      await p.check('#showQr')
      assert.match(await p.innerText('#printHint'),/发给朋友/)
    }
    const codes=await exportJpeg()
    assert.deepEqual(codes,[homepage])
    const q=await newSession('en-US')
    await q.goto(codes[0])
    await q.waitForSelector('#arrival:not([hidden])')
    assert.equal(await q.getAttribute('html','lang'),'en')
    const action=await q.innerText('#spTurn')
    assert.match(action,/Lulin/)
    await q.click('#spTurn')
    await q.click('#spTurn')
    await q.waitForSelector('#current .nice.turned')
    assert.equal(await q.locator('#openCard').count(),0)
    assert(!(await q.innerText('#current')).includes(phrase))
    assert.deepEqual(errors,[])
    console.log(JSON.stringify({source:sub||'home',legacy,first,defaultSiteQR:legacy,siteQR:codes[0],recipient:action,personalNote:false,externalRequests:errors.length}))
  }finally{await Promise.all(sessions.map(s=>s.close()))}
}
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--disable-background-networking']})
 try{for(const sub of ['', 'preview/#B'])await test(browser,sub)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
