import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
let pending,worker
function poll(i=null,status=null){
 worker.stdin.write(JSON.stringify([i,status])+'\n')
}
function startManual(){
 worker=spawn('/usr/bin/python3',['-B','manual_push.py'],{env:{LANG:'C.UTF-8'},stdio:['pipe','pipe','inherit']})
 worker.on('exit',stop)
 createInterface({input:worker.stdout}).on('line',line=>{
  const job=JSON.parse(line)
  if(!job)return setTimeout(()=>poll(),2500)
  const [i,chatid,content]=job
  const id=send('aibot_send_msg',{chatid,msgtype:'markdown',markdown:{content}})
  pending={id,i,timer:setTimeout(()=>{pending=null;poll(i,'回执超时')},12000)}
 })
 poll()
}
import WebSocket from 'ws'
import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
const ws=new WebSocket('wss://openws.work.weixin.qq.com')
let auth,heartbeat,reply,ready=false
const send=(cmd,body)=>{const req_id=cmd+'_'+randomUUID();ws.send(JSON.stringify({cmd,headers:{req_id},body}));return req_id}
const stop=()=>process.exit(1)
setTimeout(()=>{if(!ready)stop()},20000)
ws.onerror=e=>console.log('socket error',e.error?.code);ws.onclose=e=>{console.log('closed',e.code);stop()}
ws.onopen=()=>auth=send('aibot_subscribe',{bot_id:process.env.BOT_ID,secret:process.env.BOT_SECRET})
const seen=new Set()
ws.onmessage=e=>{
 const m=JSON.parse(e.data),id=m.headers?.req_id,b=m.body
 if(!id)return
 if(id===auth && !ready){
   if(m.errcode!==0){console.log('authentication failed',Number(m.errcode));process.exit(2)}
   ready=true;startManual();console.log('authenticated')
   setInterval(()=>{if(heartbeat)stop();heartbeat=send('ping',{})},30000)
   return
 }
 if(id===heartbeat){if(m.errcode!==0){console.log('ping',Number(m.errcode));stop()};heartbeat=null;return}
 if(id===pending?.id){
   const {i,timer}=pending;clearTimeout(timer);pending=null
   setTimeout(()=>poll(i,m.errcode===0?'平台已接收':'失败 '+Number(m.errcode)),600)
   return
 }
 if(id===reply){console.log('command receipt',Number(m.errcode));return}
 if(!ready||m.cmd!=='aibot_msg_callback'||b?.chattype!=='single' )return
 const uid=b.from?.userid
 if(!uid||seen.has(b.msgid||id))return
 seen.add(b.msgid||id)
 const text=b.msgtype==='text'?b.text?.content?.trim():''
 const command=['激活','明细','昨日明细','历史明细'].includes(text)?text:'hello'
 const r=spawnSync('/usr/bin/python3',['-B','price_activation.py',command],{input:uid,encoding:'utf8',env:{LANG:'C.UTF-8'},timeout:10000})
 const content=r.stdout?.trim()
 if(r.status!==0||!content)console.log('command failed',r.status)
 reply=send('aibot_send_msg',{chatid:uid,msgtype:'markdown',markdown:{content:content||'暂时无法读取排查记录，请稍后重试。'}})
}
