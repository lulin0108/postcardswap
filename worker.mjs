// PostcardSwap · small private beta. Only the owner can upload or send.
const cardID=/^[a-f0-9]{32}$/
const id=()=>crypto.randomUUID().replaceAll('-','')
const response=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'}})
const fail=(message,status=400)=>response({error:message},status)
const mailOn=e=>Boolean(e.EMAIL?.send&&e.MAIL_FROM&&e.SITE_URL)
const mime=['image/jpeg','image/webp','video/mp4','video/webm','video/quicktime']
const metaKey=k=>'cards/'+k
async function route(req,env){
  const u=new URL(req.url),p=u.pathname,read=req.method==='GET',r=env.CARDS
  if(!p.startsWith('/api/'))return env.ASSETS.fetch(req)
  if(!r||!env.POST_KEY)return fail('云端分享尚未配置',503)
  if(read&&p==='/api/status')return response({online:true,email:mailOn(env)})
  if(read&&p==='/api/gallery'){
    const list=await r.list({prefix:'gallery/',limit:80})
    return response({ids:list.objects.map(o=>o.key.slice(8)).filter(k=>cardID.test(k))})
  }
  const [,api,scope,k,action,extra]=p.split('/')
  if(!read){
    if(req.headers.get('Origin')!==u.origin||req.headers.get('Authorization')!=='Bearer '+env.POST_KEY)return fail('寄件码不正确，请重新输入',403)
    if(req.method!=='POST')return fail('只接受 POST',405)
    if(p==='/api/cards'){
      const n=Number(req.headers.get('content-length'))
      let type=req.headers.get('content-type')||'',payload,front,back,m
      const mult=type.startsWith('multipart/form-data;')
      if(!n||n>(mult?33:25)*1024*1024)return fail('文件格式或大小不符合要求')
      try{
        if(mult){
          const body=await req.formData(),file=body.get('media')
          front=body.get('front');back=body.get('back')
          if(!file?.size||file.size>25*1024*1024||!back?.size||back.type!=='image/png'||(front&&front.type!=='image/png')||back.size+(front?.size||0)>6400000)return fail('文件格式或大小不符合要求')
          type=file.type;payload=await file.arrayBuffer();m=JSON.parse(body.get('meta'))
        }else{m=JSON.parse(decodeURIComponent(req.headers.get('X-Card')));payload=req.body}
      }catch{return fail('卡片信息有误')}
      if(!mime.includes(type))return fail('文件格式或大小不符合要求')
      if(!m||!Number.isInteger(m.stamp)||m.stamp<0||m.stamp>3)return fail('请检查邮票')
      const data={stamp:m.stamp,video:type.startsWith('video/'),type,ink:mult,overlay:!!front,plain:m.plain===true}
      for(const [field,max] of Object.entries({place:24,date:30,note:120,from:18,to:18})){
        if(typeof m[field]!=='string'||m[field].length>max)return fail('请检查卡片文字')
        data[field]=m[field]
      }
      const key=id()
      try{
        await r.put('media/'+key,payload)
        if(front)await r.put('front/'+key,await front.arrayBuffer())
        if(back)await r.put('back/'+key,await back.arrayBuffer())
        await r.put(metaKey(key),JSON.stringify(data))
      }catch(err){await Promise.all(['media','front','back'].map(p=>r.delete(p+'/'+key)));throw err}
      return response({key},201)
    }
  }
  if(!['cards','gallery'].includes(scope)||!cardID.test(k)||extra!==undefined)return fail('未找到卡片',404)
  const publicView=scope==='gallery'
  if(publicView&&!read)return fail('操作无效',405)
  const key=publicView?await (await r.get('gallery/'+k))?.text():k
  if(!key||!cardID.test(key))return fail('卡片已撤回',404)
  const m=await (await r.get(metaKey(key)))?.json()
  if(!m||(publicView&&m.gallery!==k))return fail('卡片已撤回',404)
  if(read){
    if(!action)return response({place:m.place,date:m.date,note:m.note,stamp:m.stamp,video:m.video,from:m.from,to:publicView?'':m.to,ink:!!m.ink,overlay:!!m.overlay,plain:!!m.plain})
    if(action==='media'||(m.ink&&action==='back')||(m.overlay&&action==='front')){
      const ob=await r.get(action+'/'+key,{range:req.headers})
      if(!ob)return fail('媒体已撤回',404)
      const range=ob.range,h={'Content-Type':action==='media'?m.type:'image/png','Cache-Control':'no-store','Accept-Ranges':'bytes','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; sandbox"}
      if(range&&Number.isInteger(range.offset)&&range.length>0){
        h['Content-Range']='bytes '+range.offset+'-'+(range.offset+range.length-1)+'/'+ob.size
        h['Content-Length']=String(range.length)
        return new Response(ob.body,{status:206,headers:h})
      }
      h['Content-Length']=String(ob.size)
      return new Response(ob.body,{headers:h})
    }
  }else{
    if(action==='revoke'){
      if(m.gallery)await r.delete('gallery/'+m.gallery)
      await r.delete(metaKey(key));await Promise.all(['media','front','back'].map(p=>r.delete(p+'/'+key)))
      return response({ok:true})
    }
    if(Number(req.headers.get('content-length'))>1024)return fail('内容过长')
    const data=await req.json().catch(()=>null)
    if(action==='visibility'&&typeof data?.publish==='boolean'){
      if(data.publish){
        if(data.consent!==true)return fail('需要确认公开授权')
        m.gallery=m.gallery||id()
        await r.put(metaKey(key),JSON.stringify(m));await r.put('gallery/'+m.gallery,key)
      }else{
        if(m.gallery)await r.delete('gallery/'+m.gallery)
        delete m.gallery;await r.put(metaKey(key),JSON.stringify(m))
      }
      return response({gallery:m.gallery||null})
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
export default {async fetch(req,env){try{return await route(req,env)}catch{return fail('暂时无法确认操作结果，请稍后检查',503)}}}
