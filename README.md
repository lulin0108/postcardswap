# 明信片星球 · PostcardSwap

[打开明信片星球](https://lulin0108.github.io/postcardswap/) · [小猫邮局里我写的卡](https://lulin0108.github.io/postcardswap/#mine) · [扫码问题复盘和验证方法](docs/qr-delivery.md)

用一张照片写一封能翻面的明信片。朋友先看到信封，扫码后才能拆开读信。无需注册。

## 怎么寄给朋友

1. 写完点「保存并继续」，网站自动存到这个浏览器，读回并核对正反面、留言和收发件人后显示「已存入本机」。无需生成收信码。已经写好的卡，在原来的浏览器点「小猫邮局 → 我写的」，点卡片或「发给朋友」。
2. 点「生成收信码」，私下发送信封图或完整的收信链接。朋友扫码后点「拆开看看」，再点「翻面读信」。收信界面默认跟随寄件时的语言。
3. 如果只想留图，点「保存图片」。默认不附二维码。可选的「官网码」只打开首页，适合邀请别人来写卡。旧图片中的官网码不会变成收信码。

卡片原件保存在当前浏览器。卡册为空时请先[检查本机的两个卡册](https://lulin0108.github.io/postcardswap/?recover=1)，保留原标签页和网站数据。看到「本机保存待确认」时，点卡片重试保存，或先保存正反面长图。

仅在主动生成收信码时，浏览器才把加密副本上传到新加坡的 Supabase 项目。视频取一帧作为收信画面。持有信封图或完整链接的人都能读信，请勿公开转发。收信码 30 天后失效，可以在原浏览器提前撤回。撤回无法收回对方已存下的图片。

## 仓库与发布

| 路径 | 用途 |
| --- | --- |
| [pages/](pages/) | 当前 GitHub Pages 网站，含首页、扫码入口和公开素材 |
| [tests/pages/](tests/pages/) | 用虚构明信片验证下载、扫码、翻面和撤回 |
| [supabase/migrations/](supabase/migrations/) | 已上线的每日计数与加密收信数据库变更，只含结构和函数 |
| [dist/](dist/)、[worker.mjs](worker.mjs) | 保留的 Cloudflare 版本，详见 [Workers 文档](docs/cloudflare.md) |

官网由 [gh-pages 分支](https://github.com/lulin0108/postcardswap/tree/gh-pages)的根目录发布。更新网站时先在 main 修改 pages，验证后仅将该目录内容发布到 gh-pages。无需向已应用迁移的项目重复执行 SQL。

从仓库根目录运行 `sh tests/pages/run.sh`。环境、旧卡兼容检查和发布验收详见[测试说明](docs/qr-delivery.md#重新验证)。自动测试不使用真实信件，不连接线上数据库，不执行部署。
