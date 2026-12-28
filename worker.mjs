// PostcardSwap · small private beta. Only the owner can upload or send.
const cardID=/^[a-f0-9]{32}$/
const id=()=>crypto.randomUUID().replaceAll('-','')
const response=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'}})
const fail=(message,status=400)=>response({error:message},status)
const mailOn=e=>Boolean(e.EMAIL?.send&&e.MAIL_FROM&&e.SITE_URL)
const mime=['image/jpeg','image/webp','video/mp4','video/webm','video/quicktime']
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
// Keep visibility separate from the immutable card. Upload followed by publish
// must not write the same key twice within KV's one-second window.
async function unpublish(kv,key){
  const alias=await kv.get('public/'+key)
  if(!alias)return
  await kv.delete('gallery/'+alias)
  await kv.delete('public/'+key)
}
async function route(req,env){
  const u=new URL(req.url),p=u.pathname,read=req.method==='GET',r=env.CARDS
  if(!p.startsWith('/api/'))return env.ASSETS.fetch(req)
  if(!r||!env.POST_KEY)return fail('云端分享尚未配置',503)
  if(read&&p==='/api/status')return response({online:true,email:mailOn(env)})
  if(read&&p==='/api/gallery'){
    const list=await r.list({prefix:'gallery/',limit:80})
    return response({ids:list.keys.map(o=>o.name.slice(8)).filter(k=>cardID.test(k))})
  }
  const [,api,scope,k,action,extra]=p.split('/')
  if(!read){
    if(req.headers.get('Origin')!==u.origin||req.headers.get('Authorization')!=='Bearer '+env.POST_KEY)return fail('寄件码不正确，请重新输入',403)
    if(req.method!=='POST')return fail('只接受 POST',405)
    if(p==='/api/cards'){
      const n=Number(req.headers.get('content-length'))
      let type=req.headers.get('content-type')||'',payload,front,back,m
      const mult=type.startsWith('multipart/form-data;')
      if(!Number.isSafeInteger(n)||n<1||n>(mult?33:25)*1024*1024)return fail('文件格式或大小不符合要求')
      try{
        if(mult){
          const body=await req.formData(),file=body.get('media')
          front=body.get('front');back=body.get('back')
          if(!file?.size||file.size>25*1024*1024||!back?.size||back.type!=='image/png'||(front&&front.type!=='image/png')||back.size+(front?.size||0)>6400000)return fail('文件格式或大小不符合要求')
          type=file.type;payload=await file.arrayBuffer();m=JSON.parse(body.get('meta'))
        }else{m=JSON.parse(decodeURIComponent(req.headers.get('X-Card')));payload=await req.arrayBuffer()}
      }catch{return fail('卡片信息有误')}
      if(!mime.includes(type)||!payload.byteLength||payload.byteLength>25*1024*1024)return fail('文件格式或大小不符合要求')
      if(!m||!Number.isInteger(m.stamp)||m.stamp<0||m.stamp>3)return fail('请检查邮票')
      const data={stamp:m.stamp,video:type.startsWith('video/'),type,ink:mult,overlay:!!front,plain:m.plain===true}
      for(const [field,max] of Object.entries({place:24,date:30,note:120,from:18,to:18})){
        if(typeof m[field]!=='string'||m[field].length>max)return fail('请检查卡片文字')
        data[field]=m[field]
      }
      const key=id()
      // Write the manifest last so incomplete uploads cannot be opened.
      try{
        await r.put('media/'+key,payload)
        if(front)await r.put('front/'+key,await front.arrayBuffer())
        if(back)await r.put('back/'+key,await back.arrayBuffer())
        await r.put(metaKey(key),JSON.stringify(data))
      }catch(err){await Promise.allSettled(parts(data).map(p=>r.delete(p+'/'+key)));throw err}
      return response({key},201)
    }
  }
  if(!['cards','gallery'].includes(scope)||!cardID.test(k)||extra!==undefined)return fail('未找到卡片',404)
  const publicView=scope==='gallery'
  if(publicView&&!read)return fail('操作无效',405)
  const key=publicView?await r.get('gallery/'+k):k
  if(!key||!cardID.test(key))return fail('卡片已撤回',404)
  const m=await r.get(metaKey(key),'json')
  if(!m||(publicView&&(await r.get('public/'+key))!==k))return fail('卡片已撤回',404)
  if(read){
    if(!action)return response({place:m.place,date:m.date,note:m.note,stamp:m.stamp,video:m.video,from:m.from,to:publicView?'':m.to,ink:!!m.ink,overlay:!!m.overlay,plain:!!m.plain})
    if(action==='media'||(m.ink&&action==='back')||(m.overlay&&action==='front')){
      return readMedia(req,r,action+'/'+key,action==='media'?m.type:'image/png')
    }
  }else{
    if(action==='revoke'){
      await unpublish(r,key)
      await Promise.all(parts(m).map(p=>r.delete(p+'/'+key)))
      await r.delete(metaKey(key))
      return response({ok:true})
    }
    if(Number(req.headers.get('content-length'))>1024)return fail('内容过长')
    const data=await req.json().catch(()=>null)
    if(action==='visibility'&&typeof data?.publish==='boolean'){
      if(!data.publish){
        await unpublish(r,key)
        return response({gallery:null})
      }
      if(data.consent!==true)return fail('需要确认公开授权')
      const previous=await r.get('public/'+key)
      if(previous&&await r.get('gallery/'+previous)===key)return response({gallery:previous})
      const gallery=previous||id()
      if(!previous)await r.put('public/'+key,gallery)
      // The gallery index contains a random alias, never the private link.
      // A retry after a failed second put can finish the pending publication.
      await r.put('gallery/'+gallery,key)
      return response({gallery})
    }
    if(action==='email'){
      if(!mailOn(env))return fail('邮件服务尚未启用',503)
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
export default {async fetch(req,env){try{return await route(req,env)}catch(err){
  const status=/429|limit exceeded|too many requests/i.test(String(err))?429:503
  return fail('暂时无法确认操作结果，请稍后检查',status)
}}}
