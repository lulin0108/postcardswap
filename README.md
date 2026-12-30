# PostcardSwap

PostcardSwap lets you write, save and share photo or video postcards. Open `dist/index.html` for the offline editor. The Worker adds unlisted links and an opt-in gallery. Open a received link and choose Reply. Only the sender's signature is copied to the new recipient field. Select **Deliver to their mailbox** to return a card to the original sender, or make a separate link to share yourself. Open **Mailbox** in the same browser and profile you used for sending. No account or e-mail address is required.

## 寄信和收信

1. 选择 16 枚角落邮票中的一枚，也可以选「无」或从手帐工具里制作邮票。创建链接时会按寄件设备的当地日期盖戳。普通链接需自己转发，生成链接不会自动给朋友发邮件。
2. 打开朋友发来的链接，点信封或「拆开看看」，再点「回寄一张」。选「投回对方信箱」才会投递。只生成链接、另存、申请公开都不会自动回寄。「我也寄一张」会另起一张新卡。
3. 用生成原卡链接的浏览器打开「信箱」，点击回信拆开。收信时按原卡管理凭据查询，只在打开时加载内容。不用注册账户。换设备、清除网站数据、退出无痕浏览会失去收信权限。每张原卡最多接收 50 封回信，仍受全站上传额度约束。
4. 拿到原卡链接的人都可以回寄，名称由写信人自填。撤销链接会移除相关信箱记录。单独撤下公开展示不影响私人回信。收发双方的作品默认都不进公开卡墙。系统的「减少动态效果」偏好可关闭收发动画。

Run `node tests/mailbox.cjs`, `node tests/postal.cjs` and `node tests/review-ui.cjs` for delivery permissions, browser flows, postmarks, public review and cancellation. All use local fixtures. The browser tests need Playwright and Chromium.

## 分享图片与链接 / Sharing

- 在「保存到本地」点「预览」。完整长图包含双面和姓名，适合私下发给朋友。勾选「只晒正面」可导出正面、地点和日期，照片或手绘上已有的内容仍然可见。勾选时隐藏双面 HTML 下载。
- 「带网站二维码」默认开启，可关闭。图片和可翻面的 HTML 在浏览器内生成。二维码固定指向网站首页，和收信链接、回寄、申请公开相互独立。邮件附件不带二维码。
- 收信链接沿用原有地址。支持 Open Graph 或 Twitter Card 的平台可以读取通用的 `/share-postcard.jpg` 封面，封面只使用随站提供的素材。私信内容仅在浏览器打开收信链接后加载。
- 在「分享链接」生成收信链接后，可选「生成收信邀请图」。这张图只展示信封、火漆和收信二维码。收信二维码和链接一样，任何获得它的人都能打开信件。撤销链接后，原邀请图也无法再打开该信。公开晒图请使用「只晒正面」。
- 二维码在本机生成。公开码使用当前 HTTPS 站点的根地址，不带查询参数、路径或片段。邀请图只使用只读收信链接，不含管理凭据。离线编辑器的公开码回退使用原站域名。二维码编码使用 Kazuhiko Arase 的 QRCode for JavaScript（qrcode-terminal 0.12.0 收录的 Node 版），授权说明随代码内嵌。
- 绑定新域名时保留旧 Worker 和原有数据绑定，先在 Turnstile 添加新主机并保留旧主机，完成 HTTPS 后再用新地址生成图片。更换主域时同步更新网页开头的静态分享图元数据及离线回退地址。浏览器本地的草稿、信箱管理权限按来源隔离，必须保留原网址和浏览器才能管理旧卡。同一个线上 Worker 的既有只读卡可以在新域名使用相同的 /#card/ 片段打开。旧图片仍指向旧地址。
- Run `node tests/share-design.cjs` and `node tests/postal.cjs` for rendered QR pixels, cross-origin defaults, privacy, download, read and reply checks. To rebuild the social image, use `node tests/render-share.cjs`. Before sharing, scan a public and a private test JPEG from a second device on the target network. Verify the public image opens only the homepage, then check unsealing, reply delivery, mailbox receipt and revocation on the private one.

