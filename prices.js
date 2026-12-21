'use strict'
const pricePage=(()=>{
 const labels={category:'商品类别',tier:'定位',code:'商品代码',name:'商品名称',unit:'销售单位',price:'零售价',rate:'允许涨幅'}
 let data,filtered,chosen=new Set(),busy=false
 const get=(op,params={})=>request({op:'price.'+op,version:data?.version,...params})
 const amount=v=>'¥'+esc(v)
 const root=$('prices')
 function render(reset=true){
   const before=reset?{}:Object.fromEntries(['pq','pcat','pstatus','prate'].map(k=>[k,$(k)?.value||'']))
   const a=data.items,n=a.length,done=a.filter(i=>i.reviewed).length
   const categories=distinct(a.map(i=>i.category)),rates=distinct(a.map(i=>i.rate)).sort((x,y)=>x-y)
   const opts=(values,current)=>values.map(v=>'<option '+(v===current?'selected':'')+'>'+esc(v)+'</option>').join('')
   root.innerHTML='<div class="title"><div><h1>商品价格监控</h1><small>总部定价　/　'+esc(data.title||data.source)+'　·　V'+data.version+'　'+esc(data.history[0]?.[1])+'</small></div>'+
   '<div class="actions"><button id="pHistory">价格版本</button><button id="pAdd">＋ 新增商品</button><button class="primary" id="pImport">批量导入</button></div></div>'+
   '<div class="pStats">'+[['全部商品',n,'共 '+categories.length+' 个类别',''],['待复核',n-done,'导入及修改后需复核','待复核'],['已复核',done,'复核进度 '+(n?Math.round(done/n*100):0)+'%','已复核'],['人工维护',a.filter(i=>i.edited).length,'本版新增或修改','人工维护']].map(([k,v,h,f])=>'<button data-status="'+f+'"><span>'+k+'</span><strong>'+v+'</strong><small>'+h+'</small></button>').join('')+'</div>'+
   '<section><div class="bar"><input type="search" id="pq" placeholder="搜索商品代码或名称" aria-label="搜索商品" value="'+esc(before.pq)+'">'+
   '<select id="pcat" aria-label="商品类别"><option value="">全部类别</option>'+opts(categories,before.pcat)+'</select>'+
   '<select id="prate" aria-label="允许涨幅"><option value="">全部涨幅</option>'+opts(rates.map(v=>v+"%"),before.prate)+'</select>'+
   '<select id="pstatus" aria-label="复核状态"><option value="">全部状态</option>'+opts(['待复核','已复核','人工维护'],before.pstatus)+'</select>'+
   '<button id="pReset" class="link">重置</button><small id="pCount"></small><button id="batch" disabled>批量复核</button><button id="pBatchDelete" disabled>批量删除</button></div>'+
   '<div class="scroll pScroll"><table><thead><tr><th><input type="checkbox" aria-label="选择全部筛选结果" id="allPrices"></th>'+['商品代码','商品名称','类别','定位','销售单位','零售价','允许涨幅','最高售价','复核状态','操作'].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody id="pRows"></tbody></table></div>'+
   '<div class="foot"><small>最高售价 = 零售价 ×（1 + 允许涨幅），按销售单位计算，保留计算精度。</small><span id="pSource"></span></div></section>'
   $('pSource').textContent=data.source
   $('pImport').onclick=upload
   $('pAdd').onclick=()=>edit()
   $('pHistory').onclick=versions
   $('pHistory').disabled=!data.version
   $('pReset').onclick=()=>render()
   root.querySelectorAll('[data-status]').forEach(b=>b.onclick=()=>{render();$('pstatus').value=b.dataset.status;list()})
   $('pq').oninput=$('pcat').onchange=$('prate').onchange=$('pstatus').onchange=list
   $('allPrices').onchange=()=>{
     const on=$('allPrices').checked
     for(const c of root.querySelectorAll('[data-check]'))c.checked=on
     chosen=new Set(on?filtered.map(i=>i.code):[])
     selection()
   }
   $('pBatchDelete').onclick=()=>{
     const rows=filtered.filter(i=>chosen.has(i.code))
     if(!rows.length||busy)return
     const left=data.items.length-rows.length
     openPanel('批量删除商品','<p class="hint">请核对以下 '+rows.length+' 个商品。'+
       (left?'删除后本期清单还剩 '+left+' 个商品。':'<b class="warn">本次将清空本期全部商品。</b>')+
       '可在「价格版本」恢复删除前的完整清单 V'+data.version+'。</p>'+
       rows.map(i=>'<div class="line"><div><b>'+esc(i.name)+'</b><br><small>'+esc(i.code)+' · '+amount(i.price)+' / '+esc(i.unit)+'</small></div>'+chip(i.reviewed?'已复核':'待复核',i.reviewed?'':'warn')+'</div>').join('')+
       '<div class="bottom priceActions"><button id="cancelDelete">取消</button><button id="confirmDelete">确认删除 '+rows.length+' 个商品</button></div>')
     $('cancelDelete').onclick=()=>$('drawer').close()
     $('confirmDelete').onclick=()=>commit('remove',{codes:rows.map(i=>i.code)})
   }
   $('batch').onclick=()=>{
     if(chosen.size&&confirm('确认已核对所选 '+chosen.size+' 个商品的价格、单位和涨幅？'))commit('review',{codes:[...chosen],review:true})
   }
   $('pRows').onchange=e=>{
     const code=e.target.dataset.check
     if(code===undefined)return
     if(e.target.checked)chosen.add(code);else chosen.delete(code)
     selection()
   }
   $('pRows').onclick=e=>{
     const b=e.target.closest('[data-index]')
     if(!b)return
     const item=filtered[b.dataset.index]
     if(b.dataset.review!==undefined){
       if(!item.reviewed||confirm('取消该商品的复核状态？'))commit('review',{codes:[item.code],review:!item.reviewed})
     }else edit(item)
   }
   list()
 }
 function selection(){
   const n=chosen.size
   $('allPrices').disabled=!filtered.length
   $('allPrices').checked=!!n&&n===filtered.length
   $('allPrices').indeterminate=!!n&&n<filtered.length
   $('pBatchDelete').disabled=!n
   $('pBatchDelete').textContent=n?'删除所选（'+n+'）':'批量删除'
   $('batch').disabled=!n
   $('batch').textContent=n?'复核所选（'+n+'）':'批量复核'
   $('pCount').textContent='共 '+filtered.length+' 个商品'
 }
 function list(){
   chosen.clear()
   const q=$('pq').value.trim().toLowerCase(),c=$('pcat').value,r=$('prate').value,f=$('pstatus').value
   filtered=data.items.filter(i=>(!c||i.category===c)&&(!r||i.rate+'%'===r)&&(!f||f===(i.reviewed?'已复核':'待复核')||(f==='人工维护'&&i.edited))&&[i.code,i.name].some(v=>v.toLowerCase().includes(q)))
   $('pRows').innerHTML=filtered.map((i,j)=>'<tr><td><input type="checkbox" aria-label="选择 '+esc(i.code)+'" data-check="'+esc(i.code)+'"></td><td>'+esc(i.code)+'</td><td><b>'+esc(i.name)+'</b>'+(i.edited?'<small>人工维护</small>':'')+'</td><td>'+esc(i.category)+'</td><td>'+esc(i.tier||'—')+'</td><td>'+esc(i.unit)+'</td><td>'+amount(i.price)+'</td><td>'+esc(i.rate)+'%</td><td class="good"><b>'+amount(i.cap)+'</b></td><td>'+chip(i.reviewed?'已复核':'待复核',i.reviewed?'':'warn')+'</td><td><button class="link" data-index="'+j+'">编辑</button>　<button class="link" data-review data-index="'+j+'">'+(i.reviewed?'撤销复核':'复核')+'</button></td></tr>').join('')||'<tr><td colspan="11" class="empty">'+(data.items.length?'没有匹配项，请调整筛选条件':'请导入周度定价表或新增商品')+'</td></tr>'
   selection()
 }
 async function commit(op,params){
   if(busy)return
   busy=true
   try{
     const scroll=document.querySelector('.pScroll')
     const x=scroll?.scrollLeft||0,y=scroll?.scrollTop||0
     data=await get(op,params)
     $('drawer').close()
     const reset=op==='import'||op==='restore'||op==='edit'&&params.original===null
     render(reset)
     if(!reset)document.querySelector('.pScroll').scrollTo(x,y)
     toast(data.history[0][2]+' · 已保存至 V'+data.version)
   }catch(e){alert(e.message)}finally{busy=false}
 }
 function edit(item){
   const fields=Object.entries(labels).map(([k,label])=>'<label>'+label+(k==='rate'?'（%）':k==='tier'?'（选填）':'')+'<input autocomplete="off" id="price-'+k+'" value="'+esc(item?.[k])+'" '+(['price','rate'].includes(k)?'inputmode="decimal"':'')+'></label>').join('')
   openPanel(item?'编辑商品 · '+item.code:'新增商品','<div class="priceFields">'+fields+'</div><div class="box" id="limit"></div>'+
   '<p class="hint">涨幅填写 10 表示允许涨价 10%。普通保存后状态为待复核。</p>'+
   '<div class="bottom priceActions">'+(item?'<button id="pDelete" class="link warn">移除商品</button>':'')+'<button id="pSave">保存待复核</button><button class="primary" id="pApprove">保存并复核</button></div>')
   const raw=()=>Object.fromEntries(Object.keys(labels).map(k=>[k,$('price-'+k).value.trim()]))
   function preview(){
     const i=raw(),rate=i.rate.replace(/[％%]$/,'')
     let value='请填写零售价、销售单位和允许涨幅'
     if(i.unit&&+i.price>0&&rate&&+rate>=0&&+rate<=100&&Number.isFinite(+i.price)){
       value='最高售价　¥'+Number((+i.price*(1+rate/100)).toFixed(10)).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:10,useGrouping:false})+' / '+i.unit
     }
     $('limit').textContent=value
   }
   document.querySelector('.priceFields').oninput=preview;preview()
   function submit(review){
     const next=raw()
     if(item&&item.code!==next.code&&!confirm('将商品代码从 '+item.code+' 改为 '+next.code+'，确认该商品的乐檬代码已核实？'))return
     commit('edit',{original:item?.code??null,item:next,review})
   }
   $('pSave').onclick=()=>submit(false)
   $('pApprove').onclick=()=>submit(true)
   if(item)$('pDelete').onclick=()=>{if(confirm('确认从本期定价中移除 '+item.code+' '+item.name+'？'))commit('remove',{code:item.code})}
 }
 function versions(){
   openPanel('价格版本','<p class="hint">保留最近 100 次定价操作。恢复时替换当前清单和复核状态，组织架构不受影响。</p>'+
   data.history.map(([id,time,label,source,title],i)=>'<div class="line"><div><b>V'+id+'　'+esc(label)+'</b><br><small>'+time+'<br>'+esc(title||source)+'</small></div>'+(i?'<button data-restore="'+id+'">恢复</button>':chip('当前版本'))+'</div>').join(''))
   $('content').querySelectorAll('[data-restore]').forEach(b=>b.onclick=()=>{if(confirm('确认恢复为 V'+b.dataset.restore+' 的完整定价？'))commit('restore',{id:+b.dataset.restore})})
 }
 function upload(){
   openPanel('批量导入周度定价','<div class="box">整表覆盖 · 新表未包含的商品将从当前清单移除。确认后所有商品重新进入待复核状态，含之前手动改过的商品。</div>'+
   '<p class="hint">请选择 .xlsx 文件，读取首个工作表。表头包含商品类别、定位、商品代码、商品名称、销售单位、零售价和价格波动。支持合并类别，商品代码建议使用文本。</p>'+
   '<input type="file" accept=".xlsx" id="priceFile"><p class="hint">价格波动 0.1、10% 或 10 都表示 10%。公式只读取工作簿已保存的计算结果，请先核对代码。</p>'+
   '<div id="priceDiff" aria-live="polite"></div><div class="bottom"><button class="primary" disabled id="pConfirm">确认覆盖</button></div>')
   const input=$('priceFile'),out=$('priceDiff'),ok=$('pConfirm')
   let payload,seq=0
   input.onchange=async()=>{
     const file=input.files[0],id=++seq
     ok.disabled=true;payload=null;out.textContent=''
     if(!file)return
     try{
       if(file.size>8*1024*1024)throw Error('文件请控制在 8 MB 内')
       out.textContent='正在检查商品代码和定价…'
       const text=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('读取文件失败'));reader.readAsDataURL(file)})
       const pending={filename:file.name,data:text}
       const result=await get('preview',pending)
       if(seq!==id)return
       const old=new Map(data.items.map(i=>[i.code,i]))
       const groups={'新增':[],'变更':[],'移除':[],'不变':[]}
       const info=i=>'<b>'+esc(i.code+' · '+i.name)+'</b><br><small>'+esc(i.category+' '+i.tier+'　¥'+i.price+'/'+i.unit+'　↑ '+i.rate+'%　最高 ¥'+i.cap)+'</small>'
       for(const i of result.items){
         const prev=old.get(i.code)
         if(!prev){groups['新增'].push(info(i));continue}
         old.delete(i.code)
         const fields=Object.keys(labels).filter(k=>i[k]!==prev[k])
         if(!fields.length)groups['不变'].push(info(i))
         else groups['变更'].push(info(i)+fields.map(k=>'<br><small class="warn">'+labels[k]+'　'+esc(prev[k])+' → '+esc(i[k])+(k==='rate'?'（%）':'')+'</small>').join(''))
       }
       groups['移除']=[...old.values()].map(info)
       out.innerHTML='<h3>'+esc(result.title||file.name)+'</h3><p>当前 '+data.items.length+' 个商品 → 导入后 '+result.items.length+' 个商品</p>'+
         Object.entries(groups).map(([name,items])=>'<details '+(['变更','移除'].includes(name)&&items.length?'open':'')+'><summary>'+name+' '+items.length+' 个</summary>'+items.map(i=>'<div class="priceChange">'+i+'</div>').join('')+'</details>').join('')
       ok.disabled=false;payload=pending
     }catch(e){if(seq===id){out.innerHTML='<p class="warn">未覆盖原数据</p><div style="white-space:pre-wrap">'+esc(e.message)+'</div>'}}
   }
   ok.onclick=()=>{if(payload&&confirm('确认用 '+payload.filename+' 整表覆盖当前定价？此前的修改和复核状态可在价格版本中恢复。'))commit('import',payload)}
 }
 return async function(){
   root.innerHTML='<p class="hint">读取商品定价…</p>'
   try{data=await get('read');render()}catch(e){root.textContent=e.message}
 }
})()
