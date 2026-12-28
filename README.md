# PostcardSwap

PostcardSwap lets you write, save and share photo or video postcards. Open `dist/index.html` for the offline editor. The Worker adds unlisted links, an opt-in public collection and optional email delivery. The current beta requires a sender code for uploads. Recipients can open a link without an account.

## Drawing and lettering / 手绘与字迹

Choose a photo or start with a blank card. Both sides support pen, highlighter, eraser and independent undo/redo. You can type on the back, change the lettering and add ink. For more room on a phone, enlarge the board and rotate the phone. Four font families use local system fallbacks. Exported cards retain the lettering as rendered on the sender’s device.

在「明信片册 → 我写的 → 分享与管理 → 编辑副本」中可以继续修改这版保存的卡片。编辑记录只保存在当前浏览器。收件人会看到最终笔迹和文字，无法从收信链接取回原始笔画。公开展示会隐藏收件人栏与邮箱，画面中手写的姓名仍可见。

For local tests, run `node tests/drawing.cjs` with Playwright and Chromium. The drawing test exercises a mouse and an emulated touch screen. The sharing test uses simulated storage and email delivery.

## Languages / 语言

The interface, seven sample notes and email templates are available in Simplified Chinese and English. The browser sets the initial language. A manual choice on the home or arrival screen is remembered on that device. Personal notes keep their original wording.

首访按浏览器首选语言选择中文或英文。首页和拆信页都可以切换语言。收件人的界面独立于寄件人，邮件通知跟随寄件界面。用户填写的姓名、地点和留言保留原文。

新增语言时，先在 `dist/index.html` 的 `strings` 中补齐同名文案，再扩展语言选择与回退逻辑、`worker.mjs` 的通知模板和 `tests/sharing.cjs` 的跨语言拆信测试。无须复制整套页面。

## 部署说明

内测版。直接打开 dist/index.html 可以制作和保存卡片。线上使用 Cloudflare Workers 托管页面与 API，卡片和媒体存放在私有 R2。项目没有使用 GitHub Pages。

## 内测环境

1. 在 Cloudflare 创建私有 R2 存储桶 postcardswap-private，关闭公共访问。独立测试和正式环境使用不同的桶。
2. 把这个仓库连接到一个新的 Worker，使用根目录的 wrangler.jsonc。静态网页已经包含在 dist 里，无须前端构建。部署命令为 npx wrangler deploy。
3. 设置 Worker 密钥 POST_KEY，使用随机的高强度值。不要写进仓库。只有寄件人需要这个内测码。收件人无需输入。未配置 R2 或密钥时，页面保留本地功能。
4. 网站代发邮件是可选项。配置已验证域名，并为 Worker 添加名为 EMAIL 的 send_email 绑定。设置 MAIL_FROM 为该域名的发件地址，SITE_URL 为正式 HTTPS 根网址。尚未配置时可以用自己的邮箱发送链接。
5. 用测试照片确认生成链接，换一个无登录浏览器打开，然后检查公开授权、取消公开和链接撤回。仅使用授权的测试邮箱检查实际投递。

## 隐私与范围

- 链接可被转发。公开展示需另行勾选并确认授权。公开版隐藏收件人栏和邮箱，仍显示照片或视频、留言、署名、地点与日期。邮箱用于单次投递，应用不将它写入卡片存储。
- 上传的短视频可能有定位等元数据。文字、图片和视频中出现的人名不会自动打码。离线勾选只是预览。
- 公开副本与私人链接使用不同的标识。撤下公开版后，原来的私人链接继续有效。撤销链接会删除云端媒体和卡片，但不能收回已经被别人保存的副本。
- 当前浏览器保存管理记录，请在清空本机存储前撤销不再需要的链接。收藏和送花保存在本机。公开浏览每次加载抽取至多十张授权卡片。
- 内测寄件码只供站点维护者使用。正式开放陌生人寄件前，应增加独立的用户身份、上传与发信限额、内容审核与举报、数据清理和补救机制。

## 测试

在开发环境安装 Playwright 并配置 Chromium 后执行 node tests/sharing.cjs。可通过 CHROME_PATH 指定 Chrome 路径。测试模拟 R2 和邮件服务，不连接真实邮箱。
