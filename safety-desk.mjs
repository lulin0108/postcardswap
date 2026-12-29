// One SQLite-backed Durable Object serializes decisions across all locations.
// It holds counters and opaque references, never images, names or messages.
const MiB=1024*1024
export const limits={maxCards:50,maxBytes:64*MiB,maxStored:700*MiB,maxReviews:60}
const id=()=>crypto.randomUUID().replaceAll('-','')
// A lost background task becomes eligible for manual review. Keep the
// sender's optional polling hint in sync with the moderation queue.
const checkingMs=45000
const maxReplies=50
function state(row){
  const review=row?.ticket&&row.review==='approved'?'pending':row?.review||'private'
  const result={review,gallery:review==='approved'?row.alias:null}
  if(review==='pending'&&!row.ticket&&row.reason==='checking'&&row.requested>=Date.now()-checkingMs)result.checking=true
  return result
}

export class SafetyDesk {
  constructor(ctx) {
    this.store=ctx.storage
    this.exec=(sql,...args)=>ctx.storage.sql.exec(sql,...args)
    this.one=(...args)=>this.exec(...args).toArray()[0]
    this.exec(`CREATE TABLE IF NOT EXISTS totals (
      singleton INTEGER PRIMARY KEY, day TEXT, cards INTEGER, bytes INTEGER,
      reviews INTEGER, stored INTEGER)`)
    this.exec("INSERT OR IGNORE INTO totals VALUES(1,'',0,0,0,0)")
    this.exec(`CREATE TABLE IF NOT EXISTS records (
      k TEXT PRIMARY KEY, size INTEGER DEFAULT 0, video INTEGER DEFAULT 0,
      removed INTEGER DEFAULT 0, review TEXT DEFAULT 'private', verdict TEXT, alias TEXT UNIQUE,
      application TEXT UNIQUE, reason TEXT, requested INTEGER, ticket TEXT UNIQUE,
      complaint TEXT, reported INTEGER, reports INTEGER DEFAULT 0)`)
    this.exec('CREATE INDEX IF NOT EXISTS wall ON records(review,requested)')
    this.exec('CREATE INDEX IF NOT EXISTS reports ON records(reported)')
    this.exec('CREATE TABLE IF NOT EXISTS deliveries (reply TEXT PRIMARY KEY, parent TEXT, at INTEGER NOT NULL)')
    this.exec('CREATE INDEX IF NOT EXISTS inbox ON deliveries(parent,at DESC)')
  }
  async fetch(req) {
    const data=await req.json()
    const output=this.store.transactionSync(()=>this.dispatch(data))
    return Response.json(output)
  }
  usage(now) {
    const day=new Date(now).toISOString().slice(0,10)
    const cur=this.one('SELECT * FROM totals WHERE singleton=1')
    if(cur.day!==day){
      this.exec('UPDATE totals SET day=?, cards=0, bytes=0, reviews=0 WHERE singleton=1',day)
      return {...limits,cards:0,bytes:0,reviews:0,stored:cur.stored}
    }
    const {cards,bytes,reviews,stored}=cur
    return {...limits,cards,bytes,reviews,stored}
  }
  dispatch({op,key,bytes,video,alias,caseId,decision,reason,application,verdict,parent,allow}) {
    const now=Date.now(),run=this.exec,get=this.one
    const lookup=()=>get('SELECT * FROM records WHERE k=?',key)
    if(op==='reserve'){
      const q=this.usage(now)
      if(q.cards>=q.maxCards||q.bytes+bytes>q.maxBytes)return {limit:'daily'}
      if(q.stored+bytes>q.maxStored)return {limit:'storage'}
      run('INSERT INTO records(k,size,video) VALUES(?,?,?)',key,bytes,Number(video))
      run('UPDATE totals SET cards=cards+1,bytes=bytes+?,stored=stored+? WHERE singleton=1',bytes,bytes)
      return {ok:true}
    }
    if(op==='wall'){
      return {ids:run("SELECT alias FROM records WHERE review='approved' AND ticket IS NULL AND removed=0 ORDER BY requested DESC LIMIT 80").toArray().map(x=>x.alias)}
    }
    if(op==='lookup'){
      const row=alias?get('SELECT * FROM records WHERE alias=?',alias):lookup()
      // A missing row is allowed for pre-migration private links only.
      return row?.removed||(alias&&(!row||!state(row).gallery))?{}:{key:row?.k||key,...state(row)}
    }
    if(op==='deliver'){
      // Both private IDs must still be active at commit time. Concurrent
      // requests can neither double-deliver nor redirect the same reply.
      const prior=get('SELECT parent FROM deliveries WHERE reply=?',key)
      if(!allow&&!prior)return {limited:true}
      if(prior&&prior.parent!==parent)return {conflict:true}
      const active=get(`SELECT count(*) AS n FROM records WHERE k IN (?,?)
        AND size>0 AND removed=0 AND ticket IS NULL`,key,parent)
      if(active.n!==2)return {missing:true}
      if(!prior){
        if(get('SELECT count(*) AS n FROM deliveries WHERE parent=?',parent).n>=maxReplies)return {limited:true}
        run('INSERT INTO deliveries(reply,parent,at) VALUES(?,?,?)',key,parent,now)
      }
      return {delivered:true}
    }
    if(op==='replies'){
      const replies=run(`SELECT d.reply AS key,d.at FROM deliveries d
        JOIN records p ON p.k=d.parent JOIN records r ON r.k=d.reply
        WHERE d.parent=? AND p.removed=0 AND r.removed=0 AND p.ticket IS NULL AND r.ticket IS NULL
        ORDER BY d.at DESC,d.rowid DESC LIMIT ?`,key,maxReplies).toArray()
      return {replies}
    }
    if(op==='queue'){
      const complaints=run(`SELECT ticket AS id,'report' AS kind,complaint AS reason,reported AS createdAt,
        video,reports AS count FROM records WHERE reported IS NOT NULL ORDER BY reported LIMIT 100`).toArray()
      const pending=run(`SELECT application AS id,'review' AS kind,reason,requested AS createdAt,video,1 AS count
        FROM records WHERE review='pending' AND ticket IS NULL AND (reason!='checking' OR requested<?) ORDER BY requested LIMIT 100`,now-checkingMs).toArray()
      return {quota:this.usage(now),items:[...complaints,...pending].map(x=>({...x,reason:x.reason==='checking'?'ai_unavailable':x.reason,video:!!x.video}))}
    }
    if(op==='case'||op==='resolve'){
      const row=get('SELECT * FROM records WHERE ticket=? OR application=?',caseId,caseId)
      const report=row?.ticket===caseId
      if(!row||row.removed||(!report&&(row.ticket||row.review!=='pending')))return {missing:true}
      key=row.k
      if(op==='case')return {key}
      if(decision==='dismiss'&&report){
        run('UPDATE records SET ticket=NULL,complaint=NULL,reported=NULL,reports=0 WHERE k=?',key)
        return {ok:true}
      }
      if(!report&&['approve','reject'].includes(decision)){
        const ok=decision==='approve'
        run('UPDATE records SET review=?,verdict=?,alias=?,application=NULL WHERE k=?',
          ok?'approved':'rejected',ok?'approved':'rejected',ok?id():null,key)
        return {ok:true}
      }
      if(decision!=='remove')return {bad:true}
      op='remove'
    }
    if(op==='clean'){
      const row=lookup()
      if(row?.size){
        run('UPDATE totals SET stored=MAX(0,stored-?) WHERE singleton=1',row.size)
        run('UPDATE records SET size=0 WHERE k=?',key)
      }
      return {ok:true}
    }
    run('INSERT OR IGNORE INTO records(k,video) VALUES(?,?)',key,video?1:0)
    const row=lookup()
    if(row.removed)return {missing:true}
    if(op==='remove'){
      // Pin the denial even if KV still serves cached files after deletion.
      run('DELETE FROM deliveries WHERE reply=?',key)
      // Forget this address without permitting a previously delivered card
      // to be sent to another original card.
      run('UPDATE deliveries SET parent=NULL WHERE parent=?',key)
      run(`UPDATE records SET removed=1,review='private',alias=NULL,application=NULL,
        ticket=NULL,reported=NULL,reason=NULL,complaint=NULL WHERE k=?`,key)
      return {ok:true,key}
    }
    if(op==='report'){
      if(alias&&row.alias!==alias)return {missing:true}
      run(`UPDATE records SET ticket=COALESCE(ticket,?),reported=COALESCE(reported,?),
        complaint=COALESCE(complaint,?),reports=reports+1 WHERE k=?`,id(),now,reason,key)
      return {ok:true}
    }
    if(op==='withdraw'){
      run("UPDATE records SET review='private',alias=NULL,application=NULL,reason=NULL WHERE k=?",key)
      return state(lookup())
    }
    if(op==='apply'){
      if(row.review!=='private')return state(row)
      // Each submission is tied to the immutable, server-stored media.
      if(row.verdict){
        run('UPDATE records SET review=?,requested=?,alias=? WHERE k=?',row.verdict,now,row.verdict==='approved'?id():null,key)
        return state(lookup())
      }
      const q=this.usage(now),next=id()
      const hold=video?'video':row.ticket?'uncertain':q.reviews>=q.maxReviews?'ai_limit':null
      run(`UPDATE records SET review='pending',application=?,requested=?,reason=? WHERE k=?`,next,now,hold||'checking',key)
      if(hold)return state(lookup())
      run('UPDATE totals SET reviews=reviews+1 WHERE singleton=1')
      return {application:next}
    }
    if(op==='finish'){
      if(row.application!==application||row.review!=='pending')return state(row)
      if(verdict==='pending')run('UPDATE records SET reason=? WHERE k=?',reason,key)
      else run('UPDATE records SET review=?,verdict=?,alias=?,application=NULL,reason=? WHERE k=?',
        verdict,verdict,verdict==='approved'?id():null,reason,key)
      return state(lookup())
    }
    throw Error('Unknown desk operation')
  }
}

// This class is bound only inside the Worker. No public JSON is forwarded.
export async function desk(env,op,data={}){
  const ref=env.SAFETY.get(env.SAFETY.idFromName('postcardswap-v1'))
  const r=await ref.fetch('https://safety.internal/dispatch',{method:'POST',body:JSON.stringify({op,...data})})
  if(!r.ok)throw Error('Safety service unavailable')
  return r.json()
}
