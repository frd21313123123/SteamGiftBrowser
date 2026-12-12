import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {titles,store,orderKey,profile,application,parseOrder,closeOrder,margin,warning,isStorePage} from '../app/core.mjs'
const data={key:'#aBC12',app:'427520',sub:'88199',who:'76561198000000004',nick:'Друг 1'}
test('preset and custom game identifiers',()=>{
  assert.equal(titles.length,11)
  assert.equal(new Set(titles.map(t=>t[1])).size,11)
  for(const [app,sub,name] of titles)assert.equal(parseOrder({...data,app,sub},[]).name,name)
  assert.equal(application(store+'/app/427520/Factorio/?l=ru#top'),'427520')
  assert.equal(parseOrder({...data,app:'55555',sub:''},[]).sub,'')
  for(const app of ['0','012','-1','456x','4294967296',store+'.example/app/1/',store+'/app/123abc/','javascript:1','https://foo@store.steampowered.com/app/123/'])
    assert.throws(()=>application(app))
})
test('Steam profile allowlist and normalization',()=>{
  assert.equal(profile(data.who).link,'https://steamcommunity.com/profiles/'+data.who)
  assert.equal(profile('https://steamcommunity.com/id/Somebody_1/?l=en').label,'id/Somebody_1')
  for(const v of ['https://steamcommunity.com.evil/id/abc','http://steamcommunity.com/id/abc','https://steamcommunity.com@evil.com/id/foo','https://steamcommunity.com/id/../','https://steamcommunity.com/id/hello%22', '01234','76561197960265728','99999999999999999','javascript:void(0)'])assert.throws(()=>profile(v))
})
test('order number prevents accidental repeat after close and history excludes recipient',()=>{
  const job=parseOrder(data,[])
  assert.equal(orderKey(' #abc12  '),'ABC12')
  assert.throws(()=>closeOrder(job,[]))
  job.stage='review'
  const history=closeOrder(job,[])
  assert(!JSON.stringify(history).includes(job.who.label))
  assert(!JSON.stringify(history).includes(job.nick))
  assert.throws(()=>parseOrder({...data,key:'Abc12'},history))
  assert.throws(()=>closeOrder(job,history))
  assert.throws(()=>parseOrder({...data,nick:'\u202eabc'},[]))
})
test('exact target pages and paths',()=>{
  assert(isStorePage(store+'/app/427520/Factorio/?x=1',data.app,false))
  assert(isStorePage(store+'/cart/?l=russian',data.app,true))
  for(const x of ['/app/4275201/','/login/','/checkout/','/cart/order/','/account/history/']) {
    assert(!isStorePage(store+x,data.app,false));assert(!isStorePage(store+x,data.app,true))
  }
  assert(!isStorePage('https://checkout.steampowered.com/cart/',data.app,true))
})
test('DLC / gifting restriction notices and profit in kopecks',()=>{
  assert.match(warning(data),/межрегион/)
  assert.match(warning({app:'645390',sub:'181153'}),/DLC/)
  assert.equal(margin('536,59','1 200'),-663.41)
  assert.equal(margin('0.29','0,28'),0.01)
  assert.equal(margin('цена','0'),null)
})
