'use strict'
const $=id=>document.getElementById(id)
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const btn=(txt,i)=>'<button class="link" data-index="'+i+'">'+esc(txt)+'</button>'
const chip=(v,c='')=>'<span class="chip '+c+'">'+esc(v)+'</span>'
const options=(arr,x)=>arr.map(v=>'<option '+(v===x?'selected':'')+'>'+esc(v)+'</option>').join('')
const roles=['店长','实习店长','加盟商']
const distinct=a=>[...new Set(a)]
const PAGE=15
let D,stores,people,groups,tab='stores',page=1,shown=[],csv=[],timer
async function request(body){
 const res=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json','X-Local':document.querySelector('meta[name=local]').content},body:JSON.stringify({rev:D?.rev,...body})})
 const r=await res.json()
 if(!res.ok)throw Error(r.error||'操作失败')
 return r
}
function toast(s){$('toast').textContent=s;$('toast').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,3200)}
const person=u=>D.people[u]?.name||''
const account=u=>D.people[u]?.pending?'':u
const assigned=s=>distinct([...s.staff,...s.managers])
const storesFor=u=>stores.filter(s=>assigned(s).includes(u))
const names=ids=>ids.map(person).join('、')
const staffLabel=s=>s.staff.map(u=>D.people[u].role+' · '+person(u)).join('；')
function setup(data,reset=false){
 D=data
 stores=Object.entries(D.stores).map(([code,s])=>({code,...s})).sort((a,b)=>a.code.localeCompare(b.code,'zh',{numeric:true}))
 people=Object.entries(D.people).map(([uid,p])=>({...p,uid,items:storesFor(uid)}))
 groups=[]
 for(let s of stores){
   let g=groups.find(g=>g.area===s.area)
   if(!g){g={area:s.area,items:[]};groups.push(g)}
   g.items.push(s)
 }
 $('stamp').textContent='本地数据库　/　版本 '+D.rev+'　·　最近更新 '+D.history[0][1]
 const n=stores.filter(s=>s.staff.length).length
 $('metrics').innerHTML=[['全部门店',stores.length,'家',''],['启用员工',people.length-D.off.length,'人',''],['已关联门店人员',n,'家','good'],['缺少门店人员',stores.length-n,'家','warn']].map(([l,v,u,c],i)=>'<button class="'+c+'" data-card="'+i+'">'+l+'<strong>'+v+'<small>'+u+'</small></strong></button>').join('')
 document.querySelectorAll('[data-card]').forEach((b,i)=>b.onclick=()=>go(i===1?'people':'stores',['','启用','已关联人员','缺少门店人员'][i]))
 if(reset)go(tab)
 else {filters($('filter').value,$('area').value);render()}
}
function go(t,f='',a=''){
 tab=t;page=1;$('q').value=''
 document.querySelectorAll('[data-nav]').forEach(b=>b.classList.toggle('active',b.dataset.nav===t))
 const hash=['admins','prices','audit'].includes(t)?'#'+t:''
 if(location.hash!==hash)history.replaceState(null,'',hash||location.pathname)
 $('directory').hidden=t==='prices'||t==='audit'
 $('audit').hidden=t!=='audit'
 $('prices').hidden=t!=='prices'
 document.title=(t==='prices'?'商品价格监控':'组织架构中心')+' · 连锁品牌门店售价异常自动提醒'
 if(t==='audit'){document.title='自动价格排查';return auditPage()}
 if(t==='prices')return pricePage()
 $('addPerson').hidden=t!=='people'
 $('title').textContent={stores:'组织架构中心',people:'员工通讯录',area:'区域与督导',admins:'管理员权限',settings:'数据管理'}[t]
 const panel=t==='settings'||t==='admins'
 $('export').hidden=$('list').hidden=panel;$('settings').hidden=!panel

 filters(f,a);render()
}
function filters(f,a){
 $('q').placeholder=tab==='people'?'搜索姓名、账号、部门、门店代码':'门店代码精准查询，或搜店名、督导、员工'
 $('area').innerHTML=options(['全部区域',...distinct(stores.map(s=>s.area).filter(Boolean))],a)
 $('filter').innerHTML=options(['全部状态',...({stores:['缺少门店人员','已关联人员','督导未确认','督导已确认','手动调整人员'],people:['启用','停用','手动录入','账号待补','多店关联','未关联门店',...distinct(people.map(p=>p.role))],area:['督导未确认','督导已确认']}[tab]||[])],f)
}
function render(){
 if(tab==='admins')return admins()
 if(tab==='settings')return settings()
 const q=$('q').value.trim().toLowerCase(),a=$('area').value,f=$('filter').value
 const area=s=>a==='全部区域'||s.area===a
 const hit=arr=>arr.join(' ').toLowerCase().includes(q)
 const match=s=>/^\d+$/.test(q)?s.code===q:hit([s.code,s.name,s.area,...assigned(s),names(assigned(s))])
 const ok=(...flags)=>f==='全部状态'||flags.includes(f)
 const state=u=>D.off.includes(u)?'停用':'启用'
 let heads,row
 if(tab==='stores'){
   heads=['门店代码','门店名称','区域','督导','门店人员','操作']
   shown=stores.filter(s=>area(s)&&match(s)&&ok(s.staff.length?'已关联人员':'缺少门店人员',s.managers.length?'督导已确认':'督导未确认',s.manual?'手动调整人员':''))
   row=(s,i)=>[esc(s.code),'<b>'+esc(s.name)+'</b>',esc(s.area),s.managers.length?'<div class="mgrTags">'+s.managers.map(u=>chip(person(u))).join('')+'</div>':chip('待绑定','gray'),s.staff.length?esc(staffLabel(s))+(s.manual?'<small>手动调整</small>':''):'<button class="chip warn" data-index="'+i+'" data-add="1">＋ 补录人员</button>',btn('管理',i)]
   csv=[['门店代码','门店名称','区域','已确认督导','督导账号','人员来源','职务','人员姓名','人员账号'],...shown.flatMap(s=>(s.staff.length?s.staff:['']).map(u=>[s.code,s.name,s.area,names(s.managers),s.managers.map(u=>account(u)||'账号待补').join('、'),s.manual?'人工':'部门匹配',D.people[u]?.role,person(u),account(u)]))]
 }else if(tab==='people'){
   heads=['员工姓名','账号','职务','关联门店','状态','操作']
   shown=people.filter(p=>(a==='全部区域'||p.items.some(area))&&hit([p.name,p.uid,p.role,p.dept,...p.items.flatMap(s=>[s.code,s.name])])&&ok(p.role,state(p.uid),p.local?'手动录入':'',p.pending?'账号待补':'',p.items.length>1?'多店关联':p.items.length?'':'未关联门店'))
   row=(p,i)=>['<b>'+esc(p.name)+'</b>'+(p.local?'<small>手动录入</small>':''),p.pending?chip('账号待补','warn'):esc(p.uid),esc(p.role),p.items.length?esc(p.items.slice(0,2).map(s=>s.code+' · '+s.name).join('、'))+(p.items.length>2?'<small>共 '+p.items.length+' 家</small>':''):'—',chip(state(p.uid),D.off.includes(p.uid)?'gray':''),btn('详情',i)]
   csv=[['姓名','账号','职务','部门','状态','关联门店'],...shown.map(p=>[p.name,account(p.uid),p.role,p.dept,state(p.uid),p.items.map(s=>s.code+' '+s.name).join('；')])]
 }else{
   heads=['区域','门店数','已确认督导的门店','缺少门店人员','督导','操作']
   shown=groups.filter(g=>area(g)&&g.items.some(match)&&ok(g.items.every(s=>s.managers.length)?'督导已确认':'督导未确认'))
   const data=g=>[g.area,g.items.length,g.items.filter(s=>s.managers.length).length,g.items.filter(s=>!s.staff.length).length,names(distinct(g.items.flatMap(s=>s.managers)))||'待绑定']
   row=(g,i)=>[...data(g).map(esc),btn('管理区域',i)]
   csv=[heads.slice(0,-1),...shown.map(data)]
 }
 page=Math.max(1,Math.min(page,Math.ceil(shown.length/PAGE)))
 let start=(page-1)*PAGE
 $('thead').innerHTML='<tr>'+heads.map(v=>'<th>'+v+'</th>').join('')+'</tr>'
 $('rows').innerHTML=shown.slice(start,start+PAGE).map((s,i)=>'<tr>'+row(s,i+start).map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')||'<tr><td class="empty" colspan="7">没有符合条件的记录</td></tr>'
 $('count').textContent='共 '+shown.length+({stores:' 家门店',people:' 位员工',area:' 个分组'}[tab])
 $('range').textContent=shown.length?'显示 '+(start+1)+' – '+Math.min(start+PAGE,shown.length)+' 条':'无结果'
 $('num').textContent=page+' / '+Math.max(1,Math.ceil(shown.length/PAGE))
 $('prev').disabled=page===1;$('next').disabled=start+PAGE>=shown.length
 $('export').disabled=!shown.length
}
function openPanel(title,html){
 $('dtitle').textContent=title;$('content').innerHTML=html
 if(!$('drawer').open)$('drawer').showModal()
 $('drawer').scrollTop=0
}
function bottom(label){return '<div class="bottom"><button id="save" class="primary">'+label+'</button></div>'}
async function save(body){
 try{if($('save'))$('save').disabled=true
 const data=await request(body)
 $('drawer').close();setup(data,['restore','import'].includes(body.op));toast('已保存到本地 · 版本 '+D.rev)
 }catch(e){alert(e.message)}finally{if($('save'))$('save').disabled=false}
}
function searchText(p){
 return [p.name,p.role,account(p.uid),p.dept,...p.items.flatMap(s=>[s.code,s.name])].join(' ').toLowerCase()
}
function matchesPerson(p,index,terms){
 return terms.every(term=>term==='督导'?p.role.includes(term):index.includes(term))
}
function picker(ids,staff){
 const list=people.filter(p=>!D.off.includes(p.uid)&&(!staff||roles.includes(p.role)||p.role.includes('督导'))).sort((a,b)=>Number(ids.includes(b.uid))-Number(ids.includes(a.uid)))
 const searchIndex=list.map(searchText)
 $('picks').innerHTML='<input type="search" aria-label="搜索已有人员" autocomplete="off" id="find" placeholder="输入姓名、账号、职务、部门或门店搜索">'+
 '<div class="searchInfo"><small id="found" aria-live="polite"></small><small>支持多选</small></div>'+
 '<div class="pick">'+list.map(p=>'<label><input type="checkbox" value="'+esc(p.uid)+'" '+(ids.includes(p.uid)?'checked':'')+'><span><b>'+esc(p.name)+'</b> · '+esc(p.role)+'<small>'+esc(account(p.uid)||'账号待补')+(p.items.length?'　/　'+esc(p.items.map(s=>s.code+' '+s.name).join('、')):'')+'</small></span></label>').join('')+
 '<div id="noMatch" hidden>没有匹配人员'+(staff?'　<button class="link" id="createInstead">去手动录入</button>':'')+'</div></div>'
 if(!staff)$('picks').insertAdjacentHTML('afterbegin','<div id="chosen"></div>')
 const boxes=[...document.querySelectorAll('.pick input')]
 let checked=boxes.filter(b=>b.checked)
 const selected=()=>checked.map(b=>b.value)
 function search(){
   const terms=$('find').value.trim().toLowerCase().split(/\s+/)
   let count=0
   boxes.forEach((b,i)=>{
     const hit=matchesPerson(list[i],searchIndex[i],terms)
     b.parentElement.hidden=!hit
     if(hit)count++
   })
   $('found').textContent='匹配 '+count+' 人'
   $('noMatch').hidden=count!==0
   document.querySelector('.pick').scrollTop=0
 }
 function refresh(){
   checked=checked.filter(b=>b.checked)
   for(const b of boxes)if(b.checked&&!checked.includes(b))checked.push(b)
   $('chosen').innerHTML='<small>已选 '+checked.length+' 人</small>'+checked.map((b,i)=>'<button class="chip" data-remove="'+i+'" title="移除 '+esc(person(b.value))+'">'+esc(person(b.value))+' ×</button>').join('')
   $('chosen').querySelectorAll('button').forEach((btn,i)=>btn.onclick=()=>{checked[i].checked=false;refresh()})
 }
 $('find').oninput=search
 boxes.forEach(b=>b.onchange=refresh)
 refresh();search()
 if(staff){
   $('createInstead').onclick=()=>$('addStaff').click()
   $('resetStaff').onclick=()=>{
     boxes.forEach(b=>b.checked=ids.includes(b.value))
     $('find').value='';refresh();search()
   }
 }
 return selected
}
function formFields(k,choices,p={}){
 return '<div class="box"><label>姓名（必填）<input id="'+k+'Name" maxlength="80" value="'+esc(p.name)+'" placeholder="请输入姓名"></label>'+
 '<label>企业微信账号（选填）<input id="'+k+'Id" maxlength="64" value="'+esc(p.pending?'':p.uid)+'" placeholder="暂时没有账号可以留空"></label>'+
 (choices.length>1?'<label>职务<select id="'+k+'Role">'+options(choices,p.role)+'</select></label>':'')+
 '<small>未填写账号的人员仅用于本地登记，可在员工通讯录补全。已有账号请从通讯录选择。</small></div>'
}
function readFields(k,role){
 return {name:$(k+'Name').value.trim(),account:$(k+'Id').value.trim(),role:$(k+'Role')?.value||role}
}
function localForm(p={}){
 openPanel(p.uid?'编辑手动人员 · '+p.role:'新增人员',formFields('edit',p.uid?[p.role]:[...roles,'督导'],p)+bottom('保存人员'))
 $('save').onclick=()=>save({op:'person',uid:p.uid,person:readFields('edit',p.role)})
}
function storePanel(s,group=false,quick=false){
 const same=stores.filter(t=>t.area===s.area)
 const candidates=people.filter(p=>!D.off.includes(p.uid)).sort((a,b)=>Number(b.role.includes('督导'))-Number(a.role.includes('督导')))
 const targets=group?same:[s]
 const managerSelect='<div id="mgrChosen" class="mgrTags"></div><div id="mgrPicker"><input id="mgrSearch" type="search" autocomplete="off" aria-label="搜索督导" placeholder="输入姓名、账号、职务、部门或门店筛选督导"><div id="mgrCount" class="searchInfo"></div><div id="mgrResults"></div></div>'
 const staffHtml='<b>门店人员</b><div class="staffModes"><button id="existingStaff" aria-pressed="true">选择已有人员</button><button id="addStaff" aria-pressed="false">手动录入</button></div>'+
 '<div id="chosen"></div><div id="picks"></div>'+
 '<div id="newStaff" hidden>'+formFields('staff',[...roles,'督导'])+'<small>保存后新人员会加入通讯录，并与上方已选人员一起绑定本店。</small></div>'+
 '<div class="searchInfo"><button id="resetStaff" class="link">还原本次选择</button>'+(s.manual?'<label><input id="auto" type="checkbox"> 恢复部门自动匹配</label>':'')+'</div>'+
 '<div id="autoList" class="box" hidden>'+esc(s.auto.length?staffLabel({staff:s.auto}):'暂无自动匹配人员')+'</div>'
 const managerHtml='<div class="line"><b>督导 · 可多选</b><button id="addManager" class="link">＋ 手动录入督导</button></div>'+managerSelect+'<div id="newManager" hidden>'+formFields('mgr',['督导'])+'</div>'
 const groupHtml='<p class="hint">勾选后应用到本区域所有门店。半选表示仅关联部分门店，保持半选可保留原分配。点击下方店名可单独调整。</p>'+same.map(t=>'<div class="line"><button class="link" data-code="'+esc(t.code)+'">'+esc(t.code+' · '+t.name)+'</button><small>'+esc(names(t.managers)||'待绑定')+'</small></div>').join('')
 openPanel(group?s.area+' · '+same.length+' 家门店':s.code+' · '+s.name,
 (group?'':'<p class="hint">'+esc(s.area)+'</p>'+staffHtml)+managerHtml+(group?groupHtml:'')+bottom(group?'保存区域督导':'保存门店关系'))
 let selected=()=>s.staff
 if(!group){
   selected=picker(s.staff,true)
   function switchMode(manual){
     $('existingStaff').setAttribute('aria-pressed',String(!manual))
     $('addStaff').setAttribute('aria-pressed',String(manual))
     $('newStaff').hidden=!manual
     $('picks').hidden=manual
     if($('auto'))$('auto').checked=false
     $('autoList').hidden=true
     $('chosen').hidden=false
     $(manual?'staffName':'find').focus({preventScroll:true})
   }
   $('existingStaff').onclick=()=>switchMode(false)
   $('addStaff').onclick=()=>switchMode(true)
   if($('auto'))$('auto').onchange=()=>{
     if(!$('auto').checked)return switchMode(false)
     $('picks').hidden=$('newStaff').hidden=$('chosen').hidden=true
     $('existingStaff').setAttribute('aria-pressed','false')
     $('addStaff').setAttribute('aria-pressed','false')
     $('autoList').hidden=false
   }
   $('resetStaff').addEventListener('click',()=>switchMode(false))
   if(quick)$('find').focus({preventScroll:true})
 }
 const input=$('mgrSearch'),results=$('mgrResults')
 const counts=new Map()
 for(const t of targets)for(const uid of t.managers)counts.set(uid,(counts.get(uid)||0)+1)
 candidates.sort((a,b)=>Number(counts.has(b.uid))-Number(counts.has(a.uid)))
 const searchIndex=candidates.map(searchText)
 results.innerHTML=candidates.map(p=>'<label><input type="checkbox" value="'+esc(p.uid)+'"><span><b>'+esc(p.name)+'</b> · '+esc(p.role)+'<small>'+esc(account(p.uid)||'账号待补')+'</small></span></label>').join('')+'<div id="noManagers" hidden>没有匹配人员，请更换关键词或手动录入</div>'
 const checks=[...results.querySelectorAll('input')]
 const managerIds=()=>checks.filter(b=>b.checked).map(b=>b.value)
 const keptIds=()=>checks.filter(b=>b.indeterminate).map(b=>b.value)
 function refreshManagers(){
   const selected=managerIds(),partial=keptIds()
   $('mgrChosen').innerHTML='<small>'+(group?'全区已选 ':'已选 ')+selected.length+' 人</small>'+checks.map((b,i)=>{
     if(!b.checked&&!b.indeterminate)return ''
     const suffix=b.indeterminate?' · '+counts.get(b.value)+' 家':''
     return '<button class="chip '+(b.indeterminate?'warn':'')+'" data-remove="'+i+'" title="'+esc(account(b.value)||'账号待补')+'">'+esc(person(b.value)+suffix)+' ×</button>'
   }).join('')+(partial.length?'<small>橙色仅在部分门店生效，点 × 可从全区移除。</small>':'')
 }
 checks.forEach(b=>{
   const n=counts.get(b.value)||0
   b.checked=n===targets.length
   b.indeterminate=n>0&&!b.checked
   b.onchange=refreshManagers
 })
 $('mgrChosen').onclick=e=>{
   const b=checks[e.target.dataset.remove]
   if(b){b.checked=b.indeterminate=false;refreshManagers()}
 }
 input.oninput=()=>{
   const terms=input.value.trim().toLowerCase().split(/\s+/)
   let n=0
   checks.forEach((b,i)=>{
     const hit=matchesPerson(candidates[i],searchIndex[i],terms)
     b.parentElement.hidden=!hit
     if(hit)n++
   })
   $('mgrCount').textContent='匹配 '+n+' 人 · 可连续搜索并勾选'
   $('noManagers').hidden=!!n
   results.scrollTop=0
 }
 input.oninput();refreshManagers()
 $('addManager').onclick=()=>{
   const el=$('newManager');el.hidden=!el.hidden;$('mgrPicker').hidden=!el.hidden
   $('addManager').textContent=el.hidden?'＋ 手动录入督导':'取消录入'
   if(!el.hidden)$('mgrName').focus()
 }
 $('save').onclick=()=>{
   const managers=managerIds(),keep=keptIds()
   const newStaff=!group&&!$('newStaff').hidden?readFields('staff',roles[0]):null
   const newManager=!$('newManager').hidden?readFields('mgr','督导'):null
   if(newStaff&&!newStaff.name||newManager&&!newManager.name)return alert('请填写姓名或取消录入')
   if(group){
     const selectedNames=[...managers.map(person),...(newManager?[newManager.name]:[])]
     const message=selectedNames.length?'全区共同督导为 '+selectedNames.join('、'):'未选择全区共同督导'
     const extra=keep.length?'。保留原有部分门店分配的督导：'+names(keep):''
     if(!confirm('确认更新'+s.area+' '+same.length+' 家门店？'+message+extra+'。未选中的督导将解除绑定。'))return
   }
   const staff=selected()
   const auto=s.manual?!!$('auto')?.checked:staff.length===s.auto.length&&staff.every(u=>s.auto.includes(u))
   if(quick&&!newStaff&&!staff.length&&!newManager&&managers.length===s.managers.length&&managers.every(u=>s.managers.includes(u)))return alert('请选择已有人员或手动录入')
   save({op:'store',code:s.code,managers,keep,newStaff,newManager,staff,auto,batch:group})
 }
}
function personPanel(p){
 const off=D.off.includes(p.uid)
 openPanel(p.name,'<div class="box">'+esc(p.role)+'　·　'+esc(account(p.uid)||'账号待补')+'</div>'+(p.local?'<button id="editPerson">编辑姓名或账号</button>':'<h3>通讯录部门</h3>')+p.dept.split(/[;；]/).map(s=>'<p class="hint">'+esc(s)+'</p>').join('')+'<h3>关联门店 · '+p.items.length+'</h3>'+
 (p.items.map(s=>'<div class="line"><button class="link" data-code="'+esc(s.code)+'">'+esc(s.code+' · '+s.name)+'</button>'+chip(s.managers.includes(p.uid)?(s.staff.includes(p.uid)?'督导、门店人员':'督导'):p.role.includes('督导')?'门店人员':p.role)+'</div>').join('')||'<p class="hint">尚未关联门店，可从门店管理中设置。</p>')+bottom(off?'重新启用':'停用账号'))
 if(p.local)$('editPerson').onclick=()=>localForm(p)
 $('save').onclick=()=>{if(confirm(off?'重新启用并参与部门自动匹配？手动关系需重新设置。':'停用后会移除该账号的门店与领导绑定，是否继续？'))save({op:'status',uid:p.uid})}
}
function passwordPanel(){
 openPanel('修改后台密码',`<form id="passwordForm" method="post">
 <p class="hint">修改共享账号 admin 的密码。保存后所有设备都会退出登录，请妥善保存新密码。</p>
 <input type="hidden" name="username" autocomplete="username" value="admin">
 <label>原密码<input type="password" required name="old" autocomplete="current-password" style="width:100%;margin:6px 0 16px"></label>
 <label>新密码<input type="password" required name="new" minlength="12" autocomplete="new-password" placeholder="至少 12 个字符，最多 127 字节" style="width:100%;margin:6px 0 16px"></label>
 <label>确认新密码<input type="password" required name="confirm" autocomplete="new-password" style="width:100%;margin:6px 0"></label>
 <p role="alert" style="color:#a33"></p><button class="primary">保存并重新登录</button></form>`)
 const form=$('passwordForm'),err=form.querySelector('p[role]'),button=form.querySelector('button')
 $('drawer').addEventListener('close',()=>form.reset(),{once:true})
 form.onsubmit=async e=>{
  e.preventDefault()
  const data=Object.fromEntries(new FormData(form))
  if(data.new!==data.confirm){err.textContent='两次新密码不一致。';return}
  button.disabled=true;err.textContent=''
  try{
   const res=await fetch('/change-password',{method:'POST',headers:{'Content-Type':'application/json','X-Local':document.querySelector('meta[name=local]').content},body:JSON.stringify(data)})
   if(res.status===204){form.reset();alert('密码已修改，请使用新密码重新登录。');location.reload();return}
   err.textContent=(await res.json()).error
  }catch{err.textContent='无法确认结果，请检查网络并重新登录。'}
  button.disabled=false
 }
}
function admins(){
 const monitored=Object.keys(D.routes).length
 const rows=D.leaders.map(u=>'<div class="line"><div><b>'+esc(person(u))+'</b>　'+chip(D.people[u].role)+'<br><small>'+esc(account(u)||'账号待补')+'</small></div>'+(D.people[u].pending?'<button class="link" data-fill="'+esc(u)+'">补全账号</button>':chip('全部 '+monitored+' 家监控门店'))+'</div>').join('')
 $('settings').innerHTML='<article><div class="line" style="flex-wrap:wrap"><h2>价格预警管理员 · '+D.leaders.length+' 人</h2><div class="actions"><button id="newAdmin">＋ 手动新增</button><button class="primary" id="leaders">选择管理员</button></div></div>'+
 '<p class="hint">已填写账号的管理员接收全部监控门店的价格异常汇总。兼任督导或门店人员时，同一条异常只分配一次。</p>'+
 (rows||'<div class="box">尚未设置管理员，请从通讯录中选择接收人。</div>')+
 '<p class="hint">仅配置异常接收范围，不授予后台操作权限。</p></article>'+
 '<article><h2>接收人预览</h2><p class="hint">选择一家门店，查看发生价格异常时的接收名单。14、30 号门店已豁免。</p>'+
 '<select id="previewStore" aria-label="预览门店">'+stores.map(s=>'<option value="'+esc(s.code)+'">'+esc(s.code+' · '+s.name)+'</option>').join('')+'</select><div id="previewList"></div></article>'
 if($('adminExit')){
  $('settings').insertAdjacentHTML('afterbegin','<article class="line"><div><b>后台登录账号 · admin</b><br><small>修改密码后，所有设备需要重新登录。</small></div><button id="changePassword">修改密码</button></article>')
  $('changePassword').onclick=passwordPanel
 }
 const select=$('previewStore')
 select.onchange=()=>{
   const code=select.value,r=D.routes[code]
   const pending=distinct([...D.leaders,...assigned(D.stores[code])]).filter(u=>D.people[u].pending)
   $('previewList').innerHTML=!r?'<div class="box">该门店已豁免，无价格异常推送。</div>':
     ['管理员','督导','门店人员'].map(scope=>{
       const ids=r.filter(pair=>pair[1]===scope).map(pair=>pair[0])
       return '<div class="line"><b>'+scope+' · '+ids.length+' 人</b><span>'+esc(names(ids)||'—')+'</span></div>'
     }).join('')+(pending.length?'<p class="warn">账号待补，未列入接收名单：'+esc(names(pending))+'</p>':'')
 }
 select.onchange()
 $('settings').querySelectorAll('[data-fill]').forEach(b=>b.onclick=()=>localForm({...D.people[b.dataset.fill],uid:b.dataset.fill}))
 $('newAdmin').onclick=()=>{
   openPanel('手动新增管理员','<p class="hint">将同时加入员工通讯录和管理员名单，保留已有管理员。未填账号时暂不接收异常。</p>'+formFields('admin',['运营管理'])+bottom('新增管理员'))
   $('save').onclick=()=>{
     const newAdmin=readFields('admin','运营管理')
     if(!newAdmin.name)return alert('请填写姓名')
     if(confirm('确认将 '+newAdmin.name+' 加入全门店价格预警管理员名单？'))save({op:'leaders',ids:D.leaders,newAdmin})
   }
 }
 $('leaders').onclick=()=>{
   openPanel('设置价格预警管理员','<p class="hint">可多选，保存后每人将纳入全部监控门店的异常接收名单。未填写账号的人员请先在通讯录补全。</p><div id="picks"></div>'+bottom('保存管理员名单'))
   const selected=picker(D.leaders,false)
   $('save').onclick=()=>{
     const ids=selected()
     if(confirm(ids.length?'确认以下人员接收全部 '+monitored+' 家监控门店的价格异常？\\n'+ids.map(u=>person(u)+' · '+(account(u)||'账号待补')).join('\\n'):'确认清空管理员名单？'))save({op:'leaders',ids})
   }
 }
}
function settings(){
 $('settings').innerHTML='<article><h2>数据版本</h2><p class="hint">保留最近 30 个版本。恢复时会一并恢复人员、门店、绑定关系和领导名单。</p>'+
 D.history.map(([id,time,label],i)=>'<div class="line"><span>V'+id+'　'+esc(label)+'　<small>'+time+'</small></span>'+(i?'<button data-ver="'+id+'">恢复</button>':chip('当前版本'))+'</div>').join('')+'</article>'

 $('settings').querySelectorAll('[data-ver]').forEach(b=>b.onclick=()=>{if(confirm('确认恢复到版本 '+b.dataset.ver+'？当前数据将留在历史记录中。'))save({op:'restore',id:Number(b.dataset.ver)})})
}
$('addPerson').onclick=()=>localForm()
$('upload').onclick=()=>{
 openPanel('更新基础表格','<p class="hint">可单独更新一张表，也可同时选择两张。每张表使用首个工作表的完整名单，缺失的表内记录将移除，手动录入的人员保留。未选的表保持不变。</p><h3>门店表</h3><small>门店代码、最新门店名称、区域名称</small><input type="file" id="stores" accept=".xlsx"><h3>运营管理部通讯录</h3><small>账号、姓名、职务、部门。忽略性别、手机号。</small><input type="file" id="people" accept=".xlsx"><div id="summary"></div>'+bottom('预览变化'))
 let files=null
 for(let id of ['stores','people'])$(id).onchange=()=>{files=null;$('summary').innerHTML='';$('save').textContent='预览变化';$('save').disabled=false}
 $('save').onclick=async()=>{
   if(files){if(confirm('确认使用预览中的数据更新本地数据库？'))await save({op:'import',files});return}
   $('save').disabled=true
   try{
    let pending={}
    for(const k of ['stores','people']){
      let f=$(k).files[0];if(!f)continue
      if(f.size>8*1024*1024)throw Error('文件太大')
      pending[k]=await new Promise((res,rej)=>{let r=new FileReader();r.onload=()=>res(r.result.split(',')[1]);r.onerror=()=>rej(Error('读取失败'));r.readAsDataURL(f)})
    }
    let changes=await request({op:'preview',files:pending})
    files=pending
    $('summary').innerHTML='<h3>变化预览</h3>'+Object.entries(changes).map(([k,a])=>'<details open><summary>'+({stores:'门店',people:'员工',reset:'需要重新确认的关系'}[k])+' · '+a.length+'</summary>'+a.map(x=>'<div>'+esc(x)+'</div>').join('')+'</details>').join('')
    $('save').textContent='确认导入'
    $('save').disabled=!Object.values(changes).some(a=>a.length)
   }catch(e){alert(e.message);$('save').disabled=false}
 }
}
$('export').onclick=()=>{
 const str=csv.map(row=>row.map(v=>{let s=String(v??'');if(/^[=+@-]|^0\d/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}).join(',')).join('\r\n')
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob(['\uFEFF',str],{type:'text/csv;charset=utf-8'}))
 a.download=$('title').textContent+'-V'+D.rev+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
$('rows').onclick=e=>{let i=e.target.dataset.index;if(i===undefined)return
 const v=shown[+i]
 if(tab==='people')personPanel(v)
 else if(tab==='stores')storePanel(v,false,!!e.target.dataset.add)
 else storePanel(v.items[0],true)
}
$('content').onclick=e=>{let c=e.target.dataset.code;if(c)storePanel(stores.find(s=>s.code===c))}
$('close').onclick=()=>$('drawer').close()
$('prev').onclick=()=>{page--;render()}
$('next').onclick=()=>{page++;render()}
$('q').oninput=$('area').onchange=$('filter').onchange=()=>{page=1;render()}
document.querySelectorAll('[data-nav]').forEach(b=>b.onclick=()=>go(b.dataset.nav))
function currentTab(){return location.hash==='#audit'?'audit':location.hash==='#prices'?'prices':location.hash==='#admins'?'admins':'stores'}
tab=currentTab()
window.addEventListener('hashchange',()=>{if(D)go(currentTab())})
request({op:'read'}).then(d=>setup(d,true)).catch(e=>$('stamp').textContent=e.message)
