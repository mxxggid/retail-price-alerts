const adminForm=document.getElementById('adminLogin')
adminForm.onsubmit=async e=>{
 e.preventDefault()
 const button=adminForm.querySelector('button')
 button.disabled=true
 try{
  const fields=new FormData(adminForm)
  const data=new TextEncoder().encode(fields.get('username')+':'+fields.get('password'))
  const res=await fetch('/login',{method:'POST',headers:{Authorization:'Basic '+btoa(String.fromCharCode(...data))}})
  if(res.status===204){location.reload();return}
  document.getElementById('loginError').textContent=res.status===401?'后台账号或密码错误':'暂时无法登录，请稍后再试。'
 }catch{document.getElementById('loginError').textContent='连接失败，请重试。'}
 button.disabled=false
}
