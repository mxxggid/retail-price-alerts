'use strict'
if(document.getElementById('adminExit'))document.getElementById('adminExit').onclick=async()=>{
 const res=await fetch('/logout',{method:'POST'})
 if(res.ok)location.reload()
}
let runningAudit=false
async function auditPage(id,day){
 const root=$('audit')
 if(runningAudit){root.textContent='正在分批读取乐檬销售数据…';return}
 runningAudit=!!day
 root.innerHTML='<article>正在'+(day?'分批查询乐檬门店及商品销售均价，请稍候':'读取历史结果')+'…</article>'
 let d
 try{d=await request({op:day?'audit.run':'audit.read',id,day})}
 catch(e){root.innerHTML='<article>'+esc(e.message)+' <button id="retryAudit">返回排查记录</button></article>';$('retryAudit').onclick=()=>auditPage();return}
 finally{runningAudit=false}
 const rows=d.rows,over=rows.filter(x=>x[0]==='超限')
 const count=(a,i)=>new Set(a.map(x=>x[i])).size
 const states=['超限','正常','无记录','单位待核实','销量待核实']
 const groups=states.map(k=>rows.filter(x=>x[0]===k).length)
 const head=['结果','门店代码','门店','商品代码','商品','公司指导售价','限价','销售均价','涨幅','超限金额','乐檬销售均价','区域','当前督导','当前门店人员','当前管理员']
 const contacts=c=>['督导','门店人员','管理员'].map(scope=>names((D.routes[c]||[]).filter(x=>x[1]===scope).map(x=>x[0])))
 function line(x){
   const [state,c,n,a,k,p,u,base,rate,cap,unit,raw,v]=x
   return [state,c,n,k,p,base+'/'+u,cap+'/'+u,v===null?(state==='单位待核实'?unit+' → '+u:'—'):v+'/'+u,v===null?'—':((v/base-1)*100).toFixed(2)+'%',state==='超限'?Number((v-cap).toFixed(9)):'—',unit?raw+'/'+unit:'—',a,...contacts(c)]
 }
 root.innerHTML='<div class="title"><div><h1>自动价格排查</h1><small>当前定价 · '+esc(d.title)+'　|　排除 14、30 号店 · 按日销售均价核对</small></div><div class="actions"><input type="date" id="day" value="'+esc(day||d.yesterday)+'"><button class="primary" id="runAudit">一键排查</button><button id="pushOpen">手动推送</button></div></div>'+
 '<div class="bar"><b>排查记录</b><select id="runs">'+d.history.map(([i,date,v,t])=>'<option value="'+i+'" '+(i==id?'selected':'')+'>'+date+' · 定价 V'+v+' · 执行于 '+t+'</option>').join('')+'</select><small>'+count(rows,1)+' 家门店 × '+count(rows,4)+' 个商品　共 '+rows.length+' 条</small></div>'+
 '<div class="pStats">'+[['超限记录',over.length,count(over,1)+' 家门店','超限'],['待核实',groups[3]+groups[4],'单位 '+groups[3]+' · 销量 '+groups[4],'待核实'],['正常',groups[1],'未超过最高售价','正常'],['无记录',groups[2],'未判定价格','无记录']].map(([l,v,h,f])=>'<button data-result="'+f+'"><span>'+l+'</span><strong>'+v+'</strong><small>'+h+'</small></button>').join('')+'</div>'+
 '<section><div class="bar"><select id="result">'+options([...states,'待核实','全部'],'超限')+'</select><input id="aq" type="search" style="width:145px" placeholder="综合搜索">'+['区域','门店','商品'].map((v,i)=>'<input type="search" autocomplete="off" aria-label="'+v+'" style="width:'+[155,220,200][i]+'px" placeholder="全部'+v+' · 输入搜索" id="'+['aArea','aStore','sku'][i]+'" list="alist'+i+'"><datalist id="alist'+i+'"></datalist>').join('')+'<button id="clearAudit">重置</button><small id="total"></small><button id="download">导出筛选结果</button></div><div class="scroll pScroll"><table><thead><tr>'+[0,2,4,5,7,8,9].map(i=>i===8?'<th aria-sort="none"><button id="sortRise" class="link" title="点击按涨幅降序排列">涨幅 ↕</button></th>':'<th>'+head[i]+'</th>').join('')+'<th>操作</th></tr></thead><tbody id="arows"></tbody></table></div><div class="foot">仅超限记录纳入推送 · '+over.length+' 条，按账号去重后预计覆盖 '+d.recipients+' 人 · 仅手动推送</div></section>'
 $('runAudit').onclick=()=>{const v=$('day').value;if(v&&confirm('确认使用当前已复核定价排查 '+v+'？请核对周度定价适用日期。'))auditPage(null,v)}
 $('pushOpen').disabled=!over.length
 $('pushOpen').onclick=()=>manualPush(+$('runs').value,over)
 $('runs').onchange=()=>auditPage(+$('runs').value)
 let filtered=[],direction=0
 $('sortRise').onclick=()=>{
   direction=direction===-1?1:-1
   const b=$('sortRise')
   b.textContent=direction===1?'涨幅 ↑':'涨幅 ↓'
   b.title=direction===1?'点击按涨幅降序排列':'点击按涨幅升序排列'
   b.parentElement.setAttribute('aria-sort',direction===1?'ascending':'descending')
   show()
 }
 const entries=[...new Map(rows.map(x=>[x[1],x])).values()]
 const products=[...new Map(rows.map(x=>[x[4],x])).values()]
 const label=(x,i)=>x[i]+' '+x[i+1]
 function suggestions(i,values){
   $('alist'+i).replaceChildren(...values.map(v=>new Option(v,v)))
 }
 suggestions(0,[...new Set(entries.map(x=>x[3]))])
 suggestions(2,products.map(x=>label(x,4)))
 function match(x,i,value){
   const q=value.trim().toLowerCase()
   return !q||(/^\d+$/.test(q)?x[i]===q:label(x,i).toLowerCase().includes(q))
 }
 function show(){
   const f=$('result').value,q=$('aq').value.trim().toLowerCase(),sku=$('sku').value
   const area=$('aArea').value.trim(),store=$('aStore').value
   const inArea=x=>String(x[3]).includes(area)
   suggestions(1,entries.filter(inArea).map(x=>label(x,1)))
   filtered=rows.filter(x=>(f==='全部'||x[0].endsWith(f))&&inArea(x)&&match(x,1,store)&&match(x,4,sku)&&x.slice(1,6).join(' ').toLowerCase().includes(q)).sort((a,b)=>a[0]==='超限'?(b[0]==='超限'?(b[12]-b[9])-(a[12]-a[9]):-1):b[0]==='超限'?1:0)
   if(direction)filtered.sort((a,b)=>{
     if(a[12]==null||b[12]==null)return Number(a[12]==null)-Number(b[12]==null)
     return direction*(a[12]/a[7]-b[12]/b[7])
   })
   $('total').textContent=filtered.length+' 条 · '+count(filtered,1)+' 家门店'
   $('arows').innerHTML=filtered.map((x,i)=>{
    const r=line(x)
    return '<tr><td>'+chip(r[0],r[0]==='超限'?'warn':r[0]==='正常'?'':'gray')+'</td><td>'+esc(r[2])+'<small>'+esc(r[1])+'</small></td><td>'+esc(r[4])+'<small>'+esc(r[3])+'</small></td>'+[r[5],...r.slice(7,10)].map(v=>'<td>'+esc(v)+'</td>').join('')+'<td>'+btn('详情',i)+'</td></tr>'
   }).join('')||'<tr><td colspan="8" class="empty">暂无符合条件的记录</td></tr>'
   $('arows').closest('.scroll').scrollTop=0
 }
 $('arows').onclick=e=>{const x=filtered[e.target.dataset.index];if(x)openPanel('排查明细 · '+x[0],line(x).map((v,i)=>'<div class="line"><small>'+head[i]+'</small><b>'+esc(v||'—')+'</b></div>').join('')+'<p class="hint">允许涨幅 '+esc(x[8])+'% · ' + (x[4]==='264041' && x[10]==='桶' && x[6]==='提' && x[12]!==null?'蓝莓 264041 按 1 桶＝1 提计算。':x[10]==='公斤'&&x[6]==='斤'?'元/公斤换算为元/斤时除以 2。':'') + (x[0]==='超限'?'已纳入推送范围，按账号去重。':'仅供查询，不推送。')+'</p>')}
 $('result').onchange=$('aq').oninput=$('sku').oninput=$('aStore').oninput=show
 $('aArea').oninput=()=>{$('aStore').value='';show()}
 $('clearAudit').onclick=()=>{for(const id of ['aq','sku','aArea','aStore'])$(id).value='';$('result').value='超限';show()}
 root.querySelectorAll('[data-result]').forEach(b=>b.onclick=()=>{$('result').value=b.dataset.result;show()})
 $('download').onclick=()=>{
   const run=d.history.find(r=>r[0]==$('runs').value)
   if(!run)return
   const text=[['营业日','定价版本',...head],...filtered.map(x=>[run[1],run[2],...line(x)])].map(r=>r.map(v=>{let s=String(v);if(/^[=+@-]|^0\d/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}).join(',')).join('\r\n')
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF',text],{type:'text/csv;charset=utf-8'}));a.download='价格排查-'+run[1]+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
 }
 show()
}







function manualPush(id,rows){
 const dlg=document.createElement('dialog')
 dlg.style.cssText='width:min(650px,94vw);border:none;border-radius:16px;padding:24px;color:#173733;max-height:90vh;overflow:auto'
 dlg.innerHTML=`<button style="float:right" id="pcancel">关闭</button><h2>手动推送</h2>
 <p>仅列出本次排查有超限记录的门店。可勾选整个区域，再调整单店。</p>
 <div id="pchoose"><input type="search" id="pquery" placeholder="搜索区域、门店名称或代码" style="width:100%">
 <div id="plist" style="max-height:36vh;overflow:auto;margin:12px 0"></div>
 <div class="actions"><b id="psummary"></b><button id="pclear">清空</button><button class="primary" id="previewPush">预览收件人</button></div></div>
 <div id="presult"></div><p id="perror" style="color:#ab481d"></p>`
 document.body.append(dlg);dlg.showModal()
 dlg.onclose=()=>dlg.remove()
 $('pcancel').onclick=()=>dlg.close()
 const groups=new Map(),selected=new Set()
 for(const [,c,n,a] of rows){
   if(!groups.has(a))groups.set(a,new Map())
   groups.get(a).set(c,n)
 }
 function draw(){
  const q=$('pquery').value.trim().toLowerCase()
  $('plist').replaceChildren()
  for(const [area,stores] of groups){
   const list=[...stores].filter(([c,n])=>[area,c,n].join(' ').toLowerCase().includes(q))
   if(!list.length)continue
   function check(label,codes,areaRow){
    const l=document.createElement('label')
    l.style.cssText='display:flex;align-items:center;gap:9px;padding:8px;cursor:pointer;'+(areaRow?'background:#edf6f4;font-weight:bold':'padding-left:30px')
    const box=document.createElement('input');box.type='checkbox'
    box.checked=codes.every(c=>selected.has(c))
    box.indeterminate=!box.checked&&codes.some(c=>selected.has(c))
    box.onchange=()=>{for(const c of codes)box.checked?selected.add(c):selected.delete(c);draw()}
    l.append(box,label);$('plist').append(l)
   }
   check(area+' · '+list.length+' 家'+(list.length<stores.size?'（仅勾选搜索结果）':''),list.map(x=>x[0]),true)
   for(const [c,n] of list)check(c+'　'+n,[c],false)
  }
  $('psummary').textContent='已选 '+selected.size+' 家 · '+rows.filter(x=>selected.has(x[1])).length+' 条超限'
  $('previewPush').disabled=!selected.size
 }
 $('pquery').oninput=draw;$('pclear').onclick=()=>{selected.clear();draw()};draw()
 $('previewPush').onclick=async()=>{
  const codes=[...selected],payload={id,codes}
  $('perror').textContent='';$('pchoose').hidden=true
  try{
   const r=await request({op:'push.preview',...payload})
   if(!dlg.open)return
   const n=r.people.filter(p=>p.active).length
   $('presult').innerHTML='<h3>'+esc(r.day)+' · '+codes.length+' 家门店 · '+r.count+' 条超限</h3><p>可推送 '+n+' 人，跳过未激活 '+(r.people.length-n)+' 人。每人仅收到所选门店中有权限的明细。</p><div style="max-height:38vh;overflow:auto">'+r.people.sort((a,b)=>b.active-a.active).map(p=>'<p><b>'+esc(p.name)+'</b>　'+esc(p.roles.join('、'))+' · '+p.count+' 条 · '+(p.active?'可发送':'未激活，跳过')+'<br><small>门店代码 '+esc(p.codes.join('、'))+'</small></p>').join('')+'</div><p>同一批次重复提交不会重复发送。</p><button id="pback">返回调整</button> <button class="primary" id="pgo">确认推送给 '+n+' 人</button>'
   $('pback').onclick=()=>{$('presult').replaceChildren();$('pchoose').hidden=false;$('perror').textContent=''}
   $('pgo').disabled=!n
   $('pgo').onclick=async()=>{
    if(!confirm('确认通过企业微信向 '+n+' 人发送 '+r.day+' 的所选门店超限摘要和明细链接？'))return
    $('pgo').disabled=$('pback').disabled=true
    try{
     const {batch}=await request({op:'push.send',...payload,batch:r.batch})
     while(dlg.open){
      const {states}=await request({op:'push.status',batch})
      if(!dlg.open)return
      $('presult').textContent='本批推送状态　'+states.map(([s,k])=>s+' '+k+' 人').join(' · ')
      if(!states.some(([s])=>['排队中','等待回执'].includes(s)))break
      await new Promise(resolve=>setTimeout(resolve,2000))
     }
    }catch(e){if(dlg.open)$('perror').textContent=e.message}
   }
  }catch(e){if(dlg.open){$('pchoose').hidden=false;$('perror').textContent=e.message}}
 }
}
