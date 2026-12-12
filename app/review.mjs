// Final review is independent of store commands. It receives a single
// validated order, never any payment details, user cookies or credentials.
export function checkReview(mode, expected) {
  const stop=message=>({ok:false,message})
  if(!['verify','send'].includes(mode) || !expected || !expected.quote ||
    !expected.quote.price || !expected.quote.title || !expected.nick || !expected.link ||
    !/^[1-9]\d{0,9}$/.test(expected.app))return stop('Нет проверенной цены или получателя. Заверши покупку в Steam.')
  if(window!==window.top || location.origin!=='https://checkout.steampowered.com' ||
     !/^\/checkout\/?$/.test(location.pathname) || location.username || location.password ||
     document.visibilityState!=='visible')return stop('Открой итоговую страницу заказа в Steam.')
  const clean=x=>String(x||'').replace(/[\u00ad\u200b\u200e\u200f\u2060\ufeff]/g,'').trim().replace(/\s+/g,' ')
  const text=e=>clean(e.innerText)
  const visible=e=>{
    const rect=e.getBoundingClientRect(),css=getComputedStyle(e)
    return rect.width>0 && rect.height>0 && css.visibility==='visible' && css.display!=='none' && css.opacity!=='0'
  }
  const all=sel=>Array.from(document.querySelectorAll(sel)).filter(visible)
  if(all('dialog[open],[aria-modal="true"],[role="alertdialog"]').length)
    return stop('Закрой или проверь диалог в Steam. Команда не выполнена.')
  const nodes=all('td,tr,div,span,a,strong,b,p,h2,h3,label,li').filter(e=>e.childElementCount<12 && e.textContent.length<420)
  const pieces=nodes.map(text)
  const priceKey=x=>clean(x).toLowerCase().replace(/\s/g,'').replace(/руб[.]?$/,'₽').replace(/,--/g,',00')
  const itsPrice=s=>priceKey(s)===priceKey(expected.quote.price)
  if(!pieces.includes(clean(expected.quote.title))) return stop('Не совпало точное название издания. Проверь заказ в Steam.')
  const links=all('a[href]').map(e=>{
    try{return {url:new URL(e.href),e}}catch{return null}
  }).filter(Boolean)
  const apps=links.filter(({url:u})=>u.origin==='https://store.steampowered.com' && /^\/(app|sub|bundle)\//.test(u.pathname))
  if(apps.some(({url:u})=>{
    const [,type,id]=u.pathname.split('/')
    return !((type==='app'&&id===expected.app)||(type==='sub'&&id===expected.quote.sub))
  }))return stop('Есть ссылка на другое издание или игру. Проверь состав заказа вручную.')
  const gift=/^(?:получатель(?: подарка)?|подарок для|получатель подарка в steam|gift recipient|recipient|gift for|send (?:a )?gift to)\s*[:：]?\s*/i
  const nick=clean(expected.nick)
  const giftRows=nodes.filter(row=>gift.test(text(row)) && text(row).replace(gift,'')===nick)
  if(!giftRows.length)return stop('Не вижу точного ника рядом с подписью получателя подарка. Продолжи в Steam.')
  const sameNameLink=links.filter(({e,url:u})=>u.origin==='https://steamcommunity.com' &&
    /^\/(profiles|id)\//.test(u.pathname) && text(e)===nick && giftRows.some(row=>row.contains(e)))
  if(sameNameLink.length!==1 || sameNameLink[0].url.origin+sameNameLink[0].url.pathname.replace(/\/$/,'')!==expected.link)
    return stop('Не удалось однозначно сверить ссылку друга в строке получателя. Проверь профиль и заверши покупку в Steam.')
  const otherRecipients=nodes.some(row=>gift.test(text(row)) && !giftRows.some(g=>row.contains(g)||g.contains(row)) &&
    text(row).replace(gift,'').length>0)
  if(otherRecipients)return stop('Есть ещё одна строка получателя. Проверь состав заказа в Steam.')
  // Require an explicit wallet-only payment method. Other methods or split
  // payments cannot qualify on the basis of an incidental mention of a wallet.
  const method=/^(?:способ оплаты|платёжный метод|платежный метод|payment method)\s*[:：]?\s*/i
  const methods=[...new Set(pieces.filter(t=>method.test(t)).map(t=>t.replace(method,'')).filter(Boolean))]
  const wallet=/^(?:(?:мой )?кошел[её]к steam|(?:my |your )?steam wallet)(?: (?:изменить|change))?$/i
  const split=pieces.some(v=>/^(?:плат[её]ж раздел[её]н|доплатить|оплата частями|раздельн(?:ый|ая) плат[её]ж|credit card|split payment|remaining balance due|банковская карта|банковской картой|visa\b|mastercard\b|paypal\b)/i.test(v))
  if(split || !methods.some(v=>wallet.test(v)) || methods.some(v=>/\b(?:visa|mastercard|paypal|maestro|unionpay|amex)\b|карт[аыой]|[+]/i.test(v)))
    return stop('Не удалось подтвердить оплату только кошельком Steam. Используй ручную оплату.')
  const total=/^(?:итого(?: к оплате)?|всего к оплате|сумма к оплате|общая стоимость|total(?: due)?|order total)\s*[:：]?\s*/i
  const totals=[...new Set(pieces.filter(t=>total.test(t)).map(t=>t.replace(total,'')).filter(t=>t && t.length<65 && /\d/.test(t)))]
  if(totals.length!==1 || !itsPrice(totals[0]))return stop('Итог с валютой не совпадает с ценой игры или его нельзя проверить. Списания из панели нет.')
  const agreement=all('input[type="checkbox"]').filter(c=>c.checked &&
    Array.from(c.labels||[]).some(l=>visible(l)&&/соглашени[еяю] подписчика steam|steam subscriber agreement/i.test(text(l))))
  if(agreement.length!==1)return stop('Прочти условия в Steam. Галочку согласия ставишь только ты. Если не удаётся проверить её, используй ручное оформление.')
  const buttons=all('button,a,[role="button"]').filter(e=>/^(?:купить|purchase)$/i.test(text(e)) &&
    !e.disabled && !e.closest('[disabled],[aria-disabled="true"],[inert]') && getComputedStyle(e).pointerEvents!=='none')
  if(buttons.length!==1)return stop('На странице нет единственной доступной кнопки покупки.')
  const button=buttons[0]
  const box=button.getBoundingClientRect()
  const front=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)
  if(!front || !button.contains(front))return stop('Прокрути страницу, чтобы видеть кнопку «Купить» целиком, и проверь ещё раз.')
  if(mode==='verify')return {ok:true,checked:true}
  if(!button.isConnected || document.visibilityState!=='visible')return stop('Страница изменилась. Команда остановлена.')
  button.click()
  return {ok:true,attempted:true}
}
