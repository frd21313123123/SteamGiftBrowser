const $=id=>document.getElementById(id)
const call=window.desk.invoke
let state,timer,oldTabs='',filled=false
const names={system:'Система',direct:'Напрямую',http:'HTTP',https:'HTTPS',socks5:'SOCKS5'}
function error(e) {
  $('notice').textContent=String(e?.message||e).replace(/^Error invoking remote method '[^']+': Error: /,'')
  $('notice').hidden=false
  clearTimeout(timer)
  timer=setTimeout(()=>$('notice').hidden=true,4200)
}
function button(id,fn){
  $(id).addEventListener('click',()=>Promise.resolve().then(fn).catch(error))
}
const side=value=>call('side',{value})
const visit=url=>call('visit',{id:state.active.id,url})
function describeNet(){
  const m=$('netMode').value
  $('netServer').hidden=['direct','system'].includes(m)
  $('netAuth').hidden=m==='socks5'
  $('socksInfo').hidden=m!=='socks5'
}
function netStatus(text,bad=false){
  $('netMessage').hidden=false
  $('netMessage').textContent=text
  $('netMessage').classList.toggle('bad',bad)
}
function draw(s){
  if(!s?.active)return
  const t=s.active,network=s.net
  const changed=state?.active?.id!==t.id
  state=s
  const signature=JSON.stringify([s.tabs.map(tab=>[tab.id,tab.title,tab.status]),t.id])
  if(oldTabs!==signature){
    oldTabs=signature
    const list=$('tabList')
    list.replaceChildren()
    for(const tab of s.tabs){
      const el=document.createElement('div')
      el.className='tab'+(tab.id===t.id?' selected':'')
      const title=document.createElement('button')
      title.className='title'
      title.textContent=(tab.status==='loading'?'· ':'')+tab.title
      title.title=tab.title
      title.setAttribute('role','tab')
      title.setAttribute('aria-selected',tab.id===t.id?'true':'false')
      title.onclick=()=>call('tab',{id:tab.id}).catch(error)
      const close=document.createElement('button')
      close.className='x'
      close.title='Закрыть вкладку'
      close.textContent='×'
      close.onclick=()=>call('close',{id:tab.id}).catch(error)
      el.append(title,close)
      el.onauxclick=e=>{if(e.button===1)close.click()}
      list.append(el)
    }
    list.querySelector('.selected')?.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  if(changed||document.activeElement!==$('url'))$('url').value=t.url
  $('protocol').textContent=t.url.startsWith('https://')?'HTTPS':t.url.startsWith('http://')?'HTTP':''
  $('protocol').dataset.plain=String(t.url.startsWith('http://'))
  $('back').disabled=!t.back
  $('forward').disabled=!t.forward
  $('reload').textContent=t.status==='loading'?'×':'↻'
  $('gifts').hidden=s.side!=='gifts'
  $('network').hidden=s.side!=='net'
  document.body.classList.toggle('full',!s.side)
  document.body.classList.toggle('offline',!s.ready)
  $('giftButton').classList.toggle('on',s.side==='gifts')
  $('networkButton').classList.toggle('on',s.side==='net')
  $('networkTag').textContent=s.ready?names[network.mode]:'Настроить'
  $('route').textContent=s.ready?'Подключение · '+names[network.mode]:'Настрой подключение'
  if(!filled){
    filled=true
    $('netMode').value=network.mode
    $('netHost').value=network.host||''
    $('netPort').value=network.port||''
    describeNet()
  }
  $('problem').hidden=!t.broken
  document.querySelector('.cover').hidden=!!t.broken
  $('reason').textContent=t.broken
}
$('netMode').addEventListener('change',describeNet)
$('tabList').addEventListener('wheel',e=>{$('tabList').scrollLeft+=e.deltaY})
$('url').onfocus=()=>$('url').select()
$('url').onkeydown=async e=>{
  if(e.key==='Escape'){$('url').value=state.active.url;$('url').blur()}
  if(e.key==='Enter'){
    const dest=$('url').value
    $('url').blur()
    try{await visit(dest)}catch(e){error(e)}
  }
}
for(const btn of document.querySelectorAll('[data-url]'))btn.onclick=()=>visit(btn.dataset.url).catch(error)
for(const name of ['back','forward','reload','homeButton','retry'])
  button(name,()=>call('nav',{cmd:name==='homeButton'?'home':name==='retry'?'reload':name}))
button('plus',()=>call('new',{}))
button('giftButton',()=>side(state.side==='gifts'?'':'gifts'))
button('networkButton',()=>side(state.side==='net'?'':'net'))
for(const id of ['quickNet','settings'])button(id,()=>side('net'))
button('netClose',()=>side('gifts'))
button('applyNet',async()=>{
  const mode=$('netMode').value
  const auth=['http','https'].includes(mode)
  $('applyNet').disabled=true
  try{
    const ok=await call('network',{mode,host:$('netHost').value,port:$('netPort').value.trim(),
      user:auth?$('netUser').value:'',password:auth?$('netPass').value:''})
    netStatus(ok?'Настройки применены. Проверь подключение.':'Изменения отменены.')
  }catch(e){netStatus(e.message.split('Error: ').at(-1),true)}
  finally{$('netPass').value='';$('applyNet').disabled=false}
})
button('testNet',async()=>{
  $('testNet').disabled=true
  netStatus('Проверяю соединение с магазином…')
  try{
    const result=await call('test')
    netStatus(result.route+' · ответ Steam HTTP '+result.status,result.status>=400||!result.status)
  }catch{netStatus('Не удалось получить ответ от Steam. Проверь подключение, адрес и авторизацию.',true)}
  finally{$('testNet').disabled=false}
})
for(const el of document.querySelectorAll('a[href]'))el.onclick=e=>{e.preventDefault();call('new',{url:el.href}).catch(error)}
window.desk.listen(draw)
window.desk.shortcut(k=>{
  if(k==='address'){$('url').focus();$('url').select()}
  if(k?.error)error(k.error)
})
draw(await call('snapshot'))
