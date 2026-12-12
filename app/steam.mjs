// The entire function runs in Chrome's isolated world for ONE panel command.
// No page globals, hidden fields, storage, network calls or checkout permissions.
export async function steamStep(cmd, item) {
  const err = message => ({ok:false,message})
  const ok = (message,data={}) => ({ok:true,message,...data})
  const clean = s => String(s||'').replace(/[\u00ad\u200b\u200e\u200f\u2060\ufeff]/g,'').trim().replace(/\s+/g,' ')
  const label = e => clean(e.innerText)
  const visible = e => {
    const r=e.getBoundingClientRect(), s=getComputedStyle(e)
    return r.width>0 && r.height>0 && s.visibility==='visible' && s.display!=='none' && s.opacity!=='0'
  }
  const all = (sel,node=document) => Array.from(node.querySelectorAll(sel)).filter(visible)
  const enabled = e => !e.disabled && !e.closest('[disabled],[aria-disabled="true"],[inert]') &&
                        getComputedStyle(e).pointerEvents!=='none'
  const sole = elems => elems.length===1 ? elems[0] : null
  const store='https://store.steampowered.com'
  const here=()=>location.origin===store && window===window.top &&
    document.visibilityState==='visible' && !location.username && !location.password
  const onApp=()=>here() && /^[1-9]\d{0,9}$/.test(item.app) &&
    (location.pathname==='/app/'+item.app || location.pathname.startsWith('/app/'+item.app+'/'))
  const onCart=()=>here() && /^\/cart\/?$/.test(location.pathname)
  const cartCommands=['gift','options','search']
  if (cartCommands.includes(cmd) ? !onCart() : !onApp()) return err('Открой нужную вкладку магазина Steam и повтори команду.')
  const delay=()=>new Promise(resolve=>setTimeout(resolve,90))
  const wait=async read=>{
    for(let i=0;i<18;i++) {
      if(!onCart()) return null
      const result=read()
      if(result) return result
      await delay()
    }
    return null
  }
  const normPrice=s=>clean(s).toLowerCase().replace(/\s/g,'').replace(/руб[.]?$/,'₽').replace(/,--/g,',00')
  const samePrice=(a,b)=>a && b && normPrice(a)===normPrice(b)
  const matches=(e,pattern)=>pattern.test(label(e))
  if (cmd==='offers' || cmd==='add') {
    // Use the visible button in the package section, never the all-DLC or bundle action.
    const options=[]
    for(const button of all('[id^="btn_add_to_cart_"]')) {
      const sub=button.id.match(/^btn_add_to_cart_(\d+)$/)?.[1]
      if (!sub || (item.sub && sub!==item.sub) || !enabled(button) ||
          !matches(button,/^(?:в корзину|добавить в корзину|add to cart)$/i)) continue
      const box=button.closest('.game_area_purchase_game')
      if (!box || (box.id && box.id!=='game_area_purchase_section_add_to_cart_'+sub)) continue
      const titleEl=sole(all('#game_area_purchase_section_add_to_cart_title_'+sub,box)) ||
                    sole(all('h1,h2,.title',box))
      const prices=all('.discount_final_price',box)
      const priceEl=sole(prices.length?prices:all('.game_purchase_price',box))
      const title=titleEl && label(titleEl).replace(/^(купить|buy)\s+/i,'')
      const price=priceEl && label(priceEl)
      if(!title || !price || title.length>200 || price.length>50 || !/\d/.test(price)) continue
      options.push({button,sub,price,title})
    }
    if(!options.length) return err('Не вижу доступной цены и кнопки нужного пакета. Проверь издание, регион и возрастную страницу. Можешь продолжить вручную.')
    if(cmd==='offers') return ok('Сверь название и цену перед добавлением.',{offers:options.map(({sub,price,title})=>({sub,price,title}))})
    const q=item.quote
    const option=sole(options.filter(o=>o.sub===q?.sub))
    if(!option || option.title!==q.title || !samePrice(option.price,q.price)) return err('Издание или цена изменились. Обнови список предложений.')
    if(!onApp() || !option.button.isConnected) return err('Карточка изменилась. Обнови предложения.')
    const signal=()=>all('a,button,[role="button"],[role="dialog"],.newmodal').some(e=>
      e.textContent.length<2600 && (/^(просмотреть (мою )?корзину|перейти в (мою )?корзину|открыть корзину|view (my )?cart)$/i.test(label(e)) ||
      /добавлен[аоы]? в (вашу )?корзину|added to (your )?(shopping )?cart/i.test(label(e))))
    const before=signal()
    option.button.click()
    for(let i=0;i<36;i++) {
      await delay()
      if(onCart() || (onApp() && !before && signal()))
        return ok('Steam показал переход к корзине.',{confirmed:true})
      if(!onApp())break
    }
    return ok('Нажата кнопка «В корзину». Проверь результат в Steam. Если товар уже добавлен, открой корзину.',{confirmed:false})
  }
  if(!cartCommands.includes(cmd)) return err('Эта команда недоступна.')
  const pageError=()=>/(нельзя (?:приобрести|купить|отправить).{0,45}подар|не может получить|региональн.{0,14}различи.{0,20}цен|недоступно в (?:вашем|данном) регионе|cannot (?:be purchased as|receive|send).{0,30}gift|regional price differences|not available in your region)/i.test(clean(document.body.innerText))
  if(pageError()) return err('Steam сообщает об ограничении. Прочти сообщение магазина. Выбирай только доступные для получателя подарки.')
  const controls='button,a,[role="button"],[role="combobox"],[role="option"],[role="menuitem"],[role="radio"],[tabindex],div,span'
  // Deduplicate nested copies of the same visible label.
  const actions=(pattern,root=document)=>{
    const candidates=all(controls,root).filter(e=>e.childElementCount<8 && e.textContent.length<160 && matches(e,pattern) && enabled(e))
    return candidates.filter(e=>!candidates.some(other=>other!==e && e.contains(other)))
  }
  const personal=/^(?:для моего аккаунта|для себя|для моего аккаунта \(скрыть\)|for my account|this is for my account|for myself)$/i
  const gift=/^(?:это подарок|в подарок|this is a gift|as a gift)$/i
  const onward=/^(?:перейти к оформлению подар(?:ка|ков)|продолжить оформление подарка|continue to gift options)$/i
  const recipient=/^(?:выбрать получателя подарка|выбрать получателя|select gift recipient|choose gift recipient)$/i
  const remove=/^(?:удалить|убрать|remove)$/i
  const uniqueCart=()=>{
    if(!onCart() || pageError()) return false
    const q=item.quote
    if(!q || !q.title || !q.price || !q.sub) return false
    // Require one row. Do not mix a recommendation's title with a cart price.
    const removeAction=sole(actions(remove))
    if(!removeAction)return false
    let row=removeAction.parentElement
    for(let i=0;i<10 && row && row!==document.body;i++,row=row.parentElement) {
      const links=all('a[href]',row).map(a=>{try{return new URL(a.href)}catch{return null}})
        .filter(u=>u?.origin===store && /^\/(?:app|sub|bundle)\//.test(u.pathname))
      if(!links.length)continue
      if(!links.every(u=>{
        const [,type,id]=u.pathname.split('/')
        return (type==='app' && id===item.app) || (type==='sub' && id===q.sub)
      }))return false
      const pieces=all('a,div,span',row).filter(e=>e.textContent.length<230).map(label)
      if(!pieces.some(t=>t.toLowerCase()===q.title.toLowerCase())) continue
      if(!pieces.some(v=>samePrice(v,q.price))) continue
      if(!actions(personal,row).length && !actions(gift,row).length)continue
      return true
    }
    return false
  }
  if(cmd==='gift' || cmd==='options') {
    if(!uniqueCart()) return err('Не получилось подтвердить одну позицию, точное название и цену. Удали лишние игры или сверь всё и продолжи вручную в Steam.')
    if(cmd==='gift') {
      if(sole(actions(onward)) && sole(actions(gift)) && !actions(personal).length)
        return ok('Steam уже показывает оформление подарка.')
      const trigger=sole(actions(personal))
      if(!trigger) return err('Не нашла однозначный переключатель «Для моего аккаунта». Выбери «Это подарок» в Steam.')
      trigger.click()
      const option=await wait(()=>sole(actions(gift)))
      if(!option || !uniqueCart() || !option.isConnected) return err('Выбери «Это подарок» в меню Steam и проверь корзину.')
      option.click()
      const done=await wait(()=>sole(actions(onward)) && !actions(personal).length)
      return done && uniqueCart() ? ok('Режим подарка подтверждён в корзине.') :
        err('Steam не подтвердил смену режима. Проверь «Это подарок» в корзине.')
    }
    const next=sole(actions(onward))
    if(!next || actions(personal).length || !sole(actions(gift))) return err('Проверь, что у единственной игры выбран режим «Это подарок».')
    next.click()
    return ok('Открылся следующий шаг. Проверь окно выбора получателя.')
  }
  if(cmd==='search') {
    const pickInput=()=>sole(all('input[type="search"],input[type="text"],input:not([type])').filter(e=>{
      const hint=clean([e.placeholder,e.getAttribute('aria-label')].join(' '))
      return enabled(e) && !e.readOnly && /(?:поиск|найти|искать|search|filter|фильтр)/i.test(hint) &&
        (/друз|друг|friend|получател|recipient/i.test(hint) ||
        e.closest('[role="dialog"]') && /друз|друг|friend|получател|recipient/i.test(label(e.closest('[role="dialog"]'))))
    }))
    let field=pickInput()
    if(!field) {
      const choose=sole(actions(recipient))
      if(!choose) return err('Открой выбор получателя в Steam или скопируй ник из панели.')
      choose.click()
      field=await wait(pickInput)
    }
    if(!field || !onCart() || pageError() || !field.isConnected || !item.nick || item.nick.length>64)
      return err('Поиск друзей не найден однозначно. Скопируй ник и найди друга вручную.')
    const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set
    setter.call(field,item.nick)
    field.dispatchEvent(new Event('input',{bubbles:true}))
    return ok('Ник введён в поиск. Сверь профиль и выбери друга сам. Одинаковые ники встречаются часто.')
  }
  return err('Команда не поддерживается.')
}
