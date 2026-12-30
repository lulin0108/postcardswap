// Set CHROME_PATH if you are using an installed browser instead of Playwright’s Chromium.
// node tests/render-share.cjs — rebuild the public social preview from bundled sample art.
// Playwright + Chromium. For the original typography install Fraunces, Caveat and Noto Serif CJK SC.
const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const path = require('node:path')
const fs = require('node:fs')

async function render() {
  const root = path.resolve(__dirname, '../dist')
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined })
  try {
    const page = await browser.newPage({
      viewport: {width: 1200, height: 630}, deviceScaleFactor: 2,
      reducedMotion: 'reduce', locale: 'zh-CN', offline: true
    })
    await page.goto(pathToFileURL(path.join(root, 'index.html')).href)
    await page.evaluate(async () => {
      const logo = document.querySelector('.logo svg').outerHTML
      const heart = '<svg viewBox="0 0 55 45" fill="none" stroke="#b94736" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round"><path d="M26 38C-19 0 18 -5 25 18C31 -9 70 0 24 40"/></svg>'
      const rule = '<svg width="84" height="35" viewBox="0 0 84 35" fill="none" stroke="#a64a36" stroke-linecap="round" stroke-width="2">'+[8,17.5,27].map(y=>'<path d="M3 '+y+'q10 -5 20 0t20 0t20 0t18 0"/>').join('')+'</svg>'
      const index = 0
      document.body.innerHTML = `
        <div class="home cover">
          <div class="paper reverse"></div>
          <div class="paper print">
            <div class="signature">${rule}${logo}${rule}</div>
            <div class="title">PostcardSwap</div>
            <div class="invite">拆开一张明信片</div>
            <div class="english">Open a postcard</div>
          </div>
          <div class="paper travel">
            <div class="print-photo">
              <img src="${samples[index].src}">
              <div class="postage">${stamp(0)}</div>
              ${imprint('17 JUN 2026').replaceAll('17 JUN 2026','VERNAZZA')}
            </div>
            <div class="pencil">Wish you were here! ${heart}</div>
          </div>
          <div class="mail">${envelopeSvg({envelope:'kraft',wax:'red'})}</div>
        </div>`
      const style = document.createElement('style')
      style.textContent = `
        .cover {width:1200px;height:630px;display:block}
        .cover .paper {position:absolute;box-shadow:1px 2px 4px #34221144,1px 12px 14px -7px #30250e5e,4px 28px 52px -12px #382c1f61}
        .print, .reverse {top:100px;left:56px;width:680px;height:434px}
        .cover .reverse {transform:rotate(2deg) translate(-4px,-4px);background-color:#f0e4ca}
        .print {transform:rotate(-3deg);display:flex;flex-direction:column;align-items:center;justify-content:center;padding-right:32px}
        .print::before{content:"";position:absolute;inset:10px;padding:9px;background:repeating-linear-gradient(118deg,#b64633 0 24px,transparent 24px 48px,#27506d 48px 72px,transparent 72px 96px);
           mask:linear-gradient(black,black) content-box,linear-gradient(black,black);mask-composite:exclude;opacity:.87}
        .signature {display:flex;align-items:center;gap:20px}
        .signature svg:nth-child(2){width:95px;transform:rotate(-7deg)}
        .title{font:italic bold 82px/1.2 Fraunces,Georgia,serif;letter-spacing:-.045em;margin:14px 0 18px}
        .invite {font:700 34px/1.4 "Noto Serif CJK SC",STKaiti,serif;letter-spacing:.13em}
        .english {font:600 39px/1.3 Caveat,cursive;color:#ae402c;transform:rotate(-2deg)}
        .travel{top:49px;left:686px;width:456px;height:304px;padding:13px;transform:rotate(7deg)}
        .print-photo {position:relative;height:227px}
        .print-photo img{display:block;width:100%;height:100%;object-fit:cover}
        .print-photo .postage{top:6%;right:4%;width:15%}
        .print-photo .ps-imprint{right:5%;top:13%;width:34%}
        .pencil{display:flex;align-items:center;gap:12px;margin:8px 6px 0;font:600 32px/1.1 Caveat,cursive;transform:rotate(-1deg)}
        .pencil svg{width:36px;transform:rotate(7deg)}
        .mail{position:absolute;width:360px;top:358px;left:688px;transform:rotate(-7deg);filter:drop-shadow(2px 3px 2px #31180460) drop-shadow(1px 10px 10px #2614074c)}
      `
      document.head.append(style)
      await Promise.all([...document.images].map(el=>el.decode()))
      await document.fonts.ready
    })
    const frame = await page.screenshot({type:'png',animations:'disabled'})
    const jpeg = await page.evaluate(async pixels => {
      const image = new Image()
      image.src='data:image/png;base64,'+pixels
      await image.decode()
      const c = document.createElement('canvas')
      c.width=1200; c.height=630
      const ctx=c.getContext('2d')
      ctx.imageSmoothingQuality='high'
      ctx.drawImage(image,0,0,1200,630)
      return c.toDataURL('image/jpeg',.91).split(',')[1]
    },frame.toString('base64'))
    fs.writeFileSync(path.join(root,'share-postcard.jpg'),Buffer.from(jpeg,'base64'))
  } finally { await browser.close() }
}
render().catch(e=>{ console.error(e);process.exitCode=1 })
