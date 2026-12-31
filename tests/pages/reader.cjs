'use strict'
// Run both entry points entirely offline. Only fake senders and recipients are used.
// SITE_DIR can point at another copy of pages/ for a before/after comparison.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const { createHash } = require('node:crypto')
const site = path.resolve(process.env.SITE_DIR || path.join(__dirname, '../../pages'))
const home = 'https://lulin0108.github.io/postcardswap/'
const rpc = 'https://cfsfflyisosswetaynxz.supabase.co/rest/v1/'
const cors = {
  'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST',
  'access-control-allow-headers': '*', 'content-type': 'application/json'
}
const names = id => ({ to: '收件样本'+id, from: '寄件样本'+id, note: '纸上月光'+id, place: '海岛五月'+id })
const samples = ['A','B'].flatMap(id => Object.values(names(id)))

async function run(browser, preview) {
  const entry = preview ? 'preview/' : ''
  const tag = entry || 'home'
  const contexts = [], errors = [], letters = new Map(), calls = []
  let total = 0, fails = 0, phase = 'compose'
  function check(test, ok) {
    total++
    if (!ok) fails++
    console.log(ok ? 'PASS' : 'FAIL', tag, test)
  }
  async function client(sender) {
    const ctx = await browser.newContext({
      locale: 'zh-CN', viewport: {width:375,height:812}, hasTouch:true,
      isMobile:true, serviceWorkers:'block', reducedMotion:'reduce'
    })
    contexts.push(ctx)
    ctx.setDefaultTimeout(12000)
    await ctx.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url())
      try {
        if (req.url().startsWith(rpc)) {
          if (req.method() === 'OPTIONS') return await route.fulfill({status:204,headers:cors,body:''})
          assert.equal(req.method(),'POST')
          const data = req.postData()
          for (const sample of samples) assert(!data.includes(sample), 'unexpected plaintext')
          const body = JSON.parse(data)
          if (req.url() === rpc+'pc_events') {
            for (const row of body) assert.deepEqual(Object.keys(row).sort(), ['step','visitor'])
            return await route.fulfill({status:201,headers:cors,body:''})
          }
          const op = req.url().slice(rpc.length)
          assert.match(body.box_id, /^[0-9a-f]{64}$/)
          calls.push(op)
          let result
          if (sender && op === 'rpc/pc_letter_put') {
            assert(body.parcel && !letters.has(body.box_id), 'missing or duplicate test parcel')
            letters.set(body.box_id, body.parcel)
            result = new Date(Date.now()+30*86400000).toISOString()
          } else {
            assert(!sender && op === 'rpc/pc_letter_get', 'unexpected RPC')
            result = letters.get(body.box_id) ?? null
          }
          return await route.fulfill({status:200,headers:cors,body:JSON.stringify(result)})
        }
        assert(req.method() === 'GET' && req.url().startsWith(home), 'unexpected network request')
        const file = path.resolve(site, url.pathname.slice(new URL(home).pathname.length)
          + (url.pathname.endsWith('/') ? 'index.html' : ''))
        assert(file.startsWith(site+path.sep), 'invalid fixture path')
        return await route.fulfill({path:file})
      } catch (e) {
        errors.push(e.message.slice(0,110))
        await route.abort().catch(()=>{})
      }
    })
    const p = await ctx.newPage()
    p.on('pageerror', e => errors.push(e.message.slice(0,180)))
    p.on('dialog', async dialog => {
      if (dialog.type() !== 'confirm') errors.push('unexpected '+dialog.type())
      await dialog.accept()
    })
    return p
  }
  async function compose(id) {
    const p = await client(true)
    await p.goto(home+entry+(preview ? '#B' : ''))
    await p.click('#write')
    await p.click('#pop .choices button:nth-child('+(id === 'A' ? 2 : 3)+')')
    for (const [key,val] of Object.entries(names(id))) await p.fill('#'+key,val)
    await p.click('#finish')
    await p.click('#makeLetter')
    await p.waitForSelector('#url')
    const link = new URL(await p.inputValue('#url'))
    assert.equal(link.origin,new URL(home).origin)
    assert(link.searchParams.has('letter') && link.hash.startsWith('#p='))
    link.pathname = new URL(home+entry).pathname
    await p.context().close()
    return link.href
  }
  try {
    const A = await compose('A'), B = await compose('B')
    assert.notEqual(A,B)
    assert.equal(A.split('#')[0],B.split('#')[0])
    assert.equal(letters.size,2)
    let q
    async function open(link,id) {
      await q.goto(link)
      await q.waitForSelector('#openCard')
      assert((await q.innerText('#pop')).includes(names(id).to))
      await q.click('#openCard')
      await q.locator('#current .place').filter({hasText:names(id).place}).waitFor()
    }
    async function toggle(on) {
      await q.click('#save')
      await q.waitForSelector('#save[aria-pressed="'+on+'"]:enabled')
    }
    async function close() {
      await q.click('#pop .dhead .x')
      await q.waitForSelector('#pop',{state:'hidden'})
    }
    async function album(tab) {
      await q.click('#catMail')
      await q.waitForSelector('#retryShelf') // both local stores have finished loading
      await q.click('[data-tab="'+tab+'"]')
      await q.waitForFunction(index=>document.querySelector('[data-tab="'+index+'"].on')
        && !document.querySelector('#pop [aria-busy="true"]'),tab)
      return q.locator('.mailPiece .mini').allTextContents()
    }
    const has = (list,id) => list.filter(t=>t.includes(names(id).place)).length === 1
    const absent = (list,id) => !list.some(t=>t.includes(names(id).place))
    async function art(side) {
      const src = await q.locator('#current .'+side+' img').first().evaluate(async img=>{
        await img.decode()
        if (img.naturalWidth < 300 || img.naturalHeight < 200) throw Error('missing card art')
        return img.src
      })
      return createHash('sha256').update(src).digest('hex')
    }
    async function inspect() {
      const photo = await art('photo')
      await q.click('#spTurn')
      await q.waitForSelector('#current .sheet.turned')
      return {
        photo, back:await art('letterArt'), note:await q.textContent('#current .note'),
        address:await q.textContent('#current .names')
      }
    }
    async function restored(list,id,original) {
      if (!has(list,id)) {
        await close()
        return false
      }
      await q.locator('.mailPiece .mini').filter({hasText:names(id).place}).click()
      await q.locator('#current .place').filter({hasText:names(id).place}).waitFor()
      if (!await q.isVisible('#spReceipt') || !await q.isVisible('#spTurn') ||
          await q.getAttribute('#write','data-act') !== 'reply') return false
      const actual = await inspect()
      return actual.note === names(id).note && actual.address.includes(names(id).to) &&
        actual.address.includes(names(id).from) && actual.photo === original.photo &&
        actual.back === original.back
    }
    async function cleared() {
      const content = await q.locator('#spForYou,#current').allTextContents()
      return !samples.some(token=>content.some(text=>text.includes(token))) &&
        !await q.isVisible('#spReceipt') && !await q.isVisible('.sp-guest') &&
        await q.getAttribute('#write','data-act') !== 'reply'
    }
    // Keep each edge case independent: failed storage must not prevent the next check.
    async function isolate(label, scenario) {
      phase=label
      q=await client(false)
      const count=total
      try {
        await scenario()
      } catch (error) {
        console.error('FAIL',tag,phase,error.stack.slice(0,380))
        fails++
        if (total===count) total++
      } finally {
        await q.context().close()
      }
    }
    await isolate('other tab removes an older letter',async()=>{
      await open(A,'A')
      await toggle(true)
      await open(B,'B')
      await toggle(true)
      await q.goto(home)
      const first=q
      async function fromShelf(id){
        if (!has(await album(0),id)) return false
        await q.locator('.mailPiece .mini').filter({hasText:names(id).place}).click()
        await q.locator('#current .place').filter({hasText:names(id).place}).waitFor()
        await q.waitForSelector('#save[aria-pressed=true]:enabled')
        return true
      }
      const test='deleting A on another tab clears A from history while keeping B'
      if (!await fromShelf('A')) return check(test,false)
      await q.click('#next')
      if (!await fromShelf('B')) return check(test,false)
      q=await first.context().newPage()
      q.on('dialog',d=>d.accept())
      q.on('pageerror',e=>errors.push(e.message.slice(0,180)))
      await q.goto(home)
      if (!await fromShelf('A')) return check(test,false)
      await first.evaluate(()=>{
        window.changedInOtherTab=false
        window.addEventListener('storage',()=>{ window.changedInOtherTab=true },{once:true})
      })
      await toggle(false)
      q=first
      await q.waitForFunction(()=>window.changedInOtherTab)
      await q.waitForSelector('#save[aria-pressed=true]:enabled')
      await q.click('#next')
      const places=[]
      for(let i=0;i<5 && await q.isEnabled('#prev');i++){
        await q.click('#prev')
        places.push(await q.evaluate(()=>document.querySelector('#current .place')?.textContent))
      }
      check(test,places.includes(names('B').place) && !places.includes(names('A').place))
    })
    await isolate('storage full',async()=>{
      await open(A,'A')
      await q.waitForSelector('#save:enabled')
      // Simulate full IndexedDB. The assertion uses only the public UI.
      await q.evaluate(()=>{
        for (const method of ['put','add']) {
          IDBObjectStore.prototype[method]=function(){
            throw new DOMException('Mock storage full','QuotaExceededError')
          }
        }
      })
      await q.click('#save')
      await q.waitForSelector('#toast:visible')
      await q.waitForSelector('#save:enabled')
      const feedback=await q.innerText('#toast')
      const failed=await q.getAttribute('#save','aria-pressed')==='false' &&
        !/已存|已收进|已收藏/.test(feedback) && feedback.trim().length>0
      await q.goto(home)
      const missing=absent(await album(0),'A')
      check('storage failure reports no success and keeps heart off',failed && missing)
    })
    await isolate('remove after pinning a flower',async()=>{
      await open(A,'A')
      await q.click('#flower')
      await q.waitForSelector('#flower[aria-pressed=true]')
      await toggle(true)
      await q.goto(home)
      const saved = await album(0)
      if (has(saved,'A')) {
        await q.locator('.mailPiece .mini').filter({hasText:names('A').place}).click()
        await q.locator('#current .place').filter({hasText:names('A').place}).waitFor()
      } else {
        // A legacy reader may retain only the heart flag. Reopen via the original link.
        await close()
        await open(A,'A')
      }
      await q.waitForSelector('#save[aria-pressed=true]:enabled')
      await toggle(false)
      await q.click('#next')
      const removed=absent(await album(0),'A')
      await close()
      const flowers=await album(2)
      check('after removing A the Flowers shelf cannot reopen it',removed && absent(flowers,'A'))
    })
    await isolate('switch while previewing a saved image',async()=>{
      await open(A,'A')
      await q.click('#spReceipt')
      await q.waitForSelector('#printDialog.receivedPrint #printPreview:visible')
      const start=await q.evaluate(()=>performance.timeOrigin)
      await q.goto(B)
      await q.waitForSelector('#openCard')
      await close()
      check('no previous image preview after closing B',
        start===await q.evaluate(()=>performance.timeOrigin) &&
        !await q.isVisible('#printDialog.receivedPrint #printPreview'))
    })
    q=await client(false)
    phase = 'pin only'
    await open(A,'A')
    await q.click('#flower')
    await q.waitForSelector('#flower[aria-pressed=true]')
    await q.goto(home)
    check('flower alone does not save the letter',absent(await album(0),'A'))
    const pinned = JSON.stringify(await q.context().storageState({indexedDB:true}))
    check('unsaved card and decryption link absent from local stores',
      !samples.some(token=>pinned.includes(token)) && !pinned.includes(new URL(A).hash.slice(3)))
    await close()
    phase = 'save A'
    await open(A,'A')
    const a = await inspect()
    await toggle(true)
    await q.click('#next')
    check('A shown after next',has(await album(0),'A'))
    await close()
    await q.goto(home)
    check('A saved after navigation to homepage',has(await album(0),'A'))
    await close()
    phase = 'save B'
    await open(A,'A')
    await open(B,'B')
    const b = await inspect()
    assert.notEqual(a.photo,b.photo,'fixtures need two different photos')
    await toggle(true)
    await q.click('#next')
    const both = await album(0)
    check('A and B retained separately after B',has(both,'A') && has(both,'B'))
    await close()
    const state = JSON.stringify(await q.context().storageState({indexedDB:true}))
    check('no recipient access link in local stores',
      [A,B].every(url=>!state.includes(new URL(url).hash.slice(3))))
    const before = calls.length
    phase = 'reopen and remove A'
    await q.goto(home+(preview ? '' : 'preview/'))
    const fresh = await album(0)
    check('A and B on other entry',has(fresh,'A') && has(fresh,'B'))
    const restoredA = await restored(fresh,'A',a)
    check('A has original photo, back, note, save and reply controls',restoredA)
    if (restoredA) await toggle(false)
    await q.goto(home+entry)
    const remaining = await album(0)
    check('removing A keeps B after reload',restoredA && absent(remaining,'A') && has(remaining,'B'))
    check('B opens with its own photo and note',await restored(remaining,'B',b))
    check('opening and removing favorites are local',calls.length === before)
    await q.goto(home)
    check('received cards are not in sent album',(await album(1)).length === 0)
    await close()
    phase = 'same-tab recipient change'
    await open(A,'A')
    const started = await q.evaluate(()=>performance.timeOrigin)
    await q.goto(B)
    await q.waitForSelector('#openCard')
    await close()
    assert.equal(await q.evaluate(()=>performance.timeOrigin),started,'expected a hash-only navigation')
    check('closing sealed B hides A',await cleared())
    await open(A,'A')
    letters.delete([...letters.keys()][1])
    await q.goto(B)
    await q.waitForSelector('#retryPickup')
    await close()
    check('closing withdrawn B hides A',await cleared())
    await q.reload()
    await q.waitForSelector('#retryPickup')
    await close()
    check('withdrawn page on fresh load hides letters',await cleared())
    check('no JS errors or unexpected calls',errors.length === 0)
    console.log(tag,'passed',total-fails,'of',total)
    if (errors.length) console.error(errors)
    if (fails) process.exitCode = 1
  } catch (error) {
    console.error('FAIL',tag,phase,error.stack.slice(0,650),errors,calls)
    process.exitCode = 1
  } finally {
    await Promise.all(contexts.map(ctx=>ctx.close()))
  }
}
;(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined})
  try { for (const preview of [false,true]) await run(browser,preview) }
  finally { await browser.close() }
})()