## 信封、火漆与跨年特邮 / New Year’s Post

1. 点选角落邮票，按「试盖邮戳」查看当天印记。试盖只在本机预览。贴纸和胶带仍可拖动、旋转和缩放。
2. 任意组合 4 款信封与 4 枚火漆。收件人打开分享链接或在信箱里拆回信时可以看到这份搭配。下载长图或可翻面的 HTML 保留卡片本身。
3. 寄件人当地时间 2026 年 12 月 24 日至 2027 年 1 月 4 日（含）可从首页或 `/#newyear` 写跨年卡。换掉默认照片、邮票、信封或火漆后仍有跨年纪念戳。「换一个开头」只更换提示，不替你写入留言。普通写信照常使用。
4. 用「再写一张」沿用上一张的信封、火漆和角落邮票，另起空白卡。照片、留言、收件人、署名和回寄关系都会清空。活动期间可点「换回普通款」保留手头的内容，去掉跨年纪念样式。
5. 活动结束后，已寄出的跨年卡继续保留纪念样式，可以正常打开和回寄。回寄仍需本人点击投递，公开展示仍需另行授权。

Choose a stamp and try a local postmark, then mix four envelopes with four wax seals. Your selections travel with links and mailbox replies. The seasonal entry is available from December 24, 2026 through January 4, 2027 in the writer’s local time. Open `/#newyear` to compose a card. To share it, copy its own link after saving. Write another keeps your stationery and starts a blank card without a recipient. The seasonal entry closes without expiring those cards.

Run `node tests/stationery.cjs` and `node tests/newyear.cjs` to check allowed styles, legacy data, both upload formats, mobile editing, date boundaries and opening delivered cards after the event.

## Travel journal / 旅行手帐

在任意一面选「胶带」「贴纸」或「自制邮票」，点一下贴上，拖动摆放。拖动虚线框右下角的圆点调整大小与角度，也可用滑杆微调。每面最多 32 件。点击「画笔」继续画画，橡皮只擦除笔迹。切回装饰工具即可再次选中贴纸。

Choose either face, then Tape, Stickers or My stamps. Tap to add, drag to move and use the corner handle or sliders to resize and rotate. Each side fits 32 items. The eraser only affects ink. Return to a decoration tab to move items again.

「自制邮票」可用正面的静态图片或另一张照片。取景、调色并添加小字后，贴到卡片上。勾选后最多可在当前浏览器收藏 8 枚。单独用来制邮票的照片只保留裁切后的邮票。邮票册及编辑记录不会随卡片发送。清理网站数据会清除本机收藏。

Use the front photo or a separate image to create a stamp. The optional stamp book holds up to eight cropped stamps in the current browser. Sharing flattens visible decorations onto the card. A separate stamp source photo, edit history and stamp book are excluded.

初次打开默认选择窗边雨声。浏览器如限制自动播放，在第一次翻卡或开始写信后启用。点声音按钮静音或恢复，右侧小箭头可选纸张声。本浏览器可保存偏好时会记住选择。切到后台后暂停。音效不会随卡片导出，视频原声仍可单独控制。

Rain is the initial preference. When autoplay is restricted, interact with the card to start audio. The sound button toggles mute. Use its menu to choose paper effects only. The browser remembers your choice if local storage is available. Effects pause in the background and stay separate from video audio and exported cards.

七张示例卡使用为本项目生成的高清旅行场景，均内嵌在 HTML 中，可离线使用。The seven example cards use AI-generated travel scenes embedded for offline use.

Run `node tests/journal.cjs` with Playwright and Chromium to check mouse and touch editing, the stamp book, audio controls, export and reopening a copy. Set CHROME_PATH to use an installed Chrome.

## Drawing and lettering / 手绘与字迹

