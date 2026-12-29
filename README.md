# PostcardSwap

PostcardSwap lets you write, save and share photo or video postcards. Open `dist/index.html` for the offline editor. The Worker adds unlisted links and an opt-in gallery. Open a received link and choose Reply. Only the sender's signature is copied to the new recipient field. Generate a fresh link and share it through chat or your own mail app. There are no accounts or automatic inboxes.

打开朋友发来的链接，拆信后点「回寄一张」。收件人栏会填入对方的署名，可以自行修改。写好后点「生成链接」，把回信链接发回原来的聊天窗口，或用自己的邮箱发送。回信和来信是两张独立的卡片，默认都不进公共卡墙。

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

内测使用 Cloudflare Workers 和 Workers KV，页面与 API 一起部署。打开 `dist/index.html` 仍可离线制作和保存卡片。无需开通 R2，也无需设置共享密码。

1. 在 Cloudflare 的 Workers & Pages 选择 Create application，导入 GitHub 仓库 `lulin0108/postcardswap`。使用 Workers 项目，名称为 `postcardswap`。选择 main 分支和仓库根目录。静态资源已在 dist 中，构建命令留空，部署命令用 `npx wrangler deploy`。
2. 首次部署时，Wrangler 根据 `wrangler.jsonc` 自动创建 KV 命名空间并绑定为 `CARDS`。部署后检查 Worker 的 Bindings 是否有 CARDS。若手动选择已有命名空间，须为本项目单独创建并在配置中固定其 ID。修改绑定前确认原数据仍能读取。
3. 使用 Wrangler 4.36 或更新版本。检查配置中的 CARD_LIMIT 是否已绑定，当前对同一网络出口的创建请求设置每 60 秒约 4 次的限制。同一 Wi-Fi 下的用户可能共用限额，稍后可以重试。这个限制在各 Cloudflare 节点分别生效，不能保证总用量。参见 [Cloudflare 速率限制说明](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)。
4. 检查 /api/status 是否返回 online 为 true、sharing 为 per-card。email 为 false 表示没有启用后台代发。前端仍支持打开本机邮件应用。
5. 先用不含隐私的测试照片生成链接，换一个浏览器打开，确认卡片正反面正确。依次测试公开授权、取消公开和撤销链接。KV 跨地区同步可能需要 60 秒或更久，撤回后旧副本可能暂时可见。

## 免费版容量

- 整个账户共用 1 GB 存储。每日 1,000 次写入、1,000 次删除、1,000 次列举和 100,000 次键读取。用完任一免费配额会导致该类操作失败。存储不会随每日配额重置。
- 一张新卡通常写入 3 到 4 个键，分别是媒体、背面、可选正面装饰和卡片信息。公开时另用 2 个键。视频比照片占用更多空间。请在控制台检查使用量，接近上限时先清理不再使用的分享链接。线上访问每次加载卡墙都会请求一次 KV 列举，额度耗尽时公开卡墙可能暂时无法加载。
- KV 限制每个键每秒写入一次。快速反复改变同一张卡的公开状态可能需要等待后再重试。云端媒体单项上限 25 MiB。短视频支持单段字节范围请求，范围读取会在 Worker 中加载完整媒体。请先用照片和小视频实测免费计划的 CPU 与内存限制。
- 参考 [KV 限额](https://developers.cloudflare.com/kv/platform/limits/)、[KV 同步](https://developers.cloudflare.com/kv/concepts/how-kv-works/) 和 [Wrangler 自动配置](https://developers.cloudflare.com/workers/wrangler/configuration/#automatic-provisioning)。

## 隐私与范围

- 链接可被转发。公开展示需另行勾选并确认授权。公开版隐藏收件人栏和邮箱，仍显示照片或视频、留言、署名、地点与日期。邮箱地址只用来打开本机邮件草稿，应用不将它写入卡片存储。
- 上传的短视频可能有定位等元数据。文字、图片和视频中出现的人名不会自动打码。离线勾选只是预览。
- 公开副本与私人链接使用不同的标识。撤下公开版后，原来的私人链接继续有效。撤销链接会删除云端媒体和卡片，但不能收回已经被别人保存的副本。
- 每张卡的管理凭据只返回给创建它的浏览器，保存在该浏览器的 IndexedDB 中。服务端保存摘要。凭据不会写入分享链接、卡墙、回信或导出文件。换设备、结束无痕浏览或清除网站数据会失去管理权限，请先在「我写的」中撤销不再需要的链接。收藏和送花保存在本机。公开浏览每次加载抽取至多十张授权卡片。
- 任何能打开站点的人都能创建链接。限频仅减少连续上传，不能杜绝滥用。广泛推广前应考虑内容审核与举报、存储清理和管理权限恢复。旧版 POST_KEY 仅用于管理以往没有独立凭据的卡片，不适用于新卡。

## 测试

运行 node tests/kv.cjs 检查 KV 接口、失败清理、公开权限、撤回和视频分段读取。安装 Playwright 并配置 Chromium 后执行 node tests/sharing.cjs。可通过 CHROME_PATH 指定 Chrome 路径。测试使用模拟的 KV 和限频接口，覆盖双语拆信、手机回寄、跨卡权限和本机邮件草稿，不连接真实邮箱。
