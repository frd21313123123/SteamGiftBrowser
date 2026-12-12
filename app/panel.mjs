import {titles,store,parseOrder,isStorePage,warning,closeOrder,margin} from './core.mjs'
import {checkReview} from './review.mjs'
import {steamStep} from './steam.mjs'
import {desktop} from './adapter.mjs'
const chrome=desktop(window.desk,localStorage)
const $=id=>document.getElementById(id)
const show=(id,on)=>{$(id).hidden=!on}
const value=id=>$(id).value.trim()
const say=(message='',type='info')=>{
  $('status').textContent=message
  $('status').dataset.type=type
  show('status',!!message)
}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const stateDefault=()=>({version:0,job:null,history:[]})
let state=stateDefault(), busy=false, inLog=false, available=[], offerTab=null
const model=()=>state.job
const saved=async()=> (await chrome.storage.local.get('gifts')).gifts || stateDefault()
async function save(job,history=state.history) {
  const next={version:state.version+1,job,history}
  await chrome.storage.local.set({gifts:next})
  state=next
  render()
}
function clearOffers() {
  available=[]
  offerTab=null
  $('offers').replaceChildren()
  show('quoteWrap',false)
}
function changeQuote(){
  const quote=available[$('offers').selectedIndex]
  show('quoteWrap',!!quote)
  if(quote) {
    $('fee').textContent=quote.price
    $('package').textContent='SubID '+quote.sub
    $('offers').title=quote.title
    $('prepare').textContent='Подготовить за '+quote.price
  }
}
function preset() {
  const row=titles[Number(value('game'))]
  show('custom',!row)
  const text=row?warning({app:row[0],sub:row[1]}):''
  $('preWarn').textContent=text
  show('preWarn',!!text)
  if(row){$('app').value=row[0];$('sub').value=row[1]}
  else {$('app').value='';$('sub').value=''}
}
function render(){
  const j=model()
  show('log',inLog)
  show('flow',!inLog)
  $('journal').textContent=inLog?'К заказу':'Журнал'
  show('active',!!j)
  show('fresh',!j)
  if(inLog){
    const records=$('records')
    records.replaceChildren()
    show('erase',state.history.length>0)
    if(!state.history.length) records.textContent='Отправок пока нет.'
    for(const entry of state.history){
      const section=document.createElement('section')
      const head=document.createElement('b')
      head.textContent='#'+entry.key+' · '+entry.name
      const info=document.createElement('p')
      info.textContent=new Date(entry.at).toLocaleString('ru-RU')+' · AppID '+entry.app
      section.append(head,info)
      records.append(section)
    }
  }
  if(!j)return
  $('order').textContent='ЗАКАЗ  #'+j.key
  $('name').textContent=j.quote?.title||j.name
  $('identity').textContent=['AppID '+j.app,(j.quote?.sub||j.sub)?'SubID '+(j.quote?.sub||j.sub):'',j.quote?.price||''].filter(Boolean).join('   ·   ')
  $('nickname').textContent=j.nick
  $('steamid').textContent=j.who.label
  const warn=warning({...j,sub:j.quote?.sub||j.sub})
  show('caution',!!warn)
  $('caution').textContent=warn
  const steps=['store','cart','friend','review']
  const step=steps.indexOf(j.stage)
  Array.from($('progress').children).forEach((el,i)=>el.className=i===step?'now':i<step?'past':'')
  ;['stepStore','stepCart','stepFriend','stepReview'].forEach((id,i)=>show(id,i===step))
  show('manual',step<2)
  if(step!==0) clearOffers()
  show('dispatch',step===3 && !!j.quote && !j.attemptAt)
  show('attempt',step===3 && !!j.attemptAt)
  show('backFriend',!j.attemptAt)
  if(j.attemptAt || step!==3 || inLog)forgetPermit()
  if(step!==3) $('success').checked=false
  $('done').disabled=!$('success').checked
}
function resetInputs() {
  forgetPermit()
  for(const id of ['key','who','nick','payout','cost']) $(id).value=''
  $('success').checked=false
  clearOffers()
  calc()
}
function calc(){
  const profit=margin(value('payout'),value('cost'))
  $('result').textContent=profit===null?'Введи обе суммы':profit.toLocaleString('ru-RU',{style:'currency',currency:'RUB',signDisplay:'exceptZero'})
  $('result').classList.toggle('negative',profit!==null && profit<0)
}
function action(id,fn,request){
  $(id).addEventListener('click',async event=>{
    if(busy || !event.isTrusted || $(id).disabled)return
    busy=true
    document.body.classList.add('busy')
    document.body.setAttribute('aria-busy','true')
    say()
    try {
      if(request && !await request())throw Error('Доступ к странице оплаты не выдан. Можно завершить покупку в Steam.')
      await navigator.locks.request('gift-panel',{ifAvailable:true},async lock=>{
        if(!lock)throw Error('Другая панель обрабатывает команду. Дождись её завершения.')
        const latest=await saved()
        if(latest.version!==state.version){
          state=latest
          resetInputs()
          render()
          throw Error('Заказ изменён в другом окне. Проверь данные и повтори команду.')
        }
        await fn()
      })
    }catch(error){ if(request) await revoke().catch(()=>{});say(error.message||'Не удалось выполнить команду. Проверь Steam.', 'error') }
    finally{
      busy=false
      document.body.classList.remove('busy')
      document.body.setAttribute('aria-busy','false')
      const latest=await saved().catch(()=>null)
      if(latest && latest.version!==state.version){state=latest;resetInputs();render()}
    }
  })
}
const openTab=async url=>chrome.tabs.create({url,active:true})
const gameUrl=()=>store+'/app/'+model().app+'/?l=russian'
const cartUrl=store+'/cart/?l=russian'
const receipts=()=>openTab(store+'/account/history/')
async function activeTab(){
  return (await chrome.tabs.query({currentWindow:true,active:true}))[0]
}
async function run(cmd,tabId,choice){
  const job=model()
  const isCart=['gift','options','search'].includes(cmd)
  const tab=await activeTab()
  if(!tab || tab.id!==tabId || !isStorePage(tab.url,job.app,isCart))
    throw Error(isCart?'Поиск работает на вкладке корзины Steam. На других страницах найди друга вручную.':'Выбери вкладку этой игры в магазине Steam и повтори проверку.')
  const item={app:job.app,sub:job.sub,quote:choice||job.quote}
  if(cmd==='search')item.nick=job.nick
  let response
  try{
    const [frame]=await chrome.scripting.executeScript({target:{tabId},func:steamStep,args:[cmd,item]})
    response=frame?.result
  }catch{
    throw Error('Страница сменилась или браузер закрыл доступ. Проверь результат в Steam перед повтором.')
  }
  if(!response?.ok) {
    if(cmd==='add' && response?.ok===false) await save({...job,quote:null,stage:'store'})
    throw Error(response?.message||'Steam не подтвердил действие. Проверь страницу вручную.')
  }
  return response
}
async function advance(stage){
  if(model().attemptAt)throw Error('Отправка уже запускалась. Проверь историю покупок.')
  if(model().stage==='review') await revoke()
  await save({...model(),stage})
}
async function detectFriend(tabId) {
  const job=model()
  if(job.stage!=='friend')return
  const r=await run('search',tabId)
  say(r.message,'ok')
}
async function arrange(tabId) {
  say('Проверяю корзину и переключаю на «Это подарок»…')
  await run('gift',tabId)
  const r=await run('options',tabId)
  await advance('friend')
  say(r.message)
  await pause(650)
  const active=await activeTab()
  if(active?.id!==tabId||!isStorePage(active.url,model().app,true)){
    say('Выбери друга в Steam. Сравни профиль и итоговую цену.')
    return
  }
  await detectFriend(tabId)
}
async function prepare(){
  const choice=available[$('offers').selectedIndex]
  const tabId=offerTab
  if(!choice || !tabId || model().stage!=='store')throw Error('Сначала проверь цену в текущей вкладке.')
  const source=await activeTab()
  if(source?.id!==tabId||!isStorePage(source.url,model().app,false))
    throw Error('Вернись к вкладке, где проверялась цена, или обнови цену.')
  say('Сверяю цену и добавляю одно издание…')
  // Persist the checkpoint BEFORE a click, so a closed panel cannot silently replay it.
  await save({...model(),quote:choice,stage:'cart'})
  const result=await run('add',tabId,choice)
  say(result.message)
  if(!result.confirmed)return
  let tab=await activeTab()
  if(tab?.id!==tabId)throw Error('Активная вкладка изменилась. Открой корзину и проверь её вручную.')
  if(isStorePage(tab.url,model().app,false)){
    await chrome.tabs.update(tabId,{url:cartUrl})
  }else if(!isStorePage(tab.url,model().app,true)){
    throw Error('Вкладка переключилась. Проверь корзину в Steam.')
  }
  say('Жду загрузки корзины…')
  for(let n=0;n<40;n++){
    await pause(250)
    tab=await activeTab()
    if(tab?.id!==tabId)throw Error('Вкладка изменилась. Продолжи со страницы корзины.')
    if(tab.status==='complete' && isStorePage(tab.url,model().app,true)){
      await pause(600)
      return arrange(tabId)
    }
  }
  throw Error('Корзина ещё не готова. После загрузки нажми «Оформить подарок».')
}
const checkoutGrant={origins:['https://checkout.steampowered.com/*']}
let permit=null, expireTimer=null
function forgetPermit(){
  permit=null
  clearTimeout(expireTimer)
  $('authorization').checked=false
  $('send').disabled=true
  show('ready',false)
}
async function revoke(){
  forgetPermit()
  if(await chrome.permissions.contains(checkoutGrant)) await chrome.permissions.remove(checkoutGrant)
}
function finalPage(tab){
  try{
    const u=new URL(tab.url)
    return u.origin==='https://checkout.steampowered.com' && /^\/checkout\/?$/.test(u.pathname) && !u.username && !u.password
  }catch{return false}
}
async function submitCheck(tab,mode,docId){
  const j=model()
  if(j.stage!=='review' || !j.quote || !finalPage(tab) || !tab.id)
    throw Error('Открой вкладку с итогом заказа в Steam. Без проверенной цены заверши покупку в самом магазине.')
  const target={tabId:tab.id}
  if(docId)target.documentIds=[docId]
  const expected={app:j.app,quote:j.quote,nick:j.nick,link:j.who.link}
  const [frame]=await chrome.scripting.executeScript({target,func:checkReview,args:[mode,expected]})
  return frame
}
action('review',async()=>{
  forgetPermit()
  try{
    if(!model()?.quote || model()?.attemptAt)throw Error('Для этого заказа доступно только ручное оформление.')
    const tab=await activeTab()
    const frame=await submitCheck(tab,'verify')
    if(!frame?.result?.checked || !frame.documentId) throw Error(frame?.result?.message||'Проверку завершить не удалось. Продолжи в Steam.')
    const j=model()
    permit={key:j.key,tabId:tab.id,docId:frame.documentId,expires:Date.now()+60000}
    $('amount').textContent=[j.quote.title,j.nick,j.who.label,j.quote.price,'Кошелёк Steam'].join(' · ')
    $('send').textContent='Оплатить '+j.quote.price+' и отправить'
    show('ready',true)
    say('Данные совпали. Подтверждение действительно одну минуту. Нажатие спишет деньги с кошелька Steam.','ok')
    expireTimer=setTimeout(()=>{
      if(permit){
        void revoke().catch(()=>{})
        say('Время подтверждения истекло. Проверь итог ещё раз.')
      }
    },60000)
  }catch(e){await revoke();throw e}
},()=>chrome.permissions.request(checkoutGrant))
$('authorization').addEventListener('change',()=>{$('send').disabled=!permit || !$('authorization').checked})
action('revoke',async()=>{await revoke();say('Доступ к странице оплаты отключён.')})
action('send',async()=>{
  const j=model(), proof=permit, authorized=$('authorization').checked
  forgetPermit()
  try{
    if(!authorized || !proof || proof.key!==j.key || j.attemptAt || j.stage!=='review' || !j.quote || proof.expires<=Date.now())
      throw Error('Нет действующего подтверждения. Сначала проверь итог.')
    const text='Разовая покупка в Steam с кошелька Steam\n\n'+j.quote.title+' · '+j.quote.price+'\nПодарок для '+j.nick+'\n'+j.who.link+'\nЗаказ #'+j.key+'\n\nСписать '+j.quote.price+' и отправить выбранный подарок по условиям на экране Steam?'
    if(!confirm(text)){say('Отправка отменена. Списание не запускалось.');return}
    const tab=await activeTab()
    if(tab?.id!==proof.tabId || !finalPage(tab) || proof.expires<=Date.now()) throw Error('Изменилась вкладка или истекло время подтверждения.')
    // Persist before touching the page. A lost page response may indicate a
    // successful purchase. Never retry a click automatically.
    $('success').checked=false
    await save({...j,attemptAt:Date.now()})
    let frame
    try{frame=await submitCheck(tab,'send',proof.docId)}
    catch{throw Error('Нет однозначного результата. Не повторяй оплату. Сверь историю покупок в Steam.')}
    if(frame?.result?.ok===false){
      await save(j)
      throw Error(frame.result.message)
    }
    say('Попытка зарегистрирована. Проверь в Steam подтверждение отправки или историю покупок. Не повторяй оплату.')
  }finally{await revoke()}
})