Choose a photo or start with a blank card. Both sides support pen, highlighter, eraser and independent undo/redo. You can type on the back, change the lettering and add ink. For more room on a phone, enlarge the board and rotate the phone. Four font families use local system fallbacks. Exported cards retain the lettering as rendered on the sender’s device.

在「明信片册 → 我写的 → 分享与管理 → 编辑副本」中可以继续修改这版保存的卡片。编辑记录只保存在当前浏览器。收件人会看到最终笔迹和文字，无法从收信链接取回原始笔画。公开展示会隐藏收件人栏与邮箱，画面中手写的姓名仍可见。

For local tests, run `node tests/drawing.cjs` with Playwright and Chromium. The drawing test exercises a mouse and an emulated touch screen. The sharing test uses simulated storage and checks email drafts without sending any messages.

## Languages / 语言

The interface, seven sample notes and email templates are available in Simplified Chinese and English. The browser sets the initial language. A manual choice on the home or arrival screen is remembered on that device. Personal notes keep their original wording.

首访按浏览器首选语言选择中文或英文。首页和拆信页都可以切换语言。收件人的界面独立于寄件人，邮件草稿跟随寄件界面。用户填写的姓名、地点和留言保留原文。

新增语言时，先在 `dist/index.html` 的 `strings` 中补齐同名文案，再扩展语言选择与回退逻辑和 `tests/sharing.cjs` 的跨语言拆信测试。无须复制整套页面。

## 部署到 Workers Free

1. 保持原项目 `postcardswap`、分支 main、仓库根目录和部署命令 `npx wrangler deploy`。构建命令留空。保留原有 CARDS 命名空间。Wrangler 配置会绑定 AI、CARD_LIMIT 和基于 SQLite 的 SAFETY Durable Object。无需 R2、外部 AI 密钥或付费计划。
2. 在 Cloudflare 的 Turnstile 下创建 Managed 小组件并添加主机 `postcardswap.lexie96.workers.dev`。域名更换时同步更改小组件许可的主机。
3. TURNSTILE_SITE_KEY 是公开站点标识，使用 wrangler.jsonc 中的 vars。生产 Worker 的 Settings → Runtime variables and secrets → Production 中将 TURNSTILE_SECRET_KEY 和 ADMIN_TOKEN 设为 Secret。ADMIN_TOKEN 用密码管理器生成并独立保存至少 32 位随机英数字符串。不要把这两个密钥放到构建变量、代码、链接或聊天中。
4. 访问 `/api/status`，预期 online、ai、admin 为 true，verification 为 enabled。ai 表示已绑定模型服务，不能证明具体一次推理成功。两项 Turnstile 配置都为空时保留原有寄件入口和额度限制。只配置一项或已配置但验证失败时阻止上传。验证成功必须同时匹配提交时的 hostname 与 upload 动作。
5. 用无隐私的测试卡验证拆信、回寄和举报。在 `/admin` 输入 ADMIN_TOKEN，查看队列，测试恢复、撤下和退出。不要在真实用户的卡片上做测试。KV 跨地区同步需要时间。已被下载的副本不能远程收回。

## 公开审核与举报

