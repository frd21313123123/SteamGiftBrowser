import {isIP} from 'node:net'
import {domainToASCII} from 'node:url'
export const modes=['system','direct','http','https','socks5']
export function site(input) {
  if(typeof input!=='string' || input.length>8192 || /[\\\0-\x1f]/.test(input))return null
  let addr
  try {addr=new URL(input)} catch {return null}
  return ['https:','http:'].includes(addr.protocol) && !addr.username && !addr.password ? addr.href:null
}
export function address(input){
  if(typeof input!=='string')throw Error('Нужен адрес страницы.')
  const s=input.trim()
  if(!s||s.length>8192||s.includes('\\'))throw Error('Проверь адрес.')
  if(/^(?:[a-z][\w+.-]*:)/i.test(s)&& !/^(?:localhost|[\w-]+(?:\.[\w-]+)+):\d+(?:\/|$)/i.test(s)) {
    const target=site(s)
    if(!/^https?:\/\//i.test(s)||!target)throw Error('Поддерживаются только HTTP и HTTPS без паролей в адресе.')
    return target
  }
  if(!/\s/.test(s) && (s.includes('.') || /^localhost(?:[:/]|$)|^\[/.test(s))){
    const target=site('https://'+s)
    if(!target)throw Error('Проверь адрес.')
    return target
  }
  return 'https://www.google.com/search?q='+encodeURIComponent(s)
}
export function hostName(input){
  if(typeof input!=='string')throw Error('Нужен адрес прокси.')
  let value=input.trim().toLowerCase()
  if(value.startsWith('[')&&value.endsWith(']'))value=value.slice(1,-1)
  if(isIP(value)===6&&!value.includes('%'))return new URL('http://['+value+']/').hostname
  if(isIP(value)===4)return value
  if(!value || /[\\\s/?#:;@,%[\]]/.test(value) || /^[\d.]+$/.test(value))throw Error('Введи отдельно хост и порт прокси.')
  const ascii=domainToASCII(value)
  if(!ascii||ascii.length>253||ascii.split('.').some(p=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(p)))throw Error('Некорректный адрес сервера.')
  return ascii
}
export function proxy(input) {
  const mode=input?.mode
  if(!modes.includes(mode))throw Error('Неизвестный тип прокси.')
  if(['system','direct'].includes(mode))return {mode}
  const host=hostName(input.host)
  if(!/^[1-9]\d{0,4}$/.test(String(input.port)) || Number(input.port)>65535)throw Error('Укажи порт от 1 до 65535.')
  const user=input.user??'',password=input.password??''
  if(typeof user!=='string'||typeof password!=='string'||user.length>256||password.length>1024||/[\r\n\0]/.test(user+password))throw Error('Проверь данные доступа.')
  if(mode==='socks5'&&(user||password))throw Error('SOCKS5 в Chromium работает без логина и пароля.')
  if(!user && password)throw Error('Укажи логин прокси.')
  return {mode,host,port:Number(input.port),user,password}
}
export function rules(p){
  return p.host ? {mode:'fixed_servers',proxyRules:p.mode+'://'+p.host+':'+p.port} : {mode:p.mode}
}
export function publicConfig(p){
  return p.host ? {mode:p.mode,host:p.host,port:p.port,auth:!!p.user} : {mode:p.mode}
}
export function canAuthenticate(p,info,first){
  if(!info.isProxy||first===false||!p.user||!['http','https'].includes(p.mode))return false
  try{return hostName(info.host)===p.host && info.port===p.port}catch{return false}
}
export function isCheckout(url){
  if(!site(url))return false
  const u=new URL(url)
  return u.origin==='https://checkout.steampowered.com' && /^\/checkout\/?$/.test(u.pathname)
}
export function canRun(cmd,item,url){
  if(!site(url))return false
  const u=new URL(url)
  if(cmd==='verify'||cmd==='send')return isCheckout(url)
  if(u.origin!=='https://store.steampowered.com')return false
  if(['gift','options','search'].includes(cmd))return /^\/cart\/?$/.test(u.pathname)
  return ['add','offers'].includes(cmd) && /^[1-9]\d{0,9}$/.test(item?.app) &&
    u.pathname.split('/')[1]==='app' && u.pathname.split('/')[2]===item.app
}
