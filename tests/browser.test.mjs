import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {site,address,proxy,rules,publicConfig,canAuthenticate,canRun,isCheckout} from '../app/rules.mjs'
import {desktop} from '../app/adapter.mjs'
const input={mode:'https',host:'proxy.example.org',port:'3128',user:'dummy-test',password:'unit-test-only'}
const file=name=>readFileSync(new URL('../app/'+name,import.meta.url),'utf8')
test('address bar supports hostnames, UTF-8 search and no executable schemes',()=>{
  assert.equal(address('funpay.com'),'https://funpay.com/')
  assert.equal(address('https://store.steampowered.com/'),'https://store.steampowered.com/')
  assert.equal(address('localhost:9000'),'https://localhost:9000/')
  assert.equal(address('тест игры'),'https://www.google.com/search?q='+encodeURIComponent('тест игры'))
  for(const s of ['javascript:1','data:text/html,test','file:///c:/','mailto:test','chrome:settings','https://me:password@example.org/','ftp://example.org','\\\\host\\file']){
    assert(!site(s))
    if(!s.startsWith('\\'))assert.throws(()=>address(s))
  }
})
test('system, direct, HTTP, HTTPS, SOCKS5 and IPv6',()=>{
  for(const mode of ['direct','system'])assert.deepEqual(rules(proxy({...input,mode})),{mode})
  for(const mode of ['http','https','socks5']){
    const p=proxy({mode,host:'2001:db8::1',port:8080})
    assert.deepEqual(rules(p),{mode:'fixed_servers',proxyRules:mode+'://[2001:db8::1]:8080'})
    assert.equal(proxy({...p,host:'127.0.0.1'}).host,'127.0.0.1')
  }
  assert.throws(()=>proxy({...input,mode:'socks5'}))
})
test('invalid proxy rules cannot silently become a direct connection',()=>{
  for(const host of ['','1.2.3.400','https://host','x;direct://','x/d','user@host','u:p@bad','[::2]:1234','x y','?bad','host:1080','x,foo']){
    assert.throws(()=>proxy({...input,host}),host)
  }
  for(const port of [0,-5,1.3,65536,'0x32','1;direct://'])assert.throws(()=>proxy({...input,port}))
})
test('no secrets in persisted settings or proxy rule',()=>{
  const p=proxy(input)
  assert.deepEqual(publicConfig(p),{mode:'https',host:input.host,port:3128,auth:true})
  assert.equal(rules(p).proxyRules,'https://proxy.example.org:3128')
})
test('proxy credentials are never sent to website authentication or other servers',()=>{
  const info={isProxy:true,host:input.host,port:3128}
  const p=proxy(input)
  assert(canAuthenticate(p,info,true))
  assert(!canAuthenticate(p,info,false))
  for(const extra of [{isProxy:false},{host:'example.org'},{port:443},{host:'proxy.example.org.evil'}])
    assert(!canAuthenticate(p,{...info,...extra},true))
})
test('IPC steps restricted to specific origins and pages',()=>{
  const item={app:'427520'},shop='https://store.steampowered.com'
  assert(canRun('offers',item,shop+'/app/427520/Factorio/'))
  assert(!canRun('add',item,shop+'/app/123/'))
  assert(canRun('search',item,shop+'/cart/'))
  assert(!canRun('search',item,shop+'/cart/abc'))
  assert(!canRun('execute',item,shop+'/app/427520/'))
  assert(!canRun('send',item,shop+'/checkout/'))
  assert(!canRun('verify',item,'https://checkout.steampowered.com.evil.org/checkout/'))
  assert(isCheckout('https://checkout.steampowered.com/checkout/?accountcart=1'))
  assert(!isCheckout('https://checkout.steampowered.com/login/'))
})
test('IPC adapter refuses a function supplied by a caller',async()=>{
  const shim=desktop({invoke(){throw Error('unexpected IPC')}},{})
  await assert.rejects(shim.scripting.executeScript({target:{tabId:1},func:()=>1,args:['offers',{}]}),/Недопустимая/)
})
test('isolated window preferences, no dynamic script API, panel references are valid',()=>{
  const html=file('panel.html')
  const ids=[...html.matchAll(/ id="([^"]+)"/g)].map(m=>m[1])
  assert.equal(ids.length,new Set(ids).size)
  for(const name of ['panel.mjs','shell.mjs'])
    for(const [,key] of file(name).matchAll(/(?:\$|show|value|action|button)\('([\w-]+)'/g))assert(ids.includes(key),key)
  assert.match(html,/default-src 'none'/)
  assert.match(file('main.mjs'),/sandbox:true,contextIsolation:true,nodeIntegration:false/)
  assert.doesNotMatch(file('preload.cjs'),/executeJavaScript|eval\(|require\('fs'\)/)
  assert.doesNotMatch(file('main.mjs'),/ignore-certificate-errors|no-sandbox|disable-web-security/)
})
