// PostcardSwap · code-free uploads with a private management credential per card.
import {desk} from './safety-desk.mjs'
import {moderate,reasons,turnstileReady,verifyUpload} from './moderation.mjs'
export {SafetyDesk} from './safety-desk.mjs'

const cardID=/^[a-f0-9]{32}$/
const id=()=>crypto.randomUUID().replaceAll('-','')
const response=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'}})
const fail=(message,status=400)=>response({error:message},status)
const mailOn=e=>Boolean(e.EMAIL?.send&&e.MAIL_FROM&&e.SITE_URL)
const mime=['image/jpeg','image/webp','video/mp4','video/webm','video/quicktime']
// Store only names of bundled artwork in the existing card manifest.
// Older cards omit these fields and keep their original response shape.
const stationeryChoices={
  envelope:['kraft','pine','midnight','rose'],
  wax:['red','gold','green','plum'],
  season:['ny2027']
}
function stationery(m){
  const style={}
  for(const [field,choices] of Object.entries(stationeryChoices)){
    if(!Object.hasOwn(m,field))continue
    if(!choices.includes(m[field]))return null
    style[field]=m[field]
  }
  return style
}
// One independent management credential per card. Only its digest is stored.
// The read link, public listing, exported card and reply never receive it.
async function fingerprint(token){
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))
  return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')
}
async function isCreator(req,m,env){
  const auth=req.headers.get('Authorization')||''
  // Legacy cards created before per-card credentials remain owner-only.
  if(!m.ownerHash)return Boolean(env.POST_KEY)&&auth==='Bearer '+env.POST_KEY
  const token=/^Bearer ([a-f0-9]{64})$/.exec(auth)?.[1]
  return !!token&&await fingerprint(token)===m.ownerHash
}
async function allowed(req,env,bucket='create'){
  if(!env.CARD_LIMIT)return false
  const network=req.headers.get('CF-Connecting-IP')||'local'
  const key=bucket+':'+await fingerprint(network)
  return (await env.CARD_LIMIT.limit({key})).success
}
function validMedia(bytes,type){
  const v=new Uint8Array(bytes)
  const tag=start=>String.fromCharCode(...v.subarray(start,start+4))
  if(type==='image/png')return v.length>=24&&tag(0)==='\x89PNG'&&tag(4)==='\r\n\x1a\n'&&tag(12)==='IHDR'
  if(type==='image/jpeg')return v.length>4&&v[0]===255&&v[1]===216&&v[2]===255
  if(type==='image/webp')return tag(0)==='RIFF'&&tag(8)==='WEBP'&&tag(12).startsWith('VP8')
  if(type==='video/webm')return tag(0)==='\x1a\x45\xdf\xa3'
  if(type==='video/mp4'||type==='video/quicktime')return ['ftyp','moov','mdat','wide'].includes(tag(4))
  return false
}
const metaKey=k=>'cards/'+k
const parts=m=>['media',...(m.ink?['back']:[]),...(m.overlay?['front']:[])]
// KV has no range parameter. Serve a single byte range for video seeking.
async function readMedia(req,kv,path,type){
  const headers={'Content-Type':type,'Cache-Control':'no-store','Accept-Ranges':'bytes',
    'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin',
    'Content-Security-Policy':"default-src 'none'; sandbox"}
  const range=/^bytes=(\d*)-(\d*)$/i.exec(req.headers.get('Range')||'')
  const body=await kv.get(path,range?'arrayBuffer':'stream')
  if(!body)return fail('媒体已撤回',404)
  if(!range)return new Response(body,{headers})
  const size=body.byteLength
  const start=range[1]?Number(range[1]):Math.max(0,size-Number(range[2]))
  const end=range[1]&&range[2]?Math.min(Number(range[2]),size-1):size-1
  if(!Number.isSafeInteger(start)||start>end||start>=size)
    return new Response(null,{status:416,headers:{...headers,'Content-Range':'bytes */'+size}})
  headers['Content-Range']='bytes '+start+'-'+end+'/'+size
  headers['Content-Length']=String(end-start+1)
  return new Response(new Uint8Array(body,start,end-start+1),{status:206,headers})
}
function readCard(req,r,key,m,action,hideTo=true){
  if(!action)return response({place:m.place,date:m.date,note:m.note,stamp:m.stamp,video:m.video,
    from:m.from,to:hideTo?'':m.to,ink:!!m.ink,overlay:!!m.overlay,plain:!!m.plain,...stationery(m)})
  if(parts(m).includes(action))return readMedia(req,r,action+'/'+key,action==='media'?m.type:'image/png')
  return fail('没有这个操作',404)
}
async function erase(env,key){
  // The safety desk has already withdrawn all access, including cached KV data.
  const kv=env.CARDS
  try{
    const prev=await kv.get('public/'+key)
    const targets=['cards','media','front','back'].map(p=>p+'/'+key)
    if(prev)targets.push('public/'+key,'gallery/'+prev)
    await Promise.all(targets.map(k=>kv.delete(k)))
    await desk(env,'clean',{key})
    return response({ok:true})
  }catch{
    // Leave the bytes reserved if storage cleanup was incomplete.
    return response({ok:true,cleanupPending:true})
  }
}
const adminReady=e=>typeof e.ADMIN_TOKEN==='string'&&e.ADMIN_TOKEN.trim().length>=32
async function admin(req,env,k,action){
  if(!adminReady(env))return fail('尚未设置管理员密钥',503)
  const auth=req.headers.get('Authorization')||''
  if(!auth.startsWith('Bearer ')||auth.length>520||await fingerprint(auth.slice(7))!==await fingerprint(env.ADMIN_TOKEN.trim())){
    if(!await allowed(req,env,'admin'))return fail('请稍后重试',429)
    return fail('无权访问',401)
  }
  if(k==='queue'&&!action&&req.method==='GET'){
    const queue=await desk(env,'queue')
    return response({...queue,turnstile:turnstileReady(env),ai:!!env.AI?.run})
  }
  if(!cardID.test(k))return fail('无此记录',404)
  if(action==='resolve'&&req.method==='POST'){
    const body=await req.json().catch(()=>null)
    if(!['approve','reject','dismiss','remove'].includes(body?.decision))return fail('操作无效')
    const result=await desk(env,'resolve',{caseId:k,decision:body.decision})
    if(result.missing)return fail('该记录已处理',404)
    if(!result.ok)return fail('操作无效',400)
    if(body.decision==='remove')return erase(env,result.key)
    return response({ok:true})
  }
  if(req.method!=='GET')return fail('操作无效',405)
  const {key}=await desk(env,'case',{caseId:k})
  if(!key)return fail('该记录已处理',404)
  const m=await env.CARDS.get(metaKey(key),'json')
  return m?readCard(req,env.CARDS,key,m,action):fail('未找到卡片',404)
}
async function finishReview(env,key,m,application){
  const outcome=await moderate(env,key,m)
  // The desk only applies this result if the same request is still pending.
  return desk(env,'finish',{key,application,...outcome})
}
async function route(req,env,ctx){
  const u=new URL(req.url),p=u.pathname,read=req.method==='GET',r=env.CARDS
  if(!p.startsWith('/api/'))return env.ASSETS.fetch(req)
  if(!r||!env.CARD_LIMIT||!env.SAFETY)return fail('云端分享尚未配置',503)
  if(read&&p==='/api/status')return response({
    online:true,email:false,sharing:'per-card',safety:'v2',ai:!!env.AI?.run,admin:adminReady(env),
    turnstileSiteKey:turnstileReady(env)?env.TURNSTILE_SITE_KEY.trim():'',
    verification:turnstileReady(env)?'enabled':env.TURNSTILE_SITE_KEY||env.TURNSTILE_SECRET_KEY?'incomplete':'unconfigured'
  })
  if(read&&p==='/api/gallery')return response(await desk(env,'wall'))
  const [,api,scope,k,action,extra]=p.split('/')
  if(!read){
    if(req.headers.get('Origin')!==u.origin)return fail('操作无效',403)
    if(req.method!=='POST')return fail('只接受 POST',405)
    if(p==='/api/cards'){
      const n=Number(req.headers.get('content-length'))
      let type=req.headers.get('content-type')||'',payload,front,back,m
      const mult=type.startsWith('multipart/form-data;')
      if(!Number.isSafeInteger(n)||n<1||n>(mult?33:25)*1024*1024)return fail('文件格式或大小不符合要求')
      if(!await allowed(req,env)){
        const out=fail('生成链接太频繁',429)
        out.headers.set('Retry-After','60')
        return out
      }
      const verify=await verifyUpload(req,env)
      if(verify==='deny')return fail('请重新完成验证',403)
      if(verify==='unavailable')return fail('验证服务暂不可用',503)
      try{
        if(mult){
          const body=await req.formData(),file=body.get('media')
          front=body.get('front');back=body.get('back')
          if(!file?.size||file.size>25*1024*1024||!back?.size||back.type!=='image/png'||(front&&front.type!=='image/png')||back.size+(front?.size||0)>6400000)return fail('文件格式或大小不符合要求')
          type=file.type;payload=await file.arrayBuffer();m=JSON.parse(body.get('meta'))
          back=await back.arrayBuffer()
          if(front)front=await front.arrayBuffer()
          if(!validMedia(back,'image/png')||(front&&!validMedia(front,'image/png')))return fail('文件格式或大小不符合要求')
        }else{m=JSON.parse(decodeURIComponent(req.headers.get('X-Card')));payload=await req.arrayBuffer()}
      }catch{return fail('卡片信息有误')}
      if(!mime.includes(type)||!validMedia(payload,type)||!payload.byteLength||payload.byteLength>25*1024*1024)return fail('文件格式或大小不符合要求')
      if(!m||!Number.isInteger(m.stamp)||m.stamp<0||m.stamp>15)return fail('请检查邮票')
      const style=stationery(m)
      if(!style)return fail('请检查信封和火漆')
      const data={stamp:m.stamp,video:type.startsWith('video/'),type,ink:mult,overlay:!!front,plain:m.plain===true,...style}
      for(const [field,max] of Object.entries({place:24,date:30,note:120,from:18,to:18})){
        if(typeof m[field]!=='string'||m[field].length>max)return fail('请检查卡片文字')
        data[field]=m[field]
      }
      const key=id(),ownerToken=id()+id()
      data.ownerHash=await fingerprint(ownerToken)
      const bytes=payload.byteLength+(front?.byteLength||0)+(back?.byteLength||0)+new TextEncoder().encode(JSON.stringify(data)).length
      const reserved=await desk(env,'reserve',{key,bytes,video:data.video})
      if(reserved.limit==='storage')return fail('存储空间已满，请先下载明信片',429)
      if(!reserved.ok)return fail('今日寄件额度已用完',429)
      // Write the manifest last so incomplete uploads cannot be opened.
      try{
        await r.put('media/'+key,payload)
        if(front)await r.put('front/'+key,front)
        if(back)await r.put('back/'+key,back)
        await r.put(metaKey(key),JSON.stringify(data))
      }catch(err){
        await desk(env,'remove',{key})
        await erase(env,key)
        throw err
      }
      return response({key,ownerToken},201)
    }
  }
  if(extra!==undefined)return fail('未找到卡片',404)
  if(!read){
    const n=Number(req.headers.get('content-length'))
    if(!Number.isSafeInteger(n)||n<0||n>1024)return fail('内容过长')
  }
  if(scope==='admin')return admin(req,env,k,action)
  if(!['cards','gallery'].includes(scope)||!cardID.test(k))return fail('未找到卡片',404)
  const publicView=scope==='gallery'
  if(publicView&&!read&&action!=='report')return fail('操作无效',405)
  if(action==='report'&&!read&&!await allowed(req,env,'report'))return fail('请稍后重试',429)
  const entry=await desk(env,'lookup',publicView?{alias:k}:{key:k})
  const key=entry.key
  if(!key||!cardID.test(key))return fail('卡片已撤回',404)
  const m=await r.get(metaKey(key),'json')
  if(!m)return fail('卡片已撤回',404)
  if(read)return readCard(req,r,key,m,action,publicView)
  {
    if(action==='report'){
      const report=await req.json().catch(()=>null)
      if(!reasons.includes(report?.reason))return fail('举报原因无效')
      const result=await desk(env,'report',{key,video:!!m.video,alias:publicView?k:null,reason:report.reason})
      return result.ok?response({ok:true}):fail('卡片已撤回',404)
    }
    if(!await isCreator(req,m,env))return fail('只能在创建这张卡的浏览器中管理',403)
    // A link identifies the original card, never its owner's inbox. Only
    // per-card credentials can read replies or opt a reply into delivery.
    if(action==='replies'||action==='deliver'){
      if(!m.ownerHash)return fail('需要这张卡的管理凭据',403)
      if(action==='replies')return response(await desk(env,'replies',{key}))
      const data=await req.json().catch(()=>null)
      const parent=data?.parent
      if(data?.consent!==true||typeof parent!=='string'||!cardID.test(parent)||parent===key)
        return fail('请确认回寄授权与原信链接')
      const allow=await allowed(req,env,'deliver')
      // Rate-limited retries can confirm an existing delivery only. They
      // neither read a new target from KV nor create any relationship.
      if(allow&&!(await r.get(metaKey(parent),'json'))?.ownerHash)return fail('无法投递这封回信',404)
      const result=await desk(env,'deliver',{key,parent,allow})
      if(result.limited)return fail('回寄太频繁或信箱已满',429)
      if(result.conflict)return fail('这张卡已回寄给其他人',409)
      return result.delivered?response({delivered:true}):fail('无法投递这封回信',404)
    }
    if(action==='status')return response({gallery:entry.gallery,review:entry.review,checking:entry.checking})
    if(action==='revoke'){
      await desk(env,'remove',{key})
      return erase(env,key)
    }
    const data=await req.json().catch(()=>null)
    if(action==='visibility'&&typeof data?.publish==='boolean'){
      if(!data.publish){
        const result=await desk(env,'withdraw',{key})
        return result.missing?fail('卡片已撤回',404):response(result)
      }
      if(data.consent!==true)return fail('需要确认公开授权')
      if(data.policy!=='public-v2')return fail('请刷新页面并重新确认公开授权')
      const result=await desk(env,'apply',{key,video:!!m.video})
      if(result.missing)return fail('卡片已撤回',404)
      if(!result.application)return response(result)
      // Consent has been checked and the desk has persisted this application.
      // Complete the review even if the sender closes the page immediately.
      const task=finishReview(env,key,m,result.application)
      if(typeof ctx?.waitUntil==='function'){
        ctx.waitUntil(task.catch(()=>{
          // A failed final write stays private and enters the manual queue.
          console.error('Postcard review could not be recorded')
        }))
        return response({review:'pending',gallery:null,checking:true},202)
      }
      const published=await task
      return published.missing?fail('卡片已撤回',404):response(published)
    }
    if(action==='email'){
      // New card creators share through their own mail app, never an open relay.
      if(m.ownerHash||!mailOn(env))return fail('邮件服务尚未启用',503)
      if(data?.confirm!==true||typeof data.address!=='string'||data.address.length>254||!(/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(data.address)))return fail('请检查邮箱地址')
      const site=new URL(env.SITE_URL)
      if(site.protocol!=='https:'||site.origin!==u.origin)return fail('发信域名配置不一致',503)
      const url=site.origin+'/#card/'+key
      const english=data.locale==='en'
      const receipt=await env.EMAIL.send({from:env.MAIL_FROM,to:data.address,subject:english?'A postcard is waiting for you · PostcardSwap':'有一张明信片在等你 · PostcardSwap',text:english?'Someone sent you a postcard.\n\nOpen it here: '+url+'\n\nNo account needed. Anyone with the link can read this card, so keep it safe.':'有人把眼前的一刻寄给了你。\n\n点击拆信：'+url+'\n\n无须注册。链接可被转发，请妥善保管。'})
      return receipt?.messageId?response({accepted:true}):fail('未能确认投递，请先核对收件箱',502)
    }
  }
  return fail('没有这个操作',404)
}
export default {async fetch(req,env,ctx){try{return await route(req,env,ctx)}catch(err){
  const status=/429|limit exceeded|too many requests/i.test(String(err))?429:503
  return fail('暂时无法确认操作结果，请稍后检查',status)
}}}
