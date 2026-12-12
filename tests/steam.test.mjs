// Local DOM fixtures. No network or Chrome profile. The injected function is
// serialized as Chrome would do, so accidental closure references break a test.
import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {steamStep} from '../app/steam.mjs'
const origin='https://store.steampowered.com'
const order={app:'427520',sub:'88199',nick:'Example',quote:{title:'Factorio',price:'1 200 ₽',sub:'88199'}}
class Element {
  constructor(tag,text='',attrs={}){
    this.tag=tag;this.text=text;this.children=[];this.isConnected=true;this.clicks=0
    Object.assign(this,attrs)
  }
  get innerText(){return [this.text,...this.children.filter(c=>!c.hidden).map(c=>c.innerText)].join(' ').trim()}
  get textContent(){return this.innerText}
  get childElementCount(){return this.children.length}
  getBoundingClientRect(){return {width:this.hidden?0:100,height:20}}
  add(...children){for(const c of children){this.children.push(c);c.parentElement=this}return this}
  matches(s){
    return s.split(',').some(t=>{
      if(t.startsWith('#'))return this.id===t.slice(1)
      if(t.startsWith('.'))return this.className===t.slice(1)
      if(t==='[id^="btn_add_to_cart_"]')return this.id?.startsWith('btn_add_to_cart_')
      if(t==='a[href]')return this.tag==='a' && !!this.href
      if(t==='[disabled]')return this.disabled
      if(t==='input[type="search"]')return this.tag==='input' && this.type==='search'
      if(t==='[role="dialog"]')return this.role==='dialog'
      return this.tag===t
    })
  }
  getAttribute(k){return this[k]}
  querySelectorAll(s){return this.children.flatMap(c=>[...(c.matches(s)?[c]:[]),...c.querySelectorAll(s)])}
  closest(s){return this.matches(s)?this:this.parentElement?.closest(s)}
  contains(n){return this===n || this.children.some(c=>c.contains(n))}
  click(){this.clicks++;this.clicked?.()}
  dispatchEvent(ev){this.event=ev.type}
  set value(v){this.valueSet=v}
  get value(){return this.valueSet}
}
const el=(...args)=>new Element(...args)
function env(path){
  const body=el('body'),window={}
  window.top=window
  const doc={body,visibilityState:'visible',querySelectorAll:s=>body.querySelectorAll(s)}
  const context={window,location:new URL(origin+path),document:doc,URL,HTMLInputElement:Element,Event,
    setTimeout:fn=>queueMicrotask(fn),getComputedStyle:()=>({visibility:'visible',display:'block',pointerEvents:'auto',opacity:'1'})}
  const step=runInNewContext('('+steamStep.toString()+')',context)
  return {body,context,run:(cmd,item=order)=>step(cmd,item)}
}
function game(){
  const x=env('/app/427520/Factorio/')
  function edition(sub,title,price,style){
    const box=el('div','',{id:'game_area_purchase_section_add_to_cart_'+sub,className:'game_area_purchase_game'})
    const heading=el('h2','Купить '+title,{id:'game_area_purchase_section_add_to_cart_title_'+sub})
    const amount=el('div',price,{className:style})
    const button=el('a','В корзину',{id:'btn_add_to_cart_'+sub})
    button.clicked=()=>x.body.add(el('button','Перейти в корзину'))
    x.body.add(box.add(heading,amount,button))
    return {box,heading,amount,button}
  }
  const main=edition('88199','Factorio','1 200 ₽','game_purchase_price')
  const other=edition('181153','Factorio: Space Age','900 ₽','discount_final_price')
  const dlc=el('a','Добавить в корзину весь доп. контент')
  x.body.add(dlc)
  return {...x,...main,other,dlc}
}
function cart(){
  const x=env('/cart/')
  const row=el('div'),link=el('a','Factorio',{href:origin+'/app/427520/Factorio/'}),price=el('div','1200 ₽')
  const remove=el('button','Удалить')
  const button=el('button','Для моего аккаунта')
  const option=el('div','Это подарок',{hidden:true})
  const next=el('button','Перейти к оформлению подарка',{hidden:true})
  const picker=el('button','Выбрать получателя подарка',{hidden:true})
  const search=el('input','',{placeholder:'Поиск друзей',type:'search',hidden:true})
  const buy=el('button','Купить')
  button.clicked=()=>option.hidden=false
  option.clicked=()=>{option.hidden=true;button.text='Это подарок';next.hidden=false}
  next.clicked=()=>picker.hidden=false
  picker.clicked=()=>search.hidden=false
  row.add(link,price,remove,button)
  x.body.add(row,option,next,picker,search,buy)
  return {...x,row,link,price,remove,button,option,next,picker,search,buy}
}
test('visible price and correct edition, with no all-DLC action',async()=>{
  const x=game()
  const r=await x.run('offers')
  assert.deepEqual(JSON.parse(JSON.stringify(r.offers)),[order.quote])
  assert.equal((await x.run('offers',{...order,sub:''})).offers.length,2)
  assert.equal(x.button.clicks,0)
  assert.equal((await x.run('add')).confirmed,true)
  assert.equal(x.button.clicks,1)
  assert.equal(x.other.button.clicks+x.dlc.clicks,0)
})
test('new price, changed edition, missing or hidden price, duplicate or disabled button stop before click',async()=>{
  for(const change of [x=>x.amount.text='1 400 ₽',x=>x.heading.text='Factorio DLC',x=>x.amount.hidden=true,
    x=>x.button.disabled=true,x=>x.button.hidden=true,x=>x.box.add(el('a','В корзину',{id:x.button.id})), x=>x.button.text='Купить']){
    const x=game();change(x);assert.equal((await x.run('add')).ok,false);assert.equal(x.button.clicks,0)
  }
})
test('no confirmation means no retry',async()=>{
  const x=game()
  x.button.clicked=null
  assert.equal((await x.run('add')).confirmed,false)
  assert.equal(x.button.clicks,1)
})
test('cart → gift → options → search, no selection or payment',async()=>{
  const x=cart()
  assert.equal((await x.run('options')).ok,false)
  assert.equal((await x.run('gift')).ok,true)
  assert.equal((await x.run('gift')).ok,true)
  assert.equal(x.button.clicks,1)
  assert.equal(x.option.clicks,1)
  assert.equal((await x.run('options')).ok,true)
  assert.equal((await x.run('search')).ok,true)
  assert.equal(x.picker.clicks,1)
  assert.equal(x.search.value,order.nick)
  assert.equal(x.search.event,'input')
  assert.equal(x.buy.clicks+x.remove.clicks,0)
})
test('cart price, name, wrong app, extra item and region block the action',async()=>{
  for(const change of [x=>x.price.text='1300 ₽',x=>x.link.text='Factorio Deluxe',x=>x.link.href=origin+'/app/645390/',
    x=>x.body.add(el('button','Удалить')),x=>x.row.add(el('a','Other',{href:origin+'/app/123/'})),
    x=>x.body.add(el('div','Получатель не может получить этот подарок')),x=>x.button.text='Купить']) {
    const x=cart();change(x)
    assert.equal((await x.run('gift')).ok,false)
    assert.equal(x.button.clicks+x.remove.clicks+x.buy.clicks,0)
  }
})
test('recipient search never uses main store search or ambiguous fields',async()=>{
  for(const conflict of [false,true]){
    const x=cart()
    x.search.hidden=false
    if(conflict)x.body.add(el('input','',{placeholder:'Search friends',type:'search'}))
    else x.search.placeholder='Поиск в магазине'
    assert.equal((await x.run('search')).ok,false)
    assert.equal(x.search.value,undefined)
  }
})
test('unsupported command, hidden tab, checkout and foreign origin are rejected',async()=>{
  for(const target of ['https://example.com/cart/',origin+'/checkout/',origin+'/account/',origin+'/login/',origin+'/app/645390/']){
    const x=cart();x.context.location=new URL(target)
    assert.equal((await x.run('gift')).ok,false)
    assert.equal(x.button.clicks,0)
  }
  const x=game();assert.equal((await x.run('buy')).ok,false)
  x.context.document.visibilityState='hidden'
  assert.equal((await x.run('add')).ok,false)
  assert.equal(x.button.clicks,0)
})
import {checkReview} from '../app/review.mjs'
function review(){
  const x=env('/checkout/?accountcart=1')
  x.context.location=new URL('https://checkout.steampowered.com/checkout/?accountcart=1')
  const expected={...order,link:'https://steamcommunity.com/profiles/76561198000000004'}
  const title=el('a','Factorio',{href:origin+'/app/427520/Factorio/'})
  const profile=el('a',expected.nick,{href:expected.link+'/'})
  const recipient=el('div','Получатель подарка:').add(profile)
  const method=el('div','Способ оплаты: Кошелёк Steam')
  const total=el('div','Итого: 1 200 ₽')
  const label=el('label','Я принимаю условия соглашения подписчика Steam')
  const agreement=el('input','',{checked:true,type:'checkbox',labels:[label]})
  agreement.matches=s=>s==='input[type="checkbox"]'
  const buy=el('button','Купить')
  x.body.add(title,recipient,method,total,label,agreement,buy)
  x.context.document.elementFromPoint=()=>buy
  const verify=runInNewContext('('+checkReview.toString()+')',x.context)
  return {...x,title,profile,recipient,method,total,agreement,buy,expected,apply:mode=>verify(mode,expected)}
}
test('matching simulated final review only clicks once on explicit send, never on a check',()=>{
  const x=review()
  assert.equal(x.apply('verify').checked,true)
  assert.equal(x.buy.clicks,0)
  assert.equal(x.apply('send').attempted,true)
  assert.equal(x.buy.clicks,1)
  assert.equal(x.agreement.clicks,0)
})
test('receipt checks are rerun before the click. No payment on 19 mismatches',()=>{
  const changes=[
    x=>x.method.text='Способ оплаты: Visa',
    x=>x.method.text='Способ оплаты: Кошелёк Steam + карта',
    x=>x.total.text='Итого: 1 201 ₽',
    x=>x.total.text='Итого: 1 200 ₴',
    x=>x.body.add(el('div','Итого: 900 ₽')),
    x=>x.title.text='Factorio DLC',
    x=>x.title.href=origin+'/app/645390/',
    x=>x.profile.text='Wrong',
    x=>x.profile.href='https://steamcommunity.com/profiles/76561198000000005/',
    x=>x.profile.href='https://example.com/',
    x=>x.recipient.text='Пользователь:',
    x=>x.body.add(el('div','Получатель подарка: Второй')),
    x=>x.agreement.checked=false,
    x=>x.buy.disabled=true,
    x=>x.context.document.elementFromPoint=()=>null,
    x=>x.context.document.visibilityState='hidden',
    x=>x.context.location=new URL('https://checkout.steampowered.com/login/'),
    x=>x.context.location=new URL('https://example.com/checkout/'),
    x=>x.body.add(el('button','Купить'))
  ]
  for(const [i,change] of changes.entries()){
    const x=review()
    assert.equal(x.apply('verify').checked,true)
    change(x)
    assert.equal(x.apply('send').ok,false,'case '+i)
    assert.equal(x.buy.clicks+x.agreement.clicks,0)
  }
})
test('English checkout, unknown commands never press payment',()=>{
  const x=review()
  x.recipient.text='Gift recipient:'
  x.method.text='Payment method: My Steam Wallet'
  x.total.text='Total: 1 200 ₽'
  x.buy.text='Purchase'
  x.agreement.labels[0].text='I agree to the terms of the Steam Subscriber Agreement'
  assert.equal(x.apply('verify').checked,true)
  assert.equal(x.apply('charge').ok,false)
  assert.equal(x.buy.clicks,0)
})