- 生成收信链接后即可分享。确认提交公开申请后，服务端记录申请并通过 Worker 的 waitUntil 在后台审核，页面自动查询结果。关闭后可在「我写的」里重新查看。超过 45 秒仍无结果会进入人工复核队列。
- 只有收到了新版的明确公开授权才开始审核。每张卡分别保存同意状态、审核结果与独立的公开标识。撤回公开立即使该标识失效。旧版未审核过的卡片不自动迁入新卡墙，原来的私人链接仍可打开。
- 用 Workers AI 的 `@cf/cloudflare/clef-flash` 处理服务器保存的静态图、正面装饰、背面手写图、留言、署名、地点及日期。不会主动传递收件人栏、邮箱、管理凭据或私人链接。画面中的手写姓名和遮盖内容仍可能出现在原图中。
- 模型分别检查暴力血腥、色情、骚扰、诈骗广告、敏感个人资料及不确定性。各项低于 0.10 时自动公开，最高项为暴力、色情、骚扰或诈骗且达到 0.90 时拒绝公开。其余需要复核。这是内测初始阈值，尚未用真实样本校准。误判可编辑副本重新申请。AI 无权删除私人卡片。
- 只要审核结果不完整、服务不可用、超时、达到审核上限、文件超限、视频或动画无法自动审核，卡片便留在待复核区。提交时先记录请求，晚到的推理结果不能覆盖撤销、下架或已处理的决定。管理员仅可处理当前的待审卡和被举报卡。
- 卡片持有人可举报，举报后本机隐藏，公共展示暂时中止。管理员可驳回举报恢复展示或彻底下架。独立的管理页面不会自动展示影像，密钥只存在当前页面内存中。下架先在集中记录里阻止读取并删除卡墙映射，再清理存储。若 KV 删除失败，访问仍被阻断，空间仍计入总额。
- 收到举报并不代表内容已经违规。举报次数是提交次数，不代表不同人数。不要单靠举报次数判定违规。私人分享链接仍可转发，未经举报的私人卡片不会出现在审核台。

## 内测额度

- 全站每天最多 50 张、合计 64 MiB，任意一项到顶便暂停生成新链接。每个网络出口每 60 秒约可创建 4 张卡。审核请求每天最多 60 次。每日额度在 UTC 00:00（北京时间 08:00）重置。按有效上传预留，失败或撤回不返还当天次数与流量，避免反复写入耗尽额度。
- 另外限制新版累计占用 700 MiB，删除成功后回收。计算的是媒体和卡片内容，以前的卡片、账户其他项目及存储开销无法计入本项目计数器。请在控制台确认账户用量。达到上限仍可本地制作、下载。免费账户不同服务各有额度，耗尽后请求可能失败。
- 参考 [Turnstile](https://developers.cloudflare.com/turnstile/)、[KV 配额](https://developers.cloudflare.com/kv/platform/limits/)、[Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/)、[Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) 和 [Clef Flash](https://developers.cloudflare.com/workers-ai/models/clef-flash/)。

## 隐私与范围

- 链接可被转发。公开展示需另行勾选并确认授权。公开版隐藏收件人栏和邮箱，仍显示照片或视频、留言、署名、地点与日期。邮箱地址只用来打开本机邮件草稿，应用不将它写入卡片存储。
- 上传的短视频可能有定位等元数据。文字、图片和视频中出现的人名不会自动打码。离线勾选只是预览。
- 公开副本与私人链接使用不同的标识。撤下公开版后，原来的私人链接继续有效。撤销链接会删除云端媒体和卡片，但不能收回已经被别人保存的副本。
- 每张卡的管理凭据只返回给创建它的浏览器，保存在该浏览器的 IndexedDB 中。服务端保存摘要。凭据不会写入分享链接、卡墙、回信或导出文件。换设备、结束无痕浏览或清除网站数据会失去管理权限，请先在「我写的」中撤销不再需要的链接。收藏和送花保存在本机。公开浏览每次加载抽取至多十张授权卡片。
- 任何能打开站点的人都能创建链接。限频仅减少连续上传，不能杜绝滥用。广泛推广前应进一步评估误判率、管理权限恢复和存储清理策略。旧版 POST_KEY 仅用于管理以往没有独立凭据的卡片，不适用于新卡。

## 测试

用 Node 24 执行 `node tests/kv.cjs` 和 `node tests/safety.cjs`。安装 Playwright 并配置 Chromium 后执行 `node tests/sharing.cjs`、`node tests/admin.cjs`、`node tests/journal.cjs`、`node tests/drawing.cjs`。可通过 CHROME_PATH 指定 Chrome。测试在本地 SQLite 上运行真实的决策和配额逻辑，模拟 KV、限频、AI 和 Turnstile。不会发邮件或上传真实卡片。
