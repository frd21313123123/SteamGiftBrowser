export const titles = [
  ['427520','88199','Factorio'],
  ['645390','181153','Factorio: Space Age (DLC)'],
  ['1030300','342712','Hollow Knight: Silksong'],
  ['1361210','807591','Warhammer 40,000: Darktide'],
  ['1361210','938125','Warhammer 40,000: Darktide • Imperial'],
  ['221100','1174595','DayZ • Cool Edition'],
  ['294100','41602','RimWorld'],
  ['108600','34371','Project Zomboid'],
  ['2208920','791024','Assassin’s Creed Valhalla'],
  ['582160','215271','Assassin’s Creed Origins'],
  ['1282100','855020','Remnant II']
]
export const store = 'https://store.steampowered.com'
export const profilePrefix = 'https://steamcommunity.com/'
export const validId = s => /^[1-9]\d{0,9}$/.test(s) && Number(s) <= 4294967295

function safeUrl(s, origin) {
  let url
  try { url = new URL(s) } catch { return }
  if(url.origin===origin && !url.username && !url.password && !/[\\\s]/.test(s)) return url
}
export function application(s) {
  const x = s.trim()
  const id = validId(x) ? x : safeUrl(x,store)?.pathname.match(/^\/app\/(\d+)(?:\/|$)/)?.[1]
  if (!validId(id)) throw Error('Нужен AppID или ссылка https://store.steampowered.com/app/…')
  return id
}
export function profile(input) {
  const raw = input.trim()
  const url = safeUrl(raw,'https://steamcommunity.com')
  const path = url ? url.pathname.replace(/\/$/,'') : (/^\d{17}$/.test(raw)?'/profiles/'+raw:'')
  const id = path.match(/^\/profiles\/(\d{17})$/)?.[1]
  if (id && BigInt(id) > 76561197960265728n && BigInt(id) <= 76561202255233023n)
    return {link:profilePrefix+'profiles/'+id, label:id}
  const vanity=path.match(/^\/id\/([A-Za-z0-9_-]{1,64})$/)?.[1]
  if(vanity) return {link:profilePrefix+'id/'+vanity,label:'id/'+vanity}
  throw Error('Вставь SteamID64 или публичную ссылку steamcommunity.com/id/… либо /profiles/…')
}
export function orderKey(s) {
  const v=s.trim().replace(/^#/,'').toUpperCase()
  if (!/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(v)) throw Error('Нужен номер из 2–40 латинских букв, цифр, «-» или «_».')
  return v
}
export function parseOrder(data,history) {
  const key=orderKey(data.key)
  if (history.some(h=>h.key===key)) throw Error('Заказ #'+key+' уже отмечен отправленным. Проверь журнал и историю Steam.')
  const app=application(data.app), sub=data.sub.trim()
  if (sub && !validId(sub)) throw Error('В поле SubID допустимы только цифры. Можно оставить его пустым.')
  const preset=titles.find(t=>t[0]===app && t[1]===sub)
  const name=preset?.[2] || (titles.find(t=>t[0]===app)?.[2].split(' • ')[0] || 'Приложение '+app)
  const who=profile(data.who)
  const nick=data.nick.trim()
  if (!nick || nick.length>64 || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(nick))
    throw Error('Укажи текущий ник получателя для поиска в списке друзей.')
  return {key,app,sub,name,who,nick,stage:'store',created:Date.now(),quote:null}
}
export function isStorePage(href,app,cart) {
  const url=safeUrl(href||'',store)
  if(!url) return false
  return cart ? /^\/cart\/?$/.test(url.pathname) :
    validId(app) && (url.pathname==='/app/'+app || url.pathname.startsWith('/app/'+app+'/'))
}
export function warning(job) {
  const info=[]
  if (job.app==='645390') info.push('Для DLC у друга должна быть основная Factorio.')
  const region=titles.slice(0,3).find(([app,sub])=>app===job.app && (!job.sub || job.sub===sub))
  if (region) info.push('У пакета '+region[1]+' SteamDB указывает ограничение на межрегиональные подарки. Проверь доступность у друга до оплаты.')
  return info.join(' ')
}
export function closeOrder(job,history) {
  if(!job || job.stage!=='review' || history.some(h=>h.key===job.key))
    throw Error('Отметка недоступна. Проверь состояние заказа.')
  return [{key:job.key,app:job.app,sub:job.quote?.sub||job.sub,name:job.quote?.title||job.name,at:Date.now()},...history]
}
export function margin(sale,cost) {
  const kopecks=s=>{
    const v=s.trim().replace(/\s/g,'').replace(',','.')
    if(!/^\d{1,8}(\.\d{1,2})?$/.test(v))return null
    return Math.round(Number(v)*100)
  }
  const a=kopecks(sale),b=kopecks(cost)
  return (a===null || b===null) ? null : (a-b)/100
}
