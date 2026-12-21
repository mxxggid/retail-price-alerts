const $=id=>document.getElementById(id),esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
let token=location.hash.slice(1),rows=[],dir=-1
const rate=r=>r[12]/r[7]-1
const unique=i=>new Map(rows.map(r=>[r[i],r[i+1]]))
function render(){
 const q=$('q').value.trim().toLowerCase()
 const filtered=rows.filter(r=>(!$('store').value||r[1]===$('store').value)&&(!$('product').value||r[4]===$('product').value)&&r.slice(1,6).join(' ').toLowerCase().includes(q)).sort((a,b)=>dir*(rate(a)-rate(b)))
 $('count').textContent='显示 '+filtered.length+' 条记录'
 $('cards').innerHTML=filtered.map(r=>'<article><div class="line"><small>'+esc(r[1]+' · '+r[2])+'</small><span class="rise">+'+(rate(r)*100).toFixed(2)+'%</span></div><h2>'+esc(r[5])+'</h2><small>商品代码 '+esc(r[4])+'　允许涨幅 '+esc(r[8])+'%　元/'+esc(r[6])+'</small><div class="grid">'+[7,9,12].map((i,j)=>'<div><small>'+['总部价','最高限价','销售均价'][j]+'</small><b class="'+(j===2?'hot':'')+'">'+esc(r[i])+'</b></div>').join('')+'</div><details><summary>超出限价 '+Number((r[12]-r[9]).toFixed(8))+' 元/'+esc(r[6])+'</summary>'+esc(r[3]+' · 乐檬均价 '+r[11]+' 元/'+r[10])+'</details></article>').join('')||'<footer>没有匹配的超限记录</footer>'
}
let timer
async function post(body){
 const res=await fetch('/mobile/data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,...body})})
 if(!res.ok)throw Error('链接已失效或无权限，请向机器人发送“明细”。')
 return res.json()
}
$('getCode').onclick=async()=>{
 const btn=$('getCode')
 btn.disabled=true;$('error').textContent=''
 try{
  const data=await post({action:'request'})
  $('hint').textContent=data.queued?'请查看企业微信机器人单聊。':'请稍后再试。'
  const end=Date.now()+data.wait*1000
  function tick(){
   const left=Math.ceil((end-Date.now())/1000)
   btn.textContent=left>0?left+' 秒后重新获取':'重新获取验证码'
   if(left>0)setTimeout(tick,1000);else btn.disabled=false
  }
  tick()
 }catch(e){btn.disabled=false;$('error').textContent=e.message}
}
async function load(pin){
 $('error').textContent=''
 try{
 const data=await post({pin,id:$('history').value})
 if(data.adminLogin){
  $('gate').hidden=$('report').hidden=true
  $('day').textContent='请使用后台账号登录'
  const page=await fetch('/login-form').then(r=>r.text())
  const form=new DOMParser().parseFromString(page,'text/html').getElementById('adminLogin')
  if(!form)throw Error('登录页面加载失败，请刷新重试。')
  document.body.append(form)
  const script=document.createElement('script');script.src='/login.js';document.body.append(script)
  return
 }
 if(data.login||data.error){
  $('day').textContent='请验证身份'
  $('report').hidden=true;$('gate').hidden=false;$('error').textContent=data.error||'';return
 }
 if(data.history&&!$('history').length){
  for(const [i,d,t] of data.history)$('history').add(new Option(d+' · 排查于 '+t,i))
  $('history').hidden=false
 }
 for(const id of ['store','product'])$(id).length=1
 $('q').value=''
 $('exit').hidden=data.shared
 if(data.admin){$('exit').textContent='退出后台登录';$('exit').onclick=async()=>{await fetch('/logout',{method:'POST'});location.reload()}}
 rows=data.rows
 $('gate').hidden=true;$('report').hidden=false
 $('day').textContent=data.day+' · '+data.role+' · 可查看 '+data.stores+' 家门店'
 $('stats').innerHTML=[['超限记录',rows.length],['涉及门店',unique(1).size],['涉及商品',unique(4).size]].map(([k,v])=>'<div><small>'+k+'</small><strong>'+v+'</strong></div>').join('')
 for(const [i,id] of [[1,'store'],[4,'product']])for(const [code,name] of unique(i))$(id).add(new Option(code+' '+name,code))
 render()
 clearTimeout(timer)
 const expires=Date.now()+Math.ceil(data.ttl*1000)
 function checkExpiry(){
  const left=expires-Date.now()
  if(left<=0)location.reload()
  else timer=setTimeout(checkExpiry,Math.min(left,86400000))
 }
 checkExpiry()
 }catch(e){$('day').textContent='暂时无法查看';$('report').hidden=true;$('gate').hidden=false;$('error').textContent=e.message}
}
$('gate').onsubmit=e=>{e.preventDefault();load($('pin').value)}
$('q').oninput=$('store').onchange=$('product').onchange=render
$('sort').onclick=()=>{dir=-dir;$('sort').textContent=dir===1?'涨幅 ↑':'涨幅 ↓';render();scrollTo(0,0)}
$('history').onchange=()=>load('')
$('exit').onclick=async()=>{await post({action:'exit'});location.reload()}
if(token){$('gate').hidden=true;$('day').textContent='正在加载明细…';load('')}
else {$('getCode').disabled=true;$('error').textContent='请从机器人消息中的专属链接进入。'}
window.onpageshow=e=>{if(e.persisted)location.reload()}