for(const [i,t] of titles.entries()) $('game').add(new Option(t[2],String(i)))
$('game').add(new Option('Другая игра или издание…','custom'))
$('game').addEventListener('change',preset)
$('offers').addEventListener('change',changeQuote)
$('success').addEventListener('change',()=>{$('done').disabled=!$('success').checked})
for(const id of ['payout','cost']) $(id).addEventListener('input',calc)
action('journal',async()=>{if(permit)await revoke();inLog=!inLog;render()})
action('start',async()=>{
  if(model()) throw Error('Сначала заверши текущий заказ.')
  const data=Object.fromEntries(['key','app','sub','who','nick'].map(k=>[k,value(k)]))
  const job=parseOrder(data,state.history)
  await save(job)
  resetInputs()
  await openTab(gameUrl())
  say('Дождись загрузки магазина. Проверь, что открыт нужный аккаунт и друг принял приглашение.')
})
action('profile',async()=>{
  // The URL was normalized by parseOrder. Re-check the derived link on every open.
  const link=model()?.who?.link||''
  if(!/^https:\/\/steamcommunity\.com\/(profiles\/\d{17}|id\/[\w-]{1,64})$/.test(link)) throw Error('Некорректная ссылка Steam.')
  await openTab(link)
})
action('copy',async()=>{
  try{await navigator.clipboard.writeText(model().nick);say('Ник скопирован.','ok')}
  catch{throw Error('Выдели ник в панели и нажми Ctrl+C.')}
})
action('openGame',async()=>{clearOffers();await openTab(gameUrl())})
action('openCart',()=>openTab(cartUrl))
action('read',async()=>{
  clearOffers()
  const tab=await activeTab()
  const r=await run('offers',tab?.id)
  available=r.offers
  offerTab=tab.id
  available.forEach((v,i)=>$('offers').add(new Option(v.title+' · '+v.price,String(i))))
  $('offers').selectedIndex=0
  changeQuote()
  say(r.message,'ok')
})
action('prepare',prepare)
action('gift',async()=>arrange((await activeTab())?.id))
action('again',async()=>{
  if(!confirm('Сначала проверь, что игра ещё не добавлена. Возврат к цене не удалит товары из корзины. Продолжить?'))return
  await save({...model(),quote:null,stage:'store'})
  await openTab(gameUrl())
})
for(const id of ['manual','manualFriend','backFriend'])action(id,()=>advance('friend'))
action('search',async()=>detectFriend((await activeTab())?.id))
action('verified',()=>advance('review'))
for(const id of ['history','purchases','past'])action(id,receipts)
action('done',async()=>{
  if(!$('success').checked)throw Error('Сначала дождись подтверждения отправки от Steam.')
  const j=model()
  await revoke()
  await save(null,closeOrder(j,state.history))
  resetInputs()
  say('Заказ #'+j.key+' отмечен отправленным. Локальные данные друга удалены.','ok')
})
action('cancel',async()=>{
  if(model().attemptAt && !confirm('Команда уже запускалась. Ты проверил историю Steam и убедился, что покупка не прошла и не ожидает обработки? При сомнениях нажми «Отмена».'))return
  if(!confirm('Снять заказ с панели? Корзина и покупки Steam останутся без изменений. Если уже оплатил, проверь историю покупок и запиши отправку в журнал.'))return
  await revoke()
  await save(null)
  resetInputs()
  say('Заказ снят с панели. Проверь корзину Steam перед следующим заказом.')
})
action('erase',async()=>{
  if(!confirm('Удалить все отметки? После очистки панель не распознает повторы этих заказов.'))return
  await save(model(),[])
  say('Журнал очищен.')
})
preset()
state=await saved()
render()
