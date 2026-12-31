'use strict'
// Use an independent reader on the downloaded JPEG, including chat-sized copies.
const {execFileSync}=require('node:child_process')
const path=require('node:path')
const convert=process.env.MAGICK || 'magick'
const transform=(input,args)=>execFileSync(convert,['jpeg:-',...args],{input,maxBuffer:16*1024*1024})
function decoded(jpg,width=1080,compress=false){
  const source=compress?transform(jpg,['-resize',width+'x','-quality','72','jpeg:-']):jpg
  const input=transform(source,['-resize',width+'x','-colorspace','Gray','-depth','8','gray:-'])
  return JSON.parse(execFileSync(process.env.PYTHON||'python3',[path.join(__dirname,'scan.py'),String(width)],{input}))
}
module.exports={decoded}
